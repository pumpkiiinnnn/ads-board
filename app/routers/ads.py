"""CRUD объявлений, поиск, фильтры (US-2 … US-7) и избранное (US-8)."""
import math
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.deps import get_current_user
from app.models import Ad, Category, Favorite, User
from app.schemas import AdCreate, AdList, AdOut, AdUpdate

router = APIRouter(prefix="/api/ads", tags=["Объявления"])


def _ad_query():
    return select(Ad).options(joinedload(Ad.category), joinedload(Ad.author))


def _get_ad_or_404(db: Session, ad_id: int) -> Ad:
    ad = db.scalar(_ad_query().where(Ad.id == ad_id))
    if ad is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Объявление не найдено")
    return ad


def _check_category(db: Session, category_id: int) -> None:
    if db.get(Category, category_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Категория не найдена")


def _get_own_ad(db: Session, ad_id: int, user: User) -> Ad:
    """Бизнес-правило: изменять и удалять можно только своё объявление."""
    ad = _get_ad_or_404(db, ad_id)
    if ad.user_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Это объявление принадлежит другому пользователю")
    return ad


@router.post("", response_model=AdOut, status_code=status.HTTP_201_CREATED,
             summary="Создать объявление")
def create_ad(data: AdCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _check_category(db, data.category_id)
    # user_id берём из токена, а не из запроса: нельзя создать объявление от чужого имени
    ad = Ad(**data.model_dump(), user_id=user.id)
    db.add(ad)
    db.commit()
    return _get_ad_or_404(db, ad.id)


@router.get("", response_model=AdList, summary="Лента объявлений: поиск, фильтры, страницы")
def list_ads(
    q: str | None = Query(None, description="Поиск по заголовку и описанию"),
    category_id: int | None = None,
    city: str | None = None,
    price_min: Decimal | None = Query(None, ge=0),
    price_max: Decimal | None = Query(None, ge=0),
    sort: Literal["new", "price_asc", "price_desc"] = "new",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    if price_min is not None and price_max is not None and price_min > price_max:
        raise HTTPException(422, "price_min не может быть больше price_max")

    filters = []
    if q:
        filters.append(or_(Ad.title.icontains(q, autoescape=True), Ad.description.icontains(q, autoescape=True)))
    if category_id is not None:
        filters.append(Ad.category_id == category_id)
    if city:
        filters.append(func.lower(Ad.city) == city.lower())
    if price_min is not None:
        filters.append(Ad.price >= price_min)
    if price_max is not None:
        filters.append(Ad.price <= price_max)

    order = {
        "new": (Ad.created_at.desc(), Ad.id.desc()),
        "price_asc": (Ad.price.asc(), Ad.id.desc()),
        "price_desc": (Ad.price.desc(), Ad.id.desc()),
    }[sort]

    total = db.scalar(select(func.count()).select_from(Ad).where(*filters)) or 0
    items = db.scalars(
        _ad_query().where(*filters).order_by(*order).limit(page_size).offset((page - 1) * page_size)
    ).all()
    return AdList(items=items, total=total, page=page, page_size=page_size,
                  pages=math.ceil(total / page_size))


@router.get("/{ad_id}", response_model=AdOut, summary="Карточка объявления")
def get_ad(ad_id: int, db: Session = Depends(get_db)):
    return _get_ad_or_404(db, ad_id)


@router.put("/{ad_id}", response_model=AdOut, summary="Изменить объявление целиком")
def replace_ad(ad_id: int, data: AdCreate, db: Session = Depends(get_db),
               user: User = Depends(get_current_user)):
    ad = _get_own_ad(db, ad_id, user)
    _check_category(db, data.category_id)
    for field, value in data.model_dump().items():
        setattr(ad, field, value)
    db.commit()
    return _get_ad_or_404(db, ad_id)


@router.patch("/{ad_id}", response_model=AdOut, summary="Изменить часть полей объявления")
def update_ad(ad_id: int, data: AdUpdate, db: Session = Depends(get_db),
              user: User = Depends(get_current_user)):
    ad = _get_own_ad(db, ad_id, user)
    changes = data.model_dump(exclude_unset=True)
    if "category_id" in changes:
        _check_category(db, changes["category_id"])
    for field, value in changes.items():
        setattr(ad, field, value)
    db.commit()
    return _get_ad_or_404(db, ad_id)


@router.delete("/{ad_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Удалить объявление")
def delete_ad(ad_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    ad = _get_own_ad(db, ad_id, user)
    db.delete(ad)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- Избранное ----------

@router.post("/{ad_id}/favorite", status_code=status.HTTP_201_CREATED,
             summary="Добавить в избранное")
def add_favorite(ad_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    ad = _get_ad_or_404(db, ad_id)
    if ad.user_id == user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Нельзя добавить в избранное своё объявление")
    db.add(Favorite(user_id=user.id, ad_id=ad_id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Объявление уже в избранном")
    return {"detail": "Добавлено в избранное"}


@router.delete("/{ad_id}/favorite", status_code=status.HTTP_204_NO_CONTENT,
               summary="Убрать из избранного")
def remove_favorite(ad_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    fav = db.scalar(select(Favorite).where(Favorite.user_id == user.id, Favorite.ad_id == ad_id))
    if fav is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Этого объявления нет в избранном")
    db.delete(fav)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

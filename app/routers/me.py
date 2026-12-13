"""Личный кабинет: профиль, мои объявления, моё избранное (US-9, US-8)."""
from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.deps import get_current_user
from app.models import Ad, Favorite, User
from app.schemas import AdOut, UserOut

router = APIRouter(prefix="/api/me", tags=["Личный кабинет"])


@router.get("", response_model=UserOut, summary="Мой профиль")
def me(user: User = Depends(get_current_user)):
    return user


@router.get("/ads", response_model=list[AdOut], summary="Мои объявления")
def my_ads(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    stmt = (select(Ad).options(joinedload(Ad.category), joinedload(Ad.author))
            .where(Ad.user_id == user.id).order_by(Ad.created_at.desc(), Ad.id.desc()))
    return db.scalars(stmt).all()


@router.get("/favorites", response_model=list[AdOut], summary="Моё избранное")
def my_favorites(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    stmt = (select(Ad).options(joinedload(Ad.category), joinedload(Ad.author))
            .join(Favorite, Favorite.ad_id == Ad.id).where(Favorite.user_id == user.id)
            .order_by(Favorite.created_at.desc(), Favorite.id.desc()))
    return db.scalars(stmt).all()

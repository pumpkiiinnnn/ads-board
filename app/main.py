"""Точка входа: создаёт приложение, подключает адреса, готовит БД."""
import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.models import Category
from app.routers import ads, auth, categories, me

log = logging.getLogger("uvicorn.error")

DEFAULT_CATEGORIES = ["Транспорт", "Недвижимость", "Электроника", "Мебель",
                      "Одежда", "Услуги", "Животные", "Прочее"]


def init_db(retries: int = 15, delay: float = 2.0) -> None:
    """Создаёт таблицы и заполняет категории. Ждёт, пока БД станет доступна."""
    for attempt in range(1, retries + 1):
        try:
            Base.metadata.create_all(engine)
            break
        except OperationalError:
            log.warning("БД ещё не готова (попытка %s из %s)...", attempt, retries)
            if attempt == retries:
                raise
            time.sleep(delay)
    with SessionLocal() as db:
        if db.scalar(select(Category.id).limit(1)) is None:
            db.add_all(Category(name=n) for n in DEFAULT_CATEGORIES)
            db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Доска объявлений — API",
    description="MVP учебного проекта: регистрация, объявления, поиск и фильтры, избранное.",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS: разрешает браузеру обращаться к API со страницы с другого адреса
# (например, интерфейс на GitHub Pages). Токен передаётся в заголовке, не в cookie,
# поэтому allow_credentials не нужен.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(categories.router)
app.include_router(ads.router)
app.include_router(me.router)


@app.get("/health", tags=["Служебное"], summary="Проверка, что сервер работает")
def health():
    return {"status": "ok"}


# Веб-интерфейс (папка frontend) раздаётся этим же сервером по адресу /app/.
# Тогда запросы к API идут на тот же адрес, и CORS не нужен.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.is_dir():
    app.mount("/app", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")


@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/app/" if FRONTEND_DIR.is_dir() else "/docs")

"""Подключение к базе данных и сессии SQLAlchemy."""
from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False)


class Base(DeclarativeBase):
    """Базовый класс для всех моделей (таблиц)."""


def get_db():
    """Выдаёт сессию БД на время одного запроса и закрывает её после."""
    with SessionLocal() as db:
        yield db

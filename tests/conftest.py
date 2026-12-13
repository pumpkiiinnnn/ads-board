"""Общие настройки тестов. Если задана TEST_DATABASE_URL, тесты идут на PostgreSQL,
иначе на временной SQLite-базе в памяти."""
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.main import DEFAULT_CATEGORIES, app
from app.models import Category

TEST_URL = os.getenv("TEST_DATABASE_URL", "sqlite://")


@pytest.fixture()
def client():
    kwargs = {}
    if TEST_URL.startswith("sqlite"):
        kwargs = {"connect_args": {"check_same_thread": False}, "poolclass": StaticPool}
    engine = create_engine(TEST_URL, **kwargs)
    if TEST_URL.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def _fk_on(dbapi_conn, _):
            dbapi_conn.execute("PRAGMA foreign_keys=ON")
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False)
    with Session() as s:
        s.add_all(Category(name=n) for n in DEFAULT_CATEGORIES)
        s.commit()

    def override_db():
        with Session() as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    yield TestClient(app)
    app.dependency_overrides.clear()
    engine.dispose()


def register(client, email="anna@mail.ru", name="Анна", password="password123"):
    return client.post("/api/auth/register", json={"name": name, "email": email, "password": password})


def login_headers(client, email="anna@mail.ru", password="password123"):
    """Регистрирует (если нужно) и возвращает заголовок Authorization."""
    register(client, email=email)
    token = client.post("/api/auth/login", json={"email": email, "password": password}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


AD = {"title": "Велосипед", "description": "Почти новый", "price": 8000, "city": "Москва", "category_id": 1}

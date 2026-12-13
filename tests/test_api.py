import time

import jwt
import pytest

from app.config import settings
from tests.conftest import AD, TEST_URL, login_headers, register


# ---------- Аутентификация ----------
def test_register_ok(client):
    r = register(client)
    assert r.status_code == 201
    body = r.json()
    assert body["email"] == "anna@mail.ru" and "password" not in body and "password_hash" not in body


def test_register_duplicate_email(client):
    register(client)
    assert register(client).status_code == 409


def test_register_email_case_insensitive(client):
    register(client, email="anna@mail.ru")
    assert register(client, email="Anna@Mail.ru").status_code == 409


@pytest.mark.parametrize("password", ["short", "я" * 40])  # 8+ символов нужно, но не больше 72 байт
def test_register_bad_password(client, password):
    assert register(client, password=password).status_code == 422


def test_login_ok_and_wrong_password(client):
    register(client)
    ok = client.post("/api/auth/login", json={"email": "anna@mail.ru", "password": "password123"})
    assert ok.status_code == 200 and ok.json()["token_type"] == "bearer"
    bad = client.post("/api/auth/login", json={"email": "anna@mail.ru", "password": "wrong-password"})
    assert bad.status_code == 401
    unknown = client.post("/api/auth/login", json={"email": "nobody@mail.ru", "password": "password123"})
    assert unknown.status_code == 401 and unknown.json() == bad.json()


def test_login_email_case_insensitive(client):
    register(client)
    r = client.post("/api/auth/login", json={"email": "ANNA@mail.ru", "password": "password123"})
    assert r.status_code == 200


def test_protected_without_token(client):
    assert client.post("/api/ads", json=AD).status_code == 401
    assert client.get("/api/me").status_code == 401


def test_tampered_and_expired_tokens(client):
    h = login_headers(client)
    good = h["Authorization"].split()[1]
    forged = jwt.encode({"sub": "1", "exp": int(time.time()) + 600}, "wrong-secret-key-wrong-secret-key", algorithm="HS256")
    expired = jwt.encode({"sub": "1", "exp": int(time.time()) - 10}, settings.secret_key, algorithm="HS256")
    for t in (forged, expired, good + "x", "garbage"):
        assert client.get("/api/me", headers={"Authorization": f"Bearer {t}"}).status_code == 401
    assert client.get("/api/me", headers=h).status_code == 200


# ---------- CRUD объявлений ----------
def test_create_and_get_ad(client):
    h = login_headers(client)
    r = client.post("/api/ads", json=AD, headers=h)
    assert r.status_code == 201
    ad = r.json()
    assert ad["price"] == 8000 and ad["category"]["name"] == "Транспорт" and ad["author"]["name"] == "Анна"
    got = client.get(f"/api/ads/{ad['id']}")
    assert got.status_code == 200 and got.json()["title"] == "Велосипед"


def test_create_ignores_user_id_from_body(client):
    h1 = login_headers(client, "anna@mail.ru")
    login_headers(client, "ivan@mail.ru")
    r = client.post("/api/ads", json={**AD, "user_id": 2}, headers=h1)
    assert r.json()["author"]["email"] == "anna@mail.ru"


@pytest.mark.parametrize("patch", [
    {"price": -1}, {"title": "ab"}, {"category_id": 999},
    {"price": 10 ** 12}, {"title": ""},
])
def test_create_invalid(client, patch):
    h = login_headers(client)
    r = client.post("/api/ads", json={**AD, **patch}, headers=h)
    assert r.status_code in (404, 422), r.text


def test_get_missing_ad(client):
    assert client.get("/api/ads/12345").status_code == 404


def test_patch_by_author_and_forbidden_for_others(client):
    h1 = login_headers(client, "anna@mail.ru")
    h2 = login_headers(client, "ivan@mail.ru")
    ad_id = client.post("/api/ads", json=AD, headers=h1).json()["id"]
    r = client.patch(f"/api/ads/{ad_id}", json={"price": 7500}, headers=h1)
    assert r.status_code == 200 and r.json()["price"] == 7500 and r.json()["title"] == "Велосипед"
    assert client.patch(f"/api/ads/{ad_id}", json={"price": 1}, headers=h2).status_code == 403
    assert client.delete(f"/api/ads/{ad_id}", headers=h2).status_code == 403
    assert client.patch(f"/api/ads/{ad_id}", json={"price": 1}).status_code == 401


@pytest.mark.parametrize("body", [{"title": None}, {"price": None}, {"category_id": None}])
def test_patch_null_for_required_fields(client, body):
    h = login_headers(client)
    ad_id = client.post("/api/ads", json=AD, headers=h).json()["id"]
    assert client.patch(f"/api/ads/{ad_id}", json=body, headers=h).status_code == 422


def test_put_replaces_all(client):
    h = login_headers(client)
    ad_id = client.post("/api/ads", json=AD, headers=h).json()["id"]
    new = {"title": "Шлем", "price": 1500, "category_id": 2, "city": "Казань", "description": None}
    r = client.put(f"/api/ads/{ad_id}", json=new, headers=h)
    assert r.status_code == 200 and r.json()["title"] == "Шлем" and r.json()["category"]["id"] == 2


def test_delete_ad(client):
    h = login_headers(client)
    ad_id = client.post("/api/ads", json=AD, headers=h).json()["id"]
    assert client.delete(f"/api/ads/{ad_id}", headers=h).status_code == 204
    assert client.get(f"/api/ads/{ad_id}").status_code == 404
    assert client.delete(f"/api/ads/{ad_id}", headers=h).status_code == 404


# ---------- Лента, поиск, фильтры ----------
def _seed(client, h):
    items = [
        ("Велосипед горный", 8000, "Москва", 1), ("Диван угловой", 12000, "Москва", 4),
        ("Стол письменный", 3000, "Казань", 4), ("Ноутбук", 45000, "Москва", 3),
        ("Велосипед детский", 2500, "Казань", 1),
    ]
    for t, p, c, cat in items:
        client.post("/api/ads", json={"title": t, "price": p, "city": c, "category_id": cat}, headers=h)


def test_list_pagination_and_sorting(client):
    h = login_headers(client)
    _seed(client, h)
    r = client.get("/api/ads", params={"page_size": 2}).json()
    assert r["total"] == 5 and r["pages"] == 3 and len(r["items"]) == 2
    assert r["items"][0]["title"] == "Велосипед детский"  # новые сначала
    asc = client.get("/api/ads", params={"sort": "price_asc"}).json()["items"]
    assert [a["price"] for a in asc] == sorted(a["price"] for a in asc)
    last = client.get("/api/ads", params={"page": 3, "page_size": 2}).json()
    assert len(last["items"]) == 1


@pytest.mark.skipif(TEST_URL.startswith("sqlite"),
                    reason="SQLite не умеет регистронезависимый поиск по кириллице; на PostgreSQL работает")
def test_filters_and_search(client):
    h = login_headers(client)
    _seed(client, h)
    titles = lambda **p: sorted(a["title"] for a in client.get("/api/ads", params=p).json()["items"])
    assert titles(q="велосипед") == ["Велосипед горный", "Велосипед детский"]
    assert titles(category_id=4) == ["Диван угловой", "Стол письменный"]
    assert titles(city="казань") == ["Велосипед детский", "Стол письменный"]
    assert titles(price_min=3000, price_max=12000) == ["Велосипед горный", "Диван угловой", "Стол письменный"]
    assert titles(q="велосипед", city="Москва") == ["Велосипед горный"]
    assert titles(q="zzz") == []
    assert client.get("/api/ads", params={"price_min": 10, "price_max": 5}).status_code == 422
    assert client.get("/api/ads", params={"page": 0}).status_code == 422
    assert client.get("/api/ads", params={"page_size": 1000}).status_code == 422


def test_search_wildcards_are_literal(client):
    h = login_headers(client)
    _seed(client, h)
    assert client.get("/api/ads", params={"q": "%"}).json()["total"] == 0
    assert client.get("/api/ads", params={"q": "_"}).json()["total"] == 0


# ---------- Избранное и кабинет ----------
def test_favorites_flow(client):
    h1 = login_headers(client, "anna@mail.ru")
    h2 = login_headers(client, "ivan@mail.ru")
    ad_id = client.post("/api/ads", json=AD, headers=h1).json()["id"]
    assert client.post(f"/api/ads/{ad_id}/favorite", headers=h1).status_code == 400   # своё
    assert client.post(f"/api/ads/{ad_id}/favorite", headers=h2).status_code == 201
    assert client.post(f"/api/ads/{ad_id}/favorite", headers=h2).status_code == 409   # повтор
    assert client.post("/api/ads/999/favorite", headers=h2).status_code == 404
    favs = client.get("/api/me/favorites", headers=h2).json()
    assert [a["id"] for a in favs] == [ad_id]
    assert client.get("/api/me/favorites", headers=h1).json() == []
    assert client.delete(f"/api/ads/{ad_id}/favorite", headers=h2).status_code == 204
    assert client.delete(f"/api/ads/{ad_id}/favorite", headers=h2).status_code == 404


def test_deleting_ad_removes_it_from_favorites(client):
    h1 = login_headers(client, "anna@mail.ru")
    h2 = login_headers(client, "ivan@mail.ru")
    ad_id = client.post("/api/ads", json=AD, headers=h1).json()["id"]
    client.post(f"/api/ads/{ad_id}/favorite", headers=h2)
    assert client.delete(f"/api/ads/{ad_id}", headers=h1).status_code == 204
    assert client.get("/api/me/favorites", headers=h2).json() == []


def test_my_ads_and_categories(client):
    h1 = login_headers(client, "anna@mail.ru")
    h2 = login_headers(client, "ivan@mail.ru")
    client.post("/api/ads", json=AD, headers=h1)
    client.post("/api/ads", json={**AD, "title": "Чужое"}, headers=h2)
    mine = client.get("/api/me/ads", headers=h1).json()
    assert [a["title"] for a in mine] == ["Велосипед"]
    cats = client.get("/api/categories").json()
    assert len(cats) == 8 and {"id", "name"} <= set(cats[0])


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}

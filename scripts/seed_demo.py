"""Заполняет работающий сервер демо-данными (2 пользователя, 13 объявлений, избранное).

Запуск (сервер должен быть запущен):  python scripts/seed_demo.py
Другой адрес сервера:                  python scripts/seed_demo.py http://localhost:8000
Нужен только Python 3, внешние библиотеки не требуются.
Вход после этого: anna@mail.ru / password123  и  boris@mail.ru / password123
"""
import json
import sys
import urllib.error
import urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8000").rstrip("/") + "/api"


def call(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        return e.code, (json.loads(raw) if raw else None)


def user(name, email):
    call("POST", "/auth/register", {"name": name, "email": email, "password": "password123"})  # 409, если уже есть
    code, data = call("POST", "/auth/login", {"email": email, "password": "password123"})
    if code != 200:
        sys.exit(f"Не удалось войти как {email}: {code} {data}")
    return data["access_token"]


anna, boris = user("Анна", "anna@mail.ru"), user("Борис", "boris@mail.ru")
ADS = [
    (anna, "Велосипед горный, 21 скорость", "Почти новый, катался два сезона. Рама алюминиевая, дисковые тормоза.", 8000, "Москва", 1),
    (anna, "Гитара акустическая", "Струны новые, в комплекте чехол и запасной комплект.", 6500, "Москва", 8),
    (anna, "Куртка зимняя, размер M", "Тёплая, носила один сезон.", 3500, "Москва", 5),
    (boris, "Диван угловой, серый", "Самовывоз.", 15000, "Москва", 4),
    (boris, "Ноутбук Lenovo IdeaPad 15", "16 ГБ ОЗУ, SSD 512 ГБ.", 32000, "Санкт-Петербург", 3),
    (boris, "Репетитор по математике", "Подготовка к ЕГЭ и ОГЭ.", 1200, "Москва", 6),
    (boris, "Отдам котёнка в добрые руки", "Привит, к лотку приучен.", 0, "Казань", 7),
    (boris, "Сдаю комнату у метро", "Рядом метро, есть мебель.", 22000, "Москва", 2),
    (boris, "Стол письменный", "Светлое дерево, два ящика.", 4500, "Санкт-Петербург", 4),
    (anna, "Самокат электрический", "Запас хода 25 км, зарядка в комплекте.", 18500, "Казань", 1),
    (anna, "Книги по программированию", "Python, алгоритмы, базы данных — 6 книг.", 1500, "Москва", 8),
    (boris, "Наушники беспроводные", "С шумоподавлением, чехол в комплекте.", 5200, "Москва", 3),
    (anna, "Пальто демисезонное", "Размер 44, шерсть.", 6900, "Санкт-Петербург", 5),
]
ids = []
for token, title, desc, price, city, cat in ADS:
    code, data = call("POST", "/ads", {"title": title, "description": desc, "price": price, "city": city, "category_id": cat}, token)
    if code != 201:
        sys.exit(f"Не удалось создать «{title}»: {code} {data}")
    ids.append(data["id"])
for i in (4, 7):  # Анна добавляет в избранное ноутбук и комнату Бориса
    call("POST", f"/ads/{ids[i]}/favorite", token=anna)
print(f"Готово: создано объявлений — {len(ids)}. Войти: anna@mail.ru / password123")

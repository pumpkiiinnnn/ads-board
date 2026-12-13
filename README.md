# Доска объявлений — MVP (бэкенд + веб-интерфейс)

Учебный проект: REST API на **FastAPI** + **PostgreSQL**, запуск через **Docker Compose**, вход по **JWT**.

## Быстрый старт (нужен только Docker Desktop)

```bash
docker compose up --build
```

Через минуту откройте в браузере:

| Адрес | Что это |
|---|---|
| http://localhost:8000/app/ | **Веб-интерфейс** (лента, форма, вход, избранное) |
| http://localhost:8000/docs | Swagger: список всех адресов API, можно пробовать запросы |
| http://localhost:8000/health | Проверка, что сервер жив |

Остановить: `Ctrl+C`, затем `docker compose down`.
Остановить и **стереть данные БД**: `docker compose down -v`.

## Подключение к БД из DBeaver

Хост `localhost`, порт **5433**, база `ads`, пользователь `ads`, пароль `ads_password`.

## Что реализовано (по User Stories)

| US | Функция | Приоритет |
|---|---|---|
| US-1 | Регистрация и вход (JWT, пароли в виде bcrypt-хэша) | Must |
| US-2 | Создание объявления | Must |
| US-3 | Лента объявлений с пагинацией | Must |
| US-4 | Карточка объявления с контактами автора | Must |
| US-5 | Изменение и удаление (только автор) | Must |
| US-6 | Поиск по ключевым словам | Should |
| US-7 | Фильтры: категория, цена, город; сортировка | Should |
| US-8 | Избранное | Should |
| US-9 | Личный кабинет: мои объявления | Should |
| US-10, US-11 | Жалобы и модерация | Could — не реализовано |
| US-12, US-13 | Чат, оплата и доставка | Won't |

## Адреса API

| Метод | Адрес | Доступ |
|---|---|---|
| POST | /api/auth/register | все |
| POST | /api/auth/login | все (возвращает токен) |
| GET | /api/categories | все |
| GET | /api/ads | все (?q, category_id, city, price_min, price_max, sort, page, page_size) |
| GET | /api/ads/{id} | все |
| POST | /api/ads | вошедший пользователь |
| PUT, PATCH | /api/ads/{id} | только автор |
| DELETE | /api/ads/{id} | только автор |
| POST, DELETE | /api/ads/{id}/favorite | вошедший пользователь |
| GET | /api/me, /api/me/ads, /api/me/favorites | вошедший пользователь |
| GET | /health | все |

Защищённые адреса требуют заголовок `Authorization: Bearer <токен>`.

## Структура

```
app/
  main.py        запуск, создание таблиц, начальные категории
  config.py      настройки (из переменных окружения)
  database.py    подключение к БД
  models.py      таблицы: users, categories, ads, favorites
  schemas.py     проверка входных данных и формат ответов
  security.py    хэш пароля (bcrypt) и JWT
  deps.py        определение текущего пользователя по токену
  routers/       адреса API: auth, ads, categories, me
tests/           автотесты (pytest)
postman/         коллекция запросов для Postman
Dockerfile, docker-compose.yml
```

## Запуск без Docker (для разработки)

```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
# нужна PostgreSQL; адрес задаётся переменной DATABASE_URL
uvicorn app.main:app --reload
```

## Тесты

```bash
pytest                                                  # быстрый прогон на SQLite
TEST_DATABASE_URL=postgresql+psycopg://ads:ads_password@localhost:5433/ads_test pytest   # на PostgreSQL
```

## Переменные окружения

См. `.env.example`. Для настоящего развёртывания обязательно смените `SECRET_KEY` и пароль БД.

## Веб-интерфейс (этап 3)

Папка `frontend/` — HTML, CSS и JavaScript без сборки и библиотек. Её раздаёт сам FastAPI по адресу `/app/`,
поэтому после `docker compose up --build` достаточно открыть http://localhost:8000/app/.

```
frontend/
  index.html            оболочка страницы
  css/style.css         стили (mobile first, media queries 600 и 900 px)
  js/config.js          адрес API (API_BASE)
  js/api.js             все запросы к серверу (fetch, токен, ошибки)
  js/app.js             экраны, маршрутизация, формы
  manifest.webmanifest  манифест PWA, icon.svg
```

**Отдельная публикация (GitHub Pages).** Включите в настройках репозитория Pages → Source: GitHub Actions
(workflow `.github/workflows/pages.yml` уже есть). В `frontend/js/config.js` укажите публичный адрес API в `API_BASE`,
а в переменной `CORS_ORIGINS` у сервера — адрес сайта на Pages. Если API доступен только на localhost,
страница на Pages покажет «Нет связи с сервером» — для показа используйте http://localhost:8000/app/.

## Демо-данные и частые проблемы (этап 4)

```bash
python scripts/seed_demo.py     # после запуска сервера: 2 пользователя, 13 объявлений
```

Вход: `anna@mail.ru` / `password123` (или `boris@mail.ru` / `password123`).

| Проблема | Что делать |
|---|---|
| `port is already allocated` (8000 или 5433) | Порт занят. Закройте другую программу или поменяйте левое число в `ports:` в `docker-compose.yml` |
| `Cannot connect to the Docker daemon` | Не запущен Docker Desktop — запустите и подождите, пока значок станет зелёным |
| Поменяли пароль БД в `.env`, а приложение не подключается | БД уже создана со старым паролем: `docker compose down -v` и снова `docker compose up --build` (данные будут стёрты) |
| Страница открылась, но «Нет связи с сервером» | Открывайте именно http://localhost:8000/app/, а не файл `index.html` двойным щелчком |

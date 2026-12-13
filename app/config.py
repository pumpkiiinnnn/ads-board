"""Настройки приложения. Значения берутся из переменных окружения или файла .env."""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Адрес базы данных. В Docker Compose хост называется db (имя сервиса).
    database_url: str = "postgresql+psycopg://ads:ads_password@localhost:5433/ads"
    # Секретный ключ для подписи JWT. В реальном проекте обязательно меняется!
    secret_key: str = "dev-secret-change-me-please-use-32-chars-min"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    # Откуда браузеру разрешено обращаться к API (CORS). "*" — отовсюду (годится для учебного проекта);
    # для настоящего развёртывания укажите адреса через запятую, например https://user.github.io
    cors_origins: str = "*"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()

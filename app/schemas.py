"""Схемы данных (что принимает и что возвращает API). Здесь же проверка входных данных."""
from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import (BaseModel, ConfigDict, EmailStr, Field, PlainSerializer,
                      field_validator, model_validator)

# Цена в JSON отдаётся числом, а не строкой
Price = Annotated[Decimal, PlainSerializer(float, return_type=float, when_used="json")]


def _normalize_email(value: str) -> str:
    """Email храним и сравниваем в нижнем регистре: Anna@Mail.ru и anna@mail.ru — один адрес."""
    return value.strip().lower()


class UserCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    _email = field_validator("email")(_normalize_email)

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, v: str) -> str:
        # bcrypt принимает не более 72 БАЙТ; кириллица занимает 2 байта на символ
        if len(v.encode()) > 72:
            raise ValueError("Пароль слишком длинный (не более 72 байт; для кириллицы около 36 символов)")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str

    _email = field_validator("email")(_normalize_email)


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: EmailStr
    created_at: datetime


class AuthorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    email: EmailStr


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str


class AdCreate(BaseModel):
    title: str = Field(min_length=3, max_length=150)
    description: str | None = Field(default=None, max_length=5000)
    price: Decimal = Field(ge=0, max_digits=10, decimal_places=2)
    city: str | None = Field(default=None, max_length=100)
    category_id: int


class AdUpdate(BaseModel):
    """Для PATCH: все поля необязательные, меняются только присланные."""

    title: str | None = Field(default=None, min_length=3, max_length=150)
    description: str | None = Field(default=None, max_length=5000)
    price: Decimal | None = Field(default=None, ge=0, max_digits=10, decimal_places=2)
    city: str | None = Field(default=None, max_length=100)
    category_id: int | None = None

    @model_validator(mode="after")
    def required_fields_not_null(self):
        # Необязательно присылать поле, но нельзя присылать для обязательных полей явный null
        for name in ("title", "price", "category_id"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"Поле {name} нельзя обнулить")
        return self


class AdOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    description: str | None
    price: Price
    city: str | None
    category: CategoryOut
    author: AuthorOut
    created_at: datetime


class AdList(BaseModel):
    items: list[AdOut]
    total: int
    page: int
    page_size: int
    pages: int

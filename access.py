from typing import Literal
import hashlib
import secrets

from argon2 import PasswordHasher, Type
from argon2.exceptions import VerificationError
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from db import admins, engine, log, now, sessions, site

hasher = PasswordHasher(type=Type.ID)


class Credentials(BaseModel):
    login: str = Field(pattern=r"^[a-zA-Zа-яА-ЯёЁ0-9_.-]{3,40}$")
    password: str = Field(min_length=10, max_length=128)

    @field_validator("login")
    @classmethod
    def normalize(cls, v):
        return v.lower()


Role = Literal["blocked", "viewer", "editor", "admin"]
role_names = {
    "blocked": "Нет доступа",
    "viewer": "Только просмотр",
    "editor": "Редактор",
    "admin": "Администратор",
}


class RoleChange(BaseModel):
    role: Role


class SiteChange(BaseModel):
    font: Literal["Manrope", "Roboto", "Noto Serif"] | None = None


class Registration(Credentials):
    model_config = {"extra": "forbid"}
    displayName: str = Field(min_length=1, max_length=80)


class Account(Registration):
    role: Role = "viewer"


def create(c, actor, a):
    role = a.role if isinstance(a, Account) else "pending"
    if not a.displayName.strip() or not a.password.strip():
        raise HTTPException(422, "Заполните имя и пароль")
    if c.scalar(select(admins.c.login).where(admins.c.login == a.login)):
        raise HTTPException(409, "Такой логин уже есть")
    c.execute(
        admins.insert().values(
            login=a.login,
            role=role,
            displayName=a.displayName.strip(),
            passwordHash=hasher.hash(a.password),
        )
    )
    log(
        c,
        actor,
        "Создана учётная запись "
        + a.login
        + " · "
        + role_names.get(role, "Ожидает одобрения"),
    )


def digest(key):
    return hashlib.sha256(key.encode()).hexdigest()


def me(request: Request):
    with engine.connect() as c:
        row = (
            c.execute(
                select(admins.c.login, admins.c.displayName, admins.c.role)
                .join(sessions)
                .where(
                    sessions.c.digest == digest(request.cookies.get("sid", "")),
                    sessions.c.expires > now(),
                )
            )
            .mappings()
            .first()
        )
        options = c.execute(select(site.c.font)).mappings().one()
        return (
            dict(**row, **options)
            if row
            else dict(
                displayName="Сотрудник",
                role="anonymous",
                **options,
            )
        )


def readable(request: Request):
    if me(request)["role"] not in ("viewer", "editor", "admin"):
        raise HTTPException(403, "Нет доступа к справочнику")


def writer(request: Request):
    user = me(request)
    if user["role"] not in ("admin", "editor"):
        raise HTTPException(403, "Запись недоступна")
    return user


def require(request: Request):
    user = me(request)
    if user["role"] != "admin":
        raise HTTPException(403, "Войдите как администратор")
    return user["login"]


def authenticate(a):
    with engine.connect() as c:
        stored = c.scalar(
            select(admins.c.passwordHash).where(admins.c.login == a.login)
        )
    try:
        if not stored or not hasher.verify(stored, a.password):
            raise HTTPException(401, "Неверный логин или пароль")
    except VerificationError:
        raise HTTPException(401, "Неверный логин или пароль")
    with engine.begin() as c:
        c.execute(sessions.delete().where(sessions.c.expires <= now()))
        if (
            c.scalar(select(admins.c.passwordHash).where(admins.c.login == a.login))
            != stored
        ):
            raise HTTPException(401, "Повторите вход")
        return open_session(c, a.login)


def open_session(c, login):
    key = secrets.token_urlsafe(32)
    c.execute(
        sessions.insert().values(
            digest=digest(key), login=login, expires=now() + 28800000
        )
    )
    log(c, login, "Вход в систему")
    return key

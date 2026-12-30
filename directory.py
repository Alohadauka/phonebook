import re
from typing import Annotated

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from db import config, get_data, log, now, tables

Required = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=256)
]


class Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, str_max_length=4096
    )


class Named(Model):
    id: Required
    name: Required


class Sub(Named):
    unitId: Required


class Settings(Model):
    systemName: Required
    organization: Required


def clean(s):
    return " ".join(s.casefold().split())


def digits(s):
    return re.sub(r"\D", "", s)


def identity(x):
    return tuple(
        clean(x[k])
        for k in (
            "lastName",
            "firstName",
            "middleName",
            "unitId",
            "subdivisionId",
            "departmentId",
        )
    )


def matches(x):
    yield ("ФИО и подразделение", identity(x))
    if x["mobilePhone"]:
        yield ("мобильный номер", digits(x["mobilePhone"])[-10:])
    if x["email"]:
        yield ("почта", clean(x["email"]))


class Person(Model):
    id: Required
    lastName: Required
    firstName: Required
    middleName: str = ""
    position: Required
    rank: Required
    unitId: Required
    subdivisionId: Required
    departmentId: str = ""
    internalPhone: str = ""
    cityPhone: str = ""
    mobilePhone: str = ""
    email: str = ""
    room: str = ""
    notes: str = ""
    photo: str = Field(default="", max_length=150000)
    createdAt: int = Field(default=0, ge=0, lt=10**14)
    updatedAt: int = Field(default=0, ge=0, lt=10**14)

    @model_validator(mode="after")
    def valid(self):
        if len(self.position) < 2:
            raise ValueError("Укажите должность")
        for value in [self.lastName, self.firstName, self.middleName]:
            if value and not re.fullmatch(r"[^\W\d_][^\W\d_ '’\-]*", value):
                raise ValueError("Проверьте ФИО")
        if not any([self.internalPhone, self.cityPhone, self.mobilePhone]):
            raise ValueError("Нужен хотя бы один телефон")
        for phone, lo, hi in [
            (self.internalPhone, 2, 8),
            (self.cityPhone, 5, 15),
            (self.mobilePhone, 10, 11),
        ]:
            if phone and (
                not re.fullmatch(r"\+?[\d ()-]+", phone)
                or not lo <= len(digits(phone)) <= hi
            ):
                raise ValueError("Неверный телефон: " + phone)
        if (
            len(digits(self.mobilePhone)) == 11
            and digits(self.mobilePhone)[0] not in "78"
        ):
            raise ValueError("Проверьте код мобильного номера")
        if self.email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", self.email):
            raise ValueError("Неверная почта")
        if self.photo and not re.fullmatch(
            r"data:image/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*", self.photo
        ):
            raise ValueError("Проверьте формат фото")
        return self


class State(Model):
    settings: Settings
    units: list[Named]
    departments: list[Named] = Field(default_factory=list)
    subdivisions: list[Sub]
    users: list[Person]

    @model_validator(mode="after")
    def valid(self):
        ids = {}
        for name in tables:
            items = getattr(self, name)
            ids[name] = {i.id for i in items}
            if len(ids[name]) != len(items):
                raise ValueError("Повтор ID")
            if name != "users" and len(
                {(clean(i.name), getattr(i, "unitId", "")) for i in items}
            ) != len(items):
                raise ValueError("Повтор названия")
        subs = {s.id: s.unitId for s in self.subdivisions}
        if not set(subs.values()) <= ids["units"]:
            raise ValueError("У подразделения отсутствует часть")
        seen = set()
        for u in self.users:
            if subs.get(u.subdivisionId) != u.unitId or (
                u.departmentId and u.departmentId not in ids["departments"]
            ):
                raise ValueError("Проверьте структуру для " + u.lastName)
            for k in matches(u.model_dump()):
                if k in seen:
                    raise ValueError(f"Дубликат ({k[0]}): {u.lastName} {u.firstName}")
                seen.add(k)
        return self


class Snapshot(Model):
    version: int
    state: State


field_labels = dict(
    lastName="Фамилия",
    firstName="Имя",
    middleName="Отчество",
    rank="Звание",
    position="Должность",
    unitId="Воинская часть",
    subdivisionId="Подразделение",
    departmentId="Отдел",
    internalPhone="Внутренний номер",
    cityPhone="Городской номер",
    mobilePhone="Мобильный номер",
    email="Почта",
    room="Кабинет",
    photo="Фото",
    notes="Примечание",
    name="Название",
    login="Логин",
    password="Пароль (от 10 до 128 символов)",
    displayName="Имя",
    organization="Организация",
    systemName="Название справочника",
    createdAt="Дата создания",
    updatedAt="Дата изменения",
    id="ID",
)


def save(c, who, snapshot):
    data = snapshot.state.model_dump()
    if not c.execute(
        config.update()
        .where(config.c.version == snapshot.version)
        .values(version=config.c.version + 1)
    ).rowcount:
        raise HTTPException(
            409,
            "Справочник изменён на другом устройстве. Обновите список и повторите действие.",
        )
    old = get_data(c)["state"]
    if old["settings"] != data["settings"]:
        c.execute(config.update().values(**data["settings"]))
        log(c, who, "Изменены настройки")
    removed = []
    labels = {
        "users": "Сотрудник",
        "units": "Часть",
        "subdivisions": "Подразделение",
        "departments": "Отдел",
    }
    for name, t in tables.items():
        before = {x["id"]: x for x in old[name]}

        def title(row):
            return (
                labels[name]
                + " · "
                + (row.get("name") or row["lastName"] + " " + row["firstName"])
                + " ["
                + row["id"]
                + "]"
            )

        for x in data[name]:
            prev = before.pop(x["id"], None)
            if name == "users":
                if prev:
                    x.update(createdAt=prev["createdAt"], updatedAt=prev["updatedAt"])
                else:
                    x["createdAt"] = x["createdAt"] or now()
                    x["updatedAt"] = x["updatedAt"] or x["createdAt"]
            if x == prev:
                continue
            changes = ", ".join(
                field_labels.get(k, "Данные") for k in x if prev and x[k] != prev[k]
            )
            if name == "users":
                if prev:
                    x["updatedAt"] = now()
                x["departmentId"] = x["departmentId"] or None
            if prev:
                c.execute(t.update().where(t.c.id == x["id"]).values(**x))
            else:
                c.execute(t.insert().values(**x))
            log(
                c,
                who,
                ("Изменение" if prev else "Добавление")
                + " · "
                + title(x)
                + (" · " + changes if changes else ""),
            )
        for row in before.values():
            removed.append((t, row["id"], title(row)))
    for t, i, text in reversed(removed):
        c.execute(t.delete().where(t.c.id == i))
        log(c, who, "Удаление · " + text)
    return get_data(c)

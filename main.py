from datetime import datetime, timedelta, timezone
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
import ipaddress
import os
import time
from contextlib import asynccontextmanager
from threading import Lock
from typing import Literal
from urllib.parse import urlsplit

import sqlalchemy as sa
import uvicorn
from fastapi import Depends, FastAPI, HTTPException, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from access import (
    Registration,
    open_session,
    RoleChange,
    SiteChange,
    role_names,
    readable,
    writer,
    Account,
    Credentials,
    authenticate,
    create,
    digest,
    me,
    require,
)
from db import (
    activity, employees,
    admins,
    audit,
    config,
    engine,
    get_data,
    log,
    sessions,
    upgrade,
    site,
)
from directory import Snapshot, save
from exchange import errors, export, prepare
from manage import backup

networks = (
    [ipaddress.ip_network(x.strip()) for x in os.environ["ALLOWED_NETWORKS"].split(",")]
    if "ALLOWED_NETWORKS" in os.environ
    else [
        ipaddress.ip_network(x)
        for x in (
            "127.0.0.0/8",
            "::1/128",
            "10.0.0.0/8",
            "172.16.0.0/12",
            "192.168.0.0/16",
        )
    ]
)


@asynccontextmanager
async def lifespan(app):
    upgrade()
    yield
    engine.dispose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def error(status, text):
    return JSONResponse({"detail": text}, status_code=status)


@app.middleware("http")
async def intranet(req: Request, call_next):
    try:
        address = ipaddress.ip_address(req.client.host) if req.client else None
    except ValueError:
        address = None
    if not address or not any(address in net for net in networks):
        return error(403, "Доступ только из корпоративной сети")
    if req.url.path.startswith("/api/"):
        if (
            req.method not in ("GET", "HEAD")
            and req.url.path not in ("/api/login", "/api/logout", "/api/register")
            and not req.cookies.get("sid")
        ):
            return error(403, "Требуется вход")
        origin = req.headers.get("origin")
        if req.headers.get("sec-fetch-site") == "cross-site" or (
            origin and urlsplit(origin).netloc != req.headers.get("host")
        ):
            return error(403, "Запрос с другого сайта запрещён")
        if req.method != "GET" and req.headers.get("x-directory") != "1":
            return error(403, "Запрос не подтверждён")
    res = await call_next(req)
    res.headers["Cache-Control"] = "no-store"
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
    )
    return res


@app.exception_handler(RequestValidationError)
async def invalid(req, exc):
    return error(422, errors(exc))


@app.exception_handler(sa.exc.SQLAlchemyError)
async def conflict(req, exc):
    return error(409, "Ошибка записи в базу. Проверьте данные и обновите страницу.")


@app.post("/api/activity")
def activity_summary(request: Request, card: str | None = None):
    user = me(request)
    if user["role"] not in ("viewer", "editor", "admin"):
        raise HTTPException(403, "Нет доступа к справочнику")
    today = datetime.now(timezone(timedelta(hours=5))).date()
    start = today - timedelta(days=6)
    insert = pg_insert if engine.dialect.name == "postgresql" else sqlite_insert
    a = activity.c
    with engine.begin() as c:
        if card is not None and not c.scalar(
            sa.select(employees.c.id).where(employees.c.id == card)
        ):
            raise HTTPException(404, "Карточка не найдена")
        c.execute(activity.delete().where(a.day < start))
        # Deduplicate visits independently of card counts.
        c.execute(insert(activity).values(
            day=today, kind="visitor", subject=digest(f"{today}:{user['login']}"), hits=1
        ).on_conflict_do_nothing())
        if card is not None:
            # Scope the viewer token to this card. Daily rows expire after seven days.
            viewer = digest(f"{card}:{user['login']}")
            c.execute(insert(activity).values(
                day=today, kind=f"view:{viewer}", subject=card, hits=1
            ).on_conflict_do_nothing())
        counts = dict(c.execute(
            sa.select(a.day, sa.func.count()).where(
                a.kind == "visitor", a.day.between(start, today)
            ).group_by(a.day)
        ).all())
        total = sa.func.count(sa.distinct(a.kind))
        popular = c.execute(
            sa.select(a.subject, total)
            .join_from(activity, employees, employees.c.id == a.subject)
            .where(a.kind.like("view:%"), a.day.between(start, today))
            .group_by(a.subject).order_by(total.desc(), a.subject).limit(5)
        ).all()
    return {
        "days": [{"date": day.isoformat(), "count": counts.get(day, 0)}
                 for day in (start + timedelta(days=i) for i in range(7))],
        "popular": [{"id": key, "count": count} for key, count in popular],
    }


@app.get("/api/me")
def who(request: Request):
    return me(request)


attempts = {}
lock = Lock()


def limit(request: Request):
    ip = request.client.host
    with lock:
        t = time.monotonic()
        attempts[ip] = [x for x in attempts.get(ip, []) if t - x < 60]
        if len(attempts[ip]) >= 10:
            raise HTTPException(429, "Слишком много попыток. Подождите минуту.")
        attempts[ip].append(t)


@app.post("/api/register")
def register(a: Registration, request: Request, response: Response):
    limit(request)
    with engine.begin() as c:
        create(c, a.login, a)
        key = open_session(c, a.login)
    return set_session(response, key)


@app.post("/api/login")
def login(a: Credentials, request: Request, response: Response):
    limit(request)
    return set_session(response, authenticate(a))


def set_session(response, key):
    response.set_cookie(
        "sid",
        key,
        max_age=28800,
        httponly=True,
        secure=bool(os.getenv("TLS_CERT")) or os.getenv("SECURE_COOKIE") == "1",
        samesite="strict",
    )
    return {}


@app.post("/api/logout")
def logout(request: Request, response: Response):
    with engine.begin() as c:
        c.execute(
            sessions.delete().where(
                sessions.c.digest == digest(request.cookies.get("sid", ""))
            )
        )
    response.delete_cookie("sid")
    return {}


@app.get("/api/accounts")
def accounts(actor=Depends(require)):
    with engine.connect() as c:
        return (
            c.execute(sa.select(admins.c.login, admins.c.displayName, admins.c.role))
            .mappings()
            .all()
        )


@app.post("/api/accounts")
def add(a: Account, actor=Depends(require)):
    with engine.begin() as c:
        create(c, actor, a)
    return {}


@app.put("/api/accounts/{login}")
def change_role(login: str, change: RoleChange, actor=Depends(require)):
    if login == actor:
        raise HTTPException(403, "Нельзя менять собственную роль")
    with engine.begin() as c:
        if not c.execute(
            admins.update().where(admins.c.login == login).values(role=change.role)
        ).rowcount:
            raise HTTPException(404, "Учётная запись не найдена")
        if not c.scalar(
            sa.select(admins.c.login).where(admins.c.role == "admin").limit(1)
        ):
            raise HTTPException(409, "Нужен хотя бы один администратор")
        log(c, actor, "Назначена роль · " + login + " · " + role_names[change.role])
    return {}


@app.patch("/api/site")
def change_site(change: SiteChange, actor=Depends(require)):
    patch = change.model_dump(exclude_none=True)
    if not patch:
        raise HTTPException(422, "Укажите настройку")
    with engine.begin() as c:
        c.execute(site.update().where(site.c.id == 1).values(**patch))
        if change.font:
            log(c, actor, "Шрифт сайта · " + change.font)
    return patch


@app.delete("/api/accounts/{login}")
def remove(login: str, actor=Depends(require)):
    if actor == login:
        raise HTTPException(403, "Нельзя удалить собственную учётную запись")
    with engine.begin() as c:
        if not c.execute(admins.delete().where(admins.c.login == login)).rowcount:
            raise HTTPException(404, "Учётная запись не найдена")
        if not c.scalar(
            sa.select(admins.c.login).where(admins.c.role == "admin").limit(1)
        ):
            raise HTTPException(409, "Нужен хотя бы один администратор")
        log(c, actor, "Удалена учётная запись " + login)
    return {}


@app.get("/api/history")
def history(before: int = 2**62, actor=Depends(require)):
    with engine.connect() as c:
        return (
            c.execute(
                sa.select(audit)
                .where(audit.c.id < before)
                .order_by(audit.c.id.desc())
                .limit(100)
            )
            .mappings()
            .all()
        )


@app.get("/api/data", dependencies=[Depends(readable)])
def data():
    with engine.connect() as c:
        return get_data(c)


@app.get("/api/version", dependencies=[Depends(readable)])
def version():
    with engine.connect() as c:
        return c.scalar(sa.select(config.c.version))


@app.put("/api/data")
def update(snapshot: Snapshot, user=Depends(writer)):
    with engine.begin() as c:
        if user["role"] == "editor":
            old = get_data(c)["state"]
            new = snapshot.state.model_dump()
            if new["settings"] != old["settings"]:
                raise HTTPException(403, "Настройки доступны только администратору")
            for key in ("units", "subdivisions", "departments"):
                if {x["id"]: x for x in old[key]} != {x["id"]: x for x in new[key]}:
                    raise HTTPException(
                        403, "Менять структуру может только администратор"
                    )
            if not {x["id"] for x in old["users"]} <= {x["id"] for x in new["users"]}:
                raise HTTPException(403, "Удаление доступно только администратору")
        return save(c, user["login"], snapshot)


@app.get("/api/export/{fmt}")
def download(
    fmt: Literal["xlsx", "csv"], template: bool = False, actor=Depends(require)
):
    return export(data()["state"], fmt, template)


@app.post("/api/import")
def upload(
    file: UploadFile,
    version: int,
    apply: bool = False,
    overwrite: bool = False,
    create_missing: bool = False,
    actor=Depends(require),
):
    raw = file.file.read(12_000_001)
    if len(raw) > 12_000_000:
        raise HTTPException(413, "Файл больше 12 МБ")
    snapshot = data()
    if snapshot["version"] != version:
        raise HTTPException(409, "Обновите справочник и повторите предпросмотр")
    state, report = prepare(snapshot["state"], raw, file.filename or "")
    if not apply:
        return report
    if any(row["error"] for row in report["rows"]):
        raise HTTPException(422, "Исправьте ошибки в файле")
    if any(report["additions"].values()) and not create_missing:
        raise HTTPException(
            409, "Необходимо подтвердить создание недостающих элементов структуры."
        )
    if not overwrite and any(row["action"] == "Обновление" for row in report["rows"]):
        raise HTTPException(409, "Подтвердите обновление существующих записей")
    try:
        with engine.begin() as c:
            return save(c, actor, Snapshot(version=version, state=state))
    except ValidationError as e:
        raise HTTPException(422, errors(e))


@app.post("/api/backup")
def copy_db(actor=Depends(require)):
    path = backup()
    with engine.begin() as c:
        log(c, actor, "Создана копия " + path.name)
    return {"name": path.name}


app.mount("/", StaticFiles(directory="dist", html=True), name="frontend")
if __name__ == "__main__":
    if bool(os.getenv("TLS_CERT")) != bool(os.getenv("TLS_KEY")):
        raise SystemExit("Для HTTPS укажите TLS_CERT и TLS_KEY")
    uvicorn.run(
        ssl_certfile=os.getenv("TLS_CERT") or None,
        ssl_keyfile=os.getenv("TLS_KEY") or None,
        app=app,
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        proxy_headers=False,
    )

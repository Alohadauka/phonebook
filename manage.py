import getpass
import json
import os
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

from pydantic import ValidationError

from access import Account, create, hasher
from db import admins, engine, get_data, log, sessions, upgrade
from directory import Snapshot, save


def database():
    if engine.dialect.name != "sqlite":
        raise ValueError("Для PostgreSQL используйте pg_dump")
    return Path(engine.url.database).resolve()


def backup():
    source = database()
    if not source.is_file():
        raise ValueError("База не найдена")
    folder = Path("backups")
    folder.mkdir(mode=0o700, exist_ok=True)
    dest = folder / datetime.now().strftime("phone-%Y%m%d-%H%M%S-%f.db")
    with sqlite3.connect(source) as src, sqlite3.connect(dest) as out:
        src.backup(out)
        out.execute("DELETE FROM sessions")
        if out.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
            raise ValueError("Ошибка проверки копии")
    src.close()
    out.close()
    return dest


def restore(path):
    target = database()
    source = Path(path).resolve()
    if not source.is_file() or source == target:
        raise ValueError("Выберите файл резервной копии")
    temp = target.with_suffix(".restoring")
    if temp.exists():
        raise ValueError("Проверьте оставшийся файл .restoring")
    with sqlite3.connect(source) as src:
        if (
            src.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
            or src.execute("PRAGMA foreign_key_check").fetchone()
        ):
            raise ValueError("Копия повреждена")
        if src.execute("SELECT version_num FROM alembic_version").fetchone() not in [
            ("1c276b354cf4",),
            ("24c530b79a02",),
            ("72ef186c41b2",),
        ]:
            raise ValueError("Другая версия схемы")
        for table in [
            "administrators",
            "history",
            "sessions",
            "employees",
            "departments",
            "units",
            "subdivisions",
            "configuration",
        ]:
            src.execute("SELECT * FROM " + table + " LIMIT 1")
        with sqlite3.connect(temp) as out:
            src.backup(out)
            out.execute("DELETE FROM sessions")
        out.close()
    src.close()
    engine.dispose()
    if target.exists():
        print("Предыдущая база:", backup())
    os.replace(temp, target)
    print("Восстановление завершено")


def legacy(path):
    path = Path(path).resolve()
    if not path.is_file():
        raise ValueError("Файл не найден")
    if path.suffix.lower() == ".json":
        state = json.loads(path.read_text(encoding="utf-8-sig"))
    else:
        with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as src:
            state = json.loads(
                src.execute("SELECT data FROM directory WHERE id=1").fetchone()[0]
            )
    with engine.begin() as c:
        data = get_data(c)
        if data["version"] or any(
            data["state"][k] for k in ("units", "users", "departments", "subdivisions")
        ):
            raise ValueError("Перенос разрешён только в чистую базу")
        try:
            save(c, "Консоль", Snapshot(version=0, state=state))
        except ValidationError as e:
            from exchange import errors

            sys.exit("Перенос отменён. " + errors(e))
    print("Перенесено сотрудников:", len(state["users"]))


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "restore":
        restore(sys.argv[2])
        sys.exit()
    upgrade()
    if cmd == "backup":
        print(backup())
    elif cmd == "legacy":
        legacy(sys.argv[2])
    elif cmd in ("admin", "password"):
        login = input("Логин: ").strip().lower()
        name = input("Имя: ").strip() if cmd == "admin" else login
        password = getpass.getpass("Пароль (10–128 символов): ")
        if password != getpass.getpass("Повторите пароль: ") or not password.strip():
            sys.exit("Проверьте пароль")
        try:
            account = Account(
                login=login, displayName=name, password=password, role="admin"
            )
        except ValidationError:
            sys.exit(
                "Проверьте имя, логин (3–40 символов) и длину пароля (10–128 символов)"
            )
        with engine.begin() as c:
            if cmd == "admin":
                create(c, "Консоль", account)
            else:
                if not c.execute(
                    admins.update()
                    .where(admins.c.login == login)
                    .values(passwordHash=hasher.hash(password))
                ).rowcount:
                    sys.exit("Нет такого логина")
                c.execute(sessions.delete().where(sessions.c.login == login))
                log(c, "Консоль", "Смена пароля " + login)
        print("Готово")

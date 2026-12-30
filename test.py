"""Run with .venv/bin/python test.py after building dist."""

import io
import os
import secrets
import tempfile

tmp = tempfile.TemporaryDirectory()
os.environ.update(
    DATABASE_URL="sqlite:///" + tmp.name + "/test.db",
    ALLOWED_NETWORKS="127.0.0.0/8",
    SECURE_COOKIE="0",
)
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import select

from main import Account, admins, app, create, engine, upgrade
from manage import restore

password = secrets.token_urlsafe(24)
login = dict(login="tester", password=password)
upgrade()
with engine.begin() as c:
    create(c, "test", Account(**login, displayName="Тест", role="admin"))
    assert c.scalar(select(admins.c.passwordHash)).startswith("$argon2id$")
with TestClient(app, client=("203.0.113.5", 1234)) as client:
    assert client.get("/api/data").status_code == 403
with TestClient(
    app, client=("127.0.0.1", 1234), headers={"x-directory": "1"}
) as client:

    def ok(r):
        assert r.is_success, (r.status_code, r.text[:500])
        return r.json()

    def data():
        return ok(client.get("/api/data"))

    def put(d):
        return client.put("/api/data", json=d)

    assert client.get("/api/data").status_code == 403
    assert put({}).status_code == 403
    for route in ["accounts", "history", "export/csv"]:
        assert client.get("/api/" + route).status_code == 403
    assert client.post("/api/backup").status_code == 403
    ok(client.post("/api/login", json=login))
    ok(
        client.post(
            "/api/accounts", json={**login, "login": "other", "displayName": "Имя"}
        )
    )
    assert len(ok(client.get("/api/accounts"))) == 2
    ok(client.delete("/api/accounts/other"))
    assert client.delete("/api/accounts/tester").status_code == 403
    d = data()
    d["state"].update(
        units=[dict(id="u", name="Часть")],
        subdivisions=[dict(id="s", unitId="u", name="Связь")],
        departments=[dict(id="d", name="Отдел")],
    )
    ok(put(d))
    assert put(d).status_code == 409
    d = data()
    p = dict(
        lastName="Петров",
        firstName="Иван",
        position="Инженер",
        unitId="u",
        subdivisionId="s",
        departmentId="d",
        internalPhone="00-20",
        mobilePhone="+7 (999) 111-22-33",
        rank="Капитан",
        id="a",
    )
    d["state"]["users"].append(p)
    ok(put(d))
    d = data()
    d["state"]["users"].append({**p, "id": "b"})
    assert put(d).status_code == 422
    assert len(data()["state"]["users"]) == 1

    assert (
        client.put("/api/accounts/tester", json={"role": "viewer"}).status_code == 403
    )
    assert client.patch("/api/site", json={"font": "arbitrary"}).status_code == 422
    ok(client.patch("/api/site", json={"font": "Roboto"}))
    with TestClient(
        app, client=("127.0.0.1", 1235), headers={"x-directory": "1"}
    ) as member:
        assert member.get("/api/data").status_code == 403
        reg = {**login, "login": "user2", "displayName": "Тест 2"}
        assert (
            member.post("/api/register", json={**reg, "role": "admin"}).status_code
            == 422
        )
        ok(member.post("/api/register", json=reg))
        assert ok(member.get("/api/me"))["role"] == "pending"
        assert member.get("/api/accounts").status_code == 403
        assert (
            member.put("/api/accounts/user2", json={"role": "admin"}).status_code == 403
        )
        assert member.post("/api/register", json=reg).status_code == 409
        assert member.get("/api/data").status_code == 403
        ok(client.put("/api/accounts/user2", json={"role": "viewer"}))
        d = ok(member.get("/api/data"))
        assert ok(member.get("/api/me"))["font"] == "Roboto"
        assert member.put("/api/data", json=d).status_code == 403
        ok(client.put("/api/accounts/user2", json={"role": "editor"}))
        for collection in ("units", "subdivisions", "departments"):
            change = data()
            entries = change["state"][collection]
            entries.append({**entries[0], "id": "other", "name": "Дополнительная"})
            assert member.put("/api/data", json=change).status_code == 403
            entries.pop()
            entries[0]["name"] = "Переименование"
            assert member.put("/api/data", json=change).status_code == 403
        d["state"]["users"][0]["room"] = "42"
        ok(member.put("/api/data", json=d))
        d = data()
        d["state"]["users"] = []
        assert member.put("/api/data", json=d).status_code == 403
        assert member.patch("/api/site", json={"guest": True}).status_code == 403
        assert member.get("/api/accounts").status_code == 403
        ok(client.put("/api/accounts/user2", json={"role": "blocked"}))
        assert member.get("/api/data").status_code == 403

    def upload(raw, fmt, apply=False, overwrite=False, create_missing=False):
        return client.post(
            "/api/import",
            params=dict(
                version=data()["version"],
                apply=apply,
                overwrite=overwrite,
                create_missing=create_missing,
            ),
            files={"file": ("test." + fmt, raw)},
        )

    for fmt in ["xlsx", "csv"]:
        raw = client.get("/api/export/" + fmt).content
        row = ok(upload(raw, fmt))["rows"][0]
        assert row["action"] == "Без изменений" and not row["error"], row
    raw = raw.replace("Инженер".encode(), "Директор".encode())
    assert upload(raw, "csv", True).status_code == 409
    ok(upload(raw, "csv", True, True))
    assert data()["state"]["users"][0]["position"] == "Директор"
    book = load_workbook(
        io.BytesIO(client.get("/api/export/xlsx?template=true").content)
    )
    row = ["", "Попов", "Илья", "", "Майор", "Юрист", "Часть", "Связь", "Отдел", "0011"]
    book.active.append(row)
    buf = io.BytesIO()
    book.save(buf)
    ok(upload(buf.getvalue(), "xlsx", True))
    book.active.append(row)
    buf = io.BytesIO()
    book.save(buf)
    report = ok(upload(buf.getvalue(), "xlsx"))
    assert report["rows"][1]["error"] and report["rows"][1]["line"] == 3
    assert upload(buf.getvalue(), "xlsx", True, True).status_code == 422
    assert len(data()["state"]["users"]) == 2
    assert ok(client.get("/api/history"))
    cwd = os.getcwd()
    os.chdir(tmp.name)
    path = ok(client.post("/api/backup"))["name"]
    d = data()
    d["state"]["users"] = []
    ok(put(d))
    assert not data()["state"]["users"]
    restore("backups/" + path)
    assert client.get("/api/data").status_code == 403
    ok(client.post("/api/login", json=login))
    assert len(data()["state"]["users"]) == 2
    os.chdir(cwd)

    before = data()
    book = load_workbook(
        io.BytesIO(client.get("/api/export/xlsx?template=true").content)
    )
    for person, unit in [("Сидоров", 97638), ("Акимов", " 97638 "), ("Белов", "22222")]:
        book.active.append(
            [
                "",
                person,
                "Илья",
                "",
                "Майор",
                "Юрист",
                unit,
                "Штаб" if person != "Акимов" else " штаб ",
                "Отдел  2",
                "0011",
            ]
        )
    buf = io.BytesIO()
    book.save(buf)
    raw = buf.getvalue()
    report = ok(upload(raw, "xlsx"))
    plan = report["additions"]
    assert [i["name"] for i in plan["units"]] == ["97638", "22222"]
    assert [i["unit"] for i in plan["subdivisions"]] == ["97638", "22222"]
    assert [i["name"] for i in plan["departments"]] == ["Отдел 2"]
    assert data() == before
    assert upload(raw, "xlsx", True, True).status_code == 409
    book.active.append(
        [
            "",
            "Сидоров",
            "Илья",
            "",
            "Майор",
            "Юрист",
            "97638",
            "Штаб",
            "Отдел 2",
            "0011",
        ]
    )
    book.active.append(
        ["", "Петров", "Илья", "", "Майор", "Юрист", "99999", "", "", "0011"]
    )
    buf = io.BytesIO()
    book.save(buf)
    errors = ok(upload(buf.getvalue(), "xlsx"))["rows"]
    assert "Дубликат" in errors[-2]["error"] and "Подразделение" in errors[-1]["error"]
    assert upload(buf.getvalue(), "xlsx", True, True, True).status_code == 422
    assert data() == before
    ok(upload(raw, "xlsx", True, create_missing=True))
    state = data()["state"]
    unit_id = next(i["id"] for i in state["units"] if i["name"] == "97638")
    sub_id = next(i["id"] for i in state["subdivisions"] if i["unitId"] == unit_id)
    assert (
        len(
            [
                u
                for u in state["users"]
                if u["unitId"] == unit_id and u["subdivisionId"] == sub_id
            ]
        )
        == 2
    )
    repeat = ok(upload(raw, "xlsx"))
    assert not any(repeat["additions"].values())
    assert all(
        r["action"] == "Без изменений" and not r["error"] for r in repeat["rows"]
    )
print("API, database, permissions, XLSX, CSV, backup, restore OK")

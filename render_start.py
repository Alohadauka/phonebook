import os

scheme, _, address = os.environ["DATABASE_URL"].partition("://")
if scheme not in ("postgres", "postgresql") or not address:
    raise SystemExit("PostgreSQL required")
os.environ["DATABASE_URL"] = "postgresql+psycopg://" + address
os.environ["SECURE_COOKIE"] = "1"
password = os.environ.pop("INITIAL_ADMIN_PASSWORD", "")

from access import Account, create
from db import admins, engine, upgrade
import sqlalchemy as sa
import uvicorn

upgrade()
with engine.begin() as conn:
    if not conn.scalar(sa.select(sa.func.count()).select_from(admins)):
        if len(password.strip()) < 16 or len(password) > 128:
            raise SystemExit("Set INITIAL_ADMIN_PASSWORD to 16-128 characters")
        create(conn, "admin", Account(login="admin", password=password,
                                      displayName="Admin", role="admin"))
del password
uvicorn.run("main:app", host="0.0.0.0", port=int(os.environ["PORT"]),
            proxy_headers=False)

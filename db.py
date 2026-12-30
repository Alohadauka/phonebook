import os
import time

import sqlalchemy as sa
from dotenv import load_dotenv

load_dotenv()
engine = sa.create_engine(os.getenv("DATABASE_URL", "sqlite:///phonebook.db"))
if engine.dialect.name == "sqlite":

    @sa.event.listens_for(engine, "connect")
    def sqlite_config(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=10000")
        conn.isolation_level = None

    @sa.event.listens_for(engine, "begin")
    def begin(conn):
        conn.exec_driver_sql("BEGIN")


meta = sa.MetaData()


def col(name, kind=sa.Text, *args, **kw):
    return sa.Column(name, kind, *args, nullable=False, **kw)


def key(name="id"):
    return col(name, primary_key=True)


def ref(name, table):
    return col(name, sa.Text, sa.ForeignKey(table + ".id"))


admins = sa.Table(
    "administrators",
    meta,
    key("login"),
    col("displayName"),
    col("passwordHash"),
    col("role", server_default="pending"),
)
site = sa.Table(
    "site_options",
    meta,
    col("id", sa.Integer, primary_key=True),
    col("font"),
)
sessions = sa.Table(
    "sessions",
    meta,
    key("digest"),
    col("login", sa.Text, sa.ForeignKey("administrators.login", ondelete="CASCADE")),
    col("expires", sa.BigInteger),
)
audit = sa.Table(
    "history",
    meta,
    col("id", sa.Integer, primary_key=True),
    col("at", sa.BigInteger),
    col("actor"),
    col("action"),
)
config = sa.Table(
    "configuration",
    meta,
    col("id", sa.Integer, primary_key=True),
    col("version", sa.Integer),
    col("systemName"),
    col("organization"),
)
units = sa.Table("units", meta, key(), col("name"))
departments = sa.Table("departments", meta, key(), col("name"))
subs = sa.Table("subdivisions", meta, key(), col("name"), ref("unitId", "units"))
employees = sa.Table(
    "employees",
    meta,
    key(),
    ref("unitId", "units"),
    ref("subdivisionId", "subdivisions"),
    sa.Column("departmentId", sa.Text, sa.ForeignKey("departments.id")),
    *[
        col(n)
        for n in "lastName firstName middleName rank position internalPhone cityPhone mobilePhone email room photo notes".split()
    ],
    col("createdAt", sa.BigInteger),
    col("updatedAt", sa.BigInteger),
)
tables = {
    "units": units,
    "departments": departments,
    "subdivisions": subs,
    "users": employees,
}


def now():
    return int(time.time() * 1000)


def log(c, who, what):
    c.execute(audit.insert().values(at=now(), actor=who, action=what))


def get_data(c):
    cfg = dict(c.execute(sa.select(config)).mappings().one())
    cfg.pop("id")
    version = cfg.pop("version")
    state = {
        name: [dict(row) for row in c.execute(sa.select(t)).mappings()]
        for name, t in tables.items()
    }
    for u in state["users"]:
        u["departmentId"] = u["departmentId"] or ""
    return dict(version=version, state=dict(**state, settings=cfg))


def upgrade():
    from alembic import command
    from alembic.config import Config

    command.upgrade(Config("alembic.ini"), "head")
    with engine.begin() as c:
        if not c.scalar(sa.select(config.c.id)):
            c.execute(
                config.insert().values(
                    id=1,
                    version=0,
                    systemName="Телефонный справочник",
                    organization="Воинская часть",
                )
            )


activity = sa.Table(
    "directory_activity", meta,
    col("day", sa.Date, primary_key=True),
    key("kind"), key("subject"), col("hits", sa.Integer),
)

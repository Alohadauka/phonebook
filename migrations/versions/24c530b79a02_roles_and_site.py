"""Сохранить прежних администраторов и настройки доступа при обновлении."""

from alembic import op
import sqlalchemy as sa

revision = "24c530b79a02"
down_revision = "1c276b354cf4"


def upgrade():
    op.add_column(
        "administrators",
        sa.Column("role", sa.Text(), nullable=False, server_default="pending"),
    )
    op.execute("UPDATE administrators SET role='admin'")
    site = op.create_table(
        "site_options",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("font", sa.Text(), nullable=False),
    )
    op.bulk_insert(site, [dict(id=1, font="Manrope")])


def downgrade():
    # Prevent an older version treating limited accounts as administrators.
    count = op.get_bind().scalar(
        sa.text("SELECT COUNT(*) FROM administrators WHERE role <> 'admin'")
    )
    if count:
        raise RuntimeError(
            "Откат невозможен при наличии неадминистративных учётных записей"
        )
    op.drop_table("site_options")
    op.drop_column("administrators", "role")

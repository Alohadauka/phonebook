"""Daily unique visitors and aggregate card views."""
from alembic import op
import sqlalchemy as sa

revision = "72ef186c41b2"
down_revision = "24c530b79a02"


def upgrade():
    op.create_table(
        "directory_activity",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("kind", sa.Text(), primary_key=True),
        sa.Column("subject", sa.Text(), primary_key=True),
        sa.Column("hits", sa.Integer(), nullable=False),
    )


def downgrade():
    op.drop_table("directory_activity")

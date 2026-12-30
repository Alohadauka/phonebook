from alembic import context
from db import engine, meta

with engine.begin() as conn:
    context.configure(connection=conn, target_metadata=meta, render_as_batch=True)
    context.run_migrations()

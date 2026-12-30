FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
COPY requirements.txt .
RUN --mount=type=secret,id=pip_ca if [ -f /run/secrets/pip_ca ]; then export PIP_CERT=/run/secrets/pip_ca; fi; pip install --no-cache-dir -r requirements.txt
RUN mkdir -p /app/data/backups && chown -R 10001:10001 /app/data && ln -s /app/data/backups /app/backups
COPY access.py db.py directory.py exchange.py main.py manage.py alembic.ini ./
COPY migrations/ migrations/
COPY dist/ dist/
RUN chmod -R a+rX /app
USER 10001:10001
EXPOSE 8000
CMD ["python", "main.py"]

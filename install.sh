#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
if [ ! -f .env ]; then cp .env.example .env; fi
.venv/bin/python manage.py init
echo 'Установка завершена. Для создания администратора выполните .venv/bin/python manage.py admin'

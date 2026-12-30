@echo off
cd /d "%~dp0"
docker compose up -d --no-build --wait
if errorlevel 1 goto failed
docker compose exec app python manage.py admin
:failed
pause

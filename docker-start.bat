@echo off
cd /d "%~dp0"
docker compose up -d --no-build --wait
if errorlevel 1 goto failed
start "" "http://127.0.0.1:8000/"
exit /b 0
:failed
pause
exit /b 1

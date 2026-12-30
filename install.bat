@echo off
setlocal
cd /d "%~dp0"
py -3.12 -m venv .venv || goto failed
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto failed
if not exist .env copy .env.example .env
.venv\Scripts\python.exe manage.py init || goto failed
echo OK
pause
exit /b 0
:failed
pause
exit /b 1

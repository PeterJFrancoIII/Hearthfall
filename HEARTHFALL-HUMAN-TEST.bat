@echo off
setlocal
cd /d "%~dp0"
echo Starting Hearthfall...
start "" http://127.0.0.1:5173
call npm run dev -- --host 127.0.0.1
echo.
echo Hearthfall server stopped. Press any key to close this window.
pause >nul

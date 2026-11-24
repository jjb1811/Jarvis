@echo off
title Jarvis Launcher
cd /d "%~dp0"

:: ---------------------------------------------------------------
:: Clean Jarvis launcher for Windows
:: - Starts backend + frontend minimized
:: - Opens only the browser HUD
:: - Leaves at most one small console (this one) which auto-closes
:: ---------------------------------------------------------------

echo Starting Jarvis...

:: Optional: pull latest (comment out the next 3 lines if you don't want auto-update)
where git >nul 2>&1
if %errorlevel%==0 (
  git pull --quiet 2>nul
)

:: Make sure Ollama is running (starts minimized if not already up)
tasklist /FI "IMAGENAME eq ollama.exe" 2>NUL | find /I /N "ollama.exe">NUL
if "%ERRORLEVEL%"=="1" (
  start "Ollama" /min "" ollama serve
  timeout /t 2 /nobreak >nul
)

:: Start backend (minimized)
start "Jarvis Backend" /min cmd /c "uv run jarvis serve --port 8000"

:: Give backend a moment to come up
timeout /t 4 /nobreak >nul

:: Start frontend (minimized)
start "Jarvis Frontend" /min cmd /c "cd frontend && npm run dev -- --host 127.0.0.1 --port 5173"

:: Wait for frontend to be ready, then open browser only
timeout /t 6 /nobreak >nul
start "" "http://127.0.0.1:5173"

echo.
echo Jarvis is starting. The HUD should open in your browser shortly.
echo You can close this window.
timeout /t 3 /nobreak >nul
exit

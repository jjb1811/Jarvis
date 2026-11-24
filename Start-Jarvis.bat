@echo off
title Jarvis Launcher
cd /d "%~dp0"

echo ========================================
echo   JARVIS LAUNCHER
echo ========================================
echo.

echo [1/5] Pulling latest code...
where git >nul 2>&1
if %errorlevel%==0 (
  git pull
) else (
  echo git not found - skipping pull
)
echo.

echo [2/5] Checking Ollama...
tasklist /FI "IMAGENAME eq ollama.exe" 2>NUL | find /I /N "ollama.exe">NUL
if "%ERRORLEVEL%"=="1" (
  echo Starting Ollama...
  start "Ollama" /min "" ollama serve
  timeout /t 2 /nobreak >nul
) else (
  echo Ollama already running.
)
echo.

echo [3/5] Starting backend on port 8000...
start "Jarvis Backend" cmd /k "uv run jarvis serve --port 8000"
timeout /t 5 /nobreak >nul
echo.

echo [4/5] Starting frontend on port 5173...
start "Jarvis Frontend" cmd /k "cd frontend && npm run dev -- --host 127.0.0.1 --port 5173"
echo.
echo Waiting 10 seconds for frontend to compile...
timeout /t 10 /nobreak >nul
echo.

echo [5/5] Opening browser...
start "" "http://127.0.0.1:5173"
echo.
echo ========================================
echo   Done. Keep the Backend and Frontend
echo   windows open while using Jarvis.
echo ========================================
echo.
echo If the page is still blank:
echo   1. Look at the "Jarvis Frontend" window for red errors
echo   2. In the browser press F12 - Console tab - look for red text
echo.
pause

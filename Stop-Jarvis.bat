@echo off
title Stop Jarvis
echo Stopping Jarvis processes...

:: Kill common Jarvis-related processes (safe - only matches our titles / typical ports)
taskkill /FI "WINDOWTITLE eq Jarvis Backend*" /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq Jarvis Frontend*" /F >nul 2>&1

:: Also kill any lingering node / uv processes that are clearly the frontend/backend
:: (optional - uncomment if you want more aggressive cleanup)
:: taskkill /IM node.exe /F >nul 2>&1
:: taskkill /IM uv.exe /F >nul 2>&1

echo Done. You can close this window.
timeout /t 2 /nobreak >nul

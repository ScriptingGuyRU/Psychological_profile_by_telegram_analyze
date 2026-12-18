@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist exports (
  mkdir exports
  echo Создана папка exports. Положите туда JSON-экспорты Telegram и запустите prepare.bat ещё раз.
  pause
  exit /b 1
)
if "%~1"=="" (
  node scripts\prepare.js exports
) else (
  node scripts\prepare.js exports --owner "%~1"
)
pause

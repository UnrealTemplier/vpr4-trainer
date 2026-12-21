@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0build"

where python >nul 2>&1
if not errorlevel 1 (
  start "" cmd /c "python -m http.server 8765"
  timeout /t 2 /nobreak >nul
  start "" http://localhost:8765
  exit /b 0
)

where py >nul 2>&1
if not errorlevel 1 (
  start "" cmd /c "py -m http.server 8765"
  timeout /t 2 /nobreak >nul
  start "" http://localhost:8765
  exit /b 0
)

where npx >nul 2>&1
if not errorlevel 1 (
  start "" cmd /c "npx serve -l 8765"
  timeout /t 3 /nobreak >nul
  start "" http://localhost:8765
  exit /b 0
)

echo Python не найден. Для запуска нужен Python 3 или Node.js с npx.
echo Установите Python 3 и запустите этот файл ещё раз.
pause
exit /b 1

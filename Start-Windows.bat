@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1

set "ADDRESS=127.0.0.1:8765"
if defined VPR4_ADDR set "ADDRESS=%VPR4_ADDR%"
set "SERVER="
if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "SERVER=%~dp0bin\vpr4-trainer-server-windows-amd64.exe"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "SERVER=%~dp0bin\vpr4-trainer-server-windows-arm64.exe"
if not defined SERVER (
  echo Для этого процессора нет готового исполняемого сервера.>&2
  exit /b 1
)
if not exist "%SERVER%" (
  echo Исполняемый локальный сервер не найден: %SERVER%>&2
  echo Соберите файлы на компьютере с Go командой: src\scripts\build-server.bat>&2
  exit /b 1
)

"%SERVER%" -build "%~dp0src\scripts\build.bat" -dir "%~dp0build" -addr "%ADDRESS%" -open -wait-enter
exit /b %errorlevel%

@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1

set "ADDRESS=127.0.0.1:8765"
if defined VPR4_ADDR set "ADDRESS=%VPR4_ADDR%"
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
set "TARGET="
set "SERVER="
if /i "%ARCH%"=="AMD64" set "TARGET=windows/amd64"
if /i "%ARCH%"=="AMD64" set "SERVER=%~dp0bin\vpr4-trainer-server-windows-amd64.exe"
if /i "%ARCH%"=="ARM64" set "TARGET=windows/arm64"
if /i "%ARCH%"=="ARM64" set "SERVER=%~dp0bin\vpr4-trainer-server-windows-arm64.exe"
if not defined TARGET (
  echo Для этого процессора нет поддерживаемой сборки сервера.>&2
  exit /b 1
)

set "BUILD_SCRIPT=%~dp0src\scripts\build-server.bat"
if not exist "%BUILD_SCRIPT%" (
  echo Скрипт сборки сервера не найден: %BUILD_SCRIPT%>&2
  exit /b 1
)
where go >nul 2>nul
if errorlevel 1 (
  echo Для сборки нужен Go. Установите Go или запустите готовый исполняемый файл из каталога bin.>&2
  exit /b 1
)

echo Собираю локальный сервер для %TARGET%.
call "%BUILD_SCRIPT%" "%TARGET%"
if errorlevel 1 (
  echo Не удалось собрать локальный сервер для %TARGET%.>&2
  exit /b 1
)
if not exist "%SERVER%" (
  echo Исполняемый локальный сервер не найден после сборки: %SERVER%>&2
  exit /b 1
)

"%SERVER%" -addr "%ADDRESS%" -open -wait-enter
exit /b %errorlevel%

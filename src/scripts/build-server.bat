@echo off
setlocal
chcp 65001 >nul

for %%I in ("%~dp0..\..") do set "PROJECT_DIR=%%~fI"
set "OUTPUT_DIR=%PROJECT_DIR%\bin"
if not exist "%OUTPUT_DIR%" (
  mkdir "%OUTPUT_DIR%"
  if errorlevel 1 exit /b 1
)

call "%PROJECT_DIR%\src\scripts\build.bat"
if errorlevel 1 (
  echo Не удалось собрать статическую версию приложения.>&2
  exit /b 1
)

set "EMBED_DIR=%PROJECT_DIR%\src\server\web"
if exist "%EMBED_DIR%\" (
  rmdir /s /q "%EMBED_DIR%"
  if errorlevel 1 exit /b 1
)
mkdir "%EMBED_DIR%"
if errorlevel 1 exit /b 1
robocopy "%PROJECT_DIR%\build" "%EMBED_DIR%" /E /NFL /NDL /NJH /NJS /NC /NS /NP /R:0 /W:0 >nul
if errorlevel 8 (
  echo Не удалось подготовить встроенные ресурсы.>&2
  exit /b 1
)
type nul > "%EMBED_DIR%\.gitkeep"

if "%~1"=="" (
  echo Собираю сервер для всех целевых платформ.
  for %%T in (linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64 windows/arm64) do (
    call :build_one %%T
    if errorlevel 1 exit /b 1
  )
) else (
  call :build_one "%~1"
  if errorlevel 1 exit /b 1
)

echo Исполняемые файлы сервера собраны в каталог: %OUTPUT_DIR%
exit /b 0

:build_one
set "TARGET=%~1"
set "GOOS="
set "GOARCH="
for /f "tokens=1,2 delims=/" %%A in ("%TARGET%") do (
  set "GOOS=%%A"
  set "GOARCH=%%B"
)
if /i not "%TARGET%"=="linux/amd64" if /i not "%TARGET%"=="linux/arm64" if /i not "%TARGET%"=="darwin/amd64" if /i not "%TARGET%"=="darwin/arm64" if /i not "%TARGET%"=="windows/amd64" if /i not "%TARGET%"=="windows/arm64" (
  echo Неподдерживаемая цель сборки: %TARGET%
  echo Используйте формат операционная система/архитектура, например linux/amd64.
  exit /b 2
)
set "OUTPUT=%OUTPUT_DIR%\vpr4-trainer-server-%GOOS%-%GOARCH%"
if /i "%GOOS%"=="windows" set "OUTPUT=%OUTPUT%.exe"
echo Собираю сервер для %GOOS%/%GOARCH%: %OUTPUT%
cd /d "%PROJECT_DIR%" || exit /b 1
set "CGO_ENABLED=0"
go build -trimpath -ldflags="-s -w" -o "%OUTPUT%" ./src/server
if errorlevel 1 (
  echo Не удалось собрать сервер.>&2
  exit /b 1
)
exit /b 0

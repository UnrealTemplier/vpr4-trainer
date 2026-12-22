@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1

if not "%~1"=="--child" (
  start "" cmd /c ""%~dp0Start-Windows.bat" --child"
  if errorlevel 1 (
    echo Не удалось открыть окно терминала.
    call :wait_for_enter
    exit /b 1
  )
  exit /b 0
)

call "%~dp0src\scripts\build.bat"
if errorlevel 1 (
  echo Не удалось собрать приложение.
  call :wait_for_enter
  exit /b 1
)

set "ADDRESS=127.0.0.1:8765"
if defined VPR4_ADDR set "ADDRESS=%VPR4_ADDR%"
set "SERVER="
if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "SERVER=%~dp0bin\vpr4-trainer-server-windows-amd64.exe"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "SERVER=%~dp0bin\vpr4-trainer-server-windows-arm64.exe"
if not defined SERVER (
  echo Для этого процессора нет готового исполняемого сервера.
  call :wait_for_enter
  exit /b 1
)
if not exist "%SERVER%" (
  echo Исполняемый локальный сервер не найден: %SERVER%
  echo Соберите файлы на компьютере с Go командой: src\scripts\build-server.bat
  call :wait_for_enter
  exit /b 1
)

"%SERVER%" -dir "%~dp0build" -addr "%ADDRESS%" -open -wait-enter
if errorlevel 1 goto server_error
exit /b 0

:server_error
echo Локальный сервер завершился с ошибкой.
call :wait_for_enter
exit /b 1

:wait_for_enter
echo Нажмите Enter, чтобы закрыть окно.
set "ANSWER="
set /p "ANSWER="
exit /b 0

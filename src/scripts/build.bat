@echo off
setlocal
chcp 65001 >nul

for %%I in ("%~dp0..\..") do set "PROJECT_DIR=%%~fI"
set "SRC_DIR=%PROJECT_DIR%\src"
set "BUILD_DIR=%PROJECT_DIR%\build"

if not exist "%SRC_DIR%\index.html" goto missing
if not exist "%SRC_DIR%\qa-runner.html" goto missing
if not exist "%SRC_DIR%\qa-cli.mjs" goto missing
if not exist "%SRC_DIR%\css" goto missing
if not exist "%SRC_DIR%\js" goto missing
if not exist "%SRC_DIR%\config" goto missing
if not exist "%SRC_DIR%\data" goto missing

if not exist "%BUILD_DIR%" (
  mkdir "%BUILD_DIR%"
  if errorlevel 1 goto error
)

for %%D in (css js config data audio tests scripts) do (
  if exist "%BUILD_DIR%\%%D\" (
    rmdir /s /q "%BUILD_DIR%\%%D"
    if errorlevel 1 goto error
  )
)
for %%F in (index.html qa-runner.html qa-cli.mjs) do (
  if exist "%BUILD_DIR%\%%F" (
    del /q "%BUILD_DIR%\%%F"
    if errorlevel 1 goto error
  )
)

copy /y "%SRC_DIR%\index.html" "%BUILD_DIR%\index.html" >nul
if errorlevel 1 goto error
copy /y "%SRC_DIR%\qa-runner.html" "%BUILD_DIR%\qa-runner.html" >nul
if errorlevel 1 goto error
copy /y "%SRC_DIR%\qa-cli.mjs" "%BUILD_DIR%\qa-cli.mjs" >nul
if errorlevel 1 goto error

for %%D in (css js config data) do (
  robocopy "%SRC_DIR%\%%D" "%BUILD_DIR%\%%D" /E /NFL /NDL /NJH /NJS /NC /NS /NP /R:0 /W:0 >nul
  if errorlevel 8 goto error
)
if exist "%SRC_DIR%\audio\" (
  robocopy "%SRC_DIR%\audio" "%BUILD_DIR%\audio" /E /NFL /NDL /NJH /NJS /NC /NS /NP /R:0 /W:0 >nul
  if errorlevel 8 goto error
)

if not exist "%BUILD_DIR%\index.html" goto error
if not exist "%BUILD_DIR%\js\app.js" goto error
if not exist "%BUILD_DIR%\config\math-vpr2027.json" goto error
if not exist "%BUILD_DIR%\config\russian-vpr2027.json" goto error
if not exist "%BUILD_DIR%\data\russian\variants-part1.json" goto error
if not exist "%BUILD_DIR%\data\russian\variants-part2.json" goto error
if not exist "%BUILD_DIR%\data\russian\drills-bank.json" goto error

echo Сборка завершена: %BUILD_DIR%
exit /b 0

:missing
echo Отсутствует обязательный элемент src. >&2
exit /b 1

:error
echo Не удалось собрать приложение. >&2
exit /b 1

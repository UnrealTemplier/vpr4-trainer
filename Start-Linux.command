#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR=$(cd -- "$(dirname -- "$0")" && pwd) || exit 1

case "$(uname -s):$(uname -m)" in
  Linux:x86_64|Linux:amd64)
    TARGET="linux/amd64"
    SERVER_NAME="vpr4-trainer-server-linux-amd64"
    ;;
  Linux:aarch64|Linux:arm64)
    TARGET="linux/arm64"
    SERVER_NAME="vpr4-trainer-server-linux-arm64"
    ;;
  Darwin:x86_64|Darwin:amd64)
    TARGET="darwin/amd64"
    SERVER_NAME="vpr4-trainer-server-darwin-amd64"
    ;;
  Darwin:arm64|Darwin:aarch64)
    TARGET="darwin/arm64"
    SERVER_NAME="vpr4-trainer-server-darwin-arm64"
    ;;
  *)
    printf 'Для этой операционной системы и архитектуры нет поддерживаемой сборки сервера.\n' >&2
    exit 1
    ;;
esac

BUILD_SCRIPT="$PROJECT_DIR/src/scripts/build-server.sh"
if [[ ! -f "$BUILD_SCRIPT" ]]; then
  printf 'Скрипт сборки сервера не найден: %s\n' "$BUILD_SCRIPT" >&2
  exit 1
fi
if ! command -v go >/dev/null 2>&1; then
  printf 'Для сборки нужен Go. Установите Go или запустите готовый исполняемый файл из каталога bin.\n' >&2
  exit 1
fi

printf 'Собираю локальный сервер для %s.\n' "$TARGET"
if ! bash "$BUILD_SCRIPT" "$TARGET"; then
  printf 'Не удалось собрать локальный сервер для %s.\n' "$TARGET" >&2
  exit 1
fi

SERVER="$PROJECT_DIR/bin/$SERVER_NAME"
if [[ ! -x "$SERVER" ]]; then
  printf 'Исполняемый локальный сервер не найден после сборки: %s\n' "$SERVER" >&2
  exit 1
fi

ADDRESS="${VPR4_ADDR:-127.0.0.1:8765}"
exec "$SERVER" -addr "$ADDRESS" -open -wait-enter

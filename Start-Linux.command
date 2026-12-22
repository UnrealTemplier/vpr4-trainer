#!/usr/bin/env bash
set -u

PROJECT_DIR=$(cd -- "$(dirname -- "$0")" && pwd) || exit 1

case "$(uname -s):$(uname -m)" in
  Linux:x86_64|Linux:amd64)
    SERVER_NAME="vpr4-trainer-server-linux-amd64"
    ;;
  Linux:aarch64|Linux:arm64)
    SERVER_NAME="vpr4-trainer-server-linux-arm64"
    ;;
  Darwin:x86_64|Darwin:amd64)
    SERVER_NAME="vpr4-trainer-server-darwin-amd64"
    ;;
  Darwin:arm64|Darwin:aarch64)
    SERVER_NAME="vpr4-trainer-server-darwin-arm64"
    ;;
  *)
    printf 'Для этой операционной системы и архитектуры нет готового исполняемого сервера.\n' >&2
    exit 1
    ;;
esac

SERVER="$PROJECT_DIR/bin/$SERVER_NAME"
if [[ ! -x "$SERVER" ]]; then
  printf 'Исполняемый локальный сервер не найден: %s\n' "$SERVER" >&2
  printf 'Соберите файлы на компьютере с Go командой: bash %s/src/scripts/build-server.sh\n' "$PROJECT_DIR" >&2
  exit 1
fi

ADDRESS="${VPR4_ADDR:-127.0.0.1:8765}"
exec "$SERVER" -build "$PROJECT_DIR/src/scripts/build.sh" -dir "$PROJECT_DIR/build" -addr "$ADDRESS" -open -wait-enter

#!/usr/bin/env bash
set -u

cd -- "$(dirname -- "$0")/build"
PORT=8765
SERVER_PID=""

cleanup() {
  if [[ -n "$SERVER_PID" ]]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

open_browser() {
  if [[ "$OSTYPE" == darwin* ]] && command -v open >/dev/null 2>&1; then
    open "http://localhost:$PORT" >/dev/null 2>&1 &
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "http://localhost:$PORT" >/dev/null 2>&1 &
  else
    printf 'Открой в браузере: http://localhost:%s\n' "$PORT"
  fi
}

start_server() {
  "$@" >/tmp/vpr4-trainer-server.log 2>&1 &
  SERVER_PID=$!
  sleep 1
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    printf 'Не удалось запустить локальный сервер. Подробности: /tmp/vpr4-trainer-server.log\n' >&2
    return 1
  fi
  open_browser
  wait "$SERVER_PID"
}

if command -v python3 >/dev/null 2>&1; then
  start_server python3 -m http.server "$PORT"
  exit $?
fi

if command -v python >/dev/null 2>&1; then
  start_server python -m http.server "$PORT"
  exit $?
fi

if command -v npx >/dev/null 2>&1; then
  start_server npx serve -l "$PORT"
  exit $?
fi

printf 'Python не найден. Для запуска нужен Python 3 или Node.js с npx.\n' >&2
printf 'Установите Python 3 и запустите этот файл ещё раз.\n' >&2
exit 1

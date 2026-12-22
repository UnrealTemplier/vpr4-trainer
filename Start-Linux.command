#!/usr/bin/env bash
set -u

PROJECT_DIR=$(cd -- "$(dirname -- "$0")" && pwd) || exit 1

wait_for_enter_to_close() {
  printf 'Нажмите Enter, чтобы закрыть окно.\n' >&2
  read -r _ || true
}

open_terminal() {
  local script=$1
  if [[ "$(uname -s)" == Darwin ]]; then
    if command -v osascript >/dev/null 2>&1; then
      local quoted
      quoted=$(printf '%q' "$script")
      osascript -e "tell application \"Terminal\" to do script \"bash $quoted --child\"" >/dev/null 2>&1
      return $?
    fi
    return 1
  fi

  local terminal=()
  local terminal_name=""
  local config_home="${XDG_CONFIG_HOME:-$HOME/.config}"
  local key value
  if [[ "${XDG_CURRENT_DESKTOP:-}" == *KDE* || "${XDG_CURRENT_DESKTOP:-}" == *plasma* ]]; then
    if [[ -r "$config_home/kdeglobals" ]]; then
      while IFS='=' read -r key value; do
        if [[ "$key" == "TerminalApplication" ]]; then
          terminal_name=${value//$'\r'/}
          break
        fi
      done < "$config_home/kdeglobals"
    fi
  fi

  if [[ -n "$terminal_name" ]] && command -v "$terminal_name" >/dev/null 2>&1; then
    case "${terminal_name##*/}" in
      alacritty|konsole|xterm)
        terminal=("$terminal_name" -e)
        ;;
      xfce4-terminal)
        terminal=("$terminal_name" -x)
        ;;
      *)
        terminal=("$terminal_name" --)
        ;;
    esac
  elif command -v xdg-terminal-exec >/dev/null 2>&1; then
    terminal=(xdg-terminal-exec)
  elif command -v gnome-terminal >/dev/null 2>&1; then
    terminal=(gnome-terminal --)
  elif command -v kgx >/dev/null 2>&1; then
    terminal=(kgx --)
  elif command -v alacritty >/dev/null 2>&1; then
    terminal=(alacritty -e)
  elif command -v konsole >/dev/null 2>&1; then
    terminal=(konsole -e)
  elif command -v xfce4-terminal >/dev/null 2>&1; then
    terminal=(xfce4-terminal -x)
  elif command -v xterm >/dev/null 2>&1; then
    terminal=(xterm -e)
  else
    return 1
  fi

  nohup "${terminal[@]}" bash "$script" --child >/dev/null 2>&1 &
  return 0
}

SERVER_PID=""
stop_on_signal() {
  local status=$1
  if [[ -n "$SERVER_PID" ]]; then
    kill -TERM "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
  fi
  exit "$status"
}
trap 'stop_on_signal 1' HUP
trap 'stop_on_signal 0' INT TERM

if [[ "${1:-}" != "--child" && ! -t 0 ]]; then
  if [[ "$(uname -s)" == Darwin || -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    if open_terminal "$PROJECT_DIR/Start-Linux.command"; then
      exit 0
    fi
    printf 'Не удалось открыть терминал. Запустите скрипт из терминала.\n' >&2
    wait_for_enter_to_close
    exit 1
  fi
fi

if ! bash "$PROJECT_DIR/src/scripts/build.sh"; then
  printf 'Не удалось собрать приложение.\n' >&2
  wait_for_enter_to_close
  exit 1
fi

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
    wait_for_enter_to_close
    exit 1
    ;;
esac

SERVER="$PROJECT_DIR/bin/$SERVER_NAME"
if [[ ! -x "$SERVER" ]]; then
  printf 'Исполняемый локальный сервер не найден: %s\n' "$SERVER" >&2
  printf 'Соберите файлы на компьютере с Go командой: bash %s/src/scripts/build-server.sh\n' "$PROJECT_DIR" >&2
  wait_for_enter_to_close
  exit 1
fi

ADDRESS="${VPR4_ADDR:-127.0.0.1:8765}"
"$SERVER" -dir "$PROJECT_DIR/build" -addr "$ADDRESS" -open -wait-enter <&0 &
SERVER_PID=$!
wait "$SERVER_PID"
status=$?
SERVER_PID=""
if [[ $status -ne 0 ]]; then
  printf 'Сервер завершился с ошибкой.\n' >&2
  wait_for_enter_to_close
fi
exit "$status"

#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
PROJECT_DIR=$(cd -- "$SCRIPT_DIR/../.." && pwd)
OUTPUT_DIR="$PROJECT_DIR/bin"
DEFAULT_TARGETS=(linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64 windows/arm64)

if [[ $# -gt 0 ]]; then
  TARGETS=("$@")
else
  TARGETS=("${DEFAULT_TARGETS[@]}")
fi

mkdir -p "$OUTPUT_DIR"

# Go не позволяет встраивать файлы из внешнего каталога через go:embed.
# Сначала собираем статическую версию, затем копируем её в каталог пакета server.
bash "$PROJECT_DIR/src/scripts/build.sh"

EMBED_DIR="$PROJECT_DIR/src/server/web"
if [[ -d "$EMBED_DIR" ]]; then
  shopt -s nullglob dotglob
  for path in "$EMBED_DIR"/*; do
    if [[ "$path" == "$EMBED_DIR/.gitkeep" ]]; then
      continue
    fi
    rm -rf "$path"
  done
  shopt -u nullglob dotglob
else
  mkdir -p "$EMBED_DIR"
fi
cp -R "$PROJECT_DIR/build/." "$EMBED_DIR/"
touch "$EMBED_DIR/.gitkeep"

for target in "${TARGETS[@]}"; do
  if [[ ! "$target" =~ ^(linux|darwin|windows)/(amd64|arm64)$ ]]; then
    printf 'Неподдерживаемая цель сборки: %s\n' "$target" >&2
    printf 'Используйте формат операционная система/архитектура, например linux/amd64.\n' >&2
    exit 2
  fi

  goos=${target%%/*}
  goarch=${target##*/}
  output="$OUTPUT_DIR/vpr4-trainer-server-$goos-$goarch"
  if [[ "$goos" == windows ]]; then
    output="$output.exe"
  fi

  printf 'Собираю сервер для %s/%s: %s\n' "$goos" "$goarch" "$output"
  (
    cd "$PROJECT_DIR"
    GOOS="$goos" GOARCH="$goarch" CGO_ENABLED=0 \
      go build -trimpath -ldflags='-s -w' -o "$output" ./src/server
  )
done

printf 'Исполняемые файлы сервера собраны в каталог: %s\n' "$OUTPUT_DIR"

#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
PROJECT_DIR=$(cd -- "$SCRIPT_DIR/../.." && pwd)
SRC_DIR="$PROJECT_DIR/src"
BUILD_DIR="$PROJECT_DIR/build"
REQUIRED=(index.html qa-runner.html qa-cli.mjs css js config data)

for name in "${REQUIRED[@]}"; do
  if [[ ! -e "$SRC_DIR/$name" ]]; then
    printf 'Отсутствует обязательный элемент src: %s\n' "$name" >&2
    exit 1
  fi
done

mkdir -p "$BUILD_DIR"
shopt -s nullglob dotglob
for path in "$BUILD_DIR"/*; do
  if [[ "$path" == "$BUILD_DIR/.gitkeep" ]]; then
    continue
  fi
  rm -rf "$path"
done
shopt -u nullglob dotglob

for name in "${REQUIRED[@]}"; do
  cp -R "$SRC_DIR/$name" "$BUILD_DIR/"
done

if [[ -e "$SRC_DIR/audio" ]]; then
  cp -R "$SRC_DIR/audio" "$BUILD_DIR/"
fi

for name in index.html js/app.js config/math-vpr2027.json config/russian-vpr2027.json data/russian/variants-part1.json data/russian/variants-part2.json data/russian/drills-bank.json; do
  if [[ ! -f "$BUILD_DIR/$name" ]]; then
    printf 'Сборка не создала файл: %s\n' "$name" >&2
    exit 1
  fi
done

printf 'Сборка завершена: %s\n' "$BUILD_DIR"

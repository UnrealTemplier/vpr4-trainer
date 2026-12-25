#!/usr/bin/env python3
"""Генератор локальных MP3-файлов диктантов для ВПР 4 класс (Русский язык, Часть 1).

Собирает аудио по трём фазам:
  1. Знакомство — весь текст целиком.
  2. Диктовка — по смысловым отрезкам (sentence.chunks) с паузой между ними.
  3. Проверка — весь текст целиком для самопроверки.

Поддерживаемые движки:
  - piper     (рекомендуемый офлайн-TTS, требует --piper-model path/to/model.onnx)
  - rhvoice   (офлайн-TTS, вызывает RHVoice-test -p <voice>)
  - edge-tts  (онлайн-генерация в момент подготовки файлов, голос по умолчанию ru-RU-SvetlanaNeural)

Для сборки итогового компактного моно MP3 (24 кГц, 48 кбит/с) требуется ffmpeg.
В режиме --dry-run внешние утилиты не вызываются, печатается только план озвучки.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PART1_JSON = PROJECT_ROOT / "src" / "data" / "russian" / "variants-part1.json"
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "src" / "audio" / "russian"


def target_mp3_name(variant_id: str) -> str:
    match = re.search(r"(\d+)$", variant_id)
    if match:
        return f"dict_{int(match.group(1)):02d}.mp3"
    safe = re.sub(r"[^a-z0-9_-]+", "_", variant_id.lower()).strip("_") or "dictation"
    return f"{safe}.mp3"


def build_segments(variant: dict[str, Any], pause_sec: float) -> list[dict[str, Any]]:
    dictation = variant.get("dictation") or {}
    sentences = dictation.get("sentences") or []
    full_text = str(dictation.get("fullText") or " ".join(s.get("text", "") for s in sentences)).strip()
    title = str(variant.get("title") or "").strip()

    segments: list[dict[str, Any]] = []
    if title:
        segments.append({"kind": "speech", "phase": 1, "text": f"Диктант. {title}."})
        segments.append({"kind": "silence", "phase": 1, "seconds": 1.2})
    segments.append({"kind": "speech", "phase": 1, "text": "Послушайте текст целиком."})
    segments.append({"kind": "silence", "phase": 1, "seconds": 0.8})
    segments.append({"kind": "speech", "phase": 1, "text": full_text})
    segments.append({"kind": "silence", "phase": 1, "seconds": 2.0})

    segments.append({"kind": "speech", "phase": 2, "text": "Начинаем диктовку. Записывайте предложения в тетрадь."})
    segments.append({"kind": "silence", "phase": 2, "seconds": 1.5})

    for s_idx, sentence in enumerate(sentences):
        chunks = sentence.get("chunks") or [sentence.get("text", "")]
        for chunk in chunks:
            text = str(chunk).strip()
            if not text:
                continue
            segments.append({"kind": "speech", "phase": 2, "text": text})
            segments.append({"kind": "silence", "phase": 2, "seconds": float(pause_sec)})
        if s_idx < len(sentences) - 1:
            segments.append({"kind": "silence", "phase": 2, "seconds": 1.0})

    segments.append({"kind": "speech", "phase": 3, "text": "Проверка. Послушайте весь текст ещё раз и проверьте записи."})
    segments.append({"kind": "silence", "phase": 3, "seconds": 1.0})
    segments.append({"kind": "speech", "phase": 3, "text": full_text})
    segments.append({"kind": "silence", "phase": 3, "seconds": 1.0})
    return segments


def synthesize_chunk(
    text: str,
    wav_path: Path,
    engine: str,
    voice: str,
    piper_model: str | None,
    rate: str,
    tmp_dir: Path,
    index: int,
) -> None:
    if engine == "piper":
        if not piper_model:
            raise RuntimeError("Для движка piper необходимо указать --piper-model path/to/model.onnx.")
        cmd = ["piper", "--model", piper_model, "--output_file", str(wav_path)]
        subprocess.run(cmd, input=text, text=True, check=True)
        return

    if engine == "rhvoice":
        cmd = ["RHVoice-test", "-p", voice or "anna", "-o", str(wav_path)]
        subprocess.run(cmd, input=text, text=True, check=True)
        return

    if engine == "edge-tts":
        raw_mp3 = tmp_dir / f"seg_{index:04d}_raw.mp3"
        cmd = [
            "edge-tts",
            "--voice",
            voice or "ru-RU-SvetlanaNeural",
            f"--rate={rate}",
            "--text",
            text,
            "--write-media",
            str(raw_mp3),
        ]
        subprocess.run(cmd, check=True)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw_mp3), "-ac", "1", "-ar", "24000", str(wav_path)],
            check=True,
        )
        return

    raise RuntimeError(f"Неизвестный движок TTS: {engine}")


def make_silence_wav(wav_path: Path, seconds: float) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=24000:cl=mono",
            "-t",
            f"{seconds:.2f}",
            str(wav_path),
        ],
        check=True,
    )


def ensure_tools(engine: str) -> None:
    if not shutil.which("ffmpeg"):
        raise RuntimeError("Не найден ffmpeg в PATH.")
    binary_map = {"piper": "piper", "rhvoice": "RHVoice-test", "edge-tts": "edge-tts"}
    binary = binary_map[engine]
    if not shutil.which(binary):
        raise RuntimeError(f"Не найдена утилита '{binary}' для движка {engine}.")


def render_variant(
    variant: dict[str, Any],
    output_path: Path,
    segments: list[dict[str, Any]],
    engine: str,
    voice: str,
    piper_model: str | None,
    rate: str,
    bitrate: str,
) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="vpr_dict_") as tmp:
        tmp_dir = Path(tmp)
        concat_lines: list[str] = []
        for idx, seg in enumerate(segments):
            wav_path = tmp_dir / f"seg_{idx:04d}.wav"
            if seg["kind"] == "silence":
                make_silence_wav(wav_path, seg["seconds"])
            else:
                raw_wav = tmp_dir / f"seg_{idx:04d}_tts.wav"
                synthesize_chunk(seg["text"], raw_wav, engine, voice, piper_model, rate, tmp_dir, idx)
                subprocess.run(
                    [
                        "ffmpeg",
                        "-y",
                        "-loglevel",
                        "error",
                        "-i",
                        str(raw_wav),
                        "-ac",
                        "1",
                        "-ar",
                        "24000",
                        str(wav_path),
                    ],
                    check=True,
                )
            concat_lines.append(f"file '{wav_path.as_posix()}'")

        concat_file = tmp_dir / "concat.txt"
        concat_file.write_text("\n".join(concat_lines) + "\n", encoding="utf-8")
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_file),
                "-ac",
                "1",
                "-ar",
                "24000",
                "-b:a",
                bitrate,
                str(output_path),
            ],
            check=True,
        )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Генерация локальных MP3-файлов диктантов из variants-part1.json"
    )
    parser.add_argument(
        "--engine",
        choices=("piper", "rhvoice", "edge-tts"),
        default="piper",
        help="Движок синтеза речи (по умолчанию: piper)",
    )
    parser.add_argument("--piper-model", default=None, help="Путь к .onnx модели для piper")
    parser.add_argument("--voice", default="", help="Имя голоса для rhvoice или edge-tts")
    parser.add_argument("--rate", default="-15%", help="Скорость для edge-tts (по умолчанию: -15%%)")
    parser.add_argument("--pause-sec", type=float, default=5.0, help="Пауза между фразами в фазе диктовки (сек)")
    parser.add_argument("--bitrate", default="48k", help="Битрейт моно MP3 (по умолчанию: 48k)")
    parser.add_argument("--variants", default="", help="Список ID через запятую, например p1_v01,p1_v02")
    parser.add_argument("--input", type=Path, default=DEFAULT_PART1_JSON, help="Путь к variants-part1.json")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR, help="Каталог сохранения MP3")
    parser.add_argument("--update-json", action="store_true", help="Прописать audioFile в variants-part1.json")
    parser.add_argument("--dry-run", action="store_true", help="Только показать план без вызова TTS/ffmpeg")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.pause_sec < 1 or args.pause_sec > 20:
        print("Ошибка: --pause-sec должен быть в диапазоне 1..20.", file=sys.stderr)
        return 1

    data = json.loads(args.input.read_text(encoding="utf-8"))
    variants = data.get("variants") or []
    wanted = {item.strip() for item in args.variants.split(",") if item.strip()}
    selected = [v for v in variants if not wanted or v.get("id") in wanted]

    if not selected:
        print("Не найдено ни одного подходящего варианта для генерации.", file=sys.stderr)
        return 1

    if not args.dry_run:
        try:
            ensure_tools(args.engine)
        except RuntimeError as exc:
            print(f"Ошибка: {exc}", file=sys.stderr)
            return 1

    updated = False
    for variant in selected:
        vid = str(variant["id"])
        filename = target_mp3_name(vid)
        output_path = args.output_dir / filename
        segments = build_segments(variant, args.pause_sec)
        speech_count = sum(1 for seg in segments if seg["kind"] == "speech")
        silence_sec = sum(float(seg["seconds"]) for seg in segments if seg["kind"] == "silence")
        rel_audio = f"audio/russian/{filename}"

        if args.dry_run:
            print(
                f"[dry-run] {vid} -> {rel_audio} | "
                f"engine={args.engine} | фраз={speech_count} | пауз={silence_sec:.1f}с | "
                f"битрейт={args.bitrate} моно 24кГц"
            )
            continue

        print(f"Генерация {vid} -> {output_path} ({speech_count} фраз)...")
        render_variant(
            variant=variant,
            output_path=output_path,
            segments=segments,
            engine=args.engine,
            voice=args.voice,
            piper_model=args.piper_model,
            rate=args.rate,
            bitrate=args.bitrate,
        )
        size_kb = os.path.getsize(output_path) / 1024
        print(f"Готово: {output_path} ({size_kb:.0f} КБ)")
        if args.update_json:
            variant["audioFile"] = rel_audio
            updated = True

    if updated and not args.dry_run:
        args.input.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Обновлён {args.input}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

Опциональные локальные аудиофайлы диктантов (Русский язык, Часть 1).

Текущий статус:
- В variants-part1.json у всех вариантов установлено "audioFile": null, чтобы не было 404 при отсутствии качественных локальных MP3.
- Диктант работает офлайн через системный синтезатор речи браузера (Web Speech API) или в режиме «Диктовка родителем».
- Не добавляйте сетевые ссылки, внешние CDN и низкокачественную роботизированную озвучку (espeak/festival).

Генерация локальных MP3 (моно 24 кГц, 48 кбит/с):
Скрипт: src/scripts/generate-dictation-audio.py (требуется ffmpeg и выбранный движок TTS).

1. Просмотр плана без генерации:
   python3 src/scripts/generate-dictation-audio.py --dry-run

2. Рекомендуемый офлайн-вариант (Piper с русской .onnx моделью):
   python3 src/scripts/generate-dictation-audio.py --engine piper --piper-model /path/to/ru_RU.onnx --pause-sec 5 --update-json

3. Альтернативный офлайн-вариант (RHVoice):
   python3 src/scripts/generate-dictation-audio.py --engine rhvoice --voice anna --pause-sec 5 --update-json

4. Предварительная генерация отдельных вариантов (например, с edge-tts):
   python3 src/scripts/generate-dictation-audio.py --engine edge-tts --voice ru-RU-SvetlanaNeural --variants p1_v01,p1_v02 --update-json

Флаг --update-json автоматически прописывает "audioFile": "audio/russian/dict_XX.mp3" в src/data/russian/variants-part1.json.
Скрипты сборки src/scripts/build.sh и src/scripts/build.bat автоматически копируют каталог src/audio/ в build/audio/.
Консольный QA (node src/qa-cli.mjs russian) проверяет физическое существование каждого ненулевого audioFile.

# Проект: Тренажёр ВПР (4 класс, 2026/2027)

## 1. Назначение и аудитория

«Тренажёр ВПР» — локальное офлайн-приложение для подготовки ученика 4 класса к Всероссийским проверочным работам 2026/2027 учебного года. Приложение построено вокруг дерева навыков, пошаговых разборов, работы над ошибками и мягкой геймификации.

- **Ученик 4 класса (10–11 лет):** основной пользователь. Нужны крупный читаемый текст, дружелюбные формулировки, понятные подсказки и обратная связь без наказаний за ошибки.
- **Родитель:** второй пользователь. Контролирует прогресс, создаёт резервные копии и (в Этапе 2) будет проверять развёрнутые ответы и диктант.
- **Разработчик:** поддержка, сборка, проверки и развитие проекта.
- `CLAUDE.md` — обязательные правила, карта кодовой базы и протокол работы для ИИ-агентов.
- `README.md` — подробное руководство для ученика, родителя и разработчика.

## 2. Порядок чтения источников истины

Всегда начинай работу с `docs/STATUS.md` — там зафиксированы актуальный статус, следующий шаг, выполненные и оставшиеся работы.

| Документ | Назначение |
| --- | --- |
| `docs/STATUS.md` | Оперативный статус проекта, фактические проверки и следующий шаг. |
| `docs/ui-style-guide.md` | Обязательный Style Guide для интерфейса (светлая тема, десктоп FullHD+, токены и паттерны). |
| `docs/ui-redesign-report.md` | Подробный отчёт о редизайне интерфейса под FullHD+ и исправлении UI-дефектов. |
| `docs/stage-2-roadmap.md` | План реализации Этапа 2 (15 шагов), статусы `[ ]` / `[x]` и журнал передачи контекста. |
| `docs/stage-2-task.md` | Детальное техническое задание Этапа 2 (русский язык и кабинет родителя). |
| `docs/stage-1-roadmap.md` | План и журнал завершённого Этапа 1 (справочник по именам файлов и коммитам). |
| `docs/stage-1-task.md` | Техническое задание Этапа 1 и 7 инвариантов математических генераторов. |
| `docs/overall-task.md` | Общая архитектура и долгосрочное видение; будущие предметы здесь не входят в Этап 2. |
| `docs/deployment.md` | Публикация на GitHub Pages, локальный сервер на Go, флаги запуска и релизы. |

Если описание в плане расходится с кодом, ориентируйся на фактические `export`, маршруты и конфигурацию в `src/`. Оперативный статус обновляй только в `docs/STATUS.md`, а прогресс шага — в соответствующем плане этапа.

## 3. Фактическое состояние проекта (на 22.12.2026)

- **Этап 1 завершён (8 из 8 шагов):** реализованы 11 математических генераторов, тренировка с подсказками и черновиком, работа над ошибками, дерево навыков, опыт (XP), серия дней, звёздочки, 10 бейджей, компаньон с 18 аксессуарами, пробный экзамен на 45 минут, отчёт и история попыток. Последний полный QA-прогон: 11 000 задач, **100% PASS**.
- **Этап 2 не начат по плану (0 из 15 шагов):** следующий шаг — **Шаг 1** (`docs/stage-2-roadmap.md`).
- **Инфраструктура развёртывания завершена** (`docs/deployment.md`): работает публикация на GitHub Pages (`https://unrealtemplier.github.io/vpr4-trainer/`), собран локальный сервер на Go со встроенными ресурсами, обновлены лаунчеры, опубликованы релизы `v1` и `v2`. Ручная проверка Windows-лаунчера и Windows-скриптов сборки на Linux не выполнялась.
- **Подготовительные материалы Этапа 2 (сохранять, не удалять и не переписывать без необходимости):**
  - `src/data/russian/drills-bank.json` — `stressWords`: 20, `phoneticSentences`: 16, `lexicalPairs`: 16, `morphemeWords`: 16, `morphologyItems`: 15 записей (ниже целевых минимумов Шага 2);
  - `src/data/russian/variants-part1.json` — 3 варианта с `verified: true` (`task03.tokens` содержат только слова целевого предложения без знаков препинания — соответствует уточнённому правилу `docs/stage-2-task.md`);
  - `src/data/russian/variants-part2.json` — 3 варианта с `verified: true`;
  - `src/js/engine/phonetics-ru.js` — эталонный модуль фонетического анализа (**не переписывать**, импортировать напрямую); экспорты: `TRAITS`, `TRAIT_LABELS`, `normalizeWord`, `tokenizeSentence`, `analyzeWord`, `matchesTrait`, `findMatchingWords`, `validateTask05Item`;
  - `src/tests/phonetics-ru.test.mjs` — 12 модульных тестов фонетического анализа.
- **Консольный скрипт `src/qa-cli.mjs`** сейчас принимает либо запуск без аргументов, либо один номер математического задания от `1` до `11`. Режимы `math` и `russian` являются задачей **Шага 2** Этапа 2 и пока **не реализованы**.

## 4. Структура проекта и карта реальных модулей

```text
vpr4-trainer/
├── src/                         # Исходный код, конфигурация, данные, тесты, сервер и скрипты
├── docs/                        # ТЗ, планы этапов, статус и развёртывание
├── .github/workflows/           # pages.yml (GitHub Pages) и server-release.yml (релизы сервера)
├── Start-Linux.command          # Лаунчер для macOS и Linux (собирает и запускает Go-сервер)
├── Start-Windows.bat            # Лаунчер для Windows (собирает и запускает Go-сервер)
├── go.mod                       # Go-модуль vpr4-trainer (Go 1.22, только стандартная библиотека)
├── build/                       # Сгенерированная статическая версия (не править вручную)
├── bin/                         # Сгенерированные бинарники Go-сервера (не править вручную)
├── CLAUDE.md
└── README.md
```

Каталоги `build/`, `bin/` и `src/server/web/` (кроме служебного `.gitkeep`) являются сгенерированными артефактами. Их нужно пересобирать скриптами из `src/scripts/`, а не редактировать вручную.

### Ключевые файлы и экспорты в `src/`

- **`src/index.html`** — точка входа приложения; **`src/css/`** — `tokens.css`, `layout.css`, `widgets.css`, `app.css`.
- **`src/js/app.js`** — инициализация и хеш-маршрутизатор (`parseHash`, `startApp`).
  - Активные маршруты: `#/home`, `#/train/:taskNumber` (query-параметры: `seed`, `difficulty`, `review`), `#/errors`, `#/exam`, `#/avatar`, `#/report/:examId`.
  - Маршруты русского языка и кабинета родителя пока не реализованы.
- **`src/js/engine/`**:
  - `rng.js` — детерминированный PRNG: `Rng`, `createRng`, `hashSeed`, `mulberry32` (default `Rng`).
  - `task-runner.js` — нормализация, проверка и обновление состояния: `runTask`, `evaluateTask`, `normalizeAnswer`, `normalizeUserInput`, `resolveGenerator`, `TaskRunner`, `createTaskRunner`.
  - `exam-builder.js` — сборка варианта и подсчёт оценки: `buildExam`, `calculateExamScore`, `calculateGrade`, `finalizeExam`.
  - `exam-session.js` — сессия и таймер экзамена: `createExamSession`, `generateSessionTasks`, `scoreExamSession`, `getExamRemainingSeconds`, `getExamElapsedSeconds`, `formatExamTime`.
  - `phonetics-ru.js` — эталонный фонетический анализатор для `rus_05` (см. раздел 3).
- **`src/js/state/`**:
  - `storage.js` — `STORAGE_KEY = 'vpr4_state_v1'`, `SCHEMA_VERSION = 1`, `createMemoryStorage`, `getDefaultStorage`, `createProfile`, `createDefaultState`, `createProfileState`, `normalizeState`, `parseState`, `exportState`, `loadState`, `saveState`, `removeState`, `downloadState`, `importStateFile`, `renameProfile`, `updateAvatar` (а также алиасы `importState`, `stateToJSON`).
  - `mastery.js` — уровни мастерства и очередь ошибок: `MASTERY_LEVELS`, `createSkillState`, `createSkillsState`, `normalizeSkillState`, `normalizeSkillsState`, `getSkill`, `getMasteryLabel`, `calculateMasteryLevel`, `normalizeErrorQueueEntry`, `upsertErrorQueue`, `addErrorToQueue`, `recordErrorFix`, `recordTrainingResult`, `recordExamResult`, `handleExamError`, `getRecommendationDetails`, `getRecommendations`.
  - `gamification.js` — XP, серия дней, значки и компаньон: `TASK_IDS`, `BADGE_DEFINITIONS` (10 бейджей), `XP_REWARDS`, `COMPANION_ITEMS` (18 аксессуаров; алиас `AVATAR_ITEMS`), `awardXp`, `addXp`, `getLevelProgress`, `getLevelFromXp`, `xpForNextLevel`, `checkBadges`, `awardBadge`, `getBadgeDefinition`, `getCompanionItem`, `purchaseAvatarItem`, `equipAvatarItem`, `unequipAvatarItem`.
- **`src/js/generators/math/`**:
  - `index.js` — реестр: `generatorRegistry`, `GENERATORS`, `registerGenerator`, `registerGenerators`, `getGenerator`, `getRegisteredGenerators`, `hasGenerator`, `getRegistrySize` (алиасы: `getAllGenerators`, `getGeneratorByNumber`, `registerMathGenerator`).
  - `validators.js` — `MAX_GRADE4_VALUE = 1000000`, `pluralize`, `formatNumber`, `formatTime`, `formatDuration`, `normalizeIntegerInput`, `isPositiveInteger`, `isNonNegativeInteger`, `isWithinGrade4Bounds`, `assertGrade4Bounds`, `isValidGrade4Number`.
  - `task01.js` … `task11.js` — 11 процедурных генераторов математики.
- **`src/js/ui/`**:
  - `views/`: `home.js`, `trainer.js`, `errors.js`, `exam.js`, `exam-report.js`, `avatar.js`, `shared.js`.
  - `widgets/`: `input-renderer.js`, `grid-draw.js` (клетчатая сетка для №5), `scratchpad.js` (ключ `vpr4_scratchpad_v1:<taskId>:<seed>`, включён в заданиях №3, №7, №8, №11), `avatar-svg.js` (базы `owl`, `fox`, `robot`).
  - `server-status.js` — периодический `HEAD`-опрос локального Go-сервера; определяет его по заголовку `X-Vpr4-Server: local`, при остановке показывает неблокирующую шапку предупреждения.
- **`src/config/math-vpr2027.json`** — конфигурация ВПР по математике: 11 тем, 18 баллов, 45 минут, пороги оценок `0–5` → «2», `6–9` → «3», `10–14` → «4», `15–18` → «5».
- **`src/data/russian/`** — подготовительные банки русского языка (`drills-bank.json`, `variants-part1.json`, `variants-part2.json`).
- **`src/tests/`** — `phonetics-ru.test.mjs`, `server-status.test.mjs`.
- **`src/qa-cli.mjs`**, **`src/qa-runner.html`** — консольные и браузерные проверки.
- **`src/scripts/`** — `build.sh`, `build.bat`, `build-server.sh`, `build-server.bat`.
- **`src/server/`** — локальный сервер на Go 1.22 (только stdlib): `main.go`, `resources.go` (`go:embed` из `src/server/web/`), `terminal*.go`, `console_*.go`, `signals_*.go`, `main_test.go`, `terminal_unix_test.go`. Флаги: `-addr`, `-dir`, `-build`, `-open`, `-wait-enter`. Переменные окружения: `VPR4_ADDR`, `VPR4_NO_TERMINAL=1`.

## 5. Жёсткие технические ограничения

1. **Чистый стек без обязательной сборки:** только HTML5, CSS3, нативные ES6 Modules JavaScript и процедурный SVG. Для статической версии сборщик не нужен.
2. **Полная автономность (100% офлайн):** запрещены npm-зависимости для рантайма, React, Vue, Tailwind, внешние CDN, Google Fonts и запросы в интернет.
3. **Грамотный русский язык:** весь интерфейс, условия задач, подсказки, разборы, сообщения об ошибках и названия — на естественном русском языке, понятном ребёнку 10–11 лет.
4. **Запрет заглушек:** запрещены `// TODO`, `// implement later`, пустые обработчики, неработающие кнопки, сокращения массивов через `...` и хардкод нескольких примеров вместо процедурного генератора.
5. **Детерминированность:** в генераторах и при выборке вариантов использовать **только** `src/js/engine/rng.js` на основе переданного `seed`. `Math.random()` внутри генераторов запрещён.
6. **Обратная совместимость состояния:** при миграции `schemaVersion: 1` → `schemaVersion: 2` нельзя терять прогресс математики, XP, серию дней, звёздочки, компаньона и историю экзаменов.
7. **Достоверность контента:** в боевой экзамен попадают только записи с `"verified": true`. Этот флаг не заменяет автоматические проверки.
8. **Диктант только на бумаге:** задание `rus_01` выполняется в бумажной тетради; ввод текста с клавиатуры для него намеренно не предусмотрен.
9. **Без третьего предмета в Этапе 2:** окружающий мир, литературное чтение и иностранный язык относятся к будущему видению (`docs/overall-task.md`).
10. **Соблюдение UI Style Guide:** при создании и изменении экранов и виджетов (в том числе в Этапе 2) строго следовать `docs/ui-style-guide.md` — только светлая тема, десктоп от FullHD (`1920×1080` и выше), переменные из `src/css/tokens.css`, спокойный синий акцент `#356396` и стандартные паттерны кнопок/карточек/форм.

## 6. Контракт математических генераторов

Каждый файл `src/js/generators/math/task01.js` … `task11.js` экспортирует объект (default export) с полями `meta`, `generate(seed, difficulty)` и `evaluate(userAnswer, task)`.

- **`meta`:** `id`, `taskNumber`, `title`, `vprYear`, `maxPoints`, `widgetType`, `subTypes`.
- **Используемые `widgetType`:** `number_input`, `time_input`, `step_solution`, `grid_draw`, `multi_input`, `choice_or_text`.
- **`generate(seed, difficulty)`:** возвращает объект с полями `id`, `seed`, `subType`, `promptHtml`, `visualSvg`, `inputSchema`, `correctAnswer`, `hints`, `solutionSteps`.
- **`evaluate(userAnswer, task)`:** возвращает `{ points, isFullCorrect, feedback }`, где `0 <= points <= meta.maxPoints` и `isFullCorrect === (points === meta.maxPoints)`.
- **Границы 4 класса:** все числа, ответы и промежуточные значения — целые неотрицательные числа в диапазоне `0..1 000 000` (`MAX_GRADE4_VALUE`), деление строго без остатка.
- **Задание №9 (логика):** обязателен встроенный перебор перестановок (солвер), гарантирующий ровно 1 решение.
- **Задание №11 (олимпиадная логика):** разбор пишется арифметически (метод предположения/уравнивания), без алгебраических уравнений с `x`.
- **Склонение:** для согласования числительных с существительными («1 рубль / 2 рубля / 5 рублей») использовать `pluralize()` из `src/js/generators/math/validators.js`.
- **Реестр:** `src/js/generators/math/index.js`. Перед изменением или импортом всегда проверяй его фактические экспорты.

## 7. Хранение прогресса

- Текущая схема: `schemaVersion: 1`, ключ `localStorage`: `vpr4_state_v1`.
- Черновик тренировки хранится отдельно по ключу `vpr4_scratchpad_v1:<taskId>:<seed>`.
- Прогресс сохраняется в браузере автоматически.
- Кнопки **«Сохранить прогресс»** и **«Загрузить прогресс»** выполняют явный экспорт и импорт JSON. Имя файла по умолчанию — `ВПР_Прогресс.json`. Фоновой записи в заранее выбранный файл нет.

## 8. План Этапа 2: русский язык и кабинет родителя (ещё не реализовано)

Раздел фиксирует требования из `docs/stage-2-task.md` и `docs/stage-2-roadmap.md`. Не помечай ни один пункт выполненным без прохождения всех предусмотренных проверок.

### 8.1. Конфигурация, миграция и движки

- `src/config/russian-vpr2027.json` — 15 заданий, Часть 1 (12 баллов) + Часть 2 (26 баллов) = 38 баллов, таймеры по 45 минут на каждую часть, таблицы перевода ошибок диктанта в К1/К2, пороги оценок «2»–«5».
- `src/js/state/migrations.js` + подключение в `src/js/state/storage.js` — бесшовная миграция `schemaVersion: 1` → `schemaVersion: 2` с добавлением `settings`, `parent`, `reviewQueue` и пометкой `subject: "math"` для старых записей `examHistory`.
- `src/js/state/parent-store.js` — хеширование и проверка 4-значного PIN-кода, смена и сброс PIN, управление `reviewQueue` и `pinnedTopics` (до 3 тем), финализация экзаменов из `pending_review` в `graded` с отложенным начислением XP.
- `src/js/engine/dictation-grader.js` — расчёт К1 и К2 с учётом однотипных ошибок.
- `src/js/engine/russian-bank.js` — загрузка JSON-банков (в браузере через `fetch`, в Node через `fs/promises`), фильтрация `verified: true`, детерминированный выбор без повторов.
- `src/js/engine/phonetics-ru.js` — **уже существует**, не переписывать; импортировать `validateTask05Item` напрямую в `src/qa-cli.mjs`.

### 8.2. Целевые объёмы банков и инварианты

- `variants-part1.json` — 10 верифицированных вариантов (диктант 65–85 слов без дефисов, задания №2 и №3; `task03.tokens` содержат только слова целевого предложения без знаков препинания).
- `variants-part2.json` — 10 верифицированных вариантов (текст 140–220 слов, задания №4–№15).
- `drills-bank.json` — не менее 80 `stressWords`, 60 `phoneticSentences`, 60 `lexicalPairs`, 60 `morphemeWords`, 40 `morphologyItems`.
- Адаптеры `rus_01`–`rus_15` в `src/js/generators/russian/` и единый реестр.
- Для `rus_04` индекс ударения указывает строго на русскую гласную (`аеёиоуыэюя`).
- Для `rus_05` обязательны проверка `phonetics-ru.js` и единственность подходящего слова в предложении.
- Для `rus_11` склейка морфем точно совпадает с целевым словом.
- Сумма критериев развёрнутых ответов совпадает с максимальным баллом задания.

### 8.3. Интерфейс и кабинет родителя

- Специализированные виджеты: `dictation-player.js`, `dictation-checker.js`, `stress-picker.js`, `morpheme-builder.js`, `sentence-markup.js`, `text-reader.js`, `rubric-checker.js`.
- Кабинет родителя в `src/js/ui/views/parent/` — 4 вкладки: очередь проверки, тепловая карта, аналитика и настройки. Четырёхзначный PIN защищает только локальный интерфейс и не заменяет резервную копию.
- Опциональные локальные аудиофайлы диктантов — каталог `src/audio/russian/`.

## 9. Протокол обязательных проверок

### 9.1. Математика (основная проверка)

```bash
node src/qa-cli.mjs
```

Скрипт импортирует все 11 генераторов, прогоняет по `1000` разных `seed` на каждый генератор с чередованием сложности `1, 2, 3`, дополнительно проверяет разнообразие на `100` `seed` и контролирует 7 инвариантов (из раздела 4.1 `docs/stage-1-task.md`):

1. отсутствие исключений и ошибок выполнения;
2. чистота текстов (нет `undefined`, `null`, `NaN`, `Infinity`, `[object Object]`);
3. математические границы 4 класса (целые неотрицательные числа до `1 000 000`);
4. самопроверка `evaluate()` на эталонном и заведомо неверном ответе;
5. единственность решения (в №6 и №9 ожидается `solutionCount === 1`);
6. геометрическая целостность координат SVG внутри `viewBox` (в №5 и №10);
7. энтропия (доля повторяющихся условий не выше 5%).

Проверка одного задания (от `1` до `11`):

```bash
node src/qa-cli.mjs 5
```

Браузерный раннер — `src/qa-runner.html`.

### 9.2. Синтаксис, модульные тесты и Go-сервер

```bash
node --check src/js/app.js
node --test src/tests/phonetics-ru.test.mjs
node --test src/tests/server-status.test.mjs
bash -n src/scripts/build.sh src/scripts/build-server.sh
go test ./src/server
go vet ./src/server
```

Команды `node src/qa-cli.mjs math` и `node src/qa-cli.mjs russian` пока **недоступны** — они будут добавлены на **Шаге 2** Этапа 2. Не используй их как рабочие команды до реализации.

## 10. Сборка, запуск, релизы и версионирование

- **Лаунчеры из репозитория** (нужен Go 1.22+; Python и Node.js не нужны):
  - macOS / Linux: `./Start-Linux.command`
  - Windows: `Start-Windows.bat`
  - Выбор адреса через переменную окружения `VPR4_ADDR` (по умолчанию `127.0.0.1:8765`).
- **Статическая сборка:** `bash src/scripts/build.sh` (или `src\scripts\build.bat` на Windows) собирает `build/`. Дополнительная проверка без Go: `cd build && python -m http.server 8765`.
- **Сборка Go-сервера:** `bash src/scripts/build-server.sh [цели]` (или `src\scripts\build-server.bat`). Без аргументов собираются 6 целей: `linux/amd64`, `linux/arm64`, `darwin/amd64`, `darwin/arm64`, `windows/amd64`, `windows/arm64` (CGO отключён). Скрипт сначала вызывает `build.sh`, копирует `build/` в `src/server/web/` для `go:embed` и кладёт бинарники в `bin/`.
- **Запуск готового сервера:**
  ```bash
  ./bin/vpr4-trainer-server-linux-amd64
  ./bin/vpr4-trainer-server-linux-amd64 -dir build
  ./bin/vpr4-trainer-server-linux-amd64 -addr 127.0.0.1:8766 -open=false -wait-enter=false
  ```
  Без `-dir` используются встроенные ресурсы. Переменная `VPR4_NO_TERMINAL=1` отключает автоматическое открытие отдельного терминала при запуске из графической сессии без консоли. На Linux/macOS после скачивания бинарника может потребоваться `chmod +x`.
- **Автоматизация и версионирование:**
  - `.github/workflows/pages.yml` — сборка и публикация `build/` на GitHub Pages.
  - `.github/workflows/server-release.yml` — тестирование, сборка 6 бинарников, генерация `SHA256SUMS` и публикация GitHub Release.
  - **Формат версий и тегов:** строго `v` + целое число (`v1`, `v2`, `v3`, …). Следующий номер увеличивается строго на единицу. Точки, суффиксы и буквенные части запрещены.

## 11. Протокол работы агента по шагам

### 11.1. При команде «продолжи» (например, `@docs/stage-2-roadmap.md продолжи`)

1. Прочитай `docs/STATUS.md`, затем найди первый незавершённый шаг `[ ]` в `docs/stage-2-roadmap.md` и прочитай только относящиеся к нему разделы `docs/stage-2-task.md`.
2. Перед изменением или импортом существующих модулей проверь их реальные `export` и структуру.
3. Выполни **ровно один шаг**; не забегай вперёд и не начинай следующий шаг в той же сессии.
4. Пройди все проверки текущего шага до кода выхода `0`; математика Этапа 1 должна продолжать проходить **100% PASS**.
5. Обнови одновременно `docs/stage-2-roadmap.md` (отметка `[x]`, блок «Статус проекта», запись в журнале) и `docs/STATUS.md` (статус, созданные файлы, ключевые экспорты, результаты проверок, следующий шаг).
6. Выведи краткий отчёт и остановись в ожидании подтверждения пользователя.

### 11.2. Правила Git

- Коммиты создавать **только в ветке `main`**; отдельные ветки не создавать, пока пользователь прямо не попросит.
- При выполнении шага плана следовать протоколу коммита из `docs/stage-2-roadmap.md` (`stage-2/step-N: краткое описание на русском`). Вне выполнения шага не делать коммит без явного запроса пользователя.
- Команду `git push` никогда не выполнять без явного указания пользователя.

## 12. Критерии завершения шага

Шаг считается завершённым, только когда:

- выполнены все пункты текущего шага без заглушек и сокращений;
- соблюдены ограничения офлайн-стека и обратная совместимость с Этапом 1;
- пройдены синтаксические, модульные и (при изменении сервера) Go-проверки;
- `node src/qa-cli.mjs` завершился с кодом выхода `0` и результатом **100% PASS**;
- обновлены `docs/stage-2-roadmap.md` и `docs/STATUS.md`;
- пользователю выведен краткий отчёт со списком файлов, результатами проверок и следующим шагом.

---

Актуальное состояние проекта и следующий шаг всегда проверяй в `docs/STATUS.md`.

# Проект: Тренажёр ВПР (4 класс, 2026/2027)

## 1. Назначение и аудитория

«Тренажёр ВПР» — локальное офлайн-приложение для подготовки ученика 4 класса к Всероссийским проверочным работам 2026/2027 учебного года. Приложение построено вокруг дерева навыков, пошаговых разборов, работы над ошибками, мягкой геймификации и кабинета родителя.

- **Ученик 4 класса (10–11 лет):** основной пользователь. Нужны крупный читаемый интерфейс, дружелюбные формулировки, понятные подсказки и обратная связь без наказаний за ошибки.
- **Родитель:** второй пользователь. Контролирует прогресс в Кабинете родителя (`#/parent`), проверяет диктант и развёрнутые ответы по критериям ФИОКО, управляет профилями, настройками озвучки и резервными копиями.
- **Разработчик:** поддержка, сборка, проверки и развитие проекта.
- `CLAUDE.md` — обязательные правила, карта кодовой базы и протокол работы для ИИ-агентов.
- `README.md` — подробное руководство для ученика, родителя и разработчика.

## 2. Порядок чтения источников истины

Всегда начинай работу с `docs/STATUS.md` — там зафиксированы актуальный статус, следующий шаг, выполненные и оставшиеся работы.

| Документ | Назначение |
| --- | --- |
| `docs/STATUS.md` | Оперативный статус проекта, фактические проверки и следующий шаг. |
| `docs/ui-style-guide.md` | Обязательный Style Guide (светлая тема, FullHD+ и адаптация под 1280/1366px и планшеты 768–1024px, `@media print`). |
| `docs/stage-2.5-roadmap.md` | План и журнал завершённого Этапа 2.5 (12 шагов). |
| `docs/stage-2-roadmap.md` | План и журнал завершённого Этапа 2 (15 шагов). |
| `docs/stage-2-task.md` | Детальное техническое задание Этапа 2 (русский язык и кабинет родителя). |
| `docs/stage-1-roadmap.md` | План и журнал завершённого Этапа 1 (8 шагов). |
| `docs/stage-1-task.md` | Техническое задание Этапа 1 и 7 инвариантов математических генераторов. |
| `docs/overall-task.md` | Общая архитектура и долгосрочное видение (концепция «все предметы сразу»). |
| `docs/deployment.md` | Публикация на GitHub Pages, локальный сервер на Go, флаги запуска и релизы. |

Если описание в плане расходится с кодом, ориентируйся на фактические `export`, маршруты и конфигурацию в `src/`.

## 3. Фактическое состояние проекта (на 26.12.2026)

- **Этап 1 завершён (8 / 8 шагов):** 11 математических генераторов, тренировка, работа над ошибками, пробный ВПР (45 мин), отчёт, геймификация и компаньон.
- **Этап 2 завершён (15 / 15 шагов):** русский язык ВПР-2027 (15 заданий, Часть 1 и Часть 2, бумажный диктант `rus_01`), банки `drills-bank.json` (`80 / 60 / 60 / 60 / 40`), `variants-part1.json` (10 верифицированных вариантов), `variants-part2.json` (10 верифицированных вариантов), все русские виджеты и Кабинет родителя с 4 вкладками.
- **Этап 2.5 завершён (12 / 12 шагов):** единый `SubjectRegistry` и концепция «все предметы сразу», `task-passport.js`, `SCHEMA_VERSION = 3` с мультипрофилями, защитой повреждённого `localStorage` и компактным `reviewQueue`, локальные календарные дни и интервальное повторение, 5 русских бейджей и 6 фонов компаньона, напоминание о бэкапе, исправление оценивания и методическая доработка математики и русского языка, общий каркас экзаменов `exam-shared.js`, выбор непройденных вариантов, перепроверка/удаление в очереди родителя, двухшаговый полный сброс (`СБРОС`), адаптивность (`1280/1366px`, планшеты `768–1024px`), `@media print`, `.skip-link`, `Escape` в `Scratchpad` и E2E-приёмка в Chromium.
- **Инфраструктура развёртывания завершена** (`docs/deployment.md`): GitHub Pages, локальный сервер на Go со встроенными ресурсами, лаунчеры для Linux/macOS/Windows, релизы `v1` и `v2`.
- **Эталонный модуль `src/js/engine/phonetics-ru.js`** — **не переписывать**, импортировать напрямую (`TRAITS`, `TRAIT_LABELS`, `normalizeWord`, `tokenizeSentence`, `analyzeWord`, `matchesTrait`, `findMatchingWords`, `validateTask05Item`).
- **Консольный скрипт `src/qa-cli.mjs`** поддерживает режимы: без аргументов (оба предмета), `math`, `russian` и номер математического задания `1`–`11`.

## 4. Структура проекта и карта реальных модулей

```text
vpr4-trainer/
├── src/                         # Исходный код, конфигурация, данные, аудио, тесты, сервер и скрипты
├── docs/                        # ТЗ, планы этапов, статус, ui-style-guide и развёртывание
├── .github/workflows/           # pages.yml (GitHub Pages) и server-release.yml (релизы сервера)
├── Start-Linux.command          # Лаунчер для macOS и Linux
├── Start-Windows.bat            # Лаунчер для Windows
├── go.mod                       # Go-модуль vpr4-trainer (Go 1.22, только stdlib)
├── build/                       # Сгенерированная статическая версия (не править вручную)
├── bin/                         # Сгенерированные бинарники Go-сервера (не править вручную)
├── CLAUDE.md
└── README.md
```

Каталоги `build/`, `bin/` и `src/server/web/` (кроме `.gitkeep`) являются сгенерированными артефактами. Пересобирай их скриптами из `src/scripts/`.

### Ключевые файлы и экспорты в `src/`

- **`src/index.html`** — точка входа (включает `.skip-link`); **`src/css/`** — `tokens.css`, `layout.css`, `widgets.css`, `app.css` (адаптивные брейкпоинты + `@media print`).
- **`src/js/app.js`** — инициализация, хеш-маршрутизатор (`parseHash`, `activeExamHash`, `shouldKeepParentUnlocked`, `startApp`), умная кнопка «Пробный ВПР», баннер восстановления `.recovery-banner`, кнопка «Повторить загрузку» банков.
  - Активные маршруты: `#/home`, `#/train/:subject/:taskNumber` (и алиас `#/train/:taskNumber`; query: `seed`, `difficulty`, `review`, `variant`), `#/errors`, `#/exam` (алиас `#/exam/math`), `#/exam/:subject`, `#/exam/:subject/:part`, `#/avatar`, `#/report/:examId` (`?from=parent`), `#/parent`.
- **`src/js/engine/`**:
  - `subject-registry.js` — `SUBJECT_REGISTRY`, `registerSubject`, `unregisterSubject`, `getSubjects`, `getSubjectIds`, `getSubject`, `hasSubject`, `getAllTaskIds`, `subjectFromTaskId`, `parseTaskId`, `isValidTaskId`, `isHardTaskId`, `getSubjectLabel`, `getSubjectDativeLabel`, `getDefaultExamHash`.
  - `task-passport.js` — `attachTaskPassport`.
  - `rng.js` — `Rng`, `createRng`, `hashSeed`, `mulberry32` (default `Rng`).
  - `task-runner.js` — `runTask`, `evaluateTask`, `normalizeAnswer`, `normalizeUserInput`, `resolveGenerator`, `TaskRunner`, `createTaskRunner`.
  - `exam-builder.js` — `buildExam`, `getRussianPartConfig`, `buildRussianExamPart`, `calculateCombinedRussianScore`, `getCompletedVariantIds`, `selectUnseenVariant`, `calculateExamScore`, `calculateGrade`, `finalizeExam`.
  - `exam-session.js` — `createExamSession`, `generateSessionTasks`, `scoreExamSession`, `getExamRemainingSeconds`, `getExamElapsedSeconds`, `formatExamTime`.
  - `dictation-grader.js` — `gradeDictation`.
  - `russian-bank.js` — изоморфная загрузка JSON-банков (без top-level `node:` импортов), `preloadRussianBanks`, `sampleUnique`.
  - `phonetics-ru.js` — эталонный анализатор `rus_05` (не переписывать).
- **`src/js/state/`**:
  - `storage.js` — `STORAGE_KEY = 'vpr4_state_v1'`, `SCHEMA_VERSION = 3`, `CORRUPTED_BACKUP_KEY`, `SCRATCHPAD_STORAGE_PREFIX`, `listProfiles`, `createAdditionalProfile`, `switchProfile`, `deleteProfile`, `resetActiveProfileProgress`, `loadStateDetailed`, `getCorruptedBackup`, `clearCorruptedBackup`, `createStateSnapshot`, `restoreStateSnapshot`, `createMemoryStorage`, `createDefaultState`, `normalizeState`, `parseState`, `exportState`, `loadState`, `saveState`, `downloadState`, `importStateFile`, `renameProfile`, `updateAvatar`.
  - `migrations.js` — бесшовная миграция `v1 -> v2 -> v3`, `migrateState(raw, now)`.
  - `parent-store.js` — `DEFAULT_PIN_HASH`, `hashPin`, `hashPinFallback`, `MAX_RESOLVED_REVIEWS = 100`, `compactResolvedReviewEntry`, `pruneResolvedReviews`, `finalizeExamIfReady` (алиас `finalizeRussianExamIfReady`), `getResolvedReviews`, `reopenOrEditReviewItem`, `deleteReviewItem`, `enqueueReviewItem`, `resolveReviewItem`, `togglePinnedTopic`.
  - `mastery.js` — `MASTERY_LEVELS`, `SPACED_REPETITION_DAYS`, `MAX_SPACED_RECOMMENDATIONS`, `recordErrorFix`, `recordErrorFixDetailed`, `recordTrainingResult`, `recordExamResult`, `getRecommendationDetails`, `getRecommendations`, `getRecentAccuracy`, `getLatestExamFailure`.
  - `gamification.js` — `MATH_TASK_IDS`, `RUSSIAN_TASK_IDS`, `ALL_TASK_IDS`, `TASK_IDS`, `BADGE_DEFINITIONS` (15 бейджей), `XP_REWARDS`, `COMPANION_ITEMS` (18 аксессуаров + 6 фонов), `toDateKey` (локальная TZ), `registerQualifiedDay`, `awardXp`, `checkBadges`, `purchaseAvatarItem`, `equipAvatarItem`, `unequipAvatarItem`.
- **`src/js/generators/`**:
  - `math/`: `index.js`, `validators.js`, `task01.js`–`task11.js` (всё паспортизировано, `supportsDifficulty: true`).
  - `russian/`: `index.js` (`getRussianGenerator`, `getRegisteredRussianGenerators`, `hasRussianGenerator`, `RUSSIAN_GENERATORS`), `common.js`, `part1-tasks.js`, `drill-tasks.js` (`morphemeEditDistance`, `scoreMorphemeAnswer`), `text-tasks.js` (`supportsDifficulty: false`).
- **`src/js/ui/`**:
  - `views/`: `home.js` (переключатель предметов из `SubjectRegistry`, напоминание о бэкапе), `trainer.js` (`getTaskContentKey`, `pickNextSeed`, единый конвейер `rus_01`), `errors.js` (`getReviewSeed`), `exam-shared.js` (таймер, просроченная сессия, `openSubmitConfirmation` с `role="alertdialog"` + `aria-labelledby` + `Escape` + focus trap, `runWithStateRollbackSync`/`runWithStateRollback`), `exam.js`, `exam-report.js`, `russian-exam.js` (`renderRussianExamChooser`, выбор непройденного варианта), `russian-exam-report.js` (`buildDictationTokenLookup`, `formatDictationErrorItem`), `avatar.js`, `shared.js` (`subjectLabel`, `registerAnswerFormatter`, `unregisterAnswerFormatter`, `hasNumberedSteps`, `printWithExpandedDetails`).
  - `views/parent/`: `parent-gate.js`, `parent-dashboard.js`, `review-queue.js` (вкладки ожидающих/проверенных, перепроверка, удаление, одноколоночный диктант), `heatmap.js` (динамически из `SubjectRegistry`), `analytics.js` (`getAnalyticsFilters`, средний `%` в фильтре «Все», печать), `parent-settings.js` (`resetTopicProgress`, профили, двухшаговый полный сброс с `isFullResetConfirmationValid`, `lockParent` после импорта JSON).
  - `widgets/`: `input-renderer.js` (`registerWidgetFactory`, `unregisterWidgetFactory`, `hasWidgetFactory`, `getWidgetFactory`, `getRegisteredWidgetTypes`, `choice_cards`), `grid-draw.js` (мышь + клавиатура), `scratchpad.js` (закрытие по `Escape`), `avatar-svg.js` (фоны + 18 аксессуаров), `dictation-player.js` (`hasRussianVoice`, одна кнопка паузы, подсветка чанка), `dictation-checker.js` (inline-меню, `Escape`, `tokenText`/`sentenceIndex`), `text-reader.js`, `rubric-checker.js`, `stress-picker.js`, `morpheme-builder.js`, `sentence-markup.js`, `russian-fields.js`.
  - `server-status.js` — периодический `HEAD`-опрос Go-сервера (`X-Vpr4-Server: local`).
- **`src/config/`** — `math-vpr2027.json` (11 тем, 18 баллов, 45 мин) и `russian-vpr2027.json` (15 тем, 12 + 26 = 38 баллов, 2×45 мин). Оба содержат `vprYear`, `subject`, `checkType`, `widgetType`, `codifierTopic`.
- **`src/data/russian/`** — `drills-bank.json` (80 / 60 / 60 / 60 / 40), `variants-part1.json` (10 `verified: true`), `variants-part2.json` (10 `verified: true`).
- **`src/audio/russian/`** — `README.txt` и опциональные локальные MP3 диктантов.
- **`src/scripts/`** — `build.sh`, `build.bat`, `build-server.sh`, `build-server.bat`, `generate-dictation-audio.py`.
- **`src/tests/`** — 20 модульных тестовых файлов (`phonetics-ru`, `server-status`, `stage1-audit`, `stage2-*`, `stage25-*`).
- **`src/server/`** — локальный сервер на Go 1.22 (только stdlib, `go:embed` из `src/server/web/`).

## 5. Жёсткие технические ограничения

1. **Чистый офлайн-стек:** HTML5, CSS3, нативные ES6 Modules JavaScript, процедурный SVG, локальные JSON и локальные MP3. Никаких npm-зависимостей в рантайме, сборщиков, внешних CDN и Google Fonts.
2. **Без top-level `node:` импортов в браузерных модулях:** допустим только динамический `await import('node:...')` внутри Node-ветки.
3. **Концепция «все предметы сразу»:** в интерфейсе отображаются все зарегистрированные в `SubjectRegistry` предметы одновременно (никакой заглушки «3-й предмет — скоро» и выбора единственного 3-го предмета родителем).
4. **Грамотный русский язык и запрет заглушек:** никаких `TODO`, пустых обработчиков или хардкода примеров вместо генератора.
5. **Детерминированность:** в генераторах и при выборке вариантов использовать только `src/js/engine/rng.js` (`Math.random()` запрещён).
6. **Обратная совместимость состояния:** сохранять `STORAGE_KEY = 'vpr4_state_v1'` и бесшовные миграции `v1 -> v2 -> v3`.
7. **Достоверность контента:** в боевой экзамен попадают только записи с `"verified": true`. В `stressWords` и `rus_04` запрещены буква `ё` и односложные слова; в `variants-part1.json` требуется `>= 3` размеченных пунктограмм.
8. **Диктант только на бумаге:** задание `rus_01` выполняется в бумажной тетради без ввода текста с клавиатуры.
9. **Соблюдение UI Style Guide (`docs/ui-style-guide.md`):** только светлая тема, эталон FullHD+ (`1920×1080`) + обязательная адаптация без переполнений для ноутбуков `1280×720`/`1366×768` (включая масштаб 125%) и планшетов `768–1024px`, печать отчётов (`@media print`), `.skip-link`, `Escape` и focus trap. Телефонные `< 768px` костыли не добавлять.

## 6. Контракт генераторов

Каждый генератор экспортирует `meta`, `generate(seed, ...)` и `evaluate(userAnswer, task)` и использует `attachTaskPassport()`:

- **`meta`:** `id`, `subject`, `taskNumber`, `title`, `vprYear`, `maxPoints`, `codifierTopic`, `widgetType`, `supportsDifficulty`, `subTypes`.
- **`generate(...)`:** возвращает паспортные поля `subject`, `vprYear`, `taskNumber`, `maxPoints`, `codifierTopic`, а также `id`, `seed`, `promptHtml`, `inputSchema`, `correctAnswer`, `hints`, `solutionSteps`.
- **`evaluate(userAnswer, task)`:** возвращает `{ points, isFullCorrect, feedback }` (и `needsManualReview` при необходимости ручной проверки).
- **Математика:** целые неотрицательные числа `0..1 000 000` (`MAX_GRADE4_VALUE`), деление без остатка, в №9 ровно 1 решение, в №11 арифметический разбор без уравнений с `x`, склонение через `pluralize()`.

## 7. Хранение прогресса

- Схема: `SCHEMA_VERSION = 3`, ключ `localStorage`: `vpr4_state_v1`.
- Резервный ключ повреждённого сохранения: `vpr4_state_v1_corrupted_backup`.
- Черновики: `vpr4_scratchpad_v1:<taskId>:<seed>`.
- Явный экспорт/импорт: кнопки **«Сохранить прогресс»** и **«Загрузить прогресс»**, файл по умолчанию `ВПР_Прогресс.json`.

## 8. Протокол обязательных проверок

```bash
node src/qa-cli.mjs            # оба предмета (11 000 математических задач + 320 записей русского банка)
node src/qa-cli.mjs math       # только математика
node src/qa-cli.mjs russian    # только русский язык
node src/qa-cli.mjs 5          # одно математическое задание (1..11)
node --test src/tests/*.test.mjs
bash -n src/scripts/build.sh src/scripts/build-server.sh
go test ./src/server && go vet ./src/server
```

Браузерный раннер и песочница виджетов: `src/qa-runner.html` (`/qa-runner.html`).

## 9. Сборка, запуск, релизы и версионирование

- **Лаунчеры из репозитория** (Go 1.22+): `./Start-Linux.command`, `Start-Windows.bat` (`VPR4_ADDR`, `VPR4_NO_TERMINAL=1`).
- **Статическая сборка:** `bash src/scripts/build.sh` (или `src\scripts\build.bat`).
- **Сборка Go-сервера:** `bash src/scripts/build-server.sh [цели]` (или `src\scripts\build-server.bat`) → `bin/`.
- **Скрипт локальных MP3:** `python3 src/scripts/generate-dictation-audio.py --dry-run`.
- **CI/CD:** `.github/workflows/pages.yml` и `.github/workflows/server-release.yml`.
- **Версии и теги:** строго `v` + целое число (`v1`, `v2`, `v3`, …).

## 10. Протокол работы агента и Git

- Всегда начинай с чтения `docs/STATUS.md` и активного плана этапа.
- Перед изменением или импортом существующих модулей проверяй их реальные `export`.
- Коммиты создавать **только в ветке `main`**; отдельные ветки не создавать без явного запроса.
- Никогда не выполнять `git push` без явного указания пользователя.
- После изменений в `src/` пересобирать `build/` и синхронизировать `src/server/web/`, прогонять проверки и обновлять `docs/STATUS.md`.

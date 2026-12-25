# ПЛАН (Этап 2): Тренажёр ВПР (4 класс, 2026/2027) — Русский язык и Кабинет родителя

> План разбит на **15 небольших атомарных шагов** (примерно по 300–550 строк кода или JSON на шаг), чтобы его надёжно выполняла локальная модель **Mistral 5 Nano (256K контекст)** без переполнения и потерь согласованности.

## Источники истины
- `docs/STATUS.md` — оперативный статус проекта (читать в начале каждой сессии первым).
- `docs/stage-2-task.md` — детальное ТЗ текущего Этапа 2 (главный документ для реализации, контракты `widgetType`, форматов ответов и QA-инвариантов).
- `docs/stage-1-roadmap.md` — журнал завершённого Этапа 1 (справочник по именам файлов каркаса).
- `docs/overall-task.md` — общее видение проекта на будущее (только для контекста; 3-й предмет в Этапе 2 НЕ реализуем).

---

## Протокол работы агента (ОБЯЗАТЕЛЬНО В КАЖДОЙ СЕССИИ)

**Правила Git:**
- Всегда создавай коммиты **только в ветке `main`**. Отдельные ветки не создавай, пока пользователь не попросит.
- **Никогда не выполняй `git push`** без явного указания пользователя.

При получении команды «продолжи» (например, `@docs/stage-2-roadmap.md продолжи`) выполняй строго этот алгоритм:

1. **Прочитай `docs/STATUS.md`** и найди в разделе «План реализации» **первый незавершённый шаг** со статусом `[ ]`.
2. **Изучи контекст экономно:**
   - Прочитай раздел «Журнал прогресса» в конце этого файла.
   - Прочитай только те разделы `docs/stage-2-task.md`, которые указаны в текущем шаге.
   - Перед изменением или импортом существующих файлов обязательно прочитай их реальные `export` и структуру.
3. **Выполни РОВНО ОДИН шаг:** запрещено забегать вперёд и начинать следующий шаг в этой же сессии.
4. **Пройди самопроверку без регрессий:** выполни все команды проверки текущего шага. Математика Этапа 1 должна продолжать проходить **100% PASS** на каждом шаге. Чини любые ошибки до кода выхода `0`.
5. **Обнови оба файла статуса:**
   - В `docs/stage-2-roadmap.md`: поставь `[x]` на выполненном шаге и его подпунктах, обнови блок «Статус проекта» и добавь краткую запись в «Журнал прогресса» (созданные/изменённые файлы, ключевые экспорты, итоги проверок и заметки для следующей сессии).
   - В `docs/STATUS.md`: обнови счётчик шагов, следующий шаг, созданные файлы и результаты проверок.
6. **Закоммить прямо в ветку `main`:**
   - Убедись, что активная ветка — `main`.
   - Выполни `git add -A` и `git commit -m "stage-2/step-N: краткое описание на русском"` (обновлённые `docs/stage-2-roadmap.md` и `docs/STATUS.md` обязаны попасть в коммит).
7. **Остановись и отчитайся:** выведи краткий отчёт (файлы, итог проверок, хеш коммита) и заверши ответ фразой:
   > Шаг N завершён и закоммичен в `main`. Можно делать `/clear` и запускать `@docs/stage-2-roadmap.md продолжи`.

---

## Правила надёжности для локальной модели (Mistral 5 Nano, 256K)

1. **Без top-level `node:` импортов в браузерных модулях:** `src/js/engine/russian-bank.js` и `src/qa-cli.mjs` импортируются в браузере (приложение и `src/qa-runner.html`). В них запрещён `import ... from 'node:...'` на верхнем уровне — только динамический `await import('node:fs/promises')` внутри Node-ветки (когда нет `window`/`fetch`).
2. **Не трогать эталоны:** не удаляй существующие записи из `src/data/russian/` и **не переписывай** `src/js/engine/phonetics-ru.js` (импортируй `validateTask05Item` напрямую).
3. **Не считать «в уме»:** число слов в диктанте/тексте, 0-based индексы слов, индексы ударения, склейку морфем и фонетику всегда проверяй запуском `node src/qa-cli.mjs russian` и правь строго по выводу ошибок.
4. **Сохранять `STORAGE_KEY = 'vpr4_state_v1'`:** не переименовывай ключ `localStorage`, чтобы сохранения Этапа 1 мигрировали прозрачно.
5. **Точные контракты:** при создании адаптеров, виджетов и UI строго используй имена `widgetType`, форматы `correctAnswer`/`userAnswer`, `pos` и селектов из раздела 2.3 `docs/stage-2-task.md`.
6. **Никаких заглушек:** никаких `// TODO`, `...` вместо данных, пустых обработчиков или `Math.random()` в генераторах/семплерах (используй только `src/js/engine/rng.js`).
7. **Чистый офлайн-стек:** HTML5, CSS3, нативный ES6 Modules JS, процедурный SVG, локальные JSON/MP3. Никаких npm-зависимостей для рантайма, сборщиков и внешних CDN.
8. **Диктант — только в бумажной тетради:** в `rus_01` ввод текста с клавиатуры намеренно запрещён.

---

## Статус проекта (обновляется агентом после каждого шага)

- **Текущий этап:** Этап 2 (Русский язык ВПР-2027 + Кабинет родителя)
- **Выполнено шагов:** 15 / 15
- **Следующий шаг к выполнению:** отсутствует, план Этапа 2 завершён
- **Последний коммит этапа 2:** `stage-2/step-15`

---

## План реализации (Этап 2 — 15 шагов)

### [x] Шаг 1: Конфиг русского языка, `ALL_TASK_IDS`, миграция состояния (`v1 -> v2`) и `parent-store.js`
**Читать:** `docs/stage-2-task.md` §§1.1, 1.3, 2.1, 5.1; текущие `src/js/state/gamification.js`, `src/js/state/mastery.js`, `src/js/state/storage.js`.
- [x] Создать недостающие каталоги `src/audio/russian/` (с файлом-памяткой `README.txt` о формате опциональных MP3 `dict_01.mp3`), `src/js/generators/russian/` и `src/js/ui/views/parent/`. Существующий каталог `src/data/russian/` сохранить.
- [x] Создать `src/config/russian-vpr2027.json` (структура совместима с `validateExamConfig()`): `vprYear: 2027`, `subject: "russian"`, `exam` (`totalMaxPoints: 38`, `durationMinutes: 45`), `parts.part1` (12 б., пороги `0–4 / 5–7 / 8–10 / 11–12`), `parts.part2` (26 б., пороги `0–9 / 10–15 / 16–21 / 22–26`), `topics` (15 заданий с `taskId`, `number`, `part`, `title`, `maxPoints`, `checkType`, `widgetType`), корневой `gradeThresholds` (`0–14 / 15–23 / 24–32 / 33–38`) и `dictationScoring` (таблицы К1 и К2).
- [x] Обновить `src/js/state/gamification.js`: добавить экспорты `MATH_TASK_IDS` (`math_01`–`math_11`), `RUSSIAN_TASK_IDS` (`rus_01`–`rus_15`), `ALL_TASK_IDS`; сохранить `TASK_IDS` (= `MATH_TASK_IDS`) для обратной совместимости тестов Этапа 1 и бейджа `full_ready`.
- [x] Обновить `src/js/state/mastery.js`: переключить валидацию/создание/нормализацию `skills`, `errorQueue` и `getRecommendationDetails()` на `ALL_TASK_IDS` (сохранив сигнатуры всех экспортов).
- [x] Создать `src/js/state/migrations.js` (`migrateState(raw, now)`): бесшовная миграция `schemaVersion: 1` (или `undefined`) → `2` с добавлением `settings` (`activeSubject`, `enabledSubjects`, `ttsVoice`, `ttsRate`, `ttsPauseSec`, `lastBackupAt`), `parent` (`pinHash` = SHA-256 от `"0000"`, `pinConfigured: false`, `pinnedTopics: []`), `reviewQueue: []`, `pendingNotifications: []`, навыков `rus_01`–`rus_15` и полей `subject: "math"`, `part: null`, `status: "graded"` для старых записей `examHistory`.
- [x] Обновить `src/js/state/storage.js`: сохранить `STORAGE_KEY = 'vpr4_state_v1'`, поднять `SCHEMA_VERSION = 2`, вызвать `migrateState()` в `normalizeState()`, отклонять `schemaVersion > 2`, переключить `perTask`/`errorQueue`/`activeExam` на `ALL_TASK_IDS`, поддержать `number` `1..15`, поля `subject`/`part`/`variantId`/`status`/`autoScore`/`manualScore`/`reviews`/`dictationDone`/`highlights` и допуск `null` для `primaryScore`/`grade`/`perTask[id]` в статусе `pending_review`. Если `parent.pinConfigured === false`, сбрасывать `pinHash` на `DEFAULT_PIN_HASH`.
- [x] Создать `src/js/state/parent-store.js`:
  - `DEFAULT_PIN_HASH = '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0'`;
  - `hashPin(pin)` — стандартный SHA-256 hex в нижнем регистре (Web Crypto API + чистый JS SHA-256 фолбэк с **идентичным** выходом);
  - `verifyPin`, `setPin`, `resetPin`, in-memory флаг сессии (`isParentUnlocked`, `unlockParent`, `lockParent`);
  - управление `reviewQueue` (`enqueueReviewItem`, `getPendingReviews`, `countPendingReviews`, `resolveReviewItem`);
  - управление `pinnedTopics` (`togglePinnedTopic`, лимит до 3 тем);
  - `finalizeRussianExamIfReady(state, examId, config, now)` — перевод `pending_review -> graded`, расчёт `autoScore + manualScore`, ориентировочной оценки части и сводной оценки Ч.1+Ч.2 (из 38 б.), обновление `mastery`/`errorQueue`, **однократное** начисление XP и добавление записи в `pendingNotifications`;
  - `dismissNotification(state, notificationId)`.
- [x] Создать `src/tests/stage2-state.test.mjs`: тесты миграции `v1 -> v2` (данные математики сохраняются), сброса PIN при `pinConfigured: false`, совпадения JS-фолбэка `hashPin('0000')` с `DEFAULT_PIN_HASH`, лимита `pinnedTopics` и финализации экзамена с `pendingNotifications`.

**Проверка Шага 1:**
```bash
node --check src/js/state/gamification.js src/js/state/mastery.js src/js/state/migrations.js src/js/state/storage.js src/js/state/parent-store.js
node --test src/tests/stage2-state.test.mjs src/tests/stage1-audit.test.mjs src/tests/phonetics-ru.test.mjs src/tests/server-status.test.mjs
node src/qa-cli.mjs
```
Ожидается: **100% PASS**, код выхода `0`.

---

### [x] Шаг 2: Движки `dictation-grader.js`, `russian-bank.js` и расширение `src/qa-cli.mjs`
**Читать:** `docs/stage-2-task.md` §§1.2, 3.2, 6.1; текущий `src/qa-cli.mjs`.
- [x] Создать `src/js/engine/dictation-grader.js`: экспорт `gradeDictation(errors, scoringConfig)` — учёт `isRepeated: true` (если все ошибки типа повторяющиеся, считается `1`; если есть обычная — повторные не штрафуют) и дедупликация по непустому `(type, ruleKey)`. Возврат `{ k1, k2, total, maxTotal: 7, spellingErrors, punctuationErrors, repeatedIgnored }`.
- [x] Создать `src/js/engine/russian-bank.js`: **без top-level `import` из `node:*`**. В браузере — `fetch()`, в Node — динамический `await import('node:fs/promises')`. Экспорты: `preloadRussianBanks()`, `isRussianBanksLoaded()`, `resetRussianBanksCache()`, `getRussianConfig()`, `getPart1Variants({ verifiedOnly })`, `getPart2Variants({ verifiedOnly })`, `getDrillsBank({ verifiedOnly })`, `sampleUnique(items, count, seed, salt)` (строго через `src/js/engine/rng.js`).
- [x] Расширить `src/qa-cli.mjs` (**без top-level `import` из `node:*`**):
  - поддержать аргументы: без аргументов (оба предмета), `math`, `russian`, `<1..11>` (одно математическое задание);
  - импортировать `validateTask05Item` напрямую из `./js/engine/phonetics-ru.js`;
  - добавить `RUSSIAN_QA_THRESHOLDS` (стартовые пороги под подготовительные банки: `minPart1: 3`, `minPart2: 3`, `minDrills: { stressWords: 20, phoneticSentences: 16, lexicalPairs: 16, morphemeWords: 16, morphologyItems: 15 }`, `checkAdapters: false`);
  - реализовать проверки всех 9 инвариантов из раздела 6.1 `docs/stage-2-task.md` (включая `task03.tokens` = только слова без знаков препинания, `chunks.join(' ') === sentence.text`, отсутствие дефисов в диктантах, проверку `dictation-grader.js`, проверку баланса/уникальности `drills-bank.json` когда пороги подняты).
- [x] Создать `src/tests/stage2-engines.test.mjs`: граничные тесты `gradeDictation()` (0..5+ ошибок, однотипные, `ruleKey`), тесты `preloadRussianBanks()` и детерминированного `sampleUnique()`.

**Проверка Шага 2:**
```bash
node --check src/js/engine/dictation-grader.js src/js/engine/russian-bank.js src/qa-cli.mjs
node --test src/tests/stage2-engines.test.mjs src/tests/stage2-state.test.mjs src/tests/phonetics-ru.test.mjs
node src/qa-cli.mjs math
node src/qa-cli.mjs russian
node src/qa-cli.mjs 5
```
Ожидается: **100% PASS**, код выхода `0`.

---

### [x] Шаг 3: Расширение `drills-bank.json` (часть А: `stressWords` ≥ 80, `phoneticSentences` ≥ 60)
**Читать:** `docs/stage-2-task.md` §4.3; `src/data/russian/drills-bank.json`.
- [x] Сохранить все стартовые записи в `src/data/russian/drills-bank.json` (не удалять и не переписывать без необходимости).
- [x] Расширить `stressWords` с 20 до **≥ 80 уникальных слов** из орфоэпического минимума 4 класса (`verified: true`, точный `stressIndex` на русскую гласную, понятный `hint`).
- [x] Расширить `phoneticSentences` с 16 до **≥ 60 уникальных предложений** (не менее **15** на каждый `trait`: `all_hard`, `all_soft`, `all_voiced`, `all_voiceless`), все строго проходят `validateTask05Item()`.
- [x] В `src/qa-cli.mjs` поднять пороги `stressWords: 80`, `phoneticSentences: 60` в `RUSSIAN_QA_THRESHOLDS`.

**Проверка Шага 3:**
```bash
node src/qa-cli.mjs russian
node src/qa-cli.mjs math
```
Ожидается: **100% PASS**, код выхода `0` (0 ошибок ударений, фонетики и дублей).

---

### [x] Шаг 4: Расширение `drills-bank.json` (часть Б: `lexicalPairs` ≥ 60, `morphemeWords` ≥ 60, `morphologyItems` ≥ 40)
**Читать:** `docs/stage-2-task.md` §4.3; `src/data/russian/drills-bank.json`.
- [x] Сохранить все стартовые записи в `src/data/russian/drills-bank.json`.
- [x] Расширить `lexicalPairs` с 16 до **≥ 60 уникальных слов** (не менее **30** `synonym` и **30** `antonym`, по 3–6 допустимых `acceptedAnswers`).
- [x] Расширить `morphemeWords` с 16 до **≥ 60 уникальных слов** (с приставкой, суффиксом, нулевым окончанием `""` и допустимыми `alternatives`; точная склейка морфем, ровно 1 корень).
- [x] Расширить `morphologyItems` с 15 до **≥ 40 уникальных предложений** (не менее **14** `rus_12`, **13** `rus_13`, **13** `rus_14`; `tense` строго `прошедшее` / `настоящее` / `будущее`).
- [x] В `src/qa-cli.mjs` поднять `minDrills` до финальных `80 / 60 / 60 / 60 / 40` (включая проверку баланса по `trait`, `mode` и `taskType`).

**Проверка Шага 4:**
```bash
node src/qa-cli.mjs russian
node src/qa-cli.mjs math
```
Ожидается: **100% PASS**, код выхода `0`.

---

### [x] Шаг 5: Расширение `variants-part1.json` (10 верифицированных вариантов Ч. 1)
**Читать:** `docs/stage-2-task.md` §4.1; `src/data/russian/variants-part1.json`.
- [x] Сохранить эталонные варианты `p1_v01`–`p1_v03` (не удалять содержание).
- [x] Дописать **7 уникальных верифицированных вариантов** `p1_v04`–`p1_v10` (`verified: true`, `audioFile: null`, темы для 4 класса: природа, животные, времена года, походы, Волга / родной край, школа, ремёсла):
  - каждый диктант: **65–85 русских слов**, без дефисов, `fullText === sentences.map(s => s.text).join(' ')`, `chunks.join(' ') === sentence.text`, разбор ключевых `orthograms` и `punctograms`;
  - `task02`: `targetSentenceIndex` (1-based), `homogeneousWordIndices` (0-based, без пунктуации), `hints`, `explanation`;
  - `task03`: `tokens` — **только слова целевого предложения в том же порядке и регистре, без знаков препинания**, допустимые `role` и `pos`.
- [x] В `src/qa-cli.mjs` поднять `minPart1: 10`.

**Проверка Шага 5:**
```bash
node src/qa-cli.mjs russian
node src/qa-cli.mjs math
```
Ожидается: **100% PASS**, код выхода `0`.

---

### [x] Шаг 6: Расширение `variants-part2.json` — партия 1 (`p2_v04`–`p2_v06`, итого 6 вариантов)
**Читать:** `docs/stage-2-task.md` §4.2; `src/data/russian/variants-part2.json`.
- [x] Сохранить эталонные варианты `p2_v01`–`p2_v03` **без изменений**.
- [x] Дописать **3 уникальных верифицированных варианта** `p2_v04`–`p2_v06` (`verified: true`, тексты 140–220 слов в 3–4 абзацах, сквозная нумерация `num: 1..N`):
  - полные задания `rus_04`–`rus_15` в каждом варианте;
  - `rus_05` строго проходит `validateTask05Item()`;
  - во всех `rus_09`–`rus_14` есть `sentenceNum`, указанные слова/словосочетания есть в этом предложении;
  - `rus_06`–`rus_09` и `rus_15`: сумма `rubricCriteria[].maxPoints` равна `maxPoints` задания.
- [x] В `src/qa-cli.mjs` поднять `minPart2: 6`.

**Проверка Шага 6:**
```bash
node src/qa-cli.mjs russian
node src/qa-cli.mjs math
```
Ожидается: **100% PASS**, код выхода `0`.

---

### [x] Шаг 7: Расширение `variants-part2.json` — партия 2 (`p2_v07`–`p2_v10`, итого 10 вариантов)
**Читать:** `docs/stage-2-task.md` §4.2; `src/data/russian/variants-part2.json`.
- [x] Сохранить `p2_v01`–`p2_v06` без изменений.
- [x] Дописать **4 уникальных верифицированных варианта** `p2_v07`–`p2_v10` (разнообразие жанров: рассказы о природе, научно-познавательные миниатюры, поучительные истории, пословицы).
- [x] В `src/qa-cli.mjs` поднять `minPart2: 10` и проверить отсутствие дублирующихся заголовков/текстов во всех 10 вариантах Части 1 и 10 вариантах Части 2.

**Проверка Шага 7:**
```bash
node src/qa-cli.mjs russian
node src/qa-cli.mjs math
```
Ожидается: **100% PASS**, код выхода `0`.

---

### [x] Шаг 8: Адаптеры заданий `src/js/generators/russian/` и полный прогон `qa-cli.mjs`
**Читать:** `docs/stage-2-task.md` §§2.2, 2.3, 6.1; `src/js/generators/math/index.js` (для соблюдения единого стиля реестра).
- [x] Создать `src/js/generators/russian/part1-tasks.js` — адаптеры `rus_01`, `rus_02`, `rus_03` (`meta`, `generate(seed, difficulty, options)`, `evaluate(userAnswer, task)` строго по §2.3).
- [x] Создать `src/js/generators/russian/drill-tasks.js` — адаптеры `rus_04`, `rus_05`, `rus_10`, `rus_11` (поддержка режима тренировки из `drills-bank.json` и экзаменационного режима из варианта `options.variant` / `options.mode === 'exam'`, гибридный `evaluate()` для `rus_10` с `needsManualReview`/`canEscalate`).
- [x] Создать `src/js/generators/russian/text-tasks.js` — адаптеры `rus_06`–`rus_09`, `rus_12`–`rus_15` (`rus_06`–`rus_09`, `rus_15` с поддержкой `rubricScores` при проверке; `rus_12`–`rus_14` с переключением `drills-bank.json` в тренировке и `variants-part2.json` в экзамене).
- [x] Создать `src/js/generators/russian/index.js` — единый реестр `rus_01`–`rus_15` (`getRussianGenerator`, `getRegisteredRussianGenerators`, `hasRussianGenerator`, `RUSSIAN_GENERATORS`).
- [x] В `src/qa-cli.mjs` переключить `checkAdapters: true` — прогнать `evaluate()` для всех 15 заданий (верные, частичные, неверные ответы, гибридный `rus_10` с `ё`/`е` и эскалацией).

**Проверка Шага 8:**
```bash
node --check src/js/generators/russian/part1-tasks.js src/js/generators/russian/drill-tasks.js src/js/generators/russian/text-tasks.js src/js/generators/russian/index.js src/qa-cli.mjs
node src/qa-cli.mjs
```
Ожидается: **100% PASS** (Математика + полный Русский язык), код выхода `0`.

---

### [x] Шаг 9: Виджеты диктанта (`dictation-player.js`, `dictation-checker.js`) и стили
**Читать:** `docs/stage-2-task.md` §§3.1, 3.2; `src/css/widgets.css`.
- [x] Создать `src/js/ui/widgets/dictation-player.js`:
  - при непустом `audioFile` — HTML5 `<audio>` с запасным вариантом озвучки через Web Speech API; при `audioFile === null` — `<audio>` **не создаётся** (без 404);
  - Web Speech API (`ru-RU` / `settings.ttsVoice`, скорость `0.65x–1.0x`, пауза `3–10 сек`), запасной режим «Диктует родитель»;
  - 3 фазы (Знакомство → Диктовка по `chunks` с кнопками «Повторить фразу», «Назад», «Пауза» → Проверка);
  - завершающая кнопка «Я дописал(а) диктант в тетради» (без поля набора текста диктанта);
  - `destroy()` обязательно вызывает `window.speechSynthesis?.cancel()`, останавливает `<audio>` и очищает таймеры.
- [x] Создать `src/js/ui/widgets/dictation-checker.js`:
  - эталонный текст с переключателем подсветки орфограмм/пунктограмм и подсказок правил;
  - клик по слову/знаку: Орфографическая / Пунктуационная / Повторяющаяся (однотипная) / Снять отметку;
  - живой пересчёт К1/К2 через `gradeDictation()` из `src/js/engine/dictation-grader.js`.
- [x] Добавить стили в `src/css/widgets.css` (не ломая стили математики).

**Проверка Шага 9:**
```bash
node --check src/js/ui/widgets/dictation-player.js src/js/ui/widgets/dictation-checker.js
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const walk=async d=>(await fs.readdir(d,{withFileTypes:true})).flatMap(e=>e.isDirectory()?[p.join(d,e.name)]:p.join(d,e.name));const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node src/qa-cli.mjs
```

---

### [x] Шаг 10: Виджеты чтения, критериев и ударений (`text-reader.js`, `rubric-checker.js`, `stress-picker.js`)
**Читать:** `docs/stage-2-task.md` §§3.3, 3.6, 3.7; `src/css/layout.css`, `src/css/widgets.css`.
- [x] Создать `src/js/ui/widgets/text-reader.js`: разделённый экран от 900 px (45% текст с нумерацией предложений / 55% задания; на узких экранах — вкладка «Показать текст»), «Школьный маркер» (выделение предложений жёлтым цветом с сохранением списка `highlights`).
- [x] Создать `src/js/ui/widgets/rubric-checker.js`: режим ввода ученика (текстовое поле / список пунктов плана для `rus_07` / чекбокс «Ответил(а) в тетради») и режим проверки по критериям ФИОКО (0 баллов, 1 балл или 2 балла, эталонный образец, поле комментария родителя).
- [x] Создать `src/js/ui/widgets/stress-picker.js` (№4): 4 карточки слов, клик по любой русской гласной (включая `ё`) ставит чёткий знак ударения над буквой, режим показа правильных ответов и подсказок.
- [x] Дополнить стили в `src/css/widgets.css` и `src/css/layout.css`.

**Проверка Шага 10:**
```bash
node --check src/js/ui/widgets/text-reader.js src/js/ui/widgets/rubric-checker.js src/js/ui/widgets/stress-picker.js
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node src/qa-cli.mjs
```

---

### [x] Шаг 11: Конструктор морфем, разметка предложений и расширение `input-renderer.js`
**Читать:** `docs/stage-2-task.md` §§2.3, 3.4, 3.5; `src/js/ui/widgets/input-renderer.js`.
- [x] Создать `src/js/ui/widgets/morpheme-builder.js` (№11): 4 инструмента со школьными SVG-обозначениями (`Приставка ¬`, `Корень ⌒`, `Суффикс ∧`, `Окончание □` + «Нулевое окончание ∅»), выделение диапазона букв кликом и протягиванием (мышь + тач), SVG-слой поверх букв, «Сбросить», режим показа эталона.
- [x] Создать `src/js/ui/widgets/sentence-markup.js` (№2 и №3):
  - режим №2 (`sentence_homogeneous`): выбор предложения (без подсветки орфограмм) и клик по однородным членам;
  - режим №3 (`sentence_parse`): вкладки «Главные члены» (одинарная/двойная черта) и «Части речи» (теги над словом).
- [x] Расширить `src/js/ui/widgets/input-renderer.js`: поддержать все 12 русских `widgetType` (`dictation_notebook`, `sentence_homogeneous`, `sentence_parse`, `stress_picker`, `word_picker`, `rubric_text`, `rubric_plan`, `lexical_input`, `morpheme_builder`, `morphology_noun`, `morphology_adj`, `morphology_verb`), не ломая математические виджеты.
- [x] Дополнить стили в `src/css/widgets.css`.

**Проверка Шага 11:**
```bash
node --check src/js/ui/widgets/morpheme-builder.js src/js/ui/widgets/sentence-markup.js src/js/ui/widgets/input-renderer.js
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node src/qa-cli.mjs
```

---

### [x] Шаг 12: Интеграция Русского языка в интерфейс ученика (маршруты, Главная, Тренировка, Ошибки)
**Читать:** `docs/stage-2-task.md` §§1.1, 1.3, 2.3, 5.1; текущие `src/js/engine/task-runner.js`, `src/js/ui/views/shared.js`, `src/js/app.js`, `src/js/ui/views/home.js`, `src/js/ui/views/trainer.js`, `src/js/ui/views/errors.js`.

> Уточнение порядка на 25.12.2026: маршруты боевого ВПР и Кабинета родителя, а также кнопки перехода к ним подключаются в шагах 13 и 14 вместе с рабочими экранами. В шаге 12 не создаются неработающие ссылки и заглушки.

- [x] Обновить `src/js/engine/task-runner.js`: разрешение `rus_*` генераторов, бонус `HARD_TASK_NUMBERS` для `math_08/10/11` и `rus_03/11/12/13`, пропуск добавления в `errorQueue` и сброса `noHintStreak` при `evaluation.needsManualReview === true`.
- [x] Обновить `src/js/ui/views/shared.js`: предметно-осведомлённые `getTaskMeta(taskIdOrNum, subject)`, `makeTaskLink(taskNumber, params, subject)` (для математики сохранить `#/train/:num`, для русского `#/train/russian/:num`), форматирование ответов русского языка.
- [x] Обновить `src/js/app.js`: предзагрузка `preloadRussianBanks()`, маршрут `#/train/:subject/:taskNum` (с обратной совместимостью маршрутов Этапа 1) и обновление `settings.lastBackupAt` при экспорте JSON.
- [x] Обновить `src/js/ui/views/home.js`:
  - переключатель предметов (`Математика` | `Русский язык` | заблокированный `3-й предмет — скоро`);
  - баннер уведомлений из `pendingNotifications` (результат проверки родителем и начисленные XP без повторного начисления, кнопка «Понятно»);
  - блок «Рекомендуем повторить сегодня» с учётом `parent.pinnedTopics` (до 3 тем);
  - дерево навыков из 15 узлов Русского языка с разделением на Часть 1 и Часть 2; отображение сводной оценки Ч.1+Ч.2 при наличии обеих проверенных частей (кнопки запуска ВПР добавляются в Шаге 13).
- [x] Обновить `src/js/ui/views/trainer.js`: тренировки `rus_01`–`rus_15` (сплит-скрин `text-reader` для `rus_06`–`rus_09`, самопроверка или отправка в `reviewQueue` для ручных заданий, кнопка «Отправить на проверку родителю» для спорного `rus_10`).
- [x] Обновить `src/js/ui/views/errors.js`: отображение ошибок и математики, и русского языка с правильными ссылками и заголовками.

**Проверка Шага 12:**
```bash
node --check src/js/engine/task-runner.js src/js/ui/views/shared.js src/js/app.js src/js/ui/views/home.js src/js/ui/views/trainer.js src/js/ui/views/errors.js
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node src/qa-cli.mjs
```

---

### [x] Шаг 13: Боевой ВПР по Русскому языку (Часть 1 и Часть 2) и Отчёт
**Читать:** `docs/stage-2-task.md` §§2.1, 3.1, 3.6; текущие `src/js/engine/exam-builder.js`, `src/js/engine/exam-session.js`, `src/js/ui/views/exam.js`, `src/js/ui/views/exam-report.js`.
- [x] Добавить рабочие маршруты `#/exam/russian/part1` и `#/exam/russian/part2`, а на главной — кнопки «Боевой ВПР — Часть 1 (45 мин)» и «Боевой ВПР — Часть 2 (45 мин)».
- [x] Обновить `src/js/engine/exam-builder.js`: сборка вариантов русского языка (`buildRussianExamPart(config, part, seed, { variant })`) с использованием только `verified: true` вариантов, расчёт ориентировочной оценки отдельной части (`parts.part1/part2.gradeThresholds`) и сводной оценки пары Ч.1+Ч.2 по 38-балльной шкале (`calculateCombinedRussianScore(part1Entry, part2Entry, config)`).
- [x] Обновить `src/js/engine/exam-session.js`: поддержка `subject`, `part`, `variantId`, `dictationDone`, `highlights` и генерация задач русского языка для активной сессии.
- [x] Обновить `src/js/ui/views/exam.js`:
  - [x] **Боевой ВПР — Часть 1 (45 мин):** текст диктанта скрыт на `rus_01`, переход к `rus_02` и `rus_03` открывается после подтверждения «Я дописал(а) диктант в тетради» (`dictationDone: true`, напоминание не исправлять запись в тетради); при сдаче диктант отправляется в `reviewQueue`, статус записи `pending_review`.
  - [x] **Боевой ВПР — Часть 2 (45 мин):** разделённый экран `text-reader` (с сохранением `highlights`) для `rus_06`–`rus_15`; при сдаче ручные ответы (`rus_06`–`rus_09`, `rus_15`) и спорные непустые ответы `rus_10` отправляются в `reviewQueue`, статус записи `pending_review` (либо сразу `graded`, если все задания проверены автоматически).
- [x] Обновить `src/js/ui/views/exam-report.js`: отображение экзаменов математики и русского языка (Ч.1 / Ч.2), статуса «Ожидает проверки родителя» (`pending_review`) и финального отчёта (`graded`) с комментариями родителя, ориентировочной оценкой части и сводной оценкой Ч.1+Ч.2 (из 38 баллов).

**Проверка Шага 13:**
```bash
node --check src/js/engine/exam-builder.js src/js/engine/exam-session.js src/js/ui/views/exam.js src/js/ui/views/exam-report.js
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node src/qa-cli.mjs
```

---

### [x] Шаг 14: Кабинет родителя — часть 1 (`parent-gate`, `parent-dashboard`, `review-queue`, `heatmap`)
**Читать:** `docs/stage-2-task.md` §§5.1, 5.2 (Вкладки 1 и 2); `src/js/state/parent-store.js`.
- [x] Добавить рабочий маршрут `#/parent` и кнопку «Для родителей» с замком и красным бейджем непроверенных работ из `reviewQueue` в шапке приложения.
- [x] Создать `src/js/ui/views/parent/parent-gate.js`: ввод 4-значного PIN-кода, первичная настройка (плашка при стандартном `0000`), подсказка сброса через `"pinConfigured": false` в JSON-бэкапе, разблокировка только в оперативной памяти.
- [x] Создать `src/js/ui/views/parent/parent-dashboard.js`: оболочка с 4 вкладками, счётчиком очереди и кнопкой «Вернуться к ученику» (блокирует кабинет).
- [x] Создать `src/js/ui/views/parent/review-queue.js` (Вкладка 1):
  - группировка ожидающих работ по экзаменам и отдельным тренировкам;
  - проверка диктанта через `dictation-checker.js` и развёрнутых ответов (`rus_06`–`rus_09`, `rus_15`, спорный `rus_10`) через `rubric-checker.js`;
  - сохранение комментария родителя, вызов `finalizeRussianExamIfReady()` (перевод `pending_review -> graded`, обновление `mastery`/`errorQueue`, однократный бонус XP и запись в `pendingNotifications`).
- [x] Создать `src/js/ui/views/parent/heatmap.js` (Вкладка 2): единая матрица Математика (11) + Русский язык (15), цветовая индикация (зелёный / жёлтый / красный), кнопка «В план на сегодня» (`pinnedTopics` до 3 тем).
- [x] Добавить стили в `src/css/app.css` и `src/css/widgets.css`.

> Уточнение на 25.12.2026: в оболочке сохранены описания четырёх вкладок, но на этом шаге показаны только две рабочие — очередь проверки и тепловая карта. Аналитика и настройки подключаются вместе со своими модулями в Шаге 15; неработающие кнопки-заглушки не создаются.

**Проверка Шага 14:**
```bash
node --check src/js/ui/views/parent/parent-gate.js src/js/ui/views/parent/parent-dashboard.js src/js/ui/views/parent/review-queue.js src/js/ui/views/parent/heatmap.js
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node src/qa-cli.mjs
```

---

### [x] Шаг 15: Кабинет родителя — часть 2 (`analytics`, `parent-settings`), `src/qa-runner.html`, сборка и приёмка
**Читать:** `docs/stage-2-task.md` §§5.2 (Вкладки 3 и 4), 6.2, 7.
- [x] Создать `src/js/ui/views/parent/analytics.js` (Вкладка 3): фильтры (`Все` | `Математика` | `Русский Ч.1` | `Русский Ч.2` | `Русский Сводный`), процедурный SVG-график динамики баллов и оценок, сводные карточки, кликабельная таблица всех попыток (с переходом к отчёту).
- [x] Создать `src/js/ui/views/parent/parent-settings.js` (Вкладка 4): дата `settings.lastBackupAt`, кнопки «Сохранить полный бэкап (.json)» и «Восстановить из файла», выбор системного русского голоса (`settings.ttsVoice`), скорости (`ttsRate`), паузы (`ttsPauseSec`) + «Проверить звук», сводка `verified`-банков, ссылка на `qa-runner.html`, смена имени ученика, смена PIN, точечный сброс прогресса отдельной темы с подтверждением.
- [x] Подключить `analytics.js` и `parent-settings.js` в `src/js/ui/views/parent/parent-dashboard.js`.
- [x] Расширить `src/qa-runner.html`: добавить вкладку **«Русский язык: превью и песочница»** (выбор любого варианта Ч.1 / Ч.2 с подсветкой орфограмм, ключами и критериями + песочница виджетов `stress-picker`, `morpheme-builder`, `sentence-markup`, `dictation-player`).
- [x] Пересобрать статическую версию (`bash src/scripts/build.sh`) и проверить Go-сервер (`go test ./src/server && go vet ./src/server`).
- [x] Сверить все пункты раздела 7 «Критерии приёмки Этапа 2» в `docs/stage-2-task.md`.

**Проверка Шага 15:**
```bash
node -e "import('node:fs/promises').then(async fs=>{const p=await import('node:path');const files=[];const q=['src/js'];while(q.length){const d=q.pop();for(const e of await fs.readdir(d,{withFileTypes:true})){const full=p.join(d,e.name);if(e.isDirectory())q.push(full);else if(full.endsWith('.js'))files.push(full);}}let bad=0;for(const f of files){const txt=await fs.readFile(f,'utf8');for(const m of txt.matchAll(/import\s+(?:[\s\S]*?from\s+)?['\"](\.[^'\"]+)['\"]/g)){const target=p.resolve(p.dirname(f),m[1]);try{await fs.access(target);}catch{console.error('BROKEN:',f,'->',m[1]);bad++;}}}console.log('Checked',files.length,'files, broken:',bad);if(bad)process.exit(1);})"
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
bash src/scripts/build.sh
go test ./src/server && go vet ./src/server
```
Ожидается: **100% PASS**, код выхода `0` на всех проверках.

---

## Журнал прогресса

> Агент дописывает сюда короткую сводку после каждого завершённого шага, чтобы следующая сессия после `/clear` точно знала имена экспортов и принятые решения.

- **Шаг 1 — 23.12.2026:** созданы конфигурация `src/config/russian-vpr2027.json`, каталоги `src/audio/russian/`, `src/js/generators/russian/` и `src/js/ui/views/parent/`; добавлены `src/js/state/migrations.js`, `src/js/state/parent-store.js` и тест `src/tests/stage2-state.test.mjs`. В `gamification.js` появились `MATH_TASK_IDS`, `RUSSIAN_TASK_IDS` и `ALL_TASK_IDS`, в `mastery.js` и `storage.js` поддержаны все 26 тем. Миграция сохраняет прогресс Этапа 1, а `parent-store.js` реализует PIN, очередь проверки, закреплённые темы, финализацию экзаменов и уведомления. Проверки: синтаксис — успешно; модульные тесты — 23/23 PASS; `node src/qa-cli.mjs` — 11 000 задач, **100% PASS**, код выхода 0. Коммит: `stage-2/step-1`.
- **Шаг 2 — 23.12.2026:** созданы `src/js/engine/dictation-grader.js` с экспортом `gradeDictation()` и `src/js/engine/russian-bank.js` с предзагрузкой банков, синхронными геттерами, фильтрацией `verified` и детерминированной `sampleUnique()`. Расширен `src/qa-cli.mjs`: добавлены режимы `math`, `russian`, номера `1..11` и запуск обоих предметов, стартовые `RUSSIAN_QA_THRESHOLDS`, проверки всех банковских инвариантов и условная проверка адаптеров при `checkAdapters: true`. Создан `src/tests/stage2-engines.test.mjs`. Данные эталонных банков не изменялись. Проверки: синтаксис — успешно; модульные тесты — 18/18 PASS, фонетические проверки — 12/12 PASS; `node src/qa-cli.mjs math` — 11 000 задач, **100% PASS**; `node src/qa-cli.mjs russian` — 89 записей, **100% PASS**; `node src/qa-cli.mjs 5` — PASS; полный запуск обоих предметов — PASS; все Node-тесты — 31/31 PASS. Коммит: `stage-2/step-2`.
- **Шаг 3 — 23.12.2026:** расширен `src/data/russian/drills-bank.json`: `stressWords` — 80 уникальных верифицированных слов (добавлено 60), `phoneticSentences` — 60 уникальных предложений (добавлено 44; по 15 на каждый `trait`). Сохранены все стартовые записи; новые предложения прошли `validateTask05Item()` с запретом спорных дистракторов. В `src/qa-cli.mjs` подняты пороги `stressWords: 80` и `phoneticSentences: 60`; в `src/tests/stage2-engines.test.mjs` обновлены ожидания объёмов. Проверки: `node src/qa-cli.mjs russian` — 193 записи, **100% PASS**; `node src/qa-cli.mjs math` — 11 000 задач, PASS; модульные тесты — 18/18 PASS; `node --check src/qa-cli.mjs` и `git diff --check` — успешно. Коммит: `stage-2/step-3`.
- **Шаг 4 — 23.12.2026:** расширен `src/data/russian/drills-bank.json`: в `lexicalPairs` добавлено 44 записи, теперь всего 60 слов, по 30 `synonym` и 30 `antonym`, у каждой записи 3–6 допустимых ответов; в `morphemeWords` добавлено 44 слова, теперь всего 60 уникальных записей с точной склейкой морфем и ровно одним корнем, включая нулевые окончания и альтернативные разборы; в `morphologyItems` добавлено 25 предложений, теперь всего 40 записей с балансом 14 `rus_12`, 13 `rus_13` и 13 `rus_14`. Все стартовые записи сохранены; у исходной записи «ранний» добавлен третий допустимый ответ для нового порога. В `src/qa-cli.mjs` подняты `minDrills` до `80 / 60 / 60 / 60 / 40`, включив проверки баланса по `mode` и `taskType`; в `src/tests/stage2-engines.test.mjs` обновлены ожидания объёмов. Проверки: `node src/qa-cli.mjs russian` — 306 записей, **100% PASS**; `node src/qa-cli.mjs math` — 11 000 задач, **100% PASS**; модульные тесты — 31/31 PASS; `node --check src/qa-cli.mjs` и `git diff --check` — успешно. Коммит: `stage-2/step-4`.
- **Шаг 5 — 23.12.2026:** расширен `src/data/russian/variants-part1.json`: сохранены `p1_v01`–`p1_v03`, добавлены семь уникальных верифицированных вариантов `p1_v04`–`p1_v10` с диктантами на 65–68 слов и согласованными `task02`/`task03`. В `src/qa-cli.mjs` поднято `RUSSIAN_QA_THRESHOLDS.minPart1` до 10; в `src/tests/stage2-engines.test.mjs` обновлено ожидание объёма Части 1. Проверки: `node src/qa-cli.mjs russian` — 313 записей, **100% PASS**; `node src/qa-cli.mjs math` — 11 000 задач, **100% PASS**; все Node-тесты — 31/31 PASS; `node --check src/qa-cli.mjs` и `git diff --check` — успешно. Коммит: `stage-2/step-5`.
- **Шаг 6 — 24.12.2026:** расширен `src/data/russian/variants-part2.json`: сохранены `p2_v01`–`p2_v03` без изменений, добавлены уникальные верифицированные варианты `p2_v04`–`p2_v06` с текстами 148, 146 и 145 слов в трёх абзацах и полными заданиями `rus_04`–`rus_15`. Для всех новых вариантов проверены нумерация предложений, ссылки `sentenceNum`, склейка морфем, суммы критериев и фонетика `rus_05`. В `src/qa-cli.mjs` поднято `minPart2` до 6; в `src/tests/stage2-engines.test.mjs` обновлено ожидание количества вариантов. Проверки: `node src/qa-cli.mjs russian` — 316 записей, **100% PASS**; `node src/qa-cli.mjs math` — 11 000 задач, **100% PASS**; все Node-тесты — 31/31 PASS; исходные варианты подтверждены неизменными. Коммит: `stage-2/step-6`.
- **Шаг 7 — 24.12.2026:** в `src/data/russian/variants-part2.json` сохранены варианты `p2_v01`–`p2_v06` без изменения содержания и добавлены четыре уникальных верифицированных варианта `p2_v07`–`p2_v10`: «Радуга над рекой», «Как растения пьют воду», «Одна минута терпения» и «Слова, которые помогают». Тексты содержат 143, 144, 148 и 145 слов в трёх абзацах, у каждого варианта есть полные задания `rus_04`–`rus_15`. В `src/qa-cli.mjs` поднято `minPart2` до 10 и добавлена общая проверка отсутствия дублей заголовков и текстов между Частью 1 и Частью 2; в `src/tests/stage2-engines.test.mjs` обновлено ожидание количества вариантов. Проверки: `node src/qa-cli.mjs russian` — 320 записей, **100% PASS**; `node src/qa-cli.mjs math` — 11 000 задач, **100% PASS**; все Node-тесты — 31/31 PASS; синтаксис и `git diff --check` — успешно. Коммит: `stage-2/step-7`.
- **Шаг 8 — 24.12.2026:** созданы адаптеры `rus_01`–`rus_15` в `src/js/generators/russian/part1-tasks.js`, `drill-tasks.js` и `text-tasks.js`, общий модуль `common.js` и единый реестр `index.js` с экспортами `getRussianGenerator`, `getRegisteredRussianGenerators`, `hasRussianGenerator` и `RUSSIAN_GENERATORS`. Реализованы синхронная генерация после предзагрузки банков, тренировочный и экзаменационный источники, точные форматы ответов, частичное оценивание, ручные критерии и гибридная эскалация `rus_10`. В `src/qa-cli.mjs` включён `checkAdapters: true` и расширены проверки правильных, частичных, неверных и ручных ответов. Эталонные JSON-банки и `phonetics-ru.js` не изменялись. Проверки: синтаксис — успешно; все Node-тесты — 31/31 PASS; полный `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; дополнительная сверка всех вариантов и тренировочных выборок — 225 задач без ошибок. Коммит: `stage-2/step-8`.
- **Шаг 9 — 24.12.2026:** созданы `src/js/ui/widgets/dictation-player.js` и `src/js/ui/widgets/dictation-checker.js`, дополнен `src/css/widgets.css`. Плеер экспортирует `DictationPlayer`, `createDictationPlayer`, `DICTATION_PHASES`, `normalizeDictationSettings`, `resolveAudioUrl` и `flattenDictationChunks`; реализованы три фазы, локальный MP3 только при непустом `audioFile`, синтез речи с русской озвучкой, скорость и паузы, режим родителя, повтор фразы, возврат к предложению и полная очистка ресурсов в `destroy()`. Проверщик экспортирует `DictationChecker`, `createDictationChecker`, `tokenizeDictationSentence` и `DEFAULT_DICTATION_SCORING`; поддерживает подсветку правил, отметки орфографических, пунктуационных и повторяющихся ошибок, комментарии и живой расчёт К1/К2 через `gradeDictation()`. В тренировке после завершения автоматически открывается проверка; для боевого режима завершение возвращает `dictationDone: true` через обратный вызов `onComplete`, а подключение к экзамену и `reviewQueue` остаётся за Шагом 13. Проверки: синтаксис — успешно; относительные импорты — 45 файлов, битых 0; браузерная проверка в Chromium — PASS; все Node-тесты — 31/31 PASS; полный `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; `git diff --check` — успешно. Коммит: `stage-2/step-9`.
- **Шаг 10 — 25.12.2026:** созданы `src/js/ui/widgets/text-reader.js`, `src/js/ui/widgets/rubric-checker.js` и `src/js/ui/widgets/stress-picker.js`, дополнены `src/css/widgets.css` и `src/css/layout.css`, добавлен тест `src/tests/stage2-widgets.test.mjs`. Читалка экспортирует `TextReader`, `createTextReader` и `normalizeReadingText`: поддерживает абзацы, сквозную нумерацию предложений, разделённый экран от 900 px, узкий режим и «Школьный маркер» с сохранением `highlights`. Проверщик критериев экспортирует `RubricChecker`, `createRubricChecker`, `normalizeRubricAnswer`, `normalizeRubricCriteria`, `calculateRubricScore` и `parsePlanText`: есть ввод текста, пункты плана для `rus_07`, отметка тетради, самопроверка, эталон, баллы по критериям и комментарий родителя; при загрузке готового ответа сохраняются баллы и комментарий. Виджет ударений экспортирует `StressPicker`, `createStressPicker`, `normalizeStressWords` и `scoreStressAnswers`: четыре карточки, все гласные включая `ё`, знак ударения, проверка с начислением 2 балла за все верные ответы, 1 балл за три верных ответа и 0 баллов иначе, эталон и подсказки. Проверки: синтаксис — успешно; относительные импорты — 48 файлов, битых 0; все Node-тесты — 36/36 PASS; полный `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; статическая сборка — успешно; браузерная проверка в Chromium на 1920×1080 — PASS; `git diff --check` — успешно. Математические генераторы, JSON-банки и `phonetics-ru.js` не изменялись. Коммит: `stage-2/step-10`.
- **Шаг 11 — 25.12.2026:** созданы `src/js/ui/widgets/morpheme-builder.js` и `src/js/ui/widgets/sentence-markup.js`, общий модуль `src/js/ui/widgets/russian-fields.js` для выбора слов и морфологических признаков, расширены `src/js/ui/widgets/input-renderer.js`, `src/js/ui/widgets/dictation-player.js`, `src/css/widgets.css` и тест `src/tests/stage2-widgets.test.mjs`. Конструктор морфем поддерживает клик и протягивание мышью или касанием, SVG-обозначения, нулевое окончание, сброс, эталон и альтернативные разборы. Разметка предложений поддерживает однородные члены, главные члены и части речи. `input-renderer.js` подключает все 12 русских `widgetType`; в плеере добавлены `setValue()` и `setDisabled()` для восстановления сохранённого ответа. Ключевые экспорты новых модулей: `MorphemeBuilder`, `SentenceMarkup`, `WordPicker`, `MorphologyInput`, `RUSSIAN_WIDGET_TYPES` и помощники нормализации. Проверки: синтаксис — успешно; все Node-тесты — 40/40 PASS; относительные импорты — 51 файл, битых 0; полный `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; браузерная проверка — все 15 заданий в режимах тренировки и экзамена, правильные ответы и ручная проверка, математические виджеты — без ошибок; статическая сборка — успешно. Коммит: `stage-2/step-11`.
- **Шаг 12 — 25.12.2026:** интегрированы русский язык и предметные маршруты тренировок в `src/js/engine/task-runner.js`, `src/js/ui/views/shared.js`, `src/js/app.js`, `src/js/ui/views/home.js`, `src/js/ui/views/trainer.js` и `src/js/ui/views/errors.js`. Добавлены разрешение `rus_*`, бонусы за сложные задания, защита прогресса при ручной проверке, форматирование русских ответов, предзагрузка банков, переключатель предметов, уведомления, закреплённые темы, дерево из 15 навыков, разделённый вид текста, отправка в `reviewQueue` и единые кнопки проверки. Обновлены `src/css/app.css`, `src/css/layout.css` и добавлен `src/tests/stage2-integration.test.mjs`. Маршруты боевого ВПР и Кабинета родителя, а также кнопки перехода к ним перенесены в Шаги 13 и 14 вместе с рабочими экранами, чтобы не оставлять неработающих ссылок. Проверки: синтаксис — успешно; все Node-тесты — 45/45 PASS; относительные импорты — 51 файл, битых 0; `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; Go-тесты и `go vet` — успешно; статическая сборка — успешно; Chromium на 1920×1080 проверены главная, русские и математические тренировки, ручная проверка, отправка в очередь, неудачное сохранение и обновление даты бэкапа. Коммит: `stage-2/step-12`.
- **Шаг 13 — 25.12.2026:** добавлены рабочие маршруты `#/exam/russian/part1` и `#/exam/russian/part2`, а на главной — кнопки запуска обеих частей. Расширены `src/js/engine/exam-builder.js`, `src/js/engine/exam-session.js`, `src/js/ui/views/exam.js`, `src/js/ui/views/exam-report.js`, `src/js/app.js`, `src/js/ui/views/home.js` и `src/css/app.css`. В конструкторе вариантов появились `getRussianPartConfig()`, `buildRussianExamPart()` и `calculateCombinedRussianScore()`; вариант выбирается только среди записей с `verified: true`, а все задания части используют один `variantId`. Сессии сохраняют `subject`, `part`, `variantId`, `dictationDone` и `highlights`. Созданы `src/js/ui/views/russian-exam.js` с `evaluateRussianExamSession()`, `createRussianExamHistoryEntry()` и `renderRussianExam()` и `src/js/ui/views/russian-exam-report.js` с `renderRussianExamReport()`. Реализованы бумажный диктант с блокировкой заданий до подтверждения, ручная проверка через `reviewQueue`, статусы `pending_review` и `graded`, отметки текста, ориентировочная оценка части и сводная оценка из 38 баллов. Добавлены тесты `src/tests/stage2-exam.test.mjs` и обновлены интеграционные маршрутные проверки. Проверки: синтаксис — успешно; относительные импорты — 53 файла, битых 0; все Node-тесты — 49/49 PASS; `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; статическая сборка — успешно; Chromium на 1920×1080 проверены обе части, диктант, сохранение ответов, отметки, ручная проверка, оба вида отчётов и математический экзамен без регрессий; `git diff --check` — успешно. Коммит: `stage-2/step-13`.
- **Шаг 14 — 25.12.2026:** добавлены маршрут `#/parent`, кнопка «Для родителей» с замком и счётчиком очереди, PIN-экран, панель родителя, очередь проверки и тепловая карта. Созданы `src/js/ui/views/parent/parent-gate.js`, `parent-dashboard.js`, `review-queue.js` и `heatmap.js`, тест `src/tests/stage2-parent.test.mjs`; обновлены `src/js/app.js`, `src/js/state/mastery.js`, `src/css/app.css`, `src/css/widgets.css` и интеграционные маршрутные тесты. Ключевые экспорты: `ParentGate`, `ParentDashboard`, `ReviewQueue`, `Heatmap`, их фабрики и функции рендеринга, `resolveReviewTask()`, `groupReviewItems()`, `buildHeatmapRows()`, `getRecentAccuracy()` и `getLatestExamFailure()`. В `mastery.js` история сохраняет до 10 попыток для тепловой карты, а расчёт мастерства по-прежнему использует последние 5. Оболочка содержит описания четырёх вкладок; на этом шаге работают только очередь и тепловая карта, аналитика и настройки будут подключены в Шаге 15. Проверки: синтаксис — успешно; относительные импорты — 57 файлов, битых 0; все Node-тесты — 54/54 PASS; `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; статическая сборка — успешно; `go test ./src/server` и `go vet ./src/server` — успешно; Chromium на 1920×1080 проверены PIN, смена и сброс PIN, очередь, финализация диктанта, тепловая карта и блокировка доступа — PASS, исключений JavaScript нет; `git diff --check` — успешно. Коммит: `stage-2/step-14`.
- **Шаг 15 — 25.12.2026:** созданы `src/js/ui/views/parent/analytics.js` и `src/js/ui/views/parent/parent-settings.js`, добавлен тест `src/tests/stage2-final.test.mjs`; обновлены `src/js/ui/views/parent/parent-dashboard.js`, `src/qa-runner.html` и `src/css/app.css`. Аналитика содержит пять фильтров, независимые SVG-графики баллов и оценок, сводные карточки, таблицу попыток, подсказки и ссылки на отчёты; настройки содержат полный бэкап и восстановление, озвучку, сводку банков, профиль, PIN и подтверждённый сброс одной темы. В русской вкладке проверки есть предпросмотр обоих вариантов и песочница всех четырёх виджетов. Ключевые экспорты: `createAnalytics`, `renderAnalytics`, `buildAnalyticsAttempts`, `getAnalyticsChartData`, `calculateAnalyticsSummary`, `createParentSettings`, `renderParentSettings`, `normalizeTtsSettings`, `summarizeContentBanks`, `replaceStateData` и `resetTopicProgress`. Проверки: синтаксис — успешно; относительные импорты — 59 файлов, битых 0; все Node-тесты — 61/61 PASS; `node src/qa-cli.mjs` — 11 000 математических задач и 320 записей русского банка, **100% PASS**, код выхода 0; статическая сборка — успешно; `go test ./src/server` и `go vet ./src/server` — успешно; Chromium на 1920×1080 проверены все вкладки, бэкап, восстановление, PIN, озвучка, отчёты, русский предпросмотр, песочница и математический предпросмотр — PASS, исключений JavaScript нет; подсказка графика при наведении указателя и формы «1 попытка», «2 попытки», «4 попытки», «5 попыток» проверены; `git diff --check` — успешно. Коммит: `stage-2/step-15`.

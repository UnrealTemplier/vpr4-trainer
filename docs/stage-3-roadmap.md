# ПЛАН (Этап 3): Тренажёр ВПР (4 класс, 2026/2027) — Окружающий мир, Литературное чтение, Английский язык и полировка UX

> План разбит на **18 атомарных шагов** (примерно по 300–550 строк кода или JSON на шаг, партии вариантов — не крупнее **4** вариантов за шаг), чтобы его надёжно выполняла **локальная модель с контекстом 256K** без переполнения и потерь согласованности.

## Источники истины
- `docs/STATUS.md` — оперативный статус проекта (читать в начале каждой сессии первым).
- `docs/stage-3-task.md` — детальное ТЗ текущего Этапа 3 (контракты `widgetType`, форматы ответов, объёмы банков, QA-инварианты).
- `docs/stage-2.5-roadmap.md` — справочник по фундаменту (`SubjectRegistry`, `SCHEMA_VERSION = 3`, `exam-shared.js`, `registerWidgetFactory`).
- `docs/ui-style-guide.md` — обязательный Style Guide (светлая тема, FullHD+, `1280/1366px`, планшеты `768–1024px`, `@media print`).
- `docs/overall-task.md` — общее видение продукта («все предметы сразу»).
- `CLAUDE.md` — правила работы с репозиторием и карта модулей.

---

## Протокол работы агента (ОБЯЗАТЕЛЬНО В КАЖДОЙ СЕССИИ)

**Правила Git:**
- Всегда создавай коммиты **только в ветке `main`**. Отдельные ветки не создавай, пока пользователь не попросит.
- **Никогда не выполняй `git push`** без явного указания пользователя.

При получении команды «продолжи» (например, `@docs/stage-3-roadmap.md продолжи`) выполняй строго этот алгоритм:

1. **Прочитай `docs/STATUS.md`** и найди в разделе «План реализации» **первый незавершённый шаг** со статусом `[ ]`.
2. **Изучи контекст экономно:**
   - Прочитай раздел «Журнал прогресса» в конце этого файла.
   - Прочитай только те разделы `docs/stage-3-task.md`, которые указаны в текущем шаге.
   - Перед изменением или импортом существующих файлов обязательно прочитай их реальные `export` и структуру.
3. **Выполни РОВНО ОДИН шаг:** запрещено забегать вперёд и начинать следующий шаг в этой же сессии.
4. **Пройди самопроверку без регрессий:** выполни все команды проверки текущего шага. Математика и Русский язык должны продолжать проходить `node src/qa-cli.mjs` со статусом **100% PASS** на каждом шаге. Чини любые ошибки до кода выхода `0`.
5. **Обнови оба файла статуса:**
   - В `docs/stage-3-roadmap.md`: поставь `[x]` на выполненном шаге и его подпунктах, обнови блок «Статус проекта» и добавь краткую запись в «Журнал прогресса» (созданные/изменённые файлы, ключевые экспорты, итоги проверок и заметки для следующей сессии).
   - В `docs/STATUS.md`: обнови счётчик шагов Этапа 3, следующий шаг и результаты проверок.
6. **Закоммить прямо в ветку `main`:**
   - Убедись, что активная ветка — `main`.
   - Выполни `git add -A` и `git commit -m "stage-3/step-N: краткое описание на русском"` (обновлённые `docs/stage-3-roadmap.md` и `docs/STATUS.md` обязаны попасть в коммит).
7. **Остановись и отчитайся:** выведи краткий отчёт (файлы, итог проверок, хеш коммита) и заверши ответ фразой:
   > Шаг N завершён и закоммичен в `main`. Можно делать `/clear` и запускать `@docs/stage-3-roadmap.md продолжи`.

---

## Правила надёжности для локальной модели (контекст 256K)

1. **Без top-level `node:` импортов в браузерных модулях:** в `subject-bank.js`, `world-bank.js`, `literature-bank.js`, `english-bank.js` и `qa-cli.mjs` запрещён `import ... from 'node:...'` на верхнем уровне — только динамический `await import('node:fs/promises')` внутри Node-ветки (когда нет `window`/`fetch`).
2. **Не считать «в уме»:** объёмы текстов (слова), сквозную нумерацию предложений, суммы критериев `rubricCriteria`, число пропусков `{{k}}`, уникальность ID и валидность `regionId` всегда проверяй запуском `node src/qa-cli.mjs <subject>` и правь строго по выводу ошибок.
3. **Экономное чтение контекста:** не загружай весь `docs/stage-3-task.md`, старые отчёты и все JSON-банки разом — читай только разделы, указанные в `Читать:`, и реальные `export` изменяемых файлов.
4. **Строго 1 шаг за сессию:** партии вариантов — не крупнее **4** вариантов за шаг (`w_v01`–`w_v04`, `w_v05`–`w_v08` и т.д.).
5. **Не трогать готовые банки:** не изменяй без явной необходимости уже верифицированные `src/data/russian/`, математические генераторы `src/js/generators/math/` и эталонный `src/js/engine/phonetics-ru.js`.
6. **Неизменные инварианты проекта:** сохраняй `STORAGE_KEY = 'vpr4_state_v1'` и `SCHEMA_VERSION = 3`; в генераторах и семплерах используй только `src/js/engine/rng.js` (`Math.random()` запрещён); чистый офлайн-стек (никаких npm-рантайм-зависимостей и внешних CDN); соблюдай `docs/ui-style-guide.md`.
7. **Никаких заглушек и 404:** никаких `// TODO`, `...` вместо данных, пустых обработчиков. Если `audioFile === null`, `<audio>` **не создаётся** и сетевой запрос не выполняется.

---

## Статус проекта (обновляется агентом после каждого шага)

- **Текущий этап:** Этап 3 (Окружающий мир, Литературное чтение, Английский язык и полировка UX)
- **Выполнено шагов:** 1 / 18
- **Следующий шаг к выполнению:** Шаг 2
- **Последний коммит этапа 3:** stage-3/step-1

---

## План реализации (Этап 3 — 18 шагов)

### [x] Шаг 1: Универсальный `subject-bank.js`, мультипредметная предзагрузка и обобщение экзаменов/родительской очереди
**Читать:** `docs/stage-3-task.md` §§1.1–1.3; текущие `src/js/engine/subject-registry.js`, `src/js/engine/exam-builder.js`, `src/js/engine/exam-session.js`, `src/js/app.js`, `src/js/ui/views/exam-shared.js`, `src/js/ui/views/exam-report.js`, `src/js/ui/views/parent/review-queue.js`, `src/js/ui/views/parent/parent-settings.js`.
- [x] Создать `src/js/engine/subject-bank.js` (`createSubjectBankLoader({ subject, configPath, bankPaths })` без top-level `node:` импортов; идемпотентный `preloadBanks()`, `isBanksLoaded()`, `resetBanksCache()`, `getConfig()`, `getBank()`, `getVariants({ verifiedOnly })`, `getDrillsBank({ verifiedOnly })`, `sampleUnique()` через `rng.js`).
- [x] Расширить `src/js/engine/exam-builder.js`: добавить `buildVariantExam(config, variants, seed, options)` для одночастевых предметов с JSON-банками (`verifiedOnly: true`, поддержка `selectUnseenVariant`).
- [x] Убедиться, что `src/js/engine/exam-session.js` корректно создаёт и оценивает сессии любого предмета из `SubjectRegistry` (`subject`, `part`, `variantId`, `highlights`).
- [x] Создать `src/js/ui/views/subject-exam.js` на базе `exam-shared.js` — универсальный экран Боевого ВПР (45 мин) для `world`, `literature` и `english` с поддержкой `text-reader.js`, просроченной сессии, отката `runWithStateRollbackSync()`, подтверждения сдачи и отправки ручных заданий в `reviewQueue`.
- [x] Обновить `src/js/app.js`: заменить `routeNeedsRussianBanks()` на универсальную предзагрузку через `SubjectRegistry` (`needsBankPreload`, `isBanksLoaded`, `preloadBanks`); подключить маршруты `#/exam/world`, `#/exam/literature`, `#/exam/english` к `subject-exam.js`.
- [x] Обновить `src/js/ui/views/exam-report.js` (отрисовка отчётов всех 5 предметов + печать), `src/js/ui/views/parent/review-queue.js` (заменить захардкоженный `RUBRIC_TASK_IDS` на `manualTaskIds` / `hybridTaskIds` из `SubjectRegistry`) и `src/js/ui/views/parent/parent-settings.js` (динамическая сводка банков для всех предметов с `needsBankPreload: true`).
- [x] Создать `src/tests/stage3-core.test.mjs`: тесты `createSubjectBankLoader`, `buildVariantExam`, `selectUnseenVariant`, `review-queue` с произвольным предметом.

**Проверка Шага 1:**
```bash
node --check src/js/engine/subject-bank.js src/js/engine/exam-builder.js src/js/engine/exam-session.js src/js/ui/views/subject-exam.js src/js/app.js src/js/ui/views/exam-report.js src/js/ui/views/parent/review-queue.js src/js/ui/views/parent/parent-settings.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 2: Виджеты `sequence-builder.js` и `map-picker.js`
**Читать:** `docs/stage-3-task.md` §§2.1, 2.2; `src/css/widgets.css`.
- [ ] Создать `src/js/ui/widgets/sequence-builder.js` (`widgetType: "sequence_builder"`): перетаскивание, кнопки вверх/вниз (или влево/вправо), клавиатурное управление (`ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`, `Enter`/`Space`), SVG-стрелки для цепей питания, методы `getValue()`, `setValue()`, `setDisabled()`, `focus()`, `destroy()`.
- [ ] Создать `src/js/ui/widgets/map-picker.js` (`widgetType: "map_picker"`): чистые процедурные SVG-карты `world_continents_oceans` (6 материков + 4 океана) и `russia_zones` (7 природных зон России), `role="button"`, `tabindex="0"`, `aria-label`, `aria-pressed`, выбор кликом/`Enter`/`Space`, опциональный `<select>` для сопутствующего объекта. Экспортировать допустимые списки `WORLD_REGION_IDS` и `RUSSIA_ZONE_IDS` (будут использоваться в `qa-cli.mjs`).
- [ ] Дополнить стили в `src/css/widgets.css` в соответствии с `docs/ui-style-guide.md`.
- [ ] Создать `src/tests/stage3-widgets.test.mjs`: тесты контрактов и значений `sequence-builder` и `map-picker`.

**Проверка Шага 2:**
```bash
node --check src/js/ui/widgets/sequence-builder.js src/js/ui/widgets/map-picker.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 3: Виджеты `audio-choice.js`, `cloze-select.js` и регистрация 4 новых виджетов в `input-renderer.js` / `shared.js`
**Читать:** `docs/stage-3-task.md` §§2.3–2.5; `src/js/ui/widgets/input-renderer.js`, `src/js/ui/views/shared.js`, `src/css/widgets.css`.
- [ ] Создать `src/js/ui/widgets/audio-choice.js` (`widgetType: "audio_choice"`): локальный MP3 при непустом `audioFile` (при `null` `<audio>` **не создаётся**), Web Speech API (`en-GB`/`en-US`, `settings.ttsEnVoice`), режим «Читает родитель», лимит 2 прослушивания в экзамене, обязательный `destroy()` с `speechSynthesis?.cancel()`.
- [ ] Создать `src/js/ui/widgets/cloze-select.js` (`widgetType: "cloze_select"`): текст с плейсхолдерами `{{1}}`–`{{5}}` и доступными `<select>` (`aria-label`).
- [ ] Зарегистрировать все 4 новых виджета (`sequence_builder`, `map_picker`, `audio_choice`, `cloze_select`) в `src/js/ui/widgets/input-renderer.js` через `registerWidgetFactory()`.
- [ ] Зарегистрировать форматеры ответов новых виджетов в `src/js/ui/views/shared.js` через `registerAnswerFormatter()`.
- [ ] Дополнить стили в `src/css/widgets.css` и расширить `src/tests/stage3-widgets.test.mjs`.

**Проверка Шага 3:**
```bash
node --check src/js/ui/widgets/audio-choice.js src/js/ui/widgets/cloze-select.js src/js/ui/widgets/input-renderer.js src/js/ui/views/shared.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 4: Окружающий мир — конфиг, `world-bank.js`, стартовый `drills-bank.json` и режим `world` в `qa-cli.mjs`
**Читать:** `docs/stage-3-task.md` §§3.1–3.4, 7.1, 7.2; `src/qa-cli.mjs`.
- [ ] Создать `src/config/world-vpr2027.json` (`vprYear: 2027`, `subject: "world"`, 10 тем `world_01`–`world_10`, `totalMaxPoints: 32`, `durationMinutes: 45`, `gradeThresholds`: `0–7 / 8–17 / 18–26 / 27–32`, `checkType`, `widgetType`, `codifierTopic`).
- [ ] Создать `src/js/engine/world-bank.js` на базе `createSubjectBankLoader` (без top-level `node:` импортов).
- [ ] Создать `src/data/world/drills-bank.json` со стартовыми записями во всех 10 словарях (`materialsItems`, `weatherTables`, `mapItems`, `safetySigns`, `healthItems`, `experiments`, `historyItems`, `economyItems`, `regionalItems` с `regionalModule: "ulyanovsk"`, `foodChains`).
- [ ] Расширить `src/qa-cli.mjs`: добавить режим `world`, `WORLD_QA_THRESHOLDS` (стартовые пороги под текущие данные, `checkAdapters: false`), проверки схемы, `regionId`, уникальности звеньев и отсутствия циклов в цепях питания `foodChains`, `sum(rubricCriteria.maxPoints) === maxPoints` (`world_06`: 5, `world_09`: 3, `world_10`: 6), флага `regionalModule: "ulyanovsk"` в `world_09`.

**Проверка Шага 4:**
```bash
node --check src/js/engine/world-bank.js src/qa-cli.mjs
node src/qa-cli.mjs world
node src/qa-cli.mjs
```

---

### [ ] Шаг 5: Окружающий мир — `src/data/world/variants.json`, партия 1 (`w_v01`–`w_v04`)
**Читать:** `docs/stage-3-task.md` §§3.2–3.4.
- [ ] Создать `src/data/world/variants.json` с 4 уникальными верифицированными вариантами `w_v01`–`w_v04` (`verified: true`, `vprYear: 2027`, все задания `world_01`–`world_10`).
- [ ] В `world_03` чередовать `world_continents_oceans` и `russia_zones`; в `world_04` задать параметры процедурных SVG-знаков; в `world_07` — события ленты времени; в `world_09` — разные сюжеты краеведения Ульяновской области (`regionalModule: "ulyanovsk"`); в `world_10` — экологические связи и 3 критерия по 2 б.
- [ ] В `src/qa-cli.mjs` поднять `WORLD_QA_THRESHOLDS.minVariants` до `4`.

**Проверка Шага 5:**
```bash
node src/qa-cli.mjs world
node src/qa-cli.mjs math
node src/qa-cli.mjs russian
```

---

### [ ] Шаг 6: Окружающий мир — `variants.json` партия 2 (`w_v05`–`w_v08`) и полный `drills-bank.json`
**Читать:** `docs/stage-3-task.md` §3.4.
- [ ] Сохранить `w_v01`–`w_v04` без изменений и добавить `w_v05`–`w_v08` (итого **8** уникальных `verified: true` вариантов).
- [ ] Расширить `src/data/world/drills-bank.json` до финальных объёмов (24 / 12 / 20 / 20 / 16 / 16 / 16 / 16 / 12 / 12).
- [ ] В `src/qa-cli.mjs` поднять `WORLD_QA_THRESHOLDS` до финальных значений (`minVariants: 8` и полные объёмы словарей).

**Проверка Шага 6:**
```bash
node src/qa-cli.mjs world
node src/qa-cli.mjs math
node src/qa-cli.mjs russian
```

---

### [ ] Шаг 7: Окружающий мир — адаптеры `src/js/generators/world/`, регистрация в `SubjectRegistry` и тесты
**Читать:** `docs/stage-3-task.md` §§3.1–3.3; `src/js/generators/russian/index.js`, `src/js/engine/subject-registry.js`.
- [ ] Создать `src/js/generators/world/common.js`, `auto-tasks.js` (`world_01`–`world_05`, `world_07`, `world_08` с процедурными SVG-знаками для `world_04` и SVG-лентой времени для `world_07`), `manual-tasks.js` (`world_06`, `world_09`, `world_10` + тренажёр цепей питания `sequence_builder`), `index.js` (`WORLD_GENERATORS`, `getWorldGenerator`, `getRegisteredWorldGenerators`, `hasWorldGenerator`).
- [ ] Все генераторы обязаны использовать `attachTaskPassport()`, `rng.js` и `supportsDifficulty: false`.
- [ ] Зарегистрировать предмет `world` в `src/js/engine/subject-registry.js`.
- [ ] В `src/qa-cli.mjs` включить `WORLD_QA_THRESHOLDS.checkAdapters = true` (прогон `evaluate()` для верных, частичных и неверных ответов).
- [ ] Создать `src/tests/stage3-world.test.mjs`.

**Проверка Шага 7:**
```bash
node --check src/js/generators/world/common.js src/js/generators/world/auto-tasks.js src/js/generators/world/manual-tasks.js src/js/generators/world/index.js src/js/engine/subject-registry.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 8: Литературное чтение — конфиг, `literature-bank.js`, `drills-bank.json` и режим `literature` в `qa-cli.mjs`
**Читать:** `docs/stage-3-task.md` §§4.1–4.5, 7.1, 7.2; `src/qa-cli.mjs`.
- [ ] Создать `src/config/literature-vpr2027.json` (`vprYear: 2027`, `subject: "literature"`, 13 тем `lit_01`–`lit_13`, `totalMaxPoints: 19`, `durationMinutes: 45`, `gradeThresholds`: `0–5 / 6–10 / 11–15 / 16–19`).
- [ ] Создать `src/js/engine/literature-bank.js` на базе `createSubjectBankLoader` (без top-level `node:` импортов).
- [ ] Создать `src/data/literature/drills-bank.json` с полными словарями: `genreItems` (≥ 20), `devicesItems` (≥ 24: по 8 эпитетов, сравнений и олицетворений), `proverbItems` (≥ 20).
- [ ] Расширить `src/qa-cli.mjs`: режим `literature`, `LITERATURE_QA_THRESHOLDS` (`checkAdapters: false`), проверки объёма 150–260 слов, сквозной нумерации `1..N`, покрытия `paragraphs`, 4 уникальных событий в `lit_09`, сумм критериев `rubricCriteria` (`lit_03`, `lit_06`, `lit_13`).

**Проверка Шага 8:**
```bash
node --check src/js/engine/literature-bank.js src/qa-cli.mjs
node src/qa-cli.mjs literature
node src/qa-cli.mjs
```

---

### [ ] Шаг 9: Литературное чтение — `src/data/literature/variants.json`, партия 1 (`lit_v01`–`lit_v04`)
**Читать:** `docs/stage-3-task.md` §§4.2–4.5.
- [ ] Создать `src/data/literature/variants.json` с 4 уникальными верифицированными вариантами `lit_v01`–`lit_v04` (150–260 слов, общественное достояние или оригинальные учебные рассказы, сквозная нумерация предложений, все задания `lit_01`–`lit_13`).
- [ ] В `src/qa-cli.mjs` поднять `LITERATURE_QA_THRESHOLDS.minVariants` до `4`.

**Проверка Шага 9:**
```bash
node src/qa-cli.mjs literature
node src/qa-cli.mjs
```

---

### [ ] Шаг 10: Литературное чтение — `variants.json` партия 2 (`lit_v05`–`lit_v08`)
**Читать:** `docs/stage-3-task.md` §§4.3, 4.5.
- [ ] Сохранить `lit_v01`–`lit_v04` без изменений и добавить `lit_v05`–`lit_v08` (итого **8** уникальных `verified: true` вариантов, разнообразие жанров: рассказ, сказка, басня, познавательная миниатюра).
- [ ] В `src/qa-cli.mjs` поднять `LITERATURE_QA_THRESHOLDS.minVariants` до `8` и проверить отсутствие дублей заголовков/текстов.

**Проверка Шага 10:**
```bash
node src/qa-cli.mjs literature
node src/qa-cli.mjs
```

---

### [ ] Шаг 11: Литературное чтение — адаптеры `src/js/generators/literature/`, регистрация и интеграция `text-reader.js`
**Читать:** `docs/stage-3-task.md` §§4.1–4.4; `src/js/ui/views/trainer.js`, `src/js/ui/views/subject-exam.js`, `src/js/engine/subject-registry.js`.
- [ ] Создать `src/js/generators/literature/common.js`, `auto-tasks.js` (`lit_01`, `lit_02`, `lit_04`, `lit_05`, `lit_07`–`lit_12`), `manual-tasks.js` (`lit_03`, `lit_06`, `lit_13`), `index.js` (`LITERATURE_GENERATORS`, `getLiteratureGenerator`, `getRegisteredLiteratureGenerators`, `hasLiteratureGenerator`).
- [ ] Зарегистрировать предмет `literature` в `src/js/engine/subject-registry.js`.
- [ ] Проверить/подключить сплит-экран `text-reader.js` в `trainer.js` и `subject-exam.js` для всех заданий с `task.readingText` (включая сохранение `highlights`).
- [ ] В `src/qa-cli.mjs` включить `LITERATURE_QA_THRESHOLDS.checkAdapters = true`.
- [ ] Создать `src/tests/stage3-literature.test.mjs`.

**Проверка Шага 11:**
```bash
node --check src/js/generators/literature/common.js src/js/generators/literature/auto-tasks.js src/js/generators/literature/manual-tasks.js src/js/generators/literature/index.js src/js/engine/subject-registry.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 12: Английский язык — конфиг, `english-bank.js`, `drills-bank.json`, `audio/english/` и режим `english` в `qa-cli.mjs`
**Читать:** `docs/stage-3-task.md` §§5.1–5.4, 7.1, 7.2; `src/qa-cli.mjs`.
- [ ] Создать `src/config/english-vpr2027.json` (`vprYear: 2027`, `subject: "english"`, 4 темы `eng_01`–`eng_04`, `totalMaxPoints: 25`, `durationMinutes: 45`, `gradeThresholds`: `0–9 / 10–14 / 15–21 / 22–25`).
- [ ] Создать `src/audio/english/README.txt` с описанием формата опциональных MP3 (`eng_v01.mp3` ...).
- [ ] Создать `src/js/engine/english-bank.js` на базе `createSubjectBankLoader` (без top-level `node:` импортов).
- [ ] Создать `src/data/english/drills-bank.json` с полными словарями: `listeningItems` (≥ 8), `readingItems` (≥ 8), `grammarItems` (≥ 24), `writingPrompts` (≥ 12).
- [ ] Расширить `src/qa-cli.mjs`: режим `english`, `ENGLISH_QA_THRESHOLDS` (`checkAdapters: false`), проверки объёмов (`eng_02`: 90–140 слов и 5 вопросов), 5 вопросов в `eng_01`, соответствия `{{k}}` и `blanks.length === 5` в `eng_03`, наличия правильного ответа в `options`, сумм критериев `eng_04` (= 10).

**Проверка Шага 12:**
```bash
node --check src/js/engine/english-bank.js src/qa-cli.mjs
node src/qa-cli.mjs english
node src/qa-cli.mjs
```

---

### [ ] Шаг 13: Английский язык — `src/data/english/variants.json`, партия 1 (`eng_v01`–`eng_v04`)
**Читать:** `docs/stage-3-task.md` §§5.2–5.4.
- [ ] Создать `src/data/english/variants.json` с 4 уникальными верифицированными вариантами `eng_v01`–`eng_v04` (`verified: true`, `audioFile: null`, задания `eng_01`–`eng_04`, уровень программы 4 класса).
- [ ] В `src/qa-cli.mjs` поднять `ENGLISH_QA_THRESHOLDS.minVariants` до `4`.

**Проверка Шага 13:**
```bash
node src/qa-cli.mjs english
node src/qa-cli.mjs
```

---

### [ ] Шаг 14: Английский язык — `variants.json` партия 2 (`eng_v05`–`eng_v08`)
**Читать:** `docs/stage-3-task.md` §5.4.
- [ ] Сохранить `eng_v01`–`eng_v04` без изменений и добавить `eng_v05`–`eng_v08` (итого **8** уникальных `verified: true` вариантов).
- [ ] В `src/qa-cli.mjs` поднять `ENGLISH_QA_THRESHOLDS.minVariants` до `8` и проверить отсутствие дублей.

**Проверка Шага 14:**
```bash
node src/qa-cli.mjs english
node src/qa-cli.mjs
```

---

### [ ] Шаг 15: Английский язык — адаптеры `src/js/generators/english/`, регистрация и `settings.ttsEnVoice`
**Читать:** `docs/stage-3-task.md` §§1.1, 1.2, 5.1–5.3; `src/js/state/storage.js`, `src/js/ui/views/parent/parent-settings.js`.
- [ ] Создать `src/js/generators/english/common.js`, `tasks.js` (`eng_01`–`eng_04`), `index.js` (`ENGLISH_GENERATORS`, `getEnglishGenerator`, `getRegisteredEnglishGenerators`, `hasEnglishGenerator`).
- [ ] Зарегистрировать предмет `english` в `src/js/engine/subject-registry.js`.
- [ ] Добавить опциональное поле `settings.ttsEnVoice` (по умолчанию `""`) в `src/js/state/storage.js` (без повышения `SCHEMA_VERSION`) и селект английского голоса с тестовой кнопкой в `src/js/ui/views/parent/parent-settings.js`.
- [ ] В `src/qa-cli.mjs` включить `ENGLISH_QA_THRESHOLDS.checkAdapters = true`.
- [ ] Создать `src/tests/stage3-english.test.mjs`.

**Проверка Шага 15:**
```bash
node --check src/js/generators/english/common.js src/js/generators/english/tasks.js src/js/generators/english/index.js src/js/engine/subject-registry.js src/js/state/storage.js src/js/ui/views/parent/parent-settings.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 16: Геймификация (7 бейджей, 4 аксессуара, 2 фона) и адаптивный переключатель 5 предметов
**Читать:** `docs/stage-3-task.md` §6; `src/js/state/gamification.js`, `src/js/ui/widgets/avatar-svg.js`, `src/js/ui/views/avatar.js`, `src/js/ui/views/home.js`, `src/css/app.css`, `src/css/layout.css`.
- [ ] Добавить 7 новых бейджей в `BADGE_DEFINITIONS` и `checkBadges()` (`world_explorer`, `world_excellent`, `lit_reader`, `lit_excellent`, `eng_speaker`, `eng_excellent`, `vpr_all_rounder`) — итого 22 бейджа.
- [ ] Добавить 4 тематических аксессуара (`compass`, `magnifier`, `open_book`, `flag_pin`) и 2 фона (`bg_volga_sunset` «Волга на закате», `bg_globe_room`) в `COMPANION_ITEMS`, `avatar-svg.js` и `avatar.js`.
- [ ] Доработать стили переключателя 5 предметов в `home.js` / `app.css` / `layout.css` для `1920×1080`, `1280×720`/`1366×768` и планшетов `768–1024px` без горизонтального переполнения.
- [ ] Создать `src/tests/stage3-ux.test.mjs`.

**Проверка Шага 16:**
```bash
node --check src/js/state/gamification.js src/js/ui/widgets/avatar-svg.js src/js/ui/views/avatar.js src/js/ui/views/home.js
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
```

---

### [ ] Шаг 17: Расширение `src/qa-runner.html` и скриптов сборки
**Читать:** `docs/stage-3-task.md` §7.3; `src/qa-runner.html`, `src/scripts/build.sh`, `src/scripts/build.bat`.
- [ ] Добавить в `src/qa-runner.html` вкладки превью вариантов для Окружающего мира, Литературного чтения и Английского языка (с ключами и критериями) и песочницу 4 новых виджетов (`sequence-builder`, `map-picker`, `audio-choice`, `cloze-select`).
- [ ] Обновить `src/scripts/build.sh` и `src/scripts/build.bat`: добавить проверки новых конфигов (`world-vpr2027.json`, `literature-vpr2027.json`, `english-vpr2027.json`) и банков (`data/world/`, `data/literature/`, `data/english/`).

**Проверка Шага 17:**
```bash
bash -n src/scripts/build.sh src/scripts/build-server.sh
bash src/scripts/build.sh
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
go test ./src/server && go vet ./src/server
```

---

### [ ] Шаг 18: Финальная сборка, E2E-приёмка всех 5 предметов и актуализация документации
**Читать:** `docs/stage-3-task.md` §8; `README.md`, `CLAUDE.md`, `docs/overall-task.md`, `docs/STATUS.md`.
- [ ] Выполнить полную пересборку `build/` и синхронизацию `src/server/web/` (`bash src/scripts/build.sh`).
- [ ] Прогнать полный набор проверок: относительные импорты (0 битых), `node --test src/tests/*.test.mjs`, `node src/qa-cli.mjs` (все 5 предметов), `go test ./src/server && go vet ./src/server`.
- [ ] Выполнить E2E-приёмку в headless Chromium на `1920×1080`, `1280×720` и `820×1024`: переключение всех 5 предметов, тренировки, запуск Боевого ВПР (`world`, `literature`, `english`), очередь проверки родителя, тепловая карта, аналитика, песочница `qa-runner.html` (0 ошибок консоли, 0 404, 0 горизонтальных переполнений).
- [ ] Актуализировать `README.md`, `CLAUDE.md`, `docs/overall-task.md` и `docs/STATUS.md` по факту завершения Этапа 3.

**Проверка Шага 18:**
```bash
bash src/scripts/build.sh
node --test src/tests/*.test.mjs
node src/qa-cli.mjs
go test ./src/server && go vet ./src/server
git diff --check
```

---

## Журнал прогресса

> После завершения каждого шага агент добавляет сюда новую запись.

### Шаблон записи
- **Шаг N — дата:** краткое описание результата.
  - Файлы: ...
  - Ключевые экспорты: ...
  - Проверки: ...
  - Заметки для следующего шага: ...

### Шаг 1 — 26.12.2026: универсальная банковская и экзаменационная инфраструктура
  - Файлы: созданы `src/js/engine/subject-bank.js`, `src/js/ui/views/subject-exam.js`, `src/tests/stage3-core.test.mjs`; обновлены `src/js/engine/russian-bank.js`, `src/js/engine/subject-registry.js`, `src/js/engine/exam-builder.js`, `src/js/app.js`, `src/js/ui/views/exam-report.js`, `src/js/ui/views/russian-exam-report.js`, `src/js/ui/views/parent/review-queue.js` и `src/js/ui/views/parent/parent-settings.js`.
  - Ключевые экспорты: `createSubjectBankLoader`, `sampleUnique`, `buildVariantExam`, `routeBankSubjects`, `evaluateSubjectExamSession`, `createSubjectExamHistoryEntry`, `renderSubjectExam`, `isRubricReviewTask`, `summarizeSubjectBanks`; дескрипторы предметов теперь предоставляют `getVariants`, `getVariantById` и `getDrillsBank`.
  - Проверки: синтаксис указанного набора модулей — успешно; `node --test src/tests/*.test.mjs` — **150/150 PASS**; `node src/qa-cli.mjs` — **100% PASS**; статическая сборка и сборка Linux-сервера — успешно; `build/` синхронизирован с `src/server/web/`; `git diff --check` — OK.
  - Заметки для следующего шага: маршруты новых предметов уже обобщены через реестр, но конкретные дескрипторы `world`, `literature` и `english` регистрируются на шагах 7, 11 и 15 вместе с их банками и генераторами. Конфиги и данные новых предметов на этом шаге не создавались.

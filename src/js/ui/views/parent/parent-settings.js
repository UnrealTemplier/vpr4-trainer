import {
  getAllTaskIds,
  getSubjectLabel,
  getSubjects,
  isValidTaskId,
  subjectFromTaskId,
} from '../../../engine/subject-registry.js';
import { createSkillState } from '../../../state/mastery.js';
import {
  isParentUnlocked,
  lockParent,
  setPin,
  unlockParent,
} from '../../../state/parent-store.js';
import {
  createAdditionalProfile,
  createStateSnapshot,
  deleteProfile,
  downloadState,
  exportState,
  importStateFile,
  listProfiles,
  renameProfile,
  resetActiveProfileProgress,
  restoreStateSnapshot,
  switchProfile,
} from '../../../state/storage.js';
import { createElement, getTaskMeta, resolveContainer } from '../shared.js';

export const TTS_RATE_LIMITS = Object.freeze({ min: 0.65, max: 1, step: 0.05 });
export const TTS_PAUSE_LIMITS = Object.freeze({ min: 3, max: 10, step: 1 });
const DRILL_KEYS = Object.freeze([
  'stressWords',
  'phoneticSentences',
  'lexicalPairs',
  'morphemeWords',
  'morphologyItems',
]);
const DRILL_LABELS = Object.freeze({
  stressWords: 'Слова для ударений',
  phoneticSentences: 'Фонетические предложения',
  lexicalPairs: 'Лексические пары',
  morphemeWords: 'Слова для разбора по составу',
  morphologyItems: 'Морфологические задания',
});

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function validTaskId(taskId) {
  return isValidTaskId(taskId);
}

export function isFullResetConfirmationValid(value) {
  return String(value ?? '').trim().toUpperCase() === 'СБРОС';
}

function formatDate(value) {
  if (!value) return 'Бэкап ещё не создавался';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата бэкапа неизвестна';
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function makeButton(document, className, text, action, extra = {}) {
  const button = createElement(document, 'button', className, text);
  button.type = 'button';
  button.dataset.action = action;
  Object.assign(button.dataset, extra);
  return button;
}

function makeField(document, labelText, input) {
  const label = createElement(document, 'label', 'parent-settings__field');
  label.append(createElement(document, 'span', '', labelText), input);
  return label;
}

/**
 * Нормализует параметры озвучки к значениям, которые поддерживает плеер.
 */
export function normalizeTtsSettings(settings = {}) {
  return {
    ttsVoice: typeof settings?.ttsVoice === 'string' ? settings.ttsVoice : '',
    ttsRate: clamp(settings?.ttsRate, TTS_RATE_LIMITS.min, TTS_RATE_LIMITS.max, 0.85),
    ttsPauseSec: Math.round(clamp(settings?.ttsPauseSec, TTS_PAUSE_LIMITS.min, TTS_PAUSE_LIMITS.max, 5)),
  };
}

/**
 * Выбирает системные русские голоса и сохраняет выбранный раньше вариант.
 */
export function getRussianVoiceOptions(voices, currentVoice = '') {
  const source = Array.isArray(voices) ? voices : [];
  const options = [];
  const seen = new Set();
  for (const voice of source) {
    if (!voice || !String(voice.lang ?? '').toLowerCase().startsWith('ru')) continue;
    const value = String(voice.voiceURI ?? voice.name ?? '');
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({
      value,
      label: `${voice.name ?? value} · ${voice.lang}`,
    });
  }
  options.sort((first, second) => first.label.localeCompare(second.label, 'ru'));
  if (currentVoice && !seen.has(currentVoice)) {
    options.unshift({ value: currentVoice, label: `${currentVoice} · сохранённый голос` });
  }
  return options;
}

/**
 * Сводка загруженных и верифицированных записей для настроек.
 */
export function summarizeContentBanks({ part1 = [], part2 = [], drills = {} } = {}) {
  const part1Items = Array.isArray(part1) ? part1 : [];
  const part2Items = Array.isArray(part2) ? part2 : [];
  const rows = [
    { id: 'part1', label: 'Варианты Части 1', loaded: part1Items.length, verified: part1Items.filter((item) => item?.verified === true).length },
    { id: 'part2', label: 'Варианты Части 2', loaded: part2Items.length, verified: part2Items.filter((item) => item?.verified === true).length },
  ];
  for (const key of DRILL_KEYS) {
    const items = Array.isArray(drills?.[key]) ? drills[key] : [];
    rows.push({
      id: key,
      label: DRILL_LABELS[key],
      loaded: items.length,
      verified: items.filter((item) => item?.verified === true).length,
    });
  }
  return rows;
}

function bankCountRow(id, subject, label, items) {
  const source = Array.isArray(items) ? items : [];
  return {
    id,
    subject,
    label,
    loaded: source.length,
    verified: source.filter((item) => item?.verified === true).length,
  };
}

/**
 * Строит сводку вариантов и словарей для всех предметов с предзагрузкой банков.
 */
export function summarizeSubjectBanks(descriptors = getSubjects()) {
  const rows = [];
  for (const descriptor of Array.isArray(descriptors) ? descriptors : []) {
    if (!descriptor?.needsBankPreload) continue;
    const parts = Array.isArray(descriptor.parts) && descriptor.parts.length > 0
      ? descriptor.parts
      : [null];
    for (const part of parts) {
      const variants = descriptor.getVariants({
        verifiedOnly: false,
        ...(part ? { part: part.id } : {}),
      });
      rows.push(bankCountRow(
        `${descriptor.id}:${part?.id ?? 'variants'}`,
        descriptor.id,
        `${descriptor.label} · ${part ? `Варианты ${part.label}` : 'Варианты'}`,
        variants,
      ));
    }
    const drills = descriptor.getDrillsBank({ verifiedOnly: false });
    for (const [key, items] of Object.entries(drills ?? {})) {
      if (!Array.isArray(items)) continue;
      rows.push(bankCountRow(
        `${descriptor.id}:${key}`,
        descriptor.id,
        `${descriptor.label} · ${DRILL_LABELS[key] ?? key}`,
        items,
      ));
    }
  }
  return rows;
}

/**
 * Заменяет содержимое объекта состояния, сохраняя ссылку на него.
 */
export function replaceStateData(target, source) {
  if (!isObject(target) || !isObject(source)) {
    throw new TypeError('Для замены состояния нужны два объекта.');
  }
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, source);
  return target;
}

/**
 * Сбрасывает прогресс одной темы, не удаляя историю экзаменов и награды.
 * Неразобранные работы из непроверенных пробных ВПР сохраняются в очереди.
 */
export function resetTopicProgress(state, taskId) {
  if (!isObject(state)) throw new TypeError('Для сброса нужен объект состояния.');
  if (!validTaskId(taskId)) throw new RangeError('Неизвестное задание для сброса прогресса.');
  if (!isObject(state.skills)) state.skills = {};
  state.skills[taskId] = createSkillState();
  if (Array.isArray(state.errorQueue)) {
    state.errorQueue = state.errorQueue.filter((entry) => entry?.taskId !== taskId);
  }
  const pendingExamIds = new Set(
    (Array.isArray(state.examHistory) ? state.examHistory : [])
      .filter((exam) => exam?.status === 'pending_review' && exam?.id)
      .map((exam) => exam.id),
  );
  if (Array.isArray(state.reviewQueue)) {
    state.reviewQueue = state.reviewQueue.filter((entry) => {
      if (entry?.taskId !== taskId) return true;
      if (entry?.examId && entry?.status === 'pending' && pendingExamIds.has(entry.examId)) {
        return true;
      }
      return false;
    });
  }
  if (isObject(state.parent) && Array.isArray(state.parent.pinnedTopics)) {
    state.parent.pinnedTopics = state.parent.pinnedTopics.filter((item) => item !== taskId);
  }
  return state;
}

/**
 * Настройки кабинета родителя: бэкапы, озвучка, контент, профиль и безопасность.
 */
export class ParentSettings {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для настроек нужен DOM-документ.');
    this.options = options ?? {};
    this.context = this.options.context ?? null;
    this.root = this.document.createElement('div');
    this.root.className = 'parent-settings';
    this.container.replaceChildren(this.root);
    this.message = null;
    this.bankSummary = null;
    this.bankError = null;
    this.confirmResetTaskId = null;
    this.confirmDeleteProfileId = null;
    this.fullResetStep = 0;
    this.fullResetInput = '';
    this.fileInput = null;
    this.destroyed = false;
    this.soundActive = false;
    this.handleClick = (event) => this.onClick(event);
    this.handleSubmit = (event) => this.onSubmit(event);
    this.handleChange = (event) => this.onChange(event);
    this.handleInput = (event) => this.onInput(event);
    this.handleVoicesChanged = () => this.refreshVoiceSelect();
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('submit', this.handleSubmit);
    this.root.addEventListener('change', this.handleChange);
    this.root.addEventListener('input', this.handleInput);
    const synthesis = this.getSpeechSynthesis();
    if (typeof synthesis?.addEventListener === 'function') {
      synthesis.addEventListener('voiceschanged', this.handleVoicesChanged);
    }
    this.render();
    this.loadBanks();
  }

  refreshVoiceSelect() {
    if (this.destroyed) return;
    const select = this.root.querySelector('form[data-form="tts"] select[name="ttsVoice"]');
    if (!select) return;
    const currentValue = select.value || (this.getState()?.settings?.ttsVoice ?? '');
    const voices = this.getVoiceOptions();
    select.replaceChildren();
    if (voices.length === 0) {
      const option = this.document.createElement('option');
      option.value = currentValue;
      option.textContent = currentValue || 'Системные русские голоса не найдены';
      select.append(option);
      return;
    }
    for (const item of voices) {
      const option = this.document.createElement('option');
      option.value = item.value;
      option.textContent = item.label;
      option.selected = item.value === currentValue;
      select.append(option);
    }
    if (!voices.some((item) => item.value === currentValue)) select.selectedIndex = 0;
  }

  getState() {
    if (typeof this.options.getState === 'function') return this.options.getState();
    if (this.context && 'state' in this.context) return this.context.state;
    return this.options.state ?? this.context?.state ?? null;
  }

  async persist() {
    const save = this.options.save ?? this.context?.save;
    if (typeof save !== 'function') return true;
    return (await save()) !== false;
  }

  setMessage(text, type = 'info') {
    this.message = text ? { text, type } : null;
  }

  getSpeechSynthesis() {
    return this.options.speechSynthesis ?? globalThis.speechSynthesis ?? null;
  }

  getUtterance() {
    return this.options.SpeechSynthesisUtterance
      ?? globalThis.SpeechSynthesisUtterance
      ?? null;
  }

  getVoiceOptions() {
    const synthesis = this.getSpeechSynthesis();
    let voices = [];
    try {
      voices = synthesis?.getVoices?.() ?? [];
    } catch (error) {
      voices = [];
    }
    const current = this.getState()?.settings?.ttsVoice ?? '';
    return getRussianVoiceOptions(voices, current);
  }

  render() {
    if (this.destroyed) return;
    this.root.replaceChildren();
    if (this.message) {
      const type = this.message.type === 'error'
        ? 'error'
        : (this.message.type === 'warning'
          ? 'warning'
          : (this.message.type === 'success' ? 'success' : 'info'));
      const message = createElement(this.document, 'div', `message message--${type} parent-settings__message`, this.message.text);
      message.setAttribute('role', type === 'error' || type === 'warning' ? 'alert' : 'status');
      this.root.append(message);
    }
    this.root.append(
      this.renderProfiles(),
      this.renderBackup(),
      this.renderTts(),
      this.renderBanks(),
      this.renderProfileAndSecurity(),
      this.renderFullReset(),
    );
  }

  renderProfiles() {
    const section = createElement(this.document, 'section', 'panel parent-settings__section');
    section.append(
      createElement(this.document, 'h2', '', 'Профили'),
      createElement(
        this.document,
        'p',
        'parent-settings__hint',
        'Можно вести несколько профилей (например, основной профиль ученика и тестовый профиль для проверки). PIN-код и настройки озвучки общие для устройства.',
      ),
    );
    const profiles = listProfiles(this.getState());
    const list = createElement(this.document, 'div', 'parent-settings__profiles-list');
    for (const profile of profiles) {
      const row = createElement(
        this.document,
        'div',
        `parent-settings__profile-row${profile.isActive ? ' parent-settings__profile-row--active' : ''}`,
      );
      row.dataset.profileId = profile.id;
      const info = createElement(this.document, 'div', 'parent-settings__profile-info');
      const titleLine = createElement(this.document, 'div', 'parent-settings__profile-title');
      titleLine.append(createElement(this.document, 'strong', '', profile.name));
      if (profile.isActive) {
        titleLine.append(createElement(this.document, 'span', 'status-pill status-pill--success', 'Активный'));
      }
      info.append(
        titleLine,
        createElement(this.document, 'small', 'parent-settings__hint', `${profile.xp} XP · ${profile.stars} зв.`),
      );
      const actions = createElement(this.document, 'div', 'parent-settings__actions');
      if (!profile.isActive) {
        actions.append(makeButton(
          this.document,
          'secondary-button button--compact',
          'Переключить',
          'switch-profile',
          { profileId: profile.id },
        ));
        if (profiles.length > 1) {
          if (this.confirmDeleteProfileId === profile.id) {
            actions.append(
              makeButton(
                this.document,
                'danger-button button--compact',
                'Подтвердить удаление',
                'confirm-delete-profile',
                { profileId: profile.id },
              ),
              makeButton(
                this.document,
                'secondary-button button--compact',
                'Отмена',
                'cancel-delete-profile',
              ),
            );
          } else {
            actions.append(makeButton(
              this.document,
              'secondary-button button--compact',
              'Удалить',
              'request-delete-profile',
              { profileId: profile.id },
            ));
          }
        }
      }
      row.append(info, actions);
      list.append(row);
    }
    section.append(list);

    const addForm = this.document.createElement('form');
    addForm.className = 'parent-settings__form';
    addForm.dataset.form = 'add-profile';
    const newName = this.document.createElement('input');
    newName.className = 'text-input';
    newName.name = 'newProfileName';
    newName.type = 'text';
    newName.maxLength = 80;
    newName.placeholder = 'Например, Тестовый';
    newName.required = true;
    const addButton = createElement(this.document, 'button', 'secondary-button', 'Добавить профиль');
    addButton.type = 'submit';
    addForm.append(makeField(this.document, 'Новый профиль', newName), addButton);
    section.append(addForm);
    return section;
  }

  renderFullReset() {
    const section = createElement(this.document, 'section', 'panel parent-settings__section parent-settings__section--danger');
    section.append(
      createElement(this.document, 'h2', '', 'Полный сброс прогресса (для тестирования)'),
      createElement(
        this.document,
        'p',
        'parent-settings__hint',
        'Очищает весь прогресс только активного профиля. PIN-код, настройки озвучки, имя профиля и другие профили сохраняются.',
      ),
    );
    if (this.fullResetStep === 0) {
      section.append(makeButton(
        this.document,
        'danger-button',
        'Сбросить весь прогресс профиля',
        'full-reset-step1',
      ));
      return section;
    }
    const dangerBox = createElement(this.document, 'div', 'parent-settings__danger-box');
    dangerBox.setAttribute('role', 'alert');
    if (this.fullResetStep === 1) {
      dangerBox.append(
        createElement(this.document, 'strong', '', 'Внимание! Это действие необратимо.'),
        createElement(
          this.document,
          'p',
          '',
          'Будут удалены: навыки и уровни мастерства, очередь ошибок, история пробных ВПР, очередь проверки, уведомления, опыт (XP), серия дней, бейджи, покупки компаньона и черновики.',
        ),
        createElement(
          this.document,
          'p',
          '',
          'Сохранятся: PIN-код родителя, настройки озвучки, имя профиля и остальные профили.',
        ),
      );
      const actions = createElement(this.document, 'div', 'parent-settings__actions');
      actions.append(
        makeButton(this.document, 'secondary-button', 'Сначала скачать бэкап (.json)', 'backup'),
        makeButton(this.document, 'danger-button', 'Продолжить к подтверждению', 'full-reset-step2'),
        makeButton(this.document, 'secondary-button', 'Отмена', 'full-reset-cancel'),
      );
      dangerBox.append(actions);
      section.append(dangerBox);
      return section;
    }
    const form = this.document.createElement('form');
    form.className = 'parent-settings__form';
    form.dataset.form = 'full-reset-confirm';
    const input = this.document.createElement('input');
    input.className = 'text-input';
    input.name = 'confirmWord';
    input.type = 'text';
    input.autocomplete = 'off';
    input.placeholder = 'СБРОС';
    input.value = this.fullResetInput;
    const submit = createElement(this.document, 'button', 'danger-button', 'Да, сбросить весь прогресс');
    submit.type = 'submit';
    submit.dataset.action = 'full-reset-submit';
    submit.disabled = !isFullResetConfirmationValid(this.fullResetInput);
    const actions = createElement(this.document, 'div', 'parent-settings__actions');
    actions.append(
      submit,
      makeButton(this.document, 'secondary-button', 'Отмена', 'full-reset-cancel'),
    );
    form.append(
      createElement(this.document, 'strong', '', 'Шаг 2 из 2: подтверждение полного сброса'),
      makeField(this.document, 'Введи слово СБРОС для подтверждения', input),
      actions,
    );
    dangerBox.append(form);
    section.append(dangerBox);
    return section;
  }

  renderBackup() {
    const section = createElement(this.document, 'section', 'panel parent-settings__section');
    section.append(createElement(this.document, 'h2', '', 'Резервные копии'));
    const state = this.getState();
    section.append(createElement(
      this.document,
      'p',
      'parent-settings__backup-date',
      `Последний бэкап: ${formatDate(state?.settings?.lastBackupAt)}`,
    ));
    section.append(createElement(
      this.document,
      'p',
      'parent-settings__hint',
      'Файл содержит полный прогресс, историю работ, настройки и очередь проверок. Автоматической записи в заранее выбранный файл нет.',
    ));
    const actions = createElement(this.document, 'div', 'parent-settings__actions');
    actions.append(
      makeButton(this.document, 'primary-button', 'Сохранить полный бэкап (.json)', 'backup'),
      makeButton(this.document, 'secondary-button', 'Восстановить из файла', 'import-backup'),
    );
    section.append(actions);
    const input = this.document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.className = 'parent-settings__file-input';
    input.dataset.fileInput = 'backup';
    input.hidden = true;
    input.setAttribute('aria-label', 'Файл резервной копии');
    this.fileInput = input;
    section.append(input);
    return section;
  }

  renderTts() {
    const section = createElement(this.document, 'section', 'panel parent-settings__section');
    section.append(createElement(this.document, 'h2', '', 'Озвучка диктантов'));
    const form = this.document.createElement('form');
    form.className = 'parent-settings__form';
    form.dataset.form = 'tts';
    const settings = normalizeTtsSettings(this.getState()?.settings);
    const voice = this.document.createElement('select');
    voice.className = 'text-input';
    voice.name = 'ttsVoice';
    voice.required = false;
    const voices = this.getVoiceOptions();
    if (voices.length === 0) {
      const option = this.document.createElement('option');
      option.value = settings.ttsVoice;
      option.textContent = settings.ttsVoice || 'Системные русские голоса не найдены';
      voice.append(option);
    } else {
      for (const item of voices) {
        const option = this.document.createElement('option');
        option.value = item.value;
        option.textContent = item.label;
        option.selected = item.value === settings.ttsVoice;
        voice.append(option);
      }
      if (!voices.some((item) => item.value === settings.ttsVoice)) voice.selectedIndex = 0;
    }
    const rate = this.document.createElement('input');
    rate.className = 'text-input';
    rate.name = 'ttsRate';
    rate.type = 'number';
    rate.min = String(TTS_RATE_LIMITS.min);
    rate.max = String(TTS_RATE_LIMITS.max);
    rate.step = String(TTS_RATE_LIMITS.step);
    rate.value = String(settings.ttsRate);
    rate.required = true;
    const pause = this.document.createElement('input');
    pause.className = 'text-input';
    pause.name = 'ttsPauseSec';
    pause.type = 'number';
    pause.min = String(TTS_PAUSE_LIMITS.min);
    pause.max = String(TTS_PAUSE_LIMITS.max);
    pause.step = String(TTS_PAUSE_LIMITS.step);
    pause.value = String(settings.ttsPauseSec);
    pause.required = true;
    form.append(
      makeField(this.document, 'Русский системный голос', voice),
      makeField(this.document, 'Скорость озвучки, от 0,65 до 1,0', rate),
      makeField(this.document, 'Пауза между фразами, секунд от 3 до 10', pause),
    );
    const actions = createElement(this.document, 'div', 'parent-settings__actions');
    const save = createElement(this.document, 'button', 'primary-button', 'Сохранить настройки озвучки');
    save.type = 'submit';
    actions.append(
      save,
      makeButton(this.document, 'secondary-button', 'Проверить звук', 'test-sound'),
    );
    form.append(actions);
    section.append(form);
    return section;
  }

  renderBanks() {
    const section = createElement(this.document, 'section', 'panel parent-settings__section');
    section.append(createElement(this.document, 'h2', '', 'Банки контента'));
    if (this.bankError) {
      section.append(createElement(this.document, 'p', 'message message--error', this.bankError));
      return section;
    }
    if (!this.bankSummary) {
      section.append(createElement(this.document, 'p', '', 'Загружаем сводку банков заданий…'));
      return section;
    }
    if (this.bankSummary.length === 0) {
      section.append(createElement(this.document, 'p', '', 'Дополнительные банки не требуются.'));
      return section;
    }
    const scroll = createElement(this.document, 'div', 'table-scroll');
    const table = createElement(this.document, 'table', 'report-table parent-settings__bank-table');
    const thead = this.document.createElement('thead');
    const header = this.document.createElement('tr');
    for (const label of ['Банк', 'Загружено', 'Верифицировано']) {
      const th = createElement(this.document, 'th', '', label);
      th.scope = 'col';
      header.append(th);
    }
    thead.append(header);
    table.append(thead);
    const tbody = this.document.createElement('tbody');
    for (const row of this.bankSummary) {
      const tr = this.document.createElement('tr');
      tr.append(
        createElement(this.document, 'td', '', row.label),
        createElement(this.document, 'td', '', String(row.loaded)),
        createElement(this.document, 'td', '', String(row.verified)),
      );
      tbody.append(tr);
    }
    table.append(tbody);
    scroll.append(table);
    section.append(scroll);
    const link = createElement(this.document, 'a', 'secondary-button', 'Открыть QA-песочницу');
    link.href = './qa-runner.html';
    link.target = '_blank';
    link.rel = 'noopener';
    section.append(link);
    return section;
  }

  topicOptions() {
    return getAllTaskIds().map((taskId) => {
      const subject = subjectFromTaskId(taskId) ?? 'math';
      const meta = getTaskMeta(taskId, subject);
      const number = meta?.taskNumber ?? Number(String(taskId).match(/(\d+)$/)?.[1] ?? 0);
      const title = meta?.title ?? `Задание №${number}`;
      return { taskId, label: `${getSubjectLabel(subject)} · №${number}. ${title}` };
    });
  }

  renderProfileAndSecurity() {
    const section = createElement(this.document, 'section', 'panel parent-settings__section');
    section.append(createElement(this.document, 'h2', '', 'Профиль и безопасность'));
    const state = this.getState();
    const profileForm = this.document.createElement('form');
    profileForm.className = 'parent-settings__form';
    profileForm.dataset.form = 'profile';
    const name = this.document.createElement('input');
    name.className = 'text-input';
    name.name = 'profileName';
    name.type = 'text';
    name.maxLength = 80;
    name.required = true;
    name.value = state?.profile?.name ?? 'Ученик';
    const profileSave = createElement(this.document, 'button', 'primary-button', 'Сохранить имя ученика');
    profileSave.type = 'submit';
    profileForm.append(makeField(this.document, 'Имя ученика', name), profileSave);
    section.append(profileForm);

    const pinForm = this.document.createElement('form');
    pinForm.className = 'parent-settings__form';
    pinForm.dataset.form = 'pin';
    const newPin = this.document.createElement('input');
    newPin.className = 'text-input';
    newPin.name = 'newPin';
    newPin.type = 'password';
    newPin.inputMode = 'numeric';
    newPin.autocomplete = 'new-password';
    newPin.minLength = 4;
    newPin.maxLength = 4;
    newPin.pattern = '[0-9]{4}';
    newPin.required = true;
    const confirmation = this.document.createElement('input');
    confirmation.className = 'text-input';
    confirmation.name = 'pinConfirmation';
    confirmation.type = 'password';
    confirmation.inputMode = 'numeric';
    confirmation.autocomplete = 'new-password';
    confirmation.minLength = 4;
    confirmation.maxLength = 4;
    confirmation.pattern = '[0-9]{4}';
    confirmation.required = true;
    const pinSave = createElement(this.document, 'button', 'primary-button', 'Сменить PIN-код');
    pinSave.type = 'submit';
    pinForm.append(
      makeField(this.document, 'Новый 4-значный PIN-код', newPin),
      makeField(this.document, 'Повторите новый PIN-код', confirmation),
      pinSave,
    );
    section.append(pinForm);

    const resetForm = this.document.createElement('form');
    resetForm.className = 'parent-settings__form';
    resetForm.dataset.form = 'reset-topic';
    const topic = this.document.createElement('select');
    topic.className = 'text-input';
    topic.name = 'taskId';
    topic.required = true;
    for (const item of this.topicOptions()) {
      const option = this.document.createElement('option');
      option.value = item.taskId;
      option.textContent = item.label;
      topic.append(option);
    }
    const resetButton = makeButton(this.document, 'danger-button', 'Сбросить прогресс темы', 'request-reset');
    resetForm.append(makeField(this.document, 'Тема для точечного сброса', topic), resetButton);
    section.append(resetForm);
    if (this.confirmResetTaskId) {
      const selected = this.topicOptions().find((item) => item.taskId === this.confirmResetTaskId);
      const confirmationPanel = createElement(this.document, 'div', 'message message--warning parent-settings__reset-confirmation');
      confirmationPanel.append(
        createElement(
          this.document,
          'p',
          '',
          `Сбросить прогресс темы «${selected?.label ?? this.confirmResetTaskId}»? Мастерство, попытки, очередь ошибок и закрепление темы будут очищены. История экзаменов и награды останутся.`,
        ),
      );
      const actions = createElement(this.document, 'div', 'parent-settings__actions');
      actions.append(
        makeButton(this.document, 'danger-button', 'Подтвердить сброс', 'confirm-reset-topic', { taskId: this.confirmResetTaskId }),
        makeButton(this.document, 'secondary-button', 'Отмена', 'cancel-reset-topic'),
      );
      confirmationPanel.append(actions);
      section.append(confirmationPanel);
    }
    return section;
  }

  async loadBanks() {
    try {
      const descriptors = getSubjects().filter((descriptor) => descriptor.needsBankPreload);
      await Promise.all(descriptors.map(async (descriptor) => {
        if (!descriptor.isBanksLoaded()) await descriptor.preloadBanks();
      }));
      if (this.destroyed) return;
      this.bankSummary = summarizeSubjectBanks(descriptors);
      this.bankError = null;
    } catch (error) {
      if (this.destroyed) return;
      this.bankError = `Не удалось загрузить сводку банков: ${error.message}`;
    }
    this.render();
  }

  async saveProfile(name) {
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    const previous = state.profile?.name;
    try {
      renameProfile(state, String(name ?? ''));
      if (!(await this.persist())) throw new Error('Не удалось сохранить имя ученика.');
      this.context?.refreshHeader?.();
      this.setMessage('Имя ученика сохранено.', 'success');
    } catch (error) {
      if (state.profile) state.profile.name = previous;
      this.setMessage(error.message, 'error');
    }
    this.render();
  }

  async saveTts(form) {
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    const data = new FormData(form);
    const previous = { ...(state.settings ?? {}) };
    const rate = Number(data.get('ttsRate'));
    const pause = Number(data.get('ttsPauseSec'));
    if (!Number.isFinite(rate) || rate < TTS_RATE_LIMITS.min || rate > TTS_RATE_LIMITS.max) {
      throw new Error('Скорость озвучки должна быть от 0,65 до 1,0.');
    }
    if (!Number.isFinite(pause) || pause < TTS_PAUSE_LIMITS.min || pause > TTS_PAUSE_LIMITS.max) {
      throw new Error('Пауза между фразами должна быть от 3 до 10 секунд.');
    }
    state.settings = {
      ...(state.settings ?? {}),
      ttsVoice: String(data.get('ttsVoice') ?? ''),
      ttsRate: rate,
      ttsPauseSec: Math.round(pause),
    };
    if (!(await this.persist())) {
      state.settings = previous;
      throw new Error('Не удалось сохранить настройки озвучки.');
    }
    this.setMessage('Настройки озвучки сохранены.', 'success');
  }

  async changePin(form) {
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    const data = new FormData(form);
    const pin = String(data.get('newPin') ?? '');
    const confirmation = String(data.get('pinConfirmation') ?? '');
    if (!/^\d{4}$/.test(pin) || !/^\d{4}$/.test(confirmation)) {
      throw new Error('Новый PIN-код и его подтверждение должны содержать по четыре цифры.');
    }
    if (pin !== confirmation) throw new Error('PIN-коды не совпадают. Введите их ещё раз.');
    const previousHash = state.parent?.pinHash;
    const previousConfigured = state.parent?.pinConfigured;
    const wasUnlocked = isParentUnlocked();
    await setPin(state, pin);
    if (!(await this.persist())) {
      if (!state.parent) state.parent = {};
      state.parent.pinHash = previousHash;
      state.parent.pinConfigured = previousConfigured;
      if (wasUnlocked) unlockParent();
      else lockParent();
      throw new Error('Не удалось сохранить новый PIN-код.');
    }
    unlockParent();
    this.setMessage('PIN-код изменён. Текущая сессия остаётся разблокированной.', 'success');
  }

  async createBackup() {
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    if (!isObject(state.settings)) state.settings = {};
    const previous = state.settings.lastBackupAt ?? null;
    state.settings.lastBackupAt = new Date().toISOString();
    if (!(await this.persist())) {
      state.settings.lastBackupAt = previous;
      throw new Error('Не удалось сохранить дату бэкапа. Проверьте хранилище браузера.');
    }
    try {
      downloadState(this.getState());
      this.context?.refreshHeader?.();
      this.setMessage('JSON-файл сформирован. Скачивание начато; проверьте загрузки в браузере.', 'success');
    } catch (error) {
      const current = this.getState();
      if (current?.settings) current.settings.lastBackupAt = previous;
      await this.persist();
      throw new Error(`Не удалось скачать бэкап: ${error.message}`);
    }
  }

  async importBackup(file) {
    let before = null;
    try {
      const state = this.getState();
      if (!state) throw new Error('Состояние приложения недоступно.');
      before = exportState(state);
      const imported = await importStateFile(file);
      replaceStateData(state, imported);
      if (!(await this.persist())) throw new Error('Не удалось сохранить восстановленное состояние.');
      lockParent();
      this.context?.refreshHeader?.();
      this.options.onChanged?.();
      this.setMessage('Полный бэкап восстановлен. Прогресс и настройки загружены из файла. Введите PIN для продолжения.', 'success');
      if (typeof this.options.onLock === 'function') {
        this.options.onLock();
        return;
      }
      if (typeof this.context?.navigate === 'function') {
        this.context.navigate('#/parent');
        return;
      }
    } catch (error) {
      if (before) {
        try {
          const current = this.getState();
          replaceStateData(current, JSON.parse(before));
          await this.persist();
        } catch (restoreError) {
          // Исходное сообщение важнее второй ошибки восстановления.
        }
      }
      this.setMessage(`Не удалось восстановить бэкап: ${error.message}`, 'error');
    }
    this.render();
  }

  hasSystemRussianVoice() {
    const synthesis = this.getSpeechSynthesis();
    let voices = [];
    try {
      voices = synthesis?.getVoices?.() ?? [];
    } catch {
      voices = [];
    }
    return Array.isArray(voices)
      && voices.some((voice) => voice && String(voice.lang ?? '').toLowerCase().startsWith('ru'));
  }

  async testSound() {
    const synthesis = this.getSpeechSynthesis();
    const Utterance = this.getUtterance();
    if (!synthesis || typeof Utterance !== 'function') {
      throw new Error('Этот браузер не поддерживает проверку озвучки через Web Speech API.');
    }
    if (!this.hasSystemRussianVoice()) {
      const warningText = 'В браузере не найден русский системный голос. Озвучка диктантов может не работать — используйте режим диктовки родителем.';
      this.setMessage(warningText, 'warning');
      const existing = this.root.querySelector('.parent-settings__message');
      const banner = createElement(this.document, 'div', 'message message--warning parent-settings__message', warningText);
      banner.setAttribute('role', 'alert');
      if (existing) existing.replaceWith(banner);
      else this.root.prepend(banner);
      return;
    }
    const ttsForm = this.root.querySelector('form[data-form="tts"]');
    const formData = ttsForm ? new FormData(ttsForm) : null;
    const saved = normalizeTtsSettings(this.getState()?.settings);
    const liveVoice = formData ? String(formData.get('ttsVoice') ?? saved.ttsVoice) : saved.ttsVoice;
    const liveRateRaw = formData ? Number(formData.get('ttsRate')) : saved.ttsRate;
    const settings = normalizeTtsSettings({
      ...saved,
      ttsVoice: liveVoice,
      ttsRate: Number.isFinite(liveRateRaw) ? liveRateRaw : saved.ttsRate,
    });
    const voices = this.getVoiceOptions();
    synthesis.cancel();
    const utterance = new Utterance('Это проверка озвучки диктанта. Говорите медленно и чётко.');
    utterance.lang = 'ru-RU';
    utterance.rate = settings.ttsRate;
    const selected = voices.find((item) => item.value === settings.ttsVoice);
    const availableVoices = synthesis.getVoices?.() ?? [];
    const voice = availableVoices.find((item) => (item.voiceURI ?? item.name) === selected?.value);
    if (voice) utterance.voice = voice;
    utterance.onend = () => { this.soundActive = false; };
    utterance.onerror = () => { this.soundActive = false; };
    this.soundActive = true;
    synthesis.speak(utterance);
    this.setMessage('Проверка озвучки запущена.', 'success');
    const existing = this.root.querySelector('.parent-settings__message');
    const banner = createElement(this.document, 'div', 'message message--success parent-settings__message', this.message.text);
    banner.setAttribute('role', 'status');
    if (existing) existing.replaceWith(banner);
    else this.root.prepend(banner);
  }

  async confirmReset(taskId) {
    if (!validTaskId(taskId)) throw new Error('Выберите существующую тему.');
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    const before = exportState(state);
    try {
      resetTopicProgress(state, taskId);
      if (!(await this.persist())) throw new Error('Не удалось сохранить сброс прогресса.');
      this.confirmResetTaskId = null;
      this.context?.refreshHeader?.();
      this.options.onChanged?.();
      const keptPendingExamReview = Array.isArray(state.reviewQueue)
        && state.reviewQueue.some((entry) => entry?.taskId === taskId && entry?.examId && entry?.status === 'pending');
      this.setMessage(
        keptPendingExamReview
          ? 'Сброшен тренировочный прогресс; неразобранная работа из пробного ВПР сохранена в очереди проверки.'
          : 'Прогресс темы сброшен. История экзаменов и награды сохранены.',
        keptPendingExamReview ? 'warning' : 'success',
      );
    } catch (error) {
      try {
        replaceStateData(state, JSON.parse(before));
        await this.persist();
      } catch (restoreError) {
        // Не заменяем основную ошибку сохранения.
      }
      throw error;
    }
  }

  async runProfileMutation(mutator, successMessage) {
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    const snapshot = createStateSnapshot(state);
    try {
      mutator(state);
      if (!(await this.persist())) {
        restoreStateSnapshot(state, snapshot);
        throw new Error('Не удалось сохранить изменения профиля.');
      }
      this.confirmDeleteProfileId = null;
      this.context?.refreshHeader?.();
      this.options.onChanged?.();
      this.setMessage(successMessage, 'success');
    } catch (error) {
      restoreStateSnapshot(state, snapshot);
      throw error;
    }
  }

  async performFullReset() {
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    const snapshot = createStateSnapshot(state);
    try {
      resetActiveProfileProgress(state);
      if (!(await this.persist())) {
        restoreStateSnapshot(state, snapshot);
        throw new Error('Не удалось сохранить сброшенное состояние.');
      }
      this.fullResetStep = 0;
      this.fullResetInput = '';
      this.context?.refreshHeader?.();
      this.options.onChanged?.();
      this.setMessage('Прогресс активного профиля полностью сброшен. PIN-код и настройки озвучки сохранены.', 'success');
    } catch (error) {
      restoreStateSnapshot(state, snapshot);
      throw error;
    }
  }

  onInput(event) {
    const input = event.target;
    if (input?.name !== 'confirmWord' || !this.root.contains(input)) return;
    this.fullResetInput = input.value;
    const submit = this.root.querySelector('button[data-action="full-reset-submit"]');
    if (submit) submit.disabled = !isFullResetConfirmationValid(this.fullResetInput);
  }

  async onClick(event) {
    const button = event.target.closest?.('button[data-action]');
    if (!button || !this.root.contains(button)) return;
    const action = button.dataset.action;
    try {
      if (action === 'backup') await this.createBackup();
      else if (action === 'import-backup') this.fileInput?.click();
      else if (action === 'test-sound') {
        await this.testSound();
        return;
      } else if (action === 'request-reset') {
        const form = button.closest('form');
        const taskId = new FormData(form).get('taskId');
        if (!validTaskId(taskId)) throw new Error('Выберите тему для сброса.');
        this.confirmResetTaskId = taskId;
      } else if (action === 'confirm-reset-topic') await this.confirmReset(button.dataset.taskId);
      else if (action === 'cancel-reset-topic') this.confirmResetTaskId = null;
      else if (action === 'switch-profile') {
        await this.runProfileMutation(
          (state) => switchProfile(state, button.dataset.profileId),
          'Профиль переключён.',
        );
      } else if (action === 'request-delete-profile') {
        this.confirmDeleteProfileId = button.dataset.profileId;
      } else if (action === 'cancel-delete-profile') {
        this.confirmDeleteProfileId = null;
      } else if (action === 'confirm-delete-profile') {
        await this.runProfileMutation(
          (state) => deleteProfile(state, button.dataset.profileId),
          'Профиль удалён.',
        );
      } else if (action === 'full-reset-step1') {
        this.fullResetStep = 1;
        this.fullResetInput = '';
      } else if (action === 'full-reset-step2') {
        this.fullResetStep = 2;
        this.fullResetInput = '';
      } else if (action === 'full-reset-cancel') {
        this.fullResetStep = 0;
        this.fullResetInput = '';
      } else return;
      this.render();
    } catch (error) {
      this.setMessage(error.message ?? 'Не удалось выполнить действие.', 'error');
      this.render();
    }
  }

  async onSubmit(event) {
    const form = event.target;
    if (!form?.dataset?.form || !this.root.contains(form)) return;
    event.preventDefault();
    try {
      if (form.dataset.form === 'profile') {
        await this.saveProfile(new FormData(form).get('profileName'));
        return;
      }
      if (form.dataset.form === 'add-profile') {
        const profileName = String(new FormData(form).get('newProfileName') ?? '').trim();
        await this.runProfileMutation(
          (state) => createAdditionalProfile(state, profileName),
          `Профиль «${profileName}» создан.`,
        );
        this.render();
        return;
      }
      if (form.dataset.form === 'full-reset-confirm') {
        const word = String(new FormData(form).get('confirmWord') ?? this.fullResetInput);
        if (!isFullResetConfirmationValid(word)) {
          throw new Error('Для подтверждения введите слово СБРОС.');
        }
        await this.performFullReset();
        this.render();
        return;
      }
      if (form.dataset.form === 'tts') {
        await this.saveTts(form);
        this.render();
        return;
      }
      if (form.dataset.form === 'pin') {
        await this.changePin(form);
        this.render();
        return;
      }
      if (form.dataset.form === 'reset-topic') {
        event.preventDefault();
        const taskId = new FormData(form).get('taskId');
        if (!validTaskId(taskId)) throw new Error('Выберите тему для сброса.');
        this.confirmResetTaskId = taskId;
        this.render();
      }
    } catch (error) {
      this.setMessage(error.message ?? 'Не удалось сохранить настройки.', 'error');
      this.render();
    }
  }

  async onChange(event) {
    const input = event.target;
    if (!input?.dataset?.fileInput || !this.root.contains(input)) return;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      await this.importBackup(file);
    } catch (error) {
      this.setMessage(`Не удалось восстановить бэкап: ${error.message}`, 'error');
      this.render();
    }
  }

  destroy() {
    this.destroyed = true;
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('submit', this.handleSubmit);
    this.root.removeEventListener('change', this.handleChange);
    this.root.removeEventListener('input', this.handleInput);
    const synthesis = this.getSpeechSynthesis();
    if (typeof synthesis?.removeEventListener === 'function') {
      synthesis.removeEventListener('voiceschanged', this.handleVoicesChanged);
    }
    if (this.soundActive) synthesis?.cancel();
    this.root.remove();
  }
}

export function createParentSettings(container, options = {}) {
  return new ParentSettings(container, options);
}

export function renderParentSettings(container, context, options = {}) {
  return createParentSettings(container, { ...options, context });
}

export default createParentSettings;

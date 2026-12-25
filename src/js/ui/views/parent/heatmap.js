import {
  getAllTaskIds,
  getSubjectLabel,
  getSubjects,
  subjectFromTaskId,
} from '../../../engine/subject-registry.js';
import { pluralize } from '../../../generators/math/validators.js';
import { getMasteryLabel } from '../../../state/mastery.js';
import { togglePinnedTopic } from '../../../state/parent-store.js';
import {
  createElement,
  getTaskMeta,
  makeTaskLink,
  resolveContainer,
  taskNumberFromId,
} from '../shared.js';

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function timestamp(value) {
  const date = new Date(value ?? 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

/**
 * Точность по сохранённой истории: не более десяти последних попыток.
 */
export function getRecentAccuracy(skill) {
  const history = Array.isArray(skill?.recentHistory)
    ? skill.recentHistory.slice(-10).map((value) => Boolean(value))
    : [];
  if (history.length === 0) return null;
  return Math.round((history.filter(Boolean).length / history.length) * 100);
}

/**
 * Проверяет, был ли последний сохранённый результат в пробнике ниже максимального балла.
 */
export function getLatestExamFailure(state, taskId) {
  const meta = getTaskMeta(taskId);
  const exams = (Array.isArray(state?.examHistory) ? state.examHistory : [])
    .filter((exam) => isObject(exam?.perTask) && Number.isFinite(exam.perTask[taskId]))
    .sort((first, second) => timestamp(second.reviewedAt ?? second.date) - timestamp(first.reviewedAt ?? first.date));
  for (const exam of exams) {
    const descriptor = (Array.isArray(exam.tasks) ? exam.tasks : [])
      .find((task) => (task?.taskId ?? task?.task?.id ?? task?.id) === taskId);
    const maxPoints = descriptor?.maxPoints ?? descriptor?.task?.maxPoints ?? meta?.maxPoints;
    if (Number.isInteger(maxPoints) && maxPoints > 0) {
      return exam.perTask[taskId] < maxPoints;
    }
  }
  return null;
}

/**
 * Определяет цвет ячейки по правилам тепловой карты.
 */
export function getHeatmapTone(levelOrInfo, accuracy = null, lastExamFailed = false) {
  const info = isObject(levelOrInfo)
    ? levelOrInfo
    : { level: levelOrInfo, accuracy, lastExamFailed };
  const level = Number.isInteger(info.level) ? info.level : 0;
  const value = Number.isFinite(info.accuracy) ? info.accuracy : null;
  if (info.lastExamFailed === true) return 'red';
  if (value === null) return 'neutral';
  if (level >= 3 && value >= 80) return 'green';
  if (level <= 1 && value < 50) return 'red';
  return 'yellow';
}

/**
 * Формирует единый список тем по всем зарегистрированным предметам.
 */
export function buildHeatmapRows(state) {
  const pinned = new Set(Array.isArray(state?.parent?.pinnedTopics) ? state.parent.pinnedTopics : []);
  const errorTasks = new Set(
    (Array.isArray(state?.errorQueue) ? state.errorQueue : []).map((entry) => entry?.taskId),
  );
  const ids = getAllTaskIds();
  return ids.map((taskId) => {
    const subject = subjectFromTaskId(taskId) ?? 'math';
    const meta = getTaskMeta(taskId, subject);
    const skill = state?.skills?.[taskId] ?? {};
    const level = Number.isInteger(skill.masteryLevel) ? skill.masteryLevel : 0;
    const accuracy = getRecentAccuracy(skill);
    const lastExamFailed = getLatestExamFailure(state, taskId);
    const needsReview = Boolean(skill.needsReview || errorTasks.has(taskId));
    return {
      taskId,
      subject,
      subjectLabel: getSubjectLabel(subject),
      number: meta?.taskNumber ?? taskNumberFromId(taskId),
      title: meta?.title ?? `Задание №${taskNumberFromId(taskId)}`,
      level,
      levelLabel: getMasteryLabel(level),
      accuracy,
      accuracyLabel: accuracy === null ? 'Нет попыток' : `${accuracy}%`,
      needsReview,
      lastExamFailed,
      pinned: pinned.has(taskId),
      tone: getHeatmapTone({ level, accuracy, lastExamFailed }),
    };
  });
}

function makeButton(document, className, text, action, extra = {}) {
  const button = createElement(document, 'button', className, text);
  button.type = 'button';
  button.dataset.action = action;
  Object.assign(button.dataset, extra);
  return button;
}

function appendLegend(document, container) {
  const legend = createElement(document, 'div', 'heatmap__legend');
  const items = [
    ['green', 'Зелёный: уверенный уровень и точность от 80%'],
    ['yellow', 'Жёлтый: нужна работа над темой'],
    ['red', 'Красный: ошибка или низкая точность'],
    ['neutral', 'Серый: ещё нет попыток'],
  ];
  for (const [tone, label] of items) {
    const item = createElement(document, 'span', `heatmap__legend-item heatmap__legend-item--${tone}`);
    item.append(
      createElement(document, 'span', 'heatmap__legend-dot'),
      createElement(document, 'span', '', label),
    );
    legend.append(item);
  }
  container.append(legend);
}

function appendSubjectTable(document, container, rows, subject) {
  const subjectRows = rows.filter((row) => row.subject === subject);
  if (subjectRows.length === 0) return;
  const section = createElement(document, 'section', 'heatmap__subject');
  const heading = createElement(document, 'div', 'panel-header');
  const taskWord = pluralize(subjectRows.length, ['задание', 'задания', 'заданий']);
  heading.append(
    createElement(
      document,
      'h2',
      '',
      `${getSubjectLabel(subject)} (${subjectRows.length} ${taskWord})`,
    ),
    createElement(document, 'span', 'count-badge', String(subjectRows.length)),
  );
  section.append(heading);
  const scroll = createElement(document, 'div', 'table-scroll heatmap__table-scroll');
  const table = document.createElement('table');
  table.className = 'report-table heatmap-table';
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  for (const label of [
    'Предмет',
    '№',
    'Тема',
    'Уровень мастерства',
    'Точность за последние 10 попыток',
    'Очередь ошибок',
    'Действие',
  ]) {
    const th = createElement(document, 'th', '', label);
    th.scope = 'col';
    headerRow.append(th);
  }
  thead.append(headerRow);
  table.append(thead);
  const tbody = document.createElement('tbody');
  subjectRows.forEach((row, index) => {
    const tr = document.createElement('tr');
    tr.className = `heatmap-row heatmap-row--${row.tone}`;
    tr.dataset.taskId = row.taskId;
    tr.dataset.tone = row.tone;
    if (index === 0) {
      const subjectCell = createElement(
        document,
        'th',
        'heatmap__subject-cell',
        row.subjectLabel,
      );
      subjectCell.scope = 'rowgroup';
      subjectCell.rowSpan = subjectRows.length;
      tr.append(subjectCell);
    }
    tr.append(createElement(document, 'td', 'report-table__number', String(row.number).padStart(2, '0')));
    tr.append(createElement(document, 'td', 'report-table__title', row.title));
    const levelCell = document.createElement('td');
    const level = createElement(
      document,
      'span',
      'mastery-pill',
      `${row.levelLabel} · ${row.level}/4`,
    );
    level.dataset.mastery = String(row.level);
    levelCell.append(level);
    tr.append(levelCell);
    const accuracyCell = createElement(
      document,
      'td',
      'heatmap__accuracy',
      row.accuracyLabel,
    );
    accuracyCell.title = row.accuracy === null
      ? 'Пока нет сохранённых попыток'
      : 'Точность по последним сохранённым попыткам (не более 10)';
    tr.append(accuracyCell);
    const errorCell = document.createElement('td');
    errorCell.append(createElement(
      document,
      'span',
      `status-pill ${row.needsReview ? 'status-pill--error' : 'status-pill--neutral'}`,
      row.needsReview ? 'Есть в очереди ошибок' : 'Очередь чиста',
    ));
    if (row.lastExamFailed === true) {
      errorCell.append(createElement(document, 'small', 'heatmap__exam-failure', 'Последний пробник: ниже максимума'));
    }
    tr.append(errorCell);
    const actions = createElement(document, 'td', 'heatmap__actions');
    const pin = makeButton(
      document,
      `secondary-button button--compact ${row.pinned ? 'heatmap__pin-button--active' : ''}`.trim(),
      row.pinned ? 'Убрать из плана' : 'В план на сегодня',
      'toggle-pin',
      { taskId: row.taskId },
    );
    pin.setAttribute('aria-pressed', row.pinned ? 'true' : 'false');
    const train = createElement(document, 'a', 'secondary-button button--compact', 'Тренировать');
    train.href = makeTaskLink(row.number, row.needsReview ? { review: '1' } : {}, row.subject);
    actions.append(pin, train);
    tr.append(actions);
    tbody.append(tr);
  });
  table.append(tbody);
  scroll.append(table);
  section.append(scroll);
  container.append(section);
}

/**
 * Тепловая карта тем с закреплением тем в план ученика.
 */
export class Heatmap {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для тепловой карты нужен DOM-документ.');
    this.options = options ?? {};
    this.context = this.options.context ?? null;
    this.root = this.document.createElement('div');
    this.root.className = 'heatmap';
    this.container.replaceChildren(this.root);
    this.message = null;
    this.handleClick = (event) => this.onClick(event);
    this.root.addEventListener('click', this.handleClick);
    this.render();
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

  render() {
    this.root.replaceChildren();
    if (this.message) {
      const message = createElement(
        this.document,
        'div',
        `message message--${this.message.type === 'error' ? 'error' : 'success'} heatmap__message`,
        this.message.text,
      );
      message.setAttribute('role', this.message.type === 'error' ? 'alert' : 'status');
      this.root.append(message);
    }
    const panel = createElement(this.document, 'section', 'panel heatmap__panel');
    const header = createElement(this.document, 'div', 'panel-header');
    const pinnedCount = Array.isArray(this.getState()?.parent?.pinnedTopics)
      ? this.getState().parent.pinnedTopics.length
      : 0;
    const rows = buildHeatmapRows(this.getState());
    const topicWord = pluralize(rows.length, ['тема', 'темы', 'тем']);
    header.append(
      createElement(this.document, 'h2', '', 'Тепловая карта тем'),
      createElement(this.document, 'span', 'count-badge', `${rows.length} ${topicWord}`),
    );
    panel.append(
      header,
      createElement(
        this.document,
        'p',
        'heatmap__description',
        'Смотрите уровень мастерства, точность и очередь ошибок. Закрепляйте не более трёх тем в плане на сегодня.',
      ),
      createElement(this.document, 'p', 'heatmap__pinned', `В плане на сегодня: ${pinnedCount} из 3`),
    );
    appendLegend(this.document, panel);
    for (const descriptor of getSubjects()) {
      appendSubjectTable(this.document, panel, rows, descriptor.id);
    }
    this.root.append(panel);
  }

  async onClick(event) {
    const button = event.target.closest?.('button[data-action="toggle-pin"]');
    if (!button || !this.root.contains(button)) return;
    const taskId = button.dataset.taskId;
    const state = this.getState();
    if (!state || !taskId) return;
    const wasPinned = Array.isArray(state.parent?.pinnedTopics)
      && state.parent.pinnedTopics.includes(taskId);
    let changed;
    try {
      changed = togglePinnedTopic(state, taskId);
    } catch (error) {
      this.message = { type: 'error', text: error.message };
      this.render();
      return;
    }
    if (!changed && !wasPinned) {
      this.message = {
        type: 'error',
        text: 'В плане уже три темы. Сначала уберите одну из них.',
      };
      this.render();
      return;
    }
    if (!(await this.persist())) {
      this.message = {
        type: 'error',
        text: 'Не удалось сохранить план. Проверьте доступность браузерного хранилища.',
      };
      this.render();
      return;
    }
    this.message = {
      type: 'success',
      text: wasPinned ? 'Тема убрана из плана на сегодня.' : 'Тема добавлена в план на сегодня.',
    };
    this.context?.refreshHeader?.();
    if (typeof this.options.onChanged === 'function') this.options.onChanged();
    this.render();
  }

  destroy() {
    this.root.removeEventListener('click', this.handleClick);
    this.root.remove();
  }
}

export function createHeatmap(container, options = {}) {
  return new Heatmap(container, options);
}

export function renderHeatmap(container, context, options = {}) {
  return createHeatmap(container, { ...options, context });
}

export default createHeatmap;

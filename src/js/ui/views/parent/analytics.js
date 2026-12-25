import { calculateCombinedRussianScore } from '../../../engine/exam-builder.js';
import { getRussianConfig } from '../../../engine/russian-bank.js';
import {
  getSubject,
  getSubjectLabel,
  getSubjects,
  hasSubject,
  subjectFromTaskId,
} from '../../../engine/subject-registry.js';
import {
  createElement,
  getTaskMeta,
  printWithExpandedDetails,
  resolveContainer,
} from '../shared.js';

export function getAnalyticsFilters() {
  const filters = [{ id: 'all', label: 'Все' }];
  for (const descriptor of getSubjects()) {
    if (Array.isArray(descriptor.parts) && descriptor.parts.length > 0) {
      for (const part of descriptor.parts) {
        filters.push({
          id: `${descriptor.id}-${part.id}`,
          label: `${descriptor.label} (${part.label})`,
          subject: descriptor.id,
          part: part.id,
        });
      }
      if (descriptor.id === 'russian') {
        filters.push({
          id: 'russian-combined',
          label: 'Русский (Сводный)',
          subject: 'russian',
          part: 'combined',
        });
      }
    } else {
      filters.push({
        id: descriptor.id,
        label: descriptor.label,
        subject: descriptor.id,
        part: null,
      });
    }
  }
  return filters;
}

export const ANALYTICS_FILTERS = Object.freeze([
  { id: 'all', label: 'Все' },
  { id: 'math', label: 'Математика' },
  { id: 'russian-part1', label: 'Русский (Часть 1)' },
  { id: 'russian-part2', label: 'Русский (Часть 2)' },
  { id: 'russian-combined', label: 'Русский (Сводный)' },
]);

const GRADE_VALUES = new Set([2, 3, 4, 5]);
const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_COMBINED_CONFIG = Object.freeze({
  exam: { totalMaxPoints: 36 },
  parts: {
    part1: { totalMaxPoints: 12 },
    part2: { totalMaxPoints: 24 },
  },
  gradeThresholds: [
    { grade: 2, minPoints: 0, maxPoints: 12 },
    { grade: 3, minPoints: 13, maxPoints: 22 },
    { grade: 4, minPoints: 23, maxPoints: 31 },
    { grade: 5, minPoints: 32, maxPoints: 36 },
  ],
});

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function timestamp(value) {
  const date = new Date(value ?? 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function examTimestamp(exam) {
  return timestamp(exam?.reviewedAt ?? exam?.date ?? exam?.createdAt);
}

function examDate(exam) {
  const value = exam?.reviewedAt ?? exam?.date ?? exam?.createdAt;
  return typeof value === 'string' && value ? value : new Date(examTimestamp(exam)).toISOString();
}

function inferSubject(exam) {
  if (typeof exam?.subject === 'string' && hasSubject(exam.subject)) return exam.subject;
  const taskIds = [
    ...Object.keys(isObject(exam?.perTask) ? exam.perTask : {}),
    ...(Array.isArray(exam?.tasks) ? exam.tasks : []).map((task) => task?.taskId ?? task?.task?.id ?? task?.id),
  ];
  for (const taskId of taskIds) {
    const resolved = subjectFromTaskId(taskId);
    if (resolved) return resolved;
  }
  return 'math';
}

function validPart(value, subject = 'russian') {
  const parts = getSubject(subject)?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;
  return parts.some((part) => part.id === value) ? value : null;
}

function validScore(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function validDuration(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function scoreForExam(exam) {
  if (exam?.status !== 'graded') return null;
  const primary = validScore(exam.primaryScore);
  if (primary !== null) return primary;
  const automatic = validScore(exam.autoScore);
  const manual = validScore(exam.manualScore);
  return automatic !== null && manual !== null ? automatic + manual : null;
}

function maximumForExam(exam, subject, part) {
  const stored = validScore(exam?.maxScore);
  if (stored !== null && stored > 0) return stored;
  const descriptor = getSubject(subject);
  if (descriptor && typeof descriptor.defaultMaxScore === 'function') {
    const value = descriptor.defaultMaxScore(part);
    if (Number.isFinite(value) && value > 0) return value;
  }
  if (subject === 'math') return 18;
  if (part === 'part1') return 12;
  if (part === 'part2') return 24;
  return 36;
}

function gradeForExam(exam) {
  if (exam?.status !== 'graded' || !GRADE_VALUES.has(exam?.grade)) return null;
  return exam.grade;
}

function filterForExam(subject, part) {
  if (part) return `${subject}-${part}`;
  if (Array.isArray(getSubject(subject)?.parts) && getSubject(subject).parts.length > 0) {
    return `${subject}-combined`;
  }
  return subject;
}

function examLabel(subject, part) {
  const descriptor = getSubject(subject);
  const label = getSubjectLabel(subject);
  if (part) {
    const partInfo = descriptor?.parts?.find((item) => item.id === part);
    return `${label} · ${partInfo?.label ?? part}`;
  }
  if (Array.isArray(descriptor?.parts) && descriptor.parts.length > 0) {
    return `${label} · Сводный`;
  }
  return label;
}

function taskIdFromDescriptor(task) {
  return task?.taskId ?? task?.task?.id ?? task?.id ?? null;
}

/**
 * Преобразует запись истории в единый формат для сводок, графиков и таблицы.
 */
export function normalizeAnalyticsAttempt(exam) {
  if (!isObject(exam)) return null;
  const subject = inferSubject(exam);
  const part = validPart(exam.part, subject);
  const score = scoreForExam(exam);
  const maxScore = maximumForExam(exam, subject, part);
  const id = String(exam.id ?? `exam_${examTimestamp(exam)}`);
  return {
    id,
    examId: id,
    sourceExamIds: [id],
    date: examDate(exam),
    timestamp: examTimestamp(exam),
    subject,
    part,
    filter: filterForExam(subject, part),
    label: examLabel(subject, part),
    score,
    maxScore,
    grade: gradeForExam(exam),
    durationSec: validDuration(exam.durationSec),
    status: exam.status === 'pending_review' ? 'pending_review' : 'graded',
    tasks: Array.isArray(exam.tasks) ? exam.tasks : [],
    perTask: isObject(exam.perTask) ? { ...exam.perTask } : {},
    reviews: isObject(exam.reviews) ? { ...exam.reviews } : {},
    sourceExam: exam,
  };
}

function combinedConfig(config) {
  if (config) return config;
  try {
    return getRussianConfig();
  } catch (error) {
    return DEFAULT_COMBINED_CONFIG;
  }
}

function makeCombinedAttempt(part1, part2, config) {
  const combined = calculateCombinedRussianScore(part1, part2, config);
  if (!combined) return null;
  const later = examTimestamp(part1) >= examTimestamp(part2) ? part1 : part2;
  const tasks = [
    ...(Array.isArray(part1.tasks) ? part1.tasks : []),
    ...(Array.isArray(part2.tasks) ? part2.tasks : []),
  ];
  return {
    id: `combined:${part1.id ?? examTimestamp(part1)}:${part2.id ?? examTimestamp(part2)}`,
    examId: null,
    sourceExamIds: [
      String(part1.id ?? `part1_${examTimestamp(part1)}`),
      String(part2.id ?? `part2_${examTimestamp(part2)}`),
    ],
    date: examDate(later),
    timestamp: Math.max(examTimestamp(part1), examTimestamp(part2)),
    subject: 'russian',
    part: 'combined',
    filter: 'russian-combined',
    label: 'Русский язык · Сводный',
    score: combined.combinedScore,
    maxScore: combined.maxScore,
    grade: combined.combinedGrade,
    durationSec: validDuration(part1.durationSec) + validDuration(part2.durationSec),
    status: 'graded',
    tasks,
    perTask: {
      ...(isObject(part1.perTask) ? part1.perTask : {}),
      ...(isObject(part2.perTask) ? part2.perTask : {}),
    },
    reviews: {
      ...(isObject(part1.reviews) ? part1.reviews : {}),
      ...(isObject(part2.reviews) ? part2.reviews : {}),
    },
    part1,
    part2,
    sourceExam: null,
  };
}

/**
 * Собирает сводные пары Части 1 и Части 2 в хронологическом порядке.
 * Каждая проверенная работа используется в одной паре не более одного раза.
 */
export function buildCombinedAttempts(historyOrState, config = null) {
  const history = Array.isArray(historyOrState)
    ? historyOrState
    : (Array.isArray(historyOrState?.examHistory) ? historyOrState.examHistory : []);
  const effectiveConfig = combinedConfig(config);
  const parts = history
    .filter((exam) => isObject(exam) && inferSubject(exam) === 'russian'
      && validPart(exam.part) && exam.status === 'graded' && scoreForExam(exam) !== null)
    .sort((first, second) => examTimestamp(first) - examTimestamp(second)
      || String(first.id ?? '').localeCompare(String(second.id ?? '')));
  const waitingPart1 = [];
  const waitingPart2 = [];
  const result = [];
  for (const exam of parts) {
    if (exam.part === 'part1') waitingPart1.push(exam);
    else waitingPart2.push(exam);
    while (waitingPart1.length > 0 && waitingPart2.length > 0) {
      const part1 = waitingPart1.shift();
      const part2 = waitingPart2.shift();
      const attempt = makeCombinedAttempt(part1, part2, effectiveConfig);
      if (attempt) result.push(attempt);
    }
  }
  return result.sort((first, second) => first.timestamp - second.timestamp
    || first.id.localeCompare(second.id));
}

export function normalizeAnalyticsFilter(value) {
  const allowed = new Set(getAnalyticsFilters().map((filter) => filter.id));
  return allowed.has(value) ? value : 'all';
}

/**
 * Формирует список попыток с учётом выбранного фильтра.
 * В фильтре «Все» возвращаются только отдельные работы, без дублирования сводных пар.
 */
export function buildAnalyticsAttempts(stateOrHistory, filter = 'all', config = null) {
  const history = Array.isArray(stateOrHistory)
    ? stateOrHistory
    : (Array.isArray(stateOrHistory?.examHistory) ? stateOrHistory.examHistory : []);
  const normalizedFilter = normalizeAnalyticsFilter(filter);
  const regular = history.map(normalizeAnalyticsAttempt).filter(Boolean);
  let attempts;
  if (normalizedFilter === 'russian-combined') attempts = buildCombinedAttempts(history, config);
  else if (normalizedFilter === 'all') attempts = regular;
  else attempts = regular.filter((attempt) => attempt.filter === normalizedFilter);
  return attempts.sort((first, second) => second.timestamp - first.timestamp
    || first.id.localeCompare(second.id));
}

/**
 * Данные для двух независимых графиков: баллы и оценки не используют общую ось.
 */
export function getAnalyticsChartData(attempts) {
  const sorted = [...(Array.isArray(attempts) ? attempts : [])]
    .filter((attempt) => attempt?.status === 'graded')
    .sort((first, second) => first.timestamp - second.timestamp || first.id.localeCompare(second.id));
  return {
    scores: sorted.filter((attempt) => validScore(attempt.score) !== null && validScore(attempt.maxScore) > 0),
    grades: sorted.filter((attempt) => GRADE_VALUES.has(attempt.grade)),
  };
}

function taskDescriptors(attempt) {
  if (Array.isArray(attempt?.tasks) && attempt.tasks.length > 0) return attempt.tasks;
  return Object.keys(isObject(attempt?.perTask) ? attempt.perTask : {}).map((taskId) => ({ taskId }));
}

function problemTaskFromAttempts(attempts) {
  const counts = new Map();
  for (const attempt of attempts) {
    if (attempt?.part === 'combined' || attempt?.status !== 'graded') continue;
    const perTask = isObject(attempt.perTask) ? attempt.perTask : {};
    for (const descriptor of taskDescriptors(attempt)) {
      const taskId = taskIdFromDescriptor(descriptor);
      if (!taskId || !Number.isFinite(perTask[taskId])) continue;
      const maxPoints = descriptor?.maxPoints ?? descriptor?.task?.maxPoints
        ?? getTaskMeta(taskId)?.maxPoints;
      if (!Number.isInteger(maxPoints) || maxPoints <= 0 || perTask[taskId] >= maxPoints) continue;
      const current = counts.get(taskId) ?? { taskId, count: 0, number: 0, title: '' };
      current.count += 1;
      current.number = descriptor?.number ?? descriptor?.task?.taskNumber
        ?? getTaskMeta(taskId)?.taskNumber ?? Number(String(taskId).match(/(\d+)$/)?.[1] ?? 0);
      current.title = descriptor?.title ?? descriptor?.task?.title
        ?? getTaskMeta(taskId)?.title ?? `Задание №${current.number}`;
      counts.set(taskId, current);
    }
  }
  const problems = [...counts.values()].sort((first, second) => second.count - first.count
    || first.number - second.number || first.taskId.localeCompare(second.taskId));
  return problems[0] ?? null;
}

/**
 * Сводные карточки аналитики. Средний балл считается по трём последним проверенным работам.
 */
export function calculateAnalyticsSummary(attempts) {
  const rawList = Array.isArray(attempts) ? attempts : [];
  const hasRegular = rawList.some((attempt) => attempt?.part !== 'combined');
  const list = hasRegular ? rawList.filter((attempt) => attempt?.part !== 'combined') : rawList;
  const scored = list
    .filter((attempt) => attempt?.status === 'graded' && validScore(attempt.score) !== null)
    .sort((first, second) => first.timestamp - second.timestamp || first.id.localeCompare(second.id));
  const latest = scored.slice(-3);
  const averageScore = latest.length > 0
    ? latest.reduce((sum, attempt) => sum + attempt.score, 0) / latest.length
    : null;
  const averagePercent = latest.length > 0 && latest.every((attempt) => attempt.maxScore > 0)
    ? latest.reduce((sum, attempt) => sum + (attempt.score / attempt.maxScore) * 100, 0) / latest.length
    : null;
  const hasMixedScales = new Set(latest.map((attempt) => attempt.maxScore)).size > 1;
  const timed = list.filter((attempt) => validDuration(attempt.durationSec) > 0);
  const averageDurationSec = timed.length > 0
    ? timed.reduce((sum, attempt) => sum + validDuration(attempt.durationSec), 0) / timed.length
    : null;
  return {
    attemptCount: list.length,
    scoredCount: scored.length,
    averageScore,
    averagePercent,
    hasMixedScales,
    averageDurationSec,
    problemTask: problemTaskFromAttempts(list),
  };
}

export function getAttemptReportLinks(attempt, options = {}) {
  if (!attempt) return [];
  const suffix = options?.fromParent ? '?from=parent' : '';
  if (attempt.part === 'combined') {
    return [
      { exam: attempt.part1, label: 'Отчёт Части 1' },
      { exam: attempt.part2, label: 'Отчёт Части 2' },
    ].filter((item) => item.exam?.id).map((item) => ({
      label: item.label,
      href: `#/report/${encodeURIComponent(item.exam.id)}${suffix}`,
    }));
  }
  return attempt.examId
    ? [{ label: 'Открыть отчёт', href: `#/report/${encodeURIComponent(attempt.examId)}${suffix}` }]
    : [];
}

function formatDate(value, withTime = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата неизвестна';
  return new Intl.DateTimeFormat('ru-RU', withTime
    ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date);
}

function formatDecimal(value, digits = 1) {
  if (!Number.isFinite(value)) return 'Нет данных';
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits }).format(value);
}

function pluralize(count, one, few, many) {
  const value = Math.abs(count) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function attemptsLabel(count) {
  return `${count} ${pluralize(count, 'попытка', 'попытки', 'попыток')}`;
}

function worksLabel(count) {
  return `${count} ${pluralize(count, 'работа', 'работы', 'работ')}`;
}

function checkedWorksLabel(count) {
  return `${count} ${pluralize(count, 'проверенная работа', 'проверенные работы', 'проверенных работ')}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Не указано';
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return minutes > 0 ? `${minutes} мин ${rest} сек` : `${rest} сек`;
}

function makeButton(document, className, text, action, extra = {}) {
  const button = createElement(document, 'button', className, text);
  button.type = 'button';
  button.dataset.action = action;
  Object.assign(button.dataset, extra);
  return button;
}

function svgElement(document, tag, attributes = {}, text = '') {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== null && value !== undefined) element.setAttribute(key, String(value));
  }
  if (text !== '') element.textContent = text;
  return element;
}

function niceMaximum(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  if (value <= 10) return Math.ceil(value);
  const magnitude = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / magnitude) * magnitude;
}

function chartValue(attempt, kind) {
  return kind === 'score' ? attempt.score : attempt.grade;
}

function chartLabel(attempt, kind) {
  const value = chartValue(attempt, kind);
  return kind === 'score'
    ? `${formatDecimal(value, 0)} из ${formatDecimal(attempt.maxScore, 0)} баллов`
    : `Оценка ${value}`;
}

/**
 * Создаёт один линейный график с одной осью, подписями и доступными точками.
 */
function createLineChart(document, attempts, kind, title) {
  const wrapper = createElement(document, 'div', 'analytics-chart');
  const heading = createElement(document, 'h3', 'analytics-chart__title', title);
  const tooltip = createElement(document, 'div', 'analytics-chart__tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'status');
  wrapper.append(heading, tooltip);
  if (attempts.length === 0) {
    wrapper.append(createElement(document, 'p', 'analytics-chart__empty', 'Для этого фильтра пока нет проверенных работ.'));
    return wrapper;
  }
  const width = 920;
  const height = 280;
  const margin = { left: 68, right: 34, top: 26, bottom: 62 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const minimum = kind === 'grade' ? 2 : 0;
  const maximum = kind === 'grade' ? 5 : niceMaximum(Math.max(...attempts.map((attempt) => attempt.maxScore)));
  const xFor = (index) => margin.left + (attempts.length === 1
    ? plotWidth / 2
    : (index / (attempts.length - 1)) * plotWidth);
  const yFor = (value) => margin.top + ((maximum - value) / (maximum - minimum)) * plotHeight;
  const svg = svgElement(document, 'svg', {
    class: 'analytics-chart__svg',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${title}. ${checkedWorksLabel(attempts.length)}.`,
    'data-analytics-chart': kind,
  });
  svg.append(svgElement(document, 'title', {}, title));
  const ticks = kind === 'grade' ? [2, 3, 4, 5] : [minimum, (minimum + maximum) / 2, maximum];
  for (const tick of ticks) {
    const y = yFor(tick);
    svg.append(svgElement(document, 'line', {
      x1: margin.left, x2: width - margin.right, y1: y, y2: y,
      class: 'analytics-chart__grid',
    }));
    svg.append(svgElement(document, 'text', {
      x: margin.left - 12, y: y + 5, 'text-anchor': 'end', class: 'analytics-chart__axis-label',
    }, kind === 'grade' ? String(tick) : formatDecimal(tick, 0)));
  }
  svg.append(svgElement(document, 'line', {
    x1: margin.left, x2: margin.left, y1: margin.top, y2: height - margin.bottom,
    class: 'analytics-chart__axis',
  }));
  svg.append(svgElement(document, 'line', {
    x1: margin.left, x2: width - margin.right, y1: height - margin.bottom, y2: height - margin.bottom,
    class: 'analytics-chart__axis',
  }));
  const labelStep = Math.max(1, Math.ceil(attempts.length / 6));
  attempts.forEach((attempt, index) => {
    if (index % labelStep !== 0 && index !== attempts.length - 1) return;
    const x = xFor(index);
    const anchor = index === 0 ? 'start' : (index === attempts.length - 1 ? 'end' : 'middle');
    svg.append(svgElement(document, 'text', {
      x, y: height - 30, 'text-anchor': anchor, class: 'analytics-chart__axis-label',
    }, formatDate(attempt.date)));
  });
  const points = attempts.map((attempt, index) => ({
    x: xFor(index),
    y: yFor(chartValue(attempt, kind)),
  }));
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');
  svg.append(svgElement(document, 'path', { d: path, class: 'analytics-chart__line' }));
  const crosshair = svgElement(document, 'line', {
    x1: 0, x2: 0, y1: margin.top, y2: height - margin.bottom,
    class: 'analytics-chart__crosshair', visibility: 'hidden',
  });
  svg.append(crosshair);
  const chartPoints = [];
  points.forEach((point, index) => {
    const attempt = attempts[index];
    const description = `${formatDate(attempt.date, true)}: ${chartLabel(attempt, kind)}`;
    const marker = svgElement(document, 'circle', {
      cx: point.x, cy: point.y, r: 5, class: 'analytics-chart__marker',
    });
    marker.append(svgElement(document, 'title', {}, description));
    svg.append(marker);
    const hit = svgElement(document, 'circle', {
      cx: point.x, cy: point.y, r: 14, class: 'analytics-chart__hit',
      'data-point-index': index, 'data-x': point.x, tabindex: 0,
      role: 'img', 'aria-label': description,
    });
    hit.append(svgElement(document, 'title', {}, description));
    svg.append(hit);
    chartPoints.push({ ...point, attempt, description });
  });
  const last = points[points.length - 1];
  const lastAttempt = attempts[attempts.length - 1];
  svg.append(svgElement(document, 'text', {
    x: Math.min(last.x, width - margin.right - 4),
    y: Math.max(margin.top + 14, last.y - 14),
    'text-anchor': 'end', class: 'analytics-chart__endpoint-label',
  }, kind === 'grade' ? String(lastAttempt.grade) : formatDecimal(lastAttempt.score, 0)));
  svg.__analyticsPoints = chartPoints;
  svg.__analyticsTooltip = tooltip;
  svg.__analyticsCrosshair = crosshair;
  wrapper.append(svg);
  return wrapper;
}

function appendTaskDetails(document, cell, attempt) {
  const descriptors = taskDescriptors(attempt);
  if (descriptors.length === 0) return;
  const details = document.createElement('details');
  details.className = 'analytics__task-details';
  const summary = createElement(document, 'summary', '', 'Показать задания');
  const list = createElement(document, 'ul', 'analytics__task-list');
  for (const descriptor of descriptors) {
    const taskId = taskIdFromDescriptor(descriptor);
    if (!taskId) continue;
    const score = attempt.perTask?.[taskId];
    const review = attempt.reviews?.[taskId];
    const comment = review?.comment ?? review?.reviewResult?.comment ?? '';
    const errorCount = Array.isArray(review?.errors) ? review.errors.length : 0;
    const meta = getTaskMeta(taskId);
    const number = descriptor?.number ?? descriptor?.task?.taskNumber ?? meta?.taskNumber ?? taskId;
    const title = descriptor?.title ?? descriptor?.task?.title ?? meta?.title ?? taskId;
    const scoreText = Number.isFinite(score) ? `${score} из ${descriptor?.maxPoints ?? descriptor?.task?.maxPoints ?? meta?.maxPoints ?? '—'}` : 'Ожидает проверки';
    const extraParts = [];
    if (errorCount > 0) extraParts.push(`Отметок ошибок: ${errorCount}.`);
    if (comment) extraParts.push(comment);
    const extra = extraParts.length > 0 ? ` ${extraParts.join(' ')}` : '';
    list.append(createElement(document, 'li', '', `№${number}. ${title}: ${scoreText}.${extra}`));
  }
  details.append(summary, list);
  cell.append(details);
}

/**
 * Вкладка аналитики: фильтры, сводки, независимые SVG-графики и все попытки.
 */
export class Analytics {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для аналитики нужен DOM-документ.');
    this.options = options ?? {};
    this.context = this.options.context ?? null;
    this.filter = normalizeAnalyticsFilter(this.options.filter ?? this.context?.params?.filter ?? 'all');
    this.root = this.document.createElement('div');
    this.root.className = 'analytics';
    this.container.replaceChildren(this.root);
    this.handleClick = (event) => this.onClick(event);
    this.handlePointerMove = (event) => this.onChartPointerMove(event);
    this.handlePointerOut = (event) => this.onChartPointerOut(event);
    this.handleFocusIn = (event) => this.onChartFocus(event);
    this.handleFocusOut = (event) => this.onChartFocusOut(event);
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('pointermove', this.handlePointerMove);
    this.root.addEventListener('pointerout', this.handlePointerOut);
    this.root.addEventListener('focusin', this.handleFocusIn);
    this.root.addEventListener('focusout', this.handleFocusOut);
    this.render();
  }

  getState() {
    if (typeof this.options.getState === 'function') return this.options.getState();
    if (this.context && 'state' in this.context) return this.context.state;
    return this.options.state ?? this.context?.state ?? null;
  }

  getConfig() {
    if (typeof this.options.getConfig === 'function') return this.options.getConfig();
    return this.context?.russianConfig ?? null;
  }

  render() {
    this.root.replaceChildren();
    const state = this.getState();
    const attempts = buildAnalyticsAttempts(state, this.filter, this.getConfig());
    const summary = calculateAnalyticsSummary(attempts);
    const panel = createElement(this.document, 'section', 'panel analytics__panel');
    const header = createElement(this.document, 'div', 'panel-header');
    const headerActions = createElement(this.document, 'div', 'panel-header__actions');
    const printButton = makeButton(
      this.document,
      'secondary-button button--compact',
      'Печать / PDF',
      'analytics-print',
    );
    headerActions.append(
      createElement(this.document, 'span', 'count-badge', attemptsLabel(attempts.length)),
      printButton,
    );
    header.append(
      createElement(this.document, 'h2', '', 'История пробных ВПР и аналитика'),
      headerActions,
    );
    panel.append(header);
    const filters = createElement(this.document, 'div', 'analytics__filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Фильтр попыток');
    for (const definition of getAnalyticsFilters()) {
      const button = makeButton(
        this.document,
        `secondary-button button--compact analytics__filter${definition.id === this.filter ? ' analytics__filter--active' : ''}`,
        definition.label,
        'analytics-filter',
        { filter: definition.id },
      );
      button.setAttribute('aria-pressed', definition.id === this.filter ? 'true' : 'false');
      filters.append(button);
    }
    panel.append(filters);
    this.renderSummary(panel, summary);
    this.renderCharts(panel, attempts);
    this.renderTable(panel, attempts);
    this.root.append(panel);
  }

  renderSummary(panel, summary) {
    const cards = createElement(this.document, 'div', 'analytics__cards');
    const usePercent = this.filter === 'all' || summary.hasMixedScales;
    const averageLabel = usePercent
      ? 'Средний результат за последние 3'
      : 'Средний балл за последние 3';
    const averageValue = usePercent
      ? (summary.averagePercent === null ? 'Нет данных' : `${formatDecimal(summary.averagePercent, 0)}%`)
      : (summary.averageScore === null ? 'Нет данных' : `${formatDecimal(summary.averageScore)} б.`);
    const averageDetail = summary.averagePercent === null
      ? 'Нужны проверенные работы'
      : (usePercent
        ? 'Средний процент от максимума по разным шкалам'
        : `${formatDecimal(summary.averagePercent, 0)}% от максимума за последние 3 работы`);
    const problem = summary.problemTask;
    const cardsData = [
      ['Среднее время решения', summary.averageDurationSec === null ? 'Нет данных' : formatDuration(summary.averageDurationSec), 'По работам с сохранённым временем'],
      [averageLabel, averageValue, averageDetail],
      ['Чаще всего проблемный номер', problem ? `№${problem.number}` : 'Проблем не найдено', problem ? `${problem.title} · ${worksLabel(problem.count)}` : 'Ошибок в проверенных работах нет'],
    ];
    for (const [label, value, detail] of cardsData) {
      const card = createElement(this.document, 'article', 'analytics__card');
      card.append(
        createElement(this.document, 'span', 'analytics__card-label', label),
        createElement(this.document, 'strong', 'analytics__card-value', value),
        createElement(this.document, 'small', 'analytics__card-detail', detail),
      );
      cards.append(card);
    }
    panel.append(cards);
  }

  renderCharts(panel, attempts) {
    const chartData = getAnalyticsChartData(attempts);
    const charts = createElement(this.document, 'div', 'analytics__charts');
    const groups = new Map();
    const filterDefinitions = getAnalyticsFilters();
    for (const attempt of chartData.scores) {
      if (!groups.has(attempt.filter)) groups.set(attempt.filter, []);
      groups.get(attempt.filter).push(attempt);
    }
    for (const [filter, group] of groups) {
      const definition = filterDefinitions.find((item) => item.id === filter);
      charts.append(createLineChart(
        this.document,
        group,
        'score',
        `${definition?.label ?? 'Попытки'} · первичные баллы`,
      ));
    }
    charts.append(createLineChart(this.document, chartData.grades, 'grade', 'Школьные оценки по датам'));
    panel.append(charts);
  }

  renderTable(panel, attempts) {
    const section = createElement(this.document, 'section', 'analytics__table-section');
    section.append(createElement(this.document, 'h3', '', 'Все попытки'));
    const scroll = createElement(this.document, 'div', 'table-scroll analytics__table-scroll');
    const table = createElement(this.document, 'table', 'report-table analytics__table');
    const thead = this.document.createElement('thead');
    const headerRow = this.document.createElement('tr');
    for (const label of ['Дата', 'Предмет', 'Статус', 'Баллы', 'Оценка', 'Время', 'Задания и отчёт']) {
      const th = createElement(this.document, 'th', '', label);
      th.scope = 'col';
      headerRow.append(th);
    }
    thead.append(headerRow);
    table.append(thead);
    const tbody = this.document.createElement('tbody');
    if (attempts.length === 0) {
      const row = this.document.createElement('tr');
      const cell = createElement(this.document, 'td', 'analytics__empty-row', 'Для выбранного фильтра пока нет попыток.');
      cell.colSpan = 7;
      row.append(cell);
      tbody.append(row);
    } else {
      for (const attempt of attempts) {
        const row = this.document.createElement('tr');
        row.dataset.examId = attempt.id;
        row.append(
          createElement(this.document, 'td', '', formatDate(attempt.date, true)),
          createElement(this.document, 'td', '', attempt.label),
          createElement(this.document, 'td', '', attempt.status === 'pending_review' ? 'Ожидает проверки' : 'Проверена'),
          createElement(this.document, 'td', '', attempt.score === null ? '—' : `${formatDecimal(attempt.score, 0)} / ${formatDecimal(attempt.maxScore, 0)}`),
          createElement(this.document, 'td', '', attempt.grade === null ? '—' : String(attempt.grade)),
          createElement(this.document, 'td', '', formatDuration(attempt.durationSec)),
        );
        const actions = createElement(this.document, 'td', 'analytics__report-actions');
        for (const linkData of getAttemptReportLinks(attempt, { fromParent: true })) {
          const link = createElement(this.document, 'a', 'secondary-button button--compact', linkData.label);
          link.href = linkData.href;
          actions.append(link);
        }
        appendTaskDetails(this.document, actions, attempt);
        row.append(actions);
        tbody.append(row);
      }
    }
    table.append(tbody);
    scroll.append(table);
    section.append(scroll);
    panel.append(section);
  }

  onClick(event) {
    const printButton = event.target.closest?.('button[data-action="analytics-print"]');
    if (printButton && this.root.contains(printButton)) {
      printWithExpandedDetails(this.root);
      return;
    }
    const button = event.target.closest?.('button[data-action="analytics-filter"]');
    if (!button || !this.root.contains(button)) return;
    this.filter = normalizeAnalyticsFilter(button.dataset.filter);
    this.render();
  }

  showChartTooltip(svg, index) {
    const points = svg?.__analyticsPoints;
    const tooltip = svg?.__analyticsTooltip;
    const point = points?.[index];
    if (!point || !tooltip) return;
    tooltip.replaceChildren();
    const value = createElement(this.document, 'strong', '', chartLabel(point.attempt, svg.dataset.analyticsChart));
    const date = createElement(this.document, 'span', '', formatDate(point.attempt.date, true));
    tooltip.append(value, date);
    tooltip.hidden = false;
    const wrapper = svg.parentElement;
    const wrapperRect = wrapper?.getBoundingClientRect();
    const hit = svg.querySelector(`[data-point-index="${index}"]`);
    const pointRect = hit?.getBoundingClientRect();
    if (wrapperRect && pointRect) {
      tooltip.style.left = `${Math.max(8, pointRect.left - wrapperRect.left)}px`;
      tooltip.style.top = `${Math.max(8, pointRect.top - wrapperRect.top - 76)}px`;
    }
    const crosshair = svg.__analyticsCrosshair;
    if (crosshair) {
      crosshair.setAttribute('x1', String(point.x));
      crosshair.setAttribute('x2', String(point.x));
      crosshair.setAttribute('visibility', 'visible');
    }
  }

  hideChartTooltip(svg) {
    if (!svg) return;
    if (svg.__analyticsTooltip) svg.__analyticsTooltip.hidden = true;
    if (svg.__analyticsCrosshair) svg.__analyticsCrosshair.setAttribute('visibility', 'hidden');
  }

  chartFromEvent(event) {
    const target = event.target;
    const svg = target?.closest?.('svg[data-analytics-chart]')
      ?? (target?.namespaceURI === SVG_NS && target?.tagName?.toLowerCase() === 'svg' ? target : null);
    return svg && this.root.contains(svg) ? svg : null;
  }

  onChartPointerMove(event) {
    const svg = this.chartFromEvent(event);
    if (!svg) return;
    const points = svg.__analyticsPoints ?? [];
    if (points.length === 0) return;
    const hit = event.target.closest?.('[data-point-index]');
    let index = hit ? Number(hit.dataset.pointIndex) : null;
    if (index === null || !Number.isInteger(index)) {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const x = ((event.clientX - rect.left) / rect.width) * 920;
      index = points.reduce((best, point, pointIndex) => (
        Math.abs(point.x - x) < Math.abs(points[best].x - x) ? pointIndex : best
      ), 0);
    }
    this.showChartTooltip(svg, index);
  }

  onChartPointerOut(event) {
    const svg = this.chartFromEvent(event);
    if (svg && !svg.contains(event.relatedTarget)) this.hideChartTooltip(svg);
  }

  onChartFocus(event) {
    const hit = event.target.closest?.('[data-point-index]');
    const svg = this.chartFromEvent(event);
    if (hit && svg) this.showChartTooltip(svg, Number(hit.dataset.pointIndex));
  }

  onChartFocusOut(event) {
    const svg = this.chartFromEvent(event);
    if (svg && !svg.contains(event.relatedTarget)) this.hideChartTooltip(svg);
  }

  destroy() {
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('pointermove', this.handlePointerMove);
    this.root.removeEventListener('pointerout', this.handlePointerOut);
    this.root.removeEventListener('focusin', this.handleFocusIn);
    this.root.removeEventListener('focusout', this.handleFocusOut);
    this.root.remove();
  }
}

export function createAnalytics(container, options = {}) {
  return new Analytics(container, options);
}

export function renderAnalytics(container, context, options = {}) {
  return createAnalytics(container, { ...options, context });
}

export default createAnalytics;

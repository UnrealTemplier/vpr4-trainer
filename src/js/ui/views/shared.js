import { getGenerator } from '../../generators/math/index.js';

export function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для экрана.');
  }
  return container;
}

export function createElement(document, tag, className = '', text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== '') element.textContent = text;
  return element;
}

export function taskNumberFromId(taskId) {
  const match = String(taskId ?? '').match(/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

export function getTaskMeta(taskNumber) {
  const generator = getGenerator(taskNumber);
  return generator?.meta ?? null;
}

export function makeTaskLink(taskNumber, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.toString();
  return `#/train/${taskNumber}${suffix ? `?${suffix}` : ''}`;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

export function formatAnswer(value) {
  if (value === null || value === undefined || value === '') return 'Ответ не заполнен';
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) return value.map(formatAnswer).join('; ');
  if (typeof value !== 'object') return String(value);
  if (Number.isInteger(value.hours) && Number.isInteger(value.minutes)) {
    return `${pad(value.hours)}:${pad(value.minutes)}`;
  }
  if (['segment', 'cut', 'line'].includes(value.kind)) {
    return `Отрезок от (${value.x1}, ${value.y1}) до (${value.x2}, ${value.y2})`;
  }
  if (['rectangle', 'rect'].includes(value.kind)) {
    return `Прямоугольник ${value.width} × ${value.height} см, левый верхний узел (${value.x}, ${value.y})`;
  }
  const labels = {
    answer: 'Ответ',
    calculation: 'Вычисление',
    construction: 'Построение',
    first: 'Первый ответ',
    second: 'Второй ответ',
    hours: 'Часы',
    minutes: 'Минуты',
    steps: 'Промежуточные шаги',
  };
  return Object.entries(value)
    .map(([key, item]) => `${labels[key] ?? key}: ${formatAnswer(item)}`)
    .join('; ');
}

export function hasNumberedSteps(steps) {
  return Array.isArray(steps) && steps.some((step) => /^\s*\d+(?:\.\d+)?[.)]\s/.test(String(step ?? '')));
}

export function showMessage(container, message, type = 'info') {
  const element = createElement(container.ownerDocument, 'div', `message message--${type}`, message);
  element.setAttribute('role', type === 'error' ? 'alert' : 'status');
  container.append(element);
  return element;
}

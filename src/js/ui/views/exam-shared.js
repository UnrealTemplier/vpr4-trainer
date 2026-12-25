import {
  formatExamTime,
  getExamRemainingSeconds,
} from '../../engine/exam-session.js';
import { getSubject } from '../../engine/subject-registry.js';
import { createStateSnapshot, restoreStateSnapshot } from '../../state/storage.js';
import { isEmptyAnswer } from '../widgets/input-renderer.js';
import { createElement } from './shared.js';

const configPromises = new Map();
let confirmationCounter = 0;

export function loadExamConfig(subject = 'math') {
  const descriptor = getSubject(subject);
  if (!descriptor) {
    return Promise.reject(new Error(`Предмет ${subject} не поддерживается.`));
  }
  if (!descriptor.configPath) {
    return Promise.reject(new Error(`Для предмета ${subject} не указан путь к конфигурации.`));
  }
  if (configPromises.has(subject)) return configPromises.get(subject);
  const promise = (async () => {
    if (typeof globalThis.fetch !== 'function') {
      throw new Error('Браузер не может прочитать конфигурацию экзамена.');
    }
    const url = new URL(`../../../${descriptor.configPath}`, import.meta.url);
    const response = await globalThis.fetch(url);
    if (!response.ok) {
      throw new Error(`Не удалось прочитать конфигурацию экзамена: HTTP ${response.status}.`);
    }
    return response.json();
  })().catch((error) => {
    configPromises.delete(subject);
    throw error;
  });
  configPromises.set(subject, promise);
  return promise;
}

export function randomExamSeed() {
  if (globalThis.crypto?.getRandomValues) {
    const values = new Uint32Array(1);
    globalThis.crypto.getRandomValues(values);
    return (values[0] % 2147483646) + 1;
  }
  return (Date.now() % 2147483646) + 1;
}

export function isExamTaskFlagged(task, flagged = []) {
  return (Array.isArray(flagged) ? flagged : []).some((item) => (
    item === task.taskId
    || item === task.number
    || String(item) === String(task.number)
  ));
}

export function isExamTaskAnswered(task, answers = {}) {
  return !isEmptyAnswer(answers?.[task.taskId]);
}

export function getExamTaskStatus(task, answers = {}, flagged = []) {
  if (isExamTaskFlagged(task, flagged)) return 'flagged';
  return isExamTaskAnswered(task, answers) ? 'answered' : 'not-started';
}

export function uniqueExamId(variant, history) {
  const ids = new Set((Array.isArray(history) ? history : []).map((item) => item.id));
  if (!ids.has(variant.id)) return variant.id;
  let suffix = Date.now();
  let id = `${variant.id}_${suffix}`;
  while (ids.has(id)) {
    suffix += 1;
    id = `${variant.id}_${suffix}`;
  }
  return id;
}

export function countSessionProgress(session) {
  const tasks = session?.tasks ?? [];
  let answered = 0;
  let flagged = 0;
  for (const task of tasks) {
    if (isExamTaskAnswered(task, session?.answers)) answered += 1;
    if (isExamTaskFlagged(task, session?.flagged)) flagged += 1;
  }
  return { total: tasks.length, answered, flagged };
}

export function toggleExamTaskFlag(session, task) {
  if (!session || !task) return false;
  const taskId = task.taskId;
  const flagged = new Set((session.flagged ?? []).map(String));
  const wasFlagged = flagged.has(String(taskId)) || flagged.has(String(task.number));
  for (const value of [...flagged]) {
    if (value === String(taskId) || value === String(task.number)) flagged.delete(value);
  }
  if (!wasFlagged) flagged.add(String(taskId));
  session.flagged = [...flagged];
  return !wasFlagged;
}

export function createExamTimer({
  getSession,
  isDisposed = () => false,
  isFinishing = () => false,
  timerElement,
  warningElement,
  onExpire,
}) {
  let timerId = null;

  function update() {
    const session = typeof getSession === 'function' ? getSession() : null;
    if (isDisposed() || isFinishing() || !session || !timerElement) return;
    const remaining = getExamRemainingSeconds(session);
    timerElement.textContent = formatExamTime(remaining);
    timerElement.classList.toggle('exam-timer--warning', remaining <= 300);
    timerElement.setAttribute('aria-label', `Осталось ${formatExamTime(remaining)}`);
    if (warningElement) warningElement.hidden = remaining > 300;
    if (remaining === 0) onExpire?.();
  }

  function start() {
    if (timerId === null) timerId = setInterval(update, 1000);
    update();
  }

  function stop() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  return { start, stop, update };
}

export function renderExamError(root, error) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel exam-error');
  panel.append(
    createElement(document, 'h1', '', 'Не удалось открыть экзамен'),
    createElement(document, 'p', '', error?.message ?? 'Попробуй вернуться на главную и начать заново.'),
  );
  const homeLink = createElement(document, 'a', 'primary-button', 'На главную');
  homeLink.href = '#/home';
  panel.append(homeLink);
  root.append(panel);
  return panel;
}

export function renderExamHeader(document, { title }) {
  const header = createElement(document, 'section', 'panel exam-header');
  const heading = createElement(document, 'div', 'exam-header__heading');
  const info = createElement(document, 'div', 'exam-header__info');
  info.append(createElement(document, 'h1', '', title));
  const progressElement = createElement(document, 'p', 'exam-header__progress', '');
  info.append(progressElement);

  const timerBox = createElement(document, 'div', 'exam-timer-box');
  timerBox.append(createElement(document, 'span', 'exam-timer-box__label', 'Осталось времени'));
  const timerElement = createElement(document, 'div', 'exam-timer', '45:00');
  timerElement.setAttribute('role', 'timer');
  timerElement.setAttribute('aria-live', 'off');
  timerBox.append(timerElement);
  heading.append(info, timerBox);

  const warningElement = createElement(
    document,
    'p',
    'exam-timer__warning',
    'Осталось меньше 5 минут. Проверь незаполненные задания и постарайся закончить работу.',
  );
  warningElement.hidden = true;
  header.append(heading, warningElement);
  return { header, progressElement, timerElement, warningElement };
}

export function renderExamNavigation(document, { tasks = [], ariaLabel = 'Задания пробного ВПР' }) {
  const navPanel = createElement(document, 'section', 'panel exam-navigation-panel');
  const legend = createElement(document, 'div', 'exam-legend');
  for (const [cls, text] of [
    ['exam-legend__swatch--empty', 'Не начато'],
    ['exam-legend__swatch--answered', 'Отвечено'],
    ['exam-legend__swatch--flagged', 'Отмечено флагом'],
    ['exam-legend__swatch--current', 'Текущее'],
  ]) {
    const item = createElement(document, 'span', 'exam-legend__item');
    item.append(
      createElement(document, 'span', `exam-legend__swatch ${cls}`),
      createElement(document, 'span', '', text),
    );
    legend.append(item);
  }
  const navigationElement = createElement(document, 'nav', 'exam-navigation');
  navigationElement.setAttribute('aria-label', ariaLabel);
  for (const task of tasks) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'exam-nav__button';
    button.dataset.examTask = String(task.number);
    button.append(
      createElement(document, 'span', 'exam-nav__number', `№${task.number}`),
      createElement(document, 'span', 'exam-nav__status', 'Не начато'),
    );
    navigationElement.append(button);
  }
  navPanel.append(legend, navigationElement);
  return { navPanel, navigationElement };
}

export function updateExamNavigation({
  session,
  progressElement,
  navigationElement,
  isTaskLocked = () => false,
}) {
  if (!session) return { total: 0, answered: 0, flagged: 0 };
  const counts = countSessionProgress(session);
  if (progressElement) {
    progressElement.textContent = `Отвечено: ${counts.answered} из ${counts.total} · Отмечено флагом: ${counts.flagged}`;
  }
  if (navigationElement) {
    for (const button of navigationElement.querySelectorAll('button[data-exam-task]')) {
      const number = Number(button.dataset.examTask);
      const task = session.tasks.find((item) => item.number === number);
      if (!task) continue;
      const locked = Boolean(isTaskLocked(task));
      const flagged = isExamTaskFlagged(task, session.flagged);
      const answered = isExamTaskAnswered(task, session.answers);
      const status = locked ? 'after-dictation' : getExamTaskStatus(task, session.answers, session.flagged);
      button.disabled = locked;
      button.dataset.status = status;
      button.classList.toggle('exam-nav__button--answered', answered && !locked);
      button.classList.toggle('exam-nav__button--flagged', flagged);
      button.setAttribute('aria-pressed', String(number === session.currentTaskNumber));
      const label = button.querySelector('.exam-nav__status');
      if (label) {
        label.textContent = locked
          ? 'После диктанта'
          : (flagged ? (answered ? 'Отв. · флаг' : 'Флаг') : (answered ? 'Отвечено' : 'Не начато'));
      }
    }
  }
  return counts;
}

export function renderExpiredExamPanel(root, { eyebrow, extraClass = '', counts }) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const className = extraClass ? `panel exam-expired ${extraClass}` : 'panel exam-expired';
  const panel = createElement(document, 'section', className);
  panel.append(
    createElement(document, 'span', 'page-header__eyebrow', eyebrow),
    createElement(document, 'h1', '', 'Время незавершённой работы уже вышло'),
    createElement(
      document,
      'p',
      'exam-intro__lead',
      `Сохранено ответов: ${counts.answered} из ${counts.total}. Выбери, сдать сохранённые ответы или отменить просроченный пробник без записи результата.`,
    ),
  );
  const actions = createElement(document, 'div', 'exam-intro__actions');
  const submitButton = document.createElement('button');
  submitButton.type = 'button';
  submitButton.className = 'primary-button';
  submitButton.dataset.examAction = 'submit-expired';
  submitButton.textContent = 'Сдать сохранённые ответы';
  const discardButton = document.createElement('button');
  discardButton.type = 'button';
  discardButton.className = 'secondary-button';
  discardButton.dataset.examAction = 'discard-expired';
  discardButton.textContent = 'Отменить просроченный пробник';
  actions.append(submitButton, discardButton);
  panel.append(actions);
  root.append(panel);
  return panel;
}

export function openSubmitConfirmation(root, {
  title = 'Подтверждение сдачи работы',
  text = '',
  confirmLabel = 'Да, сдать работу',
  cancelLabel = 'Продолжить решение',
  onConfirm,
  onCancel,
}) {
  const document = root.ownerDocument;
  const previouslyFocused = document.activeElement ?? null;
  confirmationCounter += 1;
  const titleId = `exam-confirm-title-${confirmationCounter}`;

  const element = createElement(document, 'div', 'exam-confirmation message message--warning');
  element.setAttribute('role', 'alertdialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-labelledby', titleId);

  const heading = createElement(document, 'strong', 'exam-confirmation__title', title);
  heading.id = titleId;
  element.append(heading, createElement(document, 'p', '', text));

  const actions = createElement(document, 'div', 'exam-confirmation__actions');
  const confirmButton = document.createElement('button');
  confirmButton.type = 'button';
  confirmButton.className = 'primary-button';
  confirmButton.dataset.examAction = 'confirm-submit';
  confirmButton.textContent = confirmLabel;

  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'secondary-button';
  cancelButton.dataset.examAction = 'cancel-submit';
  cancelButton.textContent = cancelLabel;

  actions.append(confirmButton, cancelButton);
  element.append(actions);
  root.append(element);

  const focusable = [confirmButton, cancelButton];
  let closed = false;

  function close({ restoreFocus = true } = {}) {
    if (closed) return;
    closed = true;
    element.removeEventListener('keydown', onKeyDown);
    document.removeEventListener?.('keydown', onKeyDown);
    element.remove();
    if (restoreFocus && typeof previouslyFocused?.focus === 'function') {
      previouslyFocused.focus();
    }
  }

  function onKeyDown(event) {
    if (closed) return;
    if (event.key === 'Escape') {
      event.preventDefault?.();
      event.stopPropagation?.();
      close({ restoreFocus: true });
      onCancel?.();
      return;
    }
    if (event.key === 'Tab') {
      const current = document.activeElement;
      const index = focusable.indexOf(current);
      if (event.shiftKey) {
        if (index <= 0) {
          event.preventDefault?.();
          focusable[focusable.length - 1].focus();
        }
      } else if (index === -1 || index === focusable.length - 1) {
        event.preventDefault?.();
        focusable[0].focus();
      }
    }
  }

  if (typeof onConfirm === 'function') {
    confirmButton.addEventListener('click', () => {
      close({ restoreFocus: false });
      onConfirm();
    });
  }
  if (typeof onCancel === 'function') {
    cancelButton.addEventListener('click', () => {
      close({ restoreFocus: true });
      onCancel();
    });
  }

  document.addEventListener?.('keydown', onKeyDown);
  element.addEventListener('keydown', onKeyDown);
  confirmButton.focus();

  return { element, close };
}

export function runWithStateRollbackSync(state, saveFn, mutatorFn) {
  const snapshot = createStateSnapshot(state);
  try {
    const result = mutatorFn();
    if (typeof saveFn === 'function' && saveFn() === false) {
      throw new Error('Не удалось сохранить результат экзамена.');
    }
    return result;
  } catch (error) {
    restoreStateSnapshot(state, snapshot);
    throw error;
  }
}

export async function runWithStateRollback(state, saveFn, mutatorFn) {
  const snapshot = createStateSnapshot(state);
  try {
    const result = await mutatorFn();
    if (typeof saveFn === 'function' && saveFn() === false) {
      throw new Error('Не удалось сохранить результат экзамена.');
    }
    return result;
  } catch (error) {
    restoreStateSnapshot(state, snapshot);
    throw error;
  }
}

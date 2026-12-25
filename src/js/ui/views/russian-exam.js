import { buildRussianExamPart } from '../../engine/exam-builder.js';
import {
  createExamSession,
  formatExamTime,
  generateSessionTasks,
  getExamElapsedSeconds,
  getExamRemainingSeconds,
} from '../../engine/exam-session.js';
import { enqueueReviewItem, finalizeRussianExamIfReady } from '../../state/parent-store.js';
import { createStateSnapshot, restoreStateSnapshot } from '../../state/storage.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createTextReader } from '../widgets/text-reader.js';
import { createElement, resolveContainer } from './shared.js';
import {
  evaluateExamSession,
  loadExamConfig,
  randomExamSeed,
  uniqueExamId,
} from './exam.js';

const PART_LABELS = {
  part1: 'Часть 1',
  part2: 'Часть 2',
};

function partTitle(part) {
  return `Боевой ВПР по русскому языку · ${PART_LABELS[part]}`;
}

function isManualTask(task) {
  return task.taskId === 'rus_01' || task.checkType === 'manual'
    || task.task?.checkType === 'manual';
}

function needsParentReview(task, evaluation, answer) {
  if (isManualTask(task)) return true;
  return task.taskId === 'rus_10'
    && evaluation?.needsManualReview === true
    && !isEmptyAnswer(answer);
}

export function evaluateRussianExamSession(session, tasks = generateSessionTasks(session), answers = session.answers ?? {}) {
  const base = evaluateExamSession(session, tasks, answers);
  const perTask = { ...base.perTask };
  const results = { ...base.results };
  const reviewTasks = [];
  let autoScore = 0;
  for (const wrapper of tasks) {
    const taskId = wrapper.taskId;
    const answer = answers?.[taskId] ?? null;
    const evaluation = base.results?.[taskId] ?? {};
    if (needsParentReview(wrapper, evaluation, answer)) {
      perTask[taskId] = null;
      results[taskId] = {
        ...evaluation,
        points: null,
        maxPoints: wrapper.maxPoints,
        isFullCorrect: false,
        needsManualReview: true,
        canEscalate: taskId === 'rus_10',
        feedback: isEmptyAnswer(answer)
          ? 'Ответ не заполнен. Родитель может поставить 0 баллов после проверки работы.'
          : (evaluation.feedback || 'Ответ отправлен на проверку родителю.'),
      };
      reviewTasks.push({ wrapper, answer, evaluation: results[taskId] });
      continue;
    }
    const rawPoints = Number.isInteger(evaluation.points) ? evaluation.points : 0;
    const points = Math.max(0, Math.min(wrapper.maxPoints, rawPoints));
    perTask[taskId] = points;
    results[taskId] = {
      ...evaluation,
      points,
      maxPoints: wrapper.maxPoints,
      isFullCorrect: points === wrapper.maxPoints,
      needsManualReview: false,
    };
    autoScore += points;
  }
  return {
    perTask,
    results,
    reviewTasks,
    autoScore,
    manualScore: reviewTasks.length > 0 ? null : 0,
    requiresManualReview: reviewTasks.length > 0,
  };
}

export function createRussianExamHistoryEntry(session, evaluation, now = new Date()) {
  const dictationDone = session.dictationDone === true || session.answers?.rus_01?.completed === true;
  return {
    id: session.id,
    date: now.toISOString(),
    seed: session.seed,
    durationSec: getExamElapsedSeconds(session, now),
    subject: 'russian',
    part: session.part,
    variantId: session.variantId ?? null,
    status: 'pending_review',
    autoScore: evaluation.autoScore,
    manualScore: evaluation.manualScore,
    primaryScore: null,
    maxScore: session.maxScore,
    grade: null,
    perTask: { ...evaluation.perTask },
    tasks: session.tasks.map((task) => ({ ...task })),
    answers: session.answers,
    results: evaluation.results,
    reviews: {},
    dictationDone,
    highlights: Array.isArray(session.highlights) ? [...session.highlights] : [],
  };
}

function queueExamReviews(state, entry, evaluation, now) {
  if (!Array.isArray(state.reviewQueue)) state.reviewQueue = [];
  for (const { wrapper, answer } of evaluation.reviewTasks) {
    const existing = state.reviewQueue.find((item) => item?.examId === entry.id
      && item?.taskId === wrapper.taskId && item?.status === 'pending');
    const payload = {
      examId: entry.id,
      taskId: wrapper.taskId,
      variantId: entry.variantId,
      source: 'exam',
      studentSubmission: answer,
      task: wrapper.task ?? wrapper,
      createdAt: now,
    };
    if (existing) {
      Object.assign(existing, payload, { status: 'pending' });
    } else {
      enqueueReviewItem(state, payload, now);
    }
  }
}

export function renderRussianExam(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  const part = context.part === 'part2' ? 'part2' : 'part1';
  const storedSession = context.state?.activeExam ?? null;
  let session = storedSession?.subject === 'russian' && storedSession?.part === part
    ? storedSession
    : null;
  let disposed = false;
  let taskWrappers = [];
  let currentTask = null;
  let inputRenderer = null;
  let textReader = null;
  let timerId = null;
  let timerElement = null;
  let warningElement = null;
  let progressElement = null;
  let navigationElement = null;
  let statusElement = null;
  let confirmationElement = null;
  let prevButton = null;
  let nextButton = null;
  let finishing = false;

  function isTaskLocked(task) {
    return part === 'part1' && task.number > 1 && session?.dictationDone !== true;
  }

  function saveCurrentAnswer() {
    if (!session || !currentTask || !inputRenderer) return;
    const value = inputRenderer.getValue();
    if (currentTask.taskId === 'rus_01'
      && (session.dictationDone === true || value?.completed === true)) {
      session.dictationDone = true;
      session.answers.rus_01 = { mode: 'notebook', completed: true, dictationDone: true };
      return;
    }
    session.answers[currentTask.taskId] = isEmptyAnswer(value) ? null : value;
  }

  function persist() {
    saveCurrentAnswer();
    if (!session) return true;
    context.state.activeExam = session;
    if (typeof context.save !== 'function') return true;
    const result = context.save();
    if (context.state && Object.prototype.hasOwnProperty.call(context.state, 'activeExam')) {
      session = context.state.activeExam;
    }
    return result !== false;
  }

  function sessionCounts() {
    const tasks = session?.tasks ?? [];
    let answered = 0;
    let flagged = 0;
    for (const task of tasks) {
      const answer = session?.answers?.[task.taskId];
      if (!isEmptyAnswer(answer)) answered += 1;
      if ((session?.flagged ?? []).some((item) => String(item) === String(task.taskId)
        || String(item) === String(task.number))) flagged += 1;
    }
    return { total: tasks.length, answered, flagged };
  }

  function updateNavigation() {
    if (!session) return;
    const counts = sessionCounts();
    if (progressElement) {
      progressElement.textContent = `Отвечено: ${counts.answered} из ${counts.total} · Отмечено флагом: ${counts.flagged}`;
    }
    if (navigationElement) {
      for (const button of navigationElement.querySelectorAll('button[data-exam-task]')) {
        const number = Number(button.dataset.examTask);
        const task = session.tasks.find((item) => item.number === number);
        if (!task) continue;
        const locked = isTaskLocked(task);
        const answer = session.answers?.[task.taskId];
        const answered = !isEmptyAnswer(answer);
        const flagged = (session.flagged ?? []).some((item) => String(item) === String(task.taskId)
          || String(item) === String(task.number));
        button.disabled = locked;
        button.dataset.status = locked ? 'after-dictation' : (answered ? 'answered' : 'not-started');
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
    if (currentTask && nextButton) {
      const index = session.tasks.findIndex((task) => task.number === currentTask.number);
      nextButton.disabled = index < 0 || index >= session.tasks.length - 1 || isTaskLocked(session.tasks[index + 1]);
    }
    if (currentTask && prevButton) {
      const index = session.tasks.findIndex((task) => task.number === currentTask.number);
      prevButton.disabled = index <= 0;
    }
  }

  function showError(error) {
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
  }

  function renderIntro() {
    root.replaceChildren();
    const panel = createElement(document, 'section', 'panel exam-intro russian-exam-intro');
    panel.append(
      createElement(document, 'span', 'page-header__eyebrow', 'Боевой ВПР · Русский язык'),
      createElement(document, 'h1', '', partTitle(part)),
      createElement(
        document,
        'p',
        'exam-intro__lead',
        part === 'part1'
          ? 'Диктант записывается от руки в бумажной тетради. После завершения откроются задания 2 и 3.'
          : 'Работа с текстом и языковыми нормами. Выделения важных предложений сохраняются.',
      ),
    );
    const facts = createElement(document, 'div', 'exam-intro__facts');
    for (const [value, label] of [
      [part === 'part1' ? '3 задания' : '12 заданий', `максимум ${part === 'part1' ? 12 : 26} первичных баллов`],
      ['45 минут', 'отдельный таймер на эту часть'],
      ['Проверка родителем', 'диктант и развёрнутые ответы'],
    ]) {
      const card = createElement(document, 'div', 'exam-intro__fact');
      card.append(createElement(document, 'strong', '', value), createElement(document, 'span', '', label));
      facts.append(card);
    }
    panel.append(facts);
    panel.append(createElement(
      document,
      'p',
      'exam-intro__note',
      'Подсказки и эталоны во время работы скрыты. Ответы сохраняются автоматически. После сдачи ручные работы попадут в очередь проверки родителя.',
    ));
    const actions = createElement(document, 'div', 'exam-intro__actions');
    const startButton = document.createElement('button');
    startButton.type = 'button';
    startButton.className = 'primary-button';
    startButton.dataset.examAction = 'start';
    startButton.textContent = `Начать ${PART_LABELS[part]}`;
    const homeLink = createElement(document, 'a', 'secondary-button', '← На главную');
    homeLink.href = '#/home';
    actions.append(startButton, homeLink);
    panel.append(actions);
    root.append(panel);
  }

  async function startNewExam() {
    const button = root.querySelector('button[data-exam-action="start"]');
    if (button) button.disabled = true;
    try {
      const loaded = await (context.examConfig ?? context.config ?? loadExamConfig('russian'));
      const config = loaded?.subject === 'russian' ? loaded : await loadExamConfig('russian');
      if (disposed) return;
      const variant = buildRussianExamPart(config, part, randomExamSeed(), { requireAll: true });
      const nextSession = createExamSession(variant, new Date(), {
        id: uniqueExamId(variant, context.state?.examHistory),
      });
      context.state.activeExam = nextSession;
      session = nextSession;
      persist();
      renderSession();
    } catch (error) {
      if (!disposed) showError(error);
    }
  }

  function removeConfirmation() {
    confirmationElement?.remove();
    confirmationElement = null;
  }

  function requestFinish() {
    if (finishing || !session) return;
    saveCurrentAnswer();
    persist();
    if (confirmationElement) return;
    const counts = sessionCounts();
    const unanswered = Math.max(0, counts.total - counts.answered);
    const dictationNote = part === 'part1' && session.dictationDone !== true
      ? ' Диктант ещё не отмечен завершённым, поэтому задания 2 и 3 останутся закрытыми.'
      : '';
    const text = `Отвечено на ${counts.answered} из ${counts.total} заданий (без ответа: ${unanswered}). `
      + 'После сдачи диктант и ручные ответы отправятся на проверку родителю.' + dictationNote;
    confirmationElement = createElement(document, 'div', 'exam-confirmation message message--warning');
    confirmationElement.setAttribute('role', 'alertdialog');
    confirmationElement.append(
      createElement(document, 'strong', 'exam-confirmation__title', 'Подтверждение сдачи работы'),
      createElement(document, 'p', '', text),
    );
    const actions = createElement(document, 'div', 'exam-confirmation__actions');
    const confirmButton = document.createElement('button');
    confirmButton.type = 'button';
    confirmButton.className = 'primary-button';
    confirmButton.dataset.examAction = 'confirm-submit';
    confirmButton.textContent = 'Да, сдать работу';
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'secondary-button';
    cancelButton.dataset.examAction = 'cancel-submit';
    cancelButton.textContent = 'Продолжить решение';
    actions.append(confirmButton, cancelButton);
    confirmationElement.append(actions);
    root.append(confirmationElement);
    confirmButton.focus();
  }

  function renderExpiredSession() {
    if (disposed || !session) return;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    textReader?.destroy();
    textReader = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    root.replaceChildren();
    const counts = sessionCounts();
    const panel = createElement(document, 'section', 'panel exam-expired russian-exam-expired');
    panel.append(
      createElement(document, 'span', 'page-header__eyebrow', `Боевой ВПР · Русский язык · ${PART_LABELS[part]}`),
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
  }

  function discardExpiredSession() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    delete context.state.activeExam;
    session = null;
    currentTask = null;
    taskWrappers = [];
    textReader?.destroy();
    textReader = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    context.save?.();
    context.refreshHeader?.();
    renderIntro();
  }

  async function finishExam() {
    if (finishing || !session) return;
    finishing = true;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    let snapshot = null;
    try {
      saveCurrentAnswer();
      if (taskWrappers.length === 0) taskWrappers = generateSessionTasks(session);
      const loaded = await (context.examConfig ?? context.config ?? loadExamConfig('russian'));
      const config = loaded?.subject === 'russian' ? loaded : await loadExamConfig('russian');
      if (disposed || !session) return;
      snapshot = createStateSnapshot(context.state);
      const evaluation = evaluateRussianExamSession(session, taskWrappers, session.answers);
      const now = new Date();
      const entry = createRussianExamHistoryEntry(session, evaluation, now);
      const history = Array.isArray(context.state.examHistory) ? context.state.examHistory : [];
      context.state.examHistory = [entry, ...history.filter((item) => item?.id !== entry.id)];
      queueExamReviews(context.state, entry, evaluation, now);
      if (evaluation.reviewTasks.length === 0) {
        const finalized = finalizeRussianExamIfReady(context.state, entry.id, config, now);
        if (!finalized) throw new Error('Не удалось завершить автоматически проверенную работу.');
      }
      delete context.state.activeExam;
      if (typeof context.save === 'function' && context.save() === false) {
        throw new Error('Не удалось сохранить результат экзамена.');
      }
      session = null;
      currentTask = null;
      textReader?.destroy();
      textReader = null;
      inputRenderer?.destroy();
      inputRenderer = null;
      context.refreshHeader?.();
      const reportHash = `#/report/${encodeURIComponent(entry.id)}`;
      if (typeof context.navigate === 'function') context.navigate(reportHash);
      else if (typeof window !== 'undefined') window.location.hash = reportHash;
    } catch (error) {
      if (snapshot) {
        restoreStateSnapshot(context.state, snapshot);
        session = context.state.activeExam ?? session;
      } else if (session && context.state) {
        context.state.activeExam = session;
      }
      finishing = false;
      if (statusElement) {
        statusElement.textContent = `Не удалось сдать работу: ${error.message ?? 'попробуй ещё раз.'}`;
        statusElement.className = 'exam-save-status exam-save-status--error';
      } else {
        showError(error);
      }
    }
  }

  function updateTimer() {
    if (disposed || finishing || !session || !timerElement) return;
    const remaining = getExamRemainingSeconds(session);
    timerElement.textContent = formatExamTime(remaining);
    timerElement.classList.toggle('exam-timer--warning', remaining <= 300);
    timerElement.setAttribute('aria-label', `Осталось ${formatExamTime(remaining)}`);
    if (warningElement) warningElement.hidden = remaining > 300;
    if (remaining === 0) finishExam();
  }

  function goToTask(number) {
    if (!session) return;
    const task = session.tasks.find((item) => item.number === number);
    if (!task) return;
    if (isTaskLocked(task)) {
      if (statusElement) {
        statusElement.textContent = 'Сначала заверши диктант в тетради и нажми «Я дописал(а) диктант в тетради».';
        statusElement.className = 'exam-save-status exam-save-status--warning';
      }
      return;
    }
    saveCurrentAnswer();
    session.currentTaskNumber = number;
    persist();
    renderSession();
  }

  function renderSession() {
    if (disposed || finishing || !session) return;
    try {
      taskWrappers = generateSessionTasks(session);
    } catch (error) {
      showError(error);
      return;
    }
    textReader?.destroy();
    textReader = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    currentTask = null;
    removeConfirmation();
    root.replaceChildren();
    if (!session.answers || typeof session.answers !== 'object') session.answers = {};
    if (!Array.isArray(session.flagged)) session.flagged = [];
    if (!Array.isArray(session.highlights)) session.highlights = [];
    if (part === 'part1' && session.dictationDone === true
      && session.answers.rus_01?.completed !== true) {
      session.answers.rus_01 = { mode: 'notebook', completed: true, dictationDone: true };
    }
    if (part === 'part1' && session.dictationDone !== true && session.currentTaskNumber > 1) {
      session.currentTaskNumber = 1;
    }
    if (!taskWrappers.some((task) => task.number === session.currentTaskNumber)) {
      session.currentTaskNumber = taskWrappers[0].number;
    }
    currentTask = taskWrappers.find((task) => task.number === session.currentTaskNumber);
    if (!currentTask || isTaskLocked(currentTask)) {
      currentTask = taskWrappers[0];
      session.currentTaskNumber = currentTask.number;
    }
    const currentIndex = session.tasks.findIndex((task) => task.number === currentTask.number);
    const prevTask = currentIndex > 0 ? session.tasks[currentIndex - 1] : null;
    const nextTask = currentIndex >= 0 && currentIndex < session.tasks.length - 1
      ? session.tasks[currentIndex + 1]
      : null;

    const header = createElement(document, 'section', 'panel exam-header');
    const heading = createElement(document, 'div', 'exam-header__heading');
    const info = createElement(document, 'div', 'exam-header__info');
    info.append(createElement(document, 'h1', '', partTitle(part)));
    progressElement = createElement(document, 'p', 'exam-header__progress', '');
    info.append(progressElement);
    const timerBox = createElement(document, 'div', 'exam-timer-box');
    timerBox.append(createElement(document, 'span', 'exam-timer-box__label', 'Осталось времени'));
    timerElement = createElement(document, 'div', 'exam-timer', '45:00');
    timerElement.setAttribute('role', 'timer');
    timerElement.setAttribute('aria-live', 'off');
    timerBox.append(timerElement);
    heading.append(info, timerBox);
    warningElement = createElement(
      document,
      'p',
      'exam-timer__warning',
      'Осталось меньше 5 минут. Проверь незаполненные задания и постарайся закончить работу.',
    );
    warningElement.hidden = true;
    header.append(heading, warningElement);
    root.append(header);

    const navPanel = createElement(document, 'section', 'panel exam-navigation-panel');
    const legend = createElement(document, 'div', 'exam-legend');
    for (const [cls, text] of [
      ['exam-legend__swatch--empty', 'Не начато'],
      ['exam-legend__swatch--answered', 'Отвечено'],
      ['exam-legend__swatch--flagged', 'Отмечено флагом'],
      ['exam-legend__swatch--current', 'Текущее'],
    ]) {
      const item = createElement(document, 'span', 'exam-legend__item');
      item.append(createElement(document, 'span', `exam-legend__swatch ${cls}`), createElement(document, 'span', '', text));
      legend.append(item);
    }
    navigationElement = createElement(document, 'nav', 'exam-navigation');
    navigationElement.setAttribute('aria-label', `Задания ${PART_LABELS[part]}`);
    for (const task of session.tasks) {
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
    root.append(navPanel);

    const taskCard = createElement(document, 'article', 'task-card exam-task');
    const taskHeader = createElement(document, 'div', 'task-card__header');
    const taskHeading = createElement(document, 'div', 'task-card__heading');
    taskHeading.append(
      createElement(document, 'span', 'task-card__eyebrow', `Задание №${currentTask.number}`),
      createElement(document, 'h2', '', currentTask.title),
    );
    const taskBadges = createElement(document, 'div', 'task-card__badges');
    taskBadges.append(createElement(
      document,
      'span',
      'status-pill status-pill--info',
      `Макс. балл: ${currentTask.maxPoints}`,
    ));
    if (currentTask.variantId) {
      taskBadges.append(createElement(document, 'span', 'status-pill status-pill--info', currentTask.variantId));
    }
    taskHeader.append(taskHeading, taskBadges);
    const condition = createElement(document, 'div', 'task-card__condition');
    condition.innerHTML = currentTask.promptHtml ?? '';
    taskCard.append(taskHeader, condition);
    if (currentTask.visualSvg) {
      const visual = createElement(document, 'div', 'task-card__visual');
      visual.innerHTML = currentTask.visualSvg;
      taskCard.append(visual);
    }

    const answerPanel = createElement(document, 'section', 'panel exam-answer');
    const answerHeader = createElement(document, 'div', 'trainer-answer__header');
    answerHeader.append(createElement(document, 'h2', '', 'Твой ответ'));
    statusElement = createElement(document, 'p', 'exam-save-status', 'Ответы сохраняются автоматически.');
    statusElement.setAttribute('role', 'status');
    answerHeader.append(statusElement);
    const inputHost = createElement(document, 'div', 'exam-input');
    const isManual = isManualTask(currentTask);
    const noteText = currentTask.taskId === 'rus_10'
      ? 'Если подобранное слово не совпало со списком, оно отправится на проверку родителю.'
      : (isManual
        ? 'Ответ сохраняется автоматически и отправится на проверку родителю после сдачи работы.'
        : 'Подсказки и моментальная проверка отключены. Ответ можно изменить до сдачи работы.');
    const note = createElement(document, 'p', 'exam-answer__note', noteText);

    const actions = createElement(document, 'div', 'exam-actions');
    prevButton = document.createElement('button');
    prevButton.type = 'button';
    prevButton.className = 'secondary-button';
    prevButton.dataset.examAction = 'prev';
    prevButton.textContent = '← Предыдущее';
    prevButton.disabled = !prevTask;
    nextButton = document.createElement('button');
    nextButton.type = 'button';
    nextButton.className = 'secondary-button';
    nextButton.dataset.examAction = 'next';
    nextButton.textContent = 'Следующее →';
    nextButton.disabled = !nextTask || isTaskLocked(nextTask);
    const flagButton = document.createElement('button');
    flagButton.type = 'button';
    flagButton.className = 'secondary-button';
    flagButton.dataset.examAction = 'flag';
    const flagged = (session.flagged ?? []).some((item) => String(item) === String(currentTask.taskId)
      || String(item) === String(currentTask.number));
    flagButton.textContent = flagged ? 'Снять флаг' : 'Отметить флагом';
    const submitButton = document.createElement('button');
    submitButton.type = 'button';
    submitButton.className = 'primary-button exam-actions__submit';
    submitButton.dataset.examAction = 'submit';
    submitButton.textContent = 'Сдать работу';
    actions.append(prevButton, nextButton, flagButton, submitButton);
    answerPanel.append(answerHeader, inputHost, note, actions);

    inputRenderer = createInputRenderer(inputHost, currentTask, {
      mode: 'exam',
      showParentButton: false,
      showCheckButton: false,
      allowInlineHints: false,
      allowInlineReference: false,
      selfCheck: false,
      settings: context.state?.settings,
      onSettingsChange: (nextSettings) => {
        if (!context.state) return;
        context.state.settings = {
          ...(context.state.settings ?? {}),
          ttsVoice: nextSettings.ttsVoice,
          ttsRate: nextSettings.ttsRate,
          ttsPauseSec: nextSettings.ttsPauseSec,
        };
        context.save?.();
      },
      onChange: () => {
        saveCurrentAnswer();
        updateNavigation();
      },
      onSave: () => {
        saveCurrentAnswer();
        if (statusElement) {
          statusElement.textContent = 'Ответ сохранён. Он отправится на проверку после сдачи работы.';
          statusElement.className = 'exam-save-status exam-save-status--success';
        }
      },
      ...(currentTask.taskId === 'rus_01' ? {
        onComplete: () => {
          session.dictationDone = true;
          session.answers.rus_01 = { mode: 'notebook', completed: true, dictationDone: true };
          persist();
          if (statusElement) {
            statusElement.textContent = 'Диктант записан. Не исправляй запись в тетради. Теперь открыты задания 2 и 3.';
            statusElement.className = 'exam-save-status exam-save-status--success';
          }
          updateNavigation();
        },
      } : {}),
    });
    const savedAnswer = session.answers[currentTask.taskId];
    if (savedAnswer !== null && savedAnswer !== undefined) inputRenderer.setValue(savedAnswer);

    const hasReadingPanel = part === 'part2' && currentTask.number >= 6
      && currentTask.taskId !== 'rus_15' && Boolean(currentTask.readingText);
    if (hasReadingPanel) {
      const readerHost = createElement(document, 'div', 'exam-reading');
      textReader = createTextReader(readerHost, {
        task: currentTask,
        tasks: [currentTask],
        readingText: currentTask.readingText,
        title: currentTask.readingText?.title ?? currentTask.task?.title ?? currentTask.title,
        highlights: session.highlights,
        onHighlightsChange: (next) => {
          session.highlights = [...next];
          persist();
        },
        renderTask: (host) => {
          host.append(taskCard, answerPanel);
        },
      });
      root.append(readerHost);
    } else {
      root.append(taskCard, answerPanel);
    }
    updateNavigation();
    if (timerId === null) timerId = setInterval(updateTimer, 1000);
    updateTimer();
  }

  function onClick(event) {
    const button = event.target?.closest?.('button[data-exam-action], button[data-exam-task]');
    if (!button || !root.contains(button)) return;
    if (button.dataset.examAction === 'start') {
      startNewExam();
      return;
    }
    if (button.dataset.examAction === 'cancel-submit') {
      removeConfirmation();
      return;
    }
    if (button.dataset.examAction === 'confirm-submit' || button.dataset.examAction === 'submit-expired') {
      finishExam();
      return;
    }
    if (button.dataset.examAction === 'discard-expired') {
      discardExpiredSession();
      return;
    }
    if (button.dataset.examAction === 'submit') {
      requestFinish();
      return;
    }
    if (button.dataset.examAction === 'prev' && session) {
      const index = session.tasks.findIndex((task) => task.number === session.currentTaskNumber);
      if (index > 0) goToTask(session.tasks[index - 1].number);
      return;
    }
    if (button.dataset.examAction === 'next' && session) {
      const index = session.tasks.findIndex((task) => task.number === session.currentTaskNumber);
      if (index >= 0 && index < session.tasks.length - 1) goToTask(session.tasks[index + 1].number);
      return;
    }
    if (button.dataset.examAction === 'flag' && currentTask && session) {
      saveCurrentAnswer();
      const taskId = currentTask.taskId;
      const flagged = new Set((session.flagged ?? []).map(String));
      const wasFlagged = flagged.has(String(taskId)) || flagged.has(String(currentTask.number));
      for (const value of [...flagged]) {
        if (value === String(taskId) || value === String(currentTask.number)) flagged.delete(value);
      }
      if (!wasFlagged) flagged.add(taskId);
      session.flagged = [...flagged];
      button.textContent = wasFlagged ? 'Отметить флагом' : 'Снять флаг';
      persist();
      updateNavigation();
      return;
    }
    if (button.dataset.examTask && session) goToTask(Number(button.dataset.examTask));
  }

  function onInput(event) {
    if (!currentTask || !session || !root.contains(event.target)) return;
    saveCurrentAnswer();
    updateNavigation();
  }

  function onChange(event) {
    if (!currentTask || !session || !root.contains(event.target)) return;
    saveCurrentAnswer();
    updateNavigation();
    persist();
  }

  function onPageHide() {
    if (!finishing && session) persist();
  }

  function cleanup() {
    if (disposed) return;
    if (!finishing && session) persist();
    disposed = true;
    if (timerId !== null) clearInterval(timerId);
    timerId = null;
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    root.removeEventListener('change', onChange);
    globalThis.removeEventListener?.('pagehide', onPageHide);
    textReader?.destroy();
    textReader = null;
    inputRenderer?.destroy();
    inputRenderer = null;
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  globalThis.addEventListener?.('pagehide', onPageHide);
  if (session) {
    if (getExamRemainingSeconds(session) <= 0) renderExpiredSession();
    else renderSession();
  } else {
    renderIntro();
  }
  return cleanup;
}

export const createRussianExamView = renderRussianExam;
export default renderRussianExam;

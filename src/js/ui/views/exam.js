import { buildExam } from '../../engine/exam-builder.js';
import {
  createExamSession,
  formatExamTime,
  generateSessionTasks,
  getExamElapsedSeconds,
  getExamRemainingSeconds,
  scoreExamSession,
} from '../../engine/exam-session.js';
import { runTask } from '../../engine/task-runner.js';
import { getGenerator } from '../../generators/math/index.js';
import { getRussianGenerator } from '../../generators/russian/index.js';
import { awardXp, createGamificationState, XP_REWARDS } from '../../state/gamification.js';
import { recordExamResult } from '../../state/mastery.js';
import { createStateSnapshot, restoreStateSnapshot } from '../../state/storage.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createScratchpad } from '../widgets/scratchpad.js';
import { createElement, resolveContainer } from './shared.js';

const configPromises = new Map();

export function loadExamConfig(subject = 'math') {
  if (!['math', 'russian'].includes(subject)) {
    return Promise.reject(new Error(`Предмет ${subject} не поддерживается.`));
  }
  if (configPromises.has(subject)) return configPromises.get(subject);
  const promise = (async () => {
    if (typeof globalThis.fetch !== 'function') {
      throw new Error('Браузер не может прочитать конфигурацию экзамена.');
    }
    const fileName = subject === 'russian' ? 'russian-vpr2027.json' : 'math-vpr2027.json';
    const url = new URL(`../../../config/${fileName}`, import.meta.url);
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

export function evaluateExamSession(session, tasks = generateSessionTasks(session), answers = session.answers ?? {}) {
  const perTask = {};
  const results = {};
  for (const wrapper of tasks) {
    const russian = wrapper.subject === 'russian' || String(wrapper.taskId).startsWith('rus_');
    const generator = russian
      ? (getRussianGenerator(wrapper.taskId) ?? getRussianGenerator(wrapper.number))
      : (getGenerator(wrapper.number) ?? getGenerator(wrapper.taskId));
    if (!generator) throw new Error(`Генератор ${wrapper.taskId} не найден.`);
    const task = wrapper.task ?? wrapper;
    const maxPoints = wrapper.maxPoints ?? generator.meta.maxPoints;
    const answer = answers?.[wrapper.taskId] ?? null;
    let evaluation;
    if (isEmptyAnswer(answer)) {
      evaluation = { points: 0, isFullCorrect: false, feedback: 'Ответ не заполнен.' };
    } else {
      evaluation = runTask({
        generator,
        task,
        userAnswer: answer,
        updateState: false,
        normalize: false,
        subject: russian ? 'russian' : 'math',
        mode: 'exam',
      });
    }
    const rawPoints = Number.isInteger(evaluation?.points) ? evaluation.points : 0;
    const points = Math.max(0, Math.min(maxPoints, rawPoints));
    perTask[wrapper.taskId] = points;
    results[wrapper.taskId] = {
      points,
      maxPoints,
      isFullCorrect: evaluation?.isFullCorrect === true,
      feedback: typeof evaluation?.feedback === 'string' ? evaluation.feedback : '',
      ...(evaluation?.needsManualReview === true ? { needsManualReview: true } : {}),
      ...(evaluation?.canEscalate === true ? { canEscalate: true } : {}),
    };
  }
  return { perTask, results };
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

export function renderExam(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  let disposed = false;
  const storedSession = context.state?.activeExam ?? null;
  let session = storedSession && (!storedSession.subject || storedSession.subject === 'math')
    ? storedSession
    : null;
  let taskWrappers = [];
  let currentTask = null;
  let inputRenderer = null;
  let scratchpad = null;
  let timerId = null;
  let timerElement = null;
  let warningElement = null;
  let progressElement = null;
  let navigationElement = null;
  let statusElement = null;
  let confirmationElement = null;
  let finishing = false;

  function saveCurrentAnswer() {
    if (!session || !currentTask || !inputRenderer) return;
    const value = inputRenderer.getValue();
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
      if (isExamTaskAnswered(task, session?.answers)) answered += 1;
      if (isExamTaskFlagged(task, session?.flagged)) flagged += 1;
    }
    return { total: tasks.length, answered, flagged };
  }

  function updateNavigation() {
    if (!session) return;
    const counts = sessionCounts();
    if (progressElement) {
      progressElement.textContent = `Отвечено: ${counts.answered} из ${counts.total} · Отмечено флагом: ${counts.flagged}`;
    }
    if (!navigationElement) return;
    for (const button of navigationElement.querySelectorAll('button[data-exam-task]')) {
      const number = Number(button.dataset.examTask);
      const task = session.tasks.find((item) => item.number === number);
      if (!task) continue;
      const flagged = isExamTaskFlagged(task, session.flagged);
      const answered = isExamTaskAnswered(task, session.answers);
      const status = getExamTaskStatus(task, session.answers, session.flagged);
      button.dataset.status = status;
      button.classList.toggle('exam-nav__button--answered', answered);
      button.classList.toggle('exam-nav__button--flagged', flagged);
      button.setAttribute('aria-pressed', String(number === session.currentTaskNumber));
      const label = button.querySelector('.exam-nav__status');
      if (label) {
        label.textContent = flagged
          ? (answered ? 'Отв. · флаг' : 'Флаг')
          : (answered ? 'Отвечено' : 'Не начато');
      }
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
    const panel = createElement(document, 'section', 'panel exam-intro');
    panel.append(
      createElement(document, 'span', 'page-header__eyebrow', 'Проверка знаний'),
      createElement(document, 'h1', '', 'Пробный ВПР по математике'),
      createElement(
        document,
        'p',
        'exam-intro__lead',
        'Полноценный тренировочный вариант в условиях, близких к настоящей проверочной работе.',
      ),
    );

    const facts = createElement(document, 'div', 'exam-intro__facts');
    for (const [value, label] of [
      ['11 заданий', 'все темы ВПР 4 класса'],
      ['45 минут', 'единый таймер на работу'],
      ['Автосохранение', 'ответы не пропадут при переходе'],
    ]) {
      const card = createElement(document, 'div', 'exam-intro__fact');
      card.append(
        createElement(document, 'strong', '', value),
        createElement(document, 'span', '', label),
      );
      facts.append(card);
    }
    panel.append(facts);

    const note = createElement(
      document,
      'p',
      'exam-intro__note',
      'Во время работы подсказки и моментальная проверка отключены. Любое задание можно отметить флагом и вернуться к нему позже. Подробный разбор откроется сразу после сдачи работы.',
    );
    panel.append(note);

    const actions = createElement(document, 'div', 'exam-intro__actions');
    const startButton = document.createElement('button');
    startButton.type = 'button';
    startButton.className = 'primary-button';
    startButton.dataset.examAction = 'start';
    startButton.textContent = 'Начать пробный ВПР';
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
      const config = await (context.examConfig ?? context.config ?? loadExamConfig());
      if (disposed) return;
      const variant = buildExam(config, randomExamSeed(), { requireAll: true });
      const nextSession = createExamSession(variant, new Date(), {
        id: uniqueExamId(variant, context.state?.examHistory),
      });
      context.state.activeExam = nextSession;
      session = nextSession;
      persist();
      renderSession();
    } catch (error) {
      if (disposed) return;
      showError(error);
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
    const text = unanswered > 0
      ? `Отвечено на ${counts.answered} из ${counts.total} заданий (без ответа: ${unanswered}). Сдать работу сейчас? Проверка и разбор откроются сразу после сдачи.`
      : `Отвечено на все ${counts.total} заданий. Сдать работу на проверку?`;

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
    scratchpad?.destroy();
    scratchpad = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    root.replaceChildren();
    const counts = sessionCounts();
    const panel = createElement(document, 'section', 'panel exam-expired');
    panel.append(
      createElement(document, 'span', 'page-header__eyebrow', 'Незавершённый пробный ВПР'),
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
    scratchpad?.destroy();
    scratchpad = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    context.save?.();
    context.refreshHeader?.();
    renderIntro();
  }

  function finishExam() {
    if (finishing || !session) return;
    finishing = true;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    let snapshot = null;
    try {
      saveCurrentAnswer();
      snapshot = createStateSnapshot(context.state);
      if (taskWrappers.length === 0) taskWrappers = generateSessionTasks(session);
      const now = new Date();
      const evaluation = evaluateExamSession(session, taskWrappers, session.answers);
      const score = scoreExamSession(session, evaluation.perTask);
      if (!context.state.gamification) {
        context.state.gamification = createGamificationState(now);
      }
      const clearedBefore = Number(context.state.gamification.errorQueueClearedCount) || 0;
      let noHintStreak = Number(context.state.gamification.noHintStreak) || 0;
      let bestNoHintStreak = noHintStreak;
      for (const wrapper of taskWrappers) {
        const result = evaluation.results[wrapper.taskId];
        recordExamResult(context.state, wrapper.taskId, {
          correct: result.isFullCorrect,
          score: result.points,
          maxPoints: result.maxPoints,
          hintsUsed: 0,
          fullAnswerShown: false,
          date: now,
          seed: wrapper.seed,
          subType: wrapper.subType ?? wrapper.task?.subType ?? '',
          sessionId: session.id,
        });
        if (result.isFullCorrect) {
          noHintStreak += 1;
          bestNoHintStreak = Math.max(bestNoHintStreak, noHintStreak);
        } else {
          noHintStreak = 0;
        }
      }
      context.state.gamification.noHintStreak = noHintStreak;
      const clearedAfter = Number(context.state.gamification.errorQueueClearedCount) || 0;
      const errorWorkBonus = Math.max(0, clearedAfter - clearedBefore) * XP_REWARDS.errorWork;
      const entry = {
        id: session.id,
        date: now.toISOString(),
        seed: session.seed,
        durationSec: getExamElapsedSeconds(session, now),
        primaryScore: score.primaryScore,
        maxScore: score.maxScore,
        grade: score.grade,
        perTask: score.perTask,
        tasks: session.tasks.map((task) => ({ ...task })),
        answers: session.answers,
        results: evaluation.results,
      };
      const masteryLevels = Object.fromEntries(
        Object.entries(context.state.skills ?? {}).map(([taskId, skill]) => [taskId, skill?.masteryLevel ?? 0]),
      );
      const tasksSolved = Object.values(evaluation.results).filter((result) => result.isFullCorrect).length;
      const gradeBonus = score.grade === 5
        ? XP_REWARDS.grade5
        : (score.grade === 4 ? XP_REWARDS.grade4 : 0);
      awardXp(context.state, XP_REWARDS.examCompleted + gradeBonus + errorWorkBonus, {
        now,
        context: {
          examCompleted: true,
          examGrade: score.grade,
          tasksSolved,
          correctWithoutHintsStreak: bestNoHintStreak,
          errorQueueCleared: clearedAfter,
          masteryLevels,
          task11Correct: context.state.skills?.math_11?.correct ?? 0,
        },
      });
      context.state.examHistory = [entry, ...(context.state.examHistory ?? [])];
      delete context.state.activeExam;
      if (typeof context.save === 'function' && context.save() === false) {
        throw new Error('Не удалось сохранить результат экзамена.');
      }
      session = null;
      currentTask = null;
      scratchpad?.destroy();
      scratchpad = null;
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
    if (!session || !session.tasks.some((task) => task.number === number)) return;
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
    scratchpad?.destroy();
    scratchpad = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    currentTask = null;
    removeConfirmation();
    root.replaceChildren();
    if (!taskWrappers.some((task) => task.number === session.currentTaskNumber)) {
      session.currentTaskNumber = taskWrappers[0].number;
    }
    currentTask = taskWrappers.find((task) => task.number === session.currentTaskNumber);
    const currentIndex = session.tasks.findIndex((task) => task.number === session.currentTaskNumber);
    const prevTask = currentIndex > 0 ? session.tasks[currentIndex - 1] : null;
    const nextTask = currentIndex >= 0 && currentIndex < session.tasks.length - 1
      ? session.tasks[currentIndex + 1]
      : null;

    /* Шапка с таймером */
    const header = createElement(document, 'section', 'panel exam-header');
    const heading = createElement(document, 'div', 'exam-header__heading');
    const info = createElement(document, 'div', 'exam-header__info');
    info.append(
      createElement(document, 'h1', '', 'Пробный ВПР · Математика'),
    );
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

    /* Навигация по 11 заданиям */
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
    navigationElement = createElement(document, 'nav', 'exam-navigation');
    navigationElement.setAttribute('aria-label', 'Задания пробного ВПР');
    for (const task of session.tasks) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'exam-nav__button';
      button.dataset.examTask = String(task.number);
      const number = createElement(document, 'span', 'exam-nav__number', `№${task.number}`);
      const status = createElement(document, 'span', 'exam-nav__status', 'Не начато');
      button.append(number, status);
      navigationElement.append(button);
    }
    navPanel.append(legend, navigationElement);
    root.append(navPanel);

    /* Карточка задания */
    const taskCard = createElement(document, 'article', 'task-card exam-task');
    const taskHeader = createElement(document, 'div', 'task-card__header');
    const taskHeading = createElement(document, 'div', 'task-card__heading');
    taskHeading.append(
      createElement(document, 'span', 'task-card__eyebrow', `Задание №${currentTask.number}`),
      createElement(document, 'h2', '', currentTask.title),
    );
    const taskBadges = createElement(document, 'div', 'task-card__badges');
    if (Number.isInteger(currentTask.maxPoints)) {
      taskBadges.append(createElement(document, 'span', 'status-pill status-pill--info', `Макс. балл: ${currentTask.maxPoints}`));
    }
    taskHeader.append(taskHeading, taskBadges);

    const condition = createElement(document, 'div', 'task-card__condition');
    condition.innerHTML = currentTask.promptHtml ?? '';
    taskCard.append(taskHeader, condition);
    if (currentTask.visualSvg && currentTask.number !== 5) {
      const visual = createElement(document, 'div', 'task-card__visual');
      visual.innerHTML = currentTask.visualSvg;
      taskCard.append(visual);
    }
    root.append(taskCard);

    /* Карточка ответа */
    const answerPanel = createElement(document, 'section', 'panel exam-answer');
    const answerHeader = createElement(document, 'div', 'trainer-answer__header');
    answerHeader.append(createElement(document, 'h2', '', 'Твой ответ'));
    const scratchpadHost = createElement(document, 'div', 'exam-scratchpad trainer-scratchpad');
    statusElement = createElement(document, 'p', 'exam-save-status', 'Ответы сохраняются автоматически.');
    statusElement.setAttribute('role', 'status');
    answerHeader.append(statusElement, scratchpadHost);
    const inputHost = createElement(document, 'div', 'exam-input');
    const note = createElement(
      document,
      'p',
      'exam-answer__note',
      'Подсказки и моментальная проверка отключены. Ответ можно изменить в любой момент до сдачи работы.',
    );

    const actions = createElement(document, 'div', 'exam-actions');
    const prevButton = document.createElement('button');
    prevButton.type = 'button';
    prevButton.className = 'secondary-button';
    prevButton.dataset.examAction = 'prev';
    prevButton.textContent = '← Предыдущее';
    prevButton.disabled = !prevTask;

    const nextButton = document.createElement('button');
    nextButton.type = 'button';
    nextButton.className = 'secondary-button';
    nextButton.dataset.examAction = 'next';
    nextButton.textContent = 'Следующее →';
    nextButton.disabled = !nextTask;

    const flagButton = document.createElement('button');
    flagButton.type = 'button';
    flagButton.className = 'secondary-button';
    flagButton.dataset.examAction = 'flag';
    flagButton.textContent = isExamTaskFlagged(currentTask, session.flagged) ? 'Снять флаг' : 'Отметить флагом';

    const submitButton = document.createElement('button');
    submitButton.type = 'button';
    submitButton.className = 'primary-button exam-actions__submit';
    submitButton.dataset.examAction = 'submit';
    submitButton.textContent = 'Сдать работу';
    actions.append(prevButton, nextButton, flagButton, submitButton);

    answerPanel.append(answerHeader, inputHost, note, actions);
    root.append(answerPanel);

    inputRenderer = createInputRenderer(inputHost, currentTask, {
      value: session.answers[currentTask.taskId],
      onChange: () => {
        saveCurrentAnswer();
        updateNavigation();
      },
    });
    const savedAnswer = session.answers[currentTask.taskId];
    if (savedAnswer !== null && savedAnswer !== undefined) inputRenderer.setValue(savedAnswer);
    scratchpad = createScratchpad(scratchpadHost, {
      taskId: `exam:${session.id}`,
      seed: currentTask.taskId,
    });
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
      const idx = session.tasks.findIndex((task) => task.number === session.currentTaskNumber);
      if (idx > 0) goToTask(session.tasks[idx - 1].number);
      return;
    }
    if (button.dataset.examAction === 'next' && session) {
      const idx = session.tasks.findIndex((task) => task.number === session.currentTaskNumber);
      if (idx >= 0 && idx < session.tasks.length - 1) goToTask(session.tasks[idx + 1].number);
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
      button.textContent = isExamTaskFlagged(currentTask, session.flagged) ? 'Снять флаг' : 'Отметить флагом';
      persist();
      updateNavigation();
      return;
    }
    if (button.dataset.examTask && session) {
      goToTask(Number(button.dataset.examTask));
    }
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
    scratchpad?.destroy();
    scratchpad = null;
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

export const createExamView = renderExam;
export default renderExam;

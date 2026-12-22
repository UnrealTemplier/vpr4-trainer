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
import { awardXp, createGamificationState, XP_REWARDS } from '../../state/gamification.js';
import { recordExamResult } from '../../state/mastery.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createElement, resolveContainer } from './shared.js';

let configPromise = null;

export function loadExamConfig() {
  if (configPromise) return configPromise;
  configPromise = (async () => {
    if (typeof globalThis.fetch !== 'function') {
      throw new Error('Браузер не может прочитать конфигурацию экзамена.');
    }
    const url = new URL('../../../config/math-vpr2027.json', import.meta.url);
    const response = await globalThis.fetch(url);
    if (!response.ok) {
      throw new Error(`Не удалось прочитать конфигурацию экзамена: HTTP ${response.status}.`);
    }
    return response.json();
  })().catch((error) => {
    configPromise = null;
    throw error;
  });
  return configPromise;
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
    const generator = getGenerator(wrapper.number) ?? getGenerator(wrapper.taskId);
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
    };
  }
  return { perTask, results };
}

function uniqueExamId(variant, history) {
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
  let session = context.state?.activeExam ?? null;
  let taskWrappers = [];
  let currentTask = null;
  let inputRenderer = null;
  let timerId = null;
  let timerElement = null;
  let warningElement = null;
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

  function updateNavigation() {
    if (!navigationElement || !session) return;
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
          ? (answered ? 'отвечено · флаг' : 'отмечено флагом')
          : (answered ? 'отвечено' : 'не начато');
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
      createElement(document, 'h1', '', 'Боевой ВПР'),
      createElement(document, 'p', '', 'Вариант состоит из 11 заданий. На решение отводится 45 минут.'),
      createElement(document, 'p', '', 'Подсказки и проверка ответов отключены. Промежуточные ответы сохраняются при переходе между заданиями.'),
    );
    const startButton = document.createElement('button');
    startButton.type = 'button';
    startButton.className = 'primary-button';
    startButton.dataset.examAction = 'start';
    startButton.textContent = 'Начать пробный ВПР';
    panel.append(startButton);
    const homeLink = createElement(document, 'a', 'secondary-button', 'На главную');
    homeLink.href = '#/home';
    panel.append(homeLink);
    root.append(panel);
  }

  async function startNewExam() {
    const button = root.querySelector('button[data-exam-action="start"]');
    if (button) button.disabled = true;
    try {
      const config = await (context.examConfig ?? context.config ?? loadExamConfig());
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
    confirmationElement = createElement(document, 'div', 'exam-confirmation message message--warning');
    confirmationElement.setAttribute('role', 'alertdialog');
    confirmationElement.append(
      createElement(document, 'p', '', 'Сдать работу досрочно? Проверка и разбор будут доступны после сдачи.'),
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

  function finishExam() {
    if (finishing || !session) return;
    finishing = true;
    try {
      saveCurrentAnswer();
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
      inputRenderer?.destroy();
      inputRenderer = null;
      context.refreshHeader?.();
      const reportHash = `#/report/${encodeURIComponent(entry.id)}`;
      if (typeof context.navigate === 'function') context.navigate(reportHash);
      else if (typeof window !== 'undefined') window.location.hash = reportHash;
    } catch (error) {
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

  function renderSession() {
    if (disposed || finishing || !session) return;
    try {
      taskWrappers = generateSessionTasks(session);
    } catch (error) {
      showError(error);
      return;
    }
    inputRenderer?.destroy();
    inputRenderer = null;
    currentTask = null;
    removeConfirmation();
    root.replaceChildren();
    if (!taskWrappers.some((task) => task.number === session.currentTaskNumber)) {
      session.currentTaskNumber = taskWrappers[0].number;
    }
    currentTask = taskWrappers.find((task) => task.number === session.currentTaskNumber);

    const header = createElement(document, 'section', 'panel exam-header');
    const heading = createElement(document, 'div', 'exam-header__heading');
    heading.append(
      createElement(document, 'h1', '', 'Боевой ВПР'),
      createElement(document, 'p', '', 'Отвечай на все задания и сдай работу, когда будешь готов.'),
    );
    timerElement = createElement(document, 'div', 'exam-timer', '45:00');
    timerElement.setAttribute('role', 'timer');
    timerElement.setAttribute('aria-live', 'off');
    warningElement = createElement(document, 'p', 'exam-timer__warning', 'Осталось меньше 5 минут. Постарайся закончить работу.');
    warningElement.hidden = true;
    heading.append(timerElement, warningElement);
    header.append(heading);
    root.append(header);

    navigationElement = createElement(document, 'nav', 'exam-navigation');
    navigationElement.setAttribute('aria-label', 'Задания боевого ВПР');
    for (const task of session.tasks) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'exam-nav__button';
      button.dataset.examTask = String(task.number);
      const number = createElement(document, 'span', 'exam-nav__number', `№${task.number}`);
      const status = createElement(document, 'span', 'exam-nav__status', 'не начато');
      button.append(number, status);
      navigationElement.append(button);
    }
    root.append(navigationElement);

    const taskCard = createElement(document, 'article', 'task-card exam-task');
    const taskHeading = createElement(document, 'div', 'task-card__heading');
    taskHeading.append(
      createElement(document, 'p', 'task-card__eyebrow', `Задание №${currentTask.number} · ${currentTask.title}`),
      createElement(document, 'h2', '', `Задание №${currentTask.number}`),
    );
    const condition = createElement(document, 'div', 'task-card__condition');
    condition.innerHTML = currentTask.promptHtml ?? '';
    taskCard.append(taskHeading, condition);
    if (currentTask.visualSvg && currentTask.number !== 5) {
      const visual = createElement(document, 'div', 'task-card__visual');
      visual.innerHTML = currentTask.visualSvg;
      taskCard.append(visual);
    }
    root.append(taskCard);

    const answerPanel = createElement(document, 'section', 'panel exam-answer');
    answerPanel.append(createElement(document, 'h2', '', 'Твой ответ'));
    const inputHost = createElement(document, 'div', 'exam-input');
    answerPanel.append(inputHost);
    const note = createElement(document, 'p', 'exam-answer__note', 'Подсказки и моментальная проверка отключены. Ответ можно изменить до сдачи работы.');
    answerPanel.append(note);
    statusElement = createElement(document, 'p', 'exam-save-status', 'Ответы сохраняются автоматически.');
    statusElement.setAttribute('role', 'status');
    answerPanel.append(statusElement);
    const actions = createElement(document, 'div', 'exam-actions');
    const flagButton = document.createElement('button');
    flagButton.type = 'button';
    flagButton.className = 'secondary-button';
    flagButton.dataset.examAction = 'flag';
    flagButton.textContent = isExamTaskFlagged(currentTask, session.flagged) ? 'Снять флаг' : 'Отметить флагом';
    const submitButton = document.createElement('button');
    submitButton.type = 'button';
    submitButton.className = 'primary-button';
    submitButton.dataset.examAction = 'submit';
    submitButton.textContent = 'Сдать работу';
    actions.append(flagButton, submitButton);
    answerPanel.append(actions);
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
    if (button.dataset.examAction === 'confirm-submit') {
      finishExam();
      return;
    }
    if (button.dataset.examAction === 'submit') {
      requestFinish();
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
      const number = Number(button.dataset.examTask);
      if (!session.tasks.some((task) => task.number === number)) return;
      saveCurrentAnswer();
      session.currentTaskNumber = number;
      persist();
      renderSession();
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
    inputRenderer?.destroy();
    inputRenderer = null;
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange);
  globalThis.addEventListener?.('pagehide', onPageHide);
  if (session) renderSession();
  else renderIntro();
  return cleanup;
}

export const createExamView = renderExam;
export default renderExam;

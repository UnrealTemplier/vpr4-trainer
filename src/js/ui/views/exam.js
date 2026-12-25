import { buildExam } from '../../engine/exam-builder.js';
import {
  createExamSession,
  generateSessionTasks,
  getExamElapsedSeconds,
  getExamRemainingSeconds,
  scoreExamSession,
} from '../../engine/exam-session.js';
import { getSubject, subjectFromTaskId } from '../../engine/subject-registry.js';
import { runTask } from '../../engine/task-runner.js';
import { awardXp, createGamificationState, XP_REWARDS } from '../../state/gamification.js';
import { recordExamResult } from '../../state/mastery.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createScratchpad } from '../widgets/scratchpad.js';
import { createElement, resolveContainer } from './shared.js';
import {
  countSessionProgress,
  createExamTimer,
  getExamTaskStatus,
  isExamTaskAnswered,
  isExamTaskFlagged,
  loadExamConfig,
  openSubmitConfirmation,
  randomExamSeed,
  renderExamError,
  renderExamHeader,
  renderExamNavigation,
  renderExpiredExamPanel,
  runWithStateRollbackSync,
  toggleExamTaskFlag,
  uniqueExamId,
  updateExamNavigation,
} from './exam-shared.js';

export {
  getExamTaskStatus,
  isExamTaskAnswered,
  isExamTaskFlagged,
  loadExamConfig,
  randomExamSeed,
  uniqueExamId,
};

export function evaluateExamSession(session, tasks = generateSessionTasks(session), answers = session.answers ?? {}) {
  const perTask = {};
  const results = {};
  for (const wrapper of tasks) {
    const subject = wrapper.subject ?? subjectFromTaskId(wrapper.taskId) ?? 'math';
    const subjectDescriptor = getSubject(subject);
    const generator = subjectDescriptor?.getGenerator(wrapper.taskId)
      ?? subjectDescriptor?.getGenerator(wrapper.number)
      ?? null;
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
        subject,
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
  let timer = null;
  let progressElement = null;
  let navigationElement = null;
  let statusElement = null;
  let confirmation = null;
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
    updateExamNavigation({
      session,
      progressElement,
      navigationElement,
    });
  }

  function stopTimer() {
    timer?.stop();
    timer = null;
  }

  function removeConfirmation(options) {
    confirmation?.close(options);
    confirmation = null;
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
      const config = await (context.examConfig ?? context.config ?? loadExamConfig('math'));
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
      renderExamError(root, error);
    }
  }

  function requestFinish() {
    if (finishing || !session) return;
    saveCurrentAnswer();
    persist();
    if (confirmation) return;
    const counts = countSessionProgress(session);
    const unanswered = Math.max(0, counts.total - counts.answered);
    const text = unanswered > 0
      ? `Отвечено на ${counts.answered} из ${counts.total} заданий (без ответа: ${unanswered}). Сдать работу сейчас? Проверка и разбор откроются сразу после сдачи.`
      : `Отвечено на все ${counts.total} заданий. Сдать работу на проверку?`;

    confirmation = openSubmitConfirmation(root, {
      text,
      onCancel: () => {
        confirmation = null;
      },
    });
  }

  function renderExpiredSession() {
    if (disposed || !session) return;
    stopTimer();
    removeConfirmation({ restoreFocus: false });
    scratchpad?.destroy();
    scratchpad = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    renderExpiredExamPanel(root, {
      eyebrow: 'Незавершённый пробный ВПР',
      counts: countSessionProgress(session),
    });
  }

  function discardExpiredSession() {
    stopTimer();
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
    stopTimer();
    removeConfirmation({ restoreFocus: false });
    try {
      saveCurrentAnswer();
      const entry = runWithStateRollbackSync(
        context.state,
        typeof context.save === 'function' ? () => context.save() : null,
        () => {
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
          const createdEntry = {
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
          context.state.examHistory = [createdEntry, ...(context.state.examHistory ?? [])];
          delete context.state.activeExam;
          return createdEntry;
        },
      );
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
      session = context.state.activeExam ?? session;
      finishing = false;
      if (statusElement) {
        statusElement.textContent = `Не удалось сдать работу: ${error.message ?? 'попробуй ещё раз.'}`;
        statusElement.className = 'exam-save-status exam-save-status--error';
      } else {
        renderExamError(root, error);
      }
    }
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
      renderExamError(root, error);
      return;
    }
    scratchpad?.destroy();
    scratchpad = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    currentTask = null;
    removeConfirmation({ restoreFocus: false });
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

    const headerParts = renderExamHeader(document, { title: 'Пробный ВПР · Математика' });
    progressElement = headerParts.progressElement;
    root.append(headerParts.header);

    const navParts = renderExamNavigation(document, {
      tasks: session.tasks,
      ariaLabel: 'Задания пробного ВПР',
    });
    navigationElement = navParts.navigationElement;
    root.append(navParts.navPanel);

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
    if (!timer) {
      timer = createExamTimer({
        getSession: () => session,
        isDisposed: () => disposed,
        isFinishing: () => finishing,
        timerElement: headerParts.timerElement,
        warningElement: headerParts.warningElement,
        onExpire: () => finishExam(),
      });
    } else {
      stopTimer();
      timer = createExamTimer({
        getSession: () => session,
        isDisposed: () => disposed,
        isFinishing: () => finishing,
        timerElement: headerParts.timerElement,
        warningElement: headerParts.warningElement,
        onExpire: () => finishExam(),
      });
    }
    timer.start();
  }

  function onClick(event) {
    const button = event.target?.closest?.('button[data-exam-action], button[data-exam-task]');
    if (!button || !root.contains(button)) return;
    if (button.dataset.examAction === 'start') {
      startNewExam();
      return;
    }
    if (button.dataset.examAction === 'cancel-submit') {
      removeConfirmation({ restoreFocus: true });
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
      const nowFlagged = toggleExamTaskFlag(session, currentTask);
      button.textContent = nowFlagged ? 'Снять флаг' : 'Отметить флагом';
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
    stopTimer();
    removeConfirmation({ restoreFocus: false });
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

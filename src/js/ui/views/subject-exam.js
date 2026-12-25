import { buildVariantExam } from '../../engine/exam-builder.js';
import {
  createExamSession,
  generateSessionTasks,
  getExamElapsedSeconds,
  getExamRemainingSeconds,
} from '../../engine/exam-session.js';
import { getSubject, subjectFromTaskId } from '../../engine/subject-registry.js';
import { enqueueReviewItem, finalizeExamIfReady } from '../../state/parent-store.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createTextReader } from '../widgets/text-reader.js';
import { createElement, resolveContainer } from './shared.js';
import { evaluateExamSession } from './exam.js';
import {
  countSessionProgress,
  createExamTimer,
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

function taskDescriptor(task) {
  return task?.task && typeof task.task === 'object' ? task.task : task;
}

export function isManualSubjectTask(task, descriptor = null) {
  const subject = task?.subject ?? task?.task?.subject ?? subjectFromTaskId(task?.taskId ?? task?.id);
  const subjectDescriptor = descriptor ?? getSubject(subject);
  const taskId = task?.taskId ?? task?.id ?? taskDescriptor(task)?.id;
  const generated = taskDescriptor(task);
  if (subjectDescriptor?.manualTaskIds.includes(taskId) || generated?.checkType === 'manual'
    || task?.checkType === 'manual') return true;
  return Boolean(subjectDescriptor?.hybridTaskIds.includes(taskId)
    || generated?.checkType === 'hybrid' || task?.checkType === 'hybrid');
}

export function evaluateSubjectExamSession(
  session,
  tasks = generateSessionTasks(session),
  answers = session.answers ?? {},
) {
  const subject = session.subject ?? subjectFromTaskId(session.tasks?.[0]?.taskId) ?? 'math';
  const descriptor = getSubject(subject);
  const base = evaluateExamSession(session, tasks, answers);
  const perTask = { ...base.perTask };
  const results = { ...base.results };
  const reviewTasks = [];
  let autoScore = 0;
  for (const wrapper of tasks) {
    const taskId = wrapper.taskId;
    const answer = answers?.[taskId] ?? null;
    const evaluation = base.results?.[taskId] ?? {};
    const hybrid = descriptor?.hybridTaskIds.includes(taskId) || wrapper.checkType === 'hybrid';
    const manual = isManualSubjectTask(wrapper, descriptor)
      && (!hybrid || (evaluation?.needsManualReview === true && !isEmptyAnswer(answer)));
    if (manual) {
      perTask[taskId] = null;
      results[taskId] = {
        ...evaluation,
        points: null,
        maxPoints: wrapper.maxPoints,
        isFullCorrect: false,
        needsManualReview: true,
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

export function createSubjectExamHistoryEntry(session, evaluation, now = new Date()) {
  return {
    id: session.id,
    date: now.toISOString(),
    seed: session.seed,
    durationSec: getExamElapsedSeconds(session, now),
    subject: session.subject,
    part: null,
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
    if (existing) Object.assign(existing, payload, { status: 'pending' });
    else enqueueReviewItem(state, payload, now);
  }
}

export function renderSubjectExam(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  const subject = context.subject ?? context.state?.activeExam?.subject ?? 'world';
  const descriptor = getSubject(subject);
  if (!descriptor) throw new Error(`Предмет ${subject} не зарегистрирован.`);
  const label = descriptor.label;
  const storedSession = context.state?.activeExam ?? null;
  let session = storedSession?.subject === subject && storedSession?.part == null
    ? storedSession
    : null;
  let disposed = false;
  let taskWrappers = [];
  let currentTask = null;
  let inputRenderer = null;
  let textReader = null;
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
    updateExamNavigation({ session, progressElement, navigationElement });
  }

  function stopTimer() {
    timer?.stop();
    timer = null;
  }

  function removeConfirmation(options) {
    confirmation?.close(options);
    confirmation = null;
  }

  function destroyWidgets() {
    textReader?.destroy();
    textReader = null;
    inputRenderer?.destroy();
    inputRenderer = null;
    currentTask = null;
  }

  function renderIntro() {
    root.replaceChildren();
    const panel = createElement(document, 'section', 'panel exam-intro');
    panel.append(
      createElement(document, 'span', 'page-header__eyebrow', `Боевой ВПР · ${label}`),
      createElement(document, 'h1', '', `Пробный ВПР по предмету «${label}»`),
      createElement(
        document,
        'p',
        'exam-intro__lead',
        'Верифицированный вариант в условиях, близких к настоящей проверочной работе.',
      ),
    );
    const facts = createElement(document, 'div', 'exam-intro__facts');
    for (const [value, caption] of [
      [`${descriptor.taskIds.length} заданий`, 'все темы предмета'],
      [`${session?.durationSec ? Math.round(session.durationSec / 60) : 45} минут`, 'единый таймер на работу'],
      ['Автосохранение', 'ответы не пропадут при переходе'],
    ]) {
      const card = createElement(document, 'div', 'exam-intro__fact');
      card.append(createElement(document, 'strong', '', value), createElement(document, 'span', '', caption));
      facts.append(card);
    }
    panel.append(facts);
    panel.append(createElement(
      document,
      'p',
      'exam-intro__note',
      'Во время работы подсказки и моментальная проверка отключены. Ручные ответы после сдачи попадут в очередь проверки родителя.',
    ));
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
      const config = await (context.examConfig ?? context.config ?? descriptor.getConfig?.()
        ?? loadExamConfig(subject));
      if (disposed) return;
      const variants = descriptor.getVariants({ verifiedOnly: true });
      const buildOptions = { examHistory: context.state?.examHistory ?? [] };
      if (context.params?.variant) buildOptions.variant = context.params.variant;
      const variant = buildVariantExam(config, variants, randomExamSeed(), buildOptions);
      const nextSession = createExamSession(variant, new Date(), {
        id: uniqueExamId(variant, context.state?.examHistory),
      });
      context.state.activeExam = nextSession;
      session = nextSession;
      persist();
      renderSession();
    } catch (error) {
      if (!disposed) renderExamError(root, error);
    }
  }

  function requestFinish() {
    if (finishing || !session) return;
    saveCurrentAnswer();
    persist();
    if (confirmation) return;
    const counts = countSessionProgress(session);
    const unanswered = Math.max(0, counts.total - counts.answered);
    const reviewNote = descriptor.manualTaskIds.length > 0 || descriptor.hybridTaskIds.length > 0
      ? ' Ручные ответы отправятся на проверку родителю.'
      : '';
    confirmation = openSubmitConfirmation(root, {
      text: `Отвечено на ${counts.answered} из ${counts.total} заданий (без ответа: ${unanswered}). Сдать работу сейчас?${reviewNote}`,
      onCancel: () => {
        confirmation = null;
      },
    });
  }

  function renderExpiredSession() {
    if (disposed || !session) return;
    stopTimer();
    removeConfirmation({ restoreFocus: false });
    destroyWidgets();
    renderExpiredExamPanel(root, {
      eyebrow: `Боевой ВПР · ${label}`,
      counts: countSessionProgress(session),
    });
  }

  function discardExpiredSession() {
    stopTimer();
    delete context.state.activeExam;
    session = null;
    taskWrappers = [];
    destroyWidgets();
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
      if (taskWrappers.length === 0) taskWrappers = generateSessionTasks(session);
      const entry = runWithStateRollbackSync(
        context.state,
        typeof context.save === 'function' ? () => context.save() : null,
        () => {
          const evaluation = evaluateSubjectExamSession(session, taskWrappers, session.answers);
          const now = new Date();
          const createdEntry = createSubjectExamHistoryEntry(session, evaluation, now);
          const history = Array.isArray(context.state.examHistory) ? context.state.examHistory : [];
          context.state.examHistory = [createdEntry, ...history.filter((item) => item?.id !== createdEntry.id)];
          queueExamReviews(context.state, createdEntry, evaluation, now);
          if (evaluation.reviewTasks.length === 0) {
            const config = session.config ?? context.examConfig ?? descriptor.getConfig?.();
            const finalized = finalizeExamIfReady(context.state, createdEntry.id, config, now);
            if (!finalized) throw new Error('Не удалось завершить автоматически проверенную работу.');
          }
          delete context.state.activeExam;
          return createdEntry;
        },
      );
      session = null;
      destroyWidgets();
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
    destroyWidgets();
    removeConfirmation({ restoreFocus: false });
    root.replaceChildren();
    if (!session.answers || typeof session.answers !== 'object') session.answers = {};
    if (!Array.isArray(session.flagged)) session.flagged = [];
    if (!Array.isArray(session.highlights)) session.highlights = [];
    if (!taskWrappers.some((task) => task.number === session.currentTaskNumber)) {
      session.currentTaskNumber = taskWrappers[0].number;
    }
    currentTask = taskWrappers.find((task) => task.number === session.currentTaskNumber);
    const currentIndex = session.tasks.findIndex((task) => task.number === currentTask.number);
    const prevTask = currentIndex > 0 ? session.tasks[currentIndex - 1] : null;
    const nextTask = currentIndex >= 0 && currentIndex < session.tasks.length - 1
      ? session.tasks[currentIndex + 1]
      : null;

    const headerParts = renderExamHeader(document, { title: `Боевой ВПР · ${label}` });
    progressElement = headerParts.progressElement;
    root.append(headerParts.header);
    const navParts = renderExamNavigation(document, {
      tasks: session.tasks,
      ariaLabel: `Задания пробного ВПР · ${label}`,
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
    const manual = isManualSubjectTask(currentTask, descriptor);
    const note = createElement(
      document,
      'p',
      'exam-answer__note',
      manual
        ? 'Ответ сохраняется автоматически и отправится на проверку родителю после сдачи работы.'
        : 'Подсказки и моментальная проверка отключены. Ответ можно изменить до сдачи работы.',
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
        context.state.settings = { ...(context.state.settings ?? {}), ...nextSettings };
        context.save?.();
      },
      onChange: () => {
        saveCurrentAnswer();
        updateNavigation();
      },
    });
    const savedAnswer = session.answers[currentTask.taskId];
    if (savedAnswer !== null && savedAnswer !== undefined) inputRenderer.setValue(savedAnswer);

    const readingText = currentTask.readingText ?? currentTask.task?.readingText;
    if (readingText) {
      const readerHost = createElement(document, 'div', 'exam-reading');
      textReader = createTextReader(readerHost, {
        task: currentTask,
        tasks: [currentTask],
        readingText,
        title: readingText.title ?? currentTask.title,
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
    stopTimer();
    timer = createExamTimer({
      getSession: () => session,
      isDisposed: () => disposed,
      isFinishing: () => finishing,
      timerElement: headerParts.timerElement,
      warningElement: headerParts.warningElement,
      onExpire: () => finishExam(),
    });
    timer.start();
  }

  function onClick(event) {
    const button = event.target?.closest?.('button[data-exam-action], button[data-exam-task]');
    if (!button || !root.contains(button)) return;
    const action = button.dataset.examAction;
    if (action === 'start') return startNewExam();
    if (action === 'cancel-submit') return removeConfirmation({ restoreFocus: true });
    if (action === 'confirm-submit' || action === 'submit-expired') return finishExam();
    if (action === 'discard-expired') return discardExpiredSession();
    if (action === 'submit') return requestFinish();
    if ((action === 'prev' || action === 'next') && session) {
      const index = session.tasks.findIndex((task) => task.number === session.currentTaskNumber);
      const target = action === 'prev' ? session.tasks[index - 1] : session.tasks[index + 1];
      if (target) goToTask(target.number);
      return;
    }
    if (action === 'flag' && currentTask && session) {
      saveCurrentAnswer();
      const nowFlagged = toggleExamTaskFlag(session, currentTask);
      button.textContent = nowFlagged ? 'Снять флаг' : 'Отметить флагом';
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
    stopTimer();
    removeConfirmation({ restoreFocus: false });
    root.removeEventListener('click', onClick);
    root.removeEventListener('input', onInput);
    root.removeEventListener('change', onChange);
    globalThis.removeEventListener?.('pagehide', onPageHide);
    destroyWidgets();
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

export const createSubjectExamView = renderSubjectExam;
export default renderSubjectExam;

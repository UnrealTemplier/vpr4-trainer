import { getSubject, subjectFromTaskId } from '../../engine/subject-registry.js';
import { runTask } from '../../engine/task-runner.js';
import { pluralize } from '../../generators/math/validators.js';
import { getBadgeDefinition } from '../../state/gamification.js';
import { enqueueReviewItem } from '../../state/parent-store.js';
import { createStateSnapshot, restoreStateSnapshot } from '../../state/storage.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createScratchpad } from '../widgets/scratchpad.js';
import { createTextReader } from '../widgets/text-reader.js';
import {
  createElement,
  formatAnswer,
  hasNumberedSteps,
  makeTaskLink,
  resolveContainer,
  taskNumberFromId,
} from './shared.js';

const SCRATCHPAD_TASKS = new Set([3, 7, 8, 11]);

function validSeed(value, fallback) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}

function validDifficulty(value) {
  const number = Number(value);
  return [1, 2, 3].includes(number) ? number : 2;
}

function nextSeed(seed) {
  const value = Number(seed) + 1;
  return value > 2147483646 ? 1 : value;
}

export function getTaskContentKey(task) {
  if (!task || typeof task !== 'object') return '';
  if (Array.isArray(task.words) && task.words.length > 0 && task.id === 'rus_04') {
    return `stress:${task.words.map((item) => item?.word ?? '').join('|')}`;
  }
  if (typeof task.variantId === 'string' && task.variantId.length > 0) {
    return `variant:${task.variantId}:${task.id ?? ''}`;
  }
  if (typeof task.itemId === 'string' && task.itemId.length > 0) {
    return `item:${task.itemId}`;
  }
  if (typeof task.targetWord === 'string' && task.targetWord.length > 0) {
    return `word:${task.targetWord}`;
  }
  if (typeof task.sentence === 'string' && task.sentence.length > 0) {
    return `sentence:${task.sentence}`;
  }
  if (typeof task.proverb === 'string' && task.proverb.length > 0) {
    return `proverb:${task.proverb}`;
  }
  if (typeof task.subType === 'string' && task.subType.length > 0 && typeof task.promptHtml === 'string') {
    return `sub:${task.subType}:${task.promptHtml.slice(0, 120)}`;
  }
  if (typeof task.promptHtml === 'string' && task.promptHtml.length > 0) {
    return `prompt:${task.promptHtml.slice(0, 120)}`;
  }
  return '';
}

export function pickNextSeed(generator, currentTask, difficulty = 2, options = {}, maxAttempts = 10) {
  const baseSeed = Number(currentTask?.seed) || 1;
  const currentKey = getTaskContentKey(currentTask);
  if (!generator || typeof generator.generate !== 'function' || !currentKey) {
    return nextSeed(baseSeed);
  }
  for (let offset = 1; offset <= maxAttempts; offset += 1) {
    const candidateSeed = nextSeed(baseSeed + offset - 1);
    try {
      const candidate = generator.generate(candidateSeed, difficulty, options);
      if (getTaskContentKey(candidate) !== currentKey) {
        return candidateSeed;
      }
    } catch {
      return nextSeed(baseSeed);
    }
  }
  return nextSeed(baseSeed);
}

function pointsText(points, maximum) {
  return `${points} из ${maximum} ${pluralize(maximum, ['балла', 'баллов', 'баллов'])}`;
}

function maxPointsBadge(maximum) {
  return `Макс. балл: ${maximum}`;
}

function starsText(value) {
  return `${value} ${pluralize(value, ['звёздочка', 'звёздочки', 'звёздочек'])}`;
}

function navigate(context, hash) {
  if (typeof context.navigate === 'function') {
    context.navigate(hash);
  } else if (typeof window !== 'undefined') {
    window.location.hash = hash;
  }
}

function renderInvalidTask(root, taskNumber, subject) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel');
  const numberLabel = Number.isInteger(taskNumber) ? `задания №${taskNumber}` : 'такого задания';
  const maximum = getSubject(subject)?.maxTaskNumber ?? 11;
  panel.append(
    createElement(document, 'h1', '', 'Задание не найдено'),
    createElement(document, 'p', '', `В реестре нет ${numberLabel}. Выбирай номер от 1 до ${maximum}.`),
  );
  const link = createElement(document, 'a', 'primary-button', 'Вернуться на главную');
  link.href = '#/home';
  panel.append(link);
  root.append(panel);
}

function taskLinkParams(params, seed, difficulty) {
  const result = { seed, difficulty };
  const variant = params?.variant ?? params?.variantId;
  if (variant) result.variant = variant;
  return result;
}

export function renderTrainer(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  const params = context.params ?? {};
  const rawTask = context.taskNumber ?? context.taskId ?? params.taskNumber ?? params.taskNum;
  const inferredSubject = typeof rawTask === 'string' ? subjectFromTaskId(rawTask) : null;
  const taskNumber = inferredSubject
    ? taskNumberFromId(rawTask)
    : Number(rawTask);
  const subject = context.subject ?? params.subject ?? inferredSubject
    ?? (Number.isInteger(taskNumber) && taskNumber > 11 ? 'russian' : 'math');
  const generator = getSubject(subject)?.getGenerator(taskNumber) ?? null;
  if (!generator) {
    renderInvalidTask(root, taskNumber, subject);
    return null;
  }
  const initialSeed = validSeed(params.seed, Date.now() % 2147483647);
  const initialDifficulty = validDifficulty(params.difficulty);
  const generateOptions = { mode: 'training' };
  const suppliedVariant = params.variant ?? params.variantId;
  if (suppliedVariant) generateOptions.variant = suppliedVariant;
  if (params.item) generateOptions.item = params.item;
  let task;
  try {
    task = generator.generate(initialSeed, initialDifficulty, generateOptions);
  } catch (error) {
    root.replaceChildren();
    const panel = createElement(document, 'section', 'panel');
    panel.append(
      createElement(document, 'h1', '', 'Не удалось подготовить задание'),
      createElement(document, 'p', '', error.message ?? 'Попробуй выбрать другое задание.'),
    );
    const link = createElement(document, 'a', 'primary-button', 'Вернуться на главную');
    link.href = '#/home';
    panel.append(link);
    root.append(panel);
    return null;
  }

  root.replaceChildren();
  const sessionId = `training_${task.id}_${task.seed}_${Date.now()}`;
  const isReview = params.review === '1' || params.review === 'true';
  const hasReadingText = Boolean(task.readingText);
  const hasScratchpad = task.inputSchema?.scratchpad === true
    || (task.inputSchema?.scratchpad !== false
      && (task.subject ?? subject) === 'math'
      && SCRATCHPAD_TASKS.has(taskNumber));
  const supportsDifficulty = generator.meta?.supportsDifficulty === true;
  if (root.classList?.contains('main-content')) {
    root.classList.toggle('main-content--trainer', !hasReadingText);
  }
  const isManual = generator.meta.checkType === 'manual' || task.checkType === 'manual';
  const isHybrid = generator.meta.checkType === 'hybrid' || task.checkType === 'hybrid';
  const isRubric = task.widgetType === 'rubric_text' || task.widgetType === 'rubric_plan';
  const highlightStore = context.trainingHighlights && typeof context.trainingHighlights === 'object'
    ? context.trainingHighlights
    : (context.trainingHighlights = {});
  let highlights = Array.isArray(highlightStore[task.id]) ? [...highlightStore[task.id]] : [];
  let result = null;
  let pendingReview = null;
  let parentSubmitted = false;
  let hintsUsed = 0;
  let draftAnswer = null;

  const topbar = createElement(document, 'div', 'trainer-topbar');
  const navigation = createElement(document, 'nav', 'trainer-navigation');
  navigation.setAttribute('aria-label', 'Навигация по тренировке');
  const homeLink = createElement(document, 'a', 'secondary-button button--compact', '← На главную');
  homeLink.href = '#/home';
  const errorsLink = createElement(document, 'a', 'secondary-button button--compact', 'Работа над ошибками');
  errorsLink.href = '#/errors';
  navigation.append(homeLink, errorsLink);

  const difficultyLabel = createElement(document, 'label', 'trainer-difficulty');
  difficultyLabel.append(createElement(document, 'span', 'trainer-difficulty__label', 'Сложность:'));
  const difficultySelect = document.createElement('select');
  difficultySelect.className = 'text-input trainer-difficulty__select';
  difficultySelect.dataset.trainerAction = 'difficulty';
  for (const [value, label] of [[1, 'База'], [2, 'Стандарт ВПР'], [3, 'Усложнённый']]) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = label;
    option.selected = task.difficulty === value;
    difficultySelect.append(option);
  }
  difficultyLabel.append(difficultySelect);
  difficultyLabel.hidden = !supportsDifficulty;
  topbar.append(navigation);
  if (supportsDifficulty) topbar.append(difficultyLabel);
  root.append(topbar);

  const taskCard = createElement(document, 'article', 'task-card trainer-task');
  const taskHeader = createElement(document, 'div', 'task-card__header');
  const taskHeading = createElement(document, 'div', 'task-card__heading');
  taskHeading.append(
    createElement(document, 'span', 'task-card__eyebrow', `Задание №${taskNumber}`),
    createElement(
      document,
      'h1',
      '',
      isReview ? `Работа над ошибками · ${generator.meta.title}` : generator.meta.title,
    ),
  );
  const taskBadges = createElement(document, 'div', 'task-card__badges');
  if (isReview) {
    taskBadges.append(createElement(document, 'span', 'status-pill status-pill--warning', 'Из очереди ошибок'));
  }
  taskBadges.append(createElement(document, 'span', 'status-pill status-pill--info', maxPointsBadge(generator.meta.maxPoints)));
  taskHeader.append(taskHeading, taskBadges);

  const condition = createElement(document, 'div', 'task-card__condition');
  condition.innerHTML = task.promptHtml ?? '';
  if (task.id === 'rus_10' && typeof task.context === 'string' && task.context.trim()) {
    condition.append(createElement(document, 'p', 'task-card__context', `Предложение: «${task.context.trim()}»`));
  }
  taskCard.append(taskHeader, condition);
  if (task.visualSvg && taskNumber !== 5) {
    const visual = createElement(document, 'div', 'task-card__visual');
    visual.innerHTML = task.visualSvg;
    taskCard.append(visual);
  }

  const answerPanel = createElement(document, 'section', 'panel trainer-answer');
  const answerHeader = createElement(document, 'div', 'trainer-answer__header');
  answerHeader.append(createElement(document, 'h2', '', 'Твой ответ'));
  const scratchpadHost = createElement(document, 'div', 'trainer-scratchpad');
  if (hasScratchpad) answerHeader.append(scratchpadHost);
  answerPanel.append(answerHeader);

  const inputHost = createElement(document, 'div', 'trainer-input');
  if (!hasReadingText) answerPanel.append(inputHost);

  const actions = createElement(document, 'div', 'trainer-actions');
  const checkButton = document.createElement('button');
  checkButton.type = 'button';
  checkButton.className = 'primary-button';
  checkButton.dataset.trainerAction = 'check';
  checkButton.textContent = 'Проверить';
  checkButton.hidden = isManual;
  const hintButton = document.createElement('button');
  hintButton.type = 'button';
  hintButton.className = 'secondary-button';
  hintButton.dataset.trainerAction = 'hint';
  const parentButton = document.createElement('button');
  parentButton.type = 'button';
  parentButton.className = 'secondary-button';
  parentButton.dataset.trainerAction = 'parent';
  parentButton.textContent = 'Отправить на проверку родителю';
  parentButton.hidden = task.id === 'rus_01' || isHybrid || !isManual;
  const showReferenceButton = document.createElement('button');
  showReferenceButton.type = 'button';
  showReferenceButton.className = 'secondary-button';
  showReferenceButton.dataset.trainerAction = 'show-reference';
  showReferenceButton.textContent = 'Показать эталон';
  showReferenceButton.hidden = true;
  const dictationSelfCheckButton = document.createElement('button');
  dictationSelfCheckButton.type = 'button';
  dictationSelfCheckButton.className = 'primary-button';
  dictationSelfCheckButton.dataset.trainerAction = 'finish-dictation-selfcheck';
  dictationSelfCheckButton.textContent = 'Завершить самопроверку';
  dictationSelfCheckButton.hidden = true;
  const nextOptions = suppliedVariant ? { mode: 'training', variant: suppliedVariant } : { mode: 'training' };
  const nextLinkSeed = pickNextSeed(generator, task, task.difficulty, nextOptions);
  const nextLink = createElement(document, 'a', 'primary-button trainer-next-link', 'Следующая задача →');
  nextLink.hidden = true;
  nextLink.href = makeTaskLink(
    taskNumber,
    taskLinkParams(params, nextLinkSeed, task.difficulty),
    subject,
  );
  actions.append(checkButton, dictationSelfCheckButton, hintButton, parentButton, showReferenceButton, nextLink);
  answerPanel.append(actions);

  const hintsHost = createElement(document, 'div', 'trainer-hints');
  hintsHost.hidden = true;
  answerPanel.append(hintsHost);
  const feedback = createElement(document, 'div', 'trainer-feedback');
  feedback.setAttribute('role', 'status');
  feedback.hidden = true;
  answerPanel.append(feedback);
  const rewards = createElement(document, 'div', 'trainer-rewards');
  rewards.setAttribute('aria-live', 'polite');
  answerPanel.append(rewards);
  const solution = createElement(document, 'div', 'trainer-solution');
  solution.hidden = true;
  answerPanel.append(solution);

  function onDraftChange(value) {
    draftAnswer = value;
    if (pendingReview && task.id === 'rus_10') {
      pendingReview = null;
      parentButton.hidden = true;
      showReferenceButton.hidden = true;
      feedback.hidden = true;
    }
  }

  const inputRenderer = createInputRenderer(inputHost, task, {
    mode: 'training',
    showParentButton: false,
    showCheckButton: false,
    allowInlineHints: false,
    allowInlineReference: false,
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
    onChange: onDraftChange,
    ...(task.id === 'rus_01' ? {
      onComplete: (value) => {
        draftAnswer = value;
        if (!parentSubmitted && !result) {
          dictationSelfCheckButton.hidden = false;
          dictationSelfCheckButton.disabled = false;
          parentButton.hidden = false;
          parentButton.disabled = false;
          feedback.className = 'trainer-feedback trainer-feedback--partial';
          feedback.textContent = 'Диктант записан в тетради. Сверь ошибки выше и нажми «Завершить самопроверку» либо отправь работу родителю.';
          feedback.hidden = false;
        }
      },
    } : {}),
    ...(isRubric ? {
      onReview: (review) => completeSelfCheck(review),
      onSelfCheckOpen: (answer) => {
        draftAnswer = answer;
        parentButton.hidden = true;
      },
    } : {}),
  });
  const scratchpad = hasScratchpad
    ? createScratchpad(scratchpadHost, { taskId: task.id, seed: task.seed })
    : null;

  let textReader = null;
  if (hasReadingText) {
    const readerHost = createElement(document, 'div', 'trainer-reading');
    textReader = createTextReader(readerHost, {
      task,
      tasks: [task],
      readingText: task.readingText,
      title: task.readingText?.title ?? task.title ?? generator.meta.title,
      highlights,
      onHighlightsChange: (next) => {
        highlights = [...next];
        highlightStore[task.id] = highlights;
      },
      renderTask: (host) => {
        host.append(taskCard, inputHost);
      },
    });
    root.append(readerHost);
  } else {
    root.append(taskCard);
  }
  root.append(answerPanel);

  function updateHintButton() {
    const hints = Array.isArray(task.hints) ? task.hints : [];
    if (hints.length === 0) {
      hintButton.textContent = 'Подсказок нет';
      hintButton.disabled = true;
      return;
    }
    hintButton.textContent = hintsUsed < hints.length
      ? `Подсказка (${hintsUsed + 1}/${hints.length})`
      : 'Все подсказки показаны';
    hintButton.disabled = hintsUsed >= hints.length || Boolean(result) || parentSubmitted;
  }

  function renderHints() {
    hintsHost.replaceChildren();
    const hints = Array.isArray(task.hints) ? task.hints : [];
    if (hintsUsed === 0 || hints.length === 0) {
      hintsHost.hidden = true;
      updateHintButton();
      return;
    }
    hintsHost.append(createElement(document, 'h3', 'trainer-hints__title', 'Подсказки'));
    const list = document.createElement('ol');
    list.className = 'trainer-hints__list';
    for (let index = 0; index < hintsUsed; index += 1) {
      const item = document.createElement('li');
      item.textContent = hints[index];
      list.append(item);
    }
    hintsHost.append(list);
    hintsHost.hidden = false;
    updateHintButton();
  }

  function renderSolutionBlock() {
    solution.replaceChildren();
    solution.append(
      createElement(document, 'h3', 'trainer-solution__title', subject === 'russian' ? 'Разбор' : 'Разбор решения'),
      createElement(
        document,
        'p',
        'trainer-solution__answer',
        `Эталонный ответ: ${formatAnswer(task.correctAnswer, task)}`,
      ),
    );
    const list = document.createElement('ol');
    const steps = task.solutionSteps ?? [];
    list.className = `trainer-solution__steps${hasNumberedSteps(steps) ? ' trainer-solution__steps--plain' : ''}`;
    for (const step of steps) {
      const item = document.createElement('li');
      item.textContent = step;
      list.append(item);
    }
    solution.append(list);
    if (task.solutionSvg) {
      const solutionVisual = createElement(document, 'div', 'trainer-solution__visual');
      solutionVisual.innerHTML = task.solutionSvg;
      solution.append(solutionVisual);
    }
    solution.hidden = false;
  }

  function showRewards(starsBefore) {
    const update = result?.stateUpdate;
    const xp = Number(update?.xpAwarded) || 0;
    const starsAfter = Number(context.state?.gamification?.stars) || 0;
    const starsGained = Math.max(0, starsAfter - starsBefore);
    const badgeNames = (update?.badgesAwarded ?? [])
      .map((badgeId) => getBadgeDefinition(badgeId)?.name)
      .filter(Boolean);
    if (xp === 0 && starsGained === 0 && badgeNames.length === 0) return;
    const toast = createElement(document, 'div', 'reward-toast');
    const parts = [];
    if (xp > 0) parts.push(`+${xp} XP`);
    if (starsGained > 0) parts.push(`+${starsText(starsGained)}`);
    if (badgeNames.length > 0) parts.push(`Новый бейдж: ${badgeNames.join(', ')}`);
    toast.textContent = parts.join(' · ');
    rewards.append(toast);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => toast.classList.add('reward-toast--visible'));
    } else {
      toast.classList.add('reward-toast--visible');
    }
  }

  function reviewStatusMessage(status) {
    if (status === 'first_fix') {
      return '1 из 2 исправлений зачтено! Возвращайся завтра, чтобы полностью закрыть эту ошибку.';
    }
    if (status === 'already_fixed_today') {
      return 'Ошибка уже засчитана сегодня — закрепи её завтра в новый день.';
    }
    if (status === 'cleared') {
      return 'Отлично! Ошибка закрыта (2 из 2) и убрана из очереди.';
    }
    if (status === 'reset') {
      return 'Счётчик исправлений сброшен — попробуй закрепить эту тему ещё раз.';
    }
    return '';
  }

  function showResult(answer, starsBefore) {
    if (!result || result.needsManualReview === true) return;
    const fullCorrect = result.isFullCorrect;
    const partial = result.points > 0 && !fullCorrect;
    feedback.className = `trainer-feedback trainer-feedback--${fullCorrect ? 'success' : partial ? 'partial' : 'error'}`;
    feedback.textContent = `${result.feedback} Баллы: ${pointsText(result.points, generator.meta.maxPoints)}.`;
    if (isReview) {
      const reviewNote = reviewStatusMessage(result.stateUpdate?.errorFixStatus);
      if (reviewNote) {
        feedback.append(createElement(document, 'div', 'trainer-feedback__review-status', reviewNote));
      }
    }
    feedback.hidden = false;
    renderSolutionBlock();
    inputRenderer.showSolution(task, answer);
    checkButton.disabled = true;
    hintButton.disabled = true;
    parentButton.hidden = true;
    showReferenceButton.hidden = true;
    difficultySelect.disabled = true;
    nextLink.hidden = false;
    updateHintButton();
    showRewards(starsBefore);
  }

  function showPendingManual(evaluation) {
    pendingReview = evaluation;
    feedback.className = 'trainer-feedback trainer-feedback--partial';
    feedback.textContent = `${evaluation.feedback} Можно отправить ответ на проверку родителю, посмотреть эталон или перейти к следующей задаче.`;
    feedback.hidden = false;
    parentButton.hidden = false;
    parentButton.disabled = false;
    showReferenceButton.hidden = false;
    showReferenceButton.disabled = false;
    nextLink.hidden = false;
  }

  function showReferenceForPending() {
    if (!pendingReview || result || parentSubmitted) return;
    renderSolutionBlock();
    inputRenderer.showSolution?.(task, draftAnswer);
    checkButton.disabled = true;
    showReferenceButton.disabled = true;
    nextLink.hidden = false;
  }

  function saveEvaluatedAnswer(answer, starsBefore, shouldReview) {
    const canSave = Boolean(context.state && typeof context.save === 'function');
    const snapshot = canSave ? createStateSnapshot(context.state) : null;
    try {
      const evaluated = runTask({
        generator,
        task,
        userAnswer: answer,
        state: canSave ? context.state : undefined,
        updateState: canSave,
        normalize: false,
        hintsUsed,
        fullAnswerShown: shouldReview,
        review: shouldReview,
        hardBonus: true,
        seed: task.seed,
        difficulty: task.difficulty,
        sessionId,
        now: new Date(),
      });
      if (canSave && context.save() === false) {
        restoreStateSnapshot(context.state, snapshot);
        context.refreshHeader?.();
        feedback.className = 'trainer-feedback trainer-feedback--error';
        feedback.textContent = 'Не удалось сохранить результат. Проверь доступность хранилища и попробуй ещё раз.';
        feedback.hidden = false;
        return;
      }
      result = evaluated;
      if (canSave) context.refreshHeader?.();
      showResult(answer, starsBefore);
    } catch (error) {
      if (snapshot) restoreStateSnapshot(context.state, snapshot);
      result = null;
      context.refreshHeader?.();
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = `Не удалось сохранить результат: ${error.message ?? 'попробуй ещё раз.'}`;
      feedback.hidden = false;
    }
  }

  function checkAnswer() {
    if (result || parentSubmitted) return;
    const answer = inputRenderer.getValue();
    draftAnswer = answer;
    if (isEmptyAnswer(answer)) {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = subject === 'russian'
        ? 'Сначала выполни задание или отметь ответ в тетради.'
        : 'Сначала впиши ответ или построй фигуру на сетке.';
      feedback.hidden = false;
      inputRenderer.focusFirst();
      return;
    }
    const starsBefore = Number(context.state?.gamification?.stars) || 0;
    try {
      const preview = runTask({
        generator,
        task,
        userAnswer: answer,
        updateState: false,
        normalize: false,
        hintsUsed,
        seed: task.seed,
        difficulty: task.difficulty,
      });
      if (preview.needsManualReview === true) {
        showPendingManual(preview);
        return;
      }
      saveEvaluatedAnswer(answer, starsBefore, !preview.isFullCorrect);
    } catch (error) {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = `Не удалось проверить ответ: ${error.message ?? 'попробуй ещё раз.'}`;
      feedback.hidden = false;
    }
  }

  function completeSelfCheck(review) {
    if (result || parentSubmitted) return;
    const starsBefore = Number(context.state?.gamification?.stars) || 0;
    try {
      const preview = runTask({
        generator,
        task,
        userAnswer: review,
        updateState: false,
        normalize: false,
        hintsUsed,
        seed: task.seed,
        difficulty: task.difficulty,
      });
      if (preview.needsManualReview === true) {
        showPendingManual(preview);
        return;
      }
      saveEvaluatedAnswer(review, starsBefore, !preview.isFullCorrect);
    } catch (error) {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = `Не удалось сохранить самопроверку: ${error.message ?? 'попробуй ещё раз.'}`;
      feedback.hidden = false;
    }
  }

  function completeDictationSelfCheck() {
    if (result || parentSubmitted || task.id !== 'rus_01') return;
    const checkerResult = inputRenderer.specialWidget?.getState?.()?.checkerResult;
    if (!checkerResult) return;
    const starsBefore = Number(context.state?.gamification?.stars) || 0;
    const maxPoints = generator.meta.maxPoints;
    const k1 = Math.max(0, Math.min(4, Number(checkerResult.k1) || 0));
    const k2 = Math.max(0, Math.min(3, Number(checkerResult.k2) || 0));
    const points = Math.max(0, Math.min(maxPoints, Number(checkerResult.total) || (k1 + k2)));
    const selfCheckAnswer = {
      mode: 'notebook',
      completed: true,
      selfCheck: true,
      k1,
      k2,
      total: points,
      errors: Array.isArray(checkerResult.errors) ? checkerResult.errors : [],
    };
    const canSave = Boolean(context.state && typeof context.save === 'function');
    const snapshot = canSave ? createStateSnapshot(context.state) : null;
    try {
      const evaluated = runTask({
        generator,
        task,
        userAnswer: selfCheckAnswer,
        state: canSave ? context.state : undefined,
        updateState: canSave,
        normalize: false,
        hintsUsed,
        fullAnswerShown: false,
        review: points < maxPoints,
        hardBonus: true,
        seed: task.seed,
        difficulty: task.difficulty,
        sessionId,
        now: new Date(),
      });
      if (canSave && context.save() === false) {
        restoreStateSnapshot(context.state, snapshot);
        context.refreshHeader?.();
        feedback.className = 'trainer-feedback trainer-feedback--error';
        feedback.textContent = 'Не удалось сохранить самопроверку. Проверь доступность хранилища и попробуй ещё раз.';
        feedback.hidden = false;
        return;
      }
      result = evaluated;
      if (canSave) context.refreshHeader?.();
      dictationSelfCheckButton.hidden = true;
      parentButton.hidden = true;
      inputRenderer.setDisabled(true);
      hintButton.disabled = true;
      difficultySelect.disabled = true;
      const fullCorrect = result.isFullCorrect;
      feedback.className = `trainer-feedback trainer-feedback--${fullCorrect ? 'success' : (points > 0 ? 'partial' : 'error')}`;
      feedback.textContent = `${result.feedback} Баллы: ${pointsText(points, maxPoints)}.`;
      if (isReview) {
        const reviewNote = reviewStatusMessage(result.stateUpdate?.errorFixStatus);
        if (reviewNote) {
          feedback.append(createElement(document, 'div', 'trainer-feedback__review-status', reviewNote));
        }
      }
      feedback.hidden = false;
      nextLink.hidden = false;
      updateHintButton();
      showRewards(starsBefore);
    } catch (error) {
      if (snapshot) restoreStateSnapshot(context.state, snapshot);
      result = null;
      context.refreshHeader?.();
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = `Не удалось сохранить самопроверку: ${error.message ?? 'попробуй ещё раз.'}`;
      feedback.hidden = false;
    }
  }

  function submitToParent() {
    if (parentSubmitted) return;
    const answer = inputRenderer.getValue();
    draftAnswer = answer;
    if (isEmptyAnswer(answer)) {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = 'Сначала выполни задание или отметь ответ в тетради.';
      feedback.hidden = false;
      inputRenderer.focusFirst();
      return;
    }
    if (!context.state || typeof context.save !== 'function') {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = 'Не удалось сохранить ответ: состояние приложения недоступно.';
      feedback.hidden = false;
      return;
    }
    const snapshot = createStateSnapshot(context.state);
    try {
      const state = context.state;
      const now = new Date();
      const existing = (Array.isArray(state.reviewQueue) ? state.reviewQueue : [])
        .find((entry) => entry?.trainingSessionId === sessionId && entry?.status === 'pending');
      const payload = {
        taskId: generator.meta.id,
        variantId: task.variantId ?? null,
        source: 'training',
        trainingSessionId: sessionId,
        studentSubmission: answer,
        task,
        createdAt: now,
      };
      if (existing) {
        existing.studentSubmission = answer;
        existing.task = task;
        existing.status = 'pending';
      } else {
        enqueueReviewItem(state, payload, now);
      }
      if (context.save() === false) {
        restoreStateSnapshot(context.state, snapshot);
        feedback.className = 'trainer-feedback trainer-feedback--error';
        feedback.textContent = 'Не удалось сохранить ответ. Проверь доступность хранилища и попробуй ещё раз.';
        feedback.hidden = false;
        context.refreshHeader?.();
        return;
      }
      parentSubmitted = true;
      pendingReview = null;
      inputRenderer.setDisabled(true);
      checkButton.disabled = true;
      dictationSelfCheckButton.hidden = true;
      hintButton.disabled = true;
      difficultySelect.disabled = true;
      parentButton.disabled = true;
      parentButton.textContent = 'Отправлено на проверку';
      showReferenceButton.hidden = true;
      nextLink.hidden = false;
      feedback.className = 'trainer-feedback trainer-feedback--partial';
      feedback.textContent = 'Ответ отправлен в Кабинет родителя. Ожидает проверки.';
      feedback.hidden = false;
      context.refreshHeader?.();
      updateHintButton();
    } catch (error) {
      restoreStateSnapshot(context.state, snapshot);
      parentSubmitted = false;
      context.refreshHeader?.();
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = `Не удалось отправить ответ: ${error.message ?? 'попробуй ещё раз.'}`;
      feedback.hidden = false;
    }
  }

  function onClick(event) {
    const backButton = event.target?.closest?.('[data-action="back-answer"]');
    if (backButton && root.contains(backButton) && isRubric && !result && !parentSubmitted) {
      parentButton.hidden = false;
    }
    const button = event.target?.closest?.('[data-trainer-action]');
    if (!button || button.tagName !== 'BUTTON' || !root.contains(button)) return;
    if (button.dataset.trainerAction === 'hint' && !result && !parentSubmitted) {
      const hints = Array.isArray(task.hints) ? task.hints : [];
      if (hintsUsed < hints.length) {
        hintsUsed += 1;
        renderHints();
      }
    }
    if (button.dataset.trainerAction === 'check') checkAnswer();
    if (button.dataset.trainerAction === 'finish-dictation-selfcheck') completeDictationSelfCheck();
    if (button.dataset.trainerAction === 'parent') submitToParent();
    if (button.dataset.trainerAction === 'show-reference') showReferenceForPending();
  }

  function onChange(event) {
    const select = event.target?.closest?.('select[data-trainer-action="difficulty"]');
    if (!select || !root.contains(select) || result || parentSubmitted) return;
    navigate(context, makeTaskLink(taskNumber, taskLinkParams(params, nextSeed(task.seed), validDifficulty(select.value)), subject));
  }

  function onKeyDown(event) {
    if (event.key !== 'Enter' || result || parentSubmitted || checkButton.hidden) return;
    const target = event.target;
    if (!target || target.tagName !== 'INPUT' || !inputHost.contains(target)) return;
    event.preventDefault();
    checkAnswer();
  }

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('keydown', onKeyDown);
  updateHintButton();
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    root.removeEventListener('keydown', onKeyDown);
    textReader?.destroy();
    inputRenderer.destroy();
    scratchpad?.destroy();
  };
}

export const createTrainerView = renderTrainer;
export default renderTrainer;

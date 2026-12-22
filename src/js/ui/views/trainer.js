import { runTask } from '../../engine/task-runner.js';
import { getGenerator } from '../../generators/math/index.js';
import { pluralize } from '../../generators/math/validators.js';
import { getBadgeDefinition } from '../../state/gamification.js';
import { createInputRenderer, isEmptyAnswer } from '../widgets/input-renderer.js';
import { createScratchpad } from '../widgets/scratchpad.js';
import {
  createElement,
  formatAnswer,
  hasNumberedSteps,
  makeTaskLink,
  resolveContainer,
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

function renderInvalidTask(root, taskNumber) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel');
  const numberLabel = Number.isInteger(taskNumber) ? `задания №${taskNumber}` : 'такого задания';
  panel.append(
    createElement(document, 'h1', '', 'Задание не найдено'),
    createElement(document, 'p', '', `В реестре нет ${numberLabel}. Выбирай номер от 1 до 11.`),
  );
  const link = createElement(document, 'a', 'primary-button', 'Вернуться на главную');
  link.href = '#/home';
  panel.append(link);
  root.append(panel);
}

export function renderTrainer(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  const taskNumber = Number(context.taskNumber ?? context.params?.taskNumber);
  const generator = getGenerator(taskNumber);
  if (!generator) {
    renderInvalidTask(root, taskNumber);
    return null;
  }
  const params = context.params ?? {};
  const initialSeed = validSeed(params.seed, Date.now() % 2147483647);
  const initialDifficulty = validDifficulty(params.difficulty);
  let task;
  try {
    task = generator.generate(initialSeed, initialDifficulty);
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
  const sessionId = `training_${taskNumber}_${task.seed}_${Date.now()}`;
  const isReview = params.review === '1' || params.review === 'true';
  const hasScratchpad = SCRATCHPAD_TASKS.has(taskNumber) || task.inputSchema?.scratchpad === true;

  /* Верхняя панель навигации и сложности */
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
  topbar.append(navigation, difficultyLabel);
  root.append(topbar);

  /* Карточка условия */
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
  taskCard.append(taskHeader, condition);
  if (task.visualSvg && taskNumber !== 5) {
    const visual = createElement(document, 'div', 'task-card__visual');
    visual.innerHTML = task.visualSvg;
    taskCard.append(visual);
  }
  root.append(taskCard);

  /* Карточка ответа */
  const answerPanel = createElement(document, 'section', 'panel trainer-answer');
  const answerHeader = createElement(document, 'div', 'trainer-answer__header');
  answerHeader.append(createElement(document, 'h2', '', 'Твой ответ'));
  const scratchpadHost = createElement(document, 'div', 'trainer-scratchpad');
  if (hasScratchpad) answerHeader.append(scratchpadHost);
  answerPanel.append(answerHeader);

  const inputHost = createElement(document, 'div', 'trainer-input');
  answerPanel.append(inputHost);

  const actions = createElement(document, 'div', 'trainer-actions');
  const checkButton = document.createElement('button');
  checkButton.type = 'button';
  checkButton.className = 'primary-button';
  checkButton.dataset.trainerAction = 'check';
  checkButton.textContent = 'Проверить';
  const hintButton = document.createElement('button');
  hintButton.type = 'button';
  hintButton.className = 'secondary-button';
  hintButton.dataset.trainerAction = 'hint';
  const nextLink = createElement(document, 'a', 'primary-button trainer-next-link', 'Следующая задача →');
  nextLink.hidden = true;
  nextLink.href = makeTaskLink(taskNumber, { seed: nextSeed(task.seed), difficulty: task.difficulty });
  actions.append(checkButton, hintButton, nextLink);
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
  root.append(answerPanel);

  const inputRenderer = createInputRenderer(inputHost, task);
  const scratchpad = hasScratchpad
    ? createScratchpad(scratchpadHost, { taskId: task.id, seed: task.seed })
    : null;
  let hintsUsed = 0;
  let result = null;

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
    hintButton.disabled = hintsUsed >= hints.length || Boolean(result);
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

  function showResult(answer, starsBefore) {
    const fullCorrect = result.isFullCorrect;
    const partial = result.points > 0 && !fullCorrect;
    feedback.className = `trainer-feedback trainer-feedback--${fullCorrect ? 'success' : partial ? 'partial' : 'error'}`;
    feedback.textContent = `${result.feedback} Баллы: ${pointsText(result.points, generator.meta.maxPoints)}.`;
    feedback.hidden = false;
    solution.replaceChildren();
    solution.append(
      createElement(document, 'h3', 'trainer-solution__title', 'Разбор решения'),
      createElement(
        document,
        'p',
        'trainer-solution__answer',
        `Эталонный ответ: ${formatAnswer(task.correctAnswer)}`,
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
    inputRenderer.showSolution(task, answer);
    checkButton.disabled = true;
    hintButton.disabled = true;
    difficultySelect.disabled = true;
    nextLink.hidden = false;
    showRewards(starsBefore);
  }

  function checkAnswer() {
    if (result) return;
    const answer = inputRenderer.getValue();
    if (isEmptyAnswer(answer)) {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = 'Сначала впиши ответ или построй фигуру на сетке.';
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
      const shouldReview = !preview.isFullCorrect;
      const canSave = Boolean(context.state && typeof context.save === 'function');
      result = runTask({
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
      if (canSave) {
        context.save();
        context.refreshHeader?.();
      }
      showResult(answer, starsBefore);
    } catch (error) {
      feedback.className = 'trainer-feedback trainer-feedback--error';
      feedback.textContent = `Не удалось проверить ответ: ${error.message ?? 'попробуй ещё раз.'}`;
      feedback.hidden = false;
    }
  }

  function onClick(event) {
    const button = event.target?.closest?.('[data-trainer-action]');
    if (!button || button.tagName !== 'BUTTON' || !root.contains(button)) return;
    if (button.dataset.trainerAction === 'hint' && !result) {
      const hints = Array.isArray(task.hints) ? task.hints : [];
      if (hintsUsed < hints.length) {
        hintsUsed += 1;
        renderHints();
      }
    }
    if (button.dataset.trainerAction === 'check') checkAnswer();
  }

  function onChange(event) {
    const select = event.target?.closest?.('select[data-trainer-action="difficulty"]');
    if (!select || !root.contains(select) || result) return;
    navigate(context, makeTaskLink(taskNumber, {
      seed: nextSeed(task.seed),
      difficulty: validDifficulty(select.value),
    }));
  }

  function onKeyDown(event) {
    if (event.key !== 'Enter' || result) return;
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
    inputRenderer.destroy();
    scratchpad?.destroy();
  };
}

export const createTrainerView = renderTrainer;
export default renderTrainer;

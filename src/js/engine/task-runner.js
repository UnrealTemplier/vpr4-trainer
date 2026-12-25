import {
  getSubject,
  getSubjects,
  hasSubject,
  isHardTaskId,
  subjectFromTaskId,
} from './subject-registry.js';
import { normalizeIntegerInput } from '../generators/math/validators.js';
import {
  addErrorToQueue,
  recordExamResult,
  recordTrainingResult,
} from '../state/mastery.js';
import {
  XP_REWARDS,
  awardXp,
  createGamificationState,
  toDateKey,
} from '../state/gamification.js';
import { createSkillsState } from '../state/mastery.js';

const TIME_PATTERN = /^(\d{1,2})\s*[:：]\s*(\d{1,2})$/;

function isGeneratedTask(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && ('correctAnswer' in value || 'promptHtml' in value));
}

function isNumericString(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  return normalized !== '' && Number.isFinite(Number(normalized));
}

function parseTimeString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = value.trim().match(TIME_PATTERN);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return { hours, minutes };
}

function formatTimeParts(parts) {
  return `${String(parts.hours).padStart(2, '0')}:${String(parts.minutes).padStart(2, '0')}`;
}

function normalizeTimeObject(value) {
  if (typeof value === 'string') {
    const parsed = parseTimeString(value);
    if (parsed) {
      return parsed;
    }
  }
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1439) {
    return { hours: Math.floor(value / 60), minutes: value % 60 };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  if (Number.isInteger(value.totalMinutes) && value.totalMinutes >= 0 && value.totalMinutes <= 1439) {
    return { hours: Math.floor(value.totalMinutes / 60), minutes: value.totalMinutes % 60 };
  }
  const hours = value.hours ?? value.hour ?? value.hh;
  const minutes = value.minutes ?? value.minute ?? value.mm;
  if (!Number.isInteger(hours) && !isNumericString(hours)) {
    return null;
  }
  if (!Number.isInteger(minutes) && !isNumericString(minutes)) {
    return null;
  }
  const normalizedHours = Number(hours);
  const normalizedMinutes = Number(minutes);
  if (normalizedHours < 0 || normalizedHours > 23 || normalizedMinutes < 0 || normalizedMinutes > 59) {
    return null;
  }
  return { hours: normalizedHours, minutes: normalizedMinutes };
}

function normalizeGeneric(value, widgetType) {
  if (value === undefined || value === null) {
    return null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeGeneric(item, widgetType));
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalizeGeneric(item, widgetType)]),
    );
  }
  if (widgetType === 'choice_or_text') {
    return typeof value === 'string' ? value.trim() : value;
  }
  if (widgetType === 'number_input') {
    return normalizeIntegerInput(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return isNumericString(trimmed) ? normalizeIntegerInput(trimmed) : trimmed;
  }
  return value;
}

export function normalizeUserInput(value, widgetType = 'number_input') {
  if (widgetType === 'time_input') {
    return normalizeTimeObject(value) ?? normalizeGeneric(value, 'number_input');
  }
  return normalizeGeneric(value, widgetType);
}

function normalizeTimeAnswer(value, reference) {
  if (typeof reference === 'number') {
    const parts = normalizeTimeObject(value);
    if (parts) {
      return parts.hours * 60 + parts.minutes;
    }
    return normalizeIntegerInput(value);
  }
  if (typeof reference === 'string') {
    const parts = normalizeTimeObject(value);
    if (parts) {
      return formatTimeParts(parts);
    }
    return typeof value === 'string' ? value.trim() : value;
  }
  if (reference && typeof reference === 'object' && !Array.isArray(reference)) {
    return normalizeTimeObject(value);
  }
  return normalizeUserInput(value, 'time_input');
}

function normalizeWithReference(value, reference, widgetType) {
  if (widgetType === 'time_input') {
    return normalizeTimeAnswer(value, reference);
  }
  if (Array.isArray(reference)) {
    if (!Array.isArray(value)) {
      return normalizeUserInput(value, widgetType);
    }
    return value.map((item, index) => normalizeWithReference(
      item,
      reference[Math.min(index, reference.length - 1)],
      widgetType,
    ));
  }
  if (reference && typeof reference === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return normalizeUserInput(value, widgetType);
    }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      normalizeWithReference(item, reference[key], widgetType),
    ]));
  }
  if (typeof reference === 'number') {
    if (value && typeof value === 'object' && !Array.isArray(value)
      && (widgetType === 'step_solution'
        || Object.prototype.hasOwnProperty.call(value, 'answer')
        || Object.prototype.hasOwnProperty.call(value, 'steps'))) {
      const rawAnswer = value.answer ?? value.value ?? value.finalAnswer ?? value.result ?? value.amount;
      const answer = rawAnswer === undefined ? null : normalizeIntegerInput(rawAnswer);
      const normalized = { ...value, answer };
      if (Array.isArray(value.steps)) {
        normalized.steps = value.steps.map((item) => {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            return normalizeIntegerInput(item.value ?? item.result ?? item.answer);
          }
          return normalizeIntegerInput(item);
        });
      }
      return normalized;
    }
    return normalizeIntegerInput(value);
  }
  if (typeof reference === 'string') {
    return typeof value === 'string' ? value.trim() : value;
  }
  return normalizeUserInput(value, widgetType);
}

export function normalizeAnswer(value, taskOrSchema = {}, widgetType) {
  const task = isGeneratedTask(taskOrSchema) ? taskOrSchema : null;
  const schema = task?.inputSchema
    ?? (taskOrSchema && typeof taskOrSchema === 'object' ? taskOrSchema.inputSchema : null)
    ?? {};
  const type = widgetType
    ?? task?.meta?.widgetType
    ?? task?.widgetType
    ?? schema.widgetType
    ?? taskOrSchema?.meta?.widgetType
    ?? taskOrSchema?.widgetType
    ?? 'auto';
  const reference = task ? task.correctAnswer : schema.correctAnswer;
  if (reference !== undefined && reference !== null) {
    return normalizeWithReference(value, reference, type);
  }
  return normalizeUserInput(value, type);
}

function defaultFeedback(points, maxPoints) {
  if (points === maxPoints) {
    return 'Ответ верный.';
  }
  if (points > 0) {
    return 'Частично верно. Посмотри разбор.';
  }
  return 'Ответ неверный. Посмотри разбор.';
}

export function evaluateTask(generator, secondArgument, thirdArgument, options = {}) {
  const resolvedGenerator = resolveGenerator(generator, options);
  let task;
  let userAnswer;
  if (isGeneratedTask(thirdArgument) && !isGeneratedTask(secondArgument)) {
    userAnswer = secondArgument;
    task = thirdArgument;
  } else {
    task = secondArgument;
    userAnswer = thirdArgument;
  }
  if (!isGeneratedTask(task)) {
    throw new TypeError('Для проверки нужен сгенерированный объект задачи.');
  }
  const widgetType = options.widgetType ?? resolvedGenerator.meta.widgetType;
  const normalizedAnswer = options.normalize === false
    ? userAnswer
    : normalizeAnswer(userAnswer, task, widgetType);
  const evaluation = resolvedGenerator.evaluate(normalizedAnswer, task);
  if (!evaluation || typeof evaluation !== 'object') {
    throw new TypeError('Метод evaluate() должен вернуть объект с результатом.');
  }
  const maxPoints = resolvedGenerator.meta.maxPoints;
  if (!Number.isInteger(evaluation.points) || evaluation.points < 0 || evaluation.points > maxPoints) {
    throw new RangeError(`Результат evaluate() должен содержать баллы от 0 до ${maxPoints}.`);
  }
  if (typeof evaluation.isFullCorrect !== 'boolean') {
    throw new TypeError('В результате evaluate() должно быть логическое поле isFullCorrect.');
  }
  if (evaluation.isFullCorrect !== (evaluation.points === maxPoints)) {
    throw new Error('Поля points и isFullCorrect в результате evaluate() противоречат друг другу.');
  }
  return {
    ...evaluation,
    feedback: evaluation.feedback ?? defaultFeedback(evaluation.points, maxPoints),
    normalizedAnswer,
  };
}

function ensureState(state, now) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('Для сохранения результата нужно передать объект состояния.');
  }
  if (!state.gamification) {
    state.gamification = createGamificationState(now);
  }
  if (!state.skills) {
    state.skills = createSkillsState();
  }
  if (!Array.isArray(state.errorQueue)) {
    state.errorQueue = [];
  }
  return state;
}

function makeBadgeContext(state, taskId, correct) {
  const masteryLevels = Object.fromEntries(
    Object.entries(state.skills ?? {}).map(([id, skill]) => [id, skill?.masteryLevel ?? 0]),
  );
  return {
    subject: subjectFromTaskId(taskId) ?? 'math',
    tasksSolved: correct ? 1 : 0,
    correctWithoutHintsStreak: Math.max(
      Number(state.gamification?.noHintStreak) || 0,
      Number(state.skills?.[taskId]?.noHintStreak) || 0,
    ),
    errorQueueCleared: Number(state.gamification?.errorQueueClearedCount ?? state.errorQueueClearedCount) || 0,
    streak: state.gamification?.streak?.current ?? 0,
    masteryLevels,
    task11Correct: state.skills?.math_11?.correct ?? 0,
    rus04Streak: Math.max(
      Number(state.skills?.rus_04?.controlStreak) || 0,
      Number(state.skills?.rus_04?.noHintStreak) || 0,
    ),
    dictationFullScore: taskId === 'rus_01' && correct,
  };
}

function applyStateResult(state, generator, task, evaluation, options) {
  ensureState(state, options.now);
  const taskId = generator.meta.id;
  const correct = evaluation.isFullCorrect;
  const needsManualReview = evaluation.needsManualReview === true;
  const hintsUsed = options.hintsUsed;
  const fullAnswerShown = options.fullAnswerShown;
  const clearedBefore = Number(state.gamification.errorQueueClearedCount) || 0;
  const existingErrorEntry = state.errorQueue.find((entry) => entry.taskId === taskId) ?? null;
  const hadErrorEntry = Boolean(existingErrorEntry);
  const previousFixesCount = Number(existingErrorEntry?.fixesCount) || 0;
  const record = {
    correct,
    score: evaluation.points,
    maxPoints: generator.meta.maxPoints,
    hintsUsed,
    fullAnswerShown,
    date: options.now,
    seed: task.seed ?? options.seed,
    subType: task.subType ?? '',
    sessionId: options.sessionId,
  };

  // Ручная работа ещё не оценена: не засчитываем ошибку и не обнуляем серию.
  if (!needsManualReview) {
    if (options.mode === 'exam') {
      recordExamResult(state, taskId, record);
    } else {
      recordTrainingResult(state, taskId, record);
      if (!correct) {
        addErrorToQueue(state, taskId, {
          seed: task.seed ?? options.seed,
          subType: task.subType ?? '',
          failedAt: toDateKey(options.now),
          fixesCount: 0,
        });
      }
    }
  }
  const errorCleared = (Number(state.gamification.errorQueueClearedCount) || 0) > clearedBefore;
  let errorFixStatus = null;
  if (!needsManualReview && hadErrorEntry) {
    if (errorCleared) {
      errorFixStatus = 'cleared';
    } else if (!correct) {
      errorFixStatus = 'reset';
    } else {
      const updatedEntry = state.errorQueue.find((entry) => entry.taskId === taskId);
      const nextFixesCount = Number(updatedEntry?.fixesCount) || 0;
      errorFixStatus = nextFixesCount > previousFixesCount ? 'first_fix' : 'already_fixed_today';
    }
  }
  if (!needsManualReview) {
    state.gamification.noHintStreak = correct && hintsUsed === 0
      ? (Number(state.gamification.noHintStreak) || 0) + 1
      : 0;
  }
  const previousBadges = new Set(state.gamification.badges ?? []);
  let xpAwarded = 0;
  if (!needsManualReview && options.grantXp !== false && correct) {
    if (hintsUsed === 0) {
      const isHardTask = options.hardBonus !== false && isHardTaskId(taskId);
      xpAwarded = isHardTask ? XP_REWARDS.hardTaskWithoutHints : XP_REWARDS.correctWithoutHints;
    } else {
      xpAwarded = XP_REWARDS.correctWithHints;
    }
    if (errorCleared) {
      xpAwarded += XP_REWARDS.errorWork;
    }
  } else if (!needsManualReview && options.grantXp !== false && options.review === true && !correct) {
    xpAwarded = XP_REWARDS.incorrectWithReview;
  }
  if (xpAwarded > 0) {
    awardXp(state, xpAwarded, {
      now: options.now,
      context: makeBadgeContext(state, taskId, correct),
    });
  }
  const badgesAwarded = (state.gamification.badges ?? []).filter((badge) => !previousBadges.has(badge));
  return {
    xpAwarded,
    badgesAwarded,
    masteryLevel: state.skills?.[taskId]?.masteryLevel ?? null,
    errorFixStatus,
  };
}

export function resolveGenerator(generatorOrNumber, options = {}) {
  if (generatorOrNumber && typeof generatorOrNumber.generate === 'function'
    && typeof generatorOrNumber.evaluate === 'function') {
    return generatorOrNumber;
  }
  const descriptor = generatorOrNumber && typeof generatorOrNumber === 'object'
    && !Array.isArray(generatorOrNumber) ? generatorOrNumber : null;
  const subject = options.subject ?? descriptor?.subject ?? null;
  let value = descriptor
    ? (descriptor.taskId ?? descriptor.id ?? descriptor.taskNumber)
    : generatorOrNumber;
  if (typeof value === 'string') {
    const qualified = value.match(/^([a-z0-9_-]+):(\d+)$/i);
    if (qualified && hasSubject(qualified[1])) {
      return resolveGenerator(Number(qualified[2]), { ...options, subject: qualified[1] });
    }
    if (qualified) {
      throw new Error(`Предмет «${qualified[1]}» не поддерживается.`);
    }
  }
  if (subject && !hasSubject(subject)) {
    throw new Error(`Предмет «${subject}» не поддерживается.`);
  }
  const inferredSubject = typeof value === 'string' ? subjectFromTaskId(value) : null;
  if (subject) {
    if (inferredSubject && inferredSubject !== subject) {
      throw new Error(`Генератор «${value}» не зарегистрирован для предмета ${subject}.`);
    }
    const generator = getSubject(subject)?.getGenerator(value);
    if (generator) {
      return generator;
    }
  } else if (inferredSubject) {
    const generator = getSubject(inferredSubject)?.getGenerator(value);
    if (generator) {
      return generator;
    }
  } else {
    for (const entry of getSubjects()) {
      const generator = entry.getGenerator(value);
      if (generator) {
        return generator;
      }
    }
  }
  throw new Error(`Генератор «${String(value ?? '')}» не зарегистрирован${subject ? ` для предмета ${subject}` : ''}.`);
}

export function runTask(options = {}) {
  const generator = resolveGenerator(
    options.generator ?? options.taskId ?? options.taskNumber,
    { subject: options.subject },
  );
  const seed = options.seed ?? 1;
  const difficulty = options.difficulty ?? 2;
  const suppliedOptions = options.generateOptions && typeof options.generateOptions === 'object'
    ? options.generateOptions
    : {};
  const generateOptions = {
    ...suppliedOptions,
    ...(options.mode === 'exam' || options.mode === 'training' ? { mode: options.mode } : {}),
    ...(options.variant !== undefined ? { variant: options.variant } : {}),
    ...(options.variantId !== undefined && options.variant === undefined ? { variant: options.variantId } : {}),
    ...(options.item !== undefined ? { item: options.item } : {}),
  };
  const task = options.task ?? generator.generate(seed, difficulty, generateOptions);
  if (!isGeneratedTask(task)) {
    throw new TypeError('Метод generate() должен вернуть объект задачи.');
  }
  const taskDifficulty = task.difficulty ?? difficulty;
  const hintsUsed = Number.isInteger(options.hintsUsed)
    ? Math.max(0, options.hintsUsed)
    : (Array.isArray(options.hints) ? options.hints.length : 0);
  const evaluation = evaluateTask(generator, task, options.userAnswer ?? null, {
    widgetType: generator.meta.widgetType,
    normalize: options.normalize,
  });
  const result = {
    ...evaluation,
    task,
    seed: task.seed ?? seed,
    difficulty: taskDifficulty,
    hintsUsed,
    fullAnswerShown: Boolean(options.fullAnswerShown),
    correct: evaluation.isFullCorrect,
  };
  if (options.state && options.updateState !== false) {
    result.stateUpdate = applyStateResult(stateOrThrow(options.state), generator, task, evaluation, {
      ...options,
      seed,
      difficulty: taskDifficulty,
      hintsUsed,
      fullAnswerShown: result.fullAnswerShown,
      mode: options.mode === 'exam' ? 'exam' : 'training',
      now: options.now ?? new Date(),
      sessionId: options.sessionId ?? 'default-session',
    });
  }
  return result;
}

function stateOrThrow(state) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('Для сохранения результата нужно передать объект состояния.');
  }
  return state;
}

export class TaskRunner {
  constructor(options = {}) {
    const settings = (options && typeof options.generate === 'function' ? { generator: options } : options) ?? {};
    this.subject = settings.subject ?? null;
    const generatorSource = settings.generator ?? settings.taskId ?? settings.taskNumber;
    this.generator = generatorSource !== undefined && generatorSource !== null
      ? resolveGenerator(generatorSource, { subject: this.subject })
      : null;
    this.state = settings.state ?? null;
    this.mode = settings.mode === 'exam' ? 'exam' : 'training';
    this.now = settings.now ?? new Date();
    this.sessionId = settings.sessionId ?? 'default-session';
    this.generateOptions = settings.generateOptions && typeof settings.generateOptions === 'object'
      ? { ...settings.generateOptions }
      : {};
    this.variant = settings.variant ?? settings.variantId;
    this.item = settings.item;
    this.task = null;
    this.seed = 1;
    this.difficulty = 2;
    this.hintsUsed = 0;
    this.lastResult = null;
  }

  start(seed = 1, difficulty = 2, options = {}) {
    if (seed && typeof seed === 'object') {
      options = { ...seed, ...options };
      difficulty = seed.difficulty ?? difficulty;
      seed = seed.seed ?? 1;
    }
    if (!this.generator) {
      throw new Error('Сначала передай генератор в конструктор TaskRunner.');
    }
    const suppliedOptions = options.generateOptions && typeof options.generateOptions === 'object'
      ? options.generateOptions
      : {};
    const generateOptions = {
      ...this.generateOptions,
      ...suppliedOptions,
      mode: options.mode ?? this.mode,
      ...(this.variant !== undefined || options.variant !== undefined || options.variantId !== undefined
        ? { variant: options.variant ?? options.variantId ?? this.variant }
        : {}),
      ...(this.item !== undefined || options.item !== undefined ? { item: options.item ?? this.item } : {}),
    };
    this.task = this.generator.generate(seed, difficulty, generateOptions);
    this.seed = this.task?.seed ?? seed;
    this.difficulty = this.task?.difficulty ?? difficulty;
    this.hintsUsed = 0;
    this.lastResult = null;
    return this.task;
  }

  useHint() {
    if (!this.task) {
      throw new Error('Сначала создай задачу методом start().');
    }
    const hints = Array.isArray(this.task.hints) ? this.task.hints : [];
    if (this.hintsUsed >= hints.length) {
      return null;
    }
    const hint = hints[this.hintsUsed];
    this.hintsUsed += 1;
    return hint;
  }

  check(userAnswer, options = {}) {
    if (!this.task) {
      this.start(options.seed ?? 1, options.difficulty ?? 2, {
        generateOptions: options.generateOptions,
        variant: options.variant ?? options.variantId,
        item: options.item,
        mode: options.mode,
      });
    }
    this.lastResult = runTask({
      generator: this.generator,
      task: this.task,
      userAnswer,
      state: this.state,
      mode: options.mode ?? this.mode,
      hintsUsed: options.hintsUsed ?? this.hintsUsed,
      fullAnswerShown: options.fullAnswerShown,
      review: options.review,
      hardBonus: options.hardBonus,
      grantXp: options.grantXp,
      updateState: options.updateState,
      now: options.now ?? this.now,
      sessionId: options.sessionId ?? this.sessionId,
      seed: this.task.seed ?? this.seed,
      difficulty: this.task.difficulty ?? this.difficulty,
    });
    return this.lastResult;
  }

  evaluate(userAnswer, options = {}) {
    return this.check(userAnswer, options);
  }
}

export function createTaskRunner(options = {}) {
  return new TaskRunner(options);
}

export const runGeneratorTask = runTask;
export const normalizeUserAnswer = normalizeAnswer;
export const checkTaskAnswer = evaluateTask;

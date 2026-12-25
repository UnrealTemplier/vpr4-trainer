import { getGenerator } from '../generators/math/index.js';
import { getRussianGenerator } from '../generators/russian/index.js';
import { calculateExamScore, getRussianPartConfig } from './exam-builder.js';

function dateValue(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректная дата сессии экзамена.');
  }
  return date;
}

function taskDescriptor(task, index) {
  const generated = task?.task && typeof task.task === 'object' ? task.task : task;
  const taskId = task?.taskId ?? generated?.id;
  const number = Number.isInteger(task?.number)
    ? task.number
    : (Number.isInteger(generated?.taskNumber) ? generated.taskNumber : index + 1);
  const seed = Number.isFinite(task?.seed) ? task.seed : generated?.seed;
  if (typeof taskId !== 'string' || !taskId || !Number.isFinite(seed)) {
    throw new TypeError('В варианте экзамена есть задание без идентификатора или seed.');
  }
  const difficulty = [1, 2, 3].includes(task?.difficulty)
    ? task.difficulty
    : ([1, 2, 3].includes(generated?.difficulty) ? generated.difficulty : 2);
  const subject = task?.subject ?? generated?.subject
    ?? (String(taskId).startsWith('rus_') ? 'russian' : 'math');
  const part = task?.part ?? generated?.part ?? null;
  const variantId = task?.variantId ?? generated?.variantId ?? null;
  const descriptor = {
    taskId,
    number,
    title: task?.title ?? generated?.title ?? '',
    maxPoints: Number.isInteger(task?.maxPoints)
      ? task.maxPoints
      : (Number.isInteger(generated?.maxPoints) ? generated.maxPoints : 1),
    seed,
    difficulty,
    subType: task?.subType ?? generated?.subType ?? '',
    subject,
    part,
    variantId,
  };
  if (typeof task?.checkType === 'string' || typeof generated?.checkType === 'string') {
    descriptor.checkType = task?.checkType ?? generated.checkType;
  }
  if (typeof task?.widgetType === 'string' || typeof generated?.widgetType === 'string') {
    descriptor.widgetType = task?.widgetType ?? generated.widgetType;
  }
  return descriptor;
}

export function createExamSession(variant, now = new Date(), options = {}) {
  if (!variant || !Array.isArray(variant.tasks) || variant.tasks.length === 0) {
    throw new TypeError('Для создания сессии нужен вариант с заданиями.');
  }
  const start = dateValue(now);
  const durationMinutes = Number.isFinite(variant.durationMinutes) ? variant.durationMinutes : 45;
  const durationSec = Math.max(0, Math.round(durationMinutes * 60));
  const tasks = variant.tasks.map(taskDescriptor);
  const maxScore = Number.isInteger(variant.maxScore)
    ? variant.maxScore
    : tasks.reduce((sum, task) => sum + task.maxPoints, 0);
  const subject = variant.subject
    ?? (tasks.some((task) => String(task.taskId).startsWith('rus_')) ? 'russian' : 'math');
  const part = variant.part ?? null;
  const variantId = variant.variantId
    ?? tasks.find((task) => typeof task.variantId === 'string')?.variantId
    ?? null;
  const answers = options.answers && typeof options.answers === 'object' && !Array.isArray(options.answers)
    ? { ...options.answers }
    : {};
  const dictationDone = variant.dictationDone === true
    || options.dictationDone === true
    || (subject === 'russian' && part === 'part1' && answers.rus_01?.completed === true);
  let thresholds = [];
  if (subject === 'russian' && part && variant.config?.parts) {
    thresholds = getRussianPartConfig(variant.config, part).gradeThresholds.map((threshold) => ({
      grade: threshold.grade,
      minPoints: threshold.minPoints,
      maxPoints: threshold.maxPoints,
    }));
  } else if (Array.isArray(variant.config?.gradeThresholds)) {
    thresholds = variant.config.gradeThresholds.map((threshold) => ({
      grade: threshold.grade,
      minPoints: threshold.minPoints,
      maxPoints: threshold.maxPoints,
    }));
  }
  return {
    id: options.id ?? variant.id ?? `exam_${variant.seed ?? start.getTime()}`,
    seed: Number.isFinite(variant.seed) ? variant.seed : start.getTime(),
    startedAt: start.toISOString(),
    endsAt: new Date(start.getTime() + durationSec * 1000).toISOString(),
    durationSec,
    currentTaskNumber: tasks[0].number,
    tasks,
    answers,
    flagged: Array.isArray(options.flagged) ? [...options.flagged] : [],
    maxScore,
    gradeThresholds: thresholds,
    subject,
    part,
    variantId,
    dictationDone,
    highlights: Array.isArray(options.highlights)
      ? [...options.highlights]
      : (Array.isArray(variant.highlights) ? [...variant.highlights] : []),
    config: variant.config ?? null,
    status: 'in_progress',
  };
}

export function getExamRemainingSeconds(session, now = new Date()) {
  if (!session || typeof session.endsAt !== 'string') {
    throw new TypeError('В сессии экзамена отсутствует время завершения.');
  }
  const end = dateValue(session.endsAt).getTime();
  const current = dateValue(now).getTime();
  return Math.max(0, Math.ceil((end - current) / 1000));
}

export function getExamElapsedSeconds(session, now = new Date()) {
  if (!session || typeof session.startedAt !== 'string') {
    throw new TypeError('В сессии экзамена отсутствует время начала.');
  }
  const start = dateValue(session.startedAt).getTime();
  const current = dateValue(now).getTime();
  const elapsed = Math.max(0, Math.floor((current - start) / 1000));
  const maximum = Number.isInteger(session.durationSec) && session.durationSec >= 0
    ? session.durationSec
    : Number.POSITIVE_INFINITY;
  return Math.min(elapsed, maximum);
}

export function formatExamTime(value) {
  const seconds = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

export function generateSessionTasks(session) {
  if (!session || !Array.isArray(session.tasks) || session.tasks.length === 0) {
    throw new TypeError('В сессии экзамена нет заданий.');
  }
  let sharedVariantId = session.variantId
    ?? session.tasks.find((task) => typeof task.variantId === 'string')?.variantId
    ?? null;
  return session.tasks.map((descriptor, index) => {
    const russian = session.subject === 'russian'
      || descriptor.subject === 'russian'
      || String(descriptor.taskId).startsWith('rus_');
    const generator = russian
      ? (getRussianGenerator(descriptor.taskId) ?? getRussianGenerator(descriptor.number))
      : (getGenerator(descriptor.number) ?? getGenerator(descriptor.taskId));
    if (!generator) {
      throw new Error(`Генератор задания №${descriptor.number ?? index + 1} не зарегистрирован.`);
    }
    const variantId = descriptor.variantId ?? sharedVariantId;
    const generated = generator.generate(descriptor.seed, descriptor.difficulty, russian
      ? { mode: 'exam', variant: variantId ?? undefined }
      : {});
    if (generated.id !== generator.meta.id) {
      throw new Error(`Генератор ${generator.meta.id} вернул некорректную задачу.`);
    }
    if (russian && !sharedVariantId && generated.variantId) sharedVariantId = generated.variantId;
    return {
      ...generated,
      taskId: descriptor.taskId ?? generated.id,
      number: descriptor.number ?? generator.meta.taskNumber,
      title: descriptor.title || generator.meta.title,
      maxPoints: descriptor.maxPoints ?? generator.meta.maxPoints,
      seed: generated.seed,
      difficulty: generated.difficulty,
      subject: descriptor.subject ?? generated.subject ?? (russian ? 'russian' : 'math'),
      part: descriptor.part ?? generated.part ?? session.part ?? null,
      variantId: descriptor.variantId ?? generated.variantId ?? sharedVariantId ?? null,
      checkType: descriptor.checkType ?? generated.checkType ?? generator.meta.checkType,
      widgetType: descriptor.widgetType ?? generated.widgetType ?? generator.meta.widgetType,
      task: generated,
    };
  });
}

export function scoreExamSession(session, perTask = {}) {
  if (!session || !Array.isArray(session.tasks)) {
    throw new TypeError('Для подсчёта экзамена нужна сессия с заданиями.');
  }
  let config = session.config;
  if (session.subject === 'russian' && session.part && config?.parts) {
    config = getRussianPartConfig(config, session.part);
  }
  if (!config) {
    config = {
      topics: session.tasks.map((task) => ({
        taskId: task.taskId,
        number: task.number,
        title: task.title,
        maxPoints: task.maxPoints,
      })),
      exam: { totalMaxPoints: session.maxScore },
      gradeThresholds: session.gradeThresholds,
    };
  }
  return calculateExamScore(perTask, config);
}

export const createExamVariantSession = createExamSession;
export const getRemainingExamTime = getExamRemainingSeconds;

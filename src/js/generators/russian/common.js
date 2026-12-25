import {
  getDrillsBank,
  getPart1Variants,
  getPart2Variants,
  sampleUnique,
} from '../../engine/russian-bank.js';
import { attachTaskPassport } from '../../engine/task-passport.js';

export function normalizeDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

export function getMode(options = {}) {
  return options?.mode === 'exam' ? 'exam' : 'training';
}

export function clone(value) {
  if (Array.isArray(value)) {
    return value.map((item) => clone(item));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clone(item)]));
  }
  return value;
}

export function escapeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

export function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/ё/g, 'е') : '';
}

export function normalizeLabel(value) {
  return normalizeText(value);
}

export function normalizeSet(values) {
  if (!Array.isArray(values)) {
    return null;
  }
  const result = new Set();
  for (const value of values) {
    if (typeof value !== 'string') {
      return null;
    }
    const normalized = normalizeText(value);
    if (!normalized) {
      return null;
    }
    result.add(normalized);
  }
  return result;
}

export function setsEqual(first, second) {
  if (!(first instanceof Set) || !(second instanceof Set) || first.size !== second.size) {
    return false;
  }
  for (const value of first) {
    if (!second.has(value)) {
      return false;
    }
  }
  return true;
}

export function sampleOne(items, seed, salt) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error(`Для тренировки не найдено записей: ${salt}.`);
  }
  return sampleUnique(items, 1, seed, salt)[0];
}

export function selectVariant(part, seed, options = {}) {
  const mode = getMode(options);
  const supplied = options?.variant;
  let variant = null;
  if (supplied && typeof supplied === 'object') {
    variant = supplied;
  } else {
    const variants = part === 1
      ? getPart1Variants({ verifiedOnly: false })
      : getPart2Variants({ verifiedOnly: false });
    if (typeof supplied === 'string') {
      variant = variants.find((item) => item?.id === supplied) ?? null;
      if (!variant) {
        throw new Error(`Вариант ${supplied} не найден в банке.`);
      }
    } else if (!supplied) {
      const available = part === 1
        ? getPart1Variants({ verifiedOnly: mode === 'exam' })
        : getPart2Variants({ verifiedOnly: mode === 'exam' });
      variant = sampleOne(available, seed, `variant-part${part}`);
    }
  }
  if (mode === 'exam' && variant?.verified !== true) {
    throw new Error('В боевом режиме можно использовать только верифицированный вариант.');
  }
  if (!variant) {
    throw new Error('Не удалось выбрать вариант задания.');
  }
  return variant;
}

export function getPart2Source(taskId, seed, options = {}) {
  const mode = getMode(options);
  const hasSuppliedVariant = options?.variant !== undefined && options?.variant !== null;
  if (!hasSuppliedVariant && mode !== 'exam') {
    return null;
  }
  const variant = selectVariant(2, seed, options);
  const source = variant?.tasks?.[taskId];
  if (!source) {
    throw new Error(`В варианте ${variant.id} нет задания ${taskId}.`);
  }
  return { source, variant };
}

export function getTextSource(taskId, seed, options = {}) {
  const variant = selectVariant(2, seed, options);
  const source = variant?.tasks?.[taskId];
  if (!source) {
    throw new Error(`В варианте ${variant.id} нет задания ${taskId}.`);
  }
  return { source, variant };
}

export function getDrillSource(taskId, seed, options = {}) {
  const drills = getDrillsBank({ verifiedOnly: false });
  let items;
  if (taskId === 'rus_04') {
    items = drills.stressWords;
  } else if (taskId === 'rus_05') {
    items = drills.phoneticSentences;
  } else if (taskId === 'rus_10') {
    items = drills.lexicalPairs;
  } else if (taskId === 'rus_11') {
    items = drills.morphemeWords;
  } else if (['rus_12', 'rus_13', 'rus_14'].includes(taskId)) {
    items = drills.morphologyItems.filter((item) => item?.taskType === taskId);
  } else {
    throw new Error(`Для задания ${taskId} не предусмотрен словарный источник.`);
  }
  if (taskId === 'rus_04') {
    const supplied = options?.item;
    const words = supplied
      ? (Array.isArray(supplied) ? supplied : supplied?.words)
      : sampleUnique(items, 4, seed, taskId);
    if (!Array.isArray(words) || words.length !== 4) {
      throw new Error('Для задания rus_04 нужно ровно четыре слова.');
    }
    return { source: { words: clone(words) }, variant: null };
  }
  const source = options?.item ?? sampleOne(items, seed, taskId);
  return { source: clone(source), variant: null };
}

export function getDrillOrExamSource(taskId, seed, options = {}) {
  const hasSuppliedVariant = options?.variant !== undefined && options?.variant !== null;
  if (hasSuppliedVariant || getMode(options) === 'exam') {
    return getPart2Source(taskId, seed, options);
  }
  return getDrillSource(taskId, seed, options);
}

export function createTask({
  id,
  seed,
  difficulty = 2,
  options = {},
  prompt,
  widgetType,
  checkType = 'auto',
  maxPoints,
  correctAnswer,
  hints = [],
  solutionSteps = [],
  fields = [],
  meta = null,
  extra = {},
}) {
  const numberMatch = String(id ?? '').match(/(\d+)$/);
  const passportMeta = meta ?? {
    subject: 'russian',
    vprYear: 2027,
    taskNumber: numberMatch ? Number(numberMatch[1]) : 0,
    maxPoints,
    codifierTopic: extra.codifierTopic ?? '',
  };
  const task = attachTaskPassport({
    id,
    seed,
    difficulty: normalizeDifficulty(difficulty),
    subType: extra.subType ?? '',
    mode: getMode(options),
    prompt: String(prompt ?? ''),
    promptHtml: `<p>${escapeHtml(prompt)}</p>`,
    visualSvg: null,
    widgetType,
    checkType,
    maxPoints,
    inputSchema: { widgetType, fields: clone(fields) },
    correctAnswer: clone(correctAnswer),
    hints: clone(hints).filter((item) => typeof item === 'string' && item.length > 0),
    solutionSteps: clone(solutionSteps).filter((item) => typeof item === 'string' && item.length > 0),
  }, passportMeta);
  for (const [key, value] of Object.entries(extra)) {
    if (key !== 'subType') {
      task[key] = clone(value);
    }
  }
  return task;
}

export function makeEvaluation(points, maxPoints, feedback, extra = {}) {
  return {
    points,
    isFullCorrect: points === maxPoints,
    feedback,
    ...extra,
  };
}

export function makeManualEvaluation(feedback, extra = {}) {
  return {
    points: 0,
    isFullCorrect: false,
    needsManualReview: true,
    canEscalate: false,
    feedback,
    ...extra,
  };
}

export function parsePlanItems(text) {
  if (typeof text !== 'string') {
    return [];
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\d+\s*[.)]\s*/, '').trim())
    .filter((line) => line.length > 0);
}

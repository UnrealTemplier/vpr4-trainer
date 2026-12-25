import { getSubject, subjectFromTaskId } from './subject-registry.js';
import {
  getPart1Variants,
  getPart2Variants,
  sampleUnique,
} from './russian-bank.js';
import { createRng, hashSeed } from './rng.js';

function validateExamConfig(config) {
  if (!config || typeof config !== 'object' || !Array.isArray(config.topics)) {
    throw new TypeError('Конфиг экзамена должен содержать массив topics.');
  }
  if (config.topics.length === 0) {
    throw new RangeError('В конфиге экзамена нет заданий.');
  }
  const taskIds = new Set();
  const numbers = new Set();
  let pointsSum = 0;
  for (const topic of config.topics) {
    if (!topic || typeof topic.taskId !== 'string' || !topic.taskId) {
      throw new TypeError('Каждое задание конфига должно иметь taskId.');
    }
    if (!Number.isInteger(topic.number) || topic.number < 1) {
      throw new RangeError(`У задания ${topic.taskId} некорректный номер.`);
    }
    if (!Number.isInteger(topic.maxPoints) || topic.maxPoints <= 0) {
      throw new RangeError(`У задания ${topic.taskId} некорректное максимальное число баллов.`);
    }
    if (taskIds.has(topic.taskId) || numbers.has(topic.number)) {
      throw new Error(`Задание ${topic.taskId} указано в конфиге более одного раза.`);
    }
    taskIds.add(topic.taskId);
    numbers.add(topic.number);
    pointsSum += topic.maxPoints;
  }
  const exam = config.exam && typeof config.exam === 'object' ? config.exam : {};
  const totalMaxPoints = exam.totalMaxPoints ?? pointsSum;
  if (!Number.isInteger(totalMaxPoints) || totalMaxPoints !== pointsSum) {
    throw new RangeError('Сумма баллов заданий не совпадает с totalMaxPoints в конфиге.');
  }
  if (!Array.isArray(config.gradeThresholds) || config.gradeThresholds.length === 0) {
    throw new TypeError('В конфиге экзамена должна быть шкала gradeThresholds.');
  }
  const ranges = config.gradeThresholds.map((threshold) => ({
    grade: threshold?.grade,
    minPoints: threshold?.minPoints,
    maxPoints: threshold?.maxPoints,
  }));
  for (const range of ranges) {
    if (![2, 3, 4, 5].includes(range.grade)
      || !Number.isInteger(range.minPoints) || !Number.isInteger(range.maxPoints)
      || range.minPoints < 0 || range.maxPoints > totalMaxPoints
      || range.minPoints > range.maxPoints) {
      throw new RangeError('Шкала оценок содержит некорректный диапазон баллов.');
    }
  }
  const sortedRanges = [...ranges].sort((first, second) => first.minPoints - second.minPoints);
  let expectedMinimum = 0;
  for (const range of sortedRanges) {
    if (range.minPoints !== expectedMinimum) {
      throw new RangeError('Диапазоны шкалы оценок должны покрывать все баллы без пропусков.');
    }
    expectedMinimum = range.maxPoints + 1;
  }
  if (expectedMinimum !== totalMaxPoints + 1) {
    throw new RangeError('Шкала оценок не покрывает максимальное число баллов.');
  }
  return {
    ...config,
    exam: { ...exam, totalMaxPoints },
  };
}

function thresholdsFrom(configOrThresholds) {
  if (Array.isArray(configOrThresholds)) {
    return configOrThresholds;
  }
  return configOrThresholds?.gradeThresholds;
}

function maximumFrom(configOrThresholds) {
  if (Array.isArray(configOrThresholds)) {
    return Math.max(...configOrThresholds.map((threshold) => threshold.maxPoints));
  }
  if (Number.isInteger(configOrThresholds?.exam?.totalMaxPoints)) {
    return configOrThresholds.exam.totalMaxPoints;
  }
  if (Array.isArray(configOrThresholds?.topics)) {
    return configOrThresholds.topics.reduce((sum, topic) => sum + topic.maxPoints, 0);
  }
  const thresholds = thresholdsFrom(configOrThresholds);
  return thresholds?.length ? Math.max(...thresholds.map((threshold) => threshold.maxPoints)) : 0;
}

export function calculateGrade(primaryScore, configOrThresholds) {
  if (!Number.isInteger(primaryScore) || primaryScore < 0) {
    throw new RangeError('Первичные баллы должны быть целым неотрицательным числом.');
  }
  const maximum = maximumFrom(configOrThresholds);
  if (primaryScore > maximum) {
    throw new RangeError(`Первичных баллов не может быть больше ${maximum}.`);
  }
  const thresholds = thresholdsFrom(configOrThresholds);
  if (!Array.isArray(thresholds)) {
    throw new TypeError('Не передана шкала оценок.');
  }
  const threshold = thresholds.find((item) => primaryScore >= item.minPoints && primaryScore <= item.maxPoints);
  if (!threshold) {
    throw new RangeError(`Для ${primaryScore} баллов не найдена школьная оценка.`);
  }
  return threshold.grade;
}

export function calculateExamScore(perTask = {}, config) {
  const validConfig = validateExamConfig(config);
  if (!perTask || typeof perTask !== 'object' || Array.isArray(perTask)) {
    throw new TypeError('Результаты по заданиям должны быть объектом.');
  }
  const normalized = {};
  let primaryScore = 0;
  for (const topic of validConfig.topics) {
    const rawScore = perTask[topic.taskId] ?? perTask[topic.number] ?? 0;
    const score = rawScore === null || rawScore === undefined ? 0 : rawScore;
    if (!Number.isInteger(score) || score < 0 || score > topic.maxPoints) {
      throw new RangeError(`Для задания ${topic.taskId} указано недопустимое число баллов.`);
    }
    normalized[topic.taskId] = score;
    primaryScore += score;
  }
  const maxScore = validConfig.exam.totalMaxPoints;
  return {
    primaryScore,
    maxScore,
    grade: calculateGrade(primaryScore, validConfig),
    perTask: normalized,
  };
}

function findGenerator(topic, options) {
  const source = options.generators ?? options.registry;
  if (source === undefined || source === null) {
    const subject = options.subject ?? subjectFromTaskId(topic.taskId) ?? 'math';
    const subjectDescriptor = getSubject(subject);
    if (!subjectDescriptor) {
      return null;
    }
    return subjectDescriptor.getGenerator(topic.taskId) ?? subjectDescriptor.getGenerator(topic.number) ?? null;
  }
  if (source instanceof Map) {
    return source.get(topic.number) ?? source.get(topic.taskId) ?? null;
  }
  if (typeof source === 'object' && !Array.isArray(source) && typeof source[Symbol.iterator] !== 'function') {
    return source[topic.number] ?? source[topic.taskId] ?? null;
  }
  if (typeof source[Symbol.iterator] === 'function') {
    for (const generator of source) {
      if (generator?.meta?.taskNumber === topic.number || generator?.meta?.id === topic.taskId) {
        return generator;
      }
    }
  }
  return null;
}

function normalizeBuildArguments(configOrOptions, seed, options) {
  if ((typeof configOrOptions === 'number' || typeof configOrOptions === 'string')
    && seed && typeof seed === 'object' && Array.isArray(seed.topics)) {
    return { config: seed, seed: configOrOptions, options };
  }
  if (configOrOptions && typeof configOrOptions === 'object' && configOrOptions.config) {
    return {
      config: configOrOptions.config,
      seed: configOrOptions.seed ?? seed,
      options: { ...configOrOptions, ...options },
    };
  }
  if (seed && typeof seed === 'object' && !Array.isArray(seed.topics)) {
    return {
      config: configOrOptions,
      seed: seed.seed ?? 1,
      options: { ...seed, ...options },
    };
  }
  return { config: configOrOptions, seed, options };
}

export function buildExam(configOrOptions, seed = 1, options = {}) {
  const args = normalizeBuildArguments(configOrOptions, seed, options);
  const config = validateExamConfig(args.config);
  const normalizedSeed = typeof args.seed === 'number' && Number.isFinite(args.seed)
    ? args.seed
    : hashSeed(args.seed);
  const rng = createRng(normalizedSeed);
  const tasks = [];
  const missingTasks = [];
  const perTask = Object.fromEntries(config.topics.map((topic) => [topic.taskId, 0]));
  for (const topic of config.topics) {
    const taskSeed = rng.int(1, 2147483647);
    const difficulty = rng.int(1, 3);
    const generator = findGenerator(topic, args.options);
    if (!generator) {
      missingTasks.push({
        taskId: topic.taskId,
        number: topic.number,
        title: topic.title,
        maxPoints: topic.maxPoints,
        seed: taskSeed,
        difficulty,
      });
      continue;
    }
    const generated = generator.generate(taskSeed, difficulty, args.options);
    if (!generated || generated.id !== topic.taskId) {
      throw new Error(`Генератор ${topic.taskId} вернул задачу с неверным идентификатором.`);
    }
    tasks.push({
      ...generated,
      taskId: topic.taskId,
      number: topic.number,
      title: topic.title,
      maxPoints: topic.maxPoints,
      seed: taskSeed,
      difficulty,
      task: generated,
    });
  }
  if (args.options.requireAll && missingTasks.length > 0) {
    throw new Error(`Для полного варианта не хватает генераторов: ${missingTasks.map((item) => item.taskId).join(', ')}.`);
  }
  return {
    id: `exam_${normalizedSeed}`,
    seed: normalizedSeed,
    subject: config.subject ?? args.options.subject ?? subjectFromTaskId(config.topics[0]?.taskId) ?? 'math',
    title: config.exam.title ?? 'ВПР по математике',
    durationMinutes: config.exam.durationMinutes ?? 45,
    tasks,
    missingTasks,
    totalTasks: config.topics.length,
    maxScore: config.exam.totalMaxPoints,
    primaryScore: 0,
    grade: calculateGrade(0, config),
    perTask,
    config,
  };
}

export function finalizeExam(variant, perTask = {}, config = variant?.config, options = {}) {
  if (!variant || typeof variant !== 'object') {
    throw new TypeError('Для завершения экзамена нужен объект варианта.');
  }
  if (options.requireAll && Array.isArray(variant.missingTasks) && variant.missingTasks.length > 0) {
    throw new Error('Нельзя завершить неполный вариант экзамена.');
  }
  const score = calculateExamScore(perTask, config);
  return {
    ...variant,
    ...score,
    durationSec: Number.isInteger(options.durationSec) && options.durationSec >= 0
      ? options.durationSec
      : (Number.isInteger(variant.durationSec) ? variant.durationSec : 0),
  };
}

export function getRussianPartConfig(config, part) {
  if (!['part1', 'part2'].includes(part)) {
    throw new RangeError('Часть русского экзамена должна быть part1 или part2.');
  }
  if (config?.subject !== 'russian') {
    throw new TypeError('Для сборки части нужна конфигурация русского языка.');
  }
  const partConfig = config.parts?.[part];
  if (!partConfig || typeof partConfig !== 'object') {
    throw new TypeError(`В конфигурации нет настроек ${part}.`);
  }
  const topics = config.topics.filter((topic) => topic.part === part);
  const totalMaxPoints = partConfig.totalMaxPoints
    ?? topics.reduce((sum, topic) => sum + topic.maxPoints, 0);
  return validateExamConfig({
    ...config,
    topics,
    exam: {
      ...config.exam,
      totalMaxPoints,
      durationMinutes: partConfig.durationMinutes ?? config.exam.durationMinutes,
    },
    gradeThresholds: partConfig.gradeThresholds,
  });
}

export function getCompletedVariantIds(examHistory = [], subject = 'russian', part = null) {
  const completed = new Set();
  const list = Array.isArray(examHistory) ? examHistory : [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const entrySubject = entry.subject ?? 'math';
    if (entrySubject !== subject) continue;
    if (part !== null && (entry.part ?? null) !== part) continue;
    if (typeof entry.variantId === 'string' && entry.variantId.length > 0) {
      completed.add(entry.variantId);
    }
  }
  return completed;
}

export function selectUnseenVariant(variants, examHistory = [], subject = 'russian', part = 'part1', seed = 1) {
  const verified = (Array.isArray(variants) ? variants : []).filter((item) => item && item.verified === true);
  if (verified.length === 0) {
    return null;
  }
  const history = Array.isArray(examHistory) ? examHistory : [];
  const lastSeenOrder = new Map();
  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index];
    if (!entry || typeof entry !== 'object') continue;
    if ((entry.subject ?? 'math') !== subject) continue;
    if (part !== null && (entry.part ?? null) !== part) continue;
    const variantId = typeof entry.variantId === 'string' ? entry.variantId : '';
    if (!variantId) continue;
    const parsed = entry.date ? Date.parse(entry.date) : Number.NaN;
    const order = Number.isFinite(parsed) ? parsed : (history.length - index);
    const prev = lastSeenOrder.get(variantId);
    if (prev === undefined || order > prev) {
      lastSeenOrder.set(variantId, order);
    }
  }
  const salt = `exam-variant-${subject}-${part ?? 'all'}`;
  const unseen = verified.filter((item) => !lastSeenOrder.has(item.id));
  if (unseen.length > 0) {
    return sampleUnique(unseen, 1, seed, salt)[0];
  }
  let minSeen = Number.POSITIVE_INFINITY;
  for (const item of verified) {
    const seenAt = lastSeenOrder.get(item.id);
    if (seenAt < minSeen) minSeen = seenAt;
  }
  const oldest = verified.filter((item) => lastSeenOrder.get(item.id) === minSeen);
  return sampleUnique(oldest, 1, seed, salt)[0];
}

export function buildRussianExamPart(config, part, seed = 1, options = {}) {
  const partConfig = getRussianPartConfig(config, part);
  const normalizedSeed = typeof seed === 'number' && Number.isFinite(seed)
    ? seed
    : hashSeed(seed);
  const available = (part === 'part1' ? getPart1Variants : getPart2Variants)({ verifiedOnly: true });
  if (available.length === 0) {
    throw new Error(`В банке нет верифицированных вариантов для ${part}.`);
  }
  const supplied = options.variant;
  const suppliedId = typeof supplied === 'string'
    ? supplied
    : (supplied && typeof supplied === 'object' ? supplied.id : null);
  if (supplied && typeof supplied === 'object' && supplied.verified !== true) {
    throw new Error('В боевом режиме можно использовать только верифицированный вариант.');
  }
  let selected = null;
  if (suppliedId) {
    selected = available.find((item) => item?.id === suppliedId) ?? null;
    if (!selected) {
      throw new Error(`Верифицированный вариант ${suppliedId} не найден в банке.`);
    }
  } else if (Array.isArray(options.examHistory)) {
    selected = selectUnseenVariant(available, options.examHistory, 'russian', part, normalizedSeed);
  } else {
    selected = sampleUnique(available, 1, normalizedSeed, `exam-variant-${part}`)[0];
  }
  const built = buildExam(partConfig, normalizedSeed, {
    ...options,
    subject: 'russian',
    mode: 'exam',
    variant: selected.id,
    requireAll: true,
  });
  const topicsById = new Map(partConfig.topics.map((topic) => [topic.taskId, topic]));
  const partLabel = part === 'part1' ? 'Часть 1' : 'Часть 2';
  return {
    ...built,
    id: `exam_russian_${part}_${selected.id}_${built.seed}`,
    subject: 'russian',
    part,
    variantId: selected.id,
    title: `Боевой ВПР по русскому языку · ${partLabel}`,
    durationMinutes: partConfig.exam.durationMinutes,
    tasks: built.tasks.map((task) => {
      const topic = topicsById.get(task.taskId);
      return {
        ...task,
        subject: 'russian',
        part,
        variantId: selected.id,
        checkType: task.checkType ?? topic.checkType,
        widgetType: task.widgetType ?? topic.widgetType,
      };
    }),
    totalTasks: partConfig.topics.length,
    maxScore: partConfig.exam.totalMaxPoints,
    primaryScore: 0,
    grade: calculateGrade(0, partConfig),
    config,
  };
}

export function buildVariantExam(config, variants, seed = 1, options = {}) {
  const partConfig = validateExamConfig(config);
  const subject = partConfig.subject ?? options.subject
    ?? subjectFromTaskId(partConfig.topics[0]?.taskId) ?? null;
  if (!subject || subject === 'russian') {
    throw new TypeError('Для вариантов нужен одночастевой предмет, отличный от русского языка.');
  }
  if (!Array.isArray(variants)) {
    throw new TypeError('Для сборки варианта нужен массив записей банка.');
  }
  const available = variants.filter((item) => item && item.verified === true);
  if (available.length === 0) {
    throw new Error(`В банке предмета ${subject} нет верифицированных вариантов.`);
  }
  const normalizedSeed = typeof seed === 'number' && Number.isFinite(seed) ? seed : hashSeed(seed);
  const supplied = options.variant;
  const suppliedId = typeof supplied === 'string'
    ? supplied
    : (supplied && typeof supplied === 'object' ? supplied.id : null);
  if (supplied && typeof supplied === 'object' && supplied.verified !== true) {
    throw new Error('В боевом режиме можно использовать только верифицированный вариант.');
  }
  let selected = null;
  if (suppliedId) {
    selected = available.find((item) => item?.id === suppliedId) ?? null;
    if (!selected) throw new Error(`Верифицированный вариант ${suppliedId} не найден в банке.`);
  } else if (Array.isArray(options.examHistory)) {
    selected = selectUnseenVariant(available, options.examHistory, subject, null, normalizedSeed);
  } else {
    selected = sampleUnique(available, 1, normalizedSeed, `exam-variant-${subject}`)[0];
  }
  const built = buildExam(partConfig, normalizedSeed, {
    ...options,
    subject,
    mode: 'exam',
    variant: selected.id,
    requireAll: true,
  });
  const topicsById = new Map(partConfig.topics.map((topic) => [topic.taskId, topic]));
  const label = getSubject(subject)?.label ?? subject;
  return {
    ...built,
    id: `exam_${subject}_${selected.id}_${built.seed}`,
    subject,
    part: null,
    variantId: selected.id,
    title: partConfig.exam.variantTitle ?? `Боевой ВПР · ${label}`,
    durationMinutes: partConfig.exam.durationMinutes ?? 45,
    tasks: built.tasks.map((task) => ({
      ...task,
      subject,
      part: null,
      variantId: selected.id,
      checkType: task.checkType ?? topicsById.get(task.taskId)?.checkType,
      widgetType: task.widgetType ?? topicsById.get(task.taskId)?.widgetType,
    })),
    totalTasks: partConfig.topics.length,
    maxScore: partConfig.exam.totalMaxPoints,
    primaryScore: 0,
    grade: calculateGrade(0, partConfig),
    config: partConfig,
  };
}

export function calculateCombinedRussianScore(part1Entry, part2Entry, config) {
  if (!part1Entry || !part2Entry
    || part1Entry.status !== 'graded' || part2Entry.status !== 'graded'
    || part1Entry.part !== 'part1' || part2Entry.part !== 'part2'
    || (part1Entry.subject && part1Entry.subject !== 'russian')
    || (part2Entry.subject && part2Entry.subject !== 'russian')) {
    return null;
  }
  const part1Score = part1Entry.primaryScore;
  const part2Score = part2Entry.primaryScore;
  const maxPart1 = config?.parts?.part1?.totalMaxPoints;
  const maxPart2 = config?.parts?.part2?.totalMaxPoints;
  const maxScore = config?.exam?.totalMaxPoints;
  if (!Number.isInteger(part1Score) || !Number.isInteger(part2Score)
    || part1Score < 0 || part2Score < 0
    || !Number.isInteger(maxPart1) || !Number.isInteger(maxPart2)
    || !Number.isInteger(maxScore)
    || part1Score > maxPart1 || part2Score > maxPart2) {
    return null;
  }
  const combinedScore = part1Score + part2Score;
  if (combinedScore > maxScore || !Array.isArray(config?.gradeThresholds)) return null;
  const combinedGrade = calculateGrade(combinedScore, config);
  return {
    combinedScore,
    combinedGrade,
    grade: combinedGrade,
    maxScore,
    part1Score,
    part2Score,
  };
}

export const createExamVariant = buildExam;
export const scoreExam = calculateExamScore;
export const getGrade = calculateGrade;

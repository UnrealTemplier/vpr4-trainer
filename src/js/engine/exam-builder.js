import { getGenerator } from '../generators/math/index.js';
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
    return getGenerator(topic.number) ?? getGenerator(topic.taskId);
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
    const generated = generator.generate(taskSeed, difficulty);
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

export const createExamVariant = buildExam;
export const scoreExam = calculateExamScore;
export const getGrade = calculateGrade;

#!/usr/bin/env node
import { getGenerator, getRegisteredGenerators } from './js/generators/math/index.js';
import { createRng, hashSeed } from './js/engine/rng.js';
import { MAX_GRADE4_VALUE } from './js/generators/math/validators.js';
import { gradeDictation } from './js/engine/dictation-grader.js';
import { TRAITS, validateTask05Item } from './js/engine/phonetics-ru.js';
import {
  getDrillsBank,
  getPart1Variants,
  getPart2Variants,
  getRussianConfig,
  preloadRussianBanks,
} from './js/engine/russian-bank.js';

const DEFAULT_ITERATIONS = 1000;
const DEFAULT_ENTROPY_ITERATIONS = 100;
const FORBIDDEN_TEXT = ['undefined', 'null', 'NaN', 'Infinity', '[object Object]'];
const NUMBER_SOURCE = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const NUMBER_PATTERN = new RegExp(NUMBER_SOURCE, 'g');

export const RUSSIAN_QA_THRESHOLDS = Object.freeze({
  minPart1: 10,
  minPart2: 10,
  minDrills: Object.freeze({
    stressWords: 80,
    phoneticSentences: 60,
    lexicalPairs: 60,
    morphemeWords: 60,
    morphologyItems: 40,
  }),
  checkAdapters: true,
});

const RUSSIAN_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);
const ALLOWED_POS = new Set(['сущ.', 'прил.', 'глаг.', 'мест.', 'предл.', 'союз', 'нареч.', 'числ.', 'част.']);
const ALLOWED_ROLES = new Set(['subject', 'predicate', 'none']);
const ALLOWED_MORPHEMES = new Set(['prefix', 'root', 'suffix', 'ending']);
const ALLOWED_TENSES = new Set(['прошедшее', 'настоящее', 'будущее']);
const ALLOWED_NUMBERS = new Set(['единственное', 'множественное']);
const ALLOWED_NOUN_GENDERS = new Set(['мужской', 'женский', 'средний']);
const ALLOWED_GENDERS = new Set([...ALLOWED_NOUN_GENDERS, 'не определяется']);
const ALLOWED_DECLENSIONS = new Set(['1-е', '2-е', '3-е']);
const ALLOWED_CASES = new Set(['именительный', 'родительный', 'дательный', 'винительный', 'творительный', 'предложный']);
const PART2_TASK_IDS = ['rus_04', 'rus_05', 'rus_06', 'rus_07', 'rus_08', 'rus_09', 'rus_10', 'rus_11', 'rus_12', 'rus_13', 'rus_14', 'rus_15'];
const RUBRIC_TASK_IDS = ['rus_06', 'rus_07', 'rus_08', 'rus_09', 'rus_15'];

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function normalizeGeneratorList(source) {
  if (source === undefined || source === null) {
    return getRegisteredGenerators();
  }
  if (source instanceof Map) {
    return [...source.values()].sort((first, second) => first.meta.taskNumber - second.meta.taskNumber);
  }
  if (Array.isArray(source)) {
    return [...source];
  }
  if (typeof source[Symbol.iterator] === 'function') {
    return [...source];
  }
  if (typeof source === 'object') {
    return Object.values(source);
  }
  throw new TypeError('Передайте массив генераторов.');
}

function makeSeedSequence(taskNumber, count, salt) {
  const rng = createRng(hashSeed(`qa:${taskNumber}:${salt}`));
  const seeds = new Set();
  while (seeds.size < count) {
    seeds.add(rng.int(1, 1000000));
  }
  return [...seeds];
}

function inspectText(value, path, issues, allowNull = false) {
  if (typeof value === 'string') {
    for (const forbidden of FORBIDDEN_TEXT) {
      if (value.includes(forbidden)) {
        issues.push(`${path}: найден недопустимый фрагмент «${forbidden}».`);
      }
    }
    return;
  }
  if (value === null || value === undefined) {
    if (!allowNull) {
      issues.push(`${path}: текстовое поле пустое.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => inspectText(item, `${path}[${index}]`, issues));
    return;
  }
  if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      inspectText(item, `${path}.${key}`, issues);
    }
    return;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    issues.push(`${path}: нечисловое значение ${value}.`);
  }
}

function cleanTextIssues(task) {
  const issues = [];
  inspectText(task.promptHtml, 'promptHtml', issues);
  inspectText(task.hints, 'hints', issues);
  inspectText(task.solutionSteps, 'solutionSteps', issues);
  if (typeof task.visualSvg === 'string') {
    inspectText(task.visualSvg, 'visualSvg', issues);
  }
  return issues;
}

function isPlainNumericString(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const normalized = value.trim().replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  return new RegExp(`^${NUMBER_SOURCE}$`).test(normalized) ? normalized : null;
}

function inspectNumericTree(value, path, issues) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0 || value > MAX_GRADE4_VALUE) {
      issues.push(`${path}: число ${value} выходит за целые неотрицательные границы 4 класса.`);
    }
    return;
  }
  const numericString = isPlainNumericString(value);
  if (numericString !== null) {
    const number = Number(numericString);
    if (!Number.isInteger(number) || number < 0 || number > MAX_GRADE4_VALUE) {
      issues.push(`${path}: числовая строка ${value} выходит за допустимые границы.`);
    }
    return;
  }
  if (value === null || value === undefined) {
    issues.push(`${path}: ответ содержит пустое значение.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => inspectNumericTree(item, `${path}[${index}]`, issues));
    return;
  }
  if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      inspectNumericTree(item, `${path}.${key}`, issues);
    }
  }
}

function numericAnswerIssues(task) {
  const issues = [];
  if (!('correctAnswer' in task)) {
    issues.push('correctAnswer: поле ответа отсутствует.');
    return issues;
  }
  inspectNumericTree(task.correctAnswer, 'correctAnswer', issues);
  for (const key of ['intermediateResults', 'intermediateValues']) {
    if (key in task) {
      inspectNumericTree(task[key], key, issues);
    }
  }
  return issues;
}

function wrongNumber(value) {
  if (value === 0) {
    return 1;
  }
  if (value < MAX_GRADE4_VALUE) {
    return value + 1;
  }
  return value - 1;
}

export function makeWrongAnswer(answer) {
  if (typeof answer === 'number') {
    return wrongNumber(answer);
  }
  if (typeof answer === 'string') {
    const numericString = isPlainNumericString(answer);
    if (numericString !== null) {
      return String(wrongNumber(Number(numericString)));
    }
    return `${answer} — неверно`;
  }
  if (typeof answer === 'boolean') {
    return !answer;
  }
  if (Array.isArray(answer)) {
    return answer.length === 0 ? ['__wrong_answer__'] : answer.map((item) => makeWrongAnswer(item));
  }
  if (isObject(answer)) {
    const entries = Object.entries(answer);
    if (entries.length === 0) {
      return '__wrong_answer__';
    }
    return Object.fromEntries(entries.map(([key, value]) => [key, makeWrongAnswer(value)]));
  }
  return '__wrong_answer__';
}

function checkContract(generator, task, seed) {
  const issues = [];
  if (!isObject(task)) {
    return ['generate() вернул не объект задачи.'];
  }
  const meta = generator.meta ?? {};
  if (meta.subject !== 'math') {
    issues.push(`meta.subject должен быть «math», получено «${meta.subject}».`);
  }
  if (meta.vprYear !== 2027) {
    issues.push(`meta.vprYear должен быть 2027, получено «${meta.vprYear}».`);
  }
  if (typeof meta.codifierTopic !== 'string' || meta.codifierTopic.trim().length === 0) {
    issues.push('meta.codifierTopic должен быть непустой строкой.');
  }
  if (meta.supportsDifficulty !== true) {
    issues.push('meta.supportsDifficulty для математики должен быть true.');
  }
  if (task.id !== meta.id) {
    issues.push(`id задачи должен быть «${meta.id}».`);
  }
  if (task.subject !== 'math') {
    issues.push(`task.subject должен быть «math», получено «${task.subject}».`);
  }
  if (task.vprYear !== 2027) {
    issues.push(`task.vprYear должен быть 2027, получено «${task.vprYear}».`);
  }
  if (task.taskNumber !== meta.taskNumber) {
    issues.push(`task.taskNumber должен быть ${meta.taskNumber}, получено «${task.taskNumber}».`);
  }
  if (task.maxPoints !== meta.maxPoints) {
    issues.push(`task.maxPoints должен быть ${meta.maxPoints}, получено «${task.maxPoints}».`);
  }
  if (task.codifierTopic !== meta.codifierTopic) {
    issues.push('task.codifierTopic должен совпадать с meta.codifierTopic.');
  }
  if (task.seed !== seed) {
    issues.push('В объекте задачи seed не совпадает с переданным seed.');
  }
  if (typeof task.promptHtml !== 'string') {
    issues.push('promptHtml должен быть строкой.');
  }
  if (!Array.isArray(task.hints) || task.hints.some((hint) => typeof hint !== 'string')) {
    issues.push('hints должен быть массивом строк.');
  }
  if (!Array.isArray(task.solutionSteps) || task.solutionSteps.some((step) => typeof step !== 'string')) {
    issues.push('solutionSteps должен быть массивом строк.');
  }
  if (!('correctAnswer' in task)) {
    issues.push('correctAnswer отсутствует.');
  }
  return issues;
}

function checkEvaluation(generator, task) {
  const issues = [];
  const maxPoints = generator.meta.maxPoints;
  const wrongAnswer = makeWrongAnswer(task.correctAnswer);
  let correctResult;
  try {
    correctResult = generator.evaluate(task.correctAnswer, task);
  } catch (error) {
    issues.push(`evaluate(correctAnswer) вызвал исключение: ${errorMessage(error)}`);
    return issues;
  }
  if (!isObject(correctResult)) {
    issues.push('evaluate(correctAnswer) вернул не объект.');
  } else {
    if (correctResult.points !== maxPoints || correctResult.isFullCorrect !== true) {
      issues.push(`evaluate(correctAnswer) должен вернуть ${maxPoints} баллов и isFullCorrect=true.`);
    }
  }
  let wrongResult;
  try {
    wrongResult = generator.evaluate(wrongAnswer, task);
  } catch (error) {
    issues.push(`evaluate(неверный ответ) вызвал исключение: ${errorMessage(error)}`);
    return issues;
  }
  if (!isObject(wrongResult) || wrongResult.points !== 0) {
    issues.push('evaluate(заведомо неверного ответа) должен вернуть 0 баллов.');
  }
  return issues;
}

function readSolutionCount(generator, task) {
  if (typeof task.solutionCount === 'function') {
    return task.solutionCount(task);
  }
  if (Number.isInteger(task.solutionCount)) {
    return task.solutionCount;
  }
  if (Array.isArray(task.solutions)) {
    return task.solutions.length;
  }
  for (const methodName of ['countSolutions', 'getSolutionCount']) {
    if (typeof generator[methodName] === 'function') {
      return generator[methodName](task);
    }
  }
  if (typeof task.solver === 'function') {
    const result = task.solver(task);
    if (Number.isInteger(result)) {
      return result;
    }
    if (isObject(result) && Number.isInteger(result.count)) {
      return result.count;
    }
    if (Array.isArray(result)) {
      return result.length;
    }
  }
  return null;
}

function parseViewBox(svg) {
  const match = svg.match(/<svg\b[^>]*?\bviewBox\s*=\s*(["'])([\s\S]*?)\1/i);
  if (!match) {
    return null;
  }
  const values = match[2].trim().split(/[\s,]+/).map(Number);
  if (values.length !== 4 || values.some((value) => !Number.isFinite(value)) || values[2] <= 0 || values[3] <= 0) {
    return null;
  }
  return {
    minX: values[0],
    minY: values[1],
    maxX: values[0] + values[2],
    maxY: values[1] + values[3],
  };
}

function parseAttributes(source) {
  const attributes = {};
  const pattern = /([:\w-]+)\s*=\s*(["'])([\s\S]*?)\2/g;
  for (const match of source.matchAll(pattern)) {
    attributes[match[1].toLowerCase()] = match[3];
  }
  return attributes;
}

function numericAttribute(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function checkPoint(x, y, box, path, issues) {
  if (!Number.isFinite(x) || !Number.isFinite(y)
    || x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) {
    issues.push(`${path}: точка (${x}, ${y}) находится вне viewBox.`);
  }
}

function checkX(value, box, path, issues) {
  if (!Number.isFinite(value) || value < box.minX || value > box.maxX) {
    issues.push(`${path}: координата x=${value} находится вне viewBox.`);
  }
}

function checkY(value, box, path, issues) {
  if (!Number.isFinite(value) || value < box.minY || value > box.maxY) {
    issues.push(`${path}: координата y=${value} находится вне viewBox.`);
  }
}

function checkPoints(value, box, path, issues) {
  const numbers = String(value).match(NUMBER_PATTERN) ?? [];
  if (numbers.length % 2 !== 0) {
    issues.push(`${path}: в points нечётное число координат.`);
    return;
  }
  for (let index = 0; index < numbers.length; index += 2) {
    checkPoint(Number(numbers[index]), Number(numbers[index + 1]), box, path, issues);
  }
}

function checkPath(value, box, path, issues) {
  const tokens = String(value).match(new RegExp(`${NUMBER_SOURCE}|[a-zA-Z]`, 'g')) ?? [];
  const counts = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  const readNumbers = (count) => {
    const part = tokens.slice(index, index + count);
    if (part.length !== count || part.some((token) => /^[a-zA-Z]$/.test(token))) {
      throw new Error('недостаточно чисел');
    }
    index += count;
    return part.map(Number);
  };
  while (index < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[index])) {
      command = tokens[index];
      index += 1;
      if (command.toUpperCase() === 'Z') {
        current = { ...start };
        command = null;
      }
      continue;
    }
    if (!command) {
      issues.push(`${path}: число координат без команды пути.`);
      break;
    }
    const upper = command.toUpperCase();
    if (!(upper in counts) || upper === 'Z') {
      issues.push(`${path}: неизвестная команда пути ${command}.`);
      break;
    }
    const relative = command !== upper;
    let numbers;
    try {
      numbers = readNumbers(counts[upper]);
    } catch (error) {
      issues.push(`${path}: ${errorMessage(error)}.`);
      break;
    }
    const point = (x, y) => ({ x, y });
    const absolutePoint = (x, y) => point(
      relative ? current.x + x : x,
      relative ? current.y + y : y,
    );
    let points = [];
    if (upper === 'M' || upper === 'L' || upper === 'T') {
      points = [absolutePoint(numbers[0], numbers[1])];
    } else if (upper === 'H') {
      points = [point(relative ? current.x + numbers[0] : numbers[0], current.y)];
    } else if (upper === 'V') {
      points = [point(current.x, relative ? current.y + numbers[0] : numbers[0])];
    } else if (upper === 'C') {
      points = [absolutePoint(numbers[0], numbers[1]), absolutePoint(numbers[2], numbers[3]), absolutePoint(numbers[4], numbers[5])];
    } else if (upper === 'S' || upper === 'Q') {
      points = [absolutePoint(numbers[0], numbers[1]), absolutePoint(numbers[2], numbers[3])];
    } else if (upper === 'A') {
      if (numbers[0] < 0 || numbers[1] < 0 || ![0, 1].includes(numbers[3]) || ![0, 1].includes(numbers[4])) {
        issues.push(`${path}: некорректные параметры дуги.`);
      }
      points = [absolutePoint(numbers[5], numbers[6])];
    }
    for (const item of points) {
      checkPoint(item.x, item.y, box, path, issues);
    }
    current = points[points.length - 1] ?? current;
    if (upper === 'M') {
      start = { ...current };
      command = relative ? 'l' : 'L';
    }
  }
}

export function checkSvgCoordinates(svg) {
  const issues = [];
  if (typeof svg !== 'string') {
    return ['SVG должен быть строкой.'];
  }
  const box = parseViewBox(svg);
  if (!box) {
    return ['SVG должен содержать корректный viewBox.'];
  }
  const tagPattern = /<([a-zA-Z][\w:-]*)\b([^>]*)>/g;
  for (const match of svg.matchAll(tagPattern)) {
    const tagName = match[1].toLowerCase();
    const attributes = parseAttributes(match[2]);
    const path = `<${tagName}>`;
    for (const name of ['x', 'cx', 'x1', 'x2']) {
      if (attributes[name] !== undefined) {
        checkX(numericAttribute(attributes[name]), box, `${path}.${name}`, issues);
      }
    }
    for (const name of ['y', 'cy', 'y1', 'y2']) {
      if (attributes[name] !== undefined) {
        checkY(numericAttribute(attributes[name]), box, `${path}.${name}`, issues);
      }
    }
    if (attributes.points !== undefined) {
      checkPoints(attributes.points, box, `${path}.points`, issues);
    }
    if (attributes.d !== undefined) {
      checkPath(attributes.d, box, `${path}.d`, issues);
    }
    if (tagName === 'rect' || tagName === 'image' || tagName === 'foreignobject') {
      const x = numericAttribute(attributes.x) ?? 0;
      const y = numericAttribute(attributes.y) ?? 0;
      const width = numericAttribute(attributes.width);
      const height = numericAttribute(attributes.height);
      if (width !== null && width < 0 || height !== null && height < 0) {
        issues.push(`${path}: отрицательный размер фигуры.`);
      }
      if (width !== null && height !== null) {
        checkPoint(x + width, y + height, box, `${path}.size`, issues);
      }
    }
    if (tagName === 'circle') {
      const cx = numericAttribute(attributes.cx) ?? 0;
      const cy = numericAttribute(attributes.cy) ?? 0;
      const radius = numericAttribute(attributes.r);
      if (radius !== null) {
        if (radius < 0) {
          issues.push(`${path}: отрицательный радиус.`);
        } else {
          checkPoint(cx - radius, cy, box, `${path}.radius`, issues);
          checkPoint(cx + radius, cy, box, `${path}.radius`, issues);
          checkPoint(cx, cy - radius, box, `${path}.radius`, issues);
          checkPoint(cx, cy + radius, box, `${path}.radius`, issues);
        }
      }
    }
    if (tagName === 'ellipse') {
      const cx = numericAttribute(attributes.cx) ?? 0;
      const cy = numericAttribute(attributes.cy) ?? 0;
      const rx = numericAttribute(attributes.rx);
      const ry = numericAttribute(attributes.ry);
      if (rx !== null && ry !== null) {
        if (rx < 0 || ry < 0) {
          issues.push(`${path}: отрицательный радиус.`);
        } else {
          checkPoint(cx - rx, cy - ry, box, `${path}.radius`, issues);
          checkPoint(cx + rx, cy + ry, box, `${path}.radius`, issues);
        }
      }
    }
  }
  return issues;
}

function taskSvgValues(task) {
  const value = task.visualSvg ?? task.svg ?? task.visuals;
  if (value === null || value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function runGeneratorQa(generator, options) {
  const taskId = generator.meta.id;
  const taskNumber = generator.meta.taskNumber;
  const failures = [];
  const fail = (invariant, seed, difficulty, reason) => {
    failures.push({ taskId, taskNumber, seed, difficulty, invariant, reason });
  };
  const iterations = options.iterations;
  const seeds = makeSeedSequence(taskNumber, iterations, 'main');
  for (let index = 0; index < iterations; index += 1) {
    const seed = seeds[index];
    const difficulty = index % 3 + 1;
    let task;
    try {
      task = generator.generate(seed, difficulty);
    } catch (error) {
      fail('1. Отсутствие исключений', seed, difficulty, errorMessage(error));
      continue;
    }
    if (!isObject(task)) {
      fail('1. Отсутствие исключений', seed, difficulty, 'generate() вернул не объект задачи.');
      continue;
    }
    for (const reason of checkContract(generator, task, seed)) {
      fail('Контракт генератора', seed, difficulty, reason);
    }
    for (const reason of cleanTextIssues(task)) {
      fail('2. Чистота данных', seed, difficulty, reason);
    }
    for (const reason of numericAnswerIssues(task)) {
      fail('3. Математические границы', seed, difficulty, reason);
    }
    if ('correctAnswer' in task) {
      for (const reason of checkEvaluation(generator, task)) {
        fail('4. Самопроверка evaluate()', seed, difficulty, reason);
      }
    }
    if (taskNumber === 6 || taskNumber === 9) {
      let count;
      try {
        count = readSolutionCount(generator, task);
      } catch (error) {
        fail('5. Единственность решения', seed, difficulty, errorMessage(error));
        count = null;
      }
      if (count !== 1) {
        fail('5. Единственность решения', seed, difficulty,
          `Ожидался ровно 1 валидный solutionCount, получено ${count ?? 'нет данных'}.`);
      }
    }
    if (taskNumber === 5 || taskNumber === 10) {
      const svgValues = taskSvgValues(task);
      if (svgValues.length === 0) {
        fail('6. Геометрическая целостность', seed, difficulty, 'Для задания нет SVG-иллюстрации.');
      }
      for (const svg of svgValues) {
        for (const reason of checkSvgCoordinates(svg)) {
          fail('6. Геометрическая целостность', seed, difficulty, reason);
        }
      }
    }
  }
  const entropySeeds = makeSeedSequence(taskNumber, options.entropyIterations, 'entropy');
  const promptCounts = new Map();
  let generatedCount = 0;
  const isVisualTask = taskNumber === 5 || taskNumber === 10;
  for (let index = 0; index < options.entropyIterations; index += 1) {
    const seed = entropySeeds[index];
    const difficulty = index % 3 + 1;
    try {
      const task = generator.generate(seed, difficulty);
      if (isObject(task) && typeof task.promptHtml === 'string') {
        const key = isVisualTask ? `${task.promptHtml}\0${task.visualSvg ?? ''}` : task.promptHtml;
        promptCounts.set(key, (promptCounts.get(key) ?? 0) + 1);
        generatedCount += 1;
      }
    } catch (error) {
      fail('1. Отсутствие исключений', seed, difficulty, `При проверке разнообразия: ${errorMessage(error)}`);
    }
  }
  const uniqueCount = promptCounts.size;
  const duplicateCount = generatedCount - uniqueCount;
  const largestGroup = Math.max(0, ...promptCounts.values());
  if (duplicateCount / options.entropyIterations > 0.05
    || (largestGroup > 1 && largestGroup / options.entropyIterations > 0.05)) {
    const scope = isVisualTask ? 'условий с иллюстрацией' : 'условий';
    fail('7. Энтропия', entropySeeds[0], 1,
      `Повторов ${scope}: ${duplicateCount} из ${options.entropyIterations} (уникальных ${uniqueCount}, макс. группа ${largestGroup}); допустимо не более 5%.`);
  }
  return {
    summary: {
      taskId,
      taskNumber,
      iterations,
      entropyIterations: options.entropyIterations,
      failureCount: failures.length,
    },
    failures,
  };
}

export function runQa(options = {}) {
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const entropyIterations = options.entropyIterations ?? DEFAULT_ENTROPY_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations <= 0 || !Number.isInteger(entropyIterations) || entropyIterations <= 0) {
    throw new RangeError('Число итераций QA должно быть положительным целым числом.');
  }
  const taskNumber = options.taskNumber ?? null;
  let generators = normalizeGeneratorList(options.generators);
  if (taskNumber !== null) {
    generators = generators.filter((generator) => generator.meta.taskNumber === taskNumber);
    if (generators.length === 0) {
      const taskId = `math_${String(taskNumber).padStart(2, '0')}`;
      const failure = {
        taskId,
        taskNumber,
        seed: null,
        difficulty: null,
        invariant: 'Регистр генераторов',
        reason: `Генератор задания №${taskNumber} не зарегистрирован.`,
      };
      return {
        passed: false,
        failures: [failure],
        summaries: [{ taskId, taskNumber, iterations: 0, entropyIterations: 0, failureCount: 1 }],
      };
    }
  }
  const failures = [];
  const summaries = [];
  for (const generator of generators) {
    const result = runGeneratorQa(generator, { iterations, entropyIterations });
    failures.push(...result.failures);
    summaries.push(result.summary);
  }
  return { passed: failures.length === 0, failures, summaries };
}

function russianWords(text, simple = false) {
  if (typeof text !== 'string') {
    return [];
  }
  return text.match(simple ? /[а-яё]+/giu : /[а-яё]+(?:-[а-яё]+)*/giu) ?? [];
}

function normalizedRussianWord(value) {
  return String(value ?? '').toLowerCase().replace(/\u0301/g, '').replace(/ё/g, 'е');
}

function uniqueRussianKey(value) {
  const normalized = String(value ?? '')
    .toLowerCase()
    .replace(/\u0301/g, '')
    .replace(/ё/g, 'е');
  return Array.from(normalized, (character) => (
    /[a-z0-9]/i.test(character) || /[а-я0-9]/iu.test(character) ? character : ' '
  )).join('').replace(/\s+/g, ' ').trim();
}

function containsRussianSequence(sentence, target) {
  const sentenceWords = russianWords(sentence, true).map(normalizedRussianWord);
  const targetWords = russianWords(target, true).map(normalizedRussianWord);
  if (targetWords.length === 0 || targetWords.length > sentenceWords.length) {
    return false;
  }
  for (let start = 0; start <= sentenceWords.length - targetWords.length; start += 1) {
    if (targetWords.every((word, index) => sentenceWords[start + index] === word)) {
      return true;
    }
  }
  return false;
}

function russianFailure(failures, taskId, invariant, reason) {
  const match = String(taskId).match(/(\d+)$/);
  failures.push({
    taskId,
    taskNumber: match ? Number(match[1]) : null,
    seed: null,
    difficulty: null,
    invariant,
    reason,
  });
}

function requireRussianString(value, path, taskId, failures) {
  if (typeof value !== 'string' || value.trim() === '') {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${path}: ожидается непустая строка.`);
  }
}

function requireRussianArray(value, path, taskId, failures) {
  if (!Array.isArray(value)) {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${path}: ожидается массив.`);
  }
}

function checkUniqueRussian(items, selector, label, taskId, failures) {
  const seen = new Map();
  items.forEach((item, index) => {
    const value = selector(item);
    const key = uniqueRussianKey(value);
    if (!key) {
      return;
    }
    if (seen.has(key)) {
      russianFailure(failures, taskId, '9. Покрытие и отсутствие дублей',
        `${label}[${index}] дублирует запись с индексом ${seen.get(key)}: «${value}».`);
    } else {
      seen.set(key, index);
    }
  });
}

function checkJsonNullishValues(value, path, rootName, failures) {
  if (value === undefined) {
    russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `${rootName}.${path}: недопустимо undefined.`);
    return;
  }
  if (value === null) {
    const scoringBoundary = rootName === 'config'
      && /^dictationScoring\.k[12]\.bands\[\d+\]\.maxErrors$/.test(path);
    const audioFile = rootName === 'part1' && /^variants\[\d+\]\.audioFile$/.test(path);
    if (!scoringBoundary && !audioFile) {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `${rootName}.${path}: null разрешён только там, где это явно предусмотрено схемой.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => checkJsonNullishValues(item, `${path}[${index}]`, rootName, failures));
    return;
  }
  if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      checkJsonNullishValues(item, path ? `${path}.${key}` : key, rootName, failures);
    }
  }
}

function checkRussianSchema(config, part1, part2, drills, failures) {
  const roots = [
    ['config', config],
    ['part1', part1],
    ['part2', part2],
    ['drills', drills],
  ];
  for (const [name, root] of roots) {
    if (!isObject(root)) {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `${name}: корневой JSON должен быть объектом.`);
      continue;
    }
    checkJsonNullishValues(root, '', name, failures);
    if (root.vprYear !== 2027) {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `${name}: требуется vprYear=2027.`);
    }
    if (root.subject !== 'russian') {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `${name}: требуется subject="russian".`);
    }
  }
  if (!isObject(config)) {
    return;
  }
  requireRussianArray(config.topics, 'config.topics', 'russian_banks', failures);
  if (Array.isArray(config.topics)) {
    if (config.topics.length !== 15) {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', 'config.topics: должно быть ровно 15 заданий.');
    }
    for (let number = 1; number <= 15; number += 1) {
      const taskId = `rus_${String(number).padStart(2, '0')}`;
      const topic = config.topics.find((item) => item?.taskId === taskId);
      if (!topic) {
        russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `config.topics: отсутствует ${taskId}.`);
        continue;
      }
      requireRussianString(topic.title, `config.topics.${taskId}.title`, 'russian_banks', failures);
      requireRussianString(topic.part, `config.topics.${taskId}.part`, 'russian_banks', failures);
      requireRussianString(topic.checkType, `config.topics.${taskId}.checkType`, 'russian_banks', failures);
      requireRussianString(topic.widgetType, `config.topics.${taskId}.widgetType`, 'russian_banks', failures);
      if (topic.number !== number || !Number.isFinite(topic.maxPoints)) {
        russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `config.topics.${taskId}: неверные number или maxPoints.`);
      }
    }
  }
  for (const [name, root, key] of [
    ['part1', part1, 'variants'],
    ['part2', part2, 'variants'],
  ]) {
    if (!isObject(root)) continue;
    requireRussianArray(root.variants, `${name}.variants`, 'russian_banks', failures);
    if (!Array.isArray(root.variants)) continue;
    root.variants.forEach((variant, index) => {
      const taskId = variant?.id ?? `${name}[${index}]`;
      requireRussianString(variant?.id, `${name}.variants[${index}].id`, taskId, failures);
      requireRussianString(variant?.title, `${name}.variants[${index}].title`, taskId, failures);
      if (typeof variant?.verified !== 'boolean') {
        russianFailure(failures, taskId, '1. Схема и метаданные', 'verified: ожидается булево значение.');
      }
      if (name === 'part1' && variant?.audioFile !== null && typeof variant?.audioFile !== 'string') {
        russianFailure(failures, taskId, '1. Схема и метаданные', 'audioFile: ожидается null или строка.');
      }
      if (name === 'part1') {
        if (!isObject(variant?.dictation) || !isObject(variant?.task02) || !isObject(variant?.task03)) {
          russianFailure(failures, taskId, '1. Схема и метаданные', 'Ожидаются dictation, task02 и task03.');
        }
      } else if (!isObject(variant?.readingText) || !isObject(variant?.tasks)) {
        russianFailure(failures, taskId, '1. Схема и метаданные', 'Ожидаются readingText и tasks.');
      }
    });
  }
  if (!isObject(drills)) return;
  for (const key of ['stressWords', 'phoneticSentences', 'lexicalPairs', 'morphemeWords', 'morphologyItems']) {
    requireRussianArray(drills[key], `drills.${key}`, 'russian_banks', failures);
    if (Array.isArray(drills[key])) {
      drills[key].forEach((item, index) => {
        if (!isObject(item) || typeof item.verified !== 'boolean') {
          russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `drills.${key}[${index}]: нужны объект и булево verified.`);
        }
      });
    }
  }
}

function checkStressItem(item, path, taskId, failures) {
  if (!isObject(item)) {
    russianFailure(failures, taskId, '4. Индекс ударения', `${path}: ожидается объект слова.`);
    return;
  }
  requireRussianString(item.word, `${path}.word`, taskId, failures);
  if (typeof item.word !== 'string') return;
  const vowelCount = [...item.word.toLowerCase()].filter((char) => RUSSIAN_VOWELS.has(char)).length;
  if (vowelCount < 2) {
    russianFailure(failures, taskId, '4. Индекс ударения',
      `${path}: слово «${item.word}» содержит меньше двух гласных (непригодно для проверки ударения).`);
  }
  if (/[ёЁ]/.test(item.word)) {
    russianFailure(failures, taskId, '4. Индекс ударения',
      `${path}: слово «${item.word}» содержит букву «ё», которая графически выдаёт ударение.`);
  }
  if (!Number.isInteger(item.stressIndex)
    || item.stressIndex < 0
    || item.stressIndex >= item.word.length
    || !RUSSIAN_VOWELS.has(item.word[item.stressIndex].toLowerCase())) {
    russianFailure(failures, taskId, '4. Индекс ударения',
      `${path}: stressIndex=${item.stressIndex} не указывает на русскую гласную.`);
  }
  requireRussianString(item.hint, `${path}.hint`, taskId, failures);
}

function checkPhoneticItem(item, path, taskId, failures) {
  if (!isObject(item)) {
    russianFailure(failures, taskId, '5. Фонетическая проверка', `${path}: ожидается объект задания.`);
    return;
  }
  try {
    const result = validateTask05Item(item, { forbidTrickyDistractors: true });
    if (!result.valid) {
      russianFailure(failures, taskId, '5. Фонетическая проверка', `${path}: ${result.errors.join('; ')}`);
    }
  } catch (error) {
    russianFailure(failures, taskId, '5. Фонетическая проверка', `${path}: ${errorMessage(error)}`);
  }
}

function checkMorphemeArray(morphemes, targetWord, path, taskId, failures) {
  if (!Array.isArray(morphemes) || morphemes.length === 0) {
    russianFailure(failures, taskId, '6. Целостность морфем', `${path}: нужен непустой массив морфем.`);
    return;
  }
  let roots = 0;
  let joined = '';
  for (const [index, morpheme] of morphemes.entries()) {
    if (!isObject(morpheme) || !ALLOWED_MORPHEMES.has(morpheme.type) || typeof morpheme.text !== 'string') {
      russianFailure(failures, taskId, '6. Целостность морфем', `${path}[${index}]: неверный тип или текст морфемы.`);
      continue;
    }
    if (morpheme.type !== 'ending' && morpheme.text.length === 0) {
      russianFailure(failures, taskId, '6. Целостность морфем', `${path}[${index}]: морфема типа «${morpheme.type}» не может быть пустой.`);
    }
    if (morpheme.type === 'root') roots += 1;
    joined += morpheme.text;
  }
  if (roots !== 1) {
    russianFailure(failures, taskId, '6. Целостность морфем', `${path}: корней должно быть ровно один, найдено ${roots}.`);
  }
  if (joined.toLowerCase().replace(/\u0301/g, '') !== targetWord) {
    russianFailure(failures, taskId, '6. Целостность морфем',
      `${path}: склейка «${joined}» не совпадает с целевым словом «${targetWord}».`);
  }
}

function checkMorphemeItem(item, path, targetKey, taskId, failures) {
  if (!isObject(item)) {
    russianFailure(failures, taskId, '6. Целостность морфем', `${path}: ожидается объект.`);
    return;
  }
  const targetWord = String(item[targetKey] ?? '').toLowerCase().replace(/\u0301/g, '');
  if (!targetWord) {
    russianFailure(failures, taskId, '6. Целостность морфем', `${path}.${targetKey}: отсутствует целевое слово.`);
    return;
  }
  checkMorphemeArray(item.morphemes, targetWord, `${path}.morphemes`, taskId, failures);
  requireRussianArray(item.alternatives, `${path}.alternatives`, taskId, failures);
  if (Array.isArray(item.alternatives)) {
    item.alternatives.forEach((alternative, index) => {
      checkMorphemeArray(alternative, targetWord, `${path}.alternatives[${index}]`, taskId, failures);
    });
  }
}

function checkRubricTask(task, taskId, config, path, failures) {
  const topic = config?.topics?.find((item) => item?.taskId === taskId);
  if (!isObject(task) || !Array.isArray(task.rubricCriteria)) {
    russianFailure(failures, taskId, '7. Сумма критериев', `${path}: нужен массив rubricCriteria.`);
    return;
  }
  let sum = 0;
  task.rubricCriteria.forEach((criterion, index) => {
    if (!isObject(criterion) || !Number.isFinite(criterion.maxPoints)) {
      russianFailure(failures, taskId, '7. Сумма критериев', `${path}.rubricCriteria[${index}]: maxPoints должен быть числом.`);
    } else {
      sum += criterion.maxPoints;
    }
  });
  if (!topic || sum !== topic.maxPoints) {
    russianFailure(failures, taskId, '7. Сумма критериев',
      `${path}: сумма критериев ${sum} не равна maxPoints=${topic?.maxPoints ?? 'неизвестно'}.`);
  }
}

function checkPart1Variant(variant, failures) {
  const taskId = variant?.id ?? 'p1_unknown';
  const dictation = variant?.dictation;
  if (!isObject(dictation)) return;
  const sentences = Array.isArray(dictation.sentences) ? dictation.sentences : [];
  requireRussianString(dictation.fullText, `${taskId}.dictation.fullText`, taskId, failures);
  requireRussianArray(dictation.sentences, `${taskId}.dictation.sentences`, taskId, failures);
  const words = russianWords(dictation.fullText);
  const hyphenated = words.filter((word) => word.includes('-'));
  if (hyphenated.length > 0) {
    russianFailure(failures, taskId, '2. Объём диктанта', `Найдены слова с дефисами: ${hyphenated.join(', ')}.`);
  }
  if (words.length < 65 || words.length > 85) {
    russianFailure(failures, taskId, '2. Объём диктанта', `Фактическое число слов ${words.length} не входит в диапазон 65–85.`);
  }
  if (dictation.wordCount !== words.length) {
    russianFailure(failures, taskId, '2. Объём диктанта',
      `wordCount=${dictation.wordCount}, а фактически найдено ${words.length} слов.`);
  }
  const expectedFullText = sentences.map((sentence) => sentence?.text).join(' ');
  if (typeof dictation.fullText === 'string' && dictation.fullText !== expectedFullText) {
    russianFailure(failures, taskId, '2. Объём диктанта', 'fullText не равен sentences.map(s => s.text).join(\' \').');
  }
  sentences.forEach((sentence, index) => {
    if (!isObject(sentence)) {
      russianFailure(failures, taskId, '2. Объём диктанта', `sentences[${index}]: ожидается объект.`);
      return;
    }
    if (sentence.index !== index + 1) {
      russianFailure(failures, taskId, '2. Объём диктанта', `sentences[${index}]: index должен быть ${index + 1}.`);
    }
    requireRussianString(sentence.text, `${taskId}.sentences[${index}].text`, taskId, failures);
    if (!Array.isArray(sentence.chunks)) {
      russianFailure(failures, taskId, '2. Объём диктанта', `sentences[${index}].chunks: ожидается массив.`);
    } else if (sentence.chunks.join(' ') !== sentence.text) {
      russianFailure(failures, taskId, '2. Объём диктанта', `sentences[${index}]: chunks.join(' ') не равен text.`);
    }
    if (!Array.isArray(sentence.punctograms)) {
      russianFailure(failures, taskId, '3. Согласованность Части 1', `sentences[${index}].punctograms: ожидается массив.`);
    } else {
      sentence.punctograms.forEach((punctogram, pIndex) => {
        const pPath = `${taskId}.sentences[${index}].punctograms[${pIndex}]`;
        if (!isObject(punctogram)) {
          russianFailure(failures, taskId, '3. Согласованность Части 1', `${pPath}: ожидается объект.`);
          return;
        }
        requireRussianString(punctogram.fragment, `${pPath}.fragment`, taskId, failures);
        requireRussianString(punctogram.rule, `${pPath}.rule`, taskId, failures);
        if (typeof sentence.text === 'string' && typeof punctogram.fragment === 'string' && punctogram.fragment.trim() !== ''
          && !sentence.text.includes(punctogram.fragment)) {
          russianFailure(failures, taskId, '3. Согласованность Части 1',
            `${pPath}: фрагмент «${punctogram.fragment}» не найден в предложении ${sentence.index}.`);
        }
      });
    }
  });
  const totalPunctograms = sentences.reduce(
    (sum, sentence) => sum + (Array.isArray(sentence?.punctograms) ? sentence.punctograms.length : 0),
    0,
  );
  if (totalPunctograms < 3) {
    russianFailure(failures, taskId, '3. Согласованность Части 1',
      `В диктанте размечено ${totalPunctograms} пунктограмм, требуется не менее 3.`);
  }

  const task02 = variant?.task02;
  if (isObject(task02)) {
    const target = sentences.find((sentence) => sentence?.index === task02.targetSentenceIndex);
    if (!Number.isInteger(task02.targetSentenceIndex) || !target) {
      russianFailure(failures, taskId, '3. Согласованность Части 1', 'task02: targetSentenceIndex не существует (нумерация с 1).');
    } else {
      const targetWords = russianWords(target.text, true);
      requireRussianArray(task02.homogeneousWordIndices, `${taskId}.task02.homogeneousWordIndices`, taskId, failures);
      if (Array.isArray(task02.homogeneousWordIndices)) {
        if (new Set(task02.homogeneousWordIndices).size !== task02.homogeneousWordIndices.length) {
          russianFailure(failures, taskId, '3. Согласованность Части 1', 'task02: homogeneousWordIndices содержат дубликаты.');
        }
        task02.homogeneousWordIndices.forEach((wordIndex) => {
          if (!Number.isInteger(wordIndex) || wordIndex < 0 || wordIndex >= targetWords.length) {
            russianFailure(failures, taskId, '3. Согласованность Части 1',
              `task02: индекс ${wordIndex} вне диапазона 0..${targetWords.length - 1}.`);
          }
        });
      }
    }
  }

  const task03 = variant?.task03;
  if (!isObject(task03)) return;
  const target = sentences.find((sentence) => sentence?.index === task03.targetSentenceIndex);
  if (!Number.isInteger(task03.targetSentenceIndex) || !target) {
    russianFailure(failures, taskId, '3. Согласованность Части 1', 'task03: targetSentenceIndex не существует (нумерация с 1).');
    return;
  }
  requireRussianArray(task03.tokens, `${taskId}.task03.tokens`, taskId, failures);
  if (!Array.isArray(task03.tokens)) return;
  let hasMainMember = false;
  task03.tokens.forEach((token, index) => {
    if (!isObject(token)) {
      russianFailure(failures, taskId, '3. Согласованность Части 1', `task03.tokens[${index}]: ожидается объект.`);
      return;
    }
    requireRussianString(token.text, `task03.tokens[${index}].text`, taskId, failures);
    if (!ALLOWED_ROLES.has(token.role)) {
      russianFailure(failures, taskId, '3. Согласованность Части 1', `task03.tokens[${index}]: недопустимый role=${token.role}.`);
    }
    if (!ALLOWED_POS.has(token.pos)) {
      russianFailure(failures, taskId, '3. Согласованность Части 1', `task03.tokens[${index}]: недопустимый pos=${token.pos}.`);
    }
    if (token.role === 'subject' || token.role === 'predicate') hasMainMember = true;
  });
  if (!hasMainMember) {
    russianFailure(failures, taskId, '3. Согласованность Части 1', 'task03: нет подлежащего или сказуемого.');
  }
  const expectedTokens = russianWords(target.text, true);
  const actualTokens = task03.tokens.map((token) => token?.text);
  if (JSON.stringify(actualTokens) !== JSON.stringify(expectedTokens)) {
    russianFailure(failures, taskId, '3. Согласованность Части 1',
      'task03.tokens должны точно повторять слова целевого предложения без знаков препинания.');
  }
}

function checkMorphologyFields(task, taskId, path, failures) {
  if (!isObject(task)) {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${path}: ожидается объект морфологического задания.`);
    return;
  }
  if (taskId === 'rus_12') {
    requireRussianArray(task.allNouns, `${path}.allNouns`, taskId, failures);
    if (Array.isArray(task.allNouns)) {
      task.allNouns.forEach((word, index) => requireRussianString(word, `${path}.allNouns[${index}]`, taskId, failures));
    }
    if (!isObject(task.targetNoun)) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${path}.targetNoun: ожидается объект.`);
      return;
    }
    for (const key of ['word', 'gender', 'declension', 'number', 'case']) {
      requireRussianString(task.targetNoun[key], `${path}.targetNoun.${key}`, taskId, failures);
    }
    if (!ALLOWED_NOUN_GENDERS.has(task.targetNoun.gender)
      || !ALLOWED_DECLENSIONS.has(task.targetNoun.declension)
      || !ALLOWED_NUMBERS.has(task.targetNoun.number)
      || !ALLOWED_CASES.has(task.targetNoun.case)) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${path}.targetNoun: недопустимое значение признака.`);
    }
  } else if (taskId === 'rus_13') {
    for (const key of ['phrase', 'adjective', 'gender', 'number', 'case']) {
      requireRussianString(task[key], `${path}.${key}`, taskId, failures);
    }
    const genderAllowed = task.number === 'множественное'
      ? ALLOWED_GENDERS.has(task.gender)
      : ALLOWED_NOUN_GENDERS.has(task.gender);
    if (!genderAllowed || !ALLOWED_NUMBERS.has(task.number) || !ALLOWED_CASES.has(task.case)) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${path}: недопустимое значение признака.`);
    }
  } else if (taskId === 'rus_14') {
    requireRussianArray(task.verbs, `${path}.verbs`, taskId, failures);
    if (!Array.isArray(task.verbs) || task.verbs.length === 0) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${path}.verbs: нужен непустой массив глаголов.`);
      return;
    }
    task.verbs.forEach((verb, index) => {
      if (!isObject(verb)) {
        russianFailure(failures, taskId, '1. Схема и метаданные', `${path}.verbs[${index}]: ожидается объект.`);
        return;
      }
      requireRussianString(verb.word, `${path}.verbs[${index}].word`, taskId, failures);
      if (!ALLOWED_TENSES.has(verb.tense) || !ALLOWED_NUMBERS.has(verb.number)) {
        russianFailure(failures, taskId, '1. Схема и метаданные', `${path}.verbs[${index}]: недопустимое время или число.`);
      }
    });
  } else {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${path}: неизвестный тип морфологического задания.`);
  }
}

function readingSentences(variant) {
  const paragraphs = variant?.readingText?.paragraphs;
  if (!Array.isArray(paragraphs)) return [];
  return paragraphs.flatMap((paragraph) => Array.isArray(paragraph) ? paragraph : []);
}

function readingTextKey(variant) {
  return readingSentences(variant).map((sentence) => sentence?.text ?? '').join(' ');
}

function checkPart2Variant(variant, config, failures) {
  const taskId = variant?.id ?? 'p2_unknown';
  const paragraphs = variant?.readingText?.paragraphs;
  if (!Array.isArray(paragraphs)) {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}.readingText.paragraphs: ожидается массив.`);
    return;
  }
  if (paragraphs.length < 3 || paragraphs.length > 4) {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}: текст должен содержать 3–4 абзаца.`);
  }
  const sentences = [];
  let expectedNumber = 1;
  paragraphs.forEach((paragraph, paragraphIndex) => {
    if (!Array.isArray(paragraph) || paragraph.length === 0) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}.paragraphs[${paragraphIndex}]: нужен непустой массив предложений.`);
      return;
    }
    paragraph.forEach((sentence) => {
      if (!isObject(sentence)) {
        russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}: предложение должно быть объектом.`);
      } else {
        if (sentence.num !== expectedNumber) {
          russianFailure(failures, taskId, '1. Схема и метаданные',
            `${taskId}: нумерация предложений нарушена, ожидался num=${expectedNumber}.`);
        }
        requireRussianString(sentence.text, `${taskId}.sentence[${expectedNumber}].text`, taskId, failures);
        sentences.push(sentence);
      }
      expectedNumber += 1;
    });
  });
  const fullText = sentences.map((sentence) => sentence.text ?? '').join(' ');
  const wordCount = russianWords(fullText).length;
  if (wordCount < 140 || wordCount > 220) {
    russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}: текст содержит ${wordCount} слов вместо 140–220.`);
  }
  const tasks = variant?.tasks;
  if (!isObject(tasks)) return;
  for (const id of PART2_TASK_IDS) {
    if (!isObject(tasks[id])) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}.tasks: отсутствует ${id}.`);
    }
  }
  const byNumber = new Map(sentences.filter((sentence) => Number.isInteger(sentence.num)).map((sentence) => [sentence.num, sentence.text]));
  const stressWords = tasks.rus_04?.words;
  requireRussianArray(stressWords, `${taskId}.rus_04.words`, taskId, failures);
  if (Array.isArray(stressWords)) {
    if (stressWords.length !== 4) {
      russianFailure(failures, taskId, '4. Индекс ударения', `${taskId}.rus_04.words: должно быть ровно 4 слова, найдено ${stressWords.length}.`);
    }
    stressWords.forEach((item, index) => checkStressItem(item, `${taskId}.rus_04.words[${index}]`, taskId, failures));
  }
  checkPhoneticItem(tasks.rus_05, `${taskId}.rus_05`, taskId, failures);
  for (const id of RUBRIC_TASK_IDS) {
    checkRubricTask(tasks[id], id, config, `${taskId}.${id}`, failures);
  }
  checkMorphemeItem(tasks.rus_11, `${taskId}.rus_11`, 'targetWord', taskId, failures);
  checkMorphologyFields(tasks.rus_12, 'rus_12', `${taskId}.rus_12`, failures);
  checkMorphologyFields(tasks.rus_13, 'rus_13', `${taskId}.rus_13`, failures);
  checkMorphologyFields(tasks.rus_14, 'rus_14', `${taskId}.rus_14`, failures);
  if (isObject(tasks.rus_10)) {
    if (!['synonym', 'antonym'].includes(tasks.rus_10.mode)) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}.rus_10: недопустимый mode.`);
    }
    requireRussianArray(tasks.rus_10.acceptedAnswers, `${taskId}.rus_10.acceptedAnswers`, taskId, failures);
    if (Array.isArray(tasks.rus_10.acceptedAnswers)) {
      tasks.rus_10.acceptedAnswers.forEach((answer, index) => requireRussianString(answer, `${taskId}.rus_10.acceptedAnswers[${index}]`, taskId, failures));
    }
  }
  for (const id of ['rus_09', 'rus_10', 'rus_11', 'rus_12', 'rus_13', 'rus_14']) {
    const task = tasks[id];
    if (!isObject(task)) continue;
    if (!Number.isInteger(task.sentenceNum) || !byNumber.has(task.sentenceNum)) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `${taskId}.${id}: sentenceNum не найден в тексте.`);
      continue;
    }
    const sentence = byNumber.get(task.sentenceNum);
    let targets = [];
    if (id === 'rus_09' || id === 'rus_10' || id === 'rus_11') targets = [task.targetWord];
    if (id === 'rus_12') targets = [task.targetNoun?.word, ...(Array.isArray(task.allNouns) ? task.allNouns : [])];
    if (id === 'rus_13') targets = [task.phrase, task.adjective];
    if (id === 'rus_14' && Array.isArray(task.verbs)) targets = task.verbs.map((verb) => verb?.word);
    for (const target of targets) {
      if (typeof target === 'string' && !containsRussianSequence(sentence, target)) {
        russianFailure(failures, taskId, '1. Схема и метаданные',
          `${taskId}.${id}: «${target}» отсутствует в предложении ${task.sentenceNum}.`);
      }
    }
  }
}

function checkDrillsBank(drills, thresholds, failures) {
  const keys = ['stressWords', 'phoneticSentences', 'lexicalPairs', 'morphemeWords', 'morphologyItems'];
  const arrays = {};
  for (const key of keys) {
    arrays[key] = Array.isArray(drills?.[key]) ? drills[key] : [];
    if (!Array.isArray(drills?.[key])) {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `drills.${key}: ожидается массив.`);
    }
  }
  arrays.stressWords.forEach((item, index) => checkStressItem(item, `drills.stressWords[${index}]`, 'rus_04', failures));
  arrays.phoneticSentences.forEach((item, index) => checkPhoneticItem(item, `drills.phoneticSentences[${index}]`, 'rus_05', failures));
  arrays.lexicalPairs.forEach((item, index) => {
    const path = `drills.lexicalPairs[${index}]`;
    if (!isObject(item)) {
      russianFailure(failures, 'rus_10', '1. Схема и метаданные', `${path}: ожидается объект.`);
      return;
    }
    requireRussianString(item.word, `${path}.word`, 'rus_10', failures);
    requireRussianString(item.context, `${path}.context`, 'rus_10', failures);
    if (!['synonym', 'antonym'].includes(item.mode)) {
      russianFailure(failures, 'rus_10', '1. Схема и метаданные', `${path}: недопустимый mode.`);
    }
    requireRussianArray(item.acceptedAnswers, `${path}.acceptedAnswers`, 'rus_10', failures);
    if (Array.isArray(item.acceptedAnswers)) {
      if (thresholds.minDrills.lexicalPairs >= 60 && (item.acceptedAnswers.length < 3 || item.acceptedAnswers.length > 6)) {
        russianFailure(failures, 'rus_10', '9. Покрытие и отсутствие дублей', `${path}: должно быть 3–6 допустимых ответов.`);
      }
      item.acceptedAnswers.forEach((answer, answerIndex) => requireRussianString(answer, `${path}.acceptedAnswers[${answerIndex}]`, 'rus_10', failures));
    }
  });
  arrays.morphemeWords.forEach((item, index) => checkMorphemeItem(item, `drills.morphemeWords[${index}]`, 'word', 'rus_11', failures));
  arrays.morphologyItems.forEach((item, index) => {
    const path = `drills.morphologyItems[${index}]`;
    if (!isObject(item)) {
      russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `${path}: ожидается объект.`);
      return;
    }
    requireRussianString(item.sentence, `${path}.sentence`, item.taskType ?? 'russian_banks', failures);
    requireRussianString(item.prompt, `${path}.prompt`, item.taskType ?? 'russian_banks', failures);
    checkMorphologyFields(item, item.taskType, path, failures);
    if (typeof item.sentence === 'string') {
      let targets = [];
      if (item.taskType === 'rus_12') targets = [item.targetNoun?.word, ...(Array.isArray(item.allNouns) ? item.allNouns : [])];
      if (item.taskType === 'rus_13') targets = [item.phrase, item.adjective];
      if (item.taskType === 'rus_14' && Array.isArray(item.verbs)) targets = item.verbs.map((verb) => verb?.word);
      for (const target of targets) {
        if (typeof target === 'string' && !containsRussianSequence(item.sentence, target)) {
          russianFailure(failures, item.taskType ?? 'russian_banks', '1. Схема и метаданные',
            `${path}: «${target}» отсутствует в предложении.`);
        }
      }
    }
  });
  checkUniqueRussian(arrays.stressWords, (item) => item?.word, 'stressWords', 'rus_04', failures);
  checkUniqueRussian(arrays.phoneticSentences, (item) => item?.sentence, 'phoneticSentences', 'rus_05', failures);
  checkUniqueRussian(arrays.lexicalPairs, (item) => item?.word, 'lexicalPairs', 'rus_10', failures);
  checkUniqueRussian(arrays.morphemeWords, (item) => item?.word, 'morphemeWords', 'rus_11', failures);
  checkUniqueRussian(arrays.morphologyItems, (item) => item?.sentence, 'morphologyItems', 'russian_banks', failures);
  const taskByKey = {
    stressWords: 'rus_04',
    phoneticSentences: 'rus_05',
    lexicalPairs: 'rus_10',
    morphemeWords: 'rus_11',
    morphologyItems: 'russian_banks',
  };
  for (const key of keys) {
    const verifiedCount = arrays[key].filter((item) => item?.verified === true).length;
    if (verifiedCount < thresholds.minDrills[key]) {
      russianFailure(failures, taskByKey[key], '9. Покрытие и отсутствие дублей',
        `drills.${key}: верифицированных записей ${verifiedCount}, требуется не менее ${thresholds.minDrills[key]}.`);
    }
  }
  if (thresholds.minDrills.phoneticSentences >= 60) {
    for (const trait of TRAITS) {
      const count = arrays.phoneticSentences.filter((item) => item?.trait === trait && item?.verified === true).length;
      if (count < 15) {
        russianFailure(failures, 'rus_05', '9. Покрытие и отсутствие дублей', `phoneticSentences: для ${trait} найдено ${count} записей вместо 15.`);
      }
    }
  }
  if (thresholds.minDrills.lexicalPairs >= 60) {
    for (const mode of ['synonym', 'antonym']) {
      const count = arrays.lexicalPairs.filter((item) => item?.mode === mode && item?.verified === true).length;
      if (count < 30) {
        russianFailure(failures, 'rus_10', '9. Покрытие и отсутствие дублей', `lexicalPairs: для ${mode} найдено ${count} записей вместо 30.`);
      }
    }
  }
  if (thresholds.minDrills.morphologyItems >= 40) {
    for (const [taskType, minimum] of [['rus_12', 14], ['rus_13', 13], ['rus_14', 13]]) {
      const count = arrays.morphologyItems.filter((item) => item?.taskType === taskType && item?.verified === true).length;
      if (count < minimum) {
        russianFailure(failures, taskType, '9. Покрытие и отсутствие дублей', `morphologyItems: для ${taskType} найдено ${count} записей вместо ${minimum}.`);
      }
    }
  }
}

function checkRussianCoverage(part1, part2, thresholds, failures) {
  const variants1 = Array.isArray(part1?.variants) ? part1.variants : [];
  const variants2 = Array.isArray(part2?.variants) ? part2.variants : [];
  const verified1 = variants1.filter((variant) => variant?.verified === true);
  const verified2 = variants2.filter((variant) => variant?.verified === true);
  if (verified1.length < thresholds.minPart1) {
    russianFailure(failures, 'rus_01', '9. Покрытие и отсутствие дублей', `Часть 1: верифицированных вариантов ${verified1.length}, требуется ${thresholds.minPart1}.`);
  }
  if (verified2.length < thresholds.minPart2) {
    russianFailure(failures, 'rus_04', '9. Покрытие и отсутствие дублей', `Часть 2: верифицированных вариантов ${verified2.length}, требуется ${thresholds.minPart2}.`);
  }
  checkUniqueRussian(variants1, (variant) => variant?.id, 'variants-part1.id', 'russian_banks', failures);
  checkUniqueRussian(variants2, (variant) => variant?.id, 'variants-part2.id', 'russian_banks', failures);
  checkUniqueRussian([...variants1, ...variants2], (variant) => variant?.title,
    'variants-part1+part2.title', 'russian_banks', failures);
  checkUniqueRussian([...variants1, ...variants2], (variant) => (
    variant?.dictation?.fullText ?? readingTextKey(variant)
  ), 'variants-part1+part2.text', 'russian_banks', failures);
}

function qaDictationErrors(type, count, options = {}) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${type}-${index}`,
    tokenIndex: index,
    type,
    isRepeated: options.repeated === true,
    ruleKey: options.sameRuleKey ? 'одинаковое-правило' : options.emptyRuleKey ? '' : `${type}-правило-${index}`,
  }));
}

function expectedDictationK1(count) {
  if (count === 0) return 4;
  if (count <= 2) return 3;
  if (count === 3) return 2;
  if (count === 4) return 1;
  return 0;
}

function expectedDictationK2(count) {
  if (count <= 1) return 3;
  if (count === 2) return 2;
  if (count === 3) return 1;
  return 0;
}

function checkDictationGradeCase(config, label, errors, expected, failures) {
  let actual;
  try {
    actual = gradeDictation(errors, config?.dictationScoring ?? config);
  } catch (error) {
    russianFailure(failures, 'rus_01', '8. Логика оценивания', `${label}: ${errorMessage(error)}`);
    return;
  }
  const expectedResult = {
    k1: expected.k1,
    k2: expected.k2,
    total: expected.k1 + expected.k2,
    maxTotal: 7,
    spellingErrors: expected.spellingErrors,
    punctuationErrors: expected.punctuationErrors,
    repeatedIgnored: expected.repeatedIgnored,
  };
  for (const key of Object.keys(expectedResult)) {
    if (actual?.[key] !== expectedResult[key]) {
      russianFailure(failures, 'rus_01', '8. Логика оценивания',
        `${label}: ${key} должен быть ${expectedResult[key]}, получено ${actual?.[key]}.`);
    }
  }
}

function checkDictationGrader(config, failures) {
  for (let count = 0; count <= 6; count += 1) {
    checkDictationGradeCase(config, `орфография, ошибок=${count}`, qaDictationErrors('spelling', count), {
      k1: expectedDictationK1(count), k2: 3, spellingErrors: count, punctuationErrors: 0, repeatedIgnored: 0,
    }, failures);
  }
  for (let count = 0; count <= 5; count += 1) {
    checkDictationGradeCase(config, `пунктуация, ошибок=${count}`, qaDictationErrors('punctuation', count), {
      k1: 4, k2: expectedDictationK2(count), spellingErrors: 0, punctuationErrors: count, repeatedIgnored: 0,
    }, failures);
  }
  checkDictationGradeCase(config, 'только повторяющиеся орфографические ошибки', qaDictationErrors('spelling', 4, { repeated: true }), {
    k1: 3, k2: 3, spellingErrors: 1, punctuationErrors: 0, repeatedIgnored: 3,
  }, failures);
  checkDictationGradeCase(config, 'только повторяющиеся пунктуационные ошибки', qaDictationErrors('punctuation', 3, { repeated: true }), {
    k1: 4, k2: 3, spellingErrors: 0, punctuationErrors: 1, repeatedIgnored: 2,
  }, failures);
  checkDictationGradeCase(config, 'обычная и повторяющиеся орфографические ошибки', [
    ...qaDictationErrors('spelling', 1),
    ...qaDictationErrors('spelling', 2, { repeated: true }),
  ], {
    k1: 3, k2: 3, spellingErrors: 1, punctuationErrors: 0, repeatedIgnored: 2,
  }, failures);
  checkDictationGradeCase(config, 'повтор ruleKey', qaDictationErrors('spelling', 2, { sameRuleKey: true }), {
    k1: 3, k2: 3, spellingErrors: 1, punctuationErrors: 0, repeatedIgnored: 1,
  }, failures);
  checkDictationGradeCase(config, 'пустые ruleKey не дедуплицируются', qaDictationErrors('spelling', 2, { emptyRuleKey: true }), {
    k1: 3, k2: 3, spellingErrors: 2, punctuationErrors: 0, repeatedIgnored: 0,
  }, failures);
}

function copyRussianAnswer(answer) {
  return JSON.parse(JSON.stringify(answer));
}

function makeRussianPartialAnswer(taskId, task) {
  const answer = copyRussianAnswer(task.correctAnswer);
  if (taskId === 'rus_02') {
    if (!Array.isArray(answer.wordIndices) || answer.wordIndices.length === 0) return null;
    if (answer.wordIndices.length > 1) {
      answer.wordIndices = answer.wordIndices.slice(0, -1);
    } else {
      const used = new Set(answer.wordIndices);
      const candidate = Array.from({ length: task.words?.length ?? 0 }, (_, index) => index)
        .find((index) => !used.has(index));
      if (candidate === undefined) return null;
      answer.wordIndices = [...answer.wordIndices, candidate];
    }
    return { answer, points: 1 };
  }
  if (taskId === 'rus_03') {
    if (!Array.isArray(answer.pos) || answer.pos.length === 0) return null;
    answer.pos[0] = answer.pos[0] === 'сущ.' ? 'глаг.' : 'сущ.';
    return { answer, points: 2 };
  }
  if (taskId === 'rus_04') {
    const wordLength = task.words?.[0]?.word?.length ?? 0;
    if (!Array.isArray(answer) || answer.length === 0 || wordLength < 2) return null;
    answer[0] = (answer[0] + 1) % wordLength;
    return { answer, points: 1 };
  }
  if (taskId === 'rus_11') {
    if (!Array.isArray(answer)) return null;
    const index = answer.findIndex((morpheme) => morpheme?.type !== 'root');
    if (index < 0) return null;
    answer[index].text = `${answer[index].text}ошибка`;
    return { answer, points: 1 };
  }
  if (taskId === 'rus_12') {
    answer.gender = answer.gender === 'мужской' ? 'женский' : 'мужской';
    return { answer, points: 1 };
  }
  if (taskId === 'rus_13') {
    answer.gender = answer.gender === 'мужской' ? 'женский' : 'мужской';
    return { answer, points: 1 };
  }
  if (taskId === 'rus_14') {
    if (!Array.isArray(answer.verbs) || answer.verbs.length === 0) return null;
    answer.verbs[0].tense = answer.verbs[0].tense === 'прошедшее' ? 'настоящее' : 'прошедшее';
    return { answer, points: 1 };
  }
  return null;
}

async function checkRussianAdapters(variants1, variants2, failures) {
  let registry;
  try {
    registry = await import('./js/generators/russian/index.js');
  } catch (error) {
    russianFailure(failures, 'russian_banks', '8. Логика оценивания', `Не удалось импортировать реестр адаптеров: ${errorMessage(error)}`);
    return;
  }
  let source;
  if (typeof registry.getRegisteredRussianGenerators === 'function') {
    source = registry.getRegisteredRussianGenerators();
  } else {
    source = registry.RUSSIAN_GENERATORS ?? registry.generatorRegistry;
  }
  let generators;
  if (source instanceof Map) {
    generators = [...source.values()];
  } else if (Array.isArray(source)) {
    generators = source.slice();
  } else if (isObject(source)) {
    generators = Object.values(source);
  } else {
    russianFailure(failures, 'russian_banks', '8. Логика оценивания', 'Реестр адаптеров не содержит генераторов.');
    return;
  }
  const expectedIds = Array.from({ length: 15 }, (_, index) => `rus_${String(index + 1).padStart(2, '0')}`);
  const actualIds = generators.map((generator) => generator?.meta?.id);
  for (const id of expectedIds) {
    if (!actualIds.includes(id)) {
      russianFailure(failures, id, '8. Логика оценивания', 'Адаптер не зарегистрирован.');
    }
  }
  if (new Set(actualIds).size !== actualIds.length) {
    russianFailure(failures, 'russian_banks', '8. Логика оценивания', 'В реестре адаптеров есть повторяющиеся идентификаторы.');
  }
  const automaticIds = new Set(['rus_02', 'rus_03', 'rus_04', 'rus_05', 'rus_11', 'rus_12', 'rus_13', 'rus_14']);
  const manualIds = new Set(['rus_01', 'rus_06', 'rus_07', 'rus_08', 'rus_09', 'rus_15']);
  for (const generator of generators) {
    const taskId = generator?.meta?.id ?? 'russian_adapter';
    const number = generator?.meta?.taskNumber;
    const variant = number <= 3 ? variants1[0] : variants2[0];
    if (!isObject(generator) || typeof generator.generate !== 'function' || typeof generator.evaluate !== 'function') {
      russianFailure(failures, taskId, '8. Логика оценивания', 'Адаптер должен содержать функции generate() и evaluate().');
      continue;
    }
    if (!variant) {
      russianFailure(failures, taskId, '8. Логика оценивания', 'Для генерации не найден верифицированный вариант.');
      continue;
    }
    const seed = 7000 + Number(number || 0);
    let task;
    try {
      task = await generator.generate(seed, 1, { variant, mode: 'exam' });
    } catch (error) {
      russianFailure(failures, taskId, '8. Логика оценивания', `generate() вызвал исключение: ${errorMessage(error)}`);
      continue;
    }
    if (!isObject(task) || task.id !== taskId || task.seed !== seed || task.mode !== 'exam' || !('correctAnswer' in task)) {
      russianFailure(failures, taskId, '8. Логика оценивания', 'generate() нарушил контракт id, seed, mode или correctAnswer.');
      continue;
    }
    const meta = generator.meta ?? {};
    if (meta.subject !== 'russian' || meta.vprYear !== 2027 || meta.supportsDifficulty !== false
      || typeof meta.codifierTopic !== 'string' || meta.codifierTopic.trim().length === 0) {
      russianFailure(failures, taskId, '8. Логика оценивания', 'meta адаптера нарушает схему паспортизации (subject, vprYear, codifierTopic, supportsDifficulty).');
    }
    if (task.subject !== 'russian' || task.vprYear !== 2027 || task.taskNumber !== meta.taskNumber
      || task.maxPoints !== meta.maxPoints || task.codifierTopic !== meta.codifierTopic) {
      russianFailure(failures, taskId, '8. Логика оценивания', 'task адаптера нарушает схему паспортизации (subject, vprYear, taskNumber, maxPoints, codifierTopic).');
    }
    try {
      const trainingTask = await generator.generate(seed + 100, 2, { mode: 'training' });
      if (!isObject(trainingTask) || trainingTask.id !== taskId || trainingTask.mode !== 'training') {
        russianFailure(failures, taskId, '8. Логика оценивания', 'generate() в режиме training нарушил контракт.');
      }
      if (taskId === 'rus_15' && trainingTask.readingText) {
        russianFailure(failures, taskId, '8. Логика оценивания', 'rus_15 в режиме training не должен прикреплять readingText.');
      }
    } catch (error) {
      russianFailure(failures, taskId, '8. Логика оценивания', `generate(training) вызвал исключение: ${errorMessage(error)}`);
    }
    const maxPoints = generator.meta.maxPoints;
    const evaluate = (answer) => {
      try {
        return generator.evaluate(answer, task);
      } catch (error) {
        russianFailure(failures, taskId, '8. Логика оценивания', `evaluate() вызвал исключение: ${errorMessage(error)}`);
        return null;
      }
    };
    if (automaticIds.has(taskId)) {
      const correct = evaluate(task.correctAnswer);
      if (!isObject(correct) || correct.points !== maxPoints || correct.isFullCorrect !== true) {
        russianFailure(failures, taskId, '8. Логика оценивания', `evaluate(correctAnswer) должен вернуть ${maxPoints} баллов.`);
      }
      const wrong = evaluate(makeWrongAnswer(task.correctAnswer));
      if (!isObject(wrong) || wrong.points !== 0) {
        russianFailure(failures, taskId, '8. Логика оценивания', 'evaluate(неверного ответа) должен вернуть 0 баллов.');
      }
      const partialCase = makeRussianPartialAnswer(taskId, task);
      if (partialCase) {
        const partial = evaluate(partialCase.answer);
        if (!isObject(partial) || partial.points !== partialCase.points) {
          russianFailure(failures, taskId, '8. Логика оценивания',
            `evaluate(частичного ответа) должен вернуть ${partialCase.points} баллов.`);
        }
      }
    } else if (taskId === 'rus_10') {
      const accepted = Array.isArray(task.acceptedAnswers) ? task.acceptedAnswers[0] : task.correctAnswer;
      if (typeof accepted !== 'string') {
        russianFailure(failures, taskId, '8. Логика оценивания', 'Для rus_10 нужен непустой строковый ответ.');
        continue;
      }
      const success = evaluate(accepted.toUpperCase().replace(/ё/g, 'е'));
      if (!isObject(success) || success.points !== 1 || success.isFullCorrect !== true
        || success.needsManualReview !== false || success.canEscalate !== false) {
        russianFailure(failures, taskId, '8. Логика оценивания', 'Нормализованный ответ не прошёл автоуспех.');
      }
      const review = evaluate('заведомо не подходящий ответ');
      if (!isObject(review) || review.points !== 0 || review.needsManualReview !== true || review.canEscalate !== true) {
        russianFailure(failures, taskId, '8. Логика оценивания', 'Непустой несовпавший ответ не эскалируется на ручную проверку.');
      }
      const empty = evaluate('');
      if (!isObject(empty) || empty.points !== 0 || empty.needsManualReview !== false || empty.canEscalate !== false) {
        russianFailure(failures, taskId, '8. Логика оценивания', 'Пустой ответ rus_10 должен завершаться без эскалации.');
      }
    }
    if (manualIds.has(taskId)) {
      const pendingAnswer = taskId === 'rus_01'
        ? { mode: 'notebook', completed: true }
        : { mode: 'text', text: 'Черновик ответа' };
      const pending = evaluate(pendingAnswer);
      if (!isObject(pending) || pending.points !== 0 || pending.needsManualReview !== true) {
        russianFailure(failures, taskId, '8. Логика оценивания', 'Ручной ответ должен ожидать проверки родителем.');
      }
      if (taskId !== 'rus_01' && Array.isArray(task.rubricCriteria) && task.rubricCriteria.length > 0) {
        const fullScores = Object.fromEntries(task.rubricCriteria.map((criterion) => [criterion.id, criterion.maxPoints]));
        const full = evaluate({ mode: 'text', text: 'Ответ', rubricScores: fullScores });
        if (!isObject(full) || full.points !== maxPoints || full.isFullCorrect !== true || full.needsManualReview !== false) {
          russianFailure(failures, taskId, '8. Логика оценивания', 'Полные rubricScores должны дать максимум баллов без повторной эскалации.');
        }
        const partialScores = Object.fromEntries(task.rubricCriteria.map((criterion, index) => [
          criterion.id,
          index === 0 ? (criterion.partialPoints ?? Math.max(0, criterion.maxPoints - 1)) : 0,
        ]));
        const expectedPartial = Math.min(maxPoints, Object.values(partialScores).reduce((sum, value) => sum + value, 0));
        const partial = evaluate({ mode: 'text', text: 'Ответ', rubricScores: partialScores });
        if (!isObject(partial) || partial.points !== expectedPartial || partial.needsManualReview !== false) {
          russianFailure(failures, taskId, '8. Логика оценивания', `Частичные rubricScores должны дать ${expectedPartial} баллов.`);
        }
      }
    }
  }
}

function russianResult(failures, details = {}) {
  const totalRecords = Object.values(details).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
  return {
    passed: failures.length === 0,
    failures,
    summaries: [{
      taskId: 'russian_banks',
      taskNumber: 0,
      iterations: totalRecords,
      entropyIterations: 0,
      failureCount: failures.length,
    }],
    details,
  };
}

async function checkPart1AudioFiles(variants1, failures) {
  let fs = null;
  if (typeof process !== 'undefined' && process.versions?.node) {
    try {
      fs = await import('node:fs/promises');
    } catch {
      fs = null;
    }
  }
  for (const variant of variants1) {
    const raw = variant?.audioFile;
    if (raw === null || raw === undefined) continue;
    const taskId = variant?.id ?? 'p1_unknown';
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) {
      russianFailure(failures, taskId, '1. Схема и метаданные', 'audioFile: пустая строка вместо null.');
      continue;
    }
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(trimmed)) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `audioFile «${trimmed}» должен быть локальным файлом.`);
      continue;
    }
    let normalized = trimmed.replace(/\\/g, '/');
    if (normalized.split('/').includes('..')) {
      russianFailure(failures, taskId, '1. Схема и метаданные', `audioFile «${trimmed}» содержит недопустимый переход «..».`);
      continue;
    }
    normalized = normalized.replace(/^\/+/, '').replace(/^src\//, '');
    if (!normalized.startsWith('audio/russian/')) {
      normalized = `audio/russian/${normalized}`;
    }
    if (!fs) continue;
    try {
      await fs.access(new URL(normalized, import.meta.url));
    } catch {
      russianFailure(failures, taskId, '1. Схема и метаданные', `audioFile «${normalized}» не найден в каталоге src/.`);
    }
  }
}

export async function runRussianQa(options = {}) {
  const thresholds = options.thresholds ?? RUSSIAN_QA_THRESHOLDS;
  const failures = [];
  let banks;
  try {
    banks = await preloadRussianBanks();
  } catch (error) {
    russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `Не удалось загрузить банки: ${errorMessage(error)}`);
    return russianResult(failures);
  }
  try {
    const config = getRussianConfig();
    const part1 = { ...banks.part1, variants: getPart1Variants({ verifiedOnly: false }) };
    const part2 = { ...banks.part2, variants: getPart2Variants({ verifiedOnly: false }) };
    const drills = getDrillsBank({ verifiedOnly: false });
    checkRussianSchema(config, part1, part2, drills, failures);
    const variants1 = Array.isArray(part1?.variants) ? part1.variants : [];
    const variants2 = Array.isArray(part2?.variants) ? part2.variants : [];
    variants1.forEach((variant) => checkPart1Variant(variant, failures));
    await checkPart1AudioFiles(variants1, failures);
    variants2.forEach((variant) => checkPart2Variant(variant, config, failures));
    checkDrillsBank(drills, thresholds, failures);
    checkRussianCoverage(part1, part2, thresholds, failures);
    checkDictationGrader(config, failures);
    if (thresholds.checkAdapters) {
      await checkRussianAdapters(variants1, variants2, failures);
    }
    return russianResult(failures, {
      part1: variants1.length,
      part2: variants2.length,
      stressWords: Array.isArray(drills?.stressWords) ? drills.stressWords.length : 0,
      phoneticSentences: Array.isArray(drills?.phoneticSentences) ? drills.phoneticSentences.length : 0,
      lexicalPairs: Array.isArray(drills?.lexicalPairs) ? drills.lexicalPairs.length : 0,
      morphemeWords: Array.isArray(drills?.morphemeWords) ? drills.morphemeWords.length : 0,
      morphologyItems: Array.isArray(drills?.morphologyItems) ? drills.morphologyItems.length : 0,
    });
  } catch (error) {
    russianFailure(failures, 'russian_banks', '1. Схема и метаданные', `Неизвестная ошибка проверки: ${errorMessage(error)}`);
    return russianResult(failures);
  }
}

function printRussianReport(result) {
  for (const summary of result.summaries) {
    const status = summary.failureCount === 0 ? 'PASS' : 'FAIL';
    console.log(`${status} ${summary.taskId}: ${summary.iterations} записей, ошибок ${summary.failureCount}.`);
  }
  for (const failure of result.failures.slice(0, 50)) {
    console.error(`FAIL ${failure.taskId}; ${failure.invariant}: ${failure.reason}`);
  }
  if (result.failures.length > 50) {
    console.error(`Показаны первые 50 ошибок из ${result.failures.length}.`);
  }
  console.log(result.passed
    ? 'Итог: 100% PASS — банки Русского языка прошли все проверки.'
    : `Итог: FAIL — ошибок: ${result.failures.length}.`);
}

function printReport(result) {
  for (const summary of result.summaries) {
    const status = summary.failureCount === 0 ? 'PASS' : 'FAIL';
    console.log(`${status} ${summary.taskId}: ${summary.iterations} задач, разнообразие ${summary.entropyIterations}, ошибок ${summary.failureCount}.`);
  }
  const shownFailures = result.failures.slice(0, 50);
  for (const failure of shownFailures) {
    console.error(`FAIL ${failure.taskId}; seed=${failure.seed ?? '—'}; difficulty=${failure.difficulty ?? '—'}; ${failure.invariant}: ${failure.reason}`);
  }
  if (result.failures.length > shownFailures.length) {
    console.error(`Показаны первые ${shownFailures.length} ошибок из ${result.failures.length}.`);
  }
  if (result.summaries.length === 0) {
    console.log('PASS: зарегистрировано 0 генераторов; пока нечего прогонять.');
  }
  console.log(result.passed ? 'Итог: PASS — все проверки пройдены.' : `Итог: FAIL — ошибок: ${result.failures.length}.`);
}

export function main(args = process.argv.slice(2)) {
  if (args.length > 1) {
    console.error('Использование: node src/qa-cli.mjs [math|russian|номер задания от 1 до 11]');
    return 1;
  }
  const mode = args[0];
  if (mode !== undefined && /^\d+$/.test(mode) && (Number(mode) < 1 || Number(mode) > 11)) {
    console.error('Номер задания должен быть от 1 до 11.');
    return 1;
  }
  if (mode !== undefined && mode !== 'math' && mode !== 'russian' && !/^(?:[1-9]|1[01])$/.test(mode)) {
    console.error('Использование: node src/qa-cli.mjs [math|russian|номер задания от 1 до 11]');
    return 1;
  }
  if (mode === 'russian') {
    return runRussianQa().then((result) => {
      printRussianReport(result);
      return result.passed ? 0 : 1;
    });
  }
  if (mode === undefined) {
    return (async () => {
      const mathResult = runQa();
      printReport(mathResult);
      const russianResult = await runRussianQa();
      printRussianReport(russianResult);
      return mathResult.passed && russianResult.passed ? 0 : 1;
    })();
  }
  const taskNumber = mode === 'math' ? null : Number(mode);
  const result = runQa({ taskNumber });
  printReport(result);
  return result.passed ? 0 : 1;
}

if (typeof process !== 'undefined' && process.argv?.[1]) {
  import('node:url').then(({ pathToFileURL }) => {
    if (import.meta.url === pathToFileURL(process.argv[1]).href) {
      Promise.resolve()
        .then(() => main())
        .then((code) => {
          process.exitCode = code;
        })
        .catch((error) => {
          console.error(`Не удалось запустить консольный QA-раннер: ${error.message}`);
          process.exitCode = 1;
        });
    }
  }).catch((error) => {
    console.error(`Не удалось запустить консольный QA-раннер: ${error.message}`);
    process.exitCode = 1;
  });
}

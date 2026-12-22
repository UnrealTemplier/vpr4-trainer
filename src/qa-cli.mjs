#!/usr/bin/env node
import { getGenerator, getRegisteredGenerators } from './js/generators/math/index.js';
import { createRng, hashSeed } from './js/engine/rng.js';
import { MAX_GRADE4_VALUE } from './js/generators/math/validators.js';

const DEFAULT_ITERATIONS = 1000;
const DEFAULT_ENTROPY_ITERATIONS = 100;
const FORBIDDEN_TEXT = ['undefined', 'null', 'NaN', 'Infinity', '[object Object]'];
const NUMBER_SOURCE = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const NUMBER_PATTERN = new RegExp(NUMBER_SOURCE, 'g');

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
  if (task.id !== generator.meta.id) {
    issues.push(`id задачи должен быть «${generator.meta.id}».`);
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
  if (args.length > 1 || (args.length === 1 && !/^[1-9]\d?$/.test(args[0]))) {
    console.error('Использование: node src/qa-cli.mjs [номер задания от 1 до 11]');
    return 1;
  }
  const taskNumber = args.length === 1 ? Number(args[0]) : null;
  if (taskNumber !== null && taskNumber > 11) {
    console.error('Номер задания должен быть от 1 до 11.');
    return 1;
  }
  const result = runQa({ taskNumber });
  printReport(result);
  return result.passed ? 0 : 1;
}

if (typeof process !== 'undefined' && process.argv?.[1]) {
  import('node:url').then(({ pathToFileURL }) => {
    if (import.meta.url === pathToFileURL(process.argv[1]).href) {
      process.exitCode = main();
    }
  }).catch((error) => {
    console.error(`Не удалось запустить консольный QA-раннер: ${error.message}`);
    process.exitCode = 1;
  });
}

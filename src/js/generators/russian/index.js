import { part1Generators } from './part1-tasks.js';
import { drillGenerators } from './drill-tasks.js';
import { textGenerators } from './text-tasks.js';

const registry = new Map();

export const generatorRegistry = registry;
export const RUSSIAN_GENERATORS = registry;
export const GENERATORS = registry;

function readGenerator(taskOrGenerator, maybeGenerator) {
  const generator = maybeGenerator ?? taskOrGenerator;
  if (!generator || typeof generator !== 'object') {
    throw new TypeError('Адаптер должен быть объектом.');
  }
  const meta = generator.meta;
  if (!meta || typeof meta !== 'object') {
    throw new TypeError('У адаптера должно быть описание meta.');
  }
  let taskNumber = maybeGenerator === undefined ? meta.taskNumber : Number(taskOrGenerator);
  if (maybeGenerator !== undefined && typeof taskOrGenerator === 'string' && /^rus_\d+$/.test(taskOrGenerator)) {
    taskNumber = Number(taskOrGenerator.slice(4));
  }
  if (!Number.isInteger(taskNumber) || taskNumber < 1 || taskNumber > 15) {
    throw new RangeError('Номер задания должен быть целым числом от 1 до 15.');
  }
  const expectedId = `rus_${String(taskNumber).padStart(2, '0')}`;
  if (meta.id !== expectedId || meta.taskNumber !== taskNumber) {
    throw new RangeError('Идентификатор и номер в meta не совпадают с регистрируемым заданием.');
  }
  if (typeof generator.generate !== 'function' || typeof generator.evaluate !== 'function') {
    throw new TypeError('Адаптер должен содержать методы generate() и evaluate().');
  }
  return { generator, taskNumber };
}

export function registerRussianGenerator(taskOrGenerator, maybeGenerator) {
  const { generator, taskNumber } = readGenerator(taskOrGenerator, maybeGenerator);
  if (registry.has(taskNumber)) {
    throw new Error(`Адаптер задания №${taskNumber} уже зарегистрирован.`);
  }
  registry.set(taskNumber, generator);
  return generator;
}

export function registerRussianGenerators(generators) {
  if (!generators || typeof generators[Symbol.iterator] !== 'function') {
    throw new TypeError('Передайте массив или другой перебираемый набор адаптеров.');
  }
  for (const generator of generators) {
    registerRussianGenerator(generator);
  }
  return getRegisteredRussianGenerators();
}

export function getRussianGenerator(taskNumberOrId) {
  if (typeof taskNumberOrId === 'number' || /^\d+$/.test(String(taskNumberOrId ?? ''))) {
    return registry.get(Number(taskNumberOrId)) ?? null;
  }
  const taskId = String(taskNumberOrId ?? '');
  return [...registry.values()].find((generator) => generator.meta.id === taskId) ?? null;
}

export function getRegisteredRussianGenerators() {
  return [...registry.entries()]
    .sort(([firstNumber], [secondNumber]) => firstNumber - secondNumber)
    .map(([, generator]) => generator);
}

export function hasRussianGenerator(taskNumberOrId) {
  return getRussianGenerator(taskNumberOrId) !== null;
}

export function getRussianRegistrySize() {
  return registry.size;
}

export const getAllRussianGenerators = getRegisteredRussianGenerators;
export const getRussianGeneratorByNumber = getRussianGenerator;

registerRussianGenerators([...part1Generators, ...drillGenerators, ...textGenerators]);

export * from './part1-tasks.js';
export * from './drill-tasks.js';
export * from './text-tasks.js';

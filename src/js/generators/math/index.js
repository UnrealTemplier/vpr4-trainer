import task01 from './task01.js';
import task02 from './task02.js';
import task03 from './task03.js';
import task04 from './task04.js';
import task05 from './task05.js';
import task06 from './task06.js';
import task07 from './task07.js';
import task08 from './task08.js';
import task09 from './task09.js';
import task10 from './task10.js';
import task11 from './task11.js';

const registry = new Map();

export const generatorRegistry = registry;
export const GENERATORS = registry;

function readGenerator(taskOrGenerator, maybeGenerator) {
  const generator = maybeGenerator ?? taskOrGenerator;
  if (!generator || typeof generator !== 'object') {
    throw new TypeError('Генератор должен быть объектом.');
  }
  const meta = generator.meta;
  if (!meta || typeof meta !== 'object') {
    throw new TypeError('У генератора должно быть описание meta.');
  }
  const taskNumber = maybeGenerator === undefined ? meta.taskNumber : Number(taskOrGenerator);
  if (!Number.isInteger(taskNumber) || taskNumber < 1 || taskNumber > 11) {
    throw new RangeError('Номер задания должен быть целым числом от 1 до 11.');
  }
  if (meta.taskNumber !== taskNumber) {
    throw new RangeError('Номер в meta не совпадает с регистрируемым номером.');
  }
  if (typeof meta.id !== 'string' || meta.id.length === 0) {
    throw new TypeError('У генератора должен быть идентификатор meta.id.');
  }
  if (typeof generator.generate !== 'function' || typeof generator.evaluate !== 'function') {
    throw new TypeError('Генератор должен содержать методы generate() и evaluate().');
  }
  return { generator, taskNumber };
}

export function registerGenerator(taskOrGenerator, maybeGenerator) {
  const { generator, taskNumber } = readGenerator(taskOrGenerator, maybeGenerator);
  if (registry.has(taskNumber)) {
    throw new Error(`Генератор задания №${taskNumber} уже зарегистрирован.`);
  }
  registry.set(taskNumber, generator);
  return generator;
}

export function registerGenerators(generators) {
  if (!generators || typeof generators[Symbol.iterator] !== 'function') {
    throw new TypeError('Передайте массив или другой перебираемый набор генераторов.');
  }
  for (const generator of generators) {
    registerGenerator(generator);
  }
  return getRegisteredGenerators();
}

export function getGenerator(taskNumberOrId) {
  if (typeof taskNumberOrId === 'number' || /^\d+$/.test(String(taskNumberOrId))) {
    return registry.get(Number(taskNumberOrId)) ?? null;
  }
  const taskId = String(taskNumberOrId ?? '');
  return [...registry.values()].find((generator) => generator.meta.id === taskId) ?? null;
}

export function getRegisteredGenerators() {
  return [...registry.entries()]
    .sort(([firstNumber], [secondNumber]) => firstNumber - secondNumber)
    .map(([, generator]) => generator);
}

export function hasGenerator(taskNumberOrId) {
  return getGenerator(taskNumberOrId) !== null;
}

export function getRegistrySize() {
  return registry.size;
}

export const getAllGenerators = getRegisteredGenerators;
export const getGeneratorByNumber = getGenerator;
export const registerMathGenerator = registerGenerator;

registerGenerators([task01, task02, task03, task04, task05, task06, task07, task08, task09, task10, task11]);

import { createRng, hashSeed } from './rng.js';

const RESOURCES = Object.freeze({
  config: '../../config/russian-vpr2027.json',
  part1: '../../data/russian/variants-part1.json',
  part2: '../../data/russian/variants-part2.json',
  drills: '../../data/russian/drills-bank.json',
});

const DRILL_KEYS = Object.freeze([
  'stressWords',
  'phoneticSentences',
  'lexicalPairs',
  'morphemeWords',
  'morphologyItems',
]);

let banksCache = null;
let loadingPromise = null;
let cacheGeneration = 0;

function isNodeRuntime() {
  return typeof window === 'undefined'
    && typeof process !== 'undefined'
    && Boolean(process.versions?.node);
}

async function readResource(path) {
  const url = new URL(path, import.meta.url);
  if (isNodeRuntime()) {
    const { readFile } = await import('node:fs/promises');
    return JSON.parse(await readFile(url, 'utf8'));
  }
  const response = await fetch(url.href);
  if (!response || response.ok === false) {
    const status = response?.status ?? 'нет ответа';
    throw new Error(`Не удалось загрузить ${path}: HTTP ${status}.`);
  }
  return response.json();
}

function assertLoaded() {
  if (!banksCache) {
    throw new Error('Сначала дождитесь завершения preloadRussianBanks().');
  }
}

function verifiedItems(items, verifiedOnly) {
  const source = Array.isArray(items) ? items : [];
  return verifiedOnly ? source.filter((item) => item?.verified === true) : source.slice();
}

function itemIdentity(item) {
  if (item && typeof item === 'object') {
    try {
      return `object:${JSON.stringify(item)}`;
    } catch {
      return `reference:${item}`;
    }
  }
  return `${typeof item}:${String(item)}`;
}

/**
 * Загружает конфигурацию и все три банка один раз. Повторные вызовы не выполняют повторный ввод-вывод.
 */
export async function preloadRussianBanks() {
  if (banksCache) {
    return banksCache;
  }
  if (loadingPromise) {
    return loadingPromise;
  }
  const generation = cacheGeneration;
  loadingPromise = (async () => {
    const [config, part1, part2, drills] = await Promise.all([
      readResource(RESOURCES.config),
      readResource(RESOURCES.part1),
      readResource(RESOURCES.part2),
      readResource(RESOURCES.drills),
    ]);
    const loaded = { config, part1, part2, drills };
    if (generation === cacheGeneration) {
      banksCache = loaded;
    }
    return loaded;
  })().catch((error) => {
    if (generation === cacheGeneration) {
      loadingPromise = null;
    }
    throw error;
  });
  return loadingPromise;
}

export function isRussianBanksLoaded() {
  return banksCache !== null;
}

export function resetRussianBanksCache() {
  cacheGeneration += 1;
  banksCache = null;
  loadingPromise = null;
}

export function getRussianConfig() {
  assertLoaded();
  return banksCache.config;
}

export function getPart1Variants({ verifiedOnly = true } = {}) {
  assertLoaded();
  return verifiedItems(banksCache.part1?.variants, verifiedOnly);
}

export function getPart2Variants({ verifiedOnly = true } = {}) {
  assertLoaded();
  return verifiedItems(banksCache.part2?.variants, verifiedOnly);
}

export function getDrillsBank({ verifiedOnly = true } = {}) {
  assertLoaded();
  const drills = banksCache.drills ?? {};
  const result = { ...drills };
  for (const key of DRILL_KEYS) {
    result[key] = verifiedItems(drills[key], verifiedOnly);
  }
  return result;
}

/**
 * Возвращает детерминированную выборку без повторных элементов и без изменения исходного массива.
 */
export function sampleUnique(items, count, seed, salt = '') {
  if (!Array.isArray(items)) {
    throw new TypeError('Для выборки нужен массив элементов.');
  }
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError('Число элементов выборки должно быть неотрицательным целым числом.');
  }
  const uniqueItems = [];
  const seen = new Set();
  for (const item of items) {
    const identity = itemIdentity(item);
    if (!seen.has(identity)) {
      seen.add(identity);
      uniqueItems.push(item);
    }
  }
  if (count > uniqueItems.length) {
    throw new RangeError(`Запрошено ${count} элементов, а уникальных элементов только ${uniqueItems.length}.`);
  }
  if (count === 0) {
    return [];
  }
  const rng = createRng(hashSeed(`${String(salt)}:${String(seed)}`));
  return rng.shuffle(uniqueItems).slice(0, count);
}

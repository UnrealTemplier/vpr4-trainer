import { createRng, hashSeed } from './rng.js';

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
  if (count === 0) return [];
  const rng = createRng(hashSeed(`${String(salt)}:${String(seed)}`));
  return rng.shuffle(uniqueItems).slice(0, count);
}

/**
 * Создаёт независимый изоморфный загрузчик конфигурации и JSON-банков предмета.
 * Пути задаются относительно этого модуля, как и в предметных обёртках.
 */
export function createSubjectBankLoader({ subject, configPath, bankPaths } = {}) {
  if (typeof subject !== 'string' || !subject.trim()) {
    throw new TypeError('Для загрузчика нужен идентификатор предмета.');
  }
  if (typeof configPath !== 'string' || !configPath) {
    throw new TypeError(`Для предмета ${subject} не указан путь к конфигурации.`);
  }
  if (!bankPaths || typeof bankPaths !== 'object' || Array.isArray(bankPaths)) {
    throw new TypeError(`Для предмета ${subject} нужен объект bankPaths.`);
  }
  const paths = { config: configPath };
  for (const [name, path] of Object.entries(bankPaths)) {
    if (!name || typeof path !== 'string' || !path) {
      throw new TypeError(`Некорректный путь банка ${name} предмета ${subject}.`);
    }
    paths[name] = path;
  }

  let banksCache = null;
  let loadingPromise = null;
  let cacheGeneration = 0;

  function assertLoaded() {
    if (!banksCache) {
      throw new Error(`Сначала дождитесь завершения preloadBanks() для предмета ${subject}.`);
    }
  }

  function preloadBanks() {
    if (banksCache) return Promise.resolve(banksCache);
    if (loadingPromise) return loadingPromise;
    const generation = cacheGeneration;
    const promise = (async () => {
      const entries = await Promise.all(Object.entries(paths).map(async ([name, path]) => [
        name,
        await readResource(path),
      ]));
      const loaded = Object.fromEntries(entries);
      if (generation === cacheGeneration) banksCache = loaded;
      return loaded;
    })();
    loadingPromise = promise;
    promise.then(
      () => {
        if (generation === cacheGeneration) loadingPromise = null;
      },
      () => {
        if (generation === cacheGeneration) loadingPromise = null;
      },
    );
    return promise;
  }

  function isBanksLoaded() {
    return banksCache !== null;
  }

  function resetBanksCache() {
    cacheGeneration += 1;
    banksCache = null;
    loadingPromise = null;
  }

  function getConfig() {
    assertLoaded();
    return banksCache.config;
  }

  function getBank(name) {
    assertLoaded();
    if (!Object.prototype.hasOwnProperty.call(banksCache, name)) {
      throw new RangeError(`Банк ${name} не загружен для предмета ${subject}.`);
    }
    return banksCache[name];
  }

  function getVariants({ verifiedOnly = true, part = null } = {}) {
    assertLoaded();
    const names = part
      ? [String(part)]
      : Object.keys(bankPaths).filter((name) => name !== 'drills');
    const result = [];
    for (const name of names) {
      const bank = banksCache[name];
      const items = Array.isArray(bank) ? bank : bank?.variants;
      result.push(...verifiedItems(items, verifiedOnly));
    }
    return result;
  }

  function getDrillsBank({ verifiedOnly = true } = {}) {
    assertLoaded();
    const drills = banksCache.drills ?? {};
    const result = { ...drills };
    for (const [key, value] of Object.entries(drills)) {
      if (Array.isArray(value)) result[key] = verifiedItems(value, verifiedOnly);
    }
    return result;
  }

  return {
    preloadBanks,
    isBanksLoaded,
    resetBanksCache,
    getConfig,
    getBank,
    getVariants,
    getDrillsBank,
    sampleUnique,
  };
}

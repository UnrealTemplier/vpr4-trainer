const ERROR_TYPES = new Set(['spelling', 'punctuation']);

function getScoringConfig(scoringConfig) {
  const config = scoringConfig?.dictationScoring ?? scoringConfig;
  if (!config || typeof config !== 'object') {
    throw new TypeError('Передайте настройки оценивания диктанта.');
  }
  for (const key of ['k1', 'k2']) {
    if (!config[key] || !Array.isArray(config[key].bands)) {
      throw new TypeError(`В настройках оценивания отсутствует таблица ${key}.`);
    }
  }
  return config;
}

function normalizeRuleKey(ruleKey) {
  return typeof ruleKey === 'string' ? ruleKey.trim() : '';
}

function countTypeErrors(errors, type) {
  const typedErrors = errors.filter((error) => error.type === type);
  const ordinaryErrors = typedErrors.filter((error) => error.isRepeated !== true);
  const repeatedErrors = typedErrors.filter((error) => error.isRepeated === true);

  if (ordinaryErrors.length === 0) {
    if (repeatedErrors.length === 0) {
      return { count: 0, ignored: 0 };
    }
    return { count: 1, ignored: repeatedErrors.length - 1 };
  }

  const seenRuleKeys = new Set();
  let count = 0;
  let ignored = repeatedErrors.length;
  for (const error of ordinaryErrors) {
    const ruleKey = normalizeRuleKey(error.ruleKey);
    if (ruleKey) {
      const key = `${type}\u0000${ruleKey}`;
      if (seenRuleKeys.has(key)) {
        ignored += 1;
        continue;
      }
      seenRuleKeys.add(key);
    }
    count += 1;
  }
  return { count, ignored };
}

function pointsForErrorCount(errorCount, bandConfig, label) {
  const band = bandConfig.bands.find((item) => (
    errorCount >= item.minErrors
    && (item.maxErrors === null || errorCount <= item.maxErrors)
  ));
  if (!band || !Number.isFinite(band.points)) {
    throw new RangeError(`Для ${label} нет допустимой полосы оценивания при ${errorCount} ошибках.`);
  }
  return band.points;
}

/**
 * Считает эффективные ошибки и баллы К1/К2 по настройкам из конфигурации ВПР.
 * Повторяющиеся отметки и повторы одного непустого ruleKey не дают лишнего штрафа.
 */
export function gradeDictation(errors, scoringConfig) {
  if (!Array.isArray(errors)) {
    throw new TypeError('Ошибки диктанта должны быть переданы массивом.');
  }
  errors.forEach((error, index) => {
    if (!error || typeof error !== 'object' || !ERROR_TYPES.has(error.type)) {
      throw new TypeError(`Ошибка с индексом ${index} имеет неверный тип.`);
    }
  });
  const config = getScoringConfig(scoringConfig);
  const spelling = countTypeErrors(errors, 'spelling');
  const punctuation = countTypeErrors(errors, 'punctuation');
  const k1 = pointsForErrorCount(spelling.count, config.k1, 'К1');
  const k2 = pointsForErrorCount(punctuation.count, config.k2, 'К2');
  const maxK1 = Number.isInteger(config.k1.maxPoints) ? config.k1.maxPoints : 4;
  const maxK2 = Number.isInteger(config.k2.maxPoints) ? config.k2.maxPoints : 3;
  return {
    k1,
    k2,
    total: k1 + k2,
    maxTotal: maxK1 + maxK2,
    spellingErrors: spelling.count,
    punctuationErrors: punctuation.count,
    repeatedIgnored: spelling.ignored + punctuation.ignored,
  };
}

export default gradeDictation;

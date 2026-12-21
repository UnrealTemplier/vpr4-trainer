/**
 * Программный анализатор русской фонетики для задания №5 ВПР (4 класс, 2026/2027).
 * Проверяет признаки согласных звуков:
 *   - all_hard      (все согласные твёрдые)
 *   - all_soft      (все согласные мягкие)
 *   - all_voiced    (все согласные звонкие)
 *   - all_voiceless (все согласные глухие)
 */

export const TRAITS = Object.freeze([
  'all_hard',
  'all_soft',
  'all_voiced',
  'all_voiceless'
]);

export const TRAIT_LABELS = Object.freeze({
  all_hard: 'все согласные звуки твёрдые',
  all_soft: 'все согласные звуки мягкие',
  all_voiced: 'все согласные звуки звонкие',
  all_voiceless: 'все согласные звуки глухие'
});

const VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);
const SOFTENING_VOWELS = new Set(['е', 'ё', 'и', 'ю', 'я']);
const IOTATED_VOWELS = new Set(['е', 'ё', 'ю', 'я']);
const SIGNS = new Set(['ь', 'ъ']);

const ALWAYS_HARD = new Set(['ж', 'ш', 'ц']);
const ALWAYS_SOFT = new Set(['ч', 'щ', 'й']);

const SONORANTS = new Set(['л', 'м', 'н', 'р', 'й']);
const UNPAIRED_VOICELESS = new Set(['х', 'ц', 'ч', 'щ']);

const VOICED_TO_VOICELESS = Object.freeze({
  б: 'п',
  в: 'ф',
  г: 'к',
  д: 'т',
  ж: 'ш',
  з: 'с'
});

const VOICELESS_TO_VOICED = Object.freeze({
  п: 'б',
  ф: 'в',
  к: 'г',
  т: 'д',
  ш: 'ж',
  с: 'з'
});

const PAIRED_VOICED = new Set(Object.keys(VOICED_TO_VOICELESS));
const PAIRED_VOICELESS = new Set(Object.keys(VOICELESS_TO_VOICED));

// Согласные, перед которыми в живой речи часто возникает ассимиляция по мягкости
const DENTAL_ASSIMILATORS = new Set(['т', 'д', 'с', 'з', 'н', 'ч', 'щ']);
const DENTAL_TARGETS = new Set(['т', 'д', 'с', 'з', 'н']);
const SIBILANT_SOFT_TARGETS = new Set(['с', 'з']);
const LABIAL_LIQUID_SOFT = new Set(['в', 'п', 'б', 'м', 'л']);

// Однобуквенные согласные предлоги (не подходят как целевое слово №5)
const SINGLE_CONSONANT_PREPOSITIONS = new Set(['в', 'к', 'с']);

// Сочетания с непроизносимыми или нестандартно читаемыми согласными
const UNPRONOUNCEABLE_CLUSTERS = [
  'стн', 'здн', 'лнц', 'рдц', 'вств', 'стл', 'ндск', 'нтск', 'стц', 'рдч', 'стск'
];

const SPECIAL_SOUND_CLUSTERS = [
  'сч', 'зч', 'жч', 'дч', 'тч', 'гк', 'гч', 'сш', 'зш', 'сж', 'зж', 'тц', 'дц'
];

// Слова, где «чт» или «чн» читается через [ш]
const SH_READING_WORDS = new Set([
  'что', 'чтобы', 'ничто', 'нечто', 'конечно', 'скучно', 'нарочно',
  'яичница', 'скворечник', 'пустячный', 'горчичник', 'прачечная'
]);

// Наречия/слова на -ого/-его, где «г» НЕ переходит в [в]
const KEEP_G_ENDING_WORDS = new Set([
  'много', 'немного', 'строго', 'нестрого', 'дорого', 'недорого', 'убого', 'полого', 'отлого'
]);

const GENITIVE_G_TO_V_SHORT = new Set([
  'его', 'него', 'того', 'сего', 'кого', 'чего', 'всего', 'никого', 'ничего'
]);

// Частые заимствования, где согласный перед «е» может оставаться твёрдым
const HARD_BEFORE_E_LOANWORDS = new Set([
  'теннис', 'кафе', 'тире', 'шоссе', 'ателье', 'модель', 'компьютер',
  'свитер', 'интернет', 'купе', 'фойе', 'пюре', 'кашне', 'дефис', 'отель'
]);

/**
 * Приводит слово к нижнему регистру, убирает знак ударения и крайние знаки препинания.
 */
export function normalizeWord(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .toLowerCase()
    .replace(/\u0301/g, '')
    .replace(/^[^а-яё-]+|[^а-яё-]+$/g, '')
    .trim();
}

/**
 * Разбивает русское предложение на массив нормализованных слов.
 */
export function tokenizeSentence(sentence) {
  if (typeof sentence !== 'string') return [];
  const matches = sentence.toLowerCase().replace(/\u0301/g, '').match(/[а-яё]+(?:-[а-яё]+)*/g);
  return matches ? matches : [];
}

/**
 * Проверяет, является ли символ русской согласной буквой.
 */
function isConsonantLetter(ch) {
  return (
    ALWAYS_HARD.has(ch) ||
    ALWAYS_SOFT.has(ch) ||
    SONORANTS.has(ch) ||
    PAIRED_VOICED.has(ch) ||
    PAIRED_VOICELESS.has(ch) ||
    UNPAIRED_VOICELESS.has(ch)
  );
}

/**
 * Проверяет орфоэпические и орфографические ловушки, нежелательные в №5 для 4 класса.
 */
function detectOrthoepicTraps(word) {
  const reasons = [];

  if (word.includes('-')) {
    reasons.push('слово с дефисом (неоднозначный разбор в 4 классе)');
  }

  if (SINGLE_CONSONANT_PREPOSITIONS.has(word)) {
    reasons.push('однобуквенный предлог (звучание зависит от следующего слова)');
  }

  if (SH_READING_WORDS.has(word)) {
    reasons.push('особое орфоэпическое чтение сочетания чт/чн как [ш]');
  }

  if (HARD_BEFORE_E_LOANWORDS.has(word)) {
    reasons.push('заимствованное слово с твёрдым согласным перед «е»');
  }

  if (word.endsWith('тся') || word.endsWith('ться')) {
    reasons.push('глагольное окончание -тся/-ться читается как [ца]');
  }

  if (
    GENITIVE_G_TO_V_SHORT.has(word) ||
    (word.length >= 5 && (word.endsWith('ого') || word.endsWith('его')) && !KEEP_G_ENDING_WORDS.has(word))
  ) {
    reasons.push('окончание -ого/-его (буква «г» читается как [в])');
  }

  for (const cluster of UNPRONOUNCEABLE_CLUSTERS) {
    if (word.includes(cluster)) {
      reasons.push(`сочетание с непроизносимым согласным «${cluster}»`);
    }
  }

  for (const cluster of SPECIAL_SOUND_CLUSTERS) {
    if (word.includes(cluster)) {
      reasons.push(`особое звуковое сочетание «${cluster}»`);
    }
  }

  return reasons;
}

/**
 * Выполняет фонетический анализ согласных звуков в одном слове.
 */
export function analyzeWord(rawWord) {
  const word = normalizeWord(rawWord);
  const ambiguousReasons = detectOrthoepicTraps(word);

  // Поток фонем: { kind: 'vowel' } | { kind: 'consonant', ... }
  // Знаки ь и ъ не добавляются в поток, чтобы соседство согласных (просьба, тетрадь) считалось точно.
  const stream = [];
  const letters = [...word];

  for (let i = 0; i < letters.length; i++) {
    const ch = letters[i];
    if (ch === '-' || SIGNS.has(ch)) continue;

    if (VOWELS.has(ch)) {
      const prev = i > 0 ? letters[i - 1] : null;
      const producesYot =
        IOTATED_VOWELS.has(ch) &&
        (prev === null || prev === '-' || VOWELS.has(prev) || SIGNS.has(prev));

      if (producesYot) {
        stream.push({
          kind: 'consonant',
          letter: ch,
          sound: 'й',
          hard: false,
          soft: true,
          baseVoiced: true,
          voiced: true,
          voiceless: false,
          devoiced: false,
          voicedByAssimilation: false,
          source: 'iotated_vowel',
          letterIndex: i
        });
      }

      stream.push({ kind: 'vowel', letter: ch, letterIndex: i });
      continue;
    }

    if (isConsonantLetter(ch)) {
      const next = i + 1 < letters.length ? letters[i + 1] : null;
      let soft = false;

      if (ALWAYS_HARD.has(ch)) {
        soft = false;
      } else if (ALWAYS_SOFT.has(ch)) {
        soft = true;
      } else {
        soft = next !== null && (SOFTENING_VOWELS.has(next) || next === 'ь');
      }

      const baseVoiced = SONORANTS.has(ch) || PAIRED_VOICED.has(ch);

      stream.push({
        kind: 'consonant',
        letter: ch,
        sound: ch,
        hard: !soft,
        soft,
        baseVoiced,
        voiced: baseVoiced,
        voiceless: !baseVoiced,
        devoiced: false,
        voicedByAssimilation: false,
        source: 'letter',
        letterIndex: i
      });
    }
  }

  // Проход по кластерам согласных: оглушение на конце слова, регрессивное оглушение/озвончение
  // и проверка возможной ассимиляции по мягкости.
  let hasAssimilation = false;
  let idx = 0;

  while (idx < stream.length) {
    if (stream[idx].kind !== 'consonant') {
      idx++;
      continue;
    }

    const start = idx;
    while (idx < stream.length && stream[idx].kind === 'consonant') {
      idx++;
    }
    const end = idx; // exclusive
    const cluster = stream.slice(start, end);
    const isWordFinal = end === stream.length;

    // 1. Оглушение парного звонкого на абсолютном конце слова (кроме однобуквенного «в»)
    if (isWordFinal && !SINGLE_CONSONANT_PREPOSITIONS.has(word)) {
      const last = cluster[cluster.length - 1];
      if (PAIRED_VOICED.has(last.letter)) {
        last.sound = VOICED_TO_VOICELESS[last.letter];
        last.voiced = false;
        last.voiceless = true;
        last.devoiced = true;
        hasAssimilation = true;
      }
    }

    // 2. Обратный проход по кластеру (регрессивная ассимиляция по звонкости/глухости)
    for (let j = cluster.length - 2; j >= 0; j--) {
      const curr = cluster[j];
      const nextC = cluster[j + 1];

      // Оглушение парного звонкого перед глухим (в т.ч. уже оглушённым)
      if (PAIRED_VOICED.has(curr.letter) && nextC.voiceless) {
        curr.sound = VOICED_TO_VOICELESS[curr.letter];
        curr.voiced = false;
        curr.voiceless = true;
        curr.devoiced = true;
        hasAssimilation = true;
      }
      // Озвончение парного глухого перед парным звонким (КРОМЕ «в» и сонорных!)
      else if (
        PAIRED_VOICELESS.has(curr.letter) &&
        nextC.voiced &&
        PAIRED_VOICED.has(nextC.sound) &&
        nextC.sound !== 'в'
      ) {
        curr.sound = VOICELESS_TO_VOICED[curr.letter];
        curr.voiced = true;
        curr.voiceless = false;
        curr.voicedByAssimilation = true;
        hasAssimilation = true;
      }
      // Непарный глухой перед парным звонким (кроме «в») — спорное озвончение
      else if (
        UNPAIRED_VOICELESS.has(curr.letter) &&
        nextC.voiced &&
        PAIRED_VOICED.has(nextC.sound) &&
        nextC.sound !== 'в'
      ) {
        ambiguousReasons.push(
          `возможное озвончение непарного глухого «${curr.letter}» перед «${nextC.letter}»`
        );
      }

      // 3. Проверка спорной ассимиляции по мягкости перед мягким согласным
      if (curr.hard && nextC.soft && curr.source === 'letter' && nextC.source === 'letter') {
        const dentalCase = DENTAL_TARGETS.has(curr.letter) && DENTAL_ASSIMILATORS.has(nextC.letter);
        const sibilantCase =
          SIBILANT_SOFT_TARGETS.has(curr.letter) && LABIAL_LIQUID_SOFT.has(nextC.letter);
        if (dentalCase || sibilantCase) {
          ambiguousReasons.push(
            `возможная ассимиляция по мягкости («${curr.letter}» перед мягким «${nextC.letter}»)`
          );
        }
      }
    }
  }

  const consonants = stream
    .filter((item) => item.kind === 'consonant')
    .map(({ kind, ...rest }) => rest);

  const hasConsonants = consonants.length > 0;

  const traits = {
    all_hard: hasConsonants && consonants.every((c) => c.hard),
    all_soft: hasConsonants && consonants.every((c) => c.soft),
    all_voiced: hasConsonants && consonants.every((c) => c.voiced),
    all_voiceless: hasConsonants && consonants.every((c) => c.voiceless)
  };

  // Признаки по «наивному» чтению букв (без оглушения/озвончения) — для выявления ловушек
  const naiveVoicingTraits = {
    all_voiced: hasConsonants && consonants.every((c) => c.baseVoiced),
    all_voiceless: hasConsonants && consonants.every((c) => !c.baseVoiced)
  };

  return {
    word,
    consonants,
    hasConsonants,
    traits,
    naiveVoicingTraits,
    hasAssimilation,
    ambiguousReasons: [...new Set(ambiguousReasons)]
  };
}

/**
 * Проверяет, удовлетворяет ли слово указанному фонетическому признаку.
 */
export function matchesTrait(rawWord, trait) {
  if (!TRAITS.includes(trait)) {
    throw new Error(`Неизвестный фонетический признак: "${trait}"`);
  }
  const analysis = analyzeWord(rawWord);
  return analysis.traits[trait];
}

/**
 * Возвращает список анализов всех слов в предложении, удовлетворяющих признаку.
 */
export function findMatchingWords(sentence, trait) {
  if (!TRAITS.includes(trait)) {
    throw new Error(`Неизвестный фонетический признак: "${trait}"`);
  }
  const tokens = tokenizeSentence(sentence);
  return tokens.map((t) => analyzeWord(t)).filter((a) => a.traits[trait]);
}

/**
 * Строгая QA-валидация элемента задания №5 (`rus_05`).
 *
 * @param {{ sentence: string, trait: string, correctWord: string }} item
 * @param {{
 *   forbidAssimilationOnCorrect?: boolean,
 *   forbidAmbiguityOnCorrect?: boolean,
 *   forbidTrickyDistractors?: boolean
 * }} [options]
 * @returns {{ valid: boolean, errors: string[], warnings: string[], matches: string[], analyses: object[] }}
 */
export function validateTask05Item(item, options = {}) {
  const {
    forbidAssimilationOnCorrect = true,
    forbidAmbiguityOnCorrect = true,
    forbidTrickyDistractors = false
  } = options;

  const errors = [];
  const warnings = [];

  if (!item || typeof item !== 'object') {
    return { valid: false, errors: ['Некорректный объект задания №5'], warnings, matches: [], analyses: [] };
  }

  const { sentence, trait, correctWord } = item;

  if (typeof sentence !== 'string' || !sentence.trim()) {
    errors.push('Отсутствует текст предложения (sentence)');
  }
  if (!TRAITS.includes(trait)) {
    errors.push(`Неизвестный признак trait: "${trait}"`);
  }

  const normalizedCorrect = normalizeWord(correctWord);
  if (!normalizedCorrect) {
    errors.push('Отсутствует правильное слово (correctWord)');
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings, matches: [], analyses: [] };
  }

  const tokens = tokenizeSentence(sentence);
  const analyses = tokens.map((t) => analyzeWord(t));

  // Проверка присутствия correctWord в предложении
  const correctAnalysis = analyses.find((a) => a.word === normalizedCorrect);
  if (!correctAnalysis) {
    errors.push(`Слово «${normalizedCorrect}» не найдено в предложении «${sentence}»`);
    return { valid: false, errors, warnings, matches: [], analyses };
  }

  // Проверка самого правильного слова
  if (!correctAnalysis.hasConsonants) {
    errors.push(`В слове «${normalizedCorrect}» нет согласных звуков`);
  } else if (!correctAnalysis.traits[trait]) {
    errors.push(
      `Слово «${normalizedCorrect}» НЕ соответствует признаку «${TRAIT_LABELS[trait]}»`
    );
  }

  if (forbidAmbiguityOnCorrect && correctAnalysis.ambiguousReasons.length > 0) {
    errors.push(
      `Слово «${normalizedCorrect}» содержит спорную фонетику: ${correctAnalysis.ambiguousReasons.join('; ')}`
    );
  }

  if (forbidAssimilationOnCorrect && correctAnalysis.hasAssimilation) {
    errors.push(
      `Слово «${normalizedCorrect}» содержит оглушение/озвончение (для надёжности в 4 классе выберите слово без ассимиляции)`
    );
  }

  // Проверка единственности ответа среди всех слов предложения
  const matchingAnalyses = analyses.filter((a) => a.traits[trait]);
  const uniqueMatchingWords = [...new Set(matchingAnalyses.map((a) => a.word))];

  if (uniqueMatchingWords.length === 0) {
    errors.push(`В предложении нет ни одного слова с признаком «${TRAIT_LABELS[trait]}»`);
  } else if (uniqueMatchingWords.length > 1) {
    errors.push(
      `Нарушена единственность ответа для «${TRAIT_LABELS[trait]}»: подходят сразу несколько слов (${uniqueMatchingWords.join(', ')})`
    );
  } else if (uniqueMatchingWords[0] !== normalizedCorrect) {
    errors.push(
      `Единственное подходящее слово — «${uniqueMatchingWords[0]}», а в ключе указано «${normalizedCorrect}»`
    );
  }

  // Проверка дистракторов на скрытые ловушки (например, слово совпадает по буквам, но не по звукам из-за оглушения)
  const isVoicingTrait = trait === 'all_voiced' || trait === 'all_voiceless';
  for (const a of analyses) {
    if (a.word === normalizedCorrect) continue;

    if (isVoicingTrait && a.hasAssimilation && !a.traits[trait] && a.naiveVoicingTraits[trait]) {
      const msg = `Слово-дистрактор «${a.word}» по буквам похоже на «${TRAIT_LABELS[trait]}», но меняется из-за оглушения/озвончения`;
      if (forbidTrickyDistractors) {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    }

    if (a.ambiguousReasons.length > 0 && a.traits[trait]) {
      errors.push(`Спорный дистрактор «${a.word}» подходит под условие: ${a.ambiguousReasons.join('; ')}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    matches: uniqueMatchingWords,
    analyses
  };
}

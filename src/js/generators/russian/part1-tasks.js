import {
  clone,
  createTask,
  makeEvaluation,
  makeManualEvaluation,
  selectVariant,
} from './common.js';

const ALLOWED_ROLES = new Set(['subject', 'predicate', 'none']);
const ALLOWED_POS = new Set(['сущ.', 'прил.', 'глаг.', 'мест.', 'предл.', 'союз', 'нареч.', 'числ.', 'част.']);

function wordsFromSentence(sentence) {
  if (typeof sentence !== 'string') {
    return [];
  }
  return sentence.match(/[а-яё]+/giu) ?? [];
}

function sentenceByIndex(variant, index) {
  const sentences = Array.isArray(variant?.dictation?.sentences) ? variant.dictation.sentences : [];
  return sentences.find((sentence) => sentence?.index === index) ?? sentences[index - 1] ?? null;
}

function toInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function indexSet(values) {
  if (!Array.isArray(values)) {
    return null;
  }
  const result = new Set();
  for (const value of values) {
    const index = toInteger(value);
    if (index === null) {
      return null;
    }
    result.add(index);
  }
  return result;
}

function symmetricDifferenceSize(first, second) {
  let size = 0;
  for (const value of first) {
    if (!second.has(value)) size += 1;
  }
  for (const value of second) {
    if (!first.has(value)) size += 1;
  }
  return size;
}

function intersectionSize(first, second) {
  let size = 0;
  for (const value of first) {
    if (second.has(value)) size += 1;
  }
  return size;
}

function evaluateHomogeneous(userAnswer, task) {
  const expected = task?.correctAnswer;
  const actualSentence = toInteger(userAnswer?.sentenceIndex);
  const actualWords = indexSet(userAnswer?.wordIndices);
  const expectedWords = indexSet(expected?.wordIndices);
  if (actualSentence === null || actualWords === null || expectedWords === null) {
    return makeEvaluation(0, 2, 'Ответ неверный. Выбери предложение и отметь слова ещё раз.');
  }
  const words = Array.isArray(task?.words) ? task.words : null;
  const indicesInRange = !words || [...actualWords].every((index) => index >= 0 && index < words.length);
  if (!indicesInRange) {
    return makeEvaluation(0, 2, 'Ответ неверный. Индексы слов должны относиться к выбранному предложению.');
  }
  const sentenceCorrect = actualSentence === expected?.sentenceIndex;
  if (!sentenceCorrect) {
    return makeEvaluation(0, 2, 'Ответ неверный. Проверь номер предложения в тексте диктанта.');
  }
  if (symmetricDifferenceSize(actualWords, expectedWords) === 0) {
    return makeEvaluation(2, 2, 'Ответ верный: предложение и все однородные члены выбраны правильно.');
  }
  const difference = symmetricDifferenceSize(actualWords, expectedWords);
  if (difference <= 1 && intersectionSize(actualWords, expectedWords) >= 1) {
    return makeEvaluation(1, 2, 'Частично верно: в наборе слов есть одна лишняя или одна пропущенная отметка.');
  }
  return makeEvaluation(0, 2, 'Ответ неверный. Сверь отмеченные слова с условием задания.');
}

function normalizedArray(values, allowed) {
  if (!Array.isArray(values)) {
    return null;
  }
  return values.map((value) => {
    if (typeof value !== 'string') {
      return '';
    }
    const normalized = value.trim().toLowerCase();
    return allowed.has(normalized) ? normalized : '';
  });
}

function evaluateSentenceParse(userAnswer, task) {
  const expectedRoles = Array.isArray(task?.correctAnswer?.roles) ? task.correctAnswer.roles : [];
  const expectedPos = Array.isArray(task?.correctAnswer?.pos) ? task.correctAnswer.pos : [];
  if (!Array.isArray(userAnswer?.roles) || !Array.isArray(userAnswer?.pos)
    || userAnswer.roles.length !== expectedRoles.length || userAnswer.pos.length !== expectedPos.length) {
    return makeEvaluation(0, 3, 'Ответ неверный. Укажи роль и часть речи для каждого слова.');
  }
  const actualRoles = normalizedArray(userAnswer.roles, ALLOWED_ROLES);
  const actualPos = normalizedArray(userAnswer.pos, ALLOWED_POS);
  const expectedRolesNormalized = normalizedArray(expectedRoles, ALLOWED_ROLES);
  const expectedPosNormalized = normalizedArray(expectedPos, ALLOWED_POS);
  if (!actualRoles || !actualPos || !expectedRolesNormalized || !expectedPosNormalized) {
    return makeEvaluation(0, 3, 'Ответ неверный. Проверь формат разбора предложения.');
  }
  const rolesCorrect = actualRoles.every((role, index) => role === expectedRolesNormalized[index]);
  let posErrors = 0;
  actualPos.forEach((part, index) => {
    if (part !== expectedPosNormalized[index]) posErrors += 1;
  });
  const rolePoints = rolesCorrect ? 1 : 0;
  const posPoints = posErrors === 0 ? 2 : posErrors === 1 ? 1 : 0;
  const points = rolePoints + posPoints;
  const feedback = points === 3
    ? 'Ответ верный: главные члены и части речи разобраны без ошибок.'
    : points > 0
      ? 'Частично верно. Проверь главные члены или части речи в разборе.'
      : 'Ответ неверный. Сверь разбор с эталоном.';
  return makeEvaluation(points, 3, feedback);
}

export const rus01Generator = {
  meta: {
    id: 'rus_01',
    subject: 'russian',
    taskNumber: 1,
    title: 'Диктант',
    vprYear: 2027,
    maxPoints: 7,
    checkType: 'manual',
    widgetType: 'dictation_notebook',
    codifierTopic: '1.1 Орфография и пунктуация (диктант)',
    supportsDifficulty: false,
    subTypes: ['dictation'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const variant = selectVariant(1, seed, options);
    const dictation = clone(variant.dictation);
    return createTask({
      id: 'rus_01',
      seed,
      difficulty,
      options,
      meta: rus01Generator.meta,
      prompt: 'Запиши диктант в бумажную тетрадь. Не исправляй текст во время диктовки.',
      widgetType: 'dictation_notebook',
      checkType: 'manual',
      maxPoints: 7,
      correctAnswer: { mode: 'notebook', completed: true },
      hints: ['Сначала послушай всю фразу, потом запиши её по слову.'],
      solutionSteps: [dictation.fullText],
      fields: [{ name: 'completed', label: 'Диктант записан в тетради', type: 'checkbox' }],
      extra: {
        subType: variant.id,
        variantId: variant.id,
        title: variant.title,
        audioFile: variant.audioFile ?? null,
        dictation,
        dictationDone: false,
      },
    });
  },

  evaluate(userAnswer, task) {
    if (userAnswer && typeof userAnswer === 'object' && userAnswer.selfCheck === true
      && Number.isInteger(userAnswer.k1) && Number.isInteger(userAnswer.k2)) {
      const k1 = Math.max(0, Math.min(4, userAnswer.k1));
      const k2 = Math.max(0, Math.min(3, userAnswer.k2));
      const points = k1 + k2;
      return makeEvaluation(
        points,
        7,
        `Самопроверка диктанта завершена (К1: ${k1} из 4, К2: ${k2} из 3).`,
        { needsManualReview: false },
      );
    }
    return makeManualEvaluation('Диктант отправлен на проверку родителю по критериям К1 и К2.');
  },
};

export const rus02Generator = {
  meta: {
    id: 'rus_02',
    subject: 'russian',
    taskNumber: 2,
    title: 'Однородные члены предложения',
    vprYear: 2027,
    maxPoints: 2,
    checkType: 'auto',
    widgetType: 'sentence_homogeneous',
    codifierTopic: '4.1 Синтаксис: однородные члены предложения',
    supportsDifficulty: false,
    subTypes: ['homogeneous'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const variant = selectVariant(1, seed, options);
    const source = variant.task02;
    const sentence = sentenceByIndex(variant, source.targetSentenceIndex);
    if (!sentence) {
      throw new Error(`В варианте ${variant.id} не найдено предложение задания rus_02.`);
    }
    const words = wordsFromSentence(sentence.text);
    const correctAnswer = {
      sentenceIndex: source.targetSentenceIndex,
      wordIndices: [...source.homogeneousWordIndices],
    };
    return createTask({
      id: 'rus_02',
      seed,
      difficulty,
      options,
      meta: rus02Generator.meta,
      prompt: source.prompt,
      widgetType: 'sentence_homogeneous',
      checkType: 'auto',
      maxPoints: 2,
      correctAnswer,
      hints: source.hints ?? [],
      solutionSteps: [source.explanation ?? 'Сверь отмеченные слова с однородными членами предложения.'],
      fields: [
        { name: 'sentenceIndex', label: 'Номер предложения', type: 'number' },
        { name: 'wordIndices', label: 'Индексы однородных слов', type: 'indices' },
      ],
      extra: {
        subType: variant.id,
        variantId: variant.id,
        title: variant.title,
        targetSentenceIndex: source.targetSentenceIndex,
        sentence: sentence.text,
        words,
        homogeneousWordIndices: [...source.homogeneousWordIndices],
        explanation: source.explanation ?? '',
        dictation: clone(variant.dictation),
      },
    });
  },

  evaluate(userAnswer, task) {
    return evaluateHomogeneous(userAnswer, task);
  },
};

export const rus03Generator = {
  meta: {
    id: 'rus_03',
    subject: 'russian',
    taskNumber: 3,
    title: 'Разбор предложения',
    vprYear: 2027,
    maxPoints: 3,
    checkType: 'auto',
    widgetType: 'sentence_parse',
    codifierTopic: '4.2 Синтаксический и морфологический разбор предложения',
    supportsDifficulty: false,
    subTypes: ['sentence_parse'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const variant = selectVariant(1, seed, options);
    const source = variant.task03;
    const tokens = clone(source.tokens ?? []);
    if (tokens.length === 0) {
      throw new Error(`В варианте ${variant.id} не найден разбор предложения rus_03.`);
    }
    const correctAnswer = {
      roles: tokens.map((token) => token.role),
      pos: tokens.map((token) => token.pos),
    };
    return createTask({
      id: 'rus_03',
      seed,
      difficulty,
      options,
      meta: rus03Generator.meta,
      prompt: source.prompt,
      widgetType: 'sentence_parse',
      checkType: 'auto',
      maxPoints: 3,
      correctAnswer,
      hints: source.hints ?? [],
      solutionSteps: [source.explanation ?? 'Сверь главные члены и части речи каждого слова.'],
      fields: [
        { name: 'roles', label: 'Главные члены', type: 'roles' },
        { name: 'pos', label: 'Части речи', type: 'pos' },
      ],
      extra: {
        subType: variant.id,
        variantId: variant.id,
        title: variant.title,
        targetSentenceIndex: source.targetSentenceIndex,
        tokens,
        explanation: source.explanation ?? '',
        dictation: clone(variant.dictation),
      },
    });
  },

  evaluate(userAnswer, task) {
    return evaluateSentenceParse(userAnswer, task);
  },
};

export const part1Generators = [rus01Generator, rus02Generator, rus03Generator];

export default part1Generators;

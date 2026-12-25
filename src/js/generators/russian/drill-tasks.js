import { normalizeWord, TRAIT_LABELS } from '../../engine/phonetics-ru.js';
import {
  clone,
  createTask,
  getDrillOrExamSource,
  makeEvaluation,
  normalizeText,
} from './common.js';

const MORPHEME_TYPES = new Set(['prefix', 'root', 'suffix', 'ending']);

function toInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function variantFields(variant) {
  if (!variant) {
    return {};
  }
  const fields = {
    variantId: variant.id,
    title: variant.title,
  };
  if (variant.readingText !== undefined) {
    const readingText = clone(variant.readingText);
    if (readingText && typeof readingText === 'object' && !Array.isArray(readingText)
      && !readingText.title && variant.title) {
      readingText.title = variant.title;
    }
    fields.readingText = readingText;
  }
  return fields;
}

function evaluateStress(userAnswer, task) {
  const expected = task?.correctAnswer;
  if (!Array.isArray(userAnswer) || userAnswer.length !== 4
    || !Array.isArray(expected) || expected.length !== 4) {
    return makeEvaluation(0, 2, 'Ответ неверный. Укажи ударную гласную в каждом из четырёх слов.');
  }
  let matches = 0;
  for (let index = 0; index < 4; index += 1) {
    if (toInteger(userAnswer[index]) === expected[index]) {
      matches += 1;
    }
  }
  const points = matches === 4 ? 2 : matches === 3 ? 1 : 0;
  const feedback = points === 2
    ? 'Ответ верный: ударения расставлены правильно.'
    : points === 1
      ? 'Частично верно: одно ударение нужно проверить ещё раз.'
      : 'Ответ неверный. Проверь ударные гласные по подсказкам.';
  return makeEvaluation(points, 2, feedback);
}

function evaluatePhonetic(userAnswer, task) {
  const actual = typeof userAnswer === 'string' ? normalizeWord(userAnswer) : '';
  const expected = normalizeWord(task?.correctAnswer);
  const correct = actual.length > 0 && actual === expected;
  return makeEvaluation(correct ? 1 : 0, 1, correct
    ? 'Ответ верный: выбрано единственное подходящее слово.'
    : 'Ответ неверный. Проверь согласные звуки каждого слова в предложении.');
}

function evaluateLexical(userAnswer, task) {
  const normalized = normalizeText(userAnswer);
  if (!normalized) {
    return makeEvaluation(0, 1, 'Ответ пуст. Впиши слово или отправь его на проверку родителю.', {
      needsManualReview: false,
      canEscalate: false,
    });
  }
  const accepted = Array.isArray(task?.acceptedAnswers) && task.acceptedAnswers.length > 0
    ? task.acceptedAnswers
    : [task?.correctAnswer];
  const correct = accepted.some((answer) => normalizeText(answer) === normalized);
  if (correct) {
    return makeEvaluation(1, 1, 'Ответ верный: слово подобрано правильно.', {
      needsManualReview: false,
      canEscalate: false,
    });
  }
  return makeEvaluation(0, 1, 'Ответ требует проверки родителем: возможно, подобран редкий, но подходящий синоним или антоним.', {
    needsManualReview: true,
    canEscalate: true,
  });
}

function normalizeMorphemes(values) {
  const source = values && !Array.isArray(values) && typeof values === 'object'
    ? values.morphemes
    : values;
  if (!Array.isArray(source)) {
    return null;
  }
  const result = [];
  for (const value of source) {
    if (!value || typeof value !== 'object' || typeof value.type !== 'string' || typeof value.text !== 'string') {
      return null;
    }
    const type = value.type.trim().toLowerCase();
    if (!MORPHEME_TYPES.has(type)) {
      return null;
    }
    const text = normalizeText(value.text);
    if (type !== 'ending' && text.length === 0) {
      return null;
    }
    result.push({ type, text });
  }
  return result;
}

function sameMorphemes(first, second) {
  if (!first || !second || first.length !== second.length) {
    return false;
  }
  return first.every((morpheme, index) => (
    morpheme.type === second[index].type && morpheme.text === second[index].text
  ));
}

function singleRoot(morphemes) {
  const roots = morphemes.filter((morpheme) => morpheme.type === 'root');
  return roots.length === 1 ? roots[0] : null;
}

function morphemeEqual(first, second) {
  return first.type === second.type && first.text === second.text;
}

export function morphemeEditDistance(first, second) {
  const rows = first.length + 1;
  const cols = second.length + 1;
  const dp = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 0; i < rows; i += 1) dp[i][0] = i;
  for (let j = 0; j < cols; j += 1) dp[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = morphemeEqual(first[i - 1], second[j - 1]) ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[first.length][second.length];
}

export function scoreMorphemeAnswer(actualValue, expectedValue, alternatives = []) {
  const actual = normalizeMorphemes(actualValue);
  if (!actual) {
    return {
      points: 0,
      maxPoints: 2,
      isFullCorrect: false,
      feedback: 'Ответ неверный. Проверь типы и границы морфем.',
    };
  }
  const expectedVariants = [expectedValue, ...(Array.isArray(alternatives) ? alternatives : [])]
    .map((variant) => normalizeMorphemes(variant))
    .filter(Boolean);
  if (expectedVariants.some((expected) => sameMorphemes(actual, expected))) {
    return {
      points: 2,
      maxPoints: 2,
      isFullCorrect: true,
      feedback: 'Ответ верный: состав слова разобран правильно.',
    };
  }
  const actualRoot = singleRoot(actual);
  const partial = actualRoot !== null && expectedVariants.some((expected) => {
    const expectedRoot = singleRoot(expected);
    return expectedRoot !== null
      && actualRoot.text === expectedRoot.text
      && morphemeEditDistance(actual, expected) <= 1;
  });
  return {
    points: partial ? 1 : 0,
    maxPoints: 2,
    isFullCorrect: false,
    feedback: partial
      ? 'Частично верно: корень совпадает, но одна морфема требует исправления.'
      : 'Ответ неверный. Сверь корень и остальные морфемы с эталоном.',
  };
}

function evaluateMorphemes(userAnswer, task) {
  const scored = scoreMorphemeAnswer(userAnswer, task?.correctAnswer, task?.alternatives);
  return makeEvaluation(scored.points, 2, scored.feedback);
}

export const rus04Generator = {
  meta: {
    id: 'rus_04',
    subject: 'russian',
    taskNumber: 4,
    title: 'Орфоэпия — ударения',
    vprYear: 2027,
    maxPoints: 2,
    checkType: 'auto',
    widgetType: 'stress_picker',
    codifierTopic: '2.1 Орфоэпия: нормы ударения',
    supportsDifficulty: false,
    subTypes: ['stress'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const { source, variant } = getDrillOrExamSource('rus_04', seed, options);
    const words = clone(source?.words ?? []);
    if (words.length !== 4) {
      throw new Error('Для задания rus_04 нужно ровно четыре слова.');
    }
    const correctAnswer = words.map((item) => item.stressIndex);
    return createTask({
      id: 'rus_04',
      seed,
      difficulty,
      options,
      meta: rus04Generator.meta,
      prompt: 'Расставь ударение в каждом из четырёх слов, нажимая на ударную гласную.',
      widgetType: 'stress_picker',
      checkType: 'auto',
      maxPoints: 2,
      correctAnswer,
      hints: words.map((item) => item.hint).filter(Boolean),
      solutionSteps: words.map((item) => `В слове «${item.word}» ударная гласная — «${item.word[item.stressIndex]}».`),
      fields: [{ name: 'stressIndices', label: 'Индексы ударных гласных', type: 'indices' }],
      extra: {
        subType: variant?.id ?? 'drill',
        words,
        ...variantFields(variant),
      },
    });
  },

  evaluate(userAnswer, task) {
    return evaluateStress(userAnswer, task);
  },
};

export const rus05Generator = {
  meta: {
    id: 'rus_05',
    subject: 'russian',
    taskNumber: 5,
    title: 'Фонетический разбор',
    vprYear: 2027,
    maxPoints: 1,
    checkType: 'auto',
    widgetType: 'word_picker',
    codifierTopic: '2.2 Фонетика: характеристика согласных звуков',
    supportsDifficulty: false,
    subTypes: ['phonetics'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const { source, variant } = getDrillOrExamSource('rus_05', seed, options);
    const prompt = source.prompt ?? `Найди слово, в котором ${TRAIT_LABELS[source.trait] ?? 'нужны указанные согласные звуки'}.`;
    return createTask({
      id: 'rus_05',
      seed,
      difficulty,
      options,
      meta: rus05Generator.meta,
      prompt,
      widgetType: 'word_picker',
      checkType: 'auto',
      maxPoints: 1,
      correctAnswer: source.correctWord,
      hints: [source.explanation ?? 'Разбери согласные звуки каждого слова.'],
      solutionSteps: [source.explanation ?? `Правильное слово — «${source.correctWord}».`],
      fields: [{ name: 'word', label: 'Выбранное слово', type: 'word' }],
      extra: {
        subType: variant?.id ?? source.trait ?? 'drill',
        sentence: source.sentence,
        trait: source.trait,
        explanation: source.explanation ?? '',
        ...variantFields(variant),
      },
    });
  },

  evaluate(userAnswer, task) {
    return evaluatePhonetic(userAnswer, task);
  },
};

export const rus10Generator = {
  meta: {
    id: 'rus_10',
    subject: 'russian',
    taskNumber: 10,
    title: 'Синонимы и антонимы',
    vprYear: 2027,
    maxPoints: 1,
    checkType: 'hybrid',
    widgetType: 'lexical_input',
    codifierTopic: '3.2 Лексика: синонимы и антонимы',
    supportsDifficulty: false,
    subTypes: ['synonym', 'antonym'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const { source, variant } = getDrillOrExamSource('rus_10', seed, options);
    const targetWord = source.targetWord ?? source.word;
    const mode = source.mode === 'antonym' ? 'antonym' : 'synonym';
    const acceptedAnswers = clone(source.acceptedAnswers ?? []);
    if (acceptedAnswers.length === 0) {
      throw new Error(`Для слова «${targetWord}» не найдены допустимые ответы.`);
    }
    const prompt = source.prompt ?? `Подбери ${mode === 'antonym' ? 'антоним' : 'синоним'} к слову «${targetWord}».`;
    return createTask({
      id: 'rus_10',
      seed,
      difficulty,
      options,
      meta: rus10Generator.meta,
      prompt,
      widgetType: 'lexical_input',
      checkType: 'hybrid',
      maxPoints: 1,
      correctAnswer: acceptedAnswers[0],
      hints: ['Вспомни словарное значение слова и подбери близкое по смыслу или противоположное слово.'],
      solutionSteps: [`Допустимые ответы: ${acceptedAnswers.join(', ')}.`],
      fields: [{ name: 'answer', label: 'Подобранное слово', type: 'text' }],
      extra: {
        subType: variant?.id ?? `${mode}:${targetWord}`,
        targetWord,
        lexicalMode: mode,
        ...(source.context !== undefined ? { context: source.context } : {}),
        ...(source.sentenceNum !== undefined ? { sentenceNum: source.sentenceNum } : {}),
        acceptedAnswers,
        ...variantFields(variant),
      },
    });
  },

  evaluate(userAnswer, task) {
    return evaluateLexical(userAnswer, task);
  },
};

export const rus11Generator = {
  meta: {
    id: 'rus_11',
    subject: 'russian',
    taskNumber: 11,
    title: 'Состав слова',
    vprYear: 2027,
    maxPoints: 2,
    checkType: 'auto',
    widgetType: 'morpheme_builder',
    codifierTopic: '3.3 Морфемика: состав слова',
    supportsDifficulty: false,
    subTypes: ['morphemes'],
  },

  generate(seed = 1, difficulty = 2, options = {}) {
    const { source, variant } = getDrillOrExamSource('rus_11', seed, options);
    const targetWord = source.targetWord ?? source.word;
    const morphemes = clone(source.morphemes ?? []);
    const alternatives = clone(source.alternatives ?? []);
    if (morphemes.length === 0) {
      throw new Error(`Для слова «${targetWord}» не найден морфемный разбор.`);
    }
    const prompt = source.prompt ?? `Разбери слово «${targetWord}» по составу.`;
    return createTask({
      id: 'rus_11',
      seed,
      difficulty,
      options,
      meta: rus11Generator.meta,
      prompt,
      widgetType: 'morpheme_builder',
      checkType: 'auto',
      maxPoints: 2,
      correctAnswer: morphemes,
      hints: ['Сначала выдели корень, затем приставку, суффикс и окончание.'],
      solutionSteps: [`Склеенные морфемы должны дать слово «${targetWord}».`],
      fields: [{ name: 'morphemes', label: 'Морфемы слова', type: 'morphemes' }],
      extra: {
        subType: variant?.id ?? targetWord,
        targetWord,
        morphemes,
        alternatives,
        ...(source.sentenceNum !== undefined ? { sentenceNum: source.sentenceNum } : {}),
        ...(source.context !== undefined ? { context: source.context } : {}),
        ...variantFields(variant),
      },
    });
  },

  evaluate(userAnswer, task) {
    return evaluateMorphemes(userAnswer, task);
  },
};

export const drillGenerators = [rus04Generator, rus05Generator, rus10Generator, rus11Generator];

export default drillGenerators;

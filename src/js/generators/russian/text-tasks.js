import {
  clone,
  createTask,
  getDrillOrExamSource,
  getMode,
  getTextSource,
  makeEvaluation,
  makeManualEvaluation,
  normalizeLabel,
  normalizeSet,
  normalizeText,
  parsePlanItems,
  setsEqual,
} from './common.js';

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

function optionalFields(source) {
  const fields = {};
  for (const key of ['sentence', 'sentenceNum', 'targetWord', 'proverb', 'context']) {
    if (source?.[key] !== undefined) {
      fields[key] = clone(source[key]);
    }
  }
  return fields;
}

function scoreValue(entry) {
  if (typeof entry === 'number' && Number.isInteger(entry)) {
    return entry;
  }
  if (entry && typeof entry === 'object') {
    const value = entry.score ?? entry.points ?? entry.awardedPoints ?? entry.value;
    return typeof value === 'number' && Number.isInteger(value) ? value : null;
  }
  return null;
}

function rubricScoresForCriteria(scores, criteria) {
  if (scores === undefined || scores === null) {
    return null;
  }
  if (!Array.isArray(scores) && typeof scores !== 'object') {
    return null;
  }
  return criteria.map((criterion, index) => {
    let entry;
    if (Array.isArray(scores)) {
      entry = scores.find((item) => item && typeof item === 'object'
        && (item.id === criterion.id || item.criterionId === criterion.id)) ?? scores[index];
    } else {
      entry = scores[criterion.id] ?? scores[index];
    }
    const value = scoreValue(entry);
    if (value === null) {
      return 0;
    }
    return Math.max(0, Math.min(criterion.maxPoints, value));
  });
}

function evaluateRubric(userAnswer, task) {
  const criteria = Array.isArray(task?.rubricCriteria) ? task.rubricCriteria : [];
  const suppliedScores = userAnswer && typeof userAnswer === 'object' && !Array.isArray(userAnswer)
    ? userAnswer.rubricScores
    : undefined;
  const scores = suppliedScores !== undefined ? suppliedScores : task?.rubricScores;
  const values = rubricScoresForCriteria(scores, criteria);
  if (!values || criteria.length === 0) {
    return makeManualEvaluation('Ответ отправлен на проверку родителю по критериям задания.');
  }
  const maxPoints = task?.maxPoints ?? criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
  const points = Math.min(maxPoints, values.reduce((sum, value) => sum + value, 0));
  return makeEvaluation(points, maxPoints, points === maxPoints
    ? 'Проверка по критериям завершена: ответ засчитан в полном объёме.'
    : 'Проверка по критериям завершена. Родитель оставил комментарий к ответу.', {
    needsManualReview: false,
    canEscalate: false,
  });
}

function makeRubricGenerator(taskId, taskNumber, title, maxPoints, widgetType, subTypes, codifierTopic) {
  const meta = {
    id: taskId,
    subject: 'russian',
    taskNumber,
    title,
    vprYear: 2027,
    maxPoints,
    checkType: 'manual',
    widgetType,
    codifierTopic,
    supportsDifficulty: false,
    subTypes,
  };
  return {
    meta,

    generate(seed = 1, difficulty = 2, options = {}) {
      const { source, variant } = getTextSource(taskId, seed, options);
      const sampleAnswer = source.sampleAnswer ?? '';
      const correctAnswer = { mode: 'text', text: sampleAnswer };
      if (taskId === 'rus_07') {
        correctAnswer.items = parsePlanItems(sampleAnswer);
      }
      const criteria = clone(source.rubricCriteria ?? []);
      const includeVariantReading = !(taskId === 'rus_15' && getMode(options) === 'training');
      const extra = {
        subType: variant.id,
        rubricCriteria: criteria,
        sampleAnswer,
        ...optionalFields(source),
        ...(includeVariantReading
          ? variantFields(variant)
          : (variant?.id ? { variantId: variant.id } : {})),
      };
      return createTask({
        id: taskId,
        seed,
        difficulty,
        options,
        meta,
        prompt: source.prompt,
        widgetType,
        checkType: 'manual',
        maxPoints,
        correctAnswer,
        hints: [taskId === 'rus_07'
          ? 'Разбей текст на смысловые части и запиши их в правильном порядке.'
          : 'Ответь на вопрос своими словами и проверь ответ по критериям.'],
        solutionSteps: [sampleAnswer, ...criteria.map((criterion) => criterion.label).filter(Boolean)],
        fields: taskId === 'rus_07'
          ? [
            { name: 'items', label: 'Пункты плана', type: 'list' },
            { name: 'mode', label: 'Способ ответа', type: 'choice' },
          ]
          : [
            { name: 'text', label: 'Ответ', type: 'text' },
            { name: 'mode', label: 'Способ ответа', type: 'choice' },
          ],
        extra,
      });
    },

    evaluate(userAnswer, task) {
      return evaluateRubric(userAnswer, task);
    },
  };
}

function evaluateNoun(userAnswer, task) {
  const expected = task?.correctAnswer ?? {};
  const actualNouns = normalizeSet(userAnswer?.allNouns);
  const expectedNouns = normalizeSet(expected.allNouns);
  const nounsCorrect = setsEqual(actualNouns, expectedNouns);
  const fields = ['gender', 'declension', 'number', 'case'];
  const matches = fields.filter((field) => normalizeLabel(userAnswer?.[field]) === normalizeLabel(expected[field])).length;
  const featurePoints = matches === 4 ? 2 : matches === 3 ? 1 : 0;
  const points = (nounsCorrect ? 1 : 0) + featurePoints;
  const feedback = points === 3
    ? 'Ответ верный: все существительные и признаки определены правильно.'
    : points > 0
      ? 'Частично верно. Проверь список существительных или признаки слова.'
      : 'Ответ неверный. Сверь список и грамматические признаки.';
  return makeEvaluation(points, 3, feedback);
}

function evaluateAdjective(userAnswer, task) {
  const expected = task?.correctAnswer ?? {};
  const phraseCorrect = normalizeText(userAnswer?.phrase) === normalizeText(expected.phrase)
    && normalizeText(expected.phrase).length > 0;
  const fields = ['gender', 'number', 'case'];
  const matches = fields.filter((field) => normalizeLabel(userAnswer?.[field]) === normalizeLabel(expected[field])).length;
  const featurePoints = matches === 3 ? 2 : matches === 2 ? 1 : 0;
  const points = (phraseCorrect ? 1 : 0) + featurePoints;
  const feedback = points === 3
    ? 'Ответ верный: словосочетание и его признаки определены правильно.'
    : points > 0
      ? 'Частично верно. Проверь словосочетание или грамматические признаки.'
      : 'Ответ неверный. Сверь словосочетание и грамматические признаки.';
  return makeEvaluation(points, 3, feedback);
}

function normalizeVerbs(values) {
  if (!Array.isArray(values)) {
    return null;
  }
  const result = [];
  for (const value of values) {
    if (!value || typeof value !== 'object' || typeof value.word !== 'string') {
      return null;
    }
    const word = normalizeText(value.word);
    if (!word) {
      return null;
    }
    result.push({
      word,
      tense: normalizeLabel(value.tense),
      number: normalizeLabel(value.number),
    });
  }
  return result;
}

function verbWords(verbs) {
  return new Set(verbs.map((verb) => verb.word));
}

function sameVerbFeatures(actual, expected) {
  if (!setsEqual(verbWords(actual), verbWords(expected))) {
    return false;
  }
  return expected.every((expectedVerb) => {
    const candidates = actual.filter((verb) => verb.word === expectedVerb.word);
    return candidates.length > 0 && candidates.every((verb) => (
      verb.tense === expectedVerb.tense && verb.number === expectedVerb.number
    ));
  });
}

function fullyCorrectVerbCount(actual, expected) {
  return expected.filter((expectedVerb) => actual.some((verb) => (
    verb.word === expectedVerb.word
    && verb.tense === expectedVerb.tense
    && verb.number === expectedVerb.number
  ))).length;
}

function evaluateVerbs(userAnswer, task) {
  const actual = normalizeVerbs(userAnswer?.verbs);
  const expected = normalizeVerbs(task?.correctAnswer?.verbs);
  if (!actual || !expected || expected.length === 0) {
    return makeEvaluation(0, 2, 'Ответ неверный. Выпиши глаголы и укажи их время и число.');
  }
  if (sameVerbFeatures(actual, expected)) {
    return makeEvaluation(2, 2, 'Ответ верный: все глаголы и их признаки определены правильно.');
  }
  const sameWords = setsEqual(verbWords(actual), verbWords(expected));
  let partial = false;
  if (expected.length === 1) {
    const expectedVerb = expected[0];
    const candidates = actual.filter((verb) => verb.word === expectedVerb.word);
    const featureErrors = candidates.length === 0
      ? 2
      : Math.min(...candidates.map((verb) => (verb.tense === expectedVerb.tense ? 0 : 1)
        + (verb.number === expectedVerb.number ? 0 : 1)));
    partial = sameWords && featureErrors <= 1;
  } else if (expected.length >= 2) {
    const expectedWords = verbWords(expected);
    const actualWords = verbWords(actual);
    const extraWrongWords = [...actualWords].filter((word) => !expectedWords.has(word)).length;
    partial = sameWords
      || (extraWrongWords === 0 && fullyCorrectVerbCount(actual, expected) >= Math.ceil(expected.length / 2));
  }
  return makeEvaluation(partial ? 1 : 0, 2, partial
    ? 'Частично верно: глаголы найдены, но время или число нужно проверить.'
    : 'Ответ неверный. Сверь список глаголов и их признаки.');
}

function makeMorphologyGenerator(taskId, taskNumber, title, maxPoints, widgetType, subTypes, codifierTopic) {
  const meta = {
    id: taskId,
    subject: 'russian',
    taskNumber,
    title,
    vprYear: 2027,
    maxPoints,
    checkType: 'auto',
    widgetType,
    codifierTopic,
    supportsDifficulty: false,
    subTypes,
  };
  return {
    meta,

    generate(seed = 1, difficulty = 2, options = {}) {
      const { source, variant } = getDrillOrExamSource(taskId, seed, options);
      let correctAnswer;
      let extra;
      let solutionStep;
      if (taskId === 'rus_12') {
        const targetNoun = clone(source.targetNoun ?? {});
        const allNouns = clone(source.allNouns ?? []);
        correctAnswer = {
          allNouns,
          gender: targetNoun.gender,
          declension: targetNoun.declension,
          number: targetNoun.number,
          case: targetNoun.case,
        };
        solutionStep = `Существительные: ${allNouns.join(', ')}. Для слова «${targetNoun.word}»: ${targetNoun.gender} род, ${targetNoun.declension} склонение, ${targetNoun.number}, ${targetNoun.case} падеж.`;
        extra = {
          subType: variant?.id ?? source.taskType ?? 'drill',
          allNouns,
          targetNoun,
          ...optionalFields(source),
          ...variantFields(variant),
        };
      } else if (taskId === 'rus_13') {
        correctAnswer = {
          phrase: source.phrase,
          gender: source.gender,
          number: source.number,
          case: source.case,
        };
        solutionStep = `Словосочетание: ${source.phrase}. Признаки: ${source.gender} род, ${source.number}, ${source.case} падеж.`;
        extra = {
          subType: variant?.id ?? source.taskType ?? 'drill',
          phrase: source.phrase,
          adjective: source.adjective,
          gender: source.gender,
          number: source.number,
          case: source.case,
          ...optionalFields(source),
          ...variantFields(variant),
        };
      } else {
        const verbs = clone(source.verbs ?? []);
        correctAnswer = { verbs };
        solutionStep = `Глаголы: ${verbs.map((verb) => `${verb.word} (${verb.tense}, ${verb.number})`).join('; ')}.`;
        extra = {
          subType: variant?.id ?? source.taskType ?? 'drill',
          verbs,
          ...optionalFields(source),
          ...variantFields(variant),
        };
      }
      return createTask({
        id: taskId,
        seed,
        difficulty,
        options,
        meta,
        prompt: source.prompt,
        widgetType,
        checkType: 'auto',
        maxPoints,
        correctAnswer,
        hints: ['Внимательно прочитай предложение и определи грамматические признаки слова.'],
        solutionSteps: [solutionStep],
        fields: taskId === 'rus_12'
          ? [
            { name: 'allNouns', label: 'Имена существительные', type: 'words' },
            { name: 'gender', label: 'Род', type: 'select' },
            { name: 'declension', label: 'Склонение', type: 'select' },
            { name: 'number', label: 'Число', type: 'select' },
            { name: 'case', label: 'Падеж', type: 'select' },
          ]
          : taskId === 'rus_13'
            ? [
              { name: 'phrase', label: 'Словосочетание', type: 'text' },
              { name: 'gender', label: 'Род', type: 'select' },
              { name: 'number', label: 'Число', type: 'select' },
              { name: 'case', label: 'Падеж', type: 'select' },
            ]
            : [{ name: 'verbs', label: 'Глаголы и их признаки', type: 'verbs' }],
        extra,
      });
    },

    evaluate(userAnswer, task) {
      if (taskId === 'rus_12') return evaluateNoun(userAnswer, task);
      if (taskId === 'rus_13') return evaluateAdjective(userAnswer, task);
      return evaluateVerbs(userAnswer, task);
    },
  };
}

export const rus06Generator = makeRubricGenerator('rus_06', 6, 'Основная мысль текста', 2, 'rubric_text', ['text'], '5.1 Работа с текстом: основная мысль');
export const rus07Generator = makeRubricGenerator('rus_07', 7, 'План текста', 3, 'rubric_plan', ['plan'], '5.2 Работа с текстом: составление плана');
export const rus08Generator = makeRubricGenerator('rus_08', 8, 'Вопрос к тексту', 2, 'rubric_text', ['text'], '5.3 Работа с текстом: формулирование вопроса');
export const rus09Generator = makeRubricGenerator('rus_09', 9, 'Лексическое значение слова', 2, 'rubric_text', ['text'], '3.1 Лексика: толкование значения слова в контексте');
export const rus12Generator = makeMorphologyGenerator('rus_12', 12, 'Имя существительное', 3, 'morphology_noun', ['noun'], '3.4 Морфология: имя существительное');
export const rus13Generator = makeMorphologyGenerator('rus_13', 13, 'Имя прилагательное', 3, 'morphology_adj', ['adjective'], '3.5 Морфология: имя прилагательное');
export const rus14Generator = makeMorphologyGenerator('rus_14', 14, 'Глагол', 2, 'morphology_verb', ['verb'], '3.6 Морфология: глагол');
export const rus15Generator = makeRubricGenerator('rus_15', 15, 'Толкование пословицы', 3, 'rubric_text', ['proverb'], '5.4 Речевая ситуация и толкование пословицы');

export const textGenerators = [
  rus06Generator,
  rus07Generator,
  rus08Generator,
  rus09Generator,
  rus12Generator,
  rus13Generator,
  rus14Generator,
  rus15Generator,
];

export default textGenerators;

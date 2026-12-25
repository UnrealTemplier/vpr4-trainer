import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput } from './validators.js';

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(correct) {
  return {
    points: correct ? 1 : 0,
    isFullCorrect: correct,
    feedback: correct
      ? 'Ответ верный.'
      : 'Ответ неверный. Проверь порядок действий и посмотри разбор.',
  };
}

function checkNumber(userAnswer, task) {
  const actual = normalizeIntegerInput(userAnswer);
  const expected = task && normalizeIntegerInput(task.correctAnswer);
  return evaluation(actual !== null && expected !== null && actual === expected);
}

function factorMaximum(difficulty) {
  if (difficulty === 1) {
    return 6;
  }
  return difficulty === 2 ? 9 : 12;
}

function makeMultiplyFirst(rng, difficulty) {
  const operation = rng.pick(['add', 'subtract']);
  const sign = operation === 'add' ? '+' : '−';
  const maximum = factorMaximum(difficulty);
  const b = rng.int(2, maximum);
  const c = rng.int(2, maximum);
  const product = b * c;
  const largestA = 9000 - product;
  let a;
  let answer;
  if (operation === 'add') {
    a = rng.int(10, largestA);
    answer = a + product;
  } else {
    answer = rng.int(1, largestA);
    a = answer + product;
  }
  return {
    subType: 'template_1',
    expression: `${a} ${sign} ${b} × ${c}`,
    answer,
    hints: [
      `Умножение выполняется раньше ${operation === 'add' ? 'сложения' : 'вычитания'}.`,
      `Сначала выполни: ${b} × ${c} = ${product}.`,
      `Теперь выполни второе действие: ${a} ${sign} ${product}.`,
    ],
    solutionSteps: [
      `1) Сначала умножь: ${b} × ${c} = ${product}.`,
      `2) Затем выполни: ${a} ${sign} ${product} = ${answer}.`,
      `3) Ответ: ${answer}.`,
    ],
  };
}

function makeDivideFirst(rng, difficulty) {
  const operation = rng.pick(['add', 'subtract']);
  const sign = operation === 'add' ? '+' : '−';
  const maximum = factorMaximum(difficulty);
  const divisor = rng.int(2, maximum);
  const quotient = rng.int(2, 50);
  const dividend = quotient * divisor;
  const largestA = 9000 - quotient;
  let a;
  let answer;
  if (operation === 'add') {
    a = rng.int(10, largestA);
    answer = a + quotient;
  } else {
    answer = rng.int(1, largestA);
    a = answer + quotient;
  }
  return {
    subType: 'template_2',
    expression: `${a} ${sign} ${dividend} : ${divisor}`,
    answer,
    hints: [
      `Деление выполняется раньше ${operation === 'add' ? 'сложения' : 'вычитания'}.`,
      `Сначала выполни: ${dividend} : ${divisor} = ${quotient}.`,
      `Теперь выполни второе действие: ${a} ${sign} ${quotient}.`,
    ],
    solutionSteps: [
      `1) Сначала раздели: ${dividend} : ${divisor} = ${quotient}.`,
      `2) Затем выполни: ${a} ${sign} ${quotient} = ${answer}.`,
      `3) Ответ: ${answer}.`,
    ],
  };
}

function makeParenthesesSum(rng, difficulty) {
  const divisor = rng.int(2, factorMaximum(difficulty));
  const quotient = rng.int(2, Math.floor(9000 / divisor));
  const sum = quotient * divisor;
  const a = rng.int(1, sum - 1);
  const b = sum - a;
  return {
    subType: 'template_3',
    expression: `(${a} + ${b}) : ${divisor}`,
    answer: quotient,
    hints: [
      'Сначала выполни действие в скобках.',
      `Сложи: ${a} + ${b} = ${sum}.`,
      `Теперь раздели полученную сумму на ${divisor}: ${sum} : ${divisor}.`,
    ],
    solutionSteps: [
      `1) В скобках: ${a} + ${b} = ${sum}.`,
      `2) Раздели: ${sum} : ${divisor} = ${quotient}.`,
      `3) Ответ: ${quotient}.`,
    ],
  };
}

function makeParenthesesDifference(rng, difficulty) {
  const multiplier = rng.int(2, factorMaximum(difficulty));
  const difference = rng.int(2, Math.floor(9000 / multiplier));
  const b = rng.int(1, 9000 - difference);
  const a = b + difference;
  const answer = difference * multiplier;
  return {
    subType: 'template_3',
    expression: `(${a} − ${b}) × ${multiplier}`,
    answer,
    hints: [
      'Сначала выполни вычитание в скобках.',
      `Вычти: ${a} − ${b} = ${difference}.`,
      `Теперь умножь полученную разность на ${multiplier}: ${difference} × ${multiplier}.`,
    ],
    solutionSteps: [
      `1) В скобках: ${a} − ${b} = ${difference}.`,
      `2) Умножь: ${difference} × ${multiplier} = ${answer}.`,
      `3) Ответ: ${answer}.`,
    ],
  };
}

function makeParentheses(rng, difficulty) {
  return rng.pick([makeParenthesesSum, makeParenthesesDifference])(rng, difficulty);
}

function makeThreeActions(rng, difficulty) {
  const a = rng.int(10, 99);
  const b = rng.int(2, factorMaximum(difficulty));
  const product = a * b;
  const divisor = rng.int(2, factorMaximum(difficulty));
  const largestQuotient = Math.min(product - 1, Math.floor(9000 / divisor));
  const quotient = rng.int(1, largestQuotient);
  const dividend = quotient * divisor;
  const answer = product - quotient;
  return {
    subType: 'template_4',
    expression: `${a} × ${b} − ${dividend} : ${divisor}`,
    answer,
    hints: [
      'Сначала выполни умножение и деление.',
      `${a} × ${b} = ${product}; ${dividend} : ${divisor} = ${quotient}.`,
      `Теперь найди разность результатов: ${product} − ${quotient}.`,
    ],
    solutionSteps: [
      `1) Умножь: ${a} × ${b} = ${product}.`,
      `2) Раздели: ${dividend} : ${divisor} = ${quotient}.`,
      `3) Вычти: ${product} − ${quotient} = ${answer}.`,
      `4) Ответ: ${answer}.`,
    ],
  };
}

const META = {
  id: 'math_02',
  subject: 'math',
  taskNumber: 2,
  title: 'Порядок действий',
  vprYear: 2027,
  maxPoints: 1,
  checkType: 'auto',
  widgetType: 'number_input',
  codifierTopic: '1.2 Порядок выполнения действий в числовых выражениях',
  supportsDifficulty: true,
  subTypes: ['template_1', 'template_2', 'template_3', 'template_4'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const builders = level === 3
      ? [makeMultiplyFirst, makeDivideFirst, makeParentheses, makeThreeActions]
      : [makeMultiplyFirst, makeDivideFirst, makeParentheses];
    const data = rng.pick(builders)(rng, level);
    return attachTaskPassport({
      id: 'math_02',
      seed,
      difficulty: level,
      subType: data.subType,
      promptHtml: `Найди значение выражения: <b>${data.expression}</b>.`,
      visualSvg: null,
      inputSchema: {
        widgetType: 'number_input',
        fields: [{ name: 'answer', label: 'Ответ', type: 'number' }],
      },
      correctAnswer: data.answer,
      hints: data.hints,
      solutionSteps: data.solutionSteps,
    }, META);
  },

  evaluate(userAnswer, task) {
    return checkNumber(userAnswer, task);
  },
};

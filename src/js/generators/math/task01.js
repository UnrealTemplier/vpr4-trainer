import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput } from './validators.js';

const OPERATION_SIGNS = {
  add: '+',
  subtract: '−',
  multiply: '×',
  divide: ':',
};

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(correct) {
  return {
    points: correct ? 1 : 0,
    isFullCorrect: correct,
    feedback: correct
      ? 'Ответ верный.'
      : 'Ответ неверный. Проверь вычисления и посмотри разбор.',
  };
}

function checkNumber(userAnswer, task) {
  const actual = normalizeIntegerInput(userAnswer);
  const expected = task && normalizeIntegerInput(task.correctAnswer);
  return evaluation(actual !== null && expected !== null && actual === expected);
}

function digitRange(difficulty) {
  if (difficulty === 1) {
    return { min: 10, max: 99 };
  }
  if (difficulty === 2) {
    return { min: 10, max: 999 };
  }
  return { min: 100, max: 9999 };
}

function makeAddition(rng, range) {
  const a = rng.int(range.min, range.max);
  const b = rng.int(range.min, range.max);
  const aOnes = rng.int(1, 9);
  const bOnes = rng.int(10 - aOnes, 9);
  const first = Math.floor(a / 10) * 10 + aOnes;
  const second = Math.floor(b / 10) * 10 + bOnes;
  return { a: first, b: second, operation: 'add' };
}

function makeSubtraction(rng, range) {
  const minHigh = Math.floor(range.min / 10);
  const maxHigh = Math.floor(range.max / 10);
  const bHigh = rng.int(minHigh, maxHigh - 1);
  const aHigh = rng.int(bHigh + 1, maxHigh);
  const bOnes = rng.int(1, 9);
  const aOnes = rng.int(0, bOnes - 1);
  return {
    a: aHigh * 10 + aOnes,
    b: bHigh * 10 + bOnes,
    operation: 'subtract',
  };
}

function makeMultiplication(rng, difficulty) {
  const maxFirst = difficulty === 3 ? 999 : 99;
  const maxSecond = difficulty === 3 ? 99 : 9;
  const a = rng.int(11, maxFirst);
  const b = rng.int(2, maxSecond);
  return { a, b, operation: 'multiply' };
}

function makeDivision(rng, difficulty) {
  const maxDivisor = difficulty === 3 ? 99 : 9;
  const maxQuotient = difficulty === 3 ? 999 : 99;
  const divisor = rng.int(2, maxDivisor);
  const quotient = rng.int(11, maxQuotient);
  return { a: quotient * divisor, b: divisor, operation: 'divide', quotient };
}

function decompose(value) {
  const text = String(value);
  const parts = [];
  for (let index = 0; index < text.length; index += 1) {
    const digit = Number(text[index]);
    if (digit !== 0) {
      parts.push(digit * (10 ** (text.length - index - 1)));
    }
  }
  return parts.join(' + ');
}

function makeHints(item) {
  const { a, b, operation } = item;
  if (operation === 'add') {
    return [
      'Выполни сложение столбиком, начиная с единиц.',
      `В единицах получится ${a % 10 + b % 10}; запомни один десяток.`,
      'Не забудь прибавить запомненный десяток к разряду десятков, а потом проверь ответ вычитанием.',
    ];
  }
  if (operation === 'subtract') {
    return [
      'Выполни вычитание столбиком, начиная с единиц.',
      'В единицах потребуется заём из следующего разряда.',
      'После займа уменьши следующий разряд на 1, а потом проверь ответ сложением.',
    ];
  }
  if (operation === 'multiply') {
    return [
      `Разложи число ${a} на разрядные слагаемые: ${decompose(a)}.`,
      `Умножь каждое слагаемое на ${b}.`,
      'Сложи полученные произведения.',
    ];
  }
  return [
    'Подбери число, которое при умножении на делитель даст делимое.',
    `Раздели ${a} на ${b} поразрядно, начиная со старшего разряда.`,
    `Проверь полученный результат умножением на ${b}: должно получиться ${a}.`,
  ];
}

function makeSolution(item, answer) {
  const { a, b, operation } = item;
  if (operation === 'add') {
    return [
      `1) Сложи разрядные слагаемые: ${a} + ${b}.`,
      `2) Получается ${answer}.`,
      `3) Ответ: ${answer}.`,
    ];
  }
  if (operation === 'subtract') {
    return [
      `1) Вычти разрядные слагаемые: ${a} − ${b}.`,
      `2) Получается ${answer}.`,
      `3) Ответ: ${answer}.`,
    ];
  }
  if (operation === 'multiply') {
    return [
      `1) ${a} = ${decompose(a)}.`,
      `2) ${a} × ${b} = ${answer}.`,
      `3) Ответ: ${answer}.`,
    ];
  }
  return [
    `1) Раздели ${a} на ${b} столбиком.`,
    `2) Проверка: ${b} × ${item.quotient} = ${a}.`,
    `3) Ответ: ${answer}.`,
  ];
}

const META = {
  id: 'math_01',
  subject: 'math',
  taskNumber: 1,
  title: 'Базовые арифметические вычисления',
  vprYear: 2027,
  maxPoints: 1,
  checkType: 'auto',
  widgetType: 'number_input',
  codifierTopic: '1.1 Арифметические действия с числами',
  supportsDifficulty: true,
  subTypes: ['add_sub', 'mul_div'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const subType = rng.pick(['add_sub', 'mul_div']);
    let item;
    if (subType === 'add_sub') {
      const operation = rng.pick(['add', 'subtract']);
      item = operation === 'add'
        ? makeAddition(rng, digitRange(level))
        : makeSubtraction(rng, digitRange(level));
    } else {
      item = rng.pick(['multiply', 'divide']) === 'multiply'
        ? makeMultiplication(rng, level)
        : makeDivision(rng, level);
    }
    const answer = item.operation === 'add' || item.operation === 'multiply'
      ? (item.operation === 'add' ? item.a + item.b : item.a * item.b)
      : (item.operation === 'subtract' ? item.a - item.b : item.quotient);
    const sign = OPERATION_SIGNS[item.operation];
    return attachTaskPassport({
      id: 'math_01',
      seed,
      difficulty: level,
      subType,
      operation: item.operation,
      promptHtml: `Найди значение выражения: <b>${item.a} ${sign} ${item.b}</b>.`,
      visualSvg: null,
      inputSchema: {
        widgetType: 'number_input',
        fields: [{ name: 'answer', label: 'Ответ', type: 'number' }],
      },
      correctAnswer: answer,
      hints: makeHints(item),
      solutionSteps: makeSolution(item, answer),
    }, META);
  },

  evaluate(userAnswer, task) {
    return checkNumber(userAnswer, task);
  },
};

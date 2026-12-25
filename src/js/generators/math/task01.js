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

const PLACE_NAMES = [
  { name: 'единицы', genitive: 'единиц', singular: 'единицу', oneMore: '1 единица' },
  { name: 'десятки', genitive: 'десятков', singular: 'десяток', oneMore: '1 десяток' },
  { name: 'сотни', genitive: 'сотен', singular: 'сотню', oneMore: '1 сотня' },
  { name: 'тысячи', genitive: 'тысяч', singular: 'тысячу', oneMore: '1 тысяча' },
  { name: 'десятки тысяч', genitive: 'десятков тысяч', singular: 'десяток тысяч', oneMore: '1 десяток тысяч' },
];

function decomposeParts(value) {
  const text = String(value);
  const parts = [];
  for (let index = 0; index < text.length; index += 1) {
    const digit = Number(text[index]);
    if (digit !== 0) {
      parts.push(digit * (10 ** (text.length - index - 1)));
    }
  }
  return parts;
}

function decompose(value) {
  return decomposeParts(value).join(' + ');
}

function placeLabel(index) {
  return PLACE_NAMES[index] ?? {
    name: `разряд 10^${index}`,
    genitive: `разряда 10^${index}`,
    singular: `единицу разряда 10^${index}`,
    oneMore: `1 единица разряда 10^${index}`,
  };
}

function buildAddSteps(a, b, answer) {
  const length = Math.max(String(a).length, String(b).length);
  const steps = [`1) Складываем столбиком по разрядам: ${a} + ${b}.`];
  let carry = 0;
  let stepNum = 2;
  for (let index = 0; index < length; index += 1) {
    const div = 10 ** index;
    const da = Math.floor(a / div) % 10;
    const db = Math.floor(b / div) % 10;
    const sum = da + db + carry;
    const place = placeLabel(index);
    const nextPlace = placeLabel(index + 1);
    const carryText = carry > 0 ? ` + ${carry} (из переноса)` : '';
    if (sum >= 10) {
      const digit = sum % 10;
      const nextCarry = Math.floor(sum / 10);
      steps.push(
        `${stepNum}) ${place.name[0].toUpperCase()}${place.name.slice(1)}: ${da} + ${db}${carryText} = ${sum} — пишем ${digit}, переносим ${nextCarry} в ${nextPlace.name}.`,
      );
      carry = nextCarry;
    } else {
      steps.push(
        `${stepNum}) ${place.name[0].toUpperCase()}${place.name.slice(1)}: ${da} + ${db}${carryText} = ${sum} — пишем ${sum}.`,
      );
      carry = 0;
    }
    stepNum += 1;
  }
  if (carry > 0) {
    const topPlace = placeLabel(length);
    steps.push(`${stepNum}) В разряд «${topPlace.name}» записываем перенесённую ${carry}.`);
    stepNum += 1;
  }
  steps.push(`${stepNum}) Ответ: ${answer}.`);
  return steps;
}

function buildSubtractSteps(a, b, answer) {
  const length = Math.max(String(a).length, String(b).length);
  const steps = [`1) Вычитаем столбиком по разрядам: ${a} − ${b}.`];
  let borrow = 0;
  let stepNum = 2;
  for (let index = 0; index < length; index += 1) {
    const div = 10 ** index;
    const rawDa = Math.floor(a / div) % 10;
    const daAfterBorrow = rawDa - borrow;
    const db = Math.floor(b / div) % 10;
    const place = placeLabel(index);
    const nextPlace = placeLabel(index + 1);
    if (index === length - 1 && daAfterBorrow === 0 && db === 0) {
      continue;
    }
    const borrowNote = borrow > 0 ? ` (после займа осталось ${daAfterBorrow})` : '';
    if (daAfterBorrow < db) {
      const value = daAfterBorrow + 10;
      const diff = value - db;
      steps.push(
        `${stepNum}) ${place.name[0].toUpperCase()}${place.name.slice(1)}: ${rawDa}${borrowNote} меньше ${db}, занимаем 1 у разряда «${nextPlace.name}»: ${value} − ${db} = ${diff}.`,
      );
      borrow = 1;
    } else {
      const diff = daAfterBorrow - db;
      steps.push(
        `${stepNum}) ${place.name[0].toUpperCase()}${place.name.slice(1)}: ${daAfterBorrow}${borrowNote} − ${db} = ${diff}.`,
      );
      borrow = 0;
    }
    stepNum += 1;
  }
  steps.push(`${stepNum}) Проверка сложением: ${answer} + ${b} = ${a}.`);
  steps.push(`${stepNum + 1}) Ответ: ${answer}.`);
  return steps;
}

function buildMultiplySteps(a, b, answer) {
  const parts = decomposeParts(a);
  const products = parts.map((part) => part * b);
  const steps = [
    `1) Разложим ${a} на разрядные слагаемые: ${a} = ${parts.join(' + ')}.`,
    `2) Умножим каждое слагаемое на ${b}: ${parts.map((part, index) => `${part} × ${b} = ${products[index]}`).join('; ')}.`,
    `3) Сложим полученные произведения: ${products.join(' + ')} = ${answer}.`,
    `4) Ответ: ${answer}.`,
  ];
  return steps;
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
    return buildAddSteps(a, b, answer);
  }
  if (operation === 'subtract') {
    return buildSubtractSteps(a, b, answer);
  }
  if (operation === 'multiply') {
    return buildMultiplySteps(a, b, answer);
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

import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput } from './validators.js';

const quotientCache = new Map();

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(correct) {
  return {
    points: correct ? 1 : 0,
    isFullCorrect: correct,
    feedback: correct
      ? 'Ответ верный.'
      : 'Ответ неверный. Проверь письменные вычисления и посмотри разбор.',
  };
}

function checkNumber(userAnswer, task) {
  const actual = normalizeIntegerInput(userAnswer);
  const expected = task && normalizeIntegerInput(task.correctAnswer);
  return evaluation(actual !== null && expected !== null && actual === expected);
}

function hasZeroMiddle(value) {
  const text = String(value);
  return text.length >= 4 && text.slice(1, -1).includes('0');
}

function quotientCandidates(minimum, maximum, zeroMiddle) {
  const key = `${minimum}:${maximum}:${zeroMiddle ? 'zero' : 'regular'}`;
  if (quotientCache.has(key)) {
    return quotientCache.get(key);
  }
  const candidates = [];
  const first = Math.max(1, minimum);
  const last = Math.min(9999, maximum);
  for (let quotient = first; quotient <= last; quotient += 1) {
    if (hasZeroMiddle(quotient) === zeroMiddle) {
      candidates.push(quotient);
    }
  }
  quotientCache.set(key, candidates);
  return candidates;
}

function chooseQuotient(rng, minimum, maximum, zeroMiddle) {
  const candidates = quotientCandidates(minimum, maximum, zeroMiddle);
  if (candidates.length === 0) {
    throw new RangeError('Не удалось подобрать частное с нужными цифрами.');
  }
  return rng.pick(candidates);
}

function makeSubtractDivideAddMultiply(rng, difficulty) {
  const divisor = rng.int(3, 9);
  const minimumQuotient = Math.ceil(1000 / divisor);
  const maximumQuotient = Math.floor(9999 / divisor);
  const quotient = chooseQuotient(
    rng,
    minimumQuotient,
    maximumQuotient,
    rng.chance(0.3),
  );
  const dividend = quotient * divisor;
  const maximumFactor = difficulty === 3 ? 12 : 9;
  const d = rng.int(2, maximumFactor);
  const e = rng.int(2, maximumFactor);
  const product = d * e;
  const a = rng.int(quotient + 1, 20000);
  const afterSubtraction = a - quotient;
  const answer = afterSubtraction + product;
  return {
    subType: 'template_1',
    expression: `${a} − ${dividend} : ${divisor} + ${d} × ${e}`,
    answer,
    hints: [
      'Сначала выполни деление и умножение.',
      `${dividend} : ${divisor} = ${quotient}; ${d} × ${e} = ${product}.`,
      `${a} − ${quotient} = ${afterSubtraction}; затем прибавь ${product}.`,
    ],
    solutionSteps: [
      `1) ${dividend} : ${divisor} = ${quotient}.`,
      `2) ${d} × ${e} = ${product}.`,
      `3) ${a} − ${quotient} = ${afterSubtraction}.`,
      `4) ${afterSubtraction} + ${product} = ${answer}.`,
      `5) Ответ: ${answer}.`,
    ],
  };
}

function makeSumDivideSubtract(rng, difficulty) {
  const oneDigitDivisors = [3, 4, 5, 6, 7, 8, 9];
  const divisors = difficulty === 1
    ? oneDigitDivisors
    : [...oneDigitDivisors, 10, 20, 30, 40, 50, 60, 70, 80, 90];
  const divisor = rng.pick(divisors);
  const minimumQuotient = Math.ceil(2000 / divisor);
  const maximumQuotient = Math.min(9999, Math.floor(99999 / divisor));
  const quotient = chooseQuotient(
    rng,
    minimumQuotient,
    maximumQuotient,
    rng.chance(0.3),
  );
  const sum = quotient * divisor;
  const a = rng.int(1000, Math.min(9999, sum - 1));
  const b = sum - a;
  const d = rng.int(1, quotient - 1);
  const answer = quotient - d;
  return {
    subType: 'template_2',
    expression: `(${a} + ${b}) : ${divisor} − ${d}`,
    answer,
    hints: [
      'Сначала выполни сложение в скобках, затем деление.',
      `${a} + ${b} = ${sum}; ${sum} : ${divisor} = ${quotient}.`,
      `Теперь выполни последнее действие: вычти ${d} из ${quotient}.`,
    ],
    solutionSteps: [
      `1) В скобках: ${a} + ${b} = ${sum}.`,
      `2) Раздели: ${sum} : ${divisor} = ${quotient}.`,
      `3) Вычти: ${quotient} − ${d} = ${answer}.`,
      `4) Ответ: ${answer}.`,
    ],
  };
}

function makeMultiplyAddMultiply(rng, difficulty) {
  const maximumFactor = difficulty === 3 ? 12 : 9;
  const a = rng.int(1000, 9999);
  const b = rng.int(2, maximumFactor);
  const c = rng.int(100, 999);
  const d = rng.int(2, maximumFactor);
  const firstProduct = a * b;
  const secondProduct = c * d;
  const answer = firstProduct + secondProduct;
  return {
    subType: 'template_3',
    expression: `${a} × ${b} + ${c} × ${d}`,
    answer,
    hints: [
      'Сначала выполни оба умножения.',
      `${a} × ${b} = ${firstProduct}; ${c} × ${d} = ${secondProduct}.`,
      `Теперь сложи полученные произведения: ${firstProduct} + ${secondProduct}.`,
    ],
    solutionSteps: [
      `1) ${a} × ${b} = ${firstProduct}.`,
      `2) ${c} × ${d} = ${secondProduct}.`,
      `3) ${firstProduct} + ${secondProduct} = ${answer}.`,
      `4) Ответ: ${answer}.`,
    ],
  };
}

const META = {
  id: 'math_07',
  subject: 'math',
  taskNumber: 7,
  title: 'Письменные вычисления',
  vprYear: 2027,
  maxPoints: 1,
  checkType: 'auto',
  widgetType: 'number_input',
  codifierTopic: '1.3 Письменные вычисления с многозначными числами',
  supportsDifficulty: true,
  subTypes: ['template_1', 'template_2', 'template_3'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const builders = [makeSubtractDivideAddMultiply, makeSumDivideSubtract, makeMultiplyAddMultiply];
    const data = rng.pick(builders)(rng, level);
    return attachTaskPassport({
      id: 'math_07',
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

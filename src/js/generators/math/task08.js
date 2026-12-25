import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const SUBTYPES = ['mass_tare', 'movement', 'productivity', 'fabric'];
const MOVEMENT_PAIRS = [
  {
    title: 'Пешеход и велосипедист',
    first: 'пешеход',
    second: 'велосипедист',
    firstRange: [3, 6],
    secondRange: [12, 18],
  },
  {
    title: 'Велосипедист и автомобиль',
    first: 'велосипедист',
    second: 'автомобиль',
    firstRange: [12, 18],
    secondRange: [50, 90],
  },
  {
    title: 'Пешеход и автомобиль',
    first: 'пешеход',
    second: 'автомобиль',
    firstRange: [3, 6],
    secondRange: [50, 90],
  },
];
const MOVEMENT_GENITIVE = {
  пешеход: 'пешехода',
  велосипедист: 'велосипедиста',
  автомобиль: 'автомобиля',
};

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(points) {
  return {
    points,
    isFullCorrect: points === 2,
    feedback: points === 2
      ? 'Ответ верный.'
      : points === 1
        ? 'Частично верно: промежуточные шаги верные, но итоговый ответ нужно проверить.'
        : 'Ответ неверный. Проверь вычисления и посмотри разбор.',
  };
}

function countWord(value, forms) {
  return `${value} ${pluralize(value, forms)}`;
}

function kilometers(value) {
  return countWord(value, ['километр', 'километра', 'километров']);
}

function hoursWord(value) {
  return countWord(value, ['час', 'часа', 'часов']);
}

function itemsWord(value) {
  return countWord(value, ['изделие', 'изделия', 'изделий']);
}

function readNumericAnswer(userAnswer) {
  if (userAnswer && typeof userAnswer === 'object' && !Array.isArray(userAnswer)) {
    const value = userAnswer.answer ?? userAnswer.value ?? userAnswer.finalAnswer
      ?? userAnswer.result ?? userAnswer.amount;
    return normalizeIntegerInput(value);
  }
  return normalizeIntegerInput(userAnswer);
}

function stepValue(item) {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    return item.value ?? item.result ?? item.answer;
  }
  return item;
}

function stepsAllowPartialCredit(userAnswer, task) {
  if (!userAnswer || typeof userAnswer !== 'object' || Array.isArray(userAnswer)
    || !Array.isArray(userAnswer.steps) || !Array.isArray(task.intermediateResults)) {
    return false;
  }
  const expected = task.intermediateResults;
  if (expected.length < 3 || userAnswer.steps.length < expected.length) {
    return false;
  }
  const actual = userAnswer.steps.map((item) => normalizeIntegerInput(stepValue(item)));
  for (let index = 0; index < expected.length - 1; index += 1) {
    if (actual[index] !== expected[index]) {
      return false;
    }
  }
  return actual[expected.length - 1] !== expected[expected.length - 1];
}

function makeMassTask(rng, level) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const packageWeight = rng.pick([100, 125, 200, 250]);
    const minimumCount = level === 1 ? 6 : level === 2 ? 8 : 10;
    const maximumCount = level === 1 ? 12 : level === 2 ? 16 : 20;
    const packageCount = rng.int(minimumCount, maximumCount);
    const tare = rng.int(3, 9) * 100;
    const net = packageWeight * packageCount;
    const total = net + tare;
    const kilograms = Math.floor(total / 1000);
    const grams = total % 1000;
    if (kilograms >= 1 && grams > 0) {
      return {
        subType: 'mass_tare',
        answer: packageCount,
        answerLabel: 'Количество пакетов',
        promptHtml: `<p>Общая масса коробки с яблоками — ${kilograms} кг ${grams} г. Коробка весит ${tare} г. Яблоки расфасовали в пакеты по ${packageWeight} г каждый.</p><p>Сколько получилось пакетов? <b>Ответ — число пакетов.</b></p>`,
        intermediateResults: [total, net, packageCount],
        hints: [
          'Сначала переведи килограммы и граммы в граммы.',
          `Из общей массы вычти массу коробки: ${tare} г.`,
          `Раздели массу яблок без коробки на ${packageWeight} г.`,
        ],
        solutionSteps: [
          `1) ${kilograms} кг ${grams} г = ${kilograms} × 1000 + ${grams} = ${total} г.`,
          `2) Масса яблок без коробки: ${total} − ${tare} = ${net} г.`,
          `3) ${net} : ${packageWeight} = ${packageCount} ${pluralize(packageCount, ['пакет', 'пакета', 'пакетов'])}.`,
          `4) Ответ: ${countWord(packageCount, ['пакет', 'пакета', 'пакетов'])}.`,
        ],
        parameters: { kilograms, grams, total, tare, net, packageWeight, packageCount },
      };
    }
  }
  return {
    subType: 'mass_tare',
    answer: 10,
    answerLabel: 'Количество пакетов',
    promptHtml: '<p>Общая масса коробки с яблоками — 2 кг 600 г. Коробка весит 600 г. Яблоки расфасовали в пакеты по 200 г каждый.</p><p>Сколько получилось пакетов? <b>Ответ — число пакетов.</b></p>',
    intermediateResults: [2600, 2000, 10],
    hints: [
      'Сначала переведи килограммы и граммы в граммы.',
      'Из общей массы вычти массу коробки: 600 г.',
      'Раздели массу яблок без коробки на 200 г.',
    ],
    solutionSteps: [
      '1) 2 кг 600 г = 2 × 1000 + 600 = 2600 г.',
      '2) Масса яблок без коробки: 2600 − 600 = 2000 г.',
      '3) 2000 : 200 = 10 пакетов.',
      '4) Ответ: 10 пакетов.',
    ],
    parameters: { kilograms: 2, grams: 600, total: 2600, tare: 600, net: 2000, packageWeight: 200, packageCount: 10 },
  };
}

function makeMovementTask(rng, level) {
  const pair = rng.pick(MOVEMENT_PAIRS);
  const firstSpeed = rng.int(pair.firstRange[0], pair.firstRange[1]);
  const secondSpeed = rng.int(pair.secondRange[0], pair.secondRange[1]);
  const minutes = rng.pick(level === 1 ? [60, 120] : [60, 120, 180]);
  const hours = minutes / 60;
  const firstDistance = firstSpeed * hours;
  const secondDistance = secondSpeed * hours;
  const answer = firstDistance + secondDistance;
  return {
    subType: 'movement',
    answer,
    answerLabel: 'Расстояние в километрах',
    promptHtml: `<p>${pair.title} двинулись из одной точки в противоположных направлениях. Скорость ${MOVEMENT_GENITIVE[pair.first]} — ${firstSpeed} км/ч, скорость ${MOVEMENT_GENITIVE[pair.second]} — ${secondSpeed} км/ч.</p><p>Какое расстояние будет между ними через ${minutes} ${pluralize(minutes, ['минута', 'минуты', 'минут'])}? <b>Ответ вырази в километрах.</b></p>`,
    intermediateResults: [hours, firstDistance, secondDistance, answer],
    hints: [
      `Переведи ${minutes} минут в часы.`,
      `Найди расстояние каждого объекта за ${hoursWord(hours)}.`,
      'Сложи расстояния, потому что объекты движутся в противоположные стороны.',
    ],
    solutionSteps: [
      `1) ${minutes} мин = ${hours} ${pluralize(hours, ['час', 'часа', 'часов'])}.`,
      `2) Расстояние ${MOVEMENT_GENITIVE[pair.first]}: ${firstSpeed} × ${hours} = ${firstDistance} км.`,
      `3) Расстояние ${MOVEMENT_GENITIVE[pair.second]}: ${secondSpeed} × ${hours} = ${secondDistance} км.`,
      `4) ${firstDistance} + ${secondDistance} = ${answer} ${pluralize(answer, ['километр', 'километра', 'километров'])}.`,
      `5) Ответ: ${kilometers(answer)}.`,
    ],
    parameters: { pair: pair.title, firstSpeed, secondSpeed, minutes, hours, firstDistance, secondDistance },
  };
}

function makeProductivityTask(rng, level) {
  const firstRate = rng.int(8 + level * 2, 14 + level * 4);
  const secondRate = rng.int(firstRate + 1, firstRate + 8);
  const firstTime = rng.int(2, level === 1 ? 3 : level === 2 ? 4 : 6);
  const secondTime = rng.int(2, level === 1 ? 3 : level === 2 ? 4 : 6);
  const firstProduced = firstRate * firstTime;
  const secondProduced = secondRate * secondTime;
  const totalProduced = firstProduced + secondProduced;
  const remaining = rng.int(5, 30);
  const order = totalProduced + remaining;
  return {
    subType: 'productivity',
    answer: remaining,
    answerLabel: 'Количество оставшихся деталей',
    promptHtml: `<p>Первый мастер за один час делает ${firstRate} ${pluralize(firstRate, ['деталь', 'детали', 'деталей'])}, а второй — ${secondRate} ${pluralize(secondRate, ['деталь', 'детали', 'деталей'])}.</p><p>Первый работал ${firstTime} ${pluralize(firstTime, ['час', 'часа', 'часов'])}, второй — ${secondTime} ${pluralize(secondTime, ['час', 'часа', 'часов'])}. Заказчик ждёт ${order} ${pluralize(order, ['деталь', 'детали', 'деталей'])}.</p><p>Сколько ещё деталей нужно сделать? <b>Ответ — число деталей.</b></p>`,
    intermediateResults: [firstProduced, secondProduced, totalProduced, remaining],
    hints: [
      'Найди, сколько деталей сделал каждый мастер отдельно.',
      'Сложи результаты работы двух мастеров.',
      'От количества заказа отними уже сделанные детали.',
    ],
    solutionSteps: [
      `1) Первый мастер: ${firstRate} × ${firstTime} = ${firstProduced} ${pluralize(firstProduced, ['деталь', 'детали', 'деталей'])}.`,
      `2) Второй мастер: ${secondRate} × ${secondTime} = ${secondProduced} ${pluralize(secondProduced, ['деталь', 'детали', 'деталей'])}.`,
      `3) Вместе: ${firstProduced} + ${secondProduced} = ${totalProduced} ${pluralize(totalProduced, ['деталь', 'детали', 'деталей'])}.`,
      `4) Остаётся сделать: ${order} − ${totalProduced} = ${remaining} ${pluralize(remaining, ['деталь', 'детали', 'деталей'])}.`,
      `5) Ответ: ${countWord(remaining, ['деталь', 'детали', 'деталей'])}.`,
    ],
    parameters: { firstRate, secondRate, firstTime, secondTime, firstProduced, secondProduced, totalProduced, order, remaining },
  };
}

function makeFabricTask(rng, level) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const firstLength = rng.pick([80, 120, 150, 180, 220, 250, 300]);
    const secondLength = rng.pick([40, 60, 80, 90, 110, 130, 140, 160, 180, 200]);
    const firstCount = rng.int(2, level === 1 ? 4 : 6);
    const secondCount = rng.int(2, level === 1 ? 5 : 8);
    const used = firstLength * firstCount;
    const remainder = secondLength * secondCount;
    const total = used + remainder;
    const meters = Math.floor(total / 100);
    const centimeters = total % 100;
    if (meters >= 1 && centimeters > 0) {
      return {
        subType: 'fabric',
        answer: secondCount,
        answerLabel: 'Количество изделий второго типа',
        promptHtml: `<p>Из куска ткани длиной ${meters} м ${centimeters} см сшили ${firstCount} ${pluralize(firstCount, ['изделие', 'изделия', 'изделий'])} первого типа по ${firstLength} см каждое.</p><p>Из остатка сшили изделия второго типа по ${secondLength} см каждое. Сколько таких изделий получилось? <b>Ответ — число изделий.</b></p>`,
        intermediateResults: [total, used, remainder, secondCount],
        hints: [
          'Переведи метры и сантиметры в сантиметры.',
          `Найди длину ткани, которая уже использована: ${firstCount} × ${firstLength}.`,
          'Вычти использованную ткань из общей длины и раздели остаток на длину одного изделия.',
        ],
        solutionSteps: [
          `1) ${meters} м ${centimeters} см = ${meters} × 100 + ${centimeters} = ${total} см.`,
          `2) На первые изделия пошло ${firstCount} × ${firstLength} = ${used} см.`,
          `3) Остаток: ${total} − ${used} = ${remainder} см.`,
          `4) ${remainder} : ${secondLength} = ${secondCount} ${pluralize(secondCount, ['изделие', 'изделия', 'изделий'])}.`,
          `5) Ответ: ${itemsWord(secondCount)} второго типа.`,
        ],
        parameters: { firstLength, secondLength, firstCount, secondCount, used, remainder, total, meters, centimeters },
      };
    }
  }
  return {
    subType: 'fabric',
    answer: 4,
    answerLabel: 'Количество изделий второго типа',
    promptHtml: '<p>Из куска ткани длиной 6 м 80 см сшили 3 изделия первого типа по 120 см каждое.</p><p>Из остатка сшили изделия второго типа по 80 см каждое. Сколько таких изделий получилось? <b>Ответ — число изделий.</b></p>',
    intermediateResults: [680, 360, 320, 4],
    hints: [
      'Переведи метры и сантиметры в сантиметры.',
      'Найди длину ткани, которая уже использована: 3 × 120.',
      'Вычти использованную ткань из общей длины и раздели остаток на 80 см.',
    ],
    solutionSteps: [
      '1) 6 м 80 см = 6 × 100 + 80 = 680 см.',
      '2) На первые изделия пошло 3 × 120 = 360 см.',
      '3) Остаток: 680 − 360 = 320 см.',
      '4) 320 : 80 = 4 изделия.',
      '5) Ответ: 4 изделия второго типа.',
    ],
    parameters: { firstLength: 120, secondLength: 80, firstCount: 3, secondCount: 4, used: 360, remainder: 320, total: 680, meters: 6, centimeters: 80 },
  };
}

const META = {
  id: 'math_08',
  subject: 'math',
  taskNumber: 8,
  title: 'Составная текстовая задача с величинами',
  vprYear: 2027,
  maxPoints: 2,
  checkType: 'auto',
  widgetType: 'step_solution',
  codifierTopic: '3.2 Составные текстовые задачи с величинами',
  supportsDifficulty: true,
  subTypes: SUBTYPES,
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const subType = rng.pick(SUBTYPES);
    let data;
    if (subType === 'mass_tare') {
      data = makeMassTask(rng, level);
    } else if (subType === 'movement') {
      data = makeMovementTask(rng, level);
    } else if (subType === 'productivity') {
      data = makeProductivityTask(rng, level);
    } else {
      data = makeFabricTask(rng, level);
    }
    return attachTaskPassport({
      id: 'math_08',
      seed,
      difficulty: level,
      subType,
      promptHtml: data.promptHtml,
      visualSvg: null,
      inputSchema: {
        widgetType: 'step_solution',
        fields: [{ name: 'answer', label: data.answerLabel, type: 'number' }],
        scratchpad: true,
      },
      correctAnswer: data.answer,
      intermediateResults: data.intermediateResults,
      hints: data.hints,
      solutionSteps: data.solutionSteps,
      parameters: data.parameters,
    }, META);
  },

  evaluate(userAnswer, task) {
    const actual = readNumericAnswer(userAnswer);
    const expected = task && normalizeIntegerInput(task.correctAnswer);
    if (actual !== null && expected !== null && actual === expected) {
      return evaluation(2);
    }
    if (task && stepsAllowPartialCredit(userAnswer, task)) {
      return evaluation(1);
    }
    return evaluation(0);
  },
};

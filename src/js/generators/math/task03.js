import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const PRODUCTS = [
  { name: 'тетрадь', forms: ['тетрадь', 'тетради', 'тетрадей'], icon: 'notebook', min: 15, max: 60 },
  { name: 'ручка', forms: ['ручка', 'ручки', 'ручек'], icon: 'pen', min: 15, max: 50 },
  { name: 'карандаш', forms: ['карандаш', 'карандаша', 'карандашей'], icon: 'pencil', min: 15, max: 45 },
  { name: 'альбом', forms: ['альбом', 'альбома', 'альбомов'], icon: 'album', min: 45, max: 120 },
  { name: 'линейка', forms: ['линейка', 'линейки', 'линеек'], icon: 'ruler', min: 20, max: 80 },
  { name: 'папка', forms: ['папка', 'папки', 'папок'], icon: 'folder', min: 55, max: 150 },
  { name: 'калькулятор', forms: ['калькулятор', 'калькулятора', 'калькуляторов'], icon: 'calculator', min: 150, max: 650 },
  { name: 'ластик', forms: ['ластик', 'ластика', 'ластиков'], icon: 'eraser', min: 25, max: 90 },
];

const BILLS = [500, 1000, 2000];
const SUBTYPES = ['change', 'unit_price', 'budget'];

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
        ? 'Частично верно: проверь последний арифметический шаг.'
        : 'Ответ неверный. Проверь вычисления и посмотри разбор.',
  };
}

function rubles(value) {
  return `${value} ${pluralize(value, ['рубль', 'рубля', 'рублей'])}`;
}

function countPhrase(value, product) {
  return `${value} ${pluralize(value, product.forms)}`;
}

function randomPrice(rng, product) {
  const first = Math.ceil(product.min / 5);
  const last = Math.floor(product.max / 5);
  return rng.int(first, last) * 5;
}

function randomQuantity(rng, difficulty) {
  const maximum = difficulty === 1 ? 5 : difficulty === 2 ? 7 : 9;
  return rng.int(2, maximum);
}

function iconSvg(icon, x, y) {
  const common = 'stroke="#33465b" stroke-width="2" stroke-linejoin="round"';
  if (icon === 'notebook') {
    return `<rect x="${x}" y="${y}" width="42" height="52" rx="4" fill="#dbeafe" ${common}/><line x1="${x + 9}" y1="${y}" x2="${x + 9}" y2="${y + 52}" stroke="#33465b" stroke-width="2"/><line x1="${x + 17}" y1="${y + 15}" x2="${x + 34}" y2="${y + 15}" stroke="#33465b" stroke-width="2"/><line x1="${x + 17}" y1="${y + 27}" x2="${x + 34}" y2="${y + 27}" stroke="#33465b" stroke-width="2"/>`;
  }
  if (icon === 'pen') {
    return `<line x1="${x + 5}" y1="${y + 48}" x2="${x + 37}" y2="${y + 7}" stroke="#33465b" stroke-width="7" stroke-linecap="round"/><polygon points="${x + 37},${y + 7} ${x + 43},${y + 2} ${x + 41},${y + 12}" fill="#f59e0b" ${common}/><line x1="${x + 8}" y1="${y + 43}" x2="${x + 15}" y2="${y + 50}" stroke="#f8fafc" stroke-width="3"/>`;
  }
  if (icon === 'pencil') {
    return `<polygon points="${x + 4},${y + 45} ${x + 34},${y + 5} ${x + 43},${y + 14} ${x + 13},${y + 54}" fill="#fde68a" ${common}/><polygon points="${x + 4},${y + 45} ${x + 13},${y + 54} ${x + 2},${y + 57}" fill="#f8fafc" ${common}/><line x1="${x + 29}" y1="${y + 10}" x2="${x + 38}" y2="${y + 19}" stroke="#33465b" stroke-width="2"/>`;
  }
  if (icon === 'album') {
    return `<rect x="${x}" y="${y}" width="44" height="52" rx="3" fill="#fce7f3" ${common}/><circle cx="${x + 23}" cy="${y + 25}" r="12" fill="#f9a8d4" stroke="#33465b" stroke-width="2"/><path d="M ${x + 13} ${y + 43} L ${x + 22} ${y + 34} L ${x + 31} ${y + 43} Z" fill="#86efac" stroke="#33465b" stroke-width="2"/>`;
  }
  if (icon === 'ruler') {
    return `<rect x="${x}" y="${y + 12}" width="48" height="25" rx="3" fill="#fef3c7" ${common}/><line x1="${x + 10}" y1="${y + 12}" x2="${x + 10}" y2="${y + 23}" stroke="#33465b" stroke-width="2"/><line x1="${x + 22}" y1="${y + 12}" x2="${x + 22}" y2="${y + 28}" stroke="#33465b" stroke-width="2"/><line x1="${x + 34}" y1="${y + 12}" x2="${x + 34}" y2="${y + 23}" stroke="#33465b" stroke-width="2"/>`;
  }
  if (icon === 'folder') {
    return `<polygon points="${x},${y + 10} ${x + 17},${y + 10} ${x + 22},${y + 17} ${x + 46},${y + 17} ${x + 46},${y + 52} ${x},${y + 52}" fill="#fde68a" ${common}/><line x1="${x + 5}" y1="${y + 25}" x2="${x + 40}" y2="${y + 25}" stroke="#f59e0b" stroke-width="3"/>`;
  }
  if (icon === 'calculator') {
    return `<rect x="${x}" y="${y}" width="44" height="54" rx="4" fill="#e0e7ff" ${common}/><rect x="${x + 7}" y="${y + 7}" width="30" height="11" fill="#f8fafc" stroke="#33465b" stroke-width="2"/><circle cx="${x + 12}" cy="${y + 29}" r="3" fill="#33465b"/><circle cx="${x + 23}" cy="${y + 29}" r="3" fill="#33465b"/><circle cx="${x + 34}" cy="${y + 29}" r="3" fill="#33465b"/><circle cx="${x + 12}" cy="${y + 42}" r="3" fill="#33465b"/><circle cx="${x + 23}" cy="${y + 42}" r="3" fill="#33465b"/><circle cx="${x + 34}" cy="${y + 42}" r="3" fill="#33465b"/>`;
  }
  if (icon === 'eraser') {
    return `<polygon points="${x + 2},${y + 34} ${x + 30},${y + 10} ${x + 44},${y + 24} ${x + 16},${y + 48}" fill="#bfdbfe" ${common}/><polygon points="${x + 2},${y + 34} ${x + 14},${y + 24} ${x + 28},${y + 38} ${x + 16},${y + 48}" fill="#fca5a5" ${common}/>`;
  }
  return `<rect x="${x}" y="${y}" width="44" height="52" rx="4" fill="#e2e8f0" ${common}/>`;
}

function storeSvg(products, prices, hiddenIndex = -1) {
  const cards = products.map((product, index) => {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = 30 + column * 380;
    const y = 60 + row * 165;
    const priceText = index === hiddenIndex ? '?' : `${prices[index]} руб.`;
    const note = index === hiddenIndex
      ? '<text x="' + (x + 85) + '" y="' + (y + 112) + '" font-size="14" fill="#64748b">цена закрыта</text>'
      : '';
    return `<g><rect x="${x}" y="${y}" width="360" height="140" rx="12" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>${iconSvg(product.icon, x + 20, y + 35)}<text x="${x + 85}" y="${y + 48}" font-size="21" fill="#1e293b">${product.name}</text><text x="${x + 85}" y="${y + 86}" font-size="24" font-weight="bold" fill="#0f766e">${priceText}</text>${note}</g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 430" role="img" aria-label="Ценники в магазине"><rect width="800" height="430" fill="#ffffff"/><text x="400" y="36" text-anchor="middle" font-size="25" font-weight="bold" fill="#1e293b">Ценники в магазине</text>${cards}</svg>`;
}

function makeAttempt(rng, difficulty, subType) {
  const products = rng.shuffle(PRODUCTS).slice(0, rng.int(3, 4));
  const prices = products.map((product) => randomPrice(rng, product));
  const firstCount = randomQuantity(rng, difficulty);
  const secondCount = randomQuantity(rng, difficulty);
  const firstCost = firstCount * prices[0];
  const secondCost = secondCount * prices[1];
  const total = firstCost + secondCost;
  const intermediateResults = subType === 'change'
    ? [firstCost, secondCost, total]
    : [firstCost, secondCost];
  const base = {
    products,
    prices,
    firstCount,
    secondCount,
    firstCost,
    secondCost,
    total,
    intermediateResults,
  };
  if (subType === 'change') {
    const suitableBills = BILLS.filter((bill) => bill > total);
    if (suitableBills.length === 0) {
      return null;
    }
    const bill = rng.pick(suitableBills);
    return {
      ...base,
      bill,
      answer: bill - total,
      hiddenIndex: -1,
    };
  }
  if (subType === 'unit_price') {
    if (total > 5000) {
      return null;
    }
    return {
      ...base,
      answer: prices[1],
      hiddenIndex: 1,
    };
  }
  const enough = rng.chance(0.5);
  let available;
  if (enough) {
    available = total + rng.int(1, 200);
  } else {
    available = total - rng.int(1, Math.min(200, total - 1));
  }
  if (available < 0 || available === total) {
    return null;
  }
  return {
    ...base,
    available,
    enough,
    answer: Math.abs(available - total),
    hiddenIndex: -1,
  };
}

function fallbackAttempt(rng, subType) {
  const products = PRODUCTS.slice(0, 3);
  const prices = products.map((product) => randomPrice(rng, product));
  const firstCount = 2;
  const secondCount = 2;
  const firstCost = firstCount * prices[0];
  const secondCost = secondCount * prices[1];
  const total = firstCost + secondCost;
  const intermediateResults = subType === 'change'
    ? [firstCost, secondCost, total]
    : [firstCost, secondCost];
  const base = {
    products,
    prices,
    firstCount,
    secondCount,
    firstCost,
    secondCost,
    total,
    intermediateResults,
  };
  if (subType === 'change') {
    const bill = BILLS.find((item) => item > total) ?? 2000;
    return { ...base, bill, answer: bill - total, hiddenIndex: -1 };
  }
  if (subType === 'unit_price') {
    return { ...base, answer: prices[1], hiddenIndex: 1 };
  }
  const enough = rng.chance(0.5);
  const available = enough ? total + 20 : Math.max(0, total - 20);
  return {
    ...base,
    available,
    enough,
    answer: Math.abs(available - total),
    hiddenIndex: -1,
  };
}

function makePrompt(data, subType) {
  const first = countPhrase(data.firstCount, data.products[0]);
  const second = countPhrase(data.secondCount, data.products[1]);
  if (subType === 'change') {
    return `Купили ${first} и ${second}. За покупку заплатили купюрой ${rubles(data.bill)}. Сколько сдачи? Ответ вырази в рублях.`;
  }
  if (subType === 'unit_price') {
    return `Купили ${first} и ${second}. Одна штука первого товара стоит ${rubles(data.prices[0])}, а вся покупка обошлась в ${rubles(data.total)}. Цена второго товара на ценнике закрыта. Сколько стоит одна штука товара «${data.products[1].name}»?`;
  }
  return `Купили ${first} и ${second}. У ученика есть ${rubles(data.available)}. Хватит ли этих денег? Если да, сколько останется; если нет, сколько не хватит? Впиши только сумму в рублях.`;
}

function makeHints(data, subType) {
  const common = 'Разбей покупку на две части: найди стоимость каждого товара.';
  if (subType === 'change') {
    return [
      common,
      `Сначала вычисли ${data.firstCount} × ${data.prices[0]} и ${data.secondCount} × ${data.prices[1]}.`,
      `Сложи обе стоимости, а затем вычти полученную сумму из ${rubles(data.bill)}.`,
    ];
  }
  if (subType === 'unit_price') {
    return [
      common,
      `Вычти стоимость первого товара из общей суммы: ${rubles(data.total)} − ${rubles(data.firstCost)}.`,
      `Оставшуюся сумму раздели на ${data.secondCount}: это стоимость одной штуки второго товара.`,
    ];
  }
  return [
    common,
    `Сравни общую стоимость покупки с суммой ${rubles(data.available)}.`,
    'Если денег не хватает, найди разницу между стоимостью покупки и имеющейся суммой.',
  ];
}

function makeSolution(data, subType) {
  const unit = (value) => pluralize(value, ['рубль', 'рубля', 'рублей']);
  if (subType === 'change') {
    return [
      `1) ${data.firstCount} × ${data.prices[0]} = ${data.firstCost} ${unit(data.firstCost)}.`,
      `2) ${data.secondCount} × ${data.prices[1]} = ${data.secondCost} ${unit(data.secondCost)}.`,
      `3) Общая стоимость: ${data.firstCost} + ${data.secondCost} = ${data.total} ${unit(data.total)}.`,
      `4) Сдача: ${data.bill} − ${data.total} = ${data.answer} ${unit(data.answer)}.`,
      `5) Ответ: ${data.answer} ${unit(data.answer)}.`,
    ];
  }
  if (subType === 'unit_price') {
    return [
      `1) Стоимость первого товара: ${data.firstCount} × ${data.prices[0]} = ${data.firstCost} ${unit(data.firstCost)}.`,
      `2) Стоимость второго товара: ${data.total} − ${data.firstCost} = ${data.secondCost} ${unit(data.secondCost)}.`,
      `3) Одна штука: ${data.secondCost} : ${data.secondCount} = ${data.answer} ${unit(data.answer)}.`,
      `4) Ответ: ${data.answer} ${unit(data.answer)}.`,
    ];
  }
  const difference = Math.abs(data.available - data.total);
  return [
    `1) Общая стоимость: ${data.firstCost} + ${data.secondCost} = ${data.total} ${unit(data.total)}.`,
    `2) Денег ${data.enough ? 'хватает' : 'не хватает'}.`,
    `3) Разница сумм: ${difference} ${unit(difference)}.`,
    `4) Ответ: ${data.answer} ${unit(data.answer)}.`,
  ];
}

function stepsAllowPartialCredit(userAnswer, task) {
  if (!userAnswer || typeof userAnswer !== 'object' || Array.isArray(userAnswer)
    || !Array.isArray(userAnswer.steps) || !Array.isArray(task.intermediateResults)) {
    return false;
  }
  const expected = task.intermediateResults;
  const actual = userAnswer.steps.map((item) => normalizeIntegerInput(item));
  if (expected.length < 2 || actual.length < 1) {
    return false;
  }
  if (task.subType === 'change' && expected.length >= 3) {
    const allMatch = actual.length >= 3
      && actual[0] === expected[0]
      && actual[1] === expected[1]
      && actual[2] === expected[2];
    const firstTwoMatch = actual.length >= 2
      && actual[0] === expected[0]
      && actual[1] === expected[1];
    const hasTotal = actual.includes(expected[2]);
    return allMatch || firstTwoMatch || hasTotal;
  }
  if (actual.length < expected.length) {
    return false;
  }
  for (let index = 0; index < expected.length; index += 1) {
    if (actual[index] !== expected[index]) {
      return false;
    }
  }
  return true;
}

function readNumericAnswer(userAnswer) {
  if (userAnswer && typeof userAnswer === 'object' && !Array.isArray(userAnswer)) {
    const value = userAnswer.answer ?? userAnswer.amount ?? userAnswer.change
      ?? userAnswer.shortage ?? userAnswer.value;
    return normalizeIntegerInput(value);
  }
  return normalizeIntegerInput(userAnswer);
}

const META = {
  id: 'math_03',
  subject: 'math',
  taskNumber: 3,
  title: 'Практическая задача с ценами и покупками',
  vprYear: 2027,
  maxPoints: 2,
  checkType: 'auto',
  widgetType: 'step_solution',
  codifierTopic: '3.1 Решение текстовых задач на покупки и расчёты',
  supportsDifficulty: true,
  subTypes: SUBTYPES,
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const subType = rng.pick(SUBTYPES);
    let data = null;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      data = makeAttempt(rng, level, subType);
      if (data) {
        break;
      }
    }
    if (!data) {
      data = fallbackAttempt(rng, subType);
    }
    return attachTaskPassport({
      id: 'math_03',
      seed,
      difficulty: level,
      subType,
      promptHtml: makePrompt(data, subType),
      visualSvg: storeSvg(data.products, data.prices, data.hiddenIndex),
      inputSchema: {
        widgetType: 'step_solution',
        fields: [{ name: 'answer', label: 'Итоговый ответ в рублях', type: 'number' }],
        scratchpad: true,
      },
      correctAnswer: data.answer,
      intermediateResults: data.intermediateResults,
      hints: makeHints(data, subType),
      solutionSteps: makeSolution(data, subType),
      products: data.products.map((product, index) => ({
        name: product.name,
        price: data.prices[index],
      })),
      bill: data.bill ?? null,
      available: data.available ?? null,
      enough: data.enough ?? null,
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

import { createRng } from '../../engine/rng.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const SUBTYPES = ['heads_legs', 'equalizing', 'intervals', 'age', 'distribution', 'reverse'];

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(correct) {
  return {
    points: correct ? 2 : 0,
    isFullCorrect: correct,
    feedback: correct
      ? 'Ответ верный.'
      : 'Ответ неверный. Проверь рассуждение и посмотри разбор.',
  };
}

function verify(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readNumericAnswer(userAnswer) {
  if (userAnswer && typeof userAnswer === 'object' && !Array.isArray(userAnswer)) {
    return normalizeIntegerInput(userAnswer.answer ?? userAnswer.value ?? userAnswer.result);
  }
  return normalizeIntegerInput(userAnswer);
}

function candies(value) {
  return `${value} ${pluralize(value, ['конфета', 'конфеты', 'конфет'])}`;
}

function candiesAccusative(value) {
  return `${value} ${pluralize(value, ['конфету', 'конфеты', 'конфет'])}`;
}

function candiesGenitive(value) {
  return `${value} ${pluralize(value, ['конфеты', 'конфеты', 'конфет'])}`;
}

function children(value) {
  return `${value} ${pluralize(value, ['ребёнок', 'ребёнка', 'детей'])}`;
}

function age(value) {
  return `${value} ${pluralize(value, ['год', 'года', 'лет'])}`;
}

function parts(value) {
  return `${value} ${pluralize(value, ['часть', 'части', 'частей'])}`;
}

function cuts(value) {
  return `${value} ${pluralize(value, ['распил', 'распила', 'распилов'])}`;
}

function makeHeadsLegsTask(rng, level) {
  const threeWheeled = rng.int(level === 1 ? 2 : 3, level === 1 ? 6 : 10);
  const twoWheeled = rng.int(2, level === 1 ? 6 : 10);
  const bicycles = twoWheeled + threeWheeled;
  const wheels = twoWheeled * 2 + threeWheeled * 3;
  const allTwoWheeled = bicycles * 2;
  const extraWheels = wheels - allTwoWheeled;
  verify(extraWheels === threeWheeled && twoWheeled + threeWheeled === bicycles,
    'Не удалось проверить количество велосипедов.');
  return {
    subType: 'heads_legs',
    answer: threeWheeled,
    answerLabel: 'Количество трёхколёсных велосипедов',
    promptHtml: `<p>Во дворе стоят двух- и трёхколёсные велосипеды. Всего ${bicycles} ${pluralize(bicycles, ['велосипед', 'велосипеда', 'велосипедов'])}, а колёс — ${wheels}.</p><p>Сколько трёхколёсных велосипедов? <b>Ответ — число велосипедов.</b></p>`,
    intermediateResults: [bicycles, allTwoWheeled, extraWheels, wheels],
    hints: [
      'Предположим, что все велосипеды двухколёсные.',
      `Тогда колёс было бы ${allTwoWheeled}, а в условии ${wheels}.`,
      'Каждый трёхколёсный велосипед добавляет одно лишнее колесо.',
    ],
    solutionSteps: [
      `1) Если все ${bicycles} велосипедов двухколёсные, то ${allTwoWheeled} колёс.`,
      `2) ${wheels} − ${allTwoWheeled} = ${extraWheels}. Столько лишних колёс дают трёхколёсные велосипеды.`,
      `3) Каждый такой велосипед даёт одно лишнее колесо, значит количество таких велосипедов равно ${extraWheels}.`,
      `4) Проверка: ${twoWheeled} × 2 + ${threeWheeled} × 3 = ${wheels}.`,
      `5) Ответ: ${threeWheeled} ${pluralize(threeWheeled, ['велосипед', 'велосипеда', 'велосипедов'])}.`,
    ],
    parameters: { twoWheeled, threeWheeled, bicycles, wheels },
  };
}

function makeEqualizingTask(rng, level) {
  const first = rng.int(level === 1 ? 6 : 8, level === 1 ? 12 : 18);
  const maxTransfer = Math.floor((first - 1) / 2);
  const transfer = rng.int(1, maxTransfer);
  const second = first - 2 * transfer;
  const after = first - transfer;
  const total = first + second;
  verify(first - transfer === second + transfer && first + second === total,
    'Не удалось проверить выравнивание конфет.');
  return {
    subType: 'equalizing',
    answer: first,
    answerLabel: 'Количество конфет в первой коробке',
    promptHtml: `<p>В двух коробках вместе ${candies(total)}. Если из первой коробки переложить ${candiesAccusative(transfer)} во вторую, то в коробках станет поровну.</p><p>Сколько конфет было в первой коробке? <b>Ответ — число конфет.</b></p>`,
    intermediateResults: [after, second, total],
    hints: [
      'После перекладывания конфет в коробках поровну.',
      'Сначала найди, на сколько конфет первая коробка была больше второй.',
      'Разницу нужно разделить на два, потому что конфеты перекладывают из одной коробки в другую.',
    ],
    solutionSteps: [
      `1) После перекладывания в каждой коробке ${candies(after)}.`,
      `2) Первая коробка отдала ${candiesAccusative(transfer)}, поэтому сначала в ней было ${after} + ${transfer} = ${first}.`,
      `3) Во второй коробке было ${after} − ${transfer} = ${second}.`,
      `4) Проверка: ${first} − ${transfer} = ${second} + ${transfer} = ${after}; всего ${total}.`,
      `5) Ответ: ${candies(first)} в первой коробке.`,
    ],
    parameters: { first, second, transfer, after, total },
  };
}

function makeSawTask(rng, level) {
  const cutCount = rng.int(3, level === 1 ? 7 : 10);
  const partCount = cutCount + 1;
  const partLength = rng.pick([20, 25, 40, 50, 60]);
  const totalLength = partCount * partLength;
  verify(partCount * partLength === totalLength && partCount - 1 === cutCount,
    'Не удалось проверить число распилов.');
  return {
    subType: 'intervals',
    answer: cutCount,
    answerLabel: 'Количество распилов',
    promptHtml: `<p>Брёвно длиной ${totalLength} см распилили на равные части по ${partLength} см.</p><p>Сколько сделали распилов? <b>Ответ — число распилов.</b></p>`,
    intermediateResults: [partCount, cutCount],
    hints: [
      'Сначала найди число частей: длину брёвна раздели на длину одной части.',
      'Число распилов на один меньше числа частей.',
      'Не забудь вычесть один.',
    ],
    solutionSteps: [
      `1) ${totalLength} : ${partLength} = ${parts(partCount)}.`,
      `2) ${partCount} − 1 = ${cuts(cutCount)}.`,
      `3) Ответ: ${cuts(cutCount)}.`,
      `4) Проверка: ${partCount} − 1 = ${cutCount}.`,
    ],
    parameters: { variant: 'saw', partCount, partLength, totalLength, cutCount },
  };
}

function makeTreesTask(rng, level) {
  const candidates = [];
  const maximumIntervals = level === 1 ? 6 : 9;
  for (const distanceBetween of [2, 3, 4, 5, 6, 8, 10]) {
    for (let intervals = 3; intervals <= maximumIntervals; intervals += 1) {
      candidates.push({ intervals, distanceBetween, answer: intervals * distanceBetween });
    }
  }
  const answers = [...new Set(candidates.map((item) => item.answer))];
  const answer = rng.pick(answers);
  const selected = rng.pick(candidates.filter((item) => item.answer === answer));
  const { intervals, distanceBetween } = selected;
  const treeCount = intervals + 1;
  verify(treeCount - 1 === intervals && intervals * distanceBetween === answer,
    'Не удалось проверить расстояние между деревьями.');
  return {
    subType: 'intervals',
    answer,
    answerLabel: 'Расстояние в метрах',
    promptHtml: `<p>В ряд посадили ${treeCount} ${pluralize(treeCount, ['дерево', 'дерева', 'деревьев'])} через ${distanceBetween} м.</p><p>Какое расстояние между первым и последним деревом? <b>Ответ вырази в метрах.</b></p>`,
    intermediateResults: [intervals, answer],
    hints: [
      'Между деревьями всегда на один промежуток меньше, чем деревьев.',
      `Найди число промежутков: ${treeCount} − 1.`,
      `Умножь число промежутков на расстояние между соседними деревьями.`,
    ],
    solutionSteps: [
      `1) Между ${treeCount} деревьями ${intervals} ${pluralize(intervals, ['промежуток', 'промежутка', 'промежутков'])}.`,
      `2) ${intervals} × ${distanceBetween} = ${answer} м.`,
      `3) Ответ: ${answer} м.`,
      `4) Проверка: ${treeCount} − 1 = ${intervals}.`,
    ],
    parameters: { variant: 'trees', treeCount, intervals, distanceBetween, answer },
  };
}

function makeIntervalsTask(rng, level) {
  return rng.chance(0.5) ? makeSawTask(rng, level) : makeTreesTask(rng, level);
}

function makeAgeTask(rng, level) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const years = rng.int(2, level === 1 ? 6 : 10);
    const daughter = rng.int(6, level === 1 ? 12 : 15);
    const ratio = rng.int(2, level === 1 ? 2 : 3);
    const mom = ratio * (daughter + years) - years;
    const difference = mom - daughter;
    if (mom >= 25 && mom <= 60 && mom > daughter && difference % (ratio - 1) === 0) {
      const futureDaughter = difference / (ratio - 1);
      const futureMom = ratio * futureDaughter;
      if (futureDaughter === daughter + years && futureMom === mom + years) {
        verify(futureMom - futureDaughter === difference && futureDaughter - daughter === years,
          'Не удалось проверить возраст.');
        return {
          subType: 'age',
          answer: years,
          answerLabel: 'Количество лет',
          promptHtml: `<p>Сейчас маме ${age(mom)}, а дочке ${age(daughter)}.</p><p>Через сколько лет мама будет ровно в ${ratio} раза старше дочки? <b>Ответ — число лет.</b></p>`,
          intermediateResults: [difference, futureDaughter, futureMom, years],
          hints: [
            'Разница в возрасте мамы и дочки не меняется.',
            `Сначала найди эту разницу и раздели её на ${ratio - 1} ${pluralize(ratio - 1, ['часть', 'части', 'частей'])}.`,
            'Затем найди возраст дочки в тот момент и вычти её нынешний возраст.',
          ],
          solutionSteps: [
            `1) Разница в возрасте: ${mom} − ${daughter} = ${age(difference)}.`,
            `2) Когда мама будет в ${ratio} раза старше, разница будет равна ${ratio - 1} ${pluralize(ratio - 1, ['части', 'частям', 'частям'])} возраста дочки. ${difference} : ${ratio - 1} = ${futureDaughter}.`,
            `3) Дочке будет ${age(futureDaughter)}, маме — ${age(futureMom)}.`,
            `4) ${futureDaughter} − ${daughter} = ${age(years)}.`,
            `5) Проверка: ${futureMom} = ${ratio} × ${futureDaughter}. Ответ: ${age(years)}.`,
          ],
          parameters: { mom, daughter, ratio, years, difference, futureDaughter, futureMom },
        };
      }
    }
  }
  const years = 5;
  const daughter = 10;
  const ratio = 2;
  const mom = 25;
  const difference = 15;
  const futureDaughter = 15;
  const futureMom = 30;
  return {
    subType: 'age',
    answer: years,
    answerLabel: 'Количество лет',
    promptHtml: '<p>Сейчас маме 25 лет, а дочке 10 лет.</p><p>Через сколько лет мама будет ровно в 2 раза старше дочки? <b>Ответ — число лет.</b></p>',
    intermediateResults: [difference, futureDaughter, futureMom, years],
    hints: [
      'Разница в возрасте мамы и дочки не меняется.',
      'Сначала найди эту разницу и раздели её на одну часть.',
      'Затем найди возраст дочки в тот момент и вычти её нынешний возраст.',
    ],
    solutionSteps: [
      '1) Разница в возрасте: 25 − 10 = 15 лет.',
      '2) Когда мама будет в 2 раза старше, разница будет равна одной части возраста дочки. 15 : 1 = 15.',
      '3) Дочке будет 15 лет, маме — 30 лет.',
      '4) 15 − 10 = 5 лет.',
      '5) Проверка: 30 = 2 × 15. Ответ: 5 лет.',
    ],
    parameters: { mom, daughter, ratio, years, difference, futureDaughter, futureMom },
  };
}

function makeDistributionTask(rng, level) {
  const childCount = rng.int(3, level === 1 ? 8 : 12);
  const difference = rng.int(1, level === 1 ? 2 : 3);
  const minimumPortion = childCount * difference + 1;
  const firstPortion = rng.int(minimumPortion, minimumPortion + 7);
  const secondPortion = firstPortion + difference;
  const remainder = rng.int(1, childCount * difference - 1);
  const shortage = childCount * difference - remainder;
  const total = childCount * firstPortion + remainder;
  verify(total === childCount * secondPortion - shortage && remainder < firstPortion && shortage < secondPortion,
    'Не удалось проверить раздачу конфет.');
  return {
    subType: 'distribution',
    answer: childCount,
    answerLabel: 'Количество детей',
    promptHtml: `<p>Детям раздали конфеты. Если дать каждому ${candiesAccusative(firstPortion)}, останется ${candies(remainder)}. Если дать каждому ${candiesAccusative(secondPortion)}, не хватит ${candiesGenitive(shortage)}.</p><p>Сколько детей? <b>Ответ — число детей.</b></p>`,
    intermediateResults: [difference, remainder + shortage, total, childCount],
    hints: [
      `Если увеличить порцию с ${firstPortion} до ${secondPortion}, на каждого ребёнка нужно дополнительно ${candiesAccusative(difference)}.`,
      `Остаток и нехватка вместе дают ${remainder} + ${shortage} = ${candies(remainder + shortage)}.`,
      `Раздели эту сумму на ${difference} и получишь число детей.`,
    ],
    solutionSteps: [
      `1) Порция увеличивается на ${secondPortion} − ${firstPortion} = ${candiesAccusative(difference)}.`,
      `2) Чтобы хватило на все порции, понадобится ещё ${remainder} + ${shortage} = ${candies(remainder + shortage)}.`,
      `3) ${remainder + shortage} : ${difference} = ${children(childCount)}.`,
      `4) Проверка: ${childCount} × ${firstPortion} + ${remainder} = ${total}; ${childCount} × ${secondPortion} − ${shortage} = ${total}.`,
      `5) Ответ: ${children(childCount)}.`,
    ],
    parameters: { childCount, firstPortion, secondPortion, remainder, shortage, total, difference },
  };
}

function makeReverseTask(rng, level) {
  const start = rng.int(2, level === 1 ? 8 : 15);
  const added = rng.int(1, 10);
  const multiplier = rng.int(2, level === 1 ? 4 : 6);
  const afterAdd = start + added;
  const product = afterAdd * multiplier;
  const subtract = rng.int(1, Math.min(20, product - 1));
  const result = product - subtract;
  verify(result > 0 && (result + subtract) / multiplier - added === start,
    'Не удалось проверить обратный ход.');
  return {
    subType: 'reverse',
    answer: start,
    answerLabel: 'Задуманное число',
    promptHtml: `<p>Задумали число. К нему прибавили ${added}, результат умножили на ${multiplier}, а затем вычли ${subtract}. Получилось ${result}.</p><p>Какое число задумали? <b>Ответ — число.</b></p>`,
    intermediateResults: [product, afterAdd, result],
    hints: [
      'Выполняем операции в обратном порядке.',
      `Сначала вернём вычитание: к ${result} прибавим ${subtract}.`,
      `Затем разделим на ${multiplier} и вычтем ${added}.`,
    ],
    solutionSteps: [
      `1) ${result} + ${subtract} = ${product}.`,
      `2) ${product} : ${multiplier} = ${afterAdd}.`,
      `3) ${afterAdd} − ${added} = ${start}.`,
      `4) Проверка: (${start} + ${added}) × ${multiplier} − ${subtract} = ${result}.`,
      `5) Ответ: ${start}.`,
    ],
    parameters: { start, added, multiplier, subtract, afterAdd, product, result },
  };
}

export default {
  meta: {
    id: 'math_11',
    taskNumber: 11,
    title: 'Логическая задача повышенной сложности',
    vprYear: 2027,
    maxPoints: 2,
    widgetType: 'number_input',
    subTypes: SUBTYPES,
  },

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const subType = rng.pick(SUBTYPES);
    let data;
    if (subType === 'heads_legs') {
      data = makeHeadsLegsTask(rng, level);
    } else if (subType === 'equalizing') {
      data = makeEqualizingTask(rng, level);
    } else if (subType === 'intervals') {
      data = makeIntervalsTask(rng, level);
    } else if (subType === 'age') {
      data = makeAgeTask(rng, level);
    } else if (subType === 'distribution') {
      data = makeDistributionTask(rng, level);
    } else {
      data = makeReverseTask(rng, level);
    }
    return {
      id: 'math_11',
      seed,
      difficulty: level,
      subType,
      promptHtml: data.promptHtml,
      visualSvg: null,
      inputSchema: {
        widgetType: 'number_input',
        fields: [{ name: 'answer', label: data.answerLabel, type: 'number' }],
      },
      correctAnswer: data.answer,
      intermediateResults: data.intermediateResults,
      hints: data.hints,
      solutionSteps: data.solutionSteps,
      parameters: data.parameters,
    };
  },

  evaluate(userAnswer, task) {
    const actual = readNumericAnswer(userAnswer);
    const expected = task && normalizeIntegerInput(task.correctAnswer);
    return evaluation(actual !== null && expected !== null && actual === expected);
  },
};

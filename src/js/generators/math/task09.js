import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const SUBTYPES = ['schedule', 'floors', 'excursions'];
const WEEKDAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница'];
const FREE_DAY = 'Свободный день';
const CLUB_POOL = ['Шахматы', 'Плавание', 'Театр', 'Робототехника', 'Рисование'];
const NAMES = ['Аня', 'Борис', 'Вера', 'Гоша', 'Даша', 'Егор'];
const ROUTES = ['Древний город', 'Космос', 'Животные', 'Искусство', 'Техника'];
const ORDINALS = ['первый', 'второй', 'третий', 'четвёртый', 'пятый'];
const ORDINAL_PREPOSITIONAL = ['первом', 'втором', 'третьем', 'четвёртом', 'пятом'];

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(points) {
  return {
    points,
    isFullCorrect: points === 2,
    feedback: points === 2
      ? 'Оба ответа верные.'
      : points === 1
        ? 'Один ответ верный, другой нужно проверить.'
        : 'Ответы неверные. Перебери варианты и посмотри разбор.',
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function normalizeText(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLocaleLowerCase('ru-RU')
    .replace(/^[«"']+|[»"']+$/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(в|во)\s+/, '');
  return normalized;
}

function answersMatch(actual, expected) {
  if (typeof expected === 'number') {
    return normalizeIntegerInput(actual) === expected;
  }
  if (typeof expected === 'string') {
    const normalizedActual = normalizeText(actual);
    const normalizedExpected = normalizeText(expected);
    return normalizedActual !== null && normalizedActual === normalizedExpected;
  }
  return false;
}

function readPair(userAnswer) {
  if (Array.isArray(userAnswer)) {
    return [userAnswer[0], userAnswer[1]];
  }
  if (userAnswer && typeof userAnswer === 'object') {
    if (Array.isArray(userAnswer.answers)) {
      return [userAnswer.answers[0], userAnswer.answers[1]];
    }
    return [
      userAnswer.first ?? userAnswer.answer1 ?? userAnswer.firstAnswer
        ?? userAnswer['9.1'] ?? userAnswer.day ?? userAnswer.floor,
      userAnswer.second ?? userAnswer.answer2 ?? userAnswer.secondAnswer
        ?? userAnswer['9.2'] ?? userAnswer.club ?? userAnswer.route ?? userAnswer.person,
    ];
  }
  return [userAnswer, undefined];
}

function formatList(values) {
  if (values.length <= 1) {
    return values[0] ?? '';
  }
  return `${values.slice(0, -1).join(', ')} и ${values[values.length - 1]}`;
}

const WEEKDAY_ACCUSATIVE = {
  понедельник: 'в понедельник',
  вторник: 'во вторник',
  среда: 'в среду',
  четверг: 'в четверг',
  пятница: 'в пятницу',
};
const NAME_GENITIVE = {
  Аня: 'Ани',
  Борис: 'Бориса',
  Вера: 'Веры',
  Гоша: 'Гоши',
  Даша: 'Даши',
  Егор: 'Егора',
};

function dayWithPreposition(day) {
  return WEEKDAY_ACCUSATIVE[day] ?? `в ${day}`;
}

function nameGenitive(name) {
  return NAME_GENITIVE[name] ?? name;
}

function variantWord(count) {
  return pluralize(count, ['вариант', 'варианта', 'вариантов']);
}

function capitalize(value) {
  return value.charAt(0).toLocaleUpperCase('ru-RU') + value.slice(1);
}

function floorPhrase(index) {
  return `на ${ORDINAL_PREPOSITIONAL[index]} этаже`;
}

// Перебор всех размещений элементов по позициям. Для пяти элементов получается не более 120 вариантов.
export function permutations(values) {
  if (!Array.isArray(values) || values.length === 0) {
    return [];
  }
  const result = [];
  const current = [];
  const used = Array(values.length).fill(false);
  function visit() {
    if (current.length === values.length) {
      result.push(current.slice());
      return;
    }
    for (let index = 0; index < values.length; index += 1) {
      if (used[index]) {
        continue;
      }
      used[index] = true;
      current.push(values[index]);
      visit();
      current.pop();
      used[index] = false;
    }
  }
  visit();
  return result;
}

function constraintSatisfied(order, constraint) {
  if (constraint.type === 'fixed') {
    return order[constraint.positionIndex] === constraint.item;
  }
  if (constraint.type === 'notFixed') {
    return order[constraint.positionIndex] !== constraint.item;
  }
  const firstIndex = order.indexOf(constraint.first);
  const secondIndex = order.indexOf(constraint.second);
  if (firstIndex < 0 || secondIndex < 0) {
    return false;
  }
  if (constraint.type === 'before') {
    return firstIndex < secondIndex;
  }
  if (constraint.type === 'next') {
    return secondIndex === firstIndex + 1;
  }
  return false;
}

// Солвер используется и при генерации, и при повторной проверке готовой задачи.
export function solveAssignment(data) {
  if (!data || !Array.isArray(data.items) || !Array.isArray(data.positions)
    || !Array.isArray(data.constraints) || data.items.length === 0
    || data.items.length > 5 || data.items.length !== data.positions.length
    || new Set(data.items).size !== data.items.length) {
    return [];
  }
  return permutations(data.items).filter((order) => (
    data.constraints.every((constraint) => constraintSatisfied(order, constraint))
  ));
}

function makeCandidates(order, relativeFilter) {
  const candidates = [];
  for (let index = 0; index < order.length; index += 1) {
    candidates.push({
      type: 'fixed',
      item: order[index],
      positionIndex: index,
      key: `fixed:${index}`,
    });
  }
  for (let first = 0; first < order.length; first += 1) {
    for (let second = first + 1; second < order.length; second += 1) {
      const candidate = {
        type: 'before',
        first: order[first],
        second: order[second],
        key: `before:${first}:${second}`,
      };
      if (relativeFilter(candidate)) {
        candidates.push(candidate);
      }
    }
  }
  for (let index = 0; index < order.length - 1; index += 1) {
    const candidate = {
      type: 'next',
      first: order[index],
      second: order[index + 1],
      key: `next:${index}`,
    };
    if (relativeFilter(candidate)) {
      candidates.push(candidate);
    }
  }
  return candidates;
}

function pruneConstraints(items, positions, constraints) {
  let result = constraints.slice();
  for (let index = result.length - 1; index >= 0; index -= 1) {
    const candidate = result[index];
    if (candidate.locked) continue;
    const without = result.filter((_, i) => i !== index);
    if (solveAssignment({ items, positions, constraints: without }).length === 1) {
      result = without;
    }
  }
  return result;
}

function buildUniqueAssignment(rng, config, order) {
  const initialConstraints = (config.initialConstraints ?? []).map((item) => ({ ...item, locked: true }));
  const relativeFilter = config.relativeFilter ?? (() => true);
  const candidates = makeCandidates(order, relativeFilter);
  const notFixedCandidates = [];
  for (let itemIdx = 0; itemIdx < config.items.length; itemIdx += 1) {
    const item = config.items[itemIdx];
    const actualPos = order.indexOf(item);
    for (let posIdx = 0; posIdx < config.positions.length; posIdx += 1) {
      if (posIdx === actualPos) continue;
      if (initialConstraints.some((c) => c.type === 'notFixed' && c.item === item && c.positionIndex === posIdx)) {
        continue;
      }
      notFixedCandidates.push({
        type: 'notFixed',
        item,
        positionIndex: posIdx,
        key: `notFixed:${item}:${posIdx}`,
      });
    }
  }
  const maxFixed = Math.max(1, config.items.length - 2);
  const baseRelative = candidates.filter((candidate) => candidate.type !== 'fixed');
  const baseFixed = candidates.filter((candidate) => candidate.type === 'fixed');

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const relative = rng.shuffle(baseRelative);
    const notFixed = rng.shuffle(notFixedCandidates);
    const fixed = rng.shuffle(baseFixed);
    const constraints = initialConstraints.slice();
    let solutions = solveAssignment({ items: config.items, positions: config.positions, constraints });

    const fixedPool = fixed.slice(0, Math.min(maxFixed, 2));
    const mixedPool = rng.shuffle([...relative, ...notFixed.slice(0, 4)]);
    const queue = attempt % 2 === 0
      ? [...relative, ...notFixed.slice(0, 3), ...fixedPool]
      : [...mixedPool, ...fixedPool];

    for (const candidate of queue) {
      if (solutions.length === 1) break;
      const fixedCount = constraints.filter((c) => c.type === 'fixed').length;
      if (candidate.type === 'fixed' && fixedCount >= maxFixed) continue;
      if (constraints.some((c) => c.key === candidate.key)) continue;
      const next = [...constraints, candidate];
      const nextSolutions = solveAssignment({ items: config.items, positions: config.positions, constraints: next });
      if (nextSolutions.length >= 1 && nextSolutions.length < solutions.length) {
        constraints.push(candidate);
        solutions = nextSolutions;
      }
    }

    if (solutions.length === 1) {
      const pruned = pruneConstraints(config.items, config.positions, constraints);
      return {
        kind: config.kind,
        items: config.items,
        positions: config.positions,
        constraints: pruned,
        order: solutions[0],
        solutionCount: 1,
      };
    }
  }

  // Детерминированный запасной набор из относительных ограничений (без N−1 fixed).
  const chainConstraints = initialConstraints.slice();
  for (let index = 0; index < order.length - 1; index += 1) {
    const nextCandidate = {
      type: 'next',
      first: order[index],
      second: order[index + 1],
      key: `chain:${index}`,
    };
    if (relativeFilter(nextCandidate)) {
      chainConstraints.push(nextCandidate);
    } else {
      chainConstraints.push({
        type: 'before',
        first: order[index],
        second: order[index + 1],
        key: `chain-before:${index}`,
      });
    }
  }
  let fallbackSolutions = solveAssignment({ items: config.items, positions: config.positions, constraints: chainConstraints });
  if (fallbackSolutions.length !== 1) {
    chainConstraints.push({
      type: 'fixed',
      item: order[0],
      positionIndex: 0,
      key: 'chain-anchor:0',
    });
    fallbackSolutions = solveAssignment({ items: config.items, positions: config.positions, constraints: chainConstraints });
  }
  const prunedFallback = pruneConstraints(config.items, config.positions, chainConstraints);
  return {
    kind: config.kind,
    items: config.items,
    positions: config.positions,
    constraints: prunedFallback,
    order: fallbackSolutions[0],
    solutionCount: fallbackSolutions.length,
  };
}

function buildDeductionSteps(data, answerLine) {
  const ordered = [
    ...data.constraints.filter((c) => c.type === 'fixed'),
    ...data.constraints.filter((c) => c.type === 'notFixed'),
    ...data.constraints.filter((c) => c.type === 'next'),
    ...data.constraints.filter((c) => c.type === 'before'),
  ];
  const steps = [];
  let remaining = permutations(data.items);
  let stepNum = 1;
  for (const constraint of ordered) {
    const beforeCount = remaining.length;
    remaining = remaining.filter((order) => constraintSatisfied(order, constraint));
    const description = describeConstraint(data, constraint);
    const narrowed = [];
    for (let posIdx = 0; posIdx < data.positions.length; posIdx += 1) {
      const possible = new Set(remaining.map((order) => order[posIdx]));
      if (possible.size === 1) {
        const item = [...possible][0];
        const posLabel = data.kind === 'floors'
          ? floorPhrase(posIdx)
          : dayWithPreposition(data.positions[posIdx]);
        narrowed.push(`${item} — ${posLabel}`);
      }
    }
    const hint = remaining.length === 1
      ? 'Теперь все позиции определены однозначно!'
      : (narrowed.length > 0 && beforeCount !== remaining.length
        ? `Уже точно известно: ${narrowed.join(', ')}.`
        : 'Исключаем неподходящие варианты.');
    steps.push(`${stepNum}) По условию «${description}» ${hint}`);
    stepNum += 1;
  }
  steps.push(`${stepNum}) Итоговое распределение: ${assignmentText(data)}.`);
  steps.push(`${stepNum + 1}) ${answerLine}`);
  return steps;
}

function describeConstraint(data, constraint) {
  if (constraint.type === 'fixed') {
    if (data.kind === 'floors') {
      return `${constraint.item} живёт ${floorPhrase(constraint.positionIndex)}.`;
    }
    const day = data.positions[constraint.positionIndex];
    if (data.kind === 'schedule') {
      return `${constraint.item} — ${dayWithPreposition(day)}.`;
    }
    return `Экскурсия «${constraint.item}» — ${dayWithPreposition(day)}.`;
  }
  if (constraint.type === 'notFixed') {
    const day = data.positions[constraint.positionIndex];
    if (data.kind === 'schedule' && constraint.item === FREE_DAY) {
      return `${capitalize(dayWithPreposition(day))} свободного дня нет.`;
    }
    if (data.kind === 'excursions') {
      return `${capitalize(dayWithPreposition(day))} у экскурсии «${constraint.item}» выходной (она не проводится).`;
    }
    if (data.kind === 'floors') {
      return `${constraint.item} живёт не ${floorPhrase(constraint.positionIndex)}.`;
    }
    return `${constraint.item} не ${dayWithPreposition(day)}.`;
  }
  if (constraint.type === 'before') {
    if (data.kind === 'floors') {
      return `${constraint.first} живёт ниже ${nameGenitive(constraint.second)}.`;
    }
    if (data.kind === 'schedule') {
      return `Занятие «${constraint.first}» раньше занятия «${constraint.second}».`;
    }
    return `Экскурсия «${constraint.first}» раньше экскурсии «${constraint.second}».`;
  }
  if (data.kind === 'floors') {
    return `${constraint.second} живёт сразу выше ${nameGenitive(constraint.first)}.`;
  }
  if (data.kind === 'schedule') {
    return `Занятие «${constraint.second}» строго на следующий день после занятия «${constraint.first}».`;
  }
  return `Экскурсия «${constraint.second}» строго на следующий день после экскурсии «${constraint.first}».`;
}

function assignmentText(data) {
  return data.order.map((item, index) => {
    const position = data.kind === 'floors' ? `${ORDINALS[index]} этаж` : data.positions[index];
    return `${position} — ${item}`;
  }).join('; ');
}

function makeTaskResult(subType, data, promptHtml, correctAnswer, fields, hints, solutionSteps) {
  return {
    subType,
    data,
    promptHtml,
    correctAnswer,
    inputSchema: { widgetType: 'multi_input', fields },
    hints,
    solutionSteps,
  };
}

function makeScheduleTask(rng) {
  const start = rng.int(0, 1);
  const positions = WEEKDAYS.slice(start, start + 4);
  const otherClubs = rng.shuffle(CLUB_POOL.filter((name) => name !== 'Рисование')).slice(0, 2);
  const items = ['Рисование', ...otherClubs, FREE_DAY];
  const thursdayIndex = positions.indexOf('четверг');
  const order = rng.shuffle(items);
  if (order[thursdayIndex] === FREE_DAY) {
    const swapIndex = order.findIndex((item, index) => index !== thursdayIndex && item !== FREE_DAY);
    [order[thursdayIndex], order[swapIndex]] = [order[swapIndex], order[thursdayIndex]];
  }
  const initialConstraints = [{
    type: 'notFixed', item: FREE_DAY, positionIndex: thursdayIndex, key: 'thursday-club',
  }];
  const data = buildUniqueAssignment(rng, {
    kind: 'schedule',
    items,
    positions,
    initialConstraints,
    relativeFilter: (candidate) => candidate.first !== FREE_DAY && candidate.second !== FREE_DAY,
  }, order);
  const drawingIndex = data.order.indexOf('Рисование');
  const first = positions[drawingIndex];
  const second = data.order[thursdayIndex];
  const intro = `За четыре дня — ${formatList(positions)} — ученик посещает три кружка и имеет один свободный день. Каждый кружок проходит в свой день.`;
  const conditions = data.constraints.map((constraint) => (
    `<li>${escapeHtml(describeConstraint(data, constraint))}</li>`
  )).join('');
  const promptHtml = `<p><b>Расписание кружков</b></p><p>${escapeHtml(intro)}</p><ul>${conditions}</ul><p><b>9.1.</b> В какой день ученик ходит на рисование?</p><p><b>9.2.</b> Какой кружок у него в четверг?</p>`;
  const hints = [
    'Начни с самых жёстких условий: где элемент стоит точно или точно стоять не может.',
    'Затем отметь, какие занятия идут строго подряд или раньше другого.',
    'Свободного дня в четверг быть не может — исключи его из четвёртого дня.',
  ];
  const solutionSteps = buildDeductionSteps(data, `Ответы: 9.1 — ${first}; 9.2 — ${second}.`);
  return makeTaskResult(
    'schedule', data, promptHtml, { first, second },
    [
      { name: 'first', label: '9.1. День', type: 'text', options: positions },
      { name: 'second', label: '9.2. Кружок', type: 'text', options: items.filter((item) => item !== FREE_DAY) },
    ],
    hints, solutionSteps,
  );
}

function makeFloorsTask(rng, level) {
  const count = level === 3 ? 5 : 4;
  const items = rng.shuffle(NAMES).slice(0, count);
  const positions = Array.from({ length: count }, (_, index) => index + 1);
  const order = rng.shuffle(items);
  const data = buildUniqueAssignment(rng, { kind: 'floors', items, positions }, order);
  const firstItem = rng.pick(items);
  const first = data.order.indexOf(firstItem) + 1;
  const secondIndex = rng.int(0, count - 1);
  const second = data.order[secondIndex];
  const residentWord = pluralize(count, ['житель', 'жителя', 'жителей']);
  const intro = `В доме ${count} ${pluralize(count, ['этаж', 'этажа', 'этажей'])}. ${count} ${residentWord} живут на разных этажах, по одному на каждом этаже.`;
  const conditions = data.constraints.map((constraint) => (
    `<li>${escapeHtml(describeConstraint(data, constraint))}</li>`
  )).join('');
  const promptHtml = `<p><b>Этажи в доме</b></p><p>${escapeHtml(intro)}</p><ul>${conditions}</ul><p><b>9.1.</b> На каком этаже живёт ${escapeHtml(firstItem)}? Ответ — номер этажа.</p><p><b>9.2.</b> Кто живёт ${floorPhrase(secondIndex)}?</p>`;
  const hints = [
    'Нарисуй столбик из этажей и сначала внеси жителей с известными или запрещёнными этажами.',
    'Пару жителей из условия «сразу выше» удобнее рассматривать как один блок.',
    'Помни, что на каждом этаже живёт ровно один житель.',
  ];
  const solutionSteps = buildDeductionSteps(data, `Ответы: 9.1 — этаж ${first}; 9.2 — ${second}.`);
  return makeTaskResult(
    'floors', data, promptHtml, { first, second },
    [
      { name: 'first', label: '9.1. Номер этажа', type: 'number', options: positions },
      { name: 'second', label: '9.2. Житель', type: 'text', options: items },
    ],
    hints, solutionSteps,
  );
}

function makeExcursionsTask(rng) {
  const start = rng.int(0, 1);
  const positions = WEEKDAYS.slice(start, start + 4);
  const items = rng.shuffle(ROUTES).slice(0, 4);
  const order = rng.shuffle(items);
  // Добавляем реальное музейное правило: выходной день у одной из экскурсий
  const closedItem = order[rng.int(0, 3)];
  const closedPosOptions = [0, 1, 2, 3].filter((idx) => idx !== order.indexOf(closedItem));
  const closedPosIndex = rng.pick(closedPosOptions);
  const initialConstraints = [{
    type: 'notFixed',
    item: closedItem,
    positionIndex: closedPosIndex,
    key: `museum-closed:${closedItem}:${closedPosIndex}`,
  }];
  const data = buildUniqueAssignment(rng, {
    kind: 'excursions',
    items,
    positions,
    initialConstraints,
  }, order);
  const firstItem = rng.pick(items);
  const first = positions[data.order.indexOf(firstItem)];
  const secondIndex = rng.int(0, positions.length - 1);
  const second = data.order[secondIndex];
  const intro = `Музей предлагает четыре экскурсии. Дни расписания: ${formatList(positions)}. Каждый день проходит одна экскурсия, но у некоторых экскурсий есть выходные дни и правила порядка посещения.`;
  const conditions = data.constraints.map((constraint) => (
    `<li>${escapeHtml(describeConstraint(data, constraint))}</li>`
  )).join('');
  const promptHtml = `<p><b>Экскурсии по музею</b></p><p>${escapeHtml(intro)}</p><ul>${conditions}</ul><p><b>9.1.</b> В какой день проходит экскурсия «${escapeHtml(firstItem)}»?</p><p><b>9.2.</b> Какая экскурсия проходит ${dayWithPreposition(positions[secondIndex])}?</p>`;
  const hints = [
    'Сначала вычеркни из таблицы выходные дни экскурсий.',
    'Затем отметь пары экскурсий, которые идут строго одна за другой.',
    'Проверь, что все правила музея выполняются одновременно.',
  ];
  const solutionSteps = buildDeductionSteps(data, `Ответы: 9.1 — ${first}; 9.2 — ${second}.`);
  return makeTaskResult(
    'excursions', data, promptHtml, { first, second },
    [
      { name: 'first', label: '9.1. День', type: 'text', options: positions },
      { name: 'second', label: '9.2. Экскурсия', type: 'text', options: items },
    ],
    hints, solutionSteps,
  );
}

const META = {
  id: 'math_09',
  subject: 'math',
  taskNumber: 9,
  title: 'Анализ сложного текстового условия',
  vprYear: 2027,
  maxPoints: 2,
  checkType: 'auto',
  widgetType: 'multi_input',
  codifierTopic: '5.2 Логический анализ текстового условия',
  supportsDifficulty: true,
  subTypes: SUBTYPES,
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const subType = rng.pick(SUBTYPES);
    let result;
    if (subType === 'schedule') {
      result = makeScheduleTask(rng);
    } else if (subType === 'floors') {
      result = makeFloorsTask(rng, level);
    } else {
      result = makeExcursionsTask(rng);
    }
    return attachTaskPassport({
      id: 'math_09',
      seed,
      difficulty: level,
      subType: result.subType,
      promptHtml: result.promptHtml,
      visualSvg: null,
      inputSchema: result.inputSchema,
      correctAnswer: result.correctAnswer,
      hints: result.hints,
      solutionSteps: result.solutionSteps,
      data: result.data,
      solutionCount: result.data.solutionCount,
    }, META);
  },

  countSolutions(task) {
    return solveAssignment(task?.data).length;
  },

  getSolutionCount(task) {
    return solveAssignment(task?.data).length;
  },

  evaluate(userAnswer, task) {
    if (!task || !task.correctAnswer) {
      return evaluation(0);
    }
    const [first, second] = readPair(userAnswer);
    const correctCount = Number(answersMatch(first, task.correctAnswer.first))
      + Number(answersMatch(second, task.correctAnswer.second));
    return evaluation(correctCount);
  },
};

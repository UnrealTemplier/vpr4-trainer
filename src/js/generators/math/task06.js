import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const THEMES = [
  {
    title: 'Медали команд',
    rowLabel: 'Команда',
    rows: ['Старт', 'Вымпел', 'Орбита', 'Заря', 'Маяк'],
    columns: ['Золото', 'Серебро', 'Бронза'],
    unit: ['медаль', 'медали', 'медалей'],
    cellUnit: 'медалей',
  },
  {
    title: 'Продажа билетов',
    rowLabel: 'День',
    rows: ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница'],
    columns: ['Взрослые', 'Дети', 'Льготные', 'Студенты'],
    unit: ['билет', 'билета', 'билетов'],
    cellUnit: 'билетов',
   },
  {
    title: 'Посещаемость кружков',
    rowLabel: 'Кружок',
    rows: ['Рисование', 'Шахматы', 'Плавание', 'Театр', 'Робототехника'],
    columns: ['Понедельник', 'Вторник', 'Среда', 'Четверг'],
    unit: ['участник', 'участника', 'участников'],
    cellUnit: 'участников',
  },
  {
    title: 'Результаты прыжков',
    rowLabel: 'Спортсмен',
    rows: ['Аня', 'Борис', 'Вера', 'Гоша', 'Даша'],
    columns: ['Попытка 1', 'Попытка 2', 'Попытка 3', 'Попытка 4'],
    unit: ['см', 'см', 'см'],
    cellUnit: 'сантиметров',
  },
  {
    title: 'Урожай с грядок',
    rowLabel: 'Грядка',
    rows: ['Грядка 1', 'Грядка 2', 'Грядка 3', 'Грядка 4', 'Грядка 5'],
    columns: ['Огурцы', 'Помидоры', 'Морковь', 'Свёкла'],
    unit: ['килограмм', 'килограмма', 'килограммов'],
    cellUnit: 'килограммов',
  },
];

const VALUE_CANDIDATES = Array.from({ length: 37 }, (_, index) => 20 + index * 5);
const CHART_SCALE_STEPS = [10, 20, 50];
const SCALE_STEPS = [5, 10, 20, 50, 100];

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
        : 'Ответы неверные. Проверь данные и посмотри разбор.',
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function quoted(value) {
  return `«${escapeHtml(value)}»`;
}

function unitText(value, data) {
  return `${value} ${pluralize(value, data.unit)}`;
}

function rowSum(row) {
  return row.values.reduce((sum, value) => sum + value, 0);
}

function makeMatrix(rng, rowCount, columnCount) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const values = rng.shuffle(VALUE_CANDIDATES).slice(0, rowCount * columnCount);
    const matrix = Array.from({ length: rowCount }, (_, row) => (
      values.slice(row * columnCount, (row + 1) * columnCount)
    ));
    const sums = matrix.map((row) => row.reduce((sum, value) => sum + value, 0));
    if (new Set(sums).size === rowCount) {
      return matrix;
    }
  }
  return Array.from({ length: rowCount }, (_, row) => (
    Array.from({ length: columnCount }, (_, column) => (
      20 + row * columnCount * 5 + column * 5
    ))
  ));
}

function makeData(rng, difficulty) {
  const theme = rng.pick(THEMES);
  const mode = rng.chance(0.5) ? 'table' : 'chart';
  const rowCount = difficulty === 1 ? rng.int(3, 4) : rng.int(3, 5);
  const columnCount = rng.int(3, Math.min(4, theme.columns.length));
  const rowNames = rng.shuffle(theme.rows).slice(0, rowCount);
  const columnNames = rng.shuffle(theme.columns).slice(0, columnCount);
  let matrix;
  let columns = columnNames;
  let chartStep = null;
  if (mode === 'chart') {
    chartStep = rng.pick(CHART_SCALE_STEPS);
    const halfStep = chartStep / 2;
    const candidates = Array.from({ length: 14 }, (_, index) => (index + 2) * halfStep);
    const pickedValues = rng.shuffle(candidates).slice(0, rowCount);
    matrix = pickedValues.map((value) => [value]);
    const selectedColumn = rng.int(0, columnCount - 1);
    columns = [columnNames[selectedColumn]];
  } else {
    matrix = makeMatrix(rng, rowCount, columnCount);
  }
  return {
    title: theme.title,
    rowLabel: theme.rowLabel,
    cellUnit: theme.cellUnit,
    unit: theme.unit,
    mode,
    chartStep,
    rows: rowNames.map((name, index) => ({ name, values: matrix[index] })),
    columns,
  };
}

function valueAt(data, cell) {
  return data.rows[cell.row]?.values[cell.column];
}

function randomDifferentIndex(rng, length, excluded) {
  let index = rng.int(0, length - 1);
  while (index === excluded) {
    index = rng.int(0, length - 1);
  }
  return index;
}

function makeDifferenceSpec(rng, data) {
  const useRows = data.columns.length === 1 || rng.chance(0.5);
  let first;
  let second;
  if (useRows) {
    const column = data.columns.length === 1 ? 0 : rng.int(0, data.columns.length - 1);
    const firstRow = rng.int(0, data.rows.length - 1);
    const secondRow = randomDifferentIndex(rng, data.rows.length, firstRow);
    first = { row: firstRow, column };
    second = { row: secondRow, column };
  } else {
    const row = rng.int(0, data.rows.length - 1);
    const firstColumn = rng.int(0, data.columns.length - 1);
    const secondColumn = randomDifferentIndex(rng, data.columns.length, firstColumn);
    first = { row, column: firstColumn };
    second = { row, column: secondColumn };
  }
  if (valueAt(data, first) < valueAt(data, second)) {
    [first, second] = [second, first];
  }
  return { kind: 'difference', first, second };
}

function makeQuestionSpecs(rng, data) {
  const firstKind = rng.pick(['cell', 'max', 'min']);
  let first;
  if (firstKind === 'cell') {
    first = {
      kind: 'cell',
      row: rng.int(0, data.rows.length - 1),
      column: rng.int(0, data.columns.length - 1),
    };
  } else {
    first = { kind: firstKind, column: rng.int(0, data.columns.length - 1) };
  }
  const secondKind = rng.pick(['difference', 'sum', 'second']);
  let second;
  if (secondKind === 'difference') {
    second = makeDifferenceSpec(rng, data);
  } else if (secondKind === 'sum') {
    const cells = [];
    for (let row = 0; row < data.rows.length; row += 1) {
      for (let column = 0; column < data.columns.length; column += 1) {
        cells.push({ row, column });
      }
    }
    second = { kind: 'sum', cells: rng.shuffle(cells).slice(0, rng.int(2, 3)) };
  } else {
    second = { kind: 'second', by: 'rowSum' };
  }
  return [first, second];
}

function solveQuestion(data, spec) {
  if (spec.kind === 'cell') {
    const value = valueAt(data, spec);
    return Number.isInteger(value)
      ? { count: 1, answer: value }
      : { count: 0, answer: null };
  }
  if (spec.kind === 'max' || spec.kind === 'min') {
    const values = data.rows.map((row) => row.values[spec.column]);
    if (values.some((value) => !Number.isInteger(value))) {
      return { count: 0, answer: null };
    }
    const target = spec.kind === 'max' ? Math.max(...values) : Math.min(...values);
    const candidates = data.rows.filter((row) => row.values[spec.column] === target);
    return {
      count: candidates.length,
      answer: candidates.length === 1 ? candidates[0].name : null,
    };
  }
  if (spec.kind === 'difference') {
    const first = valueAt(data, spec.first);
    const second = valueAt(data, spec.second);
    return Number.isInteger(first) && Number.isInteger(second)
      ? { count: 1, answer: Math.abs(first - second) }
      : { count: 0, answer: null };
  }
  if (spec.kind === 'sum') {
    const values = spec.cells.map((cell) => valueAt(data, cell));
    return values.every((value) => Number.isInteger(value))
      ? { count: 1, answer: values.reduce((sum, value) => sum + value, 0) }
      : { count: 0, answer: null };
  }
  if (spec.kind === 'second') {
    const sums = data.rows.map(rowSum);
    const distinctSums = [...new Set(sums)].sort((first, second) => second - first);
    if (distinctSums.length < 2) {
      return { count: 0, answer: null };
    }
    const secondValue = distinctSums[1];
    const candidates = data.rows.filter((row) => rowSum(row) === secondValue);
    return {
      count: candidates.length,
      answer: candidates.length === 1 ? candidates[0].name : null,
    };
  }
  return { count: 0, answer: null };
}

function countSolutionsForSpecs(data, specs) {
  if (!data || !Array.isArray(specs) || specs.length !== 2) {
    return 0;
  }
  return specs.reduce((total, spec) => total * solveQuestion(data, spec).count, 1);
}

function cellPairName(data, cell) {
  return `${quoted(data.rows[cell.row]?.name)} — ${quoted(data.columns[cell.column])}`;
}

function cellDescription(data, cell) {
  if (data.mode === 'chart') {
    return `в категории ${quoted(data.rows[cell.row]?.name)}`;
  }
  return `в ячейке ${cellPairName(data, cell)}`;
}

function questionText(data, spec) {
  if (spec.kind === 'cell') {
    if (data.mode === 'chart') {
      return `Сколько ${data.cellUnit} в категории ${quoted(data.rows[spec.row].name)}?`;
    }
    return `Сколько ${data.cellUnit} в строке ${quoted(data.rows[spec.row].name)} и столбце ${quoted(data.columns[spec.column])}?`;
  }
  if (spec.kind === 'max' || spec.kind === 'min') {
    if (data.mode === 'chart') {
      return `Какая категория имеет ${spec.kind === 'max' ? 'самый высокий' : 'самый низкий'} столбец?`;
    }
    return `Какая строка имеет ${spec.kind === 'max' ? 'максимальное' : 'минимальное'} значение в столбце ${quoted(data.columns[spec.column])}?`;
  }
  if (spec.kind === 'difference') {
    return `На сколько ${data.cellUnit} больше значение ${cellDescription(data, spec.first)} по сравнению со значением ${cellDescription(data, spec.second)}?`;
  }
  if (spec.kind === 'sum') {
    if (data.mode === 'chart') {
      const categories = spec.cells.map((cell) => quoted(data.rows[cell.row].name)).join(', ');
      return `Какова сумма высот столбцов категорий ${categories}?`;
    }
    const cells = spec.cells.map((cell) => cellPairName(data, cell)).join(', ');
    return `Какова сумма значений в ячейках ${cells}?`;
  }
  if (spec.kind === 'second') {
    return data.mode === 'chart'
      ? 'Какая категория заняла второе место по высоте столбца?'
      : 'Какая строка заняла второе место по сумме всех значений?';
  }
  return 'Прочитай данные и ответь на вопрос.';
}

function answerText(answer, data) {
  return typeof answer === 'number' ? unitText(answer, data) : quoted(answer);
}

function makeTableHtml(data) {
  const header = `<tr><th>${escapeHtml(data.rowLabel)}</th>${data.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr>`;
  const body = data.rows.map((row) => (
    `<tr><th>${escapeHtml(row.name)}</th>${row.values.map((value) => `<td>${value}</td>`).join('')}</tr>`
  )).join('');
  return `<table border="1" cellpadding="6" cellspacing="0"><thead>${header}</thead><tbody>${body}</tbody></table>`;
}

function chooseScale(maxValue) {
  for (const step of SCALE_STEPS) {
    const intervals = Math.ceil(maxValue / step);
    if (intervals >= 4 && intervals <= 8) {
      return { step, intervals, axisMax: step * intervals };
    }
  }
  const step = Math.max(5, Math.ceil(maxValue / 40) * 5);
  const intervals = Math.ceil(maxValue / step);
  return { step, intervals, axisMax: step * intervals };
}

function coordinate(value) {
  return Number(value.toFixed(2));
}

function chooseChartScale(data, maxValue) {
  const step = data.chartStep ?? chooseScale(maxValue).step;
  const intervals = Math.max(4, Math.ceil(maxValue / step));
  return { step, intervals, axisMax: step * intervals };
}

function makeChartSvg(data) {
  const values = data.rows.map((row) => row.values[0]);
  const maximum = Math.max(...values);
  const scale = chooseChartScale(data, maximum);
  const left = 80;
  const right = 740;
  const top = 70;
  const bottom = 370;
  const plotHeight = bottom - top;
  const slot = (right - left) / data.rows.length;
  const barWidth = Math.floor(Math.min(70, slot * 0.55));
  const yForValue = (value) => coordinate(bottom - (value / scale.axisMax) * plotHeight);
  const grid = [];
  for (let index = 0; index < scale.intervals; index += 1) {
    const halfValue = index * scale.step + scale.step / 2;
    const halfY = yForValue(halfValue);
    grid.push(`<line x1="60" y1="${halfY}" x2="740" y2="${halfY}" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4 4"/>`);
  }
  for (let index = 0; index <= scale.intervals; index += 1) {
    const value = index * scale.step;
    const y = yForValue(value);
    grid.push(`<line x1="60" y1="${y}" x2="740" y2="${y}" stroke="#94a3b8" stroke-width="1.2"/>`);
    grid.push(`<text x="50" y="${coordinate(y + 5)}" text-anchor="end" font-size="14" font-weight="bold" fill="#334155">${value}</text>`);
  }
  const bars = data.rows.map((row, index) => {
    const value = row.values[0];
    const x = coordinate(left + index * slot + (slot - barWidth) / 2);
    const y = yForValue(value);
    const height = coordinate(bottom - y);
    const center = coordinate(x + barWidth / 2);
    return `<rect x="${x}" y="${y}" width="${barWidth}" height="${height}" fill="#60a5fa" stroke="#1d4ed8" stroke-width="2"/><text x="${center}" y="405" text-anchor="middle" font-size="14" fill="#1e293b">${escapeHtml(row.name)}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480" role="img" aria-label="${escapeHtml(data.title)}"><rect width="800" height="480" fill="#ffffff"/><text x="400" y="35" text-anchor="middle" font-size="24" font-weight="bold" fill="#1e293b">${escapeHtml(data.title)}</text>${grid.join('')}<line x1="60" y1="${top}" x2="60" y2="${bottom}" stroke="#334155" stroke-width="2"/><line x1="60" y1="${bottom}" x2="740" y2="${bottom}" stroke="#334155" stroke-width="2"/>${bars}<text x="400" y="450" text-anchor="middle" font-size="16" fill="#334155">Цена деления: ${scale.step} ${pluralize(scale.step, data.unit)} (пунктир — половина деления)</text></svg>`;
}

function makePrompt(data, specs) {
  const questions = specs.map((spec, index) => (
    `<p><b>6.${index + 1}.</b> ${questionText(data, spec)}</p>`
  )).join('');
  if (data.mode === 'table') {
    return `<p><b>${escapeHtml(data.title)}</b></p>${makeTableHtml(data)}${questions}`;
  }
  const categories = data.rows.map((row) => quoted(row.name)).join(', ');
  return `<p><b>${escapeHtml(data.title)}</b></p><p>Используй столбчатую диаграмму и шкалу слева. Категории: ${categories}.</p>${questions}`;
}

function makeHints(data, specs) {
  const first = specs[0];
  const second = specs[1];
  const firstHint = first.kind === 'cell'
    ? 'Для 6.1 найди нужную строку и столбец на таблице или диаграмме.'
    : 'Для 6.1 сравни все значения в указанном столбце или все высоты столбцов.';
  let secondHint;
  if (second.kind === 'difference') {
    secondHint = 'Для 6.2 найди два значения и вычти меньшее из большего.';
  } else if (second.kind === 'sum') {
    secondHint = 'Для 6.2 сложи значения всех указанных ячеек или столбцов.';
  } else {
    secondHint = data.mode === 'chart'
      ? 'Для 6.2 упорядочи высоты столбцов по убыванию и найди второе место.'
      : 'Для 6.2 сначала найди сумму значений в каждой строке, затем упорядочи суммы.';
  }
  return [
    firstHint,
    secondHint,
    data.mode === 'chart'
      ? 'Проверь ответ по подписям категорий и цене деления на диаграмме.'
      : 'Проверь ответ по подписям строк и столбцов таблицы.',
  ];
}

function solutionForQuestion(data, spec, answer) {
  if (spec.kind === 'cell') {
    return `Значение ${cellDescription(data, spec)} равно ${answerText(answer, data)}.`;
  }
  if (spec.kind === 'max' || spec.kind === 'min') {
    const values = data.rows.map((row) => row.values[spec.column]);
    const target = spec.kind === 'max' ? Math.max(...values) : Math.min(...values);
    return `${spec.kind === 'max' ? 'Наибольшее' : 'Наименьшее'} значение равно ${unitText(target, data)}; правильный ответ — ${quoted(answer)}.`;
  }
  if (spec.kind === 'difference') {
    const first = valueAt(data, spec.first);
    const second = valueAt(data, spec.second);
    return `${first} − ${second} = ${answer} ${pluralize(answer, data.unit)}.`;
  }
  if (spec.kind === 'sum') {
    const values = spec.cells.map((cell) => valueAt(data, cell));
    return `${values.join(' + ')} = ${answer} ${pluralize(answer, data.unit)}.`;
  }
  const sums = data.rows.map((row) => rowSum(row));
  const label = data.mode === 'chart' ? 'Высоты столбцов' : 'Суммы строк';
  return `${label}: ${sums.join(', ')}. Второе место — ${quoted(answer)}.`;
}

function makeSolution(data, specs, answers) {
  return [
    `6.1) ${solutionForQuestion(data, specs[0], answers[0])}`,
    `6.2) ${solutionForQuestion(data, specs[1], answers[1])}`,
    `Ответы: 6.1 — ${answerText(answers[0], data)}; 6.2 — ${answerText(answers[1], data)}.`,
  ];
}

function buildTask(rng, difficulty) {
  const data = makeData(rng, difficulty);
  const specs = makeQuestionSpecs(rng, data);
  const solved = specs.map((spec) => solveQuestion(data, spec));
  if (solved.some((result) => result.count !== 1)) {
    return null;
  }
  const solutionCount = countSolutionsForSpecs(data, specs);
  if (solutionCount !== 1) {
    return null;
  }
  return {
    data,
    specs,
    answers: solved.map((result) => result.answer),
    solutionCount,
  };
}

function normalizeText(value) {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().toLocaleLowerCase('ru-RU')
    .replace(/^[«"']+|[»"']+$/g, '')
    .replace(/\s+/g, ' ');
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
      userAnswer.first ?? userAnswer.answer1 ?? userAnswer.firstAnswer ?? userAnswer['6.1'],
      userAnswer.second ?? userAnswer.answer2 ?? userAnswer.secondAnswer ?? userAnswer['6.2'],
    ];
  }
  return [userAnswer, undefined];
}

const META = {
  id: 'math_06',
  subject: 'math',
  taskNumber: 6,
  title: 'Таблицы и столбчатые диаграммы',
  vprYear: 2027,
  maxPoints: 2,
  checkType: 'auto',
  widgetType: 'multi_input',
  codifierTopic: '5.1 Работа с таблицами и столбчатыми диаграммами',
  supportsDifficulty: true,
  subTypes: ['table', 'chart'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    let built = null;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      built = buildTask(rng, level);
      if (built) {
        break;
      }
    }
    if (!built) {
      throw new Error('Не удалось построить однозначные данные для задания №6.');
    }
    const { data, specs, answers, solutionCount } = built;
    const rowNames = data.rows.map((row) => row.name);
    const makeField = (name, label, answer) => (
      typeof answer === 'number'
        ? { name, label, type: 'number' }
        : { name, label, type: 'text', options: rowNames }
    );
    return attachTaskPassport({
      id: 'math_06',
      seed,
      difficulty: level,
      subType: data.mode,
      mode: data.mode,
      promptHtml: makePrompt(data, specs),
      visualSvg: data.mode === 'chart' ? makeChartSvg(data) : null,
      inputSchema: {
        widgetType: 'multi_input',
        fields: [
          makeField('first', 'Ответ на 6.1', answers[0]),
          makeField('second', 'Ответ на 6.2', answers[1]),
        ],
      },
      correctAnswer: { first: answers[0], second: answers[1] },
      hints: makeHints(data, specs),
      solutionSteps: makeSolution(data, specs, answers),
      data,
      questionSpecs: specs,
      solutionCount,
    }, META);
  },

  countSolutions(task) {
    return countSolutionsForSpecs(task?.data, task?.questionSpecs);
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

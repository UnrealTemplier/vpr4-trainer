import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const ASYMMETRIC_LETTERS = new Set(['Б', 'В', 'Г', 'Е', 'З', 'И', 'К', 'Л', 'Н', 'П', 'Р', 'С', 'У', 'Ц', 'Ч', 'Ы', 'Э', 'Ю', 'Я']);
const WORDS = ['ШКОЛА', 'ВЕСНА', 'МОРЕ', 'ПАРК', 'ВОЛГА', 'КНИГА', 'ЛИСТ', 'РУЧКА', 'СЛОВО', 'ЮЛКА', 'ЦИРК', 'ПОЭТ'];
const MIRROR_COLORS = [
  { name: 'голубой', fill: '#e0f2fe' },
  { name: 'розовый', fill: '#fce7f3' },
  { name: 'зелёный', fill: '#dcfce7' },
  { name: 'жёлтый', fill: '#fef9c3' },
  { name: 'сиреневый', fill: '#f3e8ff' },
  { name: 'персиковый', fill: '#ffedd5' },
];
const CUBE_COLORS = [
  { name: 'синий', top: '#93c5fd', left: '#60a5fa', right: '#3b82f6' },
  { name: 'красный', top: '#fca5a5', left: '#f87171', right: '#ef4444' },
  { name: 'зелёный', top: '#86efac', left: '#4ade80', right: '#22c55e' },
  { name: 'жёлтый', top: '#fde68a', left: '#facc15', right: '#eab308' },
  { name: 'оранжевый', top: '#fdba74', left: '#fb923c', right: '#f97316' },
  { name: 'фиолетовый', top: '#d8b4fe', left: '#c084fc', right: '#a855f7' },
  { name: 'голубой', top: '#a5f3fc', left: '#67e8f9', right: '#06b6d4' },
  { name: 'розовый', top: '#f9a8d4', left: '#f472b6', right: '#ec4899' },
  { name: 'бирюзовый', top: '#99f6e4', left: '#5eead4', right: '#14b8a6' },
  { name: 'лиловый', top: '#e9d5ff', left: '#d8b4fe', right: '#c084fc' },
  { name: 'коричневый', top: '#d6b28a', left: '#b98b5e', right: '#92643d' },
  { name: 'серый', top: '#cbd5e1', left: '#94a3b8', right: '#64748b' },
  { name: 'изумрудный', top: '#6ee7b7', left: '#34d399', right: '#10b981' },
  { name: 'лазурный', top: '#bae6fd', left: '#7dd3fc', right: '#38bdf8' },
  { name: 'малахитовый', top: '#a7f3d0', left: '#6ee7b7', right: '#34d399' },
  { name: 'персиковый', top: '#fed7aa', left: '#fdba74', right: '#fb923c' },
];

const DIRECTIONS = [
  { key: 'north', dx: 0, dy: -1, text: 'на север' },
  { key: 'east', dx: 1, dy: 0, text: 'на восток' },
  { key: 'south', dx: 0, dy: 1, text: 'на юг' },
  { key: 'west', dx: -1, dy: 0, text: 'на запад' },
];
const DIRECTION_ORDER = ['north', 'east', 'south', 'west'];
const GRID_COLUMNS = 5;
const GRID_ROWS = 4;

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function evaluation(correct) {
  return {
    points: correct ? 2 : 0,
    isFullCorrect: correct,
    feedback: correct
      ? 'Ответ верный.'
      : 'Ответ неверный. Проверь иллюстрацию и посмотри разбор.',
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

function readAnswer(userAnswer) {
  if (userAnswer && typeof userAnswer === 'object' && !Array.isArray(userAnswer)) {
    return userAnswer.choice ?? userAnswer.object ?? userAnswer.answer ?? userAnswer.value;
  }
  return userAnswer;
}

function horizontalMirror(centerX) {
  return `translate(${centerX * 2}, 0) scale(-1, 1)`;
}

function verticalMirror(centerY) {
  return `translate(0, ${centerY * 2}) scale(1, -1)`;
}

function hasTwoAsymmetricLetters(word) {
  return [...word].filter((letter) => ASYMMETRIC_LETTERS.has(letter)).length >= 2;
}

function mirrorOptionText(type, word, centerX, centerY) {
  if (type === 'mirror') {
    return { text: word, transform: horizontalMirror(centerX) };
  }
  if (type === 'vertical') {
    return { text: word, transform: verticalMirror(centerY) };
  }
  if (type === 'reversed') {
    return { text: [...word].reverse().join(''), transform: horizontalMirror(centerX) };
  }
  return { text: word, transform: null };
}

function makeMirrorSvg(word, optionTypes, colors) {
  const centers = [
    { x: 220, y: 330 },
    { x: 580, y: 330 },
    { x: 220, y: 500 },
    { x: 580, y: 500 },
  ];
  const options = optionTypes.map((type, index) => {
    const center = centers[index];
    const textY = center.y + 11;
    const option = mirrorOptionText(type, word, center.x, center.y);
    const transform = option.transform ? ` transform="${option.transform}"` : '';
    return `<g><rect x="${center.x - 150}" y="${center.y - 60}" width="300" height="120" rx="12" fill="${colors[index].fill}" stroke="#94a3b8" stroke-width="2"/><text x="${center.x - 130}" y="${center.y - 35}" font-size="16" fill="#475569">Вариант ${index + 1}</text><text x="${center.x}" y="${textY}" text-anchor="middle" font-size="30" font-weight="bold" fill="#1e293b"${transform}>${option.text}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img" aria-label="Зеркальное отражение надписи"><rect width="800" height="600" fill="#ffffff"/><rect x="100" y="40" width="600" height="150" rx="12" fill="#e0f2fe" stroke="#64748b" stroke-width="3"/><text x="400" y="135" text-anchor="middle" font-size="54" font-weight="bold" fill="#1e293b">${word}</text><text x="400" y="215" text-anchor="middle" font-size="18" fill="#475569">Надпись на стекле</text><text x="400" y="250" text-anchor="middle" font-size="20" font-weight="bold" fill="#1e293b">Выбери зеркальное отражение</text>${options}</svg>`;
}

function makeMirrorTask(rng) {
  const suitableWords = WORDS.filter(hasTwoAsymmetricLetters);
  const word = rng.pick(suitableWords);
  const optionTypes = rng.shuffle(['mirror', 'original', 'vertical', 'reversed']);
  const colors = rng.shuffle(MIRROR_COLORS).slice(0, 4);
  const correctAnswer = optionTypes.indexOf('mirror') + 1;
  return {
    subType: 'mirror',
    questionType: 'mirror',
    promptHtml: `На стекле написано слово «${word}». Какой вариант показывает его зеркальное отражение? Выбери номер верного варианта.`,
    visualSvg: makeMirrorSvg(word, optionTypes, colors),
    correctAnswer,
    intermediateResults: [word.length],
    hints: [
      'Представь, что смотришь на надпись с обратной стороны стекла.',
      'Буквы должны отразиться слева направо, а не вверх ногами.',
      'Сравни порядок букв и направление каждой асимметричной буквы.',
    ],
    solutionSteps: [
      '1) При зеркальном отражении слово читается справа налево, а каждая буква отражается по горизонтали.',
      `2) Правильный вариант — ${correctAnswer}.`,
      `3) Ответ: ${correctAnswer}.`,
    ],
    word,
    optionTypes,
  };
}

function cellKey(cell) {
  return `${cell.x}:${cell.y}`;
}

function directionBetween(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return DIRECTIONS.find((direction) => direction.dx === dx && direction.dy === dy) ?? null;
}

function makeRoute(rng) {
  const starts = [
    { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 },
    { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 },
  ];
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const start = rng.pick(starts);
    const length = rng.int(3, 5);
    const path = [start];
    const visited = new Set([cellKey(start)]);
    const search = () => {
      if (path.length === length + 1) {
        return true;
      }
      const options = rng.shuffle(DIRECTIONS).filter((direction) => {
        const next = {
          x: path[path.length - 1].x + direction.dx,
          y: path[path.length - 1].y + direction.dy,
        };
        return next.x >= 0 && next.x < GRID_COLUMNS
          && next.y >= 0 && next.y < GRID_ROWS && !visited.has(cellKey(next));
      });
      for (const direction of options) {
        const previous = path[path.length - 1];
        const next = { x: previous.x + direction.dx, y: previous.y + direction.dy };
        path.push(next);
        visited.add(cellKey(next));
        if (search()) {
          return true;
        }
        path.pop();
        visited.delete(cellKey(next));
      }
      return false;
    };
    if (search()) {
      return { start, path };
    }
  }
  const start = { x: 2, y: 1 };
  const fallbackDirections = ['east', 'east', 'south', 'west', 'west'];
  const path = [start];
  for (const key of fallbackDirections) {
    const direction = DIRECTIONS.find((item) => item.key === key);
    const previous = path[path.length - 1];
    path.push({ x: previous.x + direction.dx, y: previous.y + direction.dy });
  }
  return { start, path };
}

function routeInstructions(directions) {
  return directions.map((direction, index) => {
    if (index === 0) {
      return `Иди ${direction.text}.`;
    }
    const previous = directions[index - 1];
    if (direction.key === previous.key) {
      return `Продолжай идти ${direction.text}.`;
    }
    const previousIndex = DIRECTION_ORDER.indexOf(previous.key);
    const currentIndex = DIRECTION_ORDER.indexOf(direction.key);
    const difference = (currentIndex - previousIndex + 4) % 4;
    if (difference === 1) {
      return `Поверни направо и иди ${direction.text}.`;
    }
    if (difference === 3) {
      return `Поверни налево и иди ${direction.text}.`;
    }
    return `Развернись и иди ${direction.text}.`;
  });
}

function makeRouteData(rng) {
  const { start, path } = makeRoute(rng);
  const end = path[path.length - 1];
  const names = rng.shuffle(['аптека', 'парк', 'библиотека', 'музей']);
  const occupied = new Set(path.map((cell) => cellKey(cell)));
  const available = [];
  for (let x = 0; x < GRID_COLUMNS; x += 1) {
    for (let y = 0; y < GRID_ROWS; y += 1) {
      const cell = { x, y };
      if (!occupied.has(cellKey(cell))) {
        available.push(cell);
      }
    }
  }
  const otherCells = rng.shuffle(available).slice(0, 2);
  const placements = [
    { name: 'школа', cell: start },
    { name: names[0], cell: end },
    { name: names[1], cell: otherCells[0] },
    { name: names[2], cell: otherCells[1] },
  ];
  const directions = path.slice(1).map((cell, index) => directionBetween(path[index], cell));
  return {
    start,
    path,
    placements,
    targetName: names[0],
    directions,
    instructions: routeInstructions(directions),
  };
}

function routeCenter(cell) {
  return {
    x: 100 + cell.x * 90 + 45,
    y: 110 + cell.y * 90 + 45,
  };
}

function makeRouteSvg(data, options = {}) {
  const showRoute = Boolean(options.showRoute);
  const grid = [];
  for (let index = 0; index <= GRID_COLUMNS; index += 1) {
    const x = 100 + index * 90;
    grid.push(`<line x1="${x}" y1="110" x2="${x}" y2="470" stroke="#cbd5e1" stroke-width="2"/>`);
  }
  for (let index = 0; index <= GRID_ROWS; index += 1) {
    const y = 110 + index * 90;
    grid.push(`<line x1="100" y1="${y}" x2="550" y2="${y}" stroke="#cbd5e1" stroke-width="2"/>`);
  }
  const routePoints = data.path.map((cell) => {
    const center = routeCenter(cell);
    return `${center.x},${center.y}`;
  }).join(' ');
  const routeLayer = showRoute
    ? `<polyline points="${routePoints}" fill="none" stroke="#dc2626" stroke-width="5" stroke-dasharray="10 8" stroke-linejoin="round"/>`
    : '';
  const buildings = data.placements.map((placement) => {
    const center = routeCenter(placement.cell);
    if (placement.name === 'школа') {
      return `<rect x="${center.x - 36}" y="${center.y - 28}" width="72" height="56" rx="6" fill="#dbeafe" stroke="#1d4ed8" stroke-width="2.5"/><text x="${center.x}" y="${center.y}" text-anchor="middle" font-size="12" font-weight="bold" fill="#1e293b">${placement.name}</text><text x="${center.x}" y="${center.y + 18}" text-anchor="middle" font-size="11" fill="#1d4ed8">старт</text>`;
    }
    return `<rect x="${center.x - 36}" y="${center.y - 28}" width="72" height="56" rx="6" fill="#fef3c7" stroke="#92400e" stroke-width="2"/><text x="${center.x}" y="${center.y + 5}" text-anchor="middle" font-size="12" fill="#1e293b">${placement.name}</text>`;
  }).join('');
  const label = showRoute ? 'План квартала с маршрутом' : 'План квартала';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 560" role="img" aria-label="${label}"><rect width="720" height="560" fill="#ffffff"/><text x="360" y="40" text-anchor="middle" font-size="24" font-weight="bold" fill="#1e293b">План квартала</text><rect x="80" y="90" width="490" height="400" rx="8" fill="#f8fafc" stroke="#94a3b8" stroke-width="2"/>${grid.join('')}${routeLayer}${buildings}<polygon points="640,50 625,90 640,80 655,90" fill="#334155"/><line x1="640" y1="80" x2="640" y2="120" stroke="#334155" stroke-width="3"/><text x="640" y="145" text-anchor="middle" font-size="16" fill="#334155">Север</text></svg>`;
}

function makeRouteTask(rng) {
  const data = makeRouteData(rng);
  return {
    subType: 'route',
    questionType: 'route',
    promptHtml: `Маршрут начинается у школы. ${data.instructions.join(' ')} Какой объект ты найдёшь в конце маршрута? Выбери его название.`,
    visualSvg: makeRouteSvg(data),
    solutionSvg: makeRouteSvg(data, { showRoute: true }),
    correctAnswer: data.targetName,
    intermediateResults: [data.path.length - 1],
    hints: [
      'Начни от школы и повторяй команды по порядку.',
      'На каждом повороте определи сторону света.',
      'Последняя команда маршрута приведёт к нужному объекту.',
    ],
    solutionSteps: [
      `1) ${data.instructions.join(' ')}`,
      `2) Маршрут заканчивается у объекта «${data.targetName}».`,
      `3) Ответ: ${data.targetName}.`,
    ],
    route: data.path,
    placements: data.placements,
  };
}

function cubeWord(value) {
  return pluralize(value, ['кубик', 'кубика', 'кубиков']);
}

function makeCubeData(rng, difficulty) {
  const mode = rng.pick(['count', 'missing']);
  const columns = difficulty === 1 ? 2 : 3;
  const rows = difficulty === 1 ? 2 : rng.int(2, 3);
  const maxHeight = difficulty === 1 ? 2 : rng.int(2, 3);
  const heights = Array.from({ length: rows }, () => Array(columns).fill(1));
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      if (row === 0 && column === 0) {
        heights[row][column] = maxHeight;
        continue;
      }
      const upperBound = Math.min(
        row > 0 ? heights[row - 1][column] : maxHeight,
        column > 0 ? heights[row][column - 1] : maxHeight,
      );
      heights[row][column] = rng.int(1, upperBound);
    }
  }
  let total = heights.flat().reduce((sum, height) => sum + height, 0);
  const full = columns * rows * maxHeight;
  if (mode === 'missing' && total === full) {
    heights[rows - 1][columns - 1] = Math.max(1, maxHeight - 1);
    total = heights.flat().reduce((sum, height) => sum + height, 0);
  }
  const missing = full - total;
  const color = rng.pick(CUBE_COLORS);
  return {
    mode,
    columns,
    rows,
    maxHeight,
    heights,
    total,
    full,
    missing,
    answer: mode === 'count' ? total : missing,
    color,
    rowTotals: heights.map((row) => row.reduce((sum, height) => sum + height, 0)),
  };
}

function cubePolygon(points, fill) {
  return `<polygon points="${points.map((point) => point.join(',')).join(' ')}" fill="${fill}" stroke="#334155" stroke-width="1.5" stroke-linejoin="round"/>`;
}

function makeCubeSvg(heights, color) {
  const cubes = [];
  for (let row = 0; row < heights.length; row += 1) {
    for (let column = 0; column < heights[row].length; column += 1) {
      for (let level = 0; level < heights[row][column]; level += 1) {
        cubes.push({ row, column, level });
      }
    }
  }
  cubes.sort((first, second) => (
    (first.column + first.row) - (second.column + second.row)
    || first.level - second.level
    || first.column - second.column
    || first.row - second.row
  ));
  const originX = 400;
  const originY = 190;
  const stepX = 60;
  const stepY = 30;
  const cubeHeight = 70;
  const faces = cubes.map((cube) => {
    const x = originX + (cube.column - cube.row) * stepX;
    const y = originY + (cube.column + cube.row) * stepY - cube.level * cubeHeight;
    const top = [[x, y - 30], [x + 60, y], [x, y + 30], [x - 60, y]];
    const left = [[x - 60, y], [x, y + 30], [x, y + 100], [x - 60, y + 70]];
    const right = [[x + 60, y], [x, y + 30], [x, y + 100], [x + 60, y + 70]];
    return cubePolygon(top, color.top) + cubePolygon(left, color.left) + cubePolygon(right, color.right);
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img" aria-label="Фигура из кубиков"><rect width="800" height="600" fill="#ffffff"/><ellipse cx="400" cy="440" rx="220" ry="50" fill="#e2e8f0"/>${faces}<text x="400" y="570" text-anchor="middle" font-size="22" fill="#334155">Фигура из кубиков</text></svg>`;
}

function makeCubeTask(rng, difficulty) {
  const data = makeCubeData(rng, difficulty);
  const layerWord = pluralize(data.maxHeight, ['слой', 'слоя', 'слоёв']);
  const base = `Кубики окрашены в ${data.color.name} цвет. Основание фигуры — прямоугольник ${data.columns} × ${data.rows} ${pluralize(data.rows, ['клетка', 'клетки', 'клеток'])}, максимальная высота — ${data.maxHeight} ${layerWord}.`;
  const promptHtml = data.mode === 'count'
    ? `${base} Сколько всего кубиков в фигуре?`
    : `${base} Сколько кубиков нужно добавить, чтобы достроить фигуру до параллелепипеда ${data.columns} × ${data.rows} × ${data.maxHeight}?`;
  const solutionSteps = data.mode === 'count'
    ? [
      `1) Кубики в рядах: ${data.rowTotals.join(' + ')}.`,
      `2) ${data.rowTotals.join(' + ')} = ${data.total} ${cubeWord(data.total)}.`,
      `3) Ответ: ${data.total} ${cubeWord(data.total)}.`,
    ]
    : [
      `1) В полном параллелепипеде будет ${data.full} ${cubeWord(data.full)}.`,
      `2) В фигуре уже есть ${data.total} ${cubeWord(data.total)}.`,
      `3) ${data.full} − ${data.total} = ${data.missing} ${cubeWord(data.missing)}.`,
      `4) Ответ: ${data.missing} ${cubeWord(data.missing)}.`,
    ];
  return {
    subType: 'cubes',
    questionType: data.mode,
    promptHtml,
    visualSvg: makeCubeSvg(data.heights, data.color),
    correctAnswer: data.answer,
    intermediateResults: data.mode === 'count' ? [data.total] : [data.total, data.full, data.missing],
    hints: [
      'Считай высоту каждого столбика от основания вверх.',
      'Сложи кубики по рядам, не пропуская нижние слои.',
      data.mode === 'count'
        ? 'Итоговый ответ — общее число кубиков в фигуре.'
        : 'Сначала найди число кубиков в полном параллелепипеде, затем вычти уже имеющиеся.',
    ],
    solutionSteps,
    heights: data.heights,
    dimensions: { columns: data.columns, rows: data.rows, height: data.maxHeight },
    cubeColor: data.color.name,
  };
}

const META = {
  id: 'math_10',
  subject: 'math',
  taskNumber: 10,
  title: 'Пространственное мышление, отражение и планы',
  vprYear: 2027,
  maxPoints: 2,
  checkType: 'auto',
  widgetType: 'choice_or_text',
  codifierTopic: '4.2 Пространственные представления, отражение и планы',
  supportsDifficulty: true,
  subTypes: ['mirror', 'route', 'cubes'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const subType = rng.pick(['mirror', 'route', 'cubes']);
    let data;
    if (subType === 'mirror') {
      data = makeMirrorTask(rng);
    } else if (subType === 'route') {
      data = makeRouteTask(rng);
    } else {
      data = makeCubeTask(rng, level);
    }
    const routeOptions = data.subType === 'route'
      ? data.placements
        .map((placement) => placement.name)
        .filter((name) => name !== 'школа')
        .sort((first, second) => first.localeCompare(second, 'ru-RU'))
        .map((name, index) => ({
          value: name,
          label: name[0].toUpperCase() + name.slice(1),
          badge: ['А', 'Б', 'В'][index] ?? String(index + 1),
        }))
      : null;
    const mirrorOptions = data.subType === 'mirror'
      ? [1, 2, 3, 4].map((num) => ({
        value: num,
        label: `Вариант ${num}`,
        badge: String(num),
      }))
      : null;
    return attachTaskPassport({
      id: 'math_10',
      seed,
      difficulty: level,
      ...data,
      inputSchema: data.subType === 'cubes'
        ? {
          widgetType: 'number_input',
          fields: [{ name: 'answer', label: 'Количество кубиков', type: 'number' }],
        }
        : {
          widgetType: 'choice_cards',
          fields: [{
            name: data.subType === 'route' ? 'object' : 'choice',
            label: data.subType === 'route' ? 'Выбери объект в конце маршрута' : 'Выбери номер варианта',
            type: data.subType === 'route' ? 'text' : 'number',
            widgetType: 'choice_cards',
            options: data.subType === 'route' ? routeOptions : mirrorOptions,
          }],
        },
    }, META);
  },

  evaluate(userAnswer, task) {
    const actual = readAnswer(userAnswer);
    const expected = task?.correctAnswer;
    return evaluation(answersMatch(actual, expected));
  },
};

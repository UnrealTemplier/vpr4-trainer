import { createRng } from '../../engine/rng.js';
import { attachTaskPassport } from '../../engine/task-passport.js';
import { normalizeIntegerInput, pluralize } from './validators.js';

const SHAPE_TYPES = ['rectangle', 'square', 'l_shape', 't_shape'];
const CUT_REQUIREMENTS = ['square_rectangle', 'equal_rectangles'];
const SEGMENT_KINDS = new Set(['segment', 'cut', 'line']);
const RECTANGLE_KINDS = new Set(['rectangle', 'rect', 'area', 'perimeter']);

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function integerValue(value) {
  const number = normalizeIntegerInput(value);
  return number !== null && Number.isSafeInteger(number) ? number : null;
}

function cellKey(x, y) {
  return `${x}:${y}`;
}

function nodeKey(x, y) {
  return `${x}:${y}`;
}

function horizontalEdgeKey(x, y) {
  return `h:${x}:${y}`;
}

function verticalEdgeKey(x, y) {
  return `v:${x}:${y}`;
}

function normalizedDifficulty(difficulty) {
  return [1, 2, 3].includes(difficulty) ? difficulty : 2;
}

function readGrid(taskOrGrid) {
  const source = taskOrGrid?.grid ?? taskOrGrid?.inputSchema?.grid
    ?? taskOrGrid?.inputSchema ?? taskOrGrid ?? {};
  const columns = integerValue(source.columns ?? source.cols ?? taskOrGrid?.columns);
  const rows = integerValue(source.rows ?? source.rowCount ?? taskOrGrid?.rows);
  if (columns === null || rows === null || columns < 1 || rows < 1) return null;
  const margin = integerValue(source.margin);
  return { columns, rows, margin: margin === null ? 1 : margin };
}

function normalizePoint(value) {
  if (Array.isArray(value) && value.length >= 2) {
    const x = integerValue(value[0]);
    const y = integerValue(value[1]);
    return x === null || y === null ? null : { x, y };
  }
  if (!isObject(value)) return null;
  const x = integerValue(value.x ?? value.col ?? value.column);
  const y = integerValue(value.y ?? value.row);
  return x === null || y === null ? null : { x, y };
}

function normalizeCells(source) {
  const rawCells = Array.isArray(source) ? source : source?.cells;
  if (!Array.isArray(rawCells) || rawCells.length === 0) return null;
  const cells = [];
  const seen = new Set();
  for (const rawCell of rawCells) {
    const cell = normalizePoint(rawCell);
    if (!cell || cell.x < 0 || cell.y < 0 || seen.has(cellKey(cell.x, cell.y))) return null;
    seen.add(cellKey(cell.x, cell.y));
    cells.push(cell);
  }
  cells.sort((a, b) => a.y - b.y || a.x - b.x);
  return cells;
}

function figureBounds(cells) {
  if (!cells.length) return null;
  const xs = cells.map((cell) => cell.x);
  const ys = cells.map((cell) => cell.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const right = Math.max(...xs) + 1;
  const bottom = Math.max(...ys) + 1;
  return { x, y, width: right - x, height: bottom - y };
}

function metricsForCells(cells) {
  const occupied = new Set(cells.map((cell) => cellKey(cell.x, cell.y)));
  let horizontalEdges = 0;
  let verticalEdges = 0;
  for (const cell of cells) {
    if (!occupied.has(cellKey(cell.x, cell.y - 1))) horizontalEdges += 1;
    if (!occupied.has(cellKey(cell.x, cell.y + 1))) horizontalEdges += 1;
    if (!occupied.has(cellKey(cell.x - 1, cell.y))) verticalEdges += 1;
    if (!occupied.has(cellKey(cell.x + 1, cell.y))) verticalEdges += 1;
  }
  return {
    area: cells.length,
    perimeter: horizontalEdges + verticalEdges,
    horizontalEdges,
    verticalEdges,
  };
}

export function calculateFigureMetrics(source) {
  const cells = normalizeCells(source);
  return cells ? metricsForCells(cells) : null;
}

function readFigure(task) {
  const source = task?.figure ?? task?.inputSchema?.figure;
  const rawCells = Array.isArray(source) ? source : source?.cells
    ?? task?.figureCells ?? task?.inputSchema?.figureCells;
  const cells = normalizeCells(rawCells);
  const grid = readGrid(task);
  if (!cells || !grid || cells.some((cell) => cell.x >= grid.columns || cell.y >= grid.rows)) {
    return null;
  }
  return {
    ...(isObject(source) ? source : {}),
    cells,
    bounds: figureBounds(cells),
    ...metricsForCells(cells),
  };
}

function rectangleInfo(cells) {
  if (!cells.length) return null;
  const bounds = figureBounds(cells);
  const occupied = new Set(cells.map((cell) => cellKey(cell.x, cell.y)));
  let rectangular = cells.length === bounds.width * bounds.height;
  if (rectangular) {
    outer: for (let y = bounds.y; y < bounds.y + bounds.height; y += 1) {
      for (let x = bounds.x; x < bounds.x + bounds.width; x += 1) {
        if (!occupied.has(cellKey(x, y))) {
          rectangular = false;
          break outer;
        }
      }
    }
  }
  return {
    rectangular,
    square: rectangular && bounds.width === bounds.height,
    width: bounds.width,
    height: bounds.height,
    area: cells.length,
  };
}

export function isRectangleCells(source) {
  const cells = normalizeCells(source);
  return Boolean(cells && rectangleInfo(cells)?.rectangular);
}

function validNode(node) {
  return node && Number.isInteger(node.x) && Number.isInteger(node.y)
    && node.x >= 0 && node.y >= 0;
}

export function nodesToSegment(first, second) {
  if (!validNode(first) || !validNode(second)
    || (first.x === second.x && first.y === second.y)) return null;
  return { kind: 'segment', x1: first.x, y1: first.y, x2: second.x, y2: second.y };
}

export function nodesToRectangle(first, second) {
  if (!validNode(first) || !validNode(second)) return null;
  const x = Math.min(first.x, second.x);
  const y = Math.min(first.y, second.y);
  const width = Math.abs(first.x - second.x);
  const height = Math.abs(first.y - second.y);
  if (width === 0 || height === 0) return null;
  return { kind: 'rectangle', x, y, width, height };
}

export function rectangleFromPoints(points) {
  if (!Array.isArray(points)) return null;
  const normalized = points.map(normalizePoint);
  if (normalized.some((point) => point === null)) return null;
  if (normalized.length === 2) return nodesToRectangle(normalized[0], normalized[1]);
  if (normalized.length !== 4) return null;
  const xs = normalized.map((point) => point.x);
  const ys = normalized.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);
  if (x === right || y === bottom) return null;
  const expected = new Set([
    nodeKey(x, y), nodeKey(right, y), nodeKey(x, bottom), nodeKey(right, bottom),
  ]);
  const actual = new Set(normalized.map((point) => nodeKey(point.x, point.y)));
  if (actual.size !== 4 || [...expected].some((key) => !actual.has(key))) return null;
  return { kind: 'rectangle', x, y, width: right - x, height: bottom - y };
}

export function normalizeSegment(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    if (value.length === 2) {
      const first = normalizePoint(value[0]);
      const second = normalizePoint(value[1]);
      return first && second ? nodesToSegment(first, second) : null;
    }
    if (value.length === 4) {
      return nodesToSegment(
        { x: integerValue(value[0]), y: integerValue(value[1]) },
        { x: integerValue(value[2]), y: integerValue(value[3]) },
      );
    }
    return null;
  }
  if (!isObject(value)) return null;
  if (value.segment || value.line) return normalizeSegment(value.segment ?? value.line);
  if (value.from && value.to) {
    const first = normalizePoint(value.from);
    const second = normalizePoint(value.to);
    return first && second ? nodesToSegment(first, second) : null;
  }
  if (value.points) return normalizeSegment(value.points);
  const first = {
    x: integerValue(value.x1 ?? value.fromX ?? value.startX),
    y: integerValue(value.y1 ?? value.fromY ?? value.startY),
  };
  const second = {
    x: integerValue(value.x2 ?? value.toX ?? value.endX),
    y: integerValue(value.y2 ?? value.toY ?? value.endY),
  };
  return validNode(first) && validNode(second) ? nodesToSegment(first, second) : null;
}

export function normalizeRectangle(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    if (value.length === 2 && Array.isArray(value[0])) return rectangleFromPoints(value);
    if (value.length === 4) {
      return rectangleFromPoints([
        [value[0], value[1]], [value[2], value[1]],
        [value[2], value[3]], [value[0], value[3]],
      ]);
    }
    return rectangleFromPoints(value);
  }
  if (!isObject(value)) return null;
  if (value.rectangle || value.rect) return normalizeRectangle(value.rectangle ?? value.rect);
  if (value.points) return rectangleFromPoints(value.points);
  if (value.from && value.to) {
    const first = normalizePoint(value.from);
    const second = normalizePoint(value.to);
    return first && second ? nodesToRectangle(first, second) : null;
  }
  const x1 = integerValue(value.x1 ?? value.left ?? value.x);
  const y1 = integerValue(value.y1 ?? value.top ?? value.y);
  const x2 = integerValue(value.x2 ?? value.right);
  const y2 = integerValue(value.y2 ?? value.bottom);
  if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
    return nodesToRectangle({ x: x1, y: y1 }, { x: x2, y: y2 });
  }
  const x = integerValue(value.x ?? value.left);
  const y = integerValue(value.y ?? value.top);
  const width = integerValue(value.width ?? value.w);
  const height = integerValue(value.height ?? value.h);
  if (x === null || y === null || width === null || height === null
    || x < 0 || y < 0 || width <= 0 || height <= 0) return null;
  return { kind: 'rectangle', x, y, width, height };
}

function constructionMode(task) {
  const construction = task?.construction ?? task?.inputSchema?.construction ?? {};
  const rawMode = construction.mode ?? construction.kind ?? task?.constructionMode
    ?? construction.variant ?? task?.subType;
  const mode = String(rawMode ?? '').toLowerCase();
  if (['cut', 'segment', 'line', 'square_rectangle', 'equal_rectangles'].includes(mode)) {
    return 'cut';
  }
  if (['rectangle', 'rect', 'area', 'perimeter'].includes(mode)) return 'rectangle';
  const answerKind = String(task?.correctAnswer?.construction?.kind ?? '').toLowerCase();
  if (SEGMENT_KINDS.has(answerKind)) return 'cut';
  if (RECTANGLE_KINDS.has(answerKind)) return 'rectangle';
  return 'rectangle';
}

export function normalizeConstruction(value, mode = 'rectangle') {
  if (!value) return null;
  if (isObject(value)) {
    const nested = value.construction ?? value.drawing ?? value.grid;
    if (nested && nested !== value) return normalizeConstruction(nested, mode);
    if (value.rectangle || value.rect) return normalizeRectangle(value);
    if (value.segment || value.line) return normalizeSegment(value);
    const explicitKind = value.kind ?? value.type ?? value.drawingMode;
    if (explicitKind !== undefined) {
      const kind = String(explicitKind).toLowerCase();
      if (SEGMENT_KINDS.has(kind)) return mode === 'cut' ? normalizeSegment(value) : null;
      if (RECTANGLE_KINDS.has(kind)) {
        return mode === 'rectangle' ? normalizeRectangle(value) : null;
      }
      return null;
    }
  }
  if (mode === 'cut') return normalizeSegment(value);
  if (mode === 'rectangle') return normalizeRectangle(value);
  return null;
}

function boundaryNodes(cells) {
  const occupied = new Set(cells.map((cell) => cellKey(cell.x, cell.y)));
  const nodes = new Set();
  const addSide = (neighborX, neighborY, first, second) => {
    if (!occupied.has(cellKey(neighborX, neighborY))) {
      nodes.add(nodeKey(first.x, first.y));
      nodes.add(nodeKey(second.x, second.y));
    }
  };
  for (const cell of cells) {
    addSide(cell.x, cell.y - 1, { x: cell.x, y: cell.y }, { x: cell.x + 1, y: cell.y });
    addSide(cell.x, cell.y + 1, { x: cell.x, y: cell.y + 1 }, { x: cell.x + 1, y: cell.y + 1 });
    addSide(cell.x - 1, cell.y, { x: cell.x, y: cell.y }, { x: cell.x, y: cell.y + 1 });
    addSide(cell.x + 1, cell.y, { x: cell.x + 1, y: cell.y }, { x: cell.x + 1, y: cell.y + 1 });
  }
  return nodes;
}

function analyzeCut(segment, cells, grid) {
  if (!segment || !grid
    || segment.x1 < 0 || segment.y1 < 0 || segment.x2 < 0 || segment.y2 < 0
    || segment.x1 > grid.columns || segment.x2 > grid.columns
    || segment.y1 > grid.rows || segment.y2 > grid.rows) {
    return { valid: false, reason: 'Отрезок выходит за сетку.' };
  }
  const horizontal = segment.y1 === segment.y2 && segment.x1 !== segment.x2;
  const vertical = segment.x1 === segment.x2 && segment.y1 !== segment.y2;
  if (!horizontal && !vertical) {
    return { valid: false, reason: 'Разрез должен идти по горизонтали или вертикали сетки.' };
  }
  const occupied = new Set(cells.map((cell) => cellKey(cell.x, cell.y)));
  const boundary = boundaryNodes(cells);
  if (!boundary.has(nodeKey(segment.x1, segment.y1))
    || !boundary.has(nodeKey(segment.x2, segment.y2))) {
    return { valid: false, reason: 'Концы отрезка должны лежать на границе фигуры.' };
  }
  const cutEdges = new Set();
  if (horizontal) {
    const y = segment.y1;
    const left = Math.min(segment.x1, segment.x2);
    const right = Math.max(segment.x1, segment.x2);
    for (let x = left; x < right; x += 1) {
      if (!occupied.has(cellKey(x, y - 1)) || !occupied.has(cellKey(x, y))) {
        return { valid: false, reason: 'Отрезок должен лежать строго внутри фигуры.' };
      }
      cutEdges.add(horizontalEdgeKey(x, y));
    }
  } else {
    const x = segment.x1;
    const top = Math.min(segment.y1, segment.y2);
    const bottom = Math.max(segment.y1, segment.y2);
    for (let y = top; y < bottom; y += 1) {
      if (!occupied.has(cellKey(x - 1, y)) || !occupied.has(cellKey(x, y))) {
        return { valid: false, reason: 'Отрезок должен лежать строго внутри фигуры.' };
      }
      cutEdges.add(verticalEdgeKey(x, y));
    }
  }
  const unvisited = new Set(occupied);
  const components = [];
  const directions = [
    { dx: 1, dy: 0, edge: (x, y) => verticalEdgeKey(x + 1, y) },
    { dx: -1, dy: 0, edge: (x, y) => verticalEdgeKey(x, y) },
    { dx: 0, dy: 1, edge: (x, y) => horizontalEdgeKey(x, y + 1) },
    { dx: 0, dy: -1, edge: (x, y) => horizontalEdgeKey(x, y) },
  ];
  while (unvisited.size > 0) {
    const firstKey = unvisited.values().next().value;
    const [startX, startY] = firstKey.split(':').map(Number);
    const queue = [{ x: startX, y: startY }];
    const component = [];
    unvisited.delete(firstKey);
    for (let index = 0; index < queue.length; index += 1) {
      const cell = queue[index];
      component.push(cell);
      for (const direction of directions) {
        const next = { x: cell.x + direction.dx, y: cell.y + direction.dy };
        const nextKey = cellKey(next.x, next.y);
        if (!unvisited.has(nextKey) || cutEdges.has(direction.edge(cell.x, cell.y))) continue;
        unvisited.delete(nextKey);
        queue.push(next);
      }
    }
    components.push(component);
  }
  if (components.length !== 2) {
    return { valid: false, reason: 'Отрезок не делит фигуру ровно на две части.', components };
  }
  return { valid: true, components, segment };
}

function normalizedRequirement(requirement) {
  const value = String(requirement ?? 'any').toLowerCase();
  if (['square_rectangle', 'rectangle_square', 'square_and_rectangle'].includes(value)) {
    return 'square_rectangle';
  }
  if (['equal_rectangles', 'two_equal_rectangles', 'equal'].includes(value)) {
    return 'equal_rectangles';
  }
  return 'any';
}

function componentsMatchRequirement(components, requirement) {
  if (components.length !== 2) return false;
  const infos = components.map(rectangleInfo);
  const normalized = normalizedRequirement(requirement);
  if (normalized === 'square_rectangle') {
    const squares = infos.filter((info) => info?.square);
    const otherRectangles = infos.filter((info) => info?.rectangular && !info.square);
    return squares.length === 1 && otherRectangles.length === 1;
  }
  if (!infos.every((info) => info?.rectangular)) return false;
  if (normalized === 'equal_rectangles') {
    const firstSides = [infos[0].width, infos[0].height].sort((a, b) => a - b);
    const secondSides = [infos[1].width, infos[1].height].sort((a, b) => a - b);
    return firstSides[0] === secondSides[0] && firstSides[1] === secondSides[1];
  }
  return true;
}

export function findCutSolutions(figure, requirement = 'any', grid = null, limit = Infinity) {
  const cells = normalizeCells(Array.isArray(figure) ? figure : figure?.cells);
  const resolvedGrid = grid && grid.columns && grid.rows ? grid : readGrid(figure);
  if (!cells || !resolvedGrid || (limit !== Infinity && (!Number.isFinite(limit) || limit < 1))) {
    return [];
  }
  const solutions = [];
  const trySolution = (segment) => {
    const analysis = analyzeCut(segment, cells, resolvedGrid);
    if (analysis.valid && componentsMatchRequirement(analysis.components, requirement)) {
      solutions.push({ ...segment, components: analysis.components });
      return solutions.length >= limit;
    }
    return false;
  };
  for (let y = 0; y <= resolvedGrid.rows; y += 1) {
    for (let x1 = 0; x1 < resolvedGrid.columns; x1 += 1) {
      for (let x2 = x1 + 1; x2 <= resolvedGrid.columns; x2 += 1) {
        if (trySolution(nodesToSegment({ x: x1, y }, { x: x2, y }))) return solutions;
      }
    }
  }
  for (let x = 0; x <= resolvedGrid.columns; x += 1) {
    for (let y1 = 0; y1 < resolvedGrid.rows; y1 += 1) {
      for (let y2 = y1 + 1; y2 <= resolvedGrid.rows; y2 += 1) {
        if (trySolution(nodesToSegment({ x, y: y1 }, { x, y: y2 }))) return solutions;
      }
    }
  }
  return solutions;
}

function rectangleCells(rectangle) {
  const cells = [];
  for (let y = rectangle.y; y < rectangle.y + rectangle.height; y += 1) {
    for (let x = rectangle.x; x < rectangle.x + rectangle.width; x += 1) {
      cells.push({ x, y });
    }
  }
  return cells;
}

function constructionTarget(task) {
  const construction = task?.construction ?? task?.inputSchema?.construction ?? {};
  const target = construction.target;
  const metric = String(construction.metric ?? '').toLowerCase();
  if (isObject(target)) {
    const area = integerValue(target.area);
    const perimeter = integerValue(target.perimeter);
    if (area !== null) return { metric: 'area', value: area };
    if (perimeter !== null) return { metric: 'perimeter', value: perimeter };
    const value = integerValue(target.value);
    if (value !== null && (metric === 'area' || metric === 'perimeter')) {
      return { metric, value };
    }
  }
  const direct = integerValue(target);
  if (direct !== null && (metric === 'area' || metric === 'perimeter')) {
    return { metric, value: direct };
  }
  const area = integerValue(construction.area ?? task?.targetArea);
  const perimeter = integerValue(construction.perimeter ?? task?.targetPerimeter);
  if (area !== null) return { metric: 'area', value: area };
  if (perimeter !== null) return { metric: 'perimeter', value: perimeter };
  return null;
}

export function validateRectangleAnswer(answer, task) {
  const grid = readGrid(task);
  const figure = readFigure(task);
  if (!grid || !figure || constructionMode(task) !== 'rectangle') return false;
  const rectangle = normalizeConstruction(answer, 'rectangle');
  if (!rectangle || rectangle.kind !== 'rectangle') return false;
  if (rectangle.x < 0 || rectangle.y < 0
    || rectangle.x + rectangle.width > grid.columns
    || rectangle.y + rectangle.height > grid.rows) return false;
  const occupied = new Set(figure.cells.map((cell) => cellKey(cell.x, cell.y)));
  if (rectangleCells(rectangle).some((cell) => occupied.has(cellKey(cell.x, cell.y)))) {
    return false;
  }
  const target = constructionTarget(task);
  if (!target) return false;
  const actual = target.metric === 'area'
    ? rectangle.width * rectangle.height
    : 2 * (rectangle.width + rectangle.height);
  return actual === target.value;
}

export function validateCutAnswer(answer, task) {
  const grid = readGrid(task);
  const figure = readFigure(task);
  if (!grid || !figure || constructionMode(task) !== 'cut') return false;
  const segment = normalizeConstruction(answer, 'cut');
  if (!segment || segment.kind !== 'segment') return false;
  const analysis = analyzeCut(segment, figure.cells, grid);
  if (!analysis.valid) return false;
  const construction = task?.construction ?? task?.inputSchema?.construction ?? {};
  return componentsMatchRequirement(
    analysis.components,
    construction.requirement ?? construction.variant ?? 'any',
  );
}

export const isValidRectangle = validateRectangleAnswer;
export const isValidCut = validateCutAnswer;

function makeCells(x, y, width, height, excluded = null) {
  const cells = [];
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      if (excluded) {
        if ('colStart' in excluded) {
          if (column >= excluded.colStart && column < excluded.colEnd
            && row >= excluded.rowStart && row < excluded.rowEnd) continue;
        } else if (excluded.column === column && excluded.row === row) {
          continue;
        }
      }
      cells.push({ x: x + column, y: y + row });
    }
  }
  return cells.sort((a, b) => a.y - b.y || a.x - b.x);
}

function makeFigure(rng, grid, difficulty) {
  const type = rng.pick(SHAPE_TYPES);
  let width;
  let height;
  let parameters = {};
  let excluded = null;
  if (type === 'square') {
    const maximum = Math.min(4, grid.columns - 2, grid.rows - 2);
    width = rng.int(2, maximum);
    height = width;
  } else if (type === 'rectangle') {
    const maximumWidth = Math.min(difficulty === 1 ? 5 : difficulty === 2 ? 7 : 8, grid.columns - 2);
    const maximumHeight = Math.min(difficulty === 1 ? 4 : difficulty === 2 ? 5 : 6, grid.rows - 2);
    width = rng.int(2, maximumWidth);
    height = rng.int(2, maximumHeight);
  } else if (type === 'l_shape') {
    width = rng.int(3, Math.min(6, grid.columns - 2));
    height = rng.int(3, Math.min(5, grid.rows - 2));
    const cutOptions = [[1, 1]];
    if (width >= 4) cutOptions.push([2, 1]);
    if (height >= 4) cutOptions.push([1, 2]);
    if (width >= 4 && height >= 4) cutOptions.push([2, 2]);
    const [cutWidth, cutHeight] = rng.pick(cutOptions);
    const corner = rng.int(0, 3);
    const colStart = corner % 2 === 0 ? 0 : width - cutWidth;
    const rowStart = corner < 2 ? 0 : height - cutHeight;
    excluded = {
      colStart,
      colEnd: colStart + cutWidth,
      rowStart,
      rowEnd: rowStart + cutHeight,
    };
    parameters.corner = corner;
    parameters.cutWidth = cutWidth;
    parameters.cutHeight = cutHeight;
  } else {
    const configurations = [];
    for (const barWidth of [3, 4, 5, 6, 7]) {
      const stemWidth = barWidth % 2 === 0 ? 2 : 1;
      for (const barHeight of [1, 2]) {
        for (const stemHeight of [1, 2, 3]) {
          if (barWidth <= grid.columns - 2 && barHeight + stemHeight <= grid.rows - 2) {
            configurations.push({ barWidth, stemWidth, barHeight, stemHeight });
          }
        }
      }
    }
    const simple = configurations.filter((item) => item.barHeight === 1 && item.stemHeight === 1);
    const configuration = rng.pick(difficulty === 1 && simple.length ? simple : configurations);
    width = configuration.barWidth;
    height = configuration.barHeight + configuration.stemHeight;
    parameters = { ...configuration };
  }
  const maximumX = grid.columns - 1 - width;
  const maximumY = grid.rows - 1 - height;
  const x = rng.int(1, maximumX);
  const y = rng.int(1, maximumY);
  let cells;
  if (type === 't_shape') {
    cells = makeCells(x, y, width, parameters.barHeight);
    const stemX = x + Math.floor((width - parameters.stemWidth) / 2);
    cells.push(...makeCells(
      stemX, y + parameters.barHeight, parameters.stemWidth, parameters.stemHeight,
    ));
    cells.sort((a, b) => a.y - b.y || a.x - b.x);
  } else {
    cells = makeCells(x, y, width, height, excluded);
  }
  const names = {
    rectangle: 'прямоугольник', square: 'квадрат',
    l_shape: 'Г-образная фигура', t_shape: 'Т-образная фигура',
  };
  return {
    type, name: names[type], cells, bounds: figureBounds(cells), parameters,
    ...metricsForCells(cells),
  };
}

function rectangleCandidates(figure, grid, difficulty) {
  const maximumWidth = Math.min(difficulty === 1 ? 4 : difficulty === 2 ? 6 : 8, grid.columns - 1);
  const maximumHeight = Math.min(difficulty === 1 ? 4 : difficulty === 2 ? 5 : 6, grid.rows - 1);
  const occupied = new Set(figure.cells.map((cell) => cellKey(cell.x, cell.y)));
  const candidates = [];
  for (let width = 2; width <= maximumWidth; width += 1) {
    for (let height = 2; height <= maximumHeight; height += 1) {
      for (let y = 0; y <= grid.rows - height; y += 1) {
        for (let x = 0; x <= grid.columns - width; x += 1) {
          let intersects = false;
          for (let row = y; row < y + height && !intersects; row += 1) {
            for (let column = x; column < x + width; column += 1) {
              if (occupied.has(cellKey(column, row))) {
                intersects = true;
                break;
              }
            }
          }
          if (!intersects) candidates.push({ kind: 'rectangle', x, y, width, height });
        }
      }
    }
  }
  return candidates;
}

function firstFreeCell(figure, grid) {
  const occupied = new Set(figure.cells.map((cell) => cellKey(cell.x, cell.y)));
  for (let y = 0; y < grid.rows; y += 1) {
    for (let x = 0; x < grid.columns; x += 1) {
      if (!occupied.has(cellKey(x, y))) return { x, y };
    }
  }
  return null;
}

function makeRectangleConstruction(rng, figure, grid, difficulty, metric) {
  const candidates = rectangleCandidates(figure, grid, difficulty);
  let rectangle;
  if (candidates.length > 0) {
    rectangle = rng.pick(candidates);
  } else {
    const freeCell = firstFreeCell(figure, grid);
    if (!freeCell) return null;
    rectangle = { kind: 'rectangle', ...freeCell, width: 1, height: 1 };
  }
  const target = metric === 'area'
    ? { area: rectangle.width * rectangle.height }
    : { perimeter: 2 * (rectangle.width + rectangle.height) };
  return { mode: 'rectangle', metric, target, reference: rectangle };
}

function makeCutConstruction(rng, figure, grid) {
  for (const requirement of rng.shuffle(CUT_REQUIREMENTS)) {
    const solutions = findCutSolutions(figure, requirement, grid, 24);
    if (solutions.length > 0) {
      const solution = rng.pick(solutions);
      return {
        mode: 'cut', requirement,
        reference: nodesToSegment(
          { x: solution.x1, y: solution.y1 }, { x: solution.x2, y: solution.y2 },
        ),
      };
    }
  }
  return null;
}

function constructionPrompt(construction) {
  if (construction.mode === 'cut') {
    const parts = construction.requirement === 'square_rectangle'
      ? 'квадрат и прямоугольник' : 'два равных прямоугольника';
    return `Проведи один отрезок по узлам сетки так, чтобы фигура разбилась на ${parts}.`;
  }
  const target = construction.target.area ?? construction.target.perimeter;
  const description = construction.metric === 'area'
    ? `площадью ${target} см²` : `периметром ${target} см`;
  return `Нарисуй рядом прямоугольник ${description}. Он не должен пересекаться с исходной фигурой.`;
}

function calculationSteps(figure, metric) {
  const value = metric === 'area' ? figure.area : figure.perimeter;
  const unit = metric === 'area' ? 'см²' : 'см';
  if (metric === 'perimeter') {
    return [
      `1) Посчитай горизонтальные стороны контура: ${figure.horizontalEdges} см.`,
      `2) Посчитай вертикальные стороны контура: ${figure.verticalEdges} см.`,
      `3) ${figure.horizontalEdges} + ${figure.verticalEdges} = ${value} ${unit}. Ответ: ${value} ${unit}.`,
    ];
  }
  if (figure.type === 'l_shape') {
    const fullArea = figure.bounds.width * figure.bounds.height;
    const cutWidth = figure.parameters?.cutWidth ?? 1;
    const cutHeight = figure.parameters?.cutHeight ?? 1;
    const cutArea = cutWidth * cutHeight;
    const cutLabel = cutArea === 1
      ? `Удалённая ${pluralize(1, ['клетка', 'клетки', 'клеток'])} имеет площадь 1 см²`
      : `Вырез ${cutWidth} × ${cutHeight} имеет площадь ${cutArea} см²`;
    return [
      `1) Площадь большого прямоугольника: ${figure.bounds.width} × ${figure.bounds.height} = ${fullArea} см².`,
      `2) ${cutLabel}: ${fullArea} − ${cutArea} = ${value} см².`,
      `3) Ответ: ${value} см².`,
    ];
  }
  if (figure.type === 't_shape') {
    const parameters = figure.parameters;
    const barArea = parameters.barWidth * parameters.barHeight;
    const stemArea = parameters.stemWidth * parameters.stemHeight;
    return [
      `1) Площадь верхней части: ${parameters.barWidth} × ${parameters.barHeight} = ${barArea} см².`,
      `2) Площадь вертикальной части: ${parameters.stemWidth} × ${parameters.stemHeight} = ${stemArea} см².`,
      `3) ${barArea} + ${stemArea} = ${value} см². Ответ: ${value} см².`,
    ];
  }
  return [
    `1) Площадь прямоугольника равна произведению его сторон: ${figure.bounds.width} × ${figure.bounds.height} = ${value} см².`,
    `2) Ответ: ${value} см².`,
  ];
}

function constructionSteps(construction) {
  const reference = construction.reference;
  if (construction.mode === 'cut') {
    const parts = construction.requirement === 'square_rectangle'
      ? 'квадрат и прямоугольник' : 'два равных прямоугольника';
    return [
      `1) Один из верных разрезов — от узла (${reference.x1}; ${reference.y1}) до узла (${reference.x2}; ${reference.y2}).`,
      `2) После разреза получаются ${parts}.`,
      `3) Ответ: отрезок ${reference.x1}, ${reference.y1} — ${reference.x2}, ${reference.y2}.`,
    ];
  }
  const area = reference.width * reference.height;
  const perimeter = 2 * (reference.width + reference.height);
  const calculation = construction.metric === 'area'
    ? `Площадь: ${reference.width} × ${reference.height} = ${area} см².`
    : `Периметр: 2 × (${reference.width} + ${reference.height}) = ${perimeter} см.`;
  return [
    `1) Выбери стороны ${reference.width} см и ${reference.height} см.`,
    `2) ${calculation}`,
    `3) Ответ: прямоугольник ${reference.width} см × ${reference.height} см в любой свободной области сетки.`,
  ];
}

function makeGridSvg(figure, grid) {
  const cellSize = 44;
  const padding = 24;
  const width = grid.columns * cellSize + padding * 2;
  const height = grid.rows * cellSize + padding * 2;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Фигура на клетчатой сетке">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<text x="${width / 2}" y="16" text-anchor="middle" font-size="16" fill="#475569">Клетчатая сетка</text>`,
  ];
  for (let x = 0; x <= grid.columns; x += 1) {
    const position = padding + x * cellSize;
    parts.push(`<line x1="${position}" y1="${padding}" x2="${position}" y2="${padding + grid.rows * cellSize}" stroke="#cbd5e1" stroke-width="1"/>`);
  }
  for (let y = 0; y <= grid.rows; y += 1) {
    const position = padding + y * cellSize;
    parts.push(`<line x1="${padding}" y1="${position}" x2="${padding + grid.columns * cellSize}" y2="${position}" stroke="#cbd5e1" stroke-width="1"/>`);
  }
  for (const cell of figure.cells) {
    const x = padding + cell.x * cellSize;
    const y = padding + cell.y * cellSize;
    parts.push(`<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" fill="#dbeafe" stroke="#64748b" stroke-width="1"/>`);
  }
  parts.push(`<text x="${width / 2}" y="${height - 6}" text-anchor="middle" font-size="14" fill="#475569">1 клетка = 1 см</text>`);
  parts.push('</svg>');
  return parts.join('');
}

function looksLikeConstruction(value) {
  if (!isObject(value)) return false;
  return ['kind', 'type', 'x', 'y', 'x1', 'y1', 'width', 'height', 'points',
    'segment', 'rectangle', 'from', 'to'].some((key) => key in value);
}

function readUserParts(userAnswer) {
  if (userAnswer === undefined || userAnswer === null) {
    return { calculation: undefined, construction: undefined };
  }
  if (Array.isArray(userAnswer)) {
    return { calculation: userAnswer[0], construction: userAnswer[1] };
  }
  if (!isObject(userAnswer)) return { calculation: userAnswer, construction: undefined };
  const calculationKeys = ['calculation', 'part1', 'first', 'answer1', '5.1', 'subtask1'];
  const constructionKeys = ['construction', 'part2', 'second', 'answer2', '5.2', 'subtask2', 'drawing'];
  let calculation;
  let construction;
  for (const key of calculationKeys) {
    if (userAnswer[key] !== undefined) {
      calculation = userAnswer[key];
      break;
    }
  }
  for (const key of constructionKeys) {
    if (userAnswer[key] !== undefined) {
      construction = userAnswer[key];
      break;
    }
  }
  if (construction === undefined && looksLikeConstruction(userAnswer)) construction = userAnswer;
  if (calculation === undefined && !looksLikeConstruction(userAnswer)) {
    calculation = userAnswer.value ?? userAnswer.answer;
  }
  return { calculation, construction };
}

function normalizeCalculation(value) {
  if (isObject(value)) value = value.value ?? value.answer ?? value.number;
  const direct = integerValue(value);
  if (direct !== null) return direct >= 0 ? direct : null;
  if (typeof value === 'string') {
    const match = value.trim().match(/^(\d+)\s*(?:см²|см2|см)$/);
    if (match) return Number(match[1]);
  }
  return null;
}

function expectedCalculation(task) {
  const value = task?.calculation?.value ?? task?.calculation
    ?? task?.correctAnswer?.calculation ?? task?.correctAnswer?.part1
    ?? (typeof task?.correctAnswer === 'number' ? task.correctAnswer : undefined);
  return integerValue(value);
}

function evaluation(points) {
  return {
    points,
    isFullCorrect: points === 2,
    feedback: points === 2
      ? 'Ответ верный: оба подзадания решены правильно.'
      : points === 1
        ? `Частично верно: ${points} ${pluralize(points, ['балл', 'балла', 'баллов'])}. Проверь второе подзадание.`
        : 'Ответ неверный. Проверь вычисления и построение, затем посмотри разбор.',
  };
}

const META = {
  id: 'math_05',
  subject: 'math',
  taskNumber: 5,
  title: 'Геометрия на клетчатой сетке',
  vprYear: 2027,
  maxPoints: 2,
  checkType: 'auto',
  widgetType: 'grid_draw',
  codifierTopic: '4.1 Геометрические фигуры, площадь и периметр на клетчатой сетке',
  supportsDifficulty: true,
  subTypes: ['cut', 'rectangle'],
};

export default {
  meta: META,

  generate(seed, difficulty = 2) {
    const level = normalizedDifficulty(difficulty);
    const rng = createRng(seed);
    const grid = { columns: rng.pick([10, 12]), rows: 8, cellSize: 1, margin: 1 };
    const figure = makeFigure(rng, grid, level);
    const metric = rng.pick(['area', 'perimeter']);
    let construction = rng.chance(0.45) ? makeCutConstruction(rng, figure, grid) : null;
    if (!construction) {
      construction = makeRectangleConstruction(rng, figure, grid, level, metric);
    }
    if (!construction) construction = makeCutConstruction(rng, figure, grid);
    if (!construction) throw new Error('Не удалось построить корректное геометрическое задание.');
    const value = metric === 'area' ? figure.area : figure.perimeter;
    const gridWord = pluralize(grid.columns * grid.rows, ['клетка', 'клетки', 'клеток']);
    const promptHtml = `На клетчатой сетке ${grid.columns} × ${grid.rows} ${gridWord} (1 клетка = 1 см) изображена фигура: ${figure.name}, габариты ${figure.bounds.width} × ${figure.bounds.height}. `
      + `5.1. Найди ${metric === 'area' ? 'площадь' : 'периметр'} фигуры и запиши ответ в ${metric === 'area' ? 'квадратных сантиметрах' : 'сантиметрах'}. `
      + `5.2. ${constructionPrompt(construction)}`;
    const calculationHint = metric === 'area'
      ? 'Разбей фигуру на клетки или простые прямоугольники и сложи их площади.'
      : 'Пройди по контуру фигуры и посчитай все его стороны.';
    const constructionHint = construction.mode === 'cut'
      ? 'Разрез должен идти по линиям сетки от границы до границы.'
      : 'Подбери стороны нужного размера и поставь прямоугольник на свободные клетки.';
    const lastHint = construction.mode === 'cut'
      ? 'Проверь, что после разреза получились именно две указанные части.'
      : construction.metric === 'area'
        ? 'Площадь прямоугольника равна произведению его сторон.'
        : 'Периметр прямоугольника равен удвоенной сумме его сторон.';
    const reference = { ...construction.reference };
    return attachTaskPassport({
      id: 'math_05',
      seed,
      difficulty: level,
      subType: construction.mode,
      promptHtml,
      visualSvg: makeGridSvg(figure, grid),
      grid,
      figure,
      calculation: { metric, value, unit: metric === 'area' ? 'см²' : 'см' },
      construction,
      inputSchema: {
        widgetType: 'grid_draw',
        mode: construction.mode,
        columns: grid.columns,
        rows: grid.rows,
        figureCells: figure.cells,
        fields: [
          { name: 'calculation', label: '5.1. Вычисление', widgetType: 'number_input' },
          { name: 'construction', label: '5.2. Построение на сетке', widgetType: 'grid_draw', mode: construction.mode },
        ],
      },
      correctAnswer: { calculation: value, construction: reference },
      hints: [calculationHint, constructionHint, lastHint],
      solutionSteps: [...calculationSteps(figure, metric), ...constructionSteps(construction)],
    }, META);
  },

  evaluate(userAnswer, task) {
    const parts = readUserParts(userAnswer);
    const expected = expectedCalculation(task);
    const actual = normalizeCalculation(parts.calculation);
    const calculationCorrect = actual !== null && expected !== null && actual === expected;
    let constructionCorrect = false;
    if (parts.construction !== undefined && parts.construction !== null) {
      constructionCorrect = constructionMode(task) === 'cut'
        ? validateCutAnswer(parts.construction, task)
        : validateRectangleAnswer(parts.construction, task);
    }
    return evaluation(Number(calculationCorrect) + Number(constructionCorrect));
  },
};

const DEFAULT_OPTIONS = {
  columns: 10,
  rows: 8,
  cellSize: 44,
  padding: 24,
  mode: 'rectangle',
};

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function integerValue(value) {
  if (typeof value === 'number') return Number.isInteger(value) ? value : null;
  if (typeof value !== 'string' || value.trim() === '') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

function pointKey(point) {
  return `${point.x}:${point.y}`;
}

function normalizeMode(mode) {
  const value = String(mode ?? 'rectangle').toLowerCase();
  if (['segment', 'line', 'cut'].includes(value)) return 'segment';
  if (['view', 'readonly', 'read_only', 'solution'].includes(value)) return 'view';
  return 'rectangle';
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

function normalizeSegment(value) {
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

function normalizeRectangle(value) {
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
    pointKey({ x, y }), pointKey({ x: right, y }),
    pointKey({ x, y: bottom }), pointKey({ x: right, y: bottom }),
  ]);
  const actual = new Set(normalized.map(pointKey));
  if (actual.size !== 4 || [...expected].some((key) => !actual.has(key))) return null;
  return { kind: 'rectangle', x, y, width: right - x, height: bottom - y };
}

export function normalizeGridValue(value, mode = 'rectangle') {
  const normalizedMode = normalizeMode(mode);
  if (normalizedMode === 'view') {
    if (isObject(value) && (value.kind === 'segment' || value.kind === 'cut'
      || value.kind === 'line' || value.segment || value.line)) return normalizeSegment(value);
    return normalizeRectangle(value);
  }
  return normalizedMode === 'segment' ? normalizeSegment(value) : normalizeRectangle(value);
}

function escapeText(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

function drawingMarkup(value, className) {
  if (!value) return '';
  if (value.kind === 'segment') {
    return `<line x1="${value.x1}" y1="${value.y1}" x2="${value.x2}" y2="${value.y2}" class="${className}"/>`
      + `<circle cx="${value.x1}" cy="${value.y1}" r="4" class="${className}"/>`
      + `<circle cx="${value.x2}" cy="${value.y2}" r="4" class="${className}"/>`;
  }
  return `<rect x="${value.x}" y="${value.y}" width="${value.width}" height="${value.height}" class="${className}"/>`;
}

export function buildGridSvg(options = {}) {
  const columns = integerValue(options.columns ?? options.cols) ?? DEFAULT_OPTIONS.columns;
  const rows = integerValue(options.rows ?? options.rowCount) ?? DEFAULT_OPTIONS.rows;
  const cellSize = Number(options.cellSize) > 0 ? Number(options.cellSize) : DEFAULT_OPTIONS.cellSize;
  const padding = Number(options.padding) >= 0 ? Number(options.padding) : DEFAULT_OPTIONS.padding;
  const mode = normalizeMode(options.mode);
  const width = columns * cellSize + padding * 2;
  const height = rows * cellSize + padding * 2;
  const toSvg = (node) => ({
    x: padding + node.x * cellSize,
    y: padding + node.y * cellSize,
  });
  const convertValue = (value) => {
    const normalized = normalizeGridValue(value, mode);
    if (!normalized) return null;
    if (normalized.kind === 'segment') {
      const first = toSvg({ x: normalized.x1, y: normalized.y1 });
      const second = toSvg({ x: normalized.x2, y: normalized.y2 });
      return { ...normalized, ...first, x1: first.x, y1: first.y, x2: second.x, y2: second.y };
    }
    const topLeft = toSvg({ x: normalized.x, y: normalized.y });
    return {
      ...normalized,
      x: topLeft.x,
      y: topLeft.y,
      width: normalized.width * cellSize,
      height: normalized.height * cellSize,
    };
  };
  const figureCells = Array.isArray(options.figureCells)
    ? options.figureCells : options.figure?.cells ?? [];
  const figureMarkup = figureCells.map((rawCell) => {
    const cell = normalizePoint(rawCell);
    if (!cell || cell.x < 0 || cell.y < 0 || cell.x >= columns || cell.y >= rows) return '';
    const position = toSvg(cell);
    return `<rect x="${position.x}" y="${position.y}" width="${cellSize}" height="${cellSize}" class="grid-widget__figure-cell" fill="#dbeafe" stroke="#64748b" stroke-width="1"/>`;
  }).join('');
  const gridMarkup = [];
  for (let x = 0; x <= columns; x += 1) {
    const position = padding + x * cellSize;
    gridMarkup.push(`<line x1="${position}" y1="${padding}" x2="${position}" y2="${padding + rows * cellSize}" class="grid-widget__grid-line" stroke="#cbd5e1" stroke-width="1"/>`);
  }
  for (let y = 0; y <= rows; y += 1) {
    const position = padding + y * cellSize;
    gridMarkup.push(`<line x1="${padding}" y1="${position}" x2="${padding + columns * cellSize}" y2="${position}" class="grid-widget__grid-line" stroke="#cbd5e1" stroke-width="1"/>`);
  }
  const reference = convertValue(options.referenceValue ?? options.solution);
  const userValue = convertValue(options.value ?? options.userValue);
  const preview = convertValue(options.preview);
  const hoverPoint = options.hoverNode ? normalizePoint(options.hoverNode) : null;
  const hover = hoverPoint ? toSvg(hoverPoint) : null;
  const startPoint = options.startNode ? normalizePoint(options.startNode) : null;
  const start = startPoint ? toSvg(startPoint) : null;
  const cursorPoint = options.cursorNode ? normalizePoint(options.cursorNode) : null;
  const cursor = cursorPoint ? toSvg(cursorPoint) : null;
  const interactive = options.interactive === true && mode !== 'view';
  const baseLabel = mode === 'view' ? 'Ответ пользователя и эталонное решение'
    : mode === 'segment' ? 'Построение отрезка на сетке' : 'Построение прямоугольника на сетке';
  const label = interactive
    ? `${baseLabel}. Управление с клавиатуры: стрелки — перемещение, Enter или Пробел — выбрать точку, Escape — отменить, Delete — очистить.`
    : baseLabel;
  const interactiveAttrs = interactive
    ? ' tabindex="0" role="application"'
    : ' role="img"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="grid-widget__canvas"${interactiveAttrs} aria-label="${escapeText(label)}">`
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`
    + `<g class="grid-widget__grid">${gridMarkup.join('')}</g>`
    + `<g class="grid-widget__figure">${figureMarkup}</g>`
    + `<g class="grid-widget__reference-layer" fill="none" stroke="#7c3aed" stroke-width="3" stroke-dasharray="7 5">${drawingMarkup(reference, 'grid-widget__reference')}</g>`
    + `<g class="grid-widget__drawing-layer" fill="none" stroke="#0f766e" stroke-width="3">${drawingMarkup(userValue, 'grid-widget__user')}${drawingMarkup(preview, 'grid-widget__preview')}</g>`
    + `<g class="grid-widget__hover-layer">${hover ? `<circle cx="${hover.x}" cy="${hover.y}" r="6" fill="#f59e0b"/>` : ''}</g>`
    + `<g class="grid-widget__cursor-layer">${start ? `<circle cx="${start.x}" cy="${start.y}" r="6" class="grid-draw__anchor"/>` : ''}${cursor ? `<circle cx="${cursor.x}" cy="${cursor.y}" r="8" class="grid-draw__cursor"/>` : ''}</g>`
    + '</svg>';
}

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для виджета сетки.');
  }
  return container;
}

export class GridDrawWidget {
  constructor(container, options = {}) {
    if (isObject(container) && typeof container.appendChild !== 'function'
      && (container.container || container.columns || container.cols)) {
      options = container;
      container = options.container;
    }
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для виджета нужен DOM-документ.');
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.columns = integerValue(this.options.columns ?? this.options.cols) ?? DEFAULT_OPTIONS.columns;
    this.rows = integerValue(this.options.rows ?? this.options.rowCount) ?? DEFAULT_OPTIONS.rows;
    this.cellSize = Number(this.options.cellSize) > 0 ? Number(this.options.cellSize) : DEFAULT_OPTIONS.cellSize;
    this.padding = Number(this.options.padding) >= 0 ? Number(this.options.padding) : DEFAULT_OPTIONS.padding;
    this.mode = normalizeMode(this.options.mode);
    this.readOnly = this.options.readOnly === true || this.mode === 'view';
    this.figureCells = this.options.figureCells ?? this.options.figure?.cells ?? [];
    this.value = normalizeGridValue(this.options.value ?? this.options.userValue, this.mode);
    this.referenceValue = normalizeGridValue(this.options.referenceValue ?? this.options.solution, this.mode);
    this.startNode = null;
    this.currentNode = null;
    this.hoverNode = null;
    this.cursorNode = null;
    this.keyboardActive = false;
    this.pointerDown = false;
    this.hadStart = false;
    this.listeners = [];
    this.render();
  }

  clearListeners() {
    for (const { target, type, handler, options } of this.listeners) {
      target.removeEventListener(type, handler, options);
    }
    this.listeners = [];
  }

  listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    this.listeners.push({ target, type, handler, options });
  }

  svgOptions() {
    return {
      columns: this.columns,
      rows: this.rows,
      cellSize: this.cellSize,
      padding: this.padding,
      mode: this.mode,
      figureCells: this.figureCells,
      value: this.value,
      referenceValue: this.referenceValue,
      preview: this.currentPreview(),
      hoverNode: this.hoverNode,
      interactive: !this.readOnly,
      startNode: this.startNode,
      cursorNode: this.keyboardActive ? this.cursorNode : null,
    };
  }

  render() {
    this.clearListeners();
    this.container.innerHTML = '';
    const root = this.document.createElement('div');
    root.className = 'grid-widget';
    const toolbar = this.document.createElement('div');
    toolbar.className = 'grid-widget__toolbar';
    let clearButton = null;
    if (!this.readOnly) {
      clearButton = this.document.createElement('button');
      clearButton.type = 'button';
      clearButton.textContent = 'Очистить';
      clearButton.className = 'secondary-button button--compact grid-widget__clear';
      toolbar.append(clearButton);
    }
    const svgHost = this.document.createElement('div');
    svgHost.innerHTML = buildGridSvg(this.svgOptions());
    const hint = this.document.createElement('div');
    hint.className = 'grid-widget__hint';
    root.append(toolbar, svgHost, hint);
    this.container.append(root);
    this.root = root;
    this.svg = svgHost.querySelector('svg');
    this.hintElement = hint;
    this.listen(this.svg, 'pointerdown', (event) => this.handlePointerDown(event), { passive: false });
    this.listen(this.svg, 'pointermove', (event) => this.handlePointerMove(event), { passive: false });
    this.listen(this.svg, 'pointerup', (event) => this.handlePointerUp(event), { passive: false });
    this.listen(this.svg, 'pointercancel', (event) => this.handlePointerCancel(event), { passive: false });
    if (!this.readOnly) {
      this.listen(this.svg, 'keydown', (event) => this.handleKeyDown(event));
      this.listen(this.svg, 'focus', () => this.handleFocus());
      this.listen(this.svg, 'blur', () => this.handleBlur());
    }
    if (clearButton) this.listen(clearButton, 'click', () => this.clear());
    this.updateHint();
  }

  refresh() {
    if (!this.svg || !this.document) return;
    const template = this.document.createElement('template');
    template.innerHTML = buildGridSvg(this.svgOptions());
    const nextSvg = template.content.querySelector('svg');
    for (const className of ['grid-widget__reference-layer', 'grid-widget__drawing-layer', 'grid-widget__hover-layer', 'grid-widget__cursor-layer']) {
      const currentLayer = this.svg.querySelector(`.${className}`);
      const nextLayer = nextSvg?.querySelector(`.${className}`);
      if (currentLayer && nextLayer) currentLayer.innerHTML = nextLayer.innerHTML;
    }
    this.updateHint();
  }

  currentPreview() {
    if (!this.startNode || !this.currentNode
      || (this.startNode.x === this.currentNode.x && this.startNode.y === this.currentNode.y)) {
      return null;
    }
    return this.mode === 'segment'
      ? nodesToSegment(this.startNode, this.currentNode)
      : nodesToRectangle(this.startNode, this.currentNode);
  }

  eventToNode(event) {
    const source = event.touches?.[0] ?? event.changedTouches?.[0] ?? event;
    const rect = this.svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    let x;
    let y;
    try {
      const matrix = this.svg.getScreenCTM?.();
      if (matrix) {
        const point = this.svg.createSVGPoint();
        point.x = source.clientX;
        point.y = source.clientY;
        const transformed = point.matrixTransform(matrix.inverse());
        x = transformed.x;
        y = transformed.y;
      }
    } catch {
      x = undefined;
      y = undefined;
    }
    if (x === undefined || y === undefined) {
      const viewBox = this.svg.viewBox?.baseVal;
      if (!viewBox || !viewBox.width || !viewBox.height) return null;
      const scale = Math.min(rect.width / viewBox.width, rect.height / viewBox.height);
      const offsetX = (rect.width - viewBox.width * scale) / 2;
      const offsetY = (rect.height - viewBox.height * scale) / 2;
      x = viewBox.x + (source.clientX - rect.left - offsetX) / scale;
      y = viewBox.y + (source.clientY - rect.top - offsetY) / scale;
    }
    const gridX = (x - this.padding) / this.cellSize;
    const gridY = (y - this.padding) / this.cellSize;
    if (!Number.isFinite(gridX) || !Number.isFinite(gridY)) return null;
    return {
      x: Math.max(0, Math.min(this.columns, Math.round(gridX))),
      y: Math.max(0, Math.min(this.rows, Math.round(gridY))),
    };
  }

  handlePointerDown(event) {
    if (this.readOnly) return;
    const node = this.eventToNode(event);
    if (!node) return;
    event.preventDefault();
    this.pointerDown = true;
    this.hadStart = Boolean(this.startNode);
    if (!this.startNode) this.startNode = node;
    this.currentNode = node;
    this.hoverNode = node;
    try {
      if (Number.isInteger(event.pointerId)) this.svg.setPointerCapture?.(event.pointerId);
    } catch {
      // Захват указателя не обязателен для синтетических событий.
    }
    this.refresh();
  }

  handlePointerMove(event) {
    if (this.readOnly) return;
    const node = this.eventToNode(event);
    if (!node) return;
    this.hoverNode = node;
    if (this.pointerDown) this.currentNode = node;
    this.refresh();
  }

  handlePointerUp(event) {
    if (this.readOnly || !this.pointerDown) return;
    const node = this.eventToNode(event) ?? this.currentNode;
    if (node) this.currentNode = node;
    const start = this.startNode;
    const end = this.currentNode;
    let next = null;
    if (start && end && (start.x !== end.x || start.y !== end.y)) {
      next = this.mode === 'segment'
        ? nodesToSegment(start, end) : nodesToRectangle(start, end);
    }
    if (next) {
      this.value = next;
      this.emitChange();
      this.startNode = null;
      this.currentNode = null;
    } else if (this.hadStart) {
      this.startNode = null;
      this.currentNode = null;
    }
    this.pointerDown = false;
    this.hadStart = false;
    this.refresh();
    try {
      if (Number.isInteger(event.pointerId) && this.svg.hasPointerCapture?.(event.pointerId)) {
        this.svg.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Захват указателя не обязателен для синтетических событий.
    }
  }

  handlePointerCancel() {
    this.pointerDown = false;
    this.currentNode = null;
    if (!this.hadStart) this.startNode = null;
    this.hadStart = false;
    this.refresh();
  }

  handleFocus() {
    if (this.readOnly) return;
    this.keyboardActive = true;
    if (!this.cursorNode) {
      this.cursorNode = this.hoverNode ? { ...this.hoverNode } : { x: 0, y: 0 };
    }
    this.refresh();
  }

  handleBlur() {
    this.keyboardActive = false;
    this.refresh();
  }

  handleKeyDown(event) {
    if (this.readOnly) return;
    if (!this.cursorNode) {
      this.cursorNode = this.hoverNode ? { ...this.hoverNode } : { x: 0, y: 0 };
    }
    this.keyboardActive = true;
    const key = event.key;
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      event.preventDefault?.();
      const dx = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
      const dy = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
      this.cursorNode = {
        x: Math.max(0, Math.min(this.columns, this.cursorNode.x + dx)),
        y: Math.max(0, Math.min(this.rows, this.cursorNode.y + dy)),
      };
      if (this.startNode) {
        this.currentNode = { ...this.cursorNode };
      }
      this.refresh();
      return;
    }
    if (key === 'Enter' || key === ' ' || key === 'Spacebar') {
      event.preventDefault?.();
      if (!this.startNode) {
        this.startNode = { ...this.cursorNode };
        this.currentNode = { ...this.cursorNode };
      } else {
        const next = this.mode === 'segment'
          ? nodesToSegment(this.startNode, this.cursorNode)
          : nodesToRectangle(this.startNode, this.cursorNode);
        if (next) {
          this.value = next;
          this.startNode = null;
          this.currentNode = null;
          this.emitChange();
        } else if (this.startNode.x === this.cursorNode.x && this.startNode.y === this.cursorNode.y) {
          this.startNode = null;
          this.currentNode = null;
        }
      }
      this.refresh();
      return;
    }
    if (key === 'Escape') {
      if (this.startNode) {
        event.preventDefault?.();
        this.startNode = null;
        this.currentNode = null;
        this.refresh();
      }
      return;
    }
    if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault?.();
      this.clear();
    }
  }

  updateHint() {
    if (!this.hintElement) return;
    let text = this.mode === 'segment'
      ? 'Нажми на два узла сетки или проведи отрезок перетаскиванием.'
      : this.mode === 'view'
        ? 'Просмотр решения: зелёная линия — твой ответ, фиолетовый пунктир — эталонный вариант.'
        : 'Нажми на два противоположных узла или протяни выделение.';
    const drawing = this.currentPreview() ?? this.value;
    if (this.mode === 'rectangle' && drawing?.kind === 'rectangle') {
      text += ` Текущий прямоугольник: ${drawing.width} × ${drawing.height} см.`;
    } else if (this.mode === 'segment' && this.startNode) {
      text += ' Первый узел выбран; выбери второй.';
    }
    if (this.keyboardActive && this.cursorNode) {
      text += ` Курсор: (${this.cursorNode.x}, ${this.cursorNode.y}).`;
    }
    this.hintElement.textContent = text;
  }

  emitChange() {
    if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
  }

  getValue() {
    return this.value ? { ...this.value } : null;
  }

  getReferenceValue() {
    return this.referenceValue ? { ...this.referenceValue } : null;
  }

  setValue(value, options = {}) {
    this.value = normalizeGridValue(value, this.mode);
    this.startNode = null;
    this.currentNode = null;
    this.refresh();
    if (!options.silent) this.emitChange();
  }

  setReferenceValue(value) {
    this.referenceValue = normalizeGridValue(value, this.mode);
    this.refresh();
  }

  setMode(mode) {
    this.mode = normalizeMode(mode);
    this.readOnly = this.options.readOnly === true || this.mode === 'view';
    this.value = normalizeGridValue(this.value, this.mode);
    this.referenceValue = normalizeGridValue(this.referenceValue, this.mode);
    this.startNode = null;
    this.currentNode = null;
    this.render();
  }

  clear() {
    this.value = null;
    this.startNode = null;
    this.currentNode = null;
    this.refresh();
    this.emitChange();
  }

  showSolution(userValue, referenceValue) {
    this.mode = 'view';
    this.readOnly = true;
    this.value = normalizeGridValue(userValue, 'view');
    this.referenceValue = normalizeGridValue(referenceValue, 'view');
    this.startNode = null;
    this.currentNode = null;
    this.render();
  }

  destroy() {
    this.clearListeners();
    this.root?.remove();
  }
}

export const GridDraw = GridDrawWidget;
export function createGridDraw(container, options = {}) {
  return new GridDrawWidget(container, options);
}
export const createGridDrawWidget = createGridDraw;
export const renderGridSvg = buildGridSvg;
export default createGridDraw;

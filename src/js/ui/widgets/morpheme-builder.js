export const MORPHEME_TYPES = Object.freeze(['prefix', 'root', 'suffix', 'ending']);

export const MORPHEME_LABELS = Object.freeze({
  prefix: 'Приставка',
  root: 'Корень',
  suffix: 'Суффикс',
  ending: 'Окончание',
});

const MORPHEME_TYPE_SET = new Set(MORPHEME_TYPES);
const SVG_NS = 'http://www.w3.org/2000/svg';
const LETTER_WIDTH = 60;
const WORD_HEIGHT = 100;

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для конструктора морфем.');
  }
  return container;
}

function makeElement(document, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function makeButton(document, className, label, action) {
  const button = makeElement(document, 'button', className, label);
  button.type = 'button';
  if (action) button.dataset.action = action;
  return button;
}

function svgElement(document, tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function scoreText(value) {
  return String(value ?? '').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

function toInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

/** Приводит ответ к массиву морфем и проверяет допустимые типы. */
export function normalizeMorphemes(value) {
  const source = value && !Array.isArray(value) && typeof value === 'object' ? value.morphemes : value;
  if (!Array.isArray(source)) throw new TypeError('Ответ морфемного разбора должен быть массивом.');
  return source.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || typeof entry.type !== 'string' || typeof entry.text !== 'string') {
      throw new TypeError(`Морфема ${index + 1} имеет неверный формат.`);
    }
    const type = entry.type.trim().toLowerCase();
    if (!MORPHEME_TYPE_SET.has(type)) throw new RangeError(`Неизвестный тип морфемы: ${entry.type}.`);
    if (type !== 'ending' && entry.text.length === 0) {
      throw new RangeError(`У морфемы «${MORPHEME_LABELS[type]}» не указан текст.`);
    }
    return { type, text: entry.text };
  });
}

/** Переводит последовательный разбор слова в диапазоны букв для SVG-разметки. */
export function morphemesToRanges(word, morphemes) {
  const source = String(word ?? '');
  const normalized = normalizeMorphemes(morphemes);
  const ranges = [];
  let cursor = 0;
  for (const morpheme of normalized) {
    if (morpheme.type === 'ending' && morpheme.text === '') {
      ranges.push({ type: 'ending', start: source.length, end: source.length - 1, zero: true });
      continue;
    }
    const start = cursor;
    const end = start + morpheme.text.length - 1;
    if (end >= source.length || scoreText(source.slice(start, end + 1)) !== scoreText(morpheme.text)) {
      throw new RangeError(`Морфема «${morpheme.text}» не совпадает со словом.`);
    }
    ranges.push({ type: morpheme.type, start, end, zero: false });
    cursor = end + 1;
  }
  return ranges;
}

/** Склеивает диапазоны обратно в контрактный массив морфем. */
export function rangesToMorphemes(word, ranges) {
  const source = String(word ?? '');
  if (!Array.isArray(ranges)) throw new TypeError('Диапазоны морфем должны быть массивом.');
  const nonzero = ranges.filter((range) => !range?.zero).map((range) => ({
    type: String(range?.type ?? '').toLowerCase(),
    start: toInteger(range?.start),
    end: toInteger(range?.end),
  }));
  nonzero.sort((first, second) => first.start - second.start || first.end - second.end);
  const result = [];
  let cursor = 0;
  for (const range of nonzero) {
    if (!MORPHEME_TYPE_SET.has(range.type) || range.start === null || range.end === null
      || range.start < cursor || range.start < 0 || range.end < range.start || range.end >= source.length) {
      throw new RangeError('Диапазоны морфем пересекаются или выходят за пределы слова.');
    }
    result.push({ type: range.type, text: source.slice(range.start, range.end + 1) });
    cursor = range.end + 1;
  }
  if (ranges.some((range) => range?.zero && range?.type === 'ending')) {
    result.push({ type: 'ending', text: '' });
  }
  return result;
}

function sameMorphemes(first, second) {
  return first.length === second.length && first.every((morpheme, index) => (
    morpheme.type === second[index].type && scoreText(morpheme.text) === scoreText(second[index].text)
  ));
}

function singleRoot(morphemes) {
  const roots = morphemes.filter((morpheme) => morpheme.type === 'root');
  return roots.length === 1 ? roots[0] : null;
}

function nonRootDifference(first, second) {
  const firstRest = first.filter((morpheme) => morpheme.type !== 'root');
  const secondRest = second.filter((morpheme) => morpheme.type !== 'root');
  let difference = Math.abs(firstRest.length - secondRest.length);
  const commonLength = Math.min(firstRest.length, secondRest.length);
  for (let index = 0; index < commonLength; index += 1) {
    if (firstRest[index].type !== secondRest[index].type
      || scoreText(firstRest[index].text) !== scoreText(secondRest[index].text)) difference += 1;
  }
  return difference;
}

/** Повторяет правила оценивания адаптера rus_11, включая альтернативные разборы. */
export function scoreMorphemeAnswers(actualValue, expectedValue, alternatives = []) {
  let actual;
  let variants;
  try {
    actual = normalizeMorphemes(actualValue);
    variants = [expectedValue, ...(Array.isArray(alternatives) ? alternatives : [])]
      .map((variant) => normalizeMorphemes(variant));
  } catch {
    return {
      points: 0,
      isFullCorrect: false,
      feedback: 'Ответ неверный. Проверь типы и границы морфем.',
    };
  }
  if (variants.some((expected) => sameMorphemes(actual, expected))) {
    return {
      points: 2,
      isFullCorrect: true,
      feedback: 'Ответ верный: состав слова разобран правильно.',
    };
  }
  const actualRoot = singleRoot(actual);
  const partial = actualRoot !== null && variants.some((expected) => {
    const expectedRoot = singleRoot(expected);
    return expectedRoot !== null && scoreText(actualRoot.text) === scoreText(expectedRoot.text)
      && nonRootDifference(actual, expected) <= 1;
  });
  return {
    points: partial ? 1 : 0,
    isFullCorrect: false,
    feedback: partial
      ? 'Частично верно: корень совпадает, но одна морфема требует исправления.'
      : 'Ответ неверный. Сверь корень и остальные морфемы с эталоном.',
  };
}

function rangeContains(range, index) {
  return !range?.zero && index >= range.start && index <= range.end;
}

function toolIcon(document, type) {
  const svg = svgElement(document, 'svg', {
    viewBox: '0 0 48 28',
    class: 'morpheme-builder__tool-icon',
    'aria-hidden': 'true',
  });
  let path;
  if (type === 'prefix') path = 'M 5 7 H 40 V 22';
  else if (type === 'root') path = 'M 5 23 Q 24 0 43 23';
  else if (type === 'suffix') path = 'M 5 23 L 24 3 L 43 23';
  else path = 'M 7 4 H 41 V 24 H 7 Z';
  const element = svgElement(document, 'path', { d: path, class: `morpheme-builder__tool-path morpheme-builder__tool-path--${type}` });
  svg.append(element);
  return svg;
}

export class MorphemeBuilder {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для конструктора морфем нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    this.word = String(
      this.options.word ?? this.options.targetWord ?? this.task?.targetWord ?? this.task?.word ?? '',
    ).trim();
    if (!this.word) throw new TypeError('Для конструктора морфем нужно слово.');
    this.correctAnswer = this.options.correctAnswer ?? this.task?.correctAnswer ?? this.task?.morphemes ?? [];
    this.alternatives = this.options.alternatives ?? this.task?.alternatives ?? [];
    this.activeTool = 'root';
    this.ranges = [];
    this.anchor = null;
    this.preview = null;
    this.drag = null;
    this.suppressClick = false;
    this.clickResetTimer = null;
    this.referenceVisible = this.options.showCorrectAnswers === true;
    this.result = null;
    this.disabled = false;
    this.handleClick = (event) => this.onClick(event);
    this.handlePointerDown = (event) => this.onPointerDown(event);
    this.handlePointerMove = (event) => this.onPointerMove(event);
    this.handlePointerUp = (event) => this.onPointerUp(event);
    this.handlePointerCancel = () => this.cancelDrag();
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', 'morpheme-builder widget');
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('pointerdown', this.handlePointerDown);
    this.root.addEventListener('pointermove', this.handlePointerMove);
    this.root.addEventListener('pointerup', this.handlePointerUp);
    this.root.addEventListener('pointercancel', this.handlePointerCancel);
    const initial = this.options.value ?? this.options.initialValue;
    if (initial !== undefined && initial !== null) this.setValue(initial, { silent: true });
    else this.render();
  }

  render() {
    const header = makeElement(this.document, 'div', 'morpheme-builder__header');
    header.append(
      makeElement(this.document, 'h2', 'morpheme-builder__title', `Разбери слово «${this.word}» по составу`),
      makeElement(this.document, 'p', 'morpheme-builder__instruction', 'Выбери инструмент и нажми первую и последнюю буквы либо протяни указатель по буквам.'),
    );
    const toolbar = makeElement(this.document, 'div', 'morpheme-builder__toolbar');
    toolbar.setAttribute('aria-label', 'Инструменты морфем');
    for (const type of MORPHEME_TYPES) {
      const button = makeButton(
        this.document,
        `morpheme-builder__tool morpheme-builder__tool--${type} secondary-button button--compact`,
        MORPHEME_LABELS[type],
        'tool',
      );
      button.dataset.tool = type;
      button.prepend(toolIcon(this.document, type));
      button.disabled = this.disabled;
      button.setAttribute('aria-pressed', String(this.activeTool === type));
      if (this.activeTool === type) button.classList.add('morpheme-builder__tool--active');
      toolbar.append(button);
    }
    const zero = makeButton(this.document, 'secondary-button button--compact', 'Нулевое окончание ∅', 'zero-ending');
    zero.disabled = this.disabled;
    toolbar.append(zero);
    const wordArea = this.renderWordArea();
    const actions = makeElement(this.document, 'div', 'morpheme-builder__actions');
    if (this.options.showCheckButton !== false) {
      actions.append(makeButton(this.document, 'primary-button button--compact', 'Проверить', 'check'));
    }
    actions.append(
      makeButton(this.document, 'secondary-button button--compact', 'Сбросить', 'reset'),
    );
    if (this.canShowReference()) {
      actions.append(makeButton(
        this.document,
        'secondary-button button--compact',
        this.referenceVisible ? 'Скрыть эталон' : 'Показать эталон',
        'toggle-reference',
      ));
    }
    for (const button of actions.querySelectorAll('button')) button.disabled = this.disabled;
    const status = makeElement(this.document, 'p', 'morpheme-builder__status', this.statusText());
    const children = [header, toolbar, wordArea, actions, status];
    if (this.result) {
      children.push(makeElement(
        this.document,
        'div',
        `morpheme-builder__result ${this.result.isFullCorrect ? 'morpheme-builder__result--success' : 'morpheme-builder__result--error'}`,
        `${this.result.feedback} Баллы: ${this.result.points} из 2.`,
      ));
    }
    if (this.referenceVisible) {
      children.push(makeElement(
        this.document,
        'div',
        'morpheme-builder__reference',
        `Эталон: ${this.formatMorphemes(this.correctAnswer)}`,
      ));
    }
    this.root.replaceChildren(...children);
  }

  renderWordArea() {
    const area = makeElement(this.document, 'div', 'morpheme-builder__word-area');
    const hasZero = this.ranges.some((range) => range.zero);
    const totalWidth = this.word.length * LETTER_WIDTH + (hasZero ? 40 : 0);
    area.style.width = `${totalWidth}px`;
    const letters = makeElement(this.document, 'div', 'morpheme-builder__letters');
    for (let index = 0; index < this.word.length; index += 1) {
      const letter = makeElement(this.document, 'button', 'morpheme-builder__letter', this.word[index]);
      letter.type = 'button';
      letter.dataset.morphemeIndex = String(index);
      letter.disabled = this.disabled;
      letter.setAttribute('aria-label', `Буква ${index + 1}: ${this.word[index]}`);
      if (this.ranges.some((range) => rangeContains(range, index))) letter.classList.add('morpheme-builder__letter--marked');
      if (this.preview && rangeContains(this.preview, index)) letter.classList.add('morpheme-builder__letter--preview');
      letters.append(letter);
    }
    area.append(letters, this.renderSvg(this.ranges, false));
    return area;
  }

  renderSvg(ranges, reference) {
    const hasZero = ranges.some((range) => range.zero);
    const svgWidth = this.word.length * LETTER_WIDTH + (hasZero ? 40 : 0);
    const svg = svgElement(this.document, 'svg', {
      viewBox: `0 0 ${svgWidth} ${WORD_HEIGHT}`,
      width: svgWidth,
      height: WORD_HEIGHT,
      class: `morpheme-builder__svg${reference ? ' morpheme-builder__svg--reference' : ''}`,
      'aria-hidden': 'true',
    });
    for (const range of ranges) {
      if (range.zero) {
        const zero = svgElement(this.document, 'text', {
          x: this.word.length * LETTER_WIDTH + 20,
          y: 66,
          'text-anchor': 'middle',
          class: 'morpheme-builder__zero-mark',
        });
        zero.textContent = '∅';
        svg.append(zero);
        continue;
      }
      const x1 = range.start * LETTER_WIDTH + 5;
      const x2 = (range.end + 1) * LETTER_WIDTH - 5;
      const middle = (x1 + x2) / 2;
      let path;
      if (range.type === 'prefix') path = `M ${x1} 18 H ${x2} V 30`;
      else if (range.type === 'root') path = `M ${x1} 29 Q ${middle} 3 ${x2} 29`;
      else if (range.type === 'suffix') path = `M ${x1} 29 L ${middle} 7 L ${x2} 29`;
      else path = `M ${x1} 32 H ${x2} V 94 H ${x1} Z`;
      const element = svgElement(this.document, 'path', {
        d: path,
        class: `morpheme-builder__mark morpheme-builder__mark--${range.type}`,
      });
      const title = svgElement(this.document, 'title');
      title.textContent = `${MORPHEME_LABELS[range.type] ?? range.type}: ${this.word.slice(range.start, range.end + 1)}`;
      element.append(title);
      svg.append(element);
    }
    return svg;
  }

  formatMorphemes(value) {
    try {
      return normalizeMorphemes(value).map((morpheme) => (
        `${MORPHEME_LABELS[morpheme.type]}: «${morpheme.text || '∅'}»`
      )).join(' · ');
    } catch {
      return 'Эталонный разбор недоступен.';
    }
  }

  statusText() {
    if (this.anchor !== null) return `Первая буква выбрана. Нажми последнюю букву для инструмента «${MORPHEME_LABELS[this.activeTool]}».`;
    if (this.ranges.length === 0) return 'Пока морфемы не отмечены. Начни с корня или другого инструмента.';
    return this.isComplete()
      ? 'Все буквы распределены. Можно проверить разбор.'
      : 'Отметь все буквы слова и окончание, включая нулевое, если оно нужно.';
  }

  canShowReference() {
    if (this.options.allowInlineReference === false && !this.referenceVisible) return false;
    return this.options.showCorrectAnswers === true || this.referenceVisible
      || (this.options.mode ?? this.task?.mode) !== 'exam';
  }

  suppressNextClick() {
    this.suppressClick = true;
    if (this.clickResetTimer) clearTimeout(this.clickResetTimer);
    this.clickResetTimer = setTimeout(() => {
      this.suppressClick = false;
      this.clickResetTimer = null;
    }, 0);
  }

  onClick(event) {
    if (this.suppressClick) {
      const letter = event.target?.closest?.('[data-morpheme-index]');
      this.suppressClick = false;
      if (this.clickResetTimer) clearTimeout(this.clickResetTimer);
      this.clickResetTimer = null;
      if (letter) return;
    }
    if (this.disabled) return;
    const tool = event.target?.closest?.('[data-tool]');
    if (tool && this.root.contains(tool)) {
      this.activeTool = tool.dataset.tool;
      this.anchor = null;
      this.preview = null;
      this.render();
      return;
    }
    const action = event.target?.closest?.('[data-action]')?.dataset.action;
    if (action === 'zero-ending') this.addZeroEnding();
    else if (action === 'reset') this.reset();
    else if (action === 'check') this.check();
    else if (action === 'toggle-reference') {
      this.referenceVisible = !this.referenceVisible;
      this.render();
    } else {
      const letter = event.target?.closest?.('[data-morpheme-index]');
      if (letter && this.root.contains(letter)) this.handleLetterClick(Number(letter.dataset.morphemeIndex));
    }
  }

  letterFromEvent(event) {
    let element = event.target;
    if (event.type === 'pointermove' && typeof this.document.elementFromPoint === 'function') {
      element = this.document.elementFromPoint(event.clientX, event.clientY) ?? element;
    }
    const letter = element?.closest?.('[data-morpheme-index]');
    return letter && this.root.contains(letter) ? Number(letter.dataset.morphemeIndex) : null;
  }

  onPointerDown(event) {
    if (this.disabled) return;
    const index = this.letterFromEvent(event);
    if (index === null || index < 0 || index >= this.word.length) return;
    this.drag = { start: index, end: index, moved: false, pointerId: event.pointerId };
    this.preview = this.anchor !== null
      ? {
        type: this.activeTool,
        start: Math.min(this.anchor, index),
        end: Math.max(this.anchor, index),
        zero: false,
      }
      : { type: this.activeTool, start: index, end: index, zero: false };
    this.updatePreview();
    try {
      event.target?.setPointerCapture?.(event.pointerId);
    } catch {
      // Браузер может отклонить захват для синтетического указателя.
    }
  }

  onPointerMove(event) {
    if (!this.drag || this.disabled) return;
    const index = this.letterFromEvent(event);
    if (index === null || index < 0 || index >= this.word.length) return;
    if (index !== this.drag.end) {
      this.drag.moved = true;
      this.anchor = null;
    }
    this.drag.end = index;
    this.preview = {
      type: this.activeTool,
      start: Math.min(this.drag.start, index),
      end: Math.max(this.drag.start, index),
      zero: false,
    };
    this.updatePreview();
  }

  onPointerUp(event) {
    if (!this.drag) return;
    const drag = this.drag;
    this.drag = null;
    this.suppressNextClick();
    try {
      event.target?.releasePointerCapture?.(drag.pointerId);
    } catch {
      // Указатель уже отпущен браузером.
    }
    if (drag.moved) this.commitRange(this.activeTool, Math.min(drag.start, drag.end), Math.max(drag.start, drag.end));
    else this.handleLetterClick(drag.start);
  }

  cancelDrag() {
    this.drag = null;
    this.preview = this.anchor !== null
      ? { type: this.activeTool, start: this.anchor, end: this.anchor, zero: false }
      : null;
    this.updatePreview();
  }

  updatePreview() {
    for (const letter of this.root.querySelectorAll('[data-morpheme-index]')) {
      const index = Number(letter.dataset.morphemeIndex);
      letter.classList.toggle('morpheme-builder__letter--preview', Boolean(this.preview && rangeContains(this.preview, index)));
    }
  }

  handleLetterClick(index) {
    if (this.disabled || !Number.isInteger(index) || index < 0 || index >= this.word.length) return;
    if (this.anchor === null) {
      this.anchor = index;
      this.preview = { type: this.activeTool, start: index, end: index, zero: false };
      this.render();
      return;
    }
    const start = Math.min(this.anchor, index);
    const end = Math.max(this.anchor, index);
    this.commitRange(this.activeTool, start, end);
  }

  commitRange(type, start, end) {
    if (!MORPHEME_TYPE_SET.has(type) || start < 0 || end >= this.word.length || end < start) return;
    this.ranges = this.ranges.filter((range) => {
      if (range.zero) return type !== 'ending';
      if (type === 'ending' && range.type === 'ending') return false;
      return range.end < start || range.start > end;
    });
    this.ranges.push({ type, start, end, zero: false });
    this.ranges.sort((first, second) => first.start - second.start || first.end - second.end);
    this.anchor = null;
    this.preview = null;
    this.result = null;
    this.render();
    this.emitChange();
  }

  addZeroEnding() {
    if (this.disabled) return;
    this.ranges = this.ranges.filter((range) => range.type !== 'ending');
    this.ranges.push({ type: 'ending', start: this.word.length, end: this.word.length - 1, zero: true });
    this.anchor = null;
    this.preview = null;
    this.result = null;
    this.render();
    this.emitChange();
  }

  isComplete() {
    const nonzero = this.ranges.filter((range) => !range.zero).sort((first, second) => first.start - second.start);
    let cursor = 0;
    let hasEnding = false;
    for (const range of nonzero) {
      if (range.start !== cursor || range.end < range.start) return false;
      if (range.type === 'ending') hasEnding = true;
      cursor = range.end + 1;
    }
    if (this.ranges.some((range) => range.zero && range.type === 'ending')) hasEnding = true;
    return cursor === this.word.length && hasEnding;
  }

  getValue() {
    return rangesToMorphemes(this.word, this.ranges);
  }

  getResult() {
    const result = this.result ?? scoreMorphemeAnswers(this.getValue(), this.correctAnswer, this.alternatives);
    return { answer: this.getValue(), ...result };
  }

  check() {
    if (this.disabled) return this.getResult();
    this.result = scoreMorphemeAnswers(this.getValue(), this.correctAnswer, this.alternatives);
    this.referenceVisible = true;
    this.render();
    if (typeof this.options.onCheck === 'function') this.options.onCheck(this.getResult());
    return this.getResult();
  }

  evaluate() {
    return this.check();
  }

  setValue(value, { silent = false } = {}) {
    let ranges;
    if (value && !Array.isArray(value) && Array.isArray(value.ranges)) ranges = value.ranges;
    else if (value && !Array.isArray(value) && Array.isArray(value.morphemes)) ranges = morphemesToRanges(this.word, value.morphemes);
    else if (Array.isArray(value) && value.every((entry) => entry && typeof entry === 'object'
      && entry.start !== undefined && entry.end !== undefined)) ranges = value;
    else ranges = morphemesToRanges(this.word, value ?? []);
    this.ranges = ranges.map((range) => ({ ...range }));
    this.anchor = null;
    this.preview = null;
    this.result = null;
    this.referenceVisible = false;
    this.render();
    if (!silent) this.emitChange();
  }

  setDisabled(disabled) {
    this.disabled = Boolean(disabled);
    this.render();
  }

  showSolution() {
    this.referenceVisible = true;
    this.render();
  }

  reset() {
    this.ranges = [];
    this.anchor = null;
    this.preview = null;
    this.result = null;
    this.referenceVisible = false;
    this.render();
    this.emitChange();
  }

  emitChange() {
    if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
  }

  destroy() {
    if (this.clickResetTimer) clearTimeout(this.clickResetTimer);
    this.clickResetTimer = null;
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('pointerdown', this.handlePointerDown);
    this.root.removeEventListener('pointermove', this.handlePointerMove);
    this.root.removeEventListener('pointerup', this.handlePointerUp);
    this.root.removeEventListener('pointercancel', this.handlePointerCancel);
    this.root.remove();
  }
}

export function createMorphemeBuilder(container, options = {}) {
  return new MorphemeBuilder(container, options);
}

export const MorphemeBuilderWidget = MorphemeBuilder;
export const renderMorphemeBuilder = createMorphemeBuilder;
export default createMorphemeBuilder;

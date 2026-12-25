export const SENTENCE_ROLES = Object.freeze(['subject', 'predicate', 'none']);

export const PARTS_OF_SPEECH = Object.freeze([
  'сущ.',
  'прил.',
  'глаг.',
  'мест.',
  'предл.',
  'союз',
  'нареч.',
  'числ.',
  'част.',
]);

const ROLE_LABELS = Object.freeze({
  subject: 'Подлежащее',
  predicate: 'Сказуемое',
  none: 'Не главный член',
});

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для разметки предложения.');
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

function toInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

/** Извлекает слова без знаков препинания, сохраняя регистр и порядок. */
export function wordsFromSentence(text) {
  return String(text ?? '').match(/[а-яё]+/giu) ?? [];
}

function sentenceList(options, task) {
  const source = options.sentences ?? options.dictation?.sentences ?? task?.dictation?.sentences;
  if (Array.isArray(source) && source.length > 0) {
    return source.map((sentence, index) => ({
      index: toInteger(sentence?.index ?? sentence?.num) ?? index + 1,
      text: String(sentence?.text ?? sentence ?? ''),
    })).filter((sentence) => sentence.text.trim());
  }
  const text = String(options.sentence ?? task?.sentence ?? '');
  if (!text) return [];
  return [{ index: toInteger(options.targetSentenceIndex ?? task?.targetSentenceIndex) ?? 1, text }];
}

/** Нормализует ответ на задание №2 без потери 1-based номера предложения. */
export function normalizeHomogeneousAnswer(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { sentenceIndex: null, wordIndices: [] };
  }
  const sentenceIndex = toInteger(value.sentenceIndex);
  const wordIndices = Array.isArray(value.wordIndices)
    ? [...new Set(value.wordIndices.map(toInteger).filter((index) => index !== null && index >= 0))].sort((a, b) => a - b)
    : [];
  return { sentenceIndex, wordIndices };
}

/** Нормализует разбор №3: роли и части речи должны соответствовать числу токенов. */
export function normalizeSentenceParseAnswer(value, tokenCount) {
  const count = Math.max(0, toInteger(tokenCount) ?? 0);
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const roles = Array.isArray(source.roles) ? source.roles : [];
  const pos = Array.isArray(source.pos) ? source.pos : [];
  return {
    roles: Array.from({ length: count }, (_, index) => {
      const role = typeof roles[index] === 'string' ? roles[index].trim().toLowerCase() : 'none';
      return SENTENCE_ROLES.includes(role) ? role : 'none';
    }),
    pos: Array.from({ length: count }, (_, index) => {
      const part = typeof pos[index] === 'string' ? pos[index].trim().toLowerCase() : '';
      return PARTS_OF_SPEECH.includes(part) ? part : '';
    }),
  };
}

export class SentenceMarkup {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для разметки предложения нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    this.mode = this.options.mode === 'parse' || this.task?.widgetType === 'sentence_parse' ? 'parse' : 'homogeneous';
    this.sentences = sentenceList(this.options, this.task);
    const sourceTokens = this.options.tokens ?? this.task?.tokens;
    const fallbackSentence = this.options.sentence ?? this.task?.sentence
      ?? this.sentences.find((sentence) => sentence.index === this.task?.targetSentenceIndex)?.text
      ?? this.sentences[0]?.text
      ?? '';
    const tokenTexts = Array.isArray(sourceTokens) && sourceTokens.length > 0
      ? sourceTokens.map((token) => String(token?.text ?? token ?? ''))
      : wordsFromSentence(fallbackSentence);
    this.tokens = tokenTexts.filter(Boolean).map((text) => ({ text }));
    if (this.mode === 'parse' && this.tokens.length === 0) {
      throw new TypeError('Для разбора предложения нужны токены или текст предложения.');
    }
    this.selectedSentenceIndex = null;
    this.wordIndices = [];
    this.roles = Array(this.tokens.length).fill('none');
    this.pos = Array(this.tokens.length).fill('');
    this.activeTab = 'roles';
    this.activeRole = 'subject';
    this.activeWordIndex = null;
    this.referenceVisible = this.options.showCorrectAnswers === true;
    this.hintsVisible = this.options.showHints === true;
    this.disabled = false;
    this.handleClick = (event) => this.onClick(event);
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', `sentence-markup sentence-markup--${this.mode} widget`);
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    const initial = this.options.value ?? this.options.initialValue;
    if (initial !== undefined && initial !== null) this.setValue(initial, { silent: true });
    else this.render();
  }

  currentSentence() {
    return this.sentences.find((sentence) => sentence.index === this.selectedSentenceIndex) ?? null;
  }

  currentWords() {
    const sentence = this.currentSentence();
    return sentence ? wordsFromSentence(sentence.text) : [];
  }

  render() {
    const titles = {
      homogeneous: 'Отметь однородные члены предложения',
      parse: 'Разбери предложение',
    };
    const instructions = {
      homogeneous: 'Сначала выбери предложение из диктанта, затем нажимай на однородные члены. Знаки препинания не участвуют в нумерации слов.',
      parse: 'На вкладке «Главные члены» выбирай роль слова. На вкладке «Части речи» нажми слово, затем выбери тег.',
    };
    const header = makeElement(this.document, 'div', 'sentence-markup__header');
    header.append(
      makeElement(this.document, 'h2', 'sentence-markup__title', titles[this.mode]),
      makeElement(this.document, 'p', 'sentence-markup__instruction', instructions[this.mode]),
    );
    const children = [header];
    if (this.mode === 'homogeneous') children.push(this.renderSentencePicker());
    if (this.mode === 'parse') children.push(this.renderTabs());
    children.push(this.renderWords());
    if (this.mode === 'parse' && this.activeTab === 'roles') children.push(this.renderRoleTools());
    if (this.mode === 'parse' && this.activeTab === 'pos') children.push(this.renderPosPanel());
    children.push(this.renderActions());
    if (this.hintsVisible && (this.task?.hints?.length ?? 0) > 0) children.push(this.renderHints());
    if (this.referenceVisible) children.push(this.renderReference());
    this.root.replaceChildren(...children);
  }

  renderSentencePicker() {
    const panel = makeElement(this.document, 'div', 'sentence-markup__sentences');
    panel.setAttribute('aria-label', 'Выбор предложения');
    if (this.sentences.length === 0) {
      panel.append(makeElement(this.document, 'p', 'sentence-markup__empty', 'В тексте нет доступных предложений.'));
      return panel;
    }
    for (const sentence of this.sentences) {
      const selected = sentence.index === this.selectedSentenceIndex;
      const button = makeButton(
        this.document,
        `sentence-markup__sentence secondary-button button--compact${selected ? ' sentence-markup__sentence--active' : ''}`,
        `(${sentence.index}) ${sentence.text}`,
        'select-sentence',
      );
      button.dataset.sentenceIndex = String(sentence.index);
      button.disabled = this.disabled;
      button.setAttribute('aria-pressed', String(selected));
      panel.append(button);
    }
    return panel;
  }

  renderTabs() {
    const tabs = makeElement(this.document, 'div', 'sentence-markup__tabs');
    tabs.setAttribute('role', 'tablist');
    for (const [tab, label] of [['roles', 'Главные члены'], ['pos', 'Части речи']]) {
      const button = makeButton(
        this.document,
        `sentence-markup__tab secondary-button button--compact${this.activeTab === tab ? ' sentence-markup__tab--active' : ''}`,
        label,
        'tab',
      );
      button.dataset.tab = tab;
      button.disabled = this.disabled;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-selected', String(this.activeTab === tab));
      tabs.append(button);
    }
    return tabs;
  }

  renderWords() {
    const words = this.mode === 'parse' ? this.tokens.map((token) => token.text) : this.currentWords();
    const panel = makeElement(this.document, 'div', 'sentence-markup__words');
    if (words.length === 0) {
      panel.append(makeElement(
        this.document,
        'p',
        'sentence-markup__empty',
        this.mode === 'homogeneous' ? 'Выбери предложение выше.' : 'Нет слов для разметки.',
      ));
      return panel;
    }
    words.forEach((word, index) => {
      const selected = this.mode === 'homogeneous' && this.wordIndices.includes(index);
      const isPosActive = this.mode === 'parse' && this.activeTab === 'pos' && this.activeWordIndex === index;
      const role = this.mode === 'parse' ? this.roles[index] : 'none';
      const part = this.mode === 'parse' ? this.pos[index] : '';
      const button = makeElement(
        this.document,
        'button',
        `sentence-markup__word${selected ? ' sentence-markup__word--selected' : ''}${isPosActive ? ' sentence-markup__word--active' : ''}${role !== 'none' ? ` sentence-markup__word--${role}` : ''}`,
      );
      button.type = 'button';
      button.dataset.wordIndex = String(index);
      button.disabled = this.disabled;
      button.setAttribute('aria-pressed', String(selected || isPosActive));
      button.setAttribute('aria-label', `Слово ${index + 1}: ${word}`);
      if (this.mode === 'parse') {
        if (part) button.append(makeElement(this.document, 'span', 'sentence-markup__pos-tag', part));
        if (role === 'subject' || role === 'predicate') {
          button.append(makeElement(this.document, 'span', 'sentence-markup__role-mark', role === 'subject' ? '—' : '='));
        }
      }
      button.append(makeElement(this.document, 'span', 'sentence-markup__word-text', word));
      panel.append(button);
    });
    return panel;
  }

  renderRoleTools() {
    const panel = makeElement(this.document, 'div', 'sentence-markup__role-tools');
    panel.append(makeElement(this.document, 'span', 'sentence-markup__tool-label', 'Роль для нажатия на слово:'));
    for (const role of SENTENCE_ROLES) {
      const button = makeButton(
        this.document,
        `sentence-markup__role-tool secondary-button button--compact${this.activeRole === role ? ' sentence-markup__role-tool--active' : ''}`,
        ROLE_LABELS[role],
        'role-tool',
      );
      button.dataset.role = role;
      button.disabled = this.disabled;
      button.setAttribute('aria-pressed', String(this.activeRole === role));
      panel.append(button);
    }
    return panel;
  }

  renderPosPanel() {
    const panel = makeElement(this.document, 'div', 'sentence-markup__pos-panel');
    panel.append(makeElement(
      this.document,
      'p',
      'sentence-markup__pos-instruction',
      this.activeWordIndex === null
        ? 'Нажми на слово, а затем выбери его часть речи.'
        : `Выбрано слово «${this.tokens[this.activeWordIndex]?.text ?? ''}». Выбери часть речи:`,
    ));
    const tags = makeElement(this.document, 'div', 'sentence-markup__pos-tags');
    for (const part of PARTS_OF_SPEECH) {
      const button = makeButton(this.document, 'secondary-button button--compact', part, 'pos-tag');
      button.dataset.pos = part;
      button.disabled = this.disabled || this.activeWordIndex === null;
      tags.append(button);
    }
    panel.append(tags);
    const clear = makeButton(this.document, 'secondary-button button--compact', 'Снять тег', 'clear-pos');
    clear.disabled = this.disabled || this.activeWordIndex === null;
    panel.append(clear);
    return panel;
  }

  renderActions() {
    const actions = makeElement(this.document, 'div', 'sentence-markup__actions');
    actions.append(makeButton(this.document, 'secondary-button button--compact', 'Сбросить', 'reset'));
    if (this.canShowReference()) {
      actions.append(makeButton(
        this.document,
        'secondary-button button--compact',
        this.referenceVisible ? 'Скрыть эталон' : 'Показать эталон',
        'toggle-reference',
      ));
    }
    if (this.canShowHints()) {
      actions.append(makeButton(
        this.document,
        'secondary-button button--compact',
        this.hintsVisible ? 'Скрыть подсказки' : 'Показать подсказки',
        'toggle-hints',
      ));
    }
    for (const button of actions.querySelectorAll('button')) button.disabled = this.disabled;
    return actions;
  }

  renderHints() {
    const panel = makeElement(this.document, 'section', 'sentence-markup__hints');
    panel.append(makeElement(this.document, 'h3', '', 'Подсказки'));
    const list = makeElement(this.document, 'ol', 'sentence-markup__hint-list');
    for (const hint of this.task.hints) list.append(makeElement(this.document, 'li', '', hint));
    panel.append(list);
    return panel;
  }

  renderReference() {
    const panel = makeElement(this.document, 'section', 'sentence-markup__reference');
    panel.append(makeElement(this.document, 'h3', '', 'Эталонный разбор'));
    if (this.mode === 'homogeneous') {
      const answer = this.task?.correctAnswer ?? {};
      const sentence = this.sentences.find((entry) => entry.index === answer.sentenceIndex);
      panel.append(makeElement(
        this.document,
        'p',
        '',
        `Предложение ${answer.sentenceIndex ?? '—'}: ${sentence?.text ?? ''}`,
      ));
      const words = sentence ? wordsFromSentence(sentence.text) : [];
      panel.append(makeElement(
        this.document,
        'p',
        '',
        `Однородные члены: ${(answer.wordIndices ?? []).map((index) => words[index]).filter(Boolean).join(', ') || 'не указаны'}.`,
      ));
    } else {
      const answer = this.task?.correctAnswer ?? {};
      const list = makeElement(this.document, 'ol', 'sentence-markup__reference-list');
      this.tokens.forEach((token, index) => {
        list.append(makeElement(
          this.document,
          'li',
          '',
          `${token.text}: ${ROLE_LABELS[answer.roles?.[index]] ?? 'роль не указана'}; ${answer.pos?.[index] || 'часть речи не указана'}.`,
        ));
      });
      panel.append(list);
    }
    return panel;
  }

  canShowHints() {
    if ((this.task?.hints?.length ?? 0) === 0) return false;
    if ((this.options.mode ?? this.task?.mode) === 'exam') return false;
    if (this.options.allowInlineHints === false && !this.hintsVisible) return false;
    return true;
  }

  canShowReference() {
    if (this.options.allowInlineReference === false && !this.referenceVisible) return false;
    return this.options.showCorrectAnswers === true || this.referenceVisible
      || (this.options.mode ?? this.task?.mode) !== 'exam';
  }

  onClick(event) {
    if (this.disabled) return;
    const target = event.target;
    const sentence = target?.closest?.('[data-sentence-index]');
    if (sentence && this.root.contains(sentence)) {
      this.selectedSentenceIndex = Number(sentence.dataset.sentenceIndex);
      this.wordIndices = [];
      this.render();
      this.emitChange();
      return;
    }
    const tab = target?.closest?.('[data-tab]');
    if (tab && this.root.contains(tab)) {
      this.activeTab = tab.dataset.tab;
      this.activeWordIndex = null;
      this.render();
      return;
    }
    const roleTool = target?.closest?.('[data-role]');
    if (roleTool && this.root.contains(roleTool)) {
      this.activeRole = roleTool.dataset.role;
      this.render();
      return;
    }
    const posTag = target?.closest?.('[data-pos]');
    if (posTag && this.root.contains(posTag) && this.activeWordIndex !== null) {
      this.pos[this.activeWordIndex] = posTag.dataset.pos;
      this.render();
      this.emitChange();
      return;
    }
    const word = target?.closest?.('[data-word-index]');
    if (word && this.root.contains(word)) {
      const index = Number(word.dataset.wordIndex);
      if (this.mode === 'homogeneous') {
        if (this.wordIndices.includes(index)) this.wordIndices = this.wordIndices.filter((entry) => entry !== index);
        else this.wordIndices.push(index);
        this.wordIndices.sort((first, second) => first - second);
      } else if (this.activeTab === 'roles') {
        this.roles[index] = this.activeRole === 'none'
          ? 'none'
          : (this.roles[index] === this.activeRole ? 'none' : this.activeRole);
      } else {
        this.activeWordIndex = index;
      }
      this.render();
      this.emitChange();
      return;
    }
    const action = target?.closest?.('[data-action]')?.dataset.action;
    if (action === 'reset') this.reset();
    else if (action === 'toggle-reference') {
      if (!this.canShowReference()) return;
      this.referenceVisible = !this.referenceVisible;
      this.render();
    } else if (action === 'toggle-hints') {
      if (!this.canShowHints()) return;
      this.hintsVisible = !this.hintsVisible;
      this.render();
    } else if (action === 'clear-pos' && this.activeWordIndex !== null) {
      this.pos[this.activeWordIndex] = '';
      this.render();
      this.emitChange();
    }
  }

  getValue() {
    if (this.mode === 'homogeneous') {
      return { sentenceIndex: this.selectedSentenceIndex, wordIndices: [...this.wordIndices] };
    }
    return { roles: [...this.roles], pos: [...this.pos] };
  }

  setValue(value, { silent = false } = {}) {
    if (this.mode === 'homogeneous') {
      const answer = normalizeHomogeneousAnswer(value);
      if (answer.sentenceIndex !== null && !this.sentences.some((sentence) => sentence.index === answer.sentenceIndex)) {
        throw new RangeError('Выбранного предложения нет в диктанте.');
      }
      this.selectedSentenceIndex = answer.sentenceIndex;
      const words = this.currentWords();
      this.wordIndices = answer.wordIndices.filter((index) => index < words.length);
    } else {
      const answer = normalizeSentenceParseAnswer(value, this.tokens.length);
      this.roles = answer.roles;
      this.pos = answer.pos;
      this.activeWordIndex = null;
    }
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
    this.selectedSentenceIndex = null;
    this.wordIndices = [];
    this.roles = Array(this.tokens.length).fill('none');
    this.pos = Array(this.tokens.length).fill('');
    this.activeWordIndex = null;
    this.referenceVisible = false;
    this.render();
    this.emitChange();
  }

  emitChange() {
    if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
  }

  destroy() {
    this.root.removeEventListener('click', this.handleClick);
    this.root.remove();
  }
}

export function createSentenceMarkup(container, options = {}) {
  return new SentenceMarkup(container, options);
}

export const SentenceMarkupWidget = SentenceMarkup;
export const renderSentenceMarkup = createSentenceMarkup;
export default createSentenceMarkup;

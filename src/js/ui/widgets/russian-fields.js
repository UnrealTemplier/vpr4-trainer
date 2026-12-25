import { normalizeReadingText } from './text-reader.js';

export const RUSSIAN_WIDGET_TYPES = Object.freeze([
  'dictation_notebook',
  'sentence_homogeneous',
  'sentence_parse',
  'stress_picker',
  'word_picker',
  'rubric_text',
  'rubric_plan',
  'lexical_input',
  'morpheme_builder',
  'morphology_noun',
  'morphology_adj',
  'morphology_verb',
]);

export const MORPHOLOGY_OPTIONS = Object.freeze({
  gender: ['мужской', 'женский', 'средний'],
  adjGender: ['мужской', 'женский', 'средний', 'не определяется'],
  declension: ['1-е', '2-е', '3-е'],
  number: ['единственное', 'множественное'],
  case: ['именительный', 'родительный', 'дательный', 'винительный', 'творительный', 'предложный'],
  tense: ['прошедшее', 'настоящее', 'будущее'],
});

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для поля русского языка.');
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

export function normalizeWordValue(value) {
  return String(value ?? '').trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

/**
 * Разбивает предложение на слова и участки с пунктуацией.
 * Индексы слов нумеруются с нуля, а исходные знаки сохраняются в текстовых участках.
 */
export function tokenizeSentence(text) {
  const source = String(text ?? '');
  const tokens = [];
  let cursor = 0;
  let wordIndex = 0;
  for (const match of source.matchAll(/[а-яё]+/giu)) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', text: source.slice(cursor, match.index) });
    }
    tokens.push({
      type: 'word',
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      index: wordIndex,
    });
    wordIndex += 1;
    cursor = match.index + match[0].length;
  }
  if (cursor < source.length) tokens.push({ type: 'text', text: source.slice(cursor) });
  return tokens;
}

function flattenedSentences(source) {
  if (source === null || source === undefined) return [];
  try {
    return normalizeReadingText(source).sentences;
  } catch {
    return [];
  }
}

/** Находит нужное предложение в тренировочном или экзаменационном тексте. */
export function getTaskSentence(task, sentenceNumber = task?.sentenceNum) {
  if (typeof task?.sentence === 'string' && task.sentence.trim()) return task.sentence;
  const number = Number(sentenceNumber);
  const sources = [task?.readingText, task?.text, task?.context];
  for (const source of sources) {
    const sentences = flattenedSentences(source);
    const target = Number.isInteger(number) && number > 0
      ? sentences.find((sentence) => sentence.number === number)
      : sentences[0];
    if (target?.text) return target.text;
  }
  return '';
}

function sentenceTokens(document, sentence, selectedWords, onSelect, options = {}) {
  const fragment = document.createDocumentFragment();
  const tokens = tokenizeSentence(sentence);
  for (const token of tokens) {
    if (token.type === 'text') {
      fragment.append(document.createTextNode(token.text));
      continue;
    }
    const key = normalizeWordValue(token.text);
    const selected = selectedWords.has(key);
    const button = makeElement(document, 'button', 'word-picker__word morphology-input__word', token.text);
    button.type = 'button';
    button.dataset.wordIndex = String(token.index);
    button.dataset.word = token.text;
    button.disabled = options.disabled === true;
    button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-label', `Выбрать слово «${token.text}»`);
    if (selected) button.classList.add('word-picker__word--selected', 'morphology-input__word--selected');
    if (options.correctWords?.has(key)) button.classList.add('word-picker__word--correct');
    if (/^[^\sа-яё]/iu.test(sentence.slice(token.end))) {
      button.classList.add('word-picker__word--attached', 'morphology-input__word--attached');
    }
    button.addEventListener('click', () => onSelect(token));
    fragment.append(button);
  }
  return fragment;
}

export class WordPicker {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для выбора слова нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    this.sentence = String(this.options.sentence ?? getTaskSentence(this.task) ?? '');
    if (!this.sentence.trim()) throw new TypeError('Для выбора слова нужно предложение.');
    this.correctAnswer = String(this.options.correctAnswer ?? this.task?.correctAnswer ?? '');
    this.selectedWord = '';
    this.referenceVisible = this.options.showCorrectAnswers === true;
    this.disabled = false;
    this.handleClick = (event) => this.onClick(event);
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', 'word-picker widget');
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    const initial = this.options.value ?? this.options.initialValue;
    if (initial !== undefined && initial !== null) this.setValue(initial, { silent: true });
    else this.render();
  }

  render() {
    const header = makeElement(this.document, 'div', 'word-picker__header');
    header.append(
      makeElement(this.document, 'h2', 'word-picker__title', 'Выбери подходящее слово'),
      makeElement(this.document, 'p', 'word-picker__instruction', 'Нажми на слово в предложении. Пунктуацию выбирать не нужно.'),
    );
    const sentence = makeElement(this.document, 'div', 'word-picker__sentence');
    const selected = new Set(this.selectedWord ? [normalizeWordValue(this.selectedWord)] : []);
    const correct = new Set(this.referenceVisible && this.correctAnswer
      ? [normalizeWordValue(this.correctAnswer)]
      : []);
    sentence.append(sentenceTokens(this.document, this.sentence, selected, (token) => {
      this.selectedWord = token.text;
      this.render();
      this.emitChange();
    }, { disabled: this.disabled, correctWords: correct }));
    const actions = makeElement(this.document, 'div', 'word-picker__actions');
    actions.append(
      makeButton(this.document, 'secondary-button button--compact', 'Сбросить', 'reset'),
    );
    if (this.canShowReference()) {
      actions.append(makeButton(
        this.document,
        'secondary-button button--compact',
        this.referenceVisible ? 'Скрыть правильный ответ' : 'Показать правильный ответ',
        'toggle-reference',
      ));
    }
    for (const button of actions.querySelectorAll('button')) button.disabled = this.disabled;
    const status = makeElement(
      this.document,
      'p',
      'word-picker__status',
      this.selectedWord ? `Выбрано слово «${this.selectedWord}».` : 'Пока слово не выбрано.',
    );
    const children = [header, sentence, actions, status];
    if (this.referenceVisible) {
      children.push(makeElement(
        this.document,
        'div',
        'word-picker__reference',
        `Правильный ответ: «${this.correctAnswer}».`,
      ));
    }
    this.root.replaceChildren(...children);
  }

  canShowReference() {
    if (this.options.allowInlineReference === false && !this.referenceVisible) return false;
    return this.options.showCorrectAnswers === true || this.referenceVisible
      || (this.options.mode ?? this.task?.mode) !== 'exam';
  }

  onClick(event) {
    if (this.disabled) return;
    const action = event.target?.closest?.('[data-action]')?.dataset.action;
    if (action === 'reset') this.reset();
    else if (action === 'toggle-reference') {
      this.referenceVisible = !this.referenceVisible;
      this.render();
    }
  }

  getValue() {
    return this.selectedWord || null;
  }

  setValue(value, { silent = false } = {}) {
    const raw = value && typeof value === 'object' ? value.word : value;
    this.selectedWord = String(raw ?? '');
    if (this.selectedWord && !tokenizeSentence(this.sentence).some((token) => (
      token.type === 'word' && normalizeWordValue(token.text) === normalizeWordValue(this.selectedWord)
    ))) {
      throw new RangeError('Выбранного слова нет в этом предложении.');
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
    this.selectedWord = '';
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

function featureSelect(document, field, value, options, disabled, extra = {}) {
  const select = makeElement(document, 'select', 'text-input morphology-input__select');
  select.dataset.morphField = field;
  for (const [key, entry] of Object.entries(extra)) select.dataset[key] = String(entry);
  select.disabled = disabled;
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Выбери…';
  select.append(placeholder);
  for (const option of options) {
    const item = document.createElement('option');
    item.value = option;
    item.textContent = option;
    select.append(item);
  }
  select.value = options.includes(value) ? value : '';
  return select;
}

function featureLabel(document, field, select) {
  const labels = {
    gender: 'Род',
    declension: 'Склонение',
    number: 'Число',
    case: 'Падеж',
    tense: 'Время',
  };
  const label = makeElement(document, 'label', 'morphology-input__feature');
  label.append(makeElement(document, 'span', '', labels[field] ?? field), select);
  return label;
}

function referenceText(kind, answer) {
  if (kind === 'noun') {
    return `Существительные: ${(answer?.allNouns ?? []).join(', ') || 'не указано'}. `
      + `Признаки: ${answer?.gender || '—'}, ${answer?.declension || '—'} склонение, `
      + `${answer?.number || '—'}, ${answer?.case || '—'} падеж.`;
  }
  if (kind === 'adj') {
    return `Словосочетание: «${answer?.phrase || ''}». Признаки: ${answer?.gender || '—'}, `
      + `${answer?.number || '—'}, ${answer?.case || '—'} падеж.`;
  }
  const verbs = (answer?.verbs ?? []).map((verb) => (
    `«${verb.word}» — ${verb.tense || 'время не указано'}, ${verb.number || 'число не указано'}`
  ));
  return verbs.length > 0 ? `Глаголы: ${verbs.join('; ')}.` : 'Глаголы не указаны.';
}

export class MorphologyInput {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для морфологического задания нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    const kinds = { morphology_noun: 'noun', morphology_adj: 'adj', morphology_verb: 'verb' };
    this.kind = this.options.kind ?? kinds[this.task?.widgetType] ?? null;
    if (!['noun', 'adj', 'verb'].includes(this.kind)) throw new TypeError('Неизвестный тип морфологического задания.');
    this.sentence = String(this.options.sentence ?? getTaskSentence(this.task) ?? '');
    if (!this.sentence.trim()) throw new TypeError('Для морфологического задания нужно предложение.');
    this.wordTokens = tokenizeSentence(this.sentence).filter((token) => token.type === 'word');
    this.correctAnswer = this.options.correctAnswer ?? this.task?.correctAnswer ?? {};
    this.nounWords = [];
    this.phraseDraft = '';
    this.phraseManual = true;
    this.phraseIndices = [];
    this.verbEntries = [];
    this.features = { gender: '', declension: '', number: '', case: '' };
    this.referenceVisible = this.options.showCorrectAnswers === true;
    this.disabled = false;
    this.handleClick = (event) => this.onClick(event);
    this.handleInput = (event) => this.onInput(event);
    this.handleChange = (event) => this.onChange(event);
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', `morphology-input morphology-input--${this.kind} widget`);
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('input', this.handleInput);
    this.root.addEventListener('change', this.handleChange);
    const initial = this.options.value ?? this.options.initialValue;
    if (initial !== undefined && initial !== null) this.setValue(initial, { silent: true });
    else this.render();
  }

  selectedWordKeys() {
    if (this.kind === 'noun') return new Set(this.nounWords.map(normalizeWordValue));
    if (this.kind === 'verb') return new Set(this.verbEntries.map((entry) => normalizeWordValue(entry.word)));
    if (this.phraseManual) return new Set();
    return new Set(this.phraseIndices.map((index) => normalizeWordValue(this.wordTokens[index]?.text)));
  }

  currentPhrase() {
    if (this.phraseManual) return this.phraseDraft;
    return this.phraseIndices
      .map((index) => this.wordTokens[index]?.text)
      .filter(Boolean)
      .join(' ');
  }

  render() {
    const titles = {
      noun: 'Выпиши существительные и укажи признаки',
      adj: 'Выбери словосочетание и укажи признаки',
      verb: 'Выпиши глаголы и укажи время и число',
    };
    const instructions = {
      noun: 'Нажми на каждое существительное в предложении. Затем выбери род, склонение, число и падеж целевого слова.',
      adj: 'Нажми на слова словосочетания по порядку или напиши его в поле. Затем выбери грамматические признаки.',
      verb: 'Нажми на каждый глагол. Для каждого выбранного глагола укажи время и число.',
    };
    const header = makeElement(this.document, 'div', 'morphology-input__header');
    header.append(
      makeElement(this.document, 'h2', 'morphology-input__title', titles[this.kind]),
      makeElement(this.document, 'p', 'morphology-input__instruction', instructions[this.kind]),
    );
    const sentence = makeElement(this.document, 'div', 'morphology-input__sentence');
    const selected = this.selectedWordKeys();
    const correct = new Set();
    if (this.referenceVisible && this.kind === 'noun') {
      for (const word of this.correctAnswer?.allNouns ?? []) correct.add(normalizeWordValue(word));
    }
    if (this.referenceVisible && this.kind === 'verb') {
      for (const verb of this.correctAnswer?.verbs ?? []) correct.add(normalizeWordValue(verb.word));
    }
    sentence.append(sentenceTokens(this.document, this.sentence, selected, (token) => this.selectWord(token), {
      disabled: this.disabled,
      correctWords: correct,
    }));
    const children = [header, sentence];
    if (this.kind === 'adj') {
      const label = makeElement(this.document, 'label', 'morphology-input__phrase-label');
      label.append(makeElement(this.document, 'span', '', 'Словосочетание'));
      const input = makeElement(this.document, 'input', 'text-input morphology-input__phrase');
      input.type = 'text';
      input.value = this.currentPhrase();
      input.placeholder = 'Например: широкой рекой';
      input.dataset.morphPhrase = 'true';
      input.disabled = this.disabled;
      label.append(input);
      children.push(label);
    }
    if (this.kind === 'noun' || this.kind === 'adj') children.push(this.renderFeatures());
    if (this.kind === 'verb') children.push(this.renderVerbs());
    const actions = makeElement(this.document, 'div', 'morphology-input__actions');
    actions.append(makeButton(this.document, 'secondary-button button--compact', 'Сбросить', 'reset'));
    if (this.canShowReference()) {
      actions.append(makeButton(
        this.document,
        'secondary-button button--compact',
        this.referenceVisible ? 'Скрыть эталон' : 'Показать эталон',
        'toggle-reference',
      ));
    }
    for (const button of actions.querySelectorAll('button')) button.disabled = this.disabled;
    children.push(actions);
    if (this.referenceVisible) {
      children.push(makeElement(
        this.document,
        'div',
        'morphology-input__reference',
        referenceText(this.kind, this.correctAnswer),
      ));
    }
    this.root.replaceChildren(...children);
  }

  renderFeatures() {
    const panel = makeElement(this.document, 'div', 'morphology-input__features');
    const fields = this.kind === 'noun'
      ? ['gender', 'declension', 'number', 'case']
      : ['gender', 'number', 'case'];
    for (const field of fields) {
      const options = field === 'gender' && this.kind === 'adj'
        ? MORPHOLOGY_OPTIONS.adjGender
        : MORPHOLOGY_OPTIONS[field];
      const select = featureSelect(this.document, field, this.features[field], options, this.disabled);
      panel.append(featureLabel(this.document, field, select));
    }
    return panel;
  }

  renderVerbs() {
    const panel = makeElement(this.document, 'div', 'morphology-input__verbs');
    if (this.verbEntries.length === 0) {
      panel.append(makeElement(this.document, 'p', 'morphology-input__empty', 'Пока глаголы не выбраны.'));
      return panel;
    }
    this.verbEntries.forEach((entry, index) => {
      const row = makeElement(this.document, 'div', 'morphology-input__verb-row');
      row.append(makeElement(this.document, 'strong', 'morphology-input__verb-word', `«${entry.word}»`));
      const tense = featureSelect(this.document, 'tense', entry.tense, MORPHOLOGY_OPTIONS.tense, this.disabled, {
        verbIndex: index,
        verbField: 'tense',
      });
      const number = featureSelect(this.document, 'number', entry.number, MORPHOLOGY_OPTIONS.number, this.disabled, {
        verbIndex: index,
        verbField: 'number',
      });
      row.append(featureLabel(this.document, 'tense', tense), featureLabel(this.document, 'number', number));
      panel.append(row);
    });
    return panel;
  }

  canShowReference() {
    if (this.options.allowInlineReference === false && !this.referenceVisible) return false;
    return this.options.showCorrectAnswers === true || this.referenceVisible
      || (this.options.mode ?? this.task?.mode) !== 'exam';
  }

  selectWord(token) {
    if (this.disabled) return;
    const key = normalizeWordValue(token.text);
    if (this.kind === 'noun') {
      const index = this.nounWords.findIndex((word) => normalizeWordValue(word) === key);
      if (index >= 0) this.nounWords.splice(index, 1);
      else this.nounWords.push(token.text);
    } else if (this.kind === 'verb') {
      const index = this.verbEntries.findIndex((entry) => normalizeWordValue(entry.word) === key);
      if (index >= 0) this.verbEntries.splice(index, 1);
      else this.verbEntries.push({ word: token.text, tense: '', number: '' });
    } else {
      if (this.phraseManual) {
        this.phraseManual = false;
        this.phraseIndices = [];
        this.phraseDraft = '';
      }
      const position = this.phraseIndices.indexOf(token.index);
      if (position >= 0) this.phraseIndices.splice(position, 1);
      else this.phraseIndices.push(token.index);
      this.phraseIndices.sort((first, second) => first - second);
    }
    this.render();
    this.emitChange();
  }

  onClick(event) {
    if (this.disabled) return;
    const action = event.target?.closest?.('[data-action]')?.dataset.action;
    if (action === 'reset') this.reset();
    else if (action === 'toggle-reference') {
      this.referenceVisible = !this.referenceVisible;
      this.render();
    }
  }

  onInput(event) {
    if (this.disabled || !event.target?.dataset?.morphPhrase) return;
    this.phraseDraft = String(event.target.value ?? '');
    this.phraseManual = true;
    this.phraseIndices = [];
    for (const button of this.root.querySelectorAll('.morphology-input__word--selected')) {
      button.classList.remove('morphology-input__word--selected');
      button.setAttribute('aria-pressed', 'false');
    }
    this.emitChange();
  }

  onChange(event) {
    if (this.disabled) return;
    const target = event.target;
    const field = target?.dataset?.morphField;
    if (!field) return;
    if (target.dataset.verbIndex !== undefined) {
      const index = Number(target.dataset.verbIndex);
      const verbField = target.dataset.verbField;
      if (this.verbEntries[index] && ['tense', 'number'].includes(verbField)) {
        this.verbEntries[index][verbField] = target.value;
      }
    } else if (Object.hasOwn(this.features, field)) {
      this.features[field] = target.value;
    }
    this.emitChange();
  }

  getValue() {
    if (this.kind === 'noun') {
      return {
        allNouns: [...this.nounWords],
        gender: this.features.gender,
        declension: this.features.declension,
        number: this.features.number,
        case: this.features.case,
      };
    }
    if (this.kind === 'adj') {
      return {
        phrase: this.currentPhrase(),
        gender: this.features.gender,
        number: this.features.number,
        case: this.features.case,
      };
    }
    return {
      verbs: this.verbEntries.map((entry) => ({
        word: entry.word,
        tense: entry.tense,
        number: entry.number,
      })),
    };
  }

  setValue(value, { silent = false } = {}) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    this.features = { gender: '', declension: '', number: '', case: '' };
    this.nounWords = [];
    this.verbEntries = [];
    this.phraseDraft = '';
    this.phraseIndices = [];
    this.phraseManual = true;
    if (this.kind === 'noun') {
      const nouns = Array.isArray(value) ? value : source.allNouns;
      this.nounWords = Array.isArray(nouns)
        ? nouns.filter((word) => typeof word === 'string' && word.trim()).map((word) => word.trim())
        : [];
      for (const field of Object.keys(this.features)) {
        if (typeof source[field] === 'string') this.features[field] = source[field];
      }
    } else if (this.kind === 'adj') {
      this.phraseDraft = String(typeof value === 'string' ? value : source.phrase ?? '');
      for (const field of ['gender', 'number', 'case']) {
        if (typeof source[field] === 'string') this.features[field] = source[field];
      }
    } else {
      const verbs = Array.isArray(value) ? value : source.verbs;
      this.verbEntries = Array.isArray(verbs)
        ? verbs.filter((entry) => entry && typeof entry.word === 'string' && entry.word.trim()).map((entry) => ({
          word: entry.word.trim(),
          tense: typeof entry.tense === 'string' ? entry.tense : '',
          number: typeof entry.number === 'string' ? entry.number : '',
        }))
        : [];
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
    this.nounWords = [];
    this.verbEntries = [];
    this.phraseDraft = '';
    this.phraseIndices = [];
    this.phraseManual = true;
    this.features = { gender: '', declension: '', number: '', case: '' };
    this.referenceVisible = false;
    this.render();
    this.emitChange();
  }

  emitChange() {
    if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
  }

  destroy() {
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('input', this.handleInput);
    this.root.removeEventListener('change', this.handleChange);
    this.root.remove();
  }
}

export function createWordPicker(container, options = {}) {
  return new WordPicker(container, options);
}

export function createMorphologyInput(container, options = {}) {
  return new MorphologyInput(container, options);
}

export const renderWordPicker = createWordPicker;
export const renderMorphologyInput = createMorphologyInput;

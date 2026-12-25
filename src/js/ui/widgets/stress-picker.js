export const STRESS_VOWELS = Object.freeze(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);

const VOWEL_SET = new Set(STRESS_VOWELS);

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для виджета ударений.');
  }
  return container;
}

function toInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

export function isStressVowel(value) {
  return VOWEL_SET.has(String(value ?? '').toLocaleLowerCase('ru-RU'));
}

export function normalizeStressWords(words) {
  if (!Array.isArray(words) || words.length !== 4) {
    throw new TypeError('Для виджета ударений нужно ровно четыре слова.');
  }
  return words.map((entry, index) => {
    const word = String(entry?.word ?? '');
    if (word.trim() === '') throw new TypeError(`В слове ${index + 1} не указано написание.`);
    const stressIndex = toInteger(entry?.stressIndex ?? entry?.correctIndex ?? entry?.stress);
    if (stressIndex === null || stressIndex < 0 || stressIndex >= word.length
      || !isStressVowel(word[stressIndex])) {
      throw new RangeError(`В слове «${word}» ударная гласная указана неверно.`);
    }
    return {
      word,
      stressIndex,
      hint: String(entry?.hint ?? ''),
    };
  });
}

function expectedIndices(words, correctAnswer) {
  if (Array.isArray(correctAnswer)) {
    if (correctAnswer.length !== 4) throw new TypeError('Для четырёх слов нужно четыре индекса ударения.');
    return correctAnswer.map((value) => toInteger(value));
  }
  return words.map((entry) => entry.stressIndex);
}

export function scoreStressAnswers(answers, wordsOrExpected) {
  const expected = Array.isArray(wordsOrExpected) && wordsOrExpected.every((entry) => (
    entry && typeof entry === 'object' && !Array.isArray(entry)
  ))
    ? wordsOrExpected.map((entry) => toInteger(entry.stressIndex))
    : (Array.isArray(wordsOrExpected) ? wordsOrExpected.map(toInteger) : []);
  const actual = Array.isArray(answers) ? answers.map(toInteger) : [];
  if (expected.length !== 4 || actual.length !== 4 || expected.some((value) => value === null)) {
    return {
      correctCount: 0,
      total: 4,
      points: 0,
      isFullCorrect: false,
      feedback: 'Ответ неверный. Укажи ударную гласную в каждом из четырёх слов.',
    };
  }
  let correctCount = 0;
  for (let index = 0; index < 4; index += 1) {
    if (actual[index] !== null && actual[index] === expected[index]) correctCount += 1;
  }
  const points = correctCount === 4 ? 2 : correctCount === 3 ? 1 : 0;
  const feedback = points === 2
    ? 'Ответ верный: ударения расставлены правильно.'
    : points === 1
      ? 'Частично верно: одно ударение нужно проверить ещё раз.'
      : 'Ответ неверный. Проверь ударные гласные по подсказкам.';
  return { correctCount, total: 4, points, isFullCorrect: points === 2, feedback };
}

function makeElement(document, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export class StressPicker {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для виджета ударений нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    const sourceWords = this.options.words ?? this.task?.words;
    this.words = normalizeStressWords(sourceWords);
    this.expected = expectedIndices(this.words, this.options.correctAnswer ?? this.task?.correctAnswer);
    if (this.expected.some((value) => value === null)
      || this.expected.some((value, index) => !isStressVowel(this.words[index].word[value]))) {
      throw new RangeError('Эталонные индексы ударений не соответствуют словам.');
    }
    this.mode = this.options.mode === 'exam' || this.task?.mode === 'exam' ? 'exam' : 'training';
    this.selections = [null, null, null, null];
    this.result = null;
    this.revealed = false;
    this.referenceVisible = this.options.showCorrectAnswers === true;
    this.hintsVisible = this.options.showHints === true;
    this.disabled = false;
    this.handleClick = (event) => this.onClick(event);
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', 'stress-picker widget');
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    if (this.options.value !== undefined) this.setValue(this.options.value, { silent: true });
    else this.render();
  }

  render() {
    const header = makeElement(this.document, 'div', 'stress-picker__header');
    header.append(
      makeElement(this.document, 'h2', 'stress-picker__title', 'Расставь ударения'),
      makeElement(this.document, 'p', 'stress-picker__instruction', 'Нажми на ударную гласную в каждом из четырёх слов. Букву «ё» тоже можно выбрать.'),
    );

    const grid = makeElement(this.document, 'div', 'stress-picker__grid');
    this.words.forEach((entry, wordIndex) => grid.append(this.renderWordCard(entry, wordIndex)));

    const actions = makeElement(this.document, 'div', 'stress-picker__actions');
    if (this.options.showCheckButton !== false) {
      actions.append(this.makeButton('check', 'Проверить', 'primary-button'));
    }
    actions.append(this.makeButton('reset', 'Сбросить', 'secondary-button'));
    if (this.canShowHints()) {
      actions.append(this.makeButton(
        'toggle-hints',
        this.hintsVisible ? 'Скрыть подсказки' : 'Показать подсказки',
        'secondary-button',
      ));
    }
    if (this.canShowReference()) {
      actions.append(this.makeButton(
        'toggle-reference',
        this.referenceVisible ? 'Скрыть правильные ответы' : 'Показать правильные ответы',
        'secondary-button',
      ));
    }

    const result = makeElement(this.document, 'div', 'stress-picker__result');
    if (this.result) {
      result.classList.add(this.result.isFullCorrect ? 'stress-picker__result--success' : 'stress-picker__result--error');
      result.append(
        makeElement(this.document, 'strong', '', `Верно ударений: ${this.result.correctCount} из 4. Баллы: ${this.result.points} из 2.`),
        makeElement(this.document, 'p', '', this.result.feedback),
      );
    } else {
      const hintText = this.options.showCheckButton === false
        ? 'Выбери ударную гласную в каждом слове.'
        : 'Выбери по одной гласной в каждом слове, затем нажми «Проверить».';
      result.append(makeElement(this.document, 'p', 'stress-picker__empty', hintText));
    }

    const hints = makeElement(this.document, 'section', 'stress-picker__hints');
    hints.hidden = !this.hintsVisible;
    if (this.hintsVisible) {
      hints.append(makeElement(this.document, 'h3', '', 'Подсказки для запоминания'));
      const list = makeElement(this.document, 'ul', 'stress-picker__hint-list');
      this.words.forEach((entry, index) => {
        const item = makeElement(this.document, 'li', 'stress-picker__hint');
        const correctLetter = entry.word[entry.stressIndex];
        item.append(makeElement(this.document, 'strong', '', `Слово ${index + 1}: «${entry.word}»`));
        item.append(makeElement(this.document, 'span', '', entry.hint || `Ударная гласная — «${correctLetter}».`));
        list.append(item);
      });
      hints.append(list);
    }

    this.root.replaceChildren(header, grid, actions, result, hints);
  }

  renderWordCard(entry, wordIndex) {
    const card = makeElement(this.document, 'section', 'stress-picker__word-card');
    card.append(makeElement(this.document, 'h3', 'stress-picker__word-label', `Слово ${wordIndex + 1}`));
    const letters = makeElement(this.document, 'div', 'stress-picker__letters');
    for (let charIndex = 0; charIndex < entry.word.length; charIndex += 1) {
      const letter = entry.word[charIndex];
      if (!isStressVowel(letter)) {
        letters.append(makeElement(this.document, 'span', 'stress-picker__letter stress-picker__letter--plain', letter));
        continue;
      }
      const selected = this.selections[wordIndex] === charIndex;
      const correct = this.expected[wordIndex] === charIndex;
      const button = makeElement(this.document, 'button', 'stress-picker__letter stress-picker__letter--vowel');
      button.type = 'button';
      button.dataset.wordIndex = String(wordIndex);
      button.dataset.charIndex = String(charIndex);
      button.textContent = letter;
      button.disabled = this.disabled;
      button.setAttribute('aria-pressed', String(selected));
      button.setAttribute('aria-label', `Буква «${letter}» в слове «${entry.word}»`);
      if (selected) button.classList.add('stress-picker__letter--selected');
      if (correct && (this.referenceVisible || (this.result && selected))) button.classList.add('stress-picker__letter--correct');
      if (selected && !correct && this.result) button.classList.add('stress-picker__letter--wrong');
      if (selected || (correct && this.referenceVisible)) {
        button.append(makeElement(this.document, 'span', 'stress-picker__accent', '´'));
      }
      letters.append(button);
    }
    card.append(letters);
    return card;
  }

  canShowHints() {
    if (this.mode === 'exam' && !this.revealed) return false;
    if (this.options.allowInlineHints === false && !this.hintsVisible && !this.revealed) return false;
    return true;
  }

  canShowReference() {
    if (this.mode === 'exam' && !this.revealed && this.options.showCorrectAnswers !== true) return false;
    if (this.options.allowInlineReference === false && !this.referenceVisible && !this.revealed) return false;
    return this.revealed || this.mode !== 'exam' || this.options.showCorrectAnswers === true;
  }

  makeButton(action, label, className) {
    const button = makeElement(this.document, 'button', `${className} button--compact`);
    button.type = 'button';
    button.dataset.action = action;
    button.textContent = label;
    button.disabled = this.disabled;
    return button;
  }

  onClick(event) {
    const letter = event.target?.closest?.('[data-word-index][data-char-index]');
    if (letter && this.root.contains(letter) && !this.disabled) {
      const wordIndex = Number(letter.dataset.wordIndex);
      const charIndex = Number(letter.dataset.charIndex);
      if (!Number.isInteger(wordIndex) || !Number.isInteger(charIndex)
        || !this.words[wordIndex] || !isStressVowel(this.words[wordIndex].word[charIndex])) return;
      this.selections[wordIndex] = this.selections[wordIndex] === charIndex ? null : charIndex;
      this.result = null;
      this.revealed = false;
      this.render();
      this.emitChange();
      return;
    }
    const button = event.target?.closest?.('[data-action]');
    if (!button || !this.root.contains(button) || this.disabled) return;
    const action = button.dataset.action;
    if (action === 'check') this.check();
    else if (action === 'reset') this.reset();
    else if (action === 'toggle-hints') {
      if (!this.canShowHints()) return;
      this.hintsVisible = !this.hintsVisible;
      this.render();
    } else if (action === 'toggle-reference') {
      if (!this.canShowReference()) return;
      this.referenceVisible = !this.referenceVisible;
      this.render();
    }
  }

  check() {
    this.result = scoreStressAnswers(this.selections, this.expected);
    this.revealed = true;
    this.referenceVisible = true;
    this.hintsVisible = true;
    this.render();
    if (typeof this.options.onCheck === 'function') this.options.onCheck(this.getResult());
    return this.getResult();
  }

  evaluate() {
    return this.check();
  }

  getValue() {
    return [...this.selections];
  }

  getResult() {
    const score = this.result ?? scoreStressAnswers(this.selections, this.expected);
    return { answers: this.getValue(), ...score };
  }

  setValue(value, { silent = false } = {}) {
    if (!Array.isArray(value) || value.length > 4) {
      throw new TypeError('Ответ ударений должен быть массивом из не более чем четырёх индексов.');
    }
    const next = [null, null, null, null];
    for (let index = 0; index < value.length; index += 1) {
      const charIndex = value[index] === null || value[index] === undefined || value[index] === ''
        ? null
        : toInteger(value[index]);
      if (charIndex !== null && (charIndex < 0 || charIndex >= this.words[index].word.length
        || !isStressVowel(this.words[index].word[charIndex]))) {
        throw new RangeError(`В слове ${index + 1} выбрана несуществующая гласная.`);
      }
      next[index] = charIndex;
    }
    this.selections = next;
    this.result = null;
    this.revealed = false;
    this.render();
    if (!silent) this.emitChange();
  }

  setDisabled(disabled) {
    this.disabled = Boolean(disabled);
    this.render();
  }

  showSolution() {
    this.result = scoreStressAnswers(this.selections, this.expected);
    this.revealed = true;
    this.referenceVisible = true;
    this.hintsVisible = true;
    this.render();
  }

  showHints() {
    this.hintsVisible = true;
    this.render();
  }

  reset() {
    this.selections = [null, null, null, null];
    this.result = null;
    this.revealed = false;
    this.referenceVisible = this.options.showCorrectAnswers === true;
    this.hintsVisible = this.options.showHints === true;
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

export function createStressPicker(container, options = {}) {
  return new StressPicker(container, options);
}

export const StressPickerWidget = StressPicker;
export const renderStressPicker = createStressPicker;
export default createStressPicker;

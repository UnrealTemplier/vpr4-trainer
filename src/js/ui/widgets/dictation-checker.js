import { gradeDictation } from '../../engine/dictation-grader.js';

export const DEFAULT_DICTATION_SCORING = Object.freeze({
  k1: {
    maxPoints: 4,
    bands: [
      { minErrors: 0, maxErrors: 0, points: 4 },
      { minErrors: 1, maxErrors: 2, points: 3 },
      { minErrors: 3, maxErrors: 3, points: 2 },
      { minErrors: 4, maxErrors: 4, points: 1 },
      { minErrors: 5, maxErrors: null, points: 0 },
    ],
  },
  k2: {
    maxPoints: 3,
    bands: [
      { minErrors: 0, maxErrors: 1, points: 3 },
      { minErrors: 2, maxErrors: 2, points: 2 },
      { minErrors: 3, maxErrors: 3, points: 1 },
      { minErrors: 4, maxErrors: null, points: 0 },
    ],
  },
});

const ERROR_LABELS = {
  spelling: 'Орфографическая ошибка',
  punctuation: 'Пунктуационная ошибка',
};

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для проверки диктанта.');
  }
  return container;
}

function normalizeWord(value) {
  return String(value ?? '')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function normalizeRuleText(value) {
  return String(value ?? '').trim().toLocaleLowerCase('ru-RU').replace(/\s+/gu, ' ');
}

function makeRuleKey(prefix, item) {
  const basis = normalizeRuleText(item?.rule ?? item?.fragment ?? item?.word);
  return basis ? `${prefix}:${basis}` : '';
}

function resolveScoringConfig(options) {
  const supplied = options.scoringConfig ?? options.config?.dictationScoring ?? options.config;
  if (supplied?.dictationScoring) return supplied.dictationScoring;
  if (supplied?.k1 && supplied?.k2) return supplied;
  return DEFAULT_DICTATION_SCORING;
}

function normalizeSource(options) {
  const task = options.task ?? (options.id && options.dictation ? options : null);
  const variant = options.variant ?? (!task && options.id && options.dictation ? options : null);
  const dictation = options.dictation
    ?? variant?.dictation
    ?? task?.dictation
    ?? (Array.isArray(options.sentences) ? options : null);
  if (!dictation || !Array.isArray(dictation.sentences) || dictation.sentences.length === 0) {
    throw new TypeError('Для проверки нужен текст диктанта с предложениями.');
  }
  const sentences = dictation.sentences.map((sentence, index) => {
    const text = String(sentence?.text ?? '');
    return {
      index: Number.isInteger(sentence?.index) ? sentence.index : index + 1,
      text,
      chunks: Array.isArray(sentence?.chunks) && sentence.chunks.length > 0
        ? sentence.chunks.map((chunk) => String(chunk))
        : [text],
      orthograms: Array.isArray(sentence?.orthograms) ? sentence.orthograms : [],
      punctograms: Array.isArray(sentence?.punctograms) ? sentence.punctograms : [],
    };
  });
  return { task, variant, dictation, sentences };
}

/**
 * Разбивает предложение на слова и отдельные знаки препинания с исходными позициями.
 * Пробелы не входят в токены, поэтому при отрисовке текст восстанавливается точно.
 */
export function tokenizeDictationSentence(text) {
  const source = String(text ?? '');
  const pattern = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*|[^\p{L}\p{N}\s]+/gu;
  const tokens = [];
  for (const match of source.matchAll(pattern)) {
    tokens.push({
      text: match[0],
      start: match.index,
      end: match.index + match[0].length,
      isWord: /^[\p{L}\p{N}]/u.test(match[0]),
    });
  }
  return tokens;
}

function buildTokenIndex(sentences) {
  const tokens = [];
  const bySentence = [];
  let tokenIndex = 0;
  for (const sentence of sentences) {
    const sentenceTokens = tokenizeDictationSentence(sentence.text).map((token) => ({
      ...token,
      sentenceIndex: sentence.index,
    }));
    for (const token of sentenceTokens) {
      token.tokenIndex = tokenIndex;
      tokenIndex += 1;
    }
    tokens.push(...sentenceTokens);
    bySentence.push({ sentence, tokens: sentenceTokens });
  }
  return { tokens, bySentence };
}

function buildRules(sentences, bySentence) {
  const ruleByToken = new Map();
  const ruleItems = [];
  for (const { sentence, tokens } of bySentence) {
    for (const orthogram of sentence.orthograms) {
      const word = normalizeWord(orthogram?.word);
      const ruleKey = makeRuleKey('orthogram', orthogram);
      ruleItems.push({
        type: 'spelling',
        sentenceIndex: sentence.index,
        fragment: String(orthogram?.word ?? ''),
        rule: String(orthogram?.rule ?? ''),
        ruleKey,
      });
      if (!word) continue;
      for (const token of tokens) {
        if (!token.isWord || normalizeWord(token.text) !== word || ruleByToken.has(token.tokenIndex)) continue;
        ruleByToken.set(token.tokenIndex, {
          type: 'spelling',
          ruleKey,
          note: String(orthogram?.rule ?? ''),
        });
      }
    }
    for (const punctogram of sentence.punctograms) {
      const fragment = String(punctogram?.fragment ?? '');
      const ruleKey = makeRuleKey('punctogram', punctogram);
      ruleItems.push({
        type: 'punctuation',
        sentenceIndex: sentence.index,
        fragment,
        rule: String(punctogram?.rule ?? ''),
        ruleKey,
      });
      if (!fragment) continue;
      const start = sentence.text.indexOf(fragment);
      if (start < 0) continue;
      const end = start + fragment.length;
      for (const token of tokens) {
        if (token.isWord || token.start < start || token.end > end || ruleByToken.has(token.tokenIndex)) continue;
        ruleByToken.set(token.tokenIndex, {
          type: 'punctuation',
          ruleKey,
          note: String(punctogram?.rule ?? ''),
        });
      }
    }
  }
  return { ruleByToken, ruleItems };
}

function makeCheckbox(document, setting, label, checked) {
  const wrapper = document.createElement('label');
  wrapper.className = 'dictation-checker__toggle';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.dataset.setting = setting;
  const text = document.createElement('span');
  text.textContent = label;
  wrapper.append(input, text);
  return wrapper;
}

export class DictationChecker {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для проверки диктанта нужен DOM-документ.');
    this.options = options ?? {};
    const source = normalizeSource(this.options);
    this.task = source.task;
    this.variant = source.variant;
    this.dictation = source.dictation;
    this.sentences = source.sentences;
    this.scoringConfig = resolveScoringConfig(this.options);
    const indexed = buildTokenIndex(this.sentences);
    this.tokens = indexed.tokens;
    this.tokensBySentence = indexed.bySentence;
    this.tokenByIndex = new Map(this.tokens.map((token) => [token.tokenIndex, token]));
    const rules = buildRules(this.sentences, this.tokensBySentence);
    this.ruleByToken = rules.ruleByToken;
    this.ruleItems = rules.ruleItems;
    this.errors = new Map();
    this.showOrthograms = this.options.showOrthograms !== false;
    this.showPunctograms = this.options.showPunctograms !== false;
    this.showRules = this.options.showRules !== false;
    this.menuTokenIndex = null;
    this.draftNote = '';
    this.justOpenedMenu = false;
    this.comment = String(this.options.comment ?? '');
    this.handleClick = (event) => this.onClick(event);
    this.handleInput = (event) => this.onInput(event);
    this.handleChange = (event) => this.onChange(event);
    this.handleDocumentKeydown = (event) => this.onDocumentKeydown(event);
    this.handleDocumentClick = (event) => this.onDocumentClick(event);
    this.container.replaceChildren();
    this.root = this.document.createElement('div');
    this.root.className = 'dictation-checker widget';
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('input', this.handleInput);
    this.root.addEventListener('change', this.handleChange);
    this.document.addEventListener?.('keydown', this.handleDocumentKeydown);
    this.document.addEventListener?.('click', this.handleDocumentClick);
    this.render();
    if (Array.isArray(this.options.errors)) this.setErrors(this.options.errors, { silent: true });
  }

  render() {
    const toolbar = this.document.createElement('div');
    toolbar.className = 'dictation-checker__toolbar';
    toolbar.append(
      makeCheckbox(this.document, 'showOrthograms', 'Подсветить орфограммы', this.showOrthograms),
      makeCheckbox(this.document, 'showPunctograms', 'Подсветить пунктограммы', this.showPunctograms),
      makeCheckbox(this.document, 'showRules', 'Показывать подсказки правил', this.showRules),
    );

    const textPanel = this.document.createElement('div');
    textPanel.className = 'dictation-checker__text';
    textPanel.setAttribute('aria-label', 'Эталонный текст диктанта');
    let activeMenuElement = null;
    for (const { sentence, tokens } of this.tokensBySentence) {
      const sentenceElement = this.document.createElement('section');
      sentenceElement.className = 'dictation-checker__sentence';
      sentenceElement.dataset.sentenceIndex = String(sentence.index);
      const number = this.document.createElement('div');
      number.className = 'dictation-checker__sentence-number';
      number.textContent = `Предложение ${sentence.index}`;
      const sentenceText = this.document.createElement('div');
      sentenceText.className = 'dictation-checker__sentence-text';
      let cursor = 0;
      for (const token of tokens) {
        if (token.start > cursor) {
          sentenceText.append(this.document.createTextNode(sentence.text.slice(cursor, token.start)));
        }
        sentenceText.append(this.makeTokenButton(token));
        cursor = token.end;
      }
      if (cursor < sentence.text.length) {
        sentenceText.append(this.document.createTextNode(sentence.text.slice(cursor)));
      }
      sentenceElement.append(number, sentenceText);
      if (this.menuTokenIndex !== null && tokens.some((token) => token.tokenIndex === this.menuTokenIndex)) {
        activeMenuElement = this.renderMenu();
        sentenceElement.append(activeMenuElement);
      }
      textPanel.append(sentenceElement);
    }

    const rulesPanel = this.renderRules();
    const scorePanel = this.renderScore();
    this.root.replaceChildren(toolbar, textPanel, rulesPanel, scorePanel);
    if (activeMenuElement) {
      const firstButton = activeMenuElement.querySelector?.('button:not(:disabled)')
        ?? activeMenuElement.querySelector?.('button');
      firstButton?.focus?.();
    }
  }

  makeTokenButton(token) {
    const button = this.document.createElement('button');
    button.type = 'button';
    button.className = 'dictation-checker__token';
    if (!token.isWord) button.classList.add('dictation-checker__token--punct');
    const rule = this.ruleByToken.get(token.tokenIndex);
    if (rule?.type === 'spelling' && this.showOrthograms) {
      button.classList.add('dictation-checker__token--orthogram');
    }
    if (rule?.type === 'punctuation' && this.showPunctograms) {
      button.classList.add('dictation-checker__token--punctogram');
    }
    const error = this.errors.get(token.tokenIndex);
    if (error) {
      button.classList.add(`dictation-checker__token--${error.type}`);
      if (error.isRepeated) button.classList.add('dictation-checker__token--repeated');
    }
    button.dataset.tokenIndex = String(token.tokenIndex);
    button.textContent = token.text;
    button.setAttribute('aria-pressed', String(Boolean(error)));
    button.setAttribute('aria-label', `${token.isWord ? 'Слово' : 'Знак препинания'} «${token.text}»`);
    if (rule?.note) button.title = rule.note;
    return button;
  }

  renderRules() {
    const panel = this.document.createElement('section');
    panel.className = 'dictation-checker__rules';
    panel.hidden = !this.showRules;
    const title = this.document.createElement('h3');
    title.textContent = 'Правила для разбора';
    panel.append(title);
    const visibleItems = this.ruleItems.filter((item) => (
      (item.type === 'spelling' && this.showOrthograms)
      || (item.type === 'punctuation' && this.showPunctograms)
    ));
    if (visibleItems.length === 0) {
      const empty = this.document.createElement('p');
      empty.className = 'dictation-checker__empty';
      empty.textContent = 'Включите подсветку орфограмм или пунктограмм, чтобы увидеть правила.';
      panel.append(empty);
      return panel;
    }
    const list = this.document.createElement('ul');
    list.className = 'dictation-checker__rules-list';
    for (const item of visibleItems) {
      const entry = this.document.createElement('li');
      entry.className = `dictation-checker__rule dictation-checker__rule--${item.type}`;
      const fragment = this.document.createElement('strong');
      fragment.textContent = item.fragment || 'Контрольный фрагмент';
      const rule = this.document.createElement('span');
      rule.textContent = item.rule || 'Правило не указано в банке.';
      entry.append(fragment, rule);
      list.append(entry);
    }
    panel.append(list);
    return panel;
  }

  renderScore() {
    const panel = this.document.createElement('section');
    panel.className = 'dictation-checker__score-panel';
    const score = this.getScore();
    const scores = this.document.createElement('div');
    scores.className = 'dictation-checker__scores';
    for (const [label, value, max] of [
      ['К1', score.k1, 4],
      ['К2', score.k2, 3],
      ['Итого', score.total, score.maxTotal],
    ]) {
      const card = this.document.createElement('div');
      card.className = 'dictation-checker__score';
      const labelElement = this.document.createElement('span');
      labelElement.textContent = label;
      const valueElement = this.document.createElement('strong');
      valueElement.textContent = `${value} из ${max}`;
      card.append(labelElement, valueElement);
      scores.append(card);
    }
    panel.append(scores);
    const explanation = this.document.createElement('p');
    explanation.className = 'dictation-checker__score-note';
    explanation.textContent = `Учтено орфографических ошибок: ${score.spellingErrors}; пунктуационных: ${score.punctuationErrors}. Повторных отметок без дополнительного штрафа: ${score.repeatedIgnored}.`;
    panel.append(explanation);

    const errorsTitle = this.document.createElement('h3');
    errorsTitle.textContent = 'Отмеченные ошибки';
    panel.append(errorsTitle);
    const errors = this.getErrors();
    if (errors.length === 0) {
      const empty = this.document.createElement('p');
      empty.className = 'dictation-checker__empty';
      empty.textContent = 'Нажмите на слово или знак препинания в тексте, чтобы отметить ошибку.';
      panel.append(empty);
    } else {
      const list = this.document.createElement('ul');
      list.className = 'dictation-checker__error-list';
      for (const error of errors) {
        const token = this.tokenByIndex.get(error.tokenIndex);
        const rule = this.ruleByToken.get(error.tokenIndex);
        const entry = this.document.createElement('li');
        entry.className = `dictation-checker__error dictation-checker__error--${error.type}`;
        const label = this.document.createElement('strong');
        label.textContent = `«${token?.text ?? error.tokenIndex}» — ${ERROR_LABELS[error.type]}`;
        const note = this.document.createElement('span');
        note.textContent = `${error.isRepeated ? 'Повторяющаяся отметка. ' : ''}${error.note || rule?.note || 'Добавьте пояснение в примечании.'}`;
        entry.append(label, note);
        list.append(entry);
      }
      panel.append(list);
    }

    const commentLabel = this.document.createElement('label');
    commentLabel.className = 'dictation-checker__comment-label';
    commentLabel.textContent = 'Комментарий родителя (необязательно)';
    const comment = this.document.createElement('textarea');
    comment.className = 'text-input dictation-checker__comment';
    comment.rows = 3;
    comment.value = this.comment;
    comment.dataset.action = 'comment';
    comment.placeholder = 'Напишите короткий комментарий к работе.';
    commentLabel.append(comment);
    panel.append(commentLabel);
    return panel;
  }

  renderMenu() {
    const token = this.tokenByIndex.get(this.menuTokenIndex);
    if (!token) return this.document.createElement('div');
    const existing = this.errors.get(token.tokenIndex);
    const rule = this.ruleByToken.get(token.tokenIndex);
    const menu = this.document.createElement('section');
    menu.className = 'dictation-checker__menu';
    menu.setAttribute('aria-label', 'Отметка ошибки');
    const title = this.document.createElement('strong');
    title.textContent = `Отметка для «${token.text}»`;
    menu.append(title);
    const actions = this.document.createElement('div');
    actions.className = 'dictation-checker__menu-actions';
    for (const [action, label] of [
      ['spelling', 'Орфографическая ошибка'],
      ['punctuation', 'Пунктуационная ошибка'],
      ['repeated', 'Повторяющаяся / однотипная'],
      ['remove', 'Снять отметку'],
    ]) {
      const button = this.document.createElement('button');
      button.type = 'button';
      button.className = action === 'remove' ? 'secondary-button button--compact' : 'primary-button button--compact';
      button.dataset.mark = action;
      button.textContent = label;
      button.disabled = action === 'remove' && !existing;
      actions.append(button);
    }
    menu.append(actions);
    const noteLabel = this.document.createElement('label');
    noteLabel.className = 'dictation-checker__note-label';
    noteLabel.textContent = 'Примечание к отметке';
    const note = this.document.createElement('input');
    note.type = 'text';
    note.className = 'text-input';
    note.value = this.draftNote;
    note.dataset.action = 'note';
    note.placeholder = rule?.note || 'Например, безударная гласная в корне.';
    noteLabel.append(note);
    menu.append(noteLabel);
    const close = this.document.createElement('button');
    close.type = 'button';
    close.className = 'secondary-button button--compact';
    close.dataset.action = 'close-menu';
    close.textContent = 'Закрыть';
    menu.append(close);
    return menu;
  }

  onClick(event) {
    const mark = event.target?.closest?.('[data-mark]');
    if (mark && this.root.contains(mark)) {
      this.applyMark(mark.dataset.mark);
      return;
    }
    const close = event.target?.closest?.('[data-action="close-menu"]');
    if (close && this.root.contains(close)) {
      this.closeMenu({ restoreFocus: true });
      return;
    }
    const tokenButton = event.target?.closest?.('[data-token-index]');
    if (tokenButton && this.root.contains(tokenButton)) {
      this.openMenu(Number(tokenButton.dataset.tokenIndex));
    }
  }

  onDocumentKeydown(event) {
    if (this.menuTokenIndex === null) return;
    if (event?.key === 'Escape') {
      event.preventDefault?.();
      this.closeMenu({ restoreFocus: true });
    }
  }

  onDocumentClick(event) {
    if (this.menuTokenIndex === null) return;
    if (this.justOpenedMenu) {
      this.justOpenedMenu = false;
      return;
    }
    const target = event?.target;
    if (target?.closest?.('.dictation-checker__menu') || target?.closest?.('[data-token-index]')) return;
    this.closeMenu({ restoreFocus: true });
  }

  focusToken(tokenIndex) {
    if (!Number.isInteger(tokenIndex)) return;
    const tokenButton = this.root.querySelector?.(`[data-token-index="${tokenIndex}"]`);
    tokenButton?.focus?.();
  }

  closeMenu({ restoreFocus = false } = {}) {
    if (this.menuTokenIndex === null) return;
    const previousIndex = this.menuTokenIndex;
    this.menuTokenIndex = null;
    this.draftNote = '';
    this.justOpenedMenu = false;
    this.render();
    if (restoreFocus) this.focusToken(previousIndex);
  }

  onInput(event) {
    if (event.target?.dataset?.action === 'note') this.draftNote = event.target.value;
    if (event.target?.dataset?.action === 'comment') {
      this.comment = event.target.value;
      this.emitChange();
    }
  }

  onChange(event) {
    const setting = event.target?.dataset?.setting;
    if (setting && Object.hasOwn(this, setting)) {
      this[setting] = event.target.checked === true;
      this.render();
      return;
    }
    if (event.target?.dataset?.action === 'note') this.draftNote = event.target.value;
    if (event.target?.dataset?.action === 'comment') {
      this.comment = event.target.value;
      this.emitChange();
    }
  }

  openMenu(tokenIndex) {
    if (!this.tokenByIndex.has(tokenIndex)) return;
    this.menuTokenIndex = tokenIndex;
    this.draftNote = this.errors.get(tokenIndex)?.note ?? '';
    this.justOpenedMenu = true;
    this.render();
  }

  applyMark(action) {
    const tokenIndex = this.menuTokenIndex;
    const token = this.tokenByIndex.get(tokenIndex);
    if (!token) return;
    if (action === 'remove') {
      this.errors.delete(tokenIndex);
      this.menuTokenIndex = null;
      this.draftNote = '';
      this.justOpenedMenu = false;
      this.render();
      this.focusToken(tokenIndex);
      this.emitChange();
      return;
    }
    if (!['spelling', 'punctuation', 'repeated'].includes(action)) return;
    const existing = this.errors.get(tokenIndex);
    const rule = this.ruleByToken.get(tokenIndex);
    const type = action === 'spelling' || action === 'punctuation'
      ? action
      : (existing?.type ?? rule?.type ?? (token.isWord ? 'spelling' : 'punctuation'));
    const note = this.draftNote.trim() || rule?.note || existing?.note || '';
    this.errors.set(tokenIndex, {
      id: existing?.id ?? `dictation-error-${tokenIndex}`,
      tokenIndex,
      tokenText: token.text,
      sentenceIndex: token.sentenceIndex,
      type,
      isRepeated: action === 'repeated',
      ruleKey: rule?.ruleKey ?? existing?.ruleKey ?? '',
      note,
    });
    this.menuTokenIndex = null;
    this.draftNote = '';
    this.justOpenedMenu = false;
    this.render();
    this.focusToken(tokenIndex);
    this.emitChange();
  }

  setError(tokenIndex, type, isRepeated = false, note = '') {
    const token = this.tokenByIndex.get(tokenIndex);
    if (!token) throw new RangeError('Такого токена в тексте диктанта нет.');
    if (!Object.hasOwn(ERROR_LABELS, type)) throw new RangeError('Неизвестный тип ошибки диктанта.');
    const rule = this.ruleByToken.get(tokenIndex);
    const existing = this.errors.get(tokenIndex);
    this.errors.set(tokenIndex, {
      id: existing?.id ?? `dictation-error-${tokenIndex}`,
      tokenIndex,
      tokenText: token.text,
      sentenceIndex: token.sentenceIndex,
      type,
      isRepeated: isRepeated === true,
      ruleKey: rule?.ruleKey ?? existing?.ruleKey ?? '',
      note: String(note ?? '') || rule?.note || existing?.note || '',
    });
    this.render();
    this.emitChange();
  }

  removeError(tokenIndex) {
    this.errors.delete(tokenIndex);
    if (this.menuTokenIndex === tokenIndex) this.menuTokenIndex = null;
    this.render();
    this.emitChange();
  }

  clearErrors() {
    this.errors.clear();
    this.menuTokenIndex = null;
    this.draftNote = '';
    this.render();
    this.emitChange();
  }

  setErrors(errors, { silent = false } = {}) {
    if (!Array.isArray(errors)) throw new TypeError('Отметки диктанта должны быть массивом.');
    const next = new Map();
    for (const error of errors) {
      const tokenIndex = Number(error?.tokenIndex);
      if (!Number.isInteger(tokenIndex) || !this.tokenByIndex.has(tokenIndex)) {
        throw new RangeError('В отметках диктанта есть несуществующий токен.');
      }
      if (!Object.hasOwn(ERROR_LABELS, error?.type)) {
        throw new RangeError('В отметках диктанта есть неизвестный тип ошибки.');
      }
      const token = this.tokenByIndex.get(tokenIndex);
      next.set(tokenIndex, {
        id: String(error.id ?? `dictation-error-${tokenIndex}`),
        tokenIndex,
        tokenText: typeof error.tokenText === 'string' && error.tokenText ? error.tokenText : token.text,
        sentenceIndex: Number.isInteger(error.sentenceIndex) ? error.sentenceIndex : token.sentenceIndex,
        type: error.type,
        isRepeated: error.isRepeated === true,
        ruleKey: String(error.ruleKey ?? ''),
        note: String(error.note ?? ''),
      });
    }
    this.errors = next;
    this.menuTokenIndex = null;
    this.draftNote = '';
    this.render();
    if (!silent) this.emitChange();
  }

  getErrors() {
    return [...this.errors.values()]
      .sort((first, second) => first.tokenIndex - second.tokenIndex)
      .map((error) => ({ ...error }));
  }

  getScore() {
    return gradeDictation(this.getErrors(), this.scoringConfig);
  }

  getResult() {
    return {
      errors: this.getErrors(),
      ...this.getScore(),
      comment: this.comment.trim(),
    };
  }

  getValue() {
    return this.getResult();
  }

  setComment(comment) {
    this.comment = String(comment ?? '');
    const field = this.root.querySelector('[data-action="comment"]');
    if (field) field.value = this.comment;
    this.emitChange();
  }

  emitChange() {
    if (typeof this.options.onChange === 'function') this.options.onChange(this.getResult());
  }

  destroy() {
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('input', this.handleInput);
    this.root.removeEventListener('change', this.handleChange);
    this.document.removeEventListener?.('keydown', this.handleDocumentKeydown);
    this.document.removeEventListener?.('click', this.handleDocumentClick);
    this.root.remove();
    this.menuTokenIndex = null;
    this.justOpenedMenu = false;
  }
}

export function createDictationChecker(container, options = {}) {
  return new DictationChecker(container, options);
}

export const DictationCheckerWidget = DictationChecker;
export const renderDictationChecker = createDictationChecker;
export default createDictationChecker;

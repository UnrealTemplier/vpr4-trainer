function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для виджета чтения.');
  }
  return container;
}

function makeElement(document, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function isNode(value) {
  return Boolean(value && typeof value === 'object' && Number.isInteger(value.nodeType));
}

function sentenceText(value) {
  if (typeof value === 'string') return value;
  return String(value?.text ?? value?.sentence ?? value?.content ?? '');
}

function sentenceNumber(value, position) {
  const candidate = value && typeof value === 'object' ? value.num ?? value.index : null;
  if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0) return candidate;
  if (typeof candidate === 'string' && /^\d+$/.test(candidate.trim())) {
    const number = Number(candidate.trim());
    if (number > 0) return number;
  }
  return position + 1;
}

function splitText(source) {
  const matches = source.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/gu) ?? [];
  return matches.map((part) => part.trim()).filter(Boolean);
}

/**
 * Преобразует paragraphs/sentences банка в плоский список с уникальными номерами.
 * Номер предложения сохраняется в поле number, а key используется для отметок маркера.
 */
export function normalizeReadingText(source) {
  let rawParagraphs;
  if (typeof source === 'string') {
    rawParagraphs = [splitText(source)];
  } else if (Array.isArray(source)) {
    rawParagraphs = source.length > 0 && Array.isArray(source[0]) ? source : [source];
  } else if (Array.isArray(source?.paragraphs)) {
    rawParagraphs = source.paragraphs;
  } else if (Array.isArray(source?.sentences)) {
    rawParagraphs = [source.sentences];
  } else if (source && (source.text || source.sentence)) {
    rawParagraphs = [[source]];
  } else {
    throw new TypeError('Для чтения нужен текст с предложениями или абзацами.');
  }

  const usedKeys = new Set();
  const sentences = [];
  const paragraphs = rawParagraphs.map((rawParagraph, paragraphIndex) => {
    const rawSentences = Array.isArray(rawParagraph)
      ? rawParagraph
      : (Array.isArray(rawParagraph?.sentences) ? rawParagraph.sentences : [rawParagraph]);
    const paragraphSentences = rawSentences.map((rawSentence, localIndex) => {
      const position = sentences.length;
      const text = sentenceText(rawSentence).trim();
      if (!text) throw new TypeError('В тексте есть пустое предложение.');
      let number = sentenceNumber(rawSentence, position);
      let key = String(number);
      if (usedKeys.has(key)) {
        number = position + 1;
        key = String(number);
        while (usedKeys.has(key)) {
          number += 1;
          key = String(number);
        }
      }
      usedKeys.add(key);
      const sentence = {
        key,
        number,
        num: number,
        text,
        paragraphIndex,
        sentenceIndex: localIndex,
      };
      sentences.push(sentence);
      return sentence;
    });
    return { index: paragraphIndex, sentences: paragraphSentences };
  });
  return { paragraphs, sentences };
}

function extractSource(options) {
  const candidates = [
    options.readingText,
    options.text,
    options.task?.readingText,
    options.variant?.readingText,
    options.task?.text,
    options.variant?.text,
    options.paragraphs ? { paragraphs: options.paragraphs } : null,
    options.sentences ? { sentences: options.sentences } : null,
  ];
  return candidates.find((candidate) => candidate !== null && candidate !== undefined);
}

function normalizeTasks(tasks) {
  if (!tasks) return [];
  const entries = Array.isArray(tasks)
    ? tasks.map((task, index) => [task?.id ?? task?.taskId ?? `task-${index + 1}`, task])
    : Object.entries(tasks);
  return entries.map(([id, task], index) => ({
    id: String(id ?? `task-${index + 1}`),
    title: String(task?.title ?? task?.prompt ?? `Задание ${index + 1}`),
    content: task?.content ?? task?.task ?? null,
    task,
  }));
}

function resolveTaskHost(host, document) {
  if (!host) return null;
  if (typeof host === 'string') return document.querySelector(host);
  if (isNode(host)) return host;
  throw new TypeError('Область заданий должна быть DOM-узлом или селектором.');
}

export class TextReader {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для виджета чтения нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    const source = extractSource(this.options);
    const normalized = normalizeReadingText(source);
    this.paragraphs = normalized.paragraphs;
    this.sentences = normalized.sentences;
    this.sentenceByKey = new Map(this.sentences.map((sentence) => [sentence.key, sentence]));
    this.tasks = normalizeTasks(this.options.tasks);
    this.activeTaskId = this.tasks[0]?.id ?? null;
    this.taskHost = resolveTaskHost(this.options.taskHost, this.document);
    this.highlights = new Set();
    this.textVisible = this.options.showText === true;
    this.narrow = false;
    this.disabled = false;
    this.resizeObserver = null;
    this.handleClick = (event) => this.onClick(event);
    this.handleResize = () => this.updateLayout();
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', 'text-reader widget');
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    this.render();
    const initialHighlights = this.options.highlights ?? this.options.initialHighlights ?? [];
    if (initialHighlights.length > 0) this.setHighlights(initialHighlights, { silent: true });
    this.updateLayout();
    this.observeLayout();
  }

  hasTaskArea() {
    return this.tasks.length > 0 || Boolean(this.taskHost) || Boolean(this.task)
      || Boolean(this.options.prompt);
  }

  render() {
    const toggle = makeElement(this.document, 'button', 'text-reader__toggle secondary-button button--compact');
    toggle.type = 'button';
    toggle.dataset.action = 'toggle-text';
    toggle.textContent = this.textVisible ? 'Скрыть текст' : 'Показать текст';
    toggle.setAttribute('aria-expanded', String(this.textVisible));

    const layout = makeElement(this.document, 'div', 'text-reader__layout');
    const textPanel = this.renderTextPanel();
    layout.append(textPanel);
    let tasksPanel = null;
    if (this.hasTaskArea()) {
      tasksPanel = this.renderTasksPanel();
      layout.append(tasksPanel);
    }
    this.root.classList.toggle('text-reader--single', !this.hasTaskArea());
    this.root.replaceChildren(toggle, layout);
    this.toggle = toggle;
    this.textPanel = textPanel;
    this.tasksPanel = tasksPanel;
    this.updateLayout();
  }

  renderTextPanel() {
    const panel = makeElement(this.document, 'section', 'text-reader__text-panel');
    panel.setAttribute('aria-label', 'Текст для чтения');
    const header = makeElement(this.document, 'div', 'text-reader__text-header');
    header.append(
      makeElement(
        this.document,
        'h2',
        'text-reader__title',
        this.options.title ?? this.options.readingText?.title ?? this.task?.readingText?.title ?? this.task?.title ?? 'Текст для чтения',
      ),
      makeElement(this.document, 'p', 'text-reader__instruction', 'Нажми «Выделить» возле важного предложения. Выделение сохранится до конца сессии.'),
    );
    panel.append(header);
    const paragraphs = makeElement(this.document, 'div', 'text-reader__paragraphs');
    for (const paragraph of this.paragraphs) {
      const paragraphElement = makeElement(this.document, 'div', 'text-reader__paragraph');
      for (const sentence of paragraph.sentences) {
        const highlighted = this.highlights.has(sentence.key);
        const article = makeElement(this.document, 'article', 'text-reader__sentence');
        if (highlighted) article.classList.add('text-reader__sentence--highlighted');
        article.dataset.sentenceKey = sentence.key;
        article.append(makeElement(this.document, 'span', 'text-reader__sentence-number', `(${sentence.number})`));
        article.append(makeElement(this.document, 'p', 'text-reader__sentence-text', sentence.text));
        const marker = makeElement(
          this.document,
          'button',
          'text-reader__marker secondary-button button--compact',
          highlighted ? 'Снять выделение' : 'Выделить',
        );
        marker.type = 'button';
        marker.dataset.action = 'toggle-highlight';
        marker.dataset.sentenceKey = sentence.key;
        marker.disabled = this.disabled;
        marker.setAttribute('aria-pressed', String(highlighted));
        marker.setAttribute('aria-label', `${highlighted ? 'Снять выделение с' : 'Выделить'} предложения ${sentence.number}`);
        article.append(marker);
        paragraphElement.append(article);
      }
      paragraphs.append(paragraphElement);
    }
    panel.append(paragraphs);
    return panel;
  }

  renderTasksPanel() {
    const panel = makeElement(this.document, 'section', 'text-reader__tasks-panel');
    panel.setAttribute('aria-label', 'Задания к тексту');
    panel.append(makeElement(this.document, 'h2', 'text-reader__tasks-title', 'Задания'));
    if (this.tasks.length > 1) {
      const navigation = makeElement(this.document, 'nav', 'text-reader__task-nav');
      navigation.setAttribute('aria-label', 'Выбор задания');
      for (const task of this.tasks) {
        const button = makeElement(this.document, 'button', 'text-reader__task-button secondary-button button--compact');
        button.type = 'button';
        button.dataset.taskId = task.id;
        button.textContent = task.title;
        button.disabled = this.disabled;
        button.setAttribute('aria-pressed', String(task.id === this.activeTaskId));
        if (task.id === this.activeTaskId) button.classList.add('text-reader__task-button--active');
        navigation.append(button);
      }
      panel.append(navigation);
    }
    const content = makeElement(this.document, 'div', 'text-reader__task-content');
    if (this.taskHost) content.append(this.taskHost);
    const activeTask = this.tasks.find((task) => task.id === this.activeTaskId);
    if (activeTask) this.renderTaskContent(content, activeTask);
    else if (this.task?.prompt) content.append(makeElement(this.document, 'p', 'text-reader__task-prompt', this.task.prompt));
    else if (this.options.prompt) content.append(makeElement(this.document, 'p', 'text-reader__task-prompt', this.options.prompt));
    else if (this.tasks.length > 0) content.append(makeElement(this.document, 'p', 'text-reader__empty', 'Выберите задание в списке.'));
    panel.append(content);
    return panel;
  }

  renderTaskContent(host, activeTask) {
    if (typeof this.options.renderTask === 'function') {
      const rendered = this.options.renderTask(host, activeTask.task, this.document);
      if (isNode(rendered)) host.append(rendered);
      else if (typeof rendered === 'string') host.append(makeElement(this.document, 'div', '', rendered));
      return;
    }
    const content = activeTask.content;
    if (typeof content === 'function') {
      const rendered = content(this.document, activeTask.task);
      if (isNode(rendered)) host.append(rendered);
      else if (typeof rendered === 'string') host.append(makeElement(this.document, 'div', '', rendered));
      return;
    }
    if (isNode(content)) {
      host.append(content);
      return;
    }
    if (Array.isArray(content)) {
      for (const item of content) if (isNode(item)) host.append(item);
      return;
    }
    if (content !== null && content !== undefined) {
      host.append(makeElement(this.document, 'div', 'text-reader__task-text', String(content)));
      return;
    }
    if (activeTask.task?.prompt) {
      host.append(makeElement(this.document, 'p', 'text-reader__task-prompt', activeTask.task.prompt));
    }
  }

  updateLayout() {
    if (!this.root) return;
    const viewportWidth = typeof window !== 'undefined' && typeof window.innerWidth === 'number'
      ? window.innerWidth
      : 1920;
    const width = this.container.clientWidth || viewportWidth;
    this.narrow = width < 900;
    this.root.classList.toggle('text-reader--narrow', this.narrow);
    if (this.toggle) {
      this.toggle.hidden = !this.narrow;
      this.toggle.textContent = this.textVisible ? 'Скрыть текст' : 'Показать текст';
      this.toggle.setAttribute('aria-expanded', String(!this.narrow || this.textVisible));
    }
    if (this.textPanel) this.textPanel.hidden = this.narrow && !this.textVisible;
  }

  observeLayout() {
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(this.handleResize);
      this.resizeObserver.observe(this.container);
    } else if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', this.handleResize);
    }
  }

  onClick(event) {
    const toggle = event.target?.closest?.('[data-action="toggle-text"]');
    if (toggle && this.root.contains(toggle)) {
      this.textVisible = !this.textVisible;
      this.updateLayout();
      this.toggle?.focus();
      return;
    }
    const taskButton = event.target?.closest?.('[data-task-id]');
    if (taskButton && this.root.contains(taskButton)) {
      this.selectTask(taskButton.dataset.taskId);
      return;
    }
    const marker = event.target?.closest?.('[data-action="toggle-highlight"]');
    if (marker && this.root.contains(marker) && !this.disabled) {
      this.toggleHighlight(marker.dataset.sentenceKey);
    }
  }

  resolveSentence(value) {
    const key = String(value ?? '');
    const sentence = this.sentenceByKey.get(key)
      ?? this.sentences.find((item) => String(item.number) === key);
    if (!sentence) throw new RangeError(`Предложения ${key} в этом тексте нет.`);
    return sentence;
  }

  toggleHighlight(value) {
    const sentence = this.resolveSentence(value);
    const next = new Set(this.highlights);
    if (next.has(sentence.key)) next.delete(sentence.key);
    else next.add(sentence.key);
    this.highlights = next;
    this.render();
    this.emitChange();
  }

  setHighlights(values, { silent = false } = {}) {
    if (values === null || values === undefined) values = [];
    if (!Array.isArray(values)) throw new TypeError('Выделения должны быть массивом номеров предложений.');
    const next = new Set();
    for (const value of values) next.add(this.resolveSentence(value).key);
    this.highlights = next;
    this.render();
    if (!silent) this.emitChange();
  }

  clearHighlights({ silent = false } = {}) {
    this.setHighlights([], { silent });
  }

  getHighlights() {
    return this.sentences
      .filter((sentence) => this.highlights.has(sentence.key))
      .map((sentence) => sentence.number);
  }

  getState() {
    return { highlights: this.getHighlights() };
  }

  setTasks(tasks) {
    this.tasks = normalizeTasks(tasks);
    this.activeTaskId = this.tasks[0]?.id ?? null;
    this.render();
  }

  selectTask(taskId) {
    if (!this.tasks.some((task) => task.id === String(taskId))) {
      throw new RangeError(`Задания ${taskId} в этом тексте нет.`);
    }
    this.activeTaskId = String(taskId);
    this.render();
  }

  setDisabled(disabled) {
    this.disabled = Boolean(disabled);
    this.render();
  }

  emitChange() {
    const highlights = this.getHighlights();
    if (typeof this.options.onChange === 'function') this.options.onChange(highlights);
    if (typeof this.options.onHighlightsChange === 'function') this.options.onHighlightsChange(highlights);
  }

  destroy() {
    this.resizeObserver?.disconnect();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('resize', this.handleResize);
    }
    this.root.removeEventListener('click', this.handleClick);
    this.root.remove();
    this.highlights.clear();
  }
}

export function createTextReader(container, options = {}) {
  return new TextReader(container, options);
}

export const TextReaderWidget = TextReader;
export const renderTextReader = createTextReader;
export default createTextReader;

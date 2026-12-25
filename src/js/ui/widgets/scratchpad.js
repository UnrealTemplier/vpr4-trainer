const STORAGE_PREFIX = 'vpr4_scratchpad_v1';

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для черновика.');
  }
  return container;
}

function readDraft(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeDraft(key, value) {
  try {
    if (value) globalThis.localStorage?.setItem(key, value);
    else globalThis.localStorage?.removeItem(key);
  } catch {
    return false;
  }
  return true;
}

export class Scratchpad {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для черновика нужен DOM-документ.');
    this.options = options ?? {};
    this.taskId = String(this.options.taskId ?? 'task');
    this.seed = String(this.options.seed ?? 'new');
    this.storageKey = `${STORAGE_PREFIX}:${this.taskId}:${this.seed}`;
    this.value = this.options.value !== undefined
      ? String(this.options.value ?? '')
      : (readDraft(this.storageKey) ?? '');
    this.isOpen = this.options.open === true;
    this.handleClick = (event) => this.onClick(event);
    this.handleInput = (event) => this.onInput(event);
    this.handleKeyDown = (event) => this.onKeyDown(event);
    this.container.addEventListener('click', this.handleClick);
    this.container.addEventListener('input', this.handleInput);
    this.document.addEventListener?.('keydown', this.handleKeyDown);
    this.render();
  }

  render() {
    this.container.replaceChildren();
    const root = this.document.createElement('div');
    root.className = 'scratchpad-widget';
    const toggle = this.document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'secondary-button scratchpad-widget__toggle';
    toggle.dataset.scratchpadAction = 'toggle';
    toggle.setAttribute('aria-expanded', String(this.isOpen));
    toggle.textContent = this.isOpen ? 'Скрыть черновик' : 'Открыть черновик';
    const panel = this.document.createElement('aside');
    panel.className = `scratchpad scratchpad--${this.isOpen ? 'open' : 'closed'}`;
    panel.setAttribute('aria-hidden', String(!this.isOpen));
    panel.setAttribute('aria-label', 'Черновик для записей');
    const header = this.document.createElement('div');
    header.className = 'scratchpad__header';
    const title = this.document.createElement('strong');
    title.textContent = 'Черновик';
    const close = this.document.createElement('button');
    close.type = 'button';
    close.className = 'secondary-button scratchpad__close';
    close.dataset.scratchpadAction = 'close';
    close.textContent = 'Скрыть';
    close.tabIndex = this.isOpen ? 0 : -1;
    header.append(title, close);
    const area = this.document.createElement('textarea');
    area.className = 'scratchpad__area';
    area.placeholder = 'Запиши промежуточные действия здесь…';
    area.value = this.value;
    area.setAttribute('aria-label', 'Записи для промежуточных действий');
    area.tabIndex = this.isOpen ? 0 : -1;
    const footer = this.document.createElement('div');
    footer.className = 'scratchpad__footer';
    const clear = this.document.createElement('button');
    clear.type = 'button';
    clear.className = 'secondary-button';
    clear.dataset.scratchpadAction = 'clear';
    clear.textContent = 'Очистить';
    clear.tabIndex = this.isOpen ? 0 : -1;
    const status = this.document.createElement('span');
    status.className = 'scratchpad__status';
    status.setAttribute('role', 'status');
    status.textContent = 'Записи сохраняются автоматически.';
    footer.append(clear, status);
    panel.append(header, area, footer);
    root.append(toggle, panel);
    this.container.append(root);
    this.root = root;
    this.panel = panel;
    this.area = area;
    this.toggle = toggle;
    this.status = status;
  }

  onClick(event) {
    const button = event.target?.closest?.('[data-scratchpad-action]');
    if (!button || !this.container.contains(button)) return;
    const action = button.dataset.scratchpadAction;
    if (action === 'toggle') this.isOpen ? this.close() : this.open();
    if (action === 'close') this.close();
    if (action === 'clear') this.clear();
  }

  onInput(event) {
    if (event.target !== this.area) return;
    this.value = this.area.value;
    writeDraft(this.storageKey, this.value);
    this.status.textContent = 'Черновик сохранён.';
  }

  onKeyDown(event) {
    if (!this.isOpen || event.key !== 'Escape') return;
    event.preventDefault?.();
    event.stopPropagation?.();
    this.close();
  }

  open() {
    this.isOpen = true;
    this.panel.classList.remove('scratchpad--closed');
    this.panel.classList.add('scratchpad--open');
    this.panel.setAttribute('aria-hidden', 'false');
    this.toggle.setAttribute('aria-expanded', 'true');
    this.toggle.textContent = 'Скрыть черновик';
    this.area.tabIndex = 0;
    this.panel.querySelectorAll('button').forEach((button) => { button.tabIndex = 0; });
    this.area.focus();
  }

  close() {
    this.isOpen = false;
    this.panel.classList.remove('scratchpad--open');
    this.panel.classList.add('scratchpad--closed');
    this.panel.setAttribute('aria-hidden', 'true');
    this.toggle.setAttribute('aria-expanded', 'false');
    this.toggle.textContent = 'Открыть черновик';
    this.area.tabIndex = -1;
    this.panel.querySelectorAll('button').forEach((button) => { button.tabIndex = -1; });
    this.toggle.focus();
  }

  getValue() {
    return this.value;
  }

  setValue(value) {
    this.value = String(value ?? '');
    if (this.area) this.area.value = this.value;
    writeDraft(this.storageKey, this.value);
  }

  clear() {
    this.setValue('');
    this.status.textContent = 'Черновик очищен.';
  }

  destroy() {
    this.container.removeEventListener('click', this.handleClick);
    this.container.removeEventListener('input', this.handleInput);
    this.document.removeEventListener?.('keydown', this.handleKeyDown);
    this.container.replaceChildren();
  }
}

export function createScratchpad(container, options = {}) {
  return new Scratchpad(container, options);
}

export const ScratchpadWidget = Scratchpad;
export const renderScratchpad = createScratchpad;
export default createScratchpad;

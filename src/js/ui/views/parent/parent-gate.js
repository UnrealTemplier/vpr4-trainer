import {
  DEFAULT_PIN_HASH,
  resetPin,
  setPin,
  unlockParent,
  verifyPin,
} from '../../../state/parent-store.js';
import { createElement, resolveContainer } from '../shared.js';

const LOCK_SVG = `
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="10" width="16" height="11" rx="3"></rect>
    <path d="M8 10V7a4 4 0 0 1 8 0v3"></path>
    <path d="M12 14v3"></path>
  </svg>
`;

function validPin(value) {
  return /^\d{4}$/.test(String(value ?? ''));
}

function makeButton(document, className, text, action) {
  const button = createElement(document, 'button', className, text);
  button.type = 'button';
  button.dataset.action = action;
  return button;
}

function makePinInput(document, name, labelText) {
  const label = createElement(document, 'label', 'parent-gate__field');
  label.append(createElement(document, 'span', '', labelText));
  const input = document.createElement('input');
  input.className = 'text-input parent-gate__pin-input';
  input.type = 'password';
  input.name = name;
  input.required = true;
  input.maxLength = 4;
  input.minLength = 4;
  input.pattern = '[0-9]{4}';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', labelText);
  label.append(input);
  return { label, input };
}

/**
 * Экран входа в кабинет родителя. Разблокировка существует только в памяти
 * модуля parent-store.js и не записывается в хранилище браузера.
 */
export class ParentGate {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для входа в кабинет нужен DOM-документ.');
    this.options = options ?? {};
    this.context = this.options.context ?? null;
    this.mode = 'login';
    this.confirmReset = false;
    this.busy = false;
    this.feedback = null;
    this.handleSubmit = (event) => this.onSubmit(event);
    this.handleClick = (event) => this.onClick(event);
    this.root = this.document.createElement('div');
    this.root.className = 'parent-gate';
    this.container.replaceChildren(this.root);
    this.root.addEventListener('submit', this.handleSubmit);
    this.root.addEventListener('click', this.handleClick);
    this.render();
  }

  getState() {
    if (typeof this.options.getState === 'function') return this.options.getState();
    if (this.context && 'state' in this.context) return this.context.state;
    return this.options.state ?? this.context?.state ?? null;
  }

  async persist() {
    const save = this.options.save ?? this.context?.save;
    if (typeof save !== 'function') return true;
    return (await save()) !== false;
  }

  setFeedback(message, type = 'info') {
    this.feedback = message ? { message, type } : null;
  }

  render() {
    this.root.replaceChildren();
    const panel = createElement(this.document, 'section', 'panel parent-gate__panel');
    const heading = createElement(this.document, 'div', 'parent-gate__heading');
    heading.innerHTML = LOCK_SVG;
    heading.append(createElement(
      this.document,
      'div',
      'parent-gate__heading-text',
    ));
    heading.lastElementChild.append(
      createElement(this.document, 'span', 'page-header__eyebrow', 'Защищённый раздел'),
      createElement(this.document, 'h1', '', this.mode === 'setup' ? 'Настройте PIN-код' : 'Кабинет родителя'),
      createElement(
        this.document,
        'p',
        '',
        this.mode === 'setup'
          ? 'Придумайте четыре цифры. Они будут нужны для входа в кабинет.'
          : 'Проверяйте работы ученика и настраивайте план повторения.',
      ),
    );
    panel.append(heading);

    const state = this.getState();
    const isDefault = state?.parent?.pinConfigured === false
      || state?.parent?.pinHash === DEFAULT_PIN_HASH;
    if (this.mode === 'login' && isDefault) {
      const notice = createElement(this.document, 'div', 'message message--warning parent-gate__notice');
      notice.setAttribute('role', 'status');
      notice.append(createElement(
        this.document,
        'p',
        '',
        'Стандартный PIN-код: 0000. Рекомендуем сменить стандартный PIN перед началом работы.',
      ));
      panel.append(notice);
    }

    if (this.mode === 'setup') this.renderSetup(panel);
    else this.renderLogin(panel, isDefault);

    if (this.confirmReset) this.renderResetConfirmation(panel);
    if (this.feedback) {
      const message = createElement(
        this.document,
        'div',
        `message message--${this.feedback.type === 'error' ? 'error' : 'info'} parent-gate__feedback`,
        this.feedback.message,
      );
      message.setAttribute('role', this.feedback.type === 'error' ? 'alert' : 'status');
      panel.append(message);
    }
    this.root.append(panel);
  }

  renderLogin(panel, isDefault) {
    const form = this.document.createElement('form');
    form.className = 'parent-gate__form';
    form.dataset.form = 'login';
    const pin = makePinInput(this.document, 'pin', 'Введите 4-значный PIN-код');
    const submit = createElement(this.document, 'button', 'primary-button', 'Войти в кабинет');
    submit.type = 'submit';
    form.append(pin.label, submit);
    panel.append(form);

    const actions = createElement(this.document, 'div', 'parent-gate__actions');
    if (isDefault) {
      actions.append(makeButton(
        this.document,
        'secondary-button',
        'Задать свой PIN',
        'setup-pin',
      ));
    }
    actions.append(makeButton(
      this.document,
      'secondary-button',
      'Сбросить PIN через подтверждение',
      'reset-pin',
    ));
    panel.append(actions);

    const hint = createElement(this.document, 'p', 'parent-gate__hint');
    hint.textContent = 'Доступ разблокируется только на время работы в этой вкладке браузера. После перезагрузки страницы потребуется PIN.';
    panel.append(hint);
  }

  renderSetup(panel) {
    const form = this.document.createElement('form');
    form.className = 'parent-gate__form';
    form.dataset.form = 'setup';
    const first = makePinInput(this.document, 'newPin', 'Новый 4-значный PIN-код');
    const second = makePinInput(this.document, 'confirmation', 'Повторите новый PIN-код');
    const submit = createElement(this.document, 'button', 'primary-button', 'Сохранить PIN и войти');
    submit.type = 'submit';
    form.append(first.label, second.label, submit);
    panel.append(form);
    panel.append(makeButton(
      this.document,
      'secondary-button',
      'Вернуться ко входу',
      'back-to-login',
    ));
  }

  renderResetConfirmation(panel) {
    const confirmation = createElement(this.document, 'div', 'message message--warning parent-gate__reset-confirmation');
    confirmation.append(
      createElement(
        this.document,
        'p',
        '',
        'Сбросить PIN на стандартный 0000? Прогресс ученика и результаты работ не изменятся.',
      ),
      createElement(
        this.document,
        'p',
        '',
        'Запасной способ: откройте экспортированный JSON-бэкап, установите поле "pinConfigured" в false и загрузите файл обратно. При нормализации состояние вернётся к стандартному PIN.',
      ),
    );
    const actions = createElement(this.document, 'div', 'parent-gate__actions');
    actions.append(
      makeButton(this.document, 'danger-button', 'Подтвердить сброс PIN', 'confirm-reset'),
      makeButton(this.document, 'secondary-button', 'Отмена', 'cancel-reset'),
    );
    confirmation.append(actions);
    panel.append(confirmation);
  }

  async onSubmit(event) {
    const form = event.target;
    if (!form?.dataset?.form) return;
    event.preventDefault();
    if (this.busy) return;
    this.busy = true;
    try {
      if (form.dataset.form === 'setup') {
        const data = new FormData(form);
        await this.setupPin(String(data.get('newPin') ?? ''), String(data.get('confirmation') ?? ''));
      } else {
        const data = new FormData(form);
        await this.login(String(data.get('pin') ?? ''));
      }
    } catch (error) {
      this.setFeedback(error.message ?? 'Не удалось проверить PIN-код.', 'error');
      this.render();
    } finally {
      this.busy = false;
    }
  }

  async login(pin) {
    if (!validPin(pin)) {
      this.setFeedback('Введите ровно четыре цифры PIN-кода.', 'error');
      this.render();
      return;
    }
    const state = this.getState();
    if (!state) {
      this.setFeedback('Состояние приложения недоступно. Обновите страницу и попробуйте ещё раз.', 'error');
      this.render();
      return;
    }
    const valid = await verifyPin(state, pin);
    if (!valid) {
      this.setFeedback('PIN-код неверный. Проверьте четыре цифры и попробуйте ещё раз.', 'error');
      this.render();
      return;
    }
    unlockParent();
    this.setFeedback(null);
    if (typeof this.options.onUnlock === 'function') await this.options.onUnlock();
  }

  async setupPin(pin, confirmation) {
    if (!validPin(pin) || !validPin(confirmation)) {
      this.setFeedback('Новый PIN-код и его подтверждение должны содержать по четыре цифры.', 'error');
      this.render();
      return;
    }
    if (pin !== confirmation) {
      this.setFeedback('PIN-коды не совпадают. Введите их ещё раз.', 'error');
      this.render();
      return;
    }
    const state = this.getState();
    if (!state) throw new Error('Состояние приложения недоступно.');
    await setPin(state, pin);
    if (!(await this.persist())) {
      this.setFeedback('Не удалось сохранить новый PIN-код. Проверьте доступность хранилища.', 'error');
      this.render();
      return;
    }
    unlockParent();
    this.setFeedback(null);
    if (typeof this.options.onUnlock === 'function') await this.options.onUnlock();
  }

  async onClick(event) {
    const button = event.target.closest?.('button[data-action]');
    if (!button || !this.root.contains(button)) return;
    const action = button.dataset.action;
    if (action === 'setup-pin') {
      this.mode = 'setup';
      this.confirmReset = false;
      this.setFeedback(null);
      this.render();
      return;
    }
    if (action === 'back-to-login') {
      this.mode = 'login';
      this.setFeedback(null);
      this.render();
      return;
    }
    if (action === 'reset-pin') {
      this.confirmReset = true;
      this.setFeedback(null);
      this.render();
      return;
    }
    if (action === 'cancel-reset') {
      this.confirmReset = false;
      this.render();
      return;
    }
    if (action === 'confirm-reset') {
      if (this.busy) return;
      this.busy = true;
      try {
        const state = this.getState();
        if (!state) throw new Error('Состояние приложения недоступно.');
        resetPin(state);
        if (!(await this.persist())) {
          this.setFeedback('Не удалось сохранить сброс PIN-кода. Проверьте доступность хранилища.', 'error');
        } else {
          this.setFeedback('PIN-код сброшен на стандартный 0000.', 'info');
        }
        this.mode = 'login';
        this.confirmReset = false;
        this.render();
      } catch (error) {
        this.setFeedback(error.message ?? 'Не удалось сбросить PIN-код.', 'error');
        this.render();
      } finally {
        this.busy = false;
      }
    }
  }

  destroy() {
    this.root.removeEventListener('submit', this.handleSubmit);
    this.root.removeEventListener('click', this.handleClick);
    this.root.remove();
  }
}

export function createParentGate(container, options = {}) {
  return new ParentGate(container, options);
}

export function renderParentGate(container, context, options = {}) {
  return createParentGate(container, { ...options, context });
}

export default createParentGate;

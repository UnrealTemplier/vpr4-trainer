import {
  countPendingReviews,
  isParentUnlocked,
  lockParent,
} from '../../../state/parent-store.js';
import { createElement, resolveContainer } from '../shared.js';
import { createParentGate } from './parent-gate.js';
import { createReviewQueue } from './review-queue.js';
import { createHeatmap } from './heatmap.js';
import { createAnalytics } from './analytics.js';
import { createParentSettings } from './parent-settings.js';

/**
 * Описание всех четырёх рабочих вкладок оболочки.
 */
export const PARENT_TAB_DEFINITIONS = Object.freeze([
  { id: 'reviews', label: 'Очередь проверки', create: createReviewQueue },
  { id: 'heatmap', label: 'Тепловая карта', create: createHeatmap },
  { id: 'analytics', label: 'Аналитика', create: createAnalytics },
  { id: 'settings', label: 'Настройки', create: createParentSettings },
]);

function availableTabs() {
  return PARENT_TAB_DEFINITIONS.filter((tab) => typeof tab.create === 'function');
}

/**
 * Оболочка кабинета родителя: PIN, вкладки, счётчик очереди и блокировка доступа.
 */
export class ParentDashboard {
  constructor(container, context, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для кабинета родителя нужен DOM-документ.');
    this.context = context ?? {};
    this.options = options ?? {};
    const tabs = availableTabs();
    const requested = options.activeTab ?? this.context.params?.tab ?? 'reviews';
    this.activeTab = tabs.some((tab) => tab.id === requested) ? requested : tabs[0]?.id ?? 'reviews';
    this.activeView = null;
    this.counter = null;
    this.root = this.document.createElement('div');
    this.root.className = 'parent-dashboard';
    this.container.replaceChildren(this.root);
    this.handleClick = (event) => this.onClick(event);
    this.root.addEventListener('click', this.handleClick);
    this.render();
  }

  destroyActiveView() {
    if (this.activeView && typeof this.activeView.destroy === 'function') {
      this.activeView.destroy();
    }
    this.activeView = null;
  }

  render() {
    this.destroyActiveView();
    this.counter = null;
    this.root.replaceChildren();
    if (!isParentUnlocked()) {
      const host = createElement(this.document, 'div', 'parent-dashboard__gate-host');
      this.root.append(host);
      this.activeView = createParentGate(host, {
        context: this.context,
        getState: () => this.context.state,
        save: this.context.save,
        onUnlock: () => this.render(),
      });
      return;
    }
    this.renderShell();
  }

  renderShell() {
    this.destroyActiveView();
    this.counter = null;
    this.root.replaceChildren();
    const header = createElement(this.document, 'div', 'page-header parent-dashboard__header');
    const headerText = createElement(this.document, 'div', 'page-header__text');
    headerText.append(
      createElement(this.document, 'span', 'page-header__eyebrow', 'Защищённый раздел'),
      createElement(this.document, 'h1', '', 'Кабинет родителя'),
      createElement(
        this.document,
        'p',
        '',
        'Проверяйте работы ученика, смотрите прогресс и формируйте план повторения.',
      ),
    );
    const headerActions = createElement(this.document, 'div', 'page-header__actions');
    const leave = createElement(this.document, 'button', 'secondary-button', 'Вернуться к ученику');
    leave.type = 'button';
    leave.dataset.action = 'leave-parent';
    headerActions.append(leave);
    header.append(headerText, headerActions);
    this.root.append(header);

    const tabs = availableTabs();
    const navigation = createElement(this.document, 'nav', 'parent-dashboard__tabs');
    navigation.setAttribute('aria-label', 'Разделы кабинета родителя');
    for (const tab of tabs) {
      const button = createElement(this.document, 'button', 'parent-dashboard__tab', tab.label);
      button.type = 'button';
      button.dataset.action = 'parent-tab';
      button.dataset.tab = tab.id;
      const current = tab.id === this.activeTab;
      button.classList.toggle('parent-dashboard__tab--active', current);
      button.setAttribute('aria-pressed', current ? 'true' : 'false');
      navigation.append(button);
    }
    this.counter = createElement(this.document, 'span', 'count-badge parent-dashboard__counter');
    navigation.append(this.counter);
    this.root.append(navigation);
    this.updateCounter();

    const content = createElement(this.document, 'div', 'parent-dashboard__content');
    this.root.append(content);
    this.renderActiveTab(content);
  }

  renderActiveTab(content) {
    this.destroyActiveView();
    content.replaceChildren();
    const tab = availableTabs().find((item) => item.id === this.activeTab) ?? availableTabs()[0];
    if (!tab) return;
    this.activeTab = tab.id;
    const host = createElement(this.document, 'div', `parent-dashboard__tab-panel parent-dashboard__tab-panel--${tab.id}`);
    content.append(host);
    this.activeView = tab.create(host, {
      context: this.context,
      onChanged: () => this.updateCounter(),
      onLock: () => this.render(),
    });
  }

  updateCounter() {
    if (!this.counter) return;
    const count = countPendingReviews(this.context.state);
    this.counter.textContent = `${count} на проверке`;
    this.counter.title = count > 0
      ? `В очереди ${count} работ, ожидающих проверки`
      : 'Очередь проверок пуста';
  }

  onClick(event) {
    const tabButton = event.target.closest?.('button[data-action="parent-tab"]');
    if (tabButton && this.root.contains(tabButton)) {
      const nextTab = tabButton.dataset.tab;
      if (availableTabs().some((tab) => tab.id === nextTab)) {
        this.activeTab = nextTab;
        this.renderShell();
      }
      return;
    }
    const leaveButton = event.target.closest?.('button[data-action="leave-parent"]');
    if (leaveButton && this.root.contains(leaveButton)) {
      lockParent();
      if (typeof this.context.navigate === 'function') this.context.navigate('#/home');
      else if (typeof window !== 'undefined') window.location.hash = '#/home';
    }
  }

  destroy(options = {}) {
    this.destroyActiveView();
    this.root.removeEventListener('click', this.handleClick);
    this.root.remove();
    const keepUnlocked = Boolean(options?.keepUnlocked || this.context?.shouldKeepParentUnlocked?.());
    if (!keepUnlocked) lockParent();
  }
}

export function createParentDashboard(container, context, options = {}) {
  return new ParentDashboard(container, context, options);
}

export function renderParentDashboard(container, context, options = {}) {
  try {
    const dashboard = createParentDashboard(container, context, options);
    return () => dashboard.destroy();
  } catch (error) {
    lockParent();
    throw error;
  }
}

export function renderParent(container, context, options = {}) {
  return renderParentDashboard(container, context, options);
}

export default renderParent;

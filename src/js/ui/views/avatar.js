import {
  BADGE_DEFINITIONS,
  COMPANION_ITEMS,
  equipAvatarItem,
  purchaseAvatarItem,
  unequipAvatarItem,
} from '../../state/gamification.js';
import { pluralize } from '../../generators/math/validators.js';
import { AVATAR_BASES, renderAvatarSvg as mountAvatar } from '../widgets/avatar-svg.js';
import { createElement, resolveContainer } from './shared.js';

function starsWord(value) {
  return pluralize(value, ['звёздочка', 'звёздочки', 'звёздочек']);
}

export function renderAvatar(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  let notice = null;
  let activeShopTab = 'all';

  function saveAndRender(message, type = 'info') {
    try {
      context.save();
      context.refreshHeader?.();
      notice = { message, type };
    } catch (error) {
      notice = { message: error.message ?? 'Не удалось сохранить изменения.', type: 'error' };
    }
    render();
  }

  function render() {
    root.replaceChildren();
    const state = context.state;
    const avatar = state.profile?.avatar ?? { base: 'owl', unlockedItems: [], equipped: [] };
    const stars = Number(state.gamification?.stars) || 0;
    const unlockedCount = COMPANION_ITEMS.filter((item) => avatar.unlockedItems?.includes(item.id)).length;
    const equippedCount = avatar.equipped?.length ?? 0;

    const header = createElement(document, 'div', 'page-header');
    const headerText = createElement(document, 'div', 'page-header__text');
    headerText.append(
      createElement(document, 'span', 'page-header__eyebrow', 'Награды и оформление'),
      createElement(document, 'h1', '', 'Мой компаньон'),
      createElement(document, 'p', '', 'Выбери персонажа, покупай аксессуары за звёздочки и собирай коллекцию бейджей.'),
    );
    const headerActions = createElement(document, 'div', 'page-header__actions');
    const back = createElement(document, 'a', 'secondary-button', '← На главную');
    back.href = '#/home';
    headerActions.append(back);
    header.append(headerText, headerActions);
    root.append(header);

    if (notice) {
      const message = createElement(document, 'div', `message message--${notice.type}`, notice.message);
      message.setAttribute('role', notice.type === 'error' ? 'alert' : 'status');
      root.append(message);
    }

    /* Студия компаньона */
    const companionPanel = createElement(document, 'section', 'panel avatar-panel');
    const avatarHost = createElement(document, 'div', 'avatar-panel__preview');
    mountAvatar(avatarHost, avatar);

    const controls = createElement(document, 'div', 'avatar-panel__controls');
    const statsRow = createElement(document, 'div', 'avatar-panel__stats');
    statsRow.append(
      createElement(document, 'span', 'status-pill status-pill--warning', `Доступно звёздочек: ${stars}`),
      createElement(document, 'span', 'meta-tag', `Надето аксессуаров: ${equippedCount}`),
    );
    controls.append(statsRow);

    const pickerGroup = createElement(document, 'div', 'avatar-picker');
    pickerGroup.append(createElement(document, 'span', 'widget__label', 'Выбери персонажа'));
    const pickerButtons = createElement(document, 'div', 'avatar-picker__buttons');
    for (const base of AVATAR_BASES) {
      const button = document.createElement('button');
      button.type = 'button';
      const isSelected = avatar.base === base.id;
      button.className = `avatar-picker__button${isSelected ? ' avatar-picker__button--active' : ''}`;
      button.dataset.avatarAction = 'select-base';
      button.dataset.baseId = base.id;
      button.setAttribute('aria-pressed', String(isSelected));
      button.textContent = base.name;
      pickerButtons.append(button);
    }
    pickerGroup.append(pickerButtons);
    controls.append(
      pickerGroup,
      createElement(
        document,
        'p',
        'avatar-panel__hint',
        'Звёздочки начисляются за решённые задания и пробные ВПР. Купленные аксессуары остаются у тебя навсегда.',
      ),
    );
    companionPanel.append(avatarHost, controls);
    root.append(companionPanel);

    /* Магазин аксессуаров и фонов */
    const shop = createElement(document, 'section', 'panel avatar-shop');
    const shopHeader = createElement(document, 'div', 'panel-header');
    shopHeader.append(
      createElement(document, 'h2', '', 'Магазин аксессуаров и фонов'),
      createElement(document, 'span', 'count-badge', `Куплено ${unlockedCount} из ${COMPANION_ITEMS.length}`),
    );
    const tabs = createElement(document, 'div', 'avatar-shop__tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Категории магазина');
    for (const [tabId, tabLabel] of [['all', 'Все'], ['accessories', 'Аксессуары'], ['backgrounds', 'Фоны']]) {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `avatar-shop__tab${activeShopTab === tabId ? ' avatar-shop__tab--active' : ''}`;
      tab.dataset.avatarAction = 'shop-tab';
      tab.dataset.shopTab = tabId;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(activeShopTab === tabId));
      tab.textContent = tabLabel;
      tabs.append(tab);
    }
    shop.append(
      shopHeader,
      createElement(document, 'p', 'panel-subtitle', 'Купленные предметы можно надеть или снять в любой момент. Одновременно активен один фон.'),
      tabs,
    );
    const visibleItems = COMPANION_ITEMS.filter((item) => {
      if (activeShopTab === 'backgrounds') return item.slot === 'background';
      if (activeShopTab === 'accessories') return item.slot !== 'background';
      return true;
    });
    const items = createElement(document, 'div', 'item-grid');
    for (const item of visibleItems) {
      const isBackground = item.slot === 'background';
      const unlocked = avatar.unlockedItems?.includes(item.id) ?? false;
      const equipped = avatar.equipped?.includes(item.id) ?? false;
      const canAfford = stars >= item.cost;
      const cardClass = [
        'item-card',
        equipped ? 'item-card--equipped' : '',
        unlocked && !equipped ? 'item-card--owned' : '',
        !unlocked && !canAfford ? 'item-card--locked' : '',
      ].filter(Boolean).join(' ');
      const card = createElement(document, 'article', cardClass);
      const preview = createElement(document, 'div', 'item-card__preview');
      preview.innerHTML = item.svg;
      const title = createElement(document, 'h3', '', item.name);
      const statusText = unlocked
        ? (equipped ? (isBackground ? 'Установлен как фон' : 'Надет на компаньона') : 'Куплен')
        : (canAfford ? `Стоимость: ${item.cost} ${starsWord(item.cost)}` : `Нужно ещё ${item.cost - stars} ${starsWord(item.cost - stars)}`);
      const description = createElement(document, 'p', 'item-card__meta', statusText);
      const action = document.createElement('button');
      action.type = 'button';
      if (!unlocked) {
        action.className = 'primary-button button--compact';
        action.dataset.avatarAction = 'purchase';
        action.textContent = `Купить · ${item.cost} ★`;
        if (!canAfford) action.disabled = true;
      } else if (equipped) {
        action.className = 'secondary-button button--compact';
        action.dataset.avatarAction = 'unequip';
        action.textContent = 'Снять';
      } else {
        action.className = 'primary-button button--compact';
        action.dataset.avatarAction = 'equip';
        action.textContent = isBackground ? 'Установить' : 'Надеть';
      }
      action.dataset.itemId = item.id;
      card.append(preview, title, description, action);
      items.append(card);
    }
    shop.append(items);
    root.append(shop);

    /* Бейджи */
    const badges = createElement(document, 'section', 'panel avatar-badges');
    const unlockedBadges = state.gamification?.badges ?? [];
    const badgesUnlockedCount = BADGE_DEFINITIONS.filter((badge) => unlockedBadges.includes(badge.id)).length;
    const badgesHeader = createElement(document, 'div', 'panel-header');
    badgesHeader.append(
      createElement(document, 'h2', '', 'Бейджи'),
      createElement(document, 'span', 'count-badge', `Получено ${badgesUnlockedCount} из ${BADGE_DEFINITIONS.length}`),
    );
    badges.append(
      badgesHeader,
      createElement(document, 'p', 'panel-subtitle', 'Полученные значки остаются в коллекции даже после покупки аксессуаров.'),
    );
    const badgeList = createElement(document, 'div', 'badge-list');
    for (const badge of BADGE_DEFINITIONS) {
      const unlocked = unlockedBadges.includes(badge.id);
      const card = createElement(document, 'article', `badge-card${unlocked ? ' badge-card--unlocked' : ' badge-card--locked'}`);
      const pill = createElement(
        document,
        'span',
        `status-pill ${unlocked ? 'status-pill--success' : 'status-pill--neutral'}`,
        unlocked ? 'Получен' : 'Ещё не получен',
      );
      card.append(
        createElement(document, 'h3', '', badge.name),
        createElement(document, 'p', '', badge.description),
        pill,
      );
      badgeList.append(card);
    }
    badges.append(badgeList);
    root.append(badges);
  }

  function onClick(event) {
    const button = event.target?.closest?.('[data-avatar-action]');
    if (!button || button.tagName !== 'BUTTON' || !root.contains(button)) return;
    const action = button.dataset.avatarAction;
    if (action === 'shop-tab') {
      const nextTab = button.dataset.shopTab;
      if (['all', 'accessories', 'backgrounds'].includes(nextTab) && nextTab !== activeShopTab) {
        activeShopTab = nextTab;
        render();
      }
      return;
    }
    if (action === 'select-base') {
      const baseId = button.dataset.baseId;
      if (!AVATAR_BASES.some((base) => base.id === baseId)) return;
      context.state.profile.avatar.base = baseId;
      saveAndRender('Персонаж изменён.');
      return;
    }
    const itemId = button.dataset.itemId;
    try {
      if (action === 'purchase') {
        purchaseAvatarItem(context.state, itemId);
        saveAndRender(`Предмет «${button.closest('.item-card')?.querySelector('h3')?.textContent ?? itemId}» куплен.`);
      } else if (action === 'equip') {
        const targetItem = COMPANION_ITEMS.find((entry) => entry.id === itemId);
        equipAvatarItem(context.state, itemId);
        saveAndRender(targetItem?.slot === 'background' ? 'Фон установлен.' : 'Аксессуар надет на компаньона.');
      } else if (action === 'unequip') {
        const targetItem = COMPANION_ITEMS.find((entry) => entry.id === itemId);
        unequipAvatarItem(context.state, itemId);
        saveAndRender(targetItem?.slot === 'background' ? 'Фон снят.' : 'Аксессуар снят.');
      }
    } catch (error) {
      notice = { message: error.message ?? 'Не удалось выполнить действие.', type: 'error' };
      render();
    }
  }

  function onChange(event) {
    const select = event.target?.closest?.('select[data-avatar-action="base"]');
    if (!select || !root.contains(select)) return;
    if (!AVATAR_BASES.some((base) => base.id === select.value)) return;
    context.state.profile.avatar.base = select.value;
    saveAndRender('Персонаж изменён.');
  }

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  render();
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
  };
}

export const createAvatarView = renderAvatar;
export default renderAvatar;

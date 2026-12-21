import {
  BADGE_DEFINITIONS,
  COMPANION_ITEMS,
  equipAvatarItem,
  purchaseAvatarItem,
  unequipAvatarItem,
} from '../../state/gamification.js';
import { AVATAR_BASES, renderAvatarSvg as mountAvatar } from '../widgets/avatar-svg.js';
import { createElement, resolveContainer } from './shared.js';

export function renderAvatar(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  let notice = null;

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
    const heading = createElement(document, 'div', 'section-heading');
    heading.append(
      createElement(document, 'h1', '', 'Мой компаньон'),
      createElement(document, 'p', '', 'Выбери персонажа, покупай аксессуары за звёздочки и собирай бейджи.'),
    );
    const back = createElement(document, 'a', 'secondary-button', 'Вернуться на главную');
    back.href = '#/home';
    heading.append(back);
    root.append(heading);

    if (notice) {
      const message = createElement(document, 'div', `message message--${notice.type}`, notice.message);
      message.setAttribute('role', notice.type === 'error' ? 'alert' : 'status');
      root.append(message);
    }

    const companionPanel = createElement(document, 'section', 'panel avatar-panel');
    const avatarHost = createElement(document, 'div', 'avatar-panel__preview');
    mountAvatar(avatarHost, avatar);
    const controls = createElement(document, 'div', 'avatar-panel__controls');
    const baseLabel = createElement(document, 'label', 'widget__label', 'Выбери персонажа');
    const baseSelect = document.createElement('select');
    baseSelect.className = 'text-input';
    baseSelect.dataset.avatarAction = 'base';
    baseSelect.setAttribute('aria-label', 'Базовый персонаж');
    for (const base of AVATAR_BASES) {
      const option = document.createElement('option');
      option.value = base.id;
      option.textContent = base.name;
      option.selected = avatar.base === base.id;
      baseSelect.append(option);
    }
    baseLabel.append(baseSelect);
    controls.append(
      baseLabel,
      createElement(document, 'p', 'avatar-panel__stars', `Есть звёздочек: ${state.gamification?.stars ?? 0}`),
    );
    companionPanel.append(avatarHost, controls);
    root.append(companionPanel);

    const shop = createElement(document, 'section', 'avatar-shop');
    shop.append(
      createElement(document, 'h2', '', 'Магазин аксессуаров'),
      createElement(document, 'p', '', 'Купленные предметы можно надеть или снять в любой момент.'),
    );
    const items = createElement(document, 'div', 'item-grid');
    for (const item of COMPANION_ITEMS) {
      const unlocked = avatar.unlockedItems?.includes(item.id) ?? false;
      const equipped = avatar.equipped?.includes(item.id) ?? false;
      const card = createElement(document, 'article', `item-card${equipped ? ' item-card--equipped' : ''}`);
      const preview = createElement(document, 'div', 'item-card__preview');
      preview.innerHTML = item.svg;
      const title = createElement(document, 'h3', '', item.name);
      const description = createElement(
        document,
        'p',
        'item-card__meta',
        unlocked ? (equipped ? 'Надет на компаньона' : 'Куплен') : `Стоимость: ${item.cost} звёздочек`,
      );
      const action = document.createElement('button');
      action.type = 'button';
      action.className = equipped ? 'secondary-button' : 'primary-button';
      if (!unlocked) {
        action.dataset.avatarAction = 'purchase';
        action.textContent = `Купить за ${item.cost} звёздочек`;
      } else if (equipped) {
        action.dataset.avatarAction = 'unequip';
        action.textContent = 'Снять';
      } else {
        action.dataset.avatarAction = 'equip';
        action.textContent = 'Надеть';
      }
      action.dataset.itemId = item.id;
      card.append(preview, title, description, action);
      items.append(card);
    }
    shop.append(items);
    root.append(shop);

    const badges = createElement(document, 'section', 'avatar-badges');
    badges.append(
      createElement(document, 'h2', '', 'Бейджи'),
      createElement(document, 'p', '', 'Полученные значки останутся в коллекции даже после покупки аксессуаров.'),
    );
    const badgeList = createElement(document, 'div', 'badge-list');
    const unlockedBadges = state.gamification?.badges ?? [];
    for (const badge of BADGE_DEFINITIONS) {
      const unlocked = unlockedBadges.includes(badge.id);
      const card = createElement(document, 'article', `badge-card${unlocked ? ' badge-card--unlocked' : ' badge-card--locked'}`);
      card.append(
        createElement(document, 'h3', '', badge.name),
        createElement(document, 'p', '', badge.description),
        createElement(document, 'strong', 'badge-card__status', unlocked ? 'Получен' : 'Ещё не получен'),
      );
      badgeList.append(card);
    }
    badges.append(badgeList);
    root.append(badges);
  }

  function onClick(event) {
    const button = event.target?.closest?.('[data-avatar-action]');
    if (!button || button.tagName !== 'BUTTON' || !root.contains(button)) return;
    const itemId = button.dataset.itemId;
    try {
      if (button.dataset.avatarAction === 'purchase') {
        purchaseAvatarItem(context.state, itemId);
        saveAndRender(`Предмет «${button.closest('.item-card')?.querySelector('h3')?.textContent ?? itemId}» куплен.`);
      } else if (button.dataset.avatarAction === 'equip') {
        equipAvatarItem(context.state, itemId);
        saveAndRender('Аксессуар надет на компаньона.');
      } else if (button.dataset.avatarAction === 'unequip') {
        unequipAvatarItem(context.state, itemId);
        saveAndRender('Аксессуар снят.');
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

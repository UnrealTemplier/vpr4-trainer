import { getRegisteredGenerators } from '../../generators/math/index.js';
import { getRecommendationDetails, getMasteryLabel, MASTERY_LEVELS } from '../../state/mastery.js';
import { getLevelProgress } from '../../state/gamification.js';
import { pluralize } from '../../generators/math/validators.js';
import { AVATAR_BASES, createAvatarSvg } from '../widgets/avatar-svg.js';
import {
  createElement,
  makeTaskLink,
  resolveContainer,
  taskNumberFromId,
} from './shared.js';

function starsText(value) {
  return `${value} ${pluralize(value, ['звёздочка', 'звёздочки', 'звёздочек'])}`;
}

function summaryCard(document, label, value, hint = '', className = '') {
  const card = createElement(document, 'div', `summary-card ${className}`.trim());
  card.append(
    createElement(document, 'span', 'summary-card__label', label),
    createElement(document, 'strong', 'summary-card__value', value),
  );
  if (hint) card.append(createElement(document, 'span', 'summary-card__hint', hint));
  return card;
}

function buildMasteryMeter(document, level) {
  const meter = createElement(document, 'span', 'skill-node__meter');
  meter.setAttribute('aria-hidden', 'true');
  for (let step = 1; step <= 4; step += 1) {
    const segment = createElement(
      document,
      'span',
      `skill-node__meter-seg${step <= level ? ' skill-node__meter-seg--active' : ''}`,
    );
    meter.append(segment);
  }
  return meter;
}

function renderRecommendations(container, context) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'panel home-recommendations');
  const recommendations = getRecommendationDetails(context.state);
  const header = createElement(document, 'div', 'panel-header');
  header.append(
    createElement(document, 'h2', '', 'Рекомендуем повторить'),
    createElement(
      document,
      'span',
      `count-badge${recommendations.length > 0 ? ' count-badge--warning' : ''}`,
      String(recommendations.length),
    ),
  );
  section.append(header);

  if (recommendations.length === 0) {
    const empty = createElement(document, 'div', 'empty-state empty-state--compact');
    empty.append(
      createElement(document, 'strong', '', 'Всё отлично!'),
      createElement(
        document,
        'p',
        '',
        'Особых рекомендаций пока нет. Выбирай любое задание в дереве навыков ниже.',
      ),
    );
    section.append(empty);
    container.append(section);
    return;
  }

  const list = createElement(document, 'ul', 'recommendation-list');
  for (const recommendation of recommendations) {
    const number = taskNumberFromId(recommendation.taskId);
    const meta = getRegisteredGenerators().find((generator) => generator.meta.id === recommendation.taskId)?.meta;
    const item = createElement(document, 'li', 'recommendation-list__item');
    const info = createElement(document, 'div', 'recommendation-list__info');
    const isError = recommendation.reason === 'error';
    const badge = createElement(
      document,
      'span',
      `status-pill ${isError ? 'status-pill--error' : 'status-pill--warning'}`,
      isError ? 'Ошибка' : 'Повторить',
    );
    const title = createElement(
      document,
      'span',
      'recommendation-list__title',
      `Задание №${number}: ${meta?.title ?? 'Тема'}`,
    );
    info.append(badge, title);
    const link = createElement(document, 'a', 'secondary-button button--compact', 'Открыть →');
    link.href = makeTaskLink(number, {
      seed: recommendation.seed ?? undefined,
      review: isError ? '1' : undefined,
    });
    item.append(info, link);
    list.append(item);
  }
  section.append(list);
  container.append(section);
}

function renderSkillTree(container, context) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'panel home-skills');
  const header = createElement(document, 'div', 'home-skills__header');
  const heading = createElement(document, 'div', 'home-skills__heading');
  heading.append(
    createElement(document, 'h2', '', 'Дерево навыков · Математика'),
    createElement(document, 'p', '', 'Выбери задание для тренировки. Левая полоса и значок показывают уровень мастерства.'),
  );
  const legend = createElement(document, 'div', 'mastery-legend');
  legend.setAttribute('aria-label', 'Легенда уровней мастерства');
  for (const item of MASTERY_LEVELS) {
    const entry = createElement(document, 'span', 'mastery-legend__item');
    entry.dataset.mastery = String(item.level);
    entry.append(
      createElement(document, 'span', 'mastery-legend__dot'),
      createElement(document, 'span', '', item.name),
    );
    legend.append(entry);
  }
  header.append(heading, legend);
  section.append(header);

  const tree = createElement(document, 'div', 'skill-tree');
  const generators = [...getRegisteredGenerators()].sort((first, second) => first.meta.taskNumber - second.meta.taskNumber);
  for (const generator of generators) {
    const { meta } = generator;
    const skill = context.state.skills?.[meta.id] ?? {};
    const level = Math.max(0, Math.min(4, Number(skill.masteryLevel) || 0));
    const node = createElement(document, 'article', 'skill-node');
    node.dataset.mastery = String(level);
    node.dataset.taskId = meta.id;

    const number = createElement(document, 'span', 'skill-node__number', String(meta.taskNumber).padStart(2, '0'));
    const text = createElement(document, 'div', 'skill-node__text');
    text.append(createElement(document, 'h3', '', `Задание №${meta.taskNumber}. ${meta.title}`));

    const metaRow = createElement(document, 'div', 'skill-node__meta');
    const levelPill = createElement(document, 'span', 'mastery-pill', getMasteryLabel(level));
    levelPill.dataset.mastery = String(level);
    const stats = createElement(
      document,
      'span',
      'skill-node__stats',
      `Решено ${Number(skill.correct) || 0} из ${Number(skill.attempts) || 0}`,
    );
    metaRow.append(levelPill, buildMasteryMeter(document, level), stats);
    text.append(metaRow);

    const link = createElement(document, 'a', 'secondary-button button--compact skill-node__action', 'Тренировать');
    link.href = makeTaskLink(meta.taskNumber);
    node.append(number, text, link);
    tree.append(node);
  }
  section.append(tree);
  container.append(section);
}

export function renderHome(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  root.replaceChildren();
  const state = context.state;
  const progress = getLevelProgress(state.gamification?.xp ?? 0);
  const streak = state.gamification?.streak ?? {};
  const stars = Number(state.gamification?.stars) || 0;
  const avatar = state.profile?.avatar ?? { base: 'owl', unlockedItems: [], equipped: [] };
  const baseName = AVATAR_BASES.find((item) => item.id === avatar.base)?.name ?? 'Сова';
  const remainingXp = Math.max(0, progress.xpForNextLevel - progress.xpIntoLevel);
  const progressPercent = Math.round(progress.progress * 100);

  /* Зона 1: Приветствие + компаньон */
  const welcome = createElement(document, 'section', 'panel home-welcome');
  const welcomeText = createElement(document, 'div', 'home-welcome__text');
  welcomeText.append(
    createElement(document, 'span', 'page-header__eyebrow', 'Подготовка к ВПР по математике'),
    createElement(document, 'h1', '', `Привет, ${state.profile?.name ?? 'Ученик'}!`),
    createElement(document, 'p', '', 'Решай задания по одному с подсказками и разбором или проверь силы в пробном варианте на 45 минут.'),
  );
  const quickActions = createElement(document, 'div', 'home-welcome__actions');
  const examQuickLink = createElement(document, 'a', 'primary-button', 'Пробный ВПР (45 мин)');
  examQuickLink.href = '#/exam';
  const errorsQuickLink = createElement(document, 'a', 'secondary-button', 'Работа над ошибками');
  errorsQuickLink.href = '#/errors';
  const companionQuickLink = createElement(document, 'a', 'secondary-button', 'Мой компаньон');
  companionQuickLink.href = '#/avatar';
  quickActions.append(examQuickLink, errorsQuickLink, companionQuickLink);
  welcomeText.append(quickActions);

  const companionCard = createElement(document, 'a', 'home-welcome__companion');
  companionCard.href = '#/avatar';
  companionCard.setAttribute('aria-label', `Открыть компаньона: ${baseName}`);
  const companionPreview = createElement(document, 'div', 'home-welcome__companion-svg');
  companionPreview.innerHTML = createAvatarSvg(avatar);
  const companionMeta = createElement(document, 'div', 'home-welcome__companion-meta');
  companionMeta.append(
    createElement(document, 'span', 'home-welcome__companion-label', 'Твой компаньон'),
    createElement(document, 'strong', 'home-welcome__companion-name', baseName),
    createElement(document, 'span', 'home-welcome__companion-stars', starsText(stars)),
  );
  companionCard.append(companionPreview, companionMeta);
  welcome.append(welcomeText, companionCard);
  root.append(welcome);

  /* Зона 2: Дашборд (Прогресс + Рекомендации) */
  const overview = createElement(document, 'div', 'home-overview');
  const summary = createElement(document, 'section', 'panel home-summary');
  const summaryHeader = createElement(document, 'div', 'panel-header');
  summaryHeader.append(
    createElement(document, 'h2', '', 'Твой прогресс'),
    createElement(
      document,
      'span',
      'streak-freeze',
      `Заморозок серии в месяце: ${streak.freezesLeft ?? 0}`,
    ),
  );
  const cards = createElement(document, 'div', 'summary-grid');
  cards.append(
    summaryCard(document, 'Уровень', String(progress.level), '', 'summary-card--level'),
    summaryCard(document, 'Опыт', `${progress.xpIntoLevel} XP`, `из ${progress.xpForNextLevel}`),
    summaryCard(document, 'Серия дней', String(streak.current ?? 0), `лучшая: ${streak.best ?? 0}`, 'summary-card--streak'),
    summaryCard(document, 'Звёздочки', String(stars), 'для магазина', 'summary-card--stars'),
  );
  const xpBlock = createElement(document, 'div', 'xp-block');
  const xpLabels = createElement(document, 'div', 'xp-block__labels');
  xpLabels.append(
    createElement(document, 'span', '', `До уровня ${progress.level + 1}: осталось ${remainingXp} XP`),
    createElement(document, 'strong', '', `${progressPercent}%`),
  );
  const xpBar = createElement(document, 'div', 'xp-bar');
  xpBar.setAttribute('role', 'progressbar');
  xpBar.setAttribute('aria-valuemin', '0');
  xpBar.setAttribute('aria-valuemax', String(progress.xpForNextLevel));
  xpBar.setAttribute('aria-valuenow', String(progress.xpIntoLevel));
  const xpFill = createElement(document, 'span', 'xp-bar__fill');
  xpFill.style.width = `${progressPercent}%`;
  xpBar.append(xpFill);
  xpBlock.append(xpLabels, xpBar);
  summary.append(summaryHeader, cards, xpBlock);
  overview.append(summary);

  renderRecommendations(overview, context);
  root.append(overview);

  /* Зона 3: Дерево навыков */
  renderSkillTree(root, context);

  /* Зона 4: Пробный экзамен */
  const actions = createElement(document, 'section', 'panel home-actions');
  const actionsText = createElement(document, 'div', 'home-actions__text');
  actionsText.append(
    createElement(document, 'h2', '', 'Готов проверить себя целиком?'),
    createElement(document, 'p', '', 'Пробный ВПР состоит из 11 заданий и длится 45 минут — без подсказок, как на настоящей работе.'),
  );
  const actionsButtons = createElement(document, 'div', 'home-actions__buttons');
  const examLink = createElement(document, 'a', 'primary-button home-exam-button', 'Пробный ВПР (45 мин)');
  examLink.href = '#/exam';
  const errorsLink = createElement(document, 'a', 'secondary-button', 'Работа над ошибками');
  errorsLink.href = '#/errors';
  actionsButtons.append(examLink, errorsLink);
  actions.append(actionsText, actionsButtons);
  root.append(actions);
  return null;
}

export const createHomeView = renderHome;
export default renderHome;

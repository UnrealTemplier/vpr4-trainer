import { getRegisteredGenerators } from '../../generators/math/index.js';
import { getRecommendationDetails, getMasteryLabel } from '../../state/mastery.js';
import { getLevelProgress } from '../../state/gamification.js';
import {
  createElement,
  makeTaskLink,
  resolveContainer,
  taskNumberFromId,
} from './shared.js';

function summaryCard(document, label, value, className = '') {
  const card = createElement(document, 'div', `summary-card ${className}`.trim());
  card.append(
    createElement(document, 'span', 'summary-card__label', label),
    createElement(document, 'strong', 'summary-card__value', value),
  );
  return card;
}

function renderRecommendations(container, context) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'panel home-recommendations');
  const title = createElement(document, 'h2', '', 'Рекомендуем повторить сегодня');
  section.append(title);
  const recommendations = getRecommendationDetails(context.state);
  if (recommendations.length === 0) {
    section.append(createElement(
      document,
      'p',
      'home-recommendations__empty',
      'Особых рекомендаций нет. Выбирай любое задание в дереве навыков ниже.',
    ));
    container.append(section);
    return;
  }
  const list = createElement(document, 'ul', 'recommendation-list');
  for (const recommendation of recommendations) {
    const number = taskNumberFromId(recommendation.taskId);
    const meta = getRegisteredGenerators().find((generator) => generator.meta.id === recommendation.taskId)?.meta;
    const item = createElement(document, 'li', 'recommendation-list__item');
    const reason = recommendation.reason === 'error'
      ? 'Разобрать ошибку'
      : 'Повторить тему';
    const link = createElement(document, 'a', 'recommendation-list__link', `Задание №${number}: ${meta?.title ?? 'Тема'}`);
    link.href = makeTaskLink(number, {
      seed: recommendation.seed ?? undefined,
      review: recommendation.reason === 'error' ? '1' : undefined,
    });
    item.append(
      createElement(document, 'span', 'recommendation-list__reason', reason),
      link,
    );
    list.append(item);
  }
  section.append(list);
  container.append(section);
}

function renderSkillTree(container, context) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'home-skills');
  const heading = createElement(document, 'div', 'section-heading');
  heading.append(
    createElement(document, 'h2', '', 'Дерево навыков'),
    createElement(document, 'p', '', 'Цвет узла показывает уровень мастерства. Нажми на задание, чтобы начать тренировку.'),
  );
  section.append(heading);
  const tree = createElement(document, 'div', 'skill-tree skill-tree--vertical');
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
    text.append(
      createElement(document, 'h3', '', `Задание №${meta.taskNumber}. ${meta.title}`),
      createElement(document, 'p', 'skill-node__meta', `${getMasteryLabel(level)} · решено ${Number(skill.correct) || 0} из ${Number(skill.attempts) || 0}`),
    );
    const link = createElement(document, 'a', 'secondary-button skill-node__action', 'Тренировать');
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
  const welcome = createElement(document, 'section', 'panel home-welcome');
  const welcomeText = createElement(document, 'div', 'home-welcome__text');
  welcomeText.append(
    createElement(document, 'h1', '', `Привет, ${state.profile?.name ?? 'Ученик'}!`),
    createElement(document, 'p', '', 'Тренируй математику ВПР по одному заданию или проверь себя на пробном экзамене.'),
  );
  const companionLink = createElement(document, 'a', 'secondary-button', 'Открыть компаньона');
  companionLink.href = '#/avatar';
  welcomeText.append(companionLink);
  welcome.append(welcomeText);
  root.append(welcome);

  const summary = createElement(document, 'section', 'home-summary panel');
  const cards = createElement(document, 'div', 'summary-grid');
  cards.append(
    summaryCard(document, 'Уровень', String(progress.level)),
    summaryCard(document, 'Опыт', `${progress.xpIntoLevel} из ${progress.xpForNextLevel} XP`),
    summaryCard(document, 'Серия дней', String(streak.current ?? 0), 'summary-card--streak'),
    summaryCard(document, 'Звёздочки', String(state.gamification?.stars ?? 0), 'summary-card--stars'),
  );
  const xpBar = createElement(document, 'div', 'xp-bar');
  xpBar.setAttribute('role', 'progressbar');
  xpBar.setAttribute('aria-valuemin', '0');
  xpBar.setAttribute('aria-valuemax', String(progress.xpForNextLevel));
  xpBar.setAttribute('aria-valuenow', String(progress.xpIntoLevel));
  const xpFill = createElement(document, 'span', 'xp-bar__fill');
  xpFill.style.width = `${Math.round(progress.progress * 100)}%`;
  xpBar.append(xpFill);
  const freezeNote = createElement(
    document,
    'p',
    'streak-freeze',
    `Заморозок серии на этот месяц: ${streak.freezesLeft ?? 0}.`,
  );
  summary.append(cards, xpBar, freezeNote);
  root.append(summary);

  renderRecommendations(root, context);
  renderSkillTree(root, context);

  const actions = createElement(document, 'section', 'home-actions panel');
  const examLink = createElement(document, 'a', 'primary-button home-exam-button', 'Пробный ВПР (45 мин)');
  examLink.href = '#/exam';
  const errorsLink = createElement(document, 'a', 'secondary-button', 'Работа над ошибками');
  errorsLink.href = '#/errors';
  actions.append(
    createElement(document, 'h2', '', 'Проверь себя'),
    createElement(document, 'p', '', 'Пробный ВПР состоит из 11 заданий и длится 45 минут.'),
    examLink,
    errorsLink,
  );
  root.append(actions);
  return null;
}

export const createHomeView = renderHome;
export default renderHome;

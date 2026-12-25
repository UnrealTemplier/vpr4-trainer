import { getRegisteredGenerators } from '../../generators/math/index.js';
import { getRegisteredRussianGenerators } from '../../generators/russian/index.js';
import { getRecommendationDetails, getMasteryLabel, MASTERY_LEVELS } from '../../state/mastery.js';
import { getLevelProgress } from '../../state/gamification.js';
import { pluralize } from '../../generators/math/validators.js';
import { getRussianConfig } from '../../engine/russian-bank.js';
import { calculateCombinedRussianScore } from '../../engine/exam-builder.js';
import { dismissNotification } from '../../state/parent-store.js';
import { AVATAR_BASES, createAvatarSvg } from '../widgets/avatar-svg.js';
import {
  createElement,
  getTaskMeta,
  makeTaskLink,
  resolveContainer,
  subjectFromTaskId,
  taskNumberFromId,
} from './shared.js';

function starsText(value) {
  return `${value} ${pluralize(value, ['звёздочка', 'звёздочки', 'звёздочек'])}`;
}

function subjectLabel(subject) {
  return subject === 'russian' ? 'Русский язык' : 'Математика';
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

function generatorsForSubject(subject) {
  return subject === 'russian' ? getRegisteredRussianGenerators() : getRegisteredGenerators();
}

function latestGradedPart(state, part) {
  return (Array.isArray(state.examHistory) ? state.examHistory : [])
    .filter((exam) => exam?.subject === 'russian'
      && exam?.part === part
      && exam?.status === 'graded'
      && Number.isInteger(exam?.primaryScore))
    .sort((first, second) => new Date(second.reviewedAt ?? second.date ?? 0).getTime()
      - new Date(first.reviewedAt ?? first.date ?? 0).getTime())[0] ?? null;
}

function combinedRussianResult(state) {
  const part1 = latestGradedPart(state, 'part1');
  const part2 = latestGradedPart(state, 'part2');
  const combined = calculateCombinedRussianScore(part1, part2, getRussianConfig());
  if (!combined) return null;
  return { ...combined, part1, part2 };
}

function renderSubjectSwitch(container, context, activeSubject) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'home-subject-switch');
  section.setAttribute('aria-label', 'Выбор предмета');
  for (const subject of ['math', 'russian']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = subject === activeSubject ? 'primary-button' : 'secondary-button';
    button.dataset.subject = subject;
    button.textContent = subjectLabel(subject);
    button.setAttribute('aria-pressed', String(subject === activeSubject));
    section.append(button);
  }
  const future = createElement(document, 'span', 'home-subject-switch__future', '3-й предмет — скоро');
  future.setAttribute('aria-disabled', 'true');
  section.append(future);
  container.append(section);
}

function renderNotifications(container, context) {
  const state = context.state;
  const notification = Array.isArray(state.pendingNotifications) ? state.pendingNotifications[0] : null;
  if (!notification) return;
  const document = container.ownerDocument;
  const banner = createElement(document, 'section', 'message message--info home-notification');
  banner.setAttribute('role', 'status');
  const text = notification.message
    ?? `Родитель проверил работу! Оценка: «${notification.grade ?? '—'}».`;
  const xp = Number(notification.xpAwarded) || 0;
  banner.append(createElement(document, 'p', '', xp > 0 ? `${text} Начислено ${xp} XP.` : text));
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary-button button--compact';
  button.dataset.notificationDismiss = String(notification.id ?? '');
  button.textContent = 'Понятно';
  banner.append(button);
  container.append(banner);
}

function renderRecommendations(container, context) {
  const document = container.ownerDocument;
  const state = context.state;
  const section = createElement(document, 'section', 'panel home-recommendations');
  const pinnedIds = Array.isArray(state.parent?.pinnedTopics)
    ? state.parent.pinnedTopics.filter((taskId) => subjectFromTaskId(taskId)).slice(0, 3)
    : [];
  const pinned = pinnedIds.map((taskId) => ({ taskId, reason: 'pinned', seed: null }));
  const regular = getRecommendationDetails(state).filter((item) => !pinnedIds.includes(item.taskId));
  const recommendations = [...pinned, ...regular];
  const header = createElement(document, 'div', 'panel-header');
  header.append(
    createElement(document, 'h2', '', 'Рекомендуем повторить сегодня'),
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
    const subject = subjectFromTaskId(recommendation.taskId);
    const meta = subject ? getTaskMeta(recommendation.taskId, subject) : null;
    if (!meta) continue;
    const number = taskNumberFromId(recommendation.taskId);
    const item = createElement(document, 'li', 'recommendation-list__item');
    const info = createElement(document, 'div', 'recommendation-list__info');
    const isError = recommendation.reason === 'error';
    const isPinned = recommendation.reason === 'pinned';
    const badge = createElement(
      document,
      'span',
      `status-pill ${isError ? 'status-pill--error' : 'status-pill--warning'}`,
      isError ? 'Ошибка' : (isPinned ? 'В плане' : 'Повторить'),
    );
    const title = createElement(
      document,
      'span',
      'recommendation-list__title',
      `${subjectLabel(subject)} · Задание №${number}: ${meta.title}`,
    );
    info.append(badge, title);
    const link = createElement(document, 'a', 'secondary-button button--compact', 'Открыть →');
    link.href = makeTaskLink(number, {
      seed: recommendation.seed ?? undefined,
      review: isError ? '1' : undefined,
    }, subject);
    item.append(info, link);
    list.append(item);
  }
  if (list.children.length === 0) {
    section.append(createElement(document, 'p', '', 'В плане пока нет доступных тем.'));
  } else {
    section.append(list);
  }
  container.append(section);
}

function renderSkillNode(document, generator, context, subject) {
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
  link.href = makeTaskLink(meta.taskNumber, {}, subject);
  node.append(number, text, link);
  return node;
}

function renderSkillTree(container, context, subject) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'panel home-skills');
  const header = createElement(document, 'div', 'home-skills__header');
  const heading = createElement(document, 'div', 'home-skills__heading');
  heading.append(
    createElement(document, 'h2', '', `Дерево навыков · ${subjectLabel(subject)}`),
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

  const generators = generatorsForSubject(subject)
    .slice()
    .sort((first, second) => first.meta.taskNumber - second.meta.taskNumber);
  if (subject === 'math') {
    const tree = createElement(document, 'div', 'skill-tree');
    for (const generator of generators) tree.append(renderSkillNode(document, generator, context, subject));
    section.append(tree);
  } else {
    for (const part of [
      { id: 'part1', title: 'Часть 1 · Задания 1–3', predicate: (number) => number <= 3 },
      { id: 'part2', title: 'Часть 2 · Задания 4–15', predicate: (number) => number >= 4 },
    ]) {
      const partSection = createElement(document, 'section', 'home-skills__part');
      partSection.dataset.part = part.id;
      partSection.append(createElement(document, 'h3', 'home-skills__part-title', part.title));
      const tree = createElement(document, 'div', 'skill-tree');
      for (const generator of generators.filter((item) => part.predicate(item.meta.taskNumber))) {
        tree.append(renderSkillNode(document, generator, context, subject));
      }
      partSection.append(tree);
      section.append(partSection);
    }
  }
  container.append(section);
}

function renderActions(container, context, subject) {
  const document = container.ownerDocument;
  const actions = createElement(document, 'section', 'panel home-actions');
  const actionsText = createElement(document, 'div', 'home-actions__text');
  const actionsButtons = createElement(document, 'div', 'home-actions__buttons');
  if (subject === 'russian') {
    actionsText.append(
      createElement(document, 'h2', '', 'Боевой ВПР и тренировки'),
      createElement(document, 'p', '', 'Выбери часть работы или тренируй отдельные задания из дерева навыков.'),
    );
    const part1Link = createElement(document, 'a', 'primary-button home-exam-button', 'Боевой ВПР — Часть 1 (45 мин)');
    part1Link.href = '#/exam/russian/part1';
    const part2Link = createElement(document, 'a', 'primary-button home-exam-button', 'Боевой ВПР — Часть 2 (45 мин)');
    part2Link.href = '#/exam/russian/part2';
    const firstTaskLink = createElement(document, 'a', 'secondary-button', 'Открыть задание №1');
    firstTaskLink.href = '#/train/russian/1';
    const errorsLink = createElement(document, 'a', 'secondary-button', 'Работа над ошибками');
    errorsLink.href = '#/errors';
    actionsButtons.append(part1Link, part2Link, firstTaskLink, errorsLink);
  } else {
    actionsText.append(
      createElement(document, 'h2', '', 'Готов проверить себя целиком?'),
      createElement(document, 'p', '', 'Пробный ВПР состоит из 11 заданий и длится 45 минут — без подсказок, как на настоящей работе.'),
    );
    const examLink = createElement(document, 'a', 'primary-button home-exam-button', 'Пробный ВПР (45 мин)');
    examLink.href = '#/exam';
    const errorsLink = createElement(document, 'a', 'secondary-button', 'Работа над ошибками');
    errorsLink.href = '#/errors';
    actionsButtons.append(examLink, errorsLink);
  }
  actions.append(actionsText, actionsButtons);
  container.append(actions);
}

export function renderHome(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  const state = context.state;
  const requestedSubject = context.subject ?? state.settings?.activeSubject ?? 'math';
  const subject = requestedSubject === 'russian' ? 'russian' : 'math';
  const progress = getLevelProgress(state.gamification?.xp ?? 0);
  const streak = state.gamification?.streak ?? {};
  const stars = Number(state.gamification?.stars) || 0;
  const avatar = state.profile?.avatar ?? { base: 'owl', unlockedItems: [], equipped: [] };
  const baseName = AVATAR_BASES.find((item) => item.id === avatar.base)?.name ?? 'Сова';
  const remainingXp = Math.max(0, progress.xpForNextLevel - progress.xpIntoLevel);
  const progressPercent = Math.round(progress.progress * 100);

  root.replaceChildren();
  renderSubjectSwitch(root, context, subject);
  renderNotifications(root, context);

  const welcome = createElement(document, 'section', 'panel home-welcome');
  const welcomeText = createElement(document, 'div', 'home-welcome__text');
  welcomeText.append(
    createElement(document, 'span', 'page-header__eyebrow', `Подготовка к ВПР по ${subject === 'russian' ? 'русскому языку' : 'математике'}`),
    createElement(document, 'h1', '', `Привет, ${state.profile?.name ?? 'Ученик'}!`),
    createElement(
      document,
      'p',
      '',
      subject === 'russian'
        ? 'Тренируй задания русского языка по одному и повторяй темы, которые вызывают трудности.'
        : 'Решай задания по одному с подсказками и разбором или проверь силы в пробном варианте на 45 минут.',
    ),
  );
  const quickActions = createElement(document, 'div', 'home-welcome__actions');
  const quickLink = createElement(
    document,
    'a',
    'primary-button',
    subject === 'russian' ? 'Открыть задание №1' : 'Пробный ВПР (45 мин)',
  );
  quickLink.href = subject === 'russian' ? '#/train/russian/1' : '#/exam';
  const errorsQuickLink = createElement(document, 'a', 'secondary-button', 'Работа над ошибками');
  errorsQuickLink.href = '#/errors';
  const companionQuickLink = createElement(document, 'a', 'secondary-button', 'Мой компаньон');
  companionQuickLink.href = '#/avatar';
  quickActions.append(quickLink, errorsQuickLink, companionQuickLink);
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
  const combined = subject === 'russian' ? combinedRussianResult(state) : null;
  if (combined) {
    cards.append(summaryCard(
      document,
      'Сводная оценка Ч.1 + Ч.2',
      combined.combinedGrade ? `«${combined.combinedGrade}»` : `${combined.combinedScore} / 38`,
      `${combined.combinedScore} из 38 баллов`,
      'summary-card--combined',
    ));
  }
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
  renderSkillTree(root, context, subject);
  renderActions(root, context, subject);

  let nestedCleanup = null;
  function rerender() {
    if (typeof nestedCleanup === 'function') nestedCleanup();
    root.removeEventListener('click', onClick);
    nestedCleanup = renderHome(root, context);
  }

  function onClick(event) {
    const subjectButton = event.target?.closest?.('button[data-subject]');
    if (subjectButton && root.contains(subjectButton)) {
      const nextSubject = subjectButton.dataset.subject === 'russian' ? 'russian' : 'math';
      if (nextSubject === subject) return;
      if (!state.settings) state.settings = {};
      state.settings.activeSubject = nextSubject;
      if (typeof context.save === 'function') context.save();
      context.refreshHeader?.();
      if (typeof context.navigate === 'function') context.navigate('#/home');
      else rerender();
      return;
    }
    const dismissButton = event.target?.closest?.('[data-notification-dismiss]');
    if (dismissButton && root.contains(dismissButton)) {
      dismissNotification(state, dismissButton.dataset.notificationDismiss);
      if (typeof context.save === 'function') context.save();
      context.refreshHeader?.();
      rerender();
    }
  }

  root.addEventListener('click', onClick);
  return () => {
    root.removeEventListener('click', onClick);
    if (typeof nestedCleanup === 'function') nestedCleanup();
  };
}

export const createHomeView = renderHome;
export default renderHome;

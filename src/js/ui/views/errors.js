import { getRecommendationDetails } from '../../state/mastery.js';
import {
  createElement,
  getTaskMeta,
  makeTaskLink,
  resolveContainer,
  subjectFromTaskId,
  taskNumberFromId,
} from './shared.js';

function formatDate(value) {
  if (!value) return 'Дата не указана';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date);
}

function subjectLabel(subject) {
  return subject === 'russian' ? 'Русский язык' : 'Математика';
}

export function renderErrors(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  root.replaceChildren();

  const header = createElement(document, 'div', 'page-header');
  const headerText = createElement(document, 'div', 'page-header__text');
  headerText.append(
    createElement(document, 'span', 'page-header__eyebrow', 'Повторение тем'),
    createElement(document, 'h1', '', 'Работа над ошибками'),
    createElement(
      document,
      'p',
      '',
      'Здесь собраны темы математики и русского языка, которые стоит закрепить. После двух верных решений в разные дни задача исчезнет из очереди.',
    ),
  );
  const headerActions = createElement(document, 'div', 'page-header__actions');
  const back = createElement(document, 'a', 'secondary-button', '← На главную');
  back.href = '#/home';
  headerActions.append(back);
  header.append(headerText, headerActions);
  root.append(header);

  const recommendations = getRecommendationDetails(context.state);
  const panel = createElement(document, 'section', 'panel errors-panel');
  const panelHeader = createElement(document, 'div', 'panel-header');
  panelHeader.append(
    createElement(document, 'h2', '', 'Очередь повторения'),
    createElement(
      document,
      'span',
      `count-badge${recommendations.length > 0 ? ' count-badge--warning' : ''}`,
      `В очереди: ${recommendations.length}`,
    ),
  );
  panel.append(panelHeader);

  if (recommendations.length === 0) {
    const empty = createElement(document, 'div', 'empty-state empty-state--success');
    empty.append(
      createElement(document, 'h3', '', 'Очередь ошибок пуста'),
      createElement(
        document,
        'p',
        '',
        'Отличная работа! Все сложные темы разобраны. Можно перейти к новым заданиям на главной странице.',
      ),
    );
    const homeLink = createElement(document, 'a', 'primary-button', 'Перейти к заданиям');
    homeLink.href = '#/home';
    empty.append(homeLink);
    panel.append(empty);
  } else {
    const list = createElement(document, 'ul', 'error-list');
    for (const recommendation of recommendations) {
      const subject = subjectFromTaskId(recommendation.taskId) ?? 'math';
      const number = taskNumberFromId(recommendation.taskId);
      const meta = getTaskMeta(recommendation.taskId, subject);
      const queueEntry = context.state.errorQueue?.find((entry) => entry.taskId === recommendation.taskId);
      const isError = recommendation.reason === 'error';
      const item = createElement(document, 'li', 'error-list__item');

      const numBadge = createElement(document, 'span', 'error-list__number', String(number).padStart(2, '0'));
      const details = createElement(document, 'div', 'error-list__details');
      details.append(createElement(document, 'h3', '', `Задание №${number}. ${meta?.title ?? 'Тема'}`));
      const badges = createElement(document, 'div', 'error-list__meta');
      badges.append(
        createElement(document, 'span', 'meta-tag', subjectLabel(subject)),
        createElement(
          document,
          'span',
          `status-pill ${isError ? 'status-pill--error' : 'status-pill--warning'}`,
          isError ? 'Ошибка' : 'Требуется повторение',
        ),
        createElement(document, 'span', 'meta-tag', formatDate(queueEntry?.failedAt)),
        createElement(document, 'span', 'meta-tag', `Исправлений: ${queueEntry?.fixesCount ?? 0} из 2`),
      );
      details.append(badges);

      const link = createElement(document, 'a', 'primary-button button--compact', 'Повторить задание →');
      link.href = makeTaskLink(number, {
        seed: recommendation.seed ?? undefined,
        review: '1',
      }, subject);
      item.append(numBadge, details, link);
      list.append(item);
    }
    panel.append(list);
  }
  root.append(panel);
  return null;
}

export const createErrorsView = renderErrors;
export default renderErrors;

import { getRecommendationDetails } from '../../state/mastery.js';
import {
  createElement,
  getTaskMeta,
  makeTaskLink,
  resolveContainer,
  taskNumberFromId,
} from './shared.js';

function formatDate(value) {
  if (!value) return 'Дата не указана';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' }).format(date);
}

export function renderErrors(container, context) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  root.replaceChildren();
  const heading = createElement(document, 'div', 'section-heading');
  heading.append(
    createElement(document, 'h1', '', 'Работа над ошибками'),
    createElement(document, 'p', '', 'Здесь собраны темы, которые стоит повторить. После двух верных решений в разные дни задача исчезнет из очереди.'),
  );
  const back = createElement(document, 'a', 'secondary-button', 'Вернуться на главную');
  back.href = '#/home';
  heading.append(back);
  root.append(heading);

  const recommendations = getRecommendationDetails(context.state);
  const panel = createElement(document, 'section', 'panel errors-panel');
  panel.append(createElement(document, 'h2', '', `В очереди: ${recommendations.length}`));
  if (recommendations.length === 0) {
    panel.append(createElement(
      document,
      'p',
      'errors-panel__empty',
      'Очередь ошибок пуста. Отличная работа! Можно выбрать новое задание на главной странице.',
    ));
  } else {
    const list = createElement(document, 'ul', 'error-list');
    for (const recommendation of recommendations) {
      const number = taskNumberFromId(recommendation.taskId);
      const meta = getTaskMeta(number);
      const queueEntry = context.state.errorQueue?.find((entry) => entry.taskId === recommendation.taskId);
      const item = createElement(document, 'li', 'error-list__item');
      const details = createElement(document, 'div', 'error-list__details');
      details.append(
        createElement(document, 'h3', '', `Задание №${number}. ${meta?.title ?? 'Тема'}`),
        createElement(
          document,
          'p',
          '',
          `${recommendation.reason === 'error' ? 'Ошибка' : 'Требуется повторение'} · ${formatDate(queueEntry?.failedAt)} · исправлений: ${queueEntry?.fixesCount ?? 0}`,
        ),
      );
      const link = createElement(document, 'a', 'primary-button', 'Повторить это задание');
      link.href = makeTaskLink(number, {
        seed: recommendation.seed ?? undefined,
        review: '1',
      });
      item.append(details, link);
      list.append(item);
    }
    panel.append(list);
  }
  root.append(panel);
  return null;
}

export const createErrorsView = renderErrors;
export default renderErrors;

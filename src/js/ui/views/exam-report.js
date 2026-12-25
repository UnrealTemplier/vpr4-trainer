import { formatExamTime } from '../../engine/exam-session.js';
import { getGenerator } from '../../generators/math/index.js';
import { getDefaultExamHash, getSubjectLabel } from '../../engine/subject-registry.js';
import { createGridDraw } from '../widgets/grid-draw.js';
import { renderRussianExamReport } from './russian-exam-report.js';
import {
  createElement,
  formatAnswer,
  hasNumberedSteps,
  makeTaskLink,
  printWithExpandedDetails,
  resolveContainer,
} from './shared.js';

function taskIdForNumber(number) {
  return `math_${String(number).padStart(2, '0')}`;
}

function reportExamId(route) {
  if (typeof route === 'string') return route;
  return route?.examId ?? route?.params?.examId ?? '';
}

function reportDescriptor(exam, number) {
  const taskId = taskIdForNumber(number);
  return (Array.isArray(exam?.tasks) ? exam.tasks : []).find((task) => (
    task.number === number || task.taskId === taskId
  )) ?? null;
}

function reportTask(exam, number) {
  const descriptor = reportDescriptor(exam, number);
  if (!descriptor) return null;
  if (descriptor.promptHtml && Object.prototype.hasOwnProperty.call(descriptor, 'correctAnswer')) {
    return descriptor;
  }
  const generator = getGenerator(number) ?? getGenerator(descriptor.taskId);
  if (!generator) return null;
  try {
    return generator.generate(descriptor.seed, descriptor.difficulty);
  } catch {
    return null;
  }
}

function reportScore(exam, taskId, number) {
  const perTask = exam?.perTask ?? {};
  return perTask[taskId] ?? perTask[number] ?? 0;
}

function formatExamDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата не указана';
  return date.toLocaleString('ru-RU');
}

function renderHistory(container, exams, currentId = '', fromParent = false) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'panel exam-report-history');
  const header = createElement(document, 'div', 'panel-header');
  header.append(
    createElement(document, 'h2', '', 'История работ'),
    createElement(document, 'span', 'count-badge', String(Array.isArray(exams) ? exams.length : 0)),
  );
  section.append(header);
  if (!Array.isArray(exams) || exams.length === 0) {
    section.append(createElement(document, 'p', 'exam-report-history__empty', 'Пока нет сохранённых работ.'));
    container.append(section);
    return;
  }
  const list = createElement(document, 'ul', 'exam-report-history__list');
  for (const exam of exams) {
    const isCurrent = exam.id === currentId;
    const pending = exam.status === 'pending_review';
    const hasPart = Boolean(exam.part);
    const item = createElement(
      document,
      'li',
      `exam-report-history__item${isCurrent ? ' exam-report-history__item--current' : ''}`,
    );
    const link = createElement(document, 'a', 'exam-report-history__link');
    link.href = `#/report/${encodeURIComponent(exam.id)}${fromParent ? '?from=parent' : ''}`;
    const gradeBadge = createElement(
      document,
      'span',
      'grade-badge',
      pending
        ? 'Ожидает проверки'
        : (hasPart
          ? `${exam.part === 'part1' ? 'Ч.1' : 'Ч.2'} · «${exam.grade ?? '—'}»`
          : `Оценка «${exam.grade ?? '—'}»`),
    );
    gradeBadge.dataset.grade = pending ? 'pending' : String(exam.grade ?? '');
    const meta = createElement(document, 'span', 'exam-report-history__meta');
    const scoreText = pending
      ? `автоматически ${exam.autoScore ?? 0} б.`
      : `${exam.primaryScore ?? 0} из ${exam.maxScore ?? '—'} б.`;
    meta.append(
      createElement(document, 'strong', '', formatExamDate(exam.date)),
      createElement(
        document,
        'span',
        '',
        `${getSubjectLabel(exam.subject ?? 'math')} · ${scoreText} · ${formatExamTime(exam.durationSec)}`,
      ),
    );
    const label = createElement(
      document,
      'span',
      'exam-report-history__action',
      isCurrent ? 'Открыт сейчас' : 'Открыть отчёт →',
    );
    link.append(gradeBadge, meta, label);
    item.append(link);
    list.append(item);
  }
  section.append(list);
  container.append(section);
}

function renderTaskDetails(document, exam, number, cleanups) {
  const taskId = taskIdForNumber(number);
  const descriptor = reportDescriptor(exam, number);
  const task = reportTask(exam, number);
  const generator = getGenerator(number);
  const details = document.createElement('details');
  details.className = 'exam-report__details';
  const summary = document.createElement('summary');
  summary.textContent = 'Открыть условие и разбор';
  details.append(summary);
  const content = createElement(document, 'div', 'exam-report__details-content');
  if (task) {
    const answers = exam.answers ?? exam.userAnswers ?? {};
    const condition = createElement(document, 'div', 'exam-report__condition');
    condition.innerHTML = task.promptHtml ?? '';
    content.append(condition);
    if (number === 5 && task.figure?.cells) {
      const visual = createElement(document, 'div', 'exam-report__visual');
      const userAnswer = answers[taskId];
      const userConstruction = userAnswer?.construction
        ?? (userAnswer && typeof userAnswer === 'object' && userAnswer.kind ? userAnswer : null);
      const referenceConstruction = task.correctAnswer?.construction
        ?? task.construction?.reference
        ?? null;
      const widget = createGridDraw(visual, {
        columns: task.grid?.columns ?? 10,
        rows: task.grid?.rows ?? 8,
        mode: 'view',
        readOnly: true,
        figureCells: task.figure.cells,
        cellSize: 34,
        padding: 20,
        value: userConstruction,
        referenceValue: referenceConstruction,
      });
      cleanups.push(() => widget.destroy());
      content.append(visual);
    } else if (task.visualSvg) {
      const visual = createElement(document, 'div', 'exam-report__visual');
      visual.innerHTML = task.visualSvg;
      content.append(visual);
    }
    const answersBox = createElement(document, 'div', 'exam-report__answers');
    answersBox.append(
      createElement(document, 'p', 'exam-report__answer', `Твой ответ: ${formatAnswer(answers[taskId])}`),
      createElement(document, 'p', 'exam-report__answer', `Правильный ответ: ${formatAnswer(task.correctAnswer)}`),
    );
    const result = exam.results?.[taskId];
    if (result) {
      answersBox.append(createElement(
        document,
        'p',
        'exam-report__result',
        `Получено баллов: ${result.points} из ${result.maxPoints}.`,
      ));
    }
    content.append(answersBox);
    const solutionTitle = createElement(document, 'h4', '', 'Разбор решения');
    const steps = document.createElement('ol');
    const solutionSteps = task.solutionSteps ?? [];
    steps.className = `exam-report__solution${hasNumberedSteps(solutionSteps) ? ' exam-report__solution--plain' : ''}`;
    for (const step of solutionSteps) {
      const item = document.createElement('li');
      item.textContent = step;
      steps.append(item);
    }
    content.append(solutionTitle, steps);
    if (task.solutionSvg) {
      const solutionVisual = createElement(document, 'div', 'exam-report__visual');
      solutionVisual.innerHTML = task.solutionSvg;
      content.append(solutionVisual);
    }
  } else {
    content.append(createElement(
      document,
      'p',
      '',
      'Для этого старого сохранения подробный разбор не сохранён. Можно потренировать задание заново.',
    ));
    const answers = exam.answers ?? exam.userAnswers ?? {};
    if (answers[taskId] !== undefined) {
      content.append(createElement(document, 'p', '', `Твой ответ: ${formatAnswer(answers[taskId])}`));
    }
  }
  details.append(content);
  return { details, descriptor, generator };
}

export function renderExamReport(container, context, route) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  root.replaceChildren();
  const cleanups = [];
  const exams = Array.isArray(context.state?.examHistory) ? context.state.examHistory : [];
  const examId = reportExamId(route);
  const fromParent = route?.params?.from === 'parent';
  const exam = exams.find((item) => item.id === examId);
  if (exam && exam.subject && exam.subject !== 'math') {
    return renderRussianExamReport(container, context, route);
  }
  if (!exam) {
    const panel = createElement(document, 'section', 'panel');
    panel.append(
      createElement(document, 'h1', '', 'Отчёт не найден'),
      createElement(document, 'p', '', 'В истории сохранений нет пробного ВПР с таким номером.'),
    );
    const homeLink = createElement(
      document,
      'a',
      'primary-button',
      fromParent ? '← Вернуться в кабинет родителя' : 'На главную',
    );
    homeLink.href = fromParent ? '#/parent' : '#/home';
    panel.append(homeLink);
    root.append(panel);
    renderHistory(root, exams, '', fromParent);
    return null;
  }

  /* Шапка страницы */
  const pageHeader = createElement(document, 'div', 'page-header');
  const headerText = createElement(document, 'div', 'page-header__text');
  headerText.append(
    createElement(document, 'span', 'page-header__eyebrow', `Пробный ВПР · ${formatExamDate(exam.date)}`),
    createElement(document, 'h1', '', 'Отчёт по экзамену'),
  );
  const headerActions = createElement(document, 'div', 'page-header__actions');
  if (fromParent) {
    const parentLink = createElement(document, 'a', 'secondary-button', '← Вернуться в кабинет родителя');
    parentLink.href = '#/parent';
    headerActions.append(parentLink);
  }
  const printButton = createElement(document, 'button', 'secondary-button', 'Печать / PDF');
  printButton.type = 'button';
  printButton.dataset.action = 'print-report';
  printButton.addEventListener('click', () => {
    printWithExpandedDetails(root);
  });
  const homeLink = createElement(document, 'a', 'secondary-button', '← На главную');
  homeLink.href = '#/home';
  const newExamLink = createElement(document, 'a', 'primary-button', 'Пройти ещё один пробник');
  newExamLink.href = getDefaultExamHash(exam.subject ?? 'math', exam.part);
  headerActions.append(printButton, homeLink, newExamLink);
  pageHeader.append(headerText, headerActions);
  root.append(pageHeader);

  /* Сводка результатов */
  let fullCorrectCount = 0;
  for (let number = 1; number <= 11; number += 1) {
    const taskId = taskIdForNumber(number);
    const descriptor = reportDescriptor(exam, number);
    const generator = getGenerator(number);
    const maxPts = descriptor?.maxPoints ?? generator?.meta.maxPoints ?? 0;
    const pts = reportScore(exam, taskId, number);
    if (maxPts > 0 && pts >= maxPts) fullCorrectCount += 1;
  }

  const summary = createElement(document, 'section', 'panel exam-report-summary');
  const gradeCard = createElement(document, 'div', 'exam-report__grade-card');
  gradeCard.dataset.grade = String(exam.grade);
  gradeCard.append(
    createElement(document, 'span', 'exam-report__grade-label', 'Оценка'),
    createElement(document, 'strong', 'exam-report__grade', String(exam.grade)),
  );
  const kpis = createElement(document, 'div', 'exam-report__kpis');
  for (const [label, value] of [
    ['Первичные баллы', `${exam.primaryScore} из ${exam.maxScore}`],
    ['Решено на максимум', `${fullCorrectCount} из 11`],
    ['Затраченное время', formatExamTime(exam.durationSec)],
  ]) {
    const card = createElement(document, 'div', 'summary-card');
    card.append(
      createElement(document, 'span', 'summary-card__label', label),
      createElement(document, 'strong', 'summary-card__value', value),
    );
    kpis.append(card);
  }
  summary.append(gradeCard, kpis);
  root.append(summary);

  /* Таблица результатов */
  const tableSection = createElement(document, 'section', 'panel exam-report-table-section');
  tableSection.append(
    createElement(document, 'h2', '', 'Результаты по заданиям'),
    createElement(document, 'p', 'exam-report-table-section__note', 'Нажми «Открыть условие и разбор», чтобы увидеть свой ответ и правильное решение.'),
  );
  const scrollWrap = createElement(document, 'div', 'table-scroll');
  const table = document.createElement('table');
  table.className = 'report-table exam-report-table';
  const thead = document.createElement('thead');
  const header = document.createElement('tr');
  for (const label of ['Номер', 'Тема', 'Баллы', 'Разбор', 'Тренировка']) {
    const cell = document.createElement('th');
    cell.textContent = label;
    header.append(cell);
  }
  thead.append(header);
  const tbody = document.createElement('tbody');
  for (let number = 1; number <= 11; number += 1) {
    const taskId = taskIdForNumber(number);
    const descriptor = reportDescriptor(exam, number);
    const generator = getGenerator(number);
    const row = document.createElement('tr');
    const numberCell = document.createElement('td');
    numberCell.className = 'report-table__number';
    numberCell.textContent = `№${number}`;
    const titleCell = document.createElement('td');
    titleCell.className = 'report-table__title';
    titleCell.textContent = descriptor?.title || generator?.meta.title || `Задание №${number}`;
    const scoreCell = document.createElement('td');
    const maximum = descriptor?.maxPoints ?? generator?.meta.maxPoints ?? 0;
    const points = reportScore(exam, taskId, number);
    const scoreState = maximum > 0 && points >= maximum
      ? 'success'
      : points > 0
        ? 'warning'
        : 'error';
    const scorePill = createElement(document, 'span', `status-pill status-pill--${scoreState}`, `${points} из ${maximum}`);
    scoreCell.append(scorePill);
    const detailsCell = document.createElement('td');
    const { details } = renderTaskDetails(document, exam, number, cleanups);
    detailsCell.append(details);
    const trainCell = document.createElement('td');
    const trainLink = createElement(document, 'a', 'secondary-button button--compact', 'Тренировать');
    trainLink.href = descriptor
      ? makeTaskLink(number, { seed: descriptor.seed, difficulty: descriptor.difficulty })
      : makeTaskLink(number);
    trainCell.append(trainLink);
    row.append(numberCell, titleCell, scoreCell, detailsCell, trainCell);
    tbody.append(row);
  }
  table.append(thead, tbody);
  scrollWrap.append(table);
  tableSection.append(scrollWrap);
  root.append(tableSection);

  renderHistory(root, exams, exam.id, fromParent);
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}

export const createExamReportView = renderExamReport;
export default renderExamReport;

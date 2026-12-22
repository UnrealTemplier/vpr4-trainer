import { formatExamTime } from '../../engine/exam-session.js';
import { getGenerator } from '../../generators/math/index.js';
import { createGridDraw } from '../widgets/grid-draw.js';
import {
  createElement,
  formatAnswer,
  makeTaskLink,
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

function renderHistory(container, exams) {
  const document = container.ownerDocument;
  const section = createElement(document, 'section', 'panel exam-report-history');
  section.append(createElement(document, 'h2', '', 'История пробников'));
  if (!Array.isArray(exams) || exams.length === 0) {
    section.append(createElement(document, 'p', '', 'Пока нет завершённых пробных ВПР.'));
    container.append(section);
    return;
  }
  const list = createElement(document, 'ul', 'exam-report-history__list');
  for (const exam of exams) {
    const item = createElement(document, 'li', 'exam-report-history__item');
    const link = createElement(
      document,
      'a',
      'exam-report-history__link',
      `${formatExamDate(exam.date)} · оценка «${exam.grade}» · ${exam.primaryScore} из ${exam.maxScore} баллов`,
    );
    link.href = `#/report/${encodeURIComponent(exam.id)}`;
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
    content.append(
      createElement(document, 'p', 'exam-report__answer', `Твой ответ: ${formatAnswer(answers[taskId])}`),
      createElement(document, 'p', 'exam-report__answer', `Правильный ответ: ${formatAnswer(task.correctAnswer)}`),
    );
    const result = exam.results?.[taskId];
    if (result) {
      content.append(createElement(
        document,
        'p',
        'exam-report__result',
        `Получено баллов: ${result.points} из ${result.maxPoints}.`,
      ));
    }
    const solutionTitle = createElement(document, 'h4', '', 'Разбор решения');
    const steps = document.createElement('ol');
    steps.className = 'exam-report__solution';
    for (const step of task.solutionSteps ?? []) {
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
  const exam = exams.find((item) => item.id === examId);
  if (!exam) {
    const panel = createElement(document, 'section', 'panel');
    panel.append(
      createElement(document, 'h1', '', 'Отчёт не найден'),
      createElement(document, 'p', '', 'В истории сохранений нет пробного ВПР с таким номером.'),
    );
    const homeLink = createElement(document, 'a', 'primary-button', 'На главную');
    homeLink.href = '#/home';
    panel.append(homeLink);
    root.append(panel);
    renderHistory(root, exams);
    return null;
  }

  const summary = createElement(document, 'section', 'panel exam-report-summary');
  summary.append(
    createElement(document, 'p', 'exam-report-summary__eyebrow', `Пробный ВПР · ${formatExamDate(exam.date)}`),
    createElement(document, 'h1', '', 'Отчёт по экзамену'),
  );
  const grade = createElement(document, 'div', 'exam-report__grade', `Оценка «${exam.grade}»`);
  const score = createElement(document, 'p', 'exam-report__score', `${exam.primaryScore} из ${exam.maxScore} первичных баллов`);
  const duration = createElement(document, 'p', 'exam-report__duration', `Затраченное время: ${formatExamTime(exam.durationSec)}`);
  summary.append(grade, score, duration);
  root.append(summary);

  const tableSection = createElement(document, 'section', 'panel exam-report-table-section');
  tableSection.append(
    createElement(document, 'h2', '', 'Результаты по заданиям'),
    createElement(document, 'p', '', 'Нажми «Открыть условие и разбор», чтобы увидеть свою ошибку и правильное решение.'),
  );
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
    numberCell.textContent = `№${number}`;
    const titleCell = document.createElement('td');
    titleCell.textContent = descriptor?.title || generator?.meta.title || `Задание №${number}`;
    const scoreCell = document.createElement('td');
    const maximum = descriptor?.maxPoints ?? generator?.meta.maxPoints ?? 0;
    scoreCell.textContent = `${reportScore(exam, taskId, number)} из ${maximum}`;
    const detailsCell = document.createElement('td');
    const { details } = renderTaskDetails(document, exam, number, cleanups);
    detailsCell.append(details);
    const trainCell = document.createElement('td');
    const trainLink = createElement(document, 'a', 'secondary-button', 'Потренировать этот номер');
    trainLink.href = descriptor
      ? makeTaskLink(number, { seed: descriptor.seed, difficulty: descriptor.difficulty })
      : makeTaskLink(number);
    trainCell.append(trainLink);
    row.append(numberCell, titleCell, scoreCell, detailsCell, trainCell);
    tbody.append(row);
  }
  table.append(thead, tbody);
  tableSection.append(table);
  root.append(tableSection);

  const actions = createElement(document, 'div', 'exam-report__actions');
  const homeLink = createElement(document, 'a', 'secondary-button', 'На главную');
  homeLink.href = '#/home';
  const newExamLink = createElement(document, 'a', 'primary-button', 'Пройти ещё один пробник');
  newExamLink.href = '#/exam';
  actions.append(homeLink, newExamLink);
  root.append(actions);
  renderHistory(root, exams);
  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}

export const createExamReportView = renderExamReport;
export default renderExamReport;

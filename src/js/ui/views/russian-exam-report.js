import { calculateCombinedRussianScore } from '../../engine/exam-builder.js';
import { formatExamTime } from '../../engine/exam-session.js';
import { getPart1Variants, getRussianConfig } from '../../engine/russian-bank.js';
import { getRussianGenerator } from '../../generators/russian/index.js';
import {
  getDefaultExamHash,
  getSubject,
  getSubjectLabel,
} from '../../engine/subject-registry.js';
import { tokenizeDictationSentence } from '../widgets/dictation-checker.js';
import {
  createElement,
  formatAnswer,
  hasNumberedSteps,
  makeTaskLink,
  printWithExpandedDetails,
  resolveContainer,
} from './shared.js';

function partLabel(part) {
  return part === 'part1' ? 'Часть 1' : (part === 'part2' ? 'Часть 2' : 'ВПР');
}

function subjectLabel(subject) {
  return getSubjectLabel(subject);
}

function reportExamId(route) {
  if (typeof route === 'string') return route;
  return route?.examId ?? route?.params?.examId ?? '';
}

function formatExamDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата не указана';
  return date.toLocaleString('ru-RU');
}

function reportTasks(exam) {
  if (Array.isArray(exam?.tasks) && exam.tasks.length > 0) return exam.tasks;
  const descriptor = getSubject(exam?.subject);
  const config = descriptor?.getConfig?.() ?? (exam?.subject === 'russian' ? getRussianConfig() : null);
  if (!Array.isArray(config?.topics)) return [];
  return config.topics
    .filter((topic) => !exam?.part || topic.part === exam.part)
    .map((topic) => ({
      taskId: topic.taskId,
      number: topic.number,
      title: topic.title,
      maxPoints: topic.maxPoints,
      checkType: topic.checkType,
      widgetType: topic.widgetType,
      seed: exam?.seed ?? 1,
      difficulty: 2,
      variantId: exam?.variantId ?? null,
    }));
}

function reportTask(exam, descriptor) {
  if (!descriptor) return null;
  if (descriptor.promptHtml || descriptor.readingText) return descriptor;
  const subjectDescriptor = getSubject(exam?.subject);
  const generator = subjectDescriptor?.getGenerator?.(descriptor.taskId)
    ?? subjectDescriptor?.getGenerator?.(descriptor.number)
    ?? (exam?.subject === 'russian'
      ? (getRussianGenerator(descriptor.taskId) ?? getRussianGenerator(descriptor.number))
      : null);
  if (!generator) return null;
  try {
    return generator.generate(
      descriptor.seed ?? exam?.seed ?? 1,
      descriptor.difficulty ?? 2,
      { mode: 'exam', variant: descriptor.variantId ?? exam?.variantId ?? undefined },
    );
  } catch {
    return null;
  }
}

function reportScore(exam, taskId) {
  const score = exam?.perTask?.[taskId];
  return Number.isInteger(score) && score >= 0 ? score : null;
}

function latestGradedPart(state, part) {
  return (Array.isArray(state?.examHistory) ? state.examHistory : [])
    .filter((exam) => exam?.subject === 'russian' && exam?.part === part
      && exam?.status === 'graded' && Number.isInteger(exam?.primaryScore))
    .sort((first, second) => {
      const dateDiff = new Date(second.date ?? 0).getTime() - new Date(first.date ?? 0).getTime();
      if (dateDiff !== 0) return dateDiff;
      return new Date(second.reviewedAt ?? 0).getTime() - new Date(first.reviewedAt ?? 0).getTime();
    })[0] ?? null;
}

function combinedResult(state) {
  const config = getRussianConfig();
  return calculateCombinedRussianScore(
    latestGradedPart(state, 'part1'),
    latestGradedPart(state, 'part2'),
    config,
  );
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
        : (hasPart ? `${partLabel(exam.part)} · «${exam.grade ?? '—'}»` : `Оценка «${exam.grade ?? '—'}»`),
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
        `${subjectLabel(exam.subject)} · ${scoreText} · ${formatExamTime(exam.durationSec)}`,
      ),
    );
    link.append(
      gradeBadge,
      meta,
      createElement(
        document,
        'span',
        'exam-report-history__action',
        isCurrent ? 'Открыт сейчас' : 'Открыть отчёт →',
      ),
    );
    item.append(link);
    list.append(item);
  }
  section.append(list);
  container.append(section);
}

function reviewScores(review) {
  if (Array.isArray(review?.rubricScores)) {
    return review.rubricScores.map((entry, index) => {
      const value = typeof entry === 'object' ? (entry?.points ?? entry?.score) : entry;
      return `${index + 1}: ${Number.isInteger(value) ? value : 0}`;
    });
  }
  if (review?.rubricScores && typeof review.rubricScores === 'object') {
    return Object.values(review.rubricScores).map((entry) => {
      const value = typeof entry === 'object' ? (entry?.points ?? entry?.score) : entry;
      return Number.isInteger(value) ? value : 0;
    });
  }
  return [];
}

export function buildDictationTokenLookup(task, exam) {
  const map = new Map();
  let sentences = Array.isArray(task?.dictation?.sentences) ? task.dictation.sentences : null;
  if (!sentences && exam?.variantId) {
    try {
      const variants = getPart1Variants({ verifiedOnly: false });
      const variant = variants.find((item) => item?.id === exam.variantId);
      if (Array.isArray(variant?.dictation?.sentences)) {
        sentences = variant.dictation.sentences;
      }
    } catch {
      sentences = null;
    }
  }
  if (!Array.isArray(sentences)) return map;
  let tokenIndex = 0;
  sentences.forEach((sentence, position) => {
    const sentenceIndex = Number.isInteger(sentence?.index) ? sentence.index : position + 1;
    for (const token of tokenizeDictationSentence(sentence?.text ?? '')) {
      map.set(tokenIndex, { text: token.text, sentenceIndex });
      tokenIndex += 1;
    }
  });
  return map;
}

export function formatDictationErrorItem(error, tokenLookup = new Map()) {
  const typeLabel = error?.type === 'punctuation' ? 'пунктуационная' : 'орфографическая';
  const repeatedLabel = error?.isRepeated ? ' (повторяющаяся)' : '';
  const noteText = error?.note ? ` — ${error.note}` : '';
  const resolved = Number.isInteger(error?.tokenIndex) ? tokenLookup?.get?.(error.tokenIndex) : null;
  const tokenText = (typeof error?.tokenText === 'string' && error.tokenText.trim())
    ? error.tokenText.trim()
    : (resolved?.text ?? '');
  const sentenceIndex = Number.isInteger(error?.sentenceIndex)
    ? error.sentenceIndex
    : (Number.isInteger(resolved?.sentenceIndex) ? resolved.sentenceIndex : null);
  if (tokenText) {
    const sentencePart = sentenceIndex !== null ? ` (предл. ${sentenceIndex})` : '';
    return `«${tokenText}»${sentencePart} — ${typeLabel}${repeatedLabel}${noteText}`;
  }
  return `Позиция ${Number.isInteger(error?.tokenIndex) ? error.tokenIndex + 1 : '—'}: ${typeLabel}${repeatedLabel}${noteText}`;
}

function renderTaskDetails(document, exam, descriptor, task) {
  const taskId = descriptor.taskId;
  const details = document.createElement('details');
  details.className = 'exam-report__details';
  const summary = document.createElement('summary');
  summary.textContent = 'Открыть условие и ответ';
  details.append(summary);
  const content = createElement(document, 'div', 'exam-report__details-content');
  const answers = exam.answers ?? exam.userAnswers ?? {};
  if (task) {
    const condition = createElement(document, 'div', 'exam-report__condition');
    condition.innerHTML = task.promptHtml ?? '';
    content.append(condition);
    if (task.visualSvg) {
      const visual = createElement(document, 'div', 'exam-report__visual');
      visual.innerHTML = task.visualSvg;
      content.append(visual);
    }
    const answersBox = createElement(document, 'div', 'exam-report__answers');
    answersBox.append(createElement(
      document,
      'p',
      'exam-report__answer',
      `Твой ответ: ${formatAnswer(answers[taskId], task)}`,
    ));
    if (exam.status === 'graded') {
      answersBox.append(createElement(
        document,
        'p',
        'exam-report__answer',
        `Правильный ответ: ${formatAnswer(task.correctAnswer, task)}`,
      ));
    } else {
      answersBox.append(createElement(
        document,
        'p',
        'exam-report__answer',
        'Эталон и разбор откроются после проверки родителя.',
      ));
    }
    const result = exam.results?.[taskId];
    if (result && Number.isInteger(result.points)) {
      answersBox.append(createElement(
        document,
        'p',
        'exam-report__result',
        `Получено баллов: ${result.points} из ${result.maxPoints ?? descriptor.maxPoints}.`,
      ));
    }
    content.append(answersBox);
    if (exam.status === 'graded') {
      content.append(createElement(document, 'h4', '', 'Разбор решения'));
      const solutionSteps = Array.isArray(task.solutionSteps) ? task.solutionSteps : [];
      const steps = document.createElement('ol');
      steps.className = `exam-report__solution${hasNumberedSteps(solutionSteps) ? ' exam-report__solution--plain' : ''}`;
      for (const step of solutionSteps) {
        const item = document.createElement('li');
        item.textContent = step;
        steps.append(item);
      }
      content.append(steps);
      if (task.solutionSvg) {
        const solutionVisual = createElement(document, 'div', 'exam-report__visual');
        solutionVisual.innerHTML = task.solutionSvg;
        content.append(solutionVisual);
      }
    }
  } else {
    content.append(createElement(
      document,
      'p',
      '',
      'Для этого сохранения условие не восстановлено. Можно потренировать задание заново.',
    ));
    if (answers[taskId] !== undefined) {
      content.append(createElement(
        document,
        'p',
        '',
        `Твой ответ: ${formatAnswer(answers[taskId], descriptor)}`,
      ));
    }
  }
  const review = exam.reviews?.[taskId];
  if (review) {
    const reviewBox = createElement(document, 'section', 'exam-report__review');
    reviewBox.append(createElement(document, 'h4', '', 'Проверка родителя'));
    if (Number.isInteger(review.points)) {
      reviewBox.append(createElement(
        document,
        'p',
        '',
        `Баллы после проверки: ${review.points} из ${descriptor.maxPoints}.`,
      ));
    }
    if (Number.isInteger(review.k1) || Number.isInteger(review.k2)) {
      reviewBox.append(createElement(
        document,
        'p',
        '',
        `К1: ${Number.isInteger(review.k1) ? review.k1 : '—'} из 4 · К2: ${Number.isInteger(review.k2) ? review.k2 : '—'} из 3`,
      ));
    }
    const scores = reviewScores(review);
    if (scores.length > 0) {
      reviewBox.append(createElement(document, 'p', '', `Баллы по критериям: ${scores.join('; ')}`));
    }
    if (Array.isArray(review.errors) && review.errors.length > 0) {
      reviewBox.append(createElement(document, 'p', '', `Отмеченные ошибки диктанта (${review.errors.length}):`));
      const tokenLookup = buildDictationTokenLookup(task, exam);
      const errorList = createElement(document, 'ul', 'exam-report__steps');
      for (const error of review.errors) {
        errorList.append(createElement(
          document,
          'li',
          '',
          formatDictationErrorItem(error, tokenLookup),
        ));
      }
      reviewBox.append(errorList);
    }
    if (typeof review.comment === 'string' && review.comment.trim()) {
      reviewBox.append(createElement(document, 'p', '', `Комментарий родителя: ${review.comment}`));
    }
    content.append(reviewBox);
  }
  details.append(content);
  return details;
}

export function renderRussianExamReport(container, context, route) {
  const root = resolveContainer(container);
  const document = root.ownerDocument;
  root.replaceChildren();
  const exams = Array.isArray(context.state?.examHistory) ? context.state.examHistory : [];
  const examId = reportExamId(route);
  const fromParent = route?.params?.from === 'parent';
  const exam = exams.find((item) => item.id === examId && item.subject !== 'math');
  if (!exam) {
    const panel = createElement(document, 'section', 'panel');
    panel.append(
      createElement(document, 'h1', '', 'Отчёт не найден'),
      createElement(document, 'p', '', 'В истории сохранений нет работы с таким номером.'),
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
    return null;
  }
  const tasks = reportTasks(exam);
  const pending = exam.status === 'pending_review';
  const label = subjectLabel(exam.subject);
  const pageHeader = createElement(document, 'div', 'page-header');
  const headerText = createElement(document, 'div', 'page-header__text');
  headerText.append(
    createElement(
      document,
      'span',
      'page-header__eyebrow',
      `Боевой ВПР · ${label}${exam.part ? ` · ${partLabel(exam.part)}` : ''} · ${formatExamDate(exam.date)}`,
    ),
    createElement(document, 'h1', '', exam.part ? `Отчёт · ${partLabel(exam.part)}` : `Отчёт · ${label}`),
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
  const newExamLink = createElement(
    document,
    'a',
    'primary-button',
    exam.part ? `Пройти ещё ${partLabel(exam.part)}` : 'Пройти ещё один пробник',
  );
  newExamLink.href = getDefaultExamHash(exam.subject, exam.part);
  headerActions.append(printButton, homeLink, newExamLink);
  pageHeader.append(headerText, headerActions);
  root.append(pageHeader);

  const summary = createElement(document, 'section', 'panel exam-report-summary');
  const gradeCard = createElement(document, 'div', 'exam-report__grade-card');
  gradeCard.dataset.grade = pending ? 'pending' : String(exam.grade ?? '');
  if (pending) {
    gradeCard.classList.add('exam-report__grade-card--pending');
    gradeCard.append(
      createElement(document, 'span', 'exam-report__grade-label', 'Статус работы'),
      createElement(document, 'strong', 'exam-report__grade', 'Ожидает проверки родителя'),
      createElement(
        document,
        'p',
        'exam-report__pending-note',
        `Автоматически проверено ${exam.autoScore ?? 0} баллов. Ручные ответы сохранены в очереди проверки.`,
      ),
    );
  } else {
    gradeCard.append(
      createElement(document, 'span', 'exam-report__grade-label', exam.part ? 'Ориентировочная оценка части' : 'Ориентировочная оценка'),
      createElement(document, 'strong', 'exam-report__grade', String(exam.grade ?? '—')),
    );
  }
  const kpis = createElement(document, 'div', 'exam-report__kpis');
  const fullCorrectCount = tasks.filter((descriptor) => {
    const score = reportScore(exam, descriptor.taskId);
    return score !== null && score === descriptor.maxPoints;
  }).length;
  const scoredCount = tasks.filter((descriptor) => reportScore(exam, descriptor.taskId) !== null).length;
  for (const [label, value] of [
    [pending ? 'Автоматические баллы' : 'Первичные баллы', pending
      ? `${exam.autoScore ?? 0} б.`
      : `${exam.primaryScore ?? 0} из ${exam.maxScore ?? '—'} б.`],
    ['Полных ответов', `${fullCorrectCount} из ${scoredCount || tasks.length}`],
    ['Затраченное время', formatExamTime(exam.durationSec)],
    ['Вариант', exam.variantId ?? 'не указан'],
  ]) {
    const card = createElement(document, 'div', 'summary-card');
    card.append(
      createElement(document, 'span', 'summary-card__label', label),
      createElement(document, 'strong', 'summary-card__value', value),
    );
    kpis.append(card);
  }
  summary.append(gradeCard, kpis);
  if (!pending && exam.subject === 'russian' && exam.part) {
    const combined = combinedResult(context.state);
    if (combined) {
      const combinedCard = createElement(document, 'div', 'summary-card summary-card--combined');
      combinedCard.append(
        createElement(document, 'span', 'summary-card__label', 'Сводная оценка Ч.1 + Ч.2'),
        createElement(document, 'strong', 'summary-card__value', `«${combined.combinedGrade}»`),
        createElement(
          document,
          'span',
          'summary-card__hint',
          `${combined.combinedScore} из ${combined.maxScore} баллов по последним проверенным частям`,
        ),
      );
      kpis.append(combinedCard);
    }
  }
  root.append(summary);

  const tableSection = createElement(document, 'section', 'panel exam-report-table-section');
  tableSection.append(
    createElement(document, 'h2', '', 'Результаты по заданиям'),
    createElement(
      document,
      'p',
      'exam-report-table-section__note',
      pending
        ? 'Ручные задания ожидают проверки родителя. Эталоны и разбор будут доступны после завершения проверки.'
        : 'Нажми «Открыть условие и ответ», чтобы увидеть ответ, разбор и комментарий родителя.',
    ),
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
  for (const descriptor of tasks) {
    const task = reportTask(exam, descriptor);
    const row = document.createElement('tr');
    const numberCell = document.createElement('td');
    numberCell.className = 'report-table__number';
    numberCell.textContent = `№${descriptor.number}`;
    const titleCell = document.createElement('td');
    titleCell.className = 'report-table__title';
    titleCell.textContent = descriptor.title || task?.title || `Задание №${descriptor.number}`;
    const scoreCell = document.createElement('td');
    const score = reportScore(exam, descriptor.taskId);
    if (score !== null) {
      const maximum = descriptor.maxPoints ?? task?.maxPoints ?? 0;
      const scoreState = maximum > 0 && score >= maximum ? 'success' : (score > 0 ? 'warning' : 'error');
      scoreCell.append(createElement(
        document,
        'span',
        `status-pill status-pill--${scoreState}`,
        `${score} из ${maximum}`,
      ));
    } else {
      scoreCell.append(createElement(
        document,
        'span',
        'status-pill status-pill--warning',
        pending ? 'Проверка родителя' : 'Нет балла',
      ));
    }
    const detailsCell = document.createElement('td');
    detailsCell.append(renderTaskDetails(document, exam, descriptor, task));
    const trainCell = document.createElement('td');
    const trainLink = createElement(document, 'a', 'secondary-button button--compact', 'Тренировать');
    trainLink.href = makeTaskLink(
      descriptor.number,
      { seed: descriptor.seed, difficulty: descriptor.difficulty },
      exam.subject,
    );
    trainCell.append(trainLink);
    row.append(numberCell, titleCell, scoreCell, detailsCell, trainCell);
    tbody.append(row);
  }
  table.append(thead, tbody);
  scrollWrap.append(table);
  tableSection.append(scrollWrap);
  root.append(tableSection);
  renderHistory(root, exams, exam.id, fromParent);
  return null;
}

export const createRussianExamReportView = renderRussianExamReport;
export default renderRussianExamReport;

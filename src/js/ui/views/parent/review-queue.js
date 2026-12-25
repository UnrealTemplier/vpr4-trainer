import {
  getPart1Variants,
  getPart2Variants,
  getRussianConfig,
} from '../../../engine/russian-bank.js';
import {
  getSubject,
  getSubjectLabel,
  subjectFromTaskId,
} from '../../../engine/subject-registry.js';
import { resolveGenerator, runTask } from '../../../engine/task-runner.js';
import {
  deleteReviewItem,
  finalizeExamIfReady,
  getPendingReviews,
  getResolvedReviews,
  reopenOrEditReviewItem,
  resolveReviewItem,
} from '../../../state/parent-store.js';
import { createStateSnapshot, restoreStateSnapshot } from '../../../state/storage.js';
import { createDictationChecker } from '../../widgets/dictation-checker.js';
import { createRubricChecker } from '../../widgets/rubric-checker.js';
import {
  createElement,
  formatAnswer,
  getTaskMeta,
  resolveContainer,
  taskNumberFromId,
} from '../shared.js';

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function isRubricReviewTask(entry, task = null) {
  if (entry?.taskId === 'rus_01') return false;
  const subject = entry?.task?.subject ?? subjectFromTaskId(entry?.taskId);
  const descriptor = getSubject(subject);
  const taskId = entry?.taskId ?? task?.taskId ?? task?.id;
  if (descriptor?.manualTaskIds.includes(taskId) || descriptor?.hybridTaskIds.includes(taskId)) {
    return true;
  }
  const generated = task?.task ?? task;
  return generated?.checkType === 'manual' || generated?.checkType === 'hybrid'
    || (Array.isArray(generated?.rubricCriteria) && generated.rubricCriteria.length > 0);
}

function finiteNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function rubricPoints(values) {
  if (!Array.isArray(values)) return null;
  const points = values.map((entry) => finiteNumber(
    isObject(entry) ? entry.score ?? entry.points ?? entry.awardedPoints : entry,
  ));
  if (points.some((value) => value === null)) return null;
  return points.reduce((sum, value) => sum + value, 0);
}

/**
 * Извлекает баллы из любой проверки: диктанта, критериев или спорного ответа №10.
 */
export function getReviewPoints(result, maxPoints = null) {
  let points = null;
  if (typeof result === 'number' || typeof result === 'string') {
    points = finiteNumber(result);
  } else if (isObject(result)) {
    for (const key of ['points', 'totalPoints', 'total', 'primaryScore', 'score']) {
      points = finiteNumber(result[key]);
      if (points !== null) break;
    }
    if (points === null && finiteNumber(result.k1) !== null && finiteNumber(result.k2) !== null) {
      points = finiteNumber(result.k1) + finiteNumber(result.k2);
    }
    if (points === null) points = rubricPoints(result.rubricScores);
  }
  if (points === null) return null;
  if (!Number.isInteger(maxPoints) || maxPoints < 0) return points;
  return Math.max(0, Math.min(maxPoints, Math.round(points)));
}

export function normalizeReviewResult(value, task) {
  const result = isObject(value) ? { ...value } : { text: String(value ?? '') };
  const maxPoints = Number.isInteger(task?.maxPoints) ? task.maxPoints : 0;
  const points = getReviewPoints(result, maxPoints);
  if (points !== null) result.points = points;
  if (maxPoints > 0) result.maxPoints = maxPoints;
  return result;
}

function findVariant(entry) {
  if (!entry?.variantId) return null;
  const subject = entry?.task?.subject ?? subjectFromTaskId(entry?.taskId);
  const descriptor = getSubject(subject);
  const fromDescriptor = descriptor?.getVariantById?.(entry.variantId);
  if (fromDescriptor) return fromDescriptor;
  if (subject !== 'russian') return null;
  const variants = [
    ...getPart1Variants({ verifiedOnly: false }),
    ...getPart2Variants({ verifiedOnly: false }),
  ];
  return variants.find((variant) => variant?.id === entry.variantId) ?? null;
}

/**
 * Возвращает сохранённую задачу из очереди либо восстанавливает её из банка.
 */
export function resolveReviewTask(entry) {
  if (isObject(entry?.task) && (entry.task.id || entry.task.taskId)
    && (entry.task.prompt || entry.task.promptHtml || entry.task.readingText
      || entry.task.dictation || entry.task.rubricCriteria)) return entry.task;
  const generator = resolveGenerator(entry?.taskId);
  if (!generator) throw new Error(`Для задания ${entry?.taskId ?? 'неизвестно'} нет адаптера.`);
  const variant = findVariant(entry);
  const options = { mode: entry?.source === 'exam' ? 'exam' : 'training' };
  if (variant) options.variant = variant;
  else if (entry?.variantId) options.variant = entry.variantId;
  return generator.generate(entry?.seed ?? 1, entry?.difficulty ?? 2, options);
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'дата не указана';
  return date.toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function taskTitle(entry, task = null) {
  const meta = getTaskMeta(entry?.taskId) ?? task?.meta ?? null;
  const number = meta?.taskNumber ?? taskNumberFromId(entry?.taskId);
  const title = meta?.title ?? task?.title ?? 'Задание';
  return `Задание №${number}. ${title}`;
}

function studentAnswer(entry, task) {
  if (entry?.taskId === 'rus_01') {
    const submission = entry?.studentSubmission;
    if (submission?.mode === 'notebook' || submission?.selfNote || submission?.completed) {
      return 'Диктант записан в бумажную тетрадь.';
    }
  }
  try {
    return formatAnswer(entry?.studentSubmission, task);
  } catch {
    return 'Ответ не заполнен';
  }
}

function examGroupTitle(state, examId, items) {
  const exam = (Array.isArray(state?.examHistory) ? state.examHistory : [])
    .find((item) => item?.id === examId);
  if (!exam) return `Работа ${examId}`;
  const subject = exam.subject ?? subjectFromTaskId(items[0]?.taskId);
  const part = exam.part === 'part1' ? ' · Часть 1' : (exam.part === 'part2' ? ' · Часть 2' : '');
  return `Пробный ВПР · ${getSubjectLabel(subject)}${part} от ${formatDate(exam.date)} — ждёт проверки: ${items.length}`;
}

/**
 * Группирует ожидающие работы по экзаменам, а тренировки оставляет отдельным блоком.
 */
export function groupReviewItems(state) {
  const pending = getPendingReviews(state).slice().sort((first, second) => (
    new Date(second.createdAt ?? 0).getTime() - new Date(first.createdAt ?? 0).getTime()
  ));
  const exams = new Map();
  const training = [];
  for (const item of pending) {
    if (item.examId) {
      if (!exams.has(item.examId)) exams.set(item.examId, []);
      exams.get(item.examId).push(item);
    } else {
      training.push(item);
    }
  }
  const groups = [...exams.entries()].map(([examId, items]) => ({
    id: `exam:${examId}`,
    type: 'exam',
    examId,
    title: examGroupTitle(state, examId, items),
    items,
  }));
  if (training.length > 0) {
    groups.push({
      id: 'training',
      type: 'training',
      title: 'Отдельные тренировки',
      items: training,
    });
  }
  return groups;
}

function makeButton(document, className, text, action, extra = {}) {
  const button = createElement(document, 'button', className, text);
  button.type = 'button';
  button.dataset.action = action;
  Object.assign(button.dataset, extra);
  return button;
}

function appendReadingText(document, container, readingText) {
  if (!readingText) return;
  const details = document.createElement('details');
  details.className = 'review-queue__reading';
  const summary = createElement(document, 'summary', '', 'Текст для работы с заданием');
  details.append(summary);
  const paragraphs = Array.isArray(readingText?.paragraphs) ? readingText.paragraphs : null;
  if (paragraphs) {
    for (const paragraph of paragraphs) {
      const block = createElement(document, 'p', 'review-queue__reading-paragraph');
      if (Array.isArray(paragraph)) {
        for (const sentence of paragraph) {
          block.append(createElement(
            document,
            'span',
            'review-queue__sentence',
            `${sentence?.num ?? ''}. ${sentence?.text ?? ''}`.trim(),
          ));
        }
      } else {
        block.textContent = String(paragraph ?? '');
      }
      details.append(block);
    }
  } else if (typeof readingText === 'string') {
    details.append(createElement(document, 'p', '', readingText));
  }
  container.append(details);
}

function appendTaskDetails(document, container, task) {
  if (!task) return;
  if (task.promptHtml) {
    const prompt = createElement(document, 'div', 'review-queue__prompt');
    prompt.innerHTML = task.promptHtml;
    container.append(prompt);
  } else if (task.prompt) {
    container.append(createElement(document, 'p', 'review-queue__prompt', task.prompt));
  }
  if (task.sentence) container.append(createElement(document, 'p', '', task.sentence));
  if (task.context) container.append(createElement(document, 'p', '', task.context));
  if (task.targetWord) {
    container.append(createElement(document, 'p', '', `Целевое слово: «${task.targetWord}».`));
  }
  appendReadingText(document, container, task.readingText);
}

function reviewGenerator(generator, result) {
  const maxPoints = generator.meta.maxPoints;
  return {
    meta: generator.meta,
    generate: generator.generate.bind(generator),
    evaluate() {
      const points = getReviewPoints(result, maxPoints) ?? 0;
      return {
        points,
        isFullCorrect: points === maxPoints,
        feedback: points === maxPoints
          ? 'Родитель зачёл ответ в полном объёме.'
          : 'Родитель сохранил проверку с частичным результатом.',
        needsManualReview: false,
        canEscalate: false,
      };
    },
  };
}

/**
 * Очередь проверок: список работ, проверка виджетами и сохранение результата.
 */
export class ReviewQueue {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для очереди проверок нужен DOM-документ.');
    this.options = options ?? {};
    this.context = this.options.context ?? null;
    this.root = this.document.createElement('div');
    this.root.className = 'review-queue';
    this.container.replaceChildren(this.root);
    this.activeEntryId = null;
    this.filterMode = 'pending';
    this.editingResolved = false;
    this.confirmDeleteId = null;
    this.currentTask = null;
    this.currentKind = null;
    this.checker = null;
    this.message = null;
    this.saving = false;
    this.handleClick = (event) => this.onClick(event);
    this.root.addEventListener('click', this.handleClick);
    this.render();
  }

  getState() {
    if (typeof this.options.getState === 'function') return this.options.getState();
    if (this.context && 'state' in this.context) return this.context.state;
    return this.options.state ?? this.context?.state ?? null;
  }

  async persist() {
    const save = this.options.save ?? this.context?.save;
    if (typeof save !== 'function') return true;
    return (await save()) !== false;
  }

  destroyChecker() {
    if (this.checker && typeof this.checker.destroy === 'function') this.checker.destroy();
    this.checker = null;
    this.currentTask = null;
    this.currentKind = null;
  }

  findEntryById(id) {
    const state = this.getState();
    if (!Array.isArray(state?.reviewQueue) || !id) return null;
    return state.reviewQueue.find((item) => item?.id === id) ?? null;
  }

  render() {
    this.destroyChecker();
    this.root.replaceChildren();
    if (this.message) {
      const message = createElement(
        this.document,
        'div',
        `message message--${this.message.type === 'error' ? 'error' : 'success'} review-queue__message`,
        this.message.text,
      );
      message.setAttribute('role', this.message.type === 'error' ? 'alert' : 'status');
      if (this.message.examId) {
        const report = createElement(this.document, 'a', 'secondary-button button--compact', 'Открыть отчёт');
        report.href = `#/report/${encodeURIComponent(this.message.examId)}?from=parent`;
        message.append(report);
      }
      this.root.append(message);
    }
    if (this.activeEntryId) {
      const entry = this.findEntryById(this.activeEntryId);
      if (entry && (this.editingResolved ? entry.status === 'resolved' : entry.status === 'pending')) {
        this.renderReview(entry);
      } else {
        this.activeEntryId = null;
        this.editingResolved = false;
        this.renderList();
      }
    } else {
      this.renderList();
    }
  }

  renderFilterTabs(state) {
    const pendingCount = getPendingReviews(state).length;
    const resolvedCount = getResolvedReviews(state).length;
    const tabs = createElement(this.document, 'div', 'review-queue__filters');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Фильтр очереди проверки');
    const pendingBtn = makeButton(
      this.document,
      `secondary-button button--compact${this.filterMode === 'pending' ? ' review-queue__filter--active' : ''}`,
      `Ожидают проверки (${pendingCount})`,
      'review-filter',
      { filter: 'pending' },
    );
    pendingBtn.setAttribute('aria-pressed', this.filterMode === 'pending' ? 'true' : 'false');
    const resolvedBtn = makeButton(
      this.document,
      `secondary-button button--compact${this.filterMode === 'resolved' ? ' review-queue__filter--active' : ''}`,
      `Проверенные (${resolvedCount})`,
      'review-filter',
      { filter: 'resolved' },
    );
    resolvedBtn.setAttribute('aria-pressed', this.filterMode === 'resolved' ? 'true' : 'false');
    tabs.append(pendingBtn, resolvedBtn);
    this.root.append(tabs);
  }

  appendDeleteControls(container, entry) {
    if (entry.examId) return;
    if (this.confirmDeleteId === entry.id) {
      const confirmWrap = createElement(this.document, 'div', 'review-queue__delete-confirm');
      confirmWrap.append(
        createElement(this.document, 'span', '', 'Удалить запись?'),
        makeButton(this.document, 'danger-button button--compact', 'Да, удалить', 'confirm-delete-review', { reviewId: entry.id }),
        makeButton(this.document, 'secondary-button button--compact', 'Отмена', 'cancel-delete-review'),
      );
      container.append(confirmWrap);
    } else {
      container.append(makeButton(
        this.document,
        'secondary-button button--compact',
        'Удалить',
        'request-delete-review',
        { reviewId: entry.id },
      ));
    }
  }

  renderList() {
    const state = this.getState();
    this.renderFilterTabs(state);
    if (this.filterMode === 'resolved') {
      this.renderResolvedList(state);
      return;
    }
    const pending = getPendingReviews(state);
    if (pending.length === 0) {
      const empty = createElement(this.document, 'div', 'empty-state empty-state--success');
      empty.append(
        createElement(this.document, 'h3', '', 'Очередь проверена'),
        createElement(
          this.document,
          'p',
          '',
          'Новых работ, ожидающих родительской проверки, нет.',
        ),
      );
      this.root.append(empty);
      return;
    }
    const groups = groupReviewItems(state);
    for (const group of groups) {
      const section = createElement(this.document, 'section', 'panel review-queue__group');
      const header = createElement(this.document, 'div', 'panel-header');
      header.append(
        createElement(this.document, 'h2', '', group.title),
        createElement(this.document, 'span', 'count-badge', String(group.items.length)),
      );
      section.append(header);
      const list = createElement(this.document, 'div', 'review-queue__items');
      for (const entry of group.items) {
        const task = isObject(entry.task) ? entry.task : null;
        const card = createElement(this.document, 'article', 'review-queue__item');
        card.dataset.reviewId = entry.id;
        const heading = createElement(this.document, 'div', 'review-queue__item-heading');
        heading.append(
          createElement(this.document, 'div', '', taskTitle(entry, task)),
          createElement(this.document, 'span', 'status-pill status-pill--warning', 'Ждёт проверки'),
        );
        const meta = createElement(this.document, 'p', 'review-queue__item-meta');
        meta.textContent = `${formatDate(entry.createdAt)}${entry.variantId ? ` · вариант ${entry.variantId}` : ''}`;
        const answer = createElement(this.document, 'p', 'review-queue__item-answer', studentAnswer(entry, task));
        const actions = createElement(this.document, 'div', 'review-queue__item-actions');
        actions.append(makeButton(
          this.document,
          'primary-button button--compact',
          'Проверить работу',
          'open-review',
          { reviewId: entry.id },
        ));
        this.appendDeleteControls(actions, entry);
        card.append(heading, meta, answer, actions);
        list.append(card);
      }
      section.append(list);
      this.root.append(section);
    }
  }

  renderResolvedList(state) {
    const resolved = getResolvedReviews(state);
    if (resolved.length === 0) {
      const empty = createElement(this.document, 'div', 'empty-state empty-state--compact');
      empty.append(
        createElement(this.document, 'h3', '', 'Проверенных работ пока нет'),
        createElement(this.document, 'p', '', 'Здесь будут отображаться закрытые проверки с возможностью перепроверки.'),
      );
      this.root.append(empty);
      return;
    }
    const section = createElement(this.document, 'section', 'panel review-queue__group');
    const header = createElement(this.document, 'div', 'panel-header');
    header.append(
      createElement(this.document, 'h2', '', 'Проверенные работы'),
      createElement(this.document, 'span', 'count-badge', String(resolved.length)),
    );
    section.append(header);
    const list = createElement(this.document, 'div', 'review-queue__items');
    for (const entry of resolved) {
      const task = isObject(entry.task) ? entry.task : null;
      const card = createElement(this.document, 'article', 'review-queue__item');
      card.dataset.reviewId = entry.id;
      const maxPts = task?.maxPoints ?? entry.reviewResult?.maxPoints ?? null;
      const pts = getReviewPoints(entry.reviewResult, maxPts);
      const scoreLabel = pts !== null ? (maxPts !== null ? `${pts} из ${maxPts} б.` : `${pts} б.`) : 'Проверено';
      const heading = createElement(this.document, 'div', 'review-queue__item-heading');
      heading.append(
        createElement(this.document, 'div', '', taskTitle(entry, task)),
        createElement(this.document, 'span', 'status-pill status-pill--success', scoreLabel),
      );
      const meta = createElement(this.document, 'p', 'review-queue__item-meta');
      meta.textContent = `Проверено: ${formatDate(entry.resolvedAt ?? entry.createdAt)}${entry.examId ? ' · пробный ВПР' : ' · тренировка'}${entry.variantId ? ` · вариант ${entry.variantId}` : ''}`;
      card.append(heading, meta);
      if (typeof entry.reviewResult?.comment === 'string' && entry.reviewResult.comment.trim()) {
        card.append(createElement(
          this.document,
          'p',
          'review-queue__item-answer',
          `Комментарий: ${entry.reviewResult.comment.trim()}`,
        ));
      }
      const actions = createElement(this.document, 'div', 'review-queue__item-actions');
      actions.append(makeButton(
        this.document,
        'secondary-button button--compact',
        'Изменить проверку',
        'edit-review',
        { reviewId: entry.id },
      ));
      this.appendDeleteControls(actions, entry);
      card.append(actions);
      list.append(card);
    }
    section.append(list);
    this.root.append(section);
  }

  renderReview(entry) {
    let task;
    try {
      task = resolveReviewTask(entry);
    } catch (error) {
      const errorPanel = createElement(this.document, 'section', 'panel');
      errorPanel.append(
        createElement(this.document, 'h2', '', 'Не удалось восстановить задание'),
        createElement(this.document, 'p', '', error.message),
        makeButton(this.document, 'secondary-button', 'Вернуться в очередь', 'back'),
      );
      this.root.append(errorPanel);
      return;
    }
    this.currentTask = task;
    this.currentKind = entry.taskId === 'rus_01'
      ? 'dictation'
      : (isRubricReviewTask(entry, task) ? 'rubric' : 'unsupported');
    const header = createElement(this.document, 'div', 'review-queue__review-header');
    header.append(
      makeButton(this.document, 'secondary-button button--compact', '← Вернуться в очередь', 'back'),
      createElement(this.document, 'h2', '', taskTitle(entry, task)),
    );
    this.root.append(header);
    if (this.currentKind === 'unsupported') {
      this.root.append(createElement(
        this.document,
        'div',
        'message message--error',
        'Для этого типа задания не предусмотрена ручная проверка.',
      ));
      return;
    }

    const workspace = createElement(
      this.document,
      'div',
      `review-queue__workspace${this.currentKind === 'dictation' ? ' review-queue__workspace--single' : ''}`,
    );
    const checkerHost = createElement(this.document, 'section', 'panel review-queue__checker');
    if (this.currentKind === 'dictation') {
      checkerHost.append(createElement(
        this.document,
        'p',
        'review-queue__item-answer',
        studentAnswer(entry, task),
      ));
      workspace.append(checkerHost);
    } else {
      const student = createElement(this.document, 'section', 'panel review-queue__student');
      student.append(createElement(this.document, 'h3', '', 'Работа ученика'));
      appendTaskDetails(this.document, student, task);
      student.append(
        createElement(this.document, 'h3', '', 'Ответ или отметка'),
        createElement(this.document, 'p', 'review-queue__answer', studentAnswer(entry, task)),
      );
      workspace.append(student, checkerHost);
    }
    this.root.append(workspace);

    if (this.currentKind === 'dictation') {
      const variant = findVariant(entry);
      try {
        this.checker = createDictationChecker(checkerHost, {
          task,
          variant,
          dictation: task.dictation ?? variant?.dictation,
          scoringConfig: this.russianConfig(),
          errors: Array.isArray(entry.reviewResult?.errors) ? entry.reviewResult.errors : [],
          comment: entry.reviewResult?.comment ?? '',
        });
      } catch (error) {
        checkerHost.append(createElement(this.document, 'p', 'message message--error', error.message));
        return;
      }
      const actions = createElement(this.document, 'div', 'review-queue__actions');
      actions.append(makeButton(
        this.document,
        'primary-button',
        'Сохранить проверку',
        'save-review',
      ));
      this.root.append(actions);
      return;
    }

    const criteria = Array.isArray(task.rubricCriteria) && task.rubricCriteria.length > 0
      ? task.rubricCriteria
      : [{
        id: 'c1',
        label: 'Ответ соответствует требованию задания',
        maxPoints: task.maxPoints ?? 1,
      }];
    const sampleAnswer = task.sampleAnswer
      ?? (Array.isArray(task.acceptedAnswers) ? task.acceptedAnswers.join(', ') : task.correctAnswer)
      ?? '';
    try {
      this.checker = createRubricChecker(checkerHost, {
        task,
        taskId: entry.taskId,
        mode: 'parent',
        review: true,
        value: entry.studentSubmission ?? {},
        scores: entry.reviewResult?.rubricScores,
        comment: entry.reviewResult?.comment ?? '',
        criteria,
        maxPoints: task.maxPoints ?? criteria.reduce((sum, item) => sum + (item.maxPoints ?? 0), 0),
        sampleAnswer: String(sampleAnswer ?? ''),
        plan: entry.taskId === 'rus_07',
        onReview: (review) => this.saveReview(review),
      });
    } catch (error) {
      checkerHost.append(createElement(this.document, 'p', 'message message--error', error.message));
    }
  }

  russianConfig() {
    try {
      return getRussianConfig();
    } catch {
      return null;
    }
  }

  applyTrainingReview(entry, result) {
    const state = this.getState();
    const generator = resolveGenerator(entry.taskId);
    if (!generator || !this.currentTask) return;
    runTask({
      generator: reviewGenerator(generator, result),
      task: this.currentTask,
      userAnswer: result,
      state,
      updateState: true,
      mode: 'training',
      normalize: false,
      hintsUsed: 0,
      fullAnswerShown: false,
      seed: this.currentTask.seed ?? entry.seed ?? 1,
      difficulty: this.currentTask.difficulty ?? entry.difficulty ?? 2,
      sessionId: entry.trainingSessionId ?? entry.id,
      now: new Date(),
    });
  }

  configForEntry(entry) {
    const subject = entry?.task?.subject ?? subjectFromTaskId(entry?.taskId);
    const descriptorConfig = subject ? getSubject(subject)?.getConfig?.() : null;
    return descriptorConfig ?? (subject === 'russian' ? this.russianConfig() : null);
  }

  async saveReview(review = null) {
    if (this.saving || !this.activeEntryId) return;
    const entry = this.findEntryById(this.activeEntryId);
    if (!entry || !this.currentTask) return;
    const expectedStatus = this.editingResolved ? 'resolved' : 'pending';
    if (entry.status !== expectedStatus) return;
    const value = review ?? this.checker?.getValue?.();
    if (!value) {
      this.message = { type: 'error', text: 'Сначала заполните проверку.' };
      this.render();
      return;
    }
    this.saving = true;
    const state = this.getState();
    let snapshot = null;
    try {
      snapshot = createStateSnapshot(state);
      const result = normalizeReviewResult(value, this.currentTask);
      const now = new Date();
      let finalized = null;
      if (this.editingResolved) {
        const config = entry.examId ? this.configForEntry(entry) : null;
        reopenOrEditReviewItem(state, entry.id, result, config, now);
      } else {
        if (!entry.examId) this.applyTrainingReview(entry, result);
        resolveReviewItem(state, entry.id, result, now);
        if (entry.examId) {
          const config = this.configForEntry(entry);
          if (!config) throw new Error('Не загружена конфигурация предмета.');
          finalized = finalizeExamIfReady(state, entry.examId, config, now);
        }
      }
      if (!(await this.persist())) {
        if (snapshot) restoreStateSnapshot(state, snapshot);
        this.message = {
          type: 'error',
          text: 'Не удалось сохранить проверку в хранилище. Проверьте доступность браузерного хранилища.',
        };
        this.render();
        return;
      }
      const exam = (Array.isArray(state.examHistory) ? state.examHistory : [])
        .find((item) => item.id === entry.examId);
      const remaining = getPendingReviews(state).length;
      const text = this.editingResolved
        ? (exam?.status === 'graded'
          ? `Проверка обновлена. Итоговая оценка пересчитана${exam?.grade ? `: «${exam.grade}»` : ''}.`
          : 'Проверка обновлена.')
        : (finalized || exam?.status === 'graded'
          ? `Проверка сохранена. Работа переведена в итоговый отчёт${exam?.grade ? `, оценка «${exam.grade}»` : ''}.`
          : `Проверка сохранена. Ожидающих работ осталось: ${remaining}.`);
      this.message = {
        type: 'success',
        text,
        examId: (finalized || (this.editingResolved && exam?.status === 'graded')) ? entry.examId : null,
      };
      this.activeEntryId = null;
      this.editingResolved = false;
      this.context?.refreshHeader?.();
      if (typeof this.options.onChanged === 'function') this.options.onChanged();
      this.render();
    } catch (error) {
      if (snapshot) restoreStateSnapshot(state, snapshot);
      this.message = { type: 'error', text: error.message ?? 'Не удалось сохранить проверку.' };
      this.render();
    } finally {
      this.saving = false;
    }
  }

  async deleteEntry(reviewId) {
    const state = this.getState();
    let snapshot = null;
    try {
      snapshot = createStateSnapshot(state);
      const deleted = deleteReviewItem(state, reviewId);
      if (!deleted) {
        this.confirmDeleteId = null;
        this.render();
        return;
      }
      if (!(await this.persist())) {
        if (snapshot) restoreStateSnapshot(state, snapshot);
        this.message = { type: 'error', text: 'Не удалось сохранить удаление записи.' };
        this.render();
        return;
      }
      this.confirmDeleteId = null;
      this.message = { type: 'success', text: 'Запись удалена из очереди.' };
      this.context?.refreshHeader?.();
      if (typeof this.options.onChanged === 'function') this.options.onChanged();
      this.render();
    } catch (error) {
      if (snapshot) restoreStateSnapshot(state, snapshot);
      this.confirmDeleteId = null;
      this.message = { type: 'error', text: error.message ?? 'Не удалось удалить запись.' };
      this.render();
    }
  }

  async onClick(event) {
    const button = event.target.closest?.('button[data-action]');
    if (!button || !this.root.contains(button)) return;
    const action = button.dataset.action;
    if (action === 'review-filter') {
      this.filterMode = button.dataset.filter === 'resolved' ? 'resolved' : 'pending';
      this.activeEntryId = null;
      this.editingResolved = false;
      this.confirmDeleteId = null;
      this.render();
      return;
    }
    if (action === 'open-review') {
      this.activeEntryId = button.dataset.reviewId;
      this.editingResolved = false;
      this.confirmDeleteId = null;
      this.message = null;
      this.render();
      return;
    }
    if (action === 'edit-review') {
      this.activeEntryId = button.dataset.reviewId;
      this.editingResolved = true;
      this.confirmDeleteId = null;
      this.message = null;
      this.render();
      return;
    }
    if (action === 'request-delete-review') {
      this.confirmDeleteId = button.dataset.reviewId;
      this.render();
      return;
    }
    if (action === 'cancel-delete-review') {
      this.confirmDeleteId = null;
      this.render();
      return;
    }
    if (action === 'confirm-delete-review') {
      await this.deleteEntry(button.dataset.reviewId);
      return;
    }
    if (action === 'back') {
      this.activeEntryId = null;
      this.editingResolved = false;
      this.render();
      return;
    }
    if (action === 'save-review' && this.currentKind === 'dictation') {
      await this.saveReview();
    }
  }

  destroy() {
    this.destroyChecker();
    this.root.removeEventListener('click', this.handleClick);
    this.root.remove();
  }
}

export function createReviewQueue(container, options = {}) {
  return new ReviewQueue(container, options);
}

export function renderReviewQueue(container, context, options = {}) {
  return createReviewQueue(container, { ...options, context });
}

export default createReviewQueue;

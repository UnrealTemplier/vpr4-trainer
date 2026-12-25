function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для проверки по критериям.');
  }
  return container;
}

function makeElement(document, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function integer(value, fallback = null) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return fallback;
}

function scoreValue(entry) {
  if (typeof entry === 'number' || typeof entry === 'string') return integer(entry);
  if (isObject(entry)) {
    const value = entry.score ?? entry.points ?? entry.awardedPoints ?? entry.value;
    return integer(value);
  }
  return null;
}

export function parsePlanText(value) {
  return String(value ?? '')
    .split(/\r?\n/u)
    .map((line) => line.replace(/^\s*\d+\s*[.)]\s*/u, '').trim())
    .filter(Boolean);
}

export function normalizeRubricAnswer(value, plan = false) {
  if (value === null || value === undefined) value = {};
  if (typeof value === 'string') value = { mode: 'text', text: value };
  if (!isObject(value)) value = {};
  const mode = value.mode === 'notebook' ? 'notebook' : 'text';
  const text = String(value.text ?? '');
  let items = Array.isArray(value.items) ? value.items.map((item) => String(item ?? '')) : [];
  if (plan && items.length === 0 && text.trim()) items = parsePlanText(text);
  const result = { mode, text };
  if (plan) result.items = items;
  return result;
}

export function normalizeRubricCriteria(criteria, maxPoints = null) {
  const source = Array.isArray(criteria) ? criteria : [];
  const normalized = source.map((criterion, index) => {
    const criterionMax = Math.max(0, integer(criterion?.maxPoints, 1) ?? 1);
    return {
      id: String(criterion?.id ?? criterion?.criterionId ?? `c${index + 1}`),
      label: String(criterion?.label ?? `Критерий ${index + 1}`),
      maxPoints: criterionMax,
      partialPoints: integer(criterion?.partialPoints, 0) ?? 0,
      partialLabel: String(criterion?.partialLabel ?? ''),
    };
  });
  const fallbackMax = Math.max(0, integer(maxPoints, 0) ?? 0);
  if (normalized.length === 0 && fallbackMax > 0) {
    normalized.push({
      id: 'c1',
      label: 'Ответ соответствует содержанию и требованию задания',
      maxPoints: fallbackMax,
      partialPoints: 0,
      partialLabel: '',
    });
  }
  return normalized;
}

export function calculateRubricScore(scores, criteria, maxPoints = null) {
  const list = Array.isArray(criteria) ? criteria : [];
  const calculatedMax = Math.max(0, integer(
    maxPoints,
    list.reduce((sum, criterion) => sum + (integer(criterion?.maxPoints, 0) ?? 0), 0),
  ) ?? 0);
  const rubricScores = list.map((criterion, index) => {
    let entry;
    if (Array.isArray(scores)) {
      entry = scores.find((item) => isObject(item)
        && (item.id === criterion.id || item.criterionId === criterion.id)) ?? scores[index];
    } else if (isObject(scores)) {
      entry = scores[criterion.id] ?? scores[index];
    }
    const criterionMax = Math.max(0, integer(criterion?.maxPoints, 0) ?? 0);
    const value = Math.max(0, Math.min(criterionMax, scoreValue(entry) ?? 0));
    return { criterionId: criterion.id, score: value };
  });
  const totalPoints = Math.min(calculatedMax, rubricScores.reduce((sum, entry) => sum + entry.score, 0));
  return { rubricScores, totalPoints, maxPoints: calculatedMax };
}

export class RubricChecker {
  constructor(container, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для проверки по критериям нужен DOM-документ.');
    this.options = options ?? {};
    this.task = this.options.task ?? null;
    this.taskId = String(this.options.taskId ?? this.task?.id ?? '');
    this.plan = this.options.plan ?? (this.task?.widgetType === 'rubric_plan' || this.taskId === 'rus_07');
    const requestedMode = this.options.mode ?? this.task?.mode ?? 'student';
    this.mode = requestedMode === 'exam'
      ? 'exam'
      : (requestedMode === 'parent' || requestedMode === 'review' || this.options.review === true ? 'parent' : 'student');
    this.view = this.mode === 'parent'
      ? 'review'
      : (this.options.view === 'self-check' && requestedMode !== 'exam' ? 'self-check' : 'answer');
    const initialAnswer = this.options.value ?? this.options.answer ?? this.task?.userAnswer ?? {};
    this.answer = normalizeRubricAnswer(initialAnswer, this.plan);
    this.textDraft = this.answer.text;
    this.planItems = this.plan
      ? (this.answer.items.length > 0 ? [...this.answer.items] : [''])
      : [];
    this.notebook = this.answer.mode === 'notebook';
    this.criteria = normalizeRubricCriteria(
      this.options.criteria ?? this.task?.rubricCriteria,
      this.options.maxPoints ?? this.task?.maxPoints,
    );
    this.maxPoints = Math.max(0, integer(
      this.options.maxPoints ?? this.task?.maxPoints,
      this.criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0),
    ) ?? 0);
    this.scoreValues = this.criteria.map(() => 0);
    const suppliedScores = this.options.scores ?? this.options.rubricScores ?? this.task?.rubricScores
      ?? (isObject(initialAnswer) ? initialAnswer.rubricScores : undefined);
    if (suppliedScores !== undefined && suppliedScores !== null) this.setScores(suppliedScores, { silent: true, render: false });
    this.comment = String(
      this.options.comment
      ?? this.task?.comment
      ?? (isObject(initialAnswer) ? initialAnswer.comment : '')
      ?? '',
    );
    this.saved = false;
    this.disabled = false;
    this.sampleAnswer = String(
      this.options.sampleAnswer
      ?? this.task?.sampleAnswer
      ?? (typeof this.task?.correctAnswer === 'object' ? this.task.correctAnswer.text : this.task?.correctAnswer)
      ?? '',
    );
    this.handleClick = (event) => this.onClick(event);
    this.handleInput = (event) => this.onInput(event);
    this.handleChange = (event) => this.onChange(event);
    this.container.replaceChildren();
    this.root = makeElement(this.document, 'div', 'rubric-checker widget');
    this.container.append(this.root);
    this.root.addEventListener('click', this.handleClick);
    this.root.addEventListener('input', this.handleInput);
    this.root.addEventListener('change', this.handleChange);
    this.render();
  }

  canShowReference() {
    if (this.mode === 'parent') return true;
    if (this.mode === 'exam') return false;
    return this.view !== 'answer' || this.options.showReference === true;
  }

  render() {
    if (this.view === 'answer' && this.mode !== 'parent') this.renderStudent();
    else this.renderReview();
  }

  renderStudent() {
    const section = makeElement(this.document, 'section', 'rubric-checker__student');
    const modeSwitch = makeElement(this.document, 'div', 'rubric-checker__mode-switch');
    modeSwitch.setAttribute('aria-label', 'Способ выполнения ответа');
    for (const [mode, label] of [
      ['text', 'Напечатать ответ здесь'],
      ['notebook', 'Ответил(а) в тетради'],
    ]) {
      const selected = (mode === 'notebook') === this.notebook;
      const button = makeElement(this.document, 'button', 'rubric-checker__mode-button secondary-button button--compact', label);
      button.type = 'button';
      button.dataset.action = 'set-mode';
      button.dataset.mode = mode;
      button.disabled = this.disabled;
      button.setAttribute('aria-pressed', String(selected));
      if (selected) button.classList.add('rubric-checker__mode-button--active');
      modeSwitch.append(button);
    }
    section.append(modeSwitch);

    if (this.notebook) {
      const notebookLabel = makeElement(this.document, 'label', 'rubric-checker__notebook-toggle');
      const checkbox = this.document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.dataset.action = 'notebook';
      checkbox.disabled = this.disabled;
      notebookLabel.append(checkbox, makeElement(this.document, 'span', '', 'Ответил(а) в тетради'));
      section.append(
        notebookLabel,
        makeElement(this.document, 'p', 'rubric-checker__notebook-note', 'Печатать ответ не нужно. Отметь, что работа выполнена в тетради.'),
      );
    } else if (this.plan) {
      section.append(this.renderPlanEditor());
    } else {
      const label = makeElement(this.document, 'label', 'rubric-checker__answer-label');
      label.textContent = 'Напечатанный ответ';
      const textarea = this.document.createElement('textarea');
      textarea.className = 'text-input rubric-checker__answer-area';
      textarea.rows = 6;
      textarea.value = this.textDraft;
      textarea.dataset.action = 'text';
      textarea.disabled = this.disabled;
      textarea.placeholder = 'Напиши ответ своими словами.';
      label.append(textarea);
      section.append(label);
    }

    const actions = makeElement(this.document, 'div', 'rubric-checker__actions');
    if (this.mode === 'exam') {
      if (this.options.showParentButton !== false) {
        actions.append(this.makeButton('parent', 'Отправить в Кабинет родителя', 'secondary-button'));
      }
      if (actions.childNodes.length > 0) section.append(actions);
      section.append(makeElement(
        this.document,
        'p',
        'rubric-checker__exam-note',
        'Ответ сохраняется автоматически и будет отправлен родителю после сдачи работы.',
      ));
    } else {
      const hasSelfCheck = this.options.selfCheck !== false && Boolean(this.sampleAnswer);
      if (hasSelfCheck) {
        actions.append(this.makeButton('self-check', 'Самопроверка по критериям', 'primary-button'));
      } else {
        actions.append(this.makeButton('complete', 'Готово', 'primary-button'));
      }
      if (this.options.showParentButton !== false) {
        actions.append(this.makeButton('parent', 'Отправить в Кабинет родителя', 'secondary-button'));
      }
      section.append(actions);
    }
    this.root.replaceChildren(section);
  }

  renderPlanEditor() {
    const wrapper = makeElement(this.document, 'div', 'rubric-checker__plan-editor');
    wrapper.append(makeElement(this.document, 'h3', 'rubric-checker__plan-title', 'Пункты плана'));
    const list = makeElement(this.document, 'div', 'rubric-checker__plan-list');
    this.planItems.forEach((item, index) => {
      const row = makeElement(this.document, 'div', 'rubric-checker__plan-row');
      row.append(makeElement(this.document, 'span', 'rubric-checker__plan-number', String(index + 1)));
      const input = this.document.createElement('input');
      input.type = 'text';
      input.className = 'text-input rubric-checker__plan-input';
      input.value = item;
      input.dataset.action = 'plan-item';
      input.dataset.index = String(index);
      input.disabled = this.disabled;
      input.placeholder = `Пункт ${index + 1}`;
      input.setAttribute('aria-label', `Пункт плана ${index + 1}`);
      const remove = this.makeButton('remove-plan-item', 'Удалить', 'secondary-button');
      remove.dataset.index = String(index);
      row.append(input, remove);
      list.append(row);
    });
    wrapper.append(list);
    const add = this.makeButton('add-plan-item', 'Добавить пункт', 'secondary-button');
    wrapper.append(add);
    return wrapper;
  }

  renderReview() {
    const section = makeElement(this.document, 'section', 'rubric-checker__review');
    const title = this.mode === 'parent' ? 'Проверка по критериям' : 'Самопроверка по критериям';
    section.append(makeElement(this.document, 'h2', 'rubric-checker__review-title', title));
    section.append(this.renderAnswerSummary());
    if (this.canShowReference() && this.sampleAnswer) {
      const reference = makeElement(this.document, 'section', 'rubric-checker__reference');
      reference.append(makeElement(this.document, 'h3', '', 'Эталонный образец'));
      reference.append(makeElement(this.document, 'div', 'rubric-checker__reference-text', this.sampleAnswer));
      section.append(reference);
    }

    const criteriaPanel = makeElement(this.document, 'div', 'rubric-checker__criteria');
    this.criteria.forEach((criterion, index) => {
      const card = makeElement(this.document, 'div', 'rubric-checker__criterion');
      const text = makeElement(this.document, 'div', 'rubric-checker__criterion-text');
      text.append(makeElement(this.document, 'strong', '', `${index + 1}. ${criterion.label}`));
      text.append(makeElement(this.document, 'span', '', `Максимум: ${criterion.maxPoints} б.`));
      if (criterion.partialLabel) text.append(makeElement(this.document, 'small', '', criterion.partialLabel));
      const select = this.document.createElement('select');
      select.className = 'text-input rubric-checker__criterion-select';
      select.dataset.action = 'criterion';
      select.dataset.index = String(index);
      select.disabled = this.disabled;
      select.setAttribute('aria-label', `Баллы за критерий ${index + 1}`);
      for (let value = 0; value <= criterion.maxPoints; value += 1) {
        const option = this.document.createElement('option');
        option.value = String(value);
        option.textContent = `${value} б.`;
        option.selected = value === this.scoreValues[index];
        select.append(option);
      }
      card.append(text, select);
      criteriaPanel.append(card);
    });
    section.append(criteriaPanel);

    const score = calculateRubricScore(this.scoreValues, this.criteria, this.maxPoints);
    section.append(makeElement(this.document, 'p', 'rubric-checker__total', `Итого: ${score.totalPoints} из ${score.maxPoints} б.`));
    const commentLabel = makeElement(this.document, 'label', 'rubric-checker__comment-label');
    commentLabel.textContent = this.mode === 'parent' ? 'Комментарий родителя' : 'Комментарий к самопроверке';
    const comment = this.document.createElement('textarea');
    comment.className = 'text-input rubric-checker__comment';
    comment.rows = 3;
    comment.value = this.comment;
    comment.dataset.action = 'comment';
    comment.disabled = this.disabled;
    comment.placeholder = 'Напиши, что получилось и что стоит повторить.';
    commentLabel.append(comment);
    section.append(commentLabel);

    const actions = makeElement(this.document, 'div', 'rubric-checker__actions');
    actions.append(this.makeButton(
      'save-review',
      this.mode === 'parent' ? 'Сохранить проверку' : 'Завершить самопроверку',
      'primary-button',
    ));
    if (this.mode !== 'parent' && this.mode !== 'exam') {
      actions.append(this.makeButton('back-answer', 'Вернуться к ответу', 'secondary-button'));
    }
    section.append(actions);
    if (this.saved) section.append(makeElement(this.document, 'p', 'rubric-checker__saved', 'Проверка сохранена.'));
    this.root.replaceChildren(section);
  }

  renderAnswerSummary() {
    const summary = makeElement(this.document, 'section', 'rubric-checker__answer-summary');
    summary.append(makeElement(this.document, 'h3', '', 'Ответ ученика'));
    if (this.notebook) {
      summary.append(makeElement(this.document, 'p', 'rubric-checker__notebook-note', 'Ответ записан в тетради.'));
    }
    if (this.plan && this.planItems.some((item) => item.trim())) {
      const list = makeElement(this.document, 'ol', 'rubric-checker__answer-plan');
      for (const item of this.planItems.filter((entry) => entry.trim())) {
        list.append(makeElement(this.document, 'li', '', item.trim()));
      }
      summary.append(list);
    } else if (this.textDraft.trim()) {
      summary.append(makeElement(this.document, 'div', 'rubric-checker__answer-text', this.textDraft));
    } else if (!this.notebook) {
      summary.append(makeElement(this.document, 'p', 'rubric-checker__empty', 'Текстовый ответ не заполнен.'));
    }
    return summary;
  }

  makeButton(action, label, className) {
    const button = makeElement(this.document, 'button', `${className} button--compact`);
    button.type = 'button';
    button.dataset.action = action;
    button.textContent = label;
    button.disabled = this.disabled;
    return button;
  }

  onClick(event) {
    const button = event.target?.closest?.('[data-action]');
    if (!button || !this.root.contains(button) || this.disabled) return;
    const action = button.dataset.action;
    if (action === 'set-mode') {
      this.notebook = button.dataset.mode === 'notebook';
      this.view = 'answer';
      this.saved = false;
      this.render();
      this.emitChange();
    } else if (action === 'complete') {
      this.completeStudentAnswer();
    } else if (action === 'parent') {
      this.submitToParent();
    } else if (action === 'self-check') {
      this.view = 'self-check';
      this.saved = false;
      this.render();
      if (typeof this.options.onSelfCheckOpen === 'function') this.options.onSelfCheckOpen(this.getAnswer());
    } else if (action === 'add-plan-item' && this.plan) {
      this.planItems.push('');
      this.render();
      const inputs = this.root.querySelectorAll('[data-action="plan-item"]');
      inputs[inputs.length - 1]?.focus();
    } else if (action === 'remove-plan-item' && this.plan) {
      const index = Number(button.dataset.index);
      if (Number.isInteger(index) && index >= 0 && index < this.planItems.length) this.planItems.splice(index, 1);
      if (this.planItems.length === 0) this.planItems.push('');
      this.render();
      this.emitChange();
    } else if (action === 'save-review') {
      this.saveReview();
    } else if (action === 'back-answer' && this.mode !== 'parent' && this.mode !== 'exam') {
      this.view = 'answer';
      this.saved = false;
      this.render();
    }
  }

  onInput(event) {
    const action = event.target?.dataset?.action;
    if (action === 'text') this.textDraft = event.target.value;
    else if (action === 'plan-item') {
      const index = Number(event.target.dataset.index);
      if (Number.isInteger(index) && index >= 0 && index < this.planItems.length) this.planItems[index] = event.target.value;
    } else if (action === 'comment') this.comment = event.target.value;
    else return;
    this.saved = false;
    this.emitChange();
  }

  onChange(event) {
    const action = event.target?.dataset?.action;
    if (action === 'notebook') {
      this.notebook = event.target.checked === true;
      this.saved = false;
      this.render();
      this.emitChange();
      return;
    }
    if (action === 'criterion') {
      const index = Number(event.target.dataset.index);
      const criterion = this.criteria[index];
      if (!criterion) return;
      const value = Math.max(0, Math.min(criterion.maxPoints, integer(event.target.value, 0) ?? 0));
      this.scoreValues[index] = value;
      this.saved = false;
      this.render();
      this.emitChange();
      return;
    }
    this.onInput(event);
  }

  getAnswer() {
    const items = this.plan
      ? this.planItems.map((item) => item.trim()).filter(Boolean)
      : undefined;
    const text = this.plan
      ? (items.length > 0 ? items.join('\n') : this.textDraft)
      : this.textDraft;
    const answer = { mode: this.notebook ? 'notebook' : 'text', text };
    if (this.plan) answer.items = items ?? [];
    return answer;
  }

  getReview() {
    const score = calculateRubricScore(this.scoreValues, this.criteria, this.maxPoints);
    return {
      ...this.getAnswer(),
      rubricScores: score.rubricScores,
      comment: this.comment.trim(),
      totalPoints: score.totalPoints,
      maxPoints: score.maxPoints,
    };
  }

  getValue() {
    return this.view === 'answer' && this.mode !== 'parent' ? this.getAnswer() : this.getReview();
  }

  setValue(value, { silent = false } = {}) {
    this.answer = normalizeRubricAnswer(value, this.plan);
    this.textDraft = this.answer.text;
    this.planItems = this.plan
      ? (this.answer.items.length > 0 ? [...this.answer.items] : [''])
      : [];
    this.notebook = this.answer.mode === 'notebook';
    const suppliedScores = isObject(value) ? value.rubricScores : undefined;
    if (suppliedScores !== undefined && suppliedScores !== null) {
      this.setScores(suppliedScores, { silent: true, render: false });
    }
    if (isObject(value) && value.comment !== undefined) this.comment = String(value.comment ?? '');
    this.view = this.mode === 'parent' ? 'review' : 'answer';
    this.saved = false;
    this.render();
    if (!silent) this.emitChange();
  }

  setScores(scores, { silent = false, render = true } = {}) {
    const result = calculateRubricScore(scores, this.criteria, this.maxPoints);
    this.scoreValues = result.rubricScores.map((entry) => entry.score);
    if (render) this.render();
    if (!silent) this.emitChange();
  }

  setComment(comment, { silent = false } = {}) {
    this.comment = String(comment ?? '');
    this.render();
    if (!silent) this.emitChange();
  }

  completeStudentAnswer() {
    const answer = this.getAnswer();
    if (this.mode === 'exam') {
      if (typeof this.options.onSave === 'function') this.options.onSave(answer);
      if (typeof this.options.onSubmitToParent === 'function') this.options.onSubmitToParent(answer);
      return answer;
    }
    if (typeof this.options.onComplete === 'function') this.options.onComplete(answer);
    if (this.options.selfCheck !== false && this.sampleAnswer) {
      this.view = 'self-check';
      this.saved = false;
      this.render();
      if (typeof this.options.onSelfCheckOpen === 'function') this.options.onSelfCheckOpen(answer);
    }
    return answer;
  }

  submitToParent() {
    const answer = this.getAnswer();
    if (this.mode === 'exam' && typeof this.options.onSave === 'function') this.options.onSave(answer);
    if (typeof this.options.onSubmitToParent === 'function') this.options.onSubmitToParent(answer);
    return answer;
  }

  saveReview() {
    const review = this.getReview();
    this.saved = true;
    this.render();
    const callback = this.options.onReview ?? this.options.onSaveReview;
    if (typeof callback === 'function') callback(review);
    return review;
  }

  setDisabled(disabled) {
    this.disabled = Boolean(disabled);
    this.render();
  }

  emitChange() {
    if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
  }

  destroy() {
    this.root.removeEventListener('click', this.handleClick);
    this.root.removeEventListener('input', this.handleInput);
    this.root.removeEventListener('change', this.handleChange);
    this.root.remove();
  }
}

export function createRubricChecker(container, options = {}) {
  return new RubricChecker(container, options);
}

export const RubricCheckerWidget = RubricChecker;
export const renderRubricChecker = createRubricChecker;
export default createRubricChecker;

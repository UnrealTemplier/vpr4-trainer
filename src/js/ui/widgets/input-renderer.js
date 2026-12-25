import { createGridDraw } from './grid-draw.js';
import { createDictationPlayer } from './dictation-player.js';
import { createStressPicker } from './stress-picker.js';
import { createRubricChecker } from './rubric-checker.js';
import { createMorphemeBuilder } from './morpheme-builder.js';
import { createSentenceMarkup } from './sentence-markup.js';
import {
  createMorphologyInput,
  createWordPicker,
  RUSSIAN_WIDGET_TYPES,
} from './russian-fields.js';

const SPECIAL_RUSSIAN_TYPES = new Set(RUSSIAN_WIDGET_TYPES.filter((type) => type !== 'lexical_input'));

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для поля ввода.');
  }
  return container;
}

function defaultFields(type) {
  if (type === 'time_input') {
    return [
      { name: 'hours', label: 'Часы', type: 'number' },
      { name: 'minutes', label: 'Минуты', type: 'number' },
    ];
  }
  const textType = type === 'choice_or_text' || type === 'lexical_input';
  return [{ name: 'answer', label: 'Ответ', type: textType ? 'text' : 'number' }];
}

function fieldValue(value, name, index, singleField) {
  if (isObject(value) && !Array.isArray(value)) return value[name];
  if (Array.isArray(value)) return value[index];
  return singleField ? value : null;
}

function parseInputValue(input, field) {
  const raw = input.value;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  if (field.type === 'number' || field.widgetType === 'number_input') {
    const number = Number(raw.replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(number) ? number : raw;
  }
  return raw;
}

function timeParts(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{1,2})\s*[:：]\s*(\d{1,2})$/);
  if (!match) return null;
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function isEmptyAnswer(value) {
  if (value === null || value === undefined || value === '') return true;
  if (Array.isArray(value)) return value.length === 0 || value.every(isEmptyAnswer);
  if (isObject(value)) {
    if (value.mode === 'notebook' && (Object.hasOwn(value, 'completed') || Object.hasOwn(value, 'dictationDone'))) {
      return value.completed !== true && value.dictationDone !== true;
    }
    if (value.mode && (Object.hasOwn(value, 'text') || Object.hasOwn(value, 'items'))) {
      if (value.mode === 'notebook') return false;
      const itemsEmpty = !Array.isArray(value.items) || value.items.every(isEmptyAnswer);
      return !String(value.text ?? '').trim() && itemsEmpty;
    }
    if (Array.isArray(value.roles) || Array.isArray(value.pos)) {
      const hasRole = Array.isArray(value.roles)
        && value.roles.some((role) => role && role !== 'none');
      const hasPos = Array.isArray(value.pos) && value.pos.some((part) => Boolean(part));
      if (!hasRole && !hasPos) return true;
    }
    const values = Object.values(value);
    return values.length === 0 || values.every(isEmptyAnswer);
  }
  return false;
}

export class InputRenderer {
  constructor(container, taskOrSchema = {}, options = {}) {
    this.container = resolveContainer(container);
    this.document = this.container.ownerDocument ?? globalThis.document;
    if (!this.document) throw new Error('Для поля ввода нужен DOM-документ.');
    this.task = taskOrSchema && taskOrSchema.inputSchema ? taskOrSchema : null;
    this.schema = this.task ? this.task.inputSchema : (taskOrSchema ?? {});
    this.options = options ?? {};
    this.type = this.schema.widgetType
      ?? this.task?.meta?.widgetType
      ?? 'number_input';
    this.fields = Array.isArray(this.schema.fields) && this.schema.fields.length > 0
      ? this.schema.fields
      : [];
    this.inputs = new Map();
    this.gridWidgets = [];
    this.stepInputs = [];
    this.specialWidget = null;
    this.disabled = false;
    this.render();
  }

  render() {
    this.destroySpecialWidget();
    this.container.replaceChildren();
    this.root = this.document.createElement('div');
    this.root.className = `input-renderer input-renderer--${this.type}`;
    this.container.append(this.root);
    if (SPECIAL_RUSSIAN_TYPES.has(this.type)) {
      this.renderSpecialWidget();
      return;
    }
    if (this.fields.length === 0 && this.type !== 'grid_draw') {
      this.fields = defaultFields(this.type);
    }
    for (let index = 0; index < this.fields.length; index += 1) {
      this.renderField(this.fields[index], index);
    }
    if (this.type === 'grid_draw' && this.fields.length === 0) {
      this.renderGridField({ name: 'construction' }, 0);
    }
    if (this.type === 'step_solution') this.renderStepFields();
  }

  destroySpecialWidget() {
    if (!this.specialWidget) return;
    this.specialWidget.destroy();
    this.specialWidget = null;
  }

  renderSpecialWidget() {
    const content = this.task ?? this.schema;
    const host = this.document.createElement('div');
    host.className = 'input-renderer__special-host';
    this.root.append(host);
    const initial = Object.hasOwn(this.options, 'value') ? this.options.value : this.options.initialValue;
    const options = {
      ...this.options,
      task: content,
      value: initial,
      mode: content?.mode ?? this.options.mode,
      onChange: (value) => {
        if (typeof this.options.onChange === 'function') this.options.onChange(value);
      },
    };
    let widget;
    if (this.type === 'dictation_notebook') {
      widget = createDictationPlayer(host, {
        ...options,
        dictation: content?.dictation,
        audioFile: content?.audioFile,
        onComplete: (value) => {
          if (typeof this.options.onComplete === 'function') this.options.onComplete(value);
          if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
        },
      });
      this.specialWidget = widget;
      if (initial !== undefined && initial !== null && typeof widget.setValue === 'function') {
        widget.setValue(initial, { silent: true });
      }
      return;
    }
    if (this.type === 'sentence_homogeneous' || this.type === 'sentence_parse') {
      widget = createSentenceMarkup(host, options);
    } else if (this.type === 'stress_picker') {
      widget = createStressPicker(host, {
        ...options,
        words: content?.words,
        correctAnswer: content?.correctAnswer,
      });
    } else if (this.type === 'word_picker') {
      widget = createWordPicker(host, options);
    } else if (this.type === 'rubric_text' || this.type === 'rubric_plan') {
      widget = createRubricChecker(host, {
        ...options,
        plan: this.type === 'rubric_plan',
      });
    } else if (this.type === 'morpheme_builder') {
      widget = createMorphemeBuilder(host, {
        ...options,
        word: content?.targetWord ?? content?.word,
        correctAnswer: content?.correctAnswer ?? content?.morphemes,
        alternatives: content?.alternatives,
      });
    } else if (this.type === 'morphology_noun' || this.type === 'morphology_adj' || this.type === 'morphology_verb') {
      widget = createMorphologyInput(host, {
        ...options,
        kind: this.type === 'morphology_noun' ? 'noun' : this.type === 'morphology_adj' ? 'adj' : 'verb',
      });
    } else {
      throw new TypeError(`Для типа ${this.type} не найден специализированный виджет.`);
    }
    this.specialWidget = widget;
  }

  renderField(field, index) {
    const isGrid = field.widgetType === 'grid_draw'
      || (this.type === 'grid_draw' && field.name === 'construction');
    if (isGrid) {
      this.renderGridField(field, index);
      return;
    }
    const wrapper = this.document.createElement('div');
    wrapper.className = 'input-renderer__field';
    const label = this.document.createElement('label');
    label.className = 'widget__label';
    const inputId = `input-${this.type}-${index}-${field.name ?? 'answer'}`;
    label.htmlFor = inputId;
    label.textContent = field.label ?? `Поле ${index + 1}`;
    let input;
    if (Array.isArray(field.options) && field.options.length > 0) {
      input = this.document.createElement('select');
      input.className = 'text-input';
      const placeholder = this.document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Выбери ответ';
      input.append(placeholder);
      for (const option of field.options) {
        const item = this.document.createElement('option');
        item.value = String(option);
        item.textContent = String(option);
        input.append(item);
      }
    } else {
      input = this.document.createElement('input');
      input.type = field.type === 'number' || field.widgetType === 'number_input' ? 'number' : 'text';
      input.className = input.type === 'number' ? 'number-input' : 'text-input';
      if (input.type === 'number') input.inputMode = 'numeric';
    }
    input.id = inputId;
    input.name = field.name ?? `field_${index}`;
    input.autocomplete = 'off';
    if (this.type === 'time_input') {
      input.min = field.name === 'hours' ? '0' : '0';
      input.max = field.name === 'hours' ? '23' : '59';
    }
    input.addEventListener('input', () => {
      if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
    });
    input.addEventListener('change', () => {
      if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
    });
    wrapper.append(label, input);
    this.root.append(wrapper);
    this.inputs.set(input.name, { input, field });
  }

  renderGridField(field, index) {
    const wrapper = this.document.createElement('div');
    wrapper.className = 'input-renderer__field input-renderer__field--grid';
    const label = this.document.createElement('div');
    label.className = 'widget__label';
    label.textContent = field.label ?? 'Построение на сетке';
    const host = this.document.createElement('div');
    host.className = 'input-renderer__grid-host';
    wrapper.append(label, host);
    this.root.append(wrapper);
    const singleField = this.fields.length <= 1;
    const initialValue = fieldValue(this.options.value ?? this.options.initialValue, field.name, index, singleField);
    const referenceValue = fieldValue(this.options.referenceValue, field.name, index, singleField);
    const widget = createGridDraw(host, {
      ...(this.options.gridOptions ?? {}),
      columns: field.columns ?? this.schema.columns ?? this.task?.grid?.columns ?? 10,
      rows: field.rows ?? this.schema.rows ?? this.task?.grid?.rows ?? 8,
      mode: field.mode ?? this.schema.mode
        ?? (this.task?.construction?.mode === 'cut' ? 'cut' : 'rectangle'),
      figureCells: field.figureCells ?? this.schema.figureCells ?? this.task?.figure?.cells ?? [],
      cellSize: field.cellSize ?? 34,
      padding: 20,
      value: initialValue,
      referenceValue,
      onChange: (value) => {
        if (typeof this.options.onChange === 'function') this.options.onChange(this.getValue());
      },
    });
    this.gridWidgets.push({ name: field.name ?? `construction_${index}`, field, widget });
  }

  renderStepFields() {
    const count = this.task?.intermediateResults?.length ?? this.options.stepCount ?? 3;
    const details = this.document.createElement('details');
    details.className = 'step-solution__steps';
    const summary = this.document.createElement('summary');
    summary.textContent = 'Промежуточные шаги (необязательно)';
    details.append(summary);
    for (let index = 0; index < count; index += 1) {
      const wrapper = this.document.createElement('div');
      wrapper.className = 'input-renderer__field';
      const label = this.document.createElement('label');
      const inputId = `step-${index}`;
      label.htmlFor = inputId;
      label.textContent = `Промежуточный расчёт ${index + 1}`;
      const input = this.document.createElement('input');
      input.id = inputId;
      input.type = 'number';
      input.inputMode = 'numeric';
      input.className = 'number-input';
      input.autocomplete = 'off';
      wrapper.append(label, input);
      details.append(wrapper);
      this.stepInputs.push({ input, index });
    }
    this.root.append(details);
  }

  getValue() {
    if (this.specialWidget) {
      const value = this.specialWidget.getValue();
      if (this.type === 'dictation_notebook') {
        return { mode: 'notebook', completed: value?.completed === true };
      }
      return value;
    }
    const values = {};
    for (const [name, { input, field }] of this.inputs) {
      values[name] = parseInputValue(input, field);
    }
    for (const { name, widget } of this.gridWidgets) {
      values[name] = widget.getValue();
    }
    if (this.type === 'grid_draw' && this.fields.length === 0 && this.gridWidgets.length === 1) {
      return this.gridWidgets[0].widget.getValue();
    }
    if (this.type === 'time_input') return values;
    if (this.type === 'multi_input') return values;
    if (this.type === 'step_solution') {
      const answer = values.answer ?? Object.values(values)[0] ?? null;
      const result = { answer };
      const steps = this.stepInputs.map(({ input }) => parseInputValue(input, { type: 'number' }));
      if (steps.some((step) => step !== null)) result.steps = steps;
      return result;
    }
    if (this.fields.length === 1 && this.gridWidgets.length === 0) {
      return Object.values(values)[0] ?? null;
    }
    return values;
  }

  setValue(value) {
    if (this.specialWidget) {
      if (typeof this.specialWidget.setValue === 'function') this.specialWidget.setValue(value, { silent: true });
      return;
    }
    const singleField = this.fields.length === 1;
    for (const [name, { input, field }] of this.inputs) {
      let nextValue = fieldValue(value, name, this.fields.indexOf(field), singleField);
      if (this.type === 'time_input' && typeof nextValue === 'string') {
        const parts = timeParts(nextValue);
        if (parts) nextValue = parts[name] ?? nextValue;
      }
      input.value = nextValue === null || nextValue === undefined ? '' : String(nextValue);
    }
    for (let index = 0; index < this.gridWidgets.length; index += 1) {
      const { name, widget } = this.gridWidgets[index];
      const nextValue = fieldValue(value, name, index, singleField);
      widget.setValue(nextValue, { silent: true });
    }
    if (isObject(value) && Array.isArray(value.steps)) {
      value.steps.forEach((step, index) => {
        if (this.stepInputs[index]) {
          this.stepInputs[index].input.value = step === null || step === undefined ? '' : String(step);
        }
      });
    }
  }

  setDisabled(disabled) {
    this.disabled = Boolean(disabled);
    if (this.specialWidget) {
      if (typeof this.specialWidget.setDisabled === 'function') this.specialWidget.setDisabled(this.disabled);
      return;
    }
    for (const { input } of this.inputs.values()) input.disabled = this.disabled;
    for (const { input } of this.stepInputs) input.disabled = this.disabled;
    for (const { widget } of this.gridWidgets) {
      widget.readOnly = this.disabled || widget.readOnly;
      widget.root?.querySelectorAll('button').forEach((button) => {
        button.disabled = this.disabled;
      });
    }
  }

  showSolution(task, userValue) {
    this.setDisabled(true);
    if (this.specialWidget) {
      if (typeof this.specialWidget.showSolution === 'function') {
        this.specialWidget.showSolution(task?.correctAnswer, userValue);
      }
      return;
    }
    for (const { name, widget, field } of this.gridWidgets) {
      const index = this.gridWidgets.findIndex((item) => item.widget === widget);
      const singleField = this.fields.length <= 1;
      const userDrawing = fieldValue(userValue, name, index, singleField);
      const reference = task?.correctAnswer && isObject(task.correctAnswer)
        ? task.correctAnswer[name]
        : task?.correctAnswer ?? task?.construction?.reference;
      widget.showSolution(userDrawing, reference ?? field.reference);
    }
  }

  focusFirst() {
    const selector = this.specialWidget
      ? 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'
      : 'input:not(:disabled), select:not(:disabled)';
    const first = this.root?.querySelector(selector);
    first?.focus();
  }

  destroy() {
    this.destroySpecialWidget();
    for (const { widget } of this.gridWidgets) widget.destroy();
    this.root?.remove();
  }
}

export function createInputRenderer(container, taskOrSchema = {}, options = {}) {
  return new InputRenderer(container, taskOrSchema, options);
}

export const renderInput = createInputRenderer;
export const renderInputWidget = createInputRenderer;
export const renderInputRenderer = createInputRenderer;
export default createInputRenderer;

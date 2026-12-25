import {
  getSubject,
  getSubjectLabel,
  getSubjects,
  subjectFromTaskId as registrySubjectFromTaskId,
} from '../../engine/subject-registry.js';

export function resolveContainer(container) {
  if (typeof container === 'string') {
    if (typeof document === 'undefined') throw new Error('Для выбора контейнера нужен браузер.');
    container = document.querySelector(container);
  }
  if (!container || typeof container.appendChild !== 'function') {
    throw new TypeError('Передай DOM-контейнер для экрана.');
  }
  return container;
}

export function createElement(document, tag, className = '', text = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== '') element.textContent = text;
  return element;
}

export function taskNumberFromId(taskId) {
  const match = String(taskId ?? '').match(/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

export function subjectFromTaskId(taskId) {
  return registrySubjectFromTaskId(taskId);
}

export function subjectLabel(subject) {
  return getSubjectLabel(subject);
}

function taskNumberValue(taskIdOrNum) {
  if (typeof taskIdOrNum === 'number') return taskIdOrNum;
  const value = String(taskIdOrNum ?? '');
  const match = value.match(/(\d+)$/);
  return match ? Number(match[1]) : Number(value);
}

export function getTaskMeta(taskIdOrNum, subject = null) {
  const resolvedSubject = subject ?? subjectFromTaskId(taskIdOrNum);
  if (resolvedSubject) {
    const descriptor = getSubject(resolvedSubject);
    return descriptor?.getGenerator(taskIdOrNum)?.meta
      ?? descriptor?.getGenerator(taskNumberValue(taskIdOrNum))?.meta
      ?? null;
  }
  for (const descriptor of getSubjects()) {
    const meta = descriptor.getGenerator(taskIdOrNum)?.meta
      ?? descriptor.getGenerator(taskNumberValue(taskIdOrNum))?.meta;
    if (meta) return meta;
  }
  return null;
}

export function makeTaskLink(taskNumber, params = {}, subject = null) {
  const raw = String(taskNumber ?? '');
  const number = taskNumberValue(raw);
  const inferredSubject = subject ?? params?.subject ?? subjectFromTaskId(raw);
  const resolvedSubject = inferredSubject
    ?? (Number.isInteger(number) && number > (getSubject('math')?.maxTaskNumber ?? 11) ? 'russian' : 'math');
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (key === 'subject') continue;
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
  }
  const suffix = query.toString();
  const path = resolvedSubject === 'math' ? String(number) : `${resolvedSubject}/${number}`;
  return `#/train/${path}${suffix ? `?${suffix}` : ''}`;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function formatMorphemes(value) {
  const morphemes = Array.isArray(value) ? value : (value?.morphemes ?? []);
  const labels = { prefix: 'приставка', root: 'корень', suffix: 'суффикс', ending: 'окончание' };
  return morphemes.map((item) => {
    const type = labels[item?.type] ?? item?.type ?? 'морфема';
    const text = item?.text === '' ? '∅' : (item?.text ?? 'не указано');
    return `${type}: ${text}`;
  }).join('; ');
}

function formatRubricAnswer(value) {
  if (!value || typeof value !== 'object') return formatAnswer(value);
  const parts = [];
  if (value.mode === 'notebook') parts.push('Ответ записан в тетради');
  if (Array.isArray(value.items) && value.items.length > 0) {
    parts.push(`План: ${value.items.map((item, index) => `${index + 1}. ${item}`).join(' ')}`);
  } else if (typeof value.text === 'string' && value.text.trim()) {
    parts.push(value.text.trim());
  }
  if (Array.isArray(value.rubricScores) && value.rubricScores.length > 0) {
    const scores = value.rubricScores.map((entry, index) => {
      const score = typeof entry === 'number' ? entry : (entry?.score ?? entry?.points);
      return `${index + 1}: ${score ?? 0} б.`;
    });
    parts.push(`Баллы по критериям: ${scores.join('; ')}`);
  }
  if (value.comment) parts.push(`Комментарий: ${value.comment}`);
  return parts.length > 0 ? parts.join('; ') : 'Ответ не заполнен';
}

const ANSWER_FORMATTERS = [];

/** Регистрирует форматер ответа по строковому widgetType или функции-предикату. */
export function registerAnswerFormatter(predicateOrType, formatter) {
  if (typeof formatter !== 'function') {
    throw new TypeError('Форматер ответа должен быть функцией.');
  }
  if (typeof predicateOrType === 'string') {
    const type = predicateOrType.trim();
    if (!type) throw new TypeError('Тип ответа для форматера должен быть непустой строкой.');
    const existing = ANSWER_FORMATTERS.findIndex((entry) => entry.key === type);
    const entry = {
      key: type,
      match: (_value, widgetType) => widgetType === type,
      formatter,
    };
    if (existing >= 0) ANSWER_FORMATTERS[existing] = entry;
    else ANSWER_FORMATTERS.push(entry);
    return entry;
  }
  if (typeof predicateOrType === 'function') {
    const existing = ANSWER_FORMATTERS.findIndex((entry) => entry.key === predicateOrType);
    const entry = {
      key: predicateOrType,
      match: predicateOrType,
      formatter,
    };
    if (existing >= 0) ANSWER_FORMATTERS[existing] = entry;
    else ANSWER_FORMATTERS.push(entry);
    return entry;
  }
  throw new TypeError('Первый аргумент registerAnswerFormatter должен быть строкой или функцией.');
}

export function unregisterAnswerFormatter(predicateOrType) {
  const key = typeof predicateOrType === 'string' ? predicateOrType.trim() : predicateOrType;
  const index = ANSWER_FORMATTERS.findIndex((entry) => entry.key === key);
  if (index >= 0) {
    ANSWER_FORMATTERS.splice(index, 1);
    return true;
  }
  return false;
}

registerAnswerFormatter('dictation_notebook', (value) => (
  value?.completed === true || value?.dictationDone === true
    ? 'Диктант записан в тетради'
    : 'Диктант не завершён'
));

registerAnswerFormatter('sentence_homogeneous', (value, _widgetType, task) => {
  const indices = Array.isArray(value?.wordIndices) ? value.wordIndices : [];
  const sentences = Array.isArray(task?.dictation?.sentences) ? task.dictation.sentences : [];
  const chosenSentence = Number.isInteger(value?.sentenceIndex)
    ? sentences.find((sentence) => sentence?.index === value.sentenceIndex)
    : null;
  const words = chosenSentence?.text
    ? (chosenSentence.text.match(/[А-ЯЁа-яё]+(?:-[А-ЯЁа-яё]+)*/g) ?? [])
    : (Array.isArray(task?.words) ? task.words : []);
  const selected = indices.map((index) => words[index]).filter(Boolean);
  return `Предложение №${value?.sentenceIndex ?? 'не указано'}; однородные слова: ${selected.length > 0 ? selected.join(', ') : 'не указаны'}`;
});

registerAnswerFormatter('sentence_parse', (value, _widgetType, task) => {
  const tokens = Array.isArray(task?.tokens) ? task.tokens : [];
  const roles = Array.isArray(value?.roles) ? value.roles : [];
  const partsOfSpeech = Array.isArray(value?.pos) ? value.pos : [];
  const roleLabels = { subject: 'подлежащее', predicate: 'сказуемое', none: 'не главный член' };
  if (tokens.length > 0) {
    return tokens.map((token, index) => {
      const role = roleLabels[roles[index]] ?? roles[index] ?? 'роль не указана';
      const part = partsOfSpeech[index] ? `, ${partsOfSpeech[index]}` : '';
      return `${token.text}: ${role}${part}`;
    }).join('; ');
  }
  return `Главные члены: ${roles.join(', ') || 'не указаны'}; части речи: ${partsOfSpeech.join(', ') || 'не указаны'}`;
});

registerAnswerFormatter('stress_picker', (value, _widgetType, task) => {
  const indices = Array.isArray(value) ? value : (value?.answers ?? []);
  const words = Array.isArray(task?.words) ? task.words : [];
  const selected = indices.map((index, wordIndex) => {
    const word = words[wordIndex];
    if (!word || !Number.isInteger(index) || index < 0) return null;
    return `${word.word} (${word.word[index] ?? 'гласная не указана'})`;
  }).filter(Boolean);
  return selected.length > 0 ? `Ударения: ${selected.join('; ')}` : 'Ударения не расставлены';
});

registerAnswerFormatter('word_picker', (value) => {
  const word = typeof value === 'object' ? value?.word : value;
  return word ? `Выбрано слово «${word}»` : 'Слово не выбрано';
});

registerAnswerFormatter('rubric_text', (value) => formatRubricAnswer(value));
registerAnswerFormatter('rubric_plan', (value) => formatRubricAnswer(value));
registerAnswerFormatter('lexical_input', (value) => (value ? `Слово: «${value}»` : 'Слово не введено'));
registerAnswerFormatter('morpheme_builder', (value) => formatMorphemes(value));

registerAnswerFormatter('morphology_noun', (value) => {
  const nouns = Array.isArray(value?.allNouns) ? value.allNouns.join(', ') : 'не указаны';
  return `Существительные: ${nouns}; род: ${value?.gender || 'не указан'}; склонение: ${value?.declension || 'не указано'}; число: ${value?.number || 'не указано'}; падеж: ${value?.case || 'не указан'}`;
});

registerAnswerFormatter('morphology_adj', (value) => (
  `Словосочетание: «${value?.phrase || 'не указано'}»; род: ${value?.gender || 'не определён'}; число: ${value?.number || 'не указано'}; падеж: ${value?.case || 'не указан'}`
));

registerAnswerFormatter('morphology_verb', (value) => {
  const verbs = Array.isArray(value?.verbs) ? value.verbs : [];
  return verbs.length > 0
    ? `Глаголы: ${verbs.map((verb) => `${verb.word} (${verb.tense || 'время не указано'}, ${verb.number || 'число не указано'})`).join('; ')}`
    : 'Глаголы не указаны';
});

export function formatAnswer(value, taskOrSubject = null) {
  if (value === null || value === undefined || value === '') return 'Ответ не заполнен';
  const task = taskOrSubject && typeof taskOrSubject === 'object' ? taskOrSubject : null;
  const widgetType = task?.widgetType ?? task?.inputSchema?.widgetType
    ?? (typeof taskOrSubject === 'string' && taskOrSubject !== 'russian' && taskOrSubject !== 'math'
      ? taskOrSubject
      : null);
  for (const entry of ANSWER_FORMATTERS) {
    if (entry.match(value, widgetType, task)) {
      const formatted = entry.formatter(value, widgetType, task);
      if (formatted !== null && formatted !== undefined) return String(formatted);
    }
  }
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) return value.map((item) => formatAnswer(item, task)).join('; ');
  if (typeof value !== 'object') return String(value);
  if (Number.isInteger(value.hours) && Number.isInteger(value.minutes)) {
    return `${pad(value.hours)}:${pad(value.minutes)}`;
  }
  if (['segment', 'cut', 'line'].includes(value.kind)) {
    return `Отрезок от (${value.x1}, ${value.y1}) до (${value.x2}, ${value.y2})`;
  }
  if (['rectangle', 'rect'].includes(value.kind)) {
    return `Прямоугольник ${value.width} × ${value.height} см, левый верхний узел (${value.x}, ${value.y})`;
  }
  const labels = {
    answer: 'Ответ',
    calculation: 'Вычисление',
    construction: 'Построение',
    first: 'Первый ответ',
    second: 'Второй ответ',
    verdict: 'Хватит ли денег',
    difference: 'Разница (руб.)',
    hours: 'Часы',
    minutes: 'Минуты',
    steps: 'Промежуточные шаги',
    sentenceIndex: 'Номер предложения',
    wordIndices: 'Индексы слов',
    roles: 'Главные члены',
    pos: 'Части речи',
    allNouns: 'Существительные',
    gender: 'Род',
    declension: 'Склонение',
    number: 'Число',
    case: 'Падеж',
    phrase: 'Словосочетание',
    verbs: 'Глаголы',
    morphemes: 'Морфемы',
    text: 'Текст',
    items: 'Пункты',
    mode: 'Способ ответа',
    completed: 'Завершено',
    rubricScores: 'Баллы по критериям',
    comment: 'Комментарий',
    totalPoints: 'Итого баллов',
    maxPoints: 'Максимум баллов',
  };
  return Object.entries(value)
    .map(([key, item]) => `${labels[key] ?? key}: ${formatAnswer(item, task)}`)
    .join('; ');
}

export function hasNumberedSteps(steps) {
  return Array.isArray(steps) && steps.some((step) => /^\s*\d+(?:\.\d+)?[.)]\s/.test(String(step ?? '')));
}

export function showMessage(container, message, type = 'info') {
  const element = createElement(container.ownerDocument, 'div', `message message--${type}`, message);
  element.setAttribute('role', type === 'error' ? 'alert' : 'status');
  container.append(element);
  return element;
}

export function printWithExpandedDetails(root, { win } = {}) {
  const targetWindow = win ?? root?.ownerDocument?.defaultView ?? globalThis.window;
  const closedDetails = [];
  if (root && typeof root.querySelectorAll === 'function') {
    for (const details of root.querySelectorAll('details')) {
      if (!details.open) {
        closedDetails.push(details);
        details.open = true;
      }
    }
  }
  const restore = () => {
    for (const details of closedDetails) {
      details.open = false;
    }
  };
  if (targetWindow && typeof targetWindow.addEventListener === 'function') {
    const onAfterPrint = () => {
      targetWindow.removeEventListener?.('afterprint', onAfterPrint);
      restore();
    };
    targetWindow.addEventListener('afterprint', onAfterPrint);
    try {
      targetWindow.print?.();
    } catch (error) {
      targetWindow.removeEventListener?.('afterprint', onAfterPrint);
      restore();
      throw error;
    }
    return restore;
  }
  try {
    targetWindow?.print?.();
  } finally {
    restore();
  }
  return restore;
}

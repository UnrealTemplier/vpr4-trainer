import assert from 'node:assert/strict';
import test from 'node:test';

import { SentenceMarkup } from '../js/ui/widgets/sentence-markup.js';
import {
  MorphemeBuilder,
  scoreMorphemeAnswers,
  morphemeEditDistance,
} from '../js/ui/widgets/morpheme-builder.js';
import { rus11Generator } from '../js/generators/russian/drill-tasks.js';
import { rus06Generator, rus15Generator } from '../js/generators/russian/text-tasks.js';
import { StressPicker } from '../js/ui/widgets/stress-picker.js';
import { RubricChecker } from '../js/ui/widgets/rubric-checker.js';
import { TextReader } from '../js/ui/widgets/text-reader.js';
import {
  InputRenderer,
  registerWidgetFactory,
  unregisterWidgetFactory,
  hasWidgetFactory,
  getRegisteredWidgetTypes,
} from '../js/ui/widgets/input-renderer.js';
import {
  formatAnswer,
  registerAnswerFormatter,
  unregisterAnswerFormatter,
} from '../js/ui/views/shared.js';
import { getRussianConfig, preloadRussianBanks } from '../js/engine/russian-bank.js';
import { buildRussianExamPart } from '../js/engine/exam-builder.js';
import { createExamSession } from '../js/engine/exam-session.js';
import { createDefaultState } from '../js/state/storage.js';
import { renderRussianExam } from '../js/ui/views/russian-exam.js';

await preloadRussianBanks();
const russianConfig = getRussianConfig();

function makeMockDom() {
  const listeners = new WeakMap();
  function getMap(node) {
    let map = listeners.get(node);
    if (!map) {
      map = new Map();
      listeners.set(node, map);
    }
    return map;
  }
  function createClassList(node) {
    const getSet = () => new Set(String(node._className ?? '').split(/\s+/).filter(Boolean));
    const saveSet = (set) => { node._className = [...set].join(' '); };
    return {
      add(...names) { const s = getSet(); names.forEach((n) => n && s.add(n)); saveSet(s); },
      remove(...names) { const s = getSet(); names.forEach((n) => s.delete(n)); saveSet(s); },
      toggle(name, force) {
        const s = getSet();
        const shouldAdd = force === undefined ? !s.has(name) : Boolean(force);
        if (shouldAdd) s.add(name);
        else s.delete(name);
        saveSet(s);
        return shouldAdd;
      },
      contains(name) { return getSet().has(name); },
    };
  }
  function matchesSimple(node, selector) {
    if (!node || node.nodeType !== 1) return false;
    let s = selector.trim();
    if (!s) return false;
    if (s.includes('>')) {
      const parts = s.split('>').map((p) => p.trim());
      return matchesSimple(node, parts[1]) && matchesSimple(node.parentNode, parts[0]);
    }
    if (/\s+/.test(s)) {
      const parts = s.split(/\s+/);
      const last = parts.pop();
      if (!matchesSimple(node, last)) return false;
      let cur = node.parentNode;
      for (let i = parts.length - 1; i >= 0; i -= 1) {
        while (cur && !matchesSimple(cur, parts[i])) cur = cur.parentNode;
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }
    const notMatch = s.match(/:not\(([^)]+)\)$/);
    if (notMatch) {
      s = s.slice(0, notMatch.index);
      if (notMatch[1] === ':disabled' && node.disabled) return false;
    }
    const attrParts = [];
    s = s.replace(/\[([a-z0-9-]+)(?:="([^"]*)")?\]/gi, (_, attr, value) => {
      attrParts.push([attr, value]);
      return '';
    });
    const classParts = [];
    s = s.replace(/\.([a-z0-9_-]+)/gi, (_, cls) => {
      classParts.push(cls);
      return '';
    });
    if (s && node.tagName !== s.toUpperCase()) return false;
    for (const cls of classParts) {
      if (!node.className.split(/\s+/).includes(cls)) return false;
    }
    for (const [attr, value] of attrParts) {
      let actual = node.attributes?.[attr];
      if (actual === undefined && attr.startsWith('data-')) {
        const camel = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        actual = node.dataset?.[camel];
      }
      if (value === undefined ? actual === undefined : String(actual) !== value) return false;
    }
    return true;
  }
  function matches(node, selector) {
    return selector.split(',').some((part) => matchesSimple(node, part));
  }
  let doc = null;
  function createNode(tagName) {
    const node = {
      tagName: tagName.toUpperCase(),
      nodeType: 1,
      children: [],
      parentNode: null,
      attributes: {},
      dataset: {},
      style: {},
      disabled: false,
      hidden: false,
      checked: false,
      value: '',
      _className: '',
      _textContent: '',
      get className() { return this._className; },
      set className(v) { this._className = String(v ?? ''); },
      get childNodes() { return this.children; },
      get textContent() {
        return this._textContent + this.children.map((c) => c.textContent ?? '').join('');
      },
      set textContent(v) {
        this._textContent = String(v ?? '');
        this.children = [];
      },
      get ownerDocument() { return doc; },
      get clientWidth() { return 1280; },
      append(...items) {
        for (const item of items) {
          if (item === null || item === undefined) continue;
          const child = typeof item === 'string'
            ? { nodeType: 3, textContent: item, parentNode: this }
            : item;
          child.parentNode = this;
          this.children.push(child);
        }
      },
      prepend(...items) {
        const nodes = items.filter((item) => item !== null && item !== undefined).map((item) => {
          const child = typeof item === 'string'
            ? { nodeType: 3, textContent: item, parentNode: this }
            : item;
          child.parentNode = this;
          return child;
        });
        this.children.unshift(...nodes);
      },
      appendChild(child) {
        this.append(child);
        return child;
      },
      replaceChildren(...items) {
        this._textContent = '';
        this.children = [];
        this.append(...items);
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'class') this._className = String(value);
        if (name.startsWith('data-')) {
          const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = String(value);
        }
      },
      getAttribute(name) { return this.attributes[name] ?? null; },
      removeAttribute(name) { delete this.attributes[name]; },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentNode;
        }
        return false;
      },
      closest(selector) {
        let cur = this;
        while (cur) {
          if (matches(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(selector) {
        const result = [];
        const walk = (n) => {
          for (const child of n.children ?? []) {
            if (child.nodeType === 1) {
              if (matches(child, selector)) result.push(child);
              walk(child);
            }
          }
        };
        walk(this);
        return result;
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
      addEventListener(type, fn) {
        const map = getMap(this);
        if (!map.has(type)) map.set(type, new Set());
        map.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        getMap(this).get(type)?.delete(fn);
      },
      dispatchEvent(event) {
        event.target ??= this;
        let cur = this;
        while (cur) {
          for (const fn of getMap(cur).get(event.type) ?? []) {
            fn(event);
          }
          cur = cur.parentNode;
        }
      },
      click() {
        this.dispatchEvent({ type: 'click', target: this, preventDefault() {} });
      },
      focus() { doc.activeElement = this; },
    };
    node.classList = createClassList(node);
    return node;
  }
  doc = {
    activeElement: null,
    createElement: (tag) => createNode(tag),
    createElementNS: (_ns, tag) => createNode(tag),
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
  };
  return { document: doc, container: createNode('div') };
}

test('SentenceMarkup: визуальный активный класс на вкладке «Части речи» и снятие роли повторным кликом', () => {
  const { container } = makeMockDom();
  const widget = new SentenceMarkup(container, {
    mode: 'parse',
    tokens: ['Ребята', 'пошли', 'в', 'лес'],
  });

  // Вкладка «Главные члены»: клик назначает подлежащее, повторный клик снимает роль.
  const firstWord = () => container.querySelector('[data-word-index="0"]');
  firstWord().click();
  assert.equal(widget.getValue().roles[0], 'subject');
  assert.equal(firstWord().classList.contains('sentence-markup__word--subject'), true);
  firstWord().click();
  assert.equal(widget.getValue().roles[0], 'none');
  assert.equal(firstWord().classList.contains('sentence-markup__word--subject'), false);

  // Назначаем сказуемое, затем снимаем повторным кликом.
  container.querySelector('[data-role="predicate"]').click();
  container.querySelector('[data-word-index="1"]').click();
  assert.equal(widget.getValue().roles[1], 'predicate');
  container.querySelector('[data-word-index="1"]').click();
  assert.equal(widget.getValue().roles[1], 'none');

  // Вкладка «Части речи»: выбранное слово получает класс sentence-markup__word--active и aria-pressed="true".
  container.querySelector('[data-tab="pos"]').click();
  container.querySelector('[data-word-index="1"]').click();
  const activeWord = container.querySelector('[data-word-index="1"]');
  assert.equal(activeWord.classList.contains('sentence-markup__word--active'), true);
  assert.equal(activeWord.getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('[data-word-index="0"]').classList.contains('sentence-markup__word--active'), false);
  widget.destroy();
});

test('MorphemeBuilder и rus11Generator: единая формула Левенштейна и адаптивная сетка для длинного слова', () => {
  const expected = [
    { type: 'prefix', text: 'под' },
    { type: 'root', text: 'берёз' },
    { type: 'suffix', text: 'ов' },
    { type: 'suffix', text: 'ик' },
    { type: 'ending', text: '' },
  ];
  // Пропущен один суффикс — расстояние Левенштейна = 1, при совпадающем корне обе функции дают 1 балл.
  const shifted = [
    { type: 'prefix', text: 'под' },
    { type: 'root', text: 'берёз' },
    { type: 'suffix', text: 'ик' },
    { type: 'ending', text: '' },
  ];
  assert.equal(morphemeEditDistance(shifted, expected), 1);
  const fromWidget = scoreMorphemeAnswers(shifted, expected);
  const fromGenerator = rus11Generator.evaluate(shifted, { correctAnswer: expected, alternatives: [] });
  assert.equal(fromWidget.points, 1);
  assert.equal(fromGenerator.points, 1);

  // Лишний неверный суффикс вначале сдвигает хвост — Левенштейн = 1 vs старое поэлементное сравнение (> 1).
  const inserted = [
    { type: 'prefix', text: 'под' },
    { type: 'root', text: 'берёз' },
    { type: 'suffix', text: 'ов' },
    { type: 'suffix', text: 'н' },
    { type: 'suffix', text: 'ик' },
    { type: 'ending', text: '' },
  ];
  assert.equal(morphemeEditDistance(inserted, expected), 1);
  assert.equal(scoreMorphemeAnswers(inserted, expected).points, 1);
  assert.equal(rus11Generator.evaluate(inserted, { correctAnswer: expected, alternatives: [] }).points, 1);

  // Длинное слово с нулевым окончанием не задаёт фиксированный style.width и использует гибкую сетку.
  const { container } = makeMockDom();
  const builder = new MorphemeBuilder(container, {
    word: 'подберёзовик',
    correctAnswer: expected,
    value: expected,
  });
  const wordArea = container.querySelector('.morpheme-builder__word-area');
  const letters = container.querySelector('.morpheme-builder__letters');
  const svg = container.querySelector('.morpheme-builder__svg');
  assert.equal(wordArea.style.width, undefined);
  assert.ok(wordArea.style.maxWidth);
  assert.match(letters.style.gridTemplateColumns, /repeat\(12,\s*minmax\(34px,\s*1fr\)\)\s*minmax\(24px,\s*0\.6667fr\)/);
  assert.equal(svg.getAttribute('width'), null);
  assert.equal(svg.getAttribute('preserveAspectRatio'), 'none');
  assert.ok(container.querySelector('.morpheme-builder__zero-slot'));
  builder.destroy();
});

test('StressPicker: текст без «Проверить» при showCheckButton: false и подсветка ошибок в showSolution()', () => {
  const { container } = makeMockDom();
  const picker = new StressPicker(container, {
    showCheckButton: false,
    words: [
      { word: 'документ', stressIndex: 5 },
      { word: 'квартал', stressIndex: 5 },
      { word: 'портфель', stressIndex: 5 },
      { word: 'столяр', stressIndex: 4 },
    ],
  });
  const emptyText = container.querySelector('.stress-picker__empty').textContent;
  assert.doesNotMatch(emptyText, /Проверить/);

  // Выбираем неверную гласную в первом слове и вызываем showSolution().
  picker.setValue([1, 5, 5, 4], { silent: true });
  picker.showSolution();
  const wrongButton = container.querySelector('[data-word-index="0"][data-char-index="1"]');
  assert.ok(wrongButton.classList.contains('stress-picker__letter--wrong'));
  picker.destroy();
});

test('RubricChecker: нет дубля «Готово» в тренировке и нет кнопки «Готово» в экзамене', () => {
  const trainingDom = makeMockDom();
  const training = new RubricChecker(trainingDom.container, {
    mode: 'training',
    showParentButton: false,
    sampleAnswer: 'Образец ответа.',
    criteria: [{ id: 'c1', label: 'Смысл', maxPoints: 2 }],
  });
  assert.equal(trainingDom.container.querySelector('[data-action="complete"]'), null);
  assert.ok(trainingDom.container.querySelector('[data-action="self-check"]'));
  training.destroy();

  const examDom = makeMockDom();
  const exam = new RubricChecker(examDom.container, {
    mode: 'exam',
    showParentButton: false,
    criteria: [{ id: 'c1', label: 'Смысл', maxPoints: 2 }],
  });
  assert.equal(examDom.container.querySelector('[data-action="complete"]'), null);
  const note = examDom.container.querySelector('.rubric-checker__exam-note').textContent;
  assert.doesNotMatch(note, /Готово/);
  assert.match(note, /после сдачи работы/);
  exam.destroy();
});

test('TextReader: скрывает панель вкладок для 1 задания, показывает заголовок рассказа и скрыт для rus_15 в экзамене Ч.2', () => {
  const task06 = rus06Generator.generate(1, 2, { mode: 'exam', variant: 'p2_v01' });
  assert.equal(task06.readingText?.title, 'Хитрый ёжик');

  const { container } = makeMockDom();
  const reader = new TextReader(container, {
    task: task06,
    tasks: [task06],
    readingText: task06.readingText,
  });
  assert.equal(container.querySelector('.text-reader__task-nav'), null);
  assert.equal(container.querySelector('.text-reader__title').textContent, 'Хитрый ёжик');
  reader.destroy();

  // В экзамене Ч.2 для rus_15 панель чтения не рендерится.
  const examTask15 = rus15Generator.generate(1, 2, { mode: 'exam', variant: 'p2_v01' });
  assert.ok(examTask15.readingText);
  const built = buildRussianExamPart(russianConfig, 'part2', 7);
  const session = createExamSession(built, '2026-12-25T10:00:00.000Z');
  session.currentTaskNumber = 15;
  const state = createDefaultState('2026-12-25T10:00:00.000Z');
  state.activeExam = session;
  const examDom = makeMockDom();
  const cleanup = renderRussianExam(examDom.container, {
    document: examDom.document,
    state,
    config: russianConfig,
    part: 'part2',
    save: () => true,
    navigate: () => {},
  });
  assert.equal(examDom.container.querySelector('.exam-reading'), null);
  assert.equal(examDom.container.querySelector('.text-reader'), null);
  cleanup?.();
});

test('Реестры виджетов и форматеров позволяют динамически регистрировать и удалять расширения', () => {
  assert.ok(getRegisteredWidgetTypes().length >= 11);
  assert.equal(hasWidgetFactory('custom_demo_widget'), false);

  const { container } = makeMockDom();
  registerWidgetFactory('custom_demo_widget', (host, options) => {
    const el = host.ownerDocument.createElement('div');
    el.className = 'custom-demo';
    el.textContent = String(options.value ?? 'ok');
    host.append(el);
    return {
      getValue: () => el.textContent,
      setValue(v) { el.textContent = String(v); },
      setDisabled() {},
      destroy() { el.remove(); },
    };
  });
  assert.equal(hasWidgetFactory('custom_demo_widget'), true);
  const renderer = new InputRenderer(container, { widgetType: 'custom_demo_widget' }, { value: 'hello' });
  assert.equal(renderer.getValue(), 'hello');
  assert.ok(container.querySelector('.custom-demo'));
  renderer.destroy();
  assert.equal(unregisterWidgetFactory('custom_demo_widget'), true);
  assert.equal(hasWidgetFactory('custom_demo_widget'), false);

  registerAnswerFormatter('custom_demo_widget', (value) => `Демо: ${value}`);
  assert.equal(formatAnswer('привет', 'custom_demo_widget'), 'Демо: привет');
  assert.equal(unregisterAnswerFormatter('custom_demo_widget'), true);
  assert.equal(formatAnswer('привет', 'custom_demo_widget'), 'привет');
});

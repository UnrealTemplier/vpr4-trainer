import assert from 'node:assert/strict';
import test from 'node:test';

import { activeExamHash, parseHash } from '../js/app.js';
import {
  buildRussianExamPart,
  getCompletedVariantIds,
  selectUnseenVariant,
} from '../js/engine/exam-builder.js';
import {
  getPart1Variants,
  getRussianConfig,
  preloadRussianBanks,
} from '../js/engine/russian-bank.js';
import { registerSubject, unregisterSubject } from '../js/engine/subject-registry.js';
import { runTask } from '../js/engine/task-runner.js';
import { getRussianGenerator } from '../js/generators/russian/index.js';
import { createDefaultState } from '../js/state/storage.js';
import {
  openSubmitConfirmation,
  runWithStateRollback,
} from '../js/ui/views/exam-shared.js';
import {
  renderRussianExam,
  renderRussianExamChooser,
} from '../js/ui/views/russian-exam.js';
import {
  getTaskContentKey,
  pickNextSeed,
  renderTrainer,
} from '../js/ui/views/trainer.js';

await preloadRussianBanks();
const config = getRussianConfig();
const NOW = new Date('2026-12-26T12:00:00Z');

function createFakeDom() {
  function splitClasses(value = '') {
    return String(value).split(/\s+/).filter(Boolean);
  }

  function matchSimple(node, selector) {
    if (!node || node.nodeType !== 1) return false;
    const raw = selector.trim();
    if (!raw) return false;
    const attrMatches = [...raw.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
    let base = raw.replace(/\[[^\]]+\]/g, '');
    const classMatches = [...base.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    base = base.replace(/\.[a-zA-Z0-9_-]+/g, '');
    const idMatch = base.match(/#([a-zA-Z0-9_-]+)/);
    base = base.replace(/#[a-zA-Z0-9_-]+/g, '').trim();
    if (base && node.tagName.toLowerCase() !== base.toLowerCase()) return false;
    if (idMatch && node.id !== idMatch[1]) return false;
    for (const match of classMatches) {
      if (!node.classList.contains(match[1])) return false;
    }
    for (const match of attrMatches) {
      const actual = node.getAttribute(match[1]);
      if (match[2] === undefined) {
        if (actual === null) return false;
      } else if (actual !== match[2]) {
        return false;
      }
    }
    return true;
  }

  function matchesSelector(node, selectorList) {
    return String(selectorList).split(',').some((sel) => matchSimple(node, sel));
  }

  class FakeClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }

    syncFrom(str) {
      this.set = new Set(splitClasses(str));
    }

    add(...names) {
      for (const name of names) {
        for (const item of splitClasses(name)) this.set.add(item);
      }
    }

    remove(...names) {
      for (const name of names) {
        for (const item of splitClasses(name)) this.set.delete(item);
      }
    }

    toggle(name, force) {
      if (force === true) {
        this.set.add(name);
        return true;
      }
      if (force === false) {
        this.set.delete(name);
        return false;
      }
      if (this.set.has(name)) {
        this.set.delete(name);
        return false;
      }
      this.set.add(name);
      return true;
    }

    contains(name) {
      return this.set.has(name);
    }

    toString() {
      return [...this.set].join(' ');
    }
  }

  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.nodeType = 1;
      this.tagName = String(tagName).toUpperCase();
      this.ownerDocument = ownerDocument;
      this.children = [];
      this.parentNode = null;
      this.attributes = new Map();
      this.dataset = new Proxy({}, {
        get: (_, key) => {
          const attr = `data-${String(key).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
          return this.attributes.get(attr);
        },
        set: (_, key, value) => {
          const attr = `data-${String(key).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`;
          this.attributes.set(attr, String(value));
          return true;
        },
      });
      this.classList = new FakeClassList(this);
      this.listeners = new Map();
      this.style = { setProperty() {} };
      this._textContent = '';
      this._innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.value = '';
      this.checked = false;
      this.selected = false;
      this.href = '';
      this.id = '';
      this.type = '';
    }

    get className() {
      return this.classList.toString();
    }

    set className(value) {
      this.classList.syncFrom(value);
      this.attributes.set('class', this.classList.toString());
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((child) => child.textContent).join('');
    }

    set textContent(value) {
      this._textContent = String(value ?? '');
      this.children = [];
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(value) {
      this._innerHTML = String(value ?? '');
      this.children = [];
      this._textContent = '';
    }

    append(...nodes) {
      for (const node of nodes) {
        if (node === null || node === undefined) continue;
        if (typeof node === 'string') {
          this._textContent += node;
          continue;
        }
        if (node.parentNode) node.remove();
        node.parentNode = this;
        this.children.push(node);
      }
    }

    appendChild(node) {
      this.append(node);
      return node;
    }

    replaceChildren(...nodes) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      this._textContent = '';
      this.append(...nodes);
    }

    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }

    contains(node) {
      let current = node;
      while (current) {
        if (current === this) return true;
        current = current.parentNode;
      }
      return false;
    }

    closest(selector) {
      let current = this;
      while (current) {
        if (matchesSelector(current, selector)) return current;
        current = current.parentNode;
      }
      return null;
    }

    setAttribute(name, value) {
      const str = String(value);
      this.attributes.set(name, str);
      if (name === 'id') this.id = str;
      if (name === 'class') this.classList.syncFrom(str);
      if (name === 'href') this.href = str;
      if (name === 'type') this.type = str;
    }

    getAttribute(name) {
      if (name === 'id' && this.id) return this.id;
      if (name === 'class') return this.classList.toString() || null;
      return this.attributes.has(name) ? this.attributes.get(name) : null;
    }

    removeAttribute(name) {
      this.attributes.delete(name);
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    dispatchEvent(event) {
      event.target = event.target ?? this;
      const handlers = [...(this.listeners.get(event.type) ?? [])];
      for (const fn of handlers) fn(event);
      if (this.parentNode && !event.stopped) this.parentNode.dispatchEvent(event);
    }

    focus() {
      this.ownerDocument.activeElement = this;
    }

    click() {
      this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
    }

    querySelectorAll(selector) {
      const found = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) found.push(child);
          walk(child);
        }
      };
      walk(this);
      return found;
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
  }

  const listeners = new Map();
  const doc = {
    activeElement: null,
    createElement(tag) {
      return new FakeElement(tag, doc);
    },
    createElementNS(_, tag) {
      return new FakeElement(tag, doc);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const handlers = [...(listeners.get(event.type) ?? [])];
      for (const fn of handlers) fn(event);
    },
  };
  const root = doc.createElement('main');
  root.className = 'main-content';
  return { document: doc, root };
}

test('обобщённые маршруты parseHash и activeExamHash поддерживают произвольные предметы', () => {
  assert.deepEqual(parseHash('#/exam/russian'), { name: 'exam', subject: 'russian', params: {} });
  assert.equal(activeExamHash({ subject: 'math' }), '#/exam');
  assert.equal(activeExamHash({ subject: 'russian', part: 'part2' }), '#/exam/russian/part2');

  registerSubject({
    id: 'world',
    prefix: 'wrl_',
    label: 'Окружающий мир',
    dativeLabel: 'окружающему миру',
    taskIds: ['wrl_01', 'wrl_02'],
    maxTaskNumber: 2,
    parts: [{ id: 'main', label: 'Основная', title: 'Основная часть', range: [1, 2] }],
  });
  try {
    assert.deepEqual(parseHash('#/exam/world'), { name: 'exam', subject: 'world', params: {} });
    assert.deepEqual(parseHash('#/exam/world/main'), { name: 'exam', subject: 'world', part: 'main', params: {} });
    assert.deepEqual(parseHash('#/train/world/2'), { name: 'train', subject: 'world', taskNumber: 2, params: {} });
    assert.deepEqual(parseHash('#/train/wrl_01'), { name: 'train', subject: 'world', taskNumber: 1, params: {} });
    assert.equal(activeExamHash({ subject: 'world' }), '#/exam/world');
    assert.equal(activeExamHash({ subject: 'world', part: 'main' }), '#/exam/world/main');
    assert.equal(parseHash('#/exam/world/bad').name, 'not-found');
  } finally {
    unregisterSubject('world');
  }
});

test('selectUnseenVariant выбирает непройденный вариант и ротирует самый давний', () => {
  const variants = getPart1Variants({ verifiedOnly: true });
  assert.equal(variants.length, 10);

  const history9 = variants.slice(0, 9).map((variant, index) => ({
    id: `exam_${index}`,
    subject: 'russian',
    part: 'part1',
    variantId: variant.id,
    date: new Date(NOW.getTime() - (10 - index) * 86400000).toISOString(),
  }));
  const completed = getCompletedVariantIds(history9, 'russian', 'part1');
  assert.equal(completed.size, 9);

  const onlyRemaining = selectUnseenVariant(variants, history9, 'russian', 'part1', 42);
  assert.equal(onlyRemaining.id, variants[9].id);

  const history10 = [
    ...history9,
    {
      id: 'exam_9',
      subject: 'russian',
      part: 'part1',
      variantId: variants[9].id,
      date: NOW.toISOString(),
    },
  ];
  const oldestSelected = selectUnseenVariant(variants, history10, 'russian', 'part1', 42);
  assert.equal(oldestSelected.id, variants[0].id);

  const built = buildRussianExamPart(config, 'part1', 42, { examHistory: history9 });
  assert.equal(built.variantId, variants[9].id);
});

test('rus_01 самопроверка работает через единый конвейер runTask и даёт бейдж dictation_master', () => {
  const state = createDefaultState(NOW);
  const generator = getRussianGenerator(1);
  const task = generator.generate(1, 2, { mode: 'training' });

  const imperfect = runTask({
    generator,
    task,
    userAnswer: { mode: 'notebook', completed: true, selfCheck: true, k1: 3, k2: 2 },
    state,
    updateState: true,
    hintsUsed: 1,
    now: NOW,
  });
  assert.equal(imperfect.needsManualReview, false);
  assert.equal(imperfect.points, 5);
  assert.equal(imperfect.isFullCorrect, false);
  assert.ok(state.errorQueue.some((item) => item.taskId === 'rus_01'));

  const perfect = runTask({
    generator,
    task,
    userAnswer: { mode: 'notebook', completed: true, selfCheck: true, k1: 4, k2: 3 },
    state,
    updateState: true,
    hintsUsed: 0,
    now: NOW,
  });
  assert.equal(perfect.points, 7);
  assert.equal(perfect.isFullCorrect, true);
  assert.ok(state.gamification.badges.includes('dictation_master'));
});

test('trainer.js: скрывает сложность для русского, снимает main-content--trainer при readingText и не запирает rus_10', () => {
  const { root } = createFakeDom();
  const state = createDefaultState(NOW);
  const cleanup = renderTrainer(root, {
    subject: 'russian',
    taskNumber: 10,
    params: { seed: 1, variant: 'p2_v01' },
    state,
    save: () => true,
  });
  try {
    assert.equal(root.classList.contains('main-content--trainer'), false);
    assert.equal(root.querySelector('select[data-trainer-action="difficulty"]'), null);

    const input = root.querySelector('input');
    assert.ok(input, 'должно быть поле ввода для rus_10');
    input.value = 'неизвестноеслово';
    root.querySelector('button[data-trainer-action="check"]').click();

    const nextLink = root.querySelector('.trainer-next-link');
    const refButton = root.querySelector('button[data-trainer-action="show-reference"]');
    assert.equal(nextLink.hidden, false);
    assert.equal(refButton.hidden, false);
  } finally {
    cleanup?.();
  }
});

test('trainer.js: откатывает состояние при сбое save()', () => {
  const { root } = createFakeDom();
  const state = createDefaultState(NOW);
  const xpBefore = state.gamification.xp;
  const cleanup = renderTrainer(root, {
    subject: 'math',
    taskNumber: 1,
    params: { seed: 5, difficulty: 1 },
    state,
    save: () => false,
  });
  try {
    const task = runTask({ taskNumber: 1, subject: 'math', seed: 5, difficulty: 1, updateState: false }).task;
    const input = root.querySelector('input');
    input.value = String(task.correctAnswer);
    root.querySelector('button[data-trainer-action="check"]').click();
    assert.equal(state.gamification.xp, xpBefore);
    assert.equal(state.skills.math_01.attempts, 0);
    assert.equal(root.querySelector('.trainer-feedback').hidden, false);
    assert.match(root.querySelector('.trainer-feedback').textContent, /Не удалось сохранить/);
  } finally {
    cleanup?.();
  }
});

test('pickNextSeed находит другой контент вместо повторения того же слова/варианта', () => {
  const generator = getRussianGenerator(4);
  const task = generator.generate(10, 2, { mode: 'training' });
  const next = pickNextSeed(generator, task, 2, { mode: 'training' });
  const candidate = generator.generate(next, 2, { mode: 'training' });
  assert.notEqual(getTaskContentKey(candidate), getTaskContentKey(task));
});

test('openSubmitConfirmation поддерживает alertdialog, Escape и focus trap; runWithStateRollback откатывает state', async () => {
  const { document, root } = createFakeDom();
  const trigger = document.createElement('button');
  root.append(trigger);
  trigger.focus();

  let cancelled = 0;
  const dialog = openSubmitConfirmation(root, {
    text: 'Сдать работу?',
    onCancel: () => { cancelled += 1; },
  });
  assert.equal(dialog.element.getAttribute('role'), 'alertdialog');
  assert.ok(dialog.element.getAttribute('aria-labelledby'));
  const confirmBtn = dialog.element.querySelector('button[data-exam-action="confirm-submit"]');
  const cancelBtn = dialog.element.querySelector('button[data-exam-action="cancel-submit"]');
  assert.equal(document.activeElement, confirmBtn);

  // Focus trap: Shift+Tab с первой кнопки уходит на последнюю
  dialog.element.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true, preventDefault() {} });
  assert.equal(document.activeElement, cancelBtn);

  // Escape закрывает диалог и возвращает фокус
  document.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(cancelled, 1);
  assert.equal(document.activeElement, trigger);

  const state = createDefaultState(NOW);
  state.gamification.xp = 15;
  await assert.rejects(
    () => runWithStateRollback(state, () => false, () => { state.gamification.xp = 999; }),
    /Не удалось сохранить/,
  );
  assert.equal(state.gamification.xp, 15);
});

test('russian-exam.js: стартовый экран показывает счётчик и выбор варианта, chooser показывает обе части', () => {
  const { root } = createFakeDom();
  const state = createDefaultState(NOW);
  state.examHistory.push({
    id: 'p1_done',
    subject: 'russian',
    part: 'part1',
    variantId: 'p1_v01',
    status: 'graded',
    primaryScore: 10,
    maxScore: 12,
    grade: 4,
    date: NOW.toISOString(),
  });

  const cleanup = renderRussianExam(root, { part: 'part1', state, save: () => true });
  try {
    assert.match(root.querySelector('.russian-exam-intro__progress').textContent, /Пройдено 1 из 10 вариантов/);
    const select = root.querySelector('select[data-exam-select="variant"]');
    assert.ok(select);
    assert.match(select.children[1].textContent, /Пройден/);
  } finally {
    cleanup?.();
  }

  renderRussianExamChooser(root, { state, save: () => true });
  const cards = root.querySelectorAll('.russian-exam-chooser__card');
  assert.equal(cards.length, 2);
  assert.match(cards[0].textContent, /Пройдено 1 из 10 вариантов/);
});

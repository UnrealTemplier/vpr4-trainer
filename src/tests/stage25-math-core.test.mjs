import assert from 'node:assert/strict';
import test from 'node:test';

import task03 from '../js/generators/math/task03.js';
import task08 from '../js/generators/math/task08.js';
import { runTask } from '../js/engine/task-runner.js';
import { buildExam, buildRussianExamPart } from '../js/engine/exam-builder.js';
import { createExamSession } from '../js/engine/exam-session.js';
import { getRussianConfig, preloadRussianBanks } from '../js/engine/russian-bank.js';
import { createDefaultState } from '../js/state/storage.js';
import { renderExam } from '../js/ui/views/exam.js';
import { renderRussianExam } from '../js/ui/views/russian-exam.js';
import { buildGridSvg, GridDrawWidget } from '../js/ui/widgets/grid-draw.js';
import mathConfig from '../config/math-vpr2027.json' with { type: 'json' };

await preloadRussianBanks();
const russianConfig = getRussianConfig();

function findSeedBySubtype(generator, subType, difficulty = 2) {
  for (let seed = 1; seed <= 500; seed += 1) {
    const task = generator.generate(seed, difficulty);
    if (task.subType === subType) return task;
  }
  throw new Error(`Не найден seed для подтипа ${subType}`);
}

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
    const set = new Set();
    return {
      add(...names) { names.forEach((n) => set.add(n)); node.className = [...set].join(' '); },
      remove(...names) { names.forEach((n) => set.delete(n)); node.className = [...set].join(' '); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !set.has(name) : Boolean(force);
        if (shouldAdd) set.add(name);
        else set.delete(name);
        node.className = [...set].join(' ');
        return shouldAdd;
      },
      contains(name) { return set.has(name); },
    };
  }
  function matchesSimple(node, selector) {
    const s = selector.trim();
    if (!s) return false;
    if (s.startsWith('.')) return node.className.split(/\s+/).includes(s.slice(1));
    const attrMatch = s.match(/^([a-z0-9-]+)?\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, attr, value] = attrMatch;
      if (tag && node.tagName !== tag.toUpperCase()) return false;
      const actual = node.attributes?.[attr] ?? (attr.startsWith('data-') ? node.dataset?.[attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] : undefined);
      if (value === undefined) return actual !== undefined;
      return actual === value;
    }
    return node.tagName === s.toUpperCase();
  }
  function matches(node, selector) {
    return selector.split(',').some((part) => matchesSimple(node, part));
  }
  function createNode(tagName) {
    const node = {
      tagName: tagName.toUpperCase(),
      nodeType: 1,
      children: [],
      parentNode: null,
      attributes: {},
      dataset: {},
      style: {},
      textContent: '',
      value: '',
      type: '',
      checked: false,
      disabled: false,
      hidden: false,
      tabIndex: 0,
      ownerDocument: null,
      _html: '',
      classList: null,
      get className() { return this._className ?? ''; },
      set className(val) { this._className = String(val ?? ''); },
      get innerHTML() { return this._html; },
      set innerHTML(val) {
        this._html = String(val ?? '');
        this.children = [];
        if (this.tagName !== 'SVG' && this._html.includes('<svg')) {
          const svg = createNode('svg');
          for (const layerName of [
            'grid-widget__reference-layer',
            'grid-widget__drawing-layer',
            'grid-widget__hover-layer',
            'grid-widget__cursor-layer',
          ]) {
            const layer = createNode('g');
            layer.className = layerName;
            svg.append(layer);
          }
          this.append(svg);
        }
      },
      get content() {
        return {
          querySelector: (sel) => this.querySelector(sel),
        };
      },
      append(...items) {
        for (const item of items) {
          if (!item) continue;
          const child = typeof item === 'string' ? { nodeType: 3, textContent: item, parentNode: this } : item;
          child.parentNode = this;
          this.children.push(child);
        }
      },
      appendChild(child) {
        this.append(child);
        return child;
      },
      replaceChildren(...items) {
        this.children = [];
        this.append(...items);
      },
      remove() {
        if (!this.parentNode) return;
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      },
      contains(target) {
        if (target === this) return true;
        return this.children.some((c) => c === target || (c.contains && c.contains(target)));
      },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name.startsWith('data-')) {
          const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[key] = String(value);
        }
      },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      removeAttribute(name) {
        delete this.attributes[name];
      },
      addEventListener(type, fn) {
        const map = getMap(this);
        if (!map.has(type)) map.set(type, []);
        map.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = getMap(this).get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(event) {
        const evt = {
          preventDefault() { evt.defaultPrevented = true; },
          defaultPrevented: false,
          ...event,
          target: event.target ?? this,
        };
        let curr = this;
        while (curr) {
          const list = getMap(curr).get(evt.type) ?? [];
          for (const fn of [...list]) fn(evt);
          curr = curr.parentNode;
        }
        return !evt.defaultPrevented;
      },
      focus() { doc.activeElement = this; },
      closest(selector) {
        let curr = this;
        while (curr) {
          if (curr.nodeType === 1 && matches(curr, selector)) return curr;
          curr = curr.parentNode;
        }
        return null;
      },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector) {
        const out = [];
        function walk(n) {
          for (const c of n.children ?? []) {
            if (c.nodeType === 1) {
              if (matches(c, selector)) out.push(c);
              walk(c);
            }
          }
        }
        walk(this);
        return out;
      },
    };
    node.classList = createClassList(node);
    node.ownerDocument = doc;
    return node;
  }
  const doc = {
    activeElement: null,
    createElement: (tag) => createNode(tag),
  };
  return { doc, root: createNode('div') };
}

test('task03: частичное оценивание для change, unit_price и budget', () => {
  const changeTask = findSeedBySubtype(task03, 'change');
  assert.equal(changeTask.intermediateResults.length, 3);
  const [cFirst, cSecond, cTotal] = changeTask.intermediateResults;
  assert.equal(task03.evaluate(changeTask.correctAnswer, changeTask).points, 2);
  assert.equal(task03.evaluate({ answer: changeTask.correctAnswer + 10, steps: [cFirst, cSecond, cTotal] }, changeTask).points, 1);
  assert.equal(task03.evaluate({ answer: changeTask.correctAnswer + 10, steps: [cFirst, cSecond] }, changeTask).points, 1);
  assert.equal(task03.evaluate({ answer: changeTask.correctAnswer + 10, steps: [0, 0, cTotal] }, changeTask).points, 1);
  assert.equal(task03.evaluate({ answer: changeTask.correctAnswer + 10, steps: [1, 2, 3] }, changeTask).points, 0);

  const unitTask = findSeedBySubtype(task03, 'unit_price');
  assert.equal(unitTask.intermediateResults.length, 2);
  assert.equal(task03.evaluate({ answer: unitTask.correctAnswer + 5, steps: unitTask.intermediateResults }, unitTask).points, 1);
  assert.equal(task03.evaluate({ answer: unitTask.correctAnswer + 5, steps: [1, 2] }, unitTask).points, 0);

  const budgetTask = findSeedBySubtype(task03, 'budget');
  assert.equal(budgetTask.intermediateResults.length, 2);
  const { verdict, difference } = budgetTask.correctAnswer;
  const wrongVerdict = verdict === 'Хватит' ? 'Не хватит' : 'Хватит';
  assert.equal(task03.evaluate({ verdict, difference }, budgetTask).points, 2);
  assert.equal(task03.evaluate({ verdict, difference: difference + 5, steps: budgetTask.intermediateResults }, budgetTask).points, 1);
  assert.equal(task03.evaluate({ verdict, difference: difference + 5, steps: [1, 2] }, budgetTask).points, 0);
  assert.equal(task03.evaluate({ verdict: wrongVerdict, difference, steps: budgetTask.intermediateResults }, budgetTask).points, 0);
});

test('task08: intermediateResults не содержит ответ, частичный балл работает для всех подтипов', () => {
  for (const subType of ['mass_tare', 'movement', 'productivity', 'fabric']) {
    const task = findSeedBySubtype(task08, subType);
    assert.ok(task.intermediateResults.length >= 2, `${subType}: ожидаются промежуточные шаги`);
    assert.equal(
      task.intermediateResults[task.intermediateResults.length - 1] === task.correctAnswer
      && subType === 'movement',
      false,
      `${subType}: последний элемент не должен быть ответом`,
    );
    const wrong = task.correctAnswer + 7;
    assert.equal(task08.evaluate(task.correctAnswer, task).points, 2, `${subType}: полный балл`);
    assert.equal(task08.evaluate({ answer: wrong, steps: task.intermediateResults }, task).points, 1, `${subType}: частичный балл`);
    assert.equal(task08.evaluate({ answer: wrong, steps: task.intermediateResults.map((x) => x + 1) }, task).points, 0, `${subType}: 0 баллов`);
  }
});

test('runTask с normalize: true сохраняет объект step_solution { answer, steps }', () => {
  const t3 = findSeedBySubtype(task03, 'change');
  const partial = runTask({
    generator: task03,
    task: t3,
    userAnswer: { answer: String(t3.correctAnswer + 15), steps: t3.intermediateResults.map(String) },
    updateState: false,
    normalize: true,
  });
  assert.equal(typeof partial.normalizedAnswer, 'object');
  assert.equal(partial.normalizedAnswer.answer, t3.correctAnswer + 15);
  assert.deepEqual(partial.normalizedAnswer.steps, t3.intermediateResults);
  assert.equal(partial.points, 1);

  const t8 = findSeedBySubtype(task08, 'productivity');
  const full = runTask({
    generator: task08,
    task: t8,
    userAnswer: { answer: ` ${t8.correctAnswer} `, steps: t8.intermediateResults.map((v) => ({ value: String(v) })) },
    updateState: false,
  });
  assert.equal(full.normalizedAnswer.answer, t8.correctAnswer);
  assert.deepEqual(full.normalizedAnswer.steps, t8.intermediateResults);
  assert.equal(full.points, 2);
});

test('exam.js: просроченная сессия не сдаётся автоматически, а кнопка отмены чистит activeExam', () => {
  const { root } = makeMockDom();
  const state = createDefaultState();
  const variant = buildExam(mathConfig, 42, { requireAll: true });
  const expiredStart = new Date(Date.now() - 60 * 60 * 1000);
  state.activeExam = createExamSession(variant, expiredStart, { id: 'expired-math-1' });
  let saved = 0;
  const cleanup = renderExam(root, {
    state,
    save: () => { saved += 1; return true; },
    navigate: () => { throw new Error('Не должно быть автонавигации в отчёт'); },
  });
  assert.ok(root.querySelector('.exam-expired'), 'должен показаться экран просроченной работы');
  assert.equal(state.examHistory.length, 0);
  const discardButton = root.querySelector('button[data-exam-action="discard-expired"]');
  assert.ok(discardButton);
  discardButton.dispatchEvent({ type: 'click' });
  assert.equal(state.activeExam, undefined);
  assert.equal(state.examHistory.length, 0);
  assert.ok(saved >= 1);
  cleanup();
});

test('exam.js: монтирует Scratchpad с ключом экзамена и откатывает state при сбое save()', () => {
  const { root } = makeMockDom();
  const state = createDefaultState();
  const variant = buildExam(mathConfig, 7, { requireAll: true });
  state.activeExam = createExamSession(variant, new Date(), { id: 'math-rollback-1' });
  const initialXp = state.gamification.xp;
  const cleanup = renderExam(root, {
    state,
    save: () => false,
    navigate: () => {},
  });
  assert.ok(root.querySelector('.scratchpad-widget'), 'черновик должен присутствовать в боевом ВПР по математике');
  const submitButton = root.querySelector('button[data-exam-action="submit"]');
  submitButton.dispatchEvent({ type: 'click' });
  const confirmButton = root.querySelector('button[data-exam-action="confirm-submit"]');
  confirmButton.dispatchEvent({ type: 'click' });
  assert.equal(state.examHistory.length, 0, 'examHistory должен откатиться при сбое save()');
  assert.equal(state.gamification.xp, initialXp, 'XP должен откатиться при сбое save()');
  assert.equal(state.activeExam?.id, 'math-rollback-1', 'activeExam должен сохраниться при сбое save()');
  cleanup();
  assert.equal(root.querySelector('.scratchpad-widget'), null, 'черновик должен уничтожаться при cleanup()');
});

test('russian-exam.js: просроченная сессия и откат при сбое save()', async () => {
  const { root } = makeMockDom();
  const state = createDefaultState();
  const variant = buildRussianExamPart(russianConfig, 'part1', 15, { variant: 'p1_v01' });
  state.activeExam = createExamSession(variant, new Date(Date.now() - 60 * 60 * 1000), { id: 'expired-rus-1' });
  const cleanupExpired = renderRussianExam(root, {
    state,
    part: 'part1',
    examConfig: russianConfig,
    save: () => true,
    navigate: () => { throw new Error('Не должно быть автонавигации в отчёт'); },
  });
  assert.ok(root.querySelector('.exam-expired'));
  root.querySelector('button[data-exam-action="discard-expired"]').dispatchEvent({ type: 'click' });
  assert.equal(state.activeExam, undefined);
  assert.equal(state.examHistory.length, 0);
  cleanupExpired();

  const { root: root2 } = makeMockDom();
  const state2 = createDefaultState();
  state2.activeExam = createExamSession(variant, new Date(), { id: 'rus-rollback-1' });
  const cleanupRollback = renderRussianExam(root2, {
    state: state2,
    part: 'part1',
    examConfig: russianConfig,
    save: () => false,
    navigate: () => {},
  });
  root2.querySelector('button[data-exam-action="submit"]').dispatchEvent({ type: 'click' });
  root2.querySelector('button[data-exam-action="confirm-submit"]').dispatchEvent({ type: 'click' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(state2.examHistory.length, 0);
  assert.equal(state2.activeExam?.id, 'rus-rollback-1');
  cleanupRollback();
});

test('grid-draw: клавиатурное управление строит фигуры, отменяет выбор и очищает', () => {
  const svg = buildGridSvg({
    columns: 6,
    rows: 6,
    mode: 'rectangle',
    interactive: true,
    cursorNode: { x: 2, y: 1 },
  });
  assert.match(svg, /tabindex="0"/);
  assert.match(svg, /role="application"/);
  assert.match(svg, /grid-draw__cursor/);

  const { root } = makeMockDom();
  const widget = new GridDrawWidget(root, { columns: 6, rows: 6, mode: 'rectangle' });
  widget.handleFocus();
  widget.handleKeyDown({ key: 'Enter', preventDefault() {} });
  widget.handleKeyDown({ key: 'ArrowRight', preventDefault() {} });
  widget.handleKeyDown({ key: 'ArrowRight', preventDefault() {} });
  widget.handleKeyDown({ key: 'ArrowDown', preventDefault() {} });
  widget.handleKeyDown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(widget.getValue(), { kind: 'rectangle', x: 0, y: 0, width: 2, height: 1 });

  widget.handleKeyDown({ key: 'Enter', preventDefault() {} });
  assert.deepEqual(widget.startNode, { x: 2, y: 1 });
  widget.handleKeyDown({ key: 'Escape', preventDefault() {} });
  assert.equal(widget.startNode, null);

  widget.handleKeyDown({ key: 'Delete', preventDefault() {} });
  assert.equal(widget.getValue(), null);
  widget.destroy();

  const { root: segRoot } = makeMockDom();
  const segWidget = new GridDrawWidget(segRoot, { columns: 6, rows: 6, mode: 'segment' });
  segWidget.handleKeyDown({ key: ' ', preventDefault() {} });
  segWidget.handleKeyDown({ key: 'ArrowDown', preventDefault() {} });
  segWidget.handleKeyDown({ key: 'ArrowDown', preventDefault() {} });
  segWidget.handleKeyDown({ key: ' ', preventDefault() {} });
  assert.deepEqual(segWidget.getValue(), { kind: 'segment', x1: 0, y1: 0, x2: 0, y2: 2 });
  segWidget.destroy();
});

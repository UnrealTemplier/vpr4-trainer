import assert from 'node:assert/strict';
import test from 'node:test';

import task01 from '../js/generators/math/task01.js';
import task03 from '../js/generators/math/task03.js';
import task04 from '../js/generators/math/task04.js';
import task05 from '../js/generators/math/task05.js';
import task06 from '../js/generators/math/task06.js';
import task08 from '../js/generators/math/task08.js';
import task09 from '../js/generators/math/task09.js';
import task10 from '../js/generators/math/task10.js';
import { createInputRenderer } from '../js/ui/widgets/input-renderer.js';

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
    if (s.includes(':not(:disabled)')) {
      const tag = s.split(':')[0].toUpperCase();
      return (!tag || node.tagName === tag) && !node.disabled;
    }
    return node.tagName === s.toUpperCase();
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
      disabled: false,
      id: '',
      name: '',
      htmlFor: '',
      autocomplete: '',
      inputMode: '',
      ownerDocument: null,
      classList: null,
      get className() { return this._className ?? ''; },
      set className(val) { this._className = String(val ?? ''); },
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
      setAttribute(name, value) {
        this.attributes[name] = String(value);
      },
      getAttribute(name) {
        return this.attributes[name] ?? null;
      },
      addEventListener(type, fn) {
        const map = getMap(this);
        if (!map.has(type)) map.set(type, []);
        map.get(type).push(fn);
      },
      dispatchEvent(event) {
        const list = getMap(this).get(event.type) ?? [];
        for (const fn of [...list]) fn({ ...event, target: this });
      },
      focus() { doc.activeElement = this; },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null;
      },
      querySelectorAll(selector) {
        const parts = selector.split(',').map((p) => p.trim());
        const out = [];
        function walk(n) {
          for (const c of n.children ?? []) {
            if (c.nodeType === 1) {
              if (parts.some((p) => matchesSimple(c, p))) out.push(c);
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

test('task01: поразрядный разбор для add, subtract и multiply', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 200; seed += 1) {
    const task = task01.generate(seed, 2);
    if (seen.has(task.operation)) continue;
    const text = task.solutionSteps.join(' ');
    if (task.operation === 'add') {
      assert.match(text, /переносим/i);
      seen.add('add');
    } else if (task.operation === 'subtract') {
      assert.match(text, /занимаем/i);
      assert.match(text, /Проверка сложением/i);
      seen.add('subtract');
    } else if (task.operation === 'multiply') {
      assert.match(text, /Умножим каждое слагаемое/i);
      assert.match(text, /Сложим полученные произведения/i);
      seen.add('multiply');
    }
    if (seen.size === 3) break;
  }
  assert.equal(seen.size, 3);
});

test('task03: 3 сюжетных набора и budget проверяет Хватит/Не хватит + разницу', () => {
  const themes = new Set();
  let budgetTask = null;
  for (let seed = 1; seed <= 300; seed += 1) {
    const task = task03.generate(seed, 2);
    themes.add(task.themeId);
    if (task.subType === 'budget' && !budgetTask) {
      budgetTask = task;
    }
  }
  assert.deepEqual([...themes].sort(), ['canteen', 'grocery', 'stationery']);
  assert.ok(budgetTask);
  assert.equal(budgetTask.inputSchema.fields.length, 2);
  assert.deepEqual(budgetTask.inputSchema.fields[0].options, ['Хватит', 'Не хватит']);
  const { verdict, difference } = budgetTask.correctAnswer;
  const wrongVerdict = verdict === 'Хватит' ? 'Не хватит' : 'Хватит';
  assert.equal(task03.evaluate({ verdict, difference }, budgetTask).points, 2);
  assert.equal(task03.evaluate({ verdict, difference: difference + 10, steps: budgetTask.intermediateResults }, budgetTask).points, 1);
  assert.equal(task03.evaluate({ verdict: wrongVerdict, difference, steps: budgetTask.intermediateResults }, budgetTask).points, 0);
});

test('task04: подтипы length/mass и корректная подсказка при startMinute === 0', () => {
  let sawLength = false;
  let sawMass = false;
  let checkedZeroMinute = false;
  for (let seed = 1; seed <= 400; seed += 1) {
    const task = task04.generate(seed, 2);
    if (task.subType === 'length') {
      sawLength = true;
      assert.equal(task04.evaluate(task.correctAnswer, task).points, 1);
    }
    if (task.subType === 'mass') {
      sawMass = true;
      assert.equal(task04.evaluate(task.correctAnswer, task).points, 1);
    }
    if (task.subType === 'event_end' && task.promptHtml.includes(':00</b>')) {
      checkedZeroMinute = true;
      const hintsText = task.hints.join(' ');
      assert.equal(hintsText.includes('До следующего часа: 60'), false, hintsText);
      assert.match(hintsText, /ровно в начале часа/i);
    }
  }
  assert.ok(sawLength && sawMass && checkedZeroMinute);
});

test('task05: l_shape поддерживает разные размеры выреза и углы', () => {
  const cuts = new Set();
  const corners = new Set();
  for (let seed = 1; seed <= 400; seed += 1) {
    const task = task05.generate(seed, 2);
    if (task.figure?.type === 'l_shape') {
      cuts.add(`${task.figure.parameters.cutWidth}x${task.figure.parameters.cutHeight}`);
      corners.add(task.figure.parameters.corner);
      assert.equal(task05.evaluate(task.correctAnswer, task).points, 2);
    }
  }
  assert.ok(cuts.size >= 3, `Ожидалось несколько размеров выреза, получено: ${[...cuts].join(', ')}`);
  assert.equal(corners.size, 4);
});

test('task06: диаграмма без чисел над столбцами и без спойлера min/max, текстовые поля как select', () => {
  let checkedChart = false;
  let checkedSelect = false;
  for (let seed = 1; seed <= 200; seed += 1) {
    const task = task06.generate(seed, 2);
    if (task.mode === 'chart') {
      checkedChart = true;
      assert.equal(task.promptHtml.includes('наименьшее значение'), false);
      assert.equal(task.promptHtml.includes('наибольшее'), false);
      assert.equal(task.visualSvg.includes('stroke-dasharray="4 4"'), true);
      // Проверяем, что над столбцами нет text-элементов со значениями столбцов
      for (const row of task.data.rows) {
        const val = row.values[0];
        const aboveBarPattern = new RegExp(`<rect[^>]*/>\\s*<text[^>]*>${val}</text>`);
        assert.equal(aboveBarPattern.test(task.visualSvg), false, `Значение ${val} не должно быть подписано над столбцом`);
      }
    }
    for (const field of task.inputSchema.fields) {
      if (field.type === 'text') {
        checkedSelect = true;
        assert.ok(Array.isArray(field.options) && field.options.length >= 3);
      }
    }
    if (checkedChart && checkedSelect) break;
  }
  assert.ok(checkedChart && checkedSelect);
});

test('task08: расширенные подтипы движения и explanation', () => {
  const variants = new Set();
  for (let seed = 1; seed <= 400; seed += 1) {
    const task = task08.generate(seed, 2);
    if (task.subType === 'movement') {
      variants.add(task.movementVariant);
      assert.equal(typeof task.explanation, 'string');
      assert.ok(task.intermediateResults.length >= 2);
      assert.equal(task08.evaluate(task.correctAnswer, task).points, 2);
      assert.equal(task08.evaluate({ answer: task.correctAnswer + 9, steps: task.intermediateResults }, task).points, 1);
    }
  }
  assert.deepEqual([...variants].sort(), ['find_speed', 'find_time', 'meeting_distance', 'opposite_distance']);
});

test('task09: excursion с правилом выходного дня, без перебора вариантов в разборе и единственность', () => {
  let sawClosedRule = false;
  for (let seed = 1; seed <= 120; seed += 1) {
    const task = task09.generate(seed, 2);
    assert.equal(task09.countSolutions(task), 1);
    assert.equal(task.solutionSteps.some((s) => /Перебираем все/.test(s)), false);
    assert.equal(task.solutionSteps.some((s) => /По условию/.test(s)), true);
    if (task.subType === 'excursions' && task.promptHtml.includes('выходной')) {
      sawClosedRule = true;
    }
  }
  assert.ok(sawClosedRule);
});

test('task10 + InputRenderer: choice_cards для mirror/route и многопольный step_solution', () => {
  let mirrorTask = null;
  let routeTask = null;
  for (let seed = 1; seed <= 200; seed += 1) {
    const t = task10.generate(seed, 2);
    if (t.subType === 'mirror' && !mirrorTask) mirrorTask = t;
    if (t.subType === 'route' && !routeTask) routeTask = t;
    if (mirrorTask && routeTask) break;
  }
  assert.ok(mirrorTask && routeTask);
  assert.equal(mirrorTask.inputSchema.widgetType, 'choice_cards');
  assert.equal(routeTask.inputSchema.widgetType, 'choice_cards');

  const { root } = makeMockDom();
  const renderer = createInputRenderer(root, routeTask);
  const buttons = root.querySelectorAll('button');
  assert.equal(buttons.length, 3);
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'false');
  buttons[1].dispatchEvent({ type: 'click' });
  assert.equal(buttons[1].getAttribute('aria-pressed'), 'true');
  assert.equal(typeof renderer.getValue(), 'string');
  assert.ok(renderer.getValue().length > 0);

  renderer.setValue(routeTask.correctAnswer);
  renderer.showSolution(routeTask, routeTask.correctAnswer);
  const correctButtons = root.querySelectorAll('.choice-card--correct');
  assert.equal(correctButtons.length, 1);

  // Проверка многопольного step_solution для budget
  let budgetTask = null;
  for (let seed = 1; seed <= 200; seed += 1) {
    const t = task03.generate(seed, 2);
    if (t.subType === 'budget') {
      budgetTask = t;
      break;
    }
  }
  const { root: budgetRoot } = makeMockDom();
  const budgetRenderer = createInputRenderer(budgetRoot, budgetTask);
  budgetRenderer.setValue({
    verdict: budgetTask.correctAnswer.verdict,
    difference: budgetTask.correctAnswer.difference,
    steps: budgetTask.intermediateResults,
  });
  const val = budgetRenderer.getValue();
  assert.equal(val.verdict, budgetTask.correctAnswer.verdict);
  assert.equal(val.difference, budgetTask.correctAnswer.difference);
  assert.deepEqual(val.steps, budgetTask.intermediateResults);
});

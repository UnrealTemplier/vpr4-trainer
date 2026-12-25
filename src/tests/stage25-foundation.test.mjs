import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  getAllTaskIds,
  getDefaultExamHash,
  getSubject,
  getSubjectDativeLabel,
  getSubjectIds,
  getSubjectLabel,
  getSubjects,
  hasSubject,
  isHardTaskId,
  isValidTaskId,
  parseTaskId,
  registerSubject,
  subjectFromTaskId,
  unregisterSubject,
} from '../js/engine/subject-registry.js';
import { resolveGenerator } from '../js/engine/task-runner.js';
import { preloadRussianBanks } from '../js/engine/russian-bank.js';
import { getRegisteredGenerators } from '../js/generators/math/index.js';
import { getRegisteredRussianGenerators } from '../js/generators/russian/index.js';
import { getTaskMeta, makeTaskLink, subjectLabel } from '../js/ui/views/shared.js';
import { renderHome } from '../js/ui/views/home.js';
import { createDefaultState } from '../js/state/storage.js';

function createFakeElement(tag) {
  const element = {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    innerHTML: '',
    href: '',
    type: '',
    style: {},
    dataset: {},
    attributes: new Map(),
    children: [],
    ownerDocument: null,
    append(...nodes) {
      for (const node of nodes) {
        if (node) this.children.push(node);
      }
    },
    appendChild(node) {
      this.children.push(node);
      return node;
    },
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    },
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    },
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    },
    addEventListener() {},
    removeEventListener() {},
    contains(target) {
      if (target === this) return true;
      return this.children.some((child) => typeof child?.contains === 'function' && child.contains(target));
    },
    closest() {
      return null;
    },
  };
  return element;
}

function createFakeDocument() {
  const doc = {
    createElement(tag) {
      const el = createFakeElement(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  return doc;
}

function collectText(node) {
  if (!node) return '';
  let out = node.textContent ?? '';
  for (const child of node.children ?? []) {
    out += ` ${collectText(child)}`;
  }
  return out;
}

function collectByDataset(node, key, results = []) {
  if (!node) return results;
  if (node.dataset && key in node.dataset) results.push(node);
  for (const child of node.children ?? []) {
    collectByDataset(child, key, results);
  }
  return results;
}

test('SubjectRegistry содержит math и russian и корректно разбирает идентификаторы', () => {
  assert.deepEqual(getSubjectIds(), ['math', 'russian']);
  assert.equal(getSubjects().length, 2);
  assert.equal(hasSubject('math'), true);
  assert.equal(hasSubject('russian'), true);
  assert.equal(hasSubject('unknown'), false);
  assert.equal(getAllTaskIds().length, 26);

  assert.equal(subjectFromTaskId('math_01'), 'math');
  assert.equal(subjectFromTaskId('rus_15'), 'russian');
  assert.equal(subjectFromTaskId('bio_01'), null);

  assert.deepEqual(parseTaskId('math_05'), { subject: 'math', number: 5 });
  assert.deepEqual(parseTaskId('rus_12'), { subject: 'russian', number: 12 });
  assert.equal(parseTaskId('invalid'), null);

  assert.equal(isValidTaskId('math_11'), true);
  assert.equal(isValidTaskId('rus_01'), true);
  assert.equal(isValidTaskId('rus_99'), false);

  assert.equal(isHardTaskId('math_08'), true);
  assert.equal(isHardTaskId('math_01'), false);
  assert.equal(isHardTaskId('rus_11'), true);
  assert.equal(isHardTaskId('rus_01'), false);

  assert.equal(getSubjectLabel('math'), 'Математика');
  assert.equal(getSubjectDativeLabel('russian'), 'русскому языку');
  assert.equal(subjectLabel('russian'), 'Русский язык');

  assert.equal(getDefaultExamHash('math'), '#/exam');
  assert.equal(getDefaultExamHash('russian'), '#/exam/russian/part1');
  assert.equal(getDefaultExamHash('russian', 'part2'), '#/exam/russian/part2');
});

test('SubjectRegistry поддерживает динамическую регистрацию 3-го предмета без хардкода', () => {
  const fakeGenerator = {
    meta: {
      id: 'world_01',
      subject: 'world',
      taskNumber: 1,
      title: 'Природа вокруг нас',
      vprYear: 2027,
      maxPoints: 1,
      checkType: 'auto',
      widgetType: 'choice_or_text',
      codifierTopic: '1.1 Природа',
      supportsDifficulty: false,
    },
    generate(seed) {
      return {
        id: 'world_01',
        subject: 'world',
        vprYear: 2027,
        taskNumber: 1,
        maxPoints: 1,
        codifierTopic: '1.1 Природа',
        seed,
        promptHtml: '<p>Тест</p>',
        hints: [],
        solutionSteps: [],
        correctAnswer: 'А',
      };
    },
    evaluate() {
      return { points: 1, isFullCorrect: true, feedback: 'OK' };
    },
  };

  registerSubject({
    id: 'world',
    prefix: 'world_',
    label: 'Окружающий мир',
    dativeLabel: 'окружающему миру',
    taskIds: ['world_01'],
    maxTaskNumber: 1,
    getGenerator: (id) => (id === 1 || id === '1' || id === 'world_01' ? fakeGenerator : null),
    getRegisteredGenerators: () => [fakeGenerator],
  });

  try {
    assert.equal(hasSubject('world'), true);
    assert.equal(getAllTaskIds().includes('world_01'), true);
    assert.equal(isValidTaskId('world_01'), true);
    assert.equal(subjectFromTaskId('world_01'), 'world');
    assert.equal(getDefaultExamHash('world'), '#/exam/world');
    assert.equal(resolveGenerator('world:1'), fakeGenerator);
    assert.equal(resolveGenerator('world_01'), fakeGenerator);
    assert.equal(getTaskMeta('world_01')?.title, 'Природа вокруг нас');
    assert.equal(makeTaskLink(1, {}, 'world'), '#/train/world/1');

    const doc = createFakeDocument();
    const container = doc.createElement('div');
    const state = createDefaultState();
    renderHome(container, { state, subject: 'world' });
    const subjectButtons = collectByDataset(container, 'subject');
    assert.deepEqual(
      subjectButtons.map((button) => button.dataset.subject),
      ['math', 'russian', 'world'],
    );
    const fullText = collectText(container);
    assert.equal(fullText.includes('3-й предмет — скоро'), false);
    assert.equal(fullText.includes('Окружающий мир'), true);
  } finally {
    unregisterSubject('world');
  }
  assert.equal(hasSubject('world'), false);
});

test('renderHome показывает все зарегистрированные предметы сразу без заглушки', () => {
  const doc = createFakeDocument();
  const container = doc.createElement('div');
  const state = createDefaultState();
  renderHome(container, { state });
  const subjectButtons = collectByDataset(container, 'subject');
  assert.deepEqual(
    subjectButtons.map((button) => button.dataset.subject),
    ['math', 'russian'],
  );
  assert.equal(collectText(container).includes('3-й предмет — скоро'), false);
});

test('Все 26 генераторов и оба JSON-конфига имеют единую схему паспортизации', async () => {
  await preloadRussianBanks();
  const mathConfig = JSON.parse(await readFile(new URL('../config/math-vpr2027.json', import.meta.url), 'utf8'));
  const russianConfig = JSON.parse(await readFile(new URL('../config/russian-vpr2027.json', import.meta.url), 'utf8'));

  assert.equal(mathConfig.vprYear, 2027);
  assert.equal(mathConfig.subject, 'math');
  assert.equal(russianConfig.vprYear, 2027);
  assert.equal(russianConfig.subject, 'russian');

  for (const topic of mathConfig.topics) {
    assert.equal(topic.checkType, 'auto');
    assert.ok(topic.widgetType);
    assert.ok(topic.codifierTopic);
  }
  for (const topic of russianConfig.topics) {
    assert.ok(topic.checkType);
    assert.ok(topic.widgetType);
    assert.ok(topic.codifierTopic);
  }

  const mathGenerators = getRegisteredGenerators();
  assert.equal(mathGenerators.length, 11);
  for (const generator of mathGenerators) {
    const { meta } = generator;
    assert.equal(meta.subject, 'math');
    assert.equal(meta.vprYear, 2027);
    assert.equal(meta.supportsDifficulty, true);
    assert.ok(typeof meta.codifierTopic === 'string' && meta.codifierTopic.length > 0);
    const task = generator.generate(42, 2);
    assert.equal(task.subject, 'math');
    assert.equal(task.vprYear, 2027);
    assert.equal(task.taskNumber, meta.taskNumber);
    assert.equal(task.maxPoints, meta.maxPoints);
    assert.equal(task.codifierTopic, meta.codifierTopic);
  }

  const russianGenerators = getRegisteredRussianGenerators();
  assert.equal(russianGenerators.length, 15);
  for (const generator of russianGenerators) {
    const { meta } = generator;
    assert.equal(meta.subject, 'russian');
    assert.equal(meta.vprYear, 2027);
    assert.equal(meta.supportsDifficulty, false);
    assert.ok(typeof meta.codifierTopic === 'string' && meta.codifierTopic.length > 0);
    const task = generator.generate(42, 2, { mode: 'training' });
    assert.equal(task.subject, 'russian');
    assert.equal(task.vprYear, 2027);
    assert.equal(task.taskNumber, meta.taskNumber);
    assert.equal(task.maxPoints, meta.maxPoints);
    assert.equal(task.codifierTopic, meta.codifierTopic);
  }

  assert.equal(getSubject('math').configPath, 'config/math-vpr2027.json');
  assert.equal(getSubject('russian').configPath, 'config/russian-vpr2027.json');
});

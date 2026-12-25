import assert from 'node:assert/strict';
import test from 'node:test';

import { DictationPlayer } from '../js/ui/widgets/dictation-player.js';
import { DictationChecker } from '../js/ui/widgets/dictation-checker.js';
import {
  buildDictationTokenLookup,
  formatDictationErrorItem,
  renderRussianExamReport,
} from '../js/ui/views/russian-exam-report.js';
import { getPart1Variants, preloadRussianBanks } from '../js/engine/russian-bank.js';
import { createDefaultState } from '../js/state/storage.js';
import { renderTrainer } from '../js/ui/views/trainer.js';
import { renderRussianExam } from '../js/ui/views/russian-exam.js';
import { buildRussianExamPart } from '../js/engine/exam-builder.js';
import { createExamSession } from '../js/engine/exam-session.js';
import { getRussianConfig } from '../js/engine/russian-bank.js';

await preloadRussianBanks();
const russianConfig = getRussianConfig();
const sampleVariant = getPart1Variants({ verifiedOnly: true })[0];

const SAMPLE_DICTATION = {
  sentences: [
    {
      index: 1,
      text: 'Утром берёза стояла в инее.',
      chunks: ['Утром берёза', 'стояла в инее.'],
      orthograms: [{ word: 'берёза', rule: 'словарное слово' }],
      punctograms: [],
    },
    {
      index: 2,
      text: 'Снег блестел, а ветер стих.',
      chunks: ['Снег блестел,', 'а ветер стих.'],
      orthograms: [],
      punctograms: [{ fragment: ', а', rule: 'запятая перед а' }],
    },
  ],
};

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
    if (s.startsWith('.')) return node.className.split(/\s+/).includes(s.slice(1));
    const attrMatch = s.match(/^([a-z0-9-]+)?\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, attr, value] = attrMatch;
      if (tag && node.tagName !== tag.toUpperCase()) return false;
      let actual = node.attributes?.[attr];
      if (actual === undefined && attr.startsWith('data-')) {
        const camel = attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        actual = node.dataset?.[camel];
      }
      if (value === undefined) return actual !== undefined;
      return String(actual) === value;
    }
    return node.tagName === s.toUpperCase();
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
      _text: '',
      value: '',
      type: '',
      checked: false,
      disabled: false,
      hidden: false,
      id: '',
      _className: '',
      ownerDocument: doc,
      get className() { return this._className; },
      set className(val) { this._className = String(val ?? ''); },
      get textContent() {
        if (this.children.length === 0) return this._text;
        return this._text + this.children.map((c) => c.textContent ?? '').join('');
      },
      set textContent(val) {
        this._text = String(val ?? '');
        this.children = [];
      },
      get innerHTML() { return this._html ?? ''; },
      set innerHTML(val) { this._html = String(val ?? ''); },
      appendChild(item) {
        this.append(item);
        return item;
      },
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
      replaceChildren(...items) {
        this._text = '';
        this.children = [];
        this.append(...items);
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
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
        while (cur && cur.nodeType === 1) {
          if (matches(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      setAttribute(name, value) {
        const str = String(value);
        this.attributes[name] = str;
        if (name === 'id') this.id = str;
        if (name.startsWith('data-')) {
          const camel = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = str;
        }
      },
      getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; },
      removeAttribute(name) { delete this.attributes[name]; },
      focus() { doc.activeElement = this; },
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
        event.preventDefault ??= () => { event.defaultPrevented = true; };
        let cur = this;
        while (cur) {
          const handlers = getMap(cur).get(event.type);
          if (handlers) {
            for (const fn of [...handlers]) fn(event);
          }
          cur = cur.parentNode;
        }
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (n) => {
          for (const child of n.children ?? []) {
            if (child.nodeType !== 1) continue;
            if (matches(child, selector)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      },
      querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null;
      },
      click() {
        this.dispatchEvent({ type: 'click', target: this });
      },
    };
    node.classList = createClassList(node);
    return node;
  }
  doc = {
    nodeType: 9,
    activeElement: null,
    defaultView: null,
    createElement: (tag) => createNode(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text), parentNode: null }),
    addEventListener(type, fn) {
      const map = getMap(this);
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      getMap(this).get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      event.preventDefault ??= () => { event.defaultPrevented = true; };
      const handlers = getMap(this).get(event.type);
      if (handlers) {
        for (const fn of [...handlers]) fn(event);
      }
    },
  };
  const body = createNode('body');
  doc.body = body;
  const container = createNode('div');
  body.append(container);
  return { document: doc, container };
}

class FakeUtterance {
  constructor(text) {
    this.text = text;
    this.lang = '';
    this.rate = 1;
    this.voice = null;
  }
}

test('плеер диктанта: без русского голоса скрывает обёртку label, показывает предупреждение и не запускает англоязычный speak()', () => {
  const { container } = makeMockDom();
  let spokeCount = 0;
  const synthesis = {
    getVoices: () => [{ name: 'English US', voiceURI: 'en', lang: 'en-US' }],
    speak: () => { spokeCount += 1; },
    cancel: () => {},
    pause: () => {},
    resume: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const player = new DictationPlayer(container, {
    dictation: SAMPLE_DICTATION,
    audioFile: null,
    speechSynthesis: synthesis,
    SpeechSynthesisUtterance: FakeUtterance,
  });

  assert.equal(player.hasRussianVoice(), false);
  assert.equal(player.voiceField.hidden, true);
  assert.equal(player.voiceWarning.hidden, false);
  assert.equal(player.parentButton.classList.contains('dictation-player__parent-button--highlight'), true);

  player.playButton.click();
  assert.equal(spokeCount, 0);
  assert.equal(player.isPlaying, false);
  assert.match(player.status.textContent, /Режим диктовки родителем/);

  player.destroy();
});

test('плеер диктанта: одна кнопка воспроизведения и подсказка у заблокированной кнопки завершения на фазе 1', () => {
  const { container } = makeMockDom();
  let lastUtterance = null;
  const synthesis = {
    getVoices: () => [{ name: 'Ирина', voiceURI: 'ru', lang: 'ru-RU' }],
    speak: (u) => { lastUtterance = u; },
    cancel: () => {},
    pause: () => {},
    resume: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const player = new DictationPlayer(container, {
    dictation: SAMPLE_DICTATION,
    audioFile: null,
    speechSynthesis: synthesis,
    SpeechSynthesisUtterance: FakeUtterance,
  });

  assert.equal(container.querySelector('[data-action="toggle"]'), null);
  assert.equal(player.playButton.textContent, 'Слушать');
  assert.equal(player.finishButton.disabled, true);
  assert.equal(player.finishHint.hidden, false);
  assert.equal(player.finishButton.getAttribute('aria-describedby'), player.finishHint.id);

  player.playButton.click();
  assert.ok(lastUtterance);
  assert.equal(player.playButton.textContent, 'Пауза');

  player.playButton.click();
  assert.equal(player.playButton.textContent, 'Продолжить');

  player.setPhase('dictation');
  assert.equal(player.finishButton.disabled, false);
  assert.equal(player.finishHint.hidden, true);
  assert.equal(player.finishButton.getAttribute('aria-describedby'), null);

  player.destroy();
});

test('плеер диктанта: подсветка активного чанка и финальная пауза в режиме диктовки родителем', () => {
  const { container } = makeMockDom();
  const scheduled = [];
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, delay) => {
    const entry = { fn, delay, cleared: false };
    scheduled.push(entry);
    return entry;
  };
  globalThis.clearTimeout = (id) => {
    if (id) id.cleared = true;
  };
  try {
    const player = new DictationPlayer(container, {
      dictation: SAMPLE_DICTATION,
      settings: { ttsPauseSec: 4 },
    });
    player.setParentMode(true);
    player.setPhase('dictation');
    player.startParentSequence();

    let chunks = container.querySelectorAll('.dictation-player__parent-chunk');
    assert.equal(chunks.length, 4);
    assert.equal(chunks[0].dataset.chunkIndex, '0');
    assert.equal(chunks[0].classList.contains('dictation-player__chunk--active'), true);
    assert.equal(chunks[1].classList.contains('dictation-player__chunk--active'), false);

    // Продвигаем до последнего чанка (индекс 3).
    while (player.currentUnitIndex < player.units.length - 1) {
      const next = scheduled.filter((t) => !t.cleared).pop();
      assert.ok(next);
      assert.equal(next.delay, 4000);
      next.cleared = true;
      next.fn();
    }
    assert.equal(player.currentUnitIndex, 3);
    assert.equal(player.pendingNext, true);
    assert.equal(player.isPlaying, true);
    chunks = container.querySelectorAll('.dictation-player__parent-chunk');
    assert.equal(chunks[3].classList.contains('dictation-player__chunk--active'), true);
    assert.match(player.status.textContent, /Финальная пауза/);

    // После финальной паузы последовательность завершается.
    const finalTimer = scheduled.filter((t) => !t.cleared).pop();
    assert.ok(finalTimer);
    assert.equal(finalTimer.delay, 4000);
    finalTimer.cleared = true;
    finalTimer.fn();
    assert.equal(player.pendingNext, false);
    assert.equal(player.isPlaying, false);
    assert.match(player.status.textContent, /прочитал все фразы/);

    player.destroy();
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test('onSettingsChange сохраняется в state.settings из DictationPlayer, trainer и russian-exam', () => {
  // 1. Прямой тест DictationPlayer.
  {
    const { container } = makeMockDom();
    const seen = [];
    const player = new DictationPlayer(container, {
      dictation: SAMPLE_DICTATION,
      onSettingsChange: (s) => seen.push(s),
    });
    player.rateInput.value = '0.75';
    player.rateInput.dispatchEvent({ type: 'input', target: player.rateInput });
    assert.equal(seen.at(-1)?.ttsRate, 0.75);
    player.destroy();
  }
  // 2. Тренажёр rus_01.
  {
    const { container } = makeMockDom();
    const state = createDefaultState();
    let saves = 0;
    const context = {
      state,
      subject: 'russian',
      taskNumber: 1,
      params: { seed: 10 },
      save: () => { saves += 1; return true; },
    };
    const cleanup = renderTrainer(container, context);
    const rateInput = container.querySelector('[data-setting="ttsRate"]');
    assert.ok(rateInput);
    rateInput.value = '0.7';
    rateInput.dispatchEvent({ type: 'input', target: rateInput });
    assert.equal(state.settings.ttsRate, 0.7);
    assert.ok(saves >= 1);
    cleanup?.();
  }
  // 3. Боевой экзамен rus_01.
  {
    const { container } = makeMockDom();
    const state = createDefaultState();
    const exam = buildRussianExamPart(russianConfig, 'part1', 123);
    state.activeExam = createExamSession(exam, new Date().toISOString(), { id: 'rus-exam-settings-1' });
    let saves = 0;
    const context = {
      state,
      part: 'part1',
      save: () => { saves += 1; return true; },
    };
    const cleanup = renderRussianExam(container, context, { part: 'part1' });
    const pauseInput = container.querySelector('[data-setting="ttsPauseSec"]');
    assert.ok(pauseInput);
    pauseInput.value = '8';
    pauseInput.dispatchEvent({ type: 'input', target: pauseInput });
    assert.equal(state.settings.ttsPauseSec, 8);
    assert.ok(saves >= 1);
    cleanup?.();
  }
});

test('проверщик диктанта: inline-меню внутри предложения, фокус, Escape, клик вне меню и сохранение tokenText/sentenceIndex', () => {
  const { document, container } = makeMockDom();
  const checker = new DictationChecker(container, { dictation: SAMPLE_DICTATION });

  const tokenBtn = container.querySelector('[data-token-index="1"]');
  assert.ok(tokenBtn);
  assert.equal(tokenBtn.textContent, 'берёза');

  tokenBtn.click();
  const sentence1 = container.querySelector('[data-sentence-index="1"]');
  const menu = sentence1.querySelector('.dictation-checker__menu');
  assert.ok(menu, 'Меню должно рендериться внутри предложения выбранного токена');
  assert.equal(document.activeElement?.dataset?.mark, 'spelling');

  // Escape закрывает меню и возвращает фокус на токен.
  document.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(container.querySelector('.dictation-checker__menu'), null);
  assert.equal(document.activeElement?.dataset?.tokenIndex, '1');

  // Клик вне меню закрывает меню и возвращает фокус.
  container.querySelector('[data-token-index="1"]').click();
  // Сбрасываем флаг justOpenedMenu имитацией всплытия первого клика.
  document.dispatchEvent({ type: 'click', target: tokenBtn });
  assert.ok(container.querySelector('.dictation-checker__menu'));
  document.dispatchEvent({ type: 'click', target: container });
  assert.equal(container.querySelector('.dictation-checker__menu'), null);
  assert.equal(document.activeElement?.dataset?.tokenIndex, '1');

  // Отметка ошибки сохраняет tokenText и sentenceIndex.
  container.querySelector('[data-token-index="1"]').click();
  container.querySelector('[data-mark="spelling"]').click();
  const errors = checker.getErrors();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].tokenIndex, 1);
  assert.equal(errors[0].tokenText, 'берёза');
  assert.equal(errors[0].sentenceIndex, 1);

  checker.destroy();
});

test('отчёт по русскому ВПР: слова вместо позиций (включая старые записи без tokenText) и hasNumberedSteps()', () => {
  // 1. Новая запись с tokenText и sentenceIndex.
  const formattedNew = formatDictationErrorItem({
    tokenIndex: 1,
    tokenText: 'берёза',
    sentenceIndex: 1,
    type: 'spelling',
    note: 'словарное слово',
  });
  assert.equal(formattedNew, '«берёза» (предл. 1) — орфографическая — словарное слово');

  // 2. Старая запись без tokenText — реконструкция по variants-part1.json.
  const lookup = buildDictationTokenLookup(null, { variantId: sampleVariant.id });
  const firstToken = lookup.get(0);
  assert.ok(firstToken?.text);
  const formattedLegacy = formatDictationErrorItem({
    tokenIndex: 0,
    type: 'spelling',
  }, lookup);
  assert.match(formattedLegacy, new RegExp(`«${firstToken.text}» \\(предл\\. ${firstToken.sentenceIndex}\\)`));

  // 3. Проверка DOM отчёта: отображение слов и класс exam-report__solution--plain.
  const { container } = makeMockDom();
  const state = createDefaultState();
  state.examHistory.push({
    id: 'rus-rep-1',
    subject: 'russian',
    part: 'part1',
    variantId: sampleVariant.id,
    status: 'graded',
    date: new Date().toISOString(),
    durationSec: 600,
    primaryScore: 10,
    maxScore: 12,
    grade: 5,
    tasks: [{
      taskId: 'rus_01',
      number: 1,
      title: 'Диктант',
      maxPoints: 7,
      seed: 1,
      variantId: sampleVariant.id,
    }],
    answers: { rus_01: { mode: 'notebook', completed: true } },
    perTask: { rus_01: 5 },
    reviews: {
      rus_01: {
        points: 5,
        k1: 3,
        k2: 2,
        errors: [{ tokenIndex: 0, type: 'spelling', note: 'ошибка' }],
      },
    },
  });
  renderRussianExamReport(container, { state }, { examId: 'rus-rep-1' });
  const allListItems = container.querySelectorAll('.exam-report__steps li').map((li) => li.textContent);
  assert.ok(allListItems.some((txt) => txt.includes(`«${firstToken.text}»`)));
  assert.ok(allListItems.every((txt) => !txt.startsWith('Позиция ')));
  const solutionLists = container.querySelectorAll('.exam-report__solution');
  assert.ok(solutionLists.length >= 1);
  // Проверяем, что для пронумерованных шагов (если есть в эталоне) ставится класс --plain.
  for (const list of solutionLists) {
    const items = list.querySelectorAll('li').map((li) => li.textContent);
    const hasNumbers = items.length > 0 && items.every((line) => /^\d+[.)]\s+/.test(line.trim()));
    if (hasNumbers) assert.equal(list.classList.contains('exam-report__solution--plain'), true);
  }
});

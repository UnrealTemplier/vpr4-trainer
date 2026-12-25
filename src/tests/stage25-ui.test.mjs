import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { openSubmitConfirmation } from '../js/ui/views/exam-shared.js';
import { printWithExpandedDetails } from '../js/ui/views/shared.js';
import { createScratchpad } from '../js/ui/widgets/scratchpad.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

function createClassList() {
  const set = new Set();
  return {
    add(...names) { names.forEach((n) => n && set.add(n)); },
    remove(...names) { names.forEach((n) => set.delete(n)); },
    contains(name) { return set.has(name); },
    toggle(name, force) {
      const next = force === undefined ? !set.has(name) : Boolean(force);
      if (next) set.add(name);
      else set.delete(name);
      return next;
    },
    toString() { return [...set].join(' '); },
  };
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.dataset = {};
    this.listeners = new Map();
    this.classList = createClassList();
    this.textContent = '';
    this.value = '';
    this.open = false;
    this.tabIndex = 0;
  }

  get className() { return this.classList.toString(); }
  set className(value) {
    this.classList = createClassList();
    String(value ?? '').split(/\s+/).filter(Boolean).forEach((name) => this.classList.add(name));
  }

  append(...nodes) {
    for (const node of nodes) {
      if (!node) continue;
      if (node.parentElement) node.remove();
      node.parentElement = this;
      this.children.push(node);
    }
  }

  appendChild(node) {
    this.append(node);
    return node;
  }

  replaceChildren(...nodes) {
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(event) {
    const evt = {
      ...event,
      target: event.target ?? this,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
    };
    const handlers = [...(this.listeners.get(evt.type) ?? [])];
    for (const fn of handlers) fn(evt);
    return !evt.defaultPrevented;
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  contains(target) {
    let cur = target;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  matchesSelector(selector) {
    if (selector === 'button') return this.tagName === 'BUTTON';
    if (selector === 'details') return this.tagName === 'DETAILS';
    return false;
  }

  querySelectorAll(selector) {
    const results = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matchesSelector(selector)) results.push(child);
        walk(child);
      }
    };
    walk(this);
    return results;
  }
}

class FakeDocument {
  constructor() {
    this.activeElement = null;
    this.listeners = new Map();
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }

  listenerCount(type) {
    return this.listeners.get(type)?.size ?? 0;
  }

  dispatchEvent(event) {
    const evt = {
      ...event,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
    };
    const handlers = [...(this.listeners.get(evt.type) ?? [])];
    for (const fn of handlers) fn(evt);
    return evt;
  }
}

function readBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  return match ? match[1] : '';
}

test('CSS: адаптивные брейкпоинты, соответствие Style Guide и @media print', async () => {
  const [appCss, layoutCss, widgetsCss] = await Promise.all([
    fs.readFile(path.join(ROOT, 'src/css/app.css'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/css/layout.css'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/css/widgets.css'), 'utf8'),
  ]);

  assert.match(readBlock(appCss, '.app-header__bar-inner'), /flex-wrap:\s*wrap/);
  assert.match(appCss, /@media\s*\(max-width:\s*1360px\)/);
  assert.match(appCss, /@media\s*\(max-width:\s*1200px\)/);
  assert.match(appCss, /@media\s*\(max-width:\s*1024px\)/);
  assert.match(appCss, /@media\s*\(max-width:\s*960px\)/);
  assert.match(appCss, /@media\s*\(max-width:\s*768px\)/);

  assert.match(layoutCss, /\.skip-link\s*\{/);
  assert.match(layoutCss, /\.main-content--parent\s*\{/);
  assert.match(layoutCss, /@media\s*\(max-width:\s*960px\)[\s\S]*?\.skill-tree/);
  assert.match(layoutCss, /@media\s*\(max-width:\s*768px\)/);

  assert.match(readBlock(widgetsCss, '.dictation-player__settings'), /repeat\(auto-fit,\s*minmax\(200px,\s*1fr\)\)/);
  assert.match(widgetsCss, /@media\s*\(max-width:\s*1100px\)[\s\S]*?\.stress-picker__grid/);
  assert.match(widgetsCss, /@media\s*\(max-width:\s*600px\)[\s\S]*?\.stress-picker__grid/);

  const disabledNav = readBlock(appCss, '.exam-nav__button:disabled');
  assert.doesNotMatch(disabledNav, /opacity\s*:/);
  assert.match(disabledNav, /--color-surface-muted/);

  const warningStatus = readBlock(appCss, '.exam-save-status--warning');
  assert.match(warningStatus, /--color-warning/);
  assert.match(warningStatus, /--color-warning-border/);
  assert.match(warningStatus, /--color-warning-soft/);

  assert.match(readBlock(appCss, '.analytics-chart__line'), /--color-primary/);
  assert.match(readBlock(appCss, '.analytics-chart__marker'), /--color-primary/);

  assert.match(appCss, /@media\s+print/);
  assert.match(appCss, /\.app-header[\s\S]*?display:\s*none\s*!important/);
  assert.match(appCss, /break-inside:\s*avoid/);
});

test('HTML и отчёты: skip-link и кнопки «Печать / PDF»', async () => {
  const [indexHtml, appJs, examReportJs, russianReportJs, analyticsJs] = await Promise.all([
    fs.readFile(path.join(ROOT, 'src/index.html'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/js/app.js'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/js/ui/views/exam-report.js'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/js/ui/views/russian-exam-report.js'), 'utf8'),
    fs.readFile(path.join(ROOT, 'src/js/ui/views/parent/analytics.js'), 'utf8'),
  ]);

  assert.match(indexHtml, /<a\s+class="skip-link"\s+href="#app">Перейти к содержимому<\/a>/);
  assert.match(appJs, /skipLink\.addEventListener\('click'/);
  assert.match(examReportJs, /dataset\.action\s*=\s*'print-report'/);
  assert.match(russianReportJs, /dataset\.action\s*=\s*'print-report'/);
  assert.match(analyticsJs, /'analytics-print'/);
  assert.match(analyticsJs, /printWithExpandedDetails/);
});

test('Scratchpad: закрытие по Escape с возвратом фокуса и отписка в destroy()', () => {
  const doc = new FakeDocument();
  const container = doc.createElement('div');
  const pad = createScratchpad(container, { taskId: 'math_01', seed: 1 });

  assert.equal(doc.listenerCount('keydown'), 1);
  pad.open();
  assert.equal(pad.isOpen, true);
  assert.equal(doc.activeElement, pad.area);

  const esc = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(pad.isOpen, false);
  assert.equal(doc.activeElement, pad.toggle);

  pad.destroy();
  assert.equal(doc.listenerCount('keydown'), 0);
});

test('openSubmitConfirmation: role=alertdialog, aria-labelledby, focus trap и Escape', () => {
  const doc = new FakeDocument();
  const root = doc.createElement('div');
  const trigger = doc.createElement('button');
  trigger.focus();

  let cancelled = false;
  const dialog = openSubmitConfirmation(root, {
    title: 'Сдать работу?',
    text: 'Проверь ответы.',
    onCancel: () => { cancelled = true; },
  });

  assert.equal(dialog.element.getAttribute('role'), 'alertdialog');
  assert.equal(dialog.element.getAttribute('aria-modal'), 'true');
  const titleId = dialog.element.getAttribute('aria-labelledby');
  assert.ok(titleId);
  assert.equal(dialog.element.children[0].id, titleId);

  const [confirmBtn, cancelBtn] = dialog.element.querySelectorAll('button');
  assert.equal(doc.activeElement, confirmBtn);

  // Tab переходит с confirmBtn на следующий или зацикливается на cancelBtn -> confirmBtn
  cancelBtn.focus();
  const tabEvent = doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: false });
  assert.equal(tabEvent.defaultPrevented, true);
  assert.equal(doc.activeElement, confirmBtn);

  // Shift+Tab с первой кнопки уходит на последнюю
  const shiftTab = doc.dispatchEvent({ type: 'keydown', key: 'Tab', shiftKey: true });
  assert.equal(shiftTab.defaultPrevented, true);
  assert.equal(doc.activeElement, cancelBtn);

  // Escape закрывает диалог и возвращает фокус на кнопку-триггер
  const esc = doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  assert.equal(esc.defaultPrevented, true);
  assert.equal(cancelled, true);
  assert.equal(doc.activeElement, trigger);
  assert.equal(doc.listenerCount('keydown'), 0);
});

test('printWithExpandedDetails: раскрывает закрытые <details> и восстанавливает после afterprint', () => {
  const doc = new FakeDocument();
  const root = doc.createElement('div');
  const closed = doc.createElement('details');
  closed.open = false;
  const alreadyOpen = doc.createElement('details');
  alreadyOpen.open = true;
  root.append(closed, alreadyOpen);

  const listeners = new Map();
  let printed = false;
  const fakeWin = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) listeners.delete(type);
    },
    print() {
      printed = true;
      assert.equal(closed.open, true);
      assert.equal(alreadyOpen.open, true);
    },
  };

  printWithExpandedDetails(root, { win: fakeWin });
  assert.equal(printed, true);
  assert.equal(closed.open, true);

  listeners.get('afterprint')?.();
  assert.equal(closed.open, false);
  assert.equal(alreadyOpen.open, true);
  assert.equal(listeners.size, 0);
});

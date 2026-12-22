import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LOCAL_SERVER_HEADER,
  LOCAL_SERVER_VALUE,
  SERVER_WARNING_TEXT,
  createServerStatusBanner,
  isLoopbackHostname,
  isLocalServerResponse,
  startServerStatusMonitor,
} from '../js/ui/server-status.js';

function createFakeDocument() {
  return {
    createElement(tagName) {
      return {
        tagName,
        className: '',
        hidden: false,
        textContent: '',
        attributes: {},
        children: [],
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        append(child) {
          this.children.push(child);
        },
      };
    },
  };
}

function createContainer() {
  return {
    children: [],
    prepend(element) {
      this.children.unshift(element);
    },
  };
}

function createResponse(isLocal = true, ok = true) {
  return {
    ok,
    headers: {
      get(name) {
        if (name === LOCAL_SERVER_HEADER && isLocal) return LOCAL_SERVER_VALUE;
        return null;
      },
    },
  };
}

test('Определяются адреса локального сервера', () => {
  assert.equal(isLoopbackHostname('localhost'), true);
  assert.equal(isLoopbackHostname('127.0.0.1'), true);
  assert.equal(isLoopbackHostname('::1'), true);
  assert.equal(isLoopbackHostname('[::1]'), true);
  assert.equal(isLoopbackHostname('example.com'), false);
});

test('Распознаётся только ответ локального Go-сервера', () => {
  assert.equal(isLocalServerResponse(createResponse(true)), true);
  assert.equal(isLocalServerResponse(createResponse(false)), false);
});

test('Шапка изначально скрыта и содержит понятное предупреждение', () => {
  const banner = createServerStatusBanner(createFakeDocument());
  assert.equal(banner.hidden, true);
  assert.equal(banner.attributes.role, 'status');
  assert.equal(banner.children[0].textContent, SERVER_WARNING_TEXT);
});

test('Обычный статический сайт не показывает предупреждение', async () => {
  let timerCount = 0;
  const monitor = startServerStatusMonitor({
    document: createFakeDocument(),
    container: createContainer(),
    location: new URL('https://example.com/'),
    fetchImpl: async () => createResponse(false),
    setIntervalImpl: () => {
      timerCount += 1;
      return 1;
    },
    clearIntervalImpl: () => {
      timerCount -= 1;
    },
  });

  assert.ok(monitor);
  await monitor.ready;
  assert.equal(monitor.banner.hidden, true);
  assert.equal(timerCount, 0);
  monitor.stop();
});

test('Предупреждение появляется при остановке и исчезает после восстановления сервера', async () => {
  let available = true;
  let cleared = false;
  const monitor = startServerStatusMonitor({
    document: createFakeDocument(),
    container: createContainer(),
    location: new URL('http://127.0.0.1:8765/'),
    fetchImpl: async () => {
      if (!available) throw new Error('Сервер остановлен');
      return createResponse(true);
    },
    setIntervalImpl: () => 42,
    clearIntervalImpl: (timer) => {
      assert.equal(timer, 42);
      cleared = true;
    },
  });

  await monitor.ready;
  assert.equal(monitor.banner.hidden, true);

  available = false;
  await monitor.check();
  assert.equal(monitor.banner.hidden, false);

  available = true;
  await monitor.check();
  assert.equal(monitor.banner.hidden, true);

  monitor.stop();
  assert.equal(cleared, true);
});

test('Недоступный локальный сервер обнаруживается при первом запросе', async () => {
  let cleared = false;
  const monitor = startServerStatusMonitor({
    document: createFakeDocument(),
    container: createContainer(),
    location: new URL('http://localhost:8765/'),
    fetchImpl: async () => {
      throw new Error('Сервер не отвечает');
    },
    setIntervalImpl: () => 42,
    clearIntervalImpl: () => {
      cleared = true;
    },
  });

  await monitor.ready;
  assert.equal(monitor.banner.hidden, false);
  monitor.stop();
  assert.equal(cleared, true);
});

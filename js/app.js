import {
  downloadState,
  importStateFile,
  loadState,
  pickStateFile,
  readStateFromHandle,
  saveState,
  writeStateToHandle,
} from './state/storage.js';
import { getLevelProgress } from './state/gamification.js';
import { pluralize } from './generators/math/validators.js';
import { renderHome } from './ui/views/home.js';
import { renderTrainer } from './ui/views/trainer.js';
import { renderErrors } from './ui/views/errors.js';
import { renderAvatar } from './ui/views/avatar.js';
import { createElement } from './ui/views/shared.js';

let appStarted = false;

export function parseHash(hash = '') {
  const raw = String(hash ?? '').replace(/^#/, '');
  const [path = '', query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(query));
  const name = parts[0] || 'home';
  if (name === 'train') {
    return { name, taskNumber: Number(parts[1]), params };
  }
  if (name === 'report') {
    return { name, examId: parts[1] ?? '', params };
  }
  if (['home', 'errors', 'exam', 'avatar'].includes(name)) return { name, params };
  return { name: 'not-found', params };
}

function dayText(value) {
  return `${value} ${pluralize(value, ['день', 'дня', 'дней'])}`;
}

function starsText(value) {
  return `${value} ${pluralize(value, ['звёздочка', 'звёздочки', 'звёздочек'])}`;
}

function renderNotFound(root, route) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel');
  panel.append(
    createElement(document, 'h1', '', 'Страница не найдена'),
    createElement(document, 'p', '', `Маршрут «${route.name}» неизвестен.`),
  );
  const link = createElement(document, 'a', 'primary-button', 'На главную');
  link.href = '#/home';
  panel.append(link);
  root.append(panel);
}

function renderExamRoute(root) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel');
  panel.append(
    createElement(document, 'h1', '', 'Пробный ВПР'),
    createElement(document, 'p', '', 'Вариант состоит из 11 заданий и рассчитан на 45 минут. Боевой режим с таймером и сохранением ответов будет добавлен на следующем шаге.'),
  );
  const trainLink = createElement(document, 'a', 'primary-button', 'Потренировать задания');
  trainLink.href = '#/train/1';
  const homeLink = createElement(document, 'a', 'secondary-button', 'На главную');
  homeLink.href = '#/home';
  panel.append(trainLink, homeLink);
  root.append(panel);
}

function renderReportRoute(root, context, route) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const exam = context.state.examHistory?.find((item) => item.id === route.examId);
  const panel = createElement(document, 'section', 'panel');
  if (!exam) {
    panel.append(
      createElement(document, 'h1', '', 'Отчёт не найден'),
      createElement(document, 'p', '', 'В истории сохранений нет пробного ВПР с таким номером.'),
    );
  } else {
    panel.append(
      createElement(document, 'h1', '', `Отчёт пробного ВПР ${exam.id}`),
      createElement(document, 'p', '', `Оценка «${exam.grade}» · ${exam.primaryScore} из ${exam.maxScore} первичных баллов · ${exam.durationSec} секунд.`),
    );
    const table = document.createElement('table');
    table.className = 'report-table';
    const header = document.createElement('tr');
    for (const label of ['Задание', 'Баллы']) {
      const cell = document.createElement('th');
      cell.textContent = label;
      header.append(cell);
    }
    table.append(header);
    for (let number = 1; number <= 11; number += 1) {
      const row = document.createElement('tr');
      const numberCell = document.createElement('td');
      const link = createElement(document, 'a', '', `Задание №${number}`);
      link.href = `#/train/${number}`;
      numberCell.append(link);
      const scoreCell = document.createElement('td');
      scoreCell.textContent = String(exam.perTask?.[`math_${String(number).padStart(2, '0')}`] ?? 0);
      row.append(numberCell, scoreCell);
      table.append(row);
    }
    panel.append(table);
  }
  const homeLink = createElement(document, 'a', 'secondary-button', 'На главную');
  homeLink.href = '#/home';
  panel.append(homeLink);
  root.append(panel);
}

export function startApp() {
  if (typeof document === 'undefined' || appStarted) return null;
  appStarted = true;
  const root = document.getElementById('app');
  if (!root) throw new Error('В странице не найден элемент #app.');
  let state = loadState();
  let connectedHandle = null;
  let currentCleanup = null;

  root.innerHTML = `
    <div class="app-shell">
      <header class="app-header">
        <div class="app-header__brand">
          <h1 class="app-header__title">Тренажёр ВПР</h1>
          <p class="app-header__subtitle">4 класс · 2026/2027</p>
        </div>
        <nav class="app-header__nav" aria-label="Основная навигация">
          <a href="#/home">Главная</a>
          <a href="#/errors">Ошибки</a>
          <a href="#/exam">Пробный ВПР</a>
          <a href="#/avatar">Компаньон</a>
        </nav>
        <div class="app-header__stats" id="header-stats"></div>
        <div class="app-header__actions" id="header-actions"></div>
        <p class="app-header__status" id="storage-status" role="status"></p>
      </header>
      <main class="main-content" id="main-content" tabindex="-1"></main>
      <footer class="app-footer">Все данные хранятся только на этом устройстве.</footer>
    </div>
  `;
  const main = root.querySelector('#main-content');
  const headerStats = root.querySelector('#header-stats');
  const headerActions = root.querySelector('#header-actions');
  const storageStatus = root.querySelector('#storage-status');
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.hidden = true;
  root.append(fileInput);

  function showStatus(message, type = 'info') {
    storageStatus.textContent = message;
    storageStatus.dataset.type = type;
  }

  function renderHeader() {
    const progress = getLevelProgress(state.gamification?.xp ?? 0);
    const streak = state.gamification?.streak ?? {};
    headerStats.replaceChildren();
    const level = createElement(document, 'span', 'header-stat', `Уровень ${progress.level}`);
    const xp = createElement(document, 'span', 'header-stat', `${progress.xpIntoLevel} / ${progress.xpForNextLevel} XP`);
    const streakElement = createElement(document, 'span', 'header-stat', `Серия: ${dayText(streak.current ?? 0)}`);
    const stars = createElement(document, 'span', 'header-stat', starsText(state.gamification?.stars ?? 0));
    const xpBar = createElement(document, 'span', 'header-xp');
    xpBar.setAttribute('role', 'progressbar');
    xpBar.setAttribute('aria-valuemin', '0');
    xpBar.setAttribute('aria-valuemax', String(progress.xpForNextLevel));
    xpBar.setAttribute('aria-valuenow', String(progress.xpIntoLevel));
    const fill = createElement(document, 'span', 'header-xp__fill');
    fill.style.width = `${Math.round(progress.progress * 100)}%`;
    xpBar.append(fill);
    headerStats.append(level, xp, xpBar, streakElement, stars);
    root.querySelectorAll('.app-header__nav a').forEach((link) => {
      const isCurrent = link.getAttribute('href') === `#/${parseHash(window.location.hash).name}`;
      link.classList.toggle('app-header__nav-link--active', isCurrent);
    });
  }

  function persistState() {
    try {
      state = saveState(state);
      renderHeader();
      if (connectedHandle) {
        writeStateToHandle(connectedHandle, state).catch((error) => {
          showStatus(`Не удалось записать файл: ${error.message}`, 'error');
        });
      }
      return true;
    } catch (error) {
      showStatus(`Не удалось сохранить состояние: ${error.message}`, 'error');
      return false;
    }
  }

  const context = {
    get state() {
      return state;
    },
    save: persistState,
    refreshHeader: renderHeader,
    navigate(hash) {
      const nextHash = hash.startsWith('#') ? hash : `#${hash}`;
      if (window.location.hash === nextHash) renderRoute();
      else window.location.hash = nextHash;
    },
  };

  function renderRoute() {
    if (typeof currentCleanup === 'function') currentCleanup();
    currentCleanup = null;
    const route = parseHash(window.location.hash);
    main.replaceChildren();
    main.className = route.name === 'train' ? 'main-content main-content--trainer' : 'main-content';
    try {
      if (route.name === 'home') currentCleanup = renderHome(main, context);
      else if (route.name === 'train') {
        const trainerContext = Object.create(context);
        trainerContext.taskNumber = route.taskNumber;
        trainerContext.params = route.params;
        currentCleanup = renderTrainer(main, trainerContext);
      }
      else if (route.name === 'errors') currentCleanup = renderErrors(main, context);
      else if (route.name === 'avatar') currentCleanup = renderAvatar(main, context);
      else if (route.name === 'exam') renderExamRoute(main, context, route);
      else if (route.name === 'report') renderReportRoute(main, context, route);
      else renderNotFound(main, route);
    } catch (error) {
      main.replaceChildren();
      const panel = createElement(document, 'section', 'panel');
      panel.append(
        createElement(document, 'h1', '', 'Не удалось открыть экран'),
        createElement(document, 'p', '', error.message ?? 'Попробуй вернуться на главную страницу.'),
      );
      const link = createElement(document, 'a', 'primary-button', 'На главную');
      link.href = '#/home';
      panel.append(link);
      main.append(panel);
    }
    renderHeader();
    main.focus({ preventScroll: true });
  }

  const backupButton = document.createElement('button');
  backupButton.type = 'button';
  backupButton.className = 'secondary-button';
  backupButton.textContent = 'Скачать JSON';
  backupButton.addEventListener('click', () => {
    try {
      persistState();
      downloadState(state);
      showStatus('Резервная копия скачана.');
    } catch (error) {
      showStatus(`Не удалось скачать копию: ${error.message}`, 'error');
    }
  });
  const importButton = document.createElement('button');
  importButton.type = 'button';
  importButton.className = 'secondary-button';
  importButton.textContent = 'Загрузить JSON';
  importButton.addEventListener('click', () => fileInput.click());
  const connectButton = document.createElement('button');
  connectButton.type = 'button';
  connectButton.className = 'secondary-button';
  connectButton.textContent = 'Подключить файл';
  connectButton.addEventListener('click', async () => {
    try {
      const handle = await pickStateFile();
      const imported = await readStateFromHandle(handle);
      state = imported;
      connectedHandle = handle;
      persistState();
      showStatus('Файл подключён. Изменения будут сохраняться в нём.');
      renderRoute();
    } catch (error) {
      const message = error?.name === 'AbortError'
        ? 'Выбор файла отменён.'
        : `Не удалось подключить файл: ${error.message}. Можно загрузить JSON вручную.`;
      showStatus(message, 'error');
    }
  });
  headerActions.append(backupButton, importButton, connectButton);
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      state = await importStateFile(file);
      persistState();
      showStatus('Состояние загружено из JSON.');
      renderRoute();
    } catch (error) {
      showStatus(`Не удалось загрузить JSON: ${error.message}`, 'error');
    } finally {
      fileInput.value = '';
    }
  });

  window.addEventListener('hashchange', renderRoute);
  if (!window.location.hash) {
    try {
      window.history.replaceState(null, '', '#/home');
    } catch {
      window.location.hash = '#/home';
    }
  }
  renderRoute();
  return context;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startApp, { once: true });
  } else {
    startApp();
  }
}

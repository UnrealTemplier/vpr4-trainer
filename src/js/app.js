import {
  clearCorruptedBackup,
  downloadState,
  importStateFile,
  loadStateDetailed,
  saveState,
} from './state/storage.js';
import { getLevelProgress } from './state/gamification.js';
import { getRecommendationDetails } from './state/mastery.js';
import { countPendingReviews, lockParent } from './state/parent-store.js';
import {
  getDefaultExamHash,
  getSubject,
  getSubjects,
  hasSubject,
  parseTaskId,
} from './engine/subject-registry.js';
import { pluralize } from './generators/math/validators.js';
import { renderHome } from './ui/views/home.js';
import { renderTrainer } from './ui/views/trainer.js';
import { renderErrors } from './ui/views/errors.js';
import { renderAvatar } from './ui/views/avatar.js';
import { renderExam } from './ui/views/exam.js';
import { renderRussianExam, renderRussianExamChooser } from './ui/views/russian-exam.js';
import { renderSubjectExam } from './ui/views/subject-exam.js';
import { renderExamReport } from './ui/views/exam-report.js';
import { renderParent } from './ui/views/parent/parent-dashboard.js';
import { createElement } from './ui/views/shared.js';
import { startServerStatusMonitor } from './ui/server-status.js';

let appStarted = false;

const BRAND_MARK_SVG = `
  <svg class="app-header__logo" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
    <rect x="1" y="1" width="34" height="34" rx="10" fill="#356396" stroke="#29507a" stroke-width="2"/>
    <path d="M9.5 18.5 15 24l11.5-12" fill="none" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
`;

const SAVE_ICON_SVG = `
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5"/>
    <path d="M4 13.5V15a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1.5"/>
  </svg>
`;

const LOAD_ICON_SVG = `
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M10 12.5V3.5m0 0L6.5 7M10 3.5 13.5 7"/>
    <path d="M4 13.5V15a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1.5"/>
  </svg>
`;

const PARENT_LOCK_SVG = `
  <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="4" y="8.5" width="12" height="8.5" rx="2"/>
    <path d="M7 8.5V6a3 3 0 0 1 6 0v2.5M10 12v2"/>
  </svg>
`;

export function parseHash(hash = '') {
  const raw = String(hash ?? '').replace(/^#/, '');
  const [path = '', query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = Object.fromEntries(new URLSearchParams(query));
  const name = parts[0] || 'home';
  if (name === 'train') {
    if (parts.length === 3 && hasSubject(parts[1])) {
      return { name, subject: parts[1], taskNumber: Number(parts[2]), params };
    }
    if (parts.length >= 3 || hasSubject(parts[1])) {
      return { name: 'not-found', params };
    }
    const rawTaskNumber = parts[1] ?? '';
    const parsedTask = parseTaskId(rawTaskNumber);
    if (parsedTask) {
      return { name, subject: parsedTask.subject, taskNumber: parsedTask.number, params };
    }
    return { name, taskNumber: Number(rawTaskNumber), params };
  }
  if (name === 'exam') {
    if (parts.length === 1) return { name, params };
    if (parts.length === 2) {
      return hasSubject(parts[1])
        ? { name, subject: parts[1], params }
        : { name: 'not-found', params };
    }
    if (parts.length === 3) {
      const subjectDescriptor = getSubject(parts[1]);
      const validPart = subjectDescriptor?.parts?.some((part) => part.id === parts[2]) ?? false;
      return validPart
        ? { name, subject: parts[1], part: parts[2], params }
        : { name: 'not-found', params };
    }
    return { name: 'not-found', params };
  }
  if (name === 'parent') {
    return parts.length === 1 ? { name, params } : { name: 'not-found', params };
  }
  if (name === 'report') {
    let examId = parts[1] ?? '';
    try {
      examId = decodeURIComponent(examId);
    } catch {
      // Оставляем исходное значение, если строка не декодируется.
    }
    return { name, examId, params };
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

function navTargetForRoute(routeName) {
  if (routeName === 'train') return 'home';
  if (routeName === 'report') return 'exam';
  if (routeName === 'parent') return 'parent';
  return routeName;
}

function renderNotFound(root, route) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel not-found-panel');
  panel.append(
    createElement(document, 'h1', '', 'Страница не найдена'),
    createElement(document, 'p', '', `Маршрут «${route.name}» неизвестен.`),
  );
  const link = createElement(document, 'a', 'primary-button', 'На главную');
  link.href = '#/home';
  panel.append(link);
  root.append(panel);
}

export function shouldKeepParentUnlocked(route) {
  return Boolean(route && (route.name === 'parent' || (route.name === 'report' && route.params?.from === 'parent')));
}

export function activeExamHash(exam) {
  return getDefaultExamHash(exam?.subject ?? 'math', exam?.part ?? null);
}

export function routeBankSubjects(route, state) {
  const ids = new Set();
  const addSubject = (subject) => {
    const descriptor = getSubject(subject);
    if (descriptor?.needsBankPreload) ids.add(descriptor.id);
  };
  if (route?.name === 'parent' || route?.name === 'errors') {
    for (const descriptor of getSubjects()) {
      if (descriptor.needsBankPreload) ids.add(descriptor.id);
    }
    return [...ids].map((id) => getSubject(id));
  }
  if (route?.name === 'report') {
    const exam = (Array.isArray(state?.examHistory) ? state.examHistory : [])
      .find((item) => item?.id === route.examId);
    addSubject(exam?.subject);
    return [...ids].map((id) => getSubject(id));
  }
  addSubject(route?.subject);
  addSubject(route?.params?.subject);
  if (route?.name === 'home') addSubject(state?.settings?.activeSubject);
  if (route?.name === 'train' && !route?.subject && Number(route?.taskNumber) > 11) {
    addSubject('russian');
  }
  return [...ids].map((id) => getSubject(id));
}

function renderExamConflict(root, exam) {
  const document = root.ownerDocument;
  root.replaceChildren();
  const panel = createElement(document, 'section', 'panel exam-conflict');
  panel.append(
    createElement(document, 'h1', '', 'Другая работа ещё не сдана'),
    createElement(
      document,
      'p',
      '',
      'Ответы незавершённой работы сохранены. Сначала вернись к ней или заверши её, чтобы не потерять прогресс.',
    ),
  );
  const actions = createElement(document, 'div', 'exam-intro__actions');
  const resumeLink = createElement(document, 'a', 'primary-button', 'Продолжить незавершённую работу');
  resumeLink.href = activeExamHash(exam);
  const homeLink = createElement(document, 'a', 'secondary-button', '← На главную');
  homeLink.href = '#/home';
  actions.append(resumeLink, homeLink);
  panel.append(actions);
  root.append(panel);
  return null;
}

export function startApp() {
  if (typeof document === 'undefined' || appStarted) return null;
  appStarted = true;
  const root = document.getElementById('app');
  if (!root) throw new Error('В странице не найден элемент #app.');
  const loaded = loadStateDetailed();
  let state = loaded.state;
  let recoveryState = loaded.recoveredFromError
    ? { error: loaded.error, corruptedRaw: loaded.corruptedRaw }
    : null;
  let currentCleanup = null;
  const bankErrors = new Map();
  const bankLoading = new Map();
  const bankPromises = new Map();
  let pendingRoute = null;

  function startBankPreload(subjects) {
    const promises = [];
    for (const descriptor of subjects) {
      if (!descriptor || descriptor.isBanksLoaded()) continue;
      bankErrors.delete(descriptor.id);
      if (bankPromises.has(descriptor.id)) {
        promises.push(bankPromises.get(descriptor.id));
        continue;
      }
      bankLoading.set(descriptor.id, true);
      const promise = Promise.resolve().then(() => descriptor.preloadBanks());
      bankPromises.set(descriptor.id, promise);
      promises.push(promise);
      promise.then(
        () => {
          bankLoading.set(descriptor.id, false);
          bankPromises.delete(descriptor.id);
          const route = parseHash(window.location.hash);
          if (routeBankSubjects(route, state).some((item) => item.id === descriptor.id)) renderRoute();
        },
        (error) => {
          bankLoading.set(descriptor.id, false);
          bankPromises.delete(descriptor.id);
          bankErrors.set(descriptor.id, error);
          const route = parseHash(window.location.hash);
          if (routeBankSubjects(route, state).some((item) => item.id === descriptor.id)) renderRoute();
        },
      );
    }
    return Promise.allSettled(promises);
  }

  startBankPreload(routeBankSubjects(parseHash(window.location.hash), state));

  root.innerHTML = `
    <div class="app-shell">
      <header class="app-header">
        <div class="app-header__bar">
          <div class="app-header__inner app-header__bar-inner">
            <a class="app-header__brand" href="#/home">
              ${BRAND_MARK_SVG}
              <span class="app-header__brand-text">
                <span class="app-header__title">Тренажёр ВПР</span>
                <span class="app-header__subtitle">4 класс · 2026/2027</span>
              </span>
            </a>
            <nav class="app-header__nav" aria-label="Основная навигация">
              <a href="#/home" data-nav="home">Главная</a>
              <a href="#/errors" data-nav="errors">Ошибки <span class="nav-badge" id="nav-errors-badge" hidden></span></a>
              <a href="#/exam" data-nav="exam">Пробный ВПР <span class="nav-badge" id="nav-exam-badge" hidden></span></a>
              <a href="#/avatar" data-nav="avatar">Компаньон</a>
            </nav>
            <div class="app-header__actions" id="header-actions"></div>
          </div>
        </div>
        <div class="app-header__status-strip">
          <div class="app-header__inner app-header__strip-inner">
            <div class="app-header__stats" id="header-stats"></div>
            <span class="app-header__profile" id="header-profile"></span>
          </div>
        </div>
      </header>
      <div class="storage-status-host">
        <p class="app-header__status" id="storage-status" role="status"></p>
        <div id="recovery-banner-host"></div>
      </div>
      <main class="main-content" id="main-content" tabindex="-1"></main>
      <footer class="app-footer">
        <div class="app-footer__inner">
          <span>Тренажёр ВПР для 4 класса · офлайн-режим</span>
          <span>Все данные хранятся только на этом устройстве.</span>
        </div>
      </footer>
    </div>
  `;
  startServerStatusMonitor({
    document,
    container: root.querySelector('.app-header'),
    location: window.location,
  });

  const main = root.querySelector('#main-content');
  const skipLink = document.querySelector?.('.skip-link');
  if (skipLink) {
    skipLink.addEventListener('click', (event) => {
      event.preventDefault();
      main.focus();
    });
  }
  const headerStats = root.querySelector('#header-stats');
  const headerProfile = root.querySelector('#header-profile');
  const headerActions = root.querySelector('#header-actions');
  const storageStatus = root.querySelector('#storage-status');
  const recoveryBannerHost = root.querySelector('#recovery-banner-host');
  const navErrorsBadge = root.querySelector('#nav-errors-badge');
  const navExamLink = root.querySelector('a[data-nav="exam"]');
  const navExamBadge = root.querySelector('#nav-exam-badge');
  let parentButton = null;
  let parentBadge = null;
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
    const recommendationsCount = getRecommendationDetails(state).length;
    headerStats.replaceChildren();

    const levelChip = createElement(document, 'span', 'header-stat header-stat--level', `Уровень ${progress.level}`);
    const xpGroup = createElement(document, 'span', 'header-stat-group');
    const xpText = createElement(document, 'span', 'header-stat header-stat--xp', `${progress.xpIntoLevel} / ${progress.xpForNextLevel} XP`);
    const xpBar = createElement(document, 'span', 'header-xp');
    xpBar.setAttribute('role', 'progressbar');
    xpBar.setAttribute('aria-valuemin', '0');
    xpBar.setAttribute('aria-valuemax', String(progress.xpForNextLevel));
    xpBar.setAttribute('aria-valuenow', String(progress.xpIntoLevel));
    xpBar.setAttribute('aria-label', 'Опыт до следующего уровня');
    const fill = createElement(document, 'span', 'header-xp__fill');
    fill.style.width = `${Math.round(progress.progress * 100)}%`;
    xpBar.append(fill);
    xpGroup.append(xpText, xpBar);

    const streakChip = createElement(document, 'span', 'header-stat header-stat--streak', `Серия: ${dayText(streak.current ?? 0)}`);
    const starsChip = createElement(document, 'span', 'header-stat header-stat--stars', starsText(state.gamification?.stars ?? 0));
    headerStats.append(levelChip, xpGroup, streakChip, starsChip);

    headerProfile.textContent = `Ученик: ${state.profile?.name ?? 'Ученик'}`;

    if (navErrorsBadge) {
      if (recommendationsCount > 0) {
        navErrorsBadge.textContent = String(recommendationsCount);
        navErrorsBadge.hidden = false;
      } else {
        navErrorsBadge.textContent = '';
        navErrorsBadge.hidden = true;
      }
    }

    if (navExamLink) {
      if (state.activeExam) {
        navExamLink.href = activeExamHash(state.activeExam);
        if (navExamBadge) {
          navExamBadge.textContent = 'Продолжить';
          navExamBadge.hidden = false;
        }
      } else {
        const activeSubject = hasSubject(state.settings?.activeSubject) ? state.settings.activeSubject : 'math';
        navExamLink.href = activeSubject === 'math' ? '#/exam' : `#/exam/${activeSubject}`;
        if (navExamBadge) {
          navExamBadge.textContent = '';
          navExamBadge.hidden = true;
        }
      }
    }

    const pendingReviews = countPendingReviews(state);
    if (parentBadge) {
      parentBadge.textContent = pendingReviews > 0 ? String(pendingReviews) : '';
      parentBadge.hidden = pendingReviews === 0;
    }
    if (parentButton) {
      parentButton.setAttribute(
        'aria-label',
        pendingReviews > 0
          ? `Для родителей, непроверенных работ: ${pendingReviews}`
          : 'Для родителей',
      );
      parentButton.classList.toggle(
        'app-header__actions-button--active',
        parseHash(window.location.hash).name === 'parent',
      );
    }

    const activeNav = navTargetForRoute(parseHash(window.location.hash).name);
    root.querySelectorAll('.app-header__nav a').forEach((link) => {
      const isCurrent = link.dataset.nav === activeNav;
      link.classList.toggle('app-header__nav-link--active', isCurrent);
      if (isCurrent) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function downloadCorruptedRaw(raw, filename = 'ВПР_Прогресс_повреждённый.json') {
    const content = String(raw ?? '');
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function renderRecoveryBanner() {
    if (!recoveryBannerHost) return;
    recoveryBannerHost.replaceChildren();
    if (!recoveryState) return;
    const banner = createElement(document, 'section', 'recovery-banner');
    banner.setAttribute('role', 'alert');
    const content = createElement(document, 'div', 'recovery-banner__content');
    const reason = recoveryState.error?.message ? ` (${recoveryState.error.message})` : '';
    content.append(
      createElement(document, 'strong', 'recovery-banner__title', 'Сохранение в браузере повреждено или создано в более новой версии'),
      createElement(
        document,
        'p',
        'recovery-banner__text',
        `Исходные данные не перезаписаны${reason}. Скачай их, восстанови из резервной копии или начни заново.`,
      ),
    );
    const actions = createElement(document, 'div', 'recovery-banner__actions');
    if (recoveryState.corruptedRaw) {
      const downloadRawButton = createElement(document, 'button', 'secondary-button button--compact', 'Скачать повреждённый файл');
      downloadRawButton.type = 'button';
      downloadRawButton.addEventListener('click', () => {
        try {
          downloadCorruptedRaw(recoveryState.corruptedRaw);
          showStatus('Повреждённое сохранение скачано в файл.');
        } catch (error) {
          showStatus(`Не удалось скачать файл: ${error.message}`, 'error');
        }
      });
      actions.append(downloadRawButton);
    }
    const restoreButton = createElement(document, 'button', 'primary-button button--compact', 'Восстановить из бэкапа (.json)');
    restoreButton.type = 'button';
    restoreButton.addEventListener('click', () => fileInput.click());
    const resetButton = createElement(document, 'button', 'secondary-button button--compact', 'Начать заново (очистить предупреждение)');
    resetButton.type = 'button';
    resetButton.addEventListener('click', () => {
      recoveryState = null;
      clearCorruptedBackup();
      renderRecoveryBanner();
      if (persistState()) {
        showStatus('Предупреждение очищено, создано новое сохранение.');
      }
      renderRoute();
    });
    actions.append(restoreButton, resetButton);
    banner.append(content, actions);
    recoveryBannerHost.append(banner);
  }

  function persistState() {
    if (recoveryState) {
      showStatus('Исходное сохранение повреждено и защищено от перезаписи. Выбери действие в баннере выше.', 'error');
      return false;
    }
    try {
      state = saveState(state);
      renderHeader();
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
    shouldKeepParentUnlocked: () => shouldKeepParentUnlocked(pendingRoute ?? parseHash(window.location.hash)),
    navigate(hash) {
      const nextHash = hash.startsWith('#') ? hash : `#${hash}`;
      if (window.location.hash === nextHash) renderRoute();
      else window.location.hash = nextHash;
    },
  };

  function renderRoute() {
    const route = parseHash(window.location.hash);
    pendingRoute = route;
    if (typeof currentCleanup === 'function') currentCleanup();
    currentCleanup = null;
    if (!shouldKeepParentUnlocked(route)) lockParent();
    main.replaceChildren();
    main.className = route.name === 'train'
      || (route.name === 'exam' && route.subject === 'russian' && route.part === 'part1')
      ? 'main-content main-content--trainer'
      : (route.name === 'parent' ? 'main-content main-content--parent' : 'main-content');
    const requiredBanks = routeBankSubjects(route, state);
    const pendingBanks = requiredBanks.filter((descriptor) => !descriptor.isBanksLoaded());
    if (pendingBanks.length > 0) {
      const failed = pendingBanks.find((descriptor) => bankErrors.has(descriptor.id));
      const panel = createElement(document, 'section', 'panel');
      if (failed) {
        const error = bankErrors.get(failed.id);
        panel.append(
          createElement(document, 'h1', '', `Не удалось загрузить задания: ${failed.label}`),
          createElement(document, 'p', '', error?.message ?? 'Попробуй обновить страницу.'),
        );
        const actions = createElement(document, 'div', 'exam-intro__actions');
        const retryButton = createElement(document, 'button', 'primary-button', 'Повторить загрузку');
        retryButton.type = 'button';
        retryButton.addEventListener('click', () => {
          startBankPreload(pendingBanks);
          renderRoute();
        });
        const link = createElement(document, 'a', 'secondary-button', 'На главную');
        link.href = '#/home';
        actions.append(retryButton, link);
        panel.append(actions);
      } else {
        panel.append(
          createElement(document, 'h1', '', 'Загрузка заданий'),
          createElement(
            document,
            'p',
            '',
            `Загружаем банк заданий: ${pendingBanks.map((descriptor) => descriptor.label).join(', ')}.`,
          ),
        );
        if (pendingBanks.some((descriptor) => !bankLoading.get(descriptor.id))) {
          startBankPreload(pendingBanks);
        }
      }
      main.append(panel);
      renderHeader();
      main.focus({ preventScroll: true });
      return;
    }
    try {
      if (route.name === 'home') currentCleanup = renderHome(main, context);
      else if (route.name === 'train') {
        const trainerContext = Object.create(context);
        trainerContext.taskNumber = route.taskNumber;
        trainerContext.subject = route.subject;
        trainerContext.params = route.params;
        currentCleanup = renderTrainer(main, trainerContext);
      }
      else if (route.name === 'errors') currentCleanup = renderErrors(main, context);
      else if (route.name === 'avatar') currentCleanup = renderAvatar(main, context);
      else if (route.name === 'exam') {
        const active = state.activeExam;
        const activeSubject = active?.subject ?? 'math';
        const activePart = active?.part ?? null;
        const expectedSubject = route.subject ?? 'math';
        if (route.subject === 'russian' && !route.part) {
          if (active && activeSubject !== 'russian') {
            currentCleanup = renderExamConflict(main, active);
          } else {
            currentCleanup = renderRussianExamChooser(main, context);
          }
        } else {
          const expectedPart = expectedSubject === 'russian' ? (route.part ?? 'part1') : null;
          if (active && (activeSubject !== expectedSubject || activePart !== expectedPart)) {
            currentCleanup = renderExamConflict(main, active);
          } else if (expectedSubject === 'russian') {
            const examContext = Object.create(context);
            examContext.subject = 'russian';
            examContext.part = expectedPart;
            examContext.params = route.params;
            currentCleanup = renderRussianExam(main, examContext);
          } else if (expectedSubject === 'math') {
            currentCleanup = renderExam(main, context);
          } else {
            if (route.part) throw new Error(`Для предмета ${expectedSubject} не предусмотрена часть экзамена.`);
            const examContext = Object.create(context);
            examContext.subject = expectedSubject;
            examContext.part = null;
            examContext.params = route.params;
            currentCleanup = renderSubjectExam(main, examContext);
          }
        }
      }
      else if (route.name === 'parent') {
        const parentContext = Object.create(context);
        parentContext.params = route.params;
        currentCleanup = renderParent(main, parentContext);
      }
      else if (route.name === 'report') currentCleanup = renderExamReport(main, context, route);
      else renderNotFound(main, route);
    } catch (error) {
      if (route.name === 'parent') lockParent();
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

  parentButton = document.createElement('button');
  parentButton.type = 'button';
  parentButton.className = 'secondary-button button--compact parent-header-button';
  parentButton.innerHTML = `${PARENT_LOCK_SVG}<span>Для родителей</span><span class="nav-badge parent-header-button__badge" id="parent-review-badge" hidden></span>`;
  parentButton.addEventListener('click', () => context.navigate('#/parent'));
  parentBadge = parentButton.querySelector('#parent-review-badge');
  headerActions.append(parentButton);

  const backupButton = document.createElement('button');
  backupButton.type = 'button';
  backupButton.className = 'secondary-button button--compact';
  backupButton.innerHTML = `${SAVE_ICON_SVG}<span>Сохранить прогресс</span>`;
  backupButton.addEventListener('click', () => {
    const hadSettings = Boolean(state.settings);
    const previousBackupAt = state.settings?.lastBackupAt ?? null;
    const restoreBackupDate = () => {
      if (!state.settings) state.settings = {};
      state.settings.lastBackupAt = previousBackupAt;
      if (!hadSettings) delete state.settings;
    };
    try {
      if (!state.settings) state.settings = {};
      state.settings.lastBackupAt = new Date().toISOString();
      if (!persistState()) {
        restoreBackupDate();
        return;
      }
      downloadState(state);
      showStatus('JSON-файл сформирован. Скачивание начато; проверьте загрузки в браузере.');
    } catch (error) {
      restoreBackupDate();
      persistState();
      showStatus(`Не удалось скачать копию: ${error.message}`, 'error');
    }
  });
  const importButton = document.createElement('button');
  importButton.type = 'button';
  importButton.className = 'secondary-button button--compact';
  importButton.innerHTML = `${LOAD_ICON_SVG}<span>Загрузить прогресс</span>`;
  importButton.addEventListener('click', () => fileInput.click());
  headerActions.append(backupButton, importButton);
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      state = await importStateFile(file);
      recoveryState = null;
      clearCorruptedBackup();
      renderRecoveryBanner();
      lockParent();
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
  renderRecoveryBanner();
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

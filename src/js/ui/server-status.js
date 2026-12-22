export const LOCAL_SERVER_HEADER = 'X-Vpr4-Server';
export const LOCAL_SERVER_VALUE = 'local';
export const DEFAULT_SERVER_CHECK_INTERVAL = 3000;
export const SERVER_WARNING_TEXT = 'Сервер не запущен. Можно продолжить решать задания и сохранять прогресс на этом устройстве. Для перезагрузки страницы запустите сервер заново.';

export function isLoopbackHostname(hostname) {
  const normalized = String(hostname ?? '').toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' ||
    normalized === '::1' || normalized === '[::1]';
}

export function isLocalServerResponse(response) {
  return response?.headers?.get(LOCAL_SERVER_HEADER) === LOCAL_SERVER_VALUE;
}

export function createServerStatusBanner(document) {
  const banner = document.createElement('div');
  banner.className = 'server-status-banner';
  banner.hidden = true;
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  const text = document.createElement('span');
  text.textContent = SERVER_WARNING_TEXT;
  banner.append(text);
  return banner;
}

export function startServerStatusMonitor({
  document,
  container,
  location = globalThis.location,
  fetchImpl = globalThis.fetch,
  intervalMs = DEFAULT_SERVER_CHECK_INTERVAL,
  setIntervalImpl = globalThis.setInterval,
  clearIntervalImpl = globalThis.clearInterval,
}) {
  const isHttp = location?.protocol === 'http:' || location?.protocol === 'https:';
  if (!isHttp || typeof fetchImpl !== 'function' || !container) return null;

  const banner = createServerStatusBanner(document);
  container.prepend(banner);
  const loopback = isLoopbackHostname(location.hostname);
  const statusUrl = new URL(location.href);
  statusUrl.hash = '';

  let confirmed = false;
  let active = false;
  let disposed = false;
  let checking = false;
  let timer = null;

  function showWarning(visible) {
    banner.hidden = !visible;
  }

  function stopTimer() {
    if (timer !== null) {
      clearIntervalImpl(timer);
      timer = null;
    }
  }

  function schedule() {
    if (disposed || !active || timer !== null) return;
    timer = setIntervalImpl(() => {
      if (active) void probe();
    }, intervalMs);
  }

  async function probe() {
    if (disposed || checking) return;
    checking = true;
    try {
      const response = await fetchImpl(statusUrl, {
        method: 'HEAD',
        cache: 'no-store',
      });
      if (isLocalServerResponse(response)) {
        confirmed = true;
        active = true;
        showWarning(false);
      } else if (confirmed) {
        active = true;
        showWarning(true);
      } else if (loopback && !response.ok) {
        active = true;
        showWarning(true);
      } else {
        active = false;
        showWarning(false);
        stopTimer();
      }
    } catch {
      if (confirmed || loopback) {
        active = true;
        showWarning(true);
      } else {
        active = false;
        showWarning(false);
        stopTimer();
      }
    } finally {
      checking = false;
      schedule();
    }
  }

  function stop() {
    disposed = true;
    stopTimer();
  }

  const ready = probe();
  return { banner, ready, check: probe, stop };
}

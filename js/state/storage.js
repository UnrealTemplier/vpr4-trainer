import {
  TASK_IDS,
  createGamificationState,
  normalizeGamificationState,
} from './gamification.js';
import {
  createSkillsState,
  normalizeErrorQueueEntry,
  normalizeSkillsState,
} from './mastery.js';

export const STORAGE_KEY = 'vpr4_state_v1';
export const SCHEMA_VERSION = 1;

const memoryStorage = createMemoryStorage();

export function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
    clear() {
      values.clear();
    },
  };
}

export function getDefaultStorage() {
  if (typeof window === 'undefined') {
    return memoryStorage;
  }
  try {
    if (globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch (error) {
    return memoryStorage;
  }
  return memoryStorage;
}

function asDate(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректная дата создания профиля.');
  }
  return date;
}

function uniqueStrings(values) {
  return Array.isArray(values)
    ? [...new Set(values.filter((value) => typeof value === 'string' && value.length > 0))]
    : [];
}

export function createProfile(name = 'Ученик', now = new Date()) {
  const date = asDate(now);
  const profileName = String(name ?? '').trim() || 'Ученик';
  return {
    name: profileName,
    createdAt: date.toISOString(),
    avatar: {
      base: 'owl',
      unlockedItems: ['glasses_basic'],
      equipped: ['glasses_basic'],
    },
  };
}

export function createDefaultState(now = new Date(), profileName = 'Ученик') {
  const date = asDate(now);
  return {
    schemaVersion: SCHEMA_VERSION,
    profile: createProfile(profileName, date),
    gamification: createGamificationState(date),
    skills: createSkillsState(),
    errorQueue: [],
    examHistory: [],
  };
}

export function createProfileState(name = 'Ученик', now = new Date()) {
  const state = createDefaultState(now, name);
  state.profile = createProfile(name, now);
  return state;
}

function normalizeProfile(raw, now) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const profile = createProfile(source.name, now);
  if (typeof source.createdAt === 'string' && !Number.isNaN(new Date(source.createdAt).getTime())) {
    profile.createdAt = new Date(source.createdAt).toISOString();
  }
  const avatar = source.avatar && typeof source.avatar === 'object' ? source.avatar : {};
  profile.avatar.base = ['owl', 'fox', 'robot'].includes(avatar.base) ? avatar.base : 'owl';
  profile.avatar.unlockedItems = uniqueStrings(avatar.unlockedItems);
  if (profile.avatar.unlockedItems.length === 0 && Array.isArray(avatar.unlockedItems) === false) {
    profile.avatar.unlockedItems = ['glasses_basic'];
  }
  profile.avatar.equipped = uniqueStrings(avatar.equipped).filter((item) => profile.avatar.unlockedItems.includes(item));
  return profile;
}

function normalizeExamHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null;
  }
  const date = typeof entry.date === 'string' && !Number.isNaN(new Date(entry.date).getTime())
    ? new Date(entry.date).toISOString()
    : new Date().toISOString();
  const perTask = entry.perTask && typeof entry.perTask === 'object' ? entry.perTask : {};
  return {
    id: typeof entry.id === 'string' ? entry.id : `exam_${Date.parse(date)}`,
    date,
    seed: Number.isFinite(entry.seed) ? entry.seed : 0,
    durationSec: Number.isInteger(entry.durationSec) && entry.durationSec >= 0 ? entry.durationSec : 0,
    primaryScore: Number.isInteger(entry.primaryScore) && entry.primaryScore >= 0 ? entry.primaryScore : 0,
    maxScore: Number.isInteger(entry.maxScore) && entry.maxScore >= 0 ? entry.maxScore : 18,
    grade: [2, 3, 4, 5].includes(entry.grade) ? entry.grade : 2,
    perTask: Object.fromEntries(
      Object.entries(perTask).filter(([taskId, score]) => TASK_IDS.includes(taskId) && Number.isFinite(score)),
    ),
  };
}

export function normalizeState(raw, now = new Date()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('Сохранение должно быть объектом.');
  }
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== SCHEMA_VERSION) {
    throw new Error('Неподдерживаемая версия сохранения.');
  }
  const defaults = createDefaultState(now);
  const sourceQueue = Array.isArray(raw.errorQueue) ? raw.errorQueue : [];
  const errorQueue = sourceQueue
    .filter((entry) => entry && TASK_IDS.includes(entry.taskId))
    .map((entry) => normalizeErrorQueueEntry(entry));
  const sourceHistory = Array.isArray(raw.examHistory) ? raw.examHistory : [];
  const examHistory = sourceHistory.map(normalizeExamHistoryEntry).filter(Boolean);
  return {
    schemaVersion: SCHEMA_VERSION,
    profile: normalizeProfile(raw.profile, now),
    gamification: normalizeGamificationState(raw.gamification, now),
    skills: normalizeSkillsState(raw.skills ?? defaults.skills),
    errorQueue,
    examHistory,
  };
}

export function parseState(json) {
  if (typeof json === 'string') {
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch (error) {
      throw new Error('Файл сохранения содержит некорректный JSON.');
    }
    return normalizeState(parsed);
  }
  return normalizeState(json);
}

export const importState = parseState;

export function exportState(state) {
  return JSON.stringify(normalizeState(state), null, 2);
}

export const stateToJSON = exportState;

export function loadState(storage = getDefaultStorage()) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw ? parseState(raw) : createDefaultState();
  } catch (error) {
    return createDefaultState();
  }
}

export function saveState(state, storage = getDefaultStorage()) {
  const normalized = normalizeState(state);
  storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export function removeState(storage = getDefaultStorage()) {
  storage.removeItem(STORAGE_KEY);
}

export function downloadState(state, filename = 'vpr4_state.json') {
  const json = exportState(state);
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    throw new Error('Скачивание доступно только в браузере.');
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return json;
}

export async function importStateFile(file) {
  if (!file || typeof file.text !== 'function') {
    throw new TypeError('Не выбран файл сохранения.');
  }
  return parseState(await file.text());
}

export async function pickStateFile() {
  if (typeof globalThis.showOpenFilePicker !== 'function') {
    throw new Error('Браузер не поддерживает подключение файла. Можно импортировать JSON вручную.');
  }
  const handles = await globalThis.showOpenFilePicker({
    multiple: false,
    types: [{ description: 'Файл сохранения', accept: { 'application/json': ['.json'] } }],
  });
  if (!handles.length) {
    throw new Error('Файл не выбран.');
  }
  return handles[0];
}

export async function readStateFromHandle(handle) {
  if (!handle || typeof handle.getFile !== 'function') {
    throw new TypeError('Не передан файловый дескриптор.');
  }
  return importStateFile(await handle.getFile());
}

export async function writeStateToHandle(handle, state) {
  if (!handle || typeof handle.createWritable !== 'function') {
    throw new TypeError('Не передан файловый дескриптор для записи.');
  }
  const writable = await handle.createWritable();
  await writable.write(exportState(state));
  await writable.close();
  return normalizeState(state);
}

export const saveStateToFile = writeStateToHandle;
export const importStateFromHandle = readStateFromHandle;

export function renameProfile(state, name) {
  const profileName = String(name ?? '').trim();
  if (!profileName) {
    throw new Error('Имя профиля не может быть пустым.');
  }
  if (!state.profile) {
    state.profile = createProfile(profileName);
  } else {
    state.profile.name = profileName;
  }
  return state;
}

export function updateAvatar(state, avatar = {}) {
  if (!state.profile) {
    state.profile = createProfile();
  }
  const current = state.profile.avatar;
  const base = ['owl', 'fox', 'robot'].includes(avatar.base) ? avatar.base : current.base;
  const unlockedItems = avatar.unlockedItems === undefined
    ? current.unlockedItems
    : uniqueStrings(avatar.unlockedItems);
  const equipped = avatar.equipped === undefined
    ? current.equipped
    : uniqueStrings(avatar.equipped).filter((item) => unlockedItems.includes(item));
  state.profile.avatar = { base, unlockedItems, equipped };
  return state;
}

import {
  ALL_TASK_IDS,
  createGamificationState,
  normalizeGamificationState,
} from './gamification.js';
import {
  createSkillsState,
  normalizeErrorQueueEntry,
  normalizeSkillsState,
} from './mastery.js';
import {
  DEFAULT_PIN_HASH,
  createDefaultParent,
  createDefaultSettings,
  migrateState,
} from './migrations.js';

export const STORAGE_KEY = 'vpr4_state_v1';
export const SCHEMA_VERSION = 2;
export { DEFAULT_PIN_HASH };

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

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function validSubject(value) {
  return value === 'math' || value === 'russian' ? value : null;
}

function validPart(value) {
  return value === 'part1' || value === 'part2' ? value : null;
}

function validStatus(value) {
  return value === 'graded' || value === 'pending_review' ? value : null;
}

function validScore(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function copyJsonValue(value) {
  if (value === undefined) return null;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(copyJsonValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, copyJsonValue(item)]),
    );
  }
  return null;
}

function dateString(value, fallback) {
  if (typeof value === 'string' && !Number.isNaN(new Date(value).getTime())) {
    return new Date(value).toISOString();
  }
  return fallback;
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
    settings: createDefaultSettings(),
    parent: createDefaultParent(),
    reviewQueue: [],
    pendingNotifications: [],
  };
}

export function createProfileState(name = 'Ученик', now = new Date()) {
  const state = createDefaultState(now, name);
  state.profile = createProfile(name, now);
  return state;
}

function normalizeProfile(raw, now) {
  const source = isObject(raw) ? raw : {};
  const profile = createProfile(source.name, now);
  if (typeof source.createdAt === 'string' && !Number.isNaN(new Date(source.createdAt).getTime())) {
    profile.createdAt = new Date(source.createdAt).toISOString();
  }
  const avatar = isObject(source.avatar) ? source.avatar : {};
  profile.avatar.base = ['owl', 'fox', 'robot'].includes(avatar.base) ? avatar.base : 'owl';
  profile.avatar.unlockedItems = uniqueStrings(avatar.unlockedItems);
  if (profile.avatar.unlockedItems.length === 0 && Array.isArray(avatar.unlockedItems) === false) {
    profile.avatar.unlockedItems = ['glasses_basic'];
  }
  profile.avatar.equipped = uniqueStrings(avatar.equipped).filter((item) => profile.avatar.unlockedItems.includes(item));
  return profile;
}

function normalizeExamTaskDescriptor(entry) {
  if (!isObject(entry)) return null;
  const generated = isObject(entry.task) ? entry.task : entry;
  const taskId = entry.taskId ?? generated.id;
  if (typeof taskId !== 'string' || !ALL_TASK_IDS.includes(taskId)) return null;
  const number = Number.isInteger(entry.number)
    ? entry.number
    : (Number.isInteger(generated.taskNumber) ? generated.taskNumber : Number(taskId.slice(-2)));
  const seed = Number.isFinite(entry.seed) ? entry.seed : generated.seed;
  if (!Number.isInteger(number) || number < 1 || number > 15 || !Number.isFinite(seed)) return null;
  const normalized = {
    taskId,
    number,
    title: typeof entry.title === 'string' ? entry.title : '',
    maxPoints: Number.isInteger(entry.maxPoints) && entry.maxPoints > 0 ? entry.maxPoints : 1,
    seed,
    difficulty: [1, 2, 3].includes(entry.difficulty) ? entry.difficulty : 2,
    subType: typeof entry.subType === 'string' ? entry.subType : '',
  };
  const subject = validSubject(entry.subject ?? generated.subject);
  const part = validPart(entry.part ?? generated.part);
  if (subject) normalized.subject = subject;
  if (part) normalized.part = part;
  if (typeof entry.variantId === 'string') normalized.variantId = entry.variantId;
  if (typeof entry.checkType === 'string') normalized.checkType = entry.checkType;
  if (typeof entry.widgetType === 'string') normalized.widgetType = entry.widgetType;
  return normalized;
}

function normalizeHighlights(value) {
  return Array.isArray(value)
    ? [...new Set(value.filter((number) => Number.isInteger(number) && number > 0))]
    : [];
}

function normalizeActiveExam(raw) {
  if (raw === null || raw === undefined) return null;
  if (!isObject(raw)) return null;
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.map(normalizeExamTaskDescriptor).filter(Boolean)
    : [];
  if (tasks.length === 0) return null;
  const startedAt = dateString(raw.startedAt, null);
  const endsAt = dateString(raw.endsAt, null);
  if (!startedAt || !endsAt) return null;
  const subject = validSubject(raw.subject)
    ?? (tasks.some((task) => task.taskId.startsWith('rus_')) ? 'russian' : 'math');
  const part = validPart(raw.part);
  const maxScore = validScore(raw.maxScore)
    ?? tasks.reduce((sum, task) => sum + task.maxPoints, 0);
  const partThresholds = part ? raw.config?.parts?.[part]?.gradeThresholds : null;
  const gradeThresholds = Array.isArray(raw.gradeThresholds) && raw.gradeThresholds.length > 0
    ? copyJsonValue(raw.gradeThresholds)
    : (Array.isArray(partThresholds) && partThresholds.length > 0
      ? copyJsonValue(partThresholds)
      : (Array.isArray(raw.config?.gradeThresholds) ? copyJsonValue(raw.config.gradeThresholds) : []));
  const normalized = {
    ...copyJsonValue(raw),
    id: typeof raw.id === 'string' && raw.id ? raw.id : `exam_${Date.parse(startedAt)}`,
    seed: Number.isFinite(raw.seed) ? raw.seed : 0,
    startedAt,
    endsAt,
    durationSec: Number.isInteger(raw.durationSec) && raw.durationSec >= 0 ? raw.durationSec : 2700,
    currentTaskNumber: tasks.some((task) => task.number === raw.currentTaskNumber)
      ? raw.currentTaskNumber
      : tasks[0].number,
    tasks,
    answers: isObject(raw.answers) ? copyJsonValue(raw.answers) : {},
    flagged: Array.isArray(raw.flagged) ? copyJsonValue(raw.flagged) : [],
    maxScore,
    gradeThresholds,
    subject,
    part,
    variantId: typeof raw.variantId === 'string' ? raw.variantId : null,
    dictationDone: raw.dictationDone === true,
    highlights: normalizeHighlights(raw.highlights),
    status: ['in_progress', 'pending_review', 'graded'].includes(raw.status) ? raw.status : 'in_progress',
  };
  return normalized;
}

function inferSubject(entry) {
  const perTask = isObject(entry?.perTask) ? Object.keys(entry.perTask) : [];
  const tasks = Array.isArray(entry?.tasks)
    ? entry.tasks.map((task) => task?.taskId ?? task?.task?.id).filter(Boolean)
    : [];
  return [...perTask, ...tasks].some((taskId) => String(taskId).startsWith('rus_')) ? 'russian' : 'math';
}

function normalizePerTask(perTask, allowNull) {
  if (!isObject(perTask)) return {};
  return Object.fromEntries(Object.entries(perTask)
    .filter(([taskId, score]) => ALL_TASK_IDS.includes(taskId)
      && ((Number.isFinite(score) && score >= 0) || (allowNull && score === null)))
    .map(([taskId, score]) => [taskId, score === null ? null : score]));
}

function defaultMaxScore(subject, part) {
  if (subject !== 'russian') return 18;
  if (part === 'part1') return 12;
  if (part === 'part2') return 26;
  return 38;
}

function normalizeExamHistoryEntry(entry, now = new Date()) {
  if (!isObject(entry)) return null;
  const date = dateString(entry.date, asDate(now).toISOString());
  const status = validStatus(entry.status) ?? 'graded';
  const subject = validSubject(entry.subject) ?? inferSubject(entry);
  const part = validPart(entry.part);
  const primaryScore = validScore(entry.primaryScore);
  const grade = [2, 3, 4, 5].includes(entry.grade) ? entry.grade : null;
  const normalized = {
    ...copyJsonValue(entry),
    id: typeof entry.id === 'string' && entry.id ? entry.id : `exam_${Date.parse(date)}`,
    date,
    seed: Number.isFinite(entry.seed) ? entry.seed : 0,
    durationSec: Number.isInteger(entry.durationSec) && entry.durationSec >= 0 ? entry.durationSec : 0,
    subject,
    part,
    variantId: typeof entry.variantId === 'string' ? entry.variantId : null,
    status,
    autoScore: validScore(entry.autoScore) ?? (status === 'graded' ? primaryScore : null),
    manualScore: validScore(entry.manualScore),
    primaryScore: status === 'pending_review' ? primaryScore : (primaryScore ?? 0),
    maxScore: validScore(entry.maxScore) ?? defaultMaxScore(subject, part),
    grade: status === 'pending_review' ? grade : (grade ?? 2),
    perTask: normalizePerTask(entry.perTask, status === 'pending_review'),
    reviews: isObject(entry.reviews) ? copyJsonValue(entry.reviews) : {},
    dictationDone: entry.dictationDone === true,
    highlights: normalizeHighlights(entry.highlights),
  };
  if (Array.isArray(entry.tasks)) {
    const tasks = entry.tasks.map(normalizeExamTaskDescriptor).filter(Boolean);
    if (tasks.length > 0) normalized.tasks = tasks;
  }
  if (isObject(entry.answers)) normalized.answers = copyJsonValue(entry.answers);
  if (isObject(entry.results)) normalized.results = copyJsonValue(entry.results);
  return normalized;
}

function normalizeSettings(raw) {
  const source = isObject(raw) ? raw : {};
  const defaults = createDefaultSettings();
  const settings = { ...defaults, ...copyJsonValue(source) };
  settings.activeSubject = validSubject(settings.activeSubject) ?? 'math';
  const enabled = Array.isArray(source.enabledSubjects)
    ? [...new Set(source.enabledSubjects.filter((subject) => validSubject(subject)))]
    : [...defaults.enabledSubjects];
  settings.enabledSubjects = enabled.length > 0 ? enabled : [...defaults.enabledSubjects];
  if (!settings.enabledSubjects.includes(settings.activeSubject)) {
    settings.enabledSubjects.push(settings.activeSubject);
  }
  settings.ttsVoice = typeof source.ttsVoice === 'string' ? source.ttsVoice : defaults.ttsVoice;
  settings.ttsRate = Number.isFinite(source.ttsRate) && source.ttsRate > 0 ? source.ttsRate : defaults.ttsRate;
  settings.ttsPauseSec = Number.isFinite(source.ttsPauseSec) && source.ttsPauseSec >= 0
    ? source.ttsPauseSec
    : defaults.ttsPauseSec;
  settings.lastBackupAt = typeof source.lastBackupAt === 'string'
    && !Number.isNaN(new Date(source.lastBackupAt).getTime())
    ? new Date(source.lastBackupAt).toISOString()
    : null;
  return settings;
}

function normalizeParent(raw) {
  const source = isObject(raw) ? raw : {};
  const parent = { ...createDefaultParent(), ...copyJsonValue(source) };
  const validHash = typeof source.pinHash === 'string' && /^[a-f0-9]{64}$/i.test(source.pinHash);
  const hasCustomHash = validHash && source.pinHash.toLowerCase() !== DEFAULT_PIN_HASH;
  parent.pinConfigured = (source.pinConfigured === true
    || (source.pinConfigured === undefined && hasCustomHash)) && validHash;
  parent.pinHash = validHash ? source.pinHash.toLowerCase() : DEFAULT_PIN_HASH;
  if (!parent.pinConfigured) parent.pinHash = DEFAULT_PIN_HASH;
  parent.pinnedTopics = Array.isArray(source.pinnedTopics)
    ? [...new Set(source.pinnedTopics.filter((taskId) => ALL_TASK_IDS.includes(taskId)))].slice(0, 3)
    : [];
  return parent;
}

function normalizeReviewQueue(raw, now) {
  if (!Array.isArray(raw)) return [];
  const createdAtFallback = asDate(now).toISOString();
  const ids = new Set();
  return raw.map((entry, index) => {
    if (!isObject(entry) || !ALL_TASK_IDS.includes(entry.taskId)) return null;
    const createdAt = dateString(entry.createdAt, createdAtFallback);
    let id = typeof entry.id === 'string' && entry.id ? entry.id : `rev_${Date.parse(createdAt)}_${index + 1}`;
    while (ids.has(id)) id = `${id}_${index + 1}`;
    ids.add(id);
    return {
      ...copyJsonValue(entry),
      id,
      createdAt,
      source: typeof entry.source === 'string' && entry.source ? entry.source : (entry.examId ? 'exam' : 'training'),
      examId: typeof entry.examId === 'string' && entry.examId ? entry.examId : null,
      taskId: entry.taskId,
      variantId: typeof entry.variantId === 'string' ? entry.variantId : null,
      status: entry.status === 'resolved' ? 'resolved' : 'pending',
      studentSubmission: copyJsonValue(entry.studentSubmission ?? entry.submission ?? {}),
      reviewResult: copyJsonValue(entry.reviewResult ?? null),
    };
  }).filter(Boolean);
}

function normalizePendingNotifications(raw, now) {
  if (!Array.isArray(raw)) return [];
  const fallback = asDate(now).toISOString();
  return raw.filter(isObject).map((entry, index) => {
    const createdAt = dateString(entry.createdAt, fallback);
    return {
      ...copyJsonValue(entry),
      id: typeof entry.id === 'string' && entry.id ? entry.id : `notif_${Date.parse(createdAt)}_${index + 1}`,
      createdAt,
    };
  });
}

export function normalizeState(raw, now = new Date()) {
  if (!isObject(raw)) {
    throw new TypeError('Сохранение должно быть объектом.');
  }
  const migrated = migrateState(raw, now);
  const defaults = createDefaultState(now);
  const sourceQueue = Array.isArray(migrated.errorQueue) ? migrated.errorQueue : [];
  const errorQueue = sourceQueue
    .filter((entry) => entry && ALL_TASK_IDS.includes(entry.taskId))
    .map((entry) => normalizeErrorQueueEntry(entry));
  const sourceHistory = Array.isArray(migrated.examHistory) ? migrated.examHistory : [];
  const examHistory = sourceHistory.map((entry) => normalizeExamHistoryEntry(entry, now)).filter(Boolean);
  const gamification = normalizeGamificationState(migrated.gamification, now);
  const rawGame = isObject(migrated.gamification) ? migrated.gamification : {};
  if (rawGame.errorQueueClearedCount === undefined
    && Number.isInteger(migrated.errorQueueClearedCount) && migrated.errorQueueClearedCount >= 0) {
    gamification.errorQueueClearedCount = migrated.errorQueueClearedCount;
  }
  const normalized = {
    ...migrated,
    schemaVersion: SCHEMA_VERSION,
    profile: normalizeProfile(migrated.profile, now),
    gamification,
    skills: normalizeSkillsState(migrated.skills ?? defaults.skills),
    errorQueue,
    examHistory,
    settings: normalizeSettings(migrated.settings),
    parent: normalizeParent(migrated.parent),
    reviewQueue: normalizeReviewQueue(migrated.reviewQueue, now),
    pendingNotifications: normalizePendingNotifications(migrated.pendingNotifications, now),
  };
  if (Object.prototype.hasOwnProperty.call(migrated, 'activeExam')) {
    normalized.activeExam = normalizeActiveExam(migrated.activeExam);
  }
  return normalized;
}

export function parseState(json, now = new Date()) {
  if (typeof json === 'string') {
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch (error) {
      throw new Error('Файл сохранения содержит некорректный JSON.');
    }
    return normalizeState(parsed, now);
  }
  return normalizeState(json, now);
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

export function downloadState(state, filename = 'ВПР_Прогресс.json') {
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

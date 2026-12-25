import { ALL_TASK_IDS } from './gamification.js';
import { normalizeSkillsState } from './mastery.js';
import { DEFAULT_PIN_HASH } from './parent-store.js';

export { DEFAULT_PIN_HASH };

export function createDefaultSettings() {
  return {
    activeSubject: 'math',
    enabledSubjects: ['math', 'russian'],
    ttsVoice: '',
    ttsRate: 0.85,
    ttsPauseSec: 5,
    lastBackupAt: null,
  };
}

export function createDefaultParent() {
  return {
    pinHash: DEFAULT_PIN_HASH,
    pinConfigured: false,
    pinnedTopics: [],
  };
}

function cloneValue(value) {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneValue);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cloneValue(item)]));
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

function inferSubject(entry) {
  const taskIds = [
    ...(entry?.perTask && typeof entry.perTask === 'object' && !Array.isArray(entry.perTask)
      ? Object.keys(entry.perTask)
      : []),
    ...(Array.isArray(entry?.tasks) ? entry.tasks.map((task) => task?.taskId ?? task?.task?.id).filter(Boolean) : []),
  ];
  return taskIds.some((taskId) => String(taskId).startsWith('rus_')) ? 'russian' : 'math';
}

function migrateExamEntry(entry, version) {
  if (!isObject(entry)) return cloneValue(entry);
  const migrated = cloneValue(entry);
  migrated.subject = validSubject(migrated.subject) ?? (version === 1 ? 'math' : inferSubject(migrated));
  migrated.part = validPart(migrated.part);
  migrated.status = validStatus(migrated.status) ?? 'graded';
  if (migrated.variantId === undefined) migrated.variantId = null;
  return migrated;
}

function migrateSettings(raw) {
  const source = isObject(raw) ? raw : {};
  const settings = { ...createDefaultSettings(), ...cloneValue(source) };
  settings.activeSubject = validSubject(settings.activeSubject) ?? 'math';
  const enabled = Array.isArray(source.enabledSubjects)
    ? [...new Set(source.enabledSubjects.filter((subject) => validSubject(subject)))]
    : createDefaultSettings().enabledSubjects;
  settings.enabledSubjects = enabled.length > 0 ? enabled : createDefaultSettings().enabledSubjects;
  if (!settings.enabledSubjects.includes(settings.activeSubject)) {
    settings.enabledSubjects.push(settings.activeSubject);
  }
  return settings;
}

function migrateParent(raw) {
  const source = isObject(raw) ? raw : {};
  const parent = { ...createDefaultParent(), ...cloneValue(source) };
  const validHash = typeof source.pinHash === 'string' && /^[a-f0-9]{64}$/i.test(source.pinHash);
  const hasCustomHash = validHash && source.pinHash.toLowerCase() !== DEFAULT_PIN_HASH;
  parent.pinConfigured = (source.pinConfigured === true || (source.pinConfigured === undefined && hasCustomHash)) && validHash;
  parent.pinHash = validHash ? source.pinHash.toLowerCase() : DEFAULT_PIN_HASH;
  if (!parent.pinConfigured) {
    parent.pinHash = DEFAULT_PIN_HASH;
  }
  parent.pinnedTopics = Array.isArray(source.pinnedTopics)
    ? [...new Set(source.pinnedTopics.filter((taskId) => ALL_TASK_IDS.includes(taskId)))].slice(0, 3)
    : [];
  return parent;
}

export function migrateState(raw, now = new Date()) {
  if (!isObject(raw)) {
    throw new TypeError('Сохранение должно быть объектом.');
  }
  const version = raw.schemaVersion;
  if (version !== undefined && version !== 1 && version !== 2) {
    throw new Error('Неподдерживаемая версия сохранения.');
  }
  const migrated = cloneValue(raw);
  migrated.schemaVersion = 2;
  migrated.settings = migrateSettings(raw.settings);
  migrated.parent = migrateParent(raw.parent);
  migrated.reviewQueue = Array.isArray(raw.reviewQueue) ? cloneValue(raw.reviewQueue) : [];
  migrated.pendingNotifications = Array.isArray(raw.pendingNotifications)
    ? cloneValue(raw.pendingNotifications)
    : [];
  migrated.skills = normalizeSkillsState(raw.skills ?? {});
  migrated.examHistory = Array.isArray(raw.examHistory)
    ? raw.examHistory.map((entry) => migrateExamEntry(entry, version ?? 1))
    : [];

  if (isObject(raw.activeExam)) {
    migrated.activeExam = cloneValue(raw.activeExam);
    if (version !== 2) {
      migrated.activeExam.subject = validSubject(migrated.activeExam.subject) ?? 'math';
      migrated.activeExam.part = validPart(migrated.activeExam.part);
    }
  }

  return migrated;
}

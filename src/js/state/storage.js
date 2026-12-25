import {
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
import { pruneResolvedReviews } from './parent-store.js';
import {
  getSubject,
  getSubjectIds,
  getSubjects,
  hasSubject,
  isValidTaskId,
  parseTaskId,
  subjectFromTaskId,
} from '../engine/subject-registry.js';

export const STORAGE_KEY = 'vpr4_state_v1';
export const CORRUPTED_BACKUP_KEY = 'vpr4_state_v1_corrupted_backup';
export const SCRATCHPAD_STORAGE_PREFIX = 'vpr4_scratchpad_v1:';
export const SCHEMA_VERSION = 3;
export { DEFAULT_PIN_HASH };

const memoryStorage = createMemoryStorage();

export function createMemoryStorage() {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key(index) {
      if (!Number.isInteger(index) || index < 0 || index >= values.size) return null;
      return [...values.keys()][index] ?? null;
    },
    keys() {
      return [...values.keys()];
    },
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
  return hasSubject(value) ? value : null;
}

function validPart(value, subjectId = null) {
  if (typeof value !== 'string' || !value) return null;
  if (subjectId) {
    const parts = getSubject(subjectId)?.parts;
    return Array.isArray(parts) && parts.some((part) => part.id === value) ? value : null;
  }
  for (const subject of getSubjects()) {
    if (Array.isArray(subject.parts) && subject.parts.some((part) => part.id === value)) {
      return value;
    }
  }
  return null;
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

export function createStateSnapshot(state) {
  return copyJsonValue(state);
}

export function restoreStateSnapshot(target, snapshot) {
  if (!isObject(target) || !isObject(snapshot)) {
    throw new TypeError('Для восстановления снапшота нужны объекты состояния.');
  }
  for (const key of Object.keys(target)) {
    if (!Object.prototype.hasOwnProperty.call(snapshot, key)) {
      delete target[key];
    }
  }
  for (const [key, value] of Object.entries(snapshot)) {
    target[key] = copyJsonValue(value);
  }
  return target;
}

function dateString(value, fallback) {
  if (typeof value === 'string' && !Number.isNaN(new Date(value).getTime())) {
    return new Date(value).toISOString();
  }
  return fallback;
}

function normalizePinnedTopics(values) {
  return Array.isArray(values)
    ? [...new Set(values.filter((taskId) => isValidTaskId(taskId)))].slice(0, 3)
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

function createProfileSlot(id, name = 'Ученик', now = new Date()) {
  const date = asDate(now);
  return {
    id,
    profile: createProfile(name, date),
    gamification: createGamificationState(date),
    skills: createSkillsState(),
    errorQueue: [],
    examHistory: [],
    reviewQueue: [],
    pendingNotifications: [],
    parentPinnedTopics: [],
  };
}

function projectActiveProfileToRoot(state, slot) {
  state.profile = copyJsonValue(slot.profile);
  state.gamification = copyJsonValue(slot.gamification);
  state.skills = copyJsonValue(slot.skills);
  state.errorQueue = copyJsonValue(slot.errorQueue);
  state.examHistory = copyJsonValue(slot.examHistory);
  state.reviewQueue = copyJsonValue(slot.reviewQueue);
  state.pendingNotifications = copyJsonValue(slot.pendingNotifications);
  if (!isObject(state.parent)) {
    state.parent = createDefaultParent();
  }
  state.parent.pinnedTopics = normalizePinnedTopics(slot.parentPinnedTopics);
  if (Object.prototype.hasOwnProperty.call(slot, 'activeExam')) {
    if (slot.activeExam === null || slot.activeExam === undefined) {
      delete state.activeExam;
    } else {
      state.activeExam = copyJsonValue(slot.activeExam);
    }
  } else {
    delete state.activeExam;
  }
  return state;
}

function syncRootProfileToSlot(state) {
  if (!isObject(state)) return null;
  if (!isObject(state.profiles)) {
    state.profiles = {};
  }
  const activeId = typeof state.activeProfileId === 'string' && state.activeProfileId.trim()
    ? state.activeProfileId
    : 'default';
  state.activeProfileId = activeId;
  const slot = {
    id: activeId,
    profile: copyJsonValue(state.profile ?? createProfile()),
    gamification: copyJsonValue(state.gamification ?? createGamificationState()),
    skills: copyJsonValue(state.skills ?? createSkillsState()),
    errorQueue: Array.isArray(state.errorQueue) ? copyJsonValue(state.errorQueue) : [],
    examHistory: Array.isArray(state.examHistory) ? copyJsonValue(state.examHistory) : [],
    reviewQueue: Array.isArray(state.reviewQueue) ? copyJsonValue(state.reviewQueue) : [],
    pendingNotifications: Array.isArray(state.pendingNotifications) ? copyJsonValue(state.pendingNotifications) : [],
    parentPinnedTopics: normalizePinnedTopics(state.parent?.pinnedTopics),
  };
  if (Object.prototype.hasOwnProperty.call(state, 'activeExam') && state.activeExam) {
    slot.activeExam = copyJsonValue(state.activeExam);
  }
  state.profiles[activeId] = slot;
  return slot;
}

export function createDefaultState(now = new Date(), profileName = 'Ученик') {
  const date = asDate(now);
  const slot = createProfileSlot('default', profileName, date);
  const state = {
    schemaVersion: SCHEMA_VERSION,
    activeProfileId: 'default',
    profiles: { default: slot },
    profile: copyJsonValue(slot.profile),
    gamification: copyJsonValue(slot.gamification),
    skills: copyJsonValue(slot.skills),
    errorQueue: [],
    examHistory: [],
    settings: createDefaultSettings(),
    parent: createDefaultParent(),
    reviewQueue: [],
    pendingNotifications: [],
  };
  return state;
}

export function createProfileState(name = 'Ученик', now = new Date()) {
  const state = createDefaultState(now, name);
  state.profile = createProfile(name, now);
  state.profiles.default.profile = copyJsonValue(state.profile);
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
  if (typeof taskId !== 'string' || !isValidTaskId(taskId)) return null;
  const parsed = parseTaskId(taskId);
  const subject = validSubject(entry.subject ?? generated.subject) ?? parsed?.subject ?? null;
  const number = Number.isInteger(entry.number)
    ? entry.number
    : (Number.isInteger(generated.taskNumber) ? generated.taskNumber : parsed?.number);
  const maxTaskNumber = subject ? (getSubject(subject)?.maxTaskNumber ?? 0) : 0;
  const seed = Number.isFinite(entry.seed) ? entry.seed : generated.seed;
  if (!Number.isInteger(number) || number < 1 || (maxTaskNumber > 0 && number > maxTaskNumber) || !Number.isFinite(seed)) {
    return null;
  }
  const normalized = {
    taskId,
    number,
    title: typeof entry.title === 'string' ? entry.title : '',
    maxPoints: Number.isInteger(entry.maxPoints) && entry.maxPoints > 0 ? entry.maxPoints : 1,
    seed,
    difficulty: [1, 2, 3].includes(entry.difficulty) ? entry.difficulty : 2,
    subType: typeof entry.subType === 'string' ? entry.subType : '',
  };
  const part = validPart(entry.part ?? generated.part, subject);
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

function inferSubject(entry) {
  const perTask = isObject(entry?.perTask) ? Object.keys(entry.perTask) : [];
  const tasks = Array.isArray(entry?.tasks)
    ? entry.tasks.map((task) => task?.taskId ?? task?.task?.id).filter(Boolean)
    : [];
  for (const taskId of [...perTask, ...tasks]) {
    const detected = subjectFromTaskId(taskId);
    if (detected) return detected;
  }
  return getSubjectIds()[0] ?? 'math';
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
  const subject = validSubject(raw.subject) ?? inferSubject({ tasks });
  const part = validPart(raw.part, subject);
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

function normalizePerTask(perTask, allowNull) {
  if (!isObject(perTask)) return {};
  return Object.fromEntries(Object.entries(perTask)
    .filter(([taskId, score]) => isValidTaskId(taskId)
      && ((Number.isFinite(score) && score >= 0) || (allowNull && score === null)))
    .map(([taskId, score]) => [taskId, score === null ? null : score]));
}

function defaultMaxScore(subject, part) {
  return getSubject(subject)?.defaultMaxScore(part) ?? 0;
}

function normalizeExamHistoryEntry(entry, now = new Date()) {
  if (!isObject(entry)) return null;
  const date = dateString(entry.date, asDate(now).toISOString());
  const status = validStatus(entry.status) ?? 'graded';
  const subject = validSubject(entry.subject) ?? inferSubject(entry);
  const part = validPart(entry.part, subject);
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
  delete settings.enabledSubjects;
  settings.activeSubject = validSubject(settings.activeSubject) ?? defaults.activeSubject;
  settings.ttsVoice = typeof source.ttsVoice === 'string' ? source.ttsVoice : defaults.ttsVoice;
  settings.ttsRate = Number.isFinite(source.ttsRate) && source.ttsRate > 0 ? source.ttsRate : defaults.ttsRate;
  settings.ttsPauseSec = Number.isFinite(source.ttsPauseSec) && source.ttsPauseSec >= 0
    ? source.ttsPauseSec
    : defaults.ttsPauseSec;
  settings.lastBackupAt = typeof source.lastBackupAt === 'string'
    && !Number.isNaN(new Date(source.lastBackupAt).getTime())
    ? new Date(source.lastBackupAt).toISOString()
    : null;
  settings.backupReminderSnoozedUntil = typeof source.backupReminderSnoozedUntil === 'string'
    && !Number.isNaN(new Date(source.backupReminderSnoozedUntil).getTime())
    ? new Date(source.backupReminderSnoozedUntil).toISOString()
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
  parent.pinnedTopics = normalizePinnedTopics(source.pinnedTopics);
  return parent;
}

function normalizeReviewQueue(raw, now) {
  if (!Array.isArray(raw)) return [];
  const createdAtFallback = asDate(now).toISOString();
  const ids = new Set();
  const normalized = raw.map((entry, index) => {
    if (!isObject(entry) || !isValidTaskId(entry.taskId)) return null;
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
  return pruneResolvedReviews(normalized);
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

function normalizeProfileSlot(rawSlot, id, now, legacyClearedCount = undefined) {
  const source = isObject(rawSlot) ? rawSlot : {};
  const defaults = createSkillsState();
  const sourceQueue = Array.isArray(source.errorQueue) ? source.errorQueue : [];
  const errorQueue = sourceQueue
    .filter((entry) => entry && isValidTaskId(entry.taskId))
    .map((entry) => normalizeErrorQueueEntry(entry));
  const sourceHistory = Array.isArray(source.examHistory) ? source.examHistory : [];
  const examHistory = sourceHistory.map((entry) => normalizeExamHistoryEntry(entry, now)).filter(Boolean);
  const gamification = normalizeGamificationState(source.gamification, now);
  const rawGame = isObject(source.gamification) ? source.gamification : {};
  if (rawGame.errorQueueClearedCount === undefined
    && Number.isInteger(legacyClearedCount) && legacyClearedCount >= 0) {
    gamification.errorQueueClearedCount = legacyClearedCount;
  }
  const slot = {
    id,
    profile: normalizeProfile(source.profile, now),
    gamification,
    skills: normalizeSkillsState(source.skills ?? defaults),
    errorQueue,
    examHistory,
    reviewQueue: normalizeReviewQueue(source.reviewQueue, now),
    pendingNotifications: normalizePendingNotifications(source.pendingNotifications, now),
    parentPinnedTopics: normalizePinnedTopics(source.parentPinnedTopics),
  };
  if (Object.prototype.hasOwnProperty.call(source, 'activeExam')) {
    const normalizedExam = normalizeActiveExam(source.activeExam);
    if (normalizedExam) {
      slot.activeExam = normalizedExam;
    } else if (source.activeExam === null) {
      slot.activeExam = null;
    }
  }
  return slot;
}

export function normalizeState(raw, now = new Date()) {
  if (!isObject(raw)) {
    throw new TypeError('Сохранение должно быть объектом.');
  }
  const migrated = migrateState(raw, now);
  const parent = normalizeParent(migrated.parent);
  const legacyClearedCount = migrated.errorQueueClearedCount;
  const normalizedProfiles = {};

  if (isObject(migrated.profiles)) {
    for (const [profileId, slotRaw] of Object.entries(migrated.profiles)) {
      if (typeof profileId !== 'string' || !profileId.trim()) continue;
      normalizedProfiles[profileId] = normalizeProfileSlot(
        slotRaw,
        profileId,
        now,
        profileId === migrated.activeProfileId ? legacyClearedCount : undefined,
      );
    }
  }

  let profileIds = Object.keys(normalizedProfiles);
  if (profileIds.length === 0) {
    normalizedProfiles.default = normalizeProfileSlot({
      id: 'default',
      profile: migrated.profile,
      gamification: migrated.gamification,
      skills: migrated.skills,
      errorQueue: migrated.errorQueue,
      examHistory: migrated.examHistory,
      reviewQueue: migrated.reviewQueue,
      pendingNotifications: migrated.pendingNotifications,
      activeExam: migrated.activeExam,
      parentPinnedTopics: parent.pinnedTopics,
    }, 'default', now, legacyClearedCount);
    profileIds = ['default'];
  }

  const activeProfileId = profileIds.includes(migrated.activeProfileId)
    ? migrated.activeProfileId
    : profileIds[0];
  const activeSlot = normalizedProfiles[activeProfileId];

  const normalized = {
    ...migrated,
    schemaVersion: SCHEMA_VERSION,
    activeProfileId,
    profiles: normalizedProfiles,
    settings: normalizeSettings(migrated.settings),
    parent,
  };
  projectActiveProfileToRoot(normalized, activeSlot);
  if (Object.prototype.hasOwnProperty.call(migrated, 'activeExam') && activeSlot.activeExam === null) {
    normalized.activeExam = null;
  }
  return normalized;
}

export function listProfiles(state) {
  if (!isObject(state)) return [];
  const activeId = typeof state.activeProfileId === 'string' && state.activeProfileId
    ? state.activeProfileId
    : 'default';
  const profiles = isObject(state.profiles) ? state.profiles : {};
  const entries = Object.entries(profiles);
  if (entries.length === 0) {
    return [{
      id: activeId,
      name: state.profile?.name ?? 'Ученик',
      createdAt: state.profile?.createdAt ?? null,
      isActive: true,
      avatar: copyJsonValue(state.profile?.avatar ?? createProfile().avatar),
      xp: Number(state.gamification?.xp) || 0,
      stars: Number(state.gamification?.stars) || 0,
    }];
  }
  return entries.map(([id, slot]) => {
    const isActive = id === activeId;
    const profile = isActive && isObject(state.profile) ? state.profile : slot?.profile;
    const gamification = isActive && isObject(state.gamification) ? state.gamification : slot?.gamification;
    return {
      id,
      name: profile?.name ?? 'Ученик',
      createdAt: profile?.createdAt ?? null,
      isActive,
      avatar: copyJsonValue(profile?.avatar ?? createProfile().avatar),
      xp: Number(gamification?.xp) || 0,
      stars: Number(gamification?.stars) || 0,
    };
  });
}

function nextProfileId(profiles) {
  let index = 1;
  while (Object.prototype.hasOwnProperty.call(profiles, `profile_${index}`)) {
    index += 1;
  }
  return `profile_${index}`;
}

export function createAdditionalProfile(state, name, now = new Date()) {
  if (!isObject(state)) {
    throw new TypeError('Для создания профиля нужно состояние.');
  }
  const profileName = String(name ?? '').trim();
  if (!profileName) {
    throw new Error('Имя профиля не может быть пустым.');
  }
  syncRootProfileToSlot(state);
  const id = nextProfileId(state.profiles);
  const slot = createProfileSlot(id, profileName, now);
  state.profiles[id] = slot;
  return {
    id,
    name: slot.profile.name,
    createdAt: slot.profile.createdAt,
    isActive: false,
    avatar: copyJsonValue(slot.profile.avatar),
    xp: 0,
    stars: 0,
  };
}

export function switchProfile(state, profileId, now = new Date()) {
  if (!isObject(state)) {
    throw new TypeError('Для переключения профиля нужно состояние.');
  }
  syncRootProfileToSlot(state);
  if (!isObject(state.profiles) || !Object.prototype.hasOwnProperty.call(state.profiles, profileId)) {
    throw new Error(`Профиль «${profileId}» не найден.`);
  }
  const nextSlot = state.profiles[profileId];
  state.activeProfileId = profileId;
  const normalizedSlot = normalizeProfileSlot(nextSlot, profileId, now);
  state.profiles[profileId] = normalizedSlot;
  projectActiveProfileToRoot(state, normalizedSlot);
  return state;
}

export function deleteProfile(state, profileId) {
  if (!isObject(state)) {
    throw new TypeError('Для удаления профиля нужно состояние.');
  }
  syncRootProfileToSlot(state);
  const ids = Object.keys(state.profiles);
  if (!Object.prototype.hasOwnProperty.call(state.profiles, profileId)) {
    throw new Error(`Профиль «${profileId}» не найден.`);
  }
  if (ids.length <= 1) {
    throw new Error('Нельзя удалить единственный профиль.');
  }
  if (state.activeProfileId === profileId) {
    throw new Error('Нельзя удалить активный профиль. Сначала переключитесь на другой профиль.');
  }
  delete state.profiles[profileId];
  return true;
}

function clearScratchpadKeys(storage) {
  if (!storage || typeof storage.removeItem !== 'function') return;
  try {
    const keysToRemove = [];
    if (typeof storage.keys === 'function') {
      for (const key of storage.keys()) {
        if (typeof key === 'string' && key.startsWith(SCRATCHPAD_STORAGE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
    } else if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (typeof key === 'string' && key.startsWith(SCRATCHPAD_STORAGE_PREFIX)) {
          keysToRemove.push(key);
        }
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Игнорируем недоступность storage при очистке черновиков.
  }
}

export function resetActiveProfileProgress(state, now = new Date(), storage = getDefaultStorage()) {
  if (!isObject(state)) {
    throw new TypeError('Для сброса прогресса нужно состояние.');
  }
  const date = asDate(now);
  const existingProfile = isObject(state.profile) ? state.profile : createProfile('Ученик', date);
  const keptAvatar = createProfile(existingProfile.name, existingProfile.createdAt ?? date).avatar;
  state.profile = {
    name: String(existingProfile.name ?? '').trim() || 'Ученик',
    createdAt: typeof existingProfile.createdAt === 'string' && !Number.isNaN(new Date(existingProfile.createdAt).getTime())
      ? new Date(existingProfile.createdAt).toISOString()
      : date.toISOString(),
    avatar: keptAvatar,
  };
  state.gamification = createGamificationState(date);
  state.skills = createSkillsState();
  state.errorQueue = [];
  state.examHistory = [];
  state.reviewQueue = [];
  state.pendingNotifications = [];
  delete state.activeExam;
  if (!isObject(state.parent)) {
    state.parent = createDefaultParent();
  }
  state.parent.pinnedTopics = [];
  syncRootProfileToSlot(state);
  clearScratchpadKeys(storage);
  return state;
}

export function getCorruptedBackup(storage = getDefaultStorage()) {
  try {
    return storage?.getItem?.(CORRUPTED_BACKUP_KEY) ?? null;
  } catch {
    return null;
  }
}

export function clearCorruptedBackup(storage = getDefaultStorage()) {
  try {
    storage?.removeItem?.(CORRUPTED_BACKUP_KEY);
  } catch {
    // Игнорируем ошибку очистки резервной копии.
  }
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

export function loadStateDetailed(storage = getDefaultStorage(), now = new Date()) {
  let raw = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch (error) {
    return {
      state: createDefaultState(now),
      recoveredFromError: true,
      error,
      corruptedRaw: null,
    };
  }
  if (!raw) {
    return {
      state: createDefaultState(now),
      recoveredFromError: false,
      error: null,
      corruptedRaw: null,
    };
  }
  try {
    return {
      state: parseState(raw, now),
      recoveredFromError: false,
      error: null,
      corruptedRaw: null,
    };
  } catch (error) {
    try {
      storage.setItem(CORRUPTED_BACKUP_KEY, raw);
    } catch {
      // Не падаем, если хранилище переполнено.
    }
    return {
      state: createDefaultState(now),
      recoveredFromError: true,
      error,
      corruptedRaw: raw,
    };
  }
}

export function loadState(storage = getDefaultStorage(), now = new Date()) {
  return loadStateDetailed(storage, now).state;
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
  syncRootProfileToSlot(state);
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
  syncRootProfileToSlot(state);
  return state;
}

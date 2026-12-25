import { normalizeSkillsState } from './mastery.js';
import { DEFAULT_PIN_HASH } from './parent-store.js';
import {
  getSubject,
  getSubjectIds,
  getSubjects,
  hasSubject,
  isValidTaskId,
  subjectFromTaskId,
} from '../engine/subject-registry.js';

export { DEFAULT_PIN_HASH };

const PROFILE_ROOT_FIELDS = [
  'profile',
  'gamification',
  'skills',
  'errorQueue',
  'examHistory',
  'reviewQueue',
  'pendingNotifications',
  'activeExam',
];

export function createDefaultSettings() {
  return {
    activeSubject: getSubjectIds()[0] ?? 'math',
    ttsVoice: '',
    ttsRate: 0.85,
    ttsPauseSec: 5,
    lastBackupAt: null,
    backupReminderSnoozedUntil: null,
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

function inferSubject(entry) {
  const taskIds = [
    ...(entry?.perTask && typeof entry.perTask === 'object' && !Array.isArray(entry.perTask)
      ? Object.keys(entry.perTask)
      : []),
    ...(Array.isArray(entry?.tasks)
      ? entry.tasks.map((task) => task?.taskId ?? task?.task?.id).filter(Boolean)
      : []),
  ];
  for (const taskId of taskIds) {
    const detected = subjectFromTaskId(taskId);
    if (detected) return detected;
  }
  return getSubjectIds()[0] ?? 'math';
}

function migrateExamEntry(entry, version) {
  if (!isObject(entry)) return cloneValue(entry);
  const migrated = cloneValue(entry);
  const fallbackSubject = version === 1 ? (getSubjectIds()[0] ?? 'math') : inferSubject(migrated);
  migrated.subject = validSubject(migrated.subject) ?? fallbackSubject;
  migrated.part = validPart(migrated.part, migrated.subject);
  migrated.status = validStatus(migrated.status) ?? 'graded';
  if (migrated.variantId === undefined) migrated.variantId = null;
  return migrated;
}

function migrateSettings(raw) {
  const source = isObject(raw) ? raw : {};
  const defaults = createDefaultSettings();
  const settings = { ...defaults, ...cloneValue(source) };
  delete settings.enabledSubjects;
  settings.activeSubject = validSubject(settings.activeSubject) ?? defaults.activeSubject;
  return settings;
}

function migratePinnedTopics(values) {
  return Array.isArray(values)
    ? [...new Set(values.filter((taskId) => isValidTaskId(taskId)))].slice(0, 3)
    : [];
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
  parent.pinnedTopics = migratePinnedTopics(source.pinnedTopics);
  return parent;
}

function migrateProfileSlot(slotRaw, id, version) {
  const source = isObject(slotRaw) ? slotRaw : {};
  const slot = {
    id,
    profile: cloneValue(source.profile),
    gamification: cloneValue(source.gamification),
    skills: normalizeSkillsState(source.skills ?? {}),
    errorQueue: Array.isArray(source.errorQueue) ? cloneValue(source.errorQueue) : [],
    examHistory: Array.isArray(source.examHistory)
      ? source.examHistory.map((entry) => migrateExamEntry(entry, version))
      : [],
    reviewQueue: Array.isArray(source.reviewQueue) ? cloneValue(source.reviewQueue) : [],
    pendingNotifications: Array.isArray(source.pendingNotifications)
      ? cloneValue(source.pendingNotifications)
      : [],
    parentPinnedTopics: migratePinnedTopics(source.parentPinnedTopics),
  };
  if (isObject(source.activeExam)) {
    const activeExam = cloneValue(source.activeExam);
    const subject = validSubject(activeExam.subject) ?? inferSubject(activeExam);
    if (version !== 2 && version !== 3) {
      activeExam.subject = subject;
      activeExam.part = validPart(activeExam.part, subject);
    } else if (activeExam.part !== undefined) {
      activeExam.part = validPart(activeExam.part, validSubject(activeExam.subject));
    }
    slot.activeExam = activeExam;
  } else if (Object.prototype.hasOwnProperty.call(source, 'activeExam')) {
    slot.activeExam = null;
  }
  return slot;
}

function hasAnyRootProfileField(raw) {
  if (!isObject(raw)) return false;
  return PROFILE_ROOT_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(raw, field))
    || (isObject(raw.parent) && Object.prototype.hasOwnProperty.call(raw.parent, 'pinnedTopics'));
}

export function migrateState(raw, now = new Date()) {
  if (!isObject(raw)) {
    throw new TypeError('Сохранение должно быть объектом.');
  }
  const version = raw.schemaVersion;
  if (version !== undefined && version !== 1 && version !== 2 && version !== 3) {
    throw new Error('Неподдерживаемая версия сохранения.');
  }
  const effectiveVersion = version ?? 1;
  const migrated = cloneValue(raw);
  migrated.schemaVersion = 3;
  migrated.settings = migrateSettings(raw.settings);
  migrated.parent = migrateParent(raw.parent);

  const hasProfilesMap = isObject(raw.profiles) && Object.keys(raw.profiles).length > 0;
  const migratedProfiles = {};

  if (hasProfilesMap) {
    for (const [profileId, slotRaw] of Object.entries(raw.profiles)) {
      if (typeof profileId !== 'string' || !profileId.trim()) continue;
      migratedProfiles[profileId] = migrateProfileSlot(slotRaw, profileId, effectiveVersion);
    }
  }

  const profileIds = Object.keys(migratedProfiles);
  let activeProfileId = typeof raw.activeProfileId === 'string' && profileIds.includes(raw.activeProfileId)
    ? raw.activeProfileId
    : (profileIds[0] ?? 'default');

  if (profileIds.length === 0) {
    activeProfileId = 'default';
    migratedProfiles.default = migrateProfileSlot({
      id: 'default',
      profile: raw.profile,
      gamification: raw.gamification,
      skills: raw.skills,
      errorQueue: raw.errorQueue,
      examHistory: raw.examHistory,
      reviewQueue: raw.reviewQueue,
      pendingNotifications: raw.pendingNotifications,
      activeExam: raw.activeExam,
      parentPinnedTopics: migrated.parent.pinnedTopics,
    }, 'default', effectiveVersion);
  } else if (hasAnyRootProfileField(raw)) {
    const existing = migratedProfiles[activeProfileId] ?? {};
    const mergedRoot = {
      id: activeProfileId,
      profile: Object.prototype.hasOwnProperty.call(raw, 'profile') ? raw.profile : existing.profile,
      gamification: Object.prototype.hasOwnProperty.call(raw, 'gamification') ? raw.gamification : existing.gamification,
      skills: Object.prototype.hasOwnProperty.call(raw, 'skills') ? raw.skills : existing.skills,
      errorQueue: Object.prototype.hasOwnProperty.call(raw, 'errorQueue') ? raw.errorQueue : existing.errorQueue,
      examHistory: Object.prototype.hasOwnProperty.call(raw, 'examHistory') ? raw.examHistory : existing.examHistory,
      reviewQueue: Object.prototype.hasOwnProperty.call(raw, 'reviewQueue') ? raw.reviewQueue : existing.reviewQueue,
      pendingNotifications: Object.prototype.hasOwnProperty.call(raw, 'pendingNotifications')
        ? raw.pendingNotifications
        : existing.pendingNotifications,
      parentPinnedTopics: isObject(raw.parent) && Object.prototype.hasOwnProperty.call(raw.parent, 'pinnedTopics')
        ? migrated.parent.pinnedTopics
        : existing.parentPinnedTopics,
    };
    if (Object.prototype.hasOwnProperty.call(raw, 'activeExam')) {
      mergedRoot.activeExam = raw.activeExam;
    } else if (Object.prototype.hasOwnProperty.call(existing, 'activeExam')) {
      mergedRoot.activeExam = existing.activeExam;
    }
    migratedProfiles[activeProfileId] = migrateProfileSlot(mergedRoot, activeProfileId, effectiveVersion);
  }

  const activeSlot = migratedProfiles[activeProfileId];
  migrated.activeProfileId = activeProfileId;
  migrated.profiles = migratedProfiles;
  migrated.profile = cloneValue(activeSlot.profile);
  migrated.gamification = cloneValue(activeSlot.gamification);
  migrated.skills = cloneValue(activeSlot.skills);
  migrated.errorQueue = cloneValue(activeSlot.errorQueue);
  migrated.examHistory = cloneValue(activeSlot.examHistory);
  migrated.reviewQueue = cloneValue(activeSlot.reviewQueue);
  migrated.pendingNotifications = cloneValue(activeSlot.pendingNotifications);
  migrated.parent.pinnedTopics = cloneValue(activeSlot.parentPinnedTopics);

  if (Object.prototype.hasOwnProperty.call(activeSlot, 'activeExam')) {
    migrated.activeExam = cloneValue(activeSlot.activeExam);
  } else {
    delete migrated.activeExam;
  }

  return migrated;
}

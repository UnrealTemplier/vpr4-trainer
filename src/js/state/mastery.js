import { daysBetween, toDateKey } from './gamification.js';
import { getAllTaskIds, isValidTaskId } from '../engine/subject-registry.js';

export const SPACED_REPETITION_DAYS = Object.freeze({
  2: 7,
  3: 14,
  4: 21,
});
export const MAX_SPACED_RECOMMENDATIONS = 3;

export const MASTERY_LEVELS = Object.freeze([
  { level: 0, name: 'Не начато', color: 'gray' },
  { level: 1, name: 'Знакомство', color: 'light-blue' },
  { level: 2, name: 'Практика', color: 'blue' },
  { level: 3, name: 'Уверенно', color: 'purple' },
  { level: 4, name: 'Мастер ВПР', color: 'gold' },
]);

const DAY_MS = 24 * 60 * 60 * 1000;
// Тепловая карта показывает до 10 попыток, а расчёт мастерства использует последние 5.
const RECENT_HISTORY_LIMIT = 10;

function nonNegativeInteger(value, fallback = 0) {
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}

function assertTaskId(taskId) {
  if (!isValidTaskId(taskId)) {
    throw new RangeError(`Неизвестное задание: ${taskId}.`);
  }
}

function toIsoDate(value) {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${value}T00:00:00Z`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректная дата исправления ошибки.');
  }
  return date.toISOString();
}

function dateTimestamp(value) {
  return new Date(toIsoDate(value)).getTime();
}

export function createSkillState() {
  return {
    masteryLevel: 0,
    attempts: 0,
    correct: 0,
    recentHistory: [],
    recentDetails: [],
    lastPracticed: null,
    needsReview: false,
    noHintStreak: 0,
    controlStreak: 0,
    examMastered: false,
  };
}

export function createSkillsState() {
  return Object.fromEntries(getAllTaskIds().map((taskId) => [taskId, createSkillState()]));
}

function normalizeRecentDetails(rawDetails, history) {
  if (Array.isArray(rawDetails) && rawDetails.length > 0) {
    return rawDetails.slice(-5).map((detail) => ({
      correct: Boolean(detail?.correct ?? detail?.isCorrect),
      hintsUsed: nonNegativeInteger(detail?.hintsUsed ?? detail?.usedHints),
      fullAnswerShown: Boolean(detail?.fullAnswerShown),
    }));
  }
  return history.slice(-5).map((correct) => ({
    correct: Boolean(correct),
    hintsUsed: 0,
    fullAnswerShown: false,
  }));
}

export function normalizeSkillState(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const history = Array.isArray(source.recentHistory)
    ? source.recentHistory.slice(-RECENT_HISTORY_LIMIT).map((value) => (value ? 1 : 0))
    : [];
  const skill = {
    masteryLevel: 0,
    attempts: nonNegativeInteger(source.attempts),
    correct: nonNegativeInteger(source.correct),
    recentHistory: history,
    recentDetails: normalizeRecentDetails(source.recentDetails, history),
    lastPracticed: typeof source.lastPracticed === 'string' ? source.lastPracticed : null,
    needsReview: Boolean(source.needsReview),
    noHintStreak: nonNegativeInteger(source.noHintStreak),
    controlStreak: nonNegativeInteger(source.controlStreak),
    examMastered: Boolean(source.examMastered),
  };
  const calculated = calculateMasteryLevel(skill);
  skill.masteryLevel = Number.isInteger(source.masteryLevel) && source.masteryLevel >= 0 && source.masteryLevel <= 4
    ? source.masteryLevel
    : calculated;
  return skill;
}

export function normalizeSkillsState(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return Object.fromEntries(getAllTaskIds().map((taskId) => [taskId, normalizeSkillState(source[taskId])]));
}

export function getSkill(state, taskId) {
  assertTaskId(taskId);
  if (!state.skills || typeof state.skills !== 'object') {
    state.skills = createSkillsState();
  }
  if (!state.skills[taskId]) {
    state.skills[taskId] = createSkillState();
  }
  return state.skills[taskId];
}

export function getMasteryLabel(level) {
  return MASTERY_LEVELS.find((item) => item.level === level)?.name ?? MASTERY_LEVELS[0].name;
}

export function calculateMasteryLevel(skill) {
  if (!skill || nonNegativeInteger(skill.attempts) === 0) {
    return 0;
  }
  let level = nonNegativeInteger(skill.correct) >= 3 ? 1 : 0;
  const history = Array.isArray(skill.recentHistory) ? skill.recentHistory.slice(-5) : [];
  const details = Array.isArray(skill.recentDetails) ? skill.recentDetails.slice(-5) : [];
  if (level >= 1 && history.length === 5) {
    const correctCount = history.filter(Boolean).length;
    const withoutFullAnswer = details.filter((detail) => detail.correct && !detail.fullAnswerShown).length;
    if (correctCount / history.length > 0.7 && withoutFullAnswer >= 3) {
      level = 2;
    }
  }
  if (level >= 2 && nonNegativeInteger(skill.noHintStreak) >= 4) {
    level = 3;
  }
  if (level >= 3 && (skill.examMastered || nonNegativeInteger(skill.controlStreak) >= 5)) {
    level = 4;
  }
  return level;
}

function raiseMasteryIfEarned(skill) {
  const calculated = calculateMasteryLevel(skill);
  if (calculated > skill.masteryLevel) {
    skill.masteryLevel = calculated;
  }
}

function applyResult(skill, result) {
  const correct = result.correct === true || result.isCorrect === true;
  const hintsUsed = nonNegativeInteger(result.hintsUsed ?? result.usedHints);
  const fullAnswerShown = Boolean(result.fullAnswerShown);
  const maxPoints = Number.isInteger(result.maxPoints) && result.maxPoints > 0 ? result.maxPoints : 1;
  const score = Number.isInteger(result.score) ? result.score : (correct ? maxPoints : 0);
  const fullScore = result.fullScore === true || (correct && score >= maxPoints);
  const day = toDateKey(result.date ?? result.now ?? new Date());
  skill.attempts += 1;
  if (correct) {
    skill.correct += 1;
  }
  skill.recentHistory = [...(skill.recentHistory ?? []), correct ? 1 : 0].slice(-RECENT_HISTORY_LIMIT);
  skill.recentDetails = [
    ...(skill.recentDetails ?? []),
    { correct, hintsUsed, fullAnswerShown },
  ].slice(-5);
  skill.lastPracticed = day;
  skill.noHintStreak = correct && hintsUsed === 0 ? nonNegativeInteger(skill.noHintStreak) + 1 : 0;
  skill.controlStreak = correct && !fullAnswerShown ? nonNegativeInteger(skill.controlStreak) + 1 : 0;
  return { correct, fullScore, hintsUsed, fullAnswerShown, day };
}

export function normalizeErrorQueueEntry(entry = {}) {
  const source = entry && typeof entry === 'object' ? entry : {};
  return {
    taskId: isValidTaskId(source.taskId) ? source.taskId : 'math_01',
    seed: Number.isFinite(source.seed) ? source.seed : 0,
    subType: typeof source.subType === 'string' ? source.subType : '',
    failedAt: typeof source.failedAt === 'string' ? source.failedAt : toDateKey(new Date()),
    fixesCount: nonNegativeInteger(source.fixesCount),
    lastFixAt: typeof source.lastFixAt === 'string' ? source.lastFixAt : null,
    lastSessionId: typeof source.lastSessionId === 'string' ? source.lastSessionId : null,
  };
}

export function upsertErrorQueue(state, entry) {
  if (!Array.isArray(state.errorQueue)) {
    state.errorQueue = [];
  }
  const normalized = normalizeErrorQueueEntry(entry);
  assertTaskId(normalized.taskId);
  const index = state.errorQueue.findIndex((item) => item.taskId === normalized.taskId);
  if (index === -1) {
    state.errorQueue.push(normalized);
  } else {
    state.errorQueue[index] = normalized;
  }
  getSkill(state, normalized.taskId).needsReview = true;
  return normalized;
}

export function addErrorToQueue(state, taskId, details = {}) {
  return upsertErrorQueue(state, { ...details, taskId });
}

export function recordErrorFixDetailed(state, taskId, result = {}) {
  assertTaskId(taskId);
  if (!Array.isArray(state.errorQueue)) {
    state.errorQueue = [];
  }
  const entry = state.errorQueue.find((item) => item.taskId === taskId);
  if (!entry) {
    return { inQueue: false, status: 'not_in_queue', cleared: false, fixesCount: 0 };
  }
  const correct = result.correct !== false && result.isCorrect !== false;
  const sessionId = String(result.sessionId ?? 'default-session');
  const dateValue = result.date ?? result.now ?? new Date();
  const day = toDateKey(dateValue);
  if (!correct) {
    entry.fixesCount = 0;
    entry.lastFixAt = null;
    entry.lastSessionId = null;
    entry.failedAt = day;
    getSkill(state, taskId).needsReview = true;
    return { inQueue: true, status: 'reset', cleared: false, fixesCount: 0 };
  }
  if (!entry.lastFixAt) {
    entry.fixesCount = 1;
    entry.lastFixAt = day;
    entry.lastSessionId = sessionId;
    return { inQueue: true, status: 'first_fix', cleared: false, fixesCount: 1 };
  }
  const lastDay = toDateKey(entry.lastFixAt);
  if (sessionId !== entry.lastSessionId && day > lastDay) {
    entry.fixesCount = nonNegativeInteger(entry.fixesCount, 1) + 1;
    entry.lastFixAt = day;
    entry.lastSessionId = sessionId;
    if (entry.fixesCount >= 2) {
      state.errorQueue = state.errorQueue.filter((item) => item.taskId !== taskId);
      const skill = getSkill(state, taskId);
      skill.needsReview = !state.errorQueue.some((item) => item.taskId === taskId);
      if (state.gamification && typeof state.gamification === 'object') {
        state.gamification.errorQueueClearedCount = nonNegativeInteger(state.gamification.errorQueueClearedCount) + 1;
      }
      return { inQueue: true, status: 'cleared', cleared: true, fixesCount: 2 };
    }
    return { inQueue: true, status: 'first_fix', cleared: false, fixesCount: entry.fixesCount };
  }
  return {
    inQueue: true,
    status: 'already_fixed_today',
    cleared: false,
    fixesCount: nonNegativeInteger(entry.fixesCount, 1),
  };
}

export function recordErrorFix(state, taskId, result = {}) {
  return recordErrorFixDetailed(state, taskId, result).cleared;
}

export function recordTrainingResult(state, taskId, result = {}) {
  assertTaskId(taskId);
  const skill = getSkill(state, taskId);
  const outcome = applyResult(skill, result);
  raiseMasteryIfEarned(skill);
  if (outcome.correct) {
    recordErrorFix(state, taskId, {
      correct: true,
      sessionId: result.sessionId,
      date: result.date ?? result.now,
    });
  }
  return skill;
}

export function recordExamResult(state, taskId, result = {}) {
  assertTaskId(taskId);
  const skill = getSkill(state, taskId);
  const previousLevel = skill.masteryLevel;
  const outcome = applyResult(skill, result);
  const hasError = !outcome.correct || !outcome.fullScore;
  if (hasError) {
    if (previousLevel === 4) {
      skill.masteryLevel = 3;
      skill.examMastered = false;
      skill.needsReview = true;
    } else if (previousLevel === 3) {
      skill.masteryLevel = 2;
      skill.noHintStreak = 0;
      skill.needsReview = true;
    } else {
      raiseMasteryIfEarned(skill);
    }
    upsertErrorQueue(state, {
      taskId,
      seed: result.seed ?? 0,
      subType: result.subType ?? '',
      failedAt: outcome.day,
      fixesCount: 0,
      lastFixAt: null,
      lastSessionId: null,
    });
  } else {
    if (previousLevel >= 3) {
      skill.examMastered = true;
      skill.masteryLevel = 4;
    } else {
      raiseMasteryIfEarned(skill);
    }
    recordErrorFix(state, taskId, {
      correct: true,
      sessionId: result.sessionId,
      date: result.date ?? result.now,
    });
  }
  return skill;
}

export function handleExamError(state, taskId, details = {}) {
  return recordExamResult(state, taskId, { ...details, correct: false, fullScore: false });
}

export function getRecommendationDetails(state, now = new Date()) {
  const details = new Map();
  if (Array.isArray(state.errorQueue)) {
    for (const entry of state.errorQueue) {
      details.set(entry.taskId, {
        taskId: entry.taskId,
        reason: 'error',
        seed: entry.seed,
        subType: entry.subType,
      });
    }
  }
  if (state.skills && typeof state.skills === 'object') {
    for (const taskId of getAllTaskIds()) {
      if (state.skills[taskId]?.needsReview && !details.has(taskId)) {
        details.set(taskId, { taskId, reason: 'review', seed: null, subType: '' });
      }
    }
    const pinnedSet = new Set(Array.isArray(state.parent?.pinnedTopics) ? state.parent.pinnedTopics : []);
    const todayKey = toDateKey(now);
    const spacedCandidates = [];
    for (const taskId of getAllTaskIds()) {
      if (details.has(taskId) || pinnedSet.has(taskId)) continue;
      const skill = state.skills[taskId];
      const level = Number(skill?.masteryLevel) || 0;
      const intervalDays = SPACED_REPETITION_DAYS[level];
      if (!intervalDays || !skill?.lastPracticed) continue;
      let daysSince = 0;
      try {
        daysSince = daysBetween(toDateKey(skill.lastPracticed), todayKey);
      } catch {
        continue;
      }
      if (daysSince >= intervalDays) {
        spacedCandidates.push({
          taskId,
          reason: 'spaced',
          seed: null,
          subType: '',
          daysSince,
        });
      }
    }
    spacedCandidates
      .sort((first, second) => second.daysSince - first.daysSince)
      .slice(0, MAX_SPACED_RECOMMENDATIONS)
      .forEach((item) => details.set(item.taskId, item));
  }
  return [...details.values()];
}

export function getRecommendations(state) {
  return getRecommendationDetails(state).map((item) => item.taskId);
}

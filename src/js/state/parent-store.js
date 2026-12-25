import {
  XP_REWARDS,
  awardXp,
  createGamificationState,
} from './gamification.js';
import {
  getSkill,
  recordExamResult,
} from './mastery.js';
import { calculateGrade } from '../engine/exam-builder.js';
import {
  getSubject,
  isValidTaskId,
  parseTaskId,
  subjectFromTaskId,
} from '../engine/subject-registry.js';

export const DEFAULT_PIN_HASH = '9af15b336e6a9619928537df30b2e6a2376569fcf9d7e773eccede65606529a0';
export const MAX_PINNED_TOPICS = 3;
export const MAX_RESOLVED_REVIEWS = 100;

const MANUAL_TASK_IDS = new Set(['rus_01', 'rus_06', 'rus_07', 'rus_08', 'rus_09', 'rus_15']);
const HYBRID_TASK_IDS = new Set(['rus_10']);

const SHA256_CONSTANTS = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
  0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
  0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
  0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

let parentUnlocked = false;

function rotateRight(value, amount) {
  return ((value >>> amount) | (value << (32 - amount))) >>> 0;
}

function utf8Bytes(value) {
  const text = String(value);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const bytes = [];
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return Uint8Array.from(bytes);
}

function sha256Bytes(bytes) {
  const bitLength = bytes.length * 8;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  const hash = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const words = new Uint32Array(64);

  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      words[index] = view.getUint32(offset + index * 4, false);
    }
    for (let index = 16; index < 64; index += 1) {
      const first = words[index - 15];
      const second = words[index - 2];
      const sigma0 = rotateRight(first, 7) ^ rotateRight(first, 18) ^ (first >>> 3);
      const sigma1 = rotateRight(second, 17) ^ rotateRight(second, 19) ^ (second >>> 10);
      words[index] = (words[index - 16] + sigma0 + words[index - 7] + sigma1) >>> 0;
    }

    let a = hash[0];
    let b = hash[1];
    let c = hash[2];
    let d = hash[3];
    let e = hash[4];
    let f = hash[5];
    let g = hash[6];
    let h = hash[7];

    for (let index = 0; index < 64; index += 1) {
      const sum1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
      const choose = (e & f) ^ (~e & g);
      const temporary1 = (h + sum1 + choose + SHA256_CONSTANTS[index] + words[index]) >>> 0;
      const sum0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const temporary2 = (sum0 + majority) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temporary1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temporary1 + temporary2) >>> 0;
    }

    hash[0] = (hash[0] + a) >>> 0;
    hash[1] = (hash[1] + b) >>> 0;
    hash[2] = (hash[2] + c) >>> 0;
    hash[3] = (hash[3] + d) >>> 0;
    hash[4] = (hash[4] + e) >>> 0;
    hash[5] = (hash[5] + f) >>> 0;
    hash[6] = (hash[6] + g) >>> 0;
    hash[7] = (hash[7] + h) >>> 0;
  }

  return [...hash].map((value) => value.toString(16).padStart(8, '0')).join('');
}

function normalizePin(pin) {
  const value = String(pin ?? '');
  if (!/^\d{4}$/.test(value)) {
    throw new RangeError('PIN-код должен состоять ровно из четырёх цифр.');
  }
  return value;
}

function isHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

function copyValue(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyValue);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyValue(item)]));
}

function isoDate(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Некорректная дата.');
  }
  return date.toISOString();
}

function makeId(prefix, now, collection) {
  const timestamp = new Date(isoDate(now)).getTime();
  let suffix = collection.length + 1;
  let id = `${prefix}_${timestamp}_${suffix}`;
  while (collection.some((item) => item?.id === id)) {
    suffix += 1;
    id = `${prefix}_${timestamp}_${suffix}`;
  }
  return id;
}

function isState(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function resolvePinArguments(first, second) {
  if (isState(first)) return { state: first, pin: second };
  if (isState(second)) return { state: second, pin: first };
  if (isHash(first)) return { hash: first.toLowerCase(), pin: second };
  if (isHash(second)) return { hash: second.toLowerCase(), pin: first };
  throw new TypeError('Переданы некорректные аргументы PIN-кода.');
}

export function hashPinFallback(pin) {
  return sha256Bytes(utf8Bytes(normalizePin(pin)));
}

export const hashPinSync = hashPinFallback;

export async function hashPin(pin) {
  const value = normalizePin(pin);
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof TextEncoder !== 'undefined') {
    try {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(value));
      return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch (error) {
      return hashPinFallback(value);
    }
  }
  return hashPinFallback(value);
}

export async function verifyPin(first, second) {
  const args = resolvePinArguments(first, second);
  const state = args.state;
  const expected = args.hash
    ?? (state?.parent?.pinConfigured === false ? DEFAULT_PIN_HASH : state?.parent?.pinHash)
    ?? DEFAULT_PIN_HASH;
  return (await hashPin(args.pin)) === String(expected).toLowerCase();
}

export async function setPin(first, second) {
  const args = resolvePinArguments(first, second);
  if (!args.state) {
    throw new TypeError('Для изменения PIN-кода нужно состояние.');
  }
  if (!args.state.parent || typeof args.state.parent !== 'object') {
    args.state.parent = {};
  }
  args.state.parent.pinHash = await hashPin(args.pin);
  args.state.parent.pinConfigured = true;
  lockParent();
  return args.state;
}

export function resetPin(state) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('Для сброса PIN-кода нужно состояние.');
  }
  if (!state.parent || typeof state.parent !== 'object') {
    state.parent = {};
  }
  state.parent.pinHash = DEFAULT_PIN_HASH;
  state.parent.pinConfigured = false;
  lockParent();
  return state;
}

export function isParentUnlocked() {
  return parentUnlocked;
}

export function unlockParent() {
  parentUnlocked = true;
  return parentUnlocked;
}

export function lockParent() {
  parentUnlocked = false;
  return parentUnlocked;
}

export function enqueueReviewItem(state, item, now = new Date()) {
  if (!state || typeof state !== 'object') {
    throw new TypeError('Для добавления проверки нужно состояние.');
  }
  const source = typeof item === 'string' ? { taskId: item } : item;
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new TypeError('Элемент очереди проверки должен быть объектом.');
  }
  const taskId = source.taskId ?? source.task?.taskId ?? source.task?.id;
  if (!isValidTaskId(taskId)) {
    throw new RangeError(`Неизвестное задание: ${taskId}.`);
  }
  if (!Array.isArray(state.reviewQueue)) {
    state.reviewQueue = [];
  }
  const createdAt = source.createdAt ? isoDate(source.createdAt) : isoDate(now);
  const examId = typeof source.examId === 'string' && source.examId ? source.examId : null;
  const id = typeof source.id === 'string' && source.id && !state.reviewQueue.some((entry) => entry?.id === source.id)
    ? source.id
    : makeId('rev', createdAt, state.reviewQueue);
  const entry = {
    ...copyValue(source),
    id,
    createdAt,
    source: typeof source.source === 'string' && source.source ? source.source : (examId ? 'exam' : 'training'),
    examId,
    taskId,
    variantId: typeof source.variantId === 'string' ? source.variantId : null,
    status: 'pending',
    studentSubmission: copyValue(source.studentSubmission ?? source.submission ?? {}),
    reviewResult: copyValue(source.reviewResult ?? null),
  };
  state.reviewQueue.push(entry);
  return entry;
}

export function getPendingReviews(state, filter = {}) {
  const criteria = typeof filter === 'string' ? { examId: filter } : filter;
  if (!Array.isArray(state?.reviewQueue)) return [];
  return state.reviewQueue.filter((entry) => entry?.status === 'pending'
    && (!criteria?.examId || entry.examId === criteria.examId)
    && (!criteria?.taskId || entry.taskId === criteria.taskId));
}

export function countPendingReviews(state, filter = {}) {
  return getPendingReviews(state, filter).length;
}

function reviewPoints(result) {
  if (typeof result === 'number' && Number.isFinite(result)) return result;
  if (typeof result === 'string' && result.trim() !== '' && Number.isFinite(Number(result))) {
    return Number(result);
  }
  if (!result || typeof result !== 'object') return null;
  for (const key of ['points', 'score', 'primaryScore', 'total']) {
    if (Number.isFinite(result[key])) return result[key];
  }
  if (Number.isFinite(result.k1) && Number.isFinite(result.k2)) return result.k1 + result.k2;
  const rubric = result.rubricScores;
  if (Array.isArray(rubric)) {
    const values = rubric.map((item) => (typeof item === 'object' ? item?.points ?? item?.score : item));
    if (values.length > 0 && values.every((value) => Number.isFinite(value))) {
      return values.reduce((sum, value) => sum + value, 0);
    }
  }
  if (rubric && typeof rubric === 'object') {
    const values = Object.values(rubric).map((item) => (typeof item === 'object' ? item?.points ?? item?.score : item));
    if (values.length > 0 && values.every((value) => Number.isFinite(value))) {
      return values.reduce((sum, value) => sum + value, 0);
    }
  }
  return null;
}

export function compactResolvedReviewEntry(entry) {
  if (!entry || typeof entry !== 'object' || entry.status !== 'resolved') {
    return entry;
  }
  if (entry.task && typeof entry.task === 'object' && !Array.isArray(entry.task)) {
    const task = entry.task;
    const taskId = entry.taskId ?? task.id ?? task.taskId ?? '';
    const promptSnippet = typeof task.promptSnippet === 'string'
      ? task.promptSnippet
      : (typeof task.prompt === 'string' ? task.prompt.slice(0, 160) : '');
    const compactTask = {
      id: task.id ?? task.taskId ?? taskId,
      subject: task.subject ?? subjectFromTaskId(taskId),
      taskNumber: Number.isInteger(task.taskNumber)
        ? task.taskNumber
        : (parseTaskId(taskId)?.number ?? null),
      title: typeof task.title === 'string' ? task.title : '',
      variantId: task.variantId ?? entry.variantId ?? null,
      maxPoints: Number.isInteger(task.maxPoints) ? task.maxPoints : null,
      promptSnippet,
    };
    if (task.rubric !== undefined) {
      compactTask.rubric = copyValue(task.rubric);
    }
    entry.task = compactTask;
  }
  return entry;
}

export function pruneResolvedReviews(reviewQueue, maxResolved = MAX_RESOLVED_REVIEWS) {
  if (!Array.isArray(reviewQueue)) return [];
  const limit = Number.isInteger(maxResolved) && maxResolved >= 0 ? maxResolved : MAX_RESOLVED_REVIEWS;
  const resolvedEntries = [];
  for (let index = 0; index < reviewQueue.length; index += 1) {
    const entry = reviewQueue[index];
    if (entry?.status === 'resolved') {
      compactResolvedReviewEntry(entry);
      const timeValue = Date.parse(entry.resolvedAt ?? entry.createdAt ?? '');
      resolvedEntries.push({
        index,
        timestamp: Number.isFinite(timeValue) ? timeValue : 0,
      });
    }
  }
  if (resolvedEntries.length <= limit) {
    return reviewQueue;
  }
  resolvedEntries.sort((first, second) => {
    if (second.timestamp !== first.timestamp) return second.timestamp - first.timestamp;
    return second.index - first.index;
  });
  const keepResolved = new Set(resolvedEntries.slice(0, limit).map((item) => item.index));
  return reviewQueue.filter((entry, index) => entry?.status !== 'resolved' || keepResolved.has(index));
}

export function getResolvedReviews(state, filter = {}) {
  const criteria = typeof filter === 'string' ? { examId: filter } : filter;
  if (!Array.isArray(state?.reviewQueue)) return [];
  return state.reviewQueue
    .filter((entry) => entry?.status === 'resolved'
      && (!criteria?.examId || entry.examId === criteria.examId)
      && (!criteria?.taskId || entry.taskId === criteria.taskId))
    .sort((first, second) => {
      const firstTime = Date.parse(first.resolvedAt ?? first.createdAt ?? '') || 0;
      const secondTime = Date.parse(second.resolvedAt ?? second.createdAt ?? '') || 0;
      return secondTime - firstTime;
    });
}

export function deleteReviewItem(state, reviewId) {
  if (!Array.isArray(state?.reviewQueue)) return false;
  const index = state.reviewQueue.findIndex((item) => item?.id === reviewId);
  if (index === -1) return false;
  const entry = state.reviewQueue[index];
  if (entry.examId && entry.status === 'pending' && Array.isArray(state.examHistory)) {
    const exam = state.examHistory.find((item) => item?.id === entry.examId);
    if (exam && exam.status === 'pending_review') {
      throw new Error('Нельзя удалить ожидающую работу из непроверенного пробного ВПР.');
    }
  }
  state.reviewQueue.splice(index, 1);
  return true;
}

export function resolveReviewItem(state, reviewId, reviewResult = {}, now = new Date()) {
  if (!Array.isArray(state?.reviewQueue)) return null;
  const entry = state.reviewQueue.find((item) => item?.id === reviewId);
  if (!entry || entry.status === 'resolved') return null;
  const result = copyValue(reviewResult ?? {});
  const points = reviewPoints(result);
  if (points !== null && (!Number.isInteger(points) || points < 0)) {
    return null;
  }
  const resolvedAt = isoDate(now);
  entry.reviewResult = result;
  entry.status = 'resolved';
  entry.resolvedAt = resolvedAt;
  const maxPoints = Number.isInteger(entry.task?.maxPoints)
    ? entry.task.maxPoints
    : (Number.isInteger(result?.maxPoints) ? result.maxPoints : null);
  const taskNumber = parseTaskId(entry.taskId)?.number ?? entry.task?.taskNumber ?? '';
  compactResolvedReviewEntry(entry);

  if (entry.examId && Array.isArray(state.examHistory)) {
    const exam = state.examHistory.find((item) => item?.id === entry.examId);
    if (exam && exam.status !== 'graded') {
      if (!exam.reviews || typeof exam.reviews !== 'object' || Array.isArray(exam.reviews)) {
        exam.reviews = {};
      }
      exam.reviews[entry.taskId] = result;
      if (!exam.perTask || typeof exam.perTask !== 'object' || Array.isArray(exam.perTask)) {
        exam.perTask = {};
      }
      if (points !== null) {
        exam.perTask[entry.taskId] = points;
      }
      if (result && typeof result === 'object') {
        if (Number.isInteger(result.autoScore) && result.autoScore >= 0) exam.autoScore = result.autoScore;
        if (Number.isInteger(result.manualScore) && result.manualScore >= 0) exam.manualScore = result.manualScore;
      }
    }
  } else if (!entry.examId) {
    if (!Array.isArray(state.pendingNotifications)) {
      state.pendingNotifications = [];
    }
    const comment = typeof result?.comment === 'string' ? result.comment.trim() : '';
    const scoreText = points !== null
      ? (maxPoints !== null ? ` Баллы: ${points} из ${maxPoints}.` : ` Баллы: ${points}.`)
      : '';
    state.pendingNotifications.push({
      id: makeId('notif', resolvedAt, state.pendingNotifications),
      createdAt: resolvedAt,
      reviewId: entry.id,
      taskId: entry.taskId,
      subject: subjectFromTaskId(entry.taskId),
      source: 'training',
      points,
      maxPoints,
      comment,
      message: `Родитель проверил задание №${taskNumber}!${scoreText}`,
    });
  }
  state.reviewQueue = pruneResolvedReviews(state.reviewQueue);
  return entry;
}

export function reopenOrEditReviewItem(state, reviewId, updatedReview = {}, config = null, now = new Date()) {
  if (!Array.isArray(state?.reviewQueue)) return null;
  const entry = state.reviewQueue.find((item) => item?.id === reviewId);
  if (!entry || entry.status !== 'resolved') return null;
  const result = copyValue(updatedReview ?? {});
  const points = reviewPoints(result);
  if (points !== null && (!Number.isInteger(points) || points < 0)) {
    return null;
  }
  const resolvedAt = isoDate(now);
  entry.reviewResult = result;
  entry.resolvedAt = resolvedAt;
  compactResolvedReviewEntry(entry);

  if (entry.examId && Array.isArray(state.examHistory)) {
    const exam = state.examHistory.find((item) => item?.id === entry.examId);
    if (exam) {
      if (!exam.reviews || typeof exam.reviews !== 'object' || Array.isArray(exam.reviews)) {
        exam.reviews = {};
      }
      exam.reviews[entry.taskId] = result;
      if (!exam.perTask || typeof exam.perTask !== 'object' || Array.isArray(exam.perTask)) {
        exam.perTask = {};
      }
      if (points !== null) {
        exam.perTask[entry.taskId] = points;
      }
      if (exam.results && typeof exam.results === 'object' && points !== null) {
        const prev = exam.results[entry.taskId] && typeof exam.results[entry.taskId] === 'object'
          ? exam.results[entry.taskId]
          : {};
        const maxPoints = validScore(prev.maxPoints) ?? validScore(entry.task?.maxPoints) ?? validScore(result?.maxPoints);
        exam.results[entry.taskId] = {
          ...prev,
          points,
          ...(maxPoints !== null ? { maxPoints, isFullCorrect: points === maxPoints } : {}),
          needsManualReview: false,
        };
      }
      if (exam.status === 'graded') {
        recalculateGradedExamScores(state, exam, config, resolvedAt);
      }
    }
  }
  return entry;
}

export function togglePinnedTopic(state, taskId) {
  if (!isValidTaskId(taskId)) {
    throw new RangeError(`Неизвестное задание: ${taskId}.`);
  }
  if (!state || typeof state !== 'object') {
    throw new TypeError('Для изменения плана нужно состояние.');
  }
  if (!state.parent || typeof state.parent !== 'object') {
    state.parent = { pinHash: DEFAULT_PIN_HASH, pinConfigured: false, pinnedTopics: [] };
  }
  if (!Array.isArray(state.parent.pinnedTopics)) {
    state.parent.pinnedTopics = [];
  }
  const topics = state.parent.pinnedTopics;
  const index = topics.indexOf(taskId);
  if (index !== -1) {
    topics.splice(index, 1);
    return false;
  }
  if (topics.length >= MAX_PINNED_TOPICS) {
    return false;
  }
  topics.push(taskId);
  return true;
}

function validScore(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function topicList(exam, config, part, subjectDescriptor = null) {
  const manualIds = subjectDescriptor?.manualTaskIds ?? MANUAL_TASK_IDS;
  const hybridIds = subjectDescriptor?.hybridTaskIds ?? HYBRID_TASK_IDS;
  const configured = Array.isArray(config?.topics) ? config.topics : [];
  const configuredTopics = configured
    .filter((topic) => !part || topic.part === part)
    .map((topic) => ({
      ...topic,
      taskId: topic.taskId,
      maxPoints: validScore(topic.maxPoints) ?? 1,
      checkType: topic.checkType ?? (manualIds.has(topic.taskId) ? 'manual' : (hybridIds.has(topic.taskId) ? 'hybrid' : 'auto')),
    }));
  const tasks = Array.isArray(exam?.tasks) ? exam.tasks : [];
  const descriptors = tasks.map((task) => {
    const generated = task?.task && typeof task.task === 'object' ? task.task : task;
    const taskId = task?.taskId ?? generated?.id ?? generated?.taskId;
    return {
      taskId,
      number: task?.number ?? generated?.taskNumber,
      part: task?.part ?? generated?.part ?? null,
      maxPoints: validScore(task?.maxPoints ?? generated?.maxPoints) ?? 1,
      checkType: task?.checkType ?? generated?.checkType
        ?? (manualIds.has(taskId) ? 'manual' : (hybridIds.has(taskId) ? 'hybrid' : 'auto')),
      seed: task?.seed ?? generated?.seed ?? exam?.seed ?? 0,
      subType: task?.subType ?? generated?.subType ?? '',
    };
  }).filter((topic) => isValidTaskId(topic.taskId));
  if (configuredTopics.length === 0) return descriptors;
  if (descriptors.length === 0) return configuredTopics;
  const descriptorsById = new Map(descriptors.map((topic) => [topic.taskId, topic]));
  const selected = configuredTopics.filter((topic) => descriptorsById.has(topic.taskId));
  if (selected.length === 0) return descriptors;
  return selected.map((topic) => {
    const descriptor = descriptorsById.get(topic.taskId);
    return {
      ...topic,
      seed: descriptor.seed ?? topic.seed ?? exam?.seed ?? 0,
      subType: descriptor.subType ?? topic.subType ?? '',
    };
  });
}

function reviewForTask(state, exam, taskId) {
  if (exam?.reviews && typeof exam.reviews === 'object' && exam.reviews[taskId] !== undefined) {
    return exam.reviews[taskId];
  }
  if (Array.isArray(state?.reviewQueue)) {
    const item = state.reviewQueue.find((entry) => entry?.examId === exam?.id
      && entry?.taskId === taskId && entry?.status === 'resolved');
    if (item) return item.reviewResult;
  }
  return null;
}

function scoreForTask(state, exam, topic) {
  const direct = exam?.perTask && typeof exam.perTask === 'object' ? exam.perTask[topic.taskId] : undefined;
  if (validScore(direct) !== null) return validScore(direct);
  const fromResults = exam?.results && typeof exam.results === 'object'
    ? exam.results[topic.taskId]?.points
    : undefined;
  if (validScore(fromResults) !== null) return validScore(fromResults);
  const fromReview = reviewPoints(reviewForTask(state, exam, topic.taskId));
  return validScore(fromReview);
}

function isManualTopic(state, exam, topic, score) {
  if (topic.checkType === 'manual') return true;
  if (topic.checkType === 'hybrid') {
    return score === null || reviewForTask(state, exam, topic.taskId) !== null;
  }
  return false;
}

function latestGradedPart(state, part) {
  if (!Array.isArray(state?.examHistory)) return null;
  return state.examHistory
    .filter((exam) => exam?.subject === 'russian' && exam?.part === part
      && exam?.status === 'graded' && validScore(exam.primaryScore) !== null)
    .sort((first, second) => {
      const dateDiff = new Date(second.date ?? 0).getTime() - new Date(first.date ?? 0).getTime();
      if (dateDiff !== 0) return dateDiff;
      return new Date(second.reviewedAt ?? 0).getTime() - new Date(first.reviewedAt ?? 0).getTime();
    })[0]
    ?? null;
}

function combinedResult(state, config) {
  const part1 = latestGradedPart(state, 'part1');
  const part2 = latestGradedPart(state, 'part2');
  if (!part1 || !part2) return { combinedScore: null, combinedGrade: null, part1, part2 };
  const combinedScore = part1.primaryScore + part2.primaryScore;
  const totalMaxPoints = validScore(config?.exam?.totalMaxPoints) ?? 36;
  if (combinedScore > totalMaxPoints || !Array.isArray(config?.gradeThresholds)) {
    return { combinedScore: null, combinedGrade: null, part1, part2 };
  }
  const combinedGrade = calculateGrade(combinedScore, config);
  for (const exam of [part1, part2]) {
    exam.combinedScore = combinedScore;
    exam.combinedGrade = combinedGrade;
  }
  return { combinedScore, combinedGrade, part1, part2 };
}

function inferExamSubject(exam) {
  if (typeof exam?.subject === 'string' && getSubject(exam.subject)) return exam.subject;
  const firstTask = Array.isArray(exam?.tasks) ? exam.tasks[0] : null;
  const firstTaskId = firstTask?.taskId ?? firstTask?.task?.id ?? firstTask?.id
    ?? (exam?.perTask && typeof exam.perTask === 'object' ? Object.keys(exam.perTask)[0] : null);
  return subjectFromTaskId(firstTaskId) ?? 'russian';
}

function resolveExamGradeConfig(effectiveConfig, part) {
  if (part && effectiveConfig?.parts?.[part]) {
    return effectiveConfig.parts[part];
  }
  return effectiveConfig ?? null;
}

function recalculateGradedExamScores(state, exam, config = null, resolvedNow = isoDate()) {
  const subject = inferExamSubject(exam);
  const subjectDescriptor = getSubject(subject);
  const effectiveConfig = config ?? subjectDescriptor?.getConfig?.() ?? null;
  const hasParts = Array.isArray(subjectDescriptor?.parts) && subjectDescriptor.parts.length > 0;
  const validPartIds = hasParts ? subjectDescriptor.parts.map((item) => item.id) : [];
  const part = hasParts && validPartIds.includes(exam.part) ? exam.part : null;
  const topics = topicList(exam, effectiveConfig, part, subjectDescriptor);
  if (topics.length === 0) return null;

  const scores = {};
  const manualTopics = [];
  const automaticTopics = [];
  for (const topic of topics) {
    const score = scoreForTask(state, exam, topic);
    if (score !== null && score > topic.maxPoints) return null;
    if (score !== null) scores[topic.taskId] = score;
    if (isManualTopic(state, exam, topic, score)) manualTopics.push(topic);
    else automaticTopics.push(topic);
  }
  const autoComplete = automaticTopics.every((topic) => scores[topic.taskId] !== undefined);
  const manualComplete = manualTopics.every((topic) => scores[topic.taskId] !== undefined);
  const calculatedAuto = automaticTopics.reduce((sum, topic) => sum + (scores[topic.taskId] ?? 0), 0);
  const calculatedManual = manualTopics.reduce((sum, topic) => sum + (scores[topic.taskId] ?? 0), 0);
  const autoScore = autoComplete ? calculatedAuto : validScore(exam.autoScore);
  const manualScore = manualComplete ? calculatedManual : validScore(exam.manualScore);
  if (autoScore === null || manualScore === null) return null;

  const gradeConfig = resolveExamGradeConfig(effectiveConfig, part);
  const maxScore = validScore(exam.maxScore)
    ?? validScore(gradeConfig?.totalMaxPoints)
    ?? validScore(gradeConfig?.exam?.totalMaxPoints)
    ?? topics.reduce((sum, topic) => sum + topic.maxPoints, 0);
  const primaryScore = autoScore + manualScore;
  if (primaryScore > maxScore || !Array.isArray(gradeConfig?.gradeThresholds)) return null;

  exam.autoScore = autoScore;
  exam.manualScore = manualScore;
  exam.primaryScore = primaryScore;
  exam.maxScore = maxScore;
  exam.grade = calculateGrade(primaryScore, {
    exam: { totalMaxPoints: maxScore },
    gradeThresholds: gradeConfig.gradeThresholds,
  });
  exam.reviewedAt = resolvedNow;

  if (subject === 'russian' && hasParts && validPartIds.includes('part1') && validPartIds.includes('part2')) {
    const combined = combinedResult(state, effectiveConfig);
    if (exam === combined.part1 || exam === combined.part2) {
      exam.combinedScore = combined.combinedScore;
      exam.combinedGrade = combined.combinedGrade;
    }
  }
  return exam;
}

export function finalizeExamIfReady(state, examId, config = null, now = new Date()) {
  if (!state || typeof state !== 'object' || !Array.isArray(state.examHistory)) {
    throw new TypeError('Для финализации нужен объект состояния с историей экзаменов.');
  }
  const exam = state.examHistory.find((item) => item?.id === examId);
  if (!exam || exam.status !== 'pending_review') return null;
  if (getPendingReviews(state, examId).length > 0) return null;
  const resolvedNow = isoDate(now);
  const subject = inferExamSubject(exam);
  const subjectDescriptor = getSubject(subject);
  const effectiveConfig = config ?? subjectDescriptor?.getConfig?.() ?? null;
  const hasParts = Array.isArray(subjectDescriptor?.parts) && subjectDescriptor.parts.length > 0;
  const validPartIds = hasParts ? subjectDescriptor.parts.map((item) => item.id) : [];

  let part = hasParts ? (validPartIds.includes(exam.part) ? exam.part : null) : null;
  let topics = topicList(exam, effectiveConfig, part, subjectDescriptor);
  if (hasParts && !part && topics.length > 0) {
    const parts = new Set(topics.map((topic) => topic.part).filter(Boolean));
    if (parts.size === 1) part = [...parts][0];
  }
  if (hasParts && !part) return null;
  topics = topicList(exam, effectiveConfig, part, subjectDescriptor);
  if (topics.length === 0) return null;

  const scores = {};
  const manualTopics = [];
  const automaticTopics = [];
  for (const topic of topics) {
    const score = scoreForTask(state, exam, topic);
    if (score !== null && score > topic.maxPoints) return null;
    if (score !== null) scores[topic.taskId] = score;
    if (isManualTopic(state, exam, topic, score)) {
      manualTopics.push(topic);
    } else {
      automaticTopics.push(topic);
    }
  }
  const calculatedAuto = automaticTopics.reduce((sum, topic) => sum + (scores[topic.taskId] ?? 0), 0);
  const calculatedManual = manualTopics.reduce((sum, topic) => sum + (scores[topic.taskId] ?? 0), 0);
  const autoComplete = automaticTopics.every((topic) => scores[topic.taskId] !== undefined);
  const manualComplete = manualTopics.every((topic) => scores[topic.taskId] !== undefined);
  const hasPerTaskBreakdown = exam.perTask && typeof exam.perTask === 'object' && Object.keys(exam.perTask).length > 0;
  if (manualTopics.length > 0 && !manualComplete && hasPerTaskBreakdown) return null;
  const autoScore = autoComplete ? calculatedAuto : validScore(exam.autoScore);
  const manualScore = manualComplete ? calculatedManual : validScore(exam.manualScore);
  if (autoScore === null || manualScore === null) return null;

  const gradeConfig = resolveExamGradeConfig(effectiveConfig, part);
  const maxScore = validScore(exam.maxScore)
    ?? validScore(gradeConfig?.totalMaxPoints)
    ?? validScore(gradeConfig?.exam?.totalMaxPoints)
    ?? topics.reduce((sum, topic) => sum + topic.maxPoints, 0);
  const primaryScore = autoScore + manualScore;
  if (primaryScore > maxScore || !Array.isArray(gradeConfig?.gradeThresholds)) return null;
  const grade = calculateGrade(primaryScore, {
    exam: { totalMaxPoints: maxScore },
    gradeThresholds: gradeConfig.gradeThresholds,
  });

  exam.status = 'graded';
  exam.subject = subject;
  exam.part = part;
  exam.autoScore = autoScore;
  exam.manualScore = manualScore;
  exam.primaryScore = primaryScore;
  exam.maxScore = maxScore;
  exam.grade = grade;
  const perTask = { ...(exam.perTask && typeof exam.perTask === 'object' ? exam.perTask : {}) };
  const results = exam.results && typeof exam.results === 'object' ? { ...exam.results } : null;
  for (const topic of topics) {
    if (scores[topic.taskId] !== undefined) {
      perTask[topic.taskId] = scores[topic.taskId];
      if (results) {
        const previousResult = results[topic.taskId] && typeof results[topic.taskId] === 'object'
          ? results[topic.taskId]
          : {};
        results[topic.taskId] = {
          ...previousResult,
          points: scores[topic.taskId],
          maxPoints: topic.maxPoints,
          isFullCorrect: scores[topic.taskId] === topic.maxPoints,
          needsManualReview: false,
        };
      }
    } else if (perTask[topic.taskId] === null) {
      delete perTask[topic.taskId];
    }
  }
  exam.perTask = perTask;
  if (results) exam.results = results;
  exam.reviewedAt = resolvedNow;

  const masteryLevelsBefore = Object.fromEntries(
    Object.entries(state.skills ?? {}).map(([taskId, skill]) => [taskId, skill?.masteryLevel ?? 0]),
  );
  const clearedBefore = Number(state.gamification?.errorQueueClearedCount) || 0;
  for (const topic of topics) {
    const score = scores[topic.taskId];
    if (score === undefined) continue;
    recordExamResult(state, topic.taskId, {
      correct: score === topic.maxPoints,
      fullScore: score === topic.maxPoints,
      score,
      maxPoints: topic.maxPoints,
      hintsUsed: 0,
      fullAnswerShown: false,
      date: resolvedNow,
      seed: topic.seed ?? exam.seed ?? 0,
      subType: topic.subType ?? '',
      sessionId: exam.id,
    });
  }
  const clearedCount = Math.max(0, (Number(state.gamification?.errorQueueClearedCount) || 0) - clearedBefore);

  let examInCombined = false;
  let combined = { combinedScore: null, combinedGrade: null };
  if (subject === 'russian' && hasParts && validPartIds.includes('part1') && validPartIds.includes('part2')) {
    combined = combinedResult(state, effectiveConfig);
    examInCombined = exam === combined.part1 || exam === combined.part2;
    if (examInCombined) {
      exam.combinedScore = combined.combinedScore;
      exam.combinedGrade = combined.combinedGrade;
    }
  }
  if (!state.gamification || typeof state.gamification !== 'object') {
    state.gamification = createGamificationState(now);
  }
  const previousXpAwarded = Number.isInteger(exam.xpAwarded) && exam.xpAwarded > 0 ? exam.xpAwarded : null;
  const existingNotification = Array.isArray(state.pendingNotifications)
    ? state.pendingNotifications.find((item) => item?.examId === examId
      && Number.isInteger(item?.xpAwarded) && item.xpAwarded > 0)
    : null;
  const alreadyAwarded = previousXpAwarded ?? existingNotification?.xpAwarded ?? null;
  const gradeBonus = grade === 5 ? XP_REWARDS.grade5 : (grade === 4 ? XP_REWARDS.grade4 : 0);
  const errorWorkBonus = clearedCount * XP_REWARDS.errorWork;
  const xpAwarded = alreadyAwarded ?? (XP_REWARDS.examCompleted + gradeBonus + errorWorkBonus);
  if (!alreadyAwarded) {
    const masteryLevels = Object.fromEntries(
      Object.entries(state.skills ?? {}).map(([taskId, skill]) => [taskId, skill?.masteryLevel ?? 0]),
    );
    awardXp(state, xpAwarded, {
      now: resolvedNow,
      context: {
        subject,
        examCompleted: true,
        examGrade: grade,
        grade,
        russianExamGrade: subject === 'russian' ? grade : null,
        dictationFullScore: scores.rus_01 === 7,
        tasksSolved: topics.filter((topic) => scores[topic.taskId] === topic.maxPoints).length,
        errorQueueCleared: Number(state.gamification?.errorQueueClearedCount) || 0,
        masteryLevels: { ...masteryLevelsBefore, ...masteryLevels },
      },
    });
  }
  exam.xpAwarded = xpAwarded;

  if (!Array.isArray(state.pendingNotifications)) {
    state.pendingNotifications = [];
  }
  const partLabelText = subjectDescriptor?.parts?.find((item) => item.id === part)?.label ?? part;
  const message = part
    ? `Родитель проверил ${part === 'part1' ? 'диктант' : 'работу'}! Оценка за ${partLabelText}: «${grade}» (${primaryScore} из ${maxScore}).`
    : `Родитель проверил работу по предмету «${subjectDescriptor?.label ?? subject}»! Оценка: «${grade}» (${primaryScore} из ${maxScore}).`;
  const notification = {
    id: makeId('notif', resolvedNow, state.pendingNotifications),
    createdAt: resolvedNow,
    examId,
    subject,
    part,
    grade,
    primaryScore,
    maxScore,
    xpAwarded,
    combinedGrade: examInCombined ? combined.combinedGrade : null,
    message,
  };
  if (!existingNotification) {
    state.pendingNotifications.push(notification);
  }
  return exam;
}

export const finalizeRussianExamIfReady = finalizeExamIfReady;

export function dismissNotification(state, notificationId) {
  if (typeof notificationId !== 'string' || !notificationId || !Array.isArray(state?.pendingNotifications)) return false;
  const previousLength = state.pendingNotifications.length;
  state.pendingNotifications = state.pendingNotifications.filter((item) => item?.id !== notificationId);
  return state.pendingNotifications.length !== previousLength;
}

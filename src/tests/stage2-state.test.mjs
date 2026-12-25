import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  ALL_TASK_IDS,
  MATH_TASK_IDS,
  RUSSIAN_TASK_IDS,
  TASK_IDS,
} from '../js/state/gamification.js';
import {
  addErrorToQueue,
  createSkillsState,
  getRecommendationDetails,
  getSkill,
} from '../js/state/mastery.js';
import {
  createDefaultState,
  loadState,
  normalizeState,
  saveState,
  createMemoryStorage,
  SCHEMA_VERSION,
  STORAGE_KEY,
} from '../js/state/storage.js';
import { migrateState } from '../js/state/migrations.js';
import {
  DEFAULT_PIN_HASH,
  countPendingReviews,
  dismissNotification,
  enqueueReviewItem,
  finalizeRussianExamIfReady,
  getPendingReviews,
  hashPin,
  hashPinFallback,
  isParentUnlocked,
  lockParent,
  resetPin,
  resolveReviewItem,
  setPin,
  togglePinnedTopic,
  unlockParent,
  verifyPin,
} from '../js/state/parent-store.js';
import { calculateExamScore } from '../js/engine/exam-builder.js';

const config = JSON.parse(await readFile(new URL('../config/russian-vpr2027.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-23T12:00:00Z');

function zeroScores() {
  return Object.fromEntries(config.topics.map((topic) => [topic.taskId, 0]));
}

test('конфигурация русского языка содержит две части и 36 баллов', () => {
  assert.equal(config.vprYear, 2027);
  assert.equal(config.subject, 'russian');
  assert.equal(config.topics.length, 15);
  assert.equal(config.topics.reduce((sum, topic) => sum + topic.maxPoints, 0), 36);
  assert.equal(config.topics.filter((topic) => topic.part === 'part1')
    .reduce((sum, topic) => sum + topic.maxPoints, 0), 12);
  assert.equal(config.topics.filter((topic) => topic.part === 'part2')
    .reduce((sum, topic) => sum + topic.maxPoints, 0), 24);
  assert.equal(config.parts.part1.totalMaxPoints, 12);
  assert.equal(config.parts.part2.totalMaxPoints, 24);
  const result = calculateExamScore(zeroScores(), config);
  assert.equal(result.primaryScore, 0);
  assert.equal(result.maxScore, 36);
  assert.equal(result.grade, 2);
});

test('идентификаторы тем поддерживают математику и русский язык', () => {
  assert.equal(TASK_IDS, MATH_TASK_IDS);
  assert.equal(MATH_TASK_IDS.length, 11);
  assert.equal(RUSSIAN_TASK_IDS.length, 15);
  assert.equal(ALL_TASK_IDS.length, 26);
  assert.deepEqual(Object.keys(createSkillsState()), [...ALL_TASK_IDS]);
  const state = createDefaultState(NOW);
  assert.equal(Object.keys(state.skills).length, 26);
  getSkill(state, 'rus_15');
  addErrorToQueue(state, 'rus_04', { seed: 8 });
  assert.equal(state.errorQueue[0].taskId, 'rus_04');
  assert.ok(getRecommendationDetails(state).some((item) => item.taskId === 'rus_04'));
});

test('миграция сохраняет прогресс математики и добавляет схему версии 2', () => {
  const raw = {
    schemaVersion: 1,
    profile: {
      name: 'Анна',
      createdAt: '2026-01-01T00:00:00Z',
      avatar: { base: 'fox', unlockedItems: ['glasses_basic'], equipped: ['glasses_basic'] },
    },
    gamification: { xp: 120, stars: 12, badges: ['first_steps'] },
    skills: { math_01: { attempts: 4, correct: 3, recentHistory: [1, 1], masteryLevel: 2 } },
    errorQueue: [{ taskId: 'math_01', seed: 7 }],
    examHistory: [{
      id: 'math-old',
      date: '2026-12-01T00:00:00Z',
      primaryScore: 10,
      maxScore: 18,
      grade: 4,
      perTask: { math_01: 1 },
    }],
    customField: 'сохранить',
  };
  const migrated = migrateState(raw, NOW);
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.activeProfileId, 'default');
  assert.ok(migrated.profiles.default);
  assert.equal(migrated.examHistory[0].subject, 'math');
  assert.equal(migrated.examHistory[0].part, null);
  assert.equal(migrated.examHistory[0].status, 'graded');
  assert.equal(migrated.skills.rus_15.attempts, 0);

  const normalized = normalizeState(raw, NOW);
  assert.equal(normalized.schemaVersion, SCHEMA_VERSION);
  assert.equal(SCHEMA_VERSION, 3);
  assert.equal(normalized.gamification.xp, 120);
  assert.equal(normalized.gamification.stars, 12);
  assert.equal(normalized.profile.avatar.base, 'fox');
  assert.equal(normalized.skills.math_01.attempts, 4);
  assert.equal(normalized.skills.rus_15.attempts, 0);
  assert.equal(normalized.errorQueue[0].taskId, 'math_01');
  assert.equal(normalized.examHistory[0].subject, 'math');
  assert.equal(normalized.customField, 'сохранить');
  assert.equal(normalized.settings.activeSubject, 'math');
  assert.equal('enabledSubjects' in normalized.settings, false);
  assert.equal(normalized.parent.pinHash, DEFAULT_PIN_HASH);
  assert.equal(normalized.parent.pinConfigured, false);
  assert.deepEqual(normalized.reviewQueue, []);
  assert.deepEqual(normalized.pendingNotifications, []);
  assert.equal(STORAGE_KEY, 'vpr4_state_v1');
  assert.throws(() => normalizeState({ ...raw, schemaVersion: 4 }, NOW), /версия/);
  assert.throws(() => normalizeState({ ...raw, schemaVersion: '1' }, NOW), /версия/);
});

test('нормализация допускает непроверенный экзамен и сбрасывает PIN', () => {
  const state = createDefaultState(NOW);
  state.parent = {
    pinHash: 'a'.repeat(64),
    pinConfigured: false,
    pinnedTopics: ['math_01', 'rus_01', 'math_02', 'rus_02'],
  };
  state.examHistory = [{
    id: 'pending',
    subject: 'russian',
    part: 'part1',
    variantId: 'p1_v01',
    status: 'pending_review',
    date: NOW.toISOString(),
    autoScore: 4,
    manualScore: null,
    primaryScore: null,
    maxScore: 12,
    grade: null,
    perTask: { rus_01: null, rus_02: 2, rus_03: 2 },
    reviews: { rus_01: { comment: 'Нужна проверка' } },
  }];
  state.activeExam = {
    id: 'active-russian',
    startedAt: '2026-12-23T10:00:00Z',
    endsAt: '2026-12-23T10:45:00Z',
    subject: 'russian',
    part: 'part2',
    variantId: 'p2_v01',
    dictationDone: false,
    highlights: [1, 3, 3],
    tasks: [{ taskId: 'rus_15', number: 15, seed: 4, maxPoints: 3 }],
  };
  const normalized = normalizeState(state, NOW);
  assert.equal(normalized.parent.pinHash, DEFAULT_PIN_HASH);
  assert.equal(normalized.parent.pinConfigured, false);
  assert.equal(normalized.parent.pinnedTopics.length, 3);
  assert.equal(normalized.examHistory[0].primaryScore, null);
  assert.equal(normalized.examHistory[0].grade, null);
  assert.equal(normalized.examHistory[0].perTask.rus_01, null);
  assert.equal(normalized.examHistory[0].reviews.rus_01.comment, 'Нужна проверка');
  assert.equal(normalized.activeExam.subject, 'russian');
  assert.equal(normalized.activeExam.part, 'part2');
  assert.equal(normalized.activeExam.variantId, 'p2_v01');
  assert.deepEqual(normalized.activeExam.highlights, [1, 3]);
  assert.equal(normalized.activeExam.tasks[0].number, 15);
});

test('SHA-256 фолбэка совпадает с Web Crypto и стандартным хешем', async () => {
  for (const pin of ['0000', '1234', '9876']) {
    const expected = createHash('sha256').update(pin).digest('hex');
    assert.equal(hashPinFallback(pin), expected);
    assert.equal(await hashPin(pin), expected);
  }
  assert.equal(hashPinFallback('0000'), DEFAULT_PIN_HASH);
  assert.throws(() => hashPinFallback('12'), /четырёх цифр/);
  await assert.rejects(() => hashPin('abcd'), /четырёх цифр/);
});

test('PIN можно изменить, проверить, заблокировать и сбросить', async () => {
  lockParent();
  const state = createDefaultState(NOW);
  await setPin(state, '1234');
  assert.equal(state.parent.pinConfigured, true);
  assert.equal(await verifyPin(state, '1234'), true);
  assert.equal(await verifyPin(state, '0000'), false);
  assert.equal(await verifyPin('1234', state), true);
  unlockParent();
  assert.equal(isParentUnlocked(), true);
  lockParent();
  assert.equal(isParentUnlocked(), false);
  resetPin(state);
  assert.equal(state.parent.pinConfigured, false);
  assert.equal(state.parent.pinHash, DEFAULT_PIN_HASH);
  assert.equal(await verifyPin(state, '0000'), true);
});

test('очередь проверки и план тем имеют ограничение', () => {
  const state = createDefaultState(NOW);
  assert.equal(togglePinnedTopic(state, 'math_01'), true);
  assert.equal(togglePinnedTopic(state, 'math_02'), true);
  assert.equal(togglePinnedTopic(state, 'rus_04'), true);
  assert.equal(togglePinnedTopic(state, 'rus_05'), false);
  assert.equal(state.parent.pinnedTopics.length, 3);
  assert.equal(togglePinnedTopic(state, 'math_01'), false);
  assert.equal(state.parent.pinnedTopics.length, 2);

  const item = enqueueReviewItem(state, {
    examId: 'exam-russian',
    taskId: 'rus_01',
    studentSubmission: { mode: 'notebook', text: '' },
  }, NOW);
  assert.equal(item.status, 'pending');
  assert.equal(countPendingReviews(state), 1);
  assert.equal(getPendingReviews(state, 'exam-russian').length, 1);
  const resolved = resolveReviewItem(state, item.id, { points: 6, comment: 'Хорошо' }, NOW);
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.reviewResult.points, 6);
  assert.equal(countPendingReviews(state), 0);
});

test('финализация начисляет XP один раз и создаёт уведомление', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push({
    id: 'part2-graded',
    subject: 'russian',
    part: 'part2',
    status: 'graded',
    date: '2026-12-20T12:00:00Z',
    autoScore: 20,
    manualScore: 4,
    primaryScore: 24,
    maxScore: 26,
    grade: 4,
    perTask: { rus_04: 2 },
    reviews: {},
  });
  state.examHistory.push({
    id: 'part1-pending',
    subject: 'russian',
    part: 'part1',
    variantId: 'p1_v01',
    status: 'pending_review',
    date: NOW.toISOString(),
    autoScore: 4,
    manualScore: null,
    primaryScore: null,
    maxScore: 12,
    grade: null,
    perTask: { rus_01: null, rus_02: 2, rus_03: 2 },
    reviews: {},
  });
  assert.equal(finalizeRussianExamIfReady(state, 'part1-pending', config, NOW), null);
  const item = enqueueReviewItem(state, { examId: 'part1-pending', taskId: 'rus_01' }, NOW);
  resolveReviewItem(state, item.id, { points: 7, comment: 'Без ошибок' }, NOW);
  const beforeXp = state.gamification.xp;
  const finalized = finalizeRussianExamIfReady(state, 'part1-pending', config, NOW);
  assert.equal(finalized.status, 'graded');
  assert.equal(finalized.autoScore, 4);
  assert.equal(finalized.manualScore, 7);
  assert.equal(finalized.primaryScore, 11);
  assert.equal(finalized.grade, 5);
  assert.equal(finalized.perTask.rus_01, 7);
  assert.equal(finalized.combinedScore, 35);
  assert.equal(finalized.combinedGrade, 5);
  assert.equal(state.gamification.xp, beforeXp + 200);
  assert.equal(state.pendingNotifications.length, 1);
  assert.equal(state.pendingNotifications[0].xpAwarded, 200);
  assert.match(state.pendingNotifications[0].message, /Часть 1/);
  assert.equal(finalizeRussianExamIfReady(state, 'part1-pending', config, NOW), null);
  assert.equal(state.gamification.xp, beforeXp + 200);
  assert.equal(state.pendingNotifications.length, 1);
  const notificationId = state.pendingNotifications[0].id;
  assert.equal(dismissNotification(state, notificationId), true);
  assert.equal(state.pendingNotifications.length, 0);
  assert.equal(dismissNotification(state, notificationId), false);
  assert.equal(state.gamification.xp, beforeXp + 200);
});

test('сохранение и загрузка используют прежний ключ', () => {
  const storage = createMemoryStorage();
  const state = createDefaultState(NOW);
  state.gamification.xp = 75;
  saveState(state, storage);
  const reloaded = loadState(storage);
  assert.equal(reloaded.schemaVersion, 3);
  assert.equal(reloaded.gamification.xp, 75);
  assert.equal(Object.keys(reloaded.skills).length, 26);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { preloadRussianBanks, getRussianConfig } from '../js/engine/russian-bank.js';
import { registerSubject, unregisterSubject } from '../js/engine/subject-registry.js';
import {
  deleteReviewItem,
  enqueueReviewItem,
  finalizeExamIfReady,
  getResolvedReviews,
  reopenOrEditReviewItem,
  resolveReviewItem,
  setPin,
  verifyPin,
} from '../js/state/parent-store.js';
import {
  createDefaultState,
  createMemoryStorage,
  resetActiveProfileProgress,
} from '../js/state/storage.js';
import {
  buildAnalyticsAttempts,
  calculateAnalyticsSummary,
  getAnalyticsFilters,
  getAttemptReportLinks,
} from '../js/ui/views/parent/analytics.js';
import { buildHeatmapRows } from '../js/ui/views/parent/heatmap.js';
import {
  isFullResetConfirmationValid,
  resetTopicProgress,
} from '../js/ui/views/parent/parent-settings.js';
import { parseHash, shouldKeepParentUnlocked } from '../js/app.js';

const NOW = new Date('2026-12-26T10:00:00Z');
await preloadRussianBanks();
const russianConfig = getRussianConfig();

function makeThirdSubjectDescriptor() {
  return {
    id: 'world',
    prefix: 'wld_',
    label: 'Окружающий мир',
    dativeLabel: 'окружающему миру',
    configPath: null,
    taskIds: ['wld_01', 'wld_02'],
    maxTaskNumber: 2,
    parts: null,
    defaultMaxScore: () => 5,
    hardTaskIds: new Set(),
    manualTaskIds: new Set(['wld_02']),
    hybridTaskIds: new Set(),
    getGenerator: () => null,
    getRegisteredGenerators: () => [],
    hasGenerator: () => false,
    needsBankPreload: false,
    preloadBanks: async () => {},
    isBanksLoaded: () => true,
    getConfig: () => ({
      exam: { totalMaxPoints: 5 },
      topics: [
        { taskId: 'wld_01', number: 1, title: 'Природа', maxPoints: 2, checkType: 'auto' },
        { taskId: 'wld_02', number: 2, title: 'Опыт', maxPoints: 3, checkType: 'manual' },
      ],
      gradeThresholds: [
        { grade: 2, minPoints: 0, maxPoints: 1 },
        { grade: 3, minPoints: 2, maxPoints: 3 },
        { grade: 4, minPoints: 4, maxPoints: 4 },
        { grade: 5, minPoints: 5, maxPoints: 5 },
      ],
    }),
  };
}

test('finalizeExamIfReady финализирует русский экзамен и динамически зарегистрированный предмет', () => {
  const world = makeThirdSubjectDescriptor();
  registerSubject(world);
  try {
    const state = createDefaultState(NOW);
    state.examHistory.push({
      id: 'wld-exam-1',
      date: NOW.toISOString(),
      subject: 'world',
      part: null,
      status: 'pending_review',
      autoScore: 2,
      manualScore: 0,
      maxScore: 5,
      perTask: { wld_01: 2, wld_02: null },
      tasks: [
        { taskId: 'wld_01', number: 1, maxPoints: 2, checkType: 'auto' },
        { taskId: 'wld_02', number: 2, maxPoints: 3, checkType: 'manual' },
      ],
    });
    const review = enqueueReviewItem(state, {
      examId: 'wld-exam-1',
      taskId: 'wld_02',
      task: { id: 'wld_02', subject: 'world', taskNumber: 2, maxPoints: 3 },
    }, NOW);
    assert.equal(finalizeExamIfReady(state, 'wld-exam-1', null, NOW), null);
    resolveReviewItem(state, review.id, { points: 3, comment: 'Отлично!' }, NOW);
    const graded = finalizeExamIfReady(state, 'wld-exam-1', null, NOW);
    assert.ok(graded);
    assert.equal(graded.status, 'graded');
    assert.equal(graded.subject, 'world');
    assert.equal(graded.part, null);
    assert.equal(graded.primaryScore, 5);
    assert.equal(graded.grade, 5);
    assert.equal(state.pendingNotifications.length, 1);
    assert.match(state.pendingNotifications[0].message, /Окружающий мир/);
  } finally {
    unregisterSubject('world');
  }
});

test('reopenOrEditReviewItem пересчитывает оценку без повторного XP, а deleteReviewItem защищает pending экзамен', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push({
    id: 'rus-exam-1',
    date: NOW.toISOString(),
    subject: 'russian',
    part: 'part1',
    status: 'pending_review',
    autoScore: 5,
    manualScore: 0,
    maxScore: 12,
    perTask: { rus_01: null, rus_02: 2, rus_03: 3 },
    tasks: [
      { taskId: 'rus_01', number: 1, maxPoints: 7, checkType: 'manual' },
      { taskId: 'rus_02', number: 2, maxPoints: 2, checkType: 'auto' },
      { taskId: 'rus_03', number: 3, maxPoints: 3, checkType: 'auto' },
    ],
  });
  const examReview = enqueueReviewItem(state, {
    examId: 'rus-exam-1',
    taskId: 'rus_01',
    task: { id: 'rus_01', subject: 'russian', taskNumber: 1, maxPoints: 7 },
  }, NOW);
  assert.throws(() => deleteReviewItem(state, examReview.id), /Нельзя удалить/);

  resolveReviewItem(state, examReview.id, { k1: 4, k2: 3, total: 7, points: 7 }, NOW);
  const graded = finalizeExamIfReady(state, 'rus-exam-1', russianConfig, NOW);
  assert.equal(graded.primaryScore, 12);
  assert.equal(graded.grade, 5);
  const xpAfterFinalize = state.gamification.xp;
  const notifCountAfterFinalize = state.pendingNotifications.length;

  assert.equal(getResolvedReviews(state).length, 1);
  reopenOrEditReviewItem(state, examReview.id, { k1: 1, k2: 0, total: 1, points: 1, comment: 'Перепроверено' }, russianConfig, NOW);
  assert.equal(graded.primaryScore, 6);
  assert.notEqual(graded.grade, 5);
  assert.equal(state.gamification.xp, xpAfterFinalize);
  assert.equal(state.pendingNotifications.length, notifCountAfterFinalize);

  const trainingReview = enqueueReviewItem(state, {
    taskId: 'rus_06',
    task: { id: 'rus_06', subject: 'russian', taskNumber: 6, maxPoints: 2 },
  }, NOW);
  assert.equal(deleteReviewItem(state, trainingReview.id), true);
  assert.equal(deleteReviewItem(state, 'missing-id'), false);
});

test('проверка тренировочной записи создаёт уведомление ученику с комментарием родителя', () => {
  const state = createDefaultState(NOW);
  const item = enqueueReviewItem(state, {
    taskId: 'rus_06',
    task: { id: 'rus_06', subject: 'russian', taskNumber: 6, maxPoints: 2 },
  }, NOW);
  resolveReviewItem(state, item.id, { points: 2, comment: 'Молодец, всё точно!' }, NOW);
  assert.equal(state.pendingNotifications.length, 1);
  const notif = state.pendingNotifications[0];
  assert.equal(notif.source, 'training');
  assert.equal(notif.taskId, 'rus_06');
  assert.equal(notif.points, 2);
  assert.equal(notif.maxPoints, 2);
  assert.equal(notif.comment, 'Молодец, всё точно!');
  assert.match(notif.message, /задание №6/i);
});

test('resetTopicProgress сохраняет неразобранную экзаменную запись при pending_review и удаляет тренировочную', () => {
  const state = createDefaultState(NOW);
  state.skills.rus_01.attempts = 4;
  state.examHistory.push({
    id: 'pending-rus-1',
    subject: 'russian',
    part: 'part1',
    status: 'pending_review',
  });
  const examItem = enqueueReviewItem(state, { examId: 'pending-rus-1', taskId: 'rus_01' }, NOW);
  const trainingItem = enqueueReviewItem(state, { taskId: 'rus_01' }, NOW);

  resetTopicProgress(state, 'rus_01');
  assert.equal(state.skills.rus_01.attempts, 0);
  assert.deepEqual(state.reviewQueue.map((item) => item.id), [examItem.id]);
  assert.ok(!state.reviewQueue.some((item) => item.id === trainingItem.id));
});

test('валидация слова СБРОС и полный сброс прогресса с сохранением PIN и настроек', async () => {
  assert.equal(isFullResetConfirmationValid('СБРОС'), true);
  assert.equal(isFullResetConfirmationValid('  сброс  '), true);
  assert.equal(isFullResetConfirmationValid('СБРОСИТЬ'), false);
  assert.equal(isFullResetConfirmationValid(''), false);

  const storage = createMemoryStorage();
  const state = createDefaultState(NOW);
  await setPin(state, '4321');
  state.settings.ttsRate = 0.75;
  state.skills.math_01.attempts = 10;
  state.gamification.xp = 250;
  state.gamification.stars = 40;
  state.examHistory.push({ id: 'exam-1', subject: 'math', status: 'graded', primaryScore: 15, maxScore: 18, grade: 5 });
  storage.setItem('vpr4_scratchpad_v1:math_01:1', 'черновик');

  resetActiveProfileProgress(state, NOW, storage);
  assert.equal(state.skills.math_01.attempts, 0);
  assert.equal(state.gamification.xp, 0);
  assert.equal(state.gamification.stars, 0);
  assert.equal(state.examHistory.length, 0);
  assert.equal(state.settings.ttsRate, 0.75);
  assert.equal(await verifyPin(state, '4321'), true);
  assert.equal(storage.getItem('vpr4_scratchpad_v1:math_01:1'), null);
});

test('shouldKeepParentUnlocked сохраняет доступ только для кабинета и отчётов с from=parent', () => {
  assert.equal(shouldKeepParentUnlocked(parseHash('#/parent')), true);
  assert.equal(shouldKeepParentUnlocked(parseHash('#/report/exam-1?from=parent')), true);
  assert.equal(shouldKeepParentUnlocked(parseHash('#/report/exam-1')), false);
  assert.equal(shouldKeepParentUnlocked(parseHash('#/home')), false);
  assert.equal(shouldKeepParentUnlocked(parseHash('#/exam')), false);

  const links = getAttemptReportLinks({ examId: 'exam-1' }, { fromParent: true });
  assert.equal(links[0].href, '#/report/exam-1?from=parent');
});

test('тепловая карта и фильтры аналитики динамически включают новый предмет, а «Все» не дублирует сводные', () => {
  const world = makeThirdSubjectDescriptor();
  registerSubject(world);
  try {
    const state = createDefaultState(NOW);
    const rows = buildHeatmapRows(state);
    assert.equal(rows.filter((row) => row.subject === 'world').length, 2);
    assert.equal(rows.length, 28);

    const filters = getAnalyticsFilters();
    assert.ok(filters.some((item) => item.id === 'world' && item.label === 'Окружающий мир'));

    state.examHistory.push(
      {
        id: 'm1', date: '2026-12-20T10:00:00Z', subject: 'math', status: 'graded',
        primaryScore: 18, maxScore: 18, grade: 5, durationSec: 600,
      },
      {
        id: 'r1', date: '2026-12-21T10:00:00Z', subject: 'russian', part: 'part1', status: 'graded',
        primaryScore: 6, maxScore: 12, grade: 3, durationSec: 500,
      },
      {
        id: 'r2', date: '2026-12-22T10:00:00Z', subject: 'russian', part: 'part2', status: 'graded',
        primaryScore: 26, maxScore: 26, grade: 5, durationSec: 700,
      },
    );
    const allAttempts = buildAnalyticsAttempts(state, 'all', russianConfig);
    assert.equal(allAttempts.length, 3);
    assert.ok(allAttempts.every((item) => item.part !== 'combined'));

    const summary = calculateAnalyticsSummary(allAttempts);
    assert.equal(summary.attemptCount, 3);
    assert.equal(summary.hasMixedScales, true);
    assert.equal(Math.round(summary.averagePercent), Math.round((100 + 50 + 100) / 3));
  } finally {
    unregisterSubject('world');
  }
});

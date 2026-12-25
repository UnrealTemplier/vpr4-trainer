import assert from 'node:assert/strict';
import test from 'node:test';

import { preloadRussianBanks } from '../js/engine/russian-bank.js';
import { normalizeSkillState } from '../js/state/mastery.js';
import { createDefaultState } from '../js/state/storage.js';
import {
  buildHeatmapRows,
  getHeatmapTone,
  getLatestExamFailure,
  getRecentAccuracy,
} from '../js/ui/views/parent/heatmap.js';
import {
  getReviewPoints,
  groupReviewItems,
  normalizeReviewResult,
} from '../js/ui/views/parent/review-queue.js';

const NOW = new Date('2026-12-25T12:00:00Z');
await preloadRussianBanks();

test('тепловая карта содержит все 26 тем и считает точность по последним попыткам', () => {
  const state = createDefaultState(NOW);
  state.skills.math_01.recentHistory = [1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0];
  state.skills.rus_04.masteryLevel = 4;
  state.skills.rus_04.recentHistory = [1, 1, 1, 1, 1];
  state.parent.pinnedTopics = ['rus_04'];
  state.errorQueue.push({ taskId: 'math_02' });
  const rows = buildHeatmapRows(state);
  assert.equal(rows.length, 26);
  assert.equal(rows.filter((row) => row.subject === 'math').length, 11);
  assert.equal(rows.filter((row) => row.subject === 'russian').length, 15);
  assert.equal(rows.find((row) => row.taskId === 'math_01').accuracy, 70);
  assert.equal(rows.find((row) => row.taskId === 'rus_04').tone, 'green');
  assert.equal(rows.find((row) => row.taskId === 'rus_04').pinned, true);
  assert.equal(rows.find((row) => row.taskId === 'math_02').needsReview, true);
  assert.equal(getRecentAccuracy({ recentHistory: [] }), null);
  const normalized = normalizeSkillState({ recentHistory: [1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0] });
  assert.equal(normalized.recentHistory.length, 10);
  assert.equal(getRecentAccuracy(normalized), 70);
});

test('цвета тепловой карты учитывают уровень, точность и неудачу в пробнике', () => {
  assert.equal(getHeatmapTone({ level: 4, accuracy: 90, lastExamFailed: false }), 'green');
  assert.equal(getHeatmapTone({ level: 2, accuracy: 80, lastExamFailed: false }), 'yellow');
  assert.equal(getHeatmapTone({ level: 1, accuracy: 40, lastExamFailed: false }), 'red');
  assert.equal(getHeatmapTone({ level: 4, accuracy: 100, lastExamFailed: true }), 'red');
  assert.equal(getHeatmapTone({ level: 0, accuracy: null, lastExamFailed: false }), 'neutral');
});

test('последний результат пробника определяется по баллам задания', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push({
    id: 'exam-1',
    date: NOW.toISOString(),
    tasks: [{ taskId: 'rus_06', maxPoints: 3 }],
    perTask: { rus_06: 1 },
  });
  assert.equal(getLatestExamFailure(state, 'rus_06'), true);
  state.examHistory.push({
    id: 'exam-2',
    date: '2026-12-26T12:00:00Z',
    tasks: [{ taskId: 'rus_06', maxPoints: 3 }],
    perTask: { rus_06: 3 },
  });
  assert.equal(getLatestExamFailure(state, 'rus_06'), false);
});

test('результаты диктанта и критериев преобразуются в единые баллы', () => {
  assert.equal(getReviewPoints({ k1: 3, k2: 2 }), 5);
  assert.equal(getReviewPoints({ rubricScores: [{ score: 1 }, { score: 2 }] }), 3);
  const normalized = normalizeReviewResult(
    { rubricScores: [{ score: 1 }, { score: 2 }], totalPoints: 3, comment: 'Хорошо' },
    { maxPoints: 3 },
  );
  assert.equal(normalized.points, 3);
  assert.equal(normalized.maxPoints, 3);
  assert.equal(normalized.comment, 'Хорошо');
});

test('очередь группирует экзамены и отдельные тренировки', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push({ id: 'exam-1', subject: 'russian', part: 'part1', date: NOW.toISOString() });
  state.reviewQueue.push(
    {
      id: 'review-exam',
      examId: 'exam-1',
      taskId: 'rus_01',
      status: 'pending',
      createdAt: NOW.toISOString(),
    },
    {
      id: 'review-training',
      taskId: 'rus_06',
      status: 'pending',
      createdAt: NOW.toISOString(),
    },
    {
      id: 'review-resolved',
      taskId: 'rus_06',
      status: 'resolved',
      createdAt: NOW.toISOString(),
    },
  );
  const groups = groupReviewItems(state);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].type, 'exam');
  assert.equal(groups[0].items.length, 1);
  assert.equal(groups[1].type, 'training');
  assert.equal(groups[1].items.length, 1);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildRussianExamPart,
  calculateCombinedRussianScore,
  getRussianPartConfig,
} from '../js/engine/exam-builder.js';
import {
  createExamSession,
  generateSessionTasks,
  scoreExamSession,
} from '../js/engine/exam-session.js';
import { getRussianConfig, preloadRussianBanks } from '../js/engine/russian-bank.js';
import { createDefaultState } from '../js/state/storage.js';
import {
  enqueueReviewItem,
  finalizeRussianExamIfReady,
  resolveReviewItem,
} from '../js/state/parent-store.js';
import {
  createRussianExamHistoryEntry,
  evaluateRussianExamSession,
} from '../js/ui/views/russian-exam.js';

const NOW = new Date('2026-12-25T12:00:00Z');
await preloadRussianBanks();
const config = getRussianConfig();

function answersForTasks(tasks) {
  const answers = {};
  for (const task of tasks) {
    if ([6, 7, 8, 9, 15].includes(task.number)) {
      answers[task.taskId] = { mode: 'text', text: 'Ответ для проверки родителем' };
    } else {
      answers[task.taskId] = task.correctAnswer;
    }
  }
  return answers;
}

test('часть 1 собирает один верифицированный вариант и сохраняет ручной диктант', () => {
  const variant = buildRussianExamPart(config, 'part1', 123, { variant: 'p1_v04' });
  assert.equal(variant.subject, 'russian');
  assert.equal(variant.part, 'part1');
  assert.equal(variant.variantId, 'p1_v04');
  assert.equal(variant.tasks.length, 3);
  assert.equal(variant.maxScore, 12);
  assert.equal(variant.durationMinutes, 45);
  assert.deepEqual(variant.tasks.map((task) => task.taskId), ['rus_01', 'rus_02', 'rus_03']);
  assert.ok(variant.tasks.every((task) => task.variantId === 'p1_v04' && task.mode === 'exam'));
  const session = createExamSession(variant, NOW, { id: 'part1-test' });
  assert.equal(session.subject, 'russian');
  assert.equal(session.part, 'part1');
  assert.equal(session.variantId, 'p1_v04');
  assert.equal(session.dictationDone, false);
  assert.deepEqual(session.highlights, []);
  const tasks = generateSessionTasks(session);
  assert.ok(tasks.every((task) => task.variantId === 'p1_v04'));
  const answers = {
    rus_01: { mode: 'notebook', completed: true, dictationDone: true },
    rus_02: tasks[1].correctAnswer,
    rus_03: tasks[2].correctAnswer,
  };
  session.answers = answers;
  session.dictationDone = true;
  const evaluation = evaluateRussianExamSession(session, tasks, answers);
  assert.equal(evaluation.reviewTasks.length, 1);
  assert.equal(evaluation.reviewTasks[0].wrapper.taskId, 'rus_01');
  assert.equal(evaluation.perTask.rus_01, null);
  assert.equal(evaluation.perTask.rus_02, 2);
  assert.equal(evaluation.perTask.rus_03, 3);
  assert.equal(evaluation.autoScore, 5);
  assert.equal(evaluation.manualScore, null);
  const entry = createRussianExamHistoryEntry(session, evaluation, NOW);
  assert.equal(entry.status, 'pending_review');
  assert.equal(entry.primaryScore, null);
  assert.equal(entry.grade, null);
  assert.equal(entry.dictationDone, true);
  assert.equal(entry.perTask.rus_01, null);
});

test('часть 2 использует один вариант для всех заданий и отправляет ручные ответы в очередь', () => {
  const variant = buildRussianExamPart(config, 'part2', 456, { variant: 'p2_v07' });
  assert.equal(variant.tasks.length, 12);
  assert.equal(variant.maxScore, 24);
  assert.ok(variant.tasks.every((task) => task.variantId === 'p2_v07'));
  const session = createExamSession(variant, NOW, { id: 'part2-test' });
  const tasks = generateSessionTasks(session);
  assert.ok(tasks.every((task) => task.variantId === 'p2_v07'));
  assert.ok(tasks.find((task) => task.taskId === 'rus_06').readingText);
  const answers = answersForTasks(tasks);
  session.answers = answers;
  const evaluation = evaluateRussianExamSession(session, tasks, answers);
  assert.equal(evaluation.reviewTasks.length, 5);
  assert.deepEqual(
    evaluation.reviewTasks.map((item) => item.wrapper.taskId),
    ['rus_06', 'rus_07', 'rus_08', 'rus_09', 'rus_15'],
  );
  assert.equal(evaluation.autoScore, 12);
  assert.equal(evaluation.perTask.rus_04, 2);
  assert.equal(evaluation.perTask.rus_06, null);
  assert.equal(evaluation.perTask.rus_10, 1);
  const entry = createRussianExamHistoryEntry(session, evaluation, NOW);
  assert.equal(entry.status, 'pending_review');
  assert.equal(entry.autoScore, 12);
  assert.equal(entry.manualScore, null);

  const state = createDefaultState(NOW);
  state.examHistory.push({
    id: 'graded-part1',
    subject: 'russian',
    part: 'part1',
    status: 'graded',
    primaryScore: 12,
    maxScore: 12,
    grade: 5,
    perTask: { rus_01: 7, rus_02: 2, rus_03: 3 },
    reviews: {},
  });
  state.examHistory.push(entry);
  for (const { wrapper, answer } of evaluation.reviewTasks) {
    const item = enqueueReviewItem(state, {
      examId: entry.id,
      taskId: wrapper.taskId,
      variantId: entry.variantId,
      source: 'exam',
      studentSubmission: answer,
      task: wrapper.task,
    }, NOW);
    resolveReviewItem(state, item.id, { points: wrapper.maxPoints, comment: 'Верно' }, NOW);
  }
  const finalized = finalizeRussianExamIfReady(state, entry.id, config, NOW);
  assert.equal(finalized.status, 'graded');
  assert.equal(finalized.primaryScore, 24);
  assert.equal(finalized.maxScore, 24);
  assert.equal(finalized.grade, 5);
  assert.equal(finalized.combinedScore, 36);
  assert.equal(finalized.combinedGrade, 5);
  assert.equal(state.pendingNotifications.length, 1);
});

test('сводная оценка использует пороги 36 баллов и не считается до проверки', () => {
  const combined = calculateCombinedRussianScore(
    { subject: 'russian', part: 'part1', status: 'graded', primaryScore: 11 },
    { subject: 'russian', part: 'part2', status: 'graded', primaryScore: 22 },
    config,
  );
  assert.equal(combined.combinedScore, 33);
  assert.equal(combined.combinedGrade, 5);
  assert.equal(combined.maxScore, 36);
  assert.equal(calculateCombinedRussianScore(
    { subject: 'russian', part: 'part1', status: 'pending_review', primaryScore: null },
    { subject: 'russian', part: 'part2', status: 'graded', primaryScore: 22 },
    config,
  ), null);
  const partConfig = getRussianPartConfig(config, 'part2');
  assert.equal(partConfig.exam.totalMaxPoints, 24);
  assert.equal(partConfig.topics.length, 12);
  const variant = buildRussianExamPart(config, 'part2', 789);
  const session = createExamSession(variant, NOW);
  const perTask = Object.fromEntries(session.tasks.map((task) => [task.taskId, task.maxPoints]));
  assert.equal(scoreExamSession(session, perTask).primaryScore, 24);
  assert.equal(scoreExamSession(session, perTask).grade, 5);
});

test('боевой режим отклоняет неверифицированный вариант', () => {
  assert.throws(
    () => buildRussianExamPart(config, 'part1', 1, { variant: { id: 'p1_v01', verified: false } }),
    /верифицированн/,
  );
  assert.throws(() => buildRussianExamPart(config, 'part3', 1), /part1 или part2/);
});

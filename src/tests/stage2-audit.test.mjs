import assert from 'node:assert/strict';
import test from 'node:test';

import { parseHash } from '../js/app.js';
import { buildRussianExamPart } from '../js/engine/exam-builder.js';
import { createExamSession, generateSessionTasks } from '../js/engine/exam-session.js';
import {
  getPart2Variants,
  getRussianConfig,
  preloadRussianBanks,
} from '../js/engine/russian-bank.js';
import { resolveGenerator, runTask } from '../js/engine/task-runner.js';
import { getRussianGenerator } from '../js/generators/russian/index.js';
import { RUSSIAN_TASK_IDS } from '../js/state/gamification.js';
import {
  DEFAULT_PIN_HASH,
  enqueueReviewItem,
  finalizeRussianExamIfReady,
  resolveReviewItem,
} from '../js/state/parent-store.js';
import { createDefaultState, normalizeState } from '../js/state/storage.js';
import { buildAnalyticsAttempts, calculateAnalyticsSummary } from '../js/ui/views/parent/analytics.js';
import {
  createRussianExamHistoryEntry,
  evaluateRussianExamSession,
} from '../js/ui/views/russian-exam.js';
import { formatAnswer } from '../js/ui/views/shared.js';

const NOW = new Date('2026-12-25T12:00:00Z');
await preloadRussianBanks();
const config = getRussianConfig();

test('rus_10: спорный непустой ответ эскалируется в боевом ВПР Ч. 2 и сохраняет task.mode', () => {
  const gen10 = getRussianGenerator(10);
  const trainTask = gen10.generate(11, 2, { mode: 'training' });
  assert.equal(trainTask.mode, 'training');
  assert.ok(['synonym', 'antonym'].includes(trainTask.lexicalMode));

  const variant = buildRussianExamPart(config, 'part2', 77, { variant: 'p2_v04' });
  const session = createExamSession(variant, NOW, { id: 'p2-rus10-escalate' });
  const tasks = generateSessionTasks(session);
  const answers = Object.fromEntries(tasks.map((wrapper) => {
    if ([6, 7, 8, 9, 15].includes(wrapper.number)) {
      return [wrapper.taskId, { mode: 'text', text: 'Развёрнутый ответ' }];
    }
    if (wrapper.taskId === 'rus_10') {
      return [wrapper.taskId, 'редкийсиноним'];
    }
    return [wrapper.taskId, wrapper.correctAnswer];
  }));
  const evaluation = evaluateRussianExamSession(session, tasks, answers);
  assert.equal(evaluation.perTask.rus_10, null);
  assert.equal(evaluation.results.rus_10.needsManualReview, true);
  assert.equal(evaluation.results.rus_10.canEscalate, true);
  assert.ok(evaluation.reviewTasks.some((item) => item.wrapper.taskId === 'rus_10'));
});

test('rus_11: частичная оценка учитывает пропуск приставки/суффикса и отклоняет неверный порядок корня', () => {
  const gen11 = getRussianGenerator(11);
  const task = {
    id: 'rus_11',
    correctAnswer: [
      { type: 'prefix', text: 'при' },
      { type: 'root', text: 'школь' },
      { type: 'suffix', text: 'н' },
      { type: 'ending', text: 'ый' },
    ],
    alternatives: [],
  };
  const missingPrefix = gen11.evaluate([
    { type: 'root', text: 'школь' },
    { type: 'suffix', text: 'н' },
    { type: 'ending', text: 'ый' },
  ], task);
  assert.equal(missingPrefix.points, 1);

  const missingSuffix = gen11.evaluate([
    { type: 'prefix', text: 'при' },
    { type: 'root', text: 'школь' },
    { type: 'ending', text: 'ый' },
  ], task);
  assert.equal(missingSuffix.points, 1);

  const wrongOrder = gen11.evaluate([
    { type: 'root', text: 'школь' },
    { type: 'prefix', text: 'при' },
    { type: 'suffix', text: 'н' },
    { type: 'ending', text: 'ый' },
  ], task);
  assert.equal(wrongOrder.points, 0);
});

test('rus_14 отклоняет лишние неверные слова в частичной оценке и rus_15 не тащит readingText в тренировке', () => {
  const gen14 = getRussianGenerator(14);
  const task14 = {
    id: 'rus_14',
    correctAnswer: {
      verbs: [
        { word: 'поймал', tense: 'прошедшее', number: 'единственное' },
        { word: 'отпустил', tense: 'прошедшее', number: 'единственное' },
      ],
    },
  };
  const withBogus = gen14.evaluate({
    verbs: [
      { word: 'поймал', tense: 'прошедшее', number: 'единственное' },
      { word: 'рыбак', tense: 'настоящее', number: 'единственное' },
      { word: 'щуку', tense: 'будущее', number: 'единственное' },
    ],
  }, task14);
  assert.equal(withBogus.points, 0);

  const gen15 = getRussianGenerator(15);
  const train15 = gen15.generate(1, 2, { mode: 'training' });
  const exam15 = gen15.generate(1, 2, { mode: 'exam', variant: 'p2_v04' });
  assert.equal(train15.readingText, undefined);
  assert.ok(exam15.readingText);
});

test('finalizeRussianExamIfReady ждёт закрытия всех элементов reviewQueue, обновляет results и не допускает повторного resolve', () => {
  const state = createDefaultState(NOW);
  const variant = buildRussianExamPart(config, 'part1', 21, { variant: 'p1_v05' });
  const session = createExamSession(variant, NOW, { id: 'p1-final-check' });
  const tasks = generateSessionTasks(session);
  const answers = {
    rus_01: { mode: 'notebook', completed: true, dictationDone: true },
    rus_02: tasks[1].correctAnswer,
    rus_03: tasks[2].correctAnswer,
  };
  const evaluation = evaluateRussianExamSession(session, tasks, answers);
  const entry = createRussianExamHistoryEntry(session, evaluation, NOW);
  state.examHistory.push(entry);
  const reviewItem = enqueueReviewItem(state, {
    examId: entry.id,
    taskId: 'rus_01',
    variantId: entry.variantId,
    source: 'exam',
    studentSubmission: answers.rus_01,
    task: tasks[0].task,
  }, NOW);

  // Even if manualScore was set, pending item in reviewQueue blocks finalization
  entry.manualScore = 5;
  assert.equal(finalizeRussianExamIfReady(state, entry.id, config, NOW), null);

  // Reject negative points
  assert.equal(resolveReviewItem(state, reviewItem.id, { points: -1 }, NOW), null);
  assert.equal(reviewItem.status, 'pending');

  // Resolve with total from dictation grader
  const resolved = resolveReviewItem(state, reviewItem.id, { total: 6, k1: 3, k2: 3 }, NOW);
  assert.equal(resolved.status, 'resolved');
  // Double-resolve rejected
  assert.equal(resolveReviewItem(state, reviewItem.id, { total: 2 }, NOW), null);

  const finalized = finalizeRussianExamIfReady(state, entry.id, config, NOW);
  assert.equal(finalized.status, 'graded');
  assert.equal(finalized.primaryScore, 11);
  assert.equal(finalized.results.rus_01.points, 6);
  assert.equal(finalized.results.rus_01.needsManualReview, false);
});

test('full_ready бейдж открывается для русского языка и resolveGenerator уважает явный subject', () => {
  assert.throws(() => resolveGenerator('rus_01', { subject: 'math' }), /не зарегистрирован/);
  const state = createDefaultState(NOW);
  for (const id of RUSSIAN_TASK_IDS) {
    state.skills[id].masteryLevel = 3;
  }
  const gen02 = getRussianGenerator(2);
  const task02 = gen02.generate(1, 2, { mode: 'training' });
  runTask({
    generator: gen02,
    task: task02,
    userAnswer: task02.correctAnswer,
    state,
    updateState: true,
    mode: 'training',
    hintsUsed: 0,
    now: NOW,
  });
  assert.ok(state.gamification.badges.includes('full_ready_russian'));
});

test('аналитика не удваивает сводные пары в сводке фильтра "all"', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push(
    {
      id: 'p1', date: '2026-12-20T10:00:00Z', subject: 'russian', part: 'part1',
      status: 'graded', primaryScore: 10, maxScore: 12, grade: 4, durationSec: 1000, perTask: { rus_01: 5 },
    },
    {
      id: 'p2', date: '2026-12-21T10:00:00Z', subject: 'russian', part: 'part2',
      status: 'graded', primaryScore: 20, maxScore: 26, grade: 4, durationSec: 2000, perTask: { rus_04: 2 },
    },
  );
  const allAttempts = buildAnalyticsAttempts(state, 'all', config);
  assert.equal(allAttempts.length, 2); // p1, p2 (без дублирования combined)
  const summary = calculateAnalyticsSummary(allAttempts);
  assert.equal(summary.attemptCount, 2); // Only regular exams counted in 'all' KPI
  assert.equal(summary.averageDurationSec, 1500);
});

test('formatAnswer для rus_02 берёт слова из выбранного учеником предложения, а не эталонного', () => {
  const task02 = getRussianGenerator(2).generate(1, 2, { mode: 'exam', variant: 'p1_v01' });
  const chosenSentenceIndex = task02.targetSentenceIndex === 1 ? 2 : 1;
  const formatted = formatAnswer({ sentenceIndex: chosenSentenceIndex, wordIndices: [0] }, task02);
  const expectedFirstWord = task02.dictation.sentences.find((s) => s.index === chosenSentenceIndex)
    .text.match(/[А-ЯЁа-яё]+/)[0];
  assert.ok(formatted.includes(expectedFirstWord));
});

test('parseHash декодирует examId, а нормализация PIN нечувствительна к регистру hex', () => {
  assert.deepEqual(parseHash('#/report/exam%201'), { name: 'report', examId: 'exam 1', params: {} });
  const normalized = normalizeState({
    schemaVersion: 2,
    parent: { pinHash: DEFAULT_PIN_HASH.toUpperCase() },
  });
  assert.equal(normalized.parent.pinConfigured, false);
  assert.equal(normalized.parent.pinHash, DEFAULT_PIN_HASH);
});

test('все 10 вариантов Части 2 имеют уникальные пословицы с точкой в конце', () => {
  const variants = getPart2Variants({ verifiedOnly: true });
  assert.equal(variants.length, 10);
  const proverbs = variants.map((v) => v.tasks.rus_15.proverb);
  assert.equal(new Set(proverbs).size, 10);
  assert.ok(proverbs.every((p) => p.endsWith('.')));
});

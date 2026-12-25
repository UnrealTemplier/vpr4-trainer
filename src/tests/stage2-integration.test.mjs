import assert from 'node:assert/strict';
import test from 'node:test';

import { parseHash } from '../js/app.js';
import { preloadRussianBanks } from '../js/engine/russian-bank.js';
import { runTask } from '../js/engine/task-runner.js';
import { getRussianGenerator } from '../js/generators/russian/index.js';
import { createDefaultState } from '../js/state/storage.js';
import { formatAnswer, getTaskMeta, makeTaskLink } from '../js/ui/views/shared.js';

const NOW = new Date('2026-12-25T12:00:00Z');
await preloadRussianBanks();

test('маршруты сохраняют старые адреса и разбирают предметные тренировки', () => {
  assert.deepEqual(parseHash('#/train/3'), { name: 'train', taskNumber: 3, params: {} });
  assert.deepEqual(parseHash('#/train/math/3'), {
    name: 'train', subject: 'math', taskNumber: 3, params: {},
  });
  assert.deepEqual(parseHash('#/train/russian/15'), {
    name: 'train', subject: 'russian', taskNumber: 15, params: {},
  });
  assert.deepEqual(parseHash('#/train/rus_03'), {
    name: 'train', subject: 'russian', taskNumber: 3, params: {},
  });
  assert.equal(parseHash('#/train/unknown/3').name, 'not-found');
  assert.equal(parseHash('#/train/russian').name, 'not-found');
  assert.equal(parseHash('#/train/russian/3/extra').name, 'not-found');
  assert.deepEqual(parseHash('#/exam/russian/part1'), {
    name: 'exam', subject: 'russian', part: 'part1', params: {},
  });
  assert.deepEqual(parseHash('#/exam/russian/part2'), {
    name: 'exam', subject: 'russian', part: 'part2', params: {},
  });
  assert.deepEqual(parseHash('#/exam/russian'), {
    name: 'exam', subject: 'russian', params: {},
  });
  assert.equal(parseHash('#/exam/unknown').name, 'not-found');
  assert.equal(parseHash('#/exam/russian/part1/extra').name, 'not-found');
  assert.deepEqual(parseHash('#/parent'), { name: 'parent', params: {} });
  assert.deepEqual(parseHash('#/parent?tab=heatmap'), { name: 'parent', params: { tab: 'heatmap' } });
  assert.equal(parseHash('#/parent/extra').name, 'not-found');
});

test('метаданные и ссылки различают математику и русский язык', () => {
  assert.equal(getTaskMeta('rus_03').id, 'rus_03');
  assert.equal(getTaskMeta(15, 'russian').taskNumber, 15);
  assert.equal(getTaskMeta(3, 'math').taskNumber, 3);
  assert.equal(makeTaskLink(3, { seed: 7 }), '#/train/3?seed=7');
  assert.equal(makeTaskLink(3, { seed: 7, subject: 'russian' }), '#/train/russian/3?seed=7');
  assert.equal(makeTaskLink('rus_03', { review: '1' }), '#/train/russian/3?review=1');
});

test('русские ответы форматируются по типу виджета', () => {
  const stressTask = getRussianGenerator(4).generate(1, 2, { mode: 'training' });
  const formatted = formatAnswer([0, 1, 2, 3], stressTask);
  assert.match(formatted, /Ударения:/);
  assert.ok(formatted.includes(stressTask.words[0].word));
  const rubricTask = getRussianGenerator(6).generate(1, 2, { mode: 'training' });
  const rubric = formatAnswer({ mode: 'text', text: 'Мой ответ' }, rubricTask);
  assert.equal(rubric, 'Мой ответ');
});

test('автоматический русский ответ обновляет прогресс задания', () => {
  const state = createDefaultState(NOW);
  const generator = getRussianGenerator(2);
  const task = generator.generate(1, 2, { mode: 'training' });
  const result = runTask({
    generator,
    task,
    userAnswer: task.correctAnswer,
    state,
    updateState: true,
    mode: 'training',
    hintsUsed: 0,
    now: NOW,
  });
  assert.equal(result.isFullCorrect, true);
  assert.equal(state.skills.rus_02.attempts, 1);
  assert.equal(state.skills.rus_02.correct, 1);
});

test('ручная работа не создаёт ошибку и не сбрасывает серию без подсказок', () => {
  const state = createDefaultState(NOW);
  state.gamification.noHintStreak = 4;
  const generator = getRussianGenerator(6);
  const task = generator.generate(1, 2, { mode: 'training' });
  const xpBefore = state.gamification.xp;
  const result = runTask({
    generator,
    task,
    userAnswer: { mode: 'text', text: 'Ответ для родителя' },
    state,
    updateState: true,
    mode: 'training',
    hintsUsed: 0,
    now: NOW,
  });
  assert.equal(result.needsManualReview, true);
  assert.equal(state.skills.rus_06.attempts, 0);
  assert.equal(state.errorQueue.length, 0);
  assert.equal(state.gamification.noHintStreak, 4);
  assert.equal(state.gamification.xp, xpBefore);
});

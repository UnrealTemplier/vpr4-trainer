import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { preloadRussianBanks } from '../js/engine/russian-bank.js';
import { createDefaultState } from '../js/state/storage.js';
import {
  buildAnalyticsAttempts,
  buildCombinedAttempts,
  calculateAnalyticsSummary,
  getAnalyticsChartData,
  getAttemptReportLinks,
  normalizeAnalyticsAttempt,
} from '../js/ui/views/parent/analytics.js';
import {
  getRussianVoiceOptions,
  normalizeTtsSettings,
  replaceStateData,
  resetTopicProgress,
  summarizeContentBanks,
} from '../js/ui/views/parent/parent-settings.js';

const NOW = new Date('2026-12-25T12:00:00Z');
const config = JSON.parse(await readFile(new URL('../config/russian-vpr2027.json', import.meta.url), 'utf8'));
await preloadRussianBanks();

function gradedExam(id, date, subject, part, score, maxScore, grade, taskId, taskNumber, maxPoints, points) {
  return {
    id,
    date,
    subject,
    part,
    status: 'graded',
    primaryScore: score,
    maxScore,
    grade,
    durationSec: 600,
    perTask: { [taskId]: points },
    tasks: [{ taskId, number: taskNumber, maxPoints, title: `Тема ${taskNumber}` }],
  };
}

test('аналитика собирает сводные пары по хронологии без повторного использования работ', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push(
    gradedExam('part1-first', '2026-12-20T10:00:00Z', 'russian', 'part1', 10, 12, 4, 'rus_01', 1, 7, 5),
    gradedExam('part1-second', '2026-12-21T10:00:00Z', 'russian', 'part1', 11, 12, 5, 'rus_02', 2, 2, 2),
    gradedExam('part2-first', '2026-12-22T10:00:00Z', 'russian', 'part2', 18, 24, 4, 'rus_06', 6, 2, 1),
    gradedExam('part2-second', '2026-12-23T10:00:00Z', 'russian', 'part2', 20, 24, 5, 'rus_07', 7, 3, 2),
    gradedExam('part1-unpaired', '2026-12-24T10:00:00Z', 'russian', 'part1', 9, 12, 4, 'rus_03', 3, 3, 2),
  );
  const combined = buildCombinedAttempts(state, config);
  assert.equal(combined.length, 2);
  assert.deepEqual(combined.map((attempt) => attempt.sourceExamIds), [
    ['part1-first', 'part2-first'],
    ['part1-second', 'part2-second'],
  ]);
  assert.deepEqual(combined.map((attempt) => attempt.score), [28, 31]);
  assert.deepEqual(combined.map((attempt) => attempt.grade), [4, 4]);
  assert.equal(combined[0].date, '2026-12-22T10:00:00Z');
  assert.equal(buildAnalyticsAttempts(state, 'russian-combined', config).length, 2);
  assert.equal(buildAnalyticsAttempts(state, 'russian-part1', config).length, 3);
  assert.equal(buildAnalyticsAttempts(state, 'math', config).length, 0);
});

test('фильтры и нормализация сохраняют статус ожидания и не дают баллы непроверенной работе', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push({
    id: 'pending-part',
    date: '2026-12-24T10:00:00Z',
    subject: 'russian',
    part: 'part2',
    status: 'pending_review',
    primaryScore: null,
    maxScore: 24,
    grade: null,
    perTask: { rus_06: null },
    tasks: [{ taskId: 'rus_06', number: 6, maxPoints: 2 }],
  });
  const [attempt] = buildAnalyticsAttempts(state, 'russian-part2', config);
  assert.equal(attempt.status, 'pending_review');
  assert.equal(attempt.score, null);
  assert.equal(attempt.grade, null);
  assert.equal(normalizeAnalyticsAttempt(null), null);
  assert.equal(getAnalyticsChartData([attempt]).scores.length, 0);
  assert.equal(getAnalyticsChartData([attempt]).grades.length, 0);
});

test('сводки считают среднее по трём последним работам и частый проблемный номер', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push(
    gradedExam('math-1', '2026-12-20T10:00:00Z', 'math', null, 10, 18, 3, 'math_01', 1, 2, 1),
    gradedExam('math-2', '2026-12-21T10:00:00Z', 'math', null, 12, 18, 4, 'math_02', 2, 2, 2),
    gradedExam('math-3', '2026-12-22T10:00:00Z', 'math', null, 9, 18, 3, 'math_01', 1, 2, 0),
    gradedExam('math-4', '2026-12-23T10:00:00Z', 'math', null, 15, 18, 4, 'math_02', 2, 2, 1),
  );
  const attempts = buildAnalyticsAttempts(state, 'math', config);
  const summary = calculateAnalyticsSummary(attempts);
  assert.equal(summary.attemptCount, 4);
  assert.equal(summary.averageScore, 12);
  assert.equal(summary.averageDurationSec, 600);
  assert.equal(summary.problemTask.taskId, 'math_01');
  assert.equal(summary.problemTask.count, 2);
  const chartData = getAnalyticsChartData(attempts);
  assert.equal(chartData.scores.length, 4);
  assert.equal(chartData.grades.length, 4);
  assert.equal(chartData.scores[0].id, 'math-1');
});

test('ссылки сводной пары ведут к обоим отчётам с правильными подписями', () => {
  const state = createDefaultState(NOW);
  state.examHistory.push(
    gradedExam('part1-link', '2026-12-20T10:00:00Z', 'russian', 'part1', 10, 12, 4, 'rus_01', 1, 7, 5),
    gradedExam('part2-link', '2026-12-21T10:00:00Z', 'russian', 'part2', 18, 24, 4, 'rus_06', 6, 2, 1),
  );
  const [combined] = buildCombinedAttempts(state, config);
  assert.deepEqual(getAttemptReportLinks(combined).map((link) => link.href), [
    '#/report/part1-link',
    '#/report/part2-link',
  ]);
  assert.deepEqual(getAttemptReportLinks(combined).map((link) => link.label), [
    'Отчёт Части 1',
    'Отчёт Части 2',
  ]);
});

test('настройки озвучки ограничивают значения и оставляют только русские голоса', () => {
  assert.deepEqual(normalizeTtsSettings({ ttsVoice: 'voice', ttsRate: 0.1, ttsPauseSec: 30 }), {
    ttsVoice: 'voice', ttsRate: 0.65, ttsPauseSec: 10,
  });
  assert.deepEqual(normalizeTtsSettings({ ttsRate: 2, ttsPauseSec: 1 }), {
    ttsVoice: '', ttsRate: 1, ttsPauseSec: 3,
  });
  const options = getRussianVoiceOptions([
    { name: 'Голос A', lang: 'en-US', voiceURI: 'voice-a' },
    { name: 'Голос Б', lang: 'ru-RU', voiceURI: 'voice-b' },
    { name: 'Голос Б', lang: 'ru-RU', voiceURI: 'voice-b' },
  ], 'saved-voice');
  assert.equal(options.some((option) => option.value === 'voice-a'), false);
  assert.equal(options.filter((option) => option.value === 'voice-b').length, 1);
  assert.equal(options.some((option) => option.value === 'saved-voice'), true);
});

test('сводка банков считает верифицированные записи и переносит замену состояния по ссылке', () => {
  const rows = summarizeContentBanks({
    part1: [{ verified: true }, { verified: false }],
    part2: null,
    drills: { stressWords: [{ verified: true }, { verified: true }] },
  });
  assert.equal(rows.length, 7);
  assert.equal(rows.find((row) => row.id === 'part1').verified, 1);
  assert.equal(rows.find((row) => row.id === 'part2').loaded, 0);
  assert.equal(rows.find((row) => row.id === 'stressWords').verified, 2);
  const target = { oldField: true };
  const reference = target;
  replaceStateData(target, { schemaVersion: 2, profile: { name: 'Ученик' } });
  assert.equal(target, reference);
  assert.equal(target.oldField, undefined);
  assert.equal(target.schemaVersion, 2);
});

test('точечный сброс очищает только прогресс выбранной темы', () => {
  const state = createDefaultState(NOW);
  state.skills.math_01.attempts = 8;
  state.skills.math_01.masteryLevel = 4;
  state.skills.math_02.attempts = 3;
  state.errorQueue.push({ taskId: 'math_01' }, { taskId: 'math_02' });
  state.reviewQueue.push({ taskId: 'math_01', status: 'pending' }, { taskId: 'math_02', status: 'pending' });
  state.parent.pinnedTopics = ['math_01', 'math_02'];
  state.examHistory.push({ id: 'keep-history' });
  const history = state.examHistory;
  resetTopicProgress(state, 'math_01');
  assert.equal(state.skills.math_01.attempts, 0);
  assert.equal(state.skills.math_01.masteryLevel, 0);
  assert.equal(state.skills.math_02.attempts, 3);
  assert.deepEqual(state.errorQueue.map((entry) => entry.taskId), ['math_02']);
  assert.deepEqual(state.reviewQueue.map((entry) => entry.taskId), ['math_02']);
  assert.deepEqual(state.parent.pinnedTopics, ['math_02']);
  assert.equal(state.examHistory, history);
  assert.equal(state.examHistory[0].id, 'keep-history');
  assert.throws(() => resetTopicProgress(state, 'unknown'), /Неизвестное задание/);
});

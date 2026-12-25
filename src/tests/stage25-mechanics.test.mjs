import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  BADGE_DEFINITIONS,
  COMPANION_ITEMS,
  MATH_TASK_IDS,
  RUSSIAN_TASK_IDS,
  XP_REWARDS,
  awardXp,
  checkBadges,
  equipAvatarItem,
  purchaseAvatarItem,
  toDateKey,
} from '../js/state/gamification.js';
import {
  MAX_SPACED_RECOMMENDATIONS,
  SPACED_REPETITION_DAYS,
  addErrorToQueue,
  calculateMasteryLevel,
  getRecommendationDetails,
  recordErrorFix,
  recordErrorFixDetailed,
  recordExamResult,
} from '../js/state/mastery.js';
import {
  enqueueReviewItem,
  finalizeRussianExamIfReady,
  resolveReviewItem,
} from '../js/state/parent-store.js';
import { createDefaultState, normalizeState } from '../js/state/storage.js';
import { createAvatarSvg } from '../js/ui/widgets/avatar-svg.js';
import { getReviewSeed } from '../js/ui/views/errors.js';
import { shouldShowBackupReminder } from '../js/ui/views/home.js';

const russianConfig = JSON.parse(await readFile(new URL('../config/russian-vpr2027.json', import.meta.url), 'utf8'));

test('toDateKey использует локальную дату и не сдвигает YYYY-MM-DD', () => {
  assert.equal(toDateKey('2026-12-25'), '2026-12-25');
  const localMidnight = new Date(2026, 11, 25, 0, 15, 0);
  assert.equal(toDateKey(localMidnight), '2026-12-25');
  const localLateNight = new Date(2026, 11, 25, 23, 45, 0);
  assert.equal(toDateKey(localLateNight), '2026-12-25');
});

test('registerQualifiedDay не сбрасывает стрик при переводе часов назад (gap < 0)', () => {
  const state = createDefaultState(new Date(2026, 11, 10, 12, 0));
  awardXp(state, 30, { now: new Date(2026, 11, 10, 12, 0) });
  awardXp(state, 30, { now: new Date(2026, 11, 11, 12, 0) });
  awardXp(state, 30, { now: new Date(2026, 11, 12, 12, 0) });
  assert.equal(state.gamification.streak.current, 3);
  assert.equal(state.gamification.streak.lastActiveDate, '2026-12-12');

  // Сдвиг системных часов на 2 дня назад
  awardXp(state, 30, { now: new Date(2026, 11, 10, 12, 0) });
  assert.equal(state.gamification.streak.current, 3);
  assert.equal(state.gamification.streak.lastActiveDate, '2026-12-12');
});

test('работа над ошибками использует календарные дни и меняет seed для второго закрепления', () => {
  const state = createDefaultState(new Date(2026, 11, 20, 12, 0));
  addErrorToQueue(state, 'math_03', { seed: 42, failedAt: '2026-12-20' });

  // Первое исправление поздно вечером (23:30)
  const first = recordErrorFixDetailed(state, 'math_03', {
    correct: true,
    sessionId: 's1',
    date: new Date(2026, 11, 20, 23, 30),
  });
  assert.equal(first.status, 'first_fix');
  assert.equal(first.cleared, false);
  assert.equal(first.fixesCount, 1);

  // Повтор в тот же календарный день не засчитывается
  const sameDay = recordErrorFixDetailed(state, 'math_03', {
    correct: true,
    sessionId: 's2',
    date: new Date(2026, 11, 20, 23, 55),
  });
  assert.equal(sameDay.status, 'already_fixed_today');
  assert.equal(sameDay.cleared, false);

  // Переход через полночь (прошло меньше 2 часов, но новый календарный день!)
  const nextDay = recordErrorFixDetailed(state, 'math_03', {
    correct: true,
    sessionId: 's3',
    date: new Date(2026, 11, 21, 0, 30),
  });
  assert.equal(nextDay.status, 'cleared');
  assert.equal(nextDay.cleared, true);
  assert.equal(state.errorQueue.length, 0);

  // Совместимость булева recordErrorFix
  addErrorToQueue(state, 'math_04', { seed: 10, failedAt: '2026-12-20' });
  assert.equal(recordErrorFix(state, 'math_04', { correct: true, sessionId: 'a', date: '2026-12-20' }), false);
  assert.equal(recordErrorFix(state, 'math_04', { correct: true, sessionId: 'b', date: '2026-12-21' }), true);

  // Новый seed для второго закрепления
  assert.equal(getReviewSeed({ seed: 42, fixesCount: 0 }), 42);
  assert.equal(getReviewSeed({ seed: 42, fixesCount: 1 }), 42 + 1009);
  assert.equal(getReviewSeed({ seed: 0, fixesCount: 1 }), 100 + 1009);
});

test('порог уровня 2 равен > 0.7 (4 из 5), и экзамен понижает уровень 4 -> 3 и 3 -> 2', () => {
  const skill3of5 = {
    attempts: 5,
    correct: 3,
    recentHistory: [1, 1, 1, 0, 0],
    recentDetails: [
      { correct: true, hintsUsed: 0, fullAnswerShown: false },
      { correct: true, hintsUsed: 0, fullAnswerShown: false },
      { correct: true, hintsUsed: 0, fullAnswerShown: false },
      { correct: false, hintsUsed: 0, fullAnswerShown: false },
      { correct: false, hintsUsed: 0, fullAnswerShown: false },
    ],
    noHintStreak: 0,
    controlStreak: 0,
    examMastered: false,
  };
  assert.equal(calculateMasteryLevel(skill3of5), 1);

  const skill4of5 = {
    ...skill3of5,
    correct: 4,
    recentHistory: [1, 1, 1, 1, 0],
    recentDetails: [
      ...skill3of5.recentDetails.slice(0, 3),
      { correct: true, hintsUsed: 0, fullAnswerShown: false },
      { correct: false, hintsUsed: 0, fullAnswerShown: false },
    ],
  };
  assert.equal(calculateMasteryLevel(skill4of5), 2);

  const state = createDefaultState(new Date(2026, 11, 25, 12, 0));
  state.skills.math_01.masteryLevel = 4;
  state.skills.math_01.examMastered = true;
  recordExamResult(state, 'math_01', { correct: false, fullScore: false, score: 0, maxPoints: 1, date: '2026-12-25' });
  assert.equal(state.skills.math_01.masteryLevel, 3);
  assert.equal(state.skills.math_01.examMastered, false);
  assert.equal(state.skills.math_01.needsReview, true);

  state.skills.math_02.masteryLevel = 3;
  state.skills.math_02.noHintStreak = 4;
  recordExamResult(state, 'math_02', { correct: false, fullScore: false, score: 0, maxPoints: 1, date: '2026-12-25' });
  assert.equal(state.skills.math_02.masteryLevel, 2);
  assert.equal(state.skills.math_02.noHintStreak, 0);
  assert.equal(state.skills.math_02.needsReview, true);
});

test('интервальное повторение добавляет не более 3 тем с порогами 7/14/21 дней', () => {
  assert.deepEqual(SPACED_REPETITION_DAYS, { 2: 7, 3: 14, 4: 21 });
  assert.equal(MAX_SPACED_RECOMMENDATIONS, 3);

  const state = createDefaultState(new Date('2026-12-25T12:00:00Z'));
  state.skills.math_01.masteryLevel = 2;
  state.skills.math_01.lastPracticed = '2026-12-19'; // 6 дней — рано
  state.skills.math_02.masteryLevel = 2;
  state.skills.math_02.lastPracticed = '2026-12-18'; // 7 дней — пора
  state.skills.math_03.masteryLevel = 3;
  state.skills.math_03.lastPracticed = '2026-12-11'; // 14 дней — пора
  state.skills.math_04.masteryLevel = 4;
  state.skills.math_04.lastPracticed = '2026-12-04'; // 21 день — пора
  state.skills.math_05.masteryLevel = 2;
  state.skills.math_05.lastPracticed = '2026-11-25'; // 30 дней — пора (самый старый)

  const recs = getRecommendationDetails(state, new Date(2026, 11, 25, 12, 0));
  const spaced = recs.filter((item) => item.reason === 'spaced');
  assert.equal(spaced.length, 3);
  assert.deepEqual(spaced.map((item) => item.taskId), ['math_05', 'math_04', 'math_03']);
  assert.equal(spaced[0].daysSince, 30);
});

test('finalizeRussianExamIfReady начисляет бонусы за оценки 4/5 и закрытие очереди ошибок', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const state = createDefaultState(now);
  // Закрываем rus_02 из очереди ошибок при проверке Части 1
  addErrorToQueue(state, 'rus_02', { seed: 5, failedAt: '2026-12-20', fixesCount: 1 });
  state.errorQueue[0].lastFixAt = '2026-12-24';
  state.errorQueue[0].lastSessionId = 'prev-session';

  state.examHistory.push({
    id: 'p1-bonus-5',
    subject: 'russian',
    part: 'part1',
    variantId: 'p1_v01',
    status: 'pending_review',
    date: now.toISOString(),
    autoScore: 4,
    manualScore: null,
    primaryScore: null,
    maxScore: 12,
    grade: null,
    perTask: { rus_01: null, rus_02: 2, rus_03: 2 },
    reviews: {},
  });
  const item = enqueueReviewItem(state, { examId: 'p1-bonus-5', taskId: 'rus_01' }, now);
  resolveReviewItem(state, item.id, { points: 7 }, now);
  const finalized = finalizeRussianExamIfReady(state, 'p1-bonus-5', russianConfig, now);
  const expectedXp = XP_REWARDS.examCompleted + XP_REWARDS.grade5 + XP_REWARDS.errorWork;
  assert.equal(finalized.xpAwarded, expectedXp);
  assert.equal(state.gamification.xp, expectedXp);
  assert.ok(state.gamification.badges.includes('dictation_master'));
  assert.ok(state.gamification.badges.includes('russian_excellent'));

  // Проверка бонуса за «4»
  const state4 = createDefaultState(now);
  state4.examHistory.push({
    id: 'p1-bonus-4',
    subject: 'russian',
    part: 'part1',
    variantId: 'p1_v01',
    status: 'pending_review',
    date: now.toISOString(),
    autoScore: 4,
    manualScore: null,
    primaryScore: null,
    maxScore: 12,
    grade: null,
    perTask: { rus_01: null, rus_02: 2, rus_03: 2 },
    reviews: {},
  });
  const item4 = enqueueReviewItem(state4, { examId: 'p1-bonus-4', taskId: 'rus_01' }, now);
  resolveReviewItem(state4, item4.id, { points: 5 }, now);
  const finalized4 = finalizeRussianExamIfReady(state4, 'p1-bonus-4', russianConfig, now);
  assert.equal(finalized4.grade, 4);
  assert.equal(finalized4.xpAwarded, XP_REWARDS.examCompleted + XP_REWARDS.grade4);
  assert.equal(state4.gamification.badges.includes('russian_excellent'), false);
});

test('5 новых русских бейджей и разделение full_ready / full_ready_russian', () => {
  const badgeIds = BADGE_DEFINITIONS.map((b) => b.id);
  for (const id of ['dictation_master', 'stress_master', 'morpheme_architect', 'russian_excellent', 'full_ready_russian']) {
    assert.ok(badgeIds.includes(id), `Нет бейджа ${id}`);
  }
  const state = createDefaultState(new Date('2026-12-25T12:00:00Z'));
  const masteryRus = Object.fromEntries(RUSSIAN_TASK_IDS.map((id) => [id, 3]));
  masteryRus.rus_01 = 4;
  masteryRus.rus_04 = 4;
  masteryRus.rus_11 = 4;
  checkBadges(state, { masteryLevels: masteryRus, subject: 'russian', examGrade: 5 });
  assert.ok(state.gamification.badges.includes('full_ready_russian'));
  assert.ok(state.gamification.badges.includes('dictation_master'));
  assert.ok(state.gamification.badges.includes('stress_master'));
  assert.ok(state.gamification.badges.includes('morpheme_architect'));
  assert.ok(state.gamification.badges.includes('russian_excellent'));
  assert.equal(state.gamification.badges.includes('full_ready'), false);

  const masteryMath = Object.fromEntries(MATH_TASK_IDS.map((id) => [id, 3]));
  checkBadges(state, { masteryLevels: masteryMath, subject: 'math' });
  assert.ok(state.gamification.badges.includes('full_ready'));
});

test('6 фонов компаньона взаимоисключаются при экипировке и рисуются позади персонажа', () => {
  const backgrounds = COMPANION_ITEMS.filter((item) => item.slot === 'background');
  assert.equal(backgrounds.length, 6);
  const state = createDefaultState(new Date('2026-12-25T12:00:00Z'));
  state.gamification.stars = 200;

  purchaseAvatarItem(state, 'bg_forest');
  purchaseAvatarItem(state, 'bg_space');
  assert.equal(equipAvatarItem(state, 'bg_forest'), true);
  assert.ok(state.profile.avatar.equipped.includes('bg_forest'));

  assert.equal(equipAvatarItem(state, 'bg_space'), true);
  assert.equal(state.profile.avatar.equipped.includes('bg_forest'), false);
  assert.ok(state.profile.avatar.equipped.includes('bg_space'));

  const svg = createAvatarSvg(state.profile.avatar);
  const bgIndex = svg.indexOf('avatar-bg-clip');
  const owlIndex = svg.indexOf('<ellipse cx="120" cy="151"');
  assert.ok(bgIndex !== -1 && owlIndex !== -1 && bgIndex < owlIndex);
});

test('напоминание о бэкапе учитывает активность, 7 дней и отложение на 3 дня', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const fresh = createDefaultState(now);
  assert.equal(shouldShowBackupReminder(fresh, now), false);

  fresh.skills.math_01.attempts = 1;
  assert.equal(shouldShowBackupReminder(fresh, now), true);

  fresh.settings.lastBackupAt = '2026-12-20T12:00:00Z'; // 5 дней назад
  assert.equal(shouldShowBackupReminder(fresh, now), false);

  fresh.settings.lastBackupAt = '2026-12-17T12:00:00Z'; // 8 дней назад
  assert.equal(shouldShowBackupReminder(fresh, now), true);

  fresh.settings.backupReminderSnoozedUntil = '2026-12-27T12:00:00Z';
  assert.equal(shouldShowBackupReminder(fresh, now), false);

  const normalized = normalizeState({
    ...fresh,
    settings: { ...fresh.settings, backupReminderSnoozedUntil: 'bad-date' },
  }, now);
  assert.equal(normalized.settings.backupReminderSnoozedUntil, null);
});

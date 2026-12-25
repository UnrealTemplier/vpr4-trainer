import assert from 'node:assert/strict';
import test from 'node:test';

import {
  registerSubject,
  unregisterSubject,
} from '../js/engine/subject-registry.js';
import {
  MAX_RESOLVED_REVIEWS,
  compactResolvedReviewEntry,
  enqueueReviewItem,
  pruneResolvedReviews,
  resolveReviewItem,
  setPin,
  togglePinnedTopic,
  verifyPin,
} from '../js/state/parent-store.js';
import { migrateState } from '../js/state/migrations.js';
import {
  CORRUPTED_BACKUP_KEY,
  SCHEMA_VERSION,
  SCRATCHPAD_STORAGE_PREFIX,
  STORAGE_KEY,
  clearCorruptedBackup,
  createAdditionalProfile,
  createDefaultState,
  createMemoryStorage,
  createStateSnapshot,
  deleteProfile,
  getCorruptedBackup,
  listProfiles,
  loadState,
  loadStateDetailed,
  normalizeState,
  resetActiveProfileProgress,
  restoreStateSnapshot,
  saveState,
  switchProfile,
} from '../js/state/storage.js';

const NOW = new Date('2026-12-25T12:00:00Z');

test('миграция v1 -> v3 и v2 -> v3 сохраняет данные и убирает enabledSubjects', () => {
  const v2Raw = {
    schemaVersion: 2,
    profile: {
      name: 'Мария',
      createdAt: '2026-10-01T10:00:00Z',
      avatar: { base: 'fox', unlockedItems: ['glasses_basic'], equipped: ['glasses_basic'] },
    },
    gamification: { xp: 240, stars: 30, badges: ['first_steps'] },
    skills: { rus_04: { attempts: 5, correct: 4, recentHistory: [1, 1, 1, 1, 0], masteryLevel: 2 } },
    errorQueue: [{ taskId: 'rus_04', seed: 12 }],
    examHistory: [{
      id: 'rus-p1',
      subject: 'russian',
      part: 'part1',
      status: 'graded',
      date: '2026-12-10T10:00:00Z',
      primaryScore: 10,
      maxScore: 12,
      grade: 4,
      perTask: { rus_01: 6, rus_02: 2, rus_03: 2 },
    }],
    settings: {
      activeSubject: 'russian',
      enabledSubjects: ['russian'],
      ttsVoice: 'Anna',
      ttsRate: 0.9,
      ttsPauseSec: 6,
    },
    parent: {
      pinHash: 'a'.repeat(64),
      pinConfigured: true,
      pinnedTopics: ['rus_04', 'math_03'],
    },
    reviewQueue: [],
    pendingNotifications: [{ id: 'n1', createdAt: '2026-12-11T10:00:00Z', message: 'Проверено' }],
  };

  const migrated = migrateState(v2Raw, NOW);
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.activeProfileId, 'default');
  assert.ok(migrated.profiles.default);
  assert.equal('enabledSubjects' in migrated.settings, false);
  assert.equal(migrated.settings.activeSubject, 'russian');
  assert.equal(migrated.settings.ttsVoice, 'Anna');
  assert.deepEqual(migrated.profiles.default.parentPinnedTopics, ['rus_04', 'math_03']);

  const normalized = normalizeState(v2Raw, NOW);
  assert.equal(normalized.schemaVersion, SCHEMA_VERSION);
  assert.equal(normalized.profile.name, 'Мария');
  assert.equal(normalized.gamification.xp, 240);
  assert.equal(normalized.examHistory.length, 1);
  assert.equal(normalized.pendingNotifications.length, 1);
  assert.deepEqual(normalized.parent.pinnedTopics, ['rus_04', 'math_03']);
  assert.equal('enabledSubjects' in normalized.settings, false);
});

test('loadStateDetailed защищает повреждённый JSON и слишком новую версию от затирания', () => {
  const storage = createMemoryStorage();
  const broken = '{not valid json';
  storage.setItem(STORAGE_KEY, broken);

  const detailed = loadStateDetailed(storage, NOW);
  assert.equal(detailed.recoveredFromError, true);
  assert.ok(detailed.error instanceof Error);
  assert.equal(detailed.corruptedRaw, broken);
  assert.equal(storage.getItem(STORAGE_KEY), broken);
  assert.equal(getCorruptedBackup(storage), broken);

  clearCorruptedBackup(storage);
  assert.equal(getCorruptedBackup(storage), null);

  const futureRaw = JSON.stringify({ schemaVersion: 99, profile: { name: 'Будущее' } });
  storage.setItem(STORAGE_KEY, futureRaw);
  const futureDetailed = loadStateDetailed(storage, NOW);
  assert.equal(futureDetailed.recoveredFromError, true);
  assert.equal(storage.getItem(STORAGE_KEY), futureRaw);
  assert.equal(getCorruptedBackup(storage), futureRaw);
});

test('мультипрофили изолируют прогресс, сохраняют общие PIN и настройки и проходят round-trip', async () => {
  const storage = createMemoryStorage();
  const state = createDefaultState(NOW, 'Ребёнок');
  await setPin(state, '4321');
  state.settings.ttsVoice = 'Dmitry';
  state.gamification.xp = 300;
  state.gamification.stars = 40;
  togglePinnedTopic(state, 'math_01');

  const second = createAdditionalProfile(state, 'Родитель (тест)', NOW);
  assert.equal(second.name, 'Родитель (тест)');
  assert.equal(listProfiles(state).length, 2);

  switchProfile(state, second.id, NOW);
  assert.equal(state.activeProfileId, second.id);
  assert.equal(state.profile.name, 'Родитель (тест)');
  assert.equal(state.gamification.xp, 0);
  assert.deepEqual(state.parent.pinnedTopics, []);
  assert.equal(state.settings.ttsVoice, 'Dmitry');
  assert.equal(await verifyPin(state, '4321'), true);

  state.gamification.xp = 50;
  togglePinnedTopic(state, 'rus_05');
  saveState(state, storage);

  const reloaded = loadState(storage, NOW);
  assert.equal(reloaded.activeProfileId, second.id);
  assert.equal(reloaded.gamification.xp, 50);
  assert.deepEqual(reloaded.parent.pinnedTopics, ['rus_05']);
  assert.throws(() => deleteProfile(reloaded, second.id), /активный/);

  switchProfile(reloaded, 'default', NOW);
  assert.equal(reloaded.gamification.xp, 300);
  assert.deepEqual(reloaded.parent.pinnedTopics, ['math_01']);

  assert.equal(deleteProfile(reloaded, second.id), true);
  assert.equal(listProfiles(reloaded).length, 1);
  assert.throws(() => deleteProfile(reloaded, 'default'), /единственный/);
});

test('resetActiveProfileProgress сбрасывает прогресс и черновики, но сохраняет PIN, настройки и другие профили', async () => {
  const storage = createMemoryStorage();
  storage.setItem(`${SCRATCHPAD_STORAGE_PREFIX}math_01:10`, '2 + 2 = 4');
  storage.setItem(`${SCRATCHPAD_STORAGE_PREFIX}rus_04:5`, 'заметка');
  storage.setItem('unrelated_key', 'keep-me');

  const state = createDefaultState(NOW, 'Артём');
  await setPin(state, '2580');
  state.settings.ttsRate = 0.75;
  state.gamification.xp = 500;
  state.gamification.stars = 90;
  state.skills.math_01.attempts = 10;
  state.errorQueue.push({ taskId: 'math_01', seed: 10 });
  state.examHistory.push({ id: 'ex1', date: NOW.toISOString(), subject: 'math', primaryScore: 15, maxScore: 18, grade: 5 });
  state.activeExam = {
    id: 'ex-active',
    startedAt: NOW.toISOString(),
    endsAt: NOW.toISOString(),
    tasks: [{ taskId: 'math_01', number: 1, seed: 1, maxPoints: 1 }],
  };
  togglePinnedTopic(state, 'math_01');
  const sibling = createAdditionalProfile(state, 'Сестра', NOW);
  switchProfile(state, sibling.id, NOW);
  state.gamification.xp = 123;
  switchProfile(state, 'default', NOW);

  resetActiveProfileProgress(state, NOW, storage);
  assert.equal(state.profile.name, 'Артём');
  assert.equal(state.gamification.xp, 0);
  assert.equal(state.gamification.stars, 0);
  assert.equal(state.skills.math_01.attempts, 0);
  assert.deepEqual(state.errorQueue, []);
  assert.deepEqual(state.examHistory, []);
  assert.deepEqual(state.reviewQueue, []);
  assert.deepEqual(state.pendingNotifications, []);
  assert.equal(state.activeExam, undefined);
  assert.deepEqual(state.parent.pinnedTopics, []);
  assert.equal(state.settings.ttsRate, 0.75);
  assert.equal(await verifyPin(state, '2580'), true);
  assert.equal(storage.getItem(`${SCRATCHPAD_STORAGE_PREFIX}math_01:10`), null);
  assert.equal(storage.getItem(`${SCRATCHPAD_STORAGE_PREFIX}rus_04:5`), null);
  assert.equal(storage.getItem('unrelated_key'), 'keep-me');

  switchProfile(state, sibling.id, NOW);
  assert.equal(state.gamification.xp, 123);
});

test('reviewQueue компактизирует resolved-записи и ограничивает их число, не теряя pending', () => {
  const state = createDefaultState(NOW);
  const heavyTask = {
    id: 'rus_06',
    subject: 'russian',
    taskNumber: 6,
    title: 'Основная мысль текста',
    variantId: 'p2_v01',
    maxPoints: 2,
    prompt: 'Определи основную мысль текста. '.repeat(20),
    readingText: { title: 'Длинный текст', paragraphs: ['Абзац '.repeat(100)] },
    dictation: { chunks: ['Фраза '.repeat(50)] },
    hints: ['Подсказка 1', 'Подсказка 2'],
    solutionSteps: ['Шаг 1', 'Шаг 2'],
    rubric: [{ id: 'k1', maxPoints: 2 }],
  };

  const pendingItem = enqueueReviewItem(state, { taskId: 'rus_06', task: structuredClone(heavyTask) }, NOW);
  assert.equal(pendingItem.task.readingText.title, 'Длинный текст');

  const resolvedItem = enqueueReviewItem(state, { taskId: 'rus_06', task: structuredClone(heavyTask) }, NOW);
  resolveReviewItem(state, resolvedItem.id, { points: 2, comment: 'Отлично' }, NOW);
  assert.equal(resolvedItem.task.readingText, undefined);
  assert.equal(resolvedItem.task.dictation, undefined);
  assert.equal(resolvedItem.task.hints, undefined);
  assert.equal(resolvedItem.task.solutionSteps, undefined);
  assert.equal(resolvedItem.task.variantId, 'p2_v01');
  assert.equal(resolvedItem.task.promptSnippet.length, 160);
  assert.deepEqual(resolvedItem.task.rubric, [{ id: 'k1', maxPoints: 2 }]);

  const bulk = [pendingItem];
  for (let i = 0; i < MAX_RESOLVED_REVIEWS + 25; i += 1) {
    bulk.push(compactResolvedReviewEntry({
      id: `res_${i}`,
      taskId: 'rus_06',
      status: 'resolved',
      createdAt: new Date(NOW.getTime() + i * 1000).toISOString(),
      resolvedAt: new Date(NOW.getTime() + i * 1000).toISOString(),
      task: structuredClone(heavyTask),
    }));
  }
  const pruned = pruneResolvedReviews(bulk, MAX_RESOLVED_REVIEWS);
  assert.equal(pruned.filter((item) => item.status === 'pending').length, 1);
  assert.equal(pruned.filter((item) => item.status === 'resolved').length, MAX_RESOLVED_REVIEWS);
  assert.ok(pruned.some((item) => item.id === `res_${MAX_RESOLVED_REVIEWS + 24}`));
  assert.ok(!pruned.some((item) => item.id === 'res_0'));
});

test('createStateSnapshot и restoreStateSnapshot атомарно откатывают состояние', () => {
  const state = createDefaultState(NOW, 'До');
  state.gamification.xp = 100;
  const snapshot = createStateSnapshot(state);

  state.gamification.xp = 999;
  state.profile.name = 'После';
  state.extraTempField = 'удалить';

  restoreStateSnapshot(state, snapshot);
  assert.equal(state.gamification.xp, 100);
  assert.equal(state.profile.name, 'До');
  assert.equal('extraTempField' in state, false);
});

test('storage и migrations поддерживают динамически зарегистрированный предмет с номером > 15', () => {
  registerSubject({
    id: 'world',
    prefix: 'wld_',
    label: 'Окружающий мир',
    dativeLabel: 'окружающему миру',
    taskIds: ['wld_16'],
    maxTaskNumber: 16,
    parts: null,
    defaultMaxScore: () => 22,
  });
  try {
    const raw = {
      schemaVersion: 2,
      settings: { activeSubject: 'world' },
      parent: { pinnedTopics: ['wld_16'] },
      examHistory: [{
        id: 'wld-exam',
        date: NOW.toISOString(),
        perTask: { wld_16: 2 },
        tasks: [{ taskId: 'wld_16', number: 16, seed: 5, maxPoints: 2 }],
      }],
    };
    const normalized = normalizeState(raw, NOW);
    assert.equal(normalized.settings.activeSubject, 'world');
    assert.deepEqual(normalized.parent.pinnedTopics, ['wld_16']);
    assert.equal(normalized.examHistory[0].subject, 'world');
    assert.equal(normalized.examHistory[0].maxScore, 22);
    assert.equal(normalized.examHistory[0].tasks[0].number, 16);
  } finally {
    unregisterSubject('world');
  }
});

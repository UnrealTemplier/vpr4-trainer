import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';

import { createSubjectBankLoader } from '../js/engine/subject-bank.js';
import {
  buildVariantExam,
  selectUnseenVariant,
} from '../js/engine/exam-builder.js';
import {
  createExamSession,
  generateSessionTasks,
} from '../js/engine/exam-session.js';
import {
  registerSubject,
  unregisterSubject,
} from '../js/engine/subject-registry.js';
import { routeBankSubjects } from '../js/app.js';
import {
  createSubjectExamHistoryEntry,
  evaluateSubjectExamSession,
} from '../js/ui/views/subject-exam.js';
import {
  groupReviewItems,
  isRubricReviewTask,
  resolveReviewTask,
} from '../js/ui/views/parent/review-queue.js';
import { summarizeSubjectBanks } from '../js/ui/views/parent/parent-settings.js';

const worldConfig = {
  vprYear: 2027,
  subject: 'world',
  exam: { title: 'ВПР по окружающему миру', totalMaxPoints: 3, durationMinutes: 45 },
  topics: [
    { taskId: 'world_01', number: 1, title: 'Природа', maxPoints: 1, checkType: 'auto', widgetType: 'text_input' },
    { taskId: 'world_02', number: 2, title: 'Развёрнутый ответ', maxPoints: 2, checkType: 'manual', widgetType: 'rubric_text' },
  ],
  gradeThresholds: [
    { grade: 2, minPoints: 0, maxPoints: 1 },
    { grade: 3, minPoints: 2, maxPoints: 2 },
    { grade: 4, minPoints: 3, maxPoints: 3 },
  ],
};

const worldVariants = [
  { id: 'w_v01', verified: true },
  { id: 'w_v02', verified: true },
  { id: 'w_v03', verified: false },
];

function makeWorldGenerator(number, taskId, maxPoints, checkType) {
  return {
    meta: {
      id: taskId,
      taskNumber: number,
      subject: 'world',
      title: `Тема ${number}`,
      maxPoints,
      checkType,
      widgetType: checkType === 'manual' ? 'rubric_text' : 'text_input',
    },
    generate(seed, difficulty, options = {}) {
      const variant = typeof options.variant === 'object' ? options.variant?.id : options.variant;
      return {
        id: taskId,
        taskNumber: number,
        subject: 'world',
        seed,
        difficulty,
        maxPoints,
        checkType,
        widgetType: this.meta.widgetType,
        promptHtml: `Условие ${taskId}`,
        inputSchema: { type: 'text', widgetType: this.meta.widgetType },
        correctAnswer: number === 1 ? 'да' : 'эталон',
        variantId: variant ?? null,
        hints: [],
        solutionSteps: [],
      };
    },
    evaluate(answer, task) {
      const full = String(answer ?? '') === String(task.correctAnswer ?? '');
      return {
        points: full ? maxPoints : 0,
        isFullCorrect: full,
        feedback: full ? 'Верно' : 'Есть ошибка',
        ...(checkType === 'manual' ? { needsManualReview: true } : {}),
      };
    },
  };
}

const worldGenerators = [
  makeWorldGenerator(1, 'world_01', 1, 'auto'),
  makeWorldGenerator(2, 'world_02', 2, 'manual'),
];

registerSubject({
  id: 'world',
  prefix: 'world_',
  label: 'Окружающий мир',
  dativeLabel: 'окружающему миру',
  configPath: 'config/world-vpr2027.json',
  taskIds: ['world_01', 'world_02'],
  maxTaskNumber: 2,
  parts: null,
  defaultMaxScore: () => 3,
  manualTaskIds: ['world_02'],
  hybridTaskIds: [],
  getGenerator: (key) => worldGenerators.find((generator) => (
    generator.meta.id === key || generator.meta.taskNumber === Number(key)
  )) ?? null,
  getRegisteredGenerators: () => worldGenerators,
  hasGenerator: (key) => Boolean(worldGenerators.find((generator) => (
    generator.meta.id === key || generator.meta.taskNumber === Number(key)
  ))),
  needsBankPreload: true,
  preloadBanks: async () => null,
  isBanksLoaded: () => true,
  getConfig: () => worldConfig,
  getVariants: () => worldVariants,
  getVariantById: (id) => worldVariants.find((item) => item.id === id) ?? null,
  getDrillsBank: () => ({ materialsItems: [{ verified: true }, { verified: false }] }),
});

after(() => unregisterSubject('world'));

test('универсальный загрузчик читает банки и фильтрует верифицированные записи', async () => {
  const loader = createSubjectBankLoader({
    subject: 'russian-test',
    configPath: '../../config/russian-vpr2027.json',
    bankPaths: {
      part1: '../../data/russian/variants-part1.json',
      part2: '../../data/russian/variants-part2.json',
      drills: '../../data/russian/drills-bank.json',
    },
  });
  const [first, second] = await Promise.all([loader.preloadBanks(), loader.preloadBanks()]);
  assert.equal(first, second);
  assert.equal(loader.isBanksLoaded(), true);
  assert.equal(loader.getConfig().vprYear, 2027);
  assert.equal(loader.getVariants({ part: 'part1' }).length, 10);
  assert.equal(loader.getVariants({ part: 'part2', verifiedOnly: false }).length, 10);
  assert.equal(loader.getDrillsBank().stressWords.length, 80);
  assert.equal(loader.getBank('drills').morphologyItems.length, 40);
  assert.equal(loader.sampleUnique([1, 1, 2], 2, 7).length, 2);
  loader.resetBanksCache();
  assert.equal(loader.isBanksLoaded(), false);
});

test('загрузчик не содержит top-level импортов node:', async () => {
  const source = await readFile(new URL('../js/engine/subject-bank.js', import.meta.url), 'utf8');
  assert.equal(/^import\s+.*from\s+['"]node:/m.test(source), false);
});

test('buildVariantExam выбирает только верифицированный вариант и передаёт его генераторам', () => {
  const variant = buildVariantExam(worldConfig, worldVariants, 42, {
    variant: 'w_v02',
    examHistory: [],
  });
  assert.equal(variant.subject, 'world');
  assert.equal(variant.part, null);
  assert.equal(variant.variantId, 'w_v02');
  assert.equal(variant.tasks.length, 2);
  assert.ok(variant.tasks.every((task) => task.variantId === 'w_v02' && task.subject === 'world'));
  assert.throws(() => buildVariantExam(worldConfig, worldVariants, 42, { variant: 'w_v03' }), /верифицированный/i);
});

test('selectUnseenVariant учитывает предмет и одночастевой режим', () => {
  const history = [{ subject: 'world', part: null, variantId: 'w_v01', date: '2026-12-01T00:00:00Z' }];
  const selected = selectUnseenVariant(worldVariants, history, 'world', null, 7);
  assert.equal(selected.id, 'w_v02');
  const built = buildVariantExam(worldConfig, worldVariants, 7, { examHistory: history });
  assert.equal(built.variantId, 'w_v02');
});

test('сессия сохраняет поля предмета, вариант и highlights', () => {
  const variant = buildVariantExam(worldConfig, worldVariants, 11, { variant: 'w_v01' });
  const session = createExamSession(variant, new Date('2026-12-26T10:00:00Z'), {
    highlights: ['world_01'],
  });
  const tasks = generateSessionTasks(session);
  assert.equal(session.subject, 'world');
  assert.equal(session.part, null);
  assert.equal(session.variantId, 'w_v01');
  assert.deepEqual(session.highlights, ['world_01']);
  assert.ok(tasks.every((task) => task.subject === 'world' && task.part === null && task.variantId === 'w_v01'));
});

test('оценка отделяет автоматические баллы и ручную проверку', () => {
  const variant = buildVariantExam(worldConfig, worldVariants, 12, { variant: 'w_v01' });
  const session = createExamSession(variant, new Date('2026-12-26T10:00:00Z'), {
    answers: { world_01: 'да', world_02: 'мой ответ' },
  });
  const tasks = generateSessionTasks(session);
  const evaluation = evaluateSubjectExamSession(session, tasks, session.answers);
  assert.equal(evaluation.autoScore, 1);
  assert.equal(evaluation.perTask.world_01, 1);
  assert.equal(evaluation.perTask.world_02, null);
  assert.equal(evaluation.reviewTasks.length, 1);
  const entry = createSubjectExamHistoryEntry(session, evaluation, new Date('2026-12-26T10:45:00Z'));
  assert.equal(entry.subject, 'world');
  assert.equal(entry.status, 'pending_review');
  assert.equal(entry.durationSec, 2700);
});

test('очередь родителя восстанавливает вариант через дескриптор предмета', () => {
  const task = resolveReviewTask({ taskId: 'world_02', variantId: 'w_v02', seed: 5 });
  assert.equal(task.id, 'world_02');
  assert.equal(task.variantId, 'w_v02');
  assert.equal(isRubricReviewTask({ taskId: 'world_02' }, task), true);
  const autoTask = resolveReviewTask({ taskId: 'world_01', variantId: 'w_v02', seed: 5 });
  assert.equal(isRubricReviewTask({ taskId: 'world_01' }, autoTask), false);
  const state = {
    examHistory: [{ id: 'exam-world', subject: 'world', part: null, date: '2026-12-26T10:00:00Z' }],
    reviewQueue: [{ examId: 'exam-world', taskId: 'world_02', status: 'pending', createdAt: '2026-12-26T10:00:00Z' }],
  };
  const groups = groupReviewItems(state);
  assert.match(groups[0].title, /Окружающий мир/);
  assert.doesNotMatch(groups[0].title, /Русский/);
});

test('сводка банков и предзагрузка маршрута используют реестр предметов', () => {
  const rows = summarizeSubjectBanks([getWorldDescriptor()]);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.id === 'world:variants').verified, 2);
  assert.equal(rows.find((row) => row.id === 'world:materialsItems').loaded, 2);
  const subjects = routeBankSubjects({ name: 'exam', subject: 'world', params: {} }, { examHistory: [] });
  assert.deepEqual(subjects.map((item) => item.id), ['world']);
});

function getWorldDescriptor() {
  return {
    id: 'world',
    label: 'Окружающий мир',
    needsBankPreload: true,
    parts: null,
    getVariants: () => worldVariants,
    getDrillsBank: () => ({ materialsItems: [{ verified: true }, { verified: false }] }),
  };
}

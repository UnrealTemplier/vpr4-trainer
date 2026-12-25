import assert from 'node:assert/strict';
import test from 'node:test';

import task01 from '../js/generators/math/task01.js';
import task02 from '../js/generators/math/task02.js';
import task03 from '../js/generators/math/task03.js';
import task04 from '../js/generators/math/task04.js';
import task07 from '../js/generators/math/task07.js';
import task08 from '../js/generators/math/task08.js';
import task09 from '../js/generators/math/task09.js';
import task10 from '../js/generators/math/task10.js';
import task11 from '../js/generators/math/task11.js';
import { runTask } from '../js/engine/task-runner.js';
import { XP_REWARDS, awardXp } from '../js/state/gamification.js';
import { addErrorToQueue } from '../js/state/mastery.js';
import {
  createDefaultState,
  createMemoryStorage,
  loadState,
  saveState,
} from '../js/state/storage.js';
import { runQa } from '../qa-cli.mjs';

test('task10: маршрут без спойлера, зеркало без дублирования, монотонные кубики', () => {
  let routeCount = 0;
  let mirrorCount = 0;
  let cubesCount = 0;

  for (let seed = 1; seed <= 250; seed += 1) {
    const difficulty = (seed % 3) + 1;
    const task = task10.generate(seed, difficulty);

    if (task.subType === 'route') {
      routeCount += 1;
      assert.equal(task.visualSvg.includes('<polyline'), false, `route visualSvg не должен содержать polyline (seed=${seed})`);
      assert.equal(typeof task.solutionSvg, 'string');
      assert.equal(task.solutionSvg.includes('<polyline'), true, `route solutionSvg должен содержать polyline (seed=${seed})`);
      assert.equal(task.visualSvg.includes('старт'), true);
    }

    if (task.subType === 'mirror') {
      mirrorCount += 1;
      assert.equal(task.promptHtml.includes('Фон вариантов:'), false);
      const topWordMatch = task.visualSvg.match(/<text x="400" y="135"[^>]*>/);
      assert.ok(topWordMatch, 'Должен быть верхний текст надписи на стекле');
      assert.equal(topWordMatch[0].includes('scale(-1, 1)'), false, 'Верхний текст не должен быть заранее отзеркален');
      assert.equal(task.visualSvg.includes('Надпись на стекле'), true);

      const verticalMatches = [...task.visualSvg.matchAll(/translate\(0, (\d+)\) scale\(1, -1\)/g)];
      assert.equal(verticalMatches.length, 1, 'Должен быть ровно один вертикально отражённый вариант');
      const pivotTwice = Number(verticalMatches[0][1]);
      assert.ok(pivotTwice === 660 || pivotTwice === 1000, `Отражение должно быть относительно center.y карточки, получено ${pivotTwice}`);
    }

    if (task.subType === 'cubes') {
      cubesCount += 1;
      const heights = task.heights;
      assert.equal(heights[0][0], task.dimensions.height, 'Задний столбик должен иметь максимальную высоту');
      for (let r = 0; r < heights.length; r += 1) {
        for (let c = 0; c < heights[r].length; c += 1) {
          if (r > 0) {
            assert.ok(heights[r - 1][c] >= heights[r][c], `Нарушена монотонность по строкам (seed=${seed})`);
          }
          if (c > 0) {
            assert.ok(heights[r][c - 1] >= heights[r][c], `Нарушена монотонность по столбцам (seed=${seed})`);
          }
        }
      }
      assert.equal(task.promptHtml.includes('прямоугольник'), true);
    }
  }

  assert.ok(routeCount > 20 && mirrorCount > 20 && cubesCount > 20);
});

test('подсказки в №1, №2, №4 (календарь) и №7 не раскрывают итоговый ответ', () => {
  for (let seed = 1; seed <= 120; seed += 1) {
    const difficulty = (seed % 3) + 1;
    for (const generator of [task01, task02, task07]) {
      const task = generator.generate(seed, difficulty);
      const ans = String(task.correctAnswer);
      for (const hint of task.hints) {
        assert.equal(hint.includes(`= ${ans}`), false, `${generator.meta.id} seed=${seed}: подсказка раскрывает '= ${ans}': ${hint}`);
        assert.equal(hint.includes(`Ответ: ${ans}`), false, `${generator.meta.id} seed=${seed}: подсказка раскрывает 'Ответ: ${ans}': ${hint}`);
      }
    }

    const t4 = task04.generate(seed, difficulty);
    if (t4.subType === 'calendar') {
      const ans = String(t4.correctAnswer);
      for (const hint of t4.hints) {
        assert.equal(hint.includes(`= ${ans}`), false, `math_04 calendar seed=${seed}: ${hint}`);
        assert.equal(hint.includes(`Ответ: ${ans}`), false, `math_04 calendar seed=${seed}: ${hint}`);
      }
    }
  }
});

test('языковые и содержательные правки в №3, №4, №9 и №11', () => {
  let sawTask4OneDay = false;
  let sawTask9Floors = false;
  let sawTask11Saw = false;
  let sawTask11Age = false;
  let sawTask11Heads = false;

  for (let seed = 1; seed <= 200; seed += 1) {
    const difficulty = (seed % 3) + 1;

    const t3 = task03.generate(seed, difficulty);
    assert.equal(t3.promptHtml.includes('пластилин'), false);
    assert.equal(t3.visualSvg.includes('пластилин'), false);

    const t4 = task04.generate(seed, difficulty);
    if (t4.subType === 'calendar') {
      assert.equal(/в (вторник|среда|пятница|суббота)\b/.test(t4.promptHtml), false, t4.promptHtml);
      if (t4.correctAnswer === 1) {
        sawTask4OneDay = true;
        assert.equal(t4.solutionSteps.some((s) => s.includes('прошёл 1 день')), true);
      } else {
        assert.equal(t4.solutionSteps.some((s) => s.includes(`прошло ${t4.correctAnswer}`)), true);
      }
    }

    const t9 = task09.generate(seed, difficulty);
    assert.equal(/в (вторник|среда|пятница)\b/.test(t9.promptHtml), false, t9.promptHtml);
    assert.equal(t9.solutionSteps.some((s) => /24 вариантов/.test(s)), false, t9.solutionSteps.join(' | '));
    assert.equal(t9.solutionSteps.some((s) => /24 варианта|120 вариантов/.test(s)), true, t9.solutionSteps.join(' | '));
    if (t9.subType === 'floors') {
      sawTask9Floors = true;
      assert.equal(t9.promptHtml.includes('Этаж «'), false, t9.promptHtml);
    }

    const t11 = task11.generate(seed, difficulty);
    assert.equal(t11.promptHtml.includes('Брёвно'), false);
    assert.equal(t11.hints.some((h) => h.includes('брёвна')), false);
    if (t11.subType === 'intervals' && t11.parameters.variant === 'saw') {
      sawTask11Saw = true;
      assert.equal(t11.promptHtml.includes('Бревно'), true);
    }
    if (t11.subType === 'age') {
      sawTask11Age = true;
      assert.ok(t11.parameters.mom - t11.parameters.daughter >= 20, `Разница возраста слишком мала: ${JSON.stringify(t11.parameters)}`);
    }
    if (t11.subType === 'heads_legs') {
      sawTask11Heads = true;
      const b = t11.parameters.bicycles;
      const expected = b % 100 >= 11 && b % 100 <= 14
        ? 'велосипедов'
        : (b % 10 === 1 ? 'велосипед' : (b % 10 >= 2 && b % 10 <= 4 ? 'велосипеда' : 'велосипедов'));
      assert.equal(t11.solutionSteps[0].includes(`Если все ${b} ${expected}`), true, t11.solutionSteps[0]);
    }
  }

  assert.ok(sawTask4OneDay && sawTask9Floors && sawTask11Saw && sawTask11Age && sawTask11Heads);
});

test('errorQueueClearedCount сохраняется, начисляет +20 XP и выдаёт бейдж error_work', () => {
  const storage = createMemoryStorage();
  const state = createDefaultState(new Date('2026-12-01T10:00:00Z'));

  const taskIds = ['math_01', 'math_02', 'math_04'];
  for (let i = 0; i < taskIds.length; i += 1) {
    const taskId = taskIds[i];
    const num = Number(taskId.slice(-2));
    addErrorToQueue(state, taskId, { seed: 10 + i, failedAt: '2026-12-01', fixesCount: 0 });
    const g = { math_01: task01, math_02: task02, math_04: task04 }[taskId];
    const task = g.generate(10 + i, 1);

    const day1 = runTask({
      generator: g,
      task,
      userAnswer: task.correctAnswer,
      state,
      hintsUsed: 0,
      hardBonus: true,
      sessionId: `s1_${num}`,
      now: new Date('2026-12-02T10:00:00Z'),
    });
    assert.equal(day1.stateUpdate.xpAwarded, XP_REWARDS.correctWithoutHints);

    const day2 = runTask({
      generator: g,
      task,
      userAnswer: task.correctAnswer,
      state,
      hintsUsed: 0,
      hardBonus: true,
      sessionId: `s2_${num}`,
      now: new Date('2026-12-04T10:00:00Z'),
    });
    assert.equal(day2.stateUpdate.xpAwarded, XP_REWARDS.correctWithoutHints + XP_REWARDS.errorWork);
  }

  assert.equal(state.gamification.errorQueueClearedCount, 3);
  assert.equal(state.gamification.badges.includes('error_work'), true);

  saveState(state, storage);
  const reloaded = loadState(storage);
  assert.equal(reloaded.gamification.errorQueueClearedCount, 3);
  assert.equal(reloaded.gamification.badges.includes('error_work'), true);
});

test('формула XP за сложные задания №8, №10, №11 и сквозной no_hints', () => {
  const state = createDefaultState(new Date('2026-12-01T10:00:00Z'));
  const t8 = task08.generate(1, 1);
  const t9 = task09.generate(1, 3);
  const t10 = task10.generate(1, 2);
  const t11 = task11.generate(1, 3);
  const t1 = task01.generate(1, 2);

  const r8 = runTask({ generator: task08, task: t8, userAnswer: t8.correctAnswer, state, hintsUsed: 0, hardBonus: true, now: new Date('2026-12-01T10:00:00Z') });
  const r9 = runTask({ generator: task09, task: t9, userAnswer: t9.correctAnswer, state, hintsUsed: 0, hardBonus: true, now: new Date('2026-12-01T10:05:00Z') });
  const r10 = runTask({ generator: task10, task: t10, userAnswer: t10.correctAnswer, state, hintsUsed: 0, hardBonus: true, now: new Date('2026-12-01T10:10:00Z') });
  const r11 = runTask({ generator: task11, task: t11, userAnswer: t11.correctAnswer, state, hintsUsed: 0, hardBonus: true, now: new Date('2026-12-01T10:15:00Z') });
  const r1 = runTask({ generator: task01, task: t1, userAnswer: t1.correctAnswer, state, hintsUsed: 0, hardBonus: true, now: new Date('2026-12-01T10:20:00Z') });

  assert.equal(r8.stateUpdate.xpAwarded, 25);
  assert.equal(r9.stateUpdate.xpAwarded, 15);
  assert.equal(r10.stateUpdate.xpAwarded, 25);
  assert.equal(r11.stateUpdate.xpAwarded, 25);
  assert.equal(r1.stateUpdate.xpAwarded, 15);
  assert.equal(state.gamification.noHintStreak, 5);
  assert.equal(state.gamification.badges.includes('no_hints'), true);

  const rHint = runTask({ generator: task11, task: t11, userAnswer: t11.correctAnswer, state, hintsUsed: 1, hardBonus: true, now: new Date('2026-12-01T10:25:00Z') });
  assert.equal(rHint.stateUpdate.xpAwarded, 8);
  assert.equal(state.gamification.noHintStreak, 0);
});

test('заморозка стрика работает при пропуске 2 дней подряд', () => {
  const state = createDefaultState(new Date('2026-12-01T10:00:00Z'));
  awardXp(state, 30, { now: new Date('2026-12-01T10:00:00Z') });
  assert.equal(state.gamification.streak.current, 1);
  assert.equal(state.gamification.streak.freezesLeft, 2);

  // Пропуск 2 и 3 декабря (gap = 3, нужно 2 заморозки)
  awardXp(state, 30, { now: new Date('2026-12-04T10:00:00Z') });
  assert.equal(state.gamification.streak.current, 2);
  assert.equal(state.gamification.streak.freezesLeft, 0);

  // При отсутствии заморозок серия сбрасывается
  awardXp(state, 30, { now: new Date('2026-12-06T10:00:00Z') });
  assert.equal(state.gamification.streak.current, 1);
  assert.equal(state.gamification.streak.freezesLeft, 0);
});

test('runQa проверяет суммарную долю дублей и уникальность (promptHtml + visualSvg)', () => {
  let seq = 0;
  const dupTextGen = {
    meta: {
      id: 'math_01',
      subject: 'math',
      vprYear: 2027,
      taskNumber: 1,
      maxPoints: 1,
      codifierTopic: '1.1 Тест',
      supportsDifficulty: true,
    },
    generate(seed) {
      seq += 1;
      // Первые 5 вызовов — основной цикл (iterations=5); далее 3 пары дублей (6% > 5%) при макс. группе 2 (4% <= 5%)
      const entropyIdx = seq - 5;
      const bucket = entropyIdx >= 1 && entropyIdx <= 6
        ? `pair_${Math.ceil(entropyIdx / 2)}`
        : `unique_${seq}`;
      return {
        id: 'math_01',
        subject: 'math',
        vprYear: 2027,
        taskNumber: 1,
        maxPoints: 1,
        codifierTopic: '1.1 Тест',
        seed,
        promptHtml: `Текст ${bucket}`,
        visualSvg: null,
        hints: ['h1', 'h2'],
        solutionSteps: ['s1'],
        correctAnswer: 1,
      };
    },
    evaluate(ans, task) {
      const ok = ans === task.correctAnswer;
      return { points: ok ? 1 : 0, isFullCorrect: ok, feedback: '' };
    },
  };
  const failRes = runQa({ generators: [dupTextGen], iterations: 5, entropyIterations: 50 });
  assert.equal(failRes.passed, false);
  assert.equal(failRes.failures.some((f) => f.invariant === '7. Энтропия'), true);

  let vseq = 0;
  const visualGen = {
    meta: {
      id: 'math_05',
      subject: 'math',
      vprYear: 2027,
      taskNumber: 5,
      maxPoints: 2,
      codifierTopic: '4.1 Тест',
      supportsDifficulty: true,
    },
    generate(seed) {
      vseq += 1;
      return {
        id: 'math_05',
        subject: 'math',
        vprYear: 2027,
        taskNumber: 5,
        maxPoints: 2,
        codifierTopic: '4.1 Тест',
        seed,
        promptHtml: 'Одинаковый текст для всех задач',
        visualSvg: `<svg viewBox="0 0 100 100"><rect x="${vseq % 50}" y="10" width="10" height="10"/></svg>`,
        hints: ['h1', 'h2'],
        solutionSteps: ['s1'],
        correctAnswer: 1,
      };
    },
    evaluate(ans, task) {
      const ok = ans === task.correctAnswer;
      return { points: ok ? 2 : 0, isFullCorrect: ok, feedback: '' };
    },
  };
  const passRes = runQa({ generators: [visualGen], iterations: 5, entropyIterations: 50 });
  assert.equal(passRes.passed, true);
});

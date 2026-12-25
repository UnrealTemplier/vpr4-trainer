import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeReadingText,
} from '../js/ui/widgets/text-reader.js';
import {
  calculateRubricScore,
  normalizeRubricAnswer,
  parsePlanText,
} from '../js/ui/widgets/rubric-checker.js';
import {
  isStressVowel,
  normalizeStressWords,
  scoreStressAnswers,
} from '../js/ui/widgets/stress-picker.js';

test('текст читалки сохраняет абзацы и сквозную нумерацию предложений', () => {
  const result = normalizeReadingText({
    paragraphs: [
      [{ num: 1, text: 'Первое предложение.' }, { num: 2, text: 'Второе предложение.' }],
      [{ num: 3, text: 'Третье предложение.' }],
    ],
  });
  assert.equal(result.sentences.length, 3);
  assert.deepEqual(result.sentences.map((sentence) => sentence.number), [1, 2, 3]);
  assert.deepEqual(result.sentences.map((sentence) => sentence.sentenceIndex), [0, 1, 0]);
  assert.deepEqual(result.paragraphs.map((paragraph) => paragraph.sentences.length), [2, 1]);
});

test('читалка принимает простой текст и нумерует предложения с единицы', () => {
  const result = normalizeReadingText('Первое предложение. Второе предложение!');
  assert.deepEqual(result.sentences.map((sentence) => sentence.text), [
    'Первое предложение.',
    'Второе предложение!',
  ]);
  assert.deepEqual(result.sentences.map((sentence) => sentence.number), [1, 2]);
});

test('виджет ударений принимает гласную ё и проверяет все граничные баллы', () => {
  const words = normalizeStressWords([
    { word: 'шофёр', stressIndex: 3 },
    { word: 'документ', stressIndex: 5 },
    { word: 'квартал', stressIndex: 5 },
    { word: 'портфель', stressIndex: 5 },
  ]);
  assert.equal(isStressVowel('ё'), true);
  assert.equal(scoreStressAnswers([3, 5, 5, 5], words).points, 2);
  assert.equal(scoreStressAnswers([3, 5, 5, 0], words).points, 1);
  assert.equal(scoreStressAnswers([0, 0, 0, 0], words).points, 0);
  assert.equal(scoreStressAnswers([3, 5], words).points, 0);
});

test('ответ по критериям ограничивает баллы и сохраняет идентификаторы', () => {
  const criteria = [
    { id: 'c1', label: 'Первый критерий', maxPoints: 2 },
    { id: 'c2', label: 'Второй критерий', maxPoints: 1 },
  ];
  const result = calculateRubricScore([
    { criterionId: 'c1', score: 5 },
    { criterionId: 'c2', score: 1 },
  ], criteria, 3);
  assert.deepEqual(result.rubricScores, [
    { criterionId: 'c1', score: 2 },
    { criterionId: 'c2', score: 1 },
  ]);
  assert.equal(result.totalPoints, 3);
  assert.equal(result.maxPoints, 3);
  const fromStrings = calculateRubricScore(['2', '1'], criteria, 3);
  assert.equal(fromStrings.totalPoints, 3);
  const bounded = calculateRubricScore([{ score: -4 }, { score: 9 }], criteria, -3);
  assert.equal(bounded.totalPoints, 0);
  assert.equal(bounded.maxPoints, 0);
});

test('план текста преобразуется в список пунктов без нумерации', () => {
  assert.deepEqual(parsePlanText(`1. Подготовка.
2) Посадка.
Третье.`), [
    'Подготовка.',
    'Посадка.',
    'Третье.',
  ]);
  assert.deepEqual(normalizeRubricAnswer({ mode: 'text', text: '1. Один.\n2. Два.' }, true), {
    mode: 'text',
    text: '1. Один.\n2. Два.',
    items: ['Один.', 'Два.'],
  });
});

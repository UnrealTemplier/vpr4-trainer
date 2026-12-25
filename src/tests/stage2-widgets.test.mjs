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
import {
  morphemesToRanges,
  rangesToMorphemes,
  scoreMorphemeAnswers,
} from '../js/ui/widgets/morpheme-builder.js';
import {
  normalizeHomogeneousAnswer,
  normalizeSentenceParseAnswer,
  wordsFromSentence,
} from '../js/ui/widgets/sentence-markup.js';
import {
  getTaskSentence,
  RUSSIAN_WIDGET_TYPES,
  tokenizeSentence,
} from '../js/ui/widgets/russian-fields.js';
import { isEmptyAnswer } from '../js/ui/widgets/input-renderer.js';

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

test('конструктор морфем сохраняет границы и нулевое окончание', () => {
  const word = 'подснежник';
  const morphemes = [
    { type: 'prefix', text: 'под' },
    { type: 'root', text: 'снеж' },
    { type: 'suffix', text: 'ник' },
    { type: 'ending', text: '' },
  ];
  const ranges = morphemesToRanges(word, morphemes);
  assert.deepEqual(rangesToMorphemes(word, ranges), morphemes);
  assert.equal(ranges.at(-1).zero, true);
  assert.equal(scoreMorphemeAnswers(morphemes, morphemes).points, 2);
  const partial = morphemes.map((entry) => entry.type === 'suffix' ? { ...entry, text: 'ни' } : entry);
  assert.equal(scoreMorphemeAnswers(partial, morphemes).points, 1);
  assert.throws(() => morphemesToRanges('дом', [{ type: 'root', text: 'не' }]), RangeError);
});

test('разметка предложения нормализует индексы, роли и части речи', () => {
  assert.deepEqual(normalizeHomogeneousAnswer({ sentenceIndex: '4', wordIndices: [3, 1, 3, -1] }), {
    sentenceIndex: 4,
    wordIndices: [1, 3],
  });
  assert.deepEqual(normalizeSentenceParseAnswer({
    roles: ['subject', 'неизвестно'],
    pos: ['сущ.', 'неизвестно'],
  }, 2), {
    roles: ['subject', 'none'],
    pos: ['сущ.', ''],
  });
  assert.deepEqual(wordsFromSentence('Жёлтые, багряные листья!'), ['Жёлтые', 'багряные', 'листья']);
});

test('токены предложения сохраняют пунктуацию и находят нужный абзац', () => {
  const tokens = tokenizeSentence('Жёлтые, листья!');
  assert.deepEqual(tokens.filter((token) => token.type === 'word').map((token) => token.text), ['Жёлтые', 'листья']);
  assert.deepEqual(tokens.filter((token) => token.type === 'text').map((token) => token.text), [', ', '!']);
  const sentence = getTaskSentence({
    sentenceNum: 2,
    readingText: { paragraphs: [[{ num: 1, text: 'Первый.' }, { num: 2, text: 'Второй!' }]] },
  });
  assert.equal(sentence, 'Второй!');
});

test('все русские типы виджетов зарегистрированы, а пустые ответы распознаются', () => {
  assert.equal(RUSSIAN_WIDGET_TYPES.length, 12);
  assert.equal(isEmptyAnswer({ roles: ['none', 'none'], pos: ['', ''] }), true);
  assert.equal(isEmptyAnswer({ mode: 'text', text: '', items: [] }), true);
  assert.equal(isEmptyAnswer({ mode: 'notebook', completed: true }), false);
  assert.equal(isEmptyAnswer({ allNouns: [], gender: '', declension: '', number: '', case: '' }), true);
  assert.equal(isEmptyAnswer({ answer: 0 }), false);
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { gradeDictation } from '../js/engine/dictation-grader.js';
import {
  getDrillsBank,
  getPart1Variants,
  getPart2Variants,
  getRussianConfig,
  isRussianBanksLoaded,
  preloadRussianBanks,
  resetRussianBanksCache,
  sampleUnique,
} from '../js/engine/russian-bank.js';

const config = JSON.parse(await readFile(new URL('../config/russian-vpr2027.json', import.meta.url), 'utf8'));
const scoring = config.dictationScoring;

function makeErrors(type, count, options = {}) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${type}-${index}`,
    tokenIndex: index,
    type,
    isRepeated: options.repeated === true,
    ruleKey: options.sameRuleKey ? 'общее-правило' : `${type}-правило-${index}`,
  }));
}

function expectedK1(count) {
  if (count === 0) return 4;
  if (count <= 2) return 3;
  if (count === 3) return 2;
  if (count === 4) return 1;
  return 0;
}

function expectedK2(count) {
  if (count <= 1) return 3;
  if (count === 2) return 2;
  if (count === 3) return 1;
  return 0;
}

test('без ошибок диктант получает максимальные К1 и К2', () => {
  assert.deepEqual(gradeDictation([], scoring), {
    k1: 4,
    k2: 3,
    total: 7,
    maxTotal: 7,
    spellingErrors: 0,
    punctuationErrors: 0,
    repeatedIgnored: 0,
  });
  assert.equal(gradeDictation([], config).total, 7);
});

test('орфографические ошибки проходят все граничные полосы', () => {
  for (let count = 0; count <= 6; count += 1) {
    const result = gradeDictation(makeErrors('spelling', count), scoring);
    assert.equal(result.spellingErrors, count);
    assert.equal(result.punctuationErrors, 0);
    assert.equal(result.k1, expectedK1(count));
    assert.equal(result.k2, 3);
    assert.equal(result.total, expectedK1(count) + 3);
    assert.equal(result.repeatedIgnored, 0);
  }
});

test('пунктуационные ошибки проходят все граничные полосы', () => {
  for (let count = 0; count <= 5; count += 1) {
    const result = gradeDictation(makeErrors('punctuation', count), scoring);
    assert.equal(result.spellingErrors, 0);
    assert.equal(result.punctuationErrors, count);
    assert.equal(result.k1, 4);
    assert.equal(result.k2, expectedK2(count));
    assert.equal(result.total, 4 + expectedK2(count));
    assert.equal(result.repeatedIgnored, 0);
  }
});

test('одинаковые повторяющиеся ошибки дают ровно один штраф', () => {
  const result = gradeDictation(makeErrors('spelling', 4, { repeated: true }), scoring);
  assert.equal(result.spellingErrors, 1);
  assert.equal(result.repeatedIgnored, 3);
  assert.equal(result.k1, 3);
  assert.equal(result.k2, 3);
});

test('обычная ошибка подавляет повторные отметки того же типа', () => {
  const errors = [
    ...makeErrors('spelling', 1),
    ...makeErrors('spelling', 3, { repeated: true }),
  ];
  const result = gradeDictation(errors, scoring);
  assert.equal(result.spellingErrors, 1);
  assert.equal(result.repeatedIgnored, 3);
  assert.equal(result.k1, 3);
});

test('непустой ruleKey дедуплицирует ошибки, пустой — нет', () => {
  const duplicated = gradeDictation(makeErrors('spelling', 2, { sameRuleKey: true }), scoring);
  assert.equal(duplicated.spellingErrors, 1);
  assert.equal(duplicated.repeatedIgnored, 1);
  const emptyKeys = [
    { id: 'a', type: 'spelling', ruleKey: '' },
    { id: 'b', type: 'spelling', ruleKey: '   ' },
  ];
  const separate = gradeDictation(emptyKeys, scoring);
  assert.equal(separate.spellingErrors, 2);
  assert.equal(separate.repeatedIgnored, 0);
});

test('банки загружаются один раз, геттеры фильтруют верифицированные записи', async () => {
  resetRussianBanksCache();
  assert.equal(isRussianBanksLoaded(), false);
  const [first, second] = await Promise.all([preloadRussianBanks(), preloadRussianBanks()]);
  assert.equal(first, second);
  assert.equal(isRussianBanksLoaded(), true);
  assert.equal(getRussianConfig().vprYear, 2027);
  const part1 = getPart1Variants({ verifiedOnly: true });
  const part2 = getPart2Variants({ verifiedOnly: true });
  assert.equal(part1.length, 10);
  assert.equal(part2.length, 10);
  assert.ok(part1.every((item) => item.verified === true));
  assert.ok(part2.every((item) => item.verified === true));
  const drills = getDrillsBank({ verifiedOnly: false });
  assert.equal(drills.stressWords.length, 80);
  assert.equal(drills.phoneticSentences.length, 60);
  assert.equal(drills.lexicalPairs.length, 60);
  assert.equal(drills.morphemeWords.length, 60);
  assert.equal(drills.morphologyItems.length, 40);
  resetRussianBanksCache();
  assert.equal(isRussianBanksLoaded(), false);
  await preloadRussianBanks();
  assert.equal(isRussianBanksLoaded(), true);
});

test('sampleUnique детерминирован, не повторяет элементы и не меняет исходник', () => {
  const source = [{ id: 'а' }, { id: 'б' }, { id: 'в' }, { id: 'г' }];
  const snapshot = structuredClone(source);
  const first = sampleUnique(source, 3, 42, 'проверка');
  const second = sampleUnique(source, 3, 42, 'проверка');
  assert.deepEqual(first, second);
  assert.equal(new Set(first.map((item) => item.id)).size, 3);
  assert.deepEqual(source, snapshot);
  assert.deepEqual(sampleUnique([1, 1, 2], 2, 7, 'уникальность').length, 2);
  assert.throws(() => sampleUnique([1, 1], 2, 7, 'уникальность'), /уникальных/);
  assert.throws(() => sampleUnique(source, -1, 42, 'проверка'), /неотрицательным/);
});

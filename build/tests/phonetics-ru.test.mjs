import assert from 'node:assert/strict';
import {
  analyzeWord,
  matchesTrait,
  findMatchingWords,
  validateTask05Item
} from '../js/engine/phonetics-ru.js';

let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('=== Тесты js/engine/phonetics-ru.js ===\n');

test('1. Базовые твёрдые и звонкие согласные (лугу)', () => {
  const res = analyzeWord('лугу');
  assert.deepEqual(res.consonants.map((c) => c.sound), ['л', 'г']);
  assert.equal(res.traits.all_hard, true);
  assert.equal(res.traits.all_soft, false);
  assert.equal(res.traits.all_voiced, true);
  assert.equal(res.traits.all_voiceless, false);
  assert.equal(res.hasAssimilation, false);
  assert.deepEqual(res.ambiguousReasons, []);
});

test('2. Всегда твёрдые ж/ш/ц даже перед и/е/ь (шишка, мышь, цирк)', () => {
  const shishka = analyzeWord('шишка');
  assert.equal(shishka.traits.all_hard, true);
  assert.equal(shishka.traits.all_voiceless, true);

  const mysh = analyzeWord('мышь');
  assert.equal(mysh.traits.all_hard, true);
  assert.equal(mysh.traits.all_soft, false);

  const tsirk = analyzeWord('цирк');
  assert.equal(tsirk.traits.all_hard, true);
});

test('3. Всегда мягкие ч/щ/й даже перед а/у/о (чаща, чай)', () => {
  const chasha = analyzeWord('чаща');
  assert.equal(chasha.traits.all_soft, true);
  assert.equal(chasha.traits.all_voiceless, true);
  assert.equal(chasha.traits.all_hard, false);

  const chai = analyzeWord('чай');
  assert.equal(chai.traits.all_soft, true);
  assert.equal(chai.traits.all_voiced, false);
});

test('4. Йотированные гласные дают мягкий звонкий [й’] (ель, лилия, ружьё, съел, я)', () => {
  const yel = analyzeWord('ель');
  assert.deepEqual(yel.consonants.map((c) => c.sound), ['й', 'л']);
  assert.equal(yel.traits.all_soft, true);
  assert.equal(yel.traits.all_voiced, true);

  const liliya = analyzeWord('лилия');
  assert.deepEqual(liliya.consonants.map((c) => c.sound), ['л', 'л', 'й']);
  assert.equal(liliya.traits.all_soft, true);
  assert.equal(liliya.traits.all_voiced, true);

  const ruzhyo = analyzeWord('ружьё');
  assert.deepEqual(ruzhyo.consonants.map((c) => c.sound), ['р', 'ж', 'й']);
  assert.equal(ruzhyo.traits.all_hard, false);
  assert.equal(ruzhyo.traits.all_voiced, true);

  const syel = analyzeWord('съел');
  assert.deepEqual(syel.consonants.map((c) => c.sound), ['с', 'й', 'л']);

  const ya = analyzeWord('я');
  assert.equal(ya.hasConsonants, true);
  assert.equal(ya.traits.all_soft, true);
  assert.equal(ya.traits.all_voiced, true);

  const conjI = analyzeWord('и');
  assert.equal(conjI.hasConsonants, false);
  assert.equal(conjI.traits.all_soft, false);
});

test('5. Оглушение на конце слова (дуб, рожь, тетрадь)', () => {
  const dub = analyzeWord('дуб');
  assert.deepEqual(dub.consonants.map((c) => c.sound), ['д', 'п']);
  assert.equal(dub.hasAssimilation, true);
  assert.equal(dub.traits.all_voiced, false);

  const rozh = analyzeWord('рожь');
  assert.deepEqual(rozh.consonants.map((c) => c.sound), ['р', 'ш']);
  assert.equal(rozh.hasAssimilation, true);
  assert.equal(rozh.traits.all_hard, true);
  assert.equal(rozh.traits.all_voiced, false);

  const tetrad = analyzeWord('тетрадь');
  const last = tetrad.consonants.at(-1);
  assert.equal(last.sound, 'т');
  assert.equal(last.soft, true);
  assert.equal(last.voiceless, true);
  assert.equal(tetrad.hasAssimilation, true);
});

test('6. Регрессивная ассимиляция на стыках и исключение перед «в» (лодка, просьба, вторник, свой)', () => {
  const lodka = analyzeWord('лодка');
  assert.deepEqual(lodka.consonants.map((c) => c.sound), ['л', 'т', 'к']);
  assert.equal(lodka.hasAssimilation, true);

  const prosba = analyzeWord('просьба');
  assert.deepEqual(prosba.consonants.map((c) => c.sound), ['п', 'р', 'з', 'б']);
  assert.equal(prosba.consonants[2].soft, true);
  assert.equal(prosba.consonants[2].voiced, true);
  assert.equal(prosba.hasAssimilation, true);

  const vtornik = analyzeWord('вторник');
  assert.equal(vtornik.consonants[0].sound, 'ф');
  assert.equal(vtornik.hasAssimilation, true);

  // «в» НЕ озвончает предшествующий глухой «с»
  const svoi = analyzeWord('свой');
  assert.deepEqual(svoi.consonants.map((c) => c.sound), ['с', 'в', 'й']);
  assert.equal(svoi.consonants[0].voiceless, true);
  assert.equal(svoi.hasAssimilation, false);
});

test('7. Детект спорных орфоэпических ловушек (солнце, конечно, учиться, синего, степь, кафе)', () => {
  for (const tricky of ['солнце', 'конечно', 'что', 'учиться', 'синего', 'степь', 'кафе', 'в']) {
    const res = analyzeWord(tricky);
    assert.ok(
      res.ambiguousReasons.length > 0,
      `Слово «${tricky}» должно помечаться как фонетически спорное`
    );
  }
});

test('8. Валидные предложения для всех 4 признаков задания №5', () => {
  const validCases = [
    {
      sentence: 'Весной у порога расцвели яркие тюльпаны.',
      trait: 'all_hard',
      correctWord: 'порога'
    },
    {
      sentence: 'Белка быстро спряталась в густой чаще.',
      trait: 'all_soft',
      correctWord: 'чаще'
    },
    {
      sentence: 'Тихо шумит сосновый бор у тропинки.',
      trait: 'all_voiced',
      correctWord: 'бор'
    },
    {
      sentence: 'Утром дети нашли еловую шишку.',
      trait: 'all_voiceless',
      correctWord: 'шишку'
    }
  ];

  for (const item of validCases) {
    const check = validateTask05Item(item);
    assert.equal(
      check.valid,
      true,
      `Ожидался PASS для «${item.correctWord}» (${item.trait}), ошибки: ${check.errors.join('; ')}`
    );
    assert.deepEqual(check.matches, [item.correctWord]);
  }
});

test('9. Отлов нарушения единственности (ловушка с несколькими подходящими словами)', () => {
  const bad = validateTask05Item({
    sentence: 'Утром на лугу расцвели яркие цветы.',
    trait: 'all_hard',
    correctWord: 'лугу'
  });
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.matches, ['утром', 'на', 'лугу']);
});

test('10. Запрет слова с оглушением в качестве правильного ответа', () => {
  const bad = validateTask05Item({
    sentence: 'Дети рисовали спелую рожь.',
    trait: 'all_hard',
    correctWord: 'рожь'
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes('оглушение/озвончение')));
});

test('11. Предупреждение о хитром дистракторе (виноград при all_voiced)', () => {
  const check = validateTask05Item({
    sentence: 'Сладкий виноград рос у бора.',
    trait: 'all_voiced',
    correctWord: 'бора'
  });
  assert.equal(check.valid, true);
  assert.ok(check.warnings.some((w) => w.includes('виноград')));

  const strictCheck = validateTask05Item(
    {
      sentence: 'Сладкий виноград рос у бора.',
      trait: 'all_voiced',
      correctWord: 'бора'
    },
    { forbidTrickyDistractors: true }
  );
  assert.equal(strictCheck.valid, false);
});

test('12. Вспомогательные функции matchesTrait и findMatchingWords', () => {
  assert.equal(matchesTrait('чаща', 'all_soft'), true);
  assert.equal(matchesTrait('чаща', 'all_hard'), false);
  const found = findMatchingWords('Утром дети нашли еловую шишку.', 'all_voiceless');
  assert.deepEqual(found.map((f) => f.word), ['шишку']);
});

console.log(`\nИтого пройдено тестов: ${passed}`);

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { runRussianQa } from '../qa-cli.mjs';

const RUSSIAN_VOWELS = new Set(['а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я']);
const FORBIDDEN_EASY_WORDS = new Set([
  'лиса', 'собака', 'арбуз', 'огурец', 'вода', 'мудрый',
  'забота', 'синица', 'столица', 'флажок', 'аквариум', 'ворота',
  'доктор', 'дрова', 'карандаш', 'аллея',
]);

async function loadJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), 'utf8'));
}

test('drills-bank.json stressWords не содержат букву ё, элементарные слова и имеют корректные stressIndex', async () => {
  const drills = await loadJson('../data/russian/drills-bank.json');
  assert.equal(drills.stressWords.length, 80);

  const seen = new Set();
  for (const item of drills.stressWords) {
    assert.equal(item.verified, true, `Не верифицировано: ${item.word}`);
    assert.equal(/[ёЁ]/.test(item.word), false, `Буква ё выдаёт ударение: ${item.word}`);
    assert.equal(FORBIDDEN_EASY_WORDS.has(item.word.toLowerCase()), false, `Элементарное слово: ${item.word}`);
    assert.equal(seen.has(item.word.toLowerCase()), false, `Дубликат слова: ${item.word}`);
    seen.add(item.word.toLowerCase());
    assert.ok(Number.isInteger(item.stressIndex));
    assert.ok(item.stressIndex >= 0 && item.stressIndex < item.word.length);
    assert.ok(RUSSIAN_VOWELS.has(item.word[item.stressIndex].toLowerCase()), `Не гласная: ${item.word}[${item.stressIndex}]`);
    const vowelCount = [...item.word.toLowerCase()].filter((ch) => RUSSIAN_VOWELS.has(ch)).length;
    assert.ok(vowelCount >= 2, `Меньше двух гласных: ${item.word}`);
  }
});

test('variants-part2.json rus_04 не содержат букву ё и элементарных слов', async () => {
  const part2 = await loadJson('../data/russian/variants-part2.json');
  assert.equal(part2.variants.length, 10);

  for (const variant of part2.variants) {
    const words = variant.tasks.rus_04.words;
    assert.equal(words.length, 4, `${variant.id}: ожидалось 4 слова`);
    for (const item of words) {
      assert.equal(/[ёЁ]/.test(item.word), false, `${variant.id}: буква ё в «${item.word}»`);
      assert.equal(FORBIDDEN_EASY_WORDS.has(item.word.toLowerCase()), false, `${variant.id}: простое слово «${item.word}»`);
      assert.ok(RUSSIAN_VOWELS.has(item.word[item.stressIndex].toLowerCase()), `${variant.id}: не гласная в «${item.word}»`);
    }
  }
});

test('variants-part1.json содержит >= 3 пунктограмм в каждом диктанте, эталоны p1_v01–p1_v03 сохранены', async () => {
  const part1 = await loadJson('../data/russian/variants-part1.json');
  assert.equal(part1.variants.length, 10);

  const expectedEtalonCounts = { p1_v01: 75, p1_v02: 78, p1_v03: 75 };
  for (const variant of part1.variants) {
    if (variant.id in expectedEtalonCounts) {
      assert.equal(variant.dictation.wordCount, expectedEtalonCounts[variant.id]);
    }
    assert.ok(variant.dictation.wordCount >= 65 && variant.dictation.wordCount <= 85, `${variant.id}: wordCount=${variant.dictation.wordCount}`);
    assert.equal(variant.audioFile, null, `${variant.id}: audioFile должен быть null до генерации локальных MP3`);

    let punctTotal = 0;
    for (const sentence of variant.dictation.sentences) {
      assert.equal(sentence.chunks.join(' '), sentence.text, `${variant.id}[${sentence.index}]: chunks mismatch`);
      for (const p of sentence.punctograms) {
        assert.ok(typeof p.fragment === 'string' && p.fragment.trim().length > 0);
        assert.ok(typeof p.rule === 'string' && p.rule.trim().length > 0);
        assert.ok(sentence.text.includes(p.fragment), `${variant.id}[${sentence.index}]: не найден fragment «${p.fragment}»`);
        punctTotal += 1;
      }
    }
    assert.ok(punctTotal >= 3, `${variant.id}: пунктограмм ${punctTotal} < 3`);
  }
});

test('generate-dictation-audio.py --dry-run работает и перечисляет dict_01.mp3–dict_10.mp3', () => {
  const scriptPath = new URL('../scripts/generate-dictation-audio.py', import.meta.url);
  const output = execFileSync('python3', [scriptPath.pathname, '--dry-run'], { encoding: 'utf8' });
  for (let i = 1; i <= 10; i += 1) {
    const name = `dict_${String(i).padStart(2, '0')}.mp3`;
    assert.ok(output.includes(name), `В плане отсутствует ${name}`);
  }
});

test('runRussianQa проходит все новые инварианты на текущих банках', async () => {
  const result = await runRussianQa();
  assert.equal(result.passed, true, result.failures.map((f) => `${f.taskId}: ${f.reason}`).join('\n'));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { sayNumbers } from '../src/numbers.js';
import { plainWord, speakWith } from '../src/phonon.js';
import { spokenWords } from '../src/script.js';

test('numbers are said the way people say them', () => {
  const cases = {
    1984: 'nineteen eighty-four', 1905: 'nineteen oh five', 1900: 'nineteen hundred', 2000: 'two thousand', 2008: 'two thousand eight', 2026: 'twenty twenty-six',
    '1980s': 'nineteen eighties', '1990–95': 'nineteen ninety to ninety-five', '21st': 'twenty-first', '30th': 'thirtieth', '3.5%': 'three point five percent',
    '12,500': 'twelve thousand five hundred', '$45.50': 'forty-five dollars fifty', '$1': 'one dollar', '10:05': 'ten oh five', '100,': 'one hundred,', 'B12': 'B twelve', '007': 'zero zero seven',
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(sayNumbers(from), to, from);
});

test('marks are never spoken, and big sums read in order', () => {
  assert.equal(plainWord('“(which'), 'which');
  assert.equal(plainWord('[quietly]'), 'quietly');
  assert.equal(plainWord('and/or'), 'and or or');
  assert.equal(plainWord('*'), '');
  assert.equal(plainWord('Dr.'), 'doctor');
  assert.equal(plainWord('—'), '');
  const words = ['It', 'cost', '$3', 'million.'].map((text) => ({ text }));
  assert.deepEqual(spokenWords(words).map(plainWord), ['It', 'cost', 'three', 'million dollars.']);
});

test('word times map back to printed words', async () => {
  let heard;
  const speak = async (text) => {
    heard = text;
    return { audio: new Float32Array(10), words: text.split(' ').map((t, i) => ({ text: t, start: i })) };
  };
  const { starts } = await speakWith(['“In', '1984,', '', 'she', 'left', '—', 'twice.”'], speak);
  assert.equal(heard, 'In nineteen eighty-four, she left twice.');
  assert.deepEqual(starts, [0, 1, 3, 3, 4, 5, 5]);
});

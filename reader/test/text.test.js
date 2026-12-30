import test from 'node:test';
import assert from 'node:assert/strict';
import { toLines, dropFurniture, toWords, toChunks } from '../src/text.js';
import { speakable, wordPhonemes, speak } from '../src/speech.js';

const L = (str, y, x = 50, h = 10) => ({ str, x, y, w: str.length * 5, h, eol: true });
const page = (index, ...pieces) => ({ index, width: 600, height: 800, lines: toLines(pieces) });
const sentences = (pages) => {
  const words = toWords(dropFurniture(pages));
  return toChunks(words).map((c) => words.slice(c.start, c.end).map((w) => w.text).join(' '));
};

test('sentences run across lines and pages; headers and page numbers are dropped', () => {
  const pages = [0, 1, 2].map((i) => page(i, L('MY REPORT', 20), L(`Page ${i} starts here and`, 100), L('keeps going', 112), L(String(i + 1), 780)));
  assert.deepEqual(sentences(pages), ['Page 0 starts here and keeps going Page 1 starts here and keeps going Page 2 starts here and keeps going']);
});

test('words split by a hyphen are rejoined and keep both positions', () => {
  const words = toWords([page(0, L('We saw every-', 100), L('thing there.', 112))]);
  assert.deepEqual(words.map((w) => w.text), ['We', 'saw', 'everything', 'there.']);
  assert.equal(words[2].rects.length, 2);
});

test('abbreviations and initials do not end a sentence', () => {
  assert.deepEqual(sentences([page(0, L('Dr. J. Reyes left. She paid 3.5 dollars. Then? Home.', 100))]), ['Dr. J. Reyes left.', 'She paid 3.5 dollars.', 'Then?', 'Home.']);
});

test('headings and paragraphs break without punctuation', () => {
  assert.deepEqual(sentences([page(0, L('Big Title', 80, 50, 20), L('Body text here', 110), L('New paragraph', 150))]), ['Big Title', 'Body text here', 'New paragraph']);
});

test('an indented line starts a paragraph', () => {
  const words = toWords([page(0, L('It was late.', 100, 62), L('Rain fell on the', 112), L('old town. Done.', 124), L('She slept.', 136, 62))]);
  assert.deepEqual(words.filter((w) => w.paraEnd).map((w) => w.text), ['Done.']);
});

test('a second column is read after the first', () => {
  assert.deepEqual(sentences([page(0, L('Left one', 100), L('left two', 112), L('right one', 100, 320), L('right two.', 112, 320))]), ['Left one left two right one right two.']);
});

test('one word drawn in several pieces stays one word', () => {
  const p = [{ str: 'H', x: 50, y: 98, w: 9, h: 14 }, { str: 'ello', x: 59, y: 100, w: 20, h: 10 }, { str: 'you', x: 84, y: 100, w: 15, h: 10, eol: true }];
  assert.deepEqual(toWords([page(0, ...p)]).map((w) => w.text), ['Hello', 'you']);
});

test('long sentences are split without losing words', () => {
  const words = Array.from({ length: 300 }, (_, i) => ({ text: i % 9 ? 'word' : 'pause,', rects: [] }));
  const chunks = toChunks(words);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks.at(-1).end, 300);
  chunks.slice(1).forEach((c, i) => assert.equal(c.start, chunks[i].end));
});

test('money, years and titles are said naturally', () => {
  const say = (t) => speakable(t).core;
  assert.equal(say('$45.50'), '45 dollars 50');
  assert.equal(say('(1984),'), '19 84');
  assert.equal(say('Dr.'), 'doctor');
  assert.equal(say('12,500'), '12500');
});

test('every word gets phonemes even when the phonemizer merges words', async () => {
  const phonemize = async (s) => [s === 'one of the maps' ? 'wʌn ʌvðə mæps' : s];
  assert.deepEqual(await wordPhonemes(['one', 'of', 'the', 'maps.'], phonemize, 'en-us'), ['one', 'of', 'the', 'maps.']);
});

test('word start times come from token durations', async () => {
  const run = async (ids) => ({ waveform: new Float32Array(ids.length * 2 * 600), durations: ids.map(() => 2) });
  const { starts } = await speak(['ab', 'c.'], { phonemize: async (s) => [s], tokenizer: (s) => [...s].map(() => 5), run, lang: 'en-us' });
  assert.deepEqual(starts.map((s) => +s.toFixed(3)), [0.05, 0.2]);
});

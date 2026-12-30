import test from 'node:test';
import assert from 'node:assert/strict';
import { toChunks } from '../src/text.js';
import { spokenWords, findSpeech, castSpeech, looksLikeFiction, writeTakes } from '../src/script.js';
import { castVoices, voice } from '../src/voices.js';

const W = (text) => text.trim().split(/\n+/).flatMap((p) => p.trim().split(/\s+/).map((t, i, a) => ({ text: t, rects: [], paraEnd: i === a.length - 1 })));
const say = (text, skip = { citations: true, urls: true }) => spokenWords(W(text), skip).filter(Boolean).join(' ');
const speakers = (text) => {
  const words = W(text);
  const speech = findSpeech(words);
  castSpeech(words, speech);
  return speech.map((s) => s.who ?? null);
};

test('citations, footnote numbers and links are left out', () => {
  assert.equal(say('Culture is practice (Ortner, 1984; Bourdieu 1977, p. 72). It moves [3, 5–7].'), 'Culture is practice. It moves.');
  assert.equal(say('Power circulates.12 It grew 3.5 percent in 1984.'), 'Power circulates. It grew 3.5 percent in 1984.');
  assert.equal(say('As Geertz (1973) argued, see https://example.com/x for more.'), 'As Geertz argued, see the link for more.');
});

test('ordinary asides are still read, with a breath', () => {
  assert.equal(say('The town (which was small) slept.'), 'The town, (which was small), slept.');
  assert.equal(say('He arrived (in March 1984) by boat.'), 'He arrived, (in March 1984), by boat.');
  assert.equal(say('The town (which was small) slept.', { parens: true }), 'The town slept.');
});

test('speakers come from tags, pronouns and turn-taking', () => {
  assert.deepEqual(speakers(`
    “Is it late?” asked Anna.
    “Very,” Tom said. “Go to bed.”
    “I can't.”
    “Try.”
    She laughed. “Fine,” she said.
    Mr. Hale said, “Quiet, both of you.”`), ['Anna', 'Tom', 'Tom', 'Anna', 'Tom', 'Anna', 'Mr Hale']);
});

test('scare quotes stay with the narrator; British single quotes work', () => {
  assert.deepEqual(speakers('Anna called it a “soft” launch.\n“Go,” said Tom.'), [null, 'Tom']);
  assert.deepEqual(speakers('‘It’s Tom’s boat,’ said Emma.\n‘Don’t,’ said Will.'), ['Emma', 'Will']);
});

test('fiction and nonfiction are told apart', () => {
  const guess = (t) => looksLikeFiction(W(t), findSpeech(W(t)));
  assert.equal(guess('“Is it late?” asked Anna.\n“Very,” Tom said.\nThe clock struck nine and the rain came down.'), true);
  assert.equal(guess('Geertz called this “thick description” and argued that culture is a web of meaning that people spin for themselves.\nOthers said it was “too literary” for a science of society and its many institutions.'), false);
});

test('takes cover every word once and change voice with the speaker', () => {
  const words = W('“Is it late?” asked Anna.\n“Very,” Tom said. He yawned.');
  const speech = findSpeech(words);
  const people = castSpeech(words, speech);
  const cast = castVoices(people, 'bm_george');
  const takes = writeTakes(words, toChunks(words), speech, (n) => cast[n] ?? 'bm_george');
  assert.equal(takes[0].start, 0);
  takes.slice(1).forEach((t, i) => assert.equal(t.start, takes[i].end));
  assert.equal(takes.at(-1).end, words.length);
  assert.deepEqual(takes.map((t) => t.who), ['Anna', null, 'Tom', null]);
  assert.equal(voice(takes[0].voice).gender, 'f');
  assert.equal(voice(takes[2].voice).gender, 'm');
  assert.notEqual(takes[2].voice, 'bm_george');
});

test('a cast stays with the narrator\'s engine', () => {
  const people = Array.from({ length: 12 }, (_, i) => ({ name: `P${i}`, gender: 'm' }));
  const cast = castVoices(people, 'Hugh', { P0: 'am_onyx', P1: 'Miles' });
  assert.ok(Object.values(cast).every((id) => voice(id).engine === 'phonon'));
  assert.equal(cast.P1, 'Miles');
  assert.equal(new Set(Object.values(cast)).size, 12);
});

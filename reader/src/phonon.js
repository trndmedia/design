// Words on the page → text for the Phonon voice, and its word times back to the page.
import { SAY } from './speech.js';
import { sayNumbers } from './numbers.js';

/** What to say for one printed word: '' when there is nothing to say. */
export function plainWord(text) {
  const t = text.normalize('NFKC').replace(/[‘’]/g, "'").replace(/\u00ad/g, '');
  const known = SAY[t.toLowerCase().replace(/[,;:]$/, '')];
  const said = (known ? known + (/[,;:]$/.exec(t)?.[0] ?? '') : t)
    .replace(/["“”()[\]{}<>*_|\\^~#•·†‡§]/g, '')
    .replace(/^'+|'+(?=[.,;:!?]*$)/g, '')
    .replace(/…|\.{3,}/g, '...')
    .replace(/(\p{L})\/(?=\p{L})/gu, '$1 or ')
    .replace(/--+/g, '—');
  const out = sayNumbers(said).replace(/[–—]/g, ' — ').replace(/\s+/g, ' ').trim();
  return /[\p{L}\p{N}]/u.test(out) ? out.replace(/^— /, '').replace(/ — ([.,;:!?])/g, '$1') : '';
}

/** speak(text) → { audio, words: [{ start }] }. Returns { audio, starts } with one start per printed word. */
export async function speakWith(texts, speak) {
  const said = texts.map(plainWord);
  let text = said.filter(Boolean).join(' ').replace(/(?<=\S) —(?=\s|$)/g, '—');
  if (!text) return { audio: new Float32Array(4800), starts: texts.map(() => 0) };
  if (!/[.!?—,;:]$/.test(text)) text += '.';
  const { audio, words } = await speak(text[0].toUpperCase() + text.slice(1));
  // Match by letters, not by counting words, so one odd split can't shift every highlight after it.
  const letters = (s) => s.replace(/[^\p{L}\p{N}]/gu, '').length;
  const marks = [];
  let at = 0;
  for (const w of words) {
    marks.push([at, w.start]);
    at += letters(w.text);
  }
  let seen = 0;
  let k = 0;
  const starts = said.map((s) => {
    while (k + 1 < marks.length && marks[k + 1][0] <= seen) k++;
    seen += letters(s);
    return marks[k]?.[1] ?? 0;
  });
  return { audio, starts };
}

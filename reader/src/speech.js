// Text → phonemes → audio, with a start time for every word.
// `phonemize`, `tokenizer` and `run` are passed in so this file works in the browser and in Node.

export const SAMPLE_RATE = 24000;
const SAMPLES_PER_FRAME = 600; // Kokoro reports each token's length in 25 ms frames
const MAX_TOKENS = 500;

export const SAY = { 'mr.': 'mister', 'mrs.': 'missus', 'ms.': 'miz', 'dr.': 'doctor', 'prof.': 'professor', 'vs.': 'versus', 'etc.': 'et cetera', 'e.g.': 'for example', 'i.e.': 'that is', 'fig.': 'figure', '&': 'and' };

/** Split a printed word into opening marks, what to say, and closing marks. */
export function speakable(text) {
  const t = text.normalize('NFKC').replace(/[‘’]/g, "'").replace(/\u00ad/g, '');
  const known = SAY[t.toLowerCase().replace(/[,;:]$/, '')];
  if (known) return { pre: '', core: known, post: /[,;:]$/.exec(t)?.[0] ?? '' };
  const m = t.match(/^([^\p{L}\p{N}$£€]*)(.*?)([^\p{L}\p{N}%]*)$/u);
  let core = m[2];
  const money = core.match(/^([$£€])([\d,]+)(?:\.(\d\d))?$/);
  if (money) {
    const unit = { $: 'dollar', '£': 'pound', '€': 'euro' }[money[1]];
    core = `${money[2]} ${unit}${money[2] === '1' ? '' : 's'}${money[3] && money[3] !== '00' ? ` ${+money[3]}` : ''}`;
  }
  core = core
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/^(1[1-9]|20)(\d\d)(s?)$/, (all, a, b, s) => (b === '00' ? all : b[0] === '0' ? `${a} oh ${b[1]}${s}` : a === '20' && !s ? all : `${a} ${b}${s}`))
    .replace(/[–—/]/g, ' ');
  const marks = (s) => (s.match(/[.,!?;:—–…]/g) || []).map((c) => (c === '–' ? '—' : c)).slice(0, 1).join('');
  return { pre: '', core, post: marks(m[3]) };
}

const tidy = (s) => s.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l').trim();

/** Phonemes for each word, one entry per word, so timing always maps back to the page. */
export async function wordPhonemes(texts, phonemize, lang) {
  const parts = texts.map(speakable);
  const out = parts.map(() => '');
  // Phonemize in phrases for natural speech; fall back to single words if the counts disagree.
  for (let i = 0; i < parts.length; ) {
    let j = i;
    while (j < parts.length && !parts[j].post) j++;
    j = Math.min(j + 1, parts.length);
    const idx = [];
    for (let k = i; k < j; k++) if (/[\p{L}\p{N}]/u.test(parts[k].core)) idx.push(k);
    if (idx.length) {
      const got = tidy((await phonemize(idx.map((k) => parts[k].core).join(' '), lang)).join(' ')).split(/\s+/);
      const plain = idx.every((k) => /^[\p{L}']+$/u.test(parts[k].core));
      if (plain && got.length === idx.length) idx.forEach((k, n) => (out[k] = got[n]));
      else for (const k of idx) out[k] = tidy((await phonemize(parts[k].core, lang)).join(' '));
    }
    i = j;
  }
  return out.map((p, k) => p + parts[k].post);
}

/** run(ids, count) → { waveform, durations }. Returns { audio, starts } with starts in seconds. */
export async function speak(texts, { phonemize, tokenizer, run, lang }) {
  const phonemes = await wordPhonemes(texts, phonemize, lang);
  return render(phonemes);

  async function render(list) {
    // One token per character; encode word by word to know exactly which tokens belong to which word.
    const ids = [];
    const firstToken = [];
    list.forEach((p, i) => {
      if (i && p) ids.push(...tokenizer(' '));
      firstToken.push(ids.length);
      ids.push(...tokenizer(p));
    });
    if (!ids.length) return { audio: new Float32Array(SAMPLE_RATE / 5), starts: list.map(() => 0) };
    if (ids.length > MAX_TOKENS && list.length > 1) {
      const mid = list.length >> 1;
      const a = await render(list.slice(0, mid));
      const b = await render(list.slice(mid));
      const audio = new Float32Array(a.audio.length + b.audio.length);
      audio.set(a.audio);
      audio.set(b.audio, a.audio.length);
      const shift = a.audio.length / SAMPLE_RATE;
      return { audio, starts: [...a.starts, ...b.starts.map((s) => s + shift)] };
    }
    const { waveform, durations } = await run([0, ...ids.slice(0, MAX_TOKENS), 0]);
    const at = [0];
    for (const d of durations) at.push(at.at(-1) + Math.max(1, Math.round(Number(d))));
    const starts = firstToken.map((t) => (at[Math.min(t + 1, at.length - 1)] * SAMPLES_PER_FRAME) / SAMPLE_RATE);
    return { audio: waveform, starts };
  }
}

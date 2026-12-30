// Decides how a book is performed: what is left unsaid, who is speaking, and where to breathe.

const VERBS = 'said says asked asks replied answered cried shouted whispered muttered murmured called added continued yelled snapped sighed laughed growled hissed exclaimed demanded declared insisted admitted agreed began repeated remarked observed returned screamed breathed gasped groaned grumbled mumbled stammered announced suggested protested pleaded begged warned explained told inquired responded interrupted wondered barked croaked thought pursued resumed faltered hinted retorted rejoined cautioned urged bellowed roared shrieked squeaked sobbed grunted chuckled promised ventured mused confessed proposed ordered commanded objected'.split(' ');
const VERB = new Set(VERBS);
const FEMALE = new Set('mrs ms miss lady madam queen princess duchess mother mom mum aunt grandmother grandma sister daughter wife woman girl witch nurse anna anne ann alice amy beth betty carol caroline catherine charlotte clara claire daisy diana dorothy edith eleanor elena eliza elizabeth ella ellen emily emma eva eve fatima fiona grace hannah harriet helen irene isabel jane jenny jessica joan julia kate katherine laura leah lily linda lisa lizzie louise lucy lydia margaret maria marianne mary maya meg mia molly nancy nina nora olivia priya rachel rebecca rose ruth sally sara sarah sofia sophia sophie susan tess tina valerie vera victoria violet wendy zoe'.split(' '));
const MALE = new Set('mr sir lord king prince duke father dad papa uncle grandfather grandpa brother son husband man boy wizard gentleman adam albert alex andrew anthony arthur ben benjamin bill bob charles charlie chris daniel david dan edward eric frank fred gabriel george harry henry hugh isaac jack jacob james jim joe john jonathan joseph kevin leo luke mark martin matthew max michael mike nathan ned nicholas nick noah oliver omar oscar paul peter philip ralph ravi richard robert robin roger ryan sam samuel scott simon stephen steve theo thomas tim tom tony victor walter will william winston'.split(' '));
const TITLE = /^(mr|mrs|ms|miss|dr|sir|lady|lord|captain|professor|prof|aunt|uncle|father|mother|king|queen)\.?$/i;
const NOT_NAMES = new Set('the a an and but then so when while as if it i he she they we you his her their my our at in on for with now there this that what who where why how yes no oh well after before from to of or nor not all one'.split(' '));

const bare = (t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/['’]s$/, '');
const low = (t) => bare(t).toLowerCase();
const isName = (t) => /^\p{Lu}[\p{L}'’-]+$/u.test(bare(t)) && !NOT_NAMES.has(low(t));

// ---- What not to say

const YEAR = /\b(1[5-9]|20)\d\d[a-z]?\b/;
/** Text to speak for each word; '' means stay silent. skip: { citations, parens, brackets, urls } */
export function spokenWords(words, skip = {}) {
  const out = words.map((w) => w.text);
  for (let i = 0; i < words.length; i++) {
    const open = words[i].text.match(/[([{]/);
    if (!open || /^[^([{]*[\p{L}\p{N}][([{]/u.test(words[i].text) && !/^\S+[([]\S*[\d][\])]/.test(words[i].text)) continue;
    const close = { '(': ')', '[': ']', '{': '}' }[open[0]];
    let j = i;
    while (j < words.length && j - i < 60 && !words[j].text.includes(close, j === i ? open.index : 0)) j++;
    if (!words[j]?.text.includes(close)) continue;
    const text = words.slice(i, j + 1).map((w) => w.text).join(' ');
    const inner = text.slice(open.index + 1, text.lastIndexOf(close));
    const cite =
      open[0] === '['
        ? /^[\d\s,;–-]+$/.test(inner)
        : /^(see |cf\.? |e\.g\.,? )?(ibid|pp?\.? ?\d|[^\d]*\bet al\b)/i.test(inner) || (/^(see |cf\.? |e\.g\.,? )?["“]?\p{Lu}/u.test(inner) && YEAR.test(inner) && /[\p{L}.],? (1[5-9]|20)\d\d/u.test(inner)) || /^(1[5-9]|20)\d\d[a-z]?(, pp?\. ?[\d–-]+)?$/.test(inner);
    if ((cite && skip.citations) || (skip.parens && open[0] === '(') || (skip.brackets && open[0] !== '(')) {
      const before = words[i].text.slice(0, open.index);
      const after = words[j].text.slice(words[j].text.lastIndexOf(close) + 1);
      for (let k = i; k <= j; k++) out[k] = '';
      out[i] = before;
      // Keep the sentence's own full stop on the last word that is actually spoken.
      const mark = after.match(/^[.,;:!?]/)?.[0];
      let p = i;
      while (p > 0 && !/[\p{L}\p{N}]/u.test(out[p])) p--;
      if (mark && out[p] && !/[.,;:!?]$/.test(out[p])) out[p] += mark;
    } else if (i && out[i - 1] && !/[.,;:!?—–-]["”’)]*$/.test(out[i - 1]) && j > i) {
      out[i - 1] += ','; // a spoken aside gets a breath, not the word "parenthesis"
      if (/[)\]}]$/.test(out[j])) out[j] += ',';
    }
    i = j;
  }
  for (let i = 0; i + 1 < out.length; i++) {
    // "$3 million" is "three million dollars"
    const m = out[i].match(/^([("“]*)([$£€])([\d.,]*\d)$/);
    const scale = m && out[i + 1].match(/^(thousand|million|billion|trillion)(.*)$/);
    if (!scale) continue;
    out[i] = m[1] + m[3];
    out[i + 1] = `${scale[1]} ${{ $: 'dollars', '£': 'pounds', '€': 'euros' }[m[2]]}${scale[2]}`;
  }
  return out.map((t, i) => {
    if (skip.urls && /^[<("]*(https?:\/\/|www\.|doi:|10\.\d{4,}\/)/i.test(t)) {
      const end = t.match(/[.,;:!?]$/)?.[0] ?? '';
      return i && !/[.!?:]$/.test(out[i - 1]) ? `the link${end}` : end;
    }
    // Footnote number stuck to the end of a word: "power.12"
    return skip.citations ? t.replace(/(\p{L}["”’)]*[.,;:!?]["”’)]*)\d{1,3}$/u, '$1').replace(/[¹²³⁰⁴-⁹*†‡]+$/u, '') : t;
  });
}

// ---- Who is speaking

/** Stretches of quoted speech: [{ start, end }], end exclusive. */
export function findSpeech(words) {
  const count = (re) => words.reduce((n, w) => n + re.test(w.text), 0);
  const single = count(/^[(—–]*‘/) > 3 * count(/^[(—–]*["“]/);
  const opens = single ? /^[(—–]*‘/ : /^[(—–]*["“]/;
  const closes = single ? /[.,!?…—–-]’[.,;:)—–]*\d*$/ : /["”][.,;:!?)—–]*\d*$/;
  const out = [];
  let start = -1;
  words.forEach((w, i) => {
    if (start < 0 && opens.test(w.text)) start = i;
    if (start < 0) return;
    const body = i === start ? w.text.replace(opens, '') : w.text;
    const closed = closes.test(body);
    if (closed || w.paraEnd) {
      out.push({ start, end: i + 1, open: !closed && opens.test(words[i + 1]?.text ?? '') });
      start = -1;
    }
  });
  return out;
}

function genderOf(name, near) {
  for (const t of name.toLowerCase().split(' ')) {
    if (FEMALE.has(t)) return 'f';
    if (MALE.has(t)) return 'm';
  }
  const { f = 0, m = 0 } = near ?? {};
  return f > m ? 'f' : m > f ? 'm' : '';
}

/** Names the speaker of each quote from "said Anna", "she asked", turn-taking, and so on. */
export function castSpeech(words, speech) {
  const inSpeech = new Uint8Array(words.length);
  speech.forEach((s) => inSpeech.fill(1, s.start, s.end));
  const para = [];
  let n = 0;
  words.forEach((w, i) => ((para[i] = n), w.paraEnd && n++));
  const known = new Map(); // lower-case name -> display name
  const near = {};
  // Real names turn up capitalised in mid-sentence; "Which" and "Thick" do not.
  const proper = new Set();
  words.forEach((w, i) => i && !inSpeech[i] && isName(w.text) && !words[i - 1].paraEnd && /[\p{L},;—”"’]$/u.test(words[i - 1].text) && !/[.!?…]["”’)]*$/.test(words[i - 1].text) && proper.add(low(w.text)));
  const nameAt = (i) => {
    // Full name starting at i, or null
    const got = [];
    for (let k = i; k < words.length && got.length < 3 && !inSpeech[k]; k++) {
      if (!isName(words[k].text) && !(got.length === 0 && TITLE.test(bare(words[k].text)))) break;
      got.push(bare(words[k].text));
      if (/[,.;:!?]["”’]*$/.test(words[k].text) && !TITLE.test(words[k].text)) break;
    }
    if (got.length && got.some((t) => proper.has(t.toLowerCase()) || TITLE.test(t) || FEMALE.has(t.toLowerCase()) || MALE.has(t.toLowerCase()))) return { name: got.join(' '), len: got.length };
    if (low(words[i]?.text ?? '') !== 'the') return null;
    for (let k = i + 1; k < i + 4 && words[k] && !inSpeech[k]; k++) {
      const next = low(words[k + 1]?.text ?? '');
      if (VERB.has(next) || /ly$|^(had|has|was|is|did|seemed|could|would|looked|turned|came|went|who|and|of|in|with)$/.test(next) || /[.,;:!?]$/.test(words[k].text) || (VERB.has(low(words[i - 1]?.text ?? '')) && (FEMALE.has(low(words[k].text)) || MALE.has(low(words[k].text)))))
        return { name: words.slice(i, k + 1).map((w) => bare(w.text)).join(' ').replace(/^the/i, 'The'), len: k + 1 - i };
    }
    return null;
  };
  const settle = (name) => {
    const key = name.toLowerCase();
    if (known.has(key)) return known.get(key);
    // "Reyes" and "Anna" both mean "Anna Reyes"
    const parts = key.split(' ');
    const titled = TITLE.test(parts[0]);
    for (const [k, v] of known) {
      const kp = k.split(' ');
      if (titled || TITLE.test(kp[0]) || kp[0] === 'the' || parts[0] === 'the') continue;
      if ((parts.length === 1 && kp.includes(key)) || (kp.length === 1 && parts.includes(k))) return known.set(key, v), v;
    }
    known.set(key, name);
    return name;
  };
  words.forEach((w, i) => {
    if (inSpeech[i] || !isName(w.text)) return;
    for (let k = i + 1; k < i + 14 && k < words.length; k++) {
      if (inSpeech[k]) continue;
      if (isName(words[k].text)) break;
      const p = low(words[k].text);
      const g = p === 'she' || p === 'her' ? 'f' : p === 'he' || p === 'his' || p === 'him' ? 'm' : '';
      if (g) return void ((near[low(w.text)] ??= {})[g] = (near[low(w.text)][g] ?? 0) + 1);
    }
  });
  const gender = (name) => {
    const sum = {};
    for (const t of name.toLowerCase().split(' ')) for (const g of 'fm') sum[g] = (sum[g] ?? 0) + (near[t]?.[g] ?? 0);
    return genderOf(name, sum);
  };

  const recent = []; // speakers, latest last
  const pronoun = (p) => {
    if (p === 'i') return 'I';
    const g = p === 'she' ? 'f' : p === 'he' ? 'm' : '';
    if (!g) return null;
    return recent.findLast((r) => gender(r) === g) ?? (g === 'f' ? 'A woman' : 'A man');
  };
  const who = (i) => {
    const p = low(words[i]?.text ?? '');
    if (/^(he|she|i)$/.test(p)) return { name: pronoun(p), len: 1 };
    const got = nameAt(i);
    return got && { name: settle(got.name), len: got.len };
  };
  const tag = (from, to) => {
    // "said Anna", "Anna said", "Anna quietly said" within [from, to)
    for (let i = from; i < to; i++) {
      if (VERB.has(low(words[i].text)) && i + 1 < to) {
        const w = who(i + 1);
        if (w?.name) return w.name;
      }
      const w = who(i);
      if (w?.name) for (let k = i + w.len; k < Math.min(to, i + w.len + 3); k++) if (VERB.has(low(words[k].text))) return w.name;
    }
    return null;
  };

  let last = null;
  const turns = []; // [paragraph, speaker]
  for (let q = 0; q < speech.length; q++) {
    const s = speech[q];
    const p = para[s.start];
    let from = s.start;
    while (from > 0 && para[from - 1] === p && !inSpeech[from - 1] && s.start - from < 25) from--;
    let to = s.end;
    while (to < words.length && para[to] === p && !inSpeech[to] && to - s.end < 9 && !(to > s.end && /[.!?]$/.test(words[to - 1].text) && !TITLE.test(words[to - 1].text))) to++;
    const quoted = words.slice(s.start, s.end);
    const scare = quoted.length <= 3 && !/[.,!?…—][’”"]/.test(quoted.at(-1).text) && s.start && para[s.start - 1] === p;
    if (scare) continue;
    const lead = /[,:]$/.test(words[s.start - 1]?.text ?? '');
    let name = tag(s.end, to) || (lead && tag(from, s.start));
    if (!name && last?.open) name = last.name;
    if (!name && last?.para === p) name = last.name;
    // `Anna shut the door. "Come in."`
    if (!name && from < s.start) name = who(from)?.name;
    if (!name && s.end < to) { const w = who(s.end); if (w && w.name) name = w.name; }
    // Two people taking turns
    if (!name && turns.length > 1 && p - turns.at(-1)[0] <= 1 && turns.at(-2)[1] !== turns.at(-1)[1] && turns.at(-1)[0] - turns.at(-2)[0] <= 2) name = turns.at(-2)[1];
    s.who = name || null;
    if (name) {
      if (name !== 'I') recent.push(name);
      if (turns.at(-1)?.[0] !== p) turns.push([p, name]);
    }
    last = { name: s.who, para: p, open: s.open };
  }
  const people = new Map();
  for (const s of speech) if (s.who && s.who !== 'I') people.set(s.who, (people.get(s.who) ?? 0) + 1);
  return [...people].sort((a, b) => b[1] - a[1]).map(([name, lines]) => ({ name, lines, gender: gender(name) || (name === 'A woman' ? 'f' : name === 'A man' ? 'm' : '') }));
}

export function looksLikeFiction(words, speech) {
  if (!speech.length) return false;
  const quoted = speech.reduce((n, s) => n + s.end - s.start, 0) / words.length;
  const starts = speech.filter((s) => !s.start || words[s.start - 1].paraEnd).length / speech.length;
  const tagged = speech.filter((s) => words.slice(Math.max(0, s.start - 4), s.start).concat(words.slice(s.end, s.end + 4)).some((w) => VERB.has(low(w.text)))).length / speech.length;
  return quoted > 0.1 && starts > 0.35 && tagged > 0.15;
}

// ---- Takes: what is recorded in one go

const TAKE = 260;
/** voiceFor(name|null) → voice id. Returns [{ start, end, voice, who, pause }]. */
export function writeTakes(words, sentences, speech, voiceFor) {
  const who = new Array(words.length).fill(null);
  for (const s of speech) if (s.who) who.fill(s.who, s.start, s.end);
  const takes = [];
  let t = null;
  let chars = 0;
  for (const s of sentences) {
    const len = words.slice(s.start, s.end).reduce((n, w) => n + w.text.length + 1, 0);
    for (let i = s.start; i < s.end; i++) {
      const fresh = !t || words[i - 1].paraEnd || who[i] !== who[i - 1] || (i === s.start && chars + len > TAKE);
      if (fresh) {
        if (t) t.pause = words[i - 1].paraEnd ? 0.45 : who[i] !== who[i - 1] ? 0.08 : 0.12;
        takes.push((t = { start: i, end: i, voice: voiceFor(who[i]), who: who[i], pause: 0 }));
        chars = 0;
      }
      t.end = i + 1;
      chars += words[i].text.length + 1;
    }
  }
  return takes;
}

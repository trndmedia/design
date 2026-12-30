// Every voice on offer, best first in each group. All free, all run on this computer.
const add = (engine, accent, gender, names) => Object.entries(names).map(([id, name]) => ({ id, name, engine, accent, gender }));
const same = (names) => Object.fromEntries(names.split(' ').map((n) => [n, n]));

export const VOICES = [
  ...add('phonon', 'US', 'f', same('Everly Delia Marlowe Harper Hadley Juniper Zoey Brooklyn')),
  ...add('phonon', 'US', 'm', same('Sterling Russell Preston Miles Trevor Micah Easton')),
  ...add('phonon', 'UK', 'm', same('Hugh Edwin Spencer Reuben Alfie Toby Teddy')),
  ...add('phonon', 'UK', 'f', same('Imogen Freya Maeve Bryony Pippa Elodie-Rose Lottie Tilly')),
  ...add('kokoro', 'US', 'f', { af_heart: 'Heart', af_bella: 'Bella', af_nicole: 'Nicole, soft', af_aoede: 'Aoede', af_kore: 'Kore', af_sarah: 'Sarah' }),
  ...add('kokoro', 'US', 'm', { am_michael: 'Michael', am_fenrir: 'Fenrir', am_puck: 'Puck', am_echo: 'Echo', am_eric: 'Eric', am_onyx: 'Onyx, deep' }),
  ...add('kokoro', 'UK', 'm', { bm_george: 'George', bm_fable: 'Fable', bm_lewis: 'Lewis', bm_daniel: 'Daniel' }),
  ...add('kokoro', 'UK', 'f', { bf_emma: 'Emma', bf_isabella: 'Isabella', bf_alice: 'Alice', bf_lily: 'Lily' }),
];
const byId = new Map(VOICES.map((v) => [v.id, v]));
export const voice = (id) => byId.get(id);
export const ENGINES = { phonon: 'Phonon', kokoro: 'Kokoro' };
export const label = (v) => `${v.name}, ${v.accent} ${v.gender === 'f' ? 'woman' : 'man'}`;

/** Give each character a voice nobody else has, for as long as there are voices left. */
export function castVoices(people, narrator, chosen = {}) {
  const { engine, accent } = voice(narrator);
  // Voices picked for the other engine sit out, so a book never needs both downloads.
  const cast = Object.fromEntries(Object.entries(chosen).filter(([, id]) => voice(id)?.engine === engine));
  const used = new Set([narrator, ...Object.values(cast)]);
  let flip = 0;
  for (const p of people) {
    if (cast[p.name]) continue;
    const g = p.gender || 'mf'[flip++ % 2];
    const pool = VOICES.filter((v) => v.engine === engine && v.gender === g && v.id !== narrator).sort((a, b) => (b.accent === accent) - (a.accent === accent));
    const pick = pool.find((v) => !used.has(v.id)) ?? pool[p.name.length % pool.length];
    cast[p.name] = pick.id;
    used.add(pick.id);
  }
  return cast;
}

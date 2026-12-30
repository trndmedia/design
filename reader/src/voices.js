// The free Kokoro voices, best first in each group.
export const VOICES = {
  af_heart: 'Heart, US woman', af_bella: 'Bella, US woman', am_michael: 'Michael, US man', am_fenrir: 'Fenrir, US man',
  bm_george: 'George, UK man', bm_fable: 'Fable, UK man', bf_emma: 'Emma, UK woman',
  af_nicole: 'Nicole, US woman, soft', af_aoede: 'Aoede, US woman', af_kore: 'Kore, US woman', af_sarah: 'Sarah, US woman',
  am_puck: 'Puck, US man', am_echo: 'Echo, US man', am_eric: 'Eric, US man', am_onyx: 'Onyx, US man, deep',
  bf_isabella: 'Isabella, UK woman', bf_alice: 'Alice, UK woman', bf_lily: 'Lily, UK woman', bm_lewis: 'Lewis, UK man', bm_daniel: 'Daniel, UK man',
};

/** Give each character a voice nobody else has, for as long as there are voices left. */
export function castVoices(people, narrator, chosen = {}) {
  const accent = narrator[0];
  const used = new Set([narrator, ...Object.values(chosen)]);
  const cast = { ...chosen };
  let flip = 0;
  for (const p of people) {
    if (cast[p.name]) continue;
    const g = p.gender || 'mf'[flip++ % 2];
    const pool = Object.keys(VOICES).filter((v) => v[1] === g && v !== narrator).sort((a, b) => (b[0] === accent) - (a[0] === accent));
    const free = pool.filter((v) => !used.has(v));
    cast[p.name] = free[0] ?? pool[p.name.length % pool.length];
    used.add(cast[p.name]);
  }
  return cast;
}

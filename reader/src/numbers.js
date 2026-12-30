// Written numbers → the words a person would say.
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const ORDINAL = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

export function cardinal(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  for (const [size, name] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [100, 'hundred']]) {
    if (n >= size) return `${cardinal(Math.floor(n / size))} ${name}${n % size ? ` ${cardinal(n % size)}` : ''}`;
  }
}
const digits = (s) => [...s].map((d) => ONES[d]).join(' ');
const whole = (s) => (s.length > 15 || (s.length > 1 && s[0] === '0') ? digits(s) : cardinal(+s));

function ordinal(n) {
  const w = cardinal(n);
  const [, head, last] = w.match(/^(.*?)([a-z]+)$/);
  return head + (ORDINAL[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));
}
function year(s) {
  const [a, b] = [+s.slice(0, 2), +s.slice(2)];
  if (a === 20 && b < 10) return cardinal(+s);
  if (!b) return a % 10 ? `${cardinal(a)} hundred` : cardinal(+s);
  return `${cardinal(a)} ${b < 10 ? `oh ${ONES[b]}` : cardinal(b)}`;
}
const isYear = (s) => /^(1[1-9]|20)\d\d$/.test(s);
const plural = (w) => (w.endsWith('y') ? `${w.slice(0, -1)}ies` : /x$/.test(w) ? `${w}es` : `${w}s`);
const amount = (s) => {
  const [a, b] = s.replace(/,/g, '').split('.');
  return whole(a || '0') + (b ? ` point ${digits(b)}` : '');
};

/** One printed word in, one or more spoken words out. Words without digits come back unchanged. */
export function sayNumbers(t) {
  if (!/\d/.test(t)) return t;
  return t
    .replace(/([$£€])([\d,]*\d)(?:\.(\d\d))?(?![\d.])/g, (_, c, n, cents) => {
      const one = n === '1';
      const unit = { $: 'dollar', '£': 'pound', '€': 'euro' }[c];
      return `${amount(n)} ${unit}${one ? '' : 's'}${cents && +cents ? ` ${cardinal(+cents)}` : ''}`;
    })
    .replace(/([$£€])([\d.]*\d)/g, (_, c, n) => `${amount(n)} ${{ $: 'dollars', '£': 'pounds', '€': 'euros' }[c]}`)
    .replace(/(\d)[–—-](?=\d)/g, '$1 to ')
    .replace(/\b(\d{1,2}):(\d\d)\b/g, (_, h, m) => `${cardinal(+h)}${+m ? ` ${m[0] === '0' ? 'oh ' : ''}${cardinal(+m)}` : ' o’clock'}`)
    .replace(/\b([\d,]*\d)(st|nd|rd|th)\b/gi, (_, n) => ordinal(+n.replace(/,/g, '')))
    .replace(/\b(\d{4})['’]?s\b/g, (all, n) => (isYear(n) ? plural(year(n)) : all))
    .replace(/(?<!\d)['’]?(\d0)['’]?s\b/g, (_, n) => plural(cardinal(+n)))
    .replace(/%/g, ' percent')
    .replace(/(\p{L})(?=\d)/gu, '$1 ')
    .replace(/\d[\d,]*(\.\d+)?/g, (n) => {
      const tail = n.match(/,+$/)?.[0] ?? '';
      const s = tail ? n.slice(0, -tail.length) : n;
      return (isYear(s) ? year(s) : amount(s)) + tail;
    })
    .replace(/([a-z])(?=\p{Lu})/gu, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Turns positioned PDF text into words, then into chunks (sentences) to speak.
// word:  { text, paraEnd, rects: [{ page, x, y, w, h }] }   rects are 0..1 fractions of the page
// chunk: { start, end }   word index range, end exclusive

const ABBREV = new Set(
  'mr mrs ms dr prof sr jr st vs etc e.g i.e cf al fig figs no vol ch pp p ed eds inc ltd co corp dept gen col sgt capt lt rev hon gov sen rep jan feb mar apr jun jul aug sep sept oct nov dec approx'.split(' '),
);
const MAX_CHARS = 280;

/** Group text pieces ({str,x,y,w,h,eol}) into lines, keeping the PDF's own reading order. */
export function toLines(pieces) {
  const lines = [];
  let line = null;
  for (const p of pieces) {
    if (p.str.trim()) {
      const mid = p.y + p.h / 2;
      const last = line?.pieces.at(-1);
      const sameLine =
        last && mid > line.y && mid < line.y + line.h && p.x >= last.x + last.w - p.h && p.x - (last.x + last.w) < p.h * 3;
      if (!sameLine) lines.push((line = { pieces: [], x: p.x, y: p.y, w: 0, h: p.h, size: p.h }));
      line.pieces.push(p);
      const top = Math.min(line.y, p.y);
      line.h = Math.max(line.y + line.h, p.y + p.h) - top;
      line.y = top;
      line.w = p.x + p.w - line.x;
      line.size = Math.max(line.size, p.h);
    } else if (line && p.str) {
      line.pieces.at(-1).spaceAfter = true;
    }
    if (p.eol) line = null;
  }
  for (const l of lines) l.text = l.pieces.map((p) => p.str + (p.spaceAfter ? ' ' : '')).join('').trim();
  return lines;
}

/** Drop page numbers, and headers/footers that repeat across pages. */
export function dropFurniture(pages) {
  const inMargin = (l, page) => l.y + l.h < page.height * 0.09 || l.y > page.height * 0.91;
  const key = (l) => l.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const seen = new Map();
  for (const page of pages) {
    for (const k of new Set(page.lines.filter((l) => inMargin(l, page)).map(key))) seen.set(k, (seen.get(k) || 0) + 1);
  }
  const isPageNumber = (t) => /^[-–—\s]*(page\s*)?(\d{1,4}|[ivxlc]{1,7})(\s*(of|\/)\s*\d+)?[-–—\s]*$/i.test(t);
  return pages.map((page) => ({
    ...page,
    lines: page.lines.filter((l) => !inMargin(l, page) || !(isPageNumber(l.text) || seen.get(key(l)) >= 3)),
  }));
}

/** measure(str, piece) returns relative text width; it is scaled to the piece's real width. */
export function toWords(pages, measure = (s) => s.length) {
  const words = [];
  let prev = null; // previous line
  pages.forEach((page) => {
    // Novels mark a paragraph by indenting it or ending a line early, not by leaving a gap.
    const near = (a, b) => Math.abs(a.x - b.x) < a.size * 4;
    const indented = (l) => page.lines.some((o) => near(l, o) && l.x - o.x > l.size * 0.8);
    const short = (l) => {
      const column = page.lines.filter((o) => near(l, o));
      const right = Math.max(...column.map((o) => o.x + o.w));
      return right - (l.x + l.w) > (right - l.x) * 0.25;
    };
    page.lines.forEach((line) => {
      if (prev && words.length) {
        const w = words.at(-1);
        const samePage = prev.page === page.index;
        const gap = line.y - (prev.line.y + prev.line.h);
        const resized = Math.abs(line.size - prev.line.size) > prev.line.size * 0.15;
        // A jump upward on the same page is a new column, not a new paragraph.
        if (resized || (samePage && gap > prev.line.size * 0.9) || ((indented(line) || (samePage && short(prev.line))) && /[.!?…:]["'”’)\]]*\d{0,3}$/.test(w.text))) w.paraEnd = true;
      }
      let open = null; // word still being assembled across pieces
      let first = true;
      let lastPiece = null;
      for (const piece of line.pieces) {
        const total = measure(piece.str, piece) || 1;
        const gap = lastPiece ? piece.x - (lastPiece.x + lastPiece.w) : 0;
        if (lastPiece && (lastPiece.spaceAfter || gap > piece.h * 0.15)) open = null;
        for (const m of piece.str.matchAll(/\s+|\S+/g)) {
          if (!m[0].trim()) {
            open = null;
            continue;
          }
          const x = piece.x + (measure(piece.str.slice(0, m.index), piece) / total) * piece.w;
          const wd = (measure(m[0], piece) / total) * piece.w;
          const rect = { page: page.index, x: x / page.width, y: piece.y / page.height, w: wd / page.width, h: piece.h / page.height };
          const before = words.at(-1);
          if (open) {
            open.text += m[0];
            open.rects.push(rect);
          } else if (first && before && !before.paraEnd && /\p{L}[-\u00ad\u2010]$/u.test(before.text) && /^\p{Ll}/u.test(m[0])) {
            // Word broken across lines: "every-" + "thing"
            before.text = before.text.slice(0, -1) + m[0];
            before.rects.push(rect);
            open = before;
          } else {
            words.push((open = { text: m[0], rects: [rect], paraEnd: false }));
          }
          first = false;
        }
        lastPiece = piece;
      }
      prev = { line, page: page.index };
    });
  });
  return words;
}

function endsSentence(word, next) {
  if (word.paraEnd || !next) return true;
  const m = word.text.match(/^(.*?)([.!?…]+)["'”’)\]»]*\d{0,3}$/u);
  if (!m) return false;
  if (!/^["'“‘([«]*[\p{Lu}\p{N}]/u.test(next.text)) return false;
  if (m[2] === '.') {
    const bare = m[1].replace(/^\W+/, '');
    if (ABBREV.has(bare.toLowerCase()) || /^\p{Lu}$/u.test(bare) || /^(\p{L}\.)+\p{L}$/u.test(bare)) return false;
  }
  return true;
}

export function toChunks(words) {
  const chunks = [];
  let start = 0;
  for (let i = 0; i < words.length; i++) {
    if (!endsSentence(words[i], words[i + 1])) continue;
    split(start, i + 1);
    start = i + 1;
  }
  return chunks;

  // The voice model has an input limit, so break very long sentences, at punctuation if possible.
  function split(a, b) {
    let len = 0;
    let soft = -1;
    for (let i = a; i < b; i++) {
      len += words[i].text.length + 1;
      if (len > MAX_CHARS && i > a) {
        const cut = soft > a ? soft : i;
        chunks.push({ start: a, end: cut });
        return split(cut, b);
      }
      if (len > 80 && /[,;:—]["”’)]*$/.test(words[i].text)) soft = i + 1;
    }
    chunks.push({ start: a, end: b });
  }
}

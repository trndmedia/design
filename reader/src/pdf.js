import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { toLines, dropFurniture, toWords, toChunks } from './text.js';
import { readScan, stopScan } from './ocr.js';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const assets = new URL('pdfjs/', document.baseURI).href;

export const openPdf = (data) =>
  pdfjs.getDocument({ data, cMapUrl: `${assets}cmaps/`, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/` }).promise;

const ctx = document.createElement('canvas').getContext('2d');
const measure = (s, piece) => {
  ctx.font = `100px ${piece.font}`;
  return ctx.measureText(s).width;
};

/** scans: { pageIndex: pieces } already read from scanned pages; new ones are added to it. */
export async function readPdf(pdf, { onProgress, scans = {}, stopped = () => false } = {}) {
  const pages = [];
  let blank = 0;
  let scanned = 0;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const view = page.getViewport({ scale: 1 });
    const { items, styles } = await page.getTextContent();
    const pieces = [];
    for (const it of items) {
      const [a, b, , , x, y] = pdfjs.Util.transform(view.transform, it.transform);
      if (it.str.trim() && Math.abs(b) > Math.abs(a) * 0.2) continue; // sideways text, e.g. watermarks
      const h = Math.hypot(it.transform[2], it.transform[3]) || it.height;
      const style = styles[it.fontName];
      const ascent = style?.ascent > 0 ? Math.min(style.ascent, 1) : 0.8;
      pieces.push({ str: it.str, x, y: y - h * ascent, w: it.width, h, eol: it.hasEOL, font: style?.fontFamily || 'sans-serif' });
    }
    let lines = toLines(pieces);
    if (lines.reduce((n, l) => n + l.text.length, 0) < 25 && (await hasPicture(page))) {
      if (!scans[n - 1]) {
        onProgress?.(n, pdf.numPages, true);
        scans[n - 1] = await readScan(page);
        scanned++;
      }
      if (scans[n - 1].length) lines = toLines(structuredClone(scans[n - 1]));
    }
    if (stopped()) break;
    if (!lines.length) blank++;
    pages.push({ index: n - 1, width: view.width, height: view.height, lines });
    page.cleanup();
    onProgress?.(n, pdf.numPages);
  }
  await stopScan();
  const words = toWords(dropFurniture(pages), measure);
  return { pages, words, chunks: toChunks(words), blank, scanned };
}

async function hasPicture(page) {
  const { fnArray } = await page.getOperatorList();
  const { OPS } = pdfjs;
  return fnArray.some((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject);
}

export async function chapters(pdf) {
  const out = [];
  const walk = async (items, depth) => {
    for (const it of items || []) {
      try {
        const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest;
        if (dest) out.push({ title: it.title, depth, page: typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]) });
      } catch { /* broken bookmark: skip it */ }
      if (depth < 1) await walk(it.items, depth + 1);
    }
  };
  await walk(await pdf.getOutline(), 0);
  return out;
}

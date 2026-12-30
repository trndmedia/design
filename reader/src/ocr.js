// Reads the words off scanned pages. Runs in this browser; pages are never uploaded.
import { createWorker } from 'tesseract.js';

let worker;
const load = () => (worker ??= createWorker('eng', 1, { workerPath: new URL('ocr/worker.min.js', document.baseURI).href, corePath: new URL('ocr', document.baseURI).href, workerBlobURL: false }).catch((e) => ((worker = undefined), Promise.reject(e))));

/** Text pieces for one page, in page units, in the same shape pdf.js text is turned into. */
export async function readScan(page) {
  const view = page.getViewport({ scale: 1 });
  const scale = Math.min(3, 1800 / view.width); // about 200 dpi
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, viewport }).promise;
  const { data } = await (await load()).recognize(canvas, {}, { blocks: true, text: false });
  canvas.width = 0; // free the memory now
  const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
  const heights = lines.map((l) => l.bbox.y1 - l.bbox.y0).sort((a, b) => a - b);
  const usual = heights[heights.length >> 1];
  return lines.flatMap(({ bbox, words }) => {
    // Line boxes vary with their letters, so treat ordinary lines as one size.
    const tall = bbox.y1 - bbox.y0;
    const h = Math.abs(tall - usual) < usual * 0.45 ? usual : tall;
    const good = words.filter((w) => w.confidence > 30);
    return good.map((w, i) => ({
      str: w.text, x: w.bbox.x0 / scale, y: bbox.y0 / scale, w: (w.bbox.x1 - w.bbox.x0) / scale, h: h / scale,
      spaceAfter: true, eol: i === good.length - 1, font: 'serif',
    }));
  });
}

export async function stopScan() {
  const w = await worker?.catch(() => null);
  worker = undefined;
  await w?.terminate();
}

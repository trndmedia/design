// These load files at runtime. Serve our own copies.
import { cpSync, readdirSync } from 'node:fs';
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
}
// Reads scanned pages
cpSync('node_modules/tesseract.js/dist/worker.min.js', 'public/ocr/worker.min.js');
for (const f of readdirSync('node_modules/tesseract.js-core')) {
  if (/lstm.*\.wasm\.js$/.test(f)) cpSync(`node_modules/tesseract.js-core/${f}`, `public/ocr/${f}`);
}
cpSync('vendor/phonon', 'public/phonon', { recursive: true });

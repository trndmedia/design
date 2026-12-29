// pdf.js loads fonts, character maps and image decoders at runtime. Serve our own copies.
import { cpSync } from 'node:fs';
for (const dir of ['cmaps', 'standard_fonts', 'wasm']) {
  cpSync(`node_modules/pdfjs-dist/${dir}`, `public/pdfjs/${dir}`, { recursive: true });
}

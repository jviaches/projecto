import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

// The production build is loaded from disk by Electron, so paths are relative,
// and a strict Content-Security-Policy is added (the dev server needs inline scripts).
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' projecto: data: blob:; img-src 'self' data: blob: projecto:; media-src projecto:; frame-src projecto:; connect-src 'self' projecto:";

// The PDF viewer needs pdf.js's fonts, character maps and decoders at run time. They are copied into the build
// (dist/pdfjs/...) and served to the page through projecto://pdfjs/ (see electron/main.cjs).
const PDFJS_DIRS = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
const pdfjsAssets = {
  name: 'pdfjs-assets',
  generateBundle() {
    const root = path.resolve('node_modules/pdfjs-dist');
    for (const d of PDFJS_DIRS) {
      if (!fs.existsSync(path.join(root, d))) continue;
      for (const f of fs.readdirSync(path.join(root, d))) {
        this.emitFile({ type: 'asset', fileName: `pdfjs/${d}/${f}`, source: fs.readFileSync(path.join(root, d, f)) });
      }
    }
  },
};

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    react(),
    pdfjsAssets,
    {
      name: 'csp',
      transformIndexHtml: (html) =>
        command === 'build'
          ? html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`)
          : html,
    },
  ],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5199, strictPort: false },
}));

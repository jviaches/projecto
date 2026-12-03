import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production build is loaded from disk by Electron, so paths are relative,
// and a strict Content-Security-Policy is added (the dev server needs inline scripts).
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: projecto:; media-src projecto:; frame-src projecto:; connect-src 'self'";

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    react(),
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

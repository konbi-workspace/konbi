import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  define: { 'process.env.IS_PREACT': JSON.stringify('false') },
  build: {
    outDir: 'dist', assetsDir: 'assets', chunkSizeWarningLimit: 8000, target: 'es2022',
    // index.html: the whiteboard; pdf.html: the PDF viewer; md.html: the Markdown editor;
    // sheet.html: the spreadsheet editor; winamp.html: the player for sound (all embedded by Drive).
    rollupOptions: { input: { main: 'index.html', pdf: 'pdf.html', md: 'md.html', sheet: 'sheet.html', winamp: 'winamp.html' } },
  },
});

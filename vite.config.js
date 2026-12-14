import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

const r = (p) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Pure logic shared with the Edge Functions (same Zod schemas, scoring and readiness rules on both sides).
      '@core': r('./supabase/functions/_shared/core'),
      '@': r('./src'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: 'hidden',
    rollupOptions: {
      // app.html = signed-in SPA (/app/*); public.html = template the prerender + edge renderer fill in.
      input: { app: r('./app.html'), public: r('./public.html') },
      output: {
        // Shared vendor chunks so the public pages only load React, and the app shell stays lean.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/node_modules\/(recharts|d3-|victory-vendor|lodash)/.test(id)) return 'charts';
          if (/node_modules\/(react-markdown|remark-|micromark|mdast-|unified|hast-|vfile|property-information)/.test(id)) return 'markdown';
          if (/node_modules\/@supabase\//.test(id)) return 'supabase';
          if (/node_modules\/zod\//.test(id)) return 'zod';
          return undefined;
        },
      },
    },
  },
  server: { port: 5173 },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.js'],
    include: ['tests/unit/**/*.test.{js,jsx}', 'src/**/*.test.{js,jsx}'],
    coverage: {
      include: ['supabase/functions/_shared/core/**', 'supabase/functions/_shared/connectors/**'],
      thresholds: { lines: 80, functions: 80, branches: 70 },
    },
  },
});

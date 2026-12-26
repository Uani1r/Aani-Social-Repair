import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

import { textScalePlugin } from './src/lib/textScaleVitePlugin';

// Test-only Vite config for the real cross-account stories Realtime test.
// Unlike vite.test.config.ts it does NOT replace src/lib/supabase with the
// in-memory stub: the harness uses the real Supabase client, sessions, Postgres
// schema and Realtime websocket from the local test Supabase instance.
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const testPort = Number(process.env.AANI_TEST_PORT || 4182);
const supabaseUrl = process.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey =
  process.env.VITE_SUPABASE_ANON_KEY
  || process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  || '';

export default defineConfig({
  root: rootDir,
  plugins: [react(), tailwindcss(), textScalePlugin()],
  resolve: {
    alias: {
      '@/components/SignedMedia': path.resolve(rootDir, 'src/test/signedMediaStub.tsx'),
      '@/lib/mediaPreload': path.resolve(rootDir, 'src/test/mediaPreloadStub.ts'),
      '@': path.resolve(rootDir, 'src'),
    },
  },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(supabaseAnonKey),
  },
  server: { host: '127.0.0.1', port: testPort, strictPort: true },
});

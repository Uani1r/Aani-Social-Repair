import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

import { textScalePlugin } from './src/lib/textScaleVitePlugin';

// Test-only config for the reels performance benchmark. It is the normal test
// config except mediaPreload is NOT stubbed, so the real prefetch scheduler is
// exercised by ReelsPage while the video bytes come from the local fixture.
const rootDir = path.dirname(fileURLToPath(import.meta.url));

function reelsPerfSpaFallback(): Plugin {
  return {
    name: 'aani-reels-perf-spa-fallback',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [pathname, query] = (req.url ?? '').split('?');
        if (pathname === '/reels') {
          req.url = `/reels-perf-test.html${query ? `?${query}` : ''}`;
        }
        next();
      });
    },
  };
}

const REAL_SUPABASE_MODULE = path.resolve(rootDir, 'src/lib/supabase.ts');
const STUB_SUPABASE_MODULE = path.resolve(rootDir, 'src/test/supabaseStub.ts');

function redirectSupabaseImportsToStub(): Plugin {
  const normalize = (id: string): string =>
    id.split('?')[0].split('#')[0].replace(/\\/g, '/');
  const realModule = normalize(REAL_SUPABASE_MODULE);
  const stubModule = normalize(STUB_SUPABASE_MODULE);
  return {
    name: 'aani-reels-perf-supabase-stub-redirect',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (normalize(source) === stubModule) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      if (!resolved) return null;
      if (normalize(resolved.id) !== realModule) return null;
      return stubModule;
    },
  };
}

export default defineConfig({
  root: rootDir,
  plugins: [redirectSupabaseImportsToStub(), reelsPerfSpaFallback(), react(), tailwindcss(), textScalePlugin()],
  resolve: {
    alias: {
      '@/lib/supabase': STUB_SUPABASE_MODULE,
      '@/components/SignedMedia': path.resolve(rootDir, 'src/test/signedMediaStub.tsx'),
      '@': path.resolve(rootDir, 'src'),
    },
  },
  server: { host: '127.0.0.1', port: 4180, strictPort: true },
});

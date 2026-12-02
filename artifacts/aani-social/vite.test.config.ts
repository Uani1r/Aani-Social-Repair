import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

// Test-only Vite config: serves the Playwright harness with the real shared
// profile preview components. src/lib/supabase is replaced by a stub that
// reports an unconfigured client, so nothing reaches Supabase (or any network).
//
// Tailwind (the same plugin vite.config.ts uses) is required here, not optional:
// src/index.css does `@import "tailwindcss"`, and Tailwind 4 only generates the
// utilities through this plugin. Without it the harness gets the reset but no
// utilities at all, so every Tailwind class in the app renders as nothing —
// `fixed`, `bottom-0` and `z-40` on the tab bar included. The bar then sits in
// the normal flow at the end of a tall feed, below the viewport, and any browser
// assertion about it ("visible", "clickable", "inside the viewport") is made
// against a page the app never renders. That is what made the reels test fail
// with an unexplained timeout: Chromium's forced click scrolled the bar into
// view and still clicked, WebKit's click missed it.
const rootDir = path.dirname(fileURLToPath(import.meta.url));

// مسارات التطبيق التي يخدمها النشر عبر fallback الصفحة الواحدة. في الاختبار
// تُخدم صفحة harness بدلها، فيبدأ التطبيق من /feed أو /profile/:userId فعلاً
// (لا من مسار ملف .html)، ويبقى إعادة التحميل على نفس المسار صالحاً.
const APP_RUNTIME_ROUTES = new Set([
  '/',
  '/feed',
  '/signup',
  '/login',
  '/reels',
  '/search',
  '/messages',
  '/profile',
  '/settings/account',
  '/admin/sandbox',
  '/admin/panel',
  '/admin/notification-diagnostics',
  '/core/founder',
  '/core/admin',
  '/core/official',
]);

const APP_RUNTIME_DYNAMIC_ROUTES = [
  /^\/messages\/[^/]+$/,
  /^\/profile\/[^/]+$/,
  /^\/post\/[^/]+$/,
];

// مسارات harness عرض المنشورات ووسائطها (postRenderingHarness): تُخدم بصفحة
// post-rendering-test.html. الغرض: اختبار المكوّنات الحقيقية (FeedPostCard
// وReelSlide) خلف Switch/Route عادي عبر العنوان نفسه، لا عبر صفحة واحدة.
const POST_RENDERING_ROUTES = new Set([
  '/rendering/feed',
  '/rendering/reels',
  '/rendering/other',
]);

/** يُحاكي fallback النشر: مسارات التطبيق تُخدم بصفحة harness التشغيل. */
function appRuntimeSpaFallback(): Plugin {
  return {
    name: 'aani-app-runtime-spa-fallback',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [pathname, query] = (req.url ?? '').split('?');
        if (POST_RENDERING_ROUTES.has(pathname)) {
          req.url = `/post-rendering-test.html${query ? `?${query}` : ''}`;
          next();
          return;
        }
        const isAppRoute = APP_RUNTIME_ROUTES.has(pathname)
          || APP_RUNTIME_DYNAMIC_ROUTES.some(pattern => pattern.test(pathname));
        if (isAppRoute) {
          req.url = `/app-runtime-test.html${query ? `?${query}` : ''}`;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  root: rootDir,
  plugins: [appRuntimeSpaFallback(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@/lib/supabase': path.resolve(rootDir, 'src/test/supabaseStub.ts'),
      '@/components/SignedMedia': path.resolve(rootDir, 'src/test/signedMediaStub.tsx'),
      '@/lib/mediaPreload': path.resolve(rootDir, 'src/test/mediaPreloadStub.ts'),
      '@': path.resolve(rootDir, 'src'),
    },
  },
  server: { host: '127.0.0.1', port: 4179, strictPort: true },
});

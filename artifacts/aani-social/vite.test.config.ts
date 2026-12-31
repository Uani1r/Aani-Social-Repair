import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

import { textScalePlugin } from './src/lib/textScaleVitePlugin';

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
// The story/highlight media-display proof mounts the real SignedImage/SignedVideo
// (pending state and media state attributes included); every other browser test
// keeps the lightweight SignedMedia stub.
const realSignedMedia = process.env.AANI_TEST_REAL_SIGNED_MEDIA === '1';
const testPort = Number(process.env.AANI_TEST_PORT || 4179);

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
  '/support',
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
  '/rendering/sound',
]);

// صفحة اختبار شاشة الترحيب: AaniWelcomeAnimation الحقيقية مع تحكّم مستقل في
// ready ومؤقّتات المتصفح — تُخدم بصفحة welcome-animation-test.html.
const WELCOME_HARNESS_ROUTES = new Map<string, string>([
  ['/welcome-harness', '/welcome-animation-test.html'],
]);

/** يُحاكي fallback النشر: مسارات التطبيق تُخدم بصفحة harness التشغيل. */
function appRuntimeSpaFallback(): Plugin {
  return {
    name: 'aani-app-runtime-spa-fallback',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [pathname, query] = (req.url ?? '').split('?');
        const welcomeHarnessPage = WELCOME_HARNESS_ROUTES.get(pathname);
        if (welcomeHarnessPage) {
          req.url = `${welcomeHarnessPage}${query ? `?${query}` : ''}`;
          next();
          return;
        }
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

// وحدة العميل الحقيقي والبديل، تُقارَن بمسارات مطلقة بعد التطبيع.
const REAL_SUPABASE_MODULE = path.resolve(rootDir, 'src/lib/supabase.ts');
const STUB_SUPABASE_MODULE = path.resolve(rootDir, 'src/test/supabaseStub.ts');

/**
 * يحوّل **كل** استيراد يصل إلى src/lib/supabase.ts إلى البديل، لا الاستيراد
 * `@/lib/supabase` وحده.
 *
 * alias في `resolve.alias` يطابق نص الاستيراد فقط، ووحدات التفاعلات تستورد
 * العميل نسبياً (hydration.ts:1، mutations.ts:2، comments.ts:5، saved.ts:3،
 * commentWrites.ts:3، realtime.ts:6، postControls.ts:18، realtimeReconnect.ts:1،
 * unreadMessages.ts:1) فتتجاوز البديل وتحمّل الوحدة الحقيقية. والوحدة الحقيقية
 * تحمل رابطاً ومفتاحاً احتياطيين مثبّتين في الكود، فيصير supabaseConfigured
 * صحيحاً بلا أي إعداد، فتنطلق طلبات حقيقية إلى مشروع Supabase أثناء الاختبار
 * (منها likes/comments/reposts/saved_posts/bookmarks/post_shares/posts/
 * post_feedback لبطاقة الريل)، ويفشل الاختبار في WebKit على أخطاء الصفحة.
 *
 * هذا التحويل يقطع الطلبات من مصدرها: بعد الحل العادي (ومعه alias) تُقارن
 * الوحدة الناتجة بالوحدة الحقيقية، فإن طابقت يُعاد البديل. لا يُلامس أي كود
 * إنتاجي، ولا يُعطَّل فحص pageErrors، ولا يُتجاوز فحص CORS: لا يبقى طلب
 * cross-origin ليتجاوزه.
 */
function redirectSupabaseImportsToStub(): Plugin {
  const normalize = (id: string): string =>
    id.split('?')[0].split('#')[0].replace(/\\/g, '/');
  const realModule = normalize(REAL_SUPABASE_MODULE);
  const stubModule = normalize(STUB_SUPABASE_MODULE);

  return {
    name: 'aani-test-supabase-stub-redirect',
    enforce: 'pre',
    async resolveId(source, importer) {
      // البديل نفسه وalias الخاص به يُحلّان عادةً بلا تدخّل.
      if (normalize(source) === stubModule) return null;
      // الحل العادي أولاً (معه alias وكل المسارات النسبية والملحقات).
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      if (!resolved) return null;
      if (normalize(resolved.id) !== realModule) return null;
      return stubModule;
    },
  };
}

export default defineConfig({
  root: rootDir,
  plugins: [redirectSupabaseImportsToStub(), appRuntimeSpaFallback(), react(), tailwindcss(), textScalePlugin()],
  resolve: {
    alias: {
      '@/lib/supabase': STUB_SUPABASE_MODULE,
      ...(realSignedMedia ? {} : { '@/components/SignedMedia': path.resolve(rootDir, 'src/test/signedMediaStub.tsx') }),
      '@/lib/mediaPreload': path.resolve(rootDir, 'src/test/mediaPreloadStub.ts'),
      '@': path.resolve(rootDir, 'src'),
    },
  },
  server: { host: '127.0.0.1', port: testPort, strictPort: true },
});

import { writeFileSync } from 'node:fs';
import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';

import { applyHtmlNoStoreInterceptors, type HttpResponseLike } from './src/utils/htmlNoStore';
import {
  API_PROXY_TARGET_ENV,
  NETLIFY_REDIRECTS_FILE,
  buildNetlifyRedirects,
  normalizeApiProxyTarget,
  resolveApiProxyTarget,
} from './src/lib/netlifyApiProxy';
import {
  API_BASE_URL_ENV,
  DEFAULT_API_BASE_URL,
  apiBaseMetaForBuild,
} from './src/lib/apiBase';

const appDir = path.resolve(import.meta.dirname);
// The pnpm workspace root. A .env file may live here as well as in the app
// directory, so both locations are honoured when inlining VITE_* values.
const repoRootDir = path.resolve(import.meta.dirname, '..', '..');

const PUBLIC_ENV_KEYS = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'VITE_SUPABASE_STORAGE_BUCKET',
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_VAPID_KEY',
  // إعدادان عامان للبناء: مفتاح Turnstile العام (لا سر) وقائمة عناوين OAuth
  // الإضافية. إدراجهما هنا يجعل قيمتهما من .env أو من متغير بيئة البناء
  // (Render/Docker ARG) تصل إلى process.env ثم إلى import.meta.env في الحزمة.
  'VITE_TURNSTILE_SITE_KEY',
  'VITE_AUTH_ALLOWED_ORIGINS',
  // عنوان خدمة الـAPI داخل التطبيق الأصلي (https فقط). بلا قيمة يستعمل
  // src/lib/apiBase.ts العنوان المؤكَّد نفسه — لا كسر لسلوك الويب أو Netlify.
  'VITE_API_BASE_URL',
] as const;

export default defineConfig(async ({ mode }) => {
  // Precedence: real process env (hosting platform / Docker ARG) > app .env > root .env.
  // Values found in files are pushed into process.env so Vite's own env loader
  // picks them up for import.meta.env.
  const appEnv = loadEnv(mode, appDir, 'VITE_');
  const rootEnv = loadEnv(mode, repoRootDir, 'VITE_');
  for (const key of PUBLIC_ENV_KEYS) {
    const value = appEnv[key] || rootEnv[key];
    if (value && !process.env[key]) process.env[key] = value;
  }

  if (!process.env.VITE_SUPABASE_URL || !(
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  )) {
    console.warn(
      '[vite] Supabase env missing at build time: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY).',
    );
  }

  // عنوان خدمة الـAPI الذي يُوجَّه إليه /api على Netlify: قيمة البيئة إن
  // كانت صالحة، وإلا العنوان الافتراضي المؤكَّد من مالك النشر. لا يُخترع عنوان.
  const allEnv = loadEnv(mode, appDir, '');
  const rawApiProxyTarget = String(
    process.env[API_PROXY_TARGET_ENV] || allEnv[API_PROXY_TARGET_ENV] || '',
  ).trim();
  const apiProxyTarget = resolveApiProxyTarget(rawApiProxyTarget);
  if (rawApiProxyTarget && normalizeApiProxyTarget(rawApiProxyTarget) === null) {
    console.warn(
      '[vite] API_PROXY_TARGET غير صالح — سيُستخدم العنوان الافتراضي المؤكد:',
      apiProxyTarget,
    );
  }

  // تشخيص أخطاء AdMob: علامة بناء صريحة (`VITE_AD_FAILURE_DIAGNOSTICS=true`)
  // يضبطها بناء Debug وحده، لا شرط DEV. عند غيابها يُستبدل
  // ملف التشخيص وواجهته ببديلين بلا نصوص تشخيص ولا تسجيل تفاصيل في Release.
  const adFailureDiagnostics = process.env.VITE_AD_FAILURE_DIAGNOSTICS === 'true';

  // تشخيص توقيع ImageKit: علامة بناء صريحة (`VITE_MEDIA_SIGN_DIAGNOSTICS=true`)
  // يضبطها بناء Debug وحده، لا شرط DEV. عند غيابها يُستبدل ملف التشخيص ببديل
  // بلا نصوص ولا حالة ولا تسجيل في Release.
  const mediaSignDiagnostics = process.env.VITE_MEDIA_SIGN_DIAGNOSTICS === 'true';

  const rawPort = process.env.PORT || '5000';
  const port = Number(rawPort) || 5000;

  // عنوان خدمة الـAPI داخل التطبيق الأصلي: سياسة واحدة مع runtime في
  // `src/lib/apiBase.ts` (لا نسخة ثانية من التحقق هنا):
  // - غياب `VITE_API_BASE_URL`: العنوان المؤكَّد.
  // - قيمة صالحة (https فقط): هي نفسها.
  // - قيمة غير صالحة: **لا fallback**؛ يُكتب سبب الرفض في الوسم وحده، فيرفض
  //   boot-guard ما يرفضه runtime، ولا يفحص عنواناً لن يستعمله التطبيق.
  const rawApiBaseUrl = String(
    process.env[API_BASE_URL_ENV] || allEnv[API_BASE_URL_ENV] || '',
  ).trim();
  const apiBaseMeta = apiBaseMetaForBuild(rawApiBaseUrl);
  if (apiBaseMeta.problem) {
    console.warn(
      '[vite] VITE_API_BASE_URL غير صالح (https فقط، بلا شرطة مائلة أخيرة) — '
        + 'لا fallback: طلبات التطبيق وفحص الإقلاع سيُعلنان الخطأ نفسه:',
      apiBaseMeta.problem,
    );
  }

  // وسم عنوان الـAPI لملف boot-guard.js: القاعدة وسَبب الرفض (إن وُجد) —
  // بلا طلب إلى https://localhost/api داخل التطبيق. الاسم والسمة هنا مطابقان
  // لـAPI_BASE_META_NAME وAPI_BASE_PROBLEM_ATTRIBUTE في apiBase.ts
  // (يثبتهما apiBase.test.ts).
  //
  // ووسم العنوان المؤكَّد يُكتب دائماً: يقرأه boot-guard عند غياب وسم
  // aani-api-base، فتكون سياسة الغياب نفسها في runtime وبوابة الإقلاع
  // (الغياب = DEFAULT_API_BASE_URL). العنوان يأتي من apiBase.ts وحده،
  // فpublic/boot-guard.js يبقى بلا عنوان مطلق مكتوب.
  const apiBaseDefaultMeta = `<meta name="aani-api-base-default" content="${DEFAULT_API_BASE_URL}">`;
  const apiBaseMetaPlugin: Plugin = {
    name: 'aani-api-base-meta',
    transformIndexHtml(html) {
      const attributes = apiBaseMeta.problem
        ? ` content="" data-problem="${apiBaseMeta.problem}"`
        : ` content="${apiBaseMeta.content}"`;
      const meta = `<meta name="aani-api-base"${attributes}>`;
      return html.includes('aani-api-base')
        ? html
        : html.replace('</head>', `    ${meta}\n    ${apiBaseDefaultMeta}\n  </head>`);
    },
  };

  // منع تخزين HTML فقط — على كل استجابة HTML فعلية (شاملة مسارات SPA مثل
  // /feed و /profile و /messages التي يُقدَّم فيها index.html). المنطق
  // المستخدم في src/utils/htmlNoStore.ts ويغطي كل ترتيبات ضبط الترويسات
  // (Cache-Control قبل/بعد Content-Type، أو تمريرها مباشرة في writeHead)
  // قبل إرسال الرؤوس — دون تغيير قيمة Content-Type مطلقاً، ودون المساس
  // بـ JS/CSS/الصور/الخطوط المعماة بـhash، وHMR كما هو.
  function injectHtmlNoStore(server: ViteDevServer): void {
    server.middlewares.use((_req, res, next) => {
      try {
        applyHtmlNoStoreInterceptors(res as unknown as HttpResponseLike);
      } catch {
        // الوسيط لا يفشل أي طلب أبداً
      }
      next();
    });
  }

  const htmlNoStorePlugin: Plugin = {
    name: 'aani-html-no-store',
    configureServer: injectHtmlNoStore,
    configurePreviewServer: injectHtmlNoStore,
  };

  let warnedAboutMissingProxy = false;
  const writeNetlifyRedirects = (): void => {
    const redirects = buildNetlifyRedirects(apiProxyTarget);
    const outputDir = path.resolve(import.meta.dirname, 'dist/public');
    try {
      writeFileSync(path.join(outputDir, NETLIFY_REDIRECTS_FILE), redirects);
    } catch (error) {
      console.warn('[vite] تعذر كتابة _redirects في ناتج البناء:', error);
    }
    if (!warnedAboutMissingProxy && !redirects.includes('https:') && process.env.NETLIFY === 'true') {
      warnedAboutMissingProxy = true;
      // لا يحدث عملياً مع العنوان الافتراضي، ويبقى حماية إن عُدّل لاحقاً.
      console.warn(
        '[vite] بناء Netlify بلا هدف لـ/api: مسارات /api ستُخدم من SPA بدل خدمة الـAPI '
          + '(يفشل توقيع رفع الوسائط وتحويل الرسائل الصوتية).',
      );
    }
  };

  // يكتب _redirects في ناتج البناء: قاعدة توجيه /api (عند ضبط العنوان) ثم
  // قاعدة SPA. يُكتب في writeBundle وcloseBundle معاً (نفس المحتوى) حتى لا
  // تطمسه نسخة public/ أياً كان ترتيب Vite، ويبقى آخر ما يُكتب هو الصحيح.
  const netlifyRedirectsPlugin: Plugin = {
    name: 'aani-netlify-redirects',
    apply: 'build',
    writeBundle: {
      order: 'post',
      handler() {
        writeNetlifyRedirects();
      },
    },
    closeBundle: {
      order: 'post',
      handler() {
        writeNetlifyRedirects();
      },
    },
  };

  return {
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      htmlNoStorePlugin,
      netlifyRedirectsPlugin,
      apiBaseMetaPlugin,

      ...(process.env.NODE_ENV !== 'production' &&
      process.env.REPL_ID !== undefined
        ? [
            await import('@replit/vite-plugin-cartographer').then((m) =>
              m.cartographer({
                root: path.resolve(import.meta.dirname, '..'),
              }),
            ),
            await import('@replit/vite-plugin-dev-banner').then((m) =>
              m.devBanner(),
            ),
          ]
        : []),
    ],
    define: {
      __AD_FAILURE_DIAGNOSTICS__: JSON.stringify(adFailureDiagnostics),
      __MEDIA_SIGN_DIAGNOSTICS__: JSON.stringify(mediaSignDiagnostics),
    },
    resolve: {
      alias: {
        // بدائل Release وحدها: تُقدَّم قبل alias «@» لتُطابق أولاً؛ وفي Debug
        // (العلامة الصريحة true) تبقى وحدتا التشخيص الحقيقيتان.
        ...(adFailureDiagnostics ? {} : {
          '@/lib/ads/adFailureDiagnostics': path.resolve(
            import.meta.dirname,
            'src/lib/ads/adFailureDiagnosticsRelease.ts',
          ),
          '@/components/ads/AdFailureNote': path.resolve(
            import.meta.dirname,
            'src/components/ads/AdFailureNoteRelease.tsx',
          ),
          '@/lib/ads/nativeAdTiming': path.resolve(
            import.meta.dirname,
            'src/lib/ads/nativeAdTimingRelease.ts',
          ),
        }),
        ...(mediaSignDiagnostics ? {} : {
          '@/lib/mediaSignDiagnostics': path.resolve(
            import.meta.dirname,
            'src/lib/mediaSignDiagnosticsRelease.ts',
          ),
        }),
        '@': path.resolve(import.meta.dirname, 'src'),
        '@assets': path.resolve(
          import.meta.dirname,
          '..',
          '..',
          'attached_assets',
        ),
      },
      dedupe: ['react', 'react-dom'],
    },
    root: appDir,
    // Read .env from the app directory; root-level values were merged into
    // process.env above.
    envDir: appDir,
    build: {
      outDir: path.resolve(import.meta.dirname, 'dist/public'),
      emptyOutDir: true,
    },
    server: {
      port,
      strictPort: true,
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: {
        // طبقة أخطاء Vite ظاهرة على الشاشة نفسها بدل شاشة بيضاء صامتة —
        // ضرورية للمعاينة من iPhone حيث لا يوجد Console مقروء.
        overlay: true,
      },
      fs: {
        strict: true,
      },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8080',
          changeOrigin: true,
        },
      },
    },
    preview: {
      port,
      host: '0.0.0.0',
      allowedHosts: true,
    },
  };
});

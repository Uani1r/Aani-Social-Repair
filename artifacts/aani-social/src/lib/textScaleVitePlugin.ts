import type { Plugin } from 'vite';

import {
  injectFontScaleBootScript,
  scaleSourceText,
} from './textScale';

const SOURCE_MODULE_ID = /\.(css|js|jsx|ts|tsx|mjs|cjs)(?:\?.*)?$/;

/**
 * برنامج Vite المساعد لتحجيم النصوص:
 * - transform: يحوّل CSS النهائي (بعد Tailwind) ومصادر React/JS (inline fontSize
 *   و< style >) قبل أن تُحزَّم. enforce: 'post' يضعه بعد Tailwind (enforce: 'pre').
 * - generateBundle: يمرّ على ملفات CSS/JS النهائية مرة أخيرة (idempotent) فلا يبقى
 *   حجم ثابت غير محجَّم في ناتج البناء (Android/iOS/Netlify).
 * - transformIndexHtml: يضيف نص استرجاع الحجم المحفوظ مبكراً في كل صفحات HTML
 *   (والتطبيق ونماذج الاختبار) قبل تركيب React، فلا وميض ولا حجم ثابت.
 *
 * الأبعاد غير النصية (width/height/padding/border/gap) والأيقونات والصور لا
 * تُلمس: التحويل على تصريح font-size وخصيصة fontSize وحدها.
 */
export function textScalePlugin(): Plugin {
  return {
    name: 'aani-text-scale',
    enforce: 'post',
    transform(code, id) {
      const cleanId = id.split('?')[0];
      if (cleanId.includes('/node_modules/')) return null;
      if (!SOURCE_MODULE_ID.test(cleanId)) return null;
      const next = scaleSourceText(code);
      return next === code ? null : { code: next, map: null };
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return injectFontScaleBootScript(html);
      },
    },
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'asset' && typeof output.source === 'string' && output.fileName.endsWith('.css')) {
          const next = scaleSourceText(output.source);
          if (next !== output.source) output.source = next;
        } else if (output.type === 'chunk' && typeof output.code === 'string') {
          const next = scaleSourceText(output.code);
          if (next !== output.code) output.code = next;
        }
      }
    },
  };
}

export default textScalePlugin;

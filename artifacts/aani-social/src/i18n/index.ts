/**
 * طبقة الترجمة الداخلية لتطبيق آني.
 *
 * تعتمد على ملفات JSON محلية (ar/ckb/en) بلا أي نداء شبكي وقت التشغيل ولا
 * اعتماد خارجي جديد: العربية (`ar`) مصدر المفاتيح والافتراضية، والكردية
 * السورانية (`ckb`) ترجمة كاملة، والإنجليزية (`en`) محفوظة، و`fallbackLng`
 * هو العربية. المفاتيح منظّمة حسب المجالات (common / navigation / settings …).
 */
import { useSyncExternalStore } from 'react';

import { DEFAULT_LANGUAGE, FALLBACK_LANGUAGE, RESOURCES } from './config';
import {
  applyDocumentLanguage,
  normalizeLanguage,
  readStoredLanguage,
  resolveLanguage,
  writeStoredLanguage,
} from './language';
import type { LanguageCode, TranslationParams, TranslationResources } from './types';

export { DEFAULT_LANGUAGE, FALLBACK_LANGUAGE, LANGUAGE_STORAGE_KEY, LANGUAGES, RESOURCES } from './config';
export {
  applyDocumentLanguage,
  languageDirection,
  languageLabel,
  normalizeLanguage,
  readStoredLanguage,
  resolveLanguage,
  writeStoredLanguage,
} from './language';
export type { LanguageCode, LanguageDirection, LanguageMeta, TranslationParams } from './types';

type Listener = () => void;

let activeLanguage: LanguageCode = DEFAULT_LANGUAGE;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

function lookup(resources: TranslationResources, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      return (node as Record<string, unknown>)[part];
    }
    return undefined;
  }, resources);
}

function pluralCategory(language: LanguageCode, count: number): string {
  try {
    return new Intl.PluralRules(language).select(count);
  } catch {
    return count === 1 ? 'one' : 'other';
  }
}

function interpolate(template: string, params: TranslationParams | undefined): string {
  if (!params) return template;
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined || value === null ? match : String(value);
  });
}

/** قراءة نص من لغة محددة مع الرجوع إلى العربية ثم إلى المفتاح نفسه. */
export function translateIn(
  language: LanguageCode,
  key: string,
  params?: TranslationParams,
): string {
  const candidates = language === FALLBACK_LANGUAGE
    ? [language]
    : [language, FALLBACK_LANGUAGE];

  const raw = (() => {
    for (const code of candidates) {
      const resources = RESOURCES[code];
      if (params && typeof params.count === 'number') {
        const plural = lookup(resources, `${key}_${pluralCategory(code, params.count)}`);
        if (typeof plural === 'string' && plural) return plural;
      }
      const value = lookup(resources, key);
      if (typeof value === 'string' && value) return value;
      if (params && typeof params.count === 'number') {
        const other = lookup(resources, `${key}_other`);
        if (typeof other === 'string' && other) return other;
      }
    }
    return key;
  })();

  return interpolate(raw, params);
}

/** الترجمة باللغة النشطة الحالية. */
export function t(key: string, params?: TranslationParams): string {
  return translateIn(activeLanguage, key, params);
}

export function currentLanguage(): LanguageCode {
  return activeLanguage;
}

/** تبديل فوري بلا إعادة تحميل: يحدّث الحالة وdocument.documentElement ويُشعر المشتركين. */
export function setLanguage(language: LanguageCode, options: { persist?: boolean } = {}): LanguageCode {
  const next = normalizeLanguage(language) ?? DEFAULT_LANGUAGE;
  const changed = next !== activeLanguage;
  activeLanguage = next;
  applyDocumentLanguage(next);
  if (options.persist) writeStoredLanguage(next);
  if (changed) emit();
  return next;
}

/** تهيئة أولية قبل أول رسم: الاختيار المحلي الصريح (أو العربية). */
export function initLanguage(): LanguageCode {
  const stored = readStoredLanguage();
  return setLanguage(stored ?? DEFAULT_LANGUAGE, { persist: false });
}

/** مزامنة تفضيل الحساب مع احترام أولوية الاختيار المحلي الصريح. */
export function syncLanguageFromAccount(accountPreference: unknown): LanguageCode {
  const resolved = resolveLanguage(readStoredLanguage(), accountPreference);
  return setLanguage(resolved, { persist: false });
}

export function subscribeLanguage(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** خطاف React يعيد التصيير فوراً عند تبديل اللغة. */
export function useTranslation(): {
  t: (key: string, params?: TranslationParams) => string;
  i18n: { language: LanguageCode };
  language: LanguageCode;
} {
  const language = useSyncExternalStore(subscribeLanguage, currentLanguage, () => DEFAULT_LANGUAGE);
  return {
    t: (key: string, params?: TranslationParams) => translateIn(language, key, params),
    i18n: { language },
    language,
  };
}

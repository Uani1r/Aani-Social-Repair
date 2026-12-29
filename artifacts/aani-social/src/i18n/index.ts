/**
 * طبقة الترجمة لتطبيق آني — مبنية على i18next وreact-i18next.
 *
 * الموارد مضمّنة محلياً (ar/ckb/en) بلا أي نداء شبكي وقت التشغيل:
 * العربية (`ar`) مصدر المفاتيح والافتراضية و`fallbackLng = 'ar'`، والكردية
 * السورانية (`ckb`) ترجمة كاملة بالحروف العربية، والإنجليزية (`en`) محفوظة.
 * المفاتيح منظّمة حسب المجالات (common / navigation / settings …).
 *
 * كل ما يستخدمه التطبيق من دوالّ (`t`, `translateIn`, `useTranslation`,
 * `setLanguage`, `initLanguage`, `syncLanguageFromAccount`) معرَّف هنا فوق
 * نسخة i18next نفسها، فلا توجد ترجمة موازية خارجها.
 */
import i18next from 'i18next';
import { initReactI18next, useTranslation as useReactI18nextTranslation } from 'react-i18next';

import { DEFAULT_LANGUAGE, FALLBACK_LANGUAGE, RESOURCES, SUPPORTED_LANGUAGE_CODES } from './config';
import {
  applyDocumentLanguage,
  normalizeLanguage,
  readStoredLanguage,
  resolveLanguage,
  writeStoredLanguage,
} from './language';
import type { LanguageCode, TranslationParams } from './types';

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

let initialized = false;

/**
 * موارد i18next بالشكل الذي تتوقعه: `{ lng: { translation: {...} } }`، لأن
 * مجلدات الترجمة عندنا ({@link RESOURCES}) مسطّحة بالمفاتيح حسب المجال.
 */
const I18NEXT_RESOURCES = {
  ar: { translation: RESOURCES.ar },
  ckb: { translation: RESOURCES.ckb },
  en: { translation: RESOURCES.en },
};

/** تهيئة i18next مرة واحدة بمصادر مضمّنة (بلا شبكة) وبالعربية fallback. */
function ensureI18next(): typeof i18next {
  if (initialized) return i18next;
  initialized = true;
  void i18next.use(initReactI18next).init({
    // الموارد محلية ومحقونة في الحزمة، فالأنواع هنا للتحقق من الشكل فقط.
    resources: I18NEXT_RESOURCES as never,
    lng: DEFAULT_LANGUAGE,
    fallbackLng: FALLBACK_LANGUAGE,
    supportedLngs: [...SUPPORTED_LANGUAGE_CODES],
    defaultNS: 'translation',
    ns: ['translation'],
    keySeparator: '.',
    nsSeparator: ':',
    // الموارد مضمّنة، فالتهيئة فورية بلا Promise ولا انتظار backend.
    initAsync: false,
    returnNull: false,
    returnEmptyString: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });
  return i18next;
}

ensureI18next();

/** التوقيع المختصر الذي يستخدمه التطبيق: مفتاح + وسائط {var} وcount. */
type TranslateFn = (key: string, params?: TranslationParams) => string;

function fixedT(language: LanguageCode): TranslateFn {
  return ensureI18next().getFixedT(language, 'translation') as unknown as TranslateFn;
}

/** قراءة نص من لغة محددة مع الرجوع إلى العربية ثم إلى المفتاح نفسه. */
export function translateIn(
  language: LanguageCode,
  key: string,
  params?: TranslationParams,
): string {
  const value = fixedT(language)(key, params ?? {}) as unknown;
  return typeof value === 'string' ? value : key;
}

/** الترجمة باللغة النشطة الحالية. */
export function t(key: string, params?: TranslationParams): string {
  return translateIn(currentLanguage(), key, params);
}

export function currentLanguage(): LanguageCode {
  return normalizeLanguage(ensureI18next().language) ?? DEFAULT_LANGUAGE;
}

/** تبديل فوري بلا إعادة تحميل: يحدّث الحالة وdocument.documentElement ويُشعر المشتركين. */
export function setLanguage(language: LanguageCode, options: { persist?: boolean } = {}): LanguageCode {
  const next = normalizeLanguage(language) ?? DEFAULT_LANGUAGE;
  ensureI18next();
  if (currentLanguage() !== next) {
    void i18next.changeLanguage(next);
  }
  applyDocumentLanguage(next);
  if (options.persist) writeStoredLanguage(next);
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

export function subscribeLanguage(listener: () => void): () => void {
  ensureI18next();
  const handler = () => listener();
  i18next.on('languageChanged', handler);
  return () => {
    i18next.off('languageChanged', handler);
  };
}

/**
 * خطاف React يعيد التصيير فوراً عند تبديل اللغة.
 * الاشتراك والإعادة عبر react-i18next، والترجمة من نسخة i18next نفسها.
 */
export function useTranslation(): {
  t: (key: string, params?: TranslationParams) => string;
  i18n: { language: LanguageCode };
  language: LanguageCode;
} {
  ensureI18next();
  const { i18n } = useReactI18nextTranslation();
  const language = normalizeLanguage(i18n.language) ?? DEFAULT_LANGUAGE;
  return {
    t: (key: string, params?: TranslationParams) => translateIn(language, key, params),
    i18n: { language },
    language,
  };
}

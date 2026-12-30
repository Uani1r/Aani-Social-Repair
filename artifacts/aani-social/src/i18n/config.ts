import ar from './locales/ar.json';
import ckb from './locales/ckb.json';
import en from './locales/en.json';
import type { LanguageCode, LanguageMeta, TranslationResources } from './types';

/** اللغة الافتراضية واللغة البديلة عند غياب أي اختيار. */
export const DEFAULT_LANGUAGE: LanguageCode = 'ar';
export const FALLBACK_LANGUAGE: LanguageCode = 'ar';

/** مفتاح التخزين المحلي للغة (اختيار المستخدم الصريح). */
export const LANGUAGE_STORAGE_KEY = 'aani-language';

export const LANGUAGES: readonly LanguageMeta[] = [
  { code: 'ar', label: 'العربية', dir: 'rtl' },
  { code: 'ckb', label: 'کوردی', dir: 'rtl' },
  { code: 'en', label: 'English', dir: 'ltr' },
] as const;

export const RESOURCES: Record<LanguageCode, TranslationResources> = {
  ar: ar as TranslationResources,
  ckb: ckb as TranslationResources,
  en: en as TranslationResources,
};

export const SUPPORTED_LANGUAGE_CODES: readonly LanguageCode[] = LANGUAGES.map(language => language.code);

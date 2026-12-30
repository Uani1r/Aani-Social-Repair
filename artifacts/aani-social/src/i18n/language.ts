import { DEFAULT_LANGUAGE, LANGUAGE_STORAGE_KEY, LANGUAGES, SUPPORTED_LANGUAGE_CODES } from './config';
import type { LanguageCode, LanguageDirection } from './types';

export function normalizeLanguage(value: unknown): LanguageCode | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  // قبول الصيغ الشائعة للكردية السورانية دون تغيير الهوية المخزّنة.
  if (normalized === 'ku' || normalized === 'ckb-iq' || normalized === 'sorani' || normalized === 'central-kurdish') return 'ckb';
  return (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(normalized)
    ? normalized as LanguageCode
    : null;
}

export function languageDirection(language: LanguageCode): LanguageDirection {
  return language === 'en' ? 'ltr' : 'rtl';
}

/** قراءة الاختيار المحلي الصريح فقط (بلا افتراض). */
export function readStoredLanguage(): LanguageCode | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeStoredLanguage(language: LanguageCode): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    return true;
  } catch {
    return false;
  }
}

/**
 * الأولوية: الاختيار المحلي الصريح، ثم تفضيل الحساب، ثم العربية.
 */
export function resolveLanguage(localExplicit: LanguageCode | null, accountPreference: unknown): LanguageCode {
  return localExplicit ?? normalizeLanguage(accountPreference) ?? DEFAULT_LANGUAGE;
}

/** يضبط lang وdir على عنصر html نفسه. */
export function applyDocumentLanguage(language: LanguageCode, root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null): void {
  if (!root) return;
  root.lang = language;
  root.dir = languageDirection(language);
}

export function languageLabel(language: LanguageCode): string {
  return LANGUAGES.find(item => item.code === language)?.label ?? language;
}

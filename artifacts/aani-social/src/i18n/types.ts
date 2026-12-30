/**
 * أنواع اللغة في واجهة آني.
 *
 * العربية (`ar`) هي المصدر والافتراضية، والكردية السورانية (`ckb`) بالحروف
 * العربية مع اتجاه RTL، والإنجليزية (`en`) باتجاه LTR.
 */
export type LanguageCode = 'ar' | 'ckb' | 'en';

export type LanguageDirection = 'rtl' | 'ltr';

export type LanguageMeta = {
  code: LanguageCode;
  /** الاسم الظاهر للمستخدم — الاسم الكردي «کوردی» كما هو مطلوب. */
  label: string;
  dir: LanguageDirection;
};

export type TranslationParams = Record<string, string | number>;

export type TranslationResources = Record<string, unknown>;

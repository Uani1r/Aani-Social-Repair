/**
 * نظام الخطوط وحجم النص داخل التطبيق:
 * - قائمة خطوط واحدة: خطوط نظام iOS (SF Arabic / SF Rounded / SF Display /
 *   Geeza Pro) مع بدائل Google Fonts تعمل على Android أيضاً. خطوط Apple
 *   الخاصة لا تُوزَّع ولا تُنسخ من iOS؛ على Android يختار المتصفح البديل
 *   المكتوب في السلسلة نفسها، فلا يُدَّعى ظهور SF الأصلي على Android.
 * - التخزين المحلي مصدر الحقيقة: `app_font_id` و`app_font_size`، مع قراءة
 *   المفتاح القديم `aani_font_preference` ومعرفة المعرّفات القديمة للتوافق.
 * - قيمة الحساب (Supabase) لا تستبدل اختيار المستخدم المحلي؛ وقيد قاعدة
 *   البيانات يقبل خمسة معرّفات قديمة فقط، فلا تُرسل المعرّفات الجديدة إليها
 *   (`toDatabaseFontPreference` يعيد null لغير المدعوم).
 * - التطبيق يضبط `--app-font-family` و`--app-font-size` و`--app-font-scale`
 *   على :root؛ ولا يغيّر font-size على html حتى لا تتغير قياسات rem الخاصة
 *   بالتخطيط (المسافات والأبعاد والحدود).
 */

export const FONT_PREFERENCES = [
  {
    id: 'alexandria',
    label: 'Alexandria',
    family: "'Alexandria', sans-serif",
    previewClass: 'font-preview-alexandria',
  },
  {
    id: 'sf-arabic',
    label: 'SF Arabic (آيفون)',
    family: "'SF Arabic', -apple-system, BlinkMacSystemFont, 'IBM Plex Sans Arabic', sans-serif",
    previewClass: 'font-preview-sf-arabic',
  },
  {
    id: 'sf-rounded',
    label: 'SF Rounded (دائري)',
    family: "'SF Arabic Rounded', 'SF Pro Rounded', ui-rounded, 'Readex Pro', sans-serif",
    previewClass: 'font-preview-sf-rounded',
  },
  {
    id: 'sf-display',
    label: 'SF Display (عناوين)',
    family: "'SF Pro Display', 'SF Arabic', -apple-system, 'Vazirmatn', sans-serif",
    previewClass: 'font-preview-sf-display',
  },
  {
    id: 'geeza-pro',
    label: 'Geeza Pro (كلاسيك)',
    family: "'Geeza Pro', 'Noto Naskh Arabic', serif",
    previewClass: 'font-preview-geeza-pro',
  },
  {
    id: 'ibm-plex',
    label: 'IBM Plex Arabic',
    family: "'IBM Plex Sans Arabic', sans-serif",
    previewClass: 'font-preview-ibm-plex',
  },
  {
    id: 'noto-sans',
    label: 'Noto Sans Arabic',
    family: "'Noto Sans Arabic', sans-serif",
    previewClass: 'font-preview-noto-sans',
  },
  {
    id: 'vazirmatn',
    label: 'Vazirmatn',
    family: "'Vazirmatn', sans-serif",
    previewClass: 'font-preview-vazirmatn',
  },
  {
    id: 'readex-pro',
    label: 'Readex Pro',
    family: "'Readex Pro', sans-serif",
    previewClass: 'font-preview-readex-pro',
  },
  {
    id: 'tajawal',
    label: 'Tajawal',
    family: "'Tajawal', sans-serif",
    previewClass: 'font-preview-tajawal',
  },
  {
    id: 'cairo',
    label: 'Cairo',
    family: "'Cairo', sans-serif",
    previewClass: 'font-preview-cairo',
  },
  {
    id: 'noto-naskh',
    label: 'Noto Naskh Arabic',
    family: "'Noto Naskh Arabic', serif",
    previewClass: 'font-preview-noto-naskh',
  },
  {
    id: 'mono-hybrid',
    label: 'Mono + IBM (متساوي)',
    family: "'JetBrains Mono', 'IBM Plex Sans Arabic', monospace",
    previewClass: 'font-preview-mono-hybrid',
  },
] as const;

export type FontOption = typeof FONT_PREFERENCES[number];
export type FontPreference = FontOption['id'];

/** الخط الافتراضي الحالي (Alexandria) وحجم النص الأساسي (16px). */
export const DEFAULT_FONT_PREFERENCE: FontPreference = 'alexandria';
export const DEFAULT_FONT_SIZE = 16;
export const MIN_FONT_SIZE = 12;
export const MAX_FONT_SIZE = 24;

/** مفاتيح التخزين المحلي: الحديثة أولاً، والقديم للتوافق مع القراءات السابقة. */
export const FONT_STORAGE_KEY = 'app_font_id';
export const FONT_SIZE_STORAGE_KEY = 'app_font_size';
export const LEGACY_FONT_STORAGE_KEY = 'aani_font_preference';

/** معرّفات قاعدة البيانات المقبولة في قيد profiles.font_preference الحالي. */
export type DatabaseFontPreference =
  | 'alexandria'
  | 'ibm-plex-sans-arabic'
  | 'tajawal'
  | 'cairo'
  | 'noto-sans-arabic';

export type FontSettings = {
  fontId: FontPreference;
  fontSize: number;
};

/** نتيجة الحفظ: persisted=false تعني أن الإعداد طُبّق لهذه الجلسة وتعذّر حفظه محلياً. */
export type SavedFontSettings = FontSettings & {
  persisted: boolean;
  /** true عندما تعذّرت استعادة القيم المحفوظة السابقة بعد فشل جزئي (لا ضمان للاتساق). */
  rollbackFailed?: boolean;
};

/** المعرّفات القديمة المحفوظة أو القادمة من الحساب → المعرّفات الجديدة. */
const LEGACY_FONT_ID_ALIASES: Record<string, FontPreference> = {
  alexandria: 'alexandria',
  'ibm-plex-sans-arabic': 'ibm-plex',
  'noto-sans-arabic': 'noto-sans',
  tajawal: 'tajawal',
  cairo: 'cairo',
};

/** المعرّفات التي يقبلها قيد قاعدة البيانات؛ غيرها يبقى محلياً على الجهاز. */
const DATABASE_FONT_BY_ID: Partial<Record<FontPreference, DatabaseFontPreference>> = {
  alexandria: 'alexandria',
  'ibm-plex': 'ibm-plex-sans-arabic',
  'noto-sans': 'noto-sans-arabic',
  tajawal: 'tajawal',
  cairo: 'cairo',
};

function normalizeFontId(value: unknown): FontPreference | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const direct = FONT_PREFERENCES.find(font => font.id === trimmed);
  if (direct) return direct.id;
  return LEGACY_FONT_ID_ALIASES[trimmed] ?? null;
}

function localStorageAvailable(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function readStorageItem(key: string): string | null {
  try {
    return localStorageAvailable()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorageItem(key: string, value: string): boolean {
  try {
    const storage = localStorageAvailable();
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    // التخزين غير متاح (وضع خاص/مساحة ممتلئة): يبقى الخط والحجم مطبّقين لهذه الجلسة.
    return false;
  }
}

/** قراءة خام لا تُخفي فشل القراءة (لقطة ما قبل الحفظ والتحقق من الكتابة). */
type RawStorageRead = { ok: boolean; value: string | null };

function readRawStorageItem(key: string): RawStorageRead {
  try {
    const storage = localStorageAvailable();
    if (!storage) return { ok: false, value: null };
    return { ok: true, value: storage.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
}

/** كتابة/إزالة خام: null تعني إرجاع المفتاح إلى عدم الوجود. */
function writeRawStorageItem(key: string, value: string | null): boolean {
  try {
    const storage = localStorageAvailable();
    if (!storage) return false;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/**
 * يتحقق من القيمة المخزَّنة فعلاً (لا يكفي أن setItem لم يرمِ استثناء).
 * إن تعذّرت القراءة نفسها نعتمد على نجاح الكتابة (القراءة الفاشلة لا تُبطل حفظاً نجح).
 */
function storedValueEquals(key: string, expected: string | null, writeOk: boolean): boolean {
  const read = readRawStorageItem(key);
  if (!read.ok) return writeOk;
  return read.value === expected;
}

/** يقبل المعرّفات الجديدة والقديمة معاً (للتوافق مع القيم المحفوظة قديماً). */
export function isFontPreference(value: unknown): value is FontPreference {
  return normalizeFontId(value) !== null;
}

/** يقبل المعرّفات الجديدة والقديمة؛ أي قيمة أخرى تعود إلى الخط الافتراضي. */
export function normalizeFontPreference(value: unknown): FontPreference {
  return normalizeFontId(value) ?? DEFAULT_FONT_PREFERENCE;
}

export function isValidFontSize(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_FONT_SIZE &&
    value <= MAX_FONT_SIZE
  );
}

/** التنصيف إلى بكسل صحيح داخل النطاق 12–24؛ القيمة غير الصالحة تعود إلى 16. */
export function normalizeFontSize(value: unknown): number {
  const numeric: number =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(numeric)) return DEFAULT_FONT_SIZE;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(numeric)));
}

/** آخر اختيار خط محفوظ محلياً (المفتاح الحديث أولاً ثم القديم) أو null إن لم يوجد. */
export function readStoredLocalFontPreference(): FontPreference | null {
  const modern = normalizeFontId(readStorageItem(FONT_STORAGE_KEY));
  if (modern) return modern;
  return normalizeFontId(readStorageItem(LEGACY_FONT_STORAGE_KEY));
}

export function readLocalFontPreference(): FontPreference {
  return readStoredLocalFontPreference() ?? DEFAULT_FONT_PREFERENCE;
}

export function readLocalFontSize(): number {
  return normalizeFontSize(readStorageItem(FONT_SIZE_STORAGE_KEY));
}

export function readLocalFontSettings(): FontSettings {
  return {
    fontId: readLocalFontPreference(),
    // font-scale: off — بيانات إعداد حجم النص (لا نمط React)
    fontSize: readLocalFontSize(),
  };
}

/**
 * أولوية الاختيار: المحفوظ محلياً (المفتاح الحديث ثم القديم) يسبق قيمة الحساب
 * القديمة دائماً. القيمة المحلية التي تُمرَّر من المستدعي تسبق الحساب أيضاً،
 * إلا إذا كانت مجرد القيمة الافتراضية الاحتياطية ولم يُحفظ اختيار محلي.
 */
export function resolveFontPreference(profileValue: unknown, localValue?: unknown): FontPreference {
  const storedLocal = readStoredLocalFontPreference();
  if (storedLocal) return storedLocal;

  const providedLocal = normalizeFontId(localValue);
  const profileFont = normalizeFontId(profileValue);
  if (providedLocal && (providedLocal !== DEFAULT_FONT_PREFERENCE || !profileFont)) {
    return providedLocal;
  }
  if (profileFont) return profileFont;
  if (providedLocal) return providedLocal;
  return DEFAULT_FONT_PREFERENCE;
}

export function resolveFontSettings(profileValue: unknown): FontSettings {
  return {
    fontId: resolveFontPreference(profileValue, readStoredLocalFontPreference()),
    // font-scale: off — بيانات إعداد حجم النص (لا نمط React)
    fontSize: readLocalFontSize(),
  };
}

export function fontPreferenceOption(value: unknown): FontOption {
  const fontId = normalizeFontPreference(value);
  return FONT_PREFERENCES.find(option => option.id === fontId) ?? FONT_PREFERENCES[0];
}

export function fontPreferenceFamily(value: unknown): string {
  return fontPreferenceOption(value).family;
}

export function fontPreferenceLabel(value: unknown): string {
  return fontPreferenceOption(value).label || 'Alexandria';
}

/** معرّف قاعدة البيانات الموافق (أو null للخطوط الجديدة التي يقبلها المتصفح محلياً فقط). */
export function toDatabaseFontPreference(value: unknown): DatabaseFontPreference | null {
  const fontId = normalizeFontId(value);
  if (!fontId) return null;
  return DATABASE_FONT_BY_ID[fontId] ?? null;
}

/**
 * تطبيق الخط والحجم على :root فقط (بلا كتابة في التخزين):
 * - --app-font-family: الخط المختار لكل التطبيق.
 * - --app-font-size: الحجم الأساسي بالبكسل.
 * - --app-font-scale: النسبة إلى 16px، وهي التي تُحجَّم بها نصوص Tailwind.
 * لا يُمسّ font-size على html كي لا تتغير قياسات rem للتخطيط.
 */
export function applyFontSettings(fontIdValue: unknown, fontSizeValue: unknown): FontSettings {
  const fontId = normalizeFontPreference(fontIdValue);
  const fontSize = normalizeFontSize(fontSizeValue);
  const font = fontPreferenceOption(fontId);
  if (typeof document !== 'undefined' && document.documentElement?.style) {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--app-font-family', font.family);
    rootStyle.setProperty('--app-font-size', `${fontSize}px`);
    rootStyle.setProperty('--app-font-scale', String(fontSize / DEFAULT_FONT_SIZE));
  }
  return { fontId, fontSize };
}

/**
 * التوقيع القديم للتطبيق: يطبّق الخط (والحجم المعطى أو المحفوظ) على الواجهة
 * ويعيد معرّف الخط، ولا يحفظ اختياراً جديداً — الحفظ في saveFontSettings.
 */
export function applyFontPreference(
  value: unknown,
  fontSizeValue: number | string = readLocalFontSize(),
): FontPreference {
  return applyFontSettings(value, fontSizeValue).fontId;
}

/**
 * يحفظ الخط والحجم معاً محلياً (والمفتاح القديم للتوافق) ثم يطبّقهما على التطبيق.
 *
 * الحفظ ذرّي: تُقرأ القيم السابقة أولاً، ثم يُكتب `app_font_id` وتُتحقق قراءته، ثم
 * `app_font_size` وتُتحقق قراءته. إن فشل أحدهما (استثناء أو قيمة لم تُخزَّن فعلاً)
 * تُستعاد القيم السابقة (أفضل جهد) ولا تُعلن نجاحاً. persisted=true فقط إذا نجح
 * المفتاحان الأساسيان معاً وتحققت قراءتهما؛ وإلا يبقى التطبيق على القيم الجديدة
 * لهذه الجلسة ويعيد persisted=false. rollbackFailed=true تعني أن الاستعادة نفسها
 * لم تُثبَت، فلا ضمان لاتساق التخزين بعد إعادة التحميل.
 */
export function saveFontSettings(fontIdValue: unknown, fontSizeValue: unknown): SavedFontSettings {
  const fontId = normalizeFontPreference(fontIdValue);
  const fontSize = normalizeFontSize(fontSizeValue);
  const nextSize = String(fontSize);
  const legacyValue = toDatabaseFontPreference(fontId) ?? DEFAULT_FONT_PREFERENCE;

  const previous = {
    font: readRawStorageItem(FONT_STORAGE_KEY),
    size: readRawStorageItem(FONT_SIZE_STORAGE_KEY),
    legacy: readRawStorageItem(LEGACY_FONT_STORAGE_KEY),
  };

  const rollback = (): boolean => {
    // بلا تخزين إطلاقاً (بلا window أو بلا localStorage): لا حالة جزئية لتُستعاد.
    if (localStorageAvailable() === null) return true;
    if (!previous.font.ok || !previous.size.ok) return false;
    // محاولة العودة بكل مفتاح ثم التحقق مما هو مخزَّن فعلاً (نجاح الكتابة وحده لا يكفي).
    const fontRestored = writeRawStorageItem(FONT_STORAGE_KEY, previous.font.value);
    const sizeRestored = writeRawStorageItem(FONT_SIZE_STORAGE_KEY, previous.size.value);
    const legacyRestored = previous.legacy.ok
      ? writeRawStorageItem(LEGACY_FONT_STORAGE_KEY, previous.legacy.value)
      : true;
    if (!storedValueEquals(FONT_STORAGE_KEY, previous.font.value, fontRestored)) return false;
    if (!storedValueEquals(FONT_SIZE_STORAGE_KEY, previous.size.value, sizeRestored)) return false;
    if (!previous.legacy.ok) return true;
    return storedValueEquals(LEGACY_FONT_STORAGE_KEY, previous.legacy.value, legacyRestored);
  };

  const fontWritten = writeRawStorageItem(FONT_STORAGE_KEY, fontId);
  const fontSaved = fontWritten && storedValueEquals(FONT_STORAGE_KEY, fontId, fontWritten);
  const sizeWritten = fontSaved && writeRawStorageItem(FONT_SIZE_STORAGE_KEY, nextSize);
  const sizeSaved = sizeWritten && storedValueEquals(FONT_SIZE_STORAGE_KEY, nextSize, sizeWritten);

  let persisted = false;
  let rolledBack = true;
  if (fontSaved && sizeSaved) {
    persisted = true;
    // المفتاح القديم يبقى متزامناً بمعرّف يفهمه قيد قاعدة البيانات القديم (أفضل جهد).
    writeRawStorageItem(LEGACY_FONT_STORAGE_KEY, legacyValue);
  } else {
    rolledBack = rollback();
  }
  const rollbackFailed = !persisted && !rolledBack;
  return {
    ...applyFontSettings(fontId, fontSize),
    persisted,
    ...(rollbackFailed ? { rollbackFailed: true } : {}),
  };
}

/** استعادة الإعدادات الافتراضية: Alexandria وحجم النص 16px، مع الحفظ والتطبيق. */
export function resetFontSettings(): SavedFontSettings {
  return saveFontSettings(DEFAULT_FONT_PREFERENCE, DEFAULT_FONT_SIZE);
}

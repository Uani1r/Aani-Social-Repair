import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_FONT_PREFERENCE,
  DEFAULT_FONT_SIZE,
  FONT_PREFERENCES,
  FONT_SIZE_STORAGE_KEY,
  FONT_STORAGE_KEY,
  LEGACY_DEFAULT_FONT_PREFERENCE,
  LEGACY_FONT_STORAGE_KEY,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  applyFontPreference,
  applyFontSettings,
  fontPreferenceFamily,
  fontPreferenceLabel,
  isFontPreference,
  isValidFontSize,
  normalizeFontPreference,
  normalizeFontSize,
  readLocalFontPreference,
  readLocalFontSettings,
  readLocalFontSize,
  readStoredLocalFontPreference,
  resetFontSettings,
  resolveFontPreference,
  saveFontSettings,
  toDatabaseFontPreference,
} from './fontPreferences';

type FakeStorageOptions = {
  throwOnRead?: boolean;
  throwOnWrite?: boolean;
  /** مفاتيح يرمي setItem/removeItem عند الكتابة عليها. */
  throwOnWriteKeys?: string[];
  /** مفاتيح ينجح setItem عليها بلا تخزين فعلي (فشل صامت). */
  silentWriteKeys?: string[];
  /** عدد الكتابات المسموحة لكل مفتاح قبل أن يرمي (لمحاكاة فشل rollback). */
  failWriteAfter?: Record<string, number>;
};

type FakeEnvironment = {
  storageData: Map<string, string>;
  cssVariables: Map<string, string>;
  restore: () => void;
};

function installEnvironment(
  initial: Record<string, string> = {},
  options: FakeStorageOptions = {},
): FakeEnvironment {
  const previousWindow = (globalThis as { window?: unknown }).window;
  const previousDocument = (globalThis as { document?: unknown }).document;
  const storageData = new Map<string, string>(Object.entries(initial));
  const cssVariables = new Map<string, string>();
  const writeCounts = new Map<string, number>();

  const countWrite = (key: string) => {
    const next = (writeCounts.get(key) ?? 0) + 1;
    writeCounts.set(key, next);
    return next;
  };

  const shouldThrowWrite = (key: string, count: number): boolean => {
    if (options.throwOnWrite || options.throwOnWriteKeys?.includes(key)) return true;
    const allowed = options.failWriteAfter?.[key];
    return allowed !== undefined && count > allowed;
  };

  const fakeStorage = {
    getItem: (key: string) => {
      if (options.throwOnRead) throw new Error('storage read failed');
      return storageData.has(key) ? storageData.get(key)! : null;
    },
    setItem: (key: string, value: string) => {
      const count = countWrite(key);
      if (shouldThrowWrite(key, count)) throw new Error('storage write failed');
      if (options.silentWriteKeys?.includes(key)) return;
      storageData.set(key, String(value));
    },
    removeItem: (key: string) => {
      const count = countWrite(key);
      if (shouldThrowWrite(key, count)) throw new Error('storage remove failed');
      if (options.silentWriteKeys?.includes(key)) return;
      storageData.delete(key);
    },
    clear: () => {
      storageData.clear();
    },
    key: (index: number) => Array.from(storageData.keys())[index] ?? null,
    get length() {
      return storageData.size;
    },
  };

  (globalThis as { window?: unknown }).window = { localStorage: fakeStorage };
  (globalThis as { document?: unknown }).document = {
    documentElement: {
      style: {
        setProperty: (name: string, value: string) => {
          cssVariables.set(name, value);
        },
      },
    },
  };

  return {
    storageData,
    cssVariables,
    restore: () => {
      if (previousWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = previousWindow;
      if (previousDocument === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = previousDocument;
    },
  };
}

const REQUIRED_FONT_IDS = [
  'geeza-pro',
  'alexandria',
  'sf-arabic',
  'sf-rounded',
  'sf-display',
  'ibm-plex',
  'noto-sans',
  'vazirmatn',
  'readex-pro',
  'tajawal',
  'cairo',
  'noto-naskh',
  'mono-hybrid',
] as const;

const REQUIRED_FAMILIES: Record<(typeof REQUIRED_FONT_IDS)[number], string> = {
  'geeza-pro': "'Geeza Pro', 'Noto Naskh Arabic', serif",
  'alexandria': "'Alexandria', sans-serif",
  'sf-arabic': "'SF Arabic', -apple-system, BlinkMacSystemFont, 'IBM Plex Sans Arabic', sans-serif",
  'sf-rounded': "'SF Arabic Rounded', 'SF Pro Rounded', ui-rounded, 'Readex Pro', sans-serif",
  'sf-display': "'SF Pro Display', 'SF Arabic', -apple-system, 'Vazirmatn', sans-serif",
  'ibm-plex': "'IBM Plex Sans Arabic', sans-serif",
  'noto-sans': "'Noto Sans Arabic', sans-serif",
  'vazirmatn': "'Vazirmatn', sans-serif",
  'readex-pro': "'Readex Pro', sans-serif",
  'tajawal': "'Tajawal', sans-serif",
  'cairo': "'Cairo', sans-serif",
  'noto-naskh': "'Noto Naskh Arabic', serif",
  'mono-hybrid': "'JetBrains Mono', 'IBM Plex Sans Arabic', monospace",
};

test('تعريف الخطوط: Geeza Pro الافتراضي وأول عنصر، والثلاثة عشر خطاً بمعرّفاتها وسلاسلها الثابتة', () => {
  assert.equal(DEFAULT_FONT_PREFERENCE, 'geeza-pro');
  assert.equal(LEGACY_DEFAULT_FONT_PREFERENCE, 'alexandria');
  assert.equal(FONT_PREFERENCES[0].id, 'geeza-pro', 'Geeza Pro أول عنصر في القائمة');
  assert.equal(FONT_PREFERENCES.length, REQUIRED_FONT_IDS.length);
  assert.equal(DEFAULT_FONT_SIZE, 16);
  assert.equal(MIN_FONT_SIZE, 12);
  assert.equal(MAX_FONT_SIZE, 24);

  for (const id of REQUIRED_FONT_IDS) {
    assert.ok(FONT_PREFERENCES.some(font => font.id === id), `missing font ${id}`);
    assert.equal(isFontPreference(id), true, `${id} must be a valid font id`);
    assert.equal(normalizeFontPreference(id), id);
    assert.equal(fontPreferenceFamily(id), REQUIRED_FAMILIES[id]);
    assert.ok(FONT_PREFERENCES.find(font => font.id === id)?.previewClass, `${id} needs a preview class`);
  }

  // Alexandria باقٍ خياراً في القائمة (لم يُحذف) بملفاته وتعريفه.
  assert.ok(FONT_PREFERENCES.some(font => font.id === 'alexandria'));
  assert.equal(fontPreferenceFamily(DEFAULT_FONT_PREFERENCE), "'Geeza Pro', 'Noto Naskh Arabic', serif");
  assert.equal(fontPreferenceLabel(DEFAULT_FONT_PREFERENCE), 'آني');
  // Geeza Pro من خطوط نظام iOS، وعلى Android يظهر البديل Noto Naskh Arabic.
  assert.match(fontPreferenceFamily('geeza-pro'), /Noto Naskh Arabic/);
  // كل خط عربي في القائمة له بديل غير خطوط Apple يعمل على Android.
  for (const id of REQUIRED_FONT_IDS) {
    const family = REQUIRED_FAMILIES[id];
    assert.match(family, /sans-serif|serif|monospace/);
    if (id === 'geeza-pro') assert.match(family, /Noto Naskh Arabic/);
    if (id === 'sf-arabic') assert.match(family, /IBM Plex Sans Arabic/);
    if (id === 'sf-rounded') assert.match(family, /Readex Pro/);
    if (id === 'sf-display') assert.match(family, /Vazirmatn/);
  }
});

test('قائمة الخطوط تعرض «آني» فقط ولا أسماء عائلات تقنية في نص الخيارات', () => {
  const technicalNames = [
    'Alexandria',
    'Cairo',
    'Tajawal',
    'IBM Plex',
    'Vazirmatn',
    'Readex',
    'Noto',
    'SF Arabic',
    'SF Rounded',
    'SF Display',
    'JetBrains',
    'Geeza',
    'Aani',
  ];
  for (const option of FONT_PREFERENCES) {
    // التسمية الظاهرة للخيار «آني» وحدها، والعائلة خاصة به.
    assert.equal(option.label, 'آني', `${option.id}: التسمية الظاهرة «آني» وحدها`);
    assert.equal(fontPreferenceLabel(option.id), 'آني');
    assert.equal(fontPreferenceFamily(option.id), option.family, `${option.id}: عائلة الخيار`);
    for (const name of technicalNames) {
      assert.equal(option.label.includes(name), false, `${option.id}: لا اسم تقني ${name}`);
    }
  }
});

test('المعرّفات القديمة تُقبل وتُحوّل، والقيم غير الصالحة تعود إلى الافتراضي', () => {
  assert.equal(normalizeFontPreference('alexandria'), 'alexandria');
  assert.equal(normalizeFontPreference('ibm-plex-sans-arabic'), 'ibm-plex');
  assert.equal(normalizeFontPreference('noto-sans-arabic'), 'noto-sans');
  assert.equal(normalizeFontPreference('tajawal'), 'tajawal');
  assert.equal(normalizeFontPreference('cairo'), 'cairo');

  assert.equal(normalizeFontPreference('comic-sans'), 'geeza-pro');
  assert.equal(normalizeFontPreference(''), 'geeza-pro');
  assert.equal(normalizeFontPreference(null), 'geeza-pro');
  assert.equal(normalizeFontPreference(undefined), 'geeza-pro');
  assert.equal(normalizeFontPreference(12), 'geeza-pro');
  assert.equal(isFontPreference('ibm-plex-sans-arabic'), true);
  assert.equal(fontPreferenceLabel('ibm-plex-sans-arabic'), 'آني');
  assert.equal(fontPreferenceLabel('not-a-font'), 'آني');
});

test('تحقق حجم النص: القيم الصالحة والحد الأدنى والأقصى والقيم غير الصالحة', () => {
  assert.equal(isValidFontSize(12), true);
  assert.equal(isValidFontSize(16), true);
  assert.equal(isValidFontSize(24), true);
  assert.equal(isValidFontSize(11), false);
  assert.equal(isValidFontSize(25), false);
  assert.equal(isValidFontSize(16.5), false);
  assert.equal(isValidFontSize('16'), false);
  assert.equal(isValidFontSize(Number.NaN), false);
  assert.equal(isValidFontSize(null), false);

  assert.equal(normalizeFontSize(5), 12);
  assert.equal(normalizeFontSize(30), 24);
  assert.equal(normalizeFontSize(16.4), 16);
  assert.equal(normalizeFontSize('18'), 18);
  assert.equal(normalizeFontSize('not-a-size'), 16);
  assert.equal(normalizeFontSize(null), 16);
  assert.equal(normalizeFontSize(undefined), 16);
});

test('حفظ الخط والحجم معاً محلياً وتطبيق CSS variables واسترجاعهما', () => {
  const env = installEnvironment();
  try {
    const saved = saveFontSettings('cairo', 20);
    assert.deepEqual(saved, { fontId: 'cairo', fontSize: 20, persisted: true });

    assert.equal(env.storageData.get(FONT_STORAGE_KEY), 'cairo');
    assert.equal(env.storageData.get(FONT_SIZE_STORAGE_KEY), '20');
    assert.equal(env.storageData.get(LEGACY_FONT_STORAGE_KEY), 'cairo');

    assert.equal(env.cssVariables.get('--app-font-family'), "'Cairo', sans-serif");
    assert.equal(env.cssVariables.get('--app-font-size'), '20px');
    assert.equal(env.cssVariables.get('--app-font-scale'), '1.25');

    assert.deepEqual(readLocalFontSettings(), { fontId: 'cairo', fontSize: 20 });
    assert.equal(readLocalFontPreference(), 'cairo');
    assert.equal(readLocalFontSize(), 20);
    assert.equal(readStoredLocalFontPreference(), 'cairo');

    // الحجم يُقيَّد في النطاق عند الحفظ أيضاً.
    assert.deepEqual(saveFontSettings('tajawal', 99), { fontId: 'tajawal', fontSize: 24, persisted: true });
    assert.equal(env.storageData.get(FONT_SIZE_STORAGE_KEY), '24');
    assert.equal(env.cssVariables.get('--app-font-scale'), '1.5');

    // خطّ جديد غير مدعوم في قاعدة البيانات يُحفظ محلياً، والمفتاح القديم يبقى متوافقاً.
    assert.deepEqual(saveFontSettings('sf-arabic', 18), { fontId: 'sf-arabic', fontSize: 18, persisted: true });
    assert.equal(env.storageData.get(FONT_STORAGE_KEY), 'sf-arabic');
    assert.equal(env.storageData.get(LEGACY_FONT_STORAGE_KEY), 'alexandria');
    assert.equal(env.cssVariables.get('--app-font-family'), REQUIRED_FAMILIES['sf-arabic']);
    assert.equal(env.cssVariables.get('--app-font-scale'), String(18 / 16));
    assert.equal(readLocalFontPreference(), 'sf-arabic');
  } finally {
    env.restore();
  }
});

test('المختار محلياً (المفتاح الحديث) يسبق المفتاح القديم وقيمة الحساب القديمة', () => {
  const modern = installEnvironment({
    [FONT_STORAGE_KEY]: 'vazirmatn',
    [LEGACY_FONT_STORAGE_KEY]: 'tajawal',
  });
  try {
    assert.equal(readStoredLocalFontPreference(), 'vazirmatn');
    assert.equal(resolveFontPreference('cairo', null), 'vazirmatn');
    assert.equal(resolveFontPreference('cairo', readLocalFontPreference()), 'vazirmatn');
  } finally {
    modern.restore();
  }

  const legacyLocal = installEnvironment({ [LEGACY_FONT_STORAGE_KEY]: 'tajawal' });
  try {
    // مفتاح محلي قديم صالح يسبق قيمة الحساب أيضاً.
    assert.equal(readStoredLocalFontPreference(), 'tajawal');
    assert.equal(resolveFontPreference('cairo', readLocalFontPreference()), 'tajawal');
  } finally {
    legacyLocal.restore();
  }

  const accountOnly = installEnvironment();
  try {
    // بلا اختيار محلي: قيمة الحساب القديمة تُقبل وتُحوّل، والقيمة الجديدة المكافئة تُفهم.
    assert.equal(readStoredLocalFontPreference(), null);
    assert.equal(resolveFontPreference('cairo', readLocalFontPreference()), 'cairo');
    assert.equal(resolveFontPreference('ibm-plex-sans-arabic', null), 'ibm-plex');
    assert.equal(resolveFontPreference('noto-sans-arabic', null), 'noto-sans');
    assert.equal(resolveFontPreference('not-a-font', null), 'geeza-pro');
    assert.equal(resolveFontPreference(null, null), 'geeza-pro');
  } finally {
    accountOnly.restore();
  }
});

test('قيمة الحساب alexandria (الافتراضي القديم) تنتقل إلى Geeza Pro بلا اختيار محلي', () => {
  // بلا اختيار محلي: alexandria في الحساب بسبب الافتراضي القديم → geeza-pro،
  // ويُطبَّق Geeza Pro قبل أي بيانات حساب أيضاً.
  const noLocal = installEnvironment();
  try {
    assert.equal(readStoredLocalFontPreference(), null);
    assert.equal(resolveFontPreference('alexandria', null), 'geeza-pro');
    assert.equal(resolveFontPreference('alexandria', readLocalFontPreference()), 'geeza-pro');
    assert.equal(readLocalFontPreference(), 'geeza-pro', 'الخط الأول قبل أول رسم هو Geeza Pro');
    applyFontSettings(readLocalFontPreference(), readLocalFontSize());
    assert.equal(noLocal.cssVariables.get('--app-font-family'), "'Geeza Pro', 'Noto Naskh Arabic', serif");
  } finally {
    noLocal.restore();
  }

  // اختيار محلي صريح قديم alexandria يبقى، ويسبق قيمة الحساب (ولو كانت cairo).
  const explicitAlexandria = installEnvironment({ [FONT_STORAGE_KEY]: 'alexandria' });
  try {
    assert.equal(readStoredLocalFontPreference(), 'alexandria');
    assert.equal(resolveFontPreference('alexandria', null), 'alexandria');
    assert.equal(resolveFontPreference('cairo', null), 'alexandria', 'المحلي يسبق الحساب');
    assert.equal(resolveFontPreference(undefined, readLocalFontPreference()), 'alexandria');
  } finally {
    explicitAlexandria.restore();
  }

  // المفتاح القديم المحلي aani_font_preference = alexandria اختيار صريح أيضاً.
  const legacyLocalAlexandria = installEnvironment({ [LEGACY_FONT_STORAGE_KEY]: 'alexandria' });
  try {
    assert.equal(readStoredLocalFontPreference(), 'alexandria');
    assert.equal(resolveFontPreference('cairo', null), 'alexandria');
  } finally {
    legacyLocalAlexandria.restore();
  }

  // تفضيلات الحساب القديمة غير الافتراضية تبقى كما هي.
  const otherAccount = installEnvironment();
  try {
    const cases = [
      ['cairo', 'cairo'],
      ['tajawal', 'tajawal'],
      ['ibm-plex-sans-arabic', 'ibm-plex'],
      ['noto-sans-arabic', 'noto-sans'],
    ] as const;
    for (const [profileValue, expected] of cases) {
      assert.equal(resolveFontPreference(profileValue, null), expected, `${profileValue} بلا محلي`);
      assert.equal(resolveFontPreference(profileValue, readLocalFontPreference()), expected, `${profileValue} مع الافتراضي`);
    }
  } finally {
    otherAccount.restore();
  }
});

test('المعرّفات المرسلة إلى قاعدة البيانات: المدعومة تستمر، وAlexandria والخطوط الجديدة محلية فقط', () => {
  assert.equal(toDatabaseFontPreference('ibm-plex'), 'ibm-plex-sans-arabic');
  assert.equal(toDatabaseFontPreference('noto-sans'), 'noto-sans-arabic');
  assert.equal(toDatabaseFontPreference('tajawal'), 'tajawal');
  assert.equal(toDatabaseFontPreference('cairo'), 'cairo');

  // المعرّفات القديمة نفسها تُحوّل إلى القيمة المقبولة في القيد.
  assert.equal(toDatabaseFontPreference('ibm-plex-sans-arabic'), 'ibm-plex-sans-arabic');
  assert.equal(toDatabaseFontPreference('noto-sans-arabic'), 'noto-sans-arabic');

  // Alexandria اختيار محلي فقط: لا يُرسل إلى profiles.font_preference.
  assert.equal(toDatabaseFontPreference('alexandria'), null, 'Alexandria must not be sent to the database');

  // بقية الخطوط المحلية لا تُرسل إلى Supabase أيضاً.
  for (const id of ['sf-arabic', 'sf-rounded', 'sf-display', 'geeza-pro', 'vazirmatn', 'readex-pro', 'noto-naskh', 'mono-hybrid'] as const) {
    assert.equal(toDatabaseFontPreference(id), null, `${id} must not be sent to the database`);
  }
  assert.equal(toDatabaseFontPreference('not-a-font'), null);
});

test('Alexandria اختيار محلي فقط: يُحفظ في app_font_id ويبقى بعد إعادة التشغيل ولا يُرسل إلى الحساب', () => {
  const env = installEnvironment();
  let stored: Record<string, string> = {};
  try {
    const saved = saveFontSettings('alexandria', 18);
    assert.deepEqual(saved, { fontId: 'alexandria', fontSize: 18, persisted: true });
    assert.equal(env.storageData.get(FONT_STORAGE_KEY), 'alexandria', 'يُحفظ محلياً في app_font_id');
    assert.equal(env.storageData.get(FONT_SIZE_STORAGE_KEY), '18');
    assert.equal(env.storageData.get(LEGACY_FONT_STORAGE_KEY), 'alexandria');
    assert.equal(env.cssVariables.get('--app-font-family'), "'Alexandria', sans-serif");
    // لا معرّف لقاعدة البيانات: اختيار Alexandria لا ينتج عنه تحديث لـprofiles.font_preference.
    assert.equal(toDatabaseFontPreference(saved.fontId), null);
    stored = Object.fromEntries(env.storageData);
  } finally {
    env.restore();
  }

  // إعادة تشغيل التطبيق (إعادة التحميل بالتخزين المحلي نفسه): الاختيار يبقى ظاهراً ومطبقاً.
  const reloaded = installEnvironment(stored);
  try {
    assert.equal(readStoredLocalFontPreference(), 'alexandria');
    assert.deepEqual(readLocalFontSettings(), { fontId: 'alexandria', fontSize: 18 });
    // الاختيار المحلي الصريح يبقى Alexandria ويسبق قيمة الحساب (cairo).
    assert.equal(resolveFontPreference('cairo', null), 'alexandria');
    assert.equal(resolveFontPreference('geeza-pro', readLocalFontPreference()), 'alexandria');
    applyFontSettings(readLocalFontPreference(), readLocalFontSize());
    assert.equal(reloaded.cssVariables.get('--app-font-family'), "'Alexandria', sans-serif");
  } finally {
    reloaded.restore();
  }

  // الخطوط المدعومة في قاعدة البيانات تستمر بالمزامنة بمعرّفاتها المقبولة.
  const synced = installEnvironment();
  try {
    const supported = [
      ['cairo', 'cairo'],
      ['tajawal', 'tajawal'],
      ['ibm-plex', 'ibm-plex-sans-arabic'],
      ['noto-sans', 'noto-sans-arabic'],
    ] as const;
    for (const [fontId, databaseValue] of supported) {
      const result = saveFontSettings(fontId, 16);
      assert.deepEqual(result, { fontId, fontSize: 16, persisted: true });
      assert.equal(toDatabaseFontPreference(fontId), databaseValue, `${fontId} يُزامَن`);
      assert.equal(synced.storageData.get(FONT_STORAGE_KEY), fontId);
      assert.equal(synced.storageData.get(LEGACY_FONT_STORAGE_KEY), databaseValue);
    }
  } finally {
    synced.restore();
  }
});

test('استعادة الإعدادات الافتراضية تعيد Geeza Pro و16px وتطبّقهما وتُحفظ', () => {
  const env = installEnvironment();
  try {
    saveFontSettings('cairo', 22);
    assert.equal(env.storageData.get(FONT_STORAGE_KEY), 'cairo');

    const restored = resetFontSettings();
    assert.deepEqual(restored, { fontId: 'geeza-pro', fontSize: 16, persisted: true });
    assert.equal(env.storageData.get(FONT_STORAGE_KEY), 'geeza-pro');
    assert.equal(env.storageData.get(FONT_SIZE_STORAGE_KEY), '16');
    // المفتاح القديم يبقى بمعرّف يفهمه قيد قاعدة البيانات (alexandria).
    assert.equal(env.storageData.get(LEGACY_FONT_STORAGE_KEY), 'alexandria');
    assert.equal(env.cssVariables.get('--app-font-family'), "'Geeza Pro', 'Noto Naskh Arabic', serif");
    assert.equal(env.cssVariables.get('--app-font-size'), '16px');
    assert.equal(env.cssVariables.get('--app-font-scale'), '1');
    assert.deepEqual(readLocalFontSettings(), { fontId: 'geeza-pro', fontSize: 16 });
  } finally {
    env.restore();
  }
});

test('تطبيق CSS variables لكل الخطوط المطلوبة دون لمس font-size على html', () => {
  const env = installEnvironment();
  try {
    for (const id of REQUIRED_FONT_IDS) {
      const applied = applyFontSettings(id, 20);
      assert.deepEqual(applied, { fontId: id, fontSize: 20 });
      assert.equal(env.cssVariables.get('--app-font-family'), REQUIRED_FAMILIES[id]);
      assert.equal(env.cssVariables.get('--app-font-size'), '20px');
      assert.equal(env.cssVariables.get('--app-font-scale'), '1.25');
    }

    // التوقيع القديم يطبّق ولا يحفظ شيئاً في التخزين.
    const envEmpty = installEnvironment();
    try {
      assert.equal(applyFontPreference('tajawal'), 'tajawal');
      assert.equal(envEmpty.cssVariables.get('--app-font-family'), "'Tajawal', sans-serif");
      assert.equal(envEmpty.storageData.size, 0);
    } finally {
      envEmpty.restore();
    }
  } finally {
    env.restore();
  }
});

test('فشل localStorage لا يُفشل القراءة ولا الحفظ ولا التطبيق', () => {
  const readingFails = installEnvironment({}, { throwOnRead: true });
  try {
    assert.equal(readLocalFontPreference(), 'geeza-pro');
    assert.equal(readLocalFontSize(), 16);
    assert.equal(readStoredLocalFontPreference(), null);
    assert.deepEqual(readLocalFontSettings(), { fontId: 'geeza-pro', fontSize: 16 });
    assert.deepEqual(saveFontSettings('cairo', 18), { fontId: 'cairo', fontSize: 18, persisted: true });
    assert.equal(readingFails.cssVariables.get('--app-font-family'), "'Cairo', sans-serif");
    assert.equal(readingFails.cssVariables.get('--app-font-scale'), String(18 / 16));
  } finally {
    readingFails.restore();
  }

  const writingFails = installEnvironment({}, { throwOnWrite: true });
  try {
    const saved = saveFontSettings('noto-sans', 22);
    assert.deepEqual(saved, { fontId: 'noto-sans', fontSize: 22, persisted: false });
    assert.equal(writingFails.cssVariables.get('--app-font-family'), "'Noto Sans Arabic', sans-serif");
    assert.equal(writingFails.cssVariables.get('--app-font-size'), '22px');
    assert.equal(writingFails.cssVariables.get('--app-font-scale'), String(22 / 16));
    assert.equal(readLocalFontPreference(), 'geeza-pro');
    assert.equal(readLocalFontSize(), 16);
    // الاستعادة عند فشل التخزين تُطبَّق للجلسة أيضاً وتعلن persisted=false.
    assert.deepEqual(resetFontSettings(), { fontId: 'geeza-pro', fontSize: 16, persisted: false });
    assert.equal(writingFails.cssVariables.get('--app-font-family'), "'Geeza Pro', 'Noto Naskh Arabic', serif");
    assert.equal(writingFails.cssVariables.get('--app-font-scale'), '1');
  } finally {
    writingFails.restore();
  }

  // بلا window إطلاقاً (بيئة بلا متصفح): القيم الافتراضية والتطبيق لا يرميان.
  const previousWindow = (globalThis as { window?: unknown }).window;
  const previousDocument = (globalThis as { document?: unknown }).document;
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { document?: unknown }).document;
  try {
    assert.deepEqual(readLocalFontSettings(), {
      fontId: DEFAULT_FONT_PREFERENCE,
      fontSize: DEFAULT_FONT_SIZE,
    });
    assert.deepEqual(applyFontSettings('cairo', 20), { fontId: 'cairo', fontSize: 20 });
    assert.deepEqual(saveFontSettings('tajawal', 24), { fontId: 'tajawal', fontSize: 24, persisted: false });
  } finally {
    if (previousWindow !== undefined) (globalThis as { window?: unknown }).window = previousWindow;
    if (previousDocument !== undefined) (globalThis as { document?: unknown }).document = previousDocument;
  }
});

test('الحفظ الذرّي: فشل المفتاح الأول/الثاني/الصامت/rollback والفشل الكامل وإعادة التحميل', () => {
  const previous = {
    [FONT_STORAGE_KEY]: 'cairo',
    [FONT_SIZE_STORAGE_KEY]: '20',
    [LEGACY_FONT_STORAGE_KEY]: 'cairo',
  };

  // 1) فشل المفتاح الأول (استثناء): لا يُكتب الثاني، والقيم السابقة تبقى، والجلسة تطبّق الجديد.
  const firstFails = installEnvironment(previous, { throwOnWriteKeys: [FONT_STORAGE_KEY] });
  try {
    const saved = saveFontSettings('tajawal', 22);
    assert.deepEqual(saved, { fontId: 'tajawal', fontSize: 22, persisted: false });
    assert.equal(firstFails.storageData.get(FONT_STORAGE_KEY), 'cairo');
    assert.equal(firstFails.storageData.get(FONT_SIZE_STORAGE_KEY), '20');
    assert.equal(firstFails.storageData.get(LEGACY_FONT_STORAGE_KEY), 'cairo');
    assert.equal(firstFails.cssVariables.get('--app-font-family'), "'Tajawal', sans-serif");
    assert.equal(firstFails.cssVariables.get('--app-font-size'), '22px');
    assert.equal(firstFails.cssVariables.get('--app-font-scale'), String(22 / 16));
  } finally {
    firstFails.restore();
  }

  // 2) فشل المفتاح الثاني (استثناء): المفتاح الأول يُستعاد إلى السابق.
  const secondFails = installEnvironment(previous, { throwOnWriteKeys: [FONT_SIZE_STORAGE_KEY] });
  let failedStorage: Record<string, string> = {};
  try {
    const saved = saveFontSettings('tajawal', 22);
    assert.deepEqual(saved, { fontId: 'tajawal', fontSize: 22, persisted: false });
    assert.equal(secondFails.storageData.get(FONT_STORAGE_KEY), 'cairo', 'استُعيد المفتاح الأول');
    assert.equal(secondFails.storageData.get(FONT_SIZE_STORAGE_KEY), '20');
    assert.equal(secondFails.storageData.get(LEGACY_FONT_STORAGE_KEY), 'cairo');
    assert.equal(secondFails.cssVariables.get('--app-font-family'), "'Tajawal', sans-serif");
    failedStorage = Object.fromEntries(secondFails.storageData);
  } finally {
    secondFails.restore();
  }
  // إعادة التحميل بعد الفشل الجزئي: القيم السابقة هي المقروءة (لا حفظ جزئي لخط جديد).
  const reloaded = installEnvironment(failedStorage);
  try {
    assert.deepEqual(readLocalFontSettings(), { fontId: 'cairo', fontSize: 20 });
    assert.equal(readStoredLocalFontPreference(), 'cairo');
    assert.equal(readLocalFontSize(), 20);
  } finally {
    reloaded.restore();
  }

  // 3) فشل صامت للمفتاح الثاني (setItem ينجح بلا تخزين): التحقق يكتشفه ويستعيد السابق.
  const silentSecond = installEnvironment(previous, { silentWriteKeys: [FONT_SIZE_STORAGE_KEY] });
  try {
    const saved = saveFontSettings('tajawal', 22);
    assert.deepEqual(saved, { fontId: 'tajawal', fontSize: 22, persisted: false });
    assert.equal(silentSecond.storageData.get(FONT_STORAGE_KEY), 'cairo');
    assert.equal(silentSecond.storageData.get(FONT_SIZE_STORAGE_KEY), '20');
    assert.equal(silentSecond.storageData.get(LEGACY_FONT_STORAGE_KEY), 'cairo');
    assert.equal(silentSecond.cssVariables.get('--app-font-scale'), String(22 / 16));
  } finally {
    silentSecond.restore();
  }

  // 4) rollback نفسه يفشل: persisted=false و rollbackFailed=true بصدق، ولا نجاح كاذب.
  const rollbackFails = installEnvironment(previous, {
    throwOnWriteKeys: [FONT_SIZE_STORAGE_KEY],
    failWriteAfter: { [FONT_STORAGE_KEY]: 1 },
  });
  let partialStorage: Record<string, string> = {};
  try {
    const saved = saveFontSettings('tajawal', 22);
    assert.deepEqual(saved, {
      fontId: 'tajawal',
      fontSize: 22,
      persisted: false,
      rollbackFailed: true,
    });
    // التخزين قد يبقى جزئياً: المفتاح الأول جديد والثاني سابق — إعلان صريح لا نجاح مزعوم.
    assert.equal(rollbackFails.storageData.get(FONT_STORAGE_KEY), 'tajawal');
    assert.equal(rollbackFails.storageData.get(FONT_SIZE_STORAGE_KEY), '20');
    assert.equal(rollbackFails.cssVariables.get('--app-font-family'), "'Tajawal', sans-serif");
    partialStorage = Object.fromEntries(rollbackFails.storageData);
  } finally {
    rollbackFails.restore();
  }
  const afterRollbackFailure = installEnvironment(partialStorage);
  try {
    // بعد إعادة التحميل: يظهر الاتساق الجزئي كما هو (tajawal مع 20) بلا ادعاء نجاح الحفظ.
    assert.deepEqual(readLocalFontSettings(), { fontId: 'tajawal', fontSize: 20 });
  } finally {
    afterRollbackFailure.restore();
  }

  // 5) نجاح كامل: المفتاحان والقديم يُكتبون وتتحقق قراءتهم، وإعادة التحميل تحفظ الجديد.
  const success = installEnvironment();
  try {
    const saved = saveFontSettings('cairo', 22);
    assert.deepEqual(saved, { fontId: 'cairo', fontSize: 22, persisted: true });
    assert.equal(success.storageData.get(FONT_STORAGE_KEY), 'cairo');
    assert.equal(success.storageData.get(FONT_SIZE_STORAGE_KEY), '22');
    assert.equal(success.storageData.get(LEGACY_FONT_STORAGE_KEY), 'cairo');
    const stored = Object.fromEntries(success.storageData);
    const reloadedSuccess = installEnvironment(stored);
    try {
      assert.deepEqual(readLocalFontSettings(), { fontId: 'cairo', fontSize: 22 });
    } finally {
      reloadedSuccess.restore();
    }
  } finally {
    success.restore();
  }

  // 6) استعادة الافتراضي (reset) تفشل جزئياً: الجلسة Geeza Pro/16 والسابق يبقى في التخزين.
  const resetFails = installEnvironment(previous, { throwOnWriteKeys: [FONT_STORAGE_KEY] });
  try {
    const restored = resetFontSettings();
    assert.deepEqual(restored, { fontId: 'geeza-pro', fontSize: 16, persisted: false });
    assert.equal(resetFails.storageData.get(FONT_STORAGE_KEY), 'cairo');
    assert.equal(resetFails.storageData.get(FONT_SIZE_STORAGE_KEY), '20');
    assert.equal(resetFails.cssVariables.get('--app-font-family'), "'Geeza Pro', 'Noto Naskh Arabic', serif");
    assert.equal(resetFails.cssVariables.get('--app-font-size'), '16px');
    assert.equal(resetFails.cssVariables.get('--app-font-scale'), '1');
  } finally {
    resetFails.restore();
  }
});

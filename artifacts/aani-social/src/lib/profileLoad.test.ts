import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { applyLoadedVerification, isProfileLoadResultCurrent, mergeLoadedProfile, shouldPreserveLoadedProfile, shouldReloadProfileOnOnline } from './profileLoad';
import type { ConditionalProfileFieldsResult } from './profileFields';

// اختبار رجعي: الشارة المقروءة من `fetchProfileVerification` تُضاف إلى صف الملف
// (`profileRow`)، ويجب أن تصل إلى حالة الملف بعد الدمج مع الحقول الشرطية
// والتفضيلات. الخطأ السابق: تمرير `data` الأصلية إلى applyProfile يُسقط الشارة.

test('is_verified المقروء يبقى في حالة الملف بعد الدمج مع الحقول الشرطية والتفضيلات', () => {
  const row = { id: 'u1', username: 'a', is_verified: true };
  const merged = mergeLoadedProfile(row, { city: 'بغداد' }, { font_preference: 'cairo' });

  assert.ok(merged);
  assert.equal(merged!.is_verified, true, 'الشارة المقروءة لا تُسقطها الحقول الشرطية');
  assert.equal((merged as Record<string, unknown>).city, 'بغداد');
  assert.equal((merged as Record<string, unknown>).font_preference, 'cairo');
});

test('تمرير data الأصلية بدل profileRow يُسقط الشارة (الخطأ المُصلَح)', () => {
  const data = { id: 'u1', username: 'a' };
  const profileRow = { ...data, is_verified: true };

  assert.equal(
    mergeLoadedProfile(profileRow)!.is_verified,
    true,
    'الصف بعد إضافة الشارة يحمل is_verified',
  );
  assert.equal(
    mergeLoadedProfile(data)!.is_verified,
    undefined,
    'الصف الأصلي بلا is_verified — تمريره يُسقط الشارة',
  );
});

test('لا صف: null، ولا تُخترع شارة بلا قيمة مقروءة', () => {
  assert.equal(mergeLoadedProfile(null, { city: 'x' }), null);
  assert.equal(mergeLoadedProfile(undefined, null, null), null);

  const merged = mergeLoadedProfile({ id: 'u1' }, null, null);
  assert.ok(merged);
  assert.equal(merged!.is_verified, undefined, 'غياب القيمة لا يصير true ولا false');
});

test('الخطاف يطبّق profileRow (بعد إضافة الشارة) ويحفظ حالة القراءة كما هي', () => {
  const source = readFileSync(new URL('../hooks/useAppSession.ts', import.meta.url), 'utf8');

  // الشارة تُضاف إلى الصف الخاص بالطلب، ثم يُطبَّق هذا الصف لا `data`.
  assert.match(source, /profileRow\.is_verified = verifiedFlag/);
  assert.match(source, /applyProfile\(mergeLoadedProfile\(profileRow, conditionalFields, preferences\)\)/);
  assert.doesNotMatch(source, /applyProfile\(data/);
  assert.match(source, /const nextProfileState: ProfileLoadState = profileRow \? 'ready' : 'missing'/);

  // معالجة خطأ قراءة التوثيق كما هي: تحذير بلا شارة، بلا تحويل الخطأ إلى نجاح.
  assert.match(source, /verifiedFlag === null/);
  assert.match(source, /console\.warn\('\[session\] تعذّر التحقق من حالة توثيق الحساب/);
});


// صفحة الملف: الشارة تظهر بعد التحميل الأول، ولا تسقط عند اكتمال تحميل بيانات
// الصفحة ولا عند تحديثها، ولا يحوّل خطأ قراءة التوثيق إلى false، والحسابات
// غير الموثقة تبقى بلا شارة.

test('الشارة تظهر بعد التحميل الأول وتبقى بعد تحميل بيانات الصفحة وتحديثها', () => {
  // الصف المقروء لا يحمل is_verified (PUBLIC_PROFILE_COLUMNS تستثنيه).
  const row = { id: 'u1', username: 'a' };

  const firstLoad = applyLoadedVerification(
    mergeLoadedProfile(row, { city: 'بغداد' }, null),
    true,
    null,
  );
  assert.equal(firstLoad!.is_verified, true, 'الشارة تظهر بعد التحميل الأول');

  // اكتمال تحميل بيانات الصفحة (تفضيلات + حقول مشروطة) لا يُسقطها.
  const pageLoaded = applyLoadedVerification(
    mergeLoadedProfile(row, { city: 'بغداد' }, { font_preference: 'cairo' }),
    true,
    firstLoad!.is_verified,
  );
  assert.equal(pageLoaded!.is_verified, true, 'الشارة تبقى بعد اكتمال تحميل الصفحة');
  assert.equal((pageLoaded as Record<string, unknown>).font_preference, 'cairo');

  // تحديث بيانات الملف (قراءة أخرى للصف نفسه) لا يُسقطها.
  const refreshed = applyLoadedVerification(
    mergeLoadedProfile(row, { city: 'البصرة' }, null),
    true,
    pageLoaded!.is_verified,
  );
  assert.equal(refreshed!.is_verified, true, 'الشارة تبقى بعد تحديث بيانات الملف');
  assert.equal((refreshed as Record<string, unknown>).city, 'البصرة');
});

test('خطأ قراءة التوثيق (null) لا يُسقط الشارة ولا يخترع قيمة', () => {
  const row = { id: 'u1', username: 'a' };

  const failedRead = applyLoadedVerification(mergeLoadedProfile(row, null, null), null, true);
  assert.equal(failedRead!.is_verified, true, 'خطأ القراءة يحتفظ بآخر قيمة معروفة');

  const unknown = applyLoadedVerification(mergeLoadedProfile(row, null, null), null, null);
  assert.equal(unknown!.is_verified, undefined, 'بلا قيمة معروفة لا تتحول إلى false');
});

test('الحسابات غير الموثقة تبقى بلا شارة', () => {
  const row = { id: 'u2', username: 'b' };

  assert.equal(applyLoadedVerification(mergeLoadedProfile(row), false, null)!.is_verified, false);
  assert.equal(
    applyLoadedVerification(mergeLoadedProfile(row), null, false)!.is_verified,
    false,
    'خطأ القراءة لا يغيّر false المعروفة إلى true',
  );
  assert.equal(applyLoadedVerification(null, true), null);
});

test('صفحة الملف تقرأ التوثيق منفصلاً وتطبّقه على الملف المدموج', () => {
  const source = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');

  // القراءة منفصلة بالتوازي مع الحقول الشرطية، ولصاحب الحساب ولغيره.
  assert.match(source, /fetchProfileVerification\(activeUserId\)/);
  // المسار القديم (`setPerson({...prof})` بلا حالة توثيق) أُزيل.
  assert.doesNotMatch(source, /setPerson\(\{\s*\.\.\.\(prof as Profile\)/);
  assert.match(source, /mergeLoadedProfile\(prof, conditionalFields, preferences\)/);
  assert.doesNotMatch(source, /own \?[^\n]*fetchProfileVerification/);

  // التطبيق يبدأ من الصف المدموج ثم يمرّر آخر قيمة معروفة عند فشل القراءة.
  assert.match(source, /if \(verifiedFlag !== null\) lastVerifiedRef\.current = verifiedFlag/);
  assert.match(source, /setPerson\(applyLoadedVerification\(/);
  assert.match(source, /lastVerifiedRef\.current/);
  assert.doesNotMatch(source, /is_verified: false\b/);

  // أعمدة القراءة العامة لم تتغيّر: is_verified يبقى خارج PUBLIC_PROFILE_COLUMNS.
  const fields = readFileSync(new URL('./profileFields.ts', import.meta.url), 'utf8');
  const publicColumns = /export const PUBLIC_PROFILE_COLUMNS = \[([\s\S]*?)\]\.join/.exec(fields)?.[1] ?? '';
  assert.ok(publicColumns.length > 0, 'قائمة الأعمدة العامة موجودة');
  assert.doesNotMatch(publicColumns, /is_verified/);
});


// السبب الجذري لعودة مفتاح الظهور إلى «مطفأ» عند العودة إلى التطبيق:
// `onAuthStateChange` كان يُفرّغ الملف عند كل حدث، ومنها TOKEN_REFRESHED،
// وبما أن تأثير إعادة التحميل يعتمد على حقول المستخدم وحدها لم يكن الملف
// يُعاد جلبه، فيبقى null ويظهر المفتاح مطفأً ومعطّلاً بلا طلب المستخدم.
// الملف المحمّل لنفس المستخدم يبقى عند التجديد؛ ولا يُفرَّغ إلا بخروج أو
// تبديل حساب، والملف المفقود يُعاد جلبه من المصدر.

test('ملف محمّل لنفس المستخدم يبقى عند تجديد الرمز أو العودة إلى التطبيق', () => {
  assert.equal(
    shouldPreserveLoadedProfile({
      event: 'TOKEN_REFRESHED',
      previousUserId: 'u1',
      nextUserId: 'u1',
      profileLoaded: true,
    }),
    true,
    'تجديد الرمز لا يُفرّغ الملف',
  );
  assert.equal(
    shouldPreserveLoadedProfile({
      event: 'SIGNED_IN',
      previousUserId: 'u1',
      nextUserId: 'u1',
      profileLoaded: true,
    }),
    true,
    'دخول جديد لنفس الحساب لا يُفرّغ الملف',
  );
  assert.equal(
    shouldPreserveLoadedProfile({
      event: 'USER_UPDATED',
      previousUserId: 'u1',
      nextUserId: 'u1',
      profileLoaded: true,
    }),
    true,
  );

  // لا ملف محمّل: لا شيء يُحفظ، ويُعاد الجلب من المصدر.
  assert.equal(
    shouldPreserveLoadedProfile({
      event: 'TOKEN_REFRESHED',
      previousUserId: 'u1',
      nextUserId: 'u1',
      profileLoaded: false,
    }),
    false,
  );
  // خروج أو تبديل حساب: يُفرَّغ.
  assert.equal(
    shouldPreserveLoadedProfile({
      event: 'SIGNED_OUT',
      previousUserId: 'u1',
      nextUserId: null,
      profileLoaded: true,
    }),
    false,
  );
  assert.equal(
    shouldPreserveLoadedProfile({
      event: 'SIGNED_IN',
      previousUserId: 'u1',
      nextUserId: 'u2',
      profileLoaded: true,
    }),
    false,
  );
});

test('الخطاف لا يُفرّغ الملف عند كل حدث، ويعيد جلبه إن كان مفقوداً', () => {
  const source = readFileSync(new URL('../hooks/useAppSession.ts', import.meta.url), 'utf8');

  assert.match(source, /shouldPreserveLoadedProfile\(\{/);
  assert.match(source, /profileLoaded: profileRef\.current !== null/);
  assert.match(source, /const preserveProfile = shouldPreserveLoadedProfile/);
  assert.match(source, /if \(!preserveProfile\) \{\s*setProfile\(null\);/);
  assert.match(source, /setProfileReloadToken\(token => token \+ 1\)/);
  assert.match(source, /profileReloadToken/);
});

test('فشل قراءة الحقول المشروطة لا يكتب null فوق قيم معروفة', () => {
  const row = { id: 'u1', username: 'a' };
  const failed: ConditionalProfileFieldsResult = { ok: false, error: 'rpc failed' };
  const merged = mergeLoadedProfile(row, failed, null);
  assert.ok(merged);
  assert.equal((merged as Record<string, unknown>).website, undefined, 'فشل القراءة لا يضع website=null');
  assert.equal((merged as Record<string, unknown>).phone_number, undefined, 'فشل القراءة لا يضع phone_number=null');

  // نجاح القراءة بقيم فارغة هو المسار الوحيد الذي يضبط null صريحة.
  const empty: ConditionalProfileFieldsResult = {
    ok: true,
    fields: {
      city: null,
      location: null,
      birth_date: null,
      job: null,
      website: null,
      phone_number: null,
      founder_number: null,
    },
  };
  const cleared = mergeLoadedProfile({ id: 'u1', username: 'a', website: 'https://old.example', phone_number: '123' }, empty, null);
  assert.ok(cleared);
  assert.equal((cleared as Record<string, unknown>).website, null, 'النجاح بقيمة فارغة يسمح بالمسح الصريح');
  assert.equal((cleared as Record<string, unknown>).phone_number, null);
});

test('صفحة الملف تحفظ القيم السابقة عند فشل القراءة وتمنع الحفظ غير الموثوق', () => {
  const source = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');
  assert.match(source, /conditionalFieldsStatus === 'ready'/);
  assert.match(source, /if \(conditionalFieldsStatus === 'ready'\) \{\s*patch\.website/);
  assert.match(source, /disabled=\{conditionalFieldsStatus !== 'ready'\}/);
  assert.match(source, /data-testid="conditional-fields-load-state"/);
  assert.match(source, /retryConditionalProfileFields/);
});

// prevent unnecessary profile reloads on online events: a ready profile with no
// offline preview and no previous failure must not trigger loadProfileData.

test('عودة الاتصال لا تعيد تحميل ملف جاهز دون انقطاع أو فشل', () => {
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'ready', profileLoaded: true, offlinePreview: false }),
    false,
    'ملف جاهز دون انقطاع: لا إعادة تحميل',
  );
  // ملف في معاينة Offline: إعادة محاولة واحدة عند عودة الاتصال.
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'ready', profileLoaded: true, offlinePreview: true }),
    true,
    'معاينة Offline تستحق إعادة المحاولة',
  );
  // فشل سابق: يُسمح بإعادة المحاولة حتى لو بلا ملف.
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'failed', profileLoaded: false, offlinePreview: false }),
    true,
    'فشل سابق يسمح بإعادة المحاولة',
  );
  // غياب الملف المطلوب (مثلاً بعد تبديل حساب): يعاد الجلب لحساب المستخدم الحالي فقط.
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'missing', profileLoaded: false, offlinePreview: false }),
    true,
    'غياب الملف المطلوب يعيد المحاولة',
  );
});

test('حالة loading تمنع online دائماً حتى لو كان الملف غائباً أو في معاينة', () => {
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'loading', profileLoaded: false, offlinePreview: false }),
    false,
    'طلب الملف الأول ما زال جارياً: لا يبدأ online طلباً ثانياً',
  );
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'loading', profileLoaded: true, offlinePreview: true }),
    false,
    'حالة loading تمنع إعادة المحاولة في كل الحالات',
  );
  // بعد تحول الحالة إلى failed يعود السماح بإعادة المحاولة.
  assert.equal(
    shouldReloadProfileOnOnline({ profileState: 'failed', profileLoaded: false, offlinePreview: false }),
    true,
    'failed بعد loading تسمح بإعادة المحاولة',
  );
});

test('تبديل الحساب ومكافحة النتائج المتأخرة: طلب الحساب السابق لا يستبدل الجديد', () => {
  // طلب الحساب u1 بدأ بالرقم 1 ثم بدأ طلب الحساب u2 بالرقم 2.
  assert.equal(
    isProfileLoadResultCurrent({ requestId: 1, currentRequestId: 2, requestUserId: 'u1', currentUserId: 'u2' }),
    false,
    'نتيجة الحساب السابق لا تُطبَّق بعد تبديل الحساب',
  );
  // حتى لو بقي رقم الطلب نفسه، اختلاف هوية الحساب يكفي للإبطال.
  assert.equal(
    isProfileLoadResultCurrent({ requestId: 2, currentRequestId: 2, requestUserId: 'u1', currentUserId: 'u2' }),
    false,
    'هوية الحساب مختلفة: النتيجة غير صالحة',
  );
  assert.equal(
    isProfileLoadResultCurrent({ requestId: 2, currentRequestId: 2, requestUserId: 'u1', currentUserId: 'u1' }),
    true,
    'نفس الطلب ونفس الحساب: النتيجة صالحة',
  );
  // إعادة المحاولة بعد الفشل تأخذ رقماً جديداً فتبقى ممكنة، والطلب القديم يفشل الفحص.
  assert.equal(
    isProfileLoadResultCurrent({ requestId: 1, currentRequestId: 3, requestUserId: 'u1', currentUserId: 'u1' }),
    false,
    'طلب قديم بعد إعادة المحاولة لا يُطبَّق',
  );
  assert.equal(
    isProfileLoadResultCurrent({ requestId: 3, currentRequestId: 3, requestUserId: 'u1', currentUserId: 'u1' }),
    true,
    'طلب إعادة المحاولة الجديد صالح',
  );
  // غياب الحساب الحالي (خروج) يُبطل أي طلب جارٍ.
  assert.equal(
    isProfileLoadResultCurrent({ requestId: 3, currentRequestId: 3, requestUserId: 'u1', currentUserId: null }),
    false,
  );
});

test('الخطاف يستعمل مراجع الحالة الحالية في مستمع online بدل إغلاق قديم', () => {
  const source = readFileSync(new URL('../hooks/useAppSession.ts', import.meta.url), 'utf8');
  assert.match(source, /const offlinePreviewRef = useRef\(false\);/);
  assert.match(source, /offlinePreviewRef\.current = offlinePreview;/);
  assert.match(source, /const shouldReload = shouldReloadProfileOnOnline\(\{/);
  assert.match(source, /profileState: profileStateRef\.current/);
  assert.match(source, /profileLoaded: profileRef\.current\?\.id === user\.id/);
  assert.match(source, /offlinePreview: offlinePreviewRef\.current/);
  assert.match(source, /if \(shouldReload\) void loadProfileData\(\);/);
  // تبديل الحساب: معرّف الملف السابق لا يُعدّ ملفاً جاهزاً للحساب الجديد.
  assert.match(source, /profileRef\.current\?\.id === user\.id/);
});

test('الخطاف يحدث مرجع الحالة متزامناً قبل أي await ويحمي هوية نتيجة الطلب', () => {
  const source = readFileSync(new URL('../hooks/useAppSession.ts', import.meta.url), 'utf8');
  // دالة موحدة تحدث المرجع والحالة معاً، ولا يوجد تحديث للحالة يتجاوز المرجع.
  assert.match(source, /const setProfileStateSynced = useCallback\(\(next: ProfileLoadState\) => \{\s*profileStateRef\.current = next;\s*setProfileState\(next\);\s*\}, \[\]\);/);
  assert.doesNotMatch(source, /profileStateRef\.current = profileState;/, 'المرجع لم يعد يُحدَّث عبر التصيير وحده');
  const directStateSetCalls = source.match(/[^A-Za-z]setProfileState\(/g) ?? [];
  assert.equal(directStateSetCalls.length, 1, 'كل تحديثات الحالة تمر عبر الدالة المتزامنة وحدها');
  // بداية loadProfileData: loading يُكتب في المرجع قبل أول await.
  const loadStartIndex = source.indexOf('const loadProfileData = useCallback');
  const loadStart = source.slice(loadStartIndex, source.indexOf('try {', loadStartIndex));
  assert.match(loadStart, /setProfileStateSynced\('loading'\);/);
  assert.doesNotMatch(loadStart, /\bawait\b/, 'تحديث loading يسبق أي await');
  // عند وجود ملف صالح للحساب نفسه: المرجع وحده يصبح loading، وحالة React
  // المرئية تبقى ready فلا تختفي OfflinePreviewScreen أثناء إعادة التحقق.
  assert.match(
    loadStart,
    /if \(sameIdentityProfile\) \{\s*profileStateRef\.current = 'loading';\s*\} else \{\s*setProfileStateSynced\('loading'\);\s*\}/,
    'ملف صالح للحساب نفسه يجب أن يبقي حالة العرض ready',
  );
  // isCurrent يتحقق من رقم الطلب ومن هوية الحساب الحالية.
  assert.match(source, /isProfileLoadResultCurrent\(\{/);
  assert.match(source, /requestUserId,/);
  assert.match(source, /currentUserId: sessionUserRef\.current\?\.id/);
  // حدث مصادقة يغيّر الحساب يبطل الطلب السابق فوراً.
  assert.match(source, /if \(nextUserId !== previousUserId\) \{\s*profileRequestRef\.current \+= 1;/);
  // الخروج/غياب الجلسة يعيد الحالة والمرجع إلى idle.
  assert.match(source, /profileRequestRef\.current \+= 1;[\s\S]{0,160}setProfileStateSynced\('idle'\);/);
});

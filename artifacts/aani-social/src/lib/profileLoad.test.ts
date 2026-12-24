import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  applyLoadedVerification,
  lastKnownVerification,
  mergeLoadedProfile,
  rememberVerification,
  shouldPreserveLoadedProfile,
} from './profileLoad';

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
  assert.match(source, /rememberVerification\(\s*lastVerifiedRef\.current,\s*activeUserId,\s*verifiedFlag,/);
  assert.match(source, /setPerson\(applyLoadedVerification\(/);
  assert.match(source, /lastVerifiedRef\.current/);
  assert.doesNotMatch(source, /is_verified: false\b/);

  // أعمدة القراءة العامة لم تتغيّر: is_verified يبقى خارج PUBLIC_PROFILE_COLUMNS.
  const fields = readFileSync(new URL('./profileFields.ts', import.meta.url), 'utf8');
  const publicColumns = /export const PUBLIC_PROFILE_COLUMNS = \[([\s\S]*?)\]\.join/.exec(fields)?.[1] ?? '';
  assert.ok(publicColumns.length > 0, 'قائمة الأعمدة العامة موجودة');
  assert.doesNotMatch(publicColumns, /is_verified/);
});


// السبب: آخر حالة توثيق معروفة كانت محفوظة بلا صاحب. فتح ملف مستخدم آخر بعد
// ملف موثّق، ثم فشل قراءة توثيق الحساب الجديد، كان يمرّر قيمة الحساب السابق
// فتُعرض شارة على حساب غير موثّق. القيمة الآن مربوطة بمعرّف صاحبها.

test('آخر حالة توثيق معروفة لا تُنقل إلى صاحب ملف آخر', () => {
  const verifiedOwner = rememberVerification(null, 'u1', true);
  assert.equal(lastKnownVerification(verifiedOwner, 'u1'), true, 'لصاحبه تبقى القيمة');
  assert.equal(lastKnownVerification(verifiedOwner, 'u2'), null, 'لصاحب آخر لا قيمة');

  // فشل قراءة توثيق صاحب آخر لا يورّث قيمة صاحب سابق.
  const otherFailure = rememberVerification(verifiedOwner, 'u2', null);
  assert.equal(lastKnownVerification(otherFailure, 'u2'), null, 'لا شارة مخترعة لصاحب آخر');
  assert.equal(lastKnownVerification(otherFailure, 'u1'), null, 'قيمة u1 لا تعود بعد نسبتها إلى u2');

  // فشل قراءة لصاحب الملف نفسه يُبقي قيمته وحدها.
  const sameOwnerFailure = rememberVerification(verifiedOwner, 'u1', null);
  assert.equal(lastKnownVerification(sameOwnerFailure, 'u1'), true, 'خطأ القراءة لا يُسقط شارة صاحبها');

  // بلا صاحب (تسجيل خروج) لا قيمة تُحفظ ولا تُنقل.
  const signedOut = rememberVerification(verifiedOwner, null, null);
  assert.equal(lastKnownVerification(signedOut, 'u1'), null);
  assert.equal(lastKnownVerification(null, 'u1'), null);
});

test('صفحة الملف تمرّر آخر حالة توثيق مقيدة بصاحب الملف', () => {
  const source = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');

  // القيمة المعروفة تُقرأ مقيدة بمعرّف صاحب الملف، وتُسجّل لصاحبه وحده.
  assert.match(source, /lastKnownVerification\(lastVerifiedRef\.current, activeUserId\)/);
  assert.match(source, /rememberVerification\(\s*lastVerifiedRef\.current,\s*activeUserId,/);
  // تتبّع الحالة لا يسجّل قيمة صاحب سابق أثناء تبديل الملف.
  assert.match(source, /if \(!person \|\| !activeUserId \|\| person\.id !== activeUserId\) return;/);
  // الشارة في رأس صاحب الملف ما زالت تُرسم من حالة التوثيق وحدها.
  assert.match(source, /\{\(person as \{ is_verified\?: boolean \}\)\.is_verified === true \? \(\s*<span className="user-identity-badge">\s*<VerifiedBadge \/>/);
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

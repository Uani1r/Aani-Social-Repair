import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { mergeLoadedProfile } from './profileLoad';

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

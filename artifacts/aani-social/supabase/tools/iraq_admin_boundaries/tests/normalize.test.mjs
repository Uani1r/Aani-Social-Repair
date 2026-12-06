import assert from 'node:assert/strict';
import test from 'node:test';

import { databaseKeys, featureKeys, isHalabja, normalizeArabic, normalizeEnglish } from '../normalize.mjs';

test('العربية: توحيد الألف والهمزات والياء والتاء المربوطة في آخر الكلمة', () => {
  assert.equal(normalizeArabic('الأنبار'), normalizeArabic('الانبار'));
  assert.equal(normalizeArabic('أربيل'), normalizeArabic('اربيل'));
  assert.equal(normalizeArabic('إربيل'), normalizeArabic('أربيل'));
  assert.equal(normalizeArabic('آربيل'), normalizeArabic('أربيل'));
  assert.equal(normalizeArabic('ديالى'), normalizeArabic('ديالي'));
  assert.equal(normalizeArabic('حلبجة'), 'حلبجه');
  assert.equal(normalizeArabic('الكرادة الشرقية'), 'الكراده الشرقيه');
  // «كربلاء» لا تنتهي بتاء مربوطة فلا تتغير.
  assert.equal(normalizeArabic('كربلاء'), 'كربلاء');
});

test('العربية: إزالة التشكيل والتطويل والمسافات الزائدة', () => {
  assert.equal(normalizeArabic('الـكَرخ'), 'الكرخ');
  assert.equal(normalizeArabic('  الكرخ   الشمالي  '), 'الكرخ الشمالي');
  assert.equal(normalizeArabic('ذي  قار'), 'ذي قار');
});

test('الإنجليزية: الحالة والواصلات والمسافات وحذف Al- في البداية', () => {
  assert.equal(normalizeEnglish('Al-Anbar'), 'anbar');
  assert.equal(normalizeEnglish('  AL-BASRAH '), 'basrah');
  assert.equal(normalizeEnglish('Salah Al-Din'), 'salah al din');
  assert.equal(normalizeEnglish('Thi_Qar'), 'thi qar');
  assert.equal(normalizeEnglish('Ninewa'), 'ninewa');
});

test('حلبجة: مطابقة عربية وإنجليزية', () => {
  assert.equal(isHalabja('حلبجة'), true);
  assert.equal(isHalabja('حلبجه'), true);
  assert.equal(isHalabja('Halabja'), true);
  assert.equal(isHalabja('السليمانية'), false);
  assert.equal(isHalabja('حلبجة تازة'), false);
});

test('مفاتيح الصف والمعلم تُبنى من الحقول الفعلية في المصدر', () => {
  const row = databaseKeys({ name_ar: 'الأنبار', name_en: 'Anbar' });
  assert.equal(row.arabic, 'الانبار');
  assert.equal(row.english, 'anbar');

  const governorate = featureKeys({ adm1_name1: 'الانبار', adm1_name: 'Al-Anbar' }, 'governorate');
  assert.equal(governorate.arabic, row.arabic);
  assert.equal(governorate.english, row.english);

  const district = featureKeys(
    { adm2_name1: 'الكرخ', adm2_name: 'Al-Karkh', adm1_name1: 'بغداد', adm1_name: 'Baghdad' },
    'district',
  );
  assert.equal(district.arabic, 'الكرخ');
  assert.equal(district.english, 'karkh');
});

/**
 * دعم اختبارات أدوات استيراد الحدود: يقرأ ملفات fixtures ويبني لقطة قاعدة
 * بيانات مصغّرة تطابق بذور harness (نفس الأسماء والمعرفات والعلاقات).
 */

import { readFileSync } from 'node:fs';

import { assertWgs84, readGeometry } from '../geometry.mjs';

const here = new URL('./', import.meta.url);

export const ADM1_PATH = new URL('../fixtures/irq_admin1.fixture.geojson', here);
export const ADM2_PATH = new URL('../fixtures/irq_admin2.fixture.geojson', here);

export function readFeatures(path, level) {
  const root = JSON.parse(readFileSync(path, 'utf8'));
  assertWgs84(root, level);
  return root.features.map((feature) => ({ ...feature, geometry: readGeometry(feature, level) }));
}

/** المحافظات الـ19 كما في harness/iraq_admin_boundaries_import_schema.sql. */
export const GOVERNORATES = [
  { id: '10000000-0000-4000-8000-000000000001', name_ar: 'بغداد', name_en: 'Baghdad', code: 'BG' },
  { id: '10000000-0000-4000-8000-000000000002', name_ar: 'البصرة', name_en: 'Basra', code: 'BA' },
  { id: '10000000-0000-4000-8000-000000000003', name_ar: 'نينوى', name_en: 'Nineveh', code: 'NI' },
  { id: '10000000-0000-4000-8000-000000000004', name_ar: 'أربيل', name_en: 'Erbil', code: 'ER' },
  { id: '10000000-0000-4000-8000-000000000005', name_ar: 'السليمانية', name_en: 'Sulaymaniyah', code: 'SU' },
  { id: '10000000-0000-4000-8000-000000000006', name_ar: 'دهوك', name_en: 'Duhok', code: 'DA' },
  { id: '10000000-0000-4000-8000-000000000007', name_ar: 'حلبجة', name_en: 'Halabja', code: 'HA' },
  { id: '10000000-0000-4000-8000-000000000008', name_ar: 'كركوك', name_en: 'Kirkuk', code: 'KI' },
  { id: '10000000-0000-4000-8000-000000000009', name_ar: 'صلاح الدين', name_en: 'Saladin', code: 'SD' },
  { id: '10000000-0000-4000-8000-000000000010', name_ar: 'ديالى', name_en: 'Diyala', code: 'DI' },
  { id: '10000000-0000-4000-8000-000000000011', name_ar: 'الأنبار', name_en: 'Anbar', code: 'AN' },
  { id: '10000000-0000-4000-8000-000000000012', name_ar: 'بابل', name_en: 'Babil', code: 'BB' },
  { id: '10000000-0000-4000-8000-000000000013', name_ar: 'كربلاء', name_en: 'Karbala', code: 'KA' },
  { id: '10000000-0000-4000-8000-000000000014', name_ar: 'النجف', name_en: 'Najaf', code: 'NA' },
  { id: '10000000-0000-4000-8000-000000000015', name_ar: 'القادسية', name_en: 'Al-Qadisiyah', code: 'QA' },
  { id: '10000000-0000-4000-8000-000000000016', name_ar: 'المثنى', name_en: 'Al-Muthanna', code: 'MU' },
  { id: '10000000-0000-4000-8000-000000000017', name_ar: 'ذي قار', name_en: 'Dhi Qar', code: 'DQ' },
  { id: '10000000-0000-4000-8000-000000000018', name_ar: 'ميسان', name_en: 'Maysan', code: 'MA' },
  { id: '10000000-0000-4000-8000-000000000019', name_ar: 'واسط', name_en: 'Wasit', code: 'WA' },
];

/** الأقضية التسعة كما في harness (منها حلبجة، وزوج الرمادي الملتبس). */
export const DISTRICTS = [
  { id: '20000000-0000-4000-8000-000000000001', governorate_id: '10000000-0000-4000-8000-000000000001', name_ar: 'الكرخ', name_en: 'Al-Karkh' },
  { id: '20000000-0000-4000-8000-000000000002', governorate_id: '10000000-0000-4000-8000-000000000001', name_ar: 'الرصافة', name_en: 'Al-Rusafa' },
  { id: '20000000-0000-4000-8000-000000000003', governorate_id: '10000000-0000-4000-8000-000000000016', name_ar: 'السماوة', name_en: 'Al-Samawa' },
  { id: '20000000-0000-4000-8000-000000000004', governorate_id: '10000000-0000-4000-8000-000000000016', name_ar: 'الخضر', name_en: 'Al-Khidhir' },
  { id: '20000000-0000-4000-8000-000000000005', governorate_id: '10000000-0000-4000-8000-000000000007', name_ar: 'حلبجة', name_en: 'Halabja' },
  { id: '20000000-0000-4000-8000-000000000006', governorate_id: '10000000-0000-4000-8000-000000000011', name_ar: 'الرمادي', name_en: 'Ramadi' },
  { id: '20000000-0000-4000-8000-000000000007', governorate_id: '10000000-0000-4000-8000-000000000011', name_ar: 'الرمادى', name_en: 'Al-Ramadi' },
  { id: '20000000-0000-4000-8000-000000000008', governorate_id: '10000000-0000-4000-8000-000000000011', name_ar: 'هيت', name_en: 'Heet' },
  { id: '20000000-0000-4000-8000-000000000009', governorate_id: '10000000-0000-4000-8000-000000000003', name_ar: 'الموصل', name_en: 'Mosul' },
];

export const SUB_DISTRICTS = [
  { id: '30000000-0000-4000-8000-000000000001', district_id: '20000000-0000-4000-8000-000000000001', name_ar: 'المنصور', name_en: 'Al-Mansour' },
  { id: '30000000-0000-4000-8000-000000000002', district_id: '20000000-0000-4000-8000-000000000005', name_ar: 'حلبجة', name_en: 'Halabja' },
];

export function snapshot() {
  return {
    governorates: GOVERNORATES.map((row) => ({ ...row })),
    districts: DISTRICTS.map((row) => ({ ...row })),
    subDistricts: SUB_DISTRICTS.map((row) => ({ ...row })),
  };
}

/**
 * اختبارات «الأشخاص القريبون»: حداثة الموقع، التقسيم الإداري، البحث،
 * والفلترة والخصوصية في الترحيل — بلا شبكة وبلا قاعدة حقيقية.
 *
 * يُثبت: الطلب التلقائي عند الحاجة، رفض القديم/غير الدقيق، رفض الإذن
 * وتعذر GPS والمهلة وفشل الحفظ، تسلسل محافظة→قضاء→ناحية، الرجوع مستوى،
 * اختيار الكل، البحث العربي، العدّاد، 19 محافظة، وعدم تسريب إحداثيات.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import type { NearbyCoords, NearbyRegion } from './nearbyLocation';
import { interpretVisibilitySave } from './nearbyLocation';
import {
  EMPTY_REGION,
  LOCATION_FRESH_MS,
  LOCATION_MAX_ACCURACY_M,
  LOCATION_PICKER_ROOT,
  UNSUPPORTED_MESSAGE,
  areaLabel,
  canGoUp,
  filterDivisions,
  generalRegion,
  governorateOnlyRegion,
  locationFreshness,
  normalizeArabic,
  parentRegion,
  peopleCountLabel,
  personAreaLabel,
  phaseMessage,
  pickerAfterGovernorate,
  pickerAllLabel,
  pickerAllRegion,
  pickerParentView,
  pickerTitle,
  pickerViewForRegion,
  regionForDistrict,
  regionForGovernorate,
  regionForSubDistrict,
  regionKey,
  regionLevel,
  regionQuery,
  resetGeneralRegion,
  resolveNearbyVisible,
  shouldAutoLocate,
  toArabicDigits,
} from './nearbyLocationPolicy';
import {
  LOCATION_DENIED_MESSAGE,
  LOCATION_SAVE_FAILED_MESSAGE,
  LOCATION_TIMEOUT_MESSAGE,
  LOCATION_UNAVAILABLE_MESSAGE,
  locationErrorMessage,
  runNearbyLocationRequest,
} from './nearbyLocationFlow';

const SHEET_SOURCE = readFileSync(new URL('../components/NearbyUsersSheet.tsx', import.meta.url), 'utf8');
const LOCATION_SOURCE = readFileSync(new URL('./nearbyLocation.ts', import.meta.url), 'utf8');
const MIGRATION_SOURCE = readFileSync(
  new URL('../../supabase/migrations/20280106000000_aani_nearby_admin_divisions_complete.sql', import.meta.url),
  'utf8',
);

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);

function coords(overrides: Partial<NearbyCoords> = {}): NearbyCoords {
  return { latitude: 33.3152, longitude: 44.3661, accuracy: 25, timestamp: NOW - 60_000, ...overrides };
}

const govBaghdad = { id: 'g-bg', nameAr: 'بغداد' };
const govAnbar = { id: 'g-an', nameAr: 'الأنبار' };
const distKarkh = { id: 'd-karkh', nameAr: 'الكرخ' };
const distMansour = { id: 'd-mansour', nameAr: 'المنصور' };
const subMansour = { id: 's-mansour', nameAr: 'المنصور' };

// ——— 1) طلب الموقع تلقائياً عند فتح الصفحة ———

test('الطلب التلقائي عند الفتح: بلا موقع حديث، ومرة واحدة لكل فتح', () => {
  assert.equal(shouldAutoLocate(null, NOW), true);
  assert.equal(shouldAutoLocate(coords(), NOW), false);
  assert.equal(shouldAutoLocate(coords({ timestamp: NOW - LOCATION_FRESH_MS - 1 }), NOW), true);

  // المكوّن يطلب تلقائياً من مسار الفتح، ويحرسه بمرجع «حاولنا مرة».
  assert.equal(SHEET_SOURCE.includes('autoLocateTriedRef'), true);
  assert.equal(SHEET_SOURCE.includes('void locate();'), true);
  assert.equal(SHEET_SOURCE.includes('navigator.geolocation'), true);
  assert.equal(SHEET_SOURCE.includes(UNSUPPORTED_MESSAGE) || SHEET_SOURCE.includes('UNSUPPORTED_MESSAGE'), true);
});

// ——— 2) الموقع المحفوظ القديم لا يُعدّ حديثاً ———

test('الموقع المحفوظ القديم أو غير الدقيق لا يُعتمد موقعاً حالياً', () => {
  assert.equal(locationFreshness(coords(), NOW), 'fresh');
  assert.equal(locationFreshness(coords({ timestamp: NOW - LOCATION_FRESH_MS - 1000 }), NOW), 'stale');
  assert.equal(locationFreshness(coords({ timestamp: 0 }), NOW), 'stale');
  assert.equal(locationFreshness(coords({ accuracy: LOCATION_MAX_ACCURACY_M + 1 }), NOW), 'imprecise');
  assert.equal(locationFreshness(null, NOW), 'missing');
  assert.equal(locationFreshness({ latitude: NaN, longitude: 1, timestamp: NOW }, NOW), 'missing');
  // وقت في المستقبل البعيد لا يُقبل «حديثاً».
  assert.equal(locationFreshness(coords({ timestamp: NOW + 10 * 60_000 }), NOW), 'stale');

  // الدقة المجهولة لا تُقبل «حديثاً»: null / غائبة / NaN / صفر أو سالبة.
  assert.equal(
    locationFreshness({ latitude: 33.3152, longitude: 44.3661, accuracy: null, timestamp: NOW }, NOW),
    'imprecise',
  );
  assert.equal(
    locationFreshness({ latitude: 33.3152, longitude: 44.3661, timestamp: NOW }, NOW),
    'imprecise',
  );
  for (const accuracy of [NaN, 0, -1]) {
    assert.equal(locationFreshness(coords({ accuracy }), NOW), 'imprecise');
  }
  // الحد نفسه يُقبل، وما فوقه لا: لا «تقريب» عند المقارنة.
  assert.equal(locationFreshness(coords({ accuracy: LOCATION_MAX_ACCURACY_M }), NOW), 'fresh');
  // الدقة المجهولة تُطلب معها قراءة موقع فعلية، لا تُعتمد محفوظة.
  assert.equal(shouldAutoLocate({ latitude: 33.3152, longitude: 44.3661, accuracy: null, timestamp: NOW }, NOW), true);

  // الكاش لا يُستخدم إلا بحداثة، والكتابة بعد نجاح الحفظ فقط.
  assert.equal(SHEET_SOURCE.includes("locationFreshness(cached) === 'fresh'"), true);
  assert.equal(SHEET_SOURCE.includes("locationFreshness(saved.coords) === 'fresh'"), true);
});

// ——— 3) رفض إذن الموقع ———

test('رفض الإذن: رسالة عربية واضحة، بلا حفظ وبلا موقع', async () => {
  let saved = 0;
  const outcome = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('تم رفض إذن الوصول إلى الموقع.');
    },
    save: async () => {
      saved += 1;
      return { error: null };
    },
  });
  assert.equal(outcome.status, 'denied');
  if (outcome.status !== 'located') assert.equal(outcome.message, LOCATION_DENIED_MESSAGE);
  assert.equal(saved, 0);
  assert.equal(phaseMessage('denied', LOCATION_DENIED_MESSAGE), LOCATION_DENIED_MESSAGE);
  assert.equal(SHEET_SOURCE.includes('openPicker'), true, 'واجهة اختيار الموقع متاحة بعد الرفض');
});

// ——— 4) فشل GPS وانتهاء المهلة ———

test('تعذر GPS وانتهاء المهلة: رسالتان مختلفتان وحالة فشل', async () => {
  const unavailable = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('الموقع غير متاح حالياً.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(unavailable.status, 'failed');
  if (unavailable.status !== 'located') assert.equal(unavailable.message, LOCATION_UNAVAILABLE_MESSAGE);

  const timeout = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('انتهت مهلة تحديد الموقع.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(timeout.status, 'failed');
  if (timeout.status !== 'located') assert.equal(timeout.message, LOCATION_TIMEOUT_MESSAGE);

  assert.equal(locationErrorMessage(new Error('Permission denied')), LOCATION_DENIED_MESSAGE);
  assert.equal(phaseMessage('failed', LOCATION_UNAVAILABLE_MESSAGE), LOCATION_UNAVAILABLE_MESSAGE);
  assert.equal(phaseMessage('unsupported', ''), UNSUPPORTED_MESSAGE);
});

// ——— 5) فشل حفظ الموقع ———

test('فشل حفظ الموقع: لا «محدد»، ولا كاش، ولا تقسيم مؤكد', async () => {
  const outcome = await runNearbyLocationRequest({
    request: async () => coords(),
    save: async () => ({ error: 'فشل حفظ الموقع.' }),
  });
  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'located') {
    assert.equal(outcome.message, LOCATION_SAVE_FAILED_MESSAGE);
    assert.equal(outcome.coords, null);
  }

  // الحفظ يعيد خطأً صريحاً، والكاش يُكتب بعد النجاح فقط.
  assert.equal(LOCATION_SOURCE.includes('return { region: null, error: error.message'), true);
  const writeAt = SHEET_SOURCE.indexOf('writeCachedRegion(currentUserId, {');
  const successAt = SHEET_SOURCE.indexOf("setPhase('located');");
  assert.ok(writeAt > successAt && successAt > 0, 'الكاش بعد تأكيد الحفظ لا قبله');
});

// ——— 6) المحافظة الصحيحة ———

test('المحافظة الصحيحة: لا يُختار قضاء من محافظة أخرى', () => {
  const region: NearbyRegion = { governorate: govBaghdad, district: null, subDistrict: null };
  assert.equal(regionLevel(region), 'governorate');
  assert.equal(areaLabel(region), 'بغداد');
  assert.deepEqual(regionQuery(region), { governorateId: 'g-bg', districtId: null, subDistrictId: null });
  assert.equal(canGoUp(region), true);

  // الترحيل يشترط القضاء داخل المحافظة المحددة وبحدوده هو.
  assert.equal(
    MIGRATION_SOURCE.includes('where d.governorate_id = %L and d.boundary is not null'),
    true,
    'القضاء يجب أن يتبع المحافظة المحددة وأن يُثبت بحدوده',
  );
});

// ——— 7) القضاء الصحيح ———

test('القضاء الصحيح: تابع لمحافظته ويُفلتر بمعرّفه', () => {
  const region = regionForDistrict(govBaghdad, distKarkh);
  assert.equal(regionLevel(region), 'district');
  assert.equal(areaLabel(region), 'الكرخ');
  assert.deepEqual(regionQuery(region), { governorateId: 'g-bg', districtId: 'd-karkh', subDistrictId: null });
  // قضاء بلا محافظة لا يُنتج منطقة (تسلسل إلزامي).
  assert.deepEqual(regionForDistrict(null, distKarkh), EMPTY_REGION);
  assert.equal(MIGRATION_SOURCE.includes('where s.district_id = %L and s.boundary is not null'), true);
});

// ——— 8) الناحية الصحيحة ———

test('الناحية الصحيحة: تابعة للقضاء المحدد', () => {
  const region = regionForSubDistrict(govBaghdad, distMansour, subMansour);
  assert.equal(regionLevel(region), 'sub_district');
  assert.equal(areaLabel(region), 'المنصور');
  assert.deepEqual(regionQuery(region), {
    governorateId: 'g-bg',
    districtId: 'd-mansour',
    subDistrictId: 's-mansour',
  });
  // ناحية بلا قضاء أو بلا محافظة لا تُنتج منطقة.
  assert.deepEqual(regionForSubDistrict(govBaghdad, null, subMansour), EMPTY_REGION);
  assert.deepEqual(regionForSubDistrict(null, distMansour, subMansour), EMPTY_REGION);
});

// ——— 9) لا تقسيم خارج التسلسل الصحيح ———

test('لا تقسيم إداري خارج التسلسل: بلا محافظة لا قضاء ولا ناحية', () => {
  assert.equal(regionLevel({ governorate: null, district: distKarkh, subDistrict: subMansour }), null);
  assert.equal(areaLabel({ governorate: null, district: distKarkh, subDistrict: subMansour }), '');
  assert.deepEqual(
    regionQuery({ governorate: null, district: distKarkh, subDistrict: subMansour }),
    { governorateId: null, districtId: null, subDistrictId: null },
  );
  // ناحية بلا قضاء لا تُعد مستوى ثالثاً.
  assert.equal(regionLevel({ governorate: govBaghdad, district: null, subDistrict: subMansour }), 'governorate');

  // الترحيل يتحقق من التبعية عند قراءة الأسماء أيضاً.
  assert.equal(LOCATION_SOURCE.includes('dist.governorate_id !== ids.governorateId'), true);
  assert.equal(LOCATION_SOURCE.includes('sub.district_id !== ids.districtId'), true);
});

// ——— 9ب) التحديد بالحدود وحدها — لا مسافات مراكز ولا راية عامة ———

test('التحديد بحدود الاحتواء وحدها: لا مسافة مركز، وكل مستوى بفحصه', () => {
  const resolver = MIGRATION_SOURCE.slice(
    MIGRATION_SOURCE.indexOf('create or replace function public._aani_resolve_division_impl'),
    MIGRATION_SOURCE.indexOf('-- 6ب) الدالة العامة'),
  );
  assert.ok(resolver.length > 0, 'نواة التحديد غير موجودة');

  // لا تقريب مراكز: لا مسافة ولا حدّ كيلومتري — القرب ليس دليلاً.
  for (const marker of ['150000', '20000', '10000', '6371000', 'acos(']) {
    assert.equal(resolver.includes(marker), false, `لا مسافة مراكز في التحديد (${marker})`);
  }

  // كل مستوى يُثبت بحدوده: ثلاث رايات مستقلة، لا راية عامة واحدة.
  for (const flag of ['v_gov_has_boundary', 'v_dist_has_boundary', 'v_sub_has_boundary']) {
    assert.ok(resolver.includes(flag), `فحص حدود المستوى ${flag} مفقود`);
  }
  assert.ok(resolver.includes('st_contains'), 'الاحتواء هو دليل التقسيم');

  // المستوى غير المُثبت NULL: النتيجة تُعاد دائماً بلا اختراع تقسيم.
  assert.ok(resolver.includes('v_gov_id, v_gov_name, v_dist_id, v_dist_name, v_sub_id, v_sub_name'));
});

// ——— 10) المحافظات الـ19 في البيانات المرجعية ———

test('البيانات المرجعية تضم المحافظات الـ19 كلها بلا تكرار', () => {
  const block = MIGRATION_SOURCE.slice(
    MIGRATION_SOURCE.indexOf('insert into public.iq_governorates'),
    MIGRATION_SOURCE.indexOf('-- 3) الأقضية'),
  );
  const codes = [...block.matchAll(/\('([^']+)',\s*'[^']+',\s*'([A-Z]{2})',/g)].map((m) => m[2]);
  const names = [...block.matchAll(/\('([^']+)',\s*'[^']+',\s*'[A-Z]{2}',/g)].map((m) => m[1]);

  assert.equal(codes.length, 19, `عدد المحافظات ${codes.length}`);
  assert.equal(new Set(codes).size, 19, 'لا تكرار في رموز المحافظات');
  assert.equal(new Set(names).size, 19, 'لا تكرار في أسماء المحافظات');
  for (const name of ['بغداد', 'البصرة', 'نينوى', 'أربيل', 'السليمانية', 'دهوك', 'حلبجة', 'كركوك', 'صلاح الدين', 'ديالى', 'الأنبار', 'بابل', 'كربلاء', 'النجف', 'القادسية', 'المثنى', 'ذي قار', 'ميسان', 'واسط']) {
    assert.ok(names.includes(name), `المحافظة ${name} غير موجودة`);
  }
});

// ——— 11) الأقضية والنواحي الموجودة في المصدر ———

test('كل محافظة لها أقضية، والأقضية والنواحي من المصدر المعتمد', () => {
  const districtBlock = MIGRATION_SOURCE.slice(
    MIGRATION_SOURCE.indexOf('-- 3) الأقضية'),
    MIGRATION_SOURCE.indexOf('-- 4) النواحي'),
  );
  const subBlock = MIGRATION_SOURCE.slice(
    MIGRATION_SOURCE.indexOf('-- 4) النواحي'),
    MIGRATION_SOURCE.indexOf('-- 5) حدود جغرافية'),
  );

  const districtRows = [...districtBlock.matchAll(/\('([A-Z]{2})',\s*'[^']+',\s*'[^']+',\s*-?\d/g)].map((m) => m[1]);
  const subRows = [...subBlock.matchAll(/\('([A-Z]{2})',\s*'[^']+',\s*'[^']+',\s*'[^']+',/g)].map((m) => m[1]);

  // الأعداد الفعلية (لا حد أدنى تقريبي): 148 قضاءً و251 ناحية.
  assert.equal(districtRows.length, 148, `الأقضية ${districtRows.length}`);
  assert.equal(subRows.length, 251, `النواحي ${subRows.length}`);

  for (const code of ['BG', 'BA', 'NI', 'ER', 'SU', 'DA', 'HA', 'KI', 'SD', 'DI', 'AN', 'BB', 'KA', 'NA', 'QA', 'MU', 'DQ', 'MA', 'WA']) {
    assert.ok(districtRows.includes(code), `المحافظة ${code} بلا أقضية`);
  }

  // نواحٍ معروفة من المصدر موجودة فعلاً.
  for (const name of ['الدراجي', 'المنصور', 'الكرادة الشرقية', 'سفوان', 'جلولاء', 'شورش', 'غماس']) {
    assert.ok(subBlock.includes(`'${name}'`), `الناحية ${name} غير موجودة`);
  }

  // مصدر البيانات وتاريخه موثقان في الترحيل.
  assert.ok(MIGRATION_SOURCE.includes('ويكيبيديا العربية'));
  assert.ok(MIGRATION_SOURCE.includes('2026-12-06'));
});

// ——— 12) البحث والاختيار اليدوي ———

test('البحث العربي في المستوى الحالي والاختيار المتدرج', () => {
  assert.equal(normalizeArabic('الكَرخ'), normalizeArabic('الكرخ'));
  // البحث يجري بالاحتواء، فـ«كرخ» تجد «الكرخ».
  assert.equal(normalizeArabic('الكرخ').includes(normalizeArabic('كرخ')), true);
  assert.equal(normalizeArabic('قضاء  الكرخ'), 'قضاء الكرخ');

  const items = [govBaghdad, govAnbar, { id: 'g-ba', nameAr: 'البصرة', nameEn: 'Basra' }];
  assert.deepEqual(filterDivisions(items, '').map((i) => i.nameAr), ['بغداد', 'الأنبار', 'البصرة']);
  assert.deepEqual(filterDivisions(items, 'كرخ').map((i) => i.nameAr), []);
  assert.deepEqual(filterDivisions(items, 'بغدا').map((i) => i.nameAr), ['بغداد']);
  assert.deepEqual(filterDivisions(items, 'basra').map((i) => i.nameAr), ['البصرة']);

  // الواجهة تعرض مستوى واحداً في المرة، والبحث في المستوى الحالي فقط.
  assert.equal(SHEET_SOURCE.includes('اختيار الموقع'), true);
  assert.equal(SHEET_SOURCE.includes('pickerView.mode'), true);
  assert.equal(SHEET_SOURCE.includes('filterDivisions(governorates, pickerSearch)'), true);
  assert.equal(SHEET_SOURCE.includes('filterDivisions(districts, pickerSearch)'), true);
  // لا اختيار نواحٍ أو مناطق فرعية في الواجهة.
  assert.equal(SHEET_SOURCE.includes('subDistricts'), false);
  assert.equal(SHEET_SOURCE.includes('fetchSubDistricts'), false);
  // لا زر «تحديد يدوياً» القديم ولا مساره.
  assert.equal(SHEET_SOURCE.includes('تحديد يدوياً'), false);
  assert.equal(SHEET_SOURCE.includes('openManual'), false);
});

// ——— 13) الرجوع من الناحية إلى القضاء ومن القضاء إلى المحافظة ———

test('الرجوع مستوى واحداً: ناحية → قضاء → محافظة → بلا منطقة', () => {
  const sub = regionForSubDistrict(govBaghdad, distMansour, subMansour);
  const dist = parentRegion(sub);
  assert.equal(regionLevel(dist), 'district');
  assert.deepEqual(dist, { governorate: govBaghdad, district: distMansour, subDistrict: null });

  const gov = parentRegion(dist);
  assert.equal(regionLevel(gov), 'governorate');
  assert.deepEqual(gov, { governorate: govBaghdad, district: null, subDistrict: null });

  assert.deepEqual(parentRegion(gov), EMPTY_REGION);
  assert.equal(canGoUp(EMPTY_REGION), false);

  // الشريط يستخدم parentRegion، والواجهة ترجع من الأقضية إلى المحافظات.
  assert.equal(SHEET_SOURCE.includes('parentRegion(regionRef.current)'), true);
  assert.equal(SHEET_SOURCE.includes('pickerParentView()'), true);
  assert.equal(SHEET_SOURCE.includes('manualParentSelection('), false);
});

// ——— 13ب) فتح واجهة اختيار الموقع ———

test('فتح الواجهة: أقضية المحافظة الحالية أو المحافظات الـ19', () => {
  // بلا محافظة معروفة: المحافظات الـ19.
  assert.deepEqual(LOCATION_PICKER_ROOT, { mode: 'governorate', governorate: null });
  assert.deepEqual(pickerViewForRegion(EMPTY_REGION), LOCATION_PICKER_ROOT);
  assert.deepEqual(pickerViewForRegion(null), LOCATION_PICKER_ROOT);
  assert.equal(pickerTitle(LOCATION_PICKER_ROOT), 'المحافظات');

  // محافظة معروفة: أقضيتها وحدها.
  const view = pickerViewForRegion(regionForGovernorate(govBaghdad));
  assert.deepEqual(view, { mode: 'district', governorate: govBaghdad });
  assert.equal(pickerTitle(view), 'الأقضية');

  // الضغط على اسم الموقع (بجانب «الظهور») يفتح الواجهة.
  assert.match(SHEET_SOURCE, /className="nearby-area"[\s\S]*?onClick=\{openPicker\}/);
  const openBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const openPicker = useCallback('),
    SHEET_SOURCE.indexOf('const closePicker = useCallback('),
  );
  assert.ok(openBlock.length > 0, 'دالة فتح الواجهة غير موجودة');
  assert.equal(openBlock.includes('pickerViewForRegion(regionRef.current)'), true);
  assert.equal(openBlock.includes('setPickerOpen(true)'), true);
  // لا زر «تحديد يدوياً» ولا مسار اختيار نواحٍ.
  assert.equal(SHEET_SOURCE.includes('تحديد يدوياً'), false);
  assert.equal(SHEET_SOURCE.includes('manual'), false);
});

// ——— 14) اختيار المحافظة كاملة واختيار القضاء ———

test('اختيار محافظة: أقضيتها فقط، و«كل المحافظة» يعتمد المحافظة كاملة', () => {
  // اختيار محافظة يعرض أقضيتها وحدها، بلا قضاء أو ناحية.
  const view = pickerAfterGovernorate(govBaghdad);
  assert.deepEqual(view, { mode: 'district', governorate: govBaghdad });
  assert.equal(pickerTitle(view), 'الأقضية');
  // البحث في الأقضية من قائمة الأقضية وحدها.
  assert.equal(SHEET_SOURCE.includes('handleSelectGovernorate(item)'), true);
  const selectBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const handleSelectGovernorate = useCallback('),
    SHEET_SOURCE.indexOf('const handleSelectDistrict = useCallback('),
  );
  assert.equal(selectBlock.includes('pickerAfterGovernorate(governorate)'), true);
  assert.equal(selectBlock.includes('setDistricts([]);'), true);
  // الجلب: أقضية المحافظة المختارة وحدها.
  assert.match(SHEET_SOURCE, /fetchDistricts\(pickerView\.governorate\.id\)/);

  // «كل المحافظة»: المحافظة وحدها موقعاً عاماً.
  assert.equal(pickerAllLabel(view), 'كل بغداد');
  assert.deepEqual(pickerAllRegion(view), regionForGovernorate(govBaghdad));
  assert.deepEqual(generalRegion(govBaghdad), regionForGovernorate(govBaghdad));
  assert.deepEqual(generalRegion(null), EMPTY_REGION);
  // المحافظة تعني جميع مناطقها: أي قضاء محفوظ لا يُبقي الموقع العام أضيق.
  assert.deepEqual(
    governorateOnlyRegion(regionForDistrict(govBaghdad, distMansour)),
    regionForGovernorate(govBaghdad),
  );
  assert.equal(SHEET_SOURCE.includes('handleAllGovernorate'), true);

  // المستوى الأول بلا زر «كل المحافظة» (لا محافظة محددة بعد).
  assert.equal(pickerAllLabel(LOCATION_PICKER_ROOT), '');
  assert.deepEqual(pickerAllRegion(LOCATION_PICKER_ROOT), EMPTY_REGION);
});

test('اختيار قضاء: يُعتمد ويُغلق الاختيار، والرجوع إلى المحافظات متاح', () => {
  const region = regionForDistrict(govBaghdad, distKarkh);
  assert.equal(regionLevel(region), 'district');
  assert.deepEqual(region, { governorate: govBaghdad, district: distKarkh, subDistrict: null });
  assert.deepEqual(regionQuery(region), {
    governorateId: 'g-bg',
    districtId: 'd-karkh',
    subDistrictId: null,
  });

  const districtBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const handleSelectDistrict = useCallback('),
    SHEET_SOURCE.indexOf('const handleAllGovernorate = useCallback('),
  );
  assert.equal(districtBlock.includes('regionForDistrict(pickerView.governorate, district)'), true);
  assert.equal(districtBlock.includes('applyPickedRegion('), true);

  const applyBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const applyPickedRegion = useCallback('),
    SHEET_SOURCE.indexOf('const handleSelectGovernorate = useCallback('),
  );
  assert.match(applyBlock, /applyRegion\(next\);\s*setPickerOpen\(false\);\s*void refresh\(\);/);

  // الرجوع: أقضية → المحافظات الـ19.
  assert.deepEqual(pickerParentView(), LOCATION_PICKER_ROOT);
  assert.equal(SHEET_SOURCE.includes('pickerGoUp'), true);
  assert.match(SHEET_SOURCE, /onClick=\{pickerGoUp\}/);
});

// ——— 14ب) إعادة تعيين الموقع عبر GPS ———

test('إعادة التعيين: قراءة GPS جديدة وحفظها، ومحافظة وحدها موقعاً عاماً', () => {
  // المحافظة من الصف المحفوظ أولاً، وإلا من دالة التحديد — بلا قضاء.
  assert.deepEqual(
    resetGeneralRegion(regionForGovernorate(govAnbar), regionForGovernorate(govBaghdad)),
    regionForGovernorate(govAnbar),
  );
  assert.deepEqual(
    resetGeneralRegion(regionForDistrict(govBaghdad, distMansour), null),
    regionForGovernorate(govBaghdad),
  );
  assert.deepEqual(
    resetGeneralRegion(EMPTY_REGION, regionForGovernorate(govBaghdad)),
    regionForGovernorate(govBaghdad),
  );
  assert.deepEqual(resetGeneralRegion(null, null), EMPTY_REGION);

  const resetBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const resetLocation = useCallback('),
    SHEET_SOURCE.indexOf('const goUpRegion = useCallback('),
  );
  assert.ok(resetBlock.length > 0, 'دالة إعادة التعيين غير موجودة');
  // قراءة GPS جديدة عبر المسار المعتمد، ولا اعتماد على الكاش وحده.
  assert.equal(resetBlock.includes('requestCurrentLocation'), true);
  assert.equal(resetBlock.includes('runNearbyLocationRequest'), true);
  assert.equal(resetBlock.includes('saveMyLocation'), true);
  assert.equal(resetBlock.includes('readCachedRegion'), false);
  // المحافظة وحدها، والكاش والواجهة بعد نجاح الحفظ فقط، ثم الإغلاق.
  assert.equal(resetBlock.includes('resetGeneralRegion(savedRegion, resolvedRegion)'), true);
  const saveAt = resetBlock.indexOf('runNearbyLocationRequest(');
  const applyAt = resetBlock.indexOf('applyRegion(general)');
  const cacheAt = resetBlock.indexOf('writeCachedRegion(currentUserId, {');
  const closeAt = resetBlock.indexOf('setPickerOpen(false)');
  assert.ok(saveAt > 0 && applyAt > saveAt && cacheAt > applyAt && closeAt > cacheAt);
  // الفشل: رسالة واضحة واختيار سابق محفوظ، بلا تطبيق أو كتابة كاش أو إغلاق.
  assert.match(resetBlock, /if \(outcome\.status !== 'located'\) \{[\s\S]*?setPickerError\(outcome\.message\);[\s\S]*?return;/);
  const failureBlock = resetBlock.slice(
    resetBlock.indexOf("if (outcome.status !== 'located')"),
    resetBlock.indexOf('const position = outcome.coords;'),
  );
  assert.equal(failureBlock.includes('applyRegion('), false);
  assert.equal(failureBlock.includes('writeCachedRegion('), false);
  assert.equal(failureBlock.includes('setPickerOpen(false)'), false);

  // زر إعادة التعيين أسفل الواجهة، ولا يُغلق عند الفشل.
  assert.match(SHEET_SOURCE, /nearby-sheet__footer[\s\S]*?إعادة تعيين الموقع/);
  assert.equal(SHEET_SOURCE.includes('resettingLocation'), true);
});

// ——— 14ج) فشل GPS أو الحفظ: رسالة والاختيار السابق ———

test('فشل GPS أو الحفظ: الاختيار السابق يبقى ولا تُغلق الواجهة', async () => {
  const gpsFailure = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('الموقع غير متاح حالياً.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(gpsFailure.status, 'failed');

  const saveFailure = await runNearbyLocationRequest({
    request: async () => coords(),
    save: async () => ({ error: 'فشل حفظ الموقع.' }),
  });
  assert.equal(saveFailure.status, 'failed');
  assert.equal(saveFailure.status !== 'located' && saveFailure.message, LOCATION_SAVE_FAILED_MESSAGE);

  // لا تطبيق للاختيار ولا كتابة كاش قبل نتيجة ناجحة من الحفظ.
  const resetBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const resetLocation = useCallback('),
    SHEET_SOURCE.indexOf('const goUpRegion = useCallback('),
  );
  assert.match(resetBlock, /setPickerError\(outcome\.message\)/);
});

// ——— 15) تشغيل وإيقاف الظهور ———

test('مفتاح الظهور: يكتب is_nearby_visible ويتزامن مع الملف', () => {
  // التحديث في طبقة البيانات: update ثم select للصف وحده بعد التحديث.
  assert.equal(LOCATION_SOURCE.includes('update({ is_nearby_visible: visible })'), true);
  assert.equal(LOCATION_SOURCE.includes(".select('id,is_nearby_visible')"), true);
  assert.equal(LOCATION_SOURCE.includes('.maybeSingle()'), true);
  const updateAt = LOCATION_SOURCE.indexOf('update({ is_nearby_visible: visible })');
  const selectAt = LOCATION_SOURCE.indexOf(".select('id,is_nearby_visible')", updateAt);
  const singleAt = LOCATION_SOURCE.indexOf('.maybeSingle()', selectAt);
  assert.ok(updateAt > 0 && selectAt > updateAt && singleAt > selectAt, 'الترتيب: update ثم select ثم maybeSingle');

  assert.equal(SHEET_SOURCE.includes('saveNearbyVisibility(currentUserId, next)'), true);
  assert.equal(SHEET_SOURCE.includes('onProfileUpdate({ ...currentProfile, is_nearby_visible: next })'), true);
  // القيمة المنطقية المحفوظة وحدها تُعتمد؛ الغياب المؤقت لا يُطفئ الظهور.
  assert.equal(
    SHEET_SOURCE.includes('resolveNearbyVisible(currentProfile?.is_nearby_visible, false)'),
    true,
  );
  assert.equal(SHEET_SOURCE.includes("typeof currentProfile?.is_nearby_visible !== 'boolean'"), true);
  assert.equal(SHEET_SOURCE.includes('setNearbyVisible(false)'), false, 'لا إطفاء تلقائي');
  assert.equal(SHEET_SOURCE.includes('setNearbyVisible(true)'), false, 'لا تشغيل تلقائي');
  // القائمة تُحدَّث بعد التغيير.
  assert.equal(SHEET_SOURCE.includes('void refresh();'), true);
});

test('حالة الظهور تُقرأ من الملف وتبقى عبر إعادة التحميل، ولا يُطفئها الموقع', () => {
  assert.equal(resolveNearbyVisible(true, false), true);
  assert.equal(resolveNearbyVisible(false, true), false);
  assert.equal(resolveNearbyVisible(null, true), true, 'غياب القيمة لا يُطفئ');
  assert.equal(resolveNearbyVisible(undefined, false), false);
  assert.equal(resolveNearbyVisible('true', true), true, 'القيمة غير المنطقية لا تُعتمد');

  // التحديث الدوري وRealtime وفتح الشاشة لا يغيّرون الحالة.
  const refreshEffect = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('// Realtime + فحص دوري'),
    SHEET_SOURCE.indexOf('// ---------- واجهة اختيار الموقع'),
  );
  assert.equal(refreshEffect.includes('setNearbyVisible('), false);
  assert.equal(refreshEffect.includes('saveNearbyVisibility('), false);
  assert.equal(refreshEffect.includes('is_nearby_visible'), false);
  // تغيير المنطقة أو إعادة تعيين الموقع لا يُطفئ الظهور.
  const pickerBlock = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const resetLocation = useCallback('),
    SHEET_SOURCE.indexOf('const goUpRegion = useCallback('),
  );
  assert.equal(pickerBlock.includes('setNearbyVisible('), false);
});

// ——— 15ب) فشل حفظ مفتاح الظهور ———

test('فشل حفظ مفتاح الظهور: لا نجاح بلا صف مطابق ولا تحديث محلي', () => {
  // خطأ من الخادم.
  assert.equal(interpretVisibilitySave({ error: { message: 'RLS' }, row: null, expected: true }).ok, false);
  // لا صف (تحديث لم يطابق شيئاً).
  assert.equal(interpretVisibilitySave({ error: null, row: null, expected: true }).ok, false);
  // صف بلا معرّف.
  assert.equal(
    interpretVisibilitySave({ error: null, row: { id: null, is_nearby_visible: true }, expected: true }).ok,
    false,
  );
  // قيمة مختلفة عن المطلوبة (الخادم لم يطبّق التغيير).
  assert.equal(
    interpretVisibilitySave({ error: null, row: { id: 'u1', is_nearby_visible: false }, expected: true }).ok,
    false,
  );
  // قيمة غير منطقية لا تُعدّ تأكيداً.
  assert.equal(
    interpretVisibilitySave({
      error: null,
      row: { id: 'u1', is_nearby_visible: 'true' as unknown as boolean },
      expected: true,
    }).ok,
    false,
  );
  // الصف المطابق وحده نجاح.
  assert.deepEqual(
    interpretVisibilitySave({ error: null, row: { id: 'u1', is_nearby_visible: true }, expected: true }),
    { ok: true, error: null },
  );
  assert.equal(
    interpretVisibilitySave({ error: null, row: { id: 'u1', is_nearby_visible: false }, expected: false }).ok,
    true,
  );

  // المكوّن يُعيد الحالة السابقة ويعرض الفشل، ولا يحدّث الملف المحلي قبل التأكيد.
  const toggle = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const handleToggleNearbyVisible'),
    SHEET_SOURCE.indexOf('const openProfile'),
  );
  assert.ok(toggle.length > 0, 'معالج مفتاح الظهور غير موجود');
  assert.equal(toggle.includes('if (!outcome.ok)'), true);
  const revertAt = toggle.indexOf('setNearbyVisible(previous)');
  const profileAt = toggle.indexOf('onProfileUpdate({ ...currentProfile, is_nearby_visible: next })');
  assert.ok(revertAt > 0 && profileAt > revertAt, 'الإرجاع قبل أي تحديث للملف المحلي');
  assert.equal(toggle.includes('toast.error('), true);
});

// ——— 15ج) مفتاح الظهور بلا ملف محمّل ———

test('مفتاح الظهور بلا ملف: معطّل ورسالة فشل واضحة، بلا توقف صامت', () => {
  const toggle = SHEET_SOURCE.slice(
    SHEET_SOURCE.indexOf('const handleToggleNearbyVisible'),
    SHEET_SOURCE.indexOf('const openProfile'),
  );
  assert.ok(toggle.length > 0, 'معالج مفتاح الظهور غير موجود');

  // لا توقف صامت عند غياب الملف: الحارس القديم `|| !currentProfile) return;` لم يبق.
  assert.equal(toggle.includes('|| !currentProfile) return;'), false);

  const profileAt = toggle.indexOf('if (!currentProfile) {');
  const failureAt = toggle.indexOf('toast.error(', profileAt);
  const saveAt = toggle.indexOf('saveNearbyVisibility(');
  assert.ok(profileAt > 0, 'فحص الملف مفقود');
  assert.ok(failureAt > profileAt, 'رسالة فشل واضحة عند غياب الملف');
  assert.ok(saveAt > failureAt, 'لا حفظ قبل التأكد من وجود الملف');

  // المفتاح المحلي نفسه يُعطّل عندما لا يتوفر currentProfile.
  const switchStart = SHEET_SOURCE.indexOf('<NearbyVisibilitySwitch');
  assert.equal(switchStart > 0, true, 'مفتاح الظهور المحلي غير موجود');
  const switchTag = SHEET_SOURCE.slice(switchStart, SHEET_SOURCE.indexOf('/>', switchStart));
  assert.equal(switchTag.includes('disabled={togglingVisible || !supabaseConfigured || !currentProfile}'), true);
});

// ——— 16) عدم ظهور الحساب المخفي أو المعطّل أو الموقوف ———

test('القائمة تستبعد المخفي والمعطّل والموقوف وتستبعد المستخدم نفسه', () => {
  assert.equal(MIGRATION_SOURCE.includes('and p.is_nearby_visible is true'), true);
  assert.equal(MIGRATION_SOURCE.includes('and not coalesce(p.is_deactivated, false)'), true);
  assert.equal(MIGRATION_SOURCE.includes('and not public.aani_admin_is_suspended(p.id)'), true);
  assert.equal(MIGRATION_SOURCE.includes('where p.id <> v_actor'), true);
  // لا يُستبدل الموقع المستقل بأعمدة الملف الشخصي.
  assert.equal(MIGRATION_SOURCE.includes('p.city'), false);
  assert.equal(MIGRATION_SOURCE.includes('p.location'), false);
});

// ——— 17) تحديث القائمة بعد تغيير المنطقة ———

test('تغيير المنطقة يغيّر مفتاح الفلترة ويجلب القائمة من جديد', () => {
  const baghdad = regionKey(regionForGovernorate(govBaghdad));
  const anbar = regionKey(regionForGovernorate(govAnbar));
  const karkh = regionKey(regionForDistrict(govBaghdad, distKarkh));

  assert.equal(new Set([baghdad, anbar, karkh]).size, 3, 'مفاتيح مختلفة لكل اختيار');
  assert.equal(regionKey(EMPTY_REGION), 'none');

  // كل اختيار يعيد الجلب فوراً: إغلاق الواجهة ثم تحديث القائمة.
  assert.match(SHEET_SOURCE, /setPickerOpen\(false\);\s*void refresh\(\);/);

  // الاشتراك الحقيقي: قناة realtime على جدولي المواقع والملفات، فالتحديث
  // يصل بلا إعادة فتح. الفحص على السلوك لا على تنسيق السطر (مسافات/أسطر).
  assert.match(
    SHEET_SOURCE,
    /\.on\(\s*'postgres_changes',\s*\{[^}]*table:\s*'user_nearby_locations'[^}]*\}/,
  );
  assert.match(
    SHEET_SOURCE,
    /\.on\(\s*'postgres_changes',\s*\{[^}]*table:\s*'profiles'[^}]*\}/,
  );
  // استبدال المستخدم يغيّر اسم القناة، فلا تبقى قناة حساب سابق.
  assert.match(SHEET_SOURCE, /\.channel\(`aani-nearby-\$\{currentUserId\}`\)/);
});

// ——— 18) لا نتائج قديمة بعد تغيير الاختيار ———

test('الطلبات القديمة لا تُعرض: تسلسل الطلب ومفتاح المنطقة معاً', () => {
  assert.equal(SHEET_SOURCE.includes('requestSeqRef'), true);
  assert.equal(SHEET_SOURCE.includes('if (seq !== requestSeqRef.current || key !== regionKey(regionRef.current)) return;'), true);
  // بلا منطقة موثوقة: لا جلب بلا فلترة.
  assert.equal(SHEET_SOURCE.includes("if (!query.governorateId) {"), true);
});

// ——— 19) عدم تسريب إحداثيات المستخدمين الآخرين ———

test('لا إحداثيات ولا مسافات ولا تمرير إحداثيات بحث من العميل', () => {
  const rpcBlock = MIGRATION_SOURCE.slice(
    MIGRATION_SOURCE.indexOf('create or replace function public.aani_nearby_people_by_location'),
    MIGRATION_SOURCE.indexOf('-- 10) تحقق ختامي'),
  );
  assert.equal(rpcBlock.includes('p_latitude'), false, 'الدالة لا تقبل إحداثيات من العميل');
  assert.equal(/^\s+latitude (double precision|numeric)/m.test(rpcBlock), false);
  assert.equal(rpcBlock.includes('distance_meters as distance_meters'), true, 'المسافة للترتيب فقط');
  const returnsBlock = rpcBlock.slice(rpcBlock.indexOf('returns table ('), rpcBlock.indexOf('language plpgsql'));
  assert.equal(returnsBlock.includes('latitude'), false);
  assert.equal(returnsBlock.includes('longitude'), false);
  assert.equal(returnsBlock.includes('distance'), false);
  assert.equal(MIGRATION_SOURCE.includes('grant execute on function public.aani_nearby_people_by_location'), true);
  assert.equal(MIGRATION_SOURCE.includes('revoke all on function public.aani_nearby_people_by_location'), true);
});

// ——— 20) العدّاد بالأرقام العربية وأسماء المناطق ———

test('العدّاد عربي واسم المنطقة أدق مستوى موثوق', () => {
  assert.equal(toArabicDigits(12), '١٢');
  assert.equal(peopleCountLabel(0), 'لا أحد');
  assert.equal(peopleCountLabel(1), 'شخص واحد');
  assert.equal(peopleCountLabel(2), 'شخصان');
  assert.equal(peopleCountLabel(3), '٣ أشخاص');
  assert.equal(peopleCountLabel(15), '١٥ شخصاً');

  assert.equal(areaLabel(regionForDistrict(govBaghdad, distKarkh)), 'الكرخ');
  assert.equal(areaLabel(regionForGovernorate(govAnbar)), 'الأنبار');
  // الموقع العام محافظة: القضاء المحفوظ لا يضيّق اسم المنطقة العامة.
  assert.equal(areaLabel(governorateOnlyRegion(regionForDistrict(govBaghdad, distKarkh))), 'بغداد');

  // كبسولة الشخص: أدق مستوى متوفر له وحده، بلا خلط مستويات.
  assert.equal(personAreaLabel({ sub_district_name_ar: 'المنصور', district_name_ar: 'الكرخ', governorate_name_ar: 'بغداد' }), 'المنصور');
  assert.equal(personAreaLabel({ sub_district_name_ar: null, district_name_ar: 'الكرخ', governorate_name_ar: 'بغداد' }), 'الكرخ');
  assert.equal(personAreaLabel({ sub_district_name_ar: null, district_name_ar: null, governorate_name_ar: 'بغداد' }), 'بغداد');
  assert.equal(personAreaLabel(null), '');
});

// ——— 21) الترحيل لا يمسّ جداول أخرى ولا يعيد إنشاء ما هو قائم ———

test('الترحيل مستقل: لا يمسّ profiles ولا بلاغات ولا صلاحيات', () => {
  assert.equal(MIGRATION_SOURCE.includes('alter table public.profiles'), false);
  assert.equal(MIGRATION_SOURCE.includes('reports'), false);
  assert.equal(MIGRATION_SOURCE.includes('aani_admin_default_permissions'), false);
  assert.equal(MIGRATION_SOURCE.includes('create table'), false, 'لا جداول جديدة — استكمال بيانات ودوال فقط');
  assert.equal(MIGRATION_SOURCE.includes('drop function if exists public.aani_upsert_nearby_location'), true);
  assert.equal(MIGRATION_SOURCE.includes('create or replace function public.aani_resolve_admin_division'), true);
});

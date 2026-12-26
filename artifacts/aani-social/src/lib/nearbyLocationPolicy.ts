/**
 * منطق «الأشخاص القريبون» الصرف: حداثة الموقع، تنقّل التقسيم الإداري،
 * البحث العربي، وأسماء المناطق المعروضة.
 *
 * لا شبكة ولا Supabase هنا: كل ما يمكن اختباره بلا متصفح يُختبر هنا،
 * والمكوّن يستدعي هذه الدوال فقط.
 */

import type { AdminDivision, NearbyCoords, NearbyPerson, NearbyRegion } from '@/lib/nearbyLocation';
import { LOCATION_SERVICE_DISABLED_MESSAGE } from '@/lib/nearbyLocationFlow';

/* ------------------------------------------------------------------ */
/* حداثة الموقع: متى نطلب موقعاً فعلياً بدل الاعتماد على المحفوظ؟        */
/* ------------------------------------------------------------------ */

/**
 * عمر أقصى للموقع المحفوظ: بعده يُعدّ قديماً ويُطلب موقع فعلي جديد.
 * 6 ساعات: تكفي لجلسة استخدام كاملة، وتمنع عرض منطقة مغادرة صباحاً.
 */
export const LOCATION_FRESH_MS = 6 * 60 * 60 * 1000;

/**
 * أقصى دقة مقبولة (متر) للموقع المحفوظ. قراءة Wi-Fi/شبكة بلا GPS قد
 * تعطي كيلومترات؛ نعتبرها غير موثوقة ونطلب قراءة GPS جديدة.
 *
 * الدقة المجهولة (null أو غائبة أو غير صالحة) لا تُعدّ دقيقة أبداً: قراءة
 * قديمة لا تعرف جهازها لا تصلح أساساً لموقع «حديث» (fail-closed).
 */
export const LOCATION_MAX_ACCURACY_M = 5000;

/** جزء الموقع المحفوظ الذي يُفحص: الإحداثيات قد تغيب في الكاش القديم. */
export type SavedLocationLike = {
  latitude?: number | null;
  longitude?: number | null;
  accuracy?: number | null;
  timestamp?: number | null;
};

export type LocationFreshness = 'missing' | 'stale' | 'imprecise' | 'fresh';

/**
 * تصنيف الموقع المحفوظ. لا يُعدّ الموقع حديثاً لمجرد وجوده في الكاش:
 * العمر والدقة يُفحصان صراحةً، والدقة المجهولة تُرفض كما تُرفض
 * غير الدقيقة — لا تُقبل «حديثاً» بلا دقة معروفة.
 */
export function locationFreshness(
  saved: SavedLocationLike | null | undefined,
  now: number = Date.now(),
): LocationFreshness {
  if (!saved || !Number.isFinite(saved.latitude) || !Number.isFinite(saved.longitude)) {
    return 'missing';
  }
  const capturedAt = typeof saved.timestamp === 'number' && Number.isFinite(saved.timestamp)
    ? saved.timestamp
    : 0;
  if (!capturedAt || now - capturedAt > LOCATION_FRESH_MS || capturedAt > now + 60_000) {
    return 'stale';
  }
  // دقة مجهولة أو غير صالحة (null / غائبة / ≤0) = غير دقيقة.
  const accuracy =
    typeof saved.accuracy === 'number' && Number.isFinite(saved.accuracy) && saved.accuracy > 0
      ? saved.accuracy
      : null;
  if (accuracy === null || accuracy > LOCATION_MAX_ACCURACY_M) {
    return 'imprecise';
  }
  return 'fresh';
}

/** هل يلزم طلب موقع فعلي تلقائياً عند فتح الشاشة؟ */
export function shouldAutoLocate(
  saved: SavedLocationLike | null | undefined,
  now: number = Date.now(),
): boolean {
  return locationFreshness(saved, now) !== 'fresh';
}

/* ------------------------------------------------------------------ */
/* التقسيم الإداري: المستويات والتنقّل                                  */
/* ------------------------------------------------------------------ */

export type DivisionLevel = 'governorate' | 'district' | 'sub_district';

export const EMPTY_REGION: NearbyRegion = { governorate: null, district: null, subDistrict: null };

/** أعمق مستوى محدد فعلاً (مع حفظ التسلسل: ناحية بلا قضاء لا تُعد مستوى). */
export function regionLevel(region: NearbyRegion | null): DivisionLevel | null {
  if (!region) return null;
  if (region.governorate && region.district && region.subDistrict) return 'sub_district';
  if (region.governorate && region.district) return 'district';
  if (region.governorate) return 'governorate';
  return null;
}

/**
 * اسم المنطقة المعروض: أدق مستوى موثوق متوفر — الناحية ثم القضاء ثم
 * المحافظة. لا يُدمج مستويان في اسم واحد (لا «الناحية، القضاء»).
 */
export function areaLabel(region: NearbyRegion | null): string {
  if (!region) return '';
  if (region.governorate && region.district && region.subDistrict) return region.subDistrict.nameAr;
  if (region.governorate && region.district) return region.district.nameAr;
  if (region.governorate) return region.governorate.nameAr;
  return '';
}

/** اسم منطقة شخص آخر: أدق مستوى محفوظ له، بلا خلط مستويات أو أشخاص. */
export function personAreaLabel(person: NearbyPerson | null | undefined): string {
  if (!person) return '';
  return (
    person.sub_district_name_ar
    || person.district_name_ar
    || person.governorate_name_ar
    || ''
  );
}

/** مسار التسلسل الإداري للعرض (من الأعلى للأدق). */
export function regionPath(region: NearbyRegion | null): Array<{ level: DivisionLevel; label: string }> {
  const path: Array<{ level: DivisionLevel; label: string }> = [];
  if (!region?.governorate) return path;
  path.push({ level: 'governorate', label: region.governorate.nameAr });
  if (region.district) path.push({ level: 'district', label: region.district.nameAr });
  if (region.district && region.subDistrict) {
    path.push({ level: 'sub_district', label: region.subDistrict.nameAr });
  }
  return path;
}

/** الرجوع مستوى واحداً للأعلى (ناحية → قضاء → محافظة → لا شيء). */
export function parentRegion(region: NearbyRegion | null): NearbyRegion {
  if (!region?.governorate) return EMPTY_REGION;
  if (region.district && region.subDistrict) {
    return { governorate: region.governorate, district: region.district, subDistrict: null };
  }
  if (region.district) {
    return { governorate: region.governorate, district: null, subDistrict: null };
  }
  return EMPTY_REGION;
}

/** هل يمكن الرجوع للأعلى من هذه المنطقة؟ */
export function canGoUp(region: NearbyRegion | null): boolean {
  return regionLevel(region) !== null;
}

/** اختيار «كل المحافظة»: المحافظة وحدها بلا قضاء. */
export function regionForGovernorate(governorate: AdminDivision): NearbyRegion {
  return { governorate, district: null, subDistrict: null };
}

/** اختيار «كل القضاء»: القضاء تابع لمحافظته. */
export function regionForDistrict(
  governorate: AdminDivision | null,
  district: AdminDivision | null,
): NearbyRegion {
  if (!governorate || !district) return EMPTY_REGION;
  return { governorate, district, subDistrict: null };
}

/** اختيار الناحية: تابعة لقضاء تابع لمحافظة (التسلسل إلزامي). */
export function regionForSubDistrict(
  governorate: AdminDivision | null,
  district: AdminDivision | null,
  subDistrict: AdminDivision | null,
): NearbyRegion {
  if (!governorate || !district || !subDistrict) return EMPTY_REGION;
  return { governorate, district, subDistrict };
}

/**
 * مفتاح ثابت للمنطقة يُستخدم لمنع عرض نتائج قديمة بعد تغيير الاختيار.
 * يعتمد على المعرفات لا الأسماء.
 */
export function regionKey(region: NearbyRegion | null): string {
  if (!region?.governorate) return 'none';
  return [
    region.governorate.id,
    region.district?.id ?? '-',
    region.district && region.subDistrict ? region.subDistrict.id : '-',
  ].join('/');
}

/** معاملات جلب القائمة: المعرفات الفعلية فقط، بلا أسماء نصية. */
export function regionQuery(region: NearbyRegion | null): {
  governorateId: string | null;
  districtId: string | null;
  subDistrictId: string | null;
} {
  if (!region?.governorate) return { governorateId: null, districtId: null, subDistrictId: null };
  return {
    governorateId: region.governorate.id,
    districtId: region.district?.id ?? null,
    subDistrictId: region.district ? (region.subDistrict?.id ?? null) : null,
  };
}

/* ------------------------------------------------------------------ */
/* اختيار الموقع: المحافظة هي الموقع العام، والقضاء اختيار أدق           */
/* ------------------------------------------------------------------ */

/** وضع واجهة اختيار الموقع: قائمة المحافظات أو أقضية محافظة محددة. */
export type LocationPickerMode = 'governorate' | 'district';

export type LocationPickerView = {
  mode: LocationPickerMode;
  governorate: AdminDivision | null;
};

/** جذر الواجهة: المحافظات العراقية الـ19 بلا محافظة مختارة. */
export const LOCATION_PICKER_ROOT: LocationPickerView = {
  mode: 'governorate',
  governorate: null,
};

/**
 * الموقع العام: المحافظة وحدها. «المثنى» تعني جميع مناطق المثنى، ولا يُعتمد
 * قضاء أو ناحية موقعاً عاماً في هذه الشاشة.
 */
export function generalRegion(governorate: AdminDivision | null | undefined): NearbyRegion {
  return governorate ? regionForGovernorate(governorate) : EMPTY_REGION;
}

/** يُسقط أي مستوى أدنى من المحافظة (قضاء/ناحية): العام محافظة وحدها. */
export function governorateOnlyRegion(region: NearbyRegion | null | undefined): NearbyRegion {
  return generalRegion(region?.governorate ?? null);
}

/** فتح الواجهة: أقضية المحافظة الحالية إن عُرفت، وإلا المحافظات الـ19. */
export function pickerViewForRegion(region: NearbyRegion | null | undefined): LocationPickerView {
  if (region?.governorate) return { mode: 'district', governorate: region.governorate };
  return LOCATION_PICKER_ROOT;
}

/** اختيار محافظة: تُعرض أقضيتها وحدها، بلا تحديد بعد. */
export function pickerAfterGovernorate(governorate: AdminDivision): LocationPickerView {
  return { mode: 'district', governorate };
}

/** الرجوع من الأقضية إلى المحافظات الـ19. */
export function pickerParentView(): LocationPickerView {
  return LOCATION_PICKER_ROOT;
}

/** عنوان الواجهة: المحافظات أو الأقضية. */
export function pickerTitle(view: LocationPickerView): string {
  return view.mode === 'district' ? 'الأقضية' : 'المحافظات';
}

/** اسم الزر: «كل المحافظة» يعيد المحافظة كاملة. لا زر في قائمة المحافظات. */
export function pickerAllLabel(view: LocationPickerView): string {
  return view.mode === 'district' && view.governorate ? `كل ${view.governorate.nameAr}` : '';
}

/** منطقة «كل المحافظة»: المحافظة وحدها بلا قضاء. */
export function pickerAllRegion(view: LocationPickerView): NearbyRegion {
  return generalRegion(view.governorate);
}

/**
 * منطقة إعادة تعيين الموقع: المحافظة من الصف المحفوظ أولاً، وإلا من دالة
 * التحديد — ولا يُعتمد أي مستوى أدنى منها.
 */
export function resetGeneralRegion(
  ...regions: Array<NearbyRegion | null | undefined>
): NearbyRegion {
  for (const region of regions) {
    if (region?.governorate) return generalRegion(region.governorate);
  }
  return EMPTY_REGION;
}

/**
 * حالة الظهور المعروضة: قيمة منطقية من الملف وحدها تُعتمد. الغياب المؤقت
 * (ملف لم يكتمل تحميله) لا يُطفئ الظهور ولا يستبدل الحالة السابقة.
 */
export function resolveNearbyVisible(profileValue: unknown, previous: boolean): boolean {
  return typeof profileValue === 'boolean' ? profileValue : previous;
}

/* ------------------------------------------------------------------ */
/* البحث العربي                                                        */
/* ------------------------------------------------------------------ */

const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;

/**
 * تطبيع عربي للبحث: إزالة التشكيل والتطويل، وتوحيد الألف والهمزة والياء
 * والتاء المربوطة، وتوحيد المسافات. فيجد «الكرخ» بـ«كرخ» و«الكرخ» و«الكَرخ».
 */
export function normalizeArabic(input: string): string {
  return (input || '')
    .normalize('NFKC')
    .replace(TASHKEEL, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** فلترة قائمة تقسيمات بالبحث في المستوى الحالي (عربي أو إنجليزي). */
export function filterDivisions(
  items: readonly AdminDivision[],
  query: string,
): AdminDivision[] {
  const needle = normalizeArabic(query);
  if (!needle) return [...items];
  return items.filter((item) => {
    if (normalizeArabic(item.nameAr).includes(needle)) return true;
    const english = normalizeArabic(item.nameEn ?? '');
    return Boolean(english) && english.includes(needle);
  });
}

/* ------------------------------------------------------------------ */
/* أرقام عربية                                                        */
/* ------------------------------------------------------------------ */

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'] as const;

/** يحوّل الأرقام إلى أرقام عربية (٠١٢…) بلا اعتماد على دعم Intl في البيئة. */
export function toArabicDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit);
}

/** عدّاد الأشخاص: «٣ أشخاص» / «شخص واحد» / «لا أحد». */
export function peopleCountLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return 'لا أحد';
  if (count === 1) return 'شخص واحد';
  if (count === 2) return 'شخصان';
  if (count <= 10) return `${toArabicDigits(count)} أشخاص`;
  return `${toArabicDigits(count)} شخصاً`;
}

/* ------------------------------------------------------------------ */
/* حالات شاشة الموقع                                                  */
/* ------------------------------------------------------------------ */

export type NearbyPhase = 'idle' | 'locating' | 'located' | 'service-disabled' | 'denied' | 'failed' | 'unsupported';

export const UNSUPPORTED_MESSAGE =
  'هذا المتصفح لا يدعم تحديد الموقع. اختر منطقتك يدوياً.';
export const LOCATING_HINT = 'جارٍ تحديد موقعك…';

/** نص الحالة تحت الرأس: لا يترك الشاشة في انتظار بلا نهاية. */
export function phaseMessage(phase: NearbyPhase, error: string): string {
  switch (phase) {
    case 'locating':
      return LOCATING_HINT;
    case 'service-disabled':
      return error || LOCATION_SERVICE_DISABLED_MESSAGE;
    case 'denied':
    case 'failed':
      return error || 'تعذر تحديد موقعك. اختر منطقتك يدوياً.';
    case 'unsupported':
      return UNSUPPORTED_MESSAGE;
    case 'idle':
      return 'جارٍ تجهيز الموقع…';
    default:
      return '';
  }
}

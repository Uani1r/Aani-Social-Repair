/**
 * عمليات موقع الأشخاص القريبين المستقلة عن الملف الشخصي (profiles).
 *
 * جميع عمليات القراءة/الكتابة تمر عبر دوال RPC آمنة على الخادم:
 *   - aani_upsert_nearby_location   → حفظ موقع المستخدم الخاص به فقط
 *   - aani_my_nearby_location       → قراءة آخر موقع محفوظ للمستخدم الخاص
 *   - aani_resolve_admin_division   → تحديد المحافظة/القضاء/الناحية من الإحداثيات
 *   - aani_nearby_people_by_location → الأشخاص القريبين مع تصفية إدارية
 *
 * لا يُقرأ profiles.city/location ولا يُكتب فيها هنا. الموقع مصدر مستقل تمامًا.
 */

import { supabase, supabaseConfigured } from '@/lib/supabase';

export type NearbyLocationStatus =
  | 'idle'
  | 'requesting'      // يُطلب إذن الموقع من النظام
  | 'locating'        // جاري الحصول على الإحداثيات
  | 'located'         // الموقع محدد ومحفوظ
  | 'failed'          // تعذر تحديد الموقع (غPS/شبكة)
  | 'denied';         // رفض المستخدم الإذن

export type AdminDivision = {
  id: string;
  nameAr: string;
  nameEn?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

export type NearbyRegion = {
  governorate: AdminDivision | null;
  district: AdminDivision | null;
  subDistrict: AdminDivision | null;
};

export type NearbyCoords = {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  timestamp: number;
};

export type NearbyPerson = {
  id: string;
  username: string;
  full_name: string;
  display_name?: string | null;
  avatar_url?: string | null;
  governorate_name_ar?: string | null;
  district_name_ar?: string | null;
  sub_district_name_ar?: string | null;
  is_verified?: boolean;
};

/** اسم المنطقة المطبقة للعرض (أعمق مستوى مختار). */
export function regionDisplayName(region: NearbyRegion | null): string {
  if (!region) return '';
  if (region.subDistrict) return region.subDistrict.nameAr;
  if (region.district) return region.district.nameAr;
  if (region.governorate) return region.governorate.nameAr;
  return '';
}

/** مفتاح الكاش المحلي لآخر منطقة/موقع معروف لكل حساب. */
const REGION_CACHE_PREFIX = 'aani_nearby_region_';

export function regionCacheKey(userId: string): string {
  return `${REGION_CACHE_PREFIX}${userId}`;
}

export type CachedRegion = NearbyRegion &
  Partial<NearbyCoords> & { capturedAt?: string | null };

/** taraf المتصفح/Node: يعيد localStorage إن توفّر، وإلا null. */
function localStorageAvailable(): Storage | null {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof globalThis !== 'undefined' && (globalThis as unknown as { localStorage?: Storage }).localStorage) {
    return (globalThis as unknown as { localStorage: Storage }).localStorage;
  }
  return null;
}

export function readCachedRegion(userId: string): CachedRegion | null {
  const storage = localStorageAvailable();
  if (!storage) return null;
  try {
    const raw = storage.getItem(regionCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRegion | null;
    return parsed || null;
  } catch {
    return null;
  }
}

export function writeCachedRegion(userId: string, value: CachedRegion | null): void {
  const storage = localStorageAvailable();
  if (!storage) return;
  try {
    const key = regionCacheKey(userId);
    if (value) storage.setItem(key, JSON.stringify(value));
    else storage.removeItem(key);
  } catch {
    /* التخزين المحلي اختياري — لا يفشل الشاشة */
  }
}

/** طلب إذن الموقع والحصول على الإحداثية الفعلية. */
export async function requestCurrentLocation(): Promise<NearbyCoords> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error(' Geolocation غير مدعوم في هذا المتصفح/النظام.');
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy ?? null,
          timestamp: pos.timestamp,
        });
      },
      (err) => {
        let message = 'تعذر تحديد الموقع.';
        switch (err.code) {
          case err.PERMISSION_DENIED:
            message = 'تم رفض إذن الوصول إلى الموقع.';
            break;
          case err.POSITION_UNAVAILABLE:
            message = 'الموقع غير متاح حالياً.';
            break;
          case err.TIMEOUT:
            message = 'انتهت مهلة تحديد الموقع.';
            break;
        }
        reject(new Error(message));
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

/**
 * حفظ موقع المستخدم الخاص (المصدر المستقل عن الملف الشخصي).
 *
 * الخادم هو من يحدد التقسيم الإداري من الإحداثيات (لا يُقبل قسم من العميل)،
 * ويعيده هنا ليُعرض فوراً بدل انتظار قراءة لاحقة. المعاملات الإدارية تبقى
 * في التوقيع للتوافق فقط، ولا يعتمد عليها الخادم.
 */
export async function saveMyLocation(params: {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}): Promise<{ region: NearbyRegion | null; error: string | null }> {
  if (!supabaseConfigured) {
    return { region: null, error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase.rpc('aani_upsert_nearby_location', {
    p_latitude: params.latitude,
    p_longitude: params.longitude,
    p_accuracy: params.accuracy ?? null,
  });

  if (error) return { region: null, error: error.message ?? 'فشل حفظ الموقع.' };

  const row = (Array.isArray(data) ? data[0] : data) as
    | { governorate_id?: string | null; district_id?: string | null; sub_district_id?: string | null }
    | null;

  // الدالة القديمة كانت void: بلا صف يُعاد null ويُقرأ التقسيم من الـRPC.
  if (!row) return { region: null, error: null };

  const region = await divisionNamesFor({
    governorateId: row.governorate_id ?? null,
    districtId: row.district_id ?? null,
    subDistrictId: row.sub_district_id ?? null,
  });

  return { region, error: null };
}

/**
 * نتيجة حفظ مفتاح الظهور: لا نجاح إلا بصف أعاده الخادم بقيمة مطابقة
 * للمطلوب. الخطأ أو الصف الغائب أو القيمة المختلفة فشل، فتُعاد حالة المفتاح
 * السابقة ولا يُحدَّث الملف المحلي.
 */
export function interpretVisibilitySave(params: {
  error: { message?: string | null } | null;
  row: { id?: string | null; is_nearby_visible?: boolean | null } | null;
  expected: boolean;
}): { ok: boolean; error: string | null } {
  if (params.error) {
    return { ok: false, error: params.error.message || 'فشل حفظ مفتاح الظهور.' };
  }
  const row = params.row;
  if (!row || !row.id || typeof row.is_nearby_visible !== 'boolean') {
    return { ok: false, error: 'لم يؤكد الخادم حفظ مفتاح الظهور.' };
  }
  if (row.is_nearby_visible !== params.expected) {
    return { ok: false, error: 'لم يطابق الخادم قيمة مفتاح الظهور المطلوبة.' };
  }
  return { ok: true, error: null };
}

/**
 * حفظ مفتاح الظهور: update ثم إعادة الصف المحدَّث وحده (select ثم maybeSingle).
 * لا يُستدعى تحديث الملف المحلي قبل تأكيد الحفظ من الخادم.
 */
export async function saveNearbyVisibility(
  userId: string,
  visible: boolean,
): Promise<{ ok: boolean; error: string | null }> {
  if (!supabaseConfigured) {
    return { ok: false, error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }
  if (!userId) return { ok: false, error: 'تعذر تحديد الحساب.' };

  const { data, error } = await supabase
    .from('profiles')
    .update({ is_nearby_visible: visible })
    .eq('id', userId)
    .select('id,is_nearby_visible')
    .maybeSingle();

  return interpretVisibilitySave({ error, row: data, expected: visible });
}

/**
 * أسماء التقسيم لمعرفات محفوظة: تُقرأ من جداول البيانات المرجعية (قراءة
 * للمصادقين) بلا أي RPC إضافي. التسلسل محفوظ: قضاء بلا محافظة أو ناحية
 * بلا قضاء لا يُعرض.
 */
export async function divisionNamesFor(ids: {
  governorateId: string | null;
  districtId: string | null;
  subDistrictId: string | null;
}): Promise<NearbyRegion> {
  if (!supabaseConfigured || !ids.governorateId) {
    return { governorate: null, district: null, subDistrict: null };
  }

  const { data: gov } = await supabase
    .from('iq_governorates')
    .select('id, name_ar, name_en')
    .eq('id', ids.governorateId)
    .maybeSingle();
  if (!gov) return { governorate: null, district: null, subDistrict: null };

  const governorate: AdminDivision = { id: gov.id, nameAr: gov.name_ar, nameEn: gov.name_en ?? undefined };

  if (!ids.districtId) return { governorate, district: null, subDistrict: null };

  const { data: dist } = await supabase
    .from('iq_districts')
    .select('id, name_ar, name_en, governorate_id')
    .eq('id', ids.districtId)
    .maybeSingle();
  // قضاء لا يتبع المحافظة المحفوظة لا يُعرض (تسلسل إداري سليم فقط).
  if (!dist || dist.governorate_id !== ids.governorateId) {
    return { governorate, district: null, subDistrict: null };
  }
  const district: AdminDivision = { id: dist.id, nameAr: dist.name_ar, nameEn: dist.name_en ?? undefined };

  if (!ids.subDistrictId) return { governorate, district, subDistrict: null };

  const { data: sub } = await supabase
    .from('iq_sub_districts')
    .select('id, name_ar, name_en, district_id')
    .eq('id', ids.subDistrictId)
    .maybeSingle();
  if (!sub || sub.district_id !== ids.districtId) {
    return { governorate, district, subDistrict: null };
  }

  return {
    governorate,
    district,
    subDistrict: { id: sub.id, nameAr: sub.name_ar, nameEn: sub.name_en ?? undefined },
  };
}

/** قراءة موقع المستدعي وتقسيمه المحفوظين (صفّه وحده عبر RLS). */
export async function getMyLocationState(): Promise<{
  coords: NearbyCoords | null;
  regionIds: { governorateId: string | null; districtId: string | null; subDistrictId: string | null };
  error: string | null;
}> {
  const empty = { governorateId: null, districtId: null, subDistrictId: null };
  if (!supabaseConfigured) {
    return { coords: null, regionIds: empty, error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase
    .from('user_nearby_locations')
    .select('latitude, longitude, accuracy, captured_at, governorate_id, district_id, sub_district_id')
    .maybeSingle();

  if (error) return { coords: null, regionIds: empty, error: error.message ?? 'فشل قراءة الموقع.' };
  if (!data || data.latitude == null || data.longitude == null) {
    return { coords: null, regionIds: empty, error: null };
  }

  return {
    coords: {
      latitude: data.latitude,
      longitude: data.longitude,
      accuracy: data.accuracy ?? null,
      timestamp: data.captured_at ? new Date(data.captured_at).getTime() : 0,
    },
    regionIds: {
      governorateId: data.governorate_id ?? null,
      districtId: data.district_id ?? null,
      subDistrictId: data.sub_district_id ?? null,
    },
    error: null,
  };
}

/** تحديد المحافظة/القضاء/الناحية من الإحداثيات. */
export async function resolveAdminDivision(
  latitude: number,
  longitude: number,
): Promise<{ data: NearbyRegion | null; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: null, error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase.rpc('aani_resolve_admin_division', {
    p_latitude: latitude,
    p_longitude: longitude,
  });
  if (error) return { data: null, error: error.message ?? 'فشل تحديد المنطقة.' };

  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        governorate_id?: string | null;
        governorate_name_ar?: string | null;
        district_id?: string | null;
        district_name_ar?: string | null;
        sub_district_id?: string | null;
        sub_district_name_ar?: string | null;
      }
    | null;

  if (!row) return { data: null, error: null };

  return {
    data: {
      governorate: row.governorate_id && row.governorate_name_ar
        ? { id: row.governorate_id, nameAr: row.governorate_name_ar, latitude: undefined, longitude: undefined }
        : null,
      district: row.district_id && row.district_name_ar
        ? { id: row.district_id, nameAr: row.district_name_ar, latitude: undefined, longitude: undefined }
        : null,
      subDistrict: row.sub_district_id && row.sub_district_name_ar
        ? { id: row.sub_district_id, nameAr: row.sub_district_name_ar, latitude: undefined, longitude: undefined }
        : null,
    },
    error: null,
  };
}

/** جلب الأشخاص القريبين بناءً على موقع المستدعي المحفوظ على الخادم والمستوى الإداري المختار. */
export async function fetchNearbyPeople(params: {
  governorateId?: string | null;
  districtId?: string | null;
  subDistrictId?: string | null;
  limit?: number;
}): Promise<{ data: NearbyPerson[]; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: [], error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase.rpc('aani_nearby_people_by_location', {
    p_governorate_id: params.governorateId ?? null,
    p_district_id: params.districtId ?? null,
    p_sub_district_id: params.subDistrictId ?? null,
    p_limit: params.limit ?? 50,
  });
  if (error) return { data: [], error: error.message ?? 'فشل تحميل الأشخاص القريبين.' };

  const rows = (Array.isArray(data) ? data : []) as Array<{
    id: string;
    username: string;
    full_name: string;
    display_name?: string | null;
    avatar_url?: string | null;
    governorate_name_ar?: string | null;
    district_name_ar?: string | null;
    sub_district_name_ar?: string | null;
    is_verified?: boolean;
  }>;

  const verifiedIds = rows.map(person => person?.id).filter((id): id is string => typeof id === 'string' && Boolean(id));
  if (verifiedIds.length > 0) {
    const { data: verificationRows } = await supabase
      .from('profiles')
      .select('id, is_verified')
      .in('id', verifiedIds);
    const verificationById = new Map<string, boolean>();
    (Array.isArray(verificationRows) ? verificationRows : []).forEach(row => {
      const record = row as { id?: unknown; is_verified?: unknown };
      if (typeof record.id === 'string') verificationById.set(record.id, record.is_verified === true);
    });
    rows.forEach(person => {
      if (person && typeof person.id === 'string') {
        person.is_verified = verificationById.get(person.id) === true;
      }
    });
  }

  return {
    data: rows.filter((person) => Boolean(person?.id)),
    error: null,
  };
}

/** جميع المحافظات (للشريط العلوي والتنقل اليدوي). */
export async function fetchGovernorates(): Promise<{ data: AdminDivision[]; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: [], error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase
    .from('iq_governorates')
    .select('id, name_ar, name_en, latitude, longitude')
    .order('name_ar');
  if (error) return { data: [], error: error.message ?? 'فشل تحميل المحافظات.' };

  return {
    data: (data || []).map((g) => ({
      id: g.id,
      nameAr: g.name_ar,
      nameEn: g.name_en ?? undefined,
      latitude: g.latitude ?? undefined,
      longitude: g.longitude ?? undefined,
    })),
    error: null,
  };
}

/** أقضية محافظة معينة. */
export async function fetchDistricts(governorateId: string): Promise<{ data: AdminDivision[]; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: [], error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase
    .from('iq_districts')
    .select('id, name_ar, name_en, latitude, longitude')
    .eq('governorate_id', governorateId)
    .order('name_ar');
  if (error) return { data: [], error: error.message ?? 'فشل تحميل الأقضية.' };

  return {
    data: (data || []).map((d) => ({
      id: d.id,
      nameAr: d.name_ar,
      nameEn: d.name_en ?? undefined,
      latitude: d.latitude ?? undefined,
      longitude: d.longitude ?? undefined,
    })),
    error: null,
  };
}

/** نواحي قضاء معين. */
export async function fetchSubDistricts(districtId: string): Promise<{ data: AdminDivision[]; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: [], error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase
    .from('iq_sub_districts')
    .select('id, name_ar, name_en, latitude, longitude')
    .eq('district_id', districtId)
    .order('name_ar');
  if (error) return { data: [], error: error.message ?? 'فشل تحميل النواحي.' };

  return {
    data: (data || []).map((s) => ({
      id: s.id,
      nameAr: s.name_ar,
      nameEn: s.name_en ?? undefined,
      latitude: s.latitude ?? undefined,
      longitude: s.longitude ?? undefined,
    })),
    error: null,
  };
}

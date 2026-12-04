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
  distance_meters?: number | null;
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

/** حفظ موقع المستخدم الخاص (المصدر المستقل عن الملف الشخصي). */
export async function saveMyLocation(params: {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  governorateId?: string | null;
  districtId?: string | null;
  subDistrictId?: string | null;
}): Promise<{ error: string | null }> {
  if (!supabaseConfigured) {
    return { error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { error } = await supabase.rpc('aani_upsert_nearby_location', {
    p_latitude: params.latitude,
    p_longitude: params.longitude,
    p_accuracy: params.accuracy ?? null,
    p_governorate_id: params.governorateId ?? null,
    p_district_id: params.districtId ?? null,
    p_sub_district_id: params.subDistrictId ?? null,
  });

  if (error) return { error: error.message ?? 'فشل حفظ الموقع.' };
  return { error: null };
}

/** قراءة آخر موقع محفوظ للمستخدم الخاص. */
export async function getMyLocation(): Promise<{ data: NearbyCoords | null; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: null, error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase.rpc('aani_my_nearby_location');
  if (error) return { data: null, error: error.message ?? 'فشل قراءة الموقع.' };

  const row = (Array.isArray(data) ? data[0] : data) as
    | { latitude?: number | null; longitude?: number | null; accuracy?: number | null; captured_at?: string | null }
    | null;

  if (!row || row.latitude == null || row.longitude == null) {
    return { data: null, error: null };
  }

  return {
    data: {
      latitude: row.latitude,
      longitude: row.longitude,
      accuracy: row.accuracy ?? null,
      timestamp: row.captured_at ? new Date(row.captured_at).getTime() : Date.now(),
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
        distance_meters?: number | null;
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

/** جلب الأشخاص القريبين بناءً على الموقع الفعلي والمستوى الإداري المختار. */
export async function fetchNearbyPeople(params: {
  latitude?: number | null;
  longitude?: number | null;
  governorateId?: string | null;
  districtId?: string | null;
  subDistrictId?: string | null;
  limit?: number;
}): Promise<{ data: NearbyPerson[]; error: string | null }> {
  if (!supabaseConfigured) {
    return { data: [], error: 'إعدادات الاتصال بقاعدة البيانات غير مكتملة.' };
  }

  const { data, error } = await supabase.rpc('aani_nearby_people_by_location', {
    p_latitude: params.latitude ?? null,
    p_longitude: params.longitude ?? null,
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
    distance_meters?: number | null;
  }>;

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

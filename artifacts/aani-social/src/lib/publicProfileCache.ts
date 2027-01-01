import type { Profile } from '@/lib/types';
/**
 * كاش الملف الشخصي العام داخل الذاكرة فقط.
 *
 * المفتاح مركب من viewerUserId وprofileUserId حتى لا تُستخدم
 * نسخة جرى تحميلها لمشاهد آخر.
 *
 * لا تُخزّن هذه الوحدة أي بيانات خاصة أو شرطية أو أمنية،
 * ولا تُعدّ مصدراً موثوقاً للصلاحيات أو حالة التوثيق.
 */
export const PUBLIC_PROFILE_CACHE_FRESH_TTL_MS = 30_000;
export const PUBLIC_PROFILE_CACHE_STALE_TTL_MS = 5 * 60_000;
export const PUBLIC_PROFILE_CACHE_MAX_ENTRIES = 200;
/**
 * قائمة سماح صريحة للحقول العامة فقط.
 *
 * لا تضف:
 * is_verified
 * city / location / birth_date / job
 * website / phone_number / founder_number
 * notification_settings / appearance_preference
 * language_preference / hd_uploads / data_saver
 * font_preference / fcm_token
 * is_deactivated / is_nearby_visible
 *
 * updated_at غير موجود في Profile المعرّف حالياً؛ لذلك لا تستخدم
 * satisfies أو قيد keyof Profile على هذه القائمة.
 */
const PUBLIC_PROFILE_CACHE_FIELDS = [
  'id',
  'username',
  'full_name',
  'display_name',
  'avatar_url',
  'cover_url',
  'cover_position_x',
  'cover_position_y',
  'bio',
  'gender',
  'is_private',
  'show_city',
  'show_job',
  'show_birth_date',
  'show_post_views',
  'show_phone',
  'show_website',
  'show_founder_number',
  'created_at',
  'updated_at',
] as const;
export type CachedPublicProfile =
  Pick<Profile, 'id' | 'username'> &
  Partial<Pick<
    Profile,
    | 'full_name'
    | 'display_name'
    | 'avatar_url'
    | 'cover_url'
    | 'cover_position_x'
    | 'cover_position_y'
    | 'bio'
    | 'gender'
    | 'is_private'
    | 'show_city'
    | 'show_job'
    | 'show_birth_date'
    | 'show_post_views'
    | 'show_phone'
    | 'show_website'
    | 'show_founder_number'
    | 'created_at'
  >> & {
    updated_at?: string | null;
  };
export type PublicProfileCacheInput =
  Partial<Profile> &
  Pick<Profile, 'id' | 'username'> & {
    updated_at?: string | null;
  };
type PublicProfileCacheEntry = {
  viewerUserId: string;
  profileUserId: string;
  profile: CachedPublicProfile;
  cachedAt: number;
  invalidated: boolean;
};
export type PublicProfileCacheRead =
  | {
      status: 'Fresh';
      profile: CachedPublicProfile;
      cachedAt: number;
    }
  | {
      status: 'Stale';
      profile: CachedPublicProfile;
      cachedAt: number;
    }
  | {
      status: 'Expired';
      profile: null;
      cachedAt: number;
    };
const cache = new Map<string, PublicProfileCacheEntry>();
function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
function validTimestamp(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}
function cacheKey(viewerUserId: string, profileUserId: string): string {
  return JSON.stringify([viewerUserId, profileUserId]);
}
function isCacheableScalar(
  value: unknown,
): value is string | number | boolean | null {
  return value === null
    || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value))
    || typeof value === 'boolean';
}
/**
 * يبني نسخة جديدة من قائمة السماح فقط.
 * لا يحتفظ بمرجع الكائن الأصلي ولا ينسخ حقولاً خارج القائمة.
 */
function sanitizePublicProfile(
  profile: PublicProfileCacheInput,
  profileUserId: string,
): CachedPublicProfile | null {
  if (profile.id !== profileUserId || !validId(profile.username)) {
    return null;
  }
  const source = profile as Record<string, unknown>;
  const result: Record<string, unknown> = {
    id: profileUserId,
    username: profile.username,
  };
  for (const field of PUBLIC_PROFILE_CACHE_FIELDS) {
    if (field === 'id' || field === 'username') continue;
    const value = source[field];
    if (value === undefined) continue;
    if (!isCacheableScalar(value)) continue;
    result[field] = value;
  }
  return result as CachedPublicProfile;
}
function trimCache(): void {
  while (cache.size > PUBLIC_PROFILE_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (typeof oldestKey !== 'string') return;
    cache.delete(oldestKey);
  }
}
/**
 * كتابة نسخة عامة في الذاكرة.
 * تعيد false عند غياب الهوية أو عدم تطابق صاحب الملف.
 */
export function writePublicProfileCache(
  viewerUserId: string,
  profileUserId: string,
  profile: PublicProfileCacheInput,
  now = Date.now(),
): boolean {
  if (!validId(viewerUserId) || !validId(profileUserId)) return false;
  if (!validTimestamp(now)) return false;
  const sanitized = sanitizePublicProfile(profile, profileUserId);
  if (!sanitized) return false;
  const key = cacheKey(viewerUserId, profileUserId);
  cache.delete(key);
  cache.set(key, {
    viewerUserId,
    profileUserId,
    profile: sanitized,
    cachedAt: now,
    invalidated: false,
  });
  trimCache();
  return true;
}
/**
 * قراءة نسخة المشاهد وصاحب الملف المحددين.
 *
 * Fresh:
 * عمر النسخة أقل من Fresh TTL ولم تُبطل.
 *
 * Stale:
 * انتهت مدة Fresh أو أُبطلت النسخة، لكنها ما زالت ضمن
 * Stale TTL؛ يمكن عرضها مؤقتاً مع بدء تحديث هادئ.
 *
 * Expired:
 * تجاوزت النسخة Stale TTL؛ تُحذف ولا تُعاد بياناتها.
 *
 * null:
 * لا توجد نسخة لهذا الزوج من الهويات.
 */
export function readPublicProfileCache(
  viewerUserId: string,
  profileUserId: string,
  now = Date.now(),
): PublicProfileCacheRead | null {
  if (!validId(viewerUserId) || !validId(profileUserId)) return null;
  if (!validTimestamp(now)) return null;
  const key = cacheKey(viewerUserId, profileUserId);
  const entry = cache.get(key);
  if (!entry) return null;
  const age = now - entry.cachedAt;
  if (age >= PUBLIC_PROFILE_CACHE_STALE_TTL_MS) {
    cache.delete(key);
    return {
      status: 'Expired',
      profile: null,
      cachedAt: entry.cachedAt,
    };
  }
  // حدّث ترتيب الوصول حتى لا تُحذف النسخة المستخدمة مبكراً.
  cache.delete(key);
  cache.set(key, entry);
  if (
    !entry.invalidated
    && age >= 0
    && age < PUBLIC_PROFILE_CACHE_FRESH_TTL_MS
  ) {
    return {
      status: 'Fresh',
      profile: { ...entry.profile },
      cachedAt: entry.cachedAt,
    };
  }
  return {
    status: 'Stale',
    profile: { ...entry.profile },
    cachedAt: entry.cachedAt,
  };
}
/**
 * إبطال نسخة زوج محدد من الهويات دون حذفها.
 * تبقى Stale حتى يُعاد تحميلها أو تنتهي صلاحيتها.
 */
export function invalidatePublicProfileCache(
  viewerUserId: string,
  profileUserId: string,
): void {
  if (!validId(viewerUserId) || !validId(profileUserId)) return;
  const entry = cache.get(cacheKey(viewerUserId, profileUserId));
  if (entry) entry.invalidated = true;
}
/**
 * إبطال جميع نسخ صاحب الملف عبر المشاهدين.
 * يُستخدم عند تحديث الملف أو وصول حدث Realtime متعلق به.
 */
export function invalidatePublicProfileCacheForProfile(
  profileUserId: string,
): void {
  if (!validId(profileUserId)) return;
  for (const entry of cache.values()) {
    if (entry.profileUserId === profileUserId) {
      entry.invalidated = true;
    }
  }
}
/**
 * إزالة جميع نسخ مشاهد محدد، مثلاً عند تبديل الحساب أو تسجيل الخروج.
 */
export function clearPublicProfileCacheForViewer(
  viewerUserId: string,
): void {
  if (!validId(viewerUserId)) return;
  for (const [key, entry] of cache) {
    if (entry.viewerUserId === viewerUserId) {
      cache.delete(key);
    }
  }
}
/** إزالة الكاش كله من الذاكرة. */
export function clearPublicProfileCache(): void {
  cache.clear();
}
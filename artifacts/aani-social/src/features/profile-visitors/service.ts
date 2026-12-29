/**
 * خدمة «زوار الملف» — قراءة قائمة الزوار وتسجيل الزيارة والتحقق من الصلاحية.
 *
 * كل شيء هنا fail-closed: أي خطأ أو نتيجة غير صالحة لا تُعرض كنجاح ولا تُخترع
 * بيانات. الهوية تُستمد خادمياً من الجلسة (auth.uid()) في RPC، فلا يرسل العميل
 * معرّف الزائر. الصلاحية profile.visitors.read مستقلة ولا تمنح وصولاً للوحة.
 */

import { supabase, supabaseConfigured } from '@/lib/supabase';

export const PROFILE_VISITORS_RPC = 'aani_profile_visitors';
export const RECORD_PROFILE_VISIT_RPC = 'aani_record_profile_visit';
export const PROFILE_VISITORS_PERMISSION = 'profile.visitors.read';
export const PROFILE_VISITORS_PAGE_SIZE = 30;

export type ProfileVisitor = {
  userId: string;
  username: string | null;
  fullName: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  isPrivate: boolean;
  isVerified: boolean;
  /** وقت آخر زيارة كما يعيده الخادم (ISO بدقة timestamptz الكاملة). */
  lastVisitedAt: string;
  visitCount: number;
  isFollowing: boolean;
  followsMe: boolean;
  requestPending: boolean;
};

export type ProfileVisitorsPage = {
  total: number;
  limit: number;
  offset: number;
  rows: ProfileVisitor[];
};

export type ServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

const readString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

const readBoolean = (value: unknown): boolean => value === true;

/** محلّل رد صفحة الزوار؛ أي حقل ناقص أو غير صالح يُرجع null (fail-closed). */
export function parseProfileVisitorsPage(data: unknown): ProfileVisitorsPage | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  if (record.ok !== true) return null;
  const total = record.total;
  const limit = record.limit;
  const offset = record.offset;
  if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) return null;
  // الخادم يعيد limit = total، فتكون 0 عند غياب الزوار (قائمة فارغة صالحة).
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 0) return null;
  if (typeof offset !== 'number' || !Number.isFinite(offset) || offset < 0) return null;
  if (!Array.isArray(record.rows)) return null;

  const rows: ProfileVisitor[] = [];
  for (const entry of record.rows) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const row = entry as Record<string, unknown>;
    const userId = readString(row.userId);
    const lastVisitedAt = readString(row.lastVisitedAt);
    if (!userId || !lastVisitedAt || Number.isNaN(Date.parse(lastVisitedAt))) return null;
    const visitCount = typeof row.visitCount === 'number' && Number.isFinite(row.visitCount)
      ? Math.max(1, Math.trunc(row.visitCount))
      : 1;
    rows.push({
      userId,
      username: readString(row.username),
      fullName: readString(row.fullName),
      displayName: readString(row.displayName),
      avatarUrl: readString(row.avatarUrl),
      isPrivate: readBoolean(row.isPrivate),
      isVerified: readBoolean(row.isVerified),
      lastVisitedAt,
      visitCount,
      isFollowing: readBoolean(row.isFollowing),
      followsMe: readBoolean(row.followsMe),
      requestPending: readBoolean(row.requestPending),
    });
  }

  return { total: Math.trunc(total), limit: Math.trunc(limit), offset: Math.trunc(offset), rows };
}

/** استدعاء خادم قائمة الزوار بصفحة محددة. */
export async function fetchProfileVisitorsPage(
  limit: number = PROFILE_VISITORS_PAGE_SIZE,
  offset: number = 0,
): Promise<ServiceResult<ProfileVisitorsPage>> {
  if (!supabaseConfigured) return { ok: false, error: 'الاتصال بقاعدة البيانات غير متاح.' };
  try {
    const { data, error } = await supabase.rpc(PROFILE_VISITORS_RPC, {
      p_limit: limit,
      p_offset: offset,
    });
    if (error) return { ok: false, error: error.message || 'تعذر تحميل زوار الملف.' };
    const parsed = parseProfileVisitorsPage(data);
    if (!parsed) return { ok: false, error: 'تعذر تحميل زوار الملف.' };
    return { ok: true, data: parsed };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'تعذر تحميل زوار الملف.' };
  }
}

/** هل يملك الحساب الحالي صلاحية زوار الملف؟ (من الخادم وحده، fail-closed) */
export async function hasProfileVisitorsPermission(): Promise<boolean> {
  if (!supabaseConfigured) return false;
  try {
    const { data, error } = await supabase.rpc('aani_admin_has_permission', {
      p_permission: PROFILE_VISITORS_PERMISSION,
    });
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

/**
 * تسجيل زيارة الملف. الهوية من الجلسة على الخادم؛ لا يُرسل معرّف الزائر.
 * أي فشل يُتجاهل بهدوء (الزيارة ليست إجراءً يعطّل الصفحة).
 */
export async function recordProfileVisit(profileOwnerId: string): Promise<boolean> {
  if (!supabaseConfigured || !profileOwnerId) return false;
  try {
    const { data, error } = await supabase.rpc(RECORD_PROFILE_VISIT_RPC, {
      p_profile_owner_id: profileOwnerId,
    });
    if (error) return false;
    return Boolean(data && typeof data === 'object' && (data as { ok?: unknown }).ok === true);
  } catch {
    return false;
  }
}

/** دمج صفحة جديدة في القائمة بلا تكرار، مع الحفاظ على ترتيب الخادم (الأحدث أولاً). */
export function mergeVisitors(existing: ProfileVisitor[], incoming: ProfileVisitor[]): ProfileVisitor[] {
  const seen = new Set(existing.map((visitor) => visitor.userId));
  const merged = [...existing];
  for (const visitor of incoming) {
    if (seen.has(visitor.userId)) continue;
    seen.add(visitor.userId);
    merged.push(visitor);
  }
  return merged;
}

/**
 * عرض وقت آخر زيارة بالتنسيق المحلي العربي. تُعرض الدقة الكاملة (تاريخ ووقت
 * وثوانٍ) ويُترك التوقيت الأصلي كما هو في سمة dateTime للعنصر.
 */
export function formatVisitorLastVisit(iso: string, locale: string = 'ar'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'غير متاح';
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

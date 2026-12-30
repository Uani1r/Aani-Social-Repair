/**
 * بوابة أعداد المتابعين في صفحة الملف الشخصي.
 *
 * النتيجة تُربط بمعرّف الحساب الذي بدأ الطلب من أجله، فلا تُطبَّق نتيجة طلب قديم
 * على حساب أحدث عند التنقل السريع بين الملفات الشخصية. وفشل RPC أو القيمة غير
 * الصالحة لا يتحول إلى أصفار: القيمة تُرفض (null) فتبقى الحالة السابقة كما هي.
 */
export interface ProfileFollowCounts {
  followers_count: number;
  following_count: number;
}

export interface FollowCountsGate {
  /** بدء طلب أعداد لحساب: يصبح هو مالك الحالة الحالية. */
  begin(ownerId: string): string | null;
  /** هل ما زال هذا الحساب هو الحساب الحالي؟ */
  isCurrent(ownerId: string | null): boolean;
  /**
   * نتيجة RPC لحساب بدأ الطلب: تُقبل فقط إن كان الحساب ما زال الحالي، وبعددين
   * صالحين. وإلا null (لا كتابة فوق حالة حساب أحدث ولا أصفار مفترضة).
   */
  accept(ownerId: string | null, data: unknown): ProfileFollowCounts | null;
}

export function createFollowCountsGate(): FollowCountsGate {
  let currentOwner: string | null = null;
  const isCurrent = (ownerId: string | null): boolean =>
    ownerId !== null && ownerId === currentOwner;
  return {
    begin(ownerId: string): string | null {
      currentOwner = typeof ownerId === 'string' && ownerId ? ownerId : null;
      return currentOwner;
    },
    isCurrent,
    accept(ownerId: string | null, data: unknown): ProfileFollowCounts | null {
      if (!isCurrent(ownerId)) return null;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      const row = data as { followers_count?: unknown; following_count?: unknown };
      if (typeof row.followers_count !== 'number' || !Number.isFinite(row.followers_count)) return null;
      if (typeof row.following_count !== 'number' || !Number.isFinite(row.following_count)) return null;
      return {
        followers_count: row.followers_count,
        following_count: row.following_count,
      };
    },
  };
}

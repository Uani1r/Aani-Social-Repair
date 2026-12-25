/**
 * نسخة محلية محدودة من الملف الشخصي للعرض الآمن دون اتصال.
 *
 * القواعد:
 *   - مفتاح منفصل لكل حساب (user.id) وإصدار صريح لبنية التخزين.
 *   - صلاحية قصوى 7 أيام، وتُرفض النسخة المنتهية أو التالفة أو التابعة لحساب آخر.
 *   - الحد الأدنى فقط من حقول الهوية العامة: id, username, full_name,
 *     display_name, avatar_url, bio. لا تُخزَّن شارة التوثيق ولا الصلاحيات ولا
 *     الأدوار ولا المحفظة ولا الحقول الخاصة ولا حالة التعطيل ولا أي رمز جلسة.
 *   - هذه النسخة للعرض فقط ولا تُعدّ دليلاً خادمياً على الاكتمال أو الأمان أو
 *     صلاحية الكتابة.
 */

import type { OnboardingSnapshot } from '@/lib/onboarding';
import { onboardingIsComplete } from '@/lib/onboarding';
import type { Profile } from '@/lib/types';

export const OFFLINE_PROFILE_CACHE_VERSION = 1;
export const OFFLINE_PROFILE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const OFFLINE_PROFILE_CACHE_KEY_PREFIX = 'aani-offline-profile:v1:';

export type OfflineCachedProfile = Pick<
  Profile,
  'id' | 'username' | 'full_name' | 'display_name' | 'avatar_url' | 'bio'
>;

export type OfflineCachedOnboarding = {
  supported: boolean;
  completed: boolean;
  completedAt: string | null;
};

export type OfflineProfileCacheEnvelope = {
  version: 1;
  userId: string;
  savedAt: string;
  profile: OfflineCachedProfile;
  onboarding: OfflineCachedOnboarding;
};

export type OfflineProfileCacheResult = {
  profile: Profile;
  onboarding: OnboardingSnapshot;
  savedAt: string;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : undefined;
}

export function offlineProfileCacheKey(userId: string): string {
  return `${OFFLINE_PROFILE_CACHE_KEY_PREFIX}${userId}`;
}

function buildCachedProfile(profile: Profile | null | undefined, userId: string): OfflineCachedProfile | null {
  if (!profile || typeof profile !== 'object') return null;
  if (profile.id !== userId) return null;
  const username = nonEmptyString(profile.username);
  const fullName = nonEmptyString(profile.full_name);
  if (!username || !fullName) return null;
  const displayName = nullableString(profile.display_name);
  const avatarUrl = nullableString(profile.avatar_url);
  if (displayName === undefined || avatarUrl === undefined) return null;
  if (typeof profile.bio !== 'string') return null;
  return {
    id: userId,
    username,
    full_name: fullName,
    display_name: displayName,
    avatar_url: avatarUrl,
    bio: profile.bio,
  };
}

function buildCachedOnboarding(snapshot: OnboardingSnapshot | null | undefined): OfflineCachedOnboarding | null {
  if (!snapshot || typeof snapshot !== 'object' || typeof snapshot.supported !== 'boolean') return null;
  const completed = onboardingIsComplete(snapshot);
  const completedAt = snapshot.state?.onboardingCompletedAt ?? null;
  if (completed && snapshot.supported && !nonEmptyString(completedAt)) return null;
  return {
    supported: snapshot.supported,
    completed,
    completedAt: typeof completedAt === 'string' ? completedAt : null,
  };
}

/**
 * يحفظ نسخة العرض المحلية بعد نجاح قراءة الملف من الخادم.
 * أي تعذر في التخزين يُبتلع ويعيد false — لا يُسقط التطبيق.
 */
export function saveOfflineProfileCache(input: {
  userId: string;
  profile: Profile | null | undefined;
  onboarding: OnboardingSnapshot | null | undefined;
  now?: number;
  storage?: StorageLike | null;
}): boolean {
  try {
    const userId = nonEmptyString(input.userId);
    if (!userId) return false;
    const profile = buildCachedProfile(input.profile, userId);
    const onboarding = buildCachedOnboarding(input.onboarding);
    if (!profile || !onboarding) return false;
    const storage = input.storage === undefined ? defaultStorage() : input.storage;
    if (!storage) return false;
    const now = typeof input.now === 'number' && Number.isFinite(input.now) ? input.now : Date.now();
    const envelope: OfflineProfileCacheEnvelope = {
      version: OFFLINE_PROFILE_CACHE_VERSION,
      userId,
      savedAt: new Date(now).toISOString(),
      profile,
      onboarding,
    };
    storage.setItem(offlineProfileCacheKey(userId), JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

function parseEnvelope(raw: string, userId: string, now: number): OfflineProfileCacheResult | null {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const envelope = parsed as Partial<OfflineProfileCacheEnvelope>;
  if (envelope.version !== OFFLINE_PROFILE_CACHE_VERSION) return null;
  if (envelope.userId !== userId) return null;

  const savedAtRaw = typeof envelope.savedAt === 'string' ? envelope.savedAt : '';
  const savedAtMs = Date.parse(savedAtRaw);
  if (!Number.isFinite(savedAtMs)) return null;
  // صلاحية 7 أيام كحد أقصى، مع هامش صغير لفرق ساعة الجهاز (5 دقائق).
  if (now - savedAtMs > OFFLINE_PROFILE_CACHE_MAX_AGE_MS) return null;
  if (savedAtMs - now > 5 * 60 * 1000) return null;

  const p = envelope.profile;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const record = p as Record<string, unknown>;
  if (record.id !== userId) return null;
  const username = nonEmptyString(record.username);
  const fullName = nonEmptyString(record.full_name);
  if (!username || !fullName) return null;
  const displayName = nullableString(record.display_name);
  const avatarUrl = nullableString(record.avatar_url);
  if (displayName === undefined || avatarUrl === undefined) return null;
  const bio = record.bio;
  if (typeof bio !== 'string') return null;

  const o = envelope.onboarding;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const onboard = o as Record<string, unknown>;
  if (typeof onboard.supported !== 'boolean' || typeof onboard.completed !== 'boolean') return null;
  if (onboard.supported === false && onboard.completed !== true) return null;
  const completedAt = nullableString(onboard.completedAt);
  if (completedAt === undefined) return null;
  if (onboard.supported === true && onboard.completed && !nonEmptyString(completedAt)) return null;

  const onboarding: OnboardingSnapshot = {
    supported: onboard.supported,
    state: onboard.completed && onboard.supported
      ? {
          onboardingCompletedAt: completedAt ?? null,
          termsAcceptedAt: null,
          termsVersion: null,
          username: null,
        }
      : null,
  };

  const profile: Profile = {
    id: userId,
    username,
    full_name: fullName,
    display_name: displayName,
    avatar_url: avatarUrl,
    bio,
  };

  return { profile, onboarding, savedAt: savedAtRaw };
}

/**
 * يقرأ نسخة العرض المحلية الصالحة لهذا الحساب فقط.
 * التخزين المتعذر أو البيانات التالفة أو المنتهية تُعيد null بلا رمي.
 */
export function readOfflineProfileCache(
  userId: string,
  options?: { now?: number; storage?: StorageLike | null },
): OfflineProfileCacheResult | null {
  try {
    const id = nonEmptyString(userId);
    if (!id) return null;
    const storage = options?.storage === undefined ? defaultStorage() : options.storage;
    if (!storage) return null;
    const raw = storage.getItem(offlineProfileCacheKey(id));
    if (!raw) return null;
    const now = typeof options?.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
    return parseEnvelope(raw, id, now);
  } catch {
    return null;
  }
}

export function clearOfflineProfileCache(
  userId: string,
  options?: { storage?: StorageLike | null },
): void {
  try {
    const id = nonEmptyString(userId);
    if (!id) return;
    const storage = options?.storage === undefined ? defaultStorage() : options.storage;
    if (!storage) return;
    storage.removeItem(offlineProfileCacheKey(id));
  } catch {
    // تعذر التخزين ليس سبباً لإسقاط التطبيق.
  }
}

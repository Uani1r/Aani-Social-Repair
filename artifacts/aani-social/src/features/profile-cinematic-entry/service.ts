/**
 * خدمة Profile Cinematic Entry — قراءة الاستحقاق ومنحه وسحبه.
 *
 * منطق خالص قدر الإمكان: لا DOM ولا React هنا، فيمكن اختبار كل قاعدة بلا
 * متصفح. الاستحقاق Boolean فقط من الخادم، وأي فشل أو غياب جلسة = false، فلا
 * تُشغَّل الحركة بلا استحقاق مؤكَّد.
 */
import { supabase, supabaseConfigured } from '@/lib/supabase';
import type {
  CinematicEntryAdminResult,
  CinematicEntryClient,
  CinematicEntryEligibility,
  CinematicEntryTimeline,
} from './types';

/** أسماء دوال RPC — عقد ثابت بين الوحدة والترحيل 20280125000000. */
export const CINEMATIC_ENTRY_RPC = {
  /** قراءة استحقاق حساب — تعيد Boolean فقط. */
  eligible: 'aani_profile_cinematic_entry_eligible',
  /** قراءة حالة الاستحقاق في لوحة الإدارة — Boolean فقط. */
  adminState: 'aani_admin_profile_cinematic_entry_state',
  /** منح الأنيميشن لحساب. */
  grant: 'aani_admin_grant_profile_cinematic_entry',
  /** سحب الأنيميشن من حساب. */
  revoke: 'aani_admin_revoke_profile_cinematic_entry',
} as const;

/**
 * توقيت الحركة (مللي ثانية). نفس الأرقام مكتوبة في profileCinematicEntry.css
 * كمتغيّرات --pce-*؛ اختبار الوحدة يثبّت التطابق فلا ينفصل المصدران.
 */
export const CINEMATIC_ENTRY_TIMELINE: CinematicEntryTimeline = Object.freeze({
  logoDraw: 0,
  separator: 900,
  username: 1000,
  cover: 1450,
  avatar: 1450,
  mediaFade: 1950,
  details: 2200,
  highlights: 2800,
  highlightsFade: 3300,
  page: 3500,
  total: 3800,
});

/** مدة كل مرحلة (ms) — مشتقة من التوقيت أعلاه ولا تُكتب يدوياً في مكان آخر. */
export const CINEMATIC_ENTRY_DURATIONS = Object.freeze({
  logoDraw: 900,
  separator: 180,
  username: 400,
  cover: 450,
  avatar: 500,
  mediaFade: 250,
  details: 600,
  highlights: 500,
  highlightsFade: 200,
  page: 300,
});

/** هل القيمة true حرفياً؟ (Boolean فقط من الخادم، وأي شيء آخر = false). */
export function parseEligibility(value: unknown): boolean {
  return value === true;
}

/** تحويل نتيجة القراءة إلى حالة الوحدة. */
export function toEligibilityState(value: unknown, failed: boolean): CinematicEntryEligibility {
  if (failed) return 'denied';
  return parseEligibility(value) ? 'granted' : 'denied';
}

/**
 * هل تُشغَّل الحركة لهذا الحساب؟ تعمل مرة واحدة عند Mount فقط: أول نتيجة
 * مؤكَّدة تُثبَّت، فلا تُعاد الحركة عند تحديث بيانات الحساب.
 */
export function latchEligibility(
  current: CinematicEntryEligibility,
  next: CinematicEntryEligibility,
): CinematicEntryEligibility {
  if (current !== 'unknown') return current;
  return next;
}

/** هل يفضّل المستخدم تقليل الحركة؟ (يُقرأ من النظام لا من حالة التطبيق). */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

const defaultClient: CinematicEntryClient = {
  rpc: (name, params) => supabase.rpc(name, params as Record<string, unknown>),
  configured: supabaseConfigured,
};

/**
 * قراءة استحقاق حساب. تعيد false عند أي فشل (شبكة، خطأ خادم، جلسة غير
 * موثقة، جدول غير مطبَّق بعد): لا أنيميشن بلا استحقاق مؤكَّد.
 */
export async function fetchCinematicEntryEligibility(
  profileUserId: string,
  client: CinematicEntryClient = defaultClient,
): Promise<boolean> {
  if (!profileUserId || !client.configured) return false;
  try {
    const { data, error } = await client.rpc(CINEMATIC_ENTRY_RPC.eligible, {
      p_user_id: profileUserId,
    });
    if (error) return false;
    return parseEligibility(data);
  } catch {
    return false;
  }
}

/** حالة الاستحقاق للوحة الإدارة (قراءة فقط، Boolean). */
export async function fetchCinematicEntryAdminState(
  profileUserId: string,
  client: CinematicEntryClient = defaultClient,
): Promise<boolean> {
  if (!profileUserId || !client.configured) return false;
  try {
    const { data, error } = await client.rpc(CINEMATIC_ENTRY_RPC.adminState, {
      p_user_id: profileUserId,
    });
    if (error) return false;
    return parseEligibility(data);
  } catch {
    return false;
  }
}

/** قراءة نتيجة RPC إدارية (jsonb: { ok, error }). */
function parseAdminResult(data: unknown, error: unknown): CinematicEntryAdminResult {
  if (error) {
    const message = typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : 'تعذّر تنفيذ العملية.';
    return { ok: false, error: message };
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: 'استجابة غير متوقعة من الخادم.' };
  }
  const record = data as { ok?: unknown; error?: unknown };
  if (record.ok === true) return { ok: true };
  return {
    ok: false,
    error: typeof record.error === 'string' ? record.error : 'رفض الخادم العملية.',
  };
}

/** منح الأنيميشن لحساب (يتطلب admin.roles.delegate خادمياً). */
export async function grantCinematicEntry(
  profileUserId: string,
  reason: string,
  client: CinematicEntryClient = defaultClient,
): Promise<CinematicEntryAdminResult> {
  if (!profileUserId) return { ok: false, error: 'لا حساب محدد.' };
  try {
    const { data, error } = await client.rpc(CINEMATIC_ENTRY_RPC.grant, {
      p_user_id: profileUserId,
      p_reason: reason,
    });
    return parseAdminResult(data, error);
  } catch (error) {
    return parseAdminResult(null, error);
  }
}

/** سحب الأنيميشن من حساب (يتطلب admin.roles.delegate خادمياً). */
export async function revokeCinematicEntry(
  profileUserId: string,
  reason: string,
  client: CinematicEntryClient = defaultClient,
): Promise<CinematicEntryAdminResult> {
  if (!profileUserId) return { ok: false, error: 'لا حساب محدد.' };
  try {
    const { data, error } = await client.rpc(CINEMATIC_ENTRY_RPC.revoke, {
      p_user_id: profileUserId,
      p_reason: reason,
    });
    return parseAdminResult(data, error);
  } catch (error) {
    return parseAdminResult(null, error);
  }
}

/**
 * قراءة إعدادات الإعلانات من الخادم وتسجيل الظهور.
 *
 * - الإعدادات تُقرأ من `aani_ads_client_config` (لا جدول مقروء للعميل).
 * - كل ظهور يُسجَّل بـ`aani_ads_record_impression` الذي يفرض المفتاح العام
 *   والموضع والسقف اليومي داخل الخادم. العميل لا يملك INSERT على أي جدول.
 * - أي فشل (غياب عميل، خطأ شبكة، رد غير صالح) → لا إعلان، بلا استثناء.
 */

import { supabase, supabaseConfigured } from '@/lib/supabase';
import { parseAdsSettings } from './rules';
import type { AdReservation } from './rules';
import type { AdNoAdReason, AdPlacement, AdsSettings } from './types';

export const ADS_CLIENT_CONFIG_RPC = 'aani_ads_client_config';
export const ADS_IMPRESSION_RPC = 'aani_ads_record_impression';

/** إعدادات الإعلانات الحالية لهذا المستخدم، أو null فلا إعلان إطلاقاً. */
export async function fetchAdsSettings(): Promise<AdsSettings | null> {
  if (!supabaseConfigured) return null;
  try {
    const { data, error } = await supabase.rpc(ADS_CLIENT_CONFIG_RPC);
    if (error) return null;
    return parseAdsSettings(data);
  } catch {
    return null;
  }
}

/**
 * يسجّل ظهوراً واحداً ويطلب إذن الخادم قبل العرض. يعيد true فقط عندما يسمح
 * الخادم صريحاً (`allowed === true`) — أي قيمة أخرى تعني: لا تعرض إعلاناً.
 *
 * يُسجَّل الظهور قبل العرض (fail-closed): لا يمكن للعميل تجاوز السقف اليومي
 * حتى لو أعاد التحميل أو غيّر ساعة الجهاز، لأن اليوم يُحسب من now() خادمياً.
 */
export async function recordAdImpression(
  placement: AdPlacement,
  provider: string,
): Promise<boolean> {
  if (!supabaseConfigured) return false;
  try {
    const { data, error } = await supabase.rpc(ADS_IMPRESSION_RPC, {
      p_placement: placement,
      p_provider: provider,
    });
    if (error || !data || typeof data !== 'object') return false;
    return (data as Record<string, unknown>).allowed === true;
  } catch {
    return false;
  }
}


// ——— حجز ثم تأكيد: لا تُستهلك الحصة اليومية إلا بظهور فعلي ———

export const ADS_RESERVE_RPC = 'aani_ads_reserve_impression';
export const ADS_CONFIRM_RPC = 'aani_ads_confirm_impression';
export const ADS_CANCEL_RPC = 'aani_ads_cancel_impression';

const NO_AD_REASONS: ReadonlySet<string> = new Set<string>([
  'global_disabled',
  'placement_disabled',
  'daily_cap',
  'no_provider',
  'no_inventory',
  'consent',
  'cancelled',
  'deadline',
  'unsupported',
  'error',
]);

function readReason(value: unknown): AdNoAdReason {
  return typeof value === 'string' && NO_AD_REASONS.has(value)
    ? (value as AdNoAdReason)
    : 'daily_cap';
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * يحجز مكاناً في السقف اليومي (مهلة قصيرة في الخادم). لا يُحتسب ظهوراً؛
 * ويُحرَّر تلقائياً إن لم يصل تأكيد، فلا تُستهلك حصة عند فشل التحميل.
 */
export async function reserveAdImpression(
  placement: AdPlacement,
  provider: string,
): Promise<AdReservation> {
  if (!supabaseConfigured) return { allowed: false, reason: 'error' };
  try {
    const { data, error } = await supabase.rpc(ADS_RESERVE_RPC, {
      p_placement: placement,
      p_provider: provider,
    });
    if (error || !data || typeof data !== 'object') {
      return { allowed: false, reason: 'error' };
    }
    const record = data as Record<string, unknown>;
    if (record.allowed !== true) {
      return { allowed: false, reason: readReason(record.reason) };
    }
    const impressionId = readString(record.impression_id);
    if (!impressionId) return { allowed: false, reason: 'error' };
    return { allowed: true, impressionId };
  } catch {
    return { allowed: false, reason: 'error' };
  }
}

/** يثبّت الظهور بعد عرض الإعلان فعلاً (لا يُثبت ما لم يُعرض). */
export async function confirmAdImpression(impressionId: string): Promise<boolean> {
  if (!supabaseConfigured || !impressionId) return false;
  try {
    const { data, error } = await supabase.rpc(ADS_CONFIRM_RPC, {
      p_impression_id: impressionId,
    });
    if (error || !data || typeof data !== 'object') return false;
    return (data as Record<string, unknown>).confirmed === true;
  } catch {
    return false;
  }
}

/** يحرّر الحجز عند عدم ظهور أي إعلان، فلا تُحسب الحصة على المستخدم. */
export async function cancelAdImpression(impressionId: string): Promise<boolean> {
  if (!supabaseConfigured || !impressionId) return false;
  try {
    const { data, error } = await supabase.rpc(ADS_CANCEL_RPC, {
      p_impression_id: impressionId,
    });
    if (error || !data || typeof data !== 'object') return false;
    return (data as Record<string, unknown>).cancelled === true;
  } catch {
    return false;
  }
}

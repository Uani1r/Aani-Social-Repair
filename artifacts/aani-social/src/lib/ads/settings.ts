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
import type { AdPlacement, AdsSettings } from './types';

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

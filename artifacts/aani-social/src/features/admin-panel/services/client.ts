/**
 * وصول إلى عميل Supabase للوحة الإدارة.
 *
 * يفضّل العميل المُعدّ في '@/lib/supabase' (عميل المتصفح المشترك). تُسمح
 * بحقن عميل مخصص عبر setAdminPanelSupabaseClient للاختبارات، دون تعديل
 * src/lib/supabase نفسه. لا يُستخدم أي service_role في المتصفح.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

let customClient: SupabaseClient | null = null;

/** حقن عميل مخصص (للاختبارات أو البيئات بلا العميل المشترك). */
export function setAdminPanelSupabaseClient(client: SupabaseClient | null): void {
  customClient = client;
}

/** العميل المخصص إن وُجد، وإلا العميل المشترك من '@/lib/supabase'. */
export function getAdminPanelSupabaseClient(): SupabaseClient | null {
  if (customClient) return customClient;
  try {
    const { supabase } = require('@/lib/supabase');
    return supabase ?? null;
  } catch {
    return null;
  }
}
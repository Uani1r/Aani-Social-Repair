/**
 * وصول إلى عميل Supabase للوحة الإدارة.
 *
 * يفضّل العميل المُعدّ في '@/lib/supabase' (عميل المتصفح المشترك). تُسمح بحقن
 * عميل مخصص عبر setAdminPanelSupabaseClient للاختبارات أو للبيئات المخصصة،
 * ويكون له الأولوية دائماً، والعميل المشترك هو البديل.
 *
 * التحميل استيراد ESM ثابت: الحزمة تُبنى كـESM في Vite، والتحميل الديناميكي
 * غير متاح في المتصفح. كان ذلك يُخفي خطأ التحميل ويعود null، فتُعرض «تهيئة
 * العميل غير متاحة» لكل مستخدم مصادق رغم أن العميل المشترك موجود.
 *
 * لا دورة استيراد: '@/lib/supabase' وحدة أساسية لا تستورد أي شيء من features/
 * ولا من هذه الطبقة (تعتمد على @supabase/supabase-js فقط)، والاعتماد في اتجاه
 * واحد: features/admin-panel ← lib/supabase.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as sharedSupabase } from '@/lib/supabase';

let customClient: SupabaseClient | null = null;

/** حقن عميل مخصص (للاختبارات أو البيئات المخصصة). */
export function setAdminPanelSupabaseClient(client: SupabaseClient | null): void {
  customClient = client;
}

/**
 * العميل المخصص إن وُجد (له الأولوية)، وإلا العميل المشترك من '@/lib/supabase'.
 * لا يعود null في المتصفح: العميل المشترك يُنشأ عند الاستيراد.
 */
export function getAdminPanelSupabaseClient(): SupabaseClient {
  return customClient ?? sharedSupabase;
}

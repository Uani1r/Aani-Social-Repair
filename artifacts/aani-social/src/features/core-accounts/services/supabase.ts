/**
 * وصول إلى عميل Supabase لوحدة الحسابات الأساسية.
 *
 * يفضّل العميل المُعدّ في '@/lib/supabase' (عميل المتصفح المشترك مع المصادقة).
 * تُسمح بحقن عميل مخصص عبر setCoreAccountsSupabaseClient للاختبارات أو لبيئات
 * مخصصة، ويكون له الأولوية، والعميل المشترك هو البديل.
 *
 * التحميل استيراد ESM ثابت: الحزمة تُبنى كـESM في Vite، والتحميل الديناميكي
 * غير متاح في المتصفح. كان ذلك يُخفي خطأ التحميل ويعود null، فتفشل قراءة
 * الدور/الصلاحية/التدقيق بسبب «غياب عميل» وهمي.
 *
 * لا دورة استيراد: '@/lib/supabase' وحدة أساسية لا تستورد أي شيء من features/
 * ولا من هذه الطبقة (تعتمد على @supabase/supabase-js فقط)، والاعتماد في اتجاه
 * واحد: features/core-accounts ← lib/supabase.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as sharedSupabase } from '@/lib/supabase';

let customClient: SupabaseClient | null = null;

/** حقن عميل مخصص (يُستخدم في الاختبارات أو عند الحاجة لعميل بديل). */
export function setCoreAccountsSupabaseClient(client: SupabaseClient | null): void {
  customClient = client;
}

/**
 * العميل المخصص إن وُجد (له الأولوية)، وإلا العميل المشترك من '@/lib/supabase'.
 * لا يعود null في المتصفح: العميل المشترك يُنشأ عند الاستيراد.
 */
export function getCoreAccountsSupabaseClient(): SupabaseClient {
  return customClient ?? sharedSupabase;
}

/**
 * جلب محتوى الجرد المالي من المصدر الخاص — عبر دالة Edge خادمية فقط.
 *
 * لا يوجد محتوى التقرير في المستودع ولا في حزمة العميل: يُحفظ في حاوية
 * Supabase Storage **خاصة**، وتقرأه دالة `financial-inventory` بمفتاح الخدمة
 * بعد التحقق من جلسة المستدعي ودوره وصلاحية `core.founder.financial.read`.
 * هذا العميل لا يملك أي مفتاح خدمة ولا يقرأ أي جدول، ولا يخترع محتوى عند غيابه.
 */

import { getCoreAccountsSupabaseClient } from '../../services/supabase';
import { parseFinancialInventory, type FinancialInventory } from '../reportModel';

/** اسم دالة Edge التي تُرجع المحتوى بعد التحقق الخادمي. */
export const FINANCIAL_INVENTORY_FUNCTION = 'financial-inventory';

export const PRIVATE_INVENTORY_UNAVAILABLE =
  'محتوى الجرد محفوظ في مصدر خاص، ولم يُرفع إليه بعد أو أن دالة المصدر غير منشورة. لا يُعرض أي محتوى بديل.';
export const PRIVATE_INVENTORY_FORBIDDEN = 'رفض الخادم: هذا المحتوى للمؤسس المالي وحده.';
export const PRIVATE_INVENTORY_SIGN_IN = 'يجب تسجيل الدخول بحساب المؤسس المالي.';
export const PRIVATE_INVENTORY_NOT_READY = 'المصدر الخاص غير مهيّأ على الخادم بعد.';
export const PRIVATE_INVENTORY_FAILED = 'تعذّر جلب محتوى الجرد من المصدر الخاص.';

export type PrivateFinancialInventoryResult =
  | { ok: true; report: FinancialInventory }
  | { ok: false; error: string; status?: number };

function errorStatus(error: unknown): number | null {
  const context = (error as { context?: { status?: unknown } } | null)?.context;
  const status = context && typeof context.status === 'number' ? context.status : null;
  return status;
}

/**
 * جلب المحتوى الخاص. كل فشل (لا جلسة، رفض، غير منشور، غير مهيّأ، نتيجة غير
 * صالحة) → { ok:false } مع سبب عربي، ولا محتوى ولا حالة نجاح وهمية.
 */
export async function fetchPrivateFinancialInventory(): Promise<PrivateFinancialInventoryResult> {
  const supabase = getCoreAccountsSupabaseClient();

  try {
    const { data, error } = await supabase.functions.invoke(FINANCIAL_INVENTORY_FUNCTION, {
      method: 'GET',
    });
    if (error) {
      const status = errorStatus(error);
      if (status === 401) return { ok: false, error: PRIVATE_INVENTORY_SIGN_IN, status };
      if (status === 403) return { ok: false, error: PRIVATE_INVENTORY_FORBIDDEN, status };
      if (status === 404) return { ok: false, error: PRIVATE_INVENTORY_UNAVAILABLE, status };
      if (status === 500) return { ok: false, error: PRIVATE_INVENTORY_NOT_READY, status };
      return {
        ok: false,
        error: PRIVATE_INVENTORY_FAILED,
        ...(status === null ? {} : { status }),
      };
    }

    const report = parseFinancialInventory(data);
    if (!report) {
      return { ok: false, error: 'نتيجة المصدر الخاص غير صالحة؛ لا يُعرض محتوى غير متحقق.' };
    }
    return { ok: true, report };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : PRIVATE_INVENTORY_FAILED,
    };
  }
}

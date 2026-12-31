/**
 * بيانات بطاقة الحساب الصغيرة (الرقم التأسيسي وتاريخ/وقت الإنشاء).
 *
 * المصدر هو دالة RPC العامة الآمنة `aani_public_profile` وحدها. تُخزَّن النتيجة
 * في ذاكرة الجلسة حسب معرّف الحساب (لا باسم المستخدم)، ويُدمج أي طلب جارٍ لنفس
 * المعرّف، فلا يُنشأ طلب لكل عنصر في القوائم ولا تتسرّب بيانات حساب إلى آخر.
 *
 * لا تُخترع قيم افتراضية عند الفشل: النتيجة إما { ok: true, info } ببيانات
 * صحيحة النوع والقيمة (بما فيها الرقم 0)، أو { ok: false, error }.
 */

import { supabase } from '@/lib/supabase';

export type AccountMiniInfo = {
  founderNumber: number;
  createdAt: string;
};

export type AccountMiniInfoResult =
  | { ok: true; info: AccountMiniInfo }
  | { ok: false; error: string };

const cache = new Map<string, AccountMiniInfo>();
const inFlight = new Map<string, Promise<AccountMiniInfoResult>>();

/** الرقم التأسيسي صالح إن كان عدداً صحيحاً آمناً غير سالب — والصفر صالح. */
export function isValidFounderNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** تاريخ إنشاء صالح: نص ISO يمكن تحويله إلى تاريخ حقيقي. */
export function isValidCreatedAt(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false;
  return Number.isFinite(Date.parse(value));
}

/** نص الرقم التأسيسي للعرض: #0 و#1 ... (بلا تحويل الصفر إلى فراغ). */
export function formatFounderNumber(value: number): string {
  return `#${value}`;
}

/** تاريخ الإنشاء بالعربية وفق منطقة الجهاز الزمنية المعتمدة في التطبيق. */
export function formatAccountCreatedDate(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar-IQ', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

/** وقت الإنشاء بالعربية (12 ساعة) وفق منطقة الجهاز الزمنية نفسها. */
export function formatAccountCreatedTime(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('ar-IQ', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

function parseRow(userId: string, row: unknown): AccountMiniInfoResult {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return { ok: false, error: 'لم تُرجِع الدالة بيانات الحساب.' };
  }
  const record = row as Record<string, unknown>;
  if (typeof record.id === 'string' && record.id !== userId) {
    return { ok: false, error: 'بيانات الحساب لا تطابق الحساب المطلوب.' };
  }
  if (!isValidFounderNumber(record.founder_number)) {
    return { ok: false, error: 'تعذر قراءة الرقم التأسيسي.' };
  }
  if (!isValidCreatedAt(record.created_at)) {
    return { ok: false, error: 'تعذر قراءة تاريخ إنشاء الحساب.' };
  }
  return {
    ok: true,
    info: {
      founderNumber: record.founder_number,
      createdAt: record.created_at,
    },
  };
}

/** قراءة مخزّنة (أو طلب واحد مدموج) لبيانات الحساب العامة. */
export async function loadAccountMiniInfo(userId: string, force = false): Promise<AccountMiniInfoResult> {
  const id = typeof userId === 'string' ? userId.trim() : '';
  if (!id) return { ok: false, error: 'لا يوجد معرّف حساب.' };
  if (!force) {
    const cached = cache.get(id);
    if (cached) return { ok: true, info: cached };
    const pending = inFlight.get(id);
    if (pending) return pending;
  }
  const request = (async (): Promise<AccountMiniInfoResult> => {
    try {
      const { data, error } = await supabase.rpc('aani_public_profile', { p_user_id: id });
      if (error) {
        return { ok: false, error: error.message || 'تعذر تحميل بيانات الحساب.' };
      }
      let row: unknown;
      if (Array.isArray(data)) {
        if (data.length !== 1) return { ok: false, error: 'لم تُرجِع الدالة صفاً واحداً للحساب.' };
        row = data[0];
      } else {
        row = data;
      }
      const parsed = parseRow(id, row);
      if (parsed.ok) cache.set(id, parsed.info);
      return parsed;
    } catch {
      return { ok: false, error: 'تعذر تحميل بيانات الحساب.' };
    } finally {
      inFlight.delete(id);
    }
  })();

  inFlight.set(id, request);
  return request;
}

/** لاختبارات الوحدة: تفريغ الذاكرة المشتركة. */
export function resetAccountMiniInfoCache(): void {
  cache.clear();
  inFlight.clear();
}

export function peekAccountMiniInfo(userId: string): AccountMiniInfo | null {
  return cache.get(userId) ?? null;
}

/**
 * اقتراحات المستخدمين: مصدر واحد للنوع والاستدعاء.
 *
 * كل الاقتراحات تأتي من دالة واحدة في القاعدة
 * (public.aani_get_user_suggestions) — لا استعلام جداول من المتصفح ولا جلب
 * جميع الملفات ثم تصفيتها هنا. الهوية داخل الدالة من auth.uid() وحده.
 *
 * أخطاء RPC تُرمى كما هي ولا تتحول إلى قائمة فارغة، لتستطيع الواجهة عرض
 * حالة الخطأ وزر إعادة المحاولة.
 */

import { supabase, supabaseConfigured } from '@/lib/supabase';
import {
  SUGGESTIONS_PAGE_SIZE,
  USER_SUGGESTIONS_RPC,
  type UserSuggestion,
} from '@/lib/userSuggestionsCore';

export {
  SUGGESTIONS_PAGE_SIZE,
  USER_SUGGESTIONS_RPC,
  createSuggestionSeed,
  filterDismissedSuggestions,
  isSuggestionResolved,
  isSuggestionsRequestCurrent,
  mergeSuggestionPages,
  suggestionReasonLabel,
} from '@/lib/userSuggestionsCore';
export type { SuggestionReason, UserSuggestion } from '@/lib/userSuggestionsCore';

/**
 * يجلب صفحة اقتراحات واحدة عبر RPC واحدة.
 * @throws Error عند فشل RPC أو غياب إعداد Supabase — لا قائمة فارغة صامتة.
 */
export async function fetchUserSuggestions(params: {
  limit: number;
  offset: number;
  seed: string;
}): Promise<UserSuggestion[]> {
  if (!supabaseConfigured) {
    throw new Error('إعدادات Supabase غير مكتملة.');
  }

  const limit = Number.isFinite(params.limit)
    ? Math.min(Math.max(Math.trunc(params.limit), 1), 50)
    : SUGGESTIONS_PAGE_SIZE;
  const offset = Number.isFinite(params.offset) ? Math.max(0, Math.trunc(params.offset)) : 0;
  const seed = typeof params.seed === 'string' ? params.seed : '';

  const { data, error } = await supabase.rpc(USER_SUGGESTIONS_RPC, {
    p_limit: limit,
    p_offset: offset,
    p_seed: seed,
  });

  if (error) throw new Error(error.message || 'تعذر تحميل الاقتراحات.');

  const rows = Array.isArray(data) ? data : [];
  return rows.filter((row): row is UserSuggestion => Boolean(row) && typeof (row as UserSuggestion).id === 'string');
}

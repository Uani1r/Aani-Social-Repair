/**
 * نتيجة كتابة المتابعة في Supabase.
 *
 * 23505 (السجل موجود) نجاح لا خطأ: المتابعة أو الطلب موجود بالفعل.
 * أي خطأ آخر فشل، ولا يُبلَّغ عنه النجاح.
 */

export type FollowSuccessResult = {
  following: boolean;
  requestSent: boolean;
};

export type FollowWriteError = { code?: string } | null;

export const isFollowWriteSuccess = (error: FollowWriteError): boolean =>
  !error || error.code === '23505';

/**
 * ينادي onFollowSuccess بعد كتابة ناجحة فقط، ويعيد هل نجحت الكتابة.
 * عند الفشل لا ينادي شيئاً ويعيد false.
 */
export function reportFollowSuccess(
  error: FollowWriteError,
  result: FollowSuccessResult,
  onFollowSuccess?: (result: FollowSuccessResult) => void,
): boolean {
  if (!isFollowWriteSuccess(error)) return false;
  onFollowSuccess?.(result);
  return true;
}

/**
 * صفحة نتيجة الطعن — واجهة إضافية بنفس الهوية البصرية (غير موجودة في المرجع).
 *
 *   * القبول: «تم قبول طلب المراجعة» ثم يعود التطبيق تلقائياً بعد تأكيد الخادم
 *     إعادة التفعيل (`data.suspended === false`)، ويُستدعى التحديث من الخادم.
 *   * الرفض: «تم رفض طلب المراجعة» مع سبب القرار الحقيقي (`review_note`) واستمرار
 *     التعطيل، فيبقى زر التحديث وتسجيل الخروج.
 *
 * لا قرار محلي: الحالة وسبب القرار يصلان من `aani_admin_my_suspension()`.
 */

import type { Profile } from '@/lib/types';
import type { AdminAppeal } from '../../types';
import { APPEAL_STATUS_LABEL, formatAppealDate, type AppealResultCopy } from '../../services/appealPolicy';
import SuspensionIdentity from './SuspensionIdentity';

export default function SuspensionResultPage({
  profile,
  userId,
  appeal,
  result,
  stillSuspended,
  onRefresh,
  onSignOut,
}: {
  profile?: Profile | null;
  userId: string;
  appeal: AdminAppeal | null;
  result: AppealResultCopy;
  stillSuspended: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
}) {
  const rejected = appeal?.status === 'rejected';

  return (
    <div className="aani-susp__view" data-testid="suspension-result" data-status={appeal?.status ?? ''}>
      <SuspensionIdentity profile={profile} userId={userId} />

      <div className={`aani-susp__badge${rejected ? ' aani-susp__badge--dark' : ''}`}>
        {rejected ? 'مرفوض' : 'مقبول'}
      </div>

      <div className="aani-susp__pending-title" data-testid="suspension-result-title">
        {result.title}
      </div>

      {rejected ? (
        <div className="aani-susp__reason-card" data-testid="suspension-result-message">
          <p>{result.message}</p>
        </div>
      ) : (
        <p className="aani-susp__pending-text" data-testid="suspension-result-message">
          {result.message}
        </p>
      )}

      <p className="aani-susp__meta" data-testid="suspension-result-meta">
        {APPEAL_STATUS_LABEL[appeal?.status ?? ''] ?? '—'} —{' '}
        {formatAppealDate(appeal?.updated_at ?? appeal?.created_at)}
      </p>

      {stillSuspended && result.restoresAccount ? (
        <p className="aani-susp__pending-text">
          يوجد تعطيل آخر فعّال على الحساب؛ يُرفع بقرار مستقل.
        </p>
      ) : null}

      {rejected ? (
        <>
          <p className="aani-susp__pending-text">يستمر تعطيل حسابك بعد مراجعة الطلب.</p>
          <button
            type="button"
            className="aani-susp__result-button"
            data-testid="suspension-refresh"
            onClick={onRefresh}
          >
            تحديث الحالة
          </button>
        </>
      ) : null}

      <button type="button" className="aani-susp__logout" data-testid="suspension-signout" onClick={onSignOut}>
        تسجيل الخروج
      </button>
    </div>
  );
}

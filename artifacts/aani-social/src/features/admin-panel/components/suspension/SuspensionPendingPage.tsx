/**
 * صفحة «قيد المراجعة» — مطابقة للمرجع: صورة الحساب واسمه ومعرّفه، شارة بيضاء
 * بنقطة نابضة، عنوان استلام الطلب، ونصّان يوضحان منع طلب جديد أثناء الطلب
 * المفتوح — مع تاريخ الإرسال والحالة من قاعدة البيانات.
 */

import type { Profile } from '@/lib/types';
import type { AdminAppeal } from '../../types';
import { APPEAL_STATUS_LABEL, formatAppealDate } from '../../services/appealPolicy';
import SuspensionIdentity from './SuspensionIdentity';

export default function SuspensionPendingPage({
  profile,
  userId,
  appeal,
}: {
  profile?: Profile | null;
  userId: string;
  appeal: AdminAppeal | null;
}) {
  return (
    <div className="aani-susp__view" data-testid="suspension-pending">
      <SuspensionIdentity profile={profile} userId={userId} />

      <div className="aani-susp__badge">
        <span className="aani-susp__dot" aria-hidden="true" />
        قيد المراجعة
      </div>

      <div className="aani-susp__pending-title">تم استلام طلب المراجعة</div>
      <p className="aani-susp__pending-text">
        يقوم فريقنا حالياً بمراجعة طلبك. ستظهر النتيجة هنا فور صدور القرار.
      </p>
      <p className="aani-susp__pending-text">
        لا يمكنك إرسال طلب مراجعة جديد حتى يتم البت في الطلب الحالي.
      </p>

      <p className="aani-susp__meta" data-testid="suspension-pending-meta">
        أُرسل في {formatAppealDate(appeal?.created_at)} —{' '}
        {APPEAL_STATUS_LABEL[appeal?.status ?? ''] ?? 'قيد المراجعة'}
      </p>
    </div>
  );
}

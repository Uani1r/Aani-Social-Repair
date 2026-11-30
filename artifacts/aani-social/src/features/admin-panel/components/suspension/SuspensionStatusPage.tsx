/**
 * صفحة حالة التعطيل — مطابقة للمرجع البصري: العنوان، سبب التعطيل الحقيقي،
 * توضيح أن الملف والتفاعل غير متاحين، ملاحظة المهلة وفق ما يطبقه النظام فعلاً،
 * زر «طلب مراجعة» الأبيض، ورابط تسجيل الخروج.
 */

import type { Profile } from '@/lib/types';
import type { AdminSuspension } from '../../types';
import { formatAppealDate } from '../../services/appealPolicy';
import SuspensionIdentity from './SuspensionIdentity';

export default function SuspensionStatusPage({
  profile,
  userId,
  suspension,
  hasPendingAppeal,
  reason,
  onOpenAppeal,
  onSignOut,
  onOpenLegal,
}: {
  profile?: Profile | null;
  userId: string;
  suspension: AdminSuspension | null;
  hasPendingAppeal: boolean;
  reason: string;
  onOpenAppeal: () => void;
  onSignOut: () => void;
  onOpenLegal: (kind: 'terms' | 'privacy') => void;
}) {
  // المهلة تُعرض من `end_at` الحقيقي وحده، ولا تُخترع 30 يوماً.
  const deadline = suspension?.end_at
    ? `ينتهي تعطيل حسابك في ${formatAppealDate(suspension.end_at)}.`
    : 'لا توجد مهلة مضمونة لمراجعة الطلب؛ يُراجع فريق الإدارة الطلبات يدوياً.';

  return (
    <div className="aani-susp__view" data-testid="suspension-status">
      <SuspensionIdentity profile={profile} userId={userId} />

      <div className="aani-susp__title" data-testid="suspension-title">تم تعليق حسابك</div>

      <p className="aani-susp__text" data-testid="suspension-text">
        تم تعليق حسابك بسبب:{' '}
        <span data-testid="suspension-reason">{reason || 'لم يُسجَّل سبب نصّي لهذا التعطيل.'}</span>
        {' '}وفق{' '}
        <button type="button" className="aani-susp__inline-link" onClick={() => onOpenLegal('terms')}>
          شروط الاستخدام
        </button>
        {' '}وإرشادات المجتمع. لا يمكن للآخرين رؤية ملفك الشخصي أو التفاعل معه في الوقت الحالي.
      </p>

      <p className="aani-susp__text">
        إذا كنت تعتقد أن هذا الإجراء تم عن طريق الخطأ، يمكنك طلب مراجعة القرار.
      </p>

      <p className="aani-susp__policy-note" data-testid="suspension-deadline">{deadline}</p>

      <button
        type="button"
        className={`aani-susp__appeal${hasPendingAppeal ? ' aani-susp__appeal--pending' : ''}`}
        data-testid="suspension-appeal-button"
        data-pending={hasPendingAppeal ? 'true' : 'false'}
        onClick={onOpenAppeal}
      >
        {hasPendingAppeal ? 'طلبك قيد المراجعة' : 'طلب مراجعة'}
      </button>

      <button type="button" className="aani-susp__logout" data-testid="suspension-signout" onClick={onSignOut}>
        تسجيل الخروج
      </button>
    </div>
  );
}

/**
 * شاشات نظام التعطيل والطعون — الحاوية (React/TypeScript).
 *
 * التصميم والسلوك منقولان من الكود المرجعي المعتمد: صفحة الحالة، صفحة تقديم
 * الطعن، صفحة «قيد المراجعة»، وصفحة نتيجة الطعن (وهي إضافة على المرجع بنفس
 * الهوية البصرية). المكوّنات والأنماط مفصولة في مجلد `suspension/` وهذا الملف
 * يدير الحالة والانتقالات فقط.
 *
 * ما لم يُنقل من المرجع (لأنه محاكاة):
 *   * لا `setTimeout` لمحاكاة الإرسال، ولا `appealSubmitted` بديلاً عن حالة
 *     Supabase: كل الحالات تُقرأ من `aani_admin_my_suspension()`.
 *   * الرفع إلى bucket خاص ثم `aani_admin_submit_appeal` في الخادم.
 *
 * البيانات كلها من ملف الجلسة الحقيقي (الصورة والاسم والمعرّف) ومن التعطيل
 * والطعن في قاعدة البيانات؛ لا بيانات ولا صور تجريبية هنا.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Profile } from '@/lib/types';
import type { AdminMySuspension } from '../types';
import { submitAppeal } from '../services/rpc';
import { uploadAppealAttachment } from '../services/appealAttachments';
import { describeAppealResult, isOpenAppealStatus } from '../services/appealPolicy';
import SuspensionStatusPage from './suspension/SuspensionStatusPage';
import SuspensionAppealForm from './suspension/SuspensionAppealForm';
import SuspensionPendingPage from './suspension/SuspensionPendingPage';
import SuspensionResultPage from './suspension/SuspensionResultPage';
import SuspensionToast from './suspension/SuspensionToast';
import './SuspensionScreen.css';

type Page = 'status' | 'form' | 'pending' | 'result';

const APPEAL_RECEIVED_TOAST = 'تم استلام طلب المراجعة. سنُعلمك بالنتيجة فور الانتهاء.';
const APPEAL_SEND_FAILED = 'تعذّر إرسال الطلب. حاول مجدداً.';

/** الصفحة التي يفرضها الخادم: طعن مفتوح، أو قبول محسوم، أو رفض يعود للحالة. */
function serverPageFor(data: AdminMySuspension): Page {
  const appeal = data.appeal;
  if (appeal && isOpenAppealStatus(appeal.status)) return 'pending';
  // الرفض لا يلغي التعطيل: تعود صفحة الحالة الأصلية بالسبب وزر طلب مراجعة
  // وتسجيل الخروج، فيستطيع صاحب الحساب تقديم طعن جديد. القبول وحده يعيد
  // التفعيل ويُعرض نتيجته.
  if (appeal && appeal.status === 'accepted') return 'result';
  return 'status';
}

export default function SuspensionScreen({
  data,
  profile = null,
  userId,
  onRefresh,
  onSignOut,
  prepareAttachment,
}: {
  data: AdminMySuspension;
  profile?: Profile | null;
  userId: string;
  onRefresh: () => void;
  onSignOut: () => void;
  /** تجهيز المرفق (ضغط الصورة). يُحقن في اختبار المتصفح بمؤخّر زمني. */
  prepareAttachment?: (file: File) => Promise<File>;
}) {
  const suspension = data.suspension;
  const appeal = data.appeal;
  const serverPage = serverPageFor(data);
  const [page, setPage] = useState<Page>(serverPage);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastKey, setToastKey] = useState(0);
  const inFlight = useRef(false);

  const goToPage = useCallback((next: Page) => {
    setPage(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // الحالة تتبع الخادم: قرار المراجعة (قبول/رفض) يصل من القراءة لا من محلي.
  useEffect(() => {
    setPage(serverPage);
  }, [serverPage]);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  // الروابط القانونية مسارات موجودة في التطبيق (/terms و/privacy).
  const openLegal = useCallback((kind: 'terms' | 'privacy') => {
    if (typeof window !== 'undefined') window.location.assign(`/${kind}`);
  }, []);

  const submit = useCallback(
    async (reason: string, file: File) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setBusy(true);
      setServerError(null);
      try {
        // الرفع الفعلي إلى bucket خاص في مجلد صاحب الجلسة وحده.
        const upload = await uploadAppealAttachment(userId, file);
        if (!upload.ok) {
          setServerError(upload.error);
          return;
        }
        // الطعن عبر الخادم: التعطيل من auth.uid() والنص والمرفق فقط.
        const result = await submitAppeal({ reason: reason.trim(), attachmentPath: upload.path });
        if (!result.ok) {
          setServerError(result.error || APPEAL_SEND_FAILED);
          return;
        }
        setToast(APPEAL_RECEIVED_TOAST);
        setToastKey((key) => key + 1);
        goToPage('pending');
        onRefresh();
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [goToPage, onRefresh, userId],
  );

  const openAppealForm = useCallback(() => {
    if (page === 'pending') {
      goToPage('pending');
      return;
    }
    setServerError(null);
    goToPage('form');
  }, [goToPage, page]);

  const resultCopy = describeAppealResult(appeal?.status, appeal?.review_note);

  return (
    <div dir="rtl" className="aani-susp" data-testid="suspension-screen" data-page={page}>
      {page === 'status' && (
        <SuspensionStatusPage
          profile={profile}
          userId={userId}
          suspension={suspension}
          hasPendingAppeal={isOpenAppealStatus(appeal?.status)}
          reason={suspension?.reason ?? ''}
          onOpenAppeal={openAppealForm}
          onSignOut={onSignOut}
          onOpenLegal={openLegal}
        />
      )}

      {page === 'form' && (
        <SuspensionAppealForm
          busy={busy}
          serverError={serverError}
          prepareAttachment={prepareAttachment}
          onSubmit={(reason, file) => void submit(reason, file)}
          onBack={() => goToPage('status')}
          onCancel={() => goToPage('status')}
        />
      )}

      {page === 'pending' && (
        <SuspensionPendingPage profile={profile} userId={userId} appeal={appeal} />
      )}

      {page === 'result' && (
        <SuspensionResultPage
          profile={profile}
          userId={userId}
          appeal={appeal}
          result={resultCopy}
          stillSuspended={data.suspended}
          onRefresh={onRefresh}
          onSignOut={onSignOut}
        />
      )}

      <SuspensionToast key={toastKey} message={toast} onDismiss={dismissToast} />
    </div>
  );
}

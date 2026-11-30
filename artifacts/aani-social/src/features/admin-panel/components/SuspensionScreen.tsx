/**
 * شاشة الحساب المعطّل — ثلاث صفحات بهوية واحدة (أسود/أبيض، RTL، عربية).
 *
 *   1) الحالة: صورة الحساب واسمه ومعرّفه، سبب التعطيل الحقيقي من القاعدة،
 *      توضيح أن الملف والتفاعل غير متاحين للآخرين، وزر «طلب مراجعة».
 *   2) تقديم الطلب: نص الاعتراض (5 أحرف على الأقل بعد إزالة المسافات) ومرفق
 *      صورة إلزامي (PNG/JPG/WEBP، حتى 10MB) برفع فعلي إلى bucket خاص.
 *   3) قيد المراجعة / نتيجة المراجعة: الطلب يُقرأ من الخادم، ولا قرار محلي.
 *
 * كل ما يُعرض هنا مصدره `aani_admin_my_suspension()`: لا `setTimeout` ولا حالة
 * `appealSubmitted` مرجعية، ولا اسم أو صورة أو سبب تجريبي.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { toast } from 'sonner';
import DefaultAvatar from '@/components/DefaultAvatar';
import type { Profile } from '@/lib/types';
import type { AdminMySuspension } from '../types';
import { submitAppeal } from '../services/rpc';
import { uploadAppealAttachment } from '../services/appealAttachments';
import {
  APPEAL_MAX_ATTACHMENT_BYTES,
  APPEAL_MESSAGES,
  APPEAL_STATUS_LABEL,
  describeAppealResult,
  formatAppealDate,
  isOpenAppealStatus,
  validateAppealAttachment,
  validateAppealReason,
} from '../services/appealPolicy';
import './SuspensionScreen.css';

type Page = 'status' | 'form' | 'pending' | 'result';

function appealPage(data: AdminMySuspension): Page {
  const appeal = data.appeal;
  if (appeal && isOpenAppealStatus(appeal.status)) return 'pending';
  if (appeal && (appeal.status === 'accepted' || appeal.status === 'rejected')) return 'result';
  return 'status';
}

function AccountIdentity({ profile, userId }: { profile?: Profile | null; userId: string }) {
  const name = profile?.full_name?.trim() || profile?.username?.trim() || 'حسابك';
  const username = profile?.username?.trim() ? `@${profile.username.trim()}` : `#${userId.slice(0, 8)}`;
  return (
    <div className="aani-susp__identity">
      <div className="aani-susp__avatar" aria-hidden="true">
        {profile?.avatar_url ? (
          <img src={profile.avatar_url} alt="" />
        ) : (
          <DefaultAvatar gender={profile?.gender} className="aani-susp__avatar-fallback" />
        )}
      </div>
      <p className="aani-susp__name" data-testid="suspension-account-name">{name}</p>
      <p className="aani-susp__username" dir="ltr">{username}</p>
    </div>
  );
}

export default function SuspensionScreen({
  data,
  profile = null,
  userId,
  onRefresh,
  onSignOut,
}: {
  data: AdminMySuspension;
  profile?: Profile | null;
  userId: string;
  onRefresh: () => void;
  onSignOut: () => void;
}) {
  const suspension = data.suspension;
  const appeal = data.appeal;
  const serverPage = appealPage(data);
  const [page, setPage] = useState<Page>(serverPage);

  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // الصفحة تتبع الخادم: نتيجة القرار أو الرفع تصل من القراءة لا من حالة محلية.
  useEffect(() => {
    setPage(serverPage);
  }, [serverPage]);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const reasonCheck = useMemo(() => validateAppealReason(reason), [reason]);

  const setPickedFile = useCallback((next: File | null) => {
    setError(null);
    if (!next) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }
    const check = validateAppealAttachment({ name: next.name, type: next.type, size: next.size });
    if (!check.ok) {
      setFile(null);
      setPreviewUrl(null);
      setError(check.message);
      toast.error(check.message);
      return;
    }
    setFile(next);
    setPreviewUrl(URL.createObjectURL(next));
  }, []);

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    setPickedFile(event.target.files?.[0] ?? null);
    // يُسمح باختيار الملف نفسه مرة أخرى (استبدال) دون تغيير القيمة.
    event.target.value = '';
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    setPickedFile(event.dataTransfer?.files?.[0] ?? null);
  };

  const submit = async () => {
    if (inFlight.current) return;
    if (!reasonCheck.ok) {
      setError(reasonCheck.message);
      toast.error(reasonCheck.message);
      return;
    }
    if (!file) {
      setError(APPEAL_MESSAGES.attachmentRequired);
      toast.error(APPEAL_MESSAGES.attachmentRequired);
      return;
    }
    if (isOpenAppealStatus(appeal?.status)) {
      setError(APPEAL_MESSAGES.pending);
      toast.error(APPEAL_MESSAGES.pending);
      return;
    }

    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const upload = await uploadAppealAttachment(userId, file);
      if (!upload.ok) {
        setError(upload.error);
        toast.error(upload.error);
        return;
      }
      const result = await submitAppeal({ reason: reason.trim(), attachmentPath: upload.path });
      if (!result.ok) {
        setError(result.error || APPEAL_MESSAGES.generic);
        toast.error(result.error || APPEAL_MESSAGES.generic);
        return;
      }
      toast.success('تم إرسال طلبك للمراجعة.');
      setPage('pending');
      onRefresh();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const resultCopy = describeAppealResult(appeal?.status, appeal?.review_note);

  return (
    <div dir="rtl" className="aani-susp" data-testid="suspension-screen" data-page={page}>
      <div className="aani-susp__panel" key={page}>
        {page === 'status' && (
          <>
            <AccountIdentity profile={profile} userId={userId} />
            <h1 className="aani-susp__title" data-testid="suspension-title">تم تعليق حسابك</h1>

            <div className="aani-susp__card" data-testid="suspension-reason-card">
              <p className="aani-susp__label">سبب التعطيل</p>
              <p className="aani-susp__reason" data-testid="suspension-reason-text">
                {suspension?.reason?.trim() || 'لم يُسجَّل سبب نصّي لهذا التعطيل.'}
              </p>
              <div className="aani-susp__meta">
                <span>بدأ في</span>
                <span dir="ltr">{formatAppealDate(suspension?.start_at)}</span>
              </div>
              <div className="aani-susp__meta">
                <span>نوع التعطيل</span>
                <span>
                  {suspension?.end_at
                    ? `مؤقت حتى ${formatAppealDate(suspension.end_at)}`
                    : 'دائم حتى قرار المراجعة'}
                </span>
              </div>
            </div>

            <p className="aani-susp__note">
              ملفك الشخصي وتفاعلك غير متاحين للآخرين، ولا يمكنك النشر أو التعليق أو المراسلة أثناء
              التعطيل. بياناتك ومحادثاتك لم تُحذف.
            </p>
            <p className="aani-susp__note">
              يمكنك إرسال طلب مراجعة واحد ومتابعته من هنا. تُراجع الطلبات يدوياً، ولا توجد مهلة
              مضمونة لعرض النتيجة.
            </p>

            <button
              type="button"
              className="aani-susp__button aani-susp__button--primary"
              data-testid="suspension-appeal-button"
              onClick={() => {
                setError(null);
                setPage('form');
              }}
            >
              طلب مراجعة
            </button>
            <button type="button" className="aani-susp__link" data-testid="suspension-signout" onClick={onSignOut}>
              تسجيل الخروج
            </button>
          </>
        )}

        {page === 'form' && (
          <>
            <button
              type="button"
              className="aani-susp__back"
              data-testid="suspension-back"
              onClick={() => {
                setError(null);
                setPage('status');
              }}
            >
              <span aria-hidden="true">›</span> رجوع
            </button>
            <h1 className="aani-susp__title">طلب مراجعة</h1>

            <label className="aani-susp__field">
              <span className="aani-susp__label">سبب الاعتراض</span>
              <textarea
                className="aani-susp__textarea"
                data-testid="suspension-reason"
                rows={5}
                value={reason}
                placeholder="اشرح سبب اعتراضك على تعطيل الحساب"
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                }}
              />
              <span className="aani-susp__hint">
                5 أحرف على الأقل بعد إزالة المسافات
                {reason.trim() ? ` — ${reason.replace(/\s/g, '').length}` : ''}
              </span>
            </label>

            <div
              className={`aani-susp__dropzone${dragActive ? ' is-active' : ''}${file ? ' has-file' : ''}`}
              data-testid="suspension-dropzone"
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
            >
              {file && previewUrl ? (
                <div className="aani-susp__preview" data-testid="suspension-preview">
                  <img src={previewUrl} alt="معاينة الصورة الداعمة" />
                  <div className="aani-susp__preview-actions">
                    <button
                      type="button"
                      className="aani-susp__chip"
                      onClick={() => inputRef.current?.click()}
                    >
                      استبدال
                    </button>
                    <button
                      type="button"
                      className="aani-susp__chip aani-susp__chip--danger"
                      data-testid="suspension-remove-file"
                      onClick={() => setPickedFile(null)}
                    >
                      إزالة
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="aani-susp__upload"
                  data-testid="suspension-upload"
                  onClick={() => inputRef.current?.click()}
                >
                  <span className="aani-susp__upload-icon" aria-hidden="true">＋</span>
                  <span>اختر صورة داعمة</span>
                  <span className="aani-susp__hint">PNG أو JPG أو WEBP — حتى 10 ميجابايت</span>
                </button>
              )}
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="aani-susp__file"
                data-testid="suspension-file-input"
                onChange={onPick}
              />
            </div>

            {error && (
              <p className="aani-susp__error" role="alert" data-testid="suspension-error">{error}</p>
            )}

            <div className="aani-susp__actions">
              <button
                type="button"
                className="aani-susp__button aani-susp__button--ghost"
                data-testid="suspension-cancel"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setPage('status');
                }}
              >
                إلغاء
              </button>
              <button
                type="button"
                className="aani-susp__button aani-susp__button--primary"
                data-testid="suspension-submit"
                disabled={busy || !reasonCheck.ok || !file}
                onClick={() => void submit()}
              >
                {busy ? 'جارٍ الإرسال…' : 'إرسال الطلب'}
              </button>
            </div>
            <p className="aani-susp__hint aani-susp__hint--center">
              الحد الأقصى للملف {Math.round(APPEAL_MAX_ATTACHMENT_BYTES / (1024 * 1024))} ميجابايت.
            </p>
          </>
        )}

        {page === 'pending' && (
          <>
            <AccountIdentity profile={profile} userId={userId} />
            <div className="aani-susp__badge" data-testid="suspension-pending">
              <span className="aani-susp__dot" aria-hidden="true" />
              قيد المراجعة
            </div>
            <h1 className="aani-susp__title">استُلم طلبك</h1>
            <p className="aani-susp__note">
              يراجع فريق الإدارة طلبك يدوياً، وستظهر النتيجة هنا مباشرة بعد صدور القرار.
            </p>
            <div className="aani-susp__card">
              <div className="aani-susp__meta">
                <span>تاريخ الإرسال</span>
                <span dir="ltr">{formatAppealDate(appeal?.created_at)}</span>
              </div>
              <div className="aani-susp__meta">
                <span>حالة الطلب</span>
                <span>{APPEAL_STATUS_LABEL[appeal?.status ?? ''] ?? 'قيد المراجعة'}</span>
              </div>
            </div>
            <p className="aani-susp__note aani-susp__note--muted">
              لا يمكن إرسال طلب جديد أثناء وجود طلب مفتوح.
            </p>
            <button type="button" className="aani-susp__button aani-susp__button--ghost" onClick={onRefresh}>
              تحديث الحالة
            </button>
            <button type="button" className="aani-susp__link" data-testid="suspension-signout" onClick={onSignOut}>
              تسجيل الخروج
            </button>
          </>
        )}

        {page === 'result' && (
          <>
            <AccountIdentity profile={profile} userId={userId} />
            <h1
              className="aani-susp__title"
              data-testid="suspension-result"
              data-status={appeal?.status ?? ''}
            >
              {resultCopy.title}
            </h1>
            <div className="aani-susp__card" data-testid="suspension-result-card">
              <p className="aani-susp__label">
                {appeal?.status === 'rejected' ? 'سبب القرار' : 'القرار'}
              </p>
              <p className="aani-susp__reason" data-testid="suspension-result-message">
                {resultCopy.message}
              </p>
              <div className="aani-susp__meta">
                <span>تاريخ الطلب</span>
                <span dir="ltr">{formatAppealDate(appeal?.created_at)}</span>
              </div>
              <div className="aani-susp__meta">
                <span>حالة الطلب</span>
                <span>{APPEAL_STATUS_LABEL[appeal?.status ?? ''] ?? '—'}</span>
              </div>
            </div>
            {appeal?.status === 'accepted' && data.suspended && (
              <p className="aani-susp__note aani-susp__note--muted">
                يوجد تعطيل آخر فعّال على الحساب؛ يُرفع بقرار مستقل.
              </p>
            )}
            {appeal?.status === 'rejected' && (
              <button type="button" className="aani-susp__button aani-susp__button--ghost" onClick={onRefresh}>
                تحديث الحالة
              </button>
            )}
            <button type="button" className="aani-susp__link" data-testid="suspension-signout" onClick={onSignOut}>
              تسجيل الخروج
            </button>
          </>
        )}
      </div>
    </div>
  );
}

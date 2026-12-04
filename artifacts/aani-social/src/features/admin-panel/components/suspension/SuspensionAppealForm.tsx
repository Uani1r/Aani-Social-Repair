/**
 * صفحة تقديم طعن — مطابقة للمرجع البصري: زر رجوع، العنوان والوصف، حقل السبب
 * (5 أحرف على الأقل بعد إزالة المسافات)، منطقة رفع صورة أو مستند (PDF/DOC/DOCX)
 * بالسحب والإفلات والمعاينة والإزالة، أخطاء داخلية بالعربية، وأزرار الإلغاء
 * والإرسال.
 *
 * لا إرسال محلي ولا مؤقت يُحاكي الطلب: تُمرَّر القيم إلى `onSubmit` التي ترفع
 * الملف إلى bucket خاص ثم تستدعي `aani_admin_submit_appeal`.
 *
 * سباق الاختيار والضغط (يحسمه هذا الملف):
 *   * الاختيار الجديد يمسح الملف السابق فوراً، فلا يُرسل ملف اختيار سابق أبداً.
 *   * أثناء التجهيز: حالة «جارٍ تجهيز الصورة...» ظاهرة، وزر الإرسال معطّل،
 *     وCtrl+Enter لا يرسل (`submit` يتحقق من preparing).
 *   * نتيجة اختيار قديم وصلت بعد اختيار أحدث تُهمل: `createAppealSelectionGate`
 *     يضمن أن الأحدث وحده يفوز، فلا تستبدل معاينة الأحدث بنتيجة قديمة.
 */

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  APPEAL_MESSAGES,
  appealReasonLength,
  isImageAppealAttachment,
  validateAppealAttachment,
} from '../../services/appealPolicy';
import { prepareAppealAttachment } from '../../services/appealAttachments';
import { createAppealSelectionGate } from '../../services/appealSelection';

export default function SuspensionAppealForm({
  busy,
  serverError,
  onSubmit,
  onBack,
  onCancel,
  prepareAttachment = prepareAppealAttachment,
}: {
  busy: boolean;
  serverError: string | null;
  onSubmit: (reason: string, file: File) => void;
  onBack: () => void;
  onCancel: () => void;
  /** تجهيز المرفق (ضغط الصورة وفحصها). يُحقن في اختبار المتصفح بمؤخّر زمني. */
  prepareAttachment?: (file: File) => Promise<File>;
}) {
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // حارس الاختيار: أحدث اختيار وحده يفوز (انظر appealSelection).
  const selection = useRef(createAppealSelectionGate());

  // معاينة الصورة تُحرَّر عند تغييرها أو مغادرة الشاشة (بلا تسريب ذاكرة).
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // مغادرة الشاشة تُبطل أي تجهيز جارٍ، فلا يُسجَّل بعدها ملف.
  useEffect(() => () => selection.current.cancel(), []);

  // الضغط قبل فحص الحد النهائي (10MB) للصور وحدها؛ المستندات كما هي،
  // وفشل الضغط يُبقي الأصل فلا يُمنع الإرسال.
  const pickFile = async (next: File | null) => {
    const token = selection.current.begin();
    setFileError(null);

    if (!next) {
      setPreparing(false);
      setFile(null);
      setPreviewUrl(null);
      return;
    }

    // لا يبقى ملف الاختيار السابق قابلاً للإرسال أثناء تجهيز البديل.
    setFile(null);
    setPreviewUrl(null);
    setPreparing(true);

    let prepared: File;
    try {
      prepared = await prepareAttachment(next);
    } catch {
      // فشل التجهيز لا يمنع الطعن: يُفحص الملف الأصلي ويُرسل كما هو.
      prepared = next;
    }

    // نتيجة اختيار قديم (تجاوزه اختيار أحدث أو إزالة) تُهمل ولا تُعرض.
    const accepted = selection.current.settle(token, prepared);
    if (!accepted) return;
    setPreparing(false);

    const check = validateAppealAttachment({
      name: accepted.name,
      type: accepted.type,
      size: accepted.size,
    });
    if (!check.ok) {
      setFile(null);
      setPreviewUrl(null);
      setFileError(check.message);
      return;
    }
    setFile(accepted);
    // المعاينة للصور وحدها (بالملف المضغوط)؛ المستند يُعرض باسمه بلا معاينة صورة.
    setPreviewUrl(isImageAppealAttachment(accepted) ? URL.createObjectURL(accepted) : null);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    void pickFile(event.target.files?.[0] ?? null);
    // يُسمح باختيار الملف نفسه مرة أخرى (استبدال).
    event.target.value = '';
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    void pickFile(event.dataTransfer?.files?.[0] ?? null);
  };

  const submit = () => {
    // لا إرسال أثناء الإرسال ولا أثناء تجهيز الملف (الملف السابق ممسوح).
    if (busy || preparing) return;
    const reasonCheck = appealReasonLength(reason);
    const reasonMessage = reasonCheck < 5 ? APPEAL_MESSAGES.reasonTooShort : null;
    const fileMessage = file ? null : APPEAL_MESSAGES.attachmentRequired;
    setReasonError(reasonMessage);
    setFileError(fileMessage);
    if (reasonMessage) {
      textareaRef.current?.focus();
      return;
    }
    if (fileMessage || !file) return;
    onSubmit(reason.trim(), file);
  };

  return (
    <div className="aani-susp__view aani-susp__view--form" data-testid="suspension-form">
      <button type="button" className="aani-susp__back" data-testid="suspension-back" onClick={onBack}>
        <span aria-hidden="true">→</span> رجوع
      </button>

      <h1 className="aani-susp__form-title">طلب مراجعة القرار</h1>
      <p className="aani-susp__form-subtitle">
        اشرح بإيجاز سبب اعتقادك بأن تعليق الحساب كان غير صحيح. سيقوم فريقنا بمراجعة طلبك.
      </p>

      <div className="aani-susp__group">
        <label className="aani-susp__label" htmlFor="aani-appeal-reason">سبب الاعتراض</label>
        <textarea
          id="aani-appeal-reason"
          ref={textareaRef}
          className="aani-susp__textarea"
          data-testid="suspension-reason"
          placeholder="اكتب تفاصيل اعتراضك هنا بوضوح..."
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            if (appealReasonLength(event.target.value) >= 5) setReasonError(null);
          }}
          onKeyDown={(event) => {
            if (event.ctrlKey && event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              onBack();
            }
          }}
        />
        {reasonError && (
          <div className="aani-susp__error" role="alert" data-testid="suspension-reason-error">
            {reasonError}
          </div>
        )}
      </div>

      <div className="aani-susp__group">
        <label className="aani-susp__label">مستندات أو لقطات شاشة داعمة</label>

        <div
          className={`aani-susp__upload${dragging ? ' is-dragover' : ''}${file ? ' has-file' : ''}${
            preparing ? ' is-preparing' : ''
          }`}
          data-testid="suspension-dropzone"
          aria-busy={preparing}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="aani-susp__upload-input"
            data-testid="suspension-file-input"
            onChange={onPick}
          />

          {preparing ? (
            <div
              className="aani-susp__preparing"
              role="status"
              aria-live="polite"
              data-testid="suspension-preparing"
            >
              <span className="aani-susp__spinner" aria-hidden="true" />
              <div className="aani-susp__preparing-text">
                <div className="aani-susp__preparing-title">جارٍ تجهيز الصورة...</div>
                <div className="aani-susp__preparing-hint">
                  يُضغط الملف ويُفحص قبل الإرسال. قد يستغرق لحظات.
                </div>
              </div>
            </div>
          ) : file ? (
            <div className="aani-susp__preview" data-testid="suspension-preview">
              <button
                type="button"
                className="aani-susp__remove"
                title="إزالة الملف"
                data-testid="suspension-remove-file"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void pickFile(null);
                }}
              >
                ✕
              </button>
              {previewUrl ? (
                <img src={previewUrl} alt="معاينة الصورة" />
              ) : (
                <div className="aani-susp__preview-doc" data-testid="suspension-preview-doc" aria-hidden="true">
                  📄
                </div>
              )}
              <div className="aani-susp__preview-name" data-testid="suspension-preview-name">
                {file.name}
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="aani-susp__upload"
              data-testid="suspension-upload"
              style={{ border: 0, background: 'transparent', padding: 0, minHeight: 0, width: '100%' }}
              onClick={() => inputRef.current?.click()}
            >
              <div className="aani-susp__upload-icon">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 16V4" />
                  <path d="M7 9l5-5 5 5" />
                  <path d="M20 16v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2" />
                </svg>
              </div>
              <div className="aani-susp__upload-main">أضف صورة</div>
            </button>
          )}
        </div>

        {fileError && (
          <div className="aani-susp__error" role="alert" data-testid="suspension-file-error">
            {fileError}
          </div>
        )}
        {serverError && (
          <div className="aani-susp__error" role="alert" data-testid="suspension-server-error">
            {serverError}
          </div>
        )}
      </div>

      <div className="aani-susp__actions">
        <button
          type="button"
          className="aani-susp__cancel"
          data-testid="suspension-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          إلغاء
        </button>
        <button
          type="button"
          className="aani-susp__submit"
          data-testid="suspension-submit"
          disabled={busy || preparing}
          onClick={submit}
        >
          {busy ? 'جارٍ الإرسال...' : preparing ? 'جارٍ التجهيز...' : 'إرسال الطلب'}
        </button>
      </div>
    </div>
  );
}

/**
 * صفحة تقديم طعن — مطابقة للمرجع البصري: زر رجوع، العنوان والوصف، حقل السبب
 * (5 أحرف على الأقل بعد إزالة المسافات)، منطقة رفع صورة أو مستند (PDF/DOC/DOCX)
 * بالسحب والإفلات والمعاينة والإزالة، أخطاء داخلية بالعربية، وأزرار الإلغاء
 * والإرسال.
 *
 * لا إرسال محلي ولا مؤقت يُحاكي الطلب: تُمرَّر القيم إلى `onSubmit` التي ترفع
 * الملف إلى bucket خاص ثم تستدعي `aani_admin_submit_appeal`.
 */

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  APPEAL_MESSAGES,
  appealReasonLength,
  isImageAppealAttachment,
  validateAppealAttachment,
} from '../../services/appealPolicy';
import { prepareAppealAttachment } from '../../services/appealAttachments';

export default function SuspensionAppealForm({
  busy,
  serverError,
  onSubmit,
  onBack,
  onCancel,
}: {
  busy: boolean;
  serverError: string | null;
  onSubmit: (reason: string, file: File) => void;
  onBack: () => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // معاينة الصورة تُحرَّر عند تغييرها أو مغادرة الشاشة (بلا تسريب ذاكرة).
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // الضغط قبل فحص الحد النهائي (10MB) للصور وحدها؛ المستندات كما هي،
  // وفشل الضغط يُبقي الأصل فلا يُمنع الإرسال.
  const pickFile = async (next: File | null) => {
    if (!next) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }
    const prepared = await prepareAppealAttachment(next);
    const check = validateAppealAttachment({ name: prepared.name, type: prepared.type, size: prepared.size });
    if (!check.ok) {
      setFile(null);
      setPreviewUrl(null);
      setFileError(check.message);
      return;
    }
    setFileError(null);
    setFile(prepared);
    // المعاينة للصور وحدها (بالملف المضغوط)؛ المستند يُعرض باسمه بلا معاينة صورة.
    setPreviewUrl(isImageAppealAttachment(prepared) ? URL.createObjectURL(prepared) : null);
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
    if (busy) return;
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
          className={`aani-susp__upload${dragging ? ' is-dragover' : ''}${file ? ' has-file' : ''}`}
          data-testid="suspension-dropzone"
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

          {file ? (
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
          disabled={busy}
          onClick={submit}
        >
          {busy ? 'جارٍ الإرسال...' : 'إرسال الطلب'}
        </button>
      </div>
    </div>
  );
}

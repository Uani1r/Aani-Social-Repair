/**
 * عناصر واجهة لوحة الإدارة — أبيض وأسود فقط.
 *
 * لا لون دلالي هنا: النجاح والفشل والحذف تُعرض كلها بالأبيض والرمادي والأسود
 * (نص الرسالة نفسه يوضّح النتيجة). الأنماط في console.css، والقيم في theme.ts.
 */

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import { X } from 'lucide-react';
import DefaultAvatar from '@/components/DefaultAvatar';
import { useMediaUrl } from '@/lib/mediaAccess';
import { CONSOLE_COLORS, CONSOLE_FONT } from '../../console/theme';
import { CONSOLE_PAGE_SIZE } from '../../console/format';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function ConsoleButton({
  children,
  onClick,
  variant = 'primary',
  disabled,
  block,
  ariaLabel,
  style,
  testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  block?: boolean;
  ariaLabel?: string;
  style?: CSSProperties;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      className={`aani-console-button aani-console-button--${variant}${block ? ' aani-console-button--block' : ''}`}
      style={style}
    >
      {children}
    </button>
  );
}

/** حقل نصّي بأسلوب اللوحة. */
export function ConsoleInput({
  value,
  onChange,
  placeholder,
  ltr,
  type = 'text',
  min,
  max,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ltr?: boolean;
  type?: 'text' | 'number' | 'datetime-local';
  min?: number;
  max?: number;
  ariaLabel?: string;
}) {
  return (
    <input
      className="aani-console-input"
      value={value}
      type={type}
      min={min}
      max={max}
      dir={ltr ? 'ltr' : undefined}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

/** منطقة نصّ متعددة الأسطر (رسالة طعن، ملاحظة قرار). */
export function ConsoleTextarea({
  value,
  onChange,
  placeholder,
  rows = 3,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  ariaLabel?: string;
}) {
  return (
    <textarea
      className="aani-console-textarea"
      value={value}
      rows={rows}
      aria-label={ariaLabel}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="aani-console-field">
      <span className="aani-console-field__label">{label}</span>
      {children}
    </label>
  );
}

/** حقل بحث فعّال (يبحث خادمياً حيث يدعم الخادم البحث). */
export function SearchField({
  value,
  onChange,
  placeholder = 'بحث',
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  return (
    <div className="aani-console-search">
      <input
        className="aani-console-search__input"
        type="search"
        value={value}
        aria-label={ariaLabel ?? placeholder}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {value ? (
        <button type="button" className="aani-console-search__clear" aria-label="مسح البحث" onClick={() => onChange('')}>
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** شريط تبويبات أفقي (نوع Segmented Control). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="aani-console-segmented" role="tablist" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          className={`aani-console-segmented__tab${value === option.id ? ' is-active' : ''}`}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** مفتاح تشغيل/إيقاف للحالة الحقيقية للصلاحية. */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`aani-console-toggle${checked ? ' is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="aani-console-toggle__knob" aria-hidden="true" />
    </button>
  );
}

/** زر تنقّل بين الصفحات (الخادم يحسب total). */
export function Pagination({
  page,
  total,
  loading,
  onChange,
}: {
  page: number;
  total: number;
  loading?: boolean;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(Math.max(total, 0) / CONSOLE_PAGE_SIZE));
  return (
    <div className="aani-console-pagination">
      <ConsoleButton variant="ghost" disabled={loading || page <= 1} onClick={() => onChange(page - 1)}>
        السابق
      </ConsoleButton>
      <span
        className="aani-console-pagination__label"
        data-testid="pagination-label"
        data-page={page}
        data-pages={pages}
      >
        صفحة {page} من {pages}
      </span>
      <ConsoleButton variant="ghost" disabled={loading || page >= pages} onClick={() => onChange(page + 1)}>
        التالي
      </ConsoleButton>
    </div>
  );
}

/** وسم حالة محايد (نجاح/رفض/تعطيل كلها بنفس الهوية). */
export function StatusPill({ children }: { children: ReactNode }) {
  return <span className="aani-console-pill">{children}</span>;
}

/** عدد حقيقي في رأس القسم. */
export function CountBadge({ value, label }: { value: number | null; label: string }) {
  return (
    <span className="aani-console-count" aria-label={label}>
      {typeof value === 'number' ? new Intl.NumberFormat('ar').format(value) : '—'}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="aani-console-empty">{children}</p>;
}

/** سطر رسالة نتيجة — بلا لون دلالي. */
export function ResultLine({ children }: { children: ReactNode }) {
  return <p className="aani-console-result">{children}</p>;
}

/** ملاحظة أمنية/توضيحية. */
export function Notice({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'strong' }) {
  return <p className={`aani-console-notice${tone === 'strong' ? ' is-strong' : ''}`}>{children}</p>;
}

/** صورة حساب أو الأيقونة الموحدة. */
export function ConsoleAvatar({ url, size = 44 }: { url: string | null | undefined; size?: number }) {
  const resolved = useMediaUrl(url);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  if (resolved && !failed) {
    return (
      <img
        className="aani-console-avatar"
        src={resolved}
        alt=""
        style={{ width: size, height: size }}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <span className="aani-console-avatar" style={{ width: size, height: size }} aria-hidden="true">
      <DefaultAvatar className="h-full w-full" />
    </span>
  );
}

/** إغلاق بـEscape للورقة/النافذة. */
function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);
}

/** ورقة سفلية (bottom sheet) تنزلق من الأسفل. */
export function ConsoleSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  useEscape(open, onClose);
  if (!open) return null;
  if (typeof document === 'undefined') return null;
  // بوابة إلى body: لا تتأثر بتحويلات/حدود الحاويات، وتعلو كل عناصر التطبيق.
  return createPortal(
    <div className="aani-console-portal" role="presentation">
      <div
        className="aani-console-overlay"
        data-testid="console-sheet-overlay"
        role="presentation"
        onClick={onClose}
      >
        <div
          className="aani-console-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={typeof title === 'string' ? title : undefined}
          data-testid="console-sheet"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="aani-console-sheet__handle" aria-hidden="true" />
          <div className="aani-console-sheet__header">
            <h2 className="aani-console-sheet__title">{title}</h2>
            <button type="button" className="aani-console-close" aria-label="إغلاق" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="aani-console-sheet__body" data-testid="console-sheet-body">
            {children}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** نافذة كاملة الشاشة (تفاصيل، محادثة، سجل). */
export function ConsoleModal({
  open,
  title,
  onClose,
  actions,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  useEscape(open, onClose);
  if (!open) return null;
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="aani-console-portal aani-console-portal--modal" role="presentation">
      <div
        className="aani-console-overlay aani-console-overlay--modal"
        data-testid="console-modal-overlay"
        role="presentation"
        onClick={onClose}
      >
        <div
          className="aani-console-modal"
          role="dialog"
          aria-modal="true"
          aria-label={typeof title === 'string' ? title : undefined}
          data-testid="console-modal"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="aani-console-modal__header">
            <button type="button" className="aani-console-close" aria-label="رجوع" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
            <h2 className="aani-console-modal__title">{title}</h2>
          </div>
          {actions ? <div className="aani-console-modal__actions">{actions}</div> : null}
          <div className="aani-console-modal__body" data-testid="console-modal-body">
            {children}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * نافذة تأكيد صغيرة (لا شاشة كاملة): سؤال وزرّا تأكيد/إلغاء فقط.
 *
 * الهوية أبيض/أسود صريحة وبلا ظلال أو ألوان أخرى: الخلفية #0A0A0A، النص
 * #FFFFFF، التأكيد أبيض بنص أسود #0A0A0A، والإلغاء #151515 بحد #333333.
 * Escape والنقر خارج النافذة يغلقانها كما في ConsoleModal.
 *
 * الطبقة (‎.aani-console-confirm) أعلى من الورقة/النافذة ودون عارض المرفقات،
 * فتُفتح من تفاصيل الحساب وتظهر فوقها لا خلفها.
 */
export function ConsoleConfirm({
  open,
  message,
  confirmLabel,
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  message: string;
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEscape(open, onCancel);
  if (!open) return null;
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="aani-console-confirm"
      data-testid="confirm-overlay"
      role="presentation"
      onClick={onCancel}
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        backgroundColor: 'rgba(10, 10, 10, 0.72)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={message}
        data-testid="console-confirm"
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(340px, calc(100vw - 32px))',
          boxSizing: 'border-box',
          padding: 20,
          borderRadius: 16,
          border: '1px solid #333333',
          backgroundColor: '#0A0A0A',
          color: '#FFFFFF',
        }}
      >
        <p data-testid="confirm-message" style={{ margin: 0, fontSize: 15, lineHeight: 1.7, color: '#FFFFFF' }}>
          {message}
        </p>
        {error ? (
          <p data-testid="confirm-error" style={{ margin: '12px 0 0', fontSize: 13, lineHeight: 1.7, color: '#FFFFFF' }}>
            {error}
          </p>
        ) : null}
        <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
          <button
            type="button"
            data-testid="confirm-accept"
            disabled={busy}
            onClick={onConfirm}
            style={{
              flex: 1,
              padding: '10px 12px',
              borderRadius: 10,
              border: 0,
              backgroundColor: '#FFFFFF',
              color: '#0A0A0A',
              font: 'inherit',
              fontWeight: 600,
              cursor: busy ? 'default' : 'pointer',
              opacity: busy ? 0.6 : 1,
            }}
          >
            {busy ? 'جارٍ التنفيذ…' : confirmLabel}
          </button>
          <button
            type="button"
            data-testid="confirm-cancel"
            disabled={busy}
            onClick={onCancel}
            style={{
              flex: 1,
              padding: '10px 12px',
              borderRadius: 10,
              border: '1px solid #333333',
              backgroundColor: '#151515',
              color: '#FFFFFF',
              font: 'inherit',
              cursor: busy ? 'default' : 'pointer',
            }}
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** مجموعة حقول بعنوان (الأساسية / الموقع والشبكة / الجهاز). */
export function DetailGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="aani-console-group">
      <h3 className="aani-console-group__title">{title}</h3>
      <dl className="aani-console-group__list">{children}</dl>
    </section>
  );
}

export function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="aani-console-detail">
      <dt className="aani-console-detail__label">{label}</dt>
      <dd className="aani-console-detail__value">{value}</dd>
    </div>
  );
}

/** جذر اللوحة: الخط والخلفية والهوية. */
export function ConsoleSurface({ children }: { children: ReactNode }) {
  return (
    <div
      dir="rtl"
      className="aani-console-root"
      style={{ backgroundColor: CONSOLE_COLORS.background, color: CONSOLE_COLORS.text, fontFamily: CONSOLE_FONT }}
    >
      {children}
    </div>
  );
}

/** حالة تحميل موحّدة داخل الأقسام. */
export function LoadingLine({ text = 'جارٍ التحميل…' }: { text?: string }) {
  return (
    <p className="aani-console-loading">
      <span className="aani-console-spinner" aria-hidden="true" />
      {text}
    </p>
  );
}

/**
 * خطّاف حالة عملية خادمية واحدة: يحفظ النتيجة كما أعادها الخادم
 * (نجاح/رفض) ولا يدّعي نجاحاً.
 */
export function useServerAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const run = useCallback(
    async (action: () => Promise<{ ok: boolean; error?: string }>, successText: string) => {
      setBusy(true);
      setMessage(null);
      setFailed(false);
      try {
        const result = await action();
        if (result.ok) {
          setMessage(successText);
          return true;
        }
        setFailed(true);
        setMessage(`رفض الخادم: ${result.error ?? 'سبب غير معلن'}`);
        return false;
      } catch (error) {
        setFailed(true);
        setMessage(`فشل الطلب: ${error instanceof Error ? error.message : 'خطأ غير متوقع'}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const reset = useCallback(() => {
    setMessage(null);
    setFailed(false);
  }, []);

  return { busy, message, failed, run, reset };
}

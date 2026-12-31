import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import {
  formatAccountCreatedDate,
  formatAccountCreatedTime,
  formatFounderNumber,
  isValidCreatedAt,
  isValidFounderNumber,
  loadAccountMiniInfo,
  type AccountMiniInfo,
} from '@/lib/accountMiniInfo';

/**
 * قائمة Micro-Popover صغيرة تفتح بالضغط على اسم المستخدم وحده.
 *
 * - العنصر الأصلي (children) يبقى كما هو بصرياً؛ الحاوية والزر شفافان.
 * - المحتوى مرتبط بمعرّف الحساب (userId) لا باسم المستخدم.
 * - إن مرّر الأب founder_number وcreated_at الصحيحين استُخدما مباشرة بلا طلب.
 * - وإلا يُقرأ من `aani_public_profile` بذاكرة مشتركة وطلب مدموج لكل حساب.
 * - قائمة واحدة مفتوحة في التطبيق: فتح أخرى يغلق السابقة.
 */

type PopoverState = {
  status: 'idle' | 'loading' | 'ready' | 'error';
  info: AccountMiniInfo | null;
  error: string;
};

// تنسيق القائمة الواحدة المفتوحة عبر كل استعمالات المكوّن.
let activePopoverId: string | null = null;
const activeListeners = new Set<(id: string | null) => void>();

function publishActive(id: string | null): void {
  activePopoverId = id;
  activeListeners.forEach(listener => listener(id));
}

export interface UsernamePopoverProps {
  userId?: string | null;
  /** اسم المستخدم المعروض؛ يُستخدم للتحقق من الهوية فقط ولا يُستنتج منه الرقم. */
  username?: string | null;
  founderNumber?: number | null;
  createdAt?: string | null;
  children: ReactNode;
  className?: string;
}

export default function UsernamePopover({
  userId,
  founderNumber,
  createdAt,
  children,
  className = '',
}: UsernamePopoverProps) {
  const instanceId = useId();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [state, setState] = useState<PopoverState>({ status: 'idle', info: null, error: '' });

  const accountId = typeof userId === 'string' ? userId.trim() : '';
  const accountIdRef = useRef(accountId);
  accountIdRef.current = accountId;
  const hasDirectInfo = isValidFounderNumber(founderNumber) && isValidCreatedAt(createdAt);
  const directInfo: AccountMiniInfo | null = hasDirectInfo
    ? { founderNumber, createdAt }
    : null;

  // إغلاق هذه القائمة عند فتح قائمة أخرى (قائمة واحدة مفتوحة فقط).
  useEffect(() => {
    const listener = (activeId: string | null) => {
      if (activeId !== instanceId) setOpen(false);
    };
    activeListeners.add(listener);
    if (activePopoverId !== null && activePopoverId !== instanceId) setOpen(false);
    return () => {
      activeListeners.delete(listener);
      if (activePopoverId === instanceId) activePopoverId = null;
    };
  }, [instanceId]);

  // تغيّر الحساب المرتبط بالعنصر يغلق القائمة ويمحو بيانات الحساب السابق.
  useEffect(() => {
    setOpen(false);
    setState({ status: 'idle', info: null, error: '' });
    if (activePopoverId === instanceId) publishActive(null);
  }, [accountId, instanceId]);

  const load = useCallback(async (force: boolean) => {
    if (!accountId) return;
    setState({ status: 'loading', info: null, error: '' });
    const result = await loadAccountMiniInfo(accountId, force);
    // لا تُسند نتيجة حساب سابق بعد تغيّر الحساب المرتبط بالعنصر.
    if (accountIdRef.current !== accountId) return;
    if (result.ok) {
      setState({ status: 'ready', info: result.info, error: '' });
    } else {
      setState({ status: 'error', info: null, error: result.error });
    }
  }, [accountId]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger || typeof window === 'undefined') return;
    const rect = trigger.getBoundingClientRect();
    const halfWidth = 66;
    const viewportWidth = window.innerWidth || 360;
    const center = rect.left + rect.width / 2;
    const left = Math.max(halfWidth + 8, Math.min(viewportWidth - halfWidth - 8, center));
    const top = Math.min(rect.bottom + 10, Math.max(8, (window.innerHeight || 640) - 110));
    setPosition({ top, left });
  }, []);

  // عند الفتح: قراءة البيانات (من الأب أو من المصدر المخزّن) وتحديد الموضع.
  useEffect(() => {
    if (!open) return undefined;
    if (directInfo) {
      setState({ status: 'ready', info: directInfo, error: '' });
    } else if (accountId) {
      void load(false);
    } else {
      setState({ status: 'error', info: null, error: 'لا يوجد معرّف حساب.' });
    }
    updatePosition();
    const onViewportChange = () => updatePosition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
    // directInfo مشتق من قيمتين أوليتين؛ لا نعيد التحميل عند كل تصيير.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accountId, hasDirectInfo, founderNumber, createdAt, load, updatePosition]);

  // الإغلاق بالضغط خارج القائمة أو بمفتاح Escape.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
      publishActive(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      publishActive(null);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const toggle = (event: { stopPropagation: () => void; preventDefault?: () => void }) => {
    event.stopPropagation();
    if (!accountId) return;
    if (open) {
      setOpen(false);
      if (activePopoverId === instanceId) publishActive(null);
    } else {
      publishActive(instanceId);
      setOpen(true);
    }
  };

  if (!accountId) {
    return <span className={className}>{children}</span>;
  }

  const info = state.info ?? directInfo;
  const ready = info !== null
    && state.status !== 'loading'
    && state.status !== 'error';
  const dateText = ready ? formatAccountCreatedDate(info.createdAt) : '';
  const timeText = ready ? formatAccountCreatedTime(info.createdAt) : '';
  const canRenderValues = ready && dateText !== '' && timeText !== '';

  const popover = open && typeof document !== 'undefined' ? createPortal(
    <div
      ref={popoverRef}
      id={`micro-account-popover-${instanceId}`}
      className="micro-account-popover is-open"
      dir="rtl"
      role="dialog"
      aria-label="معلومات الحساب"
      aria-hidden="false"
      style={position ? { top: `${position.top}px`, left: `${position.left}px` } : undefined}
      onClick={event => event.stopPropagation()}
    >
      {(state.status === 'loading' || state.status === 'idle') && !directInfo ? (
        <div className="mp-state" role="status">جارٍ التحميل…</div>
      ) : state.status === 'error' && !directInfo ? (
        <div className="mp-state mp-error" role="alert">
          <span>تعذر تحميل البيانات.</span>
          <button
            type="button"
            className="mp-retry"
            onClick={event => {
              event.stopPropagation();
              void load(true);
            }}
          >
            إعادة المحاولة
          </button>
        </div>
      ) : canRenderValues ? (
        <>
          <div className="mp-number" dir="ltr">
            <span>#</span>{info.founderNumber}
          </div>
          <div className="mp-divider" />
          <div className="mp-date">{dateText}</div>
          <div className="mp-time">{timeText}</div>
        </>
      ) : (
        <div className="mp-state mp-error" role="alert">تعذر تحميل البيانات.</div>
      )}
    </div>,
    document.body,
  ) : null;

  return (
    <span className={`username-popover-wrap ${className}`.trim()}>
      <span
        ref={triggerRef}
        className={`js-username-trigger${open ? ' is-open' : ''}`}
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`micro-account-popover-${instanceId}`}
        onClick={event => {
          event.preventDefault();
          toggle(event);
        }}
        onKeyDown={event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          toggle(event);
        }}
        onPointerDown={event => event.stopPropagation()}
        onTouchStart={event => event.stopPropagation()}
      >
        {children}
      </span>
      {popover}
    </span>
  );
}

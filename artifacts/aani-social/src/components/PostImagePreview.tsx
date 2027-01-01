import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { forgetMediaFailure, resolveMediaUrl, resolveMediaUrlSync } from '@/lib/mediaAccess';

/** نص الفشل الظاهر — لا وصف داخلي ولا بيانات مستخدم. */
const MEDIA_FAILED_LABEL = 'تعذّر تحميل الصورة';
/** نص الانتظار: لا يوهم بالفشل قبل انتهاء المحاولة. */
const MEDIA_LOADING_LABEL = 'جارٍ تحميل الصورة';
/** نص إجراء المحاولة في تلميح العنصر وحده. */
const MEDIA_RETRY_HINT = 'اضغط لإعادة المحاولة.';

type Point = { x: number; y: number };
type PinchStart = { distance: number; scale: number };

function distanceBetween(first: Point, second: Point) {
  return Math.hypot(second.x - first.x, second.y - first.y);
}

export default function PostImagePreview({ src, alt, className, loading = 'lazy' }: {
  src: string;
  alt: string;
  className?: string;
  /** الصور خارج مجال العرض الأولي تُحمَّل كسولاً؛ الصورة الظاهرة تُمرّر eager. */
  loading?: 'lazy' | 'eager';
}) {
  // توقيع داخلي: بعض المستدعين يمرّرون رابطاً مخزّناً كما هو (شبكة المحفوظات،
  // المشاركات). عند تفعيل التوقيع الإلزامي لا يُعرض رابط مخزّن ميت بدل الصورة:
  // الرابط الموقّع وحده، والفشل يُعلن نفسه بمساحة محايدة وضغطة إعادة محاولة.
  const [nonce, setNonce] = useState(0);
  const mediaHostRef = useRef<HTMLSpanElement | null>(null);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => resolveMediaUrlSync(src));
  const [settled, setSettled] = useState<boolean>(() => resolveMediaUrlSync(src) !== null);
  useEffect(() => {
    let active = true;
    let observer: IntersectionObserver | null = null;
    const immediate = resolveMediaUrlSync(src);
    setResolvedSrc(immediate);
    setSettled(immediate !== null);
    // الرابط المخزن الصالح لا يحتاج طلب توقيع جديد.
    if (immediate) {
      return () => {
        active = false;
      };
    }
    const startResolution = () => {
      if (!active) return;
      void resolveMediaUrl(src).then(url => {
        if (!active) return;
        // لا نعرض رابطاً مخزناً ميتاً عند فشل التوقيع.
        setResolvedSrc(url);
        setSettled(true);
      });
    };
    // الصورة الأساسية الظاهرة فقط تبدأ التوقيع فوراً.
    if (loading === 'eager') {
      startResolution();
      return () => {
        active = false;
      };
    }
    const host = mediaHostRef.current;
    // احتياط للمتصفحات التي لا تدعم IntersectionObserver.
    if (!host || typeof IntersectionObserver === 'undefined') {
      startResolution();
      return () => {
        active = false;
      };
    }
    observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer?.disconnect();
      startResolution();
    }, {
      rootMargin: '400px 0px',
    });
    observer.observe(host);
    return () => {
      active = false;
      observer?.disconnect();
    };
  }, [src, nonce, loading]);
  const [isOpen, setIsOpen] = useState(false);
  const [scale, setScale] = useState(1);
  const holdTimerRef = useRef<number | null>(null);
  const holdPointerRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const pointersRef = useRef(new Map<number, Point>());
  const pinchStartRef = useRef<PinchStart | null>(null);

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdPointerRef.current = null;
  };

  useEffect(() => {
    if (!isOpen) return;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);

    return () => {
      document.body.style.overflow = previousBodyOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      pointersRef.current.clear();
      pinchStartRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
  }, []);

  // حالة غير جاهزة: مساحة مرئية بنفس حجم الصورة بدل صورة مكسورة أو إطار
  // فارغ. الانتظار بلا زر، والفشل بضغطة إعادة محاولة تعيد طلب الرابط الموقّع
  // وحده — لا رابط عام ولا إخفاء صامت.
  if (!resolvedSrc) {
    if (!settled) {
      return (
        <span ref={mediaHostRef} className="relative block w-full">
          <span
            data-aani-media-state="pending"
            aria-busy="true"
            className={`flex min-h-16 w-full items-center justify-center bg-zinc-900 ${className || ''}`}
          >
            <span className="text-xs text-zinc-500">{MEDIA_LOADING_LABEL}</span>
          </span>
        </span>
      );
    }
    return (
      <span ref={mediaHostRef} className="relative block w-full">
        <button
          type="button"
          data-aani-media-state="failed"
          aria-label={`${MEDIA_FAILED_LABEL}. ${MEDIA_RETRY_HINT}`}
          title={`${MEDIA_FAILED_LABEL}. ${MEDIA_RETRY_HINT}`}
          className={`flex min-h-16 w-full items-center justify-center bg-zinc-900 ${className || ''}`}
          // مسح تهدئة الفشل (30 ثانية) قبل الطلب: بدونه تُرَدّ إعادة المحاولة
          // من الذاكرة بلا محاولة فعلية، فيبقى الزر بلا أثر ظاهر.
          onClick={() => {
            forgetMediaFailure(src);
            setNonce(value => value + 1);
          }}
        >
          <span className="text-xs text-zinc-400">{MEDIA_FAILED_LABEL}</span>
        </button>
      </span>
    );
  }

  const handleImagePointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (!event.isPrimary) {
      clearHold();
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    clearHold();
    holdPointerRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      setScale(1);
      setIsOpen(true);
    }, 500);
  };

  const handleImagePointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const pointer = holdPointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 10) clearHold();
  };

  const handlePreviewPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer may already have been released by the browser.
    }

    if (pointers.size >= 2) {
      const pair = Array.from(pointers.values()).slice(0, 2);
      pinchStartRef.current = { distance: distanceBetween(pair[0], pair[1]), scale };
    }
  };

  const handlePreviewPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current;
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size < 2) return;

    const pair = Array.from(pointers.values()).slice(0, 2);
    const pinchStart = pinchStartRef.current;
    if (!pinchStart) {
      pinchStartRef.current = { distance: distanceBetween(pair[0], pair[1]), scale };
      return;
    }

    const nextScale = pinchStart.scale * distanceBetween(pair[0], pair[1]) / Math.max(pinchStart.distance, 1);
    setScale(Math.min(5, Math.max(1, nextScale)));
  };

  const handlePreviewPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
  };

  return (
    <span ref={mediaHostRef} className="relative block w-full">
      <img
        src={resolvedSrc ?? undefined}
        alt={alt}
        loading={loading}
        decoding="async"
        draggable={false}
        onDragStart={event => event.preventDefault()}
        onContextMenu={event => event.preventDefault()}
        onPointerDown={handleImagePointerDown}
        onPointerMove={handleImagePointerMove}
        onPointerUp={clearHold}
        onPointerCancel={clearHold}
        className={className}
      />

      {isOpen && createPortal(
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/95 p-3"
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الصورة"
          onClick={event => {
            event.stopPropagation();
            if (event.target === event.currentTarget) setIsOpen(false);
          }}
          style={{ touchAction: 'none' }}
        >
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="إغلاق معاينة الصورة"
            className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-black/80"
            style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
          >
            <X size={22} />
          </button>
          <div
            className="flex h-full w-full items-center justify-center overflow-hidden"
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerEnd}
            onPointerCancel={handlePreviewPointerEnd}
            onClick={event => {
              event.stopPropagation();
              if (event.target === event.currentTarget) setIsOpen(false);
            }}
            style={{ touchAction: 'none' }}
          >
            <img
              src={resolvedSrc ?? undefined}
              alt={alt}
              draggable={false}
              onDragStart={event => event.preventDefault()}
              className="max-h-[90dvh] max-w-[96vw] select-none object-contain"
              style={{ transform: `scale(${scale})`, transformOrigin: 'center', touchAction: 'none' }}
            />
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}

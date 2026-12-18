import { useEffect, useRef, useState, type ImgHTMLAttributes, type VideoHTMLAttributes } from 'react';

import { forgetMediaFailure, imageKitSignatureState, mediaDisplayState, useMediaUrlState } from '@/lib/mediaAccess';
import { reportSignedImageLoadError } from '@/lib/mediaSignDiagnostics';
import { probeMediaFailureOnce } from '@/lib/mediaProbe';
import {
  MEDIA_FAILED_LABEL,
  MEDIA_RETRY_HINT,
  mediaFailureText,
  videoFailureClassName,
} from '@/lib/mediaFailure';

export { MEDIA_FAILED_LABEL };

/** رمادي محايد أثناء الانتظار: لا يوهم بالنجاح ولا يكسر الحجم. */
const MEDIA_PENDING_PLACEHOLDER =
  'data:image/svg+xml;charset=utf-8,'
  + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">'
    + '<rect width="40" height="40" fill="#27272a"/></svg>',
  );

/**
 * بديل الفشل: رمادي مع علامة «صورة مقطوعة» — ظاهر ومميّز، فلا يُعرض بكسل
 * شفاف يُظنّ نجاحاً ولا يبقى إطار مكسور صامت.
 */
const MEDIA_FAILED_PLACEHOLDER =
  'data:image/svg+xml;charset=utf-8,'
  + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">'
    + '<rect width="40" height="40" fill="#27272a"/>'
    + '<path d="M11 13h18v14H11z" fill="none" stroke="#71717a" stroke-width="2"/>'
    + '<path d="M14 20l3 3 4-5 5 6" fill="none" stroke="#71717a" stroke-width="2"/></svg>',
  );

type SignedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & {
  src: string | null | undefined;
};

type SignedVideoProps = Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src' | 'poster'> & {
  src: string | null | undefined;
  poster?: string | null;
};

/**
 * صورة/فيديو من وسائط قد تكون محمية (bucket خاص أو ImageKit موقّع).
 * عند تفعيل التوقيع لا يُعرض شيء قبل وصول الرابط الموقّع، ولا يُعرض شيء إن
 * فشل التوقيع. والفشل **يُعلن نفسه**: بديل ظاهر + سمة `data-aani-media-state`
 * + ضغط واحد لإعادة المحاولة، فلا يبقى بكسل شفاف يوهم بأن الصورة وصلت.
 * تُستخدم داخل الخرائط (map) حيث لا يصح استدعاء الخطافات مباشرة.
 */
export function SignedImage({ src, ...rest }: SignedImageProps) {
  const [nonce, setNonce] = useState(0);
  // إعادة تحميل تلقائية واحدة لصورة فشل تحميل رابطها الموقّع (رابط انتهى أو
  // شبكة عابرة على Android) قبل إعلان الفشل، فلا يُعرض رمز صورة مكسورة أولاً.
  const autoRetriedRef = useRef(false);
  const { url, settled } = useMediaUrlState(src, nonce);
  const state = mediaDisplayState(url, settled);
  const label = rest.alt && rest.alt.trim() ? rest.alt : MEDIA_FAILED_LABEL;

  // حارس المحاولة يُصفَّر عند تغيّر المصدر: صورة جديدة تستحق محاولتها الأولى.
  useEffect(() => {
    autoRetriedRef.current = false;
  }, [src]);

  if (state === 'ready' && url) {
    return (
      <img
        {...rest}
        src={url}
        alt={rest.alt ?? ''}
        data-aani-media-state="ready"
        onLoad={event => {
          // نجاح التحميل يُصفّر الحارس: فشل لاحق في نفس المكوّن يُعاد مرة أخرى،
          // ولا حلقة لأن كل دورة تتطلب فشلاً جديداً بعد نجاح.
          autoRetriedRef.current = false;
          rest.onLoad?.(event);
        }}
        onError={event => {
          rest.onError?.(event);
          // تشخيص آمن: مصدر الرابط ونتيجة طلبه مرة واحدة لكل رابط —
          // يميّز رفض ImageKit (403) عن خطأ الشبكة أو نوع محتوى غير صورة.
          probeMediaFailureOnce(src);
          // فشل عنصر <img> الفعلي (لا الفحص المستقل): يُبلَّغ عنه في Debug وحده
          // مع حقائق آخر توقيع، فيُفرَّق الموقّع 200 ثم فشل الصورة عن فشل التوقيع.
          reportSignedImageLoadError(src, imageKitSignatureState(src));
          if (event.defaultPrevented || autoRetriedRef.current) return;
          autoRetriedRef.current = true;
          forgetMediaFailure(src);
          setNonce(value => value + 1);
        }}
      />
    );
  }

  if (state === 'pending') {
    return (
      <img
        {...rest}
        src={MEDIA_PENDING_PLACEHOLDER}
        alt={label}
        aria-busy
        data-aani-media-state="pending"
        data-aani-media-pending=""
      />
    );
  }

  return (
    <img
      {...rest}
      src={MEDIA_FAILED_PLACEHOLDER}
      alt={label}
      title={`${MEDIA_FAILED_LABEL}. اضغط لإعادة المحاولة.`}
      data-aani-media-state="failed"
      onClick={event => {
        rest.onClick?.(event);
        if (event.defaultPrevented) return;
        forgetMediaFailure(src);
        setNonce(value => value + 1);
      }}
    />
  );
}

export function SignedVideo({ src, poster, ...rest }: SignedVideoProps) {
  const [nonce, setNonce] = useState(0);
  const { url, settled } = useMediaUrlState(src, nonce);
  const resolvedPoster = useMediaUrlState(poster, nonce).url;
  const state = mediaDisplayState(url, settled);
  // أثناء الانتظار لا يُعرض عنصر فيديو فارغ يشوّش المشغّل.
  if (state === 'pending') return null;
  if (state === 'failed' || !url) {
    // فشل معلن بدل غياب صامت: مساحة مرئية محايدة تحفظ حجم الفيديو وأبعاده،
    // ونص ظاهر، وضغطة واحدة تعيد طلب الرابط الموقّع (بلا أي رابط عام).
    const label = mediaFailureText(rest['aria-label']);
    return (
      <button
        type="button"
        data-aani-media-state="failed"
        aria-label={`${label}. ${MEDIA_RETRY_HINT}`}
        title={`${MEDIA_FAILED_LABEL}. ${MEDIA_RETRY_HINT}`}
        className={videoFailureClassName(rest.className)}
        style={rest.style}
        onClick={() => {
          forgetMediaFailure(src);
          setNonce(value => value + 1);
        }}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-6 w-6 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="2.5" y="6.5" width="13" height="11" rx="2" />
          <path d="M15.5 10.5 21.5 7.5v9l-6-3z" />
          <path d="M4 3.5 20 20.5" />
        </svg>
        <span className="min-w-0">{label}</span>
      </button>
    );
  }
  return <video {...rest} src={url} poster={resolvedPoster ?? undefined} data-aani-media-state="ready" />;
}

import { useEffect, useRef, useState, type ImgHTMLAttributes, type Ref, type VideoHTMLAttributes } from 'react';

import { useDeferredVisibility } from '@/hooks/useDeferredVisibility';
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

type DataAttributes = { [key: `data-${string}`]: string | number | boolean | undefined };

type SignedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & DataAttributes & {
  src: string | null | undefined;
  /** يُستدعى بعد فشل إعادة المحاولة الواحدة، كي لا يبدأ المؤقت قبل حسم الوسيط. */
  onFinalError?: ImgHTMLAttributes<HTMLImageElement>['onError'];
  /** يُستدعى عند فشل التوقيع نفسه (لا يوجد عنصر صورة ليرسل حدث خطأ). */
  onUnavailable?: () => void;
  /** تأجيل بدء التوقيع حتى دخول العنصر مجال العرض (اختياري، افتراضي false). */
  deferUntilVisible?: boolean;
};

type SignedVideoProps = Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src' | 'poster'> & DataAttributes & {
  src: string | null | undefined;
  poster?: string | null;
  /** مرجع عنصر الفيديو للمكوّنات التي تدير التشغيل والتقدّم بنفسها. */
  videoRef?: Ref<HTMLVideoElement> | { current: HTMLVideoElement | null };
  /** يُستدعى بعد فشل إعادة المحاولة الواحدة، كي لا يُعلن الفيديو جاهزاً قبل حسمه. */
  onFinalError?: VideoHTMLAttributes<HTMLVideoElement>['onError'];
  /** يُستدعى عند فشل التوقيع نفسه (لا يوجد عنصر فيديو ليرسل حدث خطأ). */
  onUnavailable?: () => void;
  /** تأجيل بدء التوقيع/التحميل حتى دخول العنصر مجال العرض (اختياري، افتراضي false). */
  deferUntilVisible?: boolean;
};

/**
 * صورة/فيديو من وسائط قد تكون محمية (bucket خاص أو ImageKit موقّع).
 * عند تفعيل التوقيع لا يُعرض شيء قبل وصول الرابط الموقّع، ولا يُعرض شيء إن
 * فشل التوقيع. والفشل **يُعلن نفسه**: بديل ظاهر + سمة `data-aani-media-state`
 * + ضغط واحد لإعادة المحاولة، فلا يبقى بكسل شفاف يوهم بأن الصورة وصلت.
 * تُستخدم داخل الخرائط (map) حيث لا يصح استدعاء الخطافات مباشرة.
 */
function SignedImageImmediate({ src, onFinalError, onUnavailable, deferUntilVisible: _deferUntilVisible, ...rest }: SignedImageProps) {
  const [nonce, setNonce] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  // إعادة تحميل تلقائية واحدة لصورة فشل تحميل رابطها الموقّع (رابط انتهى أو
  // شبكة عابرة على Android) قبل إعلان الفشل، فلا يُعرض رمز صورة مكسورة أولاً.
  const autoRetriedRef = useRef(false);
  const unavailableNotifiedRef = useRef(false);
  const { url, settled } = useMediaUrlState(src, nonce);
  const state = mediaDisplayState(url, settled);
  const label = rest.alt && rest.alt.trim() ? rest.alt : MEDIA_FAILED_LABEL;

  // حارس المحاولة يُصفَّر عند تغيّر المصدر: صورة جديدة تستحق محاولتها الأولى.
  useEffect(() => {
    autoRetriedRef.current = false;
    unavailableNotifiedRef.current = false;
    setLoadFailed(false);
  }, [src]);

  // رابط جديد (مثل موقّع وصل متأخراً بعد فشل الرابط الأول) يبدأ بلا علم فشل
  // سابق، فلا يبقى بديل الفشل ظاهراً فوق صورة صالحة.
  useEffect(() => {
    setLoadFailed(false);
  }, [url]);

  // فشل التوقيع لا يمرّ بـonError لأن العنصر لم يُرسم أصلاً؛ يُعلن مرة واحدة.
  useEffect(() => {
    if (state === 'ready') {
      unavailableNotifiedRef.current = false;
      return;
    }
    if (state !== 'failed' || unavailableNotifiedRef.current) return;
    unavailableNotifiedRef.current = true;
    onUnavailable?.();
  }, [onUnavailable, state]);

  if (state === 'ready' && url && !loadFailed) {
    return (
      <img
        // محاولة جديدة = عنصر صورة جديد: إعادة المحاولة بعد الفشل بنفس الرابط
        // لا تُعيد الطلب في المتصفح، فلا يصل حدث الخطأ الثاني ولا يُعلن الفشل
        // النهائي أبداً. تغيير المفتاح مع `nonce` يجبر تحميلاً فعلياً جديداً.
        key={`aani-signed-image-${nonce}`}
        {...rest}
        src={url}
        alt={rest.alt ?? ''}
        data-aani-media-state="ready"
        onLoad={event => {
          // نجاح التحميل يُصفّر الحارس: فشل لاحق في نفس المكوّن يُعاد مرة أخرى،
          // ولا حلقة لأن كل دورة تتطلب فشلاً جديداً بعد نجاح.
          autoRetriedRef.current = false;
          setLoadFailed(false);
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
          if (event.defaultPrevented) return;
          if (autoRetriedRef.current) {
            setLoadFailed(true);
            onFinalError?.(event);
            return;
          }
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
        setLoadFailed(false);
      }}
    />
  );
}

export function SignedImage(props: SignedImageProps) {
  const { deferUntilVisible, ...restProps } = props;
  if (!deferUntilVisible) {
    return <SignedImageImmediate {...props} />;
  }
  return <SignedImageDeferred {...restProps} deferUntilVisible />;
}

function SignedImageDeferred(props: Omit<SignedImageProps, 'deferUntilVisible'> & { deferUntilVisible?: boolean }) {
  const { onFinalError, onUnavailable, deferUntilVisible: _defer, ...imgProps } = props;
  const hostRef = useRef<HTMLImageElement | null>(null);
  const visible = useDeferredVisibility(
    hostRef as unknown as { current: HTMLElement | null },
    true,
    props.src,
  );
  if (!visible) {
    return (
      <img
        ref={hostRef}
        {...imgProps}
        src={MEDIA_PENDING_PLACEHOLDER}
        alt={imgProps.alt ?? ''}
        aria-busy
        data-aani-media-state="pending"
        data-aani-media-pending=""
      />
    );
  }
  return <SignedImageImmediate {...props} deferUntilVisible={false} />;
}

function SignedVideoImmediate({
  src,
  poster,
  videoRef,
  onFinalError,
  onUnavailable,
  onError,
  onLoadedData,
  onPlaying,
  deferUntilVisible: _deferUntilVisible,
  ...rest
}: SignedVideoProps) {
  const [nonce, setNonce] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const videoRetriedRef = useRef(false);
  const unavailableNotifiedRef = useRef(false);
  const { url, settled } = useMediaUrlState(src, nonce);
  const resolvedPoster = useMediaUrlState(poster, nonce).url;
  const state = mediaDisplayState(url, settled);

  // فيديو/رابط جديد = محاولة جديدة مستقلة؛ لا يُورَّث فشل القصة السابقة.
  useEffect(() => {
    videoRetriedRef.current = false;
    unavailableNotifiedRef.current = false;
    setLoadFailed(false);
  }, [src]);

  // فشل التوقيع لا يمرّ بـonError لأن العنصر لم يُرسم أصلاً؛ يُعلن مرة واحدة
  // كي لا يبقى عارض القصة/أبرز القصص بلا مؤقت ولا انتقال.
  useEffect(() => {
    if (state === 'ready') {
      unavailableNotifiedRef.current = false;
      return;
    }
    if (state !== 'failed' || unavailableNotifiedRef.current) return;
    unavailableNotifiedRef.current = true;
    onUnavailable?.();
  }, [onUnavailable, state]);

  // أثناء الانتظار لا يُعرض عنصر فيديو فارغ يشوّش المشغّل.
  if (state === 'pending') return null;
  if (state === 'failed' || !url || loadFailed) {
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
          setLoadFailed(false);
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
  return <video
    ref={videoRef as Ref<HTMLVideoElement>}
    {...rest}
    src={url}
    poster={resolvedPoster ?? undefined}
    data-aani-media-state="ready"
    onLoadedData={event => {
      // first frame became available: this is real playback readiness, unlike
      // metadata alone which may resolve while decoding/loading still fails.
      videoRetriedRef.current = false;
      setLoadFailed(false);
      onLoadedData?.(event);
    }}
    onPlaying={event => {
      videoRetriedRef.current = false;
      setLoadFailed(false);
      onPlaying?.(event);
    }}
    onError={event => {
      onError?.(event);
      if (event.defaultPrevented) return;
      if (videoRetriedRef.current) {
        setLoadFailed(true);
        onFinalError?.(event);
        return;
      }
      videoRetriedRef.current = true;
      forgetMediaFailure(src);
      setNonce(value => value + 1);
    }}
  />;
}

export function SignedVideo(props: SignedVideoProps) {
  const { deferUntilVisible, ...restProps } = props;
  if (!deferUntilVisible) {
    return <SignedVideoImmediate {...props} />;
  }
  return <SignedVideoDeferred {...restProps} deferUntilVisible />;
}

function SignedVideoDeferred(props: Omit<SignedVideoProps, 'deferUntilVisible'> & { deferUntilVisible?: boolean }) {
  const hostRef = useRef<HTMLVideoElement | null>(null);
  const visible = useDeferredVisibility(
    hostRef as unknown as { current: HTMLElement | null },
    true,
    props.src,
  );
  if (!visible) {
    return (
      <video
        ref={hostRef}
        className={props.className}
        style={props.style}
        aria-hidden={props['aria-hidden']}
        aria-label={props['aria-label']}
        data-aani-media-state="pending"
        aria-busy
      />
    );
  }
  return <SignedVideoImmediate {...props} deferUntilVisible={false} />;
}

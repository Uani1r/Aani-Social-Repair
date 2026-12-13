// رفع الوسائط مباشرة إلى ImageKit.io مع ضغط وعزل صوت من جهة العميل.
//
// - الصور: ضغط دائم عبر mediaCompressor (avatar/cover/feedImage) — WebP مع
//   تحويل تلقائي إلى JPEG على iOS Safari + تصحيح EXIF.
// - الفيديو: ضغط H.264+AAC داخل MP4 بحد أقصى 720p عبر mediabunny، مع مسار
//   احتياطي آمن (متصفح قديم + ملف ≤24MB → يُرفع كما هو).
//   فيديوهات المحادثات المباشرة (ChatVideoRecorder): رفع الملف الأصلي مباشرة
//   دون ضغط عند تمرير خيار skipCompression=true، بعد اجتياز فحوصات الحجم
//   والمدة والنوع (≤60 ثانية، ≤25MB، صيغة مدعومة).
// - الصوت: voiceMessage يحوَّل إلى .m4a بتردد 44.1kHz متوافق مع iOS وAndroid.
// التوقيع الآمن (token/expire/signature) يأتي من الخادم الخلفي:
// GET /api/media/imagekit-auth (يستخدم IMAGEKIT_PRIVATE_KEY ولا يكشفه).
// الرابط العام الناتج يُسجَّل في supabase.ts فيُرجعه getPublicUrl.

import { supabase, registerUploadedMediaUrl } from '@/lib/supabase';
import { apiUrl } from '@/lib/apiBase';
import { isImageKitPrivateUploadEnabled, stripImageKitSignature } from '@/lib/mediaAccess';
import { safeExecute } from '@/lib/appErrors';
import { recordUploadLedgerReliably } from '@/lib/uploadLedgerQueue';
import {
  compressImage,
  compressVideo,
  extractAudio,
  isImagePreset,
  MAX_UPLOAD_BYTES,
  MediaTooLargeError,
  UNCOMPRESSIBLE_IMAGE_MAX_BYTES,
  type MediaPreset,
} from '@/utils/mediaCompressor';

export type UploadPhase = 'compressing' | 'extracting-audio' | 'uploading';

interface UploadOptions {
  file: File;
  path: string;
  /** نسبة الرفع نفسه (كما كانت) */
  onProgress?: (percent: number) => void;
  /** المرحلة الحالية: تحسين الجودة / عزل الصوت / الرفع */
  onPhase?: (phase: UploadPhase, percent?: number) => void;
  /** إعداد الضغط — عند غيابه يُستنتج من نوع الملف */
  preset?: MediaPreset;
  /** إلغاء الضغط والرفع الجاري */
  signal?: AbortSignal;
  /** توافق قديم فقط — الضغط يعمل دائماً الآن بغض النظر عن هذه القيمة */
  quality?: 'hd' | 'data-saving';
  /** تخطي ضغط الفيديو ورفع الملف الأصلي مباشرة (لفيديوهات المحادثات المسجلة بالكاميرا) */
  skipCompression?: boolean;
}

type ImageKitAuthParams = {
  urlEndpoint: string;
  publicKey: string;
  token: string;
  expire: number;
  signature: string;
};

const AUTH_BOOT_RETRY_DELAYS_MS = [1500, 3000];

function waitDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('أُلغيت العملية.', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('أُلغيت العملية.', 'AbortError'));
    }, { once: true });
  });
}

async function fetchImageKitAuth(signal?: AbortSignal): Promise<ImageKitAuthParams> {
  // بلا كاش نهائياً: توكن ImageKit يُقبل مرة واحدة فقط — كل محاولة رفع
  // (أول مرة، إعادة محاولة، عدة ملفات، أو فيديو ثم صوته) تحصل على توقيع
  // طازج من الخادم. إعادة استخدام التوكن كانت تجعل ImageKit يرفض الرفع
  // برسالة "token has been used before" (HTTP 400).
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new Error('يجب تسجيل الدخول قبل رفع الوسائط.');

  // صمود أمام نافذة إقلاع الخادم بعد إعادة التشغيل: 502/503/504 من الوسيط
  // تعني أن عملية api-server لم تنتهِ من البناء بعد — نعيد المحاولة مرتين
  // قبل الإعلان عن الفشل (لا تُعاد المحاولة عند أخطاء 4xx أو نجاح).
  // العنوان من مصدر واحد (apiBase): نسبي على الويب، ومطلق على Android/iOS حيث
  // الـWebView أصله https://localhost فلا خادم API هناك.
  const authUrl = apiUrl('/api/media/imagekit-auth');
  let response!: Response;
  for (let attempt = 0; ; attempt += 1) {
    response = await fetch(authUrl, {
      headers: { authorization: `Bearer ${accessToken}` },
      // ترويسات تمنع أي تخزين مؤقت على مستوى الشبكة أيضاً
      cache: 'no-store',
      signal,
    });
    if (response.ok) break;
    if (response.status >= 500 && attempt < AUTH_BOOT_RETRY_DELAYS_MS.length) {
      await waitDelay(AUTH_BOOT_RETRY_DELAYS_MS[attempt], signal);
      continue;
    }
    break;
  }

  const rawBody = await response.text().catch(() => '');
  let result: (ImageKitAuthParams & { success?: unknown; error?: unknown }) | null = null;
  try {
    result = JSON.parse(rawBody) as ImageKitAuthParams & { success?: unknown; error?: unknown };
  } catch {
    result = null;
  }
  if (!response.ok || !result || result.success !== true) {
    // استجابة HTML تعني أن المضيف الحالي لا يوجّه /api إلى خدمة الـAPI
    // (يعيد صفحة SPA بـ200)، فلا يمكن الحصول على توقيع الرفع إطلاقاً.
    if (!result && /^\s*</.test(rawBody)) {
      throw new Error(
        'مسارات /api لا تصل إلى خدمة الـAPI على هذا المضيف: '
          + '/api/media/imagekit-auth أعاد صفحة بدل JSON. '
          + 'أضف API_PROXY_TARGET في إعدادات بناء النشر (Netlify) بعنوان خدمة الـAPI، '
          + 'أو افتح التطبيق من مضيف الـAPI نفسه.',
      );
    }
    const serverError = typeof result?.error === 'string' && result.error ? result.error : '';
    // أخطاء 5xx أثناء الإقلاع (بعد استنفاد المحاولات) تُعرض برمزها الحقيقي
    if (response.status >= 500) {
      throw new Error(`تعذر تجهيز توقيع رفع الوسائط (HTTP ${response.status}) — الخادم ما يزال يُقلَع أو غير متاح${serverError ? `: ${serverError}` : '.'}`);
    }
    throw new Error(typeof result?.error === 'string' && result.error ? result.error : 'تعذر تجهيز توقيع رفع الوسائط.');
  }

  return {
    urlEndpoint: result.urlEndpoint,
    publicKey: result.publicKey,
    token: result.token,
    expire: result.expire,
    signature: result.signature,
  };
}

function detectPreset(file: File): MediaPreset | null {
  if (file.type.startsWith('video/')) return 'video';
  // GIF وSVG تُرفع كما هي (شفافية/حركة) — والحماية العليا عبر MAX_UPLOAD_BYTES
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return null;
  if (file.type.startsWith('image/')) return 'feedImage';
  return null;
}

/** امتداد صحيح حسب نوع المحتوى — ImageKit يرفض أسماء بلا امتداد */
function ensureUploadName(file: File, fallbackBase: string): string {
  if (file.name && /\.[a-zA-Z0-9]+$/.test(file.name)) return file.name;
  const extensionByType: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/png': '.png',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'audio/mp4': '.m4a',
    'audio/webm': '.webm',
    'audio/mpeg': '.mp3',
    'audio/wav': '.wav',
    'audio/ogg': '.ogg',
  };
  const extension = extensionByType[file.type] ?? '.bin';
  return `${fallbackBase || 'media'}${extension}`;
}

async function uploadMediaUnsafe({
  file,
  path,
  onProgress,
  onPhase,
  preset,
  signal,
  skipCompression,
}: UploadOptions): Promise<string> {
  if (signal?.aborted) throw new DOMException('أُلغيت العملية.', 'AbortError');

  // مسار بديل عبر الخادم (بلا توقيع): يعاد تفعيله تلقائياً فقط عند رفض
  // الرفع المباشر من ImageKit بسبب التوقيع — خطأ البيئة (مفاتيح غير
  // متطابقة مثلاً) لا يمنع المستخدم من النشر.
  let serverProxyFailedWithSignature = false;

  // 1) الضغط/العزل من جهة العميل — يعمل دائماً افتراضياً ما لم يُطلب تخطي الضغط
  onPhase?.('compressing', 0);
  const effectivePreset = preset ?? detectPreset(file);
  let uploadFile = file;

  // GIF وSVG تُستثنى من ضغط Canvas (شفافية/حركة) — بسقف صارم 2MB حتى لا
  // يُستثمر هذا الاستثناء في رفع ملفات ضخمة غير مضغوطة:
  if ((file.type === 'image/gif' || file.type === 'image/svg+xml')
    && file.size > UNCOMPRESSIBLE_IMAGE_MAX_BYTES) {
    throw new MediaTooLargeError('حجم ملف GIF/SVG يتجاوز الحد الأقصى المسموح (2 ميغابايت). اختر ملفاً أصغر.');
  }

  // SVG غير موثوق: يُفحص ضد المحتوى النشط (script/embed/object/iframe/foreignObject/
  // معالجات أحداث inline/xlink javascript/عناصر use خارجية) — يُرفض المشبوه برسالة
  // واضحة بدل تمرييره دون تنقية. الفحص يغطي أول 64KB (تُوضع العناصر النشطة دائماً
  // في مقدمة الملف عملياً). تنقية كاملة عبر مكتبة (DOMPurify) تتطلب اعتماد
  // تبعية جديدة — مؤجل لقرار مستقل، والموقف الحالي: الرفض بدل السماح المشبوه.
  if (file.type === 'image/svg+xml') {
    const svgText = await file.slice(0, 64 * 1024).text();
    if (/<script[\s>]|<\s*embed|<\s*object|foreignObject|<\s*iframe|<\s*use[\s>]|xlink:href\s*=\s*["']?\s*javascript:|data:text\/html|\son\w+\s*=\s*["'>]/i.test(svgText)) {
      throw new Error('ملف SVG يحتوي على محتوى غير آمن (برمجيات نشطة) ولا يمكن رفعه.');
    }
  }

  // ملف صورة فعلي (GIF/SVG لا يمران عبر ضغط Canvas حفاظاً على الحركة والشفافية)
  const isImageFile = file.type.startsWith('image/')
    && file.type !== 'image/gif'
    && file.type !== 'image/svg+xml';

  // تخطي الضغط للفيديو عند طلب ذلك صراحةً (مسار فيديوهات المحادثات المباشرة)
  const shouldSkipVideoCompression = skipCompression === true
    && file.type.startsWith('video/')
    && effectivePreset === 'video';

  if (effectivePreset && isImagePreset(effectivePreset) && isImageFile) {
    // كل إعدادات الصور (avatar/cover/feedImage/highlightCover/storyImage/chatImage)
    // تمر إجبارياً عبر الضغط المركزي — لا يُرفع الأصل بصمت عند فشل الضغط.
    uploadFile = await compressImage(file, effectivePreset, percent => onPhase?.('compressing', percent), signal);
  } else if (shouldSkipVideoCompression) {
    // فيديوهات المحادثات: نرفع الملف الأصلي مباشرة بعد اجتياز فحوصات الحجم والمدة والنوع
    // (الفحوصات تتم في واجهة التسجيل/المنتقي قبل استدعاء uploadMedia)
    onPhase?.('compressing', 100);
    uploadFile = file;
  } else if (effectivePreset === 'video'
    || (effectivePreset && isImagePreset(effectivePreset) && file.type.startsWith('video/'))) {
    // preset صوري مفروض على ملف فيديو (مسار إنشاء القصص مثلاً) — نعامله كفيديو:
    uploadFile = await compressVideo(file, {
      onProgress: percent => onPhase?.('compressing', percent),
      signal,
    });
  } else if (effectivePreset === 'voiceMessage') {
    // تسجيلات الدردشة (webm/opus في Chrome) تتحول إلى .m4a خفيف متوافق مع iOS —
    // وعند غياب الدعم يبقى التسجيل الأصلي (المسار الاحتياطي الآمن داخل extractAudio)
    uploadFile = await extractAudio(file, {
      kind: 'voiceMessage',
      onProgress: percent => onPhase?.('compressing', percent),
      signal,
    });
  }

  if (uploadFile.size > MAX_UPLOAD_BYTES) throw new MediaTooLargeError();

  // 2) امتداد المسار يطابق المحتوى الفعلي بعد التحويل (voiceMessage → .m4a)
  const normalizedPath = effectivePreset === 'voiceMessage' && /\.(webm|ogg|oga)$/i.test(path)
    ? path.replace(/\.(webm|ogg|oga)$/i, '.m4a')
    : path;

  // 3) الرفع المباشر إلى ImageKit
  onPhase?.('uploading');
  const auth = await fetchImageKitAuth(signal);

  const normalized = normalizedPath.replace(/^\/+/, '');
  // المسار يُنظَّف دائماً: رموز غير مقبولة لدى ImageKit تُستبدل بشرطة، وتُدمج
  // الشرطات المائلة المتتالية، ولا أقسام فارغة — مجلد نظيف خالٍ من العيوب
  const cleanPath = normalized
    .replace(/[^a-zA-Z0-9._\-\/]/g, '-')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const dirIndex = cleanPath.lastIndexOf('/');
  const fileName = dirIndex >= 0 ? cleanPath.slice(dirIndex + 1) : cleanPath;
  const folder = `/aani/${dirIndex >= 0 ? cleanPath.slice(0, dirIndex) : 'misc'}`;

  // اسم رفع آمن بامتداد صحيح — ImageKit يعتمد الامتداد لتحديد نوع المحتوى
  // ويرفض أسماء بلا امتداد؛ الضواغط قد تعيد Blob بلا اسم فيصار للنوع
  const uploadName = ensureUploadName(uploadFile, fileName || 'media');

  const directUploadPromise = new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    // الاسم الآمن يُمرَّر صراحةً كوسيط ثالث — حتى لو عاد الضاغط كائن Blob
    // بلا اسم تبقى الامتداد صحيحاً (.jpg/.webp/.mp4/.m4a)
    form.append('file', uploadFile, uploadName);
    form.append('fileName', uploadName);
    form.append('folder', folder);
    form.append('useUniqueFileName', 'true');
    // Restricted access في ImageKit: الملف يُرفع خاصاً فلا يُخدم بلا توقيع.
    // يُفعَّل فقط مع VITE_IMAGEKIT_SIGNED_URLS وVITE_IMAGEKIT_PRIVATE_UPLOADS،
    // لأن ملفاً خاصاً بلا توقيع في الواجهة لا يُعرض أبداً.
    if (isImageKitPrivateUploadEnabled()) form.append('isPrivateFile', 'true');
    if (!auth.publicKey) {
      reject(new Error('مفتاح ImageKit العام مفقود من إعدادات الخادم (IMAGEKIT_PUBLIC_KEY).'));
      return;
    }
    form.append('publicKey', auth.publicKey);
    form.append('token', auth.token);
    // expire بالثواني (unix) كما يتطلب ImageKit — cachedAuth يبقيه تحت ساعة
    form.append('expire', String(auth.expire));
    form.append('signature', auth.signature);

    const detachAbort = signal
      ? (() => {
          const onAbort = () => xhr.abort();
          signal.addEventListener('abort', onAbort, { once: true });
          return () => signal.removeEventListener('abort', onAbort);
        })()
      : () => undefined;

    xhr.open('POST', 'https://upload.imagekit.io/api/v1/files/upload');
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.max(1, Math.min(99, Math.round((event.loaded / event.total) * 100))));
      }
    };
    xhr.onload = () => {
      detachAbort();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const parsed = JSON.parse(xhr.responseText) as { url?: unknown };
          if (typeof parsed.url === 'string' && parsed.url) {
            onProgress?.(100);
            resolve(parsed.url);
          } else {
            reject(new Error('نجح الرفع لكن لم يُرجَع رابط الملف.'));
          }
        } catch {
          reject(new Error('تعذر قراءة رابط الملف بعد الرفع.'));
        }
      } else {
        // رسالة ImageKit الحقيقية تُستخرج من استجابة الخطأ بدل إخفائها
        let detail = '';
        try {
          const parsed = JSON.parse(xhr.responseText) as { message?: unknown; help?: unknown };
          if (typeof parsed.message === 'string' && parsed.message) {
            detail = parsed.message;
          } else if (typeof parsed.help === 'string' && parsed.help) {
            detail = parsed.help;
          }
        } catch {
          if (xhr.responseText) detail = xhr.responseText.slice(0, 200);
        }
        serverProxyFailedWithSignature = xhr.status >= 400 && xhr.status < 500
          && xhr.status !== 413
          && /invalid signature|signature parameter/i.test(detail);
        reject(new Error(`فشل رفع الوسائط (HTTP ${xhr.status})${detail ? `: ${detail}` : '.'}`));
      }
    };
    xhr.onerror = () => {
      detachAbort();
      reject(new Error('تعذر الاتصال بخدمة رفع الوسائط.'));
    };
    xhr.onabort = () => {
      detachAbort();
      reject(new DOMException('أُلغيت عملية رفع الوسائط.', 'AbortError'));
    };
    xhr.send(form);
  });

  /** الرفع عبر الخادم بالمفتاح الخاص (Basic auth — بلا توقيع توكن).
   *  يُستعمل فقط كاحتياط عندما يرفض ImageKit الرفع المباشر بسبب التوقيع. */
  const uploadViaServerProxy = async (): Promise<string> => {
    onPhase?.('uploading');
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) throw new Error('يجب تسجيل الدخول قبل رفع الوسائط.');

    // صمود أمام نافذة إقلاع الخادم: إعادة محاولة واحدة على أخطاء 5xx
    // العنوان من مصدر واحد (apiBase)، فلا مسار نسبي داخل WebView على الأجهزة.
    const uploadUrl = apiUrl('/api/media/upload');
    let response!: Response;
    for (let attempt = 0; ; attempt += 1) {
      response = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': uploadFile.type || 'application/octet-stream',
          'x-aani-file-name': encodeURIComponent(uploadName),
          'x-aani-folder': encodeURIComponent(folder),
        },
        body: uploadFile,
        signal,
      });
      if (response.ok || response.status < 500 || attempt >= 1) break;
      await waitDelay(2000, signal);
    }
    const result = await response.json().catch(() => null) as
      | { success?: unknown; url?: unknown; error?: unknown }
      | null;
    if (response.ok && result && result.success === true && typeof result.url === 'string' && result.url) {
      onProgress?.(100);
      return result.url;
    }
    const detail = typeof result?.error === 'string' && result.error ? result.error : `HTTP ${response.status}`;
    throw new Error(`فشل الرفع عبر الخادم (${detail})`);
  };

  let url: string;
  try {
    url = await directUploadPromise;
  } catch (directError) {
    if (serverProxyFailedWithSignature && !signal?.aborted) {
      // التوقيع مرفوض من البيئة (ليس من المستخدم) — نكمل تلقائياً عبر الخادم
      console.warn('[upload] رفض ImageKit التوقيع — تحويل الرفع عبر الخادم (بلا توقيع)');
      url = await uploadViaServerProxy();
    } else {
      throw directError;
    }
  }

  // سجّل الرابط النهائي مقابل مسار الرفع الأصلي: أي getPublicUrl(path) لاحق
  // في التطبيق يعيد رابط ImageKit الحقيقي بدل رابط Supabase غير موجود.
  //
  // ويُخزَّن **بلا توقيع مؤقت**: رابط الرفع من ImageKit يحمل `ik-t`/`ik-s`
  // ينتهيان بعد ساعة، فالصفّ المخزَّن بها يصير صورة مكسورة (403) بعدها. التوقيع
  // يُطلب عند العرض وحده (mediaAccess)، والمقاطع (#ar=) تبقى بيانات معاينة.
  const storedUrl = stripImageKitSignature(url) ?? url;
  registerUploadedMediaUrl(path, storedUrl);

  // سجل الرفع (Upload Ledger): لملاحقة الملفات المرفوعة بلا مرجع — كنس اليتامى
  // يحدث لاحقاً من الخادم بعد فترة سماح وفحص مراجع صارم. التسجيل موثوق:
  // محاولة فورية، وعند فشلها يبقى الرابط في طابور محلي يُعاد إرساله تلقائياً
  // عند تسجيل الدخول/الإقلاع (uploadLedgerQueue). لا يُنتظر ولا يفشل الرفع
  // أبداً — لكن fire-and-forget وحده لم يعد الاعتماد الوحيد.
  void recordUploadLedgerReliably(storedUrl).catch(() => undefined);

  return storedUrl;
}

export function uploadMedia(options: UploadOptions): Promise<string> {
  return safeExecute(
    'فشل رفع الوسائط',
    () => uploadMediaUnsafe(options),
    'تعذر رفع ملف الوسائط. حاول مرة أخرى.',
  );
}

export const uploadStoryMedia = uploadMedia;

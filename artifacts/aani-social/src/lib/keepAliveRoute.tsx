/**
 * KeepAliveRoute — مسار يُبقي صفحته مركّبة في الذاكرة عبر التنقل في Wouter.
 *
 * problem: مكوّن `Switch` من Wouter يُفك مكوّن المسار الحالي عند الانتقال إلى
 * مسار آخر ويُعيد تركيبه عند العودة، مما يفقد حالة الصفحة (المنشورات، موضع
 * التمرير، الريل النشط، نص البحث...) ويجبر الجلب من الخادم من جديد.
 *
 * الحل: `KeepAliveRoute` يغلف الصفحة ويُقيّم توافق المسار الحالي مع مسار
 * الصفحة عبر `useRoute` من Wouter. الصفحة النشطة تُعرض بشكل طبيعي، والصفحات
 * غير النشطة تبقى مركّبة في DOM ولكنها مخفية بصرياً وتفاعلياً، فلا تفقد
 * حالتها ولا تستقبل تفاعلات.
 *
 * حاجز أخطاء لكل صفحة: خطأ في صفحة واحدة (بيانات أو رسم) يُعرض مكانها وحدها
 * برسالة عربية وزر إعادة محاولة، ولا يُسقط التطبيق كله.
 *
 * المسارات الديناميكية (مثل /profile/:userId) لا تُركّب صفحتها قبل أول تطابق:
 * كانت تُركّب قبل ذلك بـparams فارغة فتطلب ملفاً/محادثة بلا هويّة. أما المسارات
 * الثابتة فتُركّب فوراً كما كانت، فلا يتغيّر سلوك التبويبات الحالية.
 *
 * pageId للمسارات الديناميكية يُحَل من params عبر دالة، والتسجيل نفسه مرة واحدة
 * لكل pageId (انظر pageKeepAlive).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRoute } from 'wouter';

import { ErrorBoundary, type ErrorFallbackProps } from '@/components/error-boundary';
import {
  usePageKeepAlive,
  keepAliveParamsSignature,
  KEEP_ALIVE_HIDDEN_STYLE,
  KEEP_ALIVE_ACTIVE_STYLE,
  type KeepAlivePageControls,
} from '@/lib/pageKeepAlive';

type Params = Record<string, string>;

type PageIdResolver = string | ((params: Params) => string);

interface KeepAliveRouteProps {
  /** نمط المسار كما في Wouter (مثلاً '/feed' أو '/profile/:userId'). */
  path: string;
  /** معرّف الصفحة في نظام Keep-Alive. للمسارات الديناميكية تُمرَّر دالة تحلّه من params. */
  pageId: PageIdResolver;
  /** محتوى الصفحة (أو دالة تستقبل params كملحق لـ Wouter). */
  children: React.ReactNode | ((params: Params) => React.ReactNode);
  /** دوال الإيقاف والاستئناف للوسائط والمؤقتات الخاصة بهذه الصفحة. */
  controls?: KeepAlivePageControls;
}

/**
 * بديل خطأ الصفحة الواحدة: عربي، داخل القسم نفسه، ولا يحمل نص الحاجز العام
 * (فشل قسم لا يُقرأ كتعطل التطبيق). أثر الخطأ يظهر في وضع التطوير وحده.
 */
function KeepAlivePageErrorFallback({ error, resetError }: ErrorFallbackProps) {
  return (
    <div
      dir="rtl"
      role="alert"
      data-keepalive-error="true"
      style={{ padding: '24px', textAlign: 'center', lineHeight: 1.9 }}
    >
      <p>تعذّر عرض هذا القسم. بقية التطبيق تعمل، ويمكنك إعادة المحاولة.</p>
      {import.meta.env.DEV ? (
        <pre style={{ marginTop: '8px', fontSize: '12px', opacity: 0.7, whiteSpace: 'pre-wrap' }}>
          {error.message}
        </pre>
      ) : null}
      <button type="button" style={{ marginTop: '12px', padding: '12px 20px' }} onClick={resetError}>
        إعادة المحاولة
      </button>
    </div>
  );
}

export function KeepAliveRoute({
  path,
  pageId,
  children,
  controls,
}: KeepAliveRouteProps) {
  const [match, params] = useRoute(path);
  // params كائن جديد في كل رسم: نسخة مستقرة تمنع إعادة حساب pageId بلا داعٍ.
  const routeParams = useMemo<Params>(() => (params ?? {}) as Params, [params]);

  // آخر params طابقت المسار: الصفحة المخفية تحتفظ بهويّتها، فلا تُمرَّر إليها
  // params فارغة بعد مغادرة المسار (كان ذلك يحوّل /profile/:userId إلى
  // /profile/undefined ويطلب ملفاً بلا معرّف).
  //
  // المقارنة **بالقيم** (بصمة) لا بالمرجع: `params` كائن جديد في كل رسم،
  // ومقارنته بالمرجع كانت تُحدّث الحالة في كل رسم وتعيد الرسم ⇒
  // «Maximum update depth exceeded». لا setState هنا إلا عند تغيّر القيم فعلاً.
  const paramsSignature = keepAliveParamsSignature(routeParams);
  const [lastMatch, setLastMatch] = useState<{ signature: string; params: Params }>(() => ({
    signature: paramsSignature,
    params: routeParams,
  }));
  const lastSignatureRef = useRef(paramsSignature);
  useEffect(() => {
    if (!match) return;
    if (lastSignatureRef.current === paramsSignature) return;
    lastSignatureRef.current = paramsSignature;
    setLastMatch({ signature: paramsSignature, params: routeParams });
  }, [match, paramsSignature, routeParams]);

  const activeParams = match ? routeParams : lastMatch.params;

  const resolvedPageId = useMemo(() => {
    if (typeof pageId === 'function') return pageId(activeParams);
    return pageId;
  }, [pageId, activeParams]);

  const { pause, resume } = usePageKeepAlive(resolvedPageId, controls);

  // مزامنة حالة Keep-Alive مع تطابق المسار: الصفحة النشطة تُستأنف (وسائطها
  // تعمل)، والمخفية تُوقف (فيديو/صوت/مؤقتات). الخروج من الصفحة لا يُلغي
  // تسجيلها، فحالتها تبقى محفوظة حتى العودة إليها.
  const sync = useCallback(() => {
    if (match) resume();
    else pause();
  }, [match, pause, resume]);

  useEffect(() => {
    sync();
  }, [sync]);

  // المسار الديناميكي لا يُركَّب قبل أول تطابق: params فارغة تعني طلب بيانات
  // بلا هوية (ملف/محادثة بلا معرّف).
  const isDynamic = path.includes(':');
  const [hasMatched, setHasMatched] = useState(match);
  useEffect(() => {
    if (match && !hasMatched) setHasMatched(true);
  }, [match, hasMatched]);

  const shouldRender = !isDynamic || match || hasMatched;

  return (
    <section
      style={match ? KEEP_ALIVE_ACTIVE_STYLE : KEEP_ALIVE_HIDDEN_STYLE}
      aria-hidden={!match}
      data-keepalive-page={resolvedPageId}
      data-keepalive-active={match ? 'true' : 'false'}
    >
      {shouldRender ? (
        // resetKey يتغيّر عند مغادرة الصفحة والعودة إليها، فيُصفَّر خطأ سابق
        // عند زيارة جديدة بدل أن يبقى البديل معروضاً للأبد.
        <ErrorBoundary
          resetKey={`${resolvedPageId}:${match ? 'active' : 'hidden'}`}
          FallbackComponent={KeepAlivePageErrorFallback}
        >
          {typeof children === 'function'
            ? (children as (params: Params) => React.ReactNode)(activeParams)
            : children}
        </ErrorBoundary>
      ) : null}
    </section>
  );
}

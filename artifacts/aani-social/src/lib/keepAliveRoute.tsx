/**
 * KeepAliveRoute — مسار يُبقي صفحته مركّبة في الذاكرة عبر التنقل في Wouter.
 *
 * problem: مكوّن `Switch` من Wouter يُفك مكوّن المسار الحالي عند الانتقال إلى
 * مسار آخر ويُعيد تركيبه عند العودە، مما يفقد حالة الصفحة (المنشورات، موضع
 * التمرير، الريل النشط، نص البحث...) ويجبر الجلب من الخادم من جديد.
 *
 * الحل: `KeepAliveRoute` يغلف الصفحة ويُقيّم توافق المسار الحالي مع مسار
 * الصفحة عبر `useRoute` من Wouter. الصفحة النشطة تُعرض بشكل طبيعي، والصفحات
 * غير النشطة تبقى مركّبة في DOM ولكنها مخفية بصرياً وتفاعلياً، فلا تفقد
 * حالتها ولا تستقبل تفاعلات.
 *
 * الصفحةId للمسارات الديناميكية (مثل /profile/:userId) يُحَلّ من params
 * vía دالة pageId، כך أن كل معرّف مستخدم له صفحة منفصلة في الذاكرة.
 */

import { useCallback, useEffect, useMemo } from 'react';
import { useRoute } from 'wouter';
import {
  usePageKeepAlive,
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
  /** محتوى الصفحة (أو دالة 그려 تستقبل params كملحق لـ Wouter). */
  children: React.ReactNode | ((params: Params) => React.ReactNode);
  /** دوال الإيقاف والاستئناف للوسائط والمؤقتات الخاصة بهذه الصفحة. */
  controls?: KeepAlivePageControls;
}

export function KeepAliveRoute({
  path,
  pageId,
  children,
  controls,
}: KeepAliveRouteProps) {
  const [match, params] = useRoute(path);
  const routeParams: Params = (params ?? {}) as Params;
  const resolvedPageId = useMemo(() => {
    if (typeof pageId === 'function') return pageId(routeParams);
    return pageId;
  }, [pageId, routeParams]);

  const { pause, resume } = usePageKeepAlive(resolvedPageId, controls);

  // مزامنة حالة Keep-Alive مع تطابق المسار الحالي.
  const sync = useCallback(() => {
    if (match) resume();
    else pause();
  }, [match, pause, resume]);

  useEffect(() => {
    sync();
  }, [sync]);

  const renderedChildren =
    typeof children === 'function' ? (children as (params: Params) => React.ReactNode)(routeParams) : children;

  const style = match ? KEEP_ALIVE_ACTIVE_STYLE : KEEP_ALIVE_HIDDEN_STYLE;

  return (
    <section
      style={style}
      aria-hidden={!match}
      data-keepalive-page={resolvedPageId}
      data-keepalive-active={match ? 'true' : 'false'}
    >
      {renderedChildren}
    </section>
  );
}

/**
 * نظام Page Keep-Alive للصفحات في تطبيق آني.
 *
 * مشكلة التنقل في Wouter: مكوّن `Switch` يُفكّ مكوّن المسار الحالي عند الانتقال
 * إلى مسار آخر ويُعيد تركيبه عند العودە، مما يفقد حالة الصفحة (المنشورات، موضع
 * التمرير، الريل النشط، نص البحث...) ويجبر الجلب من جديد.
 *
 * هذا النظام يبقي جميع الصفحات مركّبة في الذاكرة طوال عمر الجلسة، ويُظهر فقط
 * الصفحة المطابقة للمسار الحالي، ويُخفي بقية الصفحات بصرياً مع حفظ حالتها.
 *
 * آلية العمل:
 *   - `KeepAliveRoute` يغلف كل صفحة ويُقيّم توافق المسار الحالي مع مسار الصفحة
 *     باستخدام `useRoute` من Wouter.
 *   - الصفحة النشطة تُعرض بشكل طبيعي (`display: ''`، `pointer-events: auto`).
 *   - الصفحات غير النشطة تُبقى مركّبة (`children` يُ_render دائماً) ولكن تُخفي
 *     بصرياً (`display: none`، `visibility: hidden`، `pointer-events: none`،
 *     `aria-hidden="true"`)، فلا تستقبل تفاعلات ولا تشغل مساحة في التخطيط.
 *   - عند إخفاء صفحة، يُستدعى `onPause` (لإيقاف الفيديو/الصوت/المؤقتات).
 *   - عند إظهار صفحة، يُستدعى `onResume` (لاستئناف التشغيل).
 *
 * إدارة الذاكرة:
 *   - لا توجدPagination无限: كل صفحات التبويبات الرئيسية تبقى محفوظة.
 *   - `clearKeepAliveState()` يُمسح كل حالة عند تسجيل الخروج أو تبديل الحساب.
 *   - لا تُحفظ أي بيانات مستخدم خاصة في تخزين دائم؛ الذاكرة في متصفح الجلسة فقط.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** حالة صفحة في نظام Keep-Alive. */
export type KeepAlivePageState = 'active' | 'hidden';

/** استدعاءات pausa/resume للصفحات التي تشغل وسائط. */
export interface KeepAlivePageControls {
  /** يُستدعى عندما تصبح الصفحة مخفية (غير مرئية للمستخدم). */
  onPause?: () => void;
  /** يُستدعى عندما تصبح الصفحة ظاهرة ونشطة مرة أخرى. */
  onResume?: () => void;
}

/** سجل الصفحات المسجلة في النظام (مستوى الوحدة). */
const pageStates = new Map<string, KeepAlivePageState>();
const pageControls = new Map<string, KeepAlivePageControls>();
/** تتبع عدد المكونات التي تستخدم كل pageId (لدعم unmount الصحيح). */
const pageRefCounts = new Map<string, number>();

/** يسجل صفحة بمعرف فريد وبرامج الإيقاف/الاستئناف الخاصة بها. */
export function registerKeepAlivePage(
  pageId: string,
  controls: KeepAlivePageControls = {},
): void {
  if (!pageStates.has(pageId)) {
    pageStates.set(pageId, 'hidden');
  }
  // تحديث البرامج فقط إذا كانت جديدة أو مختلفة
  pageControls.set(pageId, controls);
  // زيادة عداد المراجع
  const count = (pageRefCounts.get(pageId) ?? 0) + 1;
  pageRefCounts.set(pageId, count);
}

/** يزيل صفحة من السجل (عند إزالة آخر مكون يستخدمها). */
export function unregisterKeepAlivePage(pageId: string): void {
  const count = (pageRefCounts.get(pageId) ?? 1) - 1;
  if (count <= 0) {
    pageStates.delete(pageId);
    pageControls.delete(pageId);
    pageRefCounts.delete(pageId);
  } else {
    pageRefCounts.set(pageId, count);
  }
}

/** يعيد حالة صفحة مسجلة. */
export function getKeepAlivePageState(pageId: string): KeepAlivePageState {
  return pageStates.get(pageId) ?? 'hidden';
}

/** يُحدّث حالة صفحة (يُستدعى من KeepAliveRoute internals). */
function setKeepAlivePageState(pageId: string, state: KeepAlivePageState): void {
  const previous = pageStates.get(pageId);
  pageStates.set(pageId, state);
  if (previous === state) return;
  const controls = pageControls.get(pageId);
  if (state === 'active') {
    controls?.onResume?.();
  } else {
    controls?.onPause?.();
  }
}

/** يُمسح كل حالة الصفحات والبرامج المسجلة (تسجيل خروج / تبديل حساب). */
export function clearKeepAliveState(): void {
  pageStates.clear();
  pageControls.clear();
  pageRefCounts.clear();
}

/** عدد الصفحات النشطة حالياً (للتشخيص فقط). */
export function getActiveKeepAlivePageCount(): number {
  let count = 0;
  pageStates.forEach(state => {
    if (state === 'active') count += 1;
  });
  return count;
}

/**
 * هوك React للصفحات الراغبة في الانضمام إلى نظام Keep-Alive.
 * يعيد whether الصفحة نشطة الآن، ودوال للإيقاف والاستئناف اليدويين.
 *
 * @param pageId معرّف فريد للصفحة (مثلاً 'feed' أو 'reels' أو 'search').
 * @param controls دوال onPause و onResume الخاصة بالصفحة.
 */
export function usePageKeepAlive(
  pageId: string,
  controls: KeepAlivePageControls = {},
): { isActive: boolean; pause: () => void; resume: () => void } {
  const [isActive, setIsActive] = useState<boolean>(false);
  const controlsRef = useRef(controls);
  controlsRef.current = controls;

  // تتبع pageId الحالي للتنظيف عند التغير
  const currentPageIdRef = useRef(pageId);
  const isMountedRef = useRef(false);

  const pause = useCallback(() => {
    setKeepAlivePageState(pageId, 'hidden');
    setIsActive(false);
  }, [pageId]);

  const resume = useCallback(() => {
    setKeepAlivePageState(pageId, 'active');
    setIsActive(true);
  }, [pageId]);

  // تسجيل الصفحة وتنظيف عند تغير pageId أو unmount
  useEffect(() => {
    // تسجيل الصفحة الجديدة
    registerKeepAlivePage(pageId, controls);
    currentPageIdRef.current = pageId;
    isMountedRef.current = true;

    // مزامنة الحالة الأولية
    const current = getKeepAlivePageState(pageId);
    setIsActive(current === 'active');

    // دالة التنظيف: تُستدعى عند unmount أو تغير pageId
    return () => {
      isMountedRef.current = false;
      // إلغاء تسجيل الصفحة القديمة فقط إذا لم يعد هناك مكونات تستخدمها
      unregisterKeepAlivePage(currentPageIdRef.current);
    };
  }, [pageId, controls]);

  // مزامنة الحالة الخارجية مع الحالة الداخلية عند التحديث الخارجي
  useEffect(() => {
    if (!isMountedRef.current) return;
    const current = getKeepAlivePageState(pageId);
    setIsActive(current === 'active');
  }, [pageId]);

  return { isActive, pause, resume };
}

/**
 * نمط CSS للصفحة المخفية في نظام Keep-Alive.
 * يُبقِي العنصر مركّباً في DOM مع إزالة تأثيره البصري والتفاعلي.
 * لا يُستخدم `display: none` وحده؛ يُضاف `visibility` و `pointer-events`
 * لضمان عدم استقبال أي تفاعل وعدم تأثر التخطيط عند إظهار الصفحة مرة أخرى.
 */
export const KEEP_ALIVE_HIDDEN_STYLE: React.CSSProperties = {
  display: 'none',
  visibility: 'hidden',
  pointerEvents: 'none',
  position: 'absolute',
  width: 0,
  height: 0,
  overflow: 'hidden',
} as const;

/** نمط CSS للصفحة النشطة (ظاهر بشكل طبيعي). */
export const KEEP_ALIVE_ACTIVE_STYLE: React.CSSProperties = {
  display: undefined,
  visibility: undefined,
  pointerEvents: undefined,
  position: undefined,
  width: undefined,
  height: undefined,
  overflow: undefined,
} as const;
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
/** معالجات كل صفحة: قد تُسجّل أكثر من مجموعة (المسار وصفحته) فتُنادى كلها. */
const pageControls = new Map<string, KeepAlivePageControls[]>();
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
  // تُضاف المعالجات مرة واحدة لكل مجموعة (بالمطابقة بالهوية): المسار يُسجّل
  // مجموعة، وصفحته قد تُسجّل أخرى، وكلتاهما تُنادى عند الإيقاف/الاستئناف.
  const controlsList = pageControls.get(pageId) ?? [];
  if (!controlsList.includes(controls)) controlsList.push(controls);
  pageControls.set(pageId, controlsList);
  // زيادة عداد المراجع
  const count = (pageRefCounts.get(pageId) ?? 0) + 1;
  pageRefCounts.set(pageId, count);
}

/**
 * يزيل صفحة من السجل (عند إزالة آخر مكون يستخدمها).
 * الصفحة غير المسجّلة لا تُنقص عدّاداً سالباً: `?? 0` تعني «لا شيء لتُزيله».
 */
export function unregisterKeepAlivePage(pageId: string): void {
  const count = (pageRefCounts.get(pageId) ?? 0) - 1;
  if (count <= 0) {
    pageStates.delete(pageId);
    pageControls.delete(pageId);
    pageRefCounts.delete(pageId);
  } else {
    pageRefCounts.set(pageId, count);
  }
}

/** هل الصفحة مسجّلة الآن؟ (لاختبار أن التسجيل لا يتكرر ولا يتسرّب). */
export function isKeepAlivePageRegistered(pageId: string): boolean {
  return (pageRefCounts.get(pageId) ?? 0) > 0;
}

/** يعيد حالة صفحة مسجلة. */
export function getKeepAlivePageState(pageId: string): KeepAlivePageState {
  return pageStates.get(pageId) ?? 'hidden';
}

/**
 * بصمة **قيم** معاملات المسار (مثلاً `:userId`)، لا مرجعها.
 *
 * الخطأ الذي تمنعه: `params` من Wouter كائن جديد في كل رسم، فمقارنة المعاملات
 * بالمرجع (`[match, routeParams]`) تُشغّل الأثر في كل رسم وتُحدّث الحالة بكائن
 * جديد في كل مرة ⇒ «Maximum update depth exceeded» بلا نهاية. المقارنة بالبصمة
 * تجعل التحديث يحدث مرة واحدة عند تغيّر القيم فعلاً فقط.
 *
 * مفاتيح مرتّبة، فلا يغيّر ترتيبُ المفاتيح البصمة.
 */
export function keepAliveParamsSignature(
  params: Record<string, string> | null | undefined,
): string {
  if (!params) return '';
  return Object.keys(params)
    .sort()
    .map(key => `${key}=${params[key]}`)
    .join('&');
}

/** يُحدّث حالة صفحة ويُبلّغ كل معالجاتها المسجّلة (المسار وصفحته). */
function setKeepAlivePageState(pageId: string, state: KeepAlivePageState): void {
  const previous = pageStates.get(pageId);
  pageStates.set(pageId, state);
  if (previous === state) return;
  const controlsList = pageControls.get(pageId) ?? [];
  for (const controls of controlsList) {
    if (state === 'active') controls.onResume?.();
    else controls.onPause?.();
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
  const [isActive, setIsActive] = useState<boolean>(() => getKeepAlivePageState(pageId) === 'active');
  // أحدث معالجات الصفحة في مرجع: لا تدخل في تبعيات أثر التسجيل، فلا يُعاد
  // التسجيل في كل رسم. تُحدَّث بعد كل رسم، قبل أي إيقاف أو استئناف لاحق.
  const controlsRef = useRef<KeepAlivePageControls>(controls);
  useEffect(() => {
    controlsRef.current = controls;
  });

  // كائن واحد ثابت العمر يقرأ أحدث المعالجات: هذا هو ما يُسجَّل، مرة واحدة.
  // بدون ذلك كان `controls` (كائن جديد في كل رسم) يجعل أثر التسجيل يعمل في كل
  // رسم: تسجيل ثم إلغاء تسجيل متكررين، وتسرّب في عدّاد المراجع.
  const registeredControls = useMemo<KeepAlivePageControls>(() => ({
    onPause: () => controlsRef.current.onPause?.(),
    onResume: () => controlsRef.current.onResume?.(),
  }), []);

  const pause = useCallback(() => {
    setKeepAlivePageState(pageId, 'hidden');
    setIsActive(false);
  }, [pageId]);

  const resume = useCallback(() => {
    setKeepAlivePageState(pageId, 'active');
    setIsActive(true);
  }, [pageId]);

  // تسجيل واحد لكل pageId (وإلغاء واحد عند تغيّر pageId أو الإزالة).
  useEffect(() => {
    registerKeepAlivePage(pageId, registeredControls);
    // الحالة تبقى كما هي إن كانت الصفحة مسجّلة من مكوّن آخر، فلا يُصفَّر تفعيلها.
    setIsActive(getKeepAlivePageState(pageId) === 'active');
    return () => unregisterKeepAlivePage(pageId);
  }, [pageId, registeredControls]);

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

/**
 * نمط CSS للصفحة النشطة.
 *
 * لم يعد يكفي مسح خصائص نمط الإخفاء: صفحة تملأ الشاشة (الريلز) تُرسي حاويتها
 * `position: absolute/fixed`، فالعنصر المطلق لا يُساهم في ارتفاع الغلاف، فيبقى
 * القسم النشط **بصندوق فارغ (0×0)** — يحمل `aria-hidden="false"` ومع ذلك يراه
 * المتصفح ومعه Playwright غير مرئي.
 *
 * لذلك يرسي الغلاف النشط صندوقاً حقيقياً بارتفاع الشاشة، فيكون:
 *   - القسم النشط مرئياً فعلاً (لا صندوق فارغ)،
 *   - الطبقة المطلقة/الثابتة للصفحة مُرساة داخل غلافها (position: relative)
 *     فلا تخرج فوق صفحات أخرى،
 *   - الإخفاء يبقى بالإزالة الكاملة (display: none) كما كان.
 */
export const KEEP_ALIVE_ACTIVE_STYLE: React.CSSProperties = {
  display: 'block',
  visibility: 'visible',
  pointerEvents: 'auto',
  position: 'relative',
  width: 'auto',
  height: 'auto',
  minHeight: '100dvh',
  // عزل تراصف الصفحة: أي طبقة داخل صفحة (ريلز/معاينة/عارض) لا تتجاوز غلافها
  // إلى شريط التبويبات، فيبقى الشريط ظاهراً وقابلاً للنقر فوق محتوى أي صفحة.
  isolation: 'isolate',
  overflow: undefined,
} as const;
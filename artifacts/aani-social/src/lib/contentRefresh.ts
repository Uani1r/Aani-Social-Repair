export interface ContentRefreshEventDetail {
  waitUntil: (request: Promise<unknown>) => void;
  /** طلب تحديث يدوي صريح من المستخدم (زر التحديث أو السحب للتحديث). */
  explicit?: boolean;
}

export interface ContentRefreshOptions {
  /** طلب يدوي صريح من المستخدم — يطبّق الدفعة الجديدة مباشرة بدل تأجيلها. */
  explicit?: boolean;
  /** مهمة الصفحة نفسها (بحث/ملف شخصي) تُنفَّذ ضمن دورة المؤشر نفسها. */
  task?: () => Promise<unknown>;
}

type ContentRefreshListener = () => void;

/**
 * دورة التحديث الموحدة (مؤشر Ani المتحرك في Shell): تبدأ عند بدء تحديث فعلي
 * وتنتهي بعد انتهاء كل الجلب المسجّل — نجاحاً أو فشلاً — بلا مؤقّت شكلي.
 */
const refreshListeners = new Set<ContentRefreshListener>();
let activeRefreshes = 0;
let inFlightRefresh: Promise<void> | null = null;

function notifyContentRefresh(): void {
  for (const listener of Array.from(refreshListeners)) {
    try {
      listener();
    } catch {
      // مستمع فاشل لا يُسقط دورة التحديث ولا يمنع إخفاء المؤشر.
    }
  }
}

/** الاستماع لحالة التحديث (للمؤشر): يُبلَّغ عند بدء التحديث الفعلي وانتهائه. */
export function subscribeContentRefresh(listener: ContentRefreshListener): () => void {
  refreshListeners.add(listener);
  return () => {
    refreshListeners.delete(listener);
  };
}

/** هل يوجد تحديث فعلي جارٍ الآن؟ (المؤشر يظهر فقط أثناء تنفيذه). */
export function isContentRefreshing(): boolean {
  return activeRefreshes > 0;
}

export function registerContentRefreshRequest(event: Event, request: Promise<unknown>): void {
  const detail = (event as CustomEvent<ContentRefreshEventDetail>).detail;
  if (typeof detail?.waitUntil === 'function') detail.waitUntil(request);
}

/** هل حدث التحديث هذا طلباً يدوياً صريحاً من المستخدم؟ (زر التحديث/السحب للتحديث) */
export function isExplicitRefreshEvent(event: Event): boolean {
  return (event as CustomEvent<ContentRefreshEventDetail>).detail?.explicit === true;
}

/**
 * طلب تحديث موحّد لكل صفحات المحتوى (الرئيسية بالسحب والضغط المزدوج، الريلز
 * بالضغط المزدوج، البحث بالسحب، الملف الشخصي بالسحب):
 *   - يبدأ دورة المؤشر (isContentRefreshing = true) قبل أي جلب فعلي.
 *   - يُطلق `aani:content-refresh` فتسجّل الصفحات وقصص الترويسة جلبها عبر
 *     waitUntil، وتُنتظر مهمة الصفحة (task) معها.
 *   - لا يُنهي الدورة ولا يُخفي المؤشر إلا بعد انتهاء كل الجلب فعلاً (نجاحاً أو
 *     فشلاً) عبر try/finally — لا مؤقّت شكلي يُخفي المؤشر أثناء الجلب.
 *   - طلب واحد متزامن: الطلب الثاني ينتظر الأول ولا يبدأ جلباً أو دورة ثانية.
 */
export function requestContentRefresh(options: ContentRefreshOptions = {}): Promise<void> {
  // طلب واحد متزامن فقط: لا تكرار للطلبات ولا دورة مؤشر ثانية فوق الجارية.
  if (inFlightRefresh) return inFlightRefresh;
  activeRefreshes += 1;
  notifyContentRefresh();

  const run = async (): Promise<void> => {
    const requests: Promise<unknown>[] = [];
    try {
      if (options.task) requests.push(Promise.resolve().then(options.task));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent<ContentRefreshEventDetail>('aani:content-refresh', {
          detail: {
            explicit: options.explicit !== false,
            waitUntil: request => {
              requests.push(Promise.resolve(request));
            },
          },
        }));
      }
    } catch {
      // فشل بدء التحديث لا يترك المؤشر معلقاً — finally أدناه يُنهي الدورة.
    }
    try {
      // انتظار كل الجلب الفعلي المسجّل (نجاحاً أو فشلاً) قبل إخفاء المؤشر.
      await Promise.allSettled(requests);
    } finally {
      activeRefreshes = Math.max(0, activeRefreshes - 1);
      inFlightRefresh = null;
      notifyContentRefresh();
    }
  };

  inFlightRefresh = run();
  return inFlightRefresh;
}

/**
 * تجهيز الإعلانات المسبق — محدود وآمن، نقي بلا SDK ولا شبكة.
 *
 * - سقف تزامن واحد (`AD_PRELOAD_CONCURRENCY = 2` = سقف مديرَي التدفق في
 *   الإضافة)، فلا تُحمَّل إعلانات كثيرة دفعة واحدة.
 * - مفتاح منطقي ثابت لكل موضع: طلب ثانٍ للمفتاح نفسه ينتظر الطلب الجاري ولا
 *   يبدأ تحميلاً ثانياً.
 * - `drop` يُسوّي وعد المفتاح بـnull فوراً، ومهمة لم تبدأ لا تُشغَّل أبداً
 *   ويُلغى دورها. ومهمة بدأت: **لا** يُحرَّر مقعدها قبل انتهاء العملية
 *   الأصلية فعلاً، ونتيجتها المتأخرة تُهمل؛ فإعادة استخدام المفتاح تنتظر
 *   مقعداً حقيقياً ولا يبدأ تحميل ثالث فوق السقف.
 * - `reset` يسوّي كل الوعود (منتظرة وجارية) ويمنع المهام القديمة من لمس
 *   الطابور الجديد؛ ومقاعد المهام الجارية تبقى محجوزة حتى تنتهي فعلاً، فلا
 *   يتجاوز عدد التحميلات الحقيقية السقف بعد `reset`.
 * - `createStoryAdPreload.clear()` يفصل `inFlight` القديم عن الحالة الجديدة،
 *   فيبدأ تجهيز جديد فور إعادة فتح القصص، ولا يفسد التحميل القديم حالته.
 * - **حدّ المهمة** (`deadlineMs`، يُحقن للاختبار): عملية أصلية لا تُلغى من
 *   الجسر (مثل `prepareInterstitial`) قد تعلق بلا نهاية. انتهاء الحدّ يُسوّي وعد
 *   المهمة بـnull فوراً (فلا منتظر معلّق ولا مفتاح مقفول)، ويترك **مقعد
 *   التحميل الحقيقي** محجوزاً حتى تنتهي العملية فعلاً: فالسقف لا يُتجاوز، ولا
 *   تحميل ثانٍ فوق عملية ما زالت تعمل، ونتيجة العملية المتأخرة تُهمل.
 */
import { createAdDeadline, type AdDeadline, type AdDeadlineTimer } from './loadGate';
import { activePlacementSettings, remainingToday, storyAdDue } from './rules';
import type { AdsSettings } from './types';

export const AD_PRELOAD_CONCURRENCY = 2;
export const AD_PRELOAD_MARGIN_PX = 600;
/** أرضية مدى التجهيز التكيّفي (بكسل CSS): لا ينزل تحتها مهما صغرت النافذة. */
export const AD_PRELOAD_MIN_MARGIN_PX = 320;
/** أقصى مدى تجهيز تكيّفي من ارتفاع النافذة (بكسل CSS). */
export const AD_PRELOAD_MAX_VIEWPORTS = 2.5;

export interface AdRect {
  top: number;
  bottom: number;
}

export interface AdViewport {
  height: number;
}

/** هل الشريحة قريبة من نافذة العرض (داخلها أو على مسافة الهامش)؟ */
export function adWithinPreloadRange(
  rect: AdRect | null | undefined,
  viewport: AdViewport | null | undefined,
  margin: number = AD_PRELOAD_MARGIN_PX,
): boolean {
  if (!rect || !viewport) return false;
  if (!Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return false;
  if (!Number.isFinite(viewport.height) || viewport.height <= 0) return false;
  const gap = Number.isFinite(margin) ? Math.max(0, margin) : AD_PRELOAD_MARGIN_PX;
  // حدود صارمة: شريحة تبدأ عند حافة النافذة تماماً ليست داخلة.
  return rect.bottom > -gap && rect.top < viewport.height + gap;
}

/**
 * مدى التجهيز التكيّفي للتدفق: من ارتفاع نافذة العرض وسرعة التمرير — لا مسافة
 * 600px ثابتة. في السكون يسبق شاشة كاملة (فالموضع التالي يُجهَّز قبل الوصول
 * إليه)، ومع سرعة التمرير يتّسع استباقاً حتى سقف 2.5 من ارتفاع النافذة، فلا
 * مخزون كبير ولا طلب في كل تمريرة.
 */
export function adaptiveAdPreloadMargin(input: {
  viewportHeight: number;
  scrollSpeedPxPerMs?: number;
}): number {
  const height = Number.isFinite(input.viewportHeight) && input.viewportHeight > 0
    ? input.viewportHeight
    : 0;
  if (height <= 0) return AD_PRELOAD_MARGIN_PX;
  const speed = Number.isFinite(input.scrollSpeedPxPerMs)
    ? Math.min(8, Math.max(0, input.scrollSpeedPxPerMs as number))
    : 0;
  // زمن استباق التمرير 400ms: سرعة أعلى = مسافة تجهيز أكبر، والمدى محدود.
  const ahead = height + speed * 400;
  const min = Math.max(AD_PRELOAD_MIN_MARGIN_PX, height * 0.5);
  const max = Math.min(3200, Math.max(min, height * AD_PRELOAD_MAX_VIEWPORTS));
  return Math.round(Math.max(min, Math.min(max, ahead)));
}

/** سبب فشل مهمة أصلية: مهلة الحدّ أو خطأ/استثناء SDK. */
export type AdPreloadTaskFailure =
  | { state: 'timeout' }
  | { state: 'error'; error?: unknown };

/** حدّ مهمة الطابور نفسها: ينهي الانتظار، ولا يحرّر مقعد عملية جارية. */
export interface AdPreloadTaskDeadline {
  /** حدّ بالمللي ثانية؛ غيابه = بلا حدّ (بقية المواضع كما هي). */
  deadlineMs?: number;
  /** مؤقت قابل للحقن، فيُختبر الحدّ بلا انتظار حقيقي. */
  timer?: AdDeadlineTimer;
  /** يُبلَّغ الفشل الأصلي (مهلة أو خطأ SDK) للتشخيص دون تغيير نتيجة المهمة (null). */
  onFailure?: (failure: AdPreloadTaskFailure) => void;
}

/**
 * تحكّم المهمة في مقعدها: عملية SDK لا تُلغى من الإضافة، فالمهمة تُنهي انتظارها
 * (حدّ أو إغلاق) وتُبقي مقعدها محجوزاً حتى تنتهي العملية فعلاً.
 */
export interface AdPreloadTaskControl {
  /** يُبقي مقعد المهمة حتى تنتهي هذه العملية؛ يُسجَّل مرة واحدة. */
  hold(promise: Promise<unknown>): void;
}

export interface AdPreloadQueue {
  /**
   * قيمة المهمة عند نجاحها، أو null (تكرار/إلغاء/فشل/انتهاء حدّ)؛ لا يبقى وعد
   * معلّقاً. `deadline` يحدّ المهمة نفسها: انتهاؤه يُسوّي هذا الوعد ويترك مقعد
   * العملية الجارية محجوزاً حتى تنتهي. و`control.hold` يُبقي المقعد بعد نهاية
   * المهمة إن كانت عملية أصلية ما زالت تعمل.
   */
  prepare<T>(
    key: string,
    run: (task: AdPreloadTaskControl) => Promise<T>,
    deadline?: AdPreloadTaskDeadline,
  ): Promise<T | null>;

  has(key: string): boolean;
  size(): number;
  /** عدد التحميلات الحقيقية الجارية فقط (لا يشمل وعوداً أُسوّيت). */
  running(): number;
  /**
   * يُسقط مفتاحاً: وعده يُسوّى null فوراً. مهمة لم تبدأ تُلغى، ومهمة بدأت
   * تحتفظ بمقعد تحميلها الحقيقي حتى تنتهي `finish`، فلا تحميل ثالث فوق السقف.
   */
  drop(key: string): void;
  /**
   * يُفرّغ الطابور: كل وعد يُسوّى null، والمهام القديمة لا تمسّ الجديد.
   * مقاعد التحميلات الجارية فعلاً تبقى محجوزة حتى تنتهي، فلا يتجاوز
   * عدد التحميلات الحقيقية السقف بعد `reset`.
   */
  reset(): void;
}

interface PreloadEntry {
  run: (task: AdPreloadTaskControl) => Promise<unknown>;
  promise: Promise<unknown>;
  settle: (value: unknown) => void;
  started: boolean;
  settled: boolean;
  /** أُسقط المفتاح: التحميل الحقيقي قد يكون جارياً، ونتيجته تُهمل. */
  dropped: boolean;
  /** هل أُعيد مقعد التزامن؟ يمنع تحريره مرتين. */
  released: boolean;
  /** هل انتهت العملية الأصلية فعلاً (`run` حُسم)؟ */
  finished: boolean;
  /** حدّ المهمة إن طُلب: يُلغي الانتظار وحده، لا مقعد العملية الجارية. */
  deadline: AdDeadline | null;
  /** عملية أصلية ما زالت تعمل بعد نهاية المهمة: مقعدها يبقى محجوزاً. */
  hold: Promise<unknown> | null;
  /** إبلاغ فشل المهمة الأصلي (مهلة/خطأ SDK) للتشخيص وحده. */
  onFailure?: (failure: AdPreloadTaskFailure) => void;
}

export function createAdPreloadQueue(
  limit: number = AD_PRELOAD_CONCURRENCY,
): AdPreloadQueue {
  const cap = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : AD_PRELOAD_CONCURRENCY;
  const entries = new Map<string, PreloadEntry>();
  /** العملية الأصلية الحيّة لكل مفتاح: لا تحميل ثانٍ فوقها ولو تحرّر مقعد. */
  const liveByKey = new Map<string, PreloadEntry>();
  const waiting: string[] = [];
  let running = 0;

  const settleOnce = (entry: PreloadEntry, value: unknown): void => {
    if (entry.settled) return;
    entry.settled = true;
    entry.settle(value);
  };

  /** يُعيد المقعد مرة واحدة: لا نقصان مزدوج ولا تجاوز للسقف. */
  const releaseSeat = (entry: PreloadEntry): void => {
    if (entry.released) return;
    entry.released = true;
    running = Math.max(0, running - 1);
    releaseNext();
  };

  function start(key: string, entry: PreloadEntry): void {
    if (entry.started || entry.settled || entries.get(key) !== entry) return;
    entry.started = true;
    // المفتاح يُحجز للعملية الحيّة من الآن: لا تحميل ثانٍ فوقها ولو تحرّر مقعد.
    liveByKey.set(key, entry);
    running += 1;
    const control: AdPreloadTaskControl = {
      hold(promise) {
        // عملية واحدة فقط تُحجز المقعد: تسجيل ثانٍ لا يمدّد ولا يُسقط الأول.
        if (entry.hold) return;
        entry.hold = Promise.resolve(promise).then(
          () => undefined,
          () => undefined,
        );
      },
    };
    void Promise.resolve().then(async () => {
      // أُسقط قبل أول microtask: لا تحميل حقيقي، فيُحرَّر المقعد فوراً.
      if (entry.dropped) {
        entry.finished = true;
        if (liveByKey.get(key) === entry) liveByKey.delete(key);
        settleOnce(entry, null);
        releaseSeat(entry);
        return;
      }
      let value: unknown;
      try {
        value = await entry.run(control);
      } catch (error) {
        // أُسقطت قبل البدء أو أُهملت: لا إبلاغ فشل لمهمة أُلغيت.
        if (!entry.dropped) entry.onFailure?.({ state: 'error', error });
        value = null;
      }
      finish(key, entry, value);
    });
  }

  const releaseNext = (): void => {
    if (waiting.length === 0) return;
    const blocked: string[] = [];
    while (running < cap && waiting.length > 0) {
      const key = waiting.shift();
      if (!key) break;
      const entry = entries.get(key);
      if (!entry || entry.started || entry.settled) continue;
      // عملية أصلية حيّة بالمفتاح نفسه (بعد إسقاط أو حدّ): لا ثانية فوقها،
      // والدور يُؤجَّل ولا يسدّ بقية المواضع.
      if (liveByKey.has(key)) {
        blocked.push(key);
        continue;
      }
      start(key, entry);
    }
    for (const key of blocked) waiting.push(key);
  };

  function finish(key: string, entry: PreloadEntry, value: unknown): void {
    entry.finished = true;
    entry.deadline?.clear();
    const hold = entry.hold;
    // مهمة انتهى حدّها: نتيجتها المتأخرة تُهمل ولا تُسوّى مرة ثانية.
    settleOnce(entry, value);
    // مهمة قديمة (أُسقطت أو أُفرّغ الطابور) لا تمسّ مدخلاً أحدث بالمفتاح نفسه.
    if (entries.get(key) === entry) entries.delete(key);
    if (hold) {
      // عملية أصلية ما زالت تعمل: لا يُحرَّر المقعد ولا المفتاح قبل نهايتها،
      // فلا تحميل ثانٍ فوقها ولا تجاوز للسقف. الإضافة لا تعطي إلغاءً لها.
      void hold.then(() => {
        if (liveByKey.get(key) === entry) liveByKey.delete(key);
        releaseSeat(entry);
      });
      return;
    }
    if (liveByKey.get(key) === entry) liveByKey.delete(key);
    releaseSeat(entry);
  }

  /**
   * انتهاء حدّ المهمة: المنتظرون يُسوّون الآن (null) والمفتاح يزول، لكن **مقعد
   * التحميل الحقيقي يبقى محجوزاً** حتى تنتهي العملية الأصلية، ونتيجتها المتأخرة
   * تُهمل. فلا يبقى الطابور معلّقاً بلا نهاية إن علق SDK، ولا يبدأ تحميل ثانٍ
   * فوق عملية ما زالت تعمل، ولا يتجاوز عدد التحميلات الحقيقية السقف.
   */
  const expireTask = (key: string, entry: PreloadEntry): void => {
    if (entry.finished) return;
    entry.dropped = true;
    const index = waiting.indexOf(key);
    if (index >= 0) waiting.splice(index, 1);
    if (entries.get(key) === entry) entries.delete(key);
    // انتهاء الحدّ فشل أصلي للتشخيص (لا يغيّر تسوية المهمة null ولا مقعدها).
    if (!entry.settled) entry.onFailure?.({ state: 'timeout' });
    settleOnce(entry, null);
  };

  return {
    prepare<T>(
      key: string,
      run: (task: AdPreloadTaskControl) => Promise<T>,
      deadline?: AdPreloadTaskDeadline,
    ): Promise<T | null> {
      const trimmed = typeof key === 'string' ? key.trim() : '';
      if (!trimmed) return Promise.resolve(null);
      const existing = entries.get(trimmed);
      if (existing && !existing.settled) return existing.promise as Promise<T | null>;

      let resolveEntry: (value: unknown) => void = () => undefined;
      const promise = new Promise<unknown>((resolve) => {
        resolveEntry = resolve;
      });
      const entry: PreloadEntry = {
        run: (task) => run(task),
        promise,
        settle: (value) => resolveEntry(value),
        started: false,
        settled: false,
        dropped: false,
        released: false,
        finished: false,
        deadline: null,
        hold: null,
        onFailure: deadline?.onFailure,
      };
      // الحدّ يبدأ مع المهمة: يغطي انتظار المقعد والعملية الأصلية معاً، فلا تبقى
      // مهمة معلّقة بلا نهاية في الحالتين.
      const ms = deadline?.deadlineMs;
      if (Number.isFinite(ms) && (ms as number) > 0) {
        entry.deadline = createAdDeadline({
          ms: ms as number,
          timer: deadline?.timer,
          onExpire: () => expireTask(trimmed, entry),
        });
        entry.deadline.start();
      }
      entries.set(trimmed, entry);
      if (running < cap && !liveByKey.has(trimmed)) start(trimmed, entry);
      else waiting.push(trimmed);
      return promise as Promise<T | null>;
    },

    has(key: string): boolean {
      return entries.has(typeof key === 'string' ? key.trim() : '');
    },
    size(): number {
      return entries.size;
    },
    running(): number {
      return running;
    },
    drop(key: string): void {
      const trimmed = typeof key === 'string' ? key.trim() : '';
      const entry = entries.get(trimmed);
      if (!entry) return;
      entries.delete(trimmed);
      const index = waiting.indexOf(trimmed);
      if (index >= 0) waiting.splice(index, 1);
      entry.dropped = true;
      // مهمة لم تبدأ: لا عملية أصلية تحميها المهلة فتُلغى. ومهمة بدأت: تبقى
      // مهلتها تعمل فوق عمليتها الجارية، فلا يُلغى حاميها بالإسقاط.
      if (!entry.started) entry.deadline?.clear();
      settleOnce(entry, null);
      // مهمة لم تبدأ لا تُشغَّل أبداً؛ ومهمة بدأت تحتفظ بمقعد تحميلها الحقيقي
      // حتى تنتهي العملية الأصلية، فنتيجتها المتأخرة لا تفتح الطريق لتحميل ثالث.
    },
    reset(): void {
      const all = [...entries.values()];
      entries.clear();
      waiting.length = 0;
      // كل وعد يُسوّى الآن، وأي مهمة قديمة لا تجد مدخلها فتُهمل نتيجتها.
      for (const entry of all) {
        entry.dropped = true;
        // نفس قاعدة `drop`: مهلتها لا تُلغى إن كانت عمليتها الأصلية بدأت.
        if (!entry.started) entry.deadline?.clear();
        settleOnce(entry, null);
      }
    },
  };
}

/** طابور واحد مشترك لكل مواضع Feed وReels وStories الأصلية. */
export const adPreloadQueue = createAdPreloadQueue();

/**
 * هل يُجهَّز إعلان الانتقال مسبقاً الآن؟ قبل موعد الاستحقاق بمجموعة واحدة،
 * وبقواعد التكرار والسقف نفسها (`storyAdDue`)، فلا عرض مبكر.
 */
export function storyAdPrefetchDue(input: {
  settings: AdsSettings | null | undefined;
  groupsSinceAd: number;
}): boolean {
  if (!activePlacementSettings(input.settings, 'stories')) return false;
  if (remainingToday(input.settings, 'stories') <= 0) return false;
  const groups = Math.max(0, Math.trunc(input.groupsSinceAd));
  if (groups <= 0) return false;
  return !storyAdDue(input) && storyAdDue({ ...input, groupsSinceAd: groups + 1 });
}

/** قرار الموافقة المحفوظة: `granted` وحدها تسمح بالتجهيز بلا سؤال جديد. */
export type AdPreloadConsent = 'granted' | 'denied' | 'failed' | null;

export interface StoryAdPreload {
  /** يجهّز إعلان الانتقال مرة واحدة، بلا نموذج موافقة وبلا عرض. */
  prepare(): Promise<boolean>;
  prepared(unit: string): boolean;
  /** يستهلك التجهيز مرة واحدة عند العرض فقط. */
  consume(unit: string): boolean;
  /** يُلغي التجهيز ويفصل أي تحميل جارٍ (إغلاق عارض القصص). */
  clear(): void;
  /** تفاصيل آخر فشل تحضير (مهلة/خطأ SDK أصلي) للتشخيص؛ لا تُغيّر التجهيز. */
  failure(): AdPreloadTaskFailure | null;
}

/**
 * حالة تجهيز إعلان الانتقال — نقي بلا SDK (التحميل يُحقن).
 *
 * - الموافقة **المحفوظة** شرط: بلا `granted` لا تحميل، فلا نموذج UMP وسط
 *   القصص ولا مقاطعة.
 * - واحدة في المرة: نداء أثناء تحميل ينتظره ولا يبدأ ثانياً.
 * - `clear` يفصل التحميل الجاري (رمز الجيل): إعادة فتح القصص تبدأ تجهيزاً
 *   جديداً فوراً، ولا يستطيع التحميل القديم تغيير الحالة الجديدة.
 * - صلاحية `ttlMs`: إعلان قديم لا يُستهلك، فيُعرض من المسار العادي.
 */
export function createStoryAdPreload(input: {
  consent: () => AdPreloadConsent;
  unit: () => string;
  /** يجهّز الإعلان الأصلي؛ يُبلَّغ الفشل بأصله عبر `reportFailure` (لا خطأ عام بديل). */
  prepareAd: (
    unit: string,
    reportFailure: (failure: AdPreloadTaskFailure) => void,
  ) => Promise<void>;
  now?: () => number;
  ttlMs?: number;
}): StoryAdPreload {
  const now = input.now ?? Date.now;
  const ttl = Number.isFinite(input.ttlMs) ? Math.max(0, Number(input.ttlMs)) : 5 * 60 * 1000;
  let preparedUnit = '';
  let preparedAt = 0;
  let generation = 0;
  let inFlight: Promise<boolean> | null = null;
  let inFlightToken: object | null = null;
  let lastFailure: AdPreloadTaskFailure | null = null;

  const fresh = (unit: string): boolean => (
    unit !== '' && preparedUnit === unit && now() - preparedAt < ttl
  );

  const runPrepare = (unit: string, startedAt: number, token: object): Promise<boolean> => {
    const attempt = (async (): Promise<boolean> => {
      let failed = false;
      const reportFailure = (failure: AdPreloadTaskFailure): void => {
        // أُغلق العارض (clear) أثناء التحميل: النتيجة تُهمل ولا تُكتب.
        if (startedAt !== generation || failed) return;
        failed = true;
        lastFailure = failure;
      };
      try {
        await input.prepareAd(unit, reportFailure);
      } catch (error) {
        // خطأ التحضير الأصلي يُحفظ كما هو للتشخيص (لا يُحوَّل إلى فشل مجهول).
        reportFailure({ state: 'error', error });
        return false;
      }
      // أُغلق العارض (clear) أثناء التحميل: النتيجة تُهمل ولا تُكتب.
      if (startedAt !== generation) return false;
      if (failed) return false;
      lastFailure = null;
      preparedUnit = unit;
      preparedAt = now();
      return true;
    })();
    const tracked = attempt.finally(() => {
      // finally لتحميل قديم لا يفصل تحميلاً أحدث.
      if (inFlightToken === token) {
        inFlight = null;
        inFlightToken = null;
      }
    });
    inFlight = tracked;
    inFlightToken = token;
    return tracked;
  };

  return {
    prepare(): Promise<boolean> {
      if (input.consent() !== 'granted') return Promise.resolve(false);
      const unit = input.unit().trim();
      if (!unit) return Promise.resolve(false);
      if (fresh(unit)) return Promise.resolve(true);
      if (inFlight) return inFlight;
      lastFailure = null;
      return runPrepare(unit, generation, {});
    },
    prepared(unit: string): boolean {
      return fresh(typeof unit === 'string' ? unit.trim() : '');
    },
    consume(unit: string): boolean {
      const wanted = typeof unit === 'string' ? unit.trim() : '';
      if (!fresh(wanted)) return false;
      preparedUnit = '';
      preparedAt = 0;
      return true;
    },
    clear(): void {
      generation += 1;
      preparedUnit = '';
      preparedAt = 0;
      lastFailure = null;
      // فصل التحميل الجاري: تجهيز جديد يبدأ فوراً، ونتيجة القديم تُهمل أعلاه.
      inFlight = null;
      inFlightToken = null;
    },
    failure(): AdPreloadTaskFailure | null {
      return lastFailure;
    },
  };
}

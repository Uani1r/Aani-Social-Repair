/**
 * مزوّد إعلانات الويب — Google Ad Manager عبر Google Publisher Tag (GPT).
 *
 * - لا يُحمَّل أي شيء أصلي هنا، ولا تُستدعى مكتبة AdMob الأصلية في المتصفح أبداً.
 * - لا تُحمَّل مكتبة GPT ولا تُعرَّف ANY وحدة قبل وجود معرّف الشبكة ومعرّف
 *   الوحدة في بيئة البناء؛ بلا هذه القيم النتيجة `no_provider` بلا طلب.
 * - فشل التحميل أو الحجب (adblock) أو غياب المخزون → `none` بلا نجاح وهمي.
 * - إعلان المكافأة على الويب يحتاج وحدة GAM مكافأة مع تحقق خادمي مُفعّل.
 *   الربط الكامل في `webRewarded.ts`: جلسة خادمية قبل العرض، و`custom_data`
 *   الموقّع يُمرَّر استهدافاً فيصل مع إشعار SSV، والمنح على الخادم وحده.
 */

import type { AdNoAdReason, AdPlacement, AdProvider, AdResult } from './types';
import { webSlotSizes, type WebSlotSize } from './formats';

const GPT_SCRIPT_SRC = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js';
const GPT_SCRIPT_ID = 'aani-gam-gpt';
const RENDER_TIMEOUT_MS = 8000;
/**
 * نافذة تسوية مكافأة الويب بعد `rewardedSlotClosed`: Google قد تُرسل
 * `rewardedSlotGranted` بعد الإغلاق بقليل، فلا يُعتبر الإغلاق وحده دليلاً على
 * عدم الاستحقاق. تُبقي هذه النافذة المستمعات والوحدة حيّة حتى نهايتها، وحدّها
 * الأقصى يمنع بقاء الطلب معلقاً. لا تُغيّر أي إعداد في Google.
 *
 * المرجع: أحداث GPT المكافأة (`rewardedSlotReady`, `rewardedSlotGranted`,
 * `rewardedSlotClosed`) في `@types/google-publisher-tag` المستخدمة في المشروع؛
 * لا يضمن العقد ترتيباً ثابتاً بين المنح والإغلاق.
 */
export const REWARDED_GRANT_GRACE_MS = 1500;


/** معرّف الشبكة (Network Code) — قيمة عامة تُضبط في بيئة البناء وحدها. */
export const WEB_NETWORK_CODE_ENV = 'VITE_ADS_WEB_NETWORK_CODE';

/** معرّف وحدة الإعلان لكل موضع، مستقل تماماً. */
export const WEB_UNIT_ENV: Record<AdPlacement, string> = {
  home_feed: 'VITE_ADS_WEB_UNIT_HOME_FEED',
  reels: 'VITE_ADS_WEB_UNIT_REELS',
  stories: 'VITE_ADS_WEB_UNIT_STORIES',
};

type GptSlot = { getSlotElementId(): string; addService(service: unknown): GptSlot };
type SlotRenderEndedEvent = { isEmpty?: boolean; slot?: GptSlot };
/** حدث إعلان مكافأة الويب: الجهوزية تحمل `makeRewardedVisible`. */
type RewardedSlotEvent = {
  makeRewardedVisible?: () => boolean;
  payload?: unknown;
};
type GptEvent = SlotRenderEndedEvent & RewardedSlotEvent;
type GptPubAds = {
  addEventListener(name: string, handler: (event: GptEvent) => void): void;
  /** إزالة المستمع اختيارية في بعض النسخ؛ تُستخدم عند توفرها فقط. */
  removeEventListener?(name: string, handler: (event: GptEvent) => void): void;
  /** مفتاح استهداف على مستوى الصفحة (custom_data لجلسة المكافأة). */
  setTargeting?(key: string, value: string): void;
  /** إزالة استهداف الصفحة بعد الإعلان: لا يتسرّب custom_data لطلب لاحق. */
  clearTargeting?(key: string): void;
};
/** يصدَّر للاختبارات: بديل GPT اصطناعي يلعب دور المكتبة بلا شبكة. */
export type Googletag = {
  cmd: { push(fn: () => void): void };
  pubads(): GptPubAds;
  enableServices(): void;
  display(target: string | GptSlot): void;
  destroySlots?(slots: GptSlot[]): void;
  defineSlot(path: string, size: Array<number[] | string>, elementId: string): GptSlot | null;
  /** إعلان مكافأة الويب: slot خارج الصفحة بصيغة REWARDED. */
  defineOutOfPageSlot?(path: string, format: unknown): GptSlot | null;
  enums?: { OutOfPageFormat?: { REWARDED?: unknown } };
};

function gpt(): Googletag | null {
  const holder = window as Window & { googletag?: Googletag };
  return holder.googletag ?? null;
}

function envText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export interface WebAdsConfig {
  networkCode: string;
  units: Record<AdPlacement, string>;
}

/** يقرأ إعدادات الويب من بيئة البناء (قيم عامة فقط، لا أسرار). */
export function readWebAdsConfig(): WebAdsConfig {
  const env = import.meta.env;
  return {
    networkCode: envText(env[WEB_NETWORK_CODE_ENV]),
    units: {
      home_feed: envText(env[WEB_UNIT_ENV.home_feed]),
      reels: envText(env[WEB_UNIT_ENV.reels]),
      stories: envText(env[WEB_UNIT_ENV.stories]),
    },
  };
}

/** هل الشبكة والوحدة مضبوطتان فعلاً لهذا الموضع؟ */
export function isWebAdConfigured(placement: AdPlacement): boolean {
  const config = readWebAdsConfig();
  return Boolean(config.networkCode && config.units[placement]);
}

/**
 * مهلة تحميل مكتبة GPT: مستقلة تماماً عن مهلة انتظار حدث الوحدة، فلا يبقى
 * وعد التحميل معلقاً إذا لم يصل حدث load ولا error (شبكة بطيئة أو حجب صامت).
 */
export const GPT_LOAD_TIMEOUT_MS = 8000;

/** مقبض سكربت تحميل GPT (يُستبدل في الاختبارات بسكربت اصطناعي). */
export interface GptScriptHandle {
  addEventListener(name: 'load' | 'error', handler: () => void, options?: { once: boolean }): void;
  removeEventListener?(name: 'load' | 'error', handler: () => void): void;
}

export interface GptLoadInput {
  /** هل المكتبة جاهزة الآن؟ */
  ready: () => boolean;
  /** سكربت التحميل الموجود على الصفحة، أو null. */
  existing: () => GptScriptHandle | null;
  /** ينشئ سكربت التحميل ويعيد مقبضه (يُستدعى فقط عند غياب السكربت). */
  create: () => GptScriptHandle;
  timeoutMs?: number;
  schedule?: (callback: () => void, ms: number) => number;
  cancelSchedule?: (id: number) => void;
}

/**
 * ينتظر تحميل GPT بمهلة محددة، فلا يبقى الوعد معلقاً أبداً.
 *
 * - جاهز مسبقاً → true فوراً بلا مستمعات.
 * - load → true فقط إذا صارت المكتبة جاهزة فعلاً؛ error → false.
 * - انتهاء المهلة → false، ويُزال المستمع ويُلغى المؤقت (لا تراكم).
 * - ينتهي مرة واحدة فقط: أي حدث متأخر بعد الانتهاء لا يغيّر النتيجة ولا
 *   يثبّت ظهوراً لإعلان لم يبدأ.
 */
export function gptLoadOnce(input: GptLoadInput): Promise<boolean> {
  const timeoutMs = input.timeoutMs ?? GPT_LOAD_TIMEOUT_MS;
  const schedule = input.schedule
    ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms) as unknown as number);
  const cancelSchedule = input.cancelSchedule
    ?? ((id: number) => globalThis.clearTimeout(id));

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer: number | null = null;
    let script: GptScriptHandle | null = null;

    try {
      if (input.ready()) {
        resolve(true);
        return;
      }
      script = input.existing() ?? input.create();
    } catch {
      resolve(false);
      return;
    }
    if (!script) {
      resolve(false);
      return;
    }

    const cleanup = () => {
      if (timer !== null) {
        cancelSchedule(timer);
        timer = null;
      }
      script?.removeEventListener?.('load', onLoad);
      script?.removeEventListener?.('error', onError);
    };
    const finish = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(loaded);
    };
    function onLoad() {
      finish(input.ready());
    }
    function onError() {
      finish(false);
    }

    script.addEventListener('load', onLoad, { once: true });
    script.addEventListener('error', onError, { once: true });
    timer = schedule(() => finish(false), timeoutMs);
  });
}

/** نتيجة انتظار تحميل GPT لطلب واحد. */
export type GptLoadOutcome = 'loaded' | 'failed' | 'cancelled';

/**
 * ينتظر نتيجة تحميل GPT مع إلغاء فوري.
 *
 * - بلا إشارة: نتيجة التحميل كما هي (loaded/failed).
 * - إلغاء قبل الانتظار أو أثناءه: `cancelled` فوراً، بلا انتظار مهلة الثماني
 *   ثوانٍ، فلا يبقى طلب مُلغى معلقاً حتى تنتهي المهلة.
 * - لا يُلغي التحميل المشترك ولا كاشه: طلب آخر قد يستخدمه، والتحميل يكمل
 *   وينظّف مؤقته ومستمعيه بنفسه عند انتهائه أو مهلته.
 * - ينتهي مرة واحدة فقط، ويُزال مستمع الإلغاء في كل الحالات، فحدث أو نتيجة
 *   متأخرة بعد الإلغاء لا تُنشئ slot ولا تثبّت ظهوراً.
 */
export function awaitGptLoad(
  pending: Promise<boolean>,
  signal?: AbortSignal,
): Promise<GptLoadOutcome> {
  if (!signal) {
    return pending.then((loaded) => (loaded ? 'loaded' : 'failed'));
  }
  if (signal.aborted) return Promise.resolve('cancelled');

  return new Promise<GptLoadOutcome>((resolve) => {
    let settled = false;
    const finish = (outcome: GptLoadOutcome) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    function onAbort() {
      finish('cancelled');
    }

    signal.addEventListener('abort', onAbort);
    void pending.then((loaded) => finish(loaded ? 'loaded' : 'failed'));
  });
}

/** تحميل GPT مرة واحدة فقط؛ فشل الشبكة أو الحجب أو المهلة يعيد false. */
let gptLoad: Promise<boolean> | null = null;
/** السكربت الذي أنشأناه: بعد فشل التحميل يُزال، فلا تُعاد محاولة على عنصر ميت. */
let gptScript: HTMLScriptElement | null = null;

/**
 * يُزيل سكربت التحميل الفاشل من الصفحة.
 *
 * السبب الجذري لعيب إعادة المحاولة: عنصر `<script>` فاشل يبقى في DOM بالمعرّف
 * نفسه، فمحاولة لاحقة تجده وتنتظر حدث `load` لن يقع أبداً حتى تنتهي المهلة،
 * فتُفشل كل المحاولات. الإزالة تجعل المحاولة التالية تُنشئ تحميلاً صالحاً،
 * ولا تترك نسختين من GPT في الصفحة.
 */
function dropGptScript(): void {
  const owned = gptScript;
  gptScript = null;
  if (owned?.parentNode) owned.parentNode.removeChild(owned);
  // نسخة أخرى بالمعرّف نفسه (تركيب سابق فشل): تُزال أيضاً فلا تتعدد النسخ.
  const stale = document.getElementById(GPT_SCRIPT_ID);
  if (stale?.parentNode) stale.parentNode.removeChild(stale);
}

/** رقم المحاولة: فشل محاولة قديمة لا يُلغي محاولة أحدث بدأت بعدها. */
let gptAttemptSeq = 0;

export function loadGpt(
  options: Partial<Omit<GptLoadInput, 'ready' | 'existing' | 'create'>> = {},
): Promise<boolean> {
  if (gptLoad) return gptLoad;
  gptAttemptSeq += 1;
  const attempt = gptAttemptSeq;
  const pending = gptLoadOnce({
    ready: () => Boolean(gpt()),
    // سكربت فاشل سابق لا يُستخدم: غيابه يجعل المحاولة تنشئ تحميلاً جديداً.
    existing: () => {
      const current = document.getElementById(GPT_SCRIPT_ID);
      return current as unknown as GptScriptHandle | null;
    },
    create: () => {
      const script = document.createElement('script');
      script.id = GPT_SCRIPT_ID;
      script.async = true;
      script.src = GPT_SCRIPT_SRC;
      document.head.appendChild(script);
      gptScript = script;
      return script as unknown as GptScriptHandle;
    },
    ...options,
  }).then((loaded) => {
    // فشل أو مهلة: يُسقط الكاش ويُزال السكربت الفاشل فتُتاح محاولة صالحة.
    if (!loaded && attempt === gptAttemptSeq) {
      gptLoad = null;
      dropGptScript();
    }
    return loaded;
  });
  gptLoad = pending;
  return pending;
}

let containerSeq = 0;

function containerIdFor(container: HTMLElement, placement: AdPlacement): string {
  if (!container.id) {
    containerSeq += 1;
    container.id = `aani-web-ad-${placement}-${containerSeq}`;
  }
  return container.id;
}

export interface SlotRenderRequest {
  gpt: Googletag;
  path: string;
  elementId: string;
  /** أحجام الوحدة: القصص عمودية من `webSlotSizes`، والتدفق 'fluid'. */
  sizes?: WebSlotSize[];
  timeoutMs?: number;
  schedule?: (callback: () => void, ms: number) => number;
  cancelSchedule?: (id: number) => void;
  /** إلغاء الطلب (إلغاء التركيب أو تغيّر الموضع): يُنهي الطلب ويُدمّر الوحدة. */
  signal?: AbortSignal;
  /**
   * يُستدعى عند `impressionViewable` للوحدة نفسها: ظهور فعلي (لا مجرد عرض).
   * لا يُستدعى لحدث وحدة أخرى ولا أكثر من مرة.
   */
  onViewable?: () => void;
}

/**
 * يعرض وحدة إعلان واحدة ويعيد نتيجتها من حدثها هي فقط.
 *
 * - يُنشأ slot واحد لهذا الطلب، ولا يُقبل `slotRenderEnded` ولا
 *   `impressionViewable` إلا عندما `event.slot === targetSlot`.
 * - **لعرض ليس ظهوراً**: `slotRenderEnded` يُنهي وعد العرض فقط، ولا يدمّر
 *   الوحدة ولا يُستدعى `onViewable`؛ الظهور يُبلَّغ عند `impressionViewable`
 *   وحده، فالتثبيت الخادمي لا يقع عند العرض.
 * - الإعلان الذي ظهر يبقى حياً حتى انتهاء عمر العنصر: التدمير عند إلغاء
 *   التركيب (`signal`) وحده، لا عند `slotRenderEnded`.
 * - لا مخزون/فشل/مهلة/إلغاء: تُدمَّر الوحدة فوراً ولا تبقى حاوية فارغة.
 */
export function requestSlotRender(request: SlotRenderRequest): Promise<AdResult> {
  const { gpt: api, path, elementId, signal } = request;
  // أحجام الموضع من مصدرها الواحد: القصص عمودية، والتدفق fluid (بلا تمديد).
  const sizes: WebSlotSize[] = request.sizes ?? ['fluid'];
  const timeoutMs = request.timeoutMs ?? RENDER_TIMEOUT_MS;
  const schedule = request.schedule
    ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms) as unknown as number);
  const cancelSchedule = request.cancelSchedule
    ?? ((id: number) => globalThis.clearTimeout(id));

  return new Promise<AdResult>((resolve) => {
    let settled = false;
    let destroyed = false;
    let viewableReported = false;
    let targetSlot: GptSlot | null = null;
    let pubads: GptPubAds | null = null;
    let timer: number | null = null;
    let abortListener: (() => void) | null = null;
    let keptAbort: (() => void) | null = null;

    /** يدمّر الوحدة مرة واحدة: بعد إلغاء التركيب أو عند غياب المخزون. */
    const destroySlot = () => {
      if (destroyed) return;
      destroyed = true;
      if (signal && keptAbort) {
        signal.removeEventListener('abort', keptAbort);
        keptAbort = null;
      }
      if (pubads) {
        pubads.removeEventListener?.('slotRenderEnded', onRenderEnded);
        pubads.removeEventListener?.('impressionViewable', onViewable);
        pubads = null;
      }
      if (targetSlot) {
        api.destroySlots?.([targetSlot]);
        targetSlot = null;
      }
    };

    const finish = (result: AdResult) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        cancelSchedule(timer);
        timer = null;
      }
      if (signal && abortListener) {
        signal.removeEventListener('abort', abortListener);
        abortListener = null;
      }
      // انتهى وعد العرض: لا حاجة لمستمع `slotRenderEnded` بعد الآن (حدث
      // واحد لكل وحدة). مستمع الظهور يبقى حتى تزول الوحدة.
      pubads?.removeEventListener?.('slotRenderEnded', onRenderEnded);
      if (result.kind === 'ad') {
        // الإعلان ظهر على الشاشة: يبقى حياً حتى يزول عنصره.
        if (signal) {
          keptAbort = () => destroySlot();
          signal.addEventListener('abort', keptAbort);
        }
      } else {
        destroySlot();
      }
      resolve(result);
    };

    function onRenderEnded(event: GptEvent) {
      // حدث وحدة أخرى لا يعنينا: لا ينهي الطلب ولا يمسّ الوحدة.
      if (!targetSlot || event?.slot !== targetSlot) return;
      finish(event.isEmpty === false
        ? { kind: 'ad', provider: 'gam', adUnit: path }
        : { kind: 'none', reason: 'no_inventory' });
    }

    function onViewable(event: GptEvent) {
      // الظهور يُبلَّغ لوحدة هذا الطلب وحدها، ومرة واحدة.
      if (!targetSlot || event?.slot !== targetSlot) return;
      if (viewableReported) return;
      viewableReported = true;
      request.onViewable?.();
    }

    // إلغاء قبل أي طلب: لا slot ولا مؤقت ولا مستمع.
    if (signal?.aborted) {
      finish({ kind: 'none', reason: 'cancelled' });
      return;
    }
    if (signal) {
      abortListener = () => finish({ kind: 'none', reason: 'cancelled' });
      signal.addEventListener('abort', abortListener);
    }

    timer = schedule(() => finish({ kind: 'none', reason: 'no_inventory' }), timeoutMs);

    api.cmd.push(() => {
      if (settled) return;
      const slot = api.defineSlot(path, sizes, elementId);
      if (!slot) {
        finish({ kind: 'none', reason: 'no_provider' });
        return;
      }
      targetSlot = slot;
      pubads = api.pubads();
      pubads.addEventListener('slotRenderEnded', onRenderEnded);
      pubads.addEventListener('impressionViewable', onViewable);
      slot.addService(pubads);
      api.enableServices();
      api.display(elementId);
    });
  });
}

/**
 * يعرض وحدة ويب في الحاوية ويعيد نتيجتها، مع وعد الظهور الفعلي.
 *
 * `viewable` يُحل عند `impressionViewable` فقط: وعد العرض ليس ظهوراً، ولا
 * يُثبَّت الظهور الخادمي قبله.
 */
function displaySlot(
  path: string,
  container: HTMLElement,
  placement: AdPlacement,
  signal?: AbortSignal,
): Promise<AdResult> {
  const api = gpt();
  if (!api) return Promise.resolve({ kind: 'none', reason: 'no_provider' });
  let reported = false;
  let markViewable: ((seen: boolean) => void) | null = null;
  // وعد الظهور يُحل دائماً: true عند `impressionViewable`، وfalse عند إزالة
  // الوحدة أو الإلغاء بلا ظهور، فلا يبقى وعد معلقاً ولا بطاقة بلا قرار.
  const viewable = new Promise<boolean>((resolve) => {
    markViewable = (seen: boolean) => {
      if (reported) return;
      reported = true;
      resolve(seen);
    };
  });
  const settleViewable = (seen: boolean) => {
    markViewable?.(seen);
  };
  const elementId = containerIdFor(container, placement);
  return requestSlotRender({
    gpt: api,
    path,
    elementId,
    // أحجام الموضع نفسه: القصص عمودية 9:16، والتدفق والريلز fluid.
    sizes: webSlotSizes(placement),
    signal,
    onViewable: () => settleViewable(true),
  }).then((result) => {
    if (result.kind !== 'ad') {
      // لا إعلان: لا ظهور، والوعد يُحل false فلا ينتظر أحد ظهوراً لن يقع.
      settleViewable(false);
      return result;
    }
    // إلغاء بعد العرض: الوحدة تُدمَّر بلا ظهور، والوعد يُحل false.
    signal?.addEventListener('abort', () => settleViewable(false), { once: true });
    return { ...result, viewable };
  });
}

export function createWebAdProvider(): AdProvider {
  return {
    name: 'gam',
    hasUnitFor: (placement) => isWebAdConfigured(placement),
    async show(placement, container, signal): Promise<AdResult> {
      // الويب يعرض داخل عنصر في الصفحة؛ بلا حاوية لا إعلان.
      if (!container) return { kind: 'none', reason: 'unsupported' };
      if (!isWebAdConfigured(placement)) return { kind: 'none', reason: 'no_provider' };
      // أُلغي قبل التحميل: لا تحميل مكتبة ولا طلب وحدة.
      if (signal?.aborted) return { kind: 'none', reason: 'cancelled' };

      // الإشارة تدخل مرحلة انتظار التحميل نفسها: إلغاء أثناءها ينهي الطلب
      // فوراً بلا انتظار مهلة الثماني ثوانٍ، ولا يمسّ التحميل المشترك.
      const outcome = await awaitGptLoad(loadGpt(), signal);
      if (outcome === 'cancelled') return { kind: 'none', reason: 'cancelled' };
      if (outcome === 'failed') return { kind: 'none', reason: 'error' };
      // أُلغي بعد اكتمال التحميل وقبل العرض: لا طلب وحدة، والحجز يُحرَّر.
      if (signal?.aborted) return { kind: 'none', reason: 'cancelled' };

      const config = readWebAdsConfig();
      const path = `/${config.networkCode}/${config.units[placement]}`;
      return displaySlot(path, container, placement, signal);
    },
  };
}

// ——— إعلان شريط نافذة وسم الشعبية على الويب: GAM بانر أفقي داخل الحاوية ———

/** وحدة إعلان الويب لنافذة وسم الشعبية — مستقلة عن وحدات الإعلانات العادية. */
export const WEB_POPULARITY_UNIT_ENV = 'VITE_ADS_WEB_UNIT_POPULARITY_BANNER';

/** أحجام وحدة شريط الشعبية على الويب: بانر أفقي 320×50 (لا fluid ولا قص). */
export const WEB_POPULARITY_SIZES: readonly WebSlotSize[] = [[320, 50]];

/** هل شبكة GAM ووحدة الشعبية مضبوطتان؟ غياب أي منهما = لا إعلان ولا مساحة. */
export function isWebPopularityAdConfigured(): boolean {
  const config = readWebAdsConfig();
  return Boolean(config.networkCode && envText(import.meta.env[WEB_POPULARITY_UNIT_ENV]));
}

/**
 * يعرض وحدة شريط الشعبية على الويب عبر GPT داخل الحاوية الأفقية ويعيد نتيجتها.
 * - بلا حاوية أو بلا شبكة/وحدة → none بلا طلب ولا مساحة وهمية.
 * - بلا مكتبة أو حجب أو فشل أو مهلة → none (لا صندوق أسود).
 * - الإلغاء يدمّر الوحدة فلا تبقى فوق شاشة أخرى.
 */
export async function showWebPopularityAd(
  container: HTMLElement | null,
  signal?: AbortSignal,
): Promise<AdResult> {
  if (!container) return { kind: 'none', reason: 'unsupported' };
  if (!isWebPopularityAdConfigured()) return { kind: 'none', reason: 'no_provider' };
  if (signal?.aborted) return { kind: 'none', reason: 'cancelled' };
  const outcome = await awaitGptLoad(loadGpt(), signal);
  if (outcome === 'cancelled') return { kind: 'none', reason: 'cancelled' };
  if (outcome === 'failed') return { kind: 'none', reason: 'error' };
  if (signal?.aborted) return { kind: 'none', reason: 'cancelled' };
  const api = gpt();
  if (!api) return { kind: 'none', reason: 'no_provider' };
  const config = readWebAdsConfig();
  const unit = envText(import.meta.env[WEB_POPULARITY_UNIT_ENV]);
  if (!config.networkCode || !unit) return { kind: 'none', reason: 'no_provider' };
  if (!container.id) {
    containerSeq += 1;
    container.id = `aani-web-popularity-${containerSeq}`;
  }
  return requestSlotRender({
    gpt: api,
    path: `/${config.networkCode}/${unit}`,
    elementId: container.id,
    sizes: [...WEB_POPULARITY_SIZES],
    signal,
  });
}

// ——— إعلان مكافأة الويب: GAM out-of-page REWARDED + SSV خادمي ———

/** وحدة مكافأة الويب في GAM — مستقلة عن وحدات الإعلانات العادية. */
export const WEB_REWARDED_UNIT_ENV = 'VITE_ADS_WEB_UNIT_REWARDED';

/** نتيجة إعلان مكافأة الويب: لا منح من العميل، وSSV وحده يمنح المكافأة. */
export type RewardedOutcome =
  | { status: 'granted'; payload: string }
  | { status: 'closed' }
  | { status: 'none'; reason: AdNoAdReason };

export interface RewardedSlotRequest {
  gpt: Googletag;
  path: string;
  /**
   * يُستدعى عند جهوز الإعلان (نافذة الموافقة على المكافأة): true → عرض،
   * false → إلغاء بلا عرض. لا يُمنح أي عملة هنا.
   */
  onReady: () => boolean | Promise<boolean>;
  timeoutMs?: number;
  schedule?: (callback: () => void, ms: number) => number;
  cancelSchedule?: (id: number) => void;
  signal?: AbortSignal;
  /**
   * للاختبار وحده: طول نافذة تسوية المنح بعد الإغلاق. الافتراضي
   * `REWARDED_GRANT_GRACE_MS`. لا يُقرأ من إعدادات ولا من Google، ولا يغيّر
   * سلوك الإنتاج (التنفيذ يستخدم المؤقت الحقيقي لا مؤقت مهلة العرض).
   */
  grantGraceMs?: number;
  /**
   * `custom_data` الموقّع من جلسة المكافأة الخادمية: يُمرَّر استهدافاً في
   * الطلب، وSSV في الخادم يتحقق منه ويمنح. لا يُقرأ هنا ولا يمنح شيئاً.
   */
  customData?: string;
}

function payloadText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

/**
 * إعلان مكافأة ويب واحد عبر GPT: out-of-page slot بصيغة REWARDED.
 *
 * - `rewardedSlotReady` → `makeRewardedVisible()` بعد قرار الواجهة.
 * - `rewardedSlotGranted` يُسجَّل، و`rewardedSlotClosed` يُنهي الطلب: يُعاد
 *   `granted` إذا منح جوجل المكافأة فعلاً، وإلا `closed` (بلا مكافأة).
 * - لا يُمنح أي شيء من العميل: العملات تُمنح على الخادم عبر SSV وحده.
 * - إعلان واحد في الوقت نفسه: slot واحد لكل طلب، ولا طلب ثانٍ قبل انتهائه.
 * - المهلة/الإلغاء/عدم المخزون/فشل GPT تُنظّف المستمعات والمؤقت والـslot.
 */
export function requestRewardedSlot(request: RewardedSlotRequest): Promise<RewardedOutcome> {
  const { gpt: api, path, signal } = request;
  const timeoutMs = request.timeoutMs ?? RENDER_TIMEOUT_MS;
  const schedule = request.schedule
    ?? ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms) as unknown as number);
  const cancelSchedule = request.cancelSchedule
    ?? ((id: number) => globalThis.clearTimeout(id));

  return new Promise<RewardedOutcome>((resolve) => {
    let settled = false;
    let targetSlot: GptSlot | null = null;
    let pubads: GptPubAds | null = null;
    let timer: number | null = null;
    /** مؤقت نافذة تسوية المنح بعد الإغلاق (مكافأة الويب). */
    let grantTimer: number | null = null;
    let abortListener: (() => void) | null = null;
    let grantedPayload: string | null = null;
    /** جهوزية واحدة لكل طلب: تكرار `rewardedSlotReady` لا يعرض مرتين. */
    let readyHandled = false;
    /** إغلاق واحد: التكرار لا يكرر الحسم. */
    let closedSeen = false;

    const cleanup = () => {
      if (timer !== null) {
        cancelSchedule(timer);
        timer = null;
      }
      if (grantTimer !== null) {
        // مؤقت نافذة التسوية مؤقت حقيقي مستقل عن مؤقت مهلة العرض.
        globalThis.clearTimeout(grantTimer);
        grantTimer = null;
      }
      if (signal && abortListener) {
        signal.removeEventListener('abort', abortListener);
        abortListener = null;
      }
      if (pubads) {
        // جلسة هذه المكافأة وحدها: لا يبقى custom_data استهدافاً لطلب لاحق.
        if (request.customData) pubads.clearTargeting?.('custom_data');
        pubads.removeEventListener?.('rewardedSlotReady', onReady);
        pubads.removeEventListener?.('rewardedSlotGranted', onGranted);
        pubads.removeEventListener?.('rewardedSlotClosed', onClosed);
        pubads.removeEventListener?.('slotRenderEnded', onRenderEnded);
        pubads = null;
      }
      if (targetSlot) {
        api.destroySlots?.([targetSlot]);
        targetSlot = null;
      }
    };

    const finish = (outcome: RewardedOutcome) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(outcome);
    };

    /**
     * هوية الحدث من وحدته: في `@types/google-publisher-tag` تحمل أحداث
     * `rewardedSlotReady/Granted/Closed` حقل `slot` للوحدة التي أنشأتها.
     * لذلك الحدث بلا `slot` ليس حدثاً موثوقاً لهذا الطلب (لا يُنسب إليه)،
     * وحدث وحدة أخرى يُرفض — فلا يتداخل طلبان ولا يُنسب حدث خاطئ.
     */
    const belongsToRequest = (event: GptEvent): boolean => {
      if (!targetSlot) return false;
      const slot = (event as { slot?: unknown }).slot;
      return Boolean(slot) && slot === targetSlot;
    };

    function onReady(event: GptEvent) {
      if (!belongsToRequest(event) || readyHandled) return;
      readyHandled = true;
      void Promise.resolve()
        .then(() => request.onReady())
        .then((proceed) => {
          if (settled) return;
          if (!proceed) {
            finish({ status: 'none', reason: 'cancelled' });
            return;
          }
          if (event?.makeRewardedVisible?.() === false) {
            finish({ status: 'none', reason: 'no_inventory' });
          }
        })
        .catch(() => finish({ status: 'none', reason: 'error' }));
    }
    function onGranted(event: GptEvent) {
      if (!belongsToRequest(event)) return;
      // منح جوجل للمكافأة يُسجَّل فقط؛ SSV على الخادم هو من يمنح العملات.
      // أول منح يُحفظ، ولا يُستبدل ولا يُضاعف.
      if (grantedPayload !== null) return;
      grantedPayload = payloadText(event?.payload);
      // منح وصل بعد الإغلاق: هو المرجع، فيُنهى الطلب بمكافأة بلا انتظار
      // نهاية نافذة التسوية، ويُلغى مؤقتها.
      if (closedSeen) {
        if (grantTimer !== null) {
          globalThis.clearTimeout(grantTimer);
          grantTimer = null;
        }
        finish({ status: 'granted', payload: grantedPayload });
      }
    }
    function onClosed(event: GptEvent) {
      if (!belongsToRequest(event) || closedSeen) return;
      closedSeen = true;
      // نافذة تسوية محدودة: قد يصل `rewardedSlotGranted` بعد الإغلاق. تُبقى
      // المستمعات والوحدة حتى نهايتها، ثم يُحسم الإغلاق بلا مكافأة. الحد
      // الزمني يمنع بقاء الطلب معلقاً إلى الأبد.
      //
      // مؤقت حقيقي مستقل: مؤقت مهلة العرض (`schedule`) مضبوط بمهلة التحميل
      // وحدها، واختبارات التحميل تُمرّر مؤقتاً لا ينفّذ؛ فاستخدامه هنا كان
      // يُعلّق نافذة التسوية إلى الأبد فلا تُحسم نتيجة الإغلاق إطلاقاً.
      grantTimer = globalThis.setTimeout(() => {
        grantTimer = null;
        finish(grantedPayload !== null
          ? { status: 'granted', payload: grantedPayload }
          : { status: 'closed' });
      }, request.grantGraceMs ?? REWARDED_GRANT_GRACE_MS) as unknown as number;
    }
    function onRenderEnded(event: GptEvent) {
      if (!belongsToRequest(event)) return;
      if (event.isEmpty !== false) finish({ status: 'none', reason: 'no_inventory' });
    }

    if (signal?.aborted) {
      finish({ status: 'none', reason: 'cancelled' });
      return;
    }
    if (signal) {
      abortListener = () => finish({ status: 'none', reason: 'cancelled' });
      signal.addEventListener('abort', abortListener);
    }
    timer = schedule(() => finish({ status: 'none', reason: 'no_inventory' }), timeoutMs);

    api.cmd.push(() => {
      if (settled) return;
      if (!api.defineOutOfPageSlot) {
        finish({ status: 'none', reason: 'no_provider' });
        return;
      }
      const format = api.enums?.OutOfPageFormat?.REWARDED ?? 'REWARDED';
      const created = api.defineOutOfPageSlot(path, format);
      if (!created) {
        finish({ status: 'none', reason: 'no_provider' });
        return;
      }
      targetSlot = created;
      pubads = api.pubads();
      // ربط الجلسة الموقّعة بالطلب: SSV يتحقق منها في الخادم وحده.
      if (request.customData) {
        pubads.setTargeting?.('custom_data', request.customData);
      }
      pubads.addEventListener('rewardedSlotReady', onReady);
      pubads.addEventListener('rewardedSlotGranted', onGranted);
      pubads.addEventListener('rewardedSlotClosed', onClosed);
      pubads.addEventListener('slotRenderEnded', onRenderEnded);
      created.addService(pubads);
      api.enableServices();
      api.display(created);
    });
  });
}

/** هل وحدة مكافأة الويب مضبوطة (شبكة + وحدة)؟ */
export function isWebRewardedConfigured(): boolean {
  const config = readWebAdsConfig();
  return Boolean(config.networkCode && envText(import.meta.env[WEB_REWARDED_UNIT_ENV]));
}

export interface WebRewardedShowInput {
  /** قرار الواجهة قبل العرض؛ true → عرض الإعلان. */
  onReady: () => boolean | Promise<boolean>;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** `custom_data` الموقّع من جلسة المكافأة الخادمية (ربط SSV). */
  customData?: string;
}

/**
 * قفل صفحة واحد لطلب المكافأة: لا طلبان متزامنان، فلا يتداخل `custom_data`
 * ولا يُستبدل slot طلبٍ بآخر. يُحرَّر في كل المسارات (نجاح/فشل/إغلاق/إلغاء).
 */
let webRewardedBusy = false;

/** للاختبار: هل هناك طلب مكافأة ويب جارٍ الآن؟ */
export function isWebRewardedBusy(): boolean {
  return webRewardedBusy;
}

/**
 * يعرض إعلان مكافأة ويب عبر GAM ويعيد نتيجته من أحداثه وحدها.
 *
 * - بلا شبكة أو وحدة مكافأة → `no_provider` بلا تحميل GPT ولا طلب.
 * - طلب متزامن ثانٍ → `cancelled` بلا عرض وبلا لمس slot الطلب الجاري.
 * - لا يمنح أي عملة: المنح على الخادم عبر SSV بعد مشاهدة فعلية.
 * - الإلغاء يُنهي الطلب فوراً بلا انتظار، وينظّف slot والمستمعات.
 */
export async function showWebRewarded(input: WebRewardedShowInput): Promise<RewardedOutcome> {
  if (input.signal?.aborted) return { status: 'none', reason: 'cancelled' };
  if (!isWebRewardedConfigured()) return { status: 'none', reason: 'no_provider' };
  // Single-flight: الطلب الثاني يُرفض فوراً، ولا يشارك slot ولا custom_data.
  if (webRewardedBusy) return { status: 'none', reason: 'cancelled' };
  webRewardedBusy = true;
  try {
    const outcome = await awaitGptLoad(loadGpt(), input.signal);
    if (outcome === 'cancelled') return { status: 'none', reason: 'cancelled' };
    if (outcome === 'failed') return { status: 'none', reason: 'error' };
    const api = gpt();
    if (!api) return { status: 'none', reason: 'no_provider' };
    const config = readWebAdsConfig();
    const unit = envText(import.meta.env[WEB_REWARDED_UNIT_ENV]);
    return await requestRewardedSlot({
      gpt: api,
      path: `/${config.networkCode}/${unit}`,
      onReady: input.onReady,
      timeoutMs: input.timeoutMs,
      signal: input.signal,
      customData: input.customData,
    });
  } finally {
    webRewardedBusy = false;
  }
}

/**
 * مزوّد إعلانات الويب — Google Ad Manager عبر Google Publisher Tag (GPT).
 *
 * - لا يُحمَّل أي شيء أصلي هنا، ولا تُستدعى مكتبة AdMob الأصلية في المتصفح أبداً.
 * - لا تُحمَّل مكتبة GPT ولا تُعرَّف ANY وحدة قبل وجود معرّف الشبكة ومعرّف
 *   الوحدة في بيئة البناء؛ بلا هذه القيم النتيجة `no_provider` بلا طلب.
 * - فشل التحميل أو الحجب (adblock) أو غياب المخزون → `none` بلا نجاح وهمي.
 * - إعلان المكافأة على الويب يحتاج وحدة GAM مكافأة مع تحقق خادمي مُفعّل،
 *   ولم يُربط بعد: الدالة `rewarded()` تعيد `unsupported` صراحةً.
 */

import type { AdPlacement, AdProvider, AdResult } from './types';
import { webSlotSizes, type WebSlotSize } from './formats';

const GPT_SCRIPT_SRC = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js';
const GPT_SCRIPT_ID = 'aani-gam-gpt';
const RENDER_TIMEOUT_MS = 8000;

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
type GptPubAds = {
  addEventListener(name: string, handler: (event: SlotRenderEndedEvent) => void): void;
  /** إزالة المستمع اختيارية في بعض النسخ؛ تُستخدم عند توفرها فقط. */
  removeEventListener?(name: string, handler: (event: SlotRenderEndedEvent) => void): void;
};
/** يصدَّر للاختبارات: بديل GPT اصطناعي يلعب دور المكتبة بلا شبكة. */
export type Googletag = {
  cmd: { push(fn: () => void): void };
  pubads(): GptPubAds;
  enableServices(): void;
  display(elementId: string): void;
  destroySlots?(slots: GptSlot[]): void;
  defineSlot(path: string, size: Array<number[] | string>, elementId: string): GptSlot | null;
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

export function loadGpt(
  options: Partial<Omit<GptLoadInput, 'ready' | 'existing' | 'create'>> = {},
): Promise<boolean> {
  if (gptLoad) return gptLoad;
  const pending = gptLoadOnce({
    ready: () => Boolean(gpt()),
    existing: () => document.getElementById(GPT_SCRIPT_ID) as unknown as GptScriptHandle | null,
    create: () => {
      const script = document.createElement('script');
      script.id = GPT_SCRIPT_ID;
      script.async = true;
      script.src = GPT_SCRIPT_SRC;
      document.head.appendChild(script);
      return script as unknown as GptScriptHandle;
    },
    ...options,
  }).then((loaded) => {
    // فشل أو مهلة: يُسقط الكاش فتُتاح محاولة لاحقة بدل تعليق كل المواضع.
    if (!loaded) gptLoad = null;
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
  /** إلغاء الطلب (إلغاء التركيب أو تغيّر الموضع): يُنهي الطلب وينظّف موارده. */
  signal?: AbortSignal;
}

/**
 * يعرض وحدة إعلان واحدة ويعيد نتيجتها من حدثها هي فقط.
 *
 * - يُنشأ slot واحد لهذا الطلب، ولا يُقبل `slotRenderEnded` إلا عندما
 *   `event.slot === targetSlot`، فلا تُخلط نتيجة وحدة أخرى بنتيجة هذا الطلب.
 * - عند انتهاء الطلب (نجاح/فشل/مهلة/إلغاء) يُزال المستمع ويُدمَّر الـslot
 *   ويُلغى المؤقت، فلا تتراكم المستمعات والوحدات عند إعادة الرسم أو التنقل.
 * - الإلغاء يُنهي الطلب بـ`cancelled` فوراً، وأي حدث متأخر بعده لا يُغيّر
 *   النتيجة، فلا يُثبَّت ظهور إعلان أُلغي أو أُزيل موضعه.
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
    let targetSlot: GptSlot | null = null;
    let pubads: GptPubAds | null = null;
    let timer: number | null = null;
    let abortListener: (() => void) | null = null;

    const cleanup = () => {
      if (timer !== null) {
        cancelSchedule(timer);
        timer = null;
      }
      if (signal && abortListener) {
        signal.removeEventListener('abort', abortListener);
        abortListener = null;
      }
      if (pubads) {
        pubads.removeEventListener?.('slotRenderEnded', handler);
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
      cleanup();
      resolve(result);
    };

    function handler(event: SlotRenderEndedEvent) {
      // حدث وحدة أخرى لا يعنينا: لا ينهي الطلب ولا يزيل المستمع.
      if (!targetSlot || event?.slot !== targetSlot) return;
      finish(event.isEmpty === false
        ? { kind: 'ad', provider: 'gam', adUnit: path }
        : { kind: 'none', reason: 'no_inventory' });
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
      pubads.addEventListener('slotRenderEnded', handler);
      slot.addService(pubads);
      api.enableServices();
      api.display(elementId);
    });
  });
}

/** يعرض وحدة ويب في الحاوية ويعيد نتيجتها من حدث وحدتها وحدها. */
function displaySlot(
  path: string,
  container: HTMLElement,
  placement: AdPlacement,
  signal?: AbortSignal,
): Promise<AdResult> {
  const api = gpt();
  if (!api) return Promise.resolve({ kind: 'none', reason: 'no_provider' });
  return requestSlotRender({
    gpt: api,
    path,
    elementId: containerIdFor(container, placement),
    // أحجام الموضع نفسه: القصص عمودية 9:16، والتدفق والريلز fluid.
    sizes: webSlotSizes(placement),
    signal,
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

/**
 * إعلان مكافأة على الويب: غير مُنفَّذ. يحتاج وحدة GAM مكافأة مع تحقق خادمي
 * (SSV) مفعّل، وربطها بمسار `ad-reward-session`/`ad-reward-ssv` المستقل عن
 * AdMob. لا يُعرض نجاح ولا تُمنح عملات من هنا.
 */
export function webRewardedUnsupported(): AdResult {
  return { kind: 'none', reason: 'unsupported' };
}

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

/** تحميل GPT مرة واحدة فقط؛ فشل الشبكة أو الحجب يعيد false. */
let gptLoad: Promise<boolean> | null = null;

function loadGpt(): Promise<boolean> {
  if (gptLoad) return gptLoad;
  gptLoad = new Promise<boolean>((resolve) => {
    if (gpt()) {
      resolve(true);
      return;
    }
    const existing = document.getElementById(GPT_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(gpt())), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.id = GPT_SCRIPT_ID;
    script.async = true;
    script.src = GPT_SCRIPT_SRC;
    script.addEventListener('load', () => resolve(Boolean(gpt())), { once: true });
    script.addEventListener('error', () => resolve(false), { once: true });
    document.head.appendChild(script);
  });
  return gptLoad;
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
  timeoutMs?: number;
  schedule?: (callback: () => void, ms: number) => number;
  cancelSchedule?: (id: number) => void;
}

/**
 * يعرض وحدة إعلان واحدة ويعيد نتيجتها من حدثها هي فقط.
 *
 * - يُنشأ slot واحد لهذا الطلب، ولا يُقبل `slotRenderEnded` إلا عندما
 *   `event.slot === targetSlot`، فلا تُخلط نتيجة وحدة أخرى بنتيجة هذا الطلب.
 * - عند انتهاء الطلب (نجاح/فشل/مهلة) يُزال المستمع ويُدمَّر الـslot، فلا
 *   تتراكم المستمعات والوحدات عند إعادة الرسم أو تغيير الشاشة.
 */
export function requestSlotRender(request: SlotRenderRequest): Promise<AdResult> {
  const { gpt: api, path, elementId } = request;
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

    const cleanup = () => {
      if (timer !== null) {
        cancelSchedule(timer);
        timer = null;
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

    timer = schedule(() => finish({ kind: 'none', reason: 'no_inventory' }), timeoutMs);

    api.cmd.push(() => {
      if (settled) return;
      const slot = api.defineSlot(path, [[320, 100], 'fluid'], elementId);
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
function displaySlot(path: string, container: HTMLElement, placement: AdPlacement): Promise<AdResult> {
  const api = gpt();
  if (!api) return Promise.resolve({ kind: 'none', reason: 'no_provider' });
  return requestSlotRender({
    gpt: api,
    path,
    elementId: containerIdFor(container, placement),
  });
}

export function createWebAdProvider(): AdProvider {
  return {
    name: 'gam',
    hasUnitFor: (placement) => isWebAdConfigured(placement),
    async show(placement, container): Promise<AdResult> {
      // الويب يعرض داخل عنصر في الصفحة؛ بلا حاوية لا إعلان.
      if (!container) return { kind: 'none', reason: 'unsupported' };
      if (!isWebAdConfigured(placement)) return { kind: 'none', reason: 'no_provider' };
      const loaded = await loadGpt();
      if (!loaded) return { kind: 'none', reason: 'error' };
      const config = readWebAdsConfig();
      const path = `/${config.networkCode}/${config.units[placement]}`;
      return displaySlot(path, container, placement);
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

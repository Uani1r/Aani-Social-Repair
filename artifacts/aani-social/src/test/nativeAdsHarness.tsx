/**
 * صفحة اختبار تكامل الإعلانين الحقيقيين (Playwright) — بلا شبكة ولا AdMob.
 *
 * تُركّب `NativeAdFrame` و`ReelAdSlide` الحقيقيين مع مدير Native Feed وهمي
 * يُسلّم callbacks المكوّنين الحقيقية عبر `runtime.acquireManager` (حقن للاختبار
 * في المكوّنين)، ودوال حجز/تأكيد/تحرير معدودة عبر `runtime.reserve/confirm/cancel`.
 * منطق المكوّنين و`createPlacementRun` و`createNativeFeedImpressionTracker`
 * الحقيقي يعمل كما هو؛ لا يُستبدل ولا يُحاكى.
 *
 * `window.__adsHarness.fire(placement, 'impression'|'loaded'|'failed'|'paid', arg)`
 * يستدعي handlers التي مرّرها المكوّن الحقيقي إلى المدير — حتى بعد الإلغاء/الإغلاق
 * (لاختبار الحماية من callbacks المتأخرة).
 *
 * تشخيص: كل نداء من المكوّن (تركيب، `unitId`، `consent`، حجز، حصول مدير،
 * `attach`، `reload`، `cancel`، `detach`، `release`، `onResult`) وكل تغيّر في
 * DOM الإعلان وحالة الطابور يُسجَّل في `__adsHarness.log`، و`diagnostics()`
 * يعيد الحالة الكاملة عند تعذّر الإرفاق أو انتهاء الانتظار.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import PublishOptionsSheet from '@/components/PublishOptionsSheet';
import NativeAdFrame from '@/components/ads/NativeAdFrame';
import ReelAdSlide from '@/components/ads/ReelAdSlide';
import type { NativeAdRuntime } from '@/lib/ads/nativeAdRuntime';
import {
  createDocumentOverlayState,
  type NativeFeedManager,
  type NativeFeedSlotHandlers,
} from '@/lib/ads/nativeFeed';
import { adPreloadQueue } from '@/lib/ads/preload';
import type { AdPlacement, AdResult, AdsSettings } from '@/lib/ads/types';
import '@/index.css';

type AdEvent = 'impression' | 'loaded' | 'failed' | 'paid';

type LogEntry = {
  seq: number;
  at: number;
  kind: string;
  placement: string | null;
  slotKey: string | null;
  detail: unknown;
  queue: { size: number; running: number };
};

type SlotEntry = {
  slotKey: string;
  handlers: NativeFeedSlotHandlers | undefined;
  cancelled: boolean;
};

type FiredEntry = {
  seq: number;
  slotKey: string;
  placement: AdPlacement;
  event: AdEvent;
  delivered: boolean;
};

type HarnessState = {
  slots: Record<string, SlotEntry>;
  /**
   * نسخة من handlers التي سلّمها المكوّن الحقيقي إلى المدير الوهمي: تبقى بعد
   * `detach`/`cancel` ليستدعي الاختبار callbacks متأخرة حقيقية بعد الإلغاء.
   */
  retainedHandlers: Record<string, NativeFeedSlotHandlers | undefined>;
  /** آخر مفتاح شريحة أُرفق لكل موضع: `fire` يستهدفه ولا يختار مفتاحاً عشوائياً. */
  latestSlotKey: Partial<Record<AdPlacement, string>>;
  reserveCalls: AdPlacement[];
  confirmCalls: number;
  cancelCalls: number;
  reloadCalls: number;
  reloadCallsBySlot: string[];
  detachCalls: number;
  detachCallsBySlot: string[];
  cancelCallsBySlot: string[];
  acquireCalls: number;
  releaseCalls: number;
  consentCalls: number;
  mounts: Partial<Record<AdPlacement, number>>;
  unmounts: Partial<Record<AdPlacement, number>>;
  results: Partial<Record<AdPlacement, AdResult>>;
  /** عدد مرات إبلاغ `onResult` لكل موضع (لإثبات عدم وجود إبلاغ بعد الإغلاق). */
  resultCalls: Partial<Record<AdPlacement, number>>;
  /** كل `fire` فعلي: هل وُجد handler واستُدعي فعلاً؟ */
  fired: FiredEntry[];
  log: LogEntry[];
  errors: string[];
  reserveAllowed: boolean;
  confirmResult: boolean;
  unmount: () => void;
  fire: (placement: AdPlacement, event: AdEvent, arg?: string) => boolean;
  diagnostics: () => unknown;
};

function queueStats(): { size: number; running: number } {
  try {
    return { size: adPreloadQueue.size(), running: adPreloadQueue.running() };
  } catch {
    return { size: -1, running: -1 };
  }
}

function placementOfSlot(slotKey: string): AdPlacement | null {
  if (slotKey.startsWith('aani-home_feed-')) return 'home_feed';
  if (slotKey.startsWith('aani-reels-')) return 'reels';
  return null;
}

/** حالة DOM الإعلان الفعلية: وجود الحاوية، حالتها، ومساحة الإعلان المعروضة. */
function domSnapshot(): {
  hasOuter: boolean;
  placement: string | null;
  state: string | null;
  containers: number;
  labels: string[];
} {
  const outer = document.querySelector('[data-ad-placement]');
  const labels: string[] = [];
  if (outer) {
    for (const node of Array.from(outer.querySelectorAll('p, span'))) {
      const text = (node.textContent ?? '').trim();
      if (text && !labels.includes(text)) labels.push(text);
    }
  }
  return {
    hasOuter: Boolean(outer),
    placement: outer?.getAttribute('data-ad-placement') ?? null,
    state: outer?.getAttribute('data-ad-state') ?? null,
    containers: document.querySelectorAll('[data-ad-container]').length,
    labels,
  };
}

const state: HarnessState = {
  slots: {},
  retainedHandlers: {},
  latestSlotKey: {},
  reserveCalls: [],
  confirmCalls: 0,
  cancelCalls: 0,
  reloadCalls: 0,
  reloadCallsBySlot: [],
  detachCalls: 0,
  detachCallsBySlot: [],
  cancelCallsBySlot: [],
  acquireCalls: 0,
  releaseCalls: 0,
  consentCalls: 0,
  mounts: {},
  unmounts: {},
  results: {},
  resultCalls: {},
  fired: [],
  log: [],
  errors: [],
  reserveAllowed: true,
  confirmResult: true,
  unmount() {
    moduleSetMounted?.(false);
  },
  fire(placement, event, arg) {
    // handlers الحقيقية محفوظة ولو فُصلت الشريحة أو أُلغيت: تُستدعى فعلاً بعد
    // `detach`/`cancel`. والمفتاح هو آخر شريحة أُرفقت لهذا الموضع وحده، فلا
    // يُخلط بين الموضعين ولا تُستدعى handlers دورة قديمة على دورة جديدة.
    const slotKey = state.latestSlotKey[placement] ?? '';
    const handlers = slotKey.startsWith(`aani-${placement}`)
      ? state.retainedHandlers[slotKey]
      : undefined;
    const hasHandler = Boolean(
      handlers && (
        event === 'impression'
          ? handlers.onImpression
          : event === 'failed'
            ? handlers.onFailed ?? handlers.onLoadSettled
            : event === 'loaded'
              ? handlers.onLoadSettled
              : handlers.onPaid
      ),
    );
    log(`fire.${event}`, { slotKey, hasHandler, arg: arg ?? null }, placement, slotKey || null);
    if (!handlers || !hasHandler) {
      state.fired.push({
        seq: state.fired.length + 1,
        slotKey,
        placement,
        event,
        delivered: false,
      });
      return false;
    }
    let delivered = true;
    try {
      if (event === 'impression') handlers.onImpression?.({});
      else if (event === 'loaded') handlers.onLoadSettled?.('loaded');
      else if (event === 'failed') {
        // كمسار `nativeAdFailedToLoad` الحقيقي في `nativeFeed`: `onFailed` ثم
        // نهاية التحميل `onLoadSettled('failed')` (والحسم واحد في المكوّن).
        handlers.onFailed?.();
        handlers.onLoadSettled?.('failed');
      } else handlers.onPaid?.({ valueMicros: arg ? Number(arg) : 1, currencyCode: 'USD' });
    } catch (error) {
      delivered = false;
      recordError(`fire.${event}: ${error instanceof Error ? error.message : String(error)}`);
    }
    state.fired.push({
      seq: state.fired.length + 1,
      slotKey,
      placement,
      event,
      delivered,
    });
    return delivered;
  },
  diagnostics() {
    const retained = Object.keys(state.retainedHandlers).map((slotKey) => {
      const handlers = state.retainedHandlers[slotKey] as Record<string, unknown> | undefined;
      return {
        slotKey,
        handlers: handlers
          ? Object.keys(handlers).filter((name) => typeof handlers[name] === 'function')
          : [],
      };
    });
    return {
      slots: Object.keys(state.slots),
      attached: Object.values(state.slots).map((slot) => ({
        slotKey: slot.slotKey,
        cancelled: slot.cancelled,
      })),
      retained,
      latestSlotKey: state.latestSlotKey,
      mounts: state.mounts,
      unmounts: state.unmounts,
      counts: {
        reserve: state.reserveCalls.length,
        confirm: state.confirmCalls,
        cancel: state.cancelCalls,
        reload: state.reloadCalls,
        detach: state.detachCalls,
        acquire: state.acquireCalls,
        release: state.releaseCalls,
        consent: state.consentCalls,
        results: state.resultCalls,
      },
      results: state.results,
      fired: state.fired,
      dom: domSnapshot(),
      queue: queueStats(),
      errors: state.errors,
      log: state.log.slice(-80),
    };
  },
};

(window as unknown as { __adsHarness?: HarnessState }).__adsHarness = state;

let logSeq = 0;

function log(
  kind: string,
  detail: unknown = null,
  placement: AdPlacement | string | null = null,
  slotKey: string | null = null,
): void {
  logSeq += 1;
  state.log.push({
    seq: logSeq,
    at: Date.now(),
    kind,
    placement,
    slotKey,
    detail,
    queue: queueStats(),
  });
  if (state.log.length > 240) state.log.splice(0, state.log.length - 240);
}

let modulePushErrors: (() => void) | null = null;

function recordError(message: string): void {
  state.errors.push(message);
  log('error', { message });
  modulePushErrors?.();
}

window.addEventListener('error', (event) => {
  recordError(`error: ${event.message} (${event.filename}:${event.lineno})`);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason: unknown = event.reason;
  recordError(
    `unhandledrejection: ${reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason)}`,
  );
});

// كل تغيّر في DOM الإعلان يُسجَّل: يوضح هل بدأت الدورة (`loading`) أو بقيت `idle`.
let lastDomKey = '';
window.setInterval(() => {
  const dom = domSnapshot();
  const key = JSON.stringify(dom);
  if (key === lastDomKey) return;
  lastDomKey = key;
  log('dom', dom);
}, 25);

const SETTINGS: AdsSettings = {
  globalEnabled: true,
  placements: {
    home_feed: {
      placement: 'home_feed',
      enabled: true,
      maxPerDay: 100,
      insertAfterItems: 2,
      minIntervalItems: 2,
      usedToday: 0,
    },
    reels: {
      placement: 'reels',
      enabled: true,
      maxPerDay: 100,
      insertAfterItems: 2,
      minIntervalItems: 2,
      usedToday: 0,
    },
    stories: {
      placement: 'stories',
      enabled: false,
      maxPerDay: 0,
      insertAfterItems: 2,
      minIntervalItems: 2,
      usedToday: 0,
    },
  },
};

const fakeManager = (feedId: string, placement: AdPlacement): NativeFeedManager => ({
  feedId,
  ready: async () => {
    log('manager.ready', { feedId }, placement);
    return true;
  },
  attach: async (slotKey, _element, handlers) => {
    state.slots[slotKey] = { slotKey, handlers, cancelled: false };
    // handlers تُحفظ نسخة منها فلا يمحوها `detach`، وتبقى للاستدعاء المتأخر.
    state.retainedHandlers[slotKey] = handlers;
    state.latestSlotKey[placement] = slotKey;
    log(
      'manager.attach',
      { feedId, handlers: Object.keys(handlers ?? {}) },
      placement,
      slotKey,
    );
    return true;
  },
  detach: async (slotKey) => {
    state.detachCalls += 1;
    state.detachCallsBySlot.push(slotKey);
    // الشريحة تُفصل من المدير (attached ينقص)، وhandlers المحفوظة تبقى للاختبار.
    delete state.slots[slotKey];
    log(
      'manager.detach',
      { attached: Object.keys(state.slots).length },
      placementOfSlot(slotKey),
      slotKey,
    );
  },
  cancel: (slotKey) => {
    state.cancelCallsBySlot.push(slotKey);
    const slot = state.slots[slotKey];
    // نُبقي handlers محفوظة كي يختبر الاختبار وصول callbacks متأخرة بعد الإلغاء.
    if (slot) slot.cancelled = true;
    log('manager.cancel', { hadSlot: Boolean(slot) }, placementOfSlot(slotKey), slotKey);
  },
  reload: async (slotKey) => {
    state.reloadCalls += 1;
    state.reloadCallsBySlot.push(slotKey);
    log('manager.reload', null, placementOfSlot(slotKey), slotKey);
    return true;
  },
  pause: async () => true,
  resume: () => true,
  blocked: () => false,
  markOverlay: () => undefined,
  invalidateLayout: async () => true,
  destroy: async () => undefined,
  attached: () => Object.keys(state.slots).length,
  failure: () => null,
});

const runtime: NativeAdRuntime = {
  platform: () => 'android',
  unitId: (placement) => {
    log('runtime.unitId', null, placement);
    return 'ca-test/native-unit';
  },
  consent: async () => {
    state.consentCalls += 1;
    log('runtime.consent');
    return true;
  },
  reserve: async (placement) => {
    state.reserveCalls.push(placement);
    log('runtime.reserve.start', null, placement);
    const reservation = state.reserveAllowed
      ? { allowed: true as const, impressionId: `imp-${state.reserveCalls.length}` }
      : { allowed: false as const, reason: 'no_inventory' };
    log('runtime.reserve.result', reservation, placement);
    return reservation;
  },
  confirm: async () => {
    state.confirmCalls += 1;
    log('runtime.confirm');
    const result = state.confirmResult;
    log('runtime.confirm.result', { result });
    return result;
  },
  cancel: async () => {
    state.cancelCalls += 1;
    log('runtime.cancel');
    return true;
  },
  acquireManager: async ({ placement, unitId }) => {
    state.acquireCalls += 1;
    log('runtime.acquireManager', { unitId }, placement);
    return {
      manager: fakeManager(`fake-${placement}`, placement),
      release: () => {
        state.releaseCalls += 1;
        log('runtime.release', null, placement);
      },
    };
  },
};

let moduleSetMounted: ((mounted: boolean) => void) | null = null;

/** يسجّل تركيب المكوّن الحقيقي قبل تشغيل آثاره (أول render)، وإزالته بعدها. */
function MountProbe({ placement, children }: { placement: AdPlacement; children: ReactNode }) {
  useState(() => {
    state.mounts[placement] = (state.mounts[placement] ?? 0) + 1;
    log('render', { mounts: state.mounts[placement] }, placement);
    return true;
  });
  useEffect(() => () => {
    state.unmounts[placement] = (state.unmounts[placement] ?? 0) + 1;
    log('unmount', { unmounts: state.unmounts[placement] }, placement);
  }, [placement]);
  return <>{children}</>;
}

function Harness() {
  const [mounted, setMounted] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  moduleSetMounted = setMounted;
  modulePushErrors = () => setErrors([...state.errors]);
  const params = new URLSearchParams(window.location.search);
  const requested = params.get('placement');
  const only = requested === 'reels' ? 'reels' : 'home_feed';
  const overlayMode = params.get('overlay');
  const layout = params.get('layout');
  // فاصل اختياري قبل شريحة الإعلان (اختبار التجهيز الفوري قبل القرب من العرض).
  const gap = Math.max(0, Math.trunc(Number(params.get('gap')) || 0));

  if (overlayMode === 'publish-open' || overlayMode === 'publish-closed') {
    return (
      <div dir="rtl" style={{ background: '#000', minHeight: '100vh', color: '#fff', width: '100%' }}>
        <div data-testid="ads-harness-ready">native ads overlay harness</div>
        <PublishOptionsSheet
          open={overlayMode === 'publish-open'}
          onClose={() => undefined}
          onCreateTextPost={() => undefined}
          onImagePickerStart={() => undefined}
          onImagePickerCancel={() => undefined}
          onImagesSelected={() => undefined}
          onVideoSelected={() => undefined}
          onOpenMore={() => undefined}
        />
      </div>
    );
  }

  const reelsSlot = mounted && only === 'reels' ? (
    <div data-testid="reel-ad-slot" className="reels-container">
      <MountProbe placement="reels">
        <ReelAdSlide
          settings={SETTINGS}
          slotKey="reel-1"
          active
          near
          runtime={runtime}
          onResult={(result) => {
            state.results.reels = result;
            state.resultCalls.reels = (state.resultCalls.reels ?? 0) + 1;
            log('onResult', result, 'reels');
          }}
        />
      </MountProbe>
    </div>
  ) : null;
  const reelsWithShell = layout === 'shell' && reelsSlot ? (
    <div className="app-frame is-reels">
      <div
        className="content-shell"
        style={{ paddingBottom: 'calc(6rem + env(safe-area-inset-bottom))' }}
      >
        <main className="main-content">{reelsSlot}</main>
      </div>
    </div>
  ) : reelsSlot;

  return (
    <div dir="rtl" style={{ background: '#000', minHeight: '100vh', color: '#fff', width: '100%' }}>
      <div data-testid="ads-harness-ready">native ads integration harness</div>
      {errors.length > 0 ? (
        <pre data-testid="harness-error" style={{ color: '#f87171', whiteSpace: 'pre-wrap' }}>
          {errors.join('\n')}
        </pre>
      ) : null}
      {mounted && only === 'home_feed' ? (
        <>
          {gap > 0 ? (
            <div data-testid="feed-ad-gap" style={{ height: gap }} aria-hidden="true" />
          ) : null}
          <div data-testid="feed-ad-slot">
            <MountProbe placement="home_feed">
              <NativeAdFrame
                placement="home_feed"
                settings={SETTINGS}
                runtime={runtime}
                onResult={(result) => {
                  state.results.home_feed = result;
                  state.resultCalls.home_feed = (state.resultCalls.home_feed ?? 0) + 1;
                  log('onResult', result, 'home_feed');
                }}
              />
            </MountProbe>
          </div>
        </>
      ) : null}
      {reelsWithShell}
      <div data-testid="harness-state">
        {JSON.stringify({
          reserve: state.reserveCalls.length,
          confirm: state.confirmCalls,
          cancel: state.cancelCalls,
          results: state.results,
          resultCalls: state.resultCalls,
        })}
      </div>
    </div>
  );
}

/** مسبار حقيقي لكشف التغطية على DOM الصفحة (تُستدعى من اختبار Playwright). */
(window as unknown as {
  __adsOverlayProbe?: () => {
    open: boolean;
    dialog: { ariaModal: string | null; ariaHidden: string | null } | null;
  };
}).__adsOverlayProbe = () => {
  const dialog = document.querySelector('[role="dialog"]');
  return {
    open: createDocumentOverlayState().open(),
    dialog: dialog
      ? {
        ariaModal: dialog.getAttribute('aria-modal'),
        ariaHidden: dialog.getAttribute('aria-hidden'),
      }
      : null,
  };
};

createRoot(document.getElementById('root')!).render(<Harness />);

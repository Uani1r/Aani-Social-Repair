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
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import NativeAdFrame from '@/components/ads/NativeAdFrame';
import ReelAdSlide from '@/components/ads/ReelAdSlide';
import type { NativeAdRuntime } from '@/lib/ads/nativeAdRuntime';
import type { NativeFeedManager, NativeFeedSlotHandlers } from '@/lib/ads/nativeFeed';
import type { AdPlacement, AdResult, AdsSettings } from '@/lib/ads/types';
import '@/index.css';

type SlotEntry = {
  slotKey: string;
  handlers: NativeFeedSlotHandlers | undefined;
  cancelled: boolean;
};

type HarnessState = {
  slots: Record<string, SlotEntry>;
  reserveCalls: AdPlacement[];
  confirmCalls: number;
  cancelCalls: number;
  reloadCalls: number;
  detachCalls: number;
  cancelCallsBySlot: string[];
  results: Partial<Record<AdPlacement, AdResult>>;
  reserveAllowed: boolean;
  confirmResult: boolean;
  unmount: () => void;
  fire: (
    placement: AdPlacement,
    event: 'impression' | 'loaded' | 'failed' | 'paid',
    arg?: string,
  ) => boolean;
};

const state: HarnessState = {
  slots: {},
  reserveCalls: [],
  confirmCalls: 0,
  cancelCalls: 0,
  reloadCalls: 0,
  detachCalls: 0,
  cancelCallsBySlot: [],
  results: {},
  reserveAllowed: true,
  confirmResult: true,
  unmount() {
    moduleSetMounted?.(false);
  },
  fire(placement, event, arg) {
    const slot = Object.values(state.slots).find((entry) => entry.slotKey.startsWith(`aani-${placement}`)
      || entry.slotKey.includes(`${placement}`));
    const handlers = slot?.handlers;
    if (!handlers) return false;
    if (event === 'impression') handlers.onImpression?.({});
    else if (event === 'loaded') handlers.onLoadSettled?.('loaded');
    else if (event === 'failed') handlers.onLoadSettled?.('failed');
    else handlers.onPaid?.({ valueMicros: arg ? Number(arg) : 1, currencyCode: 'USD' });
    return true;
  },
};

(window as unknown as { __adsHarness?: HarnessState }).__adsHarness = state;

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

const fakeManager = (feedId: string): NativeFeedManager => ({
  feedId,
  ready: async () => true,
  attach: async (slotKey, _element, handlers) => {
    state.slots[slotKey] = { slotKey, handlers, cancelled: false };
    return true;
  },
  detach: async (slotKey) => {
    state.detachCalls += 1;
    delete state.slots[slotKey];
  },
  cancel: (slotKey) => {
    state.cancelCallsBySlot.push(slotKey);
    const slot = state.slots[slotKey];
    // نُبقي handlers محفوظة كي يختبر الاختبار وصول callbacks متأخرة بعد الإلغاء.
    if (slot) slot.cancelled = true;
  },
  reload: async () => {
    state.reloadCalls += 1;
    return true;
  },
  pause: async () => true,
  resume: () => true,
  blocked: () => false,
  markOverlay: () => undefined,
  invalidateLayout: async () => true,
  destroy: async () => undefined,
  attached: () => Object.keys(state.slots).length,
});

const runtime: NativeAdRuntime = {
  platform: () => 'android',
  unitId: (_placement, _platform) => 'ca-test/native-unit',
  consent: async () => true,
  reserve: async (placement) => {
    state.reserveCalls.push(placement);
    return state.reserveAllowed
      ? { allowed: true, impressionId: `imp-${state.reserveCalls.length}` }
      : { allowed: false, reason: 'no_inventory' };
  },
  confirm: async () => {
    state.confirmCalls += 1;
    return state.confirmResult;
  },
  cancel: async () => {
    state.cancelCalls += 1;
    return true;
  },
  acquireManager: async ({ placement }) => ({
    manager: fakeManager(`fake-${placement}`),
    release: () => undefined,
  }),
};

let moduleSetMounted: ((mounted: boolean) => void) | null = null;

function Harness() {
  const [mounted, setMounted] = useState(true);
  moduleSetMounted = setMounted;
  const requested = new URLSearchParams(window.location.search).get('placement');
  const only = requested === 'reels' ? 'reels' : 'home_feed';
  return (
    <div dir="rtl" style={{ background: '#000', minHeight: '100vh', color: '#fff' }}>
      <div data-testid="ads-harness-ready">native ads integration harness</div>
      {mounted && only === 'home_feed' ? (
        <div data-testid="feed-ad-slot">
          <NativeAdFrame
            placement="home_feed"
            settings={SETTINGS}
            runtime={runtime}
            onResult={(result) => {
              state.results.home_feed = result;
            }}
          />
        </div>
      ) : null}
      {mounted && only === 'reels' ? (
        <div data-testid="reel-ad-slot" className="reels-container">
          <ReelAdSlide
            settings={SETTINGS}
            slotKey="reel-1"
            active
            near
            runtime={runtime}
            onResult={(result) => {
              state.results.reels = result;
            }}
          />
        </div>
      ) : null}
      <div data-testid="harness-state">
        {JSON.stringify({
          reserve: state.reserveCalls.length,
          confirm: state.confirmCalls,
          cancel: state.cancelCalls,
          results: state.results,
        })}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);

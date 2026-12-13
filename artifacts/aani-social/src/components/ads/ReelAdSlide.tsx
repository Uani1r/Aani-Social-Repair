import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { resumeBackgroundMedia, suspendBackgroundMedia } from '@/lib/activeVideo';
import { ensureAdConsent } from '@/lib/adRewards';
import { activePlacementSettings, cancelAdImpression, confirmAdImpression, reserveAdImpression } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported, nativePlatformOf } from '@/lib/ads/formats';
import { createAdDeadline } from '@/lib/ads/loadGate';
import {
  acquireNativeFeedManager,
  createNativeFeedImpressionTracker,
  type NativeFeedApi,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { adPreloadQueue } from '@/lib/ads/preload';
import { readNativeUnit } from '@/lib/ads/providerNative';
import {
  REELS_AD_FEED_ID,
  REELS_AD_SUSPENSION,
  clipToViewport,
  reelsAdSlotKey,
  usesScrollSnapshot,
} from '@/lib/ads/reelsNativeAd';
import type { AdResult, AdsSettings } from '@/lib/ads/types';
import { adNoAdReason } from '@/lib/ads/types';

type ReelAdSlideProps = {
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /** مفتاح الموضع المنطقي (لا فهرس القائمة): مفتاح الشريحة ثابت له. */
  slotKey: string;
  /** هل الشريحة هي الظاهرة الآن؟ (إيقاف فيديو الريل السابق واستئنافه). */
  active: boolean;
  /** هل الشريحة قريبة (الظاهرة أو التالية) فيُبدأ تجهيزها؟ */
  near: boolean;
  /** نتيجة الموضع للأب مرة واحدة: تُسقط الشريحة وحدها إن لم يظهر إعلان. */
  onResult: (result: AdResult) => void;
};

let reelPreloadSequence = 0;

/**
 * إعلان Reels أصلي داخل تسلسل الريلز — شريحة كاملة الارتفاع (9:16) بين
 * مقاطع المستخدمين، لا Interstitial ملء الشاشة فوقهم.
 *
 * - المستخدم ينتقل إليه بالتمرير العمودي كأي ريل: `.reel-slide` نفسه (100vw ×
 *   100dvh مع `scroll-snap-align: start`)، وعنصر الإعلان يملأ الشريحة.
 * - الظهور والإخفاء كـ`ReelSlide`: ظهور الشريحة يُعلّق فيديو الريل السابق
 *   (`suspendBackgroundMedia`) ومغادرتها تستأنفه (`resumeBackgroundMedia`)،
 *   فلا يبقى فيديو يعمل تحت الإعلان ولا يتوقف فيديو الريل الحالي.
 * - الأصول من SDK جوجل وحده (`NativeAdFeed` + قالب Medium: فيديو/صورة/عنوان/
 *   دعوة إلى إجراء). لا حساب ولا إعجابات ولا تعليقات مُختلقة، وعلامة «إعلان»
 *   ظاهرة دائماً.
 * - مدير واحد لتدفق الريلز (مفتاح `aani-reels`)، ومفتاح شريحة ثابت للموضع،
 *   وطلب واحد فقط بعد بدء الطلب: الرجوع إلى الشريحة لا يكرر الإعلان.
 * - `androidScrollSnapshot` على Android: السحب الذي يبدأ فوق الإعلان يُسلَّم إلى
 *   WebView، فلا يتوقف التمرير ولا يقفز ولا يتغير ترتيب الشرائح. و`visibleArea`
 *   يقصّ الإعلان على نافذة العرض الفعلية.
 * - `invalidateLayout` بعد تبديل الشريحة الظاهرة، فلا يبقى الإعلان مرسوماً على
 *   موضع قديم.
 * - الحجز والتثبيت والتحرير والسقف اليومي كما هي في `NativeAdFrame`: لا
 *   يُثبَّت ظهور قبل `nativeAdImpression`، ولا يُعرض نجاح محلي.
 * - لا شريحة إعلان قبل `nativeAdLoaded`: أثناء التحميل تبقى الحاوية مركّبة بلا
 *   ارتفاع وبلا علامة، فلا شريحة سوداء فارغة بين الريلز، ثم تظهر الشريحة
 *   بارتفاعها الكامل وتُعاد القياس.
 */
export default function ReelAdSlide({
  settings,
  slotKey,
  active,
  near,
  onResult,
}: ReelAdSlideProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');
  // نتيجة واحدة لكل شريحة، وإسقاط واحد بعد عرض بلا ظهور: لا إبلاغ مكرر.
  const reportedRef = useRef(false);
  const droppedRef = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const report = (result: AdResult) => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    onResultRef.current(result);
  };
  const drop = () => {
    if (droppedRef.current) return;
    droppedRef.current = true;
    onResultRef.current({ kind: 'none', reason: 'no_inventory' });
  };

  const nativePlatform = Capacitor.isNativePlatform()
    ? nativePlatformOf(Capacitor.getPlatform())
    : null;
  const unitId = nativePlatform ? readNativeUnit('reels', nativePlatform) : '';
  const canShow = nativePlatform !== null
    && nativeFormatFor('reels') === 'native'
    && nativePlacementSupported('reels', nativePlatform)
    && Boolean(activePlacementSettings(settings, 'reels'))
    && Boolean(unitId);
  const adSlotKey = reelsAdSlotKey(slotKey);
  const preloadKeyRef = useRef('');
  if (!preloadKeyRef.current) {
    reelPreloadSequence += 1;
    preloadKeyRef.current = `native:${REELS_AD_FEED_ID}:${adSlotKey}:${reelPreloadSequence}`;
  }
  const preloadKey = preloadKeyRef.current;

  const managerRef = useRef<NativeFeedManager | null>(null);
  const startedRef = useRef(false);

  // ظهور الشريحة يعلّق فيديو الريل السابق، والمغادرة تستأنفه. الإعلان نفسه
  // (فيديوه/صورته) يعرضه SDK جوجل، ولا يوقف الشريحة الظاهرة.
  useEffect(() => {
    if (!active) return undefined;
    suspendBackgroundMedia(REELS_AD_SUSPENSION);
    return () => {
      resumeBackgroundMedia(REELS_AD_SUSPENSION);
    };
  }, [active]);

  // تبديل الشريحة الظاهرة: إعادة قياس بلا إعلان جديد ولا حجز جديد.
  useEffect(() => {
    if (!active) return;
    void managerRef.current?.invalidateLayout();
  }, [active]);

  useEffect(() => {
    if (!canShow || !adSlotKey) {
      report({ kind: 'none', reason: 'unsupported' });
      setState('none');
      return undefined;
    }
    // لا إعلان لشريحة بعيدة، ولا طلب ثانٍ بعد بدء الطلب (الرجوع لا يكرره).
    if (!near || startedRef.current) return undefined;
    startedRef.current = true;

    const element = elementRef.current;
    if (!element) {
      report({ kind: 'none', reason: 'error' });
      setState('none');
      return undefined;
    }

    let mounted = true;
    let attached = false;
    let queueStarted = false;
    let queueFinished = false;
    let loadOutcome: NativeFeedLoadOutcome | null = null;
    let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
    const loadPromise = new Promise<NativeFeedLoadOutcome>((resolve) => {
      resolveLoad = resolve;
    });
    const tracker = createNativeFeedImpressionTracker({
      reserve: () => reserveAdImpression('reels', 'admob'),
      confirm: confirmAdImpression,
      cancel: cancelAdImpression,
    });

    const settleLoad = (outcome: NativeFeedLoadOutcome) => {
      if (loadOutcome) return;
      loadOutcome = outcome;
      resolveLoad(outcome);
    };
    let failureHandled = false;
    const handleLoadFailure = () => {
      if (failureHandled) return;
      failureHandled = true;
      settleLoad('failed');
      void tracker.cancel();
      if (mounted) {
        drop();
        setState('none');
      }
    };
    /**
     * حدّ الطلب الشامل كما في `NativeAdFrame`: يغطي ما لا تغطيه مهلة تحميل SDK
     * (الموافقة، استيراد الإضافة، حصول المدير، مقعد الطابور)، فلا تبقى شريحة
     * الإعلان معلّقة إلى الأبد. انتهاؤه إلغاء: الشريحة تُخفى، والحجز غير
     * المؤكَّد يُحرَّر، واستجابة تحميل متأخرة لا تعرض شيئاً.
     */
    const deadline = createAdDeadline({
      onExpire: () => {
        handleLoadFailure();
        mounted = false;
      },
    });
    deadline.start();
    const cleanup = (
      manager: NativeFeedManager | null,
      release: (() => void) | null,
      releaseLease: boolean,
    ) => {
      if (attached && manager) void manager.detach(adSlotKey);
      attached = false;
      if (releaseLease) {
        release?.();
        managerRef.current = null;
      }
      void tracker.cancel();
    };
    let releaseManager: (() => void) | null = null;

    void (async () => {
      let consented = false;
      try {
        consented = await ensureAdConsent();
      } catch {
        consented = false;
      }
      if (!mounted) return;
      if (!consented) {
        report({ kind: 'none', reason: 'consent' });
        setState('none');
        return;
      }

      let api: NativeFeedApi | null = null;
      try {
        const mod = await import('@capacitor-community/admob') as unknown as {
          NativeAdFeed?: { create(options: unknown): Promise<NativeFeedSessionHandle> };
          NativeAdTemplate?: { Medium?: unknown };
        };
        if (mod.NativeAdFeed?.create) {
          api = {
            create: (options) => mod.NativeAdFeed!.create(options),
            mediumTemplate: mod.NativeAdTemplate?.Medium,
          };
        }
      } catch {
        api = null;
      }
      if (!mounted) {
        void tracker.cancel();
        return;
      }

      const acquired = await acquireNativeFeedManager({
        api,
        unitId,
        feedId: REELS_AD_FEED_ID,
        createOptions: {
          androidScrollSnapshot: usesScrollSnapshot(nativePlatform),
          // منطقة العرض: مستطيل الشريحة مقصوصاً على نافذة العرض الفعلية.
          visibleArea: () => {
            const node = elementRef.current;
            const rect = node?.getBoundingClientRect();
            if (!rect) {
              return { x: 0, y: 0, width: 0, height: 0 };
            }
            return clipToViewport(rect, {
              width: window.innerWidth,
              height: window.innerHeight,
            });
          },
        },
      });
      if (!mounted) {
        if (acquired.ok) acquired.release();
        void tracker.cancel();
        return;
      }
      if (!acquired.ok) {
        report({ kind: 'none', reason: acquired.reason });
        void tracker.cancel();
        setState('none');
        return;
      }
      managerRef.current = acquired.manager;
      releaseManager = acquired.release;

      const queuedLoad = adPreloadQueue.prepare(preloadKey, async () => {
        queueStarted = true;
        try {
          // الحجز داخل الطابور: صلاحيته تبدأ عند بدء التحميل لا عند انتظار
          // المقعد، فلا يصل إعلان بحجز انتهى أثناء الانتظار.
          const reservation = await tracker.start();
          if (!reservation.allowed) {
            report({ kind: 'none', reason: adNoAdReason(reservation.reason) });
            if (mounted) setState('none');
            return false;
          }
          if (!mounted) {
            void tracker.cancel();
            return false;
          }
          const attachedOk = await acquired.manager.attach(adSlotKey, element, {
            onImpression: () => {
              void tracker.impression();
            },
            onFailed: handleLoadFailure,
            // مهلة أو فشل بعد الإرفاق: تُخفى الشريحة ويُحرَّر الحجز.
            onLoadSettled: (outcome) => {
              settleLoad(outcome);
              if (outcome === 'failed') handleLoadFailure();
            },
            // حدث إيراد SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
            onPaid: () => undefined,
          });
          if (!attachedOk) {
            settleLoad('failed');
            void tracker.cancel();
            if (mounted) {
              report({ kind: 'none', reason: 'error' });
              setState('none');
            }
            return false;
          }
          attached = true;
          // أُلغيت الشريحة أثناء الإرفاق (إزالة أو انتهاء الحدّ): يُحسم الطلب
          // بفشل ويُفصل العنصر، فلا تحميل لإعلان لن يُعرض ولا حجز معلّق.
          if (!mounted) {
            settleLoad('failed');
            void tracker.cancel();
            try {
              await acquired.manager.detach(adSlotKey);
            } catch {
              // فصل فاشل لا يمنع تحرير المدير في مسار الإلغاء.
            }
            attached = false;
            return false;
          }
          void acquired.manager.reload(adSlotKey).then((started) => {
            if (!started) handleLoadFailure();
          });
          // لا شريحة إعلان ولا إعلان نجاح قبل `nativeAdLoaded`: الإرفاق وحده
          // لا يعني إعلاناً جاهزاً.
          const outcome = await loadPromise;
          // نهاية تحميل فعلية (Loaded أو FailedToLoad): لا حدّ شامل بعدها.
          deadline.clear();
          if (outcome === 'loaded' && mounted) {
            report({ kind: 'ad', provider: 'admob', adUnit: unitId });
            setState('ad');
          }
          return outcome === 'loaded';
        } catch {
          handleLoadFailure();
          return false;
        } finally {
          queueFinished = true;
          if (!mounted || loadOutcome !== 'loaded') {
            cleanup(acquired.manager, releaseManager, true);
            releaseManager = null;
          }
        }
      });
      void queuedLoad;
    })();

    return () => {
      mounted = false;
      deadline.clear();
      adPreloadQueue.drop(preloadKey);
      const canRelease = !queueStarted || queueFinished;
      cleanup(managerRef.current, releaseManager, canRelease);
      if (canRelease) releaseManager = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canShow, near, adSlotKey, unitId]);

  // ظهور الشريحة يغيّر التخطيط: قياس مرة واحدة بعد الظهور، فالإعلان رُسم وهو
  // بلا ارتفاع أثناء التحميل ولا يبقى على موضع صفري.
  useEffect(() => {
    if (state !== 'ad') return;
    void managerRef.current?.invalidateLayout();
  }, [state]);

  if (!canShow || state === 'none') return null;

  // الشريحة تظهر بعد `nativeAdLoaded` وحده: أثناء التحميل تبقى الحاوية مركّبة
  // (ليرسم فوقها SDK جوجل) لكن بلا ارتفاع وبلا علامة «إعلان»، فلا شريحة سوداء
  // فارغة بين الريلز قبل أن يوجد إعلان فعلاً.
  const showing = state === 'ad';

  return (
    <div
      className={showing ? 'reel-slide bg-black' : 'reel-slide overflow-hidden'}
      style={showing ? undefined : { height: 0 }}
      data-ad-placement="reels"
      data-ad-state={showing ? 'shown' : 'loading'}
      role="group"
      aria-label="إعلان"
    >
      <div className="flex h-full w-full flex-col">
        {showing ? (
          <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-[calc(env(safe-area-inset-top)+14px)]">
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white">
              إعلان
            </span>
            <span className="text-[11px] font-semibold text-white/60">ممول</span>
          </div>
        ) : null}
        <div
          ref={elementRef}
          className="min-h-[320px] w-full flex-1 overflow-hidden"
          data-ad-container="reels"
        />
      </div>
    </div>
  );
}

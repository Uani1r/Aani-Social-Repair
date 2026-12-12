import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { resumeBackgroundMedia, suspendBackgroundMedia } from '@/lib/activeVideo';
import { ensureAdConsent } from '@/lib/adRewards';
import { activePlacementSettings, cancelAdImpression, confirmAdImpression, reserveAdImpression } from '@/lib/ads';
import { nativeFormatFor, nativePlacementSupported, nativePlatformOf } from '@/lib/ads/formats';
import {
  acquireNativeFeedManager,
  createNativeFeedImpressionTracker,
  type NativeFeedApi,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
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

  const managerRef = useRef<NativeFeedManager | null>(null);
  const startedRef = useRef(false);
  // تنظيف واحد عند مغادرة الشاشة: لا مدير يبقى ولا حجز معلّق ولا فيديو موقوف.
  const cleanupRef = useRef<(() => void) | null>(null);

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

  // تنظيف واحد عند مغادرة الشاشة أو عند تحوّل الموضع: لا مدير يبقى ولا حجز
  // معلّق. إعادة الرسم والتمرير لا تُنظّف شيئاً (فلا طلب ثانٍ).
  useEffect(() => () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
  }, []);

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
    const tracker = createNativeFeedImpressionTracker({
      reserve: () => reserveAdImpression('reels', 'admob'),
      confirm: confirmAdImpression,
      cancel: cancelAdImpression,
    });

    const cleanup = (manager: NativeFeedManager | null, release: (() => void) | null) => {
      if (attached && manager) void manager.detach(adSlotKey);
      attached = false;
      release?.();
      managerRef.current = null;
      void tracker.cancel();
    };
    let releaseManager: (() => void) | null = null;
    cleanupRef.current = () => {
      mounted = false;
      cleanup(managerRef.current, releaseManager);
      releaseManager = null;
    };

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

      const reservation = await tracker.start();
      if (!reservation.allowed) {
        report({ kind: 'none', reason: adNoAdReason(reservation.reason) });
        if (mounted) setState('none');
        return;
      }
      if (!mounted) {
        void tracker.cancel();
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

      const attachedOk = await acquired.manager.attach(adSlotKey, element, {
        onImpression: () => {
          void tracker.impression();
        },
        onFailed: () => {
          void tracker.cancel();
          if (mounted) {
            drop();
            setState('none');
          }
        },
        // حدث إيراد SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
        onPaid: () => undefined,
      });
      if (!mounted) {
        cleanup(acquired.manager, acquired.release);
        releaseManager = null;
        return;
      }
      if (!attachedOk) {
        report({ kind: 'none', reason: 'error' });
        cleanup(acquired.manager, acquired.release);
        releaseManager = null;
        setState('none');
        return;
      }
      attached = true;
      report({ kind: 'ad', provider: 'admob', adUnit: unitId });
      setState('ad');
    })();

    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canShow, near, adSlotKey, unitId]);

  if (!canShow || state === 'none') return null;

  return (
    <div
      className="reel-slide bg-black"
      data-ad-placement="reels"
      role="group"
      aria-label="إعلان"
    >
      <div className="flex h-full w-full flex-col">
        <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-[calc(env(safe-area-inset-top)+14px)]">
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold text-white">
            إعلان
          </span>
          <span className="text-[11px] font-semibold text-white/60">ممول</span>
        </div>
        <div
          ref={elementRef}
          className="min-h-[320px] w-full flex-1 overflow-hidden"
          data-ad-container="reels"
        />
      </div>
    </div>
  );
}

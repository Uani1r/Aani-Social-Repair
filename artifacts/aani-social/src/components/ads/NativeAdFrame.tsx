import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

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
import { AD_PRELOAD_MARGIN_PX, adPreloadQueue, adWithinPreloadRange } from '@/lib/ads/preload';
import { readNativeUnit } from '@/lib/ads/providerNative';
import type { AdPlacement, AdResult, AdsSettings } from '@/lib/ads/types';
import { adNoAdReason } from '@/lib/ads/types';

type NativeAdFrameProps = {
  placement: AdPlacement;
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /**
   * نتيجة البطاقة للمكوّن الأب، مرة واحدة لكل بطاقة: `ad` عند ظهورها، و`none`
   * عند تعذّرها. بلا هذا الإبلاغ تبقى شريحة الإعلان في التسلسل فارغة سوداء.
   */
  onResult?: (result: AdResult) => void;
};

/** عدّاد مفاتيح الشرائح: مفتاح فريد ثابت لكل بطاقة (لا فهرس القائمة). */
let slotSequence = 0;

/**
 * إعلان Native داخل تدفق Feed على Android/iOS (NativeAdFeed).
 *
 * - التكامل عبر SDK جوجل داخل الإضافة (NativeAdView)، والعنصر أدناه هو
 *   الحاوية التي يرسم فوقها الإعلان بمقاس Medium (320px، يدعم الفيديو).
 * - بلا وحدة إعلان أو بموضع غير مدعوم → لا بطاقة (none) بلا إعلان وهمي.
 * - الموافقة والتهيئة قبل أي إنشاء: بلا `canRequestAds` صريحة لا إعلان ولا
 *   تجاوز لإعدادات الخصوصية.
 * - السقف اليومي خادمي: حجز قبل الإنشاء، وتأكيد واحد على حدث الظهور
 *   الموثّق (`nativeAdImpression`)، وتحرير عند الفشل أو الإزالة بلا ظهور.
 *   لا يُؤكَّد الظهور عند إنشاء الجلسة ولا عند إرفاق العنصر، و`nativeAdPaid`
 *   حدث إيراد لا يُعدّ ظهوراً، و`nativeAdFailedToLoad` يُخفي البطاقة.
 * - مدير واحد مشترك لكل شاشة Feed: البطاقة تُرفق عنصرها بمفتاحها الثابت
 *   وتفصل عند إزالتها، ولا يُنشأ مدير لكل بطاقة.
 * - مديرو الإضافة يمضون فوق نوافذ التطبيق: `pause` عند فتح نافذة/قائمة
 *   تغطي الإعلان و`resume` عند إغلاقها (في `nativeFeed`).
 * - البطاقة تلبس `post-card` نفسها التي تلبسها بطاقة المنشور (الحشو والزاوية
 *   والحدود والخلفية والهامش)، ورأس «إعلان/ممول» في موضع رأس بطاقة المنشور،
 *   ومساحة الأصول حيث وسائط المنشور. فلا إطار إعلاني منفصل ولا مساحة سوداء
 *   غير متناسقة، ولا اسم حساب ولا إعجابات ولا تعليقات مُختلقة.
 * - علامة «إعلان» و«ممول» ظاهرة دائماً ولا تُخفى الطبيعة الإعلانية.
 * - البطاقة لا تُرسم قبل `nativeAdLoaded`: أثناء التحميل تبقى الحاوية مركّبة
 *   بلا مساحة (مقصوصة) ليرسم فوقها SDK جوجل، ثم تُفتح المساحة بعد الحدث
 *   وتُعاد القياس. فلا شريحة فارغة ولا مساحة سوداء قبل وجود إعلان.
 */
export default function NativeAdFrame({ placement, settings, onResult }: NativeAdFrameProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<NativeFeedManager | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');
  const [near, setNear] = useState(false);
  // نتيجة واحدة لكل بطاقة، وإسقاط واحد بعد عرض بلا ظهور: لا إبلاغ مكرر.
  const reportedRef = useRef(false);
  const droppedRef = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const report = (result: AdResult) => {
    if (reportedRef.current) return;
    reportedRef.current = true;
    onResultRef.current?.(result);
  };
  // إسقاط البطاقة بعد عرض فشل (حدث فشل التحميل الأصلي): مرة واحدة.
  const drop = () => {
    if (droppedRef.current) return;
    droppedRef.current = true;
    onResultRef.current?.({ kind: 'none', reason: 'no_inventory' });
  };
  // مفتاح الشريحة ومفتاح المدير: ثابتان لهذه البطاقة عبر إعادة الرسم.
  const slotKeyRef = useRef<string | null>(null);
  if (!slotKeyRef.current) {
    slotSequence += 1;
    slotKeyRef.current = `aani-${placement}-slot-${slotSequence}`;
  }

  // منصة التشغيل الفعلية: NativeAdFeed على Android وiOS، ودعم الموضع يُحكم
  // بمنصته هو لا بقيمة «native» واحدة.
  const nativePlatform = Capacitor.isNativePlatform()
    ? nativePlatformOf(Capacitor.getPlatform())
    : null;
  // وحدة منصة هذه البطاقة وحدها: لا معرّف Android على iOS ولا العكس.
  const unitId = nativePlatform ? readNativeUnit(placement, nativePlatform) : '';
  const canShow = nativePlatform !== null
    && nativeFormatFor(placement) === 'native'
    && nativePlacementSupported(placement, nativePlatform)
    && Boolean(activePlacementSettings(settings, placement))
    && Boolean(unitId);

  // لا يُحجز مقعد طابور لإعلان بعيد؛ القرب 600px يُستخدم مرة واحدة لكل بطاقة.
  useEffect(() => {
    if (!canShow) return undefined;
    const element = elementRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      }, { rootMargin: `${AD_PRELOAD_MARGIN_PX}px 0px` });
      observer.observe(element);
      return () => observer.disconnect();
    }

    const checkRange = () => {
      const rect = element.getBoundingClientRect();
      if (!adWithinPreloadRange(rect, { height: window.innerHeight })) return;
      setNear(true);
      window.removeEventListener('scroll', checkRange, true);
      window.removeEventListener('resize', checkRange);
    };
    checkRange();
    window.addEventListener('scroll', checkRange, true);
    window.addEventListener('resize', checkRange);
    return () => {
      window.removeEventListener('scroll', checkRange, true);
      window.removeEventListener('resize', checkRange);
    };
  }, [canShow]);

  useEffect(() => {
    if (!canShow) {
      // لا إعلان لهذا الموضع: إبلاغ واحد يُسقط شريحة الإعلان وحدها.
      report({ kind: 'none', reason: 'unsupported' });
      setState('none');
      return undefined;
    }
    if (!near) return undefined;
    const element = elementRef.current;
    const slotKey = slotKeyRef.current;
    if (!element || !slotKey) return undefined;

    // متتبع واحد لكل تركيب: حجز ← ظهور موثّق ← تأكيد، أو تحرير.
    const tracker = createNativeFeedImpressionTracker({
      reserve: () => reserveAdImpression(placement, 'admob'),
      confirm: confirmAdImpression,
      cancel: cancelAdImpression,
    });

    let active = true;
    let manager: NativeFeedManager | null = null;
    let releaseManager: (() => void) | null = null;
    let queueStarted = false;
    let queueFinished = false;
    let attached = false;
    let loadOutcome: NativeFeedLoadOutcome | null = null;
    let failedHandled = false;
    let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
    const loadPromise = new Promise<NativeFeedLoadOutcome>((resolve) => {
      resolveLoad = resolve;
    });
    const settleLoad = (outcome: NativeFeedLoadOutcome) => {
      if (loadOutcome !== null) return;
      loadOutcome = outcome;
      resolveLoad(outcome);
    };
    const releaseLease = () => {
      const release = releaseManager;
      releaseManager = null;
      managerRef.current = null;
      release?.();
    };
    const detachSlot = () => {
      if (!attached || !manager) return;
      attached = false;
      void manager.detach(slotKey);
    };
    const handleLoadFailure = () => {
      if (failedHandled) return;
      failedHandled = true;
      settleLoad('failed');
      void tracker.cancel();
      if (active) {
        drop();
        setState('none');
      }
    };

    /**
     * حدّ الطلب الشامل: مهلة تحميل SDK (`NATIVE_FEED_LOAD_TIMEOUT_MS`) تبدأ عند
     * الإرفاق وحده، فلا تغطي الموافقة ولا استيراد الإضافة ولا حصول المدير ولا
     * مقعد الطابور. هذا الحدّ يغطيها كلها؛ وانتهاؤه إلغاء كامل: البطاقة تُخفى،
     * والحجز غير المؤكَّد يُحرَّر، واستجابة تحميل متأخرة لا تعرض شيئاً.
     */
    const deadline = createAdDeadline({
      onExpire: () => {
        handleLoadFailure();
        active = false;
        detachSlot();
        void tracker.cancel();
      },
    });
    deadline.start();

    void (async () => {
      // الموافقة والتهيئة قبل أي إنشاء: لا تجاوز لإعدادات الخصوصية.
      let consented = false;
      try {
        consented = await ensureAdConsent();
      } catch {
        consented = false;
      }
      if (!active) return;
      if (!consented) {
        report({ kind: 'none', reason: 'consent' });
        setState('none');
        return;
      }

      // استيراد الإضافة عند الحاجة فقط: لا تُحمَّل مكتبة أصلية على الويب.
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

      // أُزيلت البطاقة أثناء الاستيراد: لا إنشاء بعد الإلغاء ولا إزالة.
      if (!active) {
        void tracker.cancel();
        return;
      }

      // مدير واحد مشترك لكل شاشة Feed: لا مدير لكل بطاقة.
      const acquired = await acquireNativeFeedManager({
        api,
        unitId,
        feedId: `aani-${placement}`,
      });
      if (!active) {
        if (acquired.ok) acquired.release();
        void tracker.cancel();
        return;
      }
      if (!acquired.ok) {
        // فشل الإنشاء: لا ظهور ولا احتساب، والحجز يُحرَّر، ويُبلَّغ الأب.
        report({ kind: 'none', reason: acquired.reason });
        void tracker.cancel();
        setState('none');
        return;
      }
      manager = acquired.manager;
      managerRef.current = acquired.manager;
      releaseManager = acquired.release;

      const preloadKey = `native:${placement}:${slotKey}`;
      const queuedLoad = adPreloadQueue.prepare(preloadKey, async () => {
        queueStarted = true;
        try {
          // الحجز داخل الطابور: صلاحيته (دقيقتان) تبدأ عند بدء التحميل لا عند
          // انتظار المقعد، فلا يصل إعلان بحجز انتهى أثناء الانتظار.
          const reservation = await tracker.start();
          if (!reservation.allowed) {
            report({ kind: 'none', reason: adNoAdReason(reservation.reason) });
            if (active) setState('none');
            return false;
          }
          // أُزيلت البطاقة أثناء الحجز: يُحرَّر الحجز، ولا إرفاق ولا طلب.
          if (!active) {
            void tracker.cancel();
            return false;
          }
          const attachedOk = await acquired.manager.attach(slotKey, element, {
            // الحدث الموثّق الوحيد للظهور: يؤكد الحجز مرة واحدة في الخادم.
            onImpression: () => {
              void tracker.impression();
            },
            // فشل تحميل هذه الشريحة: تُخفى البطاقة ويُحرَّر الحجز وتُسقط الشريحة.
            onFailed: handleLoadFailure,
            // نهاية التحميل (Loaded/FailedToLoad أو مهلة آمنة): مهلة أو فشل بعد
            // الإرفاق تُخفي البطاقة وتُحرّر الحجز، فلا مساحة سوداء ولا حجز معلّق.
            onLoadSettled: (outcome) => {
              settleLoad(outcome);
              if (outcome === 'failed') handleLoadFailure();
            },
            // حدث إيراد SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
            onPaid: () => undefined,
          });

          if (!attachedOk) {
            report({ kind: 'none', reason: 'error' });
            void tracker.cancel();
            if (active) setState('none');
            settleLoad('failed');
            return false;
          }
          attached = true;
          // يبدأ SDK التحميل الآن حتى لو كانت البطاقة في هامش التجهيز القريب.
          void acquired.manager.reload(slotKey).then((started) => {
            if (!started) handleLoadFailure();
          });
          // لا بطاقة ولا إعلان نجاح قبل الحدث الفعلي `nativeAdLoaded`: الإرفاق
          // وحده لا يعني إعلاناً جاهزاً.
          const outcome = await loadPromise;
          // نهاية تحميل فعلية (Loaded أو FailedToLoad): لا حدّ شامل بعدها، فلا
          // يُغلق إعلان ظهر ولا تُسقط بطاقة سقطت.
          deadline.clear();
          if (outcome === 'loaded' && active) {
            report({ kind: 'ad', provider: 'admob', adUnit: unitId });
            setState('ad');
          }
          return outcome === 'loaded';
        } catch {
          settleLoad('failed');
          handleLoadFailure();
          return false;
        } finally {
          queueFinished = true;
          if (!active || loadOutcome !== 'loaded') {
            detachSlot();
            releaseLease();
          }
        }
      });
      void queuedLoad;
    })();

    return () => {
      active = false;
      deadline.clear();
      adPreloadQueue.drop(`native:${placement}:${slotKey}`);
      // الفصل فوري، ومرجع المدير يبقى بيد التحميل الجاري حتى Loaded/FailedToLoad.
      detachSlot();
      if (!queueStarted || queueFinished) releaseLease();
      void tracker.cancel();
    };
  }, [canShow, near, placement, unitId]);

  // إظهار البطاقة يغيّر التخطيط: قياس مرة واحدة بعد الظهور، فالإعلان رُسم وهو
  // مقصوص (بلا مساحة) أثناء التحميل ولا يبقى على موضع صفري.
  useEffect(() => {
    if (state !== 'ad') return;
    void managerRef.current?.invalidateLayout();
  }, [state]);

  if (!canShow || state === 'none') return null;

  // البطاقة تظهر بعد `nativeAdLoaded` وحده: أثناء التحميل تبقى الحاوية مركّبة
  // (ليرسم فوقها SDK جوجل) لكن بلا مساحة وبلا رأس «إعلان/ممول»، فلا شريحة
  // فارغة ولا مساحة سوداء في التدفق قبل أن يوجد إعلان فعلاً.
  const showing = state === 'ad';

  // بطاقة بنفس بنية بطاقة المنشور: `post-card` (الحشو 16px، الزوايا 16px،
  // الحدود والخلفية نفسها، وهوامش `posts-list`) مع رأس الإعلان في موضع رأس
  // بطاقة المنشور، ثم مساحة الأصول التي يرسمها SDK جوجل. لا اسم حساب ولا صورة
  // ولا إعجابات ولا تعليقات مُختلقة، ولا زر تفاعل وهمي: ما يعرضه الإعلان وحده.
  return (
    <article
      className={
        showing
          ? 'post-card fade-up relative ad-post-card'
          : 'h-0 w-full overflow-hidden'
      }
      data-ad-placement={placement}
      data-ad-state={showing ? 'shown' : 'loading'}
      aria-label="إعلان"
    >
      {showing ? (
        <header className="flex w-full items-start gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-white">إعلان</p>
              <p className="mt-0.5 text-xs text-zinc-500">ممول</p>
            </div>
          </div>
        </header>
      ) : null}
      <div
        ref={elementRef}
        className="mt-3 min-h-[320px] w-full overflow-hidden rounded-xl"
        data-ad-container={placement}
      />
    </article>
  );
}

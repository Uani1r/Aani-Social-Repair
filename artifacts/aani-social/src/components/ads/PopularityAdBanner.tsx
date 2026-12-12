/**
 * إعلان Native Banner داخل نافذة وسم الشعبية — أسفل العنوان مباشرة.
 *
 * - الصيغة: `NativeAdFeed` بقالب Small (120px) مرسوم داخل عنصر عادي في
 *   النافذة، لا بانر AdMob على حافة الشاشة. فيه مساحة الإعلان وعلامتا
 *   «إعلان/ممول» ظاهرتين، ولا يغطي زر الإرسال ولا المحتوى.
 * - التحميل عبر **الطابور المشترك** (`adPreloadQueue`) نفسه: مفتاح واحد لهذا
 *   الموضع، فإعادة الرسم لا تبدأ طلباً ثانياً، وفشل التحميل يُخفي المساحة.
 * - مدير واحد لهذه النافذة عبر `acquireNativeFeedManager`، ولا نظام تحميل
 *   موازٍ. المدير يستثني نافذة الشعبية وحدها من الإيقاف العام، فلا يُوقف
 *   إعلانها عند فتحها، ويُوقفه عند فتح أي نافذة أخرى فوقها (السجل).
 * - دورة الحياة في `popularitySlot`: فتح ← تحميل واحد ← عرض، وإغلاق ← فصل
 *   وتحرير، وخلفية ← إخفاء، وعودة ← استئناف. لا ظهور محسوب في الخلفية.
 * - بلا وحدة إعلان معروفة أو على غير Android: لا طلب ولا مساحة. والوحدة
 *   تُختار في `popularityBannerUnit` بحسب نوع البناء: الإنتاج لا يقبل إلا وحدة
 *   Native الإنتاجية، وبناء التطوير/الاختبار يستخدم قيمته (معرّف Google
 *   الاختباري من بيئته، لا ثابتاً في هذه الوحدة)، ومعرّف Banner مرفوض دائماً.
 * - مستقل عن «اكسب مجاناً»: لا جلسة مكافأة ولا SSV ولا منح أي عملة.
 */

import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

import { ensureAdConsent } from '@/lib/adRewards';
import {
  POPULARITY_BANNER_PLATFORMS,
  POPULARITY_BANNER_UNIT_ENV,
  popularityBannerUnit,
  readPopularityBannerTestMode,
} from '@/lib/ads/popularityBanner';
import {
  acquireNativeFeedManager,
  createDocumentOverlayState,
  type NativeFeedApi,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedSessionHandle,
} from '@/lib/ads/nativeFeed';
import { createPopularitySlotLifecycle } from '@/lib/ads/popularitySlot';
import { adPreloadQueue } from '@/lib/ads/preload';
/** تدفق الإعلان لهذه النافذة: معرّف واحد، فلا مدير ثانٍ عند إعادة الرسم. */
const POPULARITY_SHEET_FEED_ID = 'aani-popularity-sheet';

/** النافذة التي تحمل هذا الإعلان: تُستثنى من إيقاف مديرها هي وحده. */
const POPULARITY_SHEET_OWNER = '[data-ad-owner="popularity-sheet"]';

/** مدير هذه النافذة: يرى كل النوافذ المغطية إلا نافذة الشعبية نفسها. */
const popularitySheetOverlay = createDocumentOverlayState(
  POPULARITY_SHEET_OWNER,
);

/** تسلسل مفاتيح الشرائح: مفتاح فريد لكل تركيب، فلا إعادة استخدام مفتاح. */
let slotSequence = 0;

/** ارتفاع قالب Small في الإضافة: 120px، وهو ما تُحجز مساحته بالضبط. */
const AD_SLOT_HEIGHT = 120;

type PopularityAdBannerProps = {
  /** هل النافذة مفتوحة؟ الإعلان يُطلب عند الفتح ويُزال عند الإغلاق. */
  open: boolean;
};

export default function PopularityAdBanner({ open }: PopularityAdBannerProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');

  // منصة التشغيل الفعلية ووحدة البناء: بطاقة واحدة تحكم الطلب كله، فبلا
  // وحدة معروفة أو على غير Android لا إعلان ولا مساحة محجوزة (لا إعلان وهمي).
  // بناء التطوير/الاختبار يستخدم قيمة بنائه (معرّف Google الاختباري)، وبناء
  // الإنتاج لا يقبل إلا وحدة Native الإنتاجية — فلا معرّف Banner ولا معرّف
  // اختباري في إصدار (`popularityBannerUnit`).
  const env = import.meta.env as unknown as Record<string, unknown>;
  const platform = Capacitor.isNativePlatform()
    ? Capacitor.getPlatform()
    : 'web';
  const unit = popularityBannerUnit({
    value: env[POPULARITY_BANNER_UNIT_ENV],
    test: import.meta.env.DEV === true || readPopularityBannerTestMode(env),
  });
  const canShow = POPULARITY_BANNER_PLATFORMS.includes(platform) && unit !== '';

  useEffect(() => {
    if (!open || !canShow) {
      setState('idle');
      return undefined;
    }
    const element = elementRef.current;
    if (!element) return undefined;

    /** صيغة الطابور المشترك: مفتاح واحد لهذا الموضع، فيُسقط عند الإغلاق. */
    const preloadKey = `popularity:${unit}`;
    const slotKey = `${POPULARITY_SHEET_FEED_ID}-slot-${(slotSequence += 1)}`;

    let active = true;
    let manager: NativeFeedManager | null = null;
    let releaseManager: (() => void) | null = null;
    let attached = false;
    let settled = false;
    let resolveLoad: (outcome: NativeFeedLoadOutcome) => void = () => undefined;
    const loadSettled = new Promise<NativeFeedLoadOutcome>((resolve) => {
      resolveLoad = resolve;
    });
    // نهاية طلب SDK مرة واحدة: حدث Loaded أو FailedToLoad أو خطأ إرفاق.
    const settle = (outcome: NativeFeedLoadOutcome) => {
      if (settled) return;
      settled = true;
      resolveLoad(outcome);
    };

    /**
     * تفريغ واحد: المفتاح يُسقط من الطابور، والعنصر يُفصل، والمدير يُحرَّر.
     * كل خطوة محمية: تنظيف لا يرمي ولا ينقص مرجعاً أكثر من مرة.
     */
    const releaseSlot = async (): Promise<void> => {
      adPreloadQueue.drop(preloadKey);
      const current = manager;
      if (attached && current) {
        attached = false;
        try {
          await current.detach(slotKey);
        } catch {
          // فصل فاشل لا يُبقي مرجعاً محرَّراً مرتين.
        }
      }
      const release = releaseManager;
      releaseManager = null;
      manager = null;
      release?.();
    };

    const lifecycle = createPopularitySlotLifecycle({
      load: async () => {
        // الموافقة (UMP/ATT) شرط قبل أي طلب؛ رفضها أو فشلها = لا إعلان.
        let consented = false;
        try {
          consented = await ensureAdConsent();
        } catch {
          consented = false;
        }
        if (!active) return false;
        if (!consented) return false;

        // واجهة الإضافة وحدها عند الحاجة: لا مكتبة أصلية على الويب.
        let api: NativeFeedApi | null = null;
        try {
          const mod = (await import('@capacitor-community/admob')) as unknown as {
            NativeAdFeed?: {
              create(options: unknown): Promise<NativeFeedSessionHandle>;
            };
            NativeAdTemplate?: { Small?: unknown };
          };
          const small = mod.NativeAdTemplate?.Small;
          if (mod.NativeAdFeed?.create && small) {
            api = {
              create: (options) => mod.NativeAdFeed!.create(options),
              mediumTemplate: small,
              smallTemplate: small,
            };
          }
        } catch {
          api = null;
        }
        // أُغلقت النافذة أثناء الاستيراد: لا إنشاء ولا حجز.
        if (!active) return false;
        if (!api) return false;

        // مدير واحد لهذه النافذة (لا مدير لكل إعادة رسم)، بقالب Small
        // (120px) وباستثناء نافذة الشعبية من الإيقاف العام.
        const acquired = await acquireNativeFeedManager({
          api,
          unitId: unit,
          feedId: POPULARITY_SHEET_FEED_ID,
          overlay: popularitySheetOverlay,
          createOptions: { template: api.smallTemplate },
        });
        if (!active) {
          if (acquired.ok) acquired.release();
          return false;
        }
        if (!acquired.ok) return false;
        manager = acquired.manager;
        releaseManager = acquired.release;

        // التحميل يمر بالطابور المشترك: مقعد واحد للسقف، ولا طلب مكرر
        // للمفتاح نفسه، ومقعد التحميل يبقى حتى نهاية طلب SDK الفعلي.
        const queued = adPreloadQueue.prepare(preloadKey, async () => {
          if (!active) return false;
          const current = manager;
          if (!current) return false;
          const attachedOk = await current.attach(slotKey, element, {
            // فشل تحميل الشريحة: لا إعلان في هذه الفتحة ولا مساحة محجوزة.
            onFailed: () => settle('failed'),
            onLoadSettled: (outcome) => settle(outcome),
          });
          if (!attachedOk) {
            settle('failed');
            return false;
          }
          attached = true;
          // أُغلقت النافذة أثناء الإرفاق: يُفصل الآن، فلا إعلان بعد الإغلاق.
          if (!active) {
            attached = false;
            try {
              await current.detach(slotKey);
            } catch {
              // فصل فاشل لا يمنع تحرير المدير في مسار الإغلاق.
            }
            return false;
          }
          // فشل التحميل أثناء الإرفاق: لا طلب ثانٍ لهذه الفتحة.
          if (settled) return false;
          // بدء طلب SDK صراحةً لهذا الموضع، ثم انتظار نهايته الفعلية.
          const started = await current.reload(slotKey);
          if (!started) {
            settle('failed');
            return false;
          }
          return (await loadSettled) === 'loaded';
        });
        const loaded = (await queued) === true;
        // أُغلقت النافذة أثناء التحميل: الإغلاق فصل وحرّر، ولا عرض بعده.
        if (!active) return false;
        if (!loaded) {
          setState('none');
          void releaseSlot();
          return false;
        }
        setState('ad');
        return true;
      },
      pause: async () => (manager ? manager.pause() : false),
      resume: () => (manager ? manager.resume() : false),
      dispose: async () => {
        await releaseSlot();
      },
    });
    void lifecycle.start();

    // الخلفية والعودة: يُخفى الإعلان في الخلفية ويُستأنف مرة واحدة عند
    // العودة. سقوط مستمع الحالة لا يوقف النافذة ولا يُلغي الإعلان.
    let removeAppState: (() => void) | null = null;
    void (async () => {
      try {
        const { App } = await import('@capacitor/app');
        if (!active) return;
        const handle = await App.addListener('appStateChange', ({ isActive }) => {
          if (!active) return;
          if (isActive) lifecycle.foreground();
          else lifecycle.background();
        });
        if (!active) {
          void handle.remove();
          return;
        }
        removeAppState = () => {
          void handle.remove();
        };
      } catch {
        // بلا مستمع حالة: يبقى الإعلان كما هو، والحالة الآمنة محفوظة.
      }
    })();

    return () => {
      active = false;
      removeAppState?.();
      removeAppState = null;
      // الإغلاق: يُبطل المحاولة الجارية ثم يُفرّغ الموارد مرة واحدة.
      void lifecycle.close();
      setState('idle');
    };
  }, [open, canShow, unit]);

  if (!canShow || state === 'none') return null;

  return (
    <div
      className="shrink-0 border-b border-white/10 px-3 pb-2 pt-1"
      data-ad-placement="popularity_sheet"
      aria-label="إعلان"
    >
      <div className="flex items-center gap-1.5 pb-1">
        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
          إعلان
        </span>
        <span className="text-[10px] leading-none text-zinc-500">ممول</span>
      </div>
      {/* المساحة التي يرسم فوقها SDK جوجل الإعلان داخل النافذة. */}
      <div
        ref={elementRef}
        className="w-full overflow-hidden rounded-xl"
        style={{ height: AD_SLOT_HEIGHT }}
        data-ad-container="popularity_sheet"
      />
    </div>
  );
}

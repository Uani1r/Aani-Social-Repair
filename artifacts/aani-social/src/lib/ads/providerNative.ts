/**
 * مزوّد الإعلانات الأصلية (Android / iOS) — AdMob عبر جسر Capacitor.
 *
 * - لا يُحمَّل هنا أي شيء على الويب، ولا تُحمَّل أي مكتبة ويب على الأجهزة.
 * - إعلان التدفق (home_feed) وإعلان الريلز Native عبر `NativeAdFeed`، لا في
 *   هذا المزوّد: كلاهما في `NativeAdFrame`/`ReelAdSlide` بتسلسل الواجهة. إعلان
 *   الريلز شريحة كاملة الارتفاع داخل التسلسل العمودي على Android، لا Interstitial
 *   ملء الشاشة فوق المستخدم.
 * - إعلان القصص (ملء الشاشة 9:16) مبني على Interstitial، ويحتاج وحدة
 *   إعلان خاصة به في بيئة البناء؛ غيابها = `no_provider` بلا طلب.
 * - وحدة كل موضع على **منصته** (`NATIVE_UNIT_ENV` في formats.ts):
 *   `VITE_ADS_ANDROID_UNIT_*` و`VITE_ADS_IOS_UNIT_*`. معرّف Android لا
 *   يُستخدم على iOS والعكس، والمتغيّر القديم `VITE_ADS_NATIVE_UNIT_*` توافق
 *   Android وحده ولا يُقرأ لـiOS أبداً.
 * - الطلب القابل للإلغاء: يُفحص `signal` بعد الموافقة وبعد الاستيراد وبعد
 *   تحضير الإعلان (أي قبل بدء العرض)، فلا يبدأ عرض لطلب أُلغي، ويُحرَّر
 *   الحجز في المسار. بعد بدء العرض فعلياً يبقى ظهوره محسوباً.
 * - **حدّ تجهيز القصص**: `prepareInterstitial` عملية أصلية لا تُلغى من الجسر
 *   (لا API إلغاء في `@capacitor-community/admob@8.5.1`: `prepareInterstitial`
 *   ينتهي بحدث `Loaded`/`FailedToLoad` وحده). التجهيز يمر بحدّ
 *   (`AD_NATIVE_PREPARE_DEADLINE_MS`) ينهي الانتظار ويُهمل الإعلان المتأخر
 *   (لا عرض ولا ظهور محسوب)، ويترك مقعد العملية محجوزاً حتى تنتهي فعلاً، فلا
 *   تحميل ثانٍ فوق عملية ما زالت تعمل ولا سقف يتجاوز. **قيد معلوم**: تعليق دائم
 *   من SDK لا يُعالَج بإلغاء غير موجود؛ يبقى مقعده محجوزاً ولا تدّعي هذه الوحدة
 *   تعافياً منه.
 * - المسار مستقل تماماً عن «اكسب مجاناً» (Rewarded + SSV) ولا يُنشئ جلسة مكافأة
 *   ولا يمنح أي عملة.
 * - التشخيص (Debug وحده): أخطاء الموافقة/التحضير/العرض تُحفظ بأصلها وتُمرَّر في
 *   `AdResult.diagnostic` حتى عارض القصص. لا يُستبدل استثناء `prepareInterstitial`
 *   ولا `showInterstitial` بخطأ عام ولا تُصنَّف كلها `no_inventory`.
 */

import { Capacitor } from '@capacitor/core';

import { ensureAdConsent, readSavedAdConsent } from '@/lib/adRewards';
import {
  adFailureReasonFor,
  createAdFailureDiagnostic,
  logAdFailureDiagnostic,
  type AdFailureStage,
} from '@/lib/ads/adFailureDiagnostics';
import { AD_NATIVE_PREPARE_DEADLINE_MS } from './loadGate';
import { adPreloadQueue, createStoryAdPreload } from './preload';
import {
  nativeFormatFor,
  nativePlatformOf,
  nativePlacementSupported,
  readNativeUnitFor,
  type NativePlatform,
} from './formats';
import type { AdNoAdReason, AdPlacement, AdProvider, AdResult } from './types';

/** نتيجة إلغاء الطلب قبل بدء العرض: لا إعلان، ولا تثبيت ظهور، ويُحرَّر الحجز. */
const CANCELLED: AdResult = { kind: 'none', reason: 'cancelled' };

/**
 * نتيجة «لا إعلان» مع تشخيص في نسخة Debug وحدها: التشخيص يُبنى من خطأ SDK
 * الأصلي إن وُجد، وسببه/مرحلته يُحفظان كما هما. في Release لا تشخيص.
 */
function failureResult(
  placement: AdPlacement,
  reason: AdNoAdReason,
  stage: AdFailureStage,
  error?: unknown,
): AdResult {
  const diagnostic = createAdFailureDiagnostic({
    placement,
    stage,
    reason: adFailureReasonFor({ reason, stage }),
    error,
  });
  if (diagnostic) {
    logAdFailureDiagnostic(diagnostic);
    return { kind: 'none', reason, diagnostic };
  }
  return { kind: 'none', reason };
}

/**
 * منصة التشغيل الأصلية الفعلية (`android` أو `ios`)، أو null على الويب.
 *
 * تُقرأ من Capacitor.getPlatform() لا من isNativePlatform(): الأخيرة تعطي
 * «native» واحدة تجمع Android وiOS، فيُحكم لـAndroid بحكم iOS.
 */
export function nativePlatform(): NativePlatform | null {
  if (!Capacitor.isNativePlatform()) return null;
  return nativePlatformOf(Capacitor.getPlatform());
}

/** هل يُسمح بإعلان Reels على هذه المنصة الآن؟ (Android أصلي وحده، داخل التسلسل) */
export function reelsNativeAdSupported(): boolean {
  const platform = nativePlatform();
  return platform !== null && nativePlacementSupported('reels', platform);
}

/** هل أُلغي الطلب؟ (بلا إشارة = لا إلغاء). */
function isCancelled(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/** وحدة الإعلان الأصلية لهذا الموضع على هذه المنصة وحدها (فارغة = لا طلب). */
export function readNativeUnit(
  placement: AdPlacement,
  platform: NativePlatform,
): string {
  return readNativeUnitFor(
    placement,
    platform,
    import.meta.env as unknown as Record<string, unknown>,
  );
}

let storyInterstitialPreloadUnit = '';

function readStoryInterstitialUnit(): string {
  const platform = nativePlatform();
  storyInterstitialPreloadUnit = platform ? readNativeUnit('stories', platform) : '';
  return storyInterstitialPreloadUnit;
}

const storyInterstitialPreload = createStoryAdPreload({
  consent: readSavedAdConsent,
  unit: readStoryInterstitialUnit,
  prepareAd: async (unit, reportFailure) => {
    // حدّ **العملية الأصلية** نفسها لا الطلب الخارجي وحده: الجسر لا يعطي إلغاءً
    // لـ`prepareInterstitial`، فانتهاء الحدّ ينهي انتظار المهمة (فلا تجهيز معلّق
    // بلا نهاية ولا مفتاح مقفول) ويترك مقعدها محجوزاً حتى تنتهي فعلاً — فلا
    // تحميل ثانٍ فوق عملية ما زالت تعمل، وإعلانها المتأخر لا يُستهلك ولا يُعرض.
    const loaded = await adPreloadQueue.prepare(`stories:${unit}`, async () => {
      const { AdMob } = await import('@capacitor-community/admob');
      await AdMob.prepareInterstitial({ adId: unit });
      return true;
    }, {
      deadlineMs: AD_NATIVE_PREPARE_DEADLINE_MS,
      // الفشل الأصلي (خطأ `prepareInterstitial` أو انتهاء الحدّ) يُبلغ للتوثيق
      // بأصله، فلا يُلفَّ في خطأ عام ولا يُحوَّل إلى false معدماً لتفاصيله.
      onFailure: (failure) => reportFailure(failure),
    });
    if (loaded === true) return;
    // فشل بلا خطأ SDK أصلي (إسقاط/إعادة تهيئة/إلغاء أثناء العملية): يُبلَّغ فشل
    // بلا رمز مخترع؛ وإن كان الفشل أصلياً فبلغته `onFailure` وقد سُجّل أولاً.
    reportFailure({ state: 'error' });
  },
});

/** تجهيز اختياري لا يقرأ الموافقة ولا يبدأ UMP؛ يستخدم قراراً محفوظاً فقط. */
export function prepareStoryInterstitialPreload(): Promise<boolean> {
  return storyInterstitialPreload.prepare();
}

/**
 * فصل التجهيز غير المستهلك عند إغلاق عارض القصص.
 *
 * يُسقط المفتاح ووعد المهمة، **ولا يُلغي حماية مهمة بدأت**: مهلتها تبقى على
 * عمليتها الأصلية، ومقعدها يبقى محجوزاً حتى تنتهي، فلا يبدأ تحميل ثانٍ فوق
 * عملية `prepareInterstitial` ما زالت تعمل. وإعلانها المتأخر لا يُستهلك.
 */
export function clearStoryInterstitialPreload(): void {
  storyInterstitialPreload.clear();
  const unit = storyInterstitialPreloadUnit;
  storyInterstitialPreloadUnit = '';
  if (unit) adPreloadQueue.drop(`stories:${unit}`);
}

/**
 * هل يمكن لهذا المزوّد عرض الموضع (بلا حجز بعد)؟
 *
 * Feed وReels → `NativeAdFeed` في `NativeAdFrame`/`ReelAdSlide` (لا هنا)،
 * وStories → Interstitial هنا. لذلك المزوّد لا يدّعي موضعاً بصيغة Native، ودعم
 * الموضع يُقاس بمنصة التشغيل الفعلية: Reels على Android وحده، وiOS يُعلن
 * `unsupported` صراحةً فلا يُحسب «مفعّلاً» بلا وحدة أو بلا دعم.
 */
export function isNativeAdBound(placement: AdPlacement): boolean {
  const platform = nativePlatform();
  if (!platform) return false;
  // صيغة Native تُعرض في مكوّنها (شريحة NativeAdFeed)، لا في هذا المزوّد.
  if (nativeFormatFor(placement) !== 'interstitial') return false;
  if (!nativePlacementSupported(placement, platform)) return false;
  return Boolean(readNativeUnit(placement, platform));
}

export function createNativeAdProvider(): AdProvider {
  return {
    name: 'admob',
    hasUnitFor: (placement) => isNativeAdBound(placement),
    async show(placement, _container, signal): Promise<AdResult> {
      const platform = nativePlatform();
      if (!platform) return { kind: 'none', reason: 'unsupported' };
      // صيغ Native (Feed وReels) تُعرض في شريحة `NativeAdFeed` داخل الواجهة،
      // فلا Interstitial ولا إعلان ملء الشاشة بديلاً عنها هنا.
      if (nativeFormatFor(placement) !== 'interstitial') {
        return { kind: 'none', reason: 'unsupported' };
      }
      if (!nativePlacementSupported(placement, platform)) {
        // موضع Interstitial على منصة غير معلنة في هذا الإصدار: لا إعلان، ولا
        // ادعاء دعم.
        return { kind: 'none', reason: 'unsupported' };
      }
      // وحدة منصة هذا العرض وحدها: لا معرّف Android على iOS ولا العكس.
      const adId = readNativeUnit(placement, platform);
      if (!adId) return { kind: 'none', reason: 'no_provider' };
      // أُلغي الطلب قبل أي عمل: لا موافقة ولا تحضير ولا عرض.
      if (isCancelled(signal)) return CANCELLED;

      // الموافقة (UMP/ATT) شرط قبل أي طلب إعلان؛ غيابها لا يُعدّ فشلاً للشاشة.
      // استثناء إدارة الموافقة يُعامل كفشل حقيقي (خطأ موافقة)، ورفض المستخدم
      // وحده `consent`، فلا تُخلط الموافقة المرفوضة بخطأ SDK.
      let consented = false;
      let consentError: unknown;
      let consentThrew = false;
      try {
        consented = await ensureAdConsent();
      } catch (error) {
        consented = false;
        consentThrew = true;
        consentError = error;
      }
      if (!consented) {
        if (consentThrew) {
          return failureResult(placement, 'error', 'consent', consentError);
        }
        return failureResult(placement, 'consent', 'consent');
      }
      // أُلغي أثناء الموافقة: لا تحضير ولا عرض، والحجز يُحرَّر في المسار.
      if (isCancelled(signal)) return CANCELLED;

      let admob: typeof import('@capacitor-community/admob')['AdMob'];
      try {
        const mod = await import('@capacitor-community/admob');
        admob = mod.AdMob;
      } catch (error) {
        // فشل استيراد الجسر خطأ SDK أصلي، لا «لا مخزون».
        return failureResult(placement, 'error', 'prepare', error);
      }
      // أُلغي أثناء استيراد الجسر: لا نحمّل إعلاناً لطلب لم يعد مطلوباً.
      if (isCancelled(signal)) return CANCELLED;

      try {
        // تجهيز القصص يمر بالطابور المشترك، ويستهلك الإعلان المحضَّر للوحدة
        // المطابقة فقط؛ وعند غيابه ينتظر التحميل الفعلي قبل بدء العرض.
        let prepared = storyInterstitialPreload.consume(adId);
        if (!prepared) {
          // إلغاء الطلب يُنهي انتظار التحضير فوراً: لا يبقى تجهيز Interstitial
          // أو طلبه جارياً بلا حدّ بعد استئناف القصص، والتحضير المتأخر يُهمل
          // ولا يُعرض.
          // المستمع يُزال بعد السباق (نجاحاً أو إلغاءً): لا مستمع معلّق على إشارة
          // الطلب بعد نهايته.
          let detachAbort: () => void = () => undefined;
          const aborted = new Promise<'cancelled'>((resolve) => {
            if (!signal) return;
            if (signal.aborted) {
              resolve('cancelled');
              return;
            }
            const onAbort = () => resolve('cancelled');
            signal.addEventListener('abort', onAbort, { once: true });
            detachAbort = () => signal.removeEventListener('abort', onAbort);
          });
          const preparing = storyInterstitialPreload.prepare();
          const raced = await Promise.race([preparing, aborted]);
          detachAbort();
          if (raced === 'cancelled') {
            // فصل التجهيز الجاري وإسقاط مفتاحه من الطابور: لا طلب معلّق.
            clearStoryInterstitialPreload();
            return failureResult(placement, 'cancelled', 'prepare');
          }
          prepared = raced === true;
          if (!prepared) {
            const failure = storyInterstitialPreload.failure();
            if (failure?.state === 'timeout') {
              return failureResult(placement, 'deadline', 'prepare');
            }
            if (failure?.state === 'error' && failure.error !== undefined) {
              // الخطأ الأصلي محفوظ كما هو (رمز/نطاق/رسالة) لا خطأ عام بديل.
              return failureResult(placement, 'error', 'prepare', failure.error);
            }
            return failureResult(placement, 'error', 'prepare');
          }
          // الإلغاء بعد التحميل يترك الإعلان المحضَّر صالحاً للاستخدام التالي.
          if (isCancelled(signal)) return CANCELLED;
          prepared = storyInterstitialPreload.consume(adId);
        }
        if (!prepared) return failureResult(placement, 'no_inventory', 'prepare');
        // أُلغي بعد التحضير: لا عرض إطلاقاً، والإعلان المحضَّر يُهمل بلا حساب
        // ظهور (هذا الفحص هو الأخير قبل showInterstitial مباشرة).
        if (isCancelled(signal)) return CANCELLED;
        // فصل بدء العرض عن اكتماله: إلغاء الإشارة بعد بدء SDK لا يُلغي عرضاً
        // أصلياً بدأ فعلاً، ولا يُسقط ظهوراً وقع؛ الإلغاء قبل البدء يمنع البدء.
        let showStarted = false;
        let showCompleted = false;
        try {
          showStarted = true;
          await admob.showInterstitial();
          showCompleted = true;
        } catch (error) {
          // Interstitial فشل عرضه: خطأ SDK أصلي بمرحلته ورمزه/نطاقه/رسالته،
          // لا يُصنَّف «لا مخزون» ولا يُخفى، ولا يُثبَّت ظهور.
          return failureResult(placement, 'error', 'show', error);
        }
        if (!showStarted || !showCompleted) {
          return failureResult(placement, 'error', 'show');
        }
        // Interstitial يعرض ملء الشاشة بنفسه وينتهي: الغلاف لا يُبقى ظاهراً بعده،
        // وrunReservedAdFlow يرى أن العرض الأصلي بدأ واكتمل (fullscreen) فيثبت
        // الظهور وفق سلوكه الحالي حتى لو أُلغي الطلب أثناء العرض.
        return {
          kind: 'ad',
          provider: 'admob',
          adUnit: adId,
          fullscreen: true,
          showStarted: true,
          showCompleted: true,
        };
      } catch (error) {
        // حجب/شبكة/إغلاق قبل الظهور: خطأ SDK أصلي (لا نجاح)، وبأصله للتشخيص.
        return failureResult(placement, 'error', 'prepare', error);
      }
    },
  };
}

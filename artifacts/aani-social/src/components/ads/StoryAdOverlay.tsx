import { useEffect, useRef, useState } from 'react';

import { activePlacementSettings, createStoryAdRequestGate, requestAd } from '@/lib/ads';
import {
  adFailureReasonFor,
  createAdFailureDiagnostic,
  logAdFailureDiagnostic,
  type AdFailureDiagnostic,
} from '@/lib/ads/adFailureDiagnostics';
import { createAdDeadline } from '@/lib/ads/loadGate';
import type { AdsSettings } from '@/lib/ads/types';
import AdFailureNote from '@/components/ads/AdFailureNote';

type StoryAdOverlayProps = {
  /** إعدادات الخادم؛ null يعني لا إعلان إطلاقاً. */
  settings: AdsSettings | null;
  /** يُستدعى عند انتهاء الإعلان أو تعذّره أو التخطي: يكمل المشاهد القصص. */
  onDone: () => void;
};

/**
 * إعلان قصص عمودي بملء الشاشة (9:16) يندمج مع تجربة القصص.
 *
 * - علامة «إعلان» وزر «تخطّي» ظاهران مع الإعلان نفسه فقط: أثناء الطلب لا غلاف
 *   أسود ولا «جارٍ التحميل» فوق القصة — طبقة شفافة لا تلتقط اللمس، والقصة تبقى
 *   مرئية وراءها.
 * - لا يلمس مؤقّت القصص ولا الانتقال: يظهر فوق العارض، وعند الإغلاق يكمل
 *   العارض من حيث توقف.
 * - عند غياب المزوّد/المخزون ينتهي فوراً بلا إعلان وهمي وبلا بطاقة فارغة.
 * - الإعلان الأصلي ملء الشاشة (Interstitial) يعرض نفسه فوق التطبيق: بعد انتهائه
 *   يُغلق الغلاف ويعود إلى القصص، فلا تبقى حاوية فارغة ظاهرة.
 * - إلغاء تركيب الغلاف يلغي الطلب: لا تثبيت لإعلان لم يعد معروضاً، ولا حجز
 *   معلّق.
 * - حدّ زمني شامل (`AD_REQUEST_DEADLINE_MS`): طلب لا ينتهي (شبكة ساقطة أو SDK
 *   معلّق) يُلغى ويُغلق المسار، فتُستأنف القصص تلقائياً ولا يتوقف العارض بلا حد.
 */
export default function StoryAdOverlay({ settings, onDone }: StoryAdOverlayProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  // تشخيص مؤقت لأخطاء AdMob (Debug وحده): يُعرض قليلاً ثم يُغلق الغلاف.
  const [diagnostic, setDiagnostic] = useState<AdFailureDiagnostic | null>(null);
  const canRequest = Boolean(activePlacementSettings(settings, 'stories'));

  // الإغلاق في مرجع: إعادة الرسم تُنتج دالة جديدة، فلو كان في تبعيات الأثر
  // لأُعيد تنفيذ الطلب وتكرر الإعلان. المرجع يبقي الطلب مرة واحدة لكل فتح.
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  // إغلاق واحد لكل غلاف: الإلغاء ونتيجة الوعد لا يُغلقان مرتين.
  const closedRef = useRef(false);
  const finish = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    onDoneRef.current();
  };
  const requestGateRef = useRef<ReturnType<typeof createStoryAdRequestGate> | null>(null);
  if (!requestGateRef.current) requestGateRef.current = createStoryAdRequestGate();
  const close = () => finish();

  useEffect(() => {
    if (!canRequest) {
      finish();
      return undefined;
    }
    // طلب واحد لكل فتح للعارض: إعادة الرسم بعد بدء الطلب لا تطلب إعلاناً ثانياً.
    if (!requestGateRef.current?.shouldRequest()) return undefined;

    const controller = new AbortController();
    let linger: ReturnType<typeof setTimeout> | null = null;
    /** عرض تشخيص الفشل مؤقتاً (Debug وحده) ثم إكمال القصص بلا تغيير السلوك. */
    const showDiagnosticThenFinish = (next: AdFailureDiagnostic | null) => {
      if (!next) {
        finish();
        return;
      }
      logAdFailureDiagnostic(next);
      setDiagnostic(next);
      linger = setTimeout(() => {
        linger = null;
        finish();
      }, 3000);
    };
    // الحدّ الشامل: انتهاؤه يُلغي الطلب (فيُحرَّر الحجز غير المؤكَّد) ويُغلق مسار
    // الإعلان، فتستأنف القصص بدل انتظار أبدي بلا نهاية.
    const deadline = createAdDeadline({
      onExpire: () => {
        controller.abort();
        finish();
      },
    });
    deadline.start();
    void (async () => {
      const result = await requestAd({
        settings,
        placement: 'stories',
        container: containerRef.current,
        signal: controller.signal,
      });
      // أُلغي الغلاف: لا حالة تُعرض ولا إغلاق مكرر (الطلب ألغى نفسه).
      if (controller.signal.aborted) return;
      // حُسمت نتيجة الطلب: لا حدّ شامل بعده يُغلق إعلاناً معروضاً.
      deadline.clear();
      if (result.kind === 'ad' && result.fullscreen) {
        // الإعلان الأصلي عرض نفسه وانتهى: لا حاوية ولا حالة ظاهرة بعده.
        finish();
        return;
      }
      if (result.kind === 'ad') {
        // إعلان ويب داخل الحاوية: يُعرض، ثم يُحسم ظهوره.
        setVisible(true);
        const viewable = result.viewable;
        if (!viewable) return;
        void viewable.then((seen) => {
          if (controller.signal.aborted) return;
          // ظهور مثبت: يبقى الإعلان معروضاً وزر «تخطّي» يُغلق الغلاف (لا مدة
          // إغلاق اعتباطية لإعلان ناجح). وعدم الظهور (مهلة/إلغاء/فشل تثبيت):
          // يُغلق الغلاف ويُستأنف المشاهد مرة واحدة، فلا غلاف فارغ ولا توقف.
          if (!seen) finish();
        });
        return;
      }
      // تعذّر التحميل أو غياب المخزون أو الإلغاء: يُغلق الإعلان وتُستأنف القصة.
      // التشخيص يصل من المزوّد في النتيجة (Debug وحده) ويُعرض مؤقتاً صغيراً.
      const stage = result.reason === 'consent' ? 'consent' : 'prepare';
      const nextDiagnostic = result.diagnostic ?? createAdFailureDiagnostic({
        placement: 'stories',
        stage,
        reason: adFailureReasonFor({ reason: result.reason, stage }),
      });
      showDiagnosticThenFinish(nextDiagnostic ?? null);
    })();
    return () => {
      deadline.clear();
      controller.abort();
      if (linger !== null) clearTimeout(linger);
    };
  }, [canRequest, settings]);

  if (!canRequest) return null;

  return (
    <div
      className={
        visible
          ? 'fixed inset-0 z-[130] flex flex-col bg-black pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-white'
          : 'pointer-events-none fixed inset-0 z-[130] text-white'
      }
      role={visible ? 'dialog' : undefined}
      aria-modal={visible ? true : undefined}
      aria-label={visible ? 'إعلان القصص' : undefined}
      data-ad-placement="stories"
      data-ad-state={visible ? 'shown' : 'loading'}
    >
      {/* الرأس وزر التخطّي مع الإعلان نفسه فقط: أثناء الطلب لا غلاف أسود فوق
          القصة ولا شاشة انتظار. */}
      {visible ? (
        <div className="flex items-center justify-between px-4 pb-2 pt-3">
          <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold">إعلان</span>
          <button
            type="button"
            onClick={close}
            className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-semibold text-white"
          >
            تخطّي
          </button>
        </div>
      ) : null}
      {/* تشخيص الفشل المؤقت (Debug وحده): بلا data-ad-placement فلا يُعدّ غلاف إعلان. */}
      {diagnostic ? (
        <div className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+12px)] z-[140]">
          <AdFailureNote diagnostic={diagnostic} />
        </div>
      ) : null}
      <div
        ref={containerRef}
        className={
          visible
            ? 'relative h-full w-full flex-1 overflow-hidden'
            : 'absolute inset-0 overflow-hidden opacity-0'
        }
        data-ad-container="stories"
      />
    </div>
  );
}

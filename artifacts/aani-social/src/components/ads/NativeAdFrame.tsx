import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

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
 */
export default function NativeAdFrame({ placement, settings, onResult }: NativeAdFrameProps) {
  const elementRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'idle' | 'ad' | 'none'>('idle');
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

  useEffect(() => {
    if (!canShow) {
      // لا إعلان لهذا الموضع: إبلاغ واحد يُسقط شريحة الإعلان وحدها.
      report({ kind: 'none', reason: 'unsupported' });
      setState('none');
      return undefined;
    }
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
    let attached: { manager: NativeFeedManager; release: () => void } | null = null;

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

      // الحجز قبل أي إنشاء: بلا حجز (السقف اليومي/الموضع/الشبكة) لا إعلان.
      const reservation = await tracker.start();
      if (!reservation.allowed) {
        report({ kind: 'none', reason: adNoAdReason(reservation.reason) });
        if (active) setState('none');
        return;
      }
      // أُزيلت البطاقة أثناء الحجز: يُحرَّر الحجز، ولا استيراد ولا إنشاء إعلان.
      if (!active) {
        void tracker.cancel();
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
      attached = { manager: acquired.manager, release: acquired.release };

      const attachedOk = await acquired.manager.attach(slotKey, element, {
        // الحدث الموثّق الوحيد للظهور: يؤكد الحجز مرة واحدة في الخادم.
        onImpression: () => {
          void tracker.impression();
        },
        // فشل تحميل هذه الشريحة: تُخفى البطاقة ويُحرَّر الحجز وتُسقط الشريحة.
        onFailed: () => {
          void tracker.cancel();
          if (active) {
            drop();
            setState('none');
          }
        },
        // حدث إيراد SDK جوجل يُسجَّل فقط؛ لا يُترجم إلى منح أو عدّ في العميل.
        onPaid: () => undefined,
      });

      if (!active) {
        void acquired.manager.detach(slotKey);
        acquired.release();
        attached = null;
        void tracker.cancel();
        return;
      }
      if (!attachedOk) {
        // تعذّر الإرفاق: لا ظهور ولا بطاقة فارغة، والحجز يُحرَّر ويُبلَّغ الأب.
        report({ kind: 'none', reason: 'error' });
        acquired.release();
        attached = null;
        void tracker.cancel();
        setState('none');
        return;
      }
      // ظهور البطاقة: إبلاغ واحد للأب (لا شريحة سوداء بلا حالة).
      report({ kind: 'ad', provider: 'admob', adUnit: unitId });
      setState('ad');
    })();

    return () => {
      active = false;
      // فصل الشريحة وتحرير المدير المشترك، ثم تحرير الحجز إن لم يقع ظهور.
      if (attached) {
        void attached.manager.detach(slotKey);
        attached.release();
        attached = null;
      }
      void tracker.cancel();
    };
  }, [canShow, placement, unitId]);

  if (!canShow || state === 'none') return null;

  // بطاقة بنفس بنية بطاقة المنشور: `post-card` (الحشو 16px، الزوايا 16px،
  // الحدود والخلفية نفسها، وهوامش `posts-list`) مع رأس الإعلان في موضع رأس
  // بطاقة المنشور، ثم مساحة الأصول التي يرسمها SDK جوجل. لا اسم حساب ولا صورة
  // ولا إعجابات ولا تعليقات مُختلقة، ولا زر تفاعل وهمي: ما يعرضه الإعلان وحده.
  return (
    <article
      className="post-card fade-up relative ad-post-card"
      data-ad-placement={placement}
      aria-label="إعلان"
    >
      <header className="flex w-full items-start gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white">إعلان</p>
            <p className="mt-0.5 text-xs text-zinc-500">ممول</p>
          </div>
        </div>
      </header>
      <div
        ref={elementRef}
        className="mt-3 min-h-[320px] w-full overflow-hidden rounded-xl"
        data-ad-container={placement}
      />
    </article>
  );
}

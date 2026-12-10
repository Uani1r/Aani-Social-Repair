/**
 * إعلان Native داخل تدفق Feed على Android/iOS عبر `NativeAdFeed` في
 * `@capacitor-community/admob@8.5.1` (موثَّق رسمياً في docs/native-ads.md).
 *
 * - الإضافة ترسم أصول الإعلان داخل SDK جوجل (NativeAdView) فوق WebView،
 *   والتكامل عنصر عادي يُمرَّر إلى `attach(slotKey, element)`.
 * - قالب Medium يدعم الفيديو (Small لا يدعمه ويفشل تحميله) — نستخدم Medium.
 * - هذا الإصدار يدعم تدفق التمرير فقط ولا يدعم virtual scroll: لذلك
 *   Feed وحده، وReels (pager بملء الشاشة) يبقى `unsupported`.
 * - مدير واحد لكل شاشة (الإضافة تسمح بمديرين)، ويُدمَّر مع الشاشة مع
 *   detach وإزالة مستمع الدفع: لا تسرّب موارد.
 * - بلا وحدة إعلان → `no_provider`، وفشل الإنشاء → `error` بلا إعلان وهمي.
 */

export interface NativeFeedPaidEvent {
  valueMicros?: number;
  currencyCode?: string;
}

export interface NativeFeedPaidHandle {
  remove(): Promise<void>;
}

export interface NativeFeedSessionHandle {
  attach?(slotKey: string, element: unknown): Promise<void> | void;
  detach?(element: unknown): Promise<void> | void;
  addListener?(
    event: string,
    listener: (event: NativeFeedPaidEvent) => void,
  ): Promise<NativeFeedPaidHandle>;
  pause?(): Promise<void>;
  resume?(): void;
  destroy(): Promise<void>;
}

export interface NativeFeedApi {
  /** `NativeAdFeed.create` من الإضافة (Medium template في القالب). */
  create(options: {
    feedId: string;
    adId: string;
    template: unknown;
    style?: Record<string, unknown>;
  }): Promise<NativeFeedSessionHandle>;
  /** `NativeAdTemplate.Medium` (المقاس 320px ويدعم الفيديو). */
  mediumTemplate: unknown;
}

export type NativeFeedReason = 'unsupported' | 'no_provider' | 'error';

export interface NativeFeedSession {
  slotKey: string;
  pause(): Promise<void>;
  resume(): void;
  destroy(): Promise<void>;
}

export interface OpenNativeFeedInput {
  /** واجهة الإضافة، أو null على الويب/عند فشل الاستيراد. */
  api: NativeFeedApi | null;
  /** معرّف وحدة Native Ad من البيئة (فارغ = لا طلب). */
  unitId: string;
  /** معرّف ثابت للتدفق (لا يتغيّر بين إعادة التركيب). */
  feedId: string;
  /** مفتاح منطقي ثابت للشريحة (لا فهرس القائمة). */
  slotKey: string;
  /** العنصر الذي يرسم فوقه الإعلان. */
  element: unknown;
  /** حدث الدفع من SDK جوجل: يُسجَّل فقط، ولا يمنح شيئاً بذاته. */
  onPaid?: (event: NativeFeedPaidEvent) => void;
}

export type OpenNativeFeedResult =
  | { ok: true; session: NativeFeedSession }
  | { ok: false; reason: NativeFeedReason };

/** تنظيف لا يرمي: فشل detach/remove/destroy لا يُسقط التخلص من الموارد. */
async function quietly(run: () => Promise<void> | void): Promise<void> {
  try {
    await run();
  } catch {
    // التنظيف فشل: لا شيء يُعاد، والموارد تبقى مسؤولية الإضافة.
  }
}

/**
 * يفتح جلسة Native لتدفق واحد ويعيد دورة حياتها.
 *
 * - الويب أو غياب واجهة الإضافة → `unsupported` (بلا عنصر فارغ).
 * - بلا وحدة إعلان → `no_provider` (لا طلب ولا إعلان وهمي).
 * - فشل `create` (لا مخزون/حجب/شبكة) → `error`، ولا شريحة إعلان.
 * - `destroy()` مرة واحدة: detach ثم إزالة مستمع الدفع ثم destroy، وفشل
 *   أيٍّ منها لا يرمي ولا يعيد المحاولة.
 */
export async function openNativeFeed(
  input: OpenNativeFeedInput,
): Promise<OpenNativeFeedResult> {
  if (!input.api) return { ok: false, reason: 'unsupported' };
  const unitId = input.unitId.trim();
  if (!unitId) return { ok: false, reason: 'no_provider' };
  const feedId = input.feedId.trim();
  const slotKey = input.slotKey.trim();
  if (!feedId || !slotKey) return { ok: false, reason: 'error' };

  let handle: NativeFeedSessionHandle;
  try {
    handle = await input.api.create({
      feedId,
      adId: unitId,
      template: input.api.mediumTemplate,
    });
  } catch {
    return { ok: false, reason: 'error' };
  }

  let paid: NativeFeedPaidHandle | null = null;
  if (input.onPaid && handle.addListener) {
    try {
      paid = await handle.addListener('adPaid', (event) => {
        input.onPaid?.(event);
      });
    } catch {
      paid = null;
    }
  }

  if (handle.attach) {
    try {
      await handle.attach(slotKey, input.element);
    } catch {
      // تعذّر الإرفاق: تُدمَّر الجلسة ولا تُترك نصف مفتوحة.
      await quietly(() => paid?.remove());
      await quietly(() => handle.destroy());
      return { ok: false, reason: 'error' };
    }
  }

  let destroyed = false;
  return {
    ok: true,
    session: {
      slotKey,
      async pause() {
        await quietly(() => handle.pause?.());
      },
      resume() {
        handle.resume?.();
      },
      async destroy() {
        if (destroyed) return;
        destroyed = true;
        if (handle.detach) await quietly(() => handle.detach?.(input.element));
        if (paid) await quietly(() => paid?.remove());
        await quietly(() => handle.destroy());
      },
    },
  };
}

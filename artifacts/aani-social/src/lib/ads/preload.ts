/**
 * تجهيز الإعلانات المسبق — محدود وآمن، نقي بلا SDK ولا شبكة.
 *
 * القواعد (كلها مُختبرة هنا):
 * - عدد محدود: كل التجهيزات تمرّ في طابور واحد بسقف تزامن (`limit`)، فلا
 *   تُحمَّل إعلانات كثيرة دفعة واحدة. السقف الافتراضي 2 = سقف الإضافة نفسها
 *   لمديرَي تدفق في وقت واحد (docs/native-ads.md).
 * - لا تكرار: مفتاح منطقي ثابت لكل شريحة/موضع؛ طلب ثانٍ للمفتاح نفسه ينتظر
 *   الطلب الجاري بدل بدء تحميل ثانٍ.
 * - لا تجهيز بعيد: `adWithinPreloadRange` تقبل الشريحة القريبة من نافذة العرض
 *   وحدها، فيُجهَّز Feed لما يقترب لا لكل القائمة.
 * - تنظيف: `drop` تُسقط مفتاحاً (مغادرة الشاشة) فلا يبقى تحميل معلّق له، و
 *   `reset` تُفرّغ الطابور كله؛ المهمة التي تبدأ بعد `drop`/`reset` تُلغى.
 * - لا ظهور هنا: التجهيز لا يحجز ظهوراً ولا يؤكده؛ الحجز يبقى في مسار العرض.
 */
import { activePlacementSettings, remainingToday, storyAdDue } from './rules';
import type { AdsSettings } from './types';

/** سقف التجهيزات المتزامنة (يساوي سقف مديرَي التدفق في الإضافة). */
export const AD_PRELOAD_CONCURRENCY = 2;

/** هامش «قريب من نافذة العرض» بالبكسل المنطقي (بطاقة أو اثنتان). */
export const AD_PRELOAD_MARGIN_PX = 600;

/** مستطيل مبسّط: يكفي لتحديد القرب بلا DOM. */
export interface AdRect {
  top: number;
  bottom: number;
}

export interface AdViewport {
  height: number;
}

/**
 * هل الشريحة قريبة من نافذة العرض (داخلها أو على مسافة الهامش)؟
 * بهامش 0 تُقبل الظاهرة وحدها؛ والارتفاع غير الصالح لا يُعدّ قرباً.
 */
export function adWithinPreloadRange(
  rect: AdRect | null | undefined,
  viewport: AdViewport | null | undefined,
  margin: number = AD_PRELOAD_MARGIN_PX,
): boolean {
  if (!rect || !viewport) return false;
  if (!Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return false;
  if (!Number.isFinite(viewport.height) || viewport.height <= 0) return false;
  const gap = Number.isFinite(margin) ? Math.max(0, margin) : AD_PRELOAD_MARGIN_PX;
  // الشريحة فوق النافذة أو تحتها بمسافة أكبر من الهامش: ليست قريبة.
  return rect.bottom >= -gap && rect.top <= viewport.height + gap;
}

export interface AdPreloadQueue {
  /**
   * يجهّز مفتاحاً مرة واحدة: يعيد قيمة المهمة، أو `null` إذا كان المفتاح
   * قيد التجهيز (تكرار)، أو أُسقط/أُفرّغ (إغلاق الشاشة)، أو فشلت المهمة.
   */
  prepare<T>(key: string, run: () => Promise<T>): Promise<T | null>;
  /** هل المفتاح قيد التجهيز الآن؟ */
  has(key: string): boolean;
  /** عدد المفاتيح قيد التجهيز (بما فيها المنتظرة للتزامن). */
  size(): number;
  /** عدد المهام التي تعمل فعلاً الآن (≤ السقف). */
  running(): number;
  /** يُسقط مفتاحاً (مغادرة الشاشة): نتيجة مهمته تُهمل ولا تُخزَّن. */
  drop(key: string): void;
  /** يُفرّغ الطابور: كل تجهيز معلّق يُلغى ولا يبدأ بعده شيء. */
  reset(): void;
}

interface PreloadEntry {
  token: object;
  promise: Promise<unknown>;
}

/**
 * طابور تجهيز بسقف تزامن. المهمة تُستدعى مرة واحدة لكل مفتاح، ولا يبدأ
 * مفتاح جديد قبل أن يتحرّر مقعد من المهام الجارية.
 */
export function createAdPreloadQueue(
  limit: number = AD_PRELOAD_CONCURRENCY,
): AdPreloadQueue {
  const cap = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : AD_PRELOAD_CONCURRENCY;
  const entries = new Map<string, PreloadEntry>();
  /** مفاتيح بدأت مهمتها ولم تنتهِ بعد (المقاعد المشغولة). */
  const active = new Set<string>();
  /** مفاتيح تنتظر مقعداً، بترتيب الطلب. */
  const waiting: string[] = [];
  let running = 0;
  let generation = 0;

  const start = (key: string, token: object, run: () => Promise<unknown>): void => {
    const entry = entries.get(key);
    if (!entry || entry.token !== token) return;
    running += 1;
    active.add(key);
    Promise.resolve()
      .then(run)
      .then(
        () => undefined,
        () => undefined,
      )
      .then(() => {
        running = Math.max(0, running - 1);
        active.delete(key);
        releaseNext();
      });
  };

  function releaseNext(): void {
    while (running < cap && waiting.length > 0) {
      const key = waiting.shift();
      if (!key) return;
      const entry = entries.get(key);
      // أُسقط أو أُفرّغ قبل دوره: لا بدء.
      if (!entry) continue;
      start(key, entry.token, () => entry.value as Promise<unknown>);
    }
  }

  return {
    prepare<T>(key: string, run: () => Promise<T>): Promise<T | null> {
      const trimmed = typeof key === 'string' ? key.trim() : '';
      if (!trimmed) return Promise.resolve(null);
      const existing = entries.get(trimmed);
      if (existing) return existing.promise as Promise<T | null>;

      const token = {};
      const startedAt = generation;
      let resolveEntry: (value: T | null) => void = () => undefined;
      const promise = new Promise<T | null>((resolve) => {
        resolveEntry = resolve;
      });
      const entry: PreloadEntry = { token, promise: promise as Promise<unknown> };
      entries.set(trimmed, entry);

      const task = (): Promise<T | null> => {
        if (startedAt !== generation) {
          resolveEntry(null);
          return Promise.resolve(null);
        }
        return Promise.resolve()
          .then(run)
          .then(
            (value) => value,
            () => null,
          )
          .then((value) => {
            // أُسقط/أُفرّغ أثناء التجهيز: النتيجة تُهمل ولا تبقى في الطابور.
            if (entries.get(trimmed) === entry) entries.delete(trimmed);
            resolveEntry(value);
            return value;
          });
      };

      if (running < cap) {
        start(trimmed, token, task);
      } else {
        waiting.push(trimmed);
      }
      return promise;
    },

    has(key: string): boolean {
      return entries.has(typeof key === 'string' ? key.trim() : '');
    },
    size(): number {
      return entries.size;
    },
    running(): number {
      return running;
    },
    drop(key: string): void {
      entries.delete(typeof key === 'string' ? key.trim() : '');
    },
    reset(): void {
      generation += 1;
      entries.clear();
      waiting.length = 0;
    },
  };
}

/**
 * هل يُجهَّز إعلان الانتقال مسبقاً الآن؟
 *
 * `groupsSinceAd` هو عدد مجموعات المستخدمين المفتوحة منذ آخر إعلان. التجهيز
 * يبدأ قبل موعد الاستحقاق بمجموعة واحدة: لا عرض مبكر (الاستحقاق يُقرأ من
 * `storyAdDue` نفسها كما هي) ولا مقاطعة قصة، وإن أُغلقت القصص قبل الموعد يُلغى
 * التجهيز في الخطّاف.
 */
export function storyAdPrefetchDue(input: {
  settings: AdsSettings | null | undefined;
  groupsSinceAd: number;
}): boolean {
  if (!activePlacementSettings(input.settings, 'stories')) return false;
  if (remainingToday(input.settings, 'stories') <= 0) return false;
  const groups = Math.max(0, Math.trunc(input.groupsSinceAd));
  if (groups <= 0) return false;
  // ليس مستحقاً بعد، لكنه يصير مستحقاً بالمجموعة القادمة.
  return !storyAdDue(input) && storyAdDue({ ...input, groupsSinceAd: groups + 1 });
}

/** قرار الموافقة المحفوظة: `granted` تسمح بالتجهيز بلا سؤال جديد. */
export type AdPreloadConsent = 'granted' | 'denied' | 'failed' | null;

export interface StoryAdPreload {
  /** يجهّز إعلان الانتقال مرة واحدة؛ لا يجبر نموذج موافقة ولا يعرض شيئاً. */
  prepare(): Promise<boolean>;
  /** هل هناك إعلان انتقال مجهَّز صالح لهذه الوحدة؟ */
  prepared(unit: string): boolean;
  /** يستهلك التجهيز مرة واحدة عند العرض، فلا تجهيز يُستخدم مرتين. */
  consume(unit: string): boolean;
  /** يُلغي التجهيز (إغلاق عارض القصص) بلا عرض ولا إغلاق إعلان. */
  clear(): void;
}

/**
 * حالة تجهيز إعلان الانتقال — نقي بلا SDK (التحميل يُحقن).
 *
 * - الموافقة المحفوظة شرط: بلا `granted` لا تحميل إطلاقاً، فلا نموذج UMP وسط
 *   القصص ولا مقاطعة للمستخدم.
 * - واحدة في المرة: نداء أثناء تحميل جارٍ ينتظره ولا يبدأ تحميلاً ثانياً.
 * - صلاحية محدودة (`ttlMs`): إعلان مجهَّز قديم لا يُستهلك، فيُعاد تحميل أو
 *   يُعرض من المسار العادي (`prepare` ثم `show` في نفس الطلب).
 * - `clear` أثناء التحميل يُبطل نتيجته (جيل): لا تجهيز بعد إغلاق القصص.
 */
export function createStoryAdPreload(input: {
  consent: () => AdPreloadConsent;
  /** الوحدة الحالية من بيئة البناء (فارغة = لا تجهيز). */
  unit: () => string;
  prepareAd: (unit: string) => Promise<void>;
  now?: () => number;
  ttlMs?: number;
}): StoryAdPreload {
  const now = input.now ?? Date.now;
  const ttl = Number.isFinite(input.ttlMs) ? Math.max(0, Number(input.ttlMs)) : 5 * 60 * 1000;
  let preparedUnit = '';
  let preparedAt = 0;
  let generation = 0;
  let inFlight: Promise<boolean> | null = null;

  const fresh = (unit: string): boolean => (
    preparedUnit === unit && now() - preparedAt < ttl
  );

  return {
    prepare(): Promise<boolean> {
      if (input.consent() !== 'granted') return Promise.resolve(false);
      const unit = input.unit().trim();
      if (!unit) return Promise.resolve(false);
      // مجهَّز وصالح: لا تحميل ثانٍ.
      if (fresh(unit)) return Promise.resolve(true);
      if (inFlight) return inFlight;
      const startedAt = generation;
      inFlight = (async (): Promise<boolean> => {
        try {
          await input.prepareAd(unit);
        } catch {
          // فشل التحميل لا يُعلن تجهيزاً ولا يُسقط مسار العرض العادي.
          return false;
        }
        // أُغلق العارض أثناء التحميل: النتيجة تُهمل.
        if (startedAt !== generation) return false;
        preparedUnit = unit;
        preparedAt = now();
        return true;
      })().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
    prepared(unit: string): boolean {
      return fresh(typeof unit === 'string' ? unit.trim() : '');
    },
    consume(unit: string): boolean {
      const wanted = typeof unit === 'string' ? unit.trim() : '';
      if (!wanted || !fresh(wanted)) return false;
      preparedUnit = '';
      preparedAt = 0;
      return true;
    },
    clear(): void {
      generation += 1;
      preparedUnit = '';
      preparedAt = 0;
    },
  };
}

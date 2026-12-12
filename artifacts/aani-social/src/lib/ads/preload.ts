/**
 * تجهيز الإعلانات المسبق — محدود وآمن، نقي بلا SDK ولا شبكة.
 *
 * - سقف تزامن واحد (`AD_PRELOAD_CONCURRENCY = 2` = سقف مديرَي التدفق في
 *   الإضافة)، فلا تُحمَّل إعلانات كثيرة دفعة واحدة.
 * - مفتاح منطقي ثابت لكل موضع: طلب ثانٍ للمفتاح نفسه ينتظر الطلب الجاري ولا
 *   يبدأ تحميلاً ثانياً.
 * - `drop` يُسوّي وعد المفتاح بـnull. مهمة لم تبدأ: لا تُشغَّل أبداً ويُلغى
 *   دورها. ومهمة بدأت: يُحرَّر مقعدها فوراً، ونتيجتها المتأخرة تُهمل.
 * - `reset` يسوّي كل الوعود (منتظرة وجارية) ويمنع المهام القديمة من لمس
 *   الطابور الجديد؛ ومقاعد المهام الجارية تبقى محجوزة حتى تنتهي فعلاً، فلا
 *   يتجاوز عدد التحميلات الحقيقية السقف بعد `reset`.
 * - `createStoryAdPreload.clear()` يفصل `inFlight` القديم عن الحالة الجديدة،
 *   فيبدأ تجهيز جديد فور إعادة فتح القصص، ولا يفسد التحميل القديم حالته.
 */
import { activePlacementSettings, remainingToday, storyAdDue } from './rules';
import type { AdsSettings } from './types';

export const AD_PRELOAD_CONCURRENCY = 2;
export const AD_PRELOAD_MARGIN_PX = 600;

export interface AdRect {
  top: number;
  bottom: number;
}

export interface AdViewport {
  height: number;
}

/** هل الشريحة قريبة من نافذة العرض (داخلها أو على مسافة الهامش)؟ */
export function adWithinPreloadRange(
  rect: AdRect | null | undefined,
  viewport: AdViewport | null | undefined,
  margin: number = AD_PRELOAD_MARGIN_PX,
): boolean {
  if (!rect || !viewport) return false;
  if (!Number.isFinite(rect.top) || !Number.isFinite(rect.bottom)) return false;
  if (!Number.isFinite(viewport.height) || viewport.height <= 0) return false;
  const gap = Number.isFinite(margin) ? Math.max(0, margin) : AD_PRELOAD_MARGIN_PX;
  // حدود صارمة: شريحة تبدأ عند حافة النافذة تماماً ليست داخلة.
  return rect.bottom > -gap && rect.top < viewport.height + gap;
}

export interface AdPreloadQueue {
  /** قيمة المهمة عند نجاحها، أو null (تكرار/إلغاء/فشل)؛ لا يبقى وعد معلّقاً. */
  prepare<T>(key: string, run: () => Promise<T>): Promise<T | null>;
  has(key: string): boolean;
  size(): number;
  running(): number;
  /** يُسقط مفتاحاً: وعده يُسوّى null، ومقعد مهمته الجارية يُحرَّر فوراً. */
  drop(key: string): void;
  /** يُفرّغ الطابور: كل وعد يُسوّى null، والمهام القديمة لا تمسّ الجديد. */
  reset(): void;
}

interface PreloadEntry {
  run: () => Promise<unknown>;
  promise: Promise<unknown>;
  settle: (value: unknown) => void;
  started: boolean;
  settled: boolean;
  /** هل أُعيد مقعد التزامن؟ يمنع تحريره مرتين. */
  released: boolean;
}

export function createAdPreloadQueue(
  limit: number = AD_PRELOAD_CONCURRENCY,
): AdPreloadQueue {
  const cap = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : AD_PRELOAD_CONCURRENCY;
  const entries = new Map<string, PreloadEntry>();
  const waiting: string[] = [];
  let running = 0;

  const settleOnce = (entry: PreloadEntry, value: unknown): void => {
    if (entry.settled) return;
    entry.settled = true;
    entry.settle(value);
  };

  /** يُعيد المقعد مرة واحدة: لا نقصان مزدوج ولا تجاوز للسقف. */
  const releaseSeat = (entry: PreloadEntry): void => {
    if (entry.released) return;
    entry.released = true;
    running = Math.max(0, running - 1);
    releaseNext();
  };

  function start(key: string, entry: PreloadEntry): void {
    if (entry.started || entry.settled || entries.get(key) !== entry) return;
    entry.started = true;
    running += 1;
    Promise.resolve()
      .then(entry.run)
      .then(
        (value) => finish(key, entry, value),
        () => finish(key, entry, null),
      );
  }

  const releaseNext = (): void => {
    while (running < cap && waiting.length > 0) {
      const key = waiting.shift();
      if (!key) return;
      const entry = entries.get(key);
      if (!entry || entry.started || entry.settled) continue;
      start(key, entry);
    }
  };

  function finish(key: string, entry: PreloadEntry, value: unknown): void {
    settleOnce(entry, value);
    // مهمة قديمة (أُسقطت أو أُفرّغ الطابور) لا تمسّ مدخلاً أحدث بالمفتاح نفسه.
    if (entries.get(key) === entry) entries.delete(key);
    releaseSeat(entry);
  }

  return {
    prepare<T>(key: string, run: () => Promise<T>): Promise<T | null> {
      const trimmed = typeof key === 'string' ? key.trim() : '';
      if (!trimmed) return Promise.resolve(null);
      const existing = entries.get(trimmed);
      if (existing && !existing.settled) return existing.promise as Promise<T | null>;

      let resolveEntry: (value: unknown) => void = () => undefined;
      const promise = new Promise<unknown>((resolve) => {
        resolveEntry = resolve;
      });
      const entry: PreloadEntry = {
        run: () => run(),
        promise,
        settle: (value) => resolveEntry(value),
        started: false,
        settled: false,
        released: false,
      };
      entries.set(trimmed, entry);
      if (running < cap) start(trimmed, entry);
      else waiting.push(trimmed);
      return promise as Promise<T | null>;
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
      const trimmed = typeof key === 'string' ? key.trim() : '';
      const entry = entries.get(trimmed);
      if (!entry) return;
      entries.delete(trimmed);
      const index = waiting.indexOf(trimmed);
      if (index >= 0) waiting.splice(index, 1);
      settleOnce(entry, null);
      // مهمة بدأت فعلاً: يُحرَّر مقعدها الآن فلا تحتجزه، ونتيجتها المتأخرة تُهمل.
      if (entry.started) releaseSeat(entry);
    },
    reset(): void {
      const all = [...entries.values()];
      entries.clear();
      waiting.length = 0;
      // كل وعد يُسوّى الآن، وأي مهمة قديمة لا تجد مدخلها فتُهمل نتيجتها.
      for (const entry of all) settleOnce(entry, null);
    },
  };
}

/**
 * هل يُجهَّز إعلان الانتقال مسبقاً الآن؟ قبل موعد الاستحقاق بمجموعة واحدة،
 * وبقواعد التكرار والسقف نفسها (`storyAdDue`)، فلا عرض مبكر.
 */
export function storyAdPrefetchDue(input: {
  settings: AdsSettings | null | undefined;
  groupsSinceAd: number;
}): boolean {
  if (!activePlacementSettings(input.settings, 'stories')) return false;
  if (remainingToday(input.settings, 'stories') <= 0) return false;
  const groups = Math.max(0, Math.trunc(input.groupsSinceAd));
  if (groups <= 0) return false;
  return !storyAdDue(input) && storyAdDue({ ...input, groupsSinceAd: groups + 1 });
}

/** قرار الموافقة المحفوظة: `granted` وحدها تسمح بالتجهيز بلا سؤال جديد. */
export type AdPreloadConsent = 'granted' | 'denied' | 'failed' | null;

export interface StoryAdPreload {
  /** يجهّز إعلان الانتقال مرة واحدة، بلا نموذج موافقة وبلا عرض. */
  prepare(): Promise<boolean>;
  prepared(unit: string): boolean;
  /** يستهلك التجهيز مرة واحدة عند العرض فقط. */
  consume(unit: string): boolean;
  /** يُلغي التجهيز ويفصل أي تحميل جارٍ (إغلاق عارض القصص). */
  clear(): void;
}

/**
 * حالة تجهيز إعلان الانتقال — نقي بلا SDK (التحميل يُحقن).
 *
 * - الموافقة **المحفوظة** شرط: بلا `granted` لا تحميل، فلا نموذج UMP وسط
 *   القصص ولا مقاطعة.
 * - واحدة في المرة: نداء أثناء تحميل ينتظره ولا يبدأ ثانياً.
 * - `clear` يفصل التحميل الجاري (رمز الجيل): إعادة فتح القصص تبدأ تجهيزاً
 *   جديداً فوراً، ولا يستطيع التحميل القديم تغيير الحالة الجديدة.
 * - صلاحية `ttlMs`: إعلان قديم لا يُستهلك، فيُعرض من المسار العادي.
 */
export function createStoryAdPreload(input: {
  consent: () => AdPreloadConsent;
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
  let inFlightToken: object | null = null;

  const fresh = (unit: string): boolean => (
    unit !== '' && preparedUnit === unit && now() - preparedAt < ttl
  );

  const runPrepare = (unit: string, startedAt: number, token: object): Promise<boolean> => {
    const attempt = (async (): Promise<boolean> => {
      try {
        await input.prepareAd(unit);
      } catch {
        return false;
      }
      // أُغلق العارض (clear) أثناء التحميل: النتيجة تُهمل ولا تُكتب.
      if (startedAt !== generation) return false;
      preparedUnit = unit;
      preparedAt = now();
      return true;
    })();
    const tracked = attempt.finally(() => {
      // finally لتحميل قديم لا يفصل تحميلاً أحدث.
      if (inFlightToken === token) {
        inFlight = null;
        inFlightToken = null;
      }
    });
    inFlight = tracked;
    inFlightToken = token;
    return tracked;
  };

  return {
    prepare(): Promise<boolean> {
      if (input.consent() !== 'granted') return Promise.resolve(false);
      const unit = input.unit().trim();
      if (!unit) return Promise.resolve(false);
      if (fresh(unit)) return Promise.resolve(true);
      if (inFlight) return inFlight;
      return runPrepare(unit, generation, {});
    },
    prepared(unit: string): boolean {
      return fresh(typeof unit === 'string' ? unit.trim() : '');
    },
    consume(unit: string): boolean {
      const wanted = typeof unit === 'string' ? unit.trim() : '';
      if (!fresh(wanted)) return false;
      preparedUnit = '';
      preparedAt = 0;
      return true;
    },
    clear(): void {
      generation += 1;
      preparedUnit = '';
      preparedAt = 0;
      // فصل التحميل الجاري: تجهيز جديد يبدأ فوراً، ونتيجة القديم تُهمل أعلاه.
      inFlight = null;
      inFlightToken = null;
    },
  };
}

/**
 * اختبار مدير NativeAdFeed المشترك — نقي بلا Capacitor وبلا شبكة.
 *
 * يثبت:
 *  1. الويب أو غياب واجهة الإضافة → `unsupported`، وبلا وحدة → `no_provider`.
 *  2. فشل `create` → `error` بلا مدير ولا إرفاق، وإعادة المحاولة تعمل.
 *  3. **إنشاء واحد لكل تدفق**: خمسة طلبات متزامنة تنتظر وعد الإنشاء نفسه،
 *     وتتشارك المدير نفسه، ولا يُدمَّر إلا بعد تحرير آخر مرجع، مرة واحدة.
 *  4. مفتاح شريحة ثابت وفريد: شرائح متعددة تُرفق وتُفصل بمفاتيحها.
 *  5. حدث `nativeAdImpression` يُقبل بتدفق الشريحة ومفتاحها فقط.
 *  6. `nativeAdFailedToLoad` يُبلَّغ لشريحته وحدها، و`nativeAdPaid` إيراد فقط.
 *  7. فشل تسجيل مستمع أساسي (الظهور أو الفشل) يجعل المدير غير صالح: لا
 *     إرفاق، وتُزال المستمعات الجزئية، ويُدمَّر المقبض، وتُعاد المحاولة.
 *  8. تغطية النوافذ: إنشاء ونافذة مفتوحة ⇒ إيقاف مكتمل قبل الإرفاق، وفتح/
 *     إغلاق متداخل ⇒ إيقاف واستئناف مرة واحدة، وبلا مدير إضافي.
 *  9. متتبع الحجز: لا تأكيد بلا حدث، ولا تأكيد بعد التحرير أو انتهاء الصلاحية.
 * 10. فشل `handle.pause()` لا يُعدّ إيقافاً: لا إرفاق ولا استئناف حتى تنجح
 *     محاولة تالية، ويُسجَّل الخطأ ولا يُبتلع.
 * 11. سباق الإغلاق أثناء الإخفاء: إغلاق آخر نافذة و`handle.pause()` جارٍ لا
 *     يستدعي `handle.resume()` قبل اكتماله، ويُعاد فحص النوافذ بعده، فلا
 *     استئناف مبكر ولا مكرر — بنجاح الإخفاء أو بفشله أو بنافذة ثانية.
 * 12. مهلة التحميل: إن لم يصل `nativeAdLoaded` ولا `nativeAdFailedToLoad`
 *     تُحسم الشريحة بفشل مرة واحدة، ويُحرَّر مقعد الطابور فتستمر المهمة التالية.
 * 13. فصل المكوّن أو تدمير المدير أثناء تحميل معلّق: لا يُحرَّر المقعد قبل
 *     نهاية التحميل (فلا تجاوز للسقف)، والمهلة الآمنة تحسم الوعد وتُحرِّره.
 * 14. تدمير المدير وعملية أصلية جارية على المقبض (`detach`/`reload`، وفصل
 *     إرفاق ملغى): لا يُهدم المقبض تحتها ولو انتهت مهلة التحميل، ويُهدم مرة
 *     واحدة عند نهايتها بلا تكرار ولا عملية بعد التدمير.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  acquireNativeFeedManager,
  createDocumentOverlayState,
  createNativeFeedImpressionTracker,
  createNativeFeedManager,
  destroyNativeFeedManagers,
  isOpenOverlayElement,
  type NativeFeedApi,
  type NativeFeedLoadOutcome,
  type NativeFeedManager,
  type NativeFeedOverlayState,
  type NativeFeedReservation,
  type NativeFeedSessionHandle,
} from './nativeFeed';
import { createAdPreloadQueue } from './preload';
import { AD_RESERVATION_TTL_MS } from './types';

type Listener = (event: unknown) => void;

function createFakeApi(options: {
  createFailures?: number;
  failEvents?: string[];
  /** أحداث تفشل مرة واحدة فقط (ثم ينجح تسجيلها في الإنشاء التالي). */
  failEventsOnce?: string[];
  /** حدث يُعلَّق تسجيله حتى يُحرَّر: مهلة التجهيز تُحسم قبله. */
  hangEvents?: string[];
  /** إرفاق أصلي معلّق حتى يُحرَّر: التدمير لا يهدم المقبض تحته. */
  attachHangs?: boolean;
  /** فصل أصلي معلّق حتى يُحرَّر: التدمير لا يهدم المقبض تحته. */
  detachHangs?: boolean;
  /** إعادة تحميل أصلية معلّقة حتى تُحرَّر: التدمير لا يهدم المقبض تحتها. */
  reloadHangs?: boolean;
  /** تدمير أصلي معلّق حتى يُحرَّر: لا يُحرَّر مقعد الجلسة إلا بعده. */
  destroyHangs?: boolean;
  /** عدد محاولات destroy التي ترفض (مرة أو أكثر): المقعد يبقى محجوزاً. */
  destroyFailures?: number;
  /** أخطاء مخصّصة لسجلات الفشل (اختبار تنقية القيم الحساسة). */
  pauseError?: unknown;
  resumeError?: unknown;
  invalidateError?: unknown;
  destroyError?: unknown;
  /** إنشاء أصلي معلّق مرة واحدة حتى يُحرَّر: مهلة التجهيز تُحسم قبله. */
  createHangs?: boolean;
} = {}) {
  const calls: string[] = [];
  const listeners = new Map<string, Listener[]>();
  const listenersRemoved: string[] = [];
  const failOnce = new Set(options.failEventsOnce ?? []);
  let createCalls = 0;
  let createFailures = options.createFailures ?? 0;
  let destroyCalls = 0;
  let destroyFailures = options.destroyFailures ?? 0;
  let pauseBlocked = false;
  let pauseFails = false;
  let releasePause: ((failed: boolean) => void) | null = null;
  let releaseHang: (() => void) | null = null;
  let releaseAttach: (() => void) | null = null;
  let releaseDetach: (() => void) | null = null;
  let releaseReload: (() => void) | null = null;
  let releaseDestroy: (() => void) | null = null;
  let hangUsed = false;
  let createHangUsed = false;
  let pendingCreate: {
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null = null;

  const handle: NativeFeedSessionHandle = {
    attach(slotKey, element) {
      calls.push(`attach:${slotKey}:${element === null ? 'null' : 'element'}`);
      // إرفاق أصلي معلّق: يُحرَّر بالاختبار، فالتدمير لا يهدم المقبض تحته.
      if (options.attachHangs) {
        return new Promise<void>((resolve) => {
          releaseAttach = () => {
            calls.push(`attached:${slotKey}`);
            resolve();
          };
        });
      }
      return undefined;
    },
    detach(element) {
      calls.push(`detach:${element === null ? 'null' : 'element'}`);
      // فصل أصلي معلّق: يُحرَّر بالاختبار، فالتدمير لا يهدم المقبض تحته.
      if (options.detachHangs) {
        return new Promise<void>((resolve) => {
          releaseDetach = () => {
            calls.push('detached');
            resolve();
          };
        });
      }
      return undefined;
    },
    async reload(slotKey) {
      calls.push(`reload:${slotKey}`);
      // إعادة تحميل أصلية معلّقة: تُحرَّر بالاختبار، فالتدمير ينتظرها.
      if (options.reloadHangs) {
        await new Promise<void>((resolve) => {
          releaseReload = () => {
            calls.push('reloaded');
            resolve();
          };
        });
      }
    },
    async addListener(event, listener) {
      calls.push(`listen:${event}`);
      if (options.failEvents?.includes(event)) throw new Error(`listen:${event}`);
      if (failOnce.delete(event)) throw new Error(`listen:${event}`);
      /** إزالة حقيقية: المستمع يزول من الجلسة أيضاً، لا يُسجَّل الإزالة فقط. */
      const remove = async (): Promise<void> => {
        const current = listeners.get(event) ?? [];
        const index = current.indexOf(listener as Listener);
        if (index >= 0) current.splice(index, 1);
        listenersRemoved.push(event);
        calls.push(`remove:${event}`);
      };
      // تسجيل معلّق: لا يُحسم حتى يُحرَّر، فمهلة التجهيز تُنهي الإرفاق أولاً.
      if (options.hangEvents?.includes(event) && !hangUsed) {
        hangUsed = true;
        return new Promise((resolve) => {
          releaseHang = () => {
            calls.push(`released:${event}`);
            const list = listeners.get(event) ?? [];
            list.push(listener as Listener);
            listeners.set(event, list);
            resolve({ remove });
          };
        });
      }
      const list = listeners.get(event) ?? [];
      list.push(listener as Listener);
      listeners.set(event, list);
      return { remove };
    },
    async pause() {
      calls.push('pause:start');
      if (pauseFails) {
        calls.push('pause:fail');
        throw options.pauseError ?? new Error('pause failed');
      }
      if (!pauseBlocked) {
        calls.push('pause:end');
        return;
      }
      const failed = await new Promise<boolean>((resolve) => {
        releasePause = resolve;
      });
      // حسم الإخفاء الجاري: نجاح (pause:end) أو رفض (pause:fail).
      if (failed) {
        calls.push('pause:fail');
        throw options.pauseError ?? new Error('pause failed');
      }
      calls.push('pause:end');
    },
    resume() {
      calls.push('resume');
      if (options.resumeError !== undefined) throw options.resumeError;
    },
    invalidateLayout: options.invalidateError !== undefined
      ? async () => {
        calls.push('invalidateLayout');
        throw options.invalidateError;
      }
      : undefined,
    async destroy() {
      destroyCalls += 1;
      calls.push('destroy');
      // تدمير أصلي معلّق: يُحرَّر بالاختبار، فلا يُحرَّر مقعد الجلسة قبله.
      if (options.destroyHangs) {
        await new Promise<void>((resolve) => {
          releaseDestroy = () => {
            calls.push('destroyed');
            resolve();
          };
        });
      }
      // رفض التدمير الأصلي: لا يُحرَّر مقعد الجلسة، فيبقى محجوزاً حتى النجاح.
      if (destroyFailures > 0) {
        destroyFailures -= 1;
        calls.push('destroy:fail');
        throw options.destroyError ?? new Error('destroy failed');
      }
    },
  };

  const api: NativeFeedApi = {
    create(createOptions) {
      createCalls += 1;
      calls.push(`create:${createOptions.adId}:${createOptions.feedId}:${String(createOptions.template)}`);
      if (createFailures > 0) {
        createFailures -= 1;
        return Promise.reject(new Error('create'));
      }
      // إنشاء معلّق مرة واحدة: لا يُحسم حتى يطلقه الاختبار (اختبار مهلة الإنشاء).
      if (options.createHangs && !createHangUsed) {
        createHangUsed = true;
        return new Promise<NativeFeedSessionHandle>((resolve, reject) => {
          pendingCreate = {
            resolve: () => {
              pendingCreate = null;
              resolve(handle);
            },
            reject: (error) => {
              pendingCreate = null;
              reject(error);
            },
          };
        });
      }
      return Promise.resolve(handle);
    },
    mediumTemplate: 'Medium',
  };

  return {
    api,
    session: handle,
    calls,
    listenersRemoved,
    createCalls: () => createCalls,
    destroyCalls: () => destroyCalls,
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
    },
    listenerCount: (event: string) => (listeners.get(event) ?? []).length,
    /** يحل الإنشاء المعلّق بمقبض الجلسة نفسه. */
    resolveCreate() {
      const pending = pendingCreate;
      if (!pending) return false;
      pending.resolve();
      return true;
    },
    /** يرفض الإنشاء المعلّق: لم يُنشأ مقبض فلا destroy له. */
    rejectCreate(error: unknown = new Error('create')) {
      const pending = pendingCreate;
      if (!pending) return false;
      pending.reject(error);
      return true;
    },
    /** هل ما زال الإنشاء المعلّق ينتظر الحسم؟ */
    createPending: () => pendingCreate !== null,
    blockPause() {
      pauseBlocked = true;
    },
    /** يفشل `handle.pause()` ما دام مفعّلاً (لفحص منع الإعلان وعدم الابتلاع). */
    setPauseFails(next: boolean) {
      pauseFails = next;
    },
    finishPause(failed = false) {
      pauseBlocked = false;
      const finish = releasePause;
      releasePause = null;
      finish?.(failed);
    },
    /** يُحرّر تسجيل المستمع المعلّق: النتيجة المتأخرة تُهمل ولا ترفق. */
    releaseHang() {
      const run = releaseHang;
      releaseHang = null;
      run?.();
    },
    /** يُحرّر إرفاقاً أصلياً معلّقاً: التدمير المؤجَّل يُقيَّم بعده. */
    releaseAttach() {
      const run = releaseAttach;
      releaseAttach = null;
      run?.();
    },
    /** يُحرّر فصلاً أصلياً معلّقاً: التدمير المؤجَّل يُقيَّم بعده. */
    releaseDetach() {
      const run = releaseDetach;
      releaseDetach = null;
      run?.();
    },
    /** يُحرّر إعادة تحميل أصلية معلّقة: التدمير المؤجَّل يُقيَّم بعدها. */
    releaseReload() {
      const run = releaseReload;
      releaseReload = null;
      run?.();
    },
    /** يُحرّر تدميراً أصلياً معلّقاً: عندها فقط يُحرَّر مقعد الجلسة. */
    releaseDestroy() {
      const run = releaseDestroy;
      releaseDestroy = null;
      run?.();
    },
  };
}

/** مصدر تغطية قابل للتحكم: يدفع الحالة إلى المشتركين كما تفعل الصفحة. */
function createOverlay(initial = false) {
  let open = initial;
  const listeners = new Set<(open: boolean) => void>();
  const overlay: NativeFeedOverlayState = {
    open: () => open,
    watch(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    overlay,
    set(next: boolean) {
      open = next;
      for (const listener of [...listeners]) listener(next);
    },
    watchers: () => listeners.size,
  };
}

const element = { id: 'native-slot' };

/** يدع الميكروتاسكات (وعد مؤجل، finally، then) تكتمل قبل الفحص. */
function tick(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** انتظار حقيقي بالمللي ثانية: مهل المدير تُقاس بالزمن الفعلي لا بالميكروتاسكات. */
function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * يدع كل سلاسل الميكروتاسكات المعلّقة تكتمل دون انتظار زمني: دورة الحدث
 * (setImmediate) لا تُلتقطها مؤقتات `setTimeout` الوهمية، فلا حاجة إلى `wait`.
 */
function flushMicrotasks(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

/**
 * سجل زمني مقتصر على الأحداث المهمة: يثبت الترتيب لا العدد وحده
 * (`pause:start` ← `pause:end`/`pause:fail` ← `resume` ← `attach`).
 */
function trace(calls: string[], names: string[]): string[] {
  return calls.filter((call) => names.includes(call));
}

/** مدير واحد لتدفق اختباري، مع تنظيف مضمون بعد الاختبار. */
async function withManager(
  feedId: string,
  run: (input: {
    manager: NativeFeedManager;
    fake: ReturnType<typeof createFakeApi>;
  }) => Promise<void>,
  options: {
    failCreate?: boolean;
    failEvents?: string[];
    /** حدث يُعلَّق تسجيله (اختبار مهلة التجهيز). */
    hangEvents?: string[];
    overlay?: NativeFeedOverlayState;
    /** مهلة التحميل بالمللي ثانية (اختبار المهلة والفصل أثناء التحميل). */
    loadTimeoutMs?: number;
    /** مهلة التجهيز قبل الإرفاق (اختبار تعليق ensureReady/pause). */
    prepareTimeoutMs?: number;
  } = {},
): Promise<void> {
  const fake = createFakeApi({
    createFailures: options.failCreate ? 1 : 0,
    failEvents: options.failEvents,
    hangEvents: options.hangEvents,
  });
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
    overlay: options.overlay,
    loadTimeoutMs: options.loadTimeoutMs,
    prepareTimeoutMs: options.prepareTimeoutMs,
  });
  try {
    if (!acquired.ok) throw new Error(`manager was not acquired: ${acquired.reason}`);
    await run({ manager: acquired.manager, fake });
  } finally {
    if (acquired.ok) {
      await acquired.manager.destroy();
      acquired.release();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    await destroyNativeFeedManagers();
  }
}

test('على الويب (بلا واجهة إضافة) لا مدير Native: unsupported', async () => {
  const result = await acquireNativeFeedManager({
    api: null,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-test-unsupported',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'unsupported');
});

test('بلا وحدة إعلان: no_provider بلا create', async () => {
  const fake = createFakeApi();
  const result = await acquireNativeFeedManager({
    api: fake.api,
    unitId: '   ',
    feedId: 'aani-test-no-provider',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'no_provider');
  assert.deepEqual(fake.calls, [], 'طُلب مدير بلا وحدة');
});

test('فشل create يعيد error ثم تُعاد المحاولة بإنشاء جديد', async () => {
  const feedId = 'aani-test-create-retry';
  const fake = createFakeApi({ createFailures: 1 });
  const first = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(first.ok, false);
  assert.equal(first.ok === false ? first.reason : null, 'error');
  assert.equal(fake.createCalls(), 1);
  assert.equal(fake.calls.some((call) => call.startsWith('attach:')), false);

  // الفشل أُزيل من الخريطة: المحاولة التالية تنشئ مديراً جديداً وتنجح.
  const second = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(second.ok, true);
  assert.equal(fake.createCalls(), 2);

  if (second.ok) {
    await second.manager.attach('slot-retry', element);
    assert.equal(second.manager.attached(), 1);
    await second.manager.destroy();
    second.release();
  }
  await destroyNativeFeedManagers();
});

test('خمسة طلبات متزامنة: إنشاء واحد، المدير نفسه، وتدمير مع آخر مرجع', async () => {
  const feedId = 'aani-test-concurrent';
  const fake = createFakeApi();
  const results = await Promise.all(Array.from({ length: 5 }, () => (
    acquireNativeFeedManager({ api: fake.api, unitId: 'ca-app-pub-1/2', feedId })
  )));

  assert.equal(fake.createCalls(), 1, 'أُنشئ أكثر من مدير لطلبات متزامنة');
  const managers = results.map((result) => (result.ok ? result.manager : null));
  assert.equal(managers.every((manager) => manager === managers[0]), true, 'مدراء مختلفون');
  const first = results[0];
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.manager.feedId, feedId);

  // تحرير أربعة مراجع لا يدمّر المدير.
  for (const result of results.slice(0, 4)) {
    if (result.ok) result.release();
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 0, 'دُمّر المدير وبطاقة ما زالت تستخدمه');

  // المرجع الأخير يدمّره مرة واحدة.
  const last = results[4];
  if (last.ok) last.release();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 1, 'المدير لم يُدمَّر مع آخر مرجع');
  await destroyNativeFeedManagers();
});

test('تحرير مستهلك مرتين لا يدمّر المدير ولا يمسّ مستهلكاً آخر', async () => {
  const feedId = 'aani-test-release-idempotent';
  const fake = createFakeApi();
  const first = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  const second = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(fake.createCalls(), 1, 'مديران لتدفق واحد');
  assert.equal(first.manager, second.manager);

  // تحرير المستهلك الأول ثلاث مرات: مرة واحدة فقط تُحتسب.
  first.release();
  first.release();
  first.release();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 0, 'دُمّر المدير ومستهلك آخر يستخدمه');

  // المدير ما زال صالحاً للمستهلك الثاني.
  assert.equal(await second.manager.attach('slot-b', element), true);
  assert.equal(second.manager.attached(), 1);

  // تحرير المستهلك الثاني مرة واحدة: تدمير واحد فقط.
  second.release();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 1, 'المدير لم يُدمَّر مع آخر مرجع');

  // تحرير لاحق من أي مستهلك لا يدمّر مرة ثانية.
  second.release();
  first.release();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد آخر مرجع');
  await destroyNativeFeedManagers();
});

test('تكرار تحرير المرجع لا يجعل العدّاد سالباً ولا يمنع إنشاءً جديداً', async () => {
  const feedId = 'aani-test-release-counter';
  const fake = createFakeApi();
  const first = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;

  // تحرير المرجع نفسه مرتين: الأولى تُدمّر، والثانية لا تنقص العدّاد تحت الصفر.
  first.release();
  first.release();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 1);

  // العدّاد صفر لا سالب: الحصول التالي ينشئ مديراً جديداً ويعمل.
  const second = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(second.ok, true);
  assert.equal(fake.createCalls(), 2, 'العدّاد السالب منع الإنشاء الجديد');
  if (!second.ok) return;
  assert.equal(await second.manager.attach('slot-new', element), true);
  assert.equal(second.manager.attached(), 1);

  // مستهلك ثالث على المدير الجديد: تحرير الثاني لا يدمّره.
  const third = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(third.ok, true);
  second.release();
  second.release();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(fake.destroyCalls(), 1, 'دُمّر المدير الجديد ومستهلك آخر يستخدمه');
  if (third.ok) {
    third.release();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  assert.equal(fake.destroyCalls(), 2, 'المدير الجديد لم يُدمَّر مع آخر مرجع');
  await destroyNativeFeedManagers();
});

test('مفاتيح شرائح فريدة: إرفاق وفصل كل شريحة بمفتاحها', async () => {
  await withManager('aani-test-slots', async ({ manager, fake }) => {
    assert.equal(await manager.attach('slot-a', { id: 'a' }), true);
    assert.equal(await manager.attach('slot-b', { id: 'b' }), true);
    assert.equal(manager.attached(), 2);
    assert.ok(fake.calls.includes('attach:slot-a:element'));
    assert.ok(fake.calls.includes('attach:slot-b:element'));

    await manager.detach('slot-a');
    assert.equal(manager.attached(), 1, 'فُصلت شريحة أخرى');

    await manager.detach('slot-b');
    assert.equal(manager.attached(), 0);
  });
});

test('حدث الظهور: التدفق والشريحة معاً فقط، ولا حدث لشريحة غير مرفقة', async () => {
  await withManager('aani-test-impression', async ({ manager, fake }) => {
    const impressions: string[] = [];
    const failures: string[] = [];
    await manager.attach('slot-a', { id: 'a' }, {
      onImpression: (event) => impressions.push(`${event.feedId}:${event.slotKey}`),
      onFailed: () => failures.push('slot-a'),
    });
    await manager.attach('slot-b', { id: 'b' }, {
      onImpression: (event) => impressions.push(`${event.feedId}:${event.slotKey}`),
    });
    assert.equal(fake.listenerCount('nativeAdImpression'), 1, 'مستمع واحد لكل مدير');

    // حدث ناقص الهوية أو لتدفق آخر أو لشريحة غير مرفقة: لا يُحتسب.
    fake.emit('nativeAdImpression', { slotKey: 'slot-a' });
    fake.emit('nativeAdImpression', { feedId: 'aani-test-impression' });
    fake.emit('nativeAdImpression', { feedId: 'aani-other', slotKey: 'slot-a' });
    fake.emit('nativeAdImpression', {
      feedId: 'aani-test-impression',
      slotKey: 'slot-missing',
    });
    assert.deepEqual(impressions, []);

    fake.emit('nativeAdImpression', {
      feedId: 'aani-test-impression',
      slotKey: 'slot-b',
    });
    assert.deepEqual(impressions, ['aani-test-impression:slot-b']);
    assert.deepEqual(failures, [], 'فشل بلا فشل تحميل');
  });
});

test('فشل التحميل والدفع: كل حدث لشريحته وحدها', async () => {
  await withManager('aani-test-failed', async ({ manager, fake }) => {
    const failed: string[] = [];
    const paid: string[] = [];
    await manager.attach('slot-a', { id: 'a' }, {
      onFailed: () => failed.push('slot-a'),
      onPaid: (event) => paid.push(`${event.valueMicros ?? 0}`),
    });
    await manager.attach('slot-b', { id: 'b' }, {
      onFailed: () => failed.push('slot-b'),
    });
    assert.equal(fake.listenerCount('nativeAdFailedToLoad'), 1, 'مستمعان لفشل التحميل');

    fake.emit('nativeAdFailedToLoad', {
      feedId: 'aani-test-failed',
      slotKey: 'slot-b',
    });
    assert.deepEqual(failed, ['slot-b'], 'فشل شريحة أُبلغ عن شريحة أخرى');

    fake.emit('nativeAdFailedToLoad', {
      feedId: 'aani-other',
      slotKey: 'slot-a',
    });
    fake.emit('nativeAdFailedToLoad', { slotKey: 'slot-a' });
    assert.deepEqual(failed, ['slot-b'], 'فشل بلا هوية أو لتدفق آخر');

    fake.emit('nativeAdFailedToLoad', {
      feedId: 'aani-test-failed',
      slotKey: 'slot-a',
    });
    assert.deepEqual(failed, ['slot-b', 'slot-a']);

    // الدفع إيراد فقط: لا يظهر ظهوراً ولا فشلاً.
    fake.emit('nativeAdPaid', {
      feedId: 'aani-test-failed',
      slotKey: 'slot-a',
      valueMicros: 1200,
    });
    assert.deepEqual(paid, ['1200']);
    assert.deepEqual(failed, ['slot-b', 'slot-a'], 'الدفع عُدّ فشلاً');
  });
});

test('إلغاء الشريحة: لا ظهور ولا إيراد متأخر، وبلا فصل أو مساس بشريحة أخرى', async () => {
  await withManager('aani-test-cancel-slot', async ({ manager, fake }) => {
    const impressions: string[] = [];
    const paid: string[] = [];
    assert.equal(await manager.attach('slot-a', { id: 'a' }, {
      onImpression: (event) => impressions.push(String(event.slotKey)),
      onPaid: (event) => paid.push(String(event.valueMicros ?? 0)),
    }), true);
    assert.equal(await manager.attach('slot-b', { id: 'b' }, {
      onImpression: (event) => impressions.push(`b:${String(event.slotKey)}`),
    }), true);

    // الشريحة النشطة تُبلَّغ بعد نهاية التحميل الطبيعي: الانتهاء ليس إلغاءً.
    fake.emit('nativeAdLoaded', { feedId: 'aani-test-cancel-slot', slotKey: 'slot-a' });
    fake.emit('nativeAdImpression', { feedId: 'aani-test-cancel-slot', slotKey: 'slot-a' });
    fake.emit('nativeAdPaid', {
      feedId: 'aani-test-cancel-slot',
      slotKey: 'slot-a',
      valueMicros: 1_200,
    });
    assert.deepEqual(impressions, ['slot-a'], 'ظهور نشط بعد نهاية التحميل لم يُبلَّغ');
    assert.deepEqual(paid, ['1200'], 'إيراد نشط لم يُبلَّغ');

    // الإلغاء بلا فصل: الشريحة تبقى مرفقة ولا يُفصل عنصرها.
    manager.cancel('slot-a');
    manager.cancel('slot-a');
    assert.equal(manager.attached(), 2, 'الإلغاء فصل الشريحة');
    assert.equal(
      fake.calls.includes('detach:element'),
      false,
      'الإلغاء فصل العنصر على الإضافة',
    );

    // أحداث ملغاة: لا ظهور ولا إيراد بعد الإلغاء.
    fake.emit('nativeAdImpression', { feedId: 'aani-test-cancel-slot', slotKey: 'slot-a' });
    fake.emit('nativeAdPaid', {
      feedId: 'aani-test-cancel-slot',
      slotKey: 'slot-a',
      valueMicros: 99,
    });
    assert.deepEqual(impressions, ['slot-a'], 'ظهور شريحة ملغاة مُرِّر');
    assert.deepEqual(paid, ['1200'], 'إيراد شريحة ملغاة مُرِّر');

    // شريحة أخرى لم تتأثر بإلغاء الأولى.
    fake.emit('nativeAdImpression', { feedId: 'aani-test-cancel-slot', slotKey: 'slot-b' });
    assert.deepEqual(impressions, ['slot-a', 'b:slot-b'], 'إلغاء شريحة أثّر في أخرى');

    // الفصل بعد الإلغاء مرة واحدة فقط.
    await manager.detach('slot-a');
    await manager.detach('slot-a');
    assert.equal(
      fake.calls.filter((call) => call === 'detach:element').length,
      1,
      'فصل مكرر أو ناقص',
    );
    assert.equal(manager.attached(), 1, 'الشريحة المفصولة بقيت');

    // إرفاق جديد بالمفتاح نفسه: الشريحة تعود نشطة بعد الإلغاء.
    assert.equal(await manager.attach('slot-a', { id: 'a2' }, {
      onImpression: (event) => impressions.push(`a2:${String(event.slotKey)}`),
    }), true);
    fake.emit('nativeAdImpression', { feedId: 'aani-test-cancel-slot', slotKey: 'slot-a' });
    assert.deepEqual(
      impressions,
      ['slot-a', 'b:slot-b', 'a2:slot-a'],
      'شريحة أُعيد إرفاقها بقيت ملغاة',
    );
  });
});

/**
 * مدير حقيقي بلا حصول مشترك: تسجيل المستمعات يقع في `attach` لا في الإنشاء،
 * فتعليق `ensureReady` يُختبر في مرحلة الإرفاق وحدها.
 */
function createDirectManager(input: {
  feedId: string;
  fake: ReturnType<typeof createFakeApi>;
  prepareTimeoutMs?: number;
  loadTimeoutMs?: number;
}): NativeFeedManager {
  return createNativeFeedManager({
    feedId: input.feedId,
    handle: input.fake.session,
    prepareTimeoutMs: input.prepareTimeoutMs,
    loadTimeoutMs: input.loadTimeoutMs,
  });
}

test('تجهيز معلّق: ensureReady لا ينتهي فلا إرفاق ولا طلب SDK بعد مهلة التجهيز', async () => {
  const fake = createFakeApi({ hangEvents: ['nativeAdImpression'] });
  const manager = createDirectManager({
    feedId: 'aani-test-prepare-hang',
    fake,
    prepareTimeoutMs: 20,
  });
  try {
    // تسجيل المستمعات معلّق: الإرفاق ينتظره بحدّ، فيُحسم بفشل لا بانتظار أبدي.
    assert.equal(await manager.attach('slot-a', element), false, 'الإرفاق لم يُحسم بمهلة التجهيز');
    assert.equal(manager.attached(), 0, 'شريحة أُرفقت بعد تجهيز معلّق');
    assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد تجهيز معلّق');
    // التسجيل المتأخر لا يبدأ إرفاقاً ولا طلباً.
    fake.releaseHang();
    await tick();
    assert.equal(manager.attached(), 0, 'إرفاق بعد تسجيل متأخر');
    assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد تسجيل متأخر');
  } finally {
    await manager.destroy();
    await destroyNativeFeedManagers();
  }
});

test('تجهيز معلّق: pause لا ينتهي فلا إرفاق ولا طلب SDK بعد مهلة التجهيز', async () => {
  const fake = createFakeApi();
  const manager = createDirectManager({
    feedId: 'aani-test-pause-prepare-hang',
    fake,
    prepareTimeoutMs: 20,
  });
  try {
    fake.blockPause();
    // إخفاء معلّق (نافذة/خلفية): الإرفاق ينتظره بحدّ، فلا يبقى معلّقاً ولا يبدأ طلباً.
    void manager.pause();
    await tick();
    assert.equal(await manager.attach('slot-a', element), false, 'الإرفاق لم يُحسم بمهلة التجهيز');
    assert.equal(manager.attached(), 0, 'شريحة أُرفقت بعد إخفاء معلّق');
    assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد إخفاء معلّق');
    // نهاية الإخفاء المتأخرة لا تبدأ إرفاقاً.
    fake.finishPause();
    await tick();
    assert.equal(manager.attached(), 0, 'إرفاق بعد إخفاء متأخر');
    assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد إخفاء متأخر');
  } finally {
    fake.finishPause();
    await manager.destroy();
    await destroyNativeFeedManagers();
  }
});

test('إلغاء أثناء ensureReady: الإرفاق المتأخر لا يبدأ طلب SDK', async () => {
  const fake = createFakeApi({ hangEvents: ['nativeAdImpression'] });
  const manager = createDirectManager({
    feedId: 'aani-test-cancel-during-ready',
    fake,
    prepareTimeoutMs: 200,
  });
  try {
    const attaching = manager.attach('slot-a', element);
    // إلغاء الدورة قبل اكتمال التجهيز: لا إرفاق حتى لو عاد التسجيل لاحقاً.
    manager.cancel('slot-a');
    fake.releaseHang();
    assert.equal(await attaching, false, 'إرفاق رغم الإلغاء');
    assert.equal(manager.attached(), 0, 'شريحة أُرفقت بعد الإلغاء');
    assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد الإلغاء');
    // الإلغاء لا يمنع دورة تالية: إعادة الإرفاق تعمل من جديد.
    assert.equal(
      await manager.attach('slot-a', { id: 'a2' }),
      true,
      'إعادة الإرفاق بعد الإلغاء لم تعمل',
    );
    assert.equal(manager.attached(), 1, 'الشريحة لم تُرفق بعد الإلغاء');
  } finally {
    await manager.destroy();
    await destroyNativeFeedManagers();
  }
});

test('إلغاء أثناء pause: الإرفاق المتأخر لا يبدأ طلب SDK', async () => {
  const fake = createFakeApi();
  const manager = createDirectManager({
    feedId: 'aani-test-cancel-during-pause',
    fake,
    prepareTimeoutMs: 200,
  });
  try {
    fake.blockPause();
    void manager.pause();
    await tick();
    const attaching = manager.attach('slot-a', element);
    // إلغاء أثناء انتظار الإخفاء: لا إرفاق بعد اكتماله.
    manager.cancel('slot-a');
    fake.finishPause();
    assert.equal(await attaching, false, 'إرفاق رغم الإلغاء');
    assert.equal(manager.attached(), 0, 'شريحة أُرفقت بعد الإلغاء');
    assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد الإلغاء');
  } finally {
    await manager.destroy();
    await destroyNativeFeedManagers();
  }
});

test('تجهيز معلّق ثم destroy: يُزال المستمع المتأخر ولا يُهدم المقبض تحته', async () => {
  const fake = createFakeApi({ hangEvents: ['nativeAdImpression'] });
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-prepare',
    fake,
    prepareTimeoutMs: 20,
  });
  // الإرفاق ينتهي بمهلة التجهيز: لا شريحة ولا طلب SDK.
  assert.equal(await manager.attach('slot-a', element), false, 'الإرفاق لم يُحسم بمهلة التجهيز');
  assert.equal(fake.calls.includes('attach:slot-a:element'), false, 'طلب SDK بعد مهلة التجهيز');

  // التدمير والتسجيل ما زال معلّقاً: ينتهي دون هدم المقبض تحته ولا يُعتبر ناجحاً.
  const destroying = manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض أثناء تسجيل جارٍ');

  // التسجيل يعود بعد التدمير: يُزال فوراً ولا يُسجَّل مستمع جديد بعده.
  fake.releaseHang();
  await tick();
  assert.equal(fake.listenerCount('nativeAdImpression'), 0, 'مستمع متأخر بقي مسجّلاً');
  assert.equal(
    fake.calls.filter((call) => call === 'remove:nativeAdImpression').length,
    1,
    'المستمع المتأخر لم يُزل مرة واحدة',
  );
  assert.equal(
    fake.calls.filter((call) => call.startsWith('listen:')).length,
    1,
    'تسجيل مستمع جديد بعد التدمير',
  );
  // نهاية التسجيل تُهدم المقبض مرة واحدة، ولا تنظيف مكرر بعده.
  await destroying;
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية التسجيل');
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد النهاية');
  await destroyNativeFeedManagers();
});

test('pause معلّق ثم destroy: لا هدم أثناء الإخفاء ولا استئناف بعده', async () => {
  const fake = createFakeApi();
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-pause',
    fake,
    prepareTimeoutMs: 20,
  });
  fake.blockPause();
  void manager.pause();
  await tick();
  // تدمير والإخفاء جارٍ: لا يُهدم المقبض تحته ولا يُعتبر التدمير ناجحاً.
  const destroying = manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض أثناء إخفاء جارٍ');
  // اكتمال الإخفاء بعد التدمير: لا استئناف ولا حالة حجب، ويُهدم المقبض مرة.
  fake.finishPause();
  await destroying;
  await tick(20);
  assert.equal(fake.calls.includes('resume'), false, 'استئناف بعد التدمير');
  assert.equal(manager.blocked(), false, 'حالة حجب بعد التدمير');
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية الإخفاء');
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية الإخفاء');
  await destroyNativeFeedManagers();
});

test('بعد التدمير: لا تسجيل مستمع ولا إرفاق ولا تحميل جديد', async () => {
  const fake = createFakeApi();
  const manager = createDirectManager({
    feedId: 'aani-test-after-destroy',
    fake,
    prepareTimeoutMs: 20,
  });
  assert.equal(await manager.attach('slot-a', element), true);
  const listens = fake.calls.filter((call) => call.startsWith('listen:')).length;
  await manager.destroy();
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم عند التدمير');

  // لا إرفاق ولا تحميل بعد التدمير، ولا تسجيل مستمع جديد.
  assert.equal(await manager.attach('slot-b', element), false, 'إرفاق بعد التدمير');
  assert.equal(await manager.reload('slot-a'), false, 'تحميل بعد التدمير');
  await manager.destroy();
  assert.equal(
    fake.calls.filter((call) => call.startsWith('listen:')).length,
    listens,
    'تسجيل مستمع بعد التدمير',
  );
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر');
  await destroyNativeFeedManagers();
});

test('تدمير مدير لا يمسّ مديراً آخر ولا مقعده', async () => {
  const firstFake = createFakeApi();
  const secondFake = createFakeApi();
  const first = createDirectManager({
    feedId: 'aani-test-destroy-a',
    fake: firstFake,
    prepareTimeoutMs: 20,
  });
  const second = createDirectManager({
    feedId: 'aani-test-destroy-b',
    fake: secondFake,
    prepareTimeoutMs: 20,
  });
  assert.equal(await first.attach('slot-a', element), true);
  assert.equal(await second.attach('slot-a', element), true);

  await first.destroy();
  assert.equal(firstFake.destroyCalls(), 1, 'مقبض المدير الأول لم يُهدم');
  assert.equal(second.attached(), 1, 'تدمير مدير أفرغ مديراً آخر');
  assert.equal(secondFake.destroyCalls(), 0, 'هُدم مقبض المدير الآخر');
  assert.equal(await second.attach('slot-b', element), true, 'إرفاق في المدير الآخر بعد التدمير');
  assert.equal(second.attached(), 2, 'الشريحة الثانية لم تُرفق');

  await second.destroy();
  assert.equal(secondFake.destroyCalls(), 1, 'تدمير المدير الآخر ليس مرة واحدة');
  await destroyNativeFeedManagers();
});

test('destroy مع pause وتحميل معلّقين: لا هدم حتى ينتهي التحميل', async () => {
  const fake = createFakeApi();
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-pause-load',
    fake,
    prepareTimeoutMs: 20,
    loadTimeoutMs: 300,
  });
  // تحميل جارٍ: شريحة مرفقة تنتظر حدث نهايتها أو مهلتها.
  assert.equal(
    await manager.attach('slot-a', element, { onLoadSettled: () => undefined }),
    true,
    'الشريحة لم تُرفق',
  );
  // إخفاء جارٍ في الوقت نفسه.
  fake.blockPause();
  void manager.pause();
  await tick();

  // التدمير ينتظر بحدّ، ولا يهدم المقبض لأن عمليتين ما زالتا تستخدمه، ولا
  // يُعدّ ناجحاً قبل نجاح raw.destroy() بعد نهايتهما.
  const destroying = manager.destroy();
  await wait(30);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض وعمليتان جاريتان');
  assert.equal(fake.listenerCount('nativeAdImpression'), 0, 'مستمع بقي بعد التدمير');

  // ينتهي الإخفاء أولاً والتحميل ما زال جارياً: لا هدم بعد نهاية الإخفاء.
  fake.finishPause();
  await wait(20);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض والتحميل جارٍ');

  // ينتهي التحميل لاحقاً (مهلته): هدم واحد فقط، ولا إرفاق ولا تحميل جديد.
  const listens = fake.calls.filter((call) => call.startsWith('listen:')).length;
  await wait(400);
  await destroying;
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية التحميل');
  assert.equal(manager.attached(), 0, 'شريحة بقيت بعد التدمير');
  assert.equal(
    fake.calls.filter((call) => call.startsWith('listen:')).length,
    listens,
    'تسجيل مستمع بعد التدمير',
  );
  assert.equal(
    fake.calls.filter((call) => call.startsWith('reload:')).length,
    0,
    'تحميل بعد التدمير',
  );
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية التحميل');
  await destroyNativeFeedManagers();
});

test('destroy مع pause وإرفاق معلّقين: لا هدم حتى ينتهي الإرفاق', async () => {
  const fake = createFakeApi({ attachHangs: true });
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-pause-attach',
    fake,
    prepareTimeoutMs: 20,
  });
  const attaching = manager.attach('slot-a', element);
  await tick();
  assert.equal(fake.calls.includes('attach:slot-a:element'), true, 'الإرفاق لم يبدأ');
  fake.blockPause();
  void manager.pause();
  await tick();

  // التدمير ينتظر بحدّ، ولا يهدم المقبض لأن عمليتين ما زالتا تستخدمه، ولا
  // يُعدّ ناجحاً قبل نجاح raw.destroy() بعد نهايتهما.
  const destroying = manager.destroy();
  await wait(30);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض وإرفاق جارٍ');

  // ينتهي الإخفاء أولاً والإرفاق ما زال جارياً: لا هدم بعد نهاية الإخفاء.
  fake.finishPause();
  await wait(20);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض والإرفاق جارٍ');

  // ينتهي الإرفاق لاحقاً: هدم واحد فقط، ولا شريحة تبقى ولا تحميل بعده.
  fake.releaseAttach();
  assert.equal(await attaching, false, 'الإرفاق لم يُحسم بعد التدمير');
  await destroying;
  await wait(20);
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية الإرفاق');
  assert.equal(manager.attached(), 0, 'شريحة بقيت بعد التدمير');
  assert.equal(
    fake.calls.filter((call) => call === 'detach:element').length,
    1,
    'فصل العنصر ليس مرة واحدة',
  );
  assert.equal(
    fake.calls.filter((call) => call.startsWith('reload:')).length,
    0,
    'تحميل بعد التدمير',
  );
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية الإرفاق');
  await destroyNativeFeedManagers();
});

test('destroy مع detach معلّق: لا هدم حتى ينتهي الفصل', async () => {
  const fake = createFakeApi({ detachHangs: true });
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-detach',
    fake,
    prepareTimeoutMs: 20,
  });
  assert.equal(await manager.attach('slot-a', element), true, 'الشريحة لم تُرفق');
  // فصل جارٍ: التدمير لا يهدم المقبض تحته، ولو لم يبقَ تحميل معلّق، ولا يُعدّ
  // ناجحاً قبل نجاح raw.destroy() بعد نهاية الفصل.
  const detaching = manager.detach('slot-a');
  await tick();
  assert.equal(fake.calls.includes('detach:element'), true, 'الفصل لم يبدأ');
  const destroying = manager.destroy();
  await wait(30);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض وفصل جارٍ');
  assert.equal(manager.attached(), 0, 'شريحة بقيت بعد التدمير');

  // نهاية الفصل: هدم واحد فقط، ولا فصل ثانٍ ولا تحميل بعده.
  fake.releaseDetach();
  await detaching;
  await destroying;
  await wait(20);
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية الفصل');
  assert.equal(
    fake.calls.filter((call) => call === 'detach:element').length,
    1,
    'فصل مكرر للمقبض',
  );
  assert.equal(
    fake.calls.filter((call) => call.startsWith('reload:')).length,
    0,
    'تحميل بعد التدمير',
  );
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية الفصل');
  await destroyNativeFeedManagers();
});

test('إرفاق ملغى أثناء detach معلّق: التدمير ينتظر الفصل ولا يكرره', async () => {
  const fake = createFakeApi({ attachHangs: true, detachHangs: true });
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-cancel-attach-detach',
    fake,
    prepareTimeoutMs: 20,
  });
  const attaching = manager.attach('slot-a', element);
  await tick();
  assert.equal(fake.calls.includes('attach:slot-a:element'), true, 'الإرفاق لم يبدأ');
  // إلغاء الدورة أثناء الإرفاق ثم نهايته: التنظيف يفصل العنصر الذي أُرفق.
  manager.cancel('slot-a');
  fake.releaseAttach();
  await tick();
  assert.equal(fake.calls.includes('detach:element'), true, 'تنظيف الإرفاق لم يفصل');

  // الفصل ما زال جارياً: التدمير لا يهدم المقبض تحته ولا يُعدّ ناجحاً.
  const destroying = manager.destroy();
  await wait(30);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض وفصل الإرفاق الملغى جارٍ');

  // نهاية الفصل: هدم واحد فقط ولا فصل ثانٍ بعده، والإرفاق ينتهي بالإلغاء.
  fake.releaseDetach();
  assert.equal(await attaching, false, 'الإرفاق لم يُحسم بالإلغاء');
  await destroying;
  await wait(20);
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية الفصل');
  assert.equal(
    fake.calls.filter((call) => call === 'detach:element').length,
    1,
    'فصل مكرر للمقبض',
  );
  assert.equal(fake.listenerCount('nativeAdImpression'), 0, 'مستمع بقي بعد التدمير');
  assert.equal(manager.attached(), 0, 'شريحة بقيت بعد التدمير');
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية الفصل');
  await destroyNativeFeedManagers();
});

test('إعادة تحميل بعد انتهاء مهلة التحميل: لا هدم حتى تنتهي', async () => {
  const fake = createFakeApi({ reloadHangs: true });
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-reload',
    fake,
    prepareTimeoutMs: 20,
    loadTimeoutMs: 20,
  });
  const outcomes: NativeFeedLoadOutcome[] = [];
  assert.equal(await manager.attach('slot-a', element, {
    onLoadSettled: (outcome) => outcomes.push(outcome),
  }), true, 'الشريحة لم تُرفق');
  // إعادة تحميل جارية: مهلة التحميل تنتهي قبلها، فلا تُعتبر نهايتها.
  const reloading = manager.reload('slot-a');
  await tick();
  assert.equal(fake.calls.includes('reload:slot-a'), true, 'إعادة التحميل لم تبدأ');
  await wait(60);
  assert.deepEqual(outcomes, ['failed'], 'مهلة التحميل لم تُحسم');

  // التدمير بعد انتهاء المهلة: إعادة التحميل ما زالت جارية فلا هدم ولا نجاح.
  const destroying = manager.destroy();
  await wait(30);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض وإعادة تحميل جارية');
  assert.equal(manager.attached(), 0, 'شريحة بقيت بعد التدمير');

  // نهاية إعادة التحميل: هدم واحد فقط، ولا إعادة تحميل ثانية بعده.
  fake.releaseReload();
  assert.equal(await reloading, true, 'إعادة التحميل لم تُحسم');
  await destroying;
  await wait(20);
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم بعد نهاية إعادة التحميل');
  assert.equal(
    fake.calls.filter((call) => call.startsWith('reload:')).length,
    1,
    'إعادة تحميل مكررة',
  );
  assert.equal(fake.listenerCount('nativeAdImpression'), 0, 'مستمع بقي بعد التدمير');
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية إعادة التحميل');
  await destroyNativeFeedManagers();
});

test('بعد التدمير: لا detach ولا reload، ولا مقعد طابور يبقى محجوزاً', async () => {
  const fake = createFakeApi({ reloadHangs: true });
  const manager = createDirectManager({
    feedId: 'aani-test-destroy-no-native-ops',
    fake,
    prepareTimeoutMs: 20,
    loadTimeoutMs: 20,
  });
  const queue = createAdPreloadQueue(1);
  const outcomes: NativeFeedLoadOutcome[] = [];
  const first = queue.prepare('slot-a', async () => {
    const attached = await manager.attach('slot-a', element, {
      onLoadSettled: (outcome) => outcomes.push(outcome),
    });
    if (!attached) return false;
    await manager.reload('slot-a');
    return outcomes[outcomes.length - 1] === 'loaded';
  });
  await tick();
  assert.equal(queue.running(), 1, 'مقعد الطابور غير محجوز');
  assert.equal(fake.calls.includes('reload:slot-a'), true, 'إعادة التحميل لم تبدأ');

  // التدمير وإعادة التحميل جارية: لا هدم، والمقعد يبقى محجوزاً حتى نهايتها،
  // ولا يُعدّ التدمير ناجحاً قبل نجاح raw.destroy() فعلاً.
  const destroying = manager.destroy();
  await wait(30);
  assert.equal(fake.destroyCalls(), 0, 'هُدم المقبض وإعادة تحميل جارية');
  const detaches = fake.calls.filter((call) => call.startsWith('detach:')).length;
  const reloads = fake.calls.filter((call) => call.startsWith('reload:')).length;

  // بعد التدمير: لا عملية أصلية على المقبض، ولا استدعاء جديد.
  await manager.detach('slot-a');
  assert.equal(await manager.reload('slot-a'), false, 'تحميل بعد التدمير');
  assert.equal(
    fake.calls.filter((call) => call.startsWith('detach:')).length,
    detaches,
    'فصل على المقبض بعد التدمير',
  );
  assert.equal(
    fake.calls.filter((call) => call.startsWith('reload:')).length,
    reloads,
    'إعادة تحميل على المقبض بعد التدمير',
  );

  // نهاية إعادة التحميل: يُحرَّر المقعد وتستمر المهمة التالية، وهدم واحد فقط.
  fake.releaseReload();
  assert.equal(await first, false, 'المهمة لم تُحسم بفشل');
  await destroying;
  await wait(20);
  assert.equal(queue.running(), 0, 'مقعد الطابور لم يُحرَّر بعد نهاية إعادة التحميل');
  assert.equal(await queue.prepare('after-reload', async () => true), true);
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُهدم مرة واحدة');
  await manager.destroy();
  await tick();
  assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد نهاية إعادة التحميل');
  await destroyNativeFeedManagers();
});

test('Loaded/FailedToLoad يحرران تحميل الشريحة حتى بعد detach، وreload يبدأ SDK', async () => {
  await withManager('aani-test-load-terminal', async ({ manager, fake }) => {
    const outcomes: string[] = [];
    const failedSlots: string[] = [];
    assert.equal(await manager.attach('slot-a', { id: 'a' }, {
      onFailed: () => failedSlots.push('slot-a'),
      onLoadSettled: (outcome) => outcomes.push(`slot-a:${outcome}`),
    }), true);
    assert.equal(await manager.reload('slot-a'), true);
    assert.equal(fake.calls.includes('reload:slot-a'), true);
    await manager.detach('slot-a');
    fake.emit('nativeAdLoaded', { feedId: 'aani-test-load-terminal', slotKey: 'slot-a' });
    assert.deepEqual(outcomes, ['slot-a:loaded'], 'Loaded لم يحرر المهمة المفصولة');

    assert.equal(await manager.attach('slot-b', { id: 'b' }, {
      onFailed: () => failedSlots.push('slot-b'),
      onLoadSettled: (outcome) => outcomes.push(`slot-b:${outcome}`),
    }), true);
    assert.equal(await manager.reload('slot-b'), true);
    await manager.detach('slot-b');
    const destroying = manager.destroy();
    await tick();
    assert.equal(fake.destroyCalls(), 0, 'دُمّر المدير قبل انتهاء تحميل SDK');
    fake.emit('nativeAdFailedToLoad', { feedId: 'aani-test-load-terminal', slotKey: 'slot-b' });
    await destroying;
    assert.equal(fake.destroyCalls(), 1);
    assert.deepEqual(outcomes, ['slot-a:loaded', 'slot-b:failed']);
    assert.deepEqual(failedSlots, [], 'حدث الفشل استدعى معالج عنصر مفصول');
  });
});

test('فشل مستمع الظهور: لا مدير صالح ولا إرفاق، وتُعاد المحاولة', async () => {
  const feedId = 'aani-test-impression-listener-fails';
  const fake = createFakeApi({ failEvents: ['nativeAdImpression'] });
  const result = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(result.ok, false, 'مدير بلا مستمع ظهور');
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُدمَّر بعد فشل المستمع');
  // مستمع الفشل سُجّل ثم أُزيل مع الفشل الجزئي: لا تسريب.
  assert.deepEqual(fake.listenersRemoved, ['nativeAdFailedToLoad', 'nativeAdLoaded'], 'تسريب مستمع جزئي');
  await destroyNativeFeedManagers();

  // إعادة المحاولة بمقبض يعمل: مستمع الظهور يُسجَّل وتُرفق البطاقة.
  await withManager(feedId, async ({ manager }) => {
    assert.equal(await manager.attach('slot-ok', element), true);
    assert.equal(manager.attached(), 1);
  });
});

test('فشل مستمع فشل التحميل: إزالة المستمع الجزئي ثم لا مدير', async () => {
  const feedId = 'aani-test-failed-listener-fails';
  const fake = createFakeApi({ failEvents: ['nativeAdFailedToLoad'] });
  const result = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(result.ok, false);
  // مستمع الظهور سُجّل ثم أُزيل: لا تسريب عند الفشل الجزئي.
  assert.deepEqual(fake.listenersRemoved, ['nativeAdImpression', 'nativeAdLoaded'], 'تسريب مستمع جزئي');
  assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُدمَّر بعد الفشل الجزئي');
  await destroyNativeFeedManagers();
});

test('فشل مستمع Loaded: لا مدير بلا إشارة نهاية التحميل', async () => {
  const feedId = 'aani-test-loaded-listener-fails';
  const fake = createFakeApi({ failEvents: ['nativeAdLoaded'] });
  const result = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
  });
  assert.equal(result.ok, false);
  assert.deepEqual(
    fake.listenersRemoved,
    ['nativeAdImpression', 'nativeAdFailedToLoad'],
    'مستمع جزئي لم يُزل عند فشل Loaded',
  );
  assert.equal(fake.destroyCalls(), 1);
  await destroyNativeFeedManagers();
});

test('pause/resume: مرة واحدة لكل تحوّل، وبعد التدمير لا شيء', async () => {
  await withManager('aani-test-pause', async ({ manager, fake }) => {
    // إيقاف/استئناف متكرران بلا تحوّل لا يكرران الاستدعاء.
    assert.equal(await manager.pause(), true, 'الإيقاف الناجح لم يُعدّ نجاحاً');
    assert.equal(await manager.pause(), true);
    assert.equal(manager.blocked(), false, 'حالة حجب بلا فشل إيقاف');
    assert.equal(manager.resume(), true);
    assert.equal(manager.resume(), true);
    assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 1);
    assert.equal(fake.calls.filter((call) => call === 'resume').length, 1);

    await manager.destroy();
    assert.equal(await manager.pause(), false, 'إيقاف بعد التدمير');
    assert.equal(manager.resume(), false, 'استئناف بعد التدمير');
    assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 1, 'إيقاف بعد التدمير');
    assert.equal(fake.calls.filter((call) => call === 'resume').length, 1, 'استئناف بعد التدمير');
  });
});

test('إنشاء ونافذة مفتوحة: إيقاف واحد عند الإنشاء قبل أي إرفاق', async () => {
  const overlay = createOverlay(true);
  const feedId = 'aani-test-overlay-create';
  const fake = createFakeApi();
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
    overlay: overlay.overlay,
  });
  assert.equal(acquired.ok, true);
  if (!acquired.ok) return;

  // الإيقاف وقع عند الإنشاء (نافذة مفتوحة) قبل أي إرفاق، ومرة واحدة.
  assert.equal(
    fake.calls.filter((call) => call === 'pause:start').length,
    1,
    'لم يُوقف المدير عند الإنشاء ونافذة مفتوحة',
  );
  assert.equal(await acquired.manager.attach('slot-a', element), true);
  assert.equal(
    fake.calls.indexOf('pause:start') < fake.calls.indexOf('attach:slot-a:element'),
    true,
    'أُرفق الإعلان قبل الإيقاف',
  );
  assert.equal(
    fake.calls.filter((call) => call === 'pause:start').length,
    1,
    'تكرر الإيقاف مع كل إرفاق',
  );

  await acquired.manager.destroy();
  acquired.release();
  await destroyNativeFeedManagers();
  assert.equal(overlay.watchers(), 0, 'اشتراك التغطية لم يُلغَ');
});

test('الإرفاق ينتظر اكتمال الإيقاف عند فتح نافذة', async () => {
  const overlay = createOverlay(false);
  const feedId = 'aani-test-overlay-wait';
  const fake = createFakeApi();
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
    overlay: overlay.overlay,
  });
  assert.equal(acquired.ok, true);
  if (!acquired.ok) return;
  assert.equal(await acquired.manager.attach('slot-a', element), true);

  // نافذة فُتحت والإيقاف ما زال جارياً: الإرفاق الثاني ينتظره.
  fake.blockPause();
  overlay.set(true);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  const attaching = acquired.manager.attach('slot-b', element);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(
    fake.calls.includes('attach:slot-b:element'),
    false,
    'أُرفق الإعلان قبل اكتمال الإيقاف',
  );

  fake.finishPause();
  assert.equal(await attaching, true);
  assert.ok(fake.calls.includes('attach:slot-b:element'));

  await acquired.manager.destroy();
  acquired.release();
  await destroyNativeFeedManagers();
});

test('فتح وإغلاق النوافذ: إيقاف مرة واحدة واستئناف بعد آخر إغلاق', async () => {
  const overlay = createOverlay(false);
  await withManager(
    'aani-test-overlay-nested',
    async ({ manager, fake }) => {
      await manager.attach('slot-a', element);

      // نافذتان مفتوحتان: الحالة تبقى «مفتوحة»، فلا إيقاف مكرر.
      overlay.set(true);
      overlay.set(true);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 1);

      // إغلاق آخر نافذة: استئناف مرة واحدة.
      overlay.set(false);
      assert.equal(fake.calls.filter((call) => call === 'resume').length, 1);

      // تكرار الإغلاق بلا تحوّل لا يكرر الاستئناف.
      overlay.set(false);
      assert.equal(fake.calls.filter((call) => call === 'resume').length, 1);
      assert.equal(fake.createCalls(), 1, 'أُنشئ مدير بسبب نافذة');
    },
    { overlay: overlay.overlay },
  );
});

/** يفشل `handle.pause()` فلا إعلان فوق نافذة، والخطأ يُسجَّل ولا يُبتلع. */
test('فشل الإيقاف: لا إرفاق ولا استئناف، والخطأ يُسجَّل بلا ابتلاع', async () => {
  const overlay = createOverlay(false);
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    await withManager(
      'aani-test-pause-fails',
      async ({ manager, fake }) => {
        assert.equal(await manager.attach('slot-a', element), true);

        fake.setPauseFails(true);
        overlay.set(true);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));

        // الإيقاف لم يُعدّ ناجحاً: الحالة غير آمنة لعرض إعلان.
        assert.equal(manager.blocked(), true, 'فشل الإيقاف لم يُسجَّل كحالة آمنة');
        assert.equal(
          warnings.some((line) => line.includes('native feed pause failed')),
          true,
          'فشل الإيقاف ابتُلع صامتاً',
        );

        // لا إرفاق فوق نافذة مفتوحة ما دام الإخفاء فاشلاً.
        assert.equal(await manager.attach('slot-b', element), false);
        assert.equal(fake.calls.includes('attach:slot-b:element'), false, 'أُرفق إعلان بعد فشل الإيقاف');
        assert.equal(manager.attached(), 1, 'بطاقة أُضيفت بعد فشل الإيقاف');

        // إغلاق النافذة لا يستأنف قبل معالجة الفشل.
        overlay.set(false);
        assert.equal(fake.calls.filter((call) => call === 'resume').length, 0, 'استئناف بعد فشل الإيقاف');
        assert.equal(manager.resume(), false, 'الاستئناف نجح مع فشل الإيقاف');

        // معالجة الفشل بمحاولة إيقاف ناجحة تسمح بالاستئناف مرة واحدة.
        fake.setPauseFails(false);
        assert.equal(await manager.pause(), true, 'المحاولة التالية لم تنجح');
        assert.equal(manager.blocked(), false, 'الحالة بقيت محجوبة بعد النجاح');
        assert.equal(manager.resume(), true);
        assert.equal(fake.calls.filter((call) => call === 'resume').length, 1, 'الاستئناف لم يقع مرة واحدة');
      },
      { overlay: overlay.overlay },
    );
  } finally {
    console.warn = originalWarn;
  }
});

test('إنشاء ونافذة مفتوحة وفشل الإيقاف: لا مدير ويُدمَّر المقبض', async () => {
  const overlay = createOverlay(true);
  const originalWarn = console.warn;
  console.warn = () => undefined;
  try {
    const fake = createFakeApi();
    fake.setPauseFails(true);
    const acquired = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-pause-create-fails',
      overlay: overlay.overlay,
    });
    assert.equal(acquired.ok, false, 'مدير أُنشئ رغم فشل الإيقاف');
    assert.equal(acquired.ok === false ? acquired.reason : null, 'error');
    assert.equal(fake.destroyCalls(), 1, 'المقبض لم يُدمَّر بعد فشل الإيقاف');
    assert.equal(overlay.watchers(), 0, 'اشتراك تغطية بقي بلا مدير');
    await destroyNativeFeedManagers();
  } finally {
    console.warn = originalWarn;
  }
});

test('سباق الإغلاق أثناء الإخفاء: لا resume قبل اكتمال pause ثم مرة واحدة', async () => {
  const overlay = createOverlay(false);
  await withManager(
    'aani-test-close-during-pause',
    async ({ manager, fake }) => {
      assert.equal(await manager.attach('slot-a', element), true);

      // نافذة مفتوحة وإخفاء معلّق: وعد `handle.pause()` لم يُحسم بعد.
      fake.blockPause();
      overlay.set(true);
      await tick();
      assert.deepEqual(
        trace(fake.calls, ['pause:start', 'pause:end', 'resume']),
        ['pause:start'],
        'لم يبدأ الإخفاء عند فتح النافذة',
      );

      // إغلاق آخر نافذة قبل اكتمال الإخفاء: لا استئناف قبل الحسم.
      overlay.set(false);
      assert.equal(manager.resume(), false, 'استُدعي resume أثناء pause جارٍ');
      assert.equal(fake.calls.includes('resume'), false, 'resume قبل اكتمال pause');

      // اكتمال الإخفاء بنجاح: يُفصل الاستئناف المؤجل مرة واحدة بعده.
      fake.finishPause();
      await tick();
      assert.deepEqual(
        trace(fake.calls, ['pause:start', 'pause:end', 'resume']),
        ['pause:start', 'pause:end', 'resume'],
        'ترتيب pause ثم resume غير محفوظ',
      );
      assert.equal(fake.calls.filter((call) => call === 'resume').length, 1, 'استئناف مكرر');
      assert.equal(manager.blocked(), false, 'حالة حجب بلا فشل إخفاء');
      // لا إرفاق غير آمن أثناء السباق: البطاقة المرفقة بقيت واحدة.
      assert.equal(manager.attached(), 1, 'إرفاق غير آمن أثناء السباق');
      assert.equal(fake.calls.includes('attach:slot-b:element'), false);
    },
    { overlay: overlay.overlay },
  );
});

test('سباق الإغلاق مع فشل الإخفاء: لا استئناف ويبقى الحجب حتى محاولة ناجحة', async () => {
  const overlay = createOverlay(false);
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    await withManager(
      'aani-test-close-pause-fails',
      async ({ manager, fake }) => {
        assert.equal(await manager.attach('slot-a', element), true);

        fake.blockPause();
        overlay.set(true);
        await tick();

        // إغلاق النافذة أثناء الإخفاء: لا resume قبل الحسم.
        overlay.set(false);
        assert.equal(fake.calls.includes('resume'), false, 'resume قبل اكتمال pause');

        // الإخفاء الجاري يرفض: لا استئناف والحالة تبقى محجوبة.
        fake.setPauseFails(true);
        fake.finishPause(true);
        await tick();
        assert.equal(fake.calls.includes('resume'), false, 'استئناف بعد فشل الإخفاء');
        assert.equal(manager.blocked(), true, 'فشل الإخفاء لم يحجب الاستئناف');
        assert.equal(
          warnings.some((line) => line.includes('native feed pause failed')),
          true,
          'فشل الإخفاء ابتُلع صامتاً',
        );

        // محجوب: لا إرفاق جديد ولا استئناف قبل معالجة الفشل.
        assert.equal(await manager.attach('slot-b', element), false);
        assert.equal(fake.calls.includes('attach:slot-b:element'), false, 'إرفاق بعد فشل الإخفاء');
        assert.equal(manager.attached(), 1, 'بطاقة أُضيفت بعد فشل الإخفاء');
        assert.equal(fake.calls.includes('resume'), false, 'استئناف قبل معالجة الفشل');

        // محاولة إخفاء لاحقة ناجحة: التعافي وفق حالة النوافذ (كلها مغلقة).
        fake.setPauseFails(false);
        assert.equal(await manager.pause(), true, 'المحاولة التالية لم تنجح');
        assert.equal(manager.blocked(), false, 'الحجب بقي بعد نجاح الإخفاء');
        assert.equal(
          fake.calls.filter((call) => call === 'resume').length,
          1,
          'لم يقع استئناف واحد بعد التعافي',
        );
        assert.ok(
          fake.calls.lastIndexOf('pause:end') < fake.calls.indexOf('resume'),
          'استئناف مبكر قبل اكتمال الإخفاء',
        );
      },
      { overlay: overlay.overlay },
    );
  } finally {
    console.warn = originalWarn;
  }
});

test('نافذة ثانية أثناء انتظار الإخفاء: لا استئناف حتى إغلاقها ثم مرة واحدة', async () => {
  const overlay = createOverlay(false);
  await withManager(
    'aani-test-nested-during-pause',
    async ({ manager, fake }) => {
      assert.equal(await manager.attach('slot-a', element), true);

      fake.blockPause();
      overlay.set(true);
      await tick();
      assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 1);

      // إغلاق الأولى وفتح ثانية قبل اكتمال pause: لا استئناف ولا إخفاء مكرر.
      overlay.set(false);
      overlay.set(true);
      assert.equal(fake.calls.includes('resume'), false, 'استئناف قبل اكتمال pause');

      fake.finishPause();
      await tick();
      assert.equal(fake.calls.includes('resume'), false, 'استئناف ونافذة ثانية مفتوحة');
      assert.deepEqual(
        trace(fake.calls, ['pause:start', 'pause:end', 'resume']),
        ['pause:start', 'pause:end'],
        'ترتيب إخفاء/استئناف غير صحيح مع نافذة ثانية',
      );

      // إغلاق النافذة الثانية: استئناف واحد فقط وبلا إخفاء إضافي.
      overlay.set(false);
      assert.deepEqual(
        trace(fake.calls, ['pause:start', 'pause:end', 'resume']),
        ['pause:start', 'pause:end', 'resume'],
        'لم يقع الاستئناف مرة واحدة بعد إغلاق النافذة الثانية',
      );
      assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 1, 'إخفاء مكرر');
      assert.equal(manager.blocked(), false);
      assert.equal(manager.attached(), 1);
    },
    { overlay: overlay.overlay },
  );
});

test('التدمير: إزالة المستمعين مرة واحدة، والأحداث المتأخرة لا تُبلَّغ', async () => {
  await withManager('aani-test-destroy', async ({ manager, fake }) => {
    const impressions: string[] = [];
    await manager.attach('slot-a', { id: 'a' }, {
      onImpression: (event) => impressions.push(String(event.slotKey)),
    });
    await manager.destroy();
    await manager.destroy();

    assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر');
    assert.deepEqual(
      fake.listenersRemoved,
      ['nativeAdImpression', 'nativeAdFailedToLoad', 'nativeAdLoaded', 'nativeAdPaid'],
      'مستمع لم يُزل أو أُزيل مرتين',
    );

    fake.emit('nativeAdImpression', {
      feedId: 'aani-test-destroy',
      slotKey: 'slot-a',
    });
    assert.deepEqual(impressions, [], 'حدث بعد التدمير');
    assert.equal(await manager.attach('slot-b', { id: 'b' }), false, 'إرفاق بعد التدمير');
  });
});

const ALLOWED: NativeFeedReservation = { allowed: true, impressionId: 'imp-1' };

function createReservationFakes(reservation: NativeFeedReservation = ALLOWED) {
  const calls: string[] = [];
  let confirmResult = true;
  return {
    calls,
    deps: {
      reserve: async () => {
        calls.push('reserve');
        return reservation;
      },
      confirm: async (impressionId: string) => {
        calls.push(`confirm:${impressionId}`);
        return confirmResult;
      },
      cancel: async (impressionId: string) => {
        calls.push(`cancel:${impressionId}`);
        return true;
      },
    },
    failConfirm(value: boolean) {
      confirmResult = value;
    },
  };
}

test('المتتبع: لا تأكيد بلا حجز مسموح، وتكرار حدث الظهور يؤكد مرة واحدة', async () => {
  const denied = createReservationFakes({ allowed: false, reason: 'daily_cap' });
  const deniedTracker = createNativeFeedImpressionTracker(denied.deps);
  assert.deepEqual(await deniedTracker.start(), { allowed: false, reason: 'daily_cap' });
  await deniedTracker.impression();
  await deniedTracker.cancel();
  assert.deepEqual(denied.calls, ['reserve'], 'تأكيد أو تحرير بلا حجز');

  const fakes = createReservationFakes();
  const tracker = createNativeFeedImpressionTracker(fakes.deps);
  assert.deepEqual(await tracker.start(), ALLOWED);
  assert.deepEqual(fakes.calls, ['reserve'], 'تأكيد قبل حدث الظهور');

  await tracker.impression();
  await tracker.impression();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1']);
  assert.equal(tracker.confirmed(), true);

  // بعد التأكيد لا تحرير: الصف صار ظهوراً محتسباً.
  await tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1']);
});

test('المتتبع: تحرير الحجز عند الفشل أو الإزالة، ولا تأكيد بعد التحرير', async () => {
  const fakes = createReservationFakes();
  const tracker = createNativeFeedImpressionTracker(fakes.deps);
  await tracker.start();
  await tracker.cancel();
  await tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'cancel:imp-1']);

  await tracker.impression();
  assert.deepEqual(fakes.calls, ['reserve', 'cancel:imp-1']);
  assert.equal(tracker.confirmed(), false);
});

test('المتتبع: فشل تأكيد الشبكة لا يعلن ظهوراً ويحرّر الحجز مرة واحدة', async () => {
  const fakes = createReservationFakes();
  fakes.failConfirm(false);
  const tracker = createNativeFeedImpressionTracker(fakes.deps);
  await tracker.start();
  await tracker.impression();
  await tracker.impression();
  // فشل التأكيد لا يُعلن ظهوراً، والحجز يُحرَّر مرة واحدة فقط.
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1', 'cancel:imp-1']);
  assert.equal(tracker.confirmed(), false);
});

test('الإزالة أثناء الحجز: تحرير بعد وصوله، ولا تأكيد بعده', async () => {
  const calls: string[] = [];
  let settle: ((value: NativeFeedReservation) => void) | undefined;
  const tracker = createNativeFeedImpressionTracker({
    reserve: () => {
      calls.push('reserve');
      return new Promise<NativeFeedReservation>((resolve) => {
        settle = resolve;
      });
    },
    confirm: async (impressionId: string) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId: string) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
  });

  const first = tracker.start();
  const second = tracker.start();
  assert.equal(first, second, 'حجزان متزامنان لنفس البطاقة');
  assert.deepEqual(calls, ['reserve']);

  // أُزيلت البطاقة قبل وصول الحجز: لا إنشاء ولا تأكيد، ويُحرَّر عند وصوله.
  await tracker.cancel();
  assert.deepEqual(calls, ['reserve']);

  settle?.(ALLOWED);
  assert.deepEqual(await first, ALLOWED);
  assert.deepEqual(await second, ALLOWED);
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1']);

  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1']);
  assert.equal(tracker.confirmed(), false);
});

test('انتهاء صلاحية الحجز قبل الظهور: لا تأكيد ويُحرَّر الحجز', async () => {
  const calls: string[] = [];
  let now = 1_000;
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      return ALLOWED;
    },
    confirm: async (impressionId: string) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId: string) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
  });

  await tracker.start();
  // مضت مهلة الحجز (دقيقتان) قبل أي حدث ظهور.
  now += 2 * 60 * 1000 + 1;
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-1'], 'تأكيد بعد انتهاء الصلاحية');
  assert.equal(tracker.confirmed(), false);
});

test('انتهاء الصلاحية أثناء الانتظار: لا تأكيد بعد الحد', async () => {
  const calls: string[] = [];
  let now = 5_000;
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      return ALLOWED;
    },
    confirm: async (impressionId: string) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId: string) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
  });

  await tracker.start();
  now += 60_000;
  // الحد لم يُبلغ بعد: التأكيد يقع.
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'confirm:imp-1']);
  assert.equal(tracker.confirmed(), true);
});


/** متتبع بيد تحكم كامل في توقيت نتيجة التأكيد (سباق تأكيد/تحرير). */
function createDeferredTracker(confirmMode: 'resolve' | 'reject' = 'resolve') {
  const calls: string[] = [];
  let settleConfirm: ((confirmed: boolean) => void) | null = null;
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      return { allowed: true, impressionId: 'imp-1' };
    },
    confirm: (impressionId: string) => {
      calls.push(`confirm:${impressionId}`);
      if (confirmMode === 'reject') return Promise.reject(new Error('confirm failed'));
      return new Promise<boolean>((resolve) => {
        settleConfirm = resolve;
      });
    },
    cancel: async (impressionId: string) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
  });
  return {
    calls,
    tracker,
    settle(confirmed: boolean) {
      const settle = settleConfirm;
      settleConfirm = null;
      settle?.(confirmed);
    },
  };
}

test('سباق التأكيد: إلغاء أثناء تأكيد جارٍ لا يرسل تحريراً ولا يلغي حجزاً مثبتاً', async () => {
  const fakes = createDeferredTracker();
  await fakes.tracker.start();
  const pending = fakes.tracker.impression();
  // التأكيد صار جارياً على الخادم: أي إلغاء الآن لا يُرسل تحريراً متعارضاً.
  fakes.tracker.cancel();
  await Promise.resolve();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1'], 'تحرير أُرسل أثناء تأكيد جارٍ');
  fakes.settle(true);
  await pending;
  assert.equal(fakes.tracker.confirmed(), true);
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1'], 'حجز مثبت لم يبق محفوظاً');
  // إلغاء بعد التثبيت لا يحرّر حجزاً مؤكداً.
  await fakes.tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1'], 'تحرير بعد تثبيت الظهور');
});

test('سباق التأكيد: رفض التأكيد يحرّر الحجز مرة واحدة بعد انتهائه', async () => {
  const fakes = createDeferredTracker();
  await fakes.tracker.start();
  const pending = fakes.tracker.impression();
  fakes.tracker.cancel();
  fakes.tracker.cancel();
  await Promise.resolve();
  assert.equal(
    fakes.calls.filter((call) => call.startsWith('cancel')).length,
    0,
    'تحرير قبل نتيجة التأكيد',
  );
  fakes.settle(false);
  await pending;
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1', 'cancel:imp-1'], 'تحرير مكرر أو ناقص');
  assert.equal(fakes.tracker.confirmed(), false);
  await fakes.tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1', 'cancel:imp-1'], 'تحرير مكرر');
});

test('سباق التأكيد: فشل التأكيد يحرّر مرة واحدة ولا يُعلن ظهوراً', async () => {
  const fakes = createDeferredTracker('reject');
  await fakes.tracker.start();
  // التأكيد يبدأ أولاً، ثم يأتي الإلغاء أثناءه، فلا تحرير قبل نتيجته.
  const pending = fakes.tracker.impression();
  fakes.tracker.cancel();
  await pending;
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1', 'cancel:imp-1'], 'فشل التأكيد لم يحرر');
  assert.equal(fakes.tracker.confirmed(), false, 'فشل التأكيد أُعلن ظهوراً');
  await fakes.tracker.cancel();
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1', 'cancel:imp-1'], 'تحرير مكرر');
});

test('سباق التأكيد: التحرير المتزامن مع التأكيد لا يكرر نداء الخادم', async () => {
  const fakes = createDeferredTracker();
  await fakes.tracker.start();
  const first = fakes.tracker.impression();
  // نداء ظهور ثانٍ أثناء التأكيد لا يكرر طلب الخادم.
  await fakes.tracker.impression();
  fakes.settle(true);
  await first;
  assert.deepEqual(fakes.calls, ['reserve', 'confirm:imp-1'], 'تأكيد مكرر');
  assert.equal(fakes.tracker.confirmed(), true);
});


test('مهلة التحميل: بلا حدث نهاية تُحسم الشريحة بفشل مرة واحدة', async () => {
  await withManager('aani-test-load-timeout', async ({ manager, fake }) => {
    const outcomes: NativeFeedLoadOutcome[] = [];
    let settle!: (outcome: NativeFeedLoadOutcome) => void;
    const settled = new Promise<NativeFeedLoadOutcome>((resolve) => {
      settle = resolve;
    });
    assert.equal(await manager.attach('slot-timeout', element, {
      onLoadSettled: (outcome) => {
        outcomes.push(outcome);
        settle(outcome);
      },
    }), true);
    assert.equal(await manager.reload('slot-timeout'), true);
    // لا `nativeAdLoaded` ولا `nativeAdFailedToLoad`: المهلة تحسم الشريحة بفشل.
    assert.equal(await settled, 'failed', 'المهلة لم تحسم التحميل');
    assert.deepEqual(outcomes, ['failed'], 'إبلاغ نهاية أكثر من مرة');
    // حدث متأخر بعد المهلة لا يكرر الإبلاغ ولا يغيّر الحالة.
    fake.emit('nativeAdLoaded', { feedId: 'aani-test-load-timeout', slotKey: 'slot-timeout' });
    assert.deepEqual(outcomes, ['failed'], 'تكرار الإبلاغ بعد المهلة');
  }, { loadTimeoutMs: 10 });
});

test('مهلة التحميل: يُحرَّر مقعد الطابور فتستمر المهمة التالية', async () => {
  const feedId = 'aani-test-load-timeout-seat';
  const fake = createFakeApi();
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
    loadTimeoutMs: 10,
  });
  assert.equal(acquired.ok, true);
  if (!acquired.ok) return;

  const queue = createAdPreloadQueue(1);
  const first = queue.prepare('timeout-slot', async () => {
    let settle!: (outcome: NativeFeedLoadOutcome) => void;
    const settled = new Promise<NativeFeedLoadOutcome>((resolve) => {
      settle = resolve;
    });
    const attached = await acquired.manager.attach('slot-queue', element, {
      onLoadSettled: (outcome) => settle(outcome),
    });
    if (!attached) return false;
    await acquired.manager.reload('slot-queue');
    return (await settled) === 'loaded';
  });
  // المقعد محجوز لمهمة لا تصل نهايتها إلا بالمهلة.
  assert.equal(queue.running(), 1, 'مقعد الطابور غير محجوز');
  assert.equal(await first, false, 'المهمة لم تُحسم بفشل بعد المهلة');
  assert.equal(queue.running(), 0, 'مقعد الطابور لم يُحرَّر بعد المهلة');
  // المهمة التالية تبدأ فوراً ولا تعلق خلف تحميل لن ينتهي.
  assert.equal(await queue.prepare('after-timeout', async () => true), true);

  await acquired.manager.destroy();
  acquired.release();
  await destroyNativeFeedManagers();
});

test('فصل المكوّن أثناء التحميل: لا تجاوز للسقف، والمهلة تحسم وتُحرِّر', async () => {
  await withManager('aani-test-detach-pending', async ({ manager }) => {
    const outcomes: NativeFeedLoadOutcome[] = [];
    let settle!: (outcome: NativeFeedLoadOutcome) => void;
    const settled = new Promise<NativeFeedLoadOutcome>((resolve) => {
      settle = resolve;
    });
    assert.equal(await manager.attach('slot-detach', element, {
      onLoadSettled: (outcome) => {
        outcomes.push(outcome);
        settle(outcome);
      },
    }), true);
    assert.equal(await manager.reload('slot-detach'), true);
    await manager.detach('slot-detach');
    // الفصل لا يُحرِّر المقعد قبل نهاية التحميل، فلا يبدأ تحميل ثالث فوق
    // سقف التزامن لمجرد إزالة العنصر.
    await tick();
    assert.deepEqual(outcomes, [], 'حُسم التحميل عند الفصل فتجاوز السقف');
    assert.equal(manager.attached(), 0);
    // المهلة الآمنة تحسم الشريحة بفشل وتُحرِّر المقعد.
    assert.equal(await settled, 'failed', 'المهلة لم تحسم تحميل الشريحة المفصولة');
    assert.deepEqual(outcomes, ['failed']);
  }, { loadTimeoutMs: 20 });
});

test('تدمير المدير أثناء تحميل معلّق ينتهي بالمهلة بلا تعلّق', async () => {
  const feedId = 'aani-test-destroy-pending';
  const fake = createFakeApi();
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId,
    loadTimeoutMs: 20,
  });
  assert.equal(acquired.ok, true);
  if (!acquired.ok) return;

  const outcomes: NativeFeedLoadOutcome[] = [];
  assert.equal(await acquired.manager.attach('slot-destroy', element, {
    onLoadSettled: (outcome) => outcomes.push(outcome),
  }), true);
  assert.equal(await acquired.manager.reload('slot-destroy'), true);
  // التدمير ينتظر نهاية التحميل، والمهلة تضمن نهايتها بفشل فلا يتعلّق.
  await acquired.manager.destroy();
  assert.deepEqual(outcomes, ['failed'], 'التدمير لم ينته بفشل محسوم');
  acquired.release();
  await destroyNativeFeedManagers();
});


test('حجز انتهى أثناء انتظار الطابور: لا تأكيد ظهور ولا احتساب غير حقيقي', async () => {
  const calls: string[] = [];
  let now = 1_000;
  const tracker = createNativeFeedImpressionTracker({
    reserve: async () => {
      calls.push('reserve');
      return { allowed: true, impressionId: 'imp-ttl' };
    },
    confirm: async (impressionId: string) => {
      calls.push(`confirm:${impressionId}`);
      return true;
    },
    cancel: async (impressionId: string) => {
      calls.push(`cancel:${impressionId}`);
      return true;
    },
    now: () => now,
  });
  await tracker.start();
  // تأخّر الإعلان أطول من صلاحية الحجز (دقيقتان): لا يُثبَّت ظهور لم يقع.
  now += AD_RESERVATION_TTL_MS;
  await tracker.impression();
  assert.deepEqual(calls, ['reserve', 'cancel:imp-ttl'], 'تأكيد ظهور بحجز منتهٍ');
  assert.equal(tracker.confirmed(), false, 'احتساب ظهور غير مؤكد');
});

test('التنقل Feed ← Reels ← الشعبية: لا يُنشأ التدفق الثالث قبل انتهاء destroy لمدير سابق', async () => {
  const fakeHome = createFakeApi({ destroyHangs: true });
  const fakeReels = createFakeApi();
  const fakePopularity = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let homeAcquired: Acquired | null = null;
  let reelsAcquired: Acquired | null = null;
  let popularityAcquired: Acquired | null = null;
  try {
    homeAcquired = await acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    });
    reelsAcquired = await acquireNativeFeedManager({
      api: fakeReels.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-reels',
    });
    assert.equal(homeAcquired.ok, true);
    assert.equal(reelsAcquired.ok, true);
    if (!homeAcquired.ok || !reelsAcquired.ok) return;
    assert.equal(homeAcquired.manager.feedId, 'aani-home_feed');
    assert.equal(reelsAcquired.manager.feedId, 'aani-reels');

    // التطبيق له ثلاثة تدفقات، والإضافة تسمح بمديرين نشطين: الثالث ينتظر
    // ولا يُرسل create قبل تحرير مورد سابق.
    let thirdSettled = false;
    const thirdAttempt = acquireNativeFeedManager({
      api: fakePopularity.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-popularity-sheet',
    }).then((result) => {
      thirdSettled = true;
      return result;
    });
    await tick(30);
    assert.equal(fakePopularity.createCalls(), 0, 'أُنشئ تدفق ثالث قبل تحرير مورد سابق');
    assert.equal(thirdSettled, false, 'الثالث لم ينتظر مقعداً');
    assert.equal(fakeHome.destroyCalls(), 0);
    assert.equal(fakeReels.destroyCalls(), 0);

    // الخروج من Feed: يبدأ destroy لكن مقعده يبقى محجوزاً حتى ينتهي فعلاً.
    homeAcquired.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 1, 'لم يبدأ destroy للتدمير');
    assert.equal(fakeHome.calls.includes('destroyed'), false, 'انتهى destroy فوراً');
    assert.equal(fakePopularity.createCalls(), 0, 'أُنشئ الثالث قبل انتهاء destroy');
    assert.equal(thirdSettled, false, 'الثالث أُنشئ أثناء destroy الجاري');

    // انتهاء destroy: يُحرَّر المقعد فيُنشأ الثالث (والـReels ما زال نشطاً = 2).
    fakeHome.releaseDestroy();
    await tick(20);
    const third = await thirdAttempt;
    popularityAcquired = third;
    assert.equal(third.ok, true, 'الثالث لم يُنشأ بعد نهاية destroy');
    assert.equal(fakePopularity.createCalls(), 1);
    if (!third.ok) return;
    assert.equal(third.manager.feedId, 'aani-popularity-sheet');
    assert.equal(await third.manager.attach('popularity-slot', element), true);
    assert.equal(third.manager.attached(), 1);
    assert.equal(fakeHome.createCalls(), 1);
    assert.equal(fakeReels.createCalls(), 1);
    assert.equal(fakePopularity.createCalls(), 1);
  } finally {
    if (homeAcquired?.ok) homeAcquired.release();
    if (reelsAcquired?.ok) reelsAcquired.release();
    if (popularityAcquired?.ok) popularityAcquired.release();
    await tick(20);
    fakeHome.releaseDestroy();
    await tick(20);
    fakeHome.releaseDestroy();
    await destroyNativeFeedManagers();
  }
});

test('إعادة فتح Feed أثناء destroy معلّق وحدّ التوافق ممتلئ: لا جلسة ثالثة قبل نهاية destroy', async () => {
  const fakeHome = createFakeApi({ destroyHangs: true });
  const fakeReels = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let home1: Acquired | null = null;
  let reels: Acquired | null = null;
  let home2: Acquired | null = null;
  let reopenedAttempt: Promise<Acquired> | null = null;
  try {
    home1 = await acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    });
    reels = await acquireNativeFeedManager({
      api: fakeReels.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-reels',
    });
    assert.equal(home1.ok, true);
    assert.equal(reels.ok, true);
    if (!home1.ok || !reels.ok) return;

    // إغلاق Feed الأول: يبدأ destroy لكن مقعده يبقى محجوزاً حتى ينتهي فعلاً.
    // والـReels ما زال نشطاً، فالجلسات النشطة اثنتان = حدّ الإضافة.
    home1.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 1, 'لم يبدأ destroy للجلسة الأولى');

    // إعادة فتح Feed الآن = جلسة ثالثة فوق السقف: تنتظر انتهاء destroy.
    let reopenedSettled = false;
    reopenedAttempt = acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    }).then((result) => {
      reopenedSettled = true;
      return result;
    });
    await tick(20);
    assert.equal(fakeHome.createCalls(), 1, 'أُنشئت جلسة ثالثة قبل انتهاء destroy الأولى');
    assert.equal(reopenedSettled, false, 'إعادة الفتح لم تنتظر destroy');

    fakeHome.releaseDestroy();
    home2 = await reopenedAttempt;
    assert.equal(home2.ok, true, 'لم تُنشأ الجلسة الثانية بعد نهاية destroy');
    assert.equal(fakeHome.createCalls(), 2);
    if (!home2.ok) return;
    assert.notEqual(home2.manager, home1.manager, 'أُعيد استخدام مدير مُدمَّر');
    assert.equal(await home2.manager.attach('slot-second', element), true);
    assert.equal(home2.manager.attached(), 1);
  } finally {
    if (home1?.ok) home1.release();
    if (reels?.ok) reels.release();
    if (home2?.ok) home2.release();
    await tick(20);
    fakeHome.releaseDestroy();
    await tick(20);
    if (!home2 && reopenedAttempt) {
      // فشل الاختبار قبل انتظار إعادة الفتح: يُستكمل الوعد المتأخر ويُحرَّر مديره.
      const late = await reopenedAttempt.catch(() => null);
      if (late?.ok) {
        home2 = late;
        home2.release();
        await tick(20);
        fakeHome.releaseDestroy();
        await tick(20);
      }
    }
    fakeHome.releaseDestroy();
    await tick(20);
    await destroyNativeFeedManagers();
  }
});



test('فشل destroy عند release ثم طلب تدفق جديد: إعادة محاولة تلقائية وتحرير المقعد دون تعليق', async () => {
  const fakeHome = createFakeApi({ destroyFailures: 1 });
  const fakeReels = createFakeApi();
  const fakePopularity = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let homeAcquired: Acquired | null = null;
  let reelsAcquired: Acquired | null = null;
  let popularityAcquired: Acquired | null = null;
  let thirdAttempt: Promise<Acquired> | null = null;
  try {
    homeAcquired = await acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    });
    reelsAcquired = await acquireNativeFeedManager({
      api: fakeReels.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-reels',
    });
    assert.equal(homeAcquired.ok, true);
    assert.equal(reelsAcquired.ok, true);
    if (!homeAcquired.ok || !reelsAcquired.ok) return;

    // إغلاق Feed: release يبدأ destroy فيرفض، والمقعد يبقى محجوزاً والمدير
    // يبقى مرجعه في حالة التدمير (لا يُحذف ولا يُحرَّر مقعده).
    homeAcquired.release();
    await tick(30);
    assert.equal(fakeHome.destroyCalls(), 1, 'لم تُحاول destroy للجلسة الأولى');
    assert.equal(fakeHome.calls.includes('destroy:fail'), true, 'لم يُحاكَ رفض destroy');

    // طلب تدفق جديد (الشعبية): acquire يعيد محاولة destroy تلقائياً، ثم يُحرَّر
    // المقعد فيُنشأ التدفق الجديد دون تعليق.
    let thirdSettled = false;
    thirdAttempt = acquireNativeFeedManager({
      api: fakePopularity.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-popularity-sheet',
    }).then((result) => {
      thirdSettled = true;
      return result;
    });
    await tick(30);
    assert.equal(thirdSettled, true, 'التدفق الجديد لم يُنشأ (تعليق)');
    assert.equal(fakeHome.destroyCalls(), 2, 'لم تُعَد محاولة destroy من مسار acquire');
    const third = await thirdAttempt;
    popularityAcquired = third;
    assert.equal(third.ok, true, 'الثالث لم يُنشأ بعد نجاح destroy');
    assert.equal(fakePopularity.createCalls(), 1);
    if (!third.ok) return;
    assert.equal(third.manager.feedId, 'aani-popularity-sheet');
    assert.equal(await third.manager.attach('popularity-slot', element), true);
    assert.equal(third.manager.attached(), 1);

    // تكرار release بعد نجاح التدمير: لا raw.destroy إضافي ولا تحرير مكرر.
    homeAcquired.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 2, 'تدمير مكرر بعد نجاح destroy');
  } finally {
    if (homeAcquired?.ok) homeAcquired.release();
    if (reelsAcquired?.ok) reelsAcquired.release();
    if (popularityAcquired?.ok) popularityAcquired.release();
    await tick(20);
    if (thirdAttempt && !popularityAcquired) {
      const late = await thirdAttempt.catch(() => null);
      if (late?.ok) {
        popularityAcquired = late;
        late.release();
      }
    }
    await tick(20);
    await destroyNativeFeedManagers();
  }
});

test('التدمير الناجح وإعادة فتح Feed: لا تسريب للمقعد ولا تحرير مكرر', async () => {
  const fakeHome = createFakeApi();
  const fakeReels = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let home1: Acquired | null = null;
  let reels: Acquired | null = null;
  let home2: Acquired | null = null;
  try {
    home1 = await acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    });
    reels = await acquireNativeFeedManager({
      api: fakeReels.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-reels',
    });
    assert.equal(home1.ok, true);
    assert.equal(reels.ok, true);
    if (!home1.ok || !reels.ok) return;

    // التدمير الناجح يحرر المقعد مرة واحدة فقط.
    home1.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 1, 'لم يُدمَّر مقبض Feed');

    // تكرار release بعد النجاح: لا نداء raw.destroy ثانٍ ولا إنشاء مدير.
    home1.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 1, 'تدمير مكرر بعد نجاح destroy');
    assert.equal(fakeHome.createCalls(), 1, 'تكرار release أنشأ مديراً');

    // إعادة فتح Feed بعد التحرير: مدير جديد بمقعد محرر (لا تسريب).
    home2 = await acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    });
    assert.equal(home2.ok, true, 'لم تُعَد فتح Feed بعد التدمير الناجح');
    assert.equal(fakeHome.createCalls(), 2, 'لم تُنشأ جلسة جديدة بعد تحرير المقعد');
    if (!home2.ok) return;
    assert.notEqual(home2.manager, home1.manager, 'أُعيد استخدام مدير مُدمَّر');
    assert.equal(await home2.manager.attach('slot-reopened', element), true);
    assert.equal(home2.manager.attached(), 1);

    // تحرير وتكرار للجلسة الثانية: destroy مرة واحدة فقط لها أيضاً.
    home2.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 2, 'لم يُدمَّر مقبض Feed الثاني');
    home2.release();
    await tick(20);
    assert.equal(fakeHome.destroyCalls(), 2, 'تدمير مكرر للجلسة الثانية');
  } finally {
    if (home1?.ok) home1.release();
    if (reels?.ok) reels.release();
    if (home2?.ok) home2.release();
    await tick(20);
    await destroyNativeFeedManagers();
  }
});

test('تكرار release بعد فشل destroy: لا يفقد إعادة المحاولة ولا ينشئ مورداً ثالثاً فوق الحد', async () => {
  const fakeHome = createFakeApi({ destroyFailures: 2 });
  const fakeReels = createFakeApi();
  const fakePopularity = createFakeApi();
  const fakeStories = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let home: Acquired | null = null;
  let reels: Acquired | null = null;
  let popularity: Acquired | null = null;
  let stories: Acquired | null = null;
  let storiesAttempt: Promise<Acquired> | null = null;
  try {
    home = await acquireNativeFeedManager({
      api: fakeHome.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-home_feed',
    });
    reels = await acquireNativeFeedManager({
      api: fakeReels.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-reels',
    });
    assert.equal(home.ok, true);
    assert.equal(reels.ok, true);
    if (!home.ok || !reels.ok) return;

    // release الأول: فشل destroy ومقعد الجلسة يبقى محجوزاً.
    home.release();
    await tick(30);
    assert.equal(fakeHome.destroyCalls(), 1, 'لم تُحاول destroy الأولى');
    assert.equal(fakeHome.calls.includes('destroy:fail'), true, 'لم يُحاكَ رفض destroy');

    // تكرار release: يعيد المحاولة (تفشل الثانية أيضاً) ولا ينشئ مديراً بديلاً.
    home.release();
    await tick(30);
    assert.equal(fakeHome.destroyCalls(), 2, 'تكرار release لم يُعِد المحاولة');
    assert.equal(fakeHome.createCalls(), 1, 'تكرار release أنشأ مديراً ثانياً');
    assert.equal(fakeReels.createCalls(), 1, 'أُنشئ مدير لـReels بلا طلب');

    // تكرار release ثالث: يعيد المحاولة وتنجح، ولا ينشئ مديراً بنفسه.
    home.release();
    await tick(30);
    assert.equal(fakeHome.destroyCalls(), 3, 'المحاولة الثالثة لم تحدث');
    assert.equal(fakeHome.createCalls(), 1, 'تكرار release أنشأ مديراً ثالثاً');
    assert.equal(fakeReels.createCalls(), 1, 'أُنشئ مدير لـReels بعد release');

    // بعد نجاح التدمير: تدفق ثالث يُنشأ مرة واحدة (المقعد محرر مرة واحدة).
    popularity = await acquireNativeFeedManager({
      api: fakePopularity.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-popularity-sheet',
    });
    assert.equal(popularity.ok, true, 'لم يُنشأ التدفق الثالث بعد نجاح التدمير');
    assert.equal(fakePopularity.createCalls(), 1);
    if (!popularity.ok) return;

    // الرابع والـReels + الشعبية نشطان (2): ينتظر ولا يُنشأ فوق الحد.
    let storiesSettled = false;
    storiesAttempt = acquireNativeFeedManager({
      api: fakeStories.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-stories',
    }).then((result) => {
      storiesSettled = true;
      return result;
    });
    await tick(30);
    assert.equal(fakeStories.createCalls(), 0, 'أُنشئ تدفق رابع فوق حدّ المقعدين');
    assert.equal(storiesSettled, false, 'الرابع لم ينتظر المقعد');
  } finally {
    if (home?.ok) home.release();
    if (reels?.ok) reels.release();
    if (popularity?.ok) popularity.release();
    await tick(30);
    if (storiesAttempt && !stories) {
      const late = await storiesAttempt.catch(() => null);
      if (late?.ok) {
        stories = late;
        stories.release();
      }
    }
    await tick(20);
    await destroyNativeFeedManagers();
  }
});



test('فشل ready ثم فشل destroy: يُحفظ المدير وتنجح إعادة المحاولة وتحرير المقعد', async () => {
  const fake = createFakeApi({
    failEventsOnce: ['nativeAdFailedToLoad'],
    destroyFailures: 1,
  });
  const fakeOther = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let first: Acquired | null = null;
  let second: Acquired | null = null;
  let other: Acquired | null = null;
  let otherAttempt: Promise<Acquired> | null = null;
  let otherSettled = false;
  try {
    // الإنشاء الأول: ready يفشل ثم destroy يفشل، فيُحفظ المدير ويبقى المقعد.
    first = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-creation-ready-fail',
    });
    assert.equal(first.ok, false, 'الإنشاء نجح رغم فشل ready');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 1, 'لم يُحاول destroy بعد فشل ready');
    assert.equal(fake.calls.includes('destroy:fail'), true, 'لم يفشل destroy');
    assert.equal(fake.listenerCount('nativeAdImpression'), 0, 'تسرّب مستمع الظهور');
    assert.equal(fake.listenerCount('nativeAdFailedToLoad'), 0, 'تسرّب مستمع الفشل');
    assert.equal(fake.listenerCount('nativeAdLoaded'), 0, 'تسرّب مستمع Loaded');

    // إعادة المحاولة من acquire: تدمير المدير الفاشل ينجح قبل إنشاء البديل.
    second = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-creation-ready-fail',
    });
    assert.equal(second.ok, true, 'إعادة المحاولة لم تنجح بعد فشلي ready وdestroy');
    assert.equal(fake.destroyCalls(), 2, 'لم تُعَد محاولة destroy');
    assert.equal(fake.createCalls(), 2, 'لم يُنشأ مدير جديد بعد نجاح التدمير');
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.equal(destroys.length, 2, 'عدد محاولات destroy غير متوقع');
    assert.equal(creates.length, 2, 'عدد مرات create غير متوقع');
    assert.ok(
      destroys[1] > creates[0] && destroys[1] < creates[1],
      'لم يُنشأ البديل بعد نجاح إعادة تدمير المدير الأول',
    );
    // مستمعات المدير الأول أُزيلت، ومستمعات الثاني مرة واحدة فقط (لا تسريب).
    assert.equal(fake.listenerCount('nativeAdImpression'), 1, 'مستمع ظهور مسرّب أو مكرر');
    assert.equal(fake.listenerCount('nativeAdFailedToLoad'), 1, 'مستمع فشل مسرّب أو مكرر');
    assert.equal(fake.listenerCount('nativeAdLoaded'), 1, 'مستمع Loaded مسرّب أو مكرر');
    assert.equal(fake.listenerCount('nativeAdPaid'), 1, 'مستمع Paid مسرّب أو مكرر');
    if (!second.ok) return;
    assert.equal(await second.manager.attach('slot-ready', element), true);

    // المقعد محرر مرة واحدة: تدفق آخر يُنشأ فوراً (لا تسريب مقعد).
    otherAttempt = acquireNativeFeedManager({
      api: fakeOther.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-after-ready-fail',
    }).then((result) => {
      otherSettled = true;
      return result;
    });
    await tick(30);
    assert.equal(otherSettled, true, 'المقعد لم يُحرَّر بعد نجاح إعادة المحاولة');
    if (otherSettled && otherAttempt) {
      other = await otherAttempt;
      assert.equal(other.ok, true);
    }
  } finally {
    if (second?.ok) second.release();
    if (other?.ok) other.release();
    // إن فشل الاختبار قبل إنشاء الثاني: يُنشّط التدفق إعادة المحاولة للتنظيف.
    if (!second?.ok && first && !first.ok) {
      const cleanup = await acquireNativeFeedManager({
        api: fake.api,
        unitId: 'ca-app-pub-1/2',
        feedId: 'aani-creation-ready-fail',
      }).catch(() => null);
      if (cleanup?.ok) cleanup.release();
    }
    await tick(20);
    if (otherAttempt && !other) {
      const late = await otherAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await tick(20);
    await destroyNativeFeedManagers();
  }
});

test('فشل pause ثم فشل destroy: يُحفظ المدير وتنجح إعادة المحاولة دون تسريب مستمعات', async () => {
  const overlay = createOverlay(true);
  const fake = createFakeApi({ destroyFailures: 1 });
  fake.setPauseFails(true);
  const fakeOther = createFakeApi();
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let first: Acquired | null = null;
  let second: Acquired | null = null;
  let other: Acquired | null = null;
  let otherAttempt: Promise<Acquired> | null = null;
  let otherSettled = false;
  try {
    // الإنشاء الأول: pause يفشل ثم destroy يفشل، فيُحفظ المدير ويبقى المقعد.
    first = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-creation-pause-fail',
      overlay: overlay.overlay,
    });
    assert.equal(first.ok, false, 'الإنشاء نجح رغم فشل pause');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 1, 'لم يُحاول destroy بعد فشل pause');
    assert.equal(fake.calls.includes('pause:fail'), true, 'لم يفشل pause');
    assert.equal(fake.calls.includes('destroy:fail'), true, 'لم يفشل destroy');
    assert.equal(fake.listenerCount('nativeAdImpression'), 0, 'تسرّب مستمع الظهور');
    assert.equal(fake.listenerCount('nativeAdFailedToLoad'), 0, 'تسرّب مستمع الفشل');
    assert.equal(fake.listenerCount('nativeAdLoaded'), 0, 'تسرّب مستمع Loaded');
    assert.equal(fake.listenerCount('nativeAdPaid'), 0, 'تسرّب مستمع Paid');

    // إعادة المحاولة: pause ينجح الآن، وdestroy القديم ينجح قبل إنشاء البديل.
    fake.setPauseFails(false);
    second = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-creation-pause-fail',
      overlay: overlay.overlay,
    });
    assert.equal(second.ok, true, 'إعادة المحاولة لم تنجح بعد فشلي pause وdestroy');
    assert.equal(fake.destroyCalls(), 2, 'لم تُعَد محاولة destroy');
    assert.equal(fake.createCalls(), 2, 'لم يُنشأ مدير جديد بعد نجاح التدمير');
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.equal(destroys.length, 2, 'عدد محاولات destroy غير متوقع');
    assert.equal(creates.length, 2, 'عدد مرات create غير متوقع');
    assert.ok(
      destroys[1] > creates[0] && destroys[1] < creates[1],
      'لم يُنشأ البديل بعد نجاح إعادة تدمير المدير الأول',
    );
    // مستمعات الأول أُزيلت، ومستمعات الثاني مرة واحدة فقط (لا تسريب).
    assert.equal(fake.listenerCount('nativeAdImpression'), 1, 'مستمع ظهور مسرّب أو مكرر');
    assert.equal(fake.listenerCount('nativeAdFailedToLoad'), 1, 'مستمع فشل مسرّب أو مكرر');
    assert.equal(fake.listenerCount('nativeAdLoaded'), 1, 'مستمع Loaded مسرّب أو مكرر');
    assert.equal(fake.listenerCount('nativeAdPaid'), 1, 'مستمع Paid مسرّب أو مكرر');
    if (!second.ok) return;
    assert.equal(await second.manager.attach('slot-pause', element), true);

    // المقعد محرر مرة واحدة: تدفق آخر يُنشأ فوراً.
    otherAttempt = acquireNativeFeedManager({
      api: fakeOther.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-after-pause-fail',
    }).then((result) => {
      otherSettled = true;
      return result;
    });
    await tick(30);
    assert.equal(otherSettled, true, 'المقعد لم يُحرَّر بعد نجاح إعادة المحاولة');
    if (otherSettled && otherAttempt) {
      other = await otherAttempt;
      assert.equal(other.ok, true);
    }
  } finally {
    if (second?.ok) second.release();
    if (other?.ok) other.release();
    // إن فشل الاختبار قبل إنشاء الثاني: إعادة المحاولة للتنظيف.
    if (!second?.ok && first && !first.ok) {
      fake.setPauseFails(false);
      const cleanup = await acquireNativeFeedManager({
        api: fake.api,
        unitId: 'ca-app-pub-1/2',
        feedId: 'aani-creation-pause-fail',
        overlay: overlay.overlay,
      }).catch(() => null);
      if (cleanup?.ok) cleanup.release();
    }
    await tick(20);
    if (otherAttempt && !other) {
      const late = await otherAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await tick(20);
    await destroyNativeFeedManagers();
  }
});



async function runPendingDestroyFailureCase(
  kind: 'attach' | 'detach' | 'reload',
): Promise<void> {
  const feedId = `aani-test-destroy-fail-${kind}`;
  const fake = createFakeApi({
    attachHangs: kind === 'attach',
    detachHangs: kind === 'detach',
    reloadHangs: kind === 'reload',
    destroyFailures: 1,
  });
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let acquired: Acquired | null = null;
  let second: Acquired | null = null;
  let pendingOp: Promise<unknown> | null = null;
  try {
    acquired = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
      loadTimeoutMs: 20,
    });
    assert.equal(acquired.ok, true);
    if (!acquired.ok) return;

    if (kind === 'attach') {
      pendingOp = acquired.manager.attach('slot-a', element);
      await tick();
      assert.equal(fake.calls.includes('attach:slot-a:element'), true, 'الإرفاق لم يبدأ');
    } else {
      assert.equal(await acquired.manager.attach('slot-a', element, kind === 'reload'
        ? { onLoadSettled: () => undefined }
        : undefined), true, 'الشريحة لم تُرفق');
      if (kind === 'detach') {
        pendingOp = acquired.manager.detach('slot-a');
        await tick();
        assert.equal(fake.calls.includes('detach:element'), true, 'الفصل لم يبدأ');
      } else {
        pendingOp = acquired.manager.reload('slot-a');
        await tick();
        assert.equal(fake.calls.includes('reload:slot-a'), true, 'إعادة التحميل لم تبدأ');
      }
    }

    // release يطلب destroy: العملية المعلّقة تمنع raw.destroy ويبقى المقعد والمورد.
    acquired.release();
    await wait(30);
    assert.equal(fake.destroyCalls(), 0, 'استُدعي raw.destroy قبل انتهاء العملية المعلّقة');

    // تنتهي العملية المعلّقة ثم يفشل raw.destroy: يبقى المدير وحالة الفشل.
    if (kind === 'attach') fake.releaseAttach();
    else if (kind === 'detach') fake.releaseDetach();
    else fake.releaseReload();
    await pendingOp?.catch(() => undefined);
    await wait(40);
    assert.equal(fake.destroyCalls(), 1, 'لم تُحاول raw.destroy بعد انتهاء العملية');
    assert.equal(fake.calls.includes('destroy:fail'), true, 'لم يُحاكَ فشل raw.destroy');
    assert.equal(fake.createCalls(), 1, 'أُنشئ بديل قبل نجاح التدمير السابق');

    // طلب تدفق جديد لنفس المكان: إعادة التدمير تنجح أولاً ثم يُنشأ البديل.
    second = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
      loadTimeoutMs: 20,
    });
    assert.equal(second.ok, true, 'إعادة المحاولة لم تنجح بعد فشل raw.destroy');
    assert.equal(fake.destroyCalls(), 2, 'لم تُعَد محاولة raw.destroy');
    assert.equal(fake.createCalls(), 2, 'لم يُنشأ البديل بعد نجاح التدمير');
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.equal(destroys.length, 2, `عدد محاولات destroy (${kind}) غير متوقع`);
    assert.equal(creates.length, 2, `عدد مرات create (${kind}) غير متوقع`);
    assert.ok(
      destroys[1] > creates[0] && destroys[1] < creates[1],
      `لم يُنشأ البديل بعد نجاح التدمير السابق (${kind})`,
    );
    if (!second.ok) return;
    assert.equal(second.manager.feedId, feedId);
  } finally {
    if (kind === 'attach') fake.releaseAttach();
    else if (kind === 'detach') fake.releaseDetach();
    else fake.releaseReload();
    if (acquired?.ok) acquired.release();
    if (second?.ok) second.release();
    await tick(30);
    await destroyNativeFeedManagers();
  }
}

for (const kind of ['attach', 'detach', 'reload'] as const) {
  test(`تعليق ${kind} ثم destroy وفشل raw.destroy ثم نجاح إعادة المحاولة`, async () => {
    await runPendingDestroyFailureCase(kind);
  });
}



const SENSITIVE_NATIVE_LOG_JWT =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-value';

function sensitiveNativeLogError(): Error {
  return new Error(
    'accessToken=SECRET_ACCESS apiKey=SECRET_APIKEY '
    + 'Cookie: session=SECRET_COOKIE Authorization: Bearer SECRET_BEARER '
    + `credentials=SECRET_CRED ${SENSITIVE_NATIVE_LOG_JWT} user@example.com`,
  );
}

function assertSanitizedNativeLog(warnings: string[], prefix: string): void {
  const line = warnings.find((warning) => warning.includes(prefix));
  assert.ok(line, `لم يُسجَّل الفشل: ${prefix}`);
  for (const secret of [
    'SECRET_ACCESS',
    'SECRET_APIKEY',
    'SECRET_COOKIE',
    'SECRET_BEARER',
    'SECRET_CRED',
    'eyJhbGciOiJIUzI1NiJ9',
    'signature-value',
    'user@example.com',
  ]) {
    assert.equal(line?.includes(secret), false, `تسرّب ${secret} في: ${line}`);
  }
  for (const key of ['accessToken', 'apiKey', 'Cookie', 'Authorization', 'credentials']) {
    assert.ok(line?.includes(key), `اسم المفتاح محجوب: ${key}`);
  }
  assert.ok(line?.includes('[محجوب]'), `البديل غائب في: ${line}`);
  assert.equal(line?.includes('[object Object]'), false, 'سُجّل كائن الخطأ الخام');
}

test('سجل pause failed ينقّي الخطأ ولا يسجّل الكائن الخام', async () => {
  const fake = createFakeApi({ pauseError: sensitiveNativeLogError() });
  fake.setPauseFails(true);
  const manager = createDirectManager({
    feedId: 'aani-test-log-pause-failed',
    fake,
    prepareTimeoutMs: 20,
  });
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    assert.equal(await manager.pause(), false);
    assertSanitizedNativeLog(warnings, 'native feed pause failed');
  } finally {
    console.warn = originalWarn;
    await manager.destroy().catch(() => undefined);
    await destroyNativeFeedManagers();
  }
});

test('سجل resume failed ينقّي الخطأ ولا يسجّل الكائن الخام', async () => {
  const fake = createFakeApi({ resumeError: sensitiveNativeLogError() });
  const manager = createDirectManager({
    feedId: 'aani-test-log-resume-failed',
    fake,
    prepareTimeoutMs: 20,
  });
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    assert.equal(await manager.pause(), true);
    assert.equal(manager.resume(), false);
    assertSanitizedNativeLog(warnings, 'native feed resume failed');
  } finally {
    console.warn = originalWarn;
    await manager.destroy().catch(() => undefined);
    await destroyNativeFeedManagers();
  }
});

test('سجل invalidateLayout failed ينقّي الخطأ ولا يسجّل الكائن الخام', async () => {
  const fake = createFakeApi({ invalidateError: sensitiveNativeLogError() });
  const manager = createDirectManager({
    feedId: 'aani-test-log-invalidate-failed',
    fake,
    prepareTimeoutMs: 20,
  });
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    assert.equal(await manager.invalidateLayout(), false);
    assertSanitizedNativeLog(warnings, 'native feed invalidateLayout failed');
  } finally {
    console.warn = originalWarn;
    await manager.destroy().catch(() => undefined);
    await destroyNativeFeedManagers();
  }
});

test('سجل destroy failed ينقّي الخطأ ولا يسجّل الكائن الخام', async () => {
  const fake = createFakeApi({
    destroyFailures: 1,
    destroyError: sensitiveNativeLogError(),
  });
  const acquired = await acquireNativeFeedManager({
    api: fake.api,
    unitId: 'ca-app-pub-1/2',
    feedId: 'aani-test-log-destroy-failed',
    prepareTimeoutMs: 20,
  });
  assert.equal(acquired.ok, true);
  if (!acquired.ok) return;
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    acquired.release();
    await tick(30);
    assertSanitizedNativeLog(warnings, 'native feed manager destroy failed');
  } finally {
    console.warn = originalWarn;
    await acquired.manager.destroy().catch(() => undefined);
    await destroyNativeFeedManagers();
  }
});



test('مهلة ready الأولية: فشل محكوم وحجر آمن بلا تدمير أو تحرير مبكر للمقعد', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ hangEvents: ['nativeAdImpression'] });
  const feedId = 'aani-test-init-ready-timeout';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let firstAttempt: Promise<Acquired> | null = null;
  let secondAttempt: Promise<Acquired> | null = null;
  try {
    firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0, 'دُمّر المقبض وready ما زال معلّقاً');

    t.mock.timers.tick(20);
    await flushMicrotasks();
    const acquired = await firstAttempt;
    assert.equal(acquired.ok, false, 'الإنشاء نجح رغم تعليق ready');
    assert.equal(acquired.ok === false ? acquired.reason : null, 'error');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0, 'دُمّر المقبض وready ما زال معلّقاً');

    let secondSettled = false;
    secondAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    }).then((result) => {
      secondSettled = true;
      return result;
    });
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 0, 'دُمّر قبل نهاية ready');
    assert.equal(fake.createCalls(), 1, 'أُنشئ بديل قبل نهاية ready');
    assert.equal(secondSettled, false, 'الثاني لم ينتظر الحجر');

    fake.releaseHang();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'لم يُنفَّذ التنظيف بعد نهاية ready');
    const second = await secondAttempt;
    assert.equal(second.ok, true, 'لم تُنشأ جلسة جديدة بعد التنظيف');
    assert.equal(fake.createCalls(), 2);
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.equal(destroys.length, 1, 'عدد محاولات destroy غير متوقع');
    assert.equal(creates.length, 2, 'عدد مرات create غير متوقع');
    assert.ok(
      destroys[0] > creates[0] && destroys[0] < creates[1],
      'أُنشئ البديل قبل نجاح التنظيف',
    );
    if (second.ok) {
      assert.equal(await second.manager.attach('slot-ready-2', element), true);
    }
  } finally {
    fake.releaseHang();
    t.mock.timers.runAll();
    await flushMicrotasks();
    for (const attempt of [firstAttempt, secondAttempt]) {
      if (!attempt) continue;
      const late = await attempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('مهلة pause الأولية: فشل محكوم وحجر آمن بلا تدمير أو تحرير مبكر للمقعد', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const overlay = createOverlay(true);
  const fake = createFakeApi();
  fake.blockPause();
  const feedId = 'aani-test-init-pause-timeout';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let firstAttempt: Promise<Acquired> | null = null;
  let secondAttempt: Promise<Acquired> | null = null;
  try {
    firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      overlay: overlay.overlay,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.calls.includes('pause:start'), true, 'لم يبدأ pause الأولي');
    assert.equal(fake.destroyCalls(), 0, 'دُمّر المقبض وpause ما زال معلّقاً');

    t.mock.timers.tick(20);
    await flushMicrotasks();
    const acquired = await firstAttempt;
    assert.equal(acquired.ok, false, 'الإنشاء نجح رغم تعليق pause');
    assert.equal(acquired.ok === false ? acquired.reason : null, 'error');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0, 'دُمّر المقبض وpause ما زال معلّقاً');

    let secondSettled = false;
    secondAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      overlay: overlay.overlay,
      prepareTimeoutMs: 20,
    }).then((result) => {
      secondSettled = true;
      return result;
    });
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 0, 'دُمّر قبل نهاية pause');
    assert.equal(fake.createCalls(), 1, 'أُنشئ بديل قبل نهاية pause');
    assert.equal(secondSettled, false, 'الثاني لم ينتظر الحجر');

    fake.finishPause();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'لم يُنفَّذ التنظيف بعد نهاية pause');
    const second = await secondAttempt;
    assert.equal(second.ok, true, 'لم تُنشأ جلسة جديدة بعد التنظيف');
    assert.equal(fake.createCalls(), 2);
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.equal(destroys.length, 1, 'عدد محاولات destroy غير متوقع');
    assert.equal(creates.length, 2, 'عدد مرات create غير متوقع');
    assert.ok(
      destroys[0] > creates[0] && destroys[0] < creates[1],
      'أُنشئ البديل قبل نجاح التنظيف',
    );
  } finally {
    fake.finishPause();
    t.mock.timers.runAll();
    await flushMicrotasks();
    for (const attempt of [firstAttempt, secondAttempt]) {
      if (!attempt) continue;
      const late = await attempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('حل later بعد مهلة ready: تنظيف عبر retirement مرة واحدة ولا إعادة استخدام', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ hangEvents: ['nativeAdImpression'] });
  const feedId = 'aani-test-init-late-ready';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let nextAttempt: Promise<Acquired> | null = null;
  try {
    const firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const acquired = await firstAttempt;
    assert.equal(acquired.ok, false, 'الإنشاء نجح رغم تعليق ready');
    assert.equal(fake.destroyCalls(), 0, 'دُمّر قبل نهاية ready');

    const beforeResolve = fake.calls.length;
    fake.releaseHang();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'لم يُنفَّذ التنظيف بعد الحل المتأخر');
    const afterResolve = fake.calls.slice(beforeResolve);
    assert.equal(afterResolve.some((call) => call.startsWith('attach:')), false, 'إرفاق بعد الحل');
    assert.equal(afterResolve.some((call) => call.startsWith('reload:')), false, 'تحميل بعد الحل');
    assert.equal(afterResolve.includes('resume'), false, 'استئناف بعد الحل');
    t.mock.timers.tick(20);
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر بعد الحل المتأخر');

    nextAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    const next = await nextAttempt;
    assert.equal(next.ok, true, 'لم تُنشأ جلسة جديدة بعد التنظيف');
    assert.equal(fake.createCalls(), 2, 'أُعيد استخدام المدير المحجور');
    if (!next.ok) return;
    assert.equal(await next.manager.attach('slot-late', element), true);
  } finally {
    fake.releaseHang();
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (nextAttempt) {
      const late = await nextAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('فشل تنظيف المدير المحجور مرة: يبقى محتجزاً ثم تنجح إعادة المحاولة', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({
    hangEvents: ['nativeAdImpression'],
    destroyFailures: 1,
  });
  const feedId = 'aani-test-init-cleanup-retry';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let retryAttempt: Promise<Acquired> | null = null;
  try {
    const firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const acquired = await firstAttempt;
    assert.equal(acquired.ok, false, 'الإنشاء نجح رغم تعليق ready');
    fake.releaseHang();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'لم تُحاول إعادة/تنظيف');
    assert.equal(fake.calls.includes('destroy:fail'), true, 'لم يُحاكَ فشل التنظيف');
    assert.equal(fake.createCalls(), 1, 'أُنشئ بديل رغم فشل التنظيف');

    let retrySettled = false;
    retryAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    }).then((result) => {
      retrySettled = true;
      return result;
    });
    await flushMicrotasks();
    assert.equal(retrySettled, true, 'لم تُحسم إعادة المحاولة');
    assert.equal(fake.destroyCalls(), 2, 'لم تُعَد محاولة التنظيف');
    assert.equal(fake.createCalls(), 2, 'لم يُنشأ البديل بعد نجاح التنظيف');
    const retry = await retryAttempt;
    assert.equal(retry.ok, true, 'إعادة المحاولة لم تنجح');
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.ok(
      destroys[1] > creates[0] && destroys[1] < creates[1],
      'أُنشئ البديل قبل نجاح إعادة التنظيف',
    );
  } finally {
    fake.releaseHang();
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (retryAttempt) {
      const late = await retryAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('التجهيز الطبيعي: ready الأولي وpause الأولي كما هما بلا تغيير', async () => {
  const overlay = createOverlay(true);
  const fake = createFakeApi();
  const feedId = 'aani-test-init-normal';
  let acquired: Awaited<ReturnType<typeof acquireNativeFeedManager>> | null = null;
  try {
    acquired = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      overlay: overlay.overlay,
      prepareTimeoutMs: 20,
    });
    assert.equal(acquired.ok, true, 'الإنشاء الطبيعي فشل');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0);
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      1,
      'لم يقع الإيقاف الأولي مرة واحدة',
    );
    if (!acquired.ok) return;
    assert.equal(await acquired.manager.pause(), true, 'الإيقاف المكرر لم يُعدّ ناجحاً');
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      1,
      'تكرر الإيقاف بلا تحوّل',
    );
    assert.equal(await acquired.manager.attach('slot-normal', element), true);
    assert.equal(acquired.manager.attached(), 1);
  } finally {
    if (acquired?.ok) acquired.release();
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
  }
});

test('إنشاء لا يستقر أبداً: فشل محكوم بمهلة التجهيز بلا تدمير ولا بديل فوق المقعد المحجوز', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ createHangs: true });
  const feedId = 'aani-test-create-never-settles';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let secondAttempt: Promise<Acquired> | null = null;
  try {
    const firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.createPending(), true, 'الإنشاء لم يبق معلّقاً');
    assert.equal(fake.destroyCalls(), 0);

    t.mock.timers.tick(20);
    await flushMicrotasks();
    const first = await firstAttempt;
    assert.equal(first.ok, false, 'الإنشاء نجح رغم عدم استقرار create');
    assert.equal(first.ok === false ? first.reason : null, 'error');
    assert.equal(
      first.ok === false && first.error instanceof Error ? first.error.message : '',
      'native feed initialization timed out during create',
    );
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0, 'دُمّر بلا مقبض');

    // الطلب المتأخر قد يُنشئ مقبضاً يملك المقعد: لا بديل لنفس التدفق قبله.
    let secondSettled = false;
    secondAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    }).then((result) => {
      secondSettled = true;
      return result;
    });
    await flushMicrotasks();
    assert.equal(secondSettled, false, 'أُنشئ بديل والإنشاء الأول لم يُحسم');
    assert.equal(fake.createCalls(), 1, 'طلب create ثانٍ قبل حسم الأول');
    assert.equal(fake.destroyCalls(), 0);
  } finally {
    if (fake.createPending()) fake.rejectCreate(new Error('late create abort'));
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (secondAttempt) {
      const late = await secondAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('حل create بعد المهلة: المقبض المتأخر يُدمَّر عبر retirement ولا يُعرَض ولا تُستدعى عليه عملية عادية', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ createHangs: true });
  const feedId = 'aani-test-create-late-resolve';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let nextAttempt: Promise<Acquired> | null = null;
  try {
    const firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(fake.createPending(), true);
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const first = await firstAttempt;
    assert.equal(first.ok, false, 'الإنشاء نجح رغم عدم استقرار create');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0, 'دُمّر قبل حسم create');

    const beforeResolve = fake.calls.length;
    assert.equal(fake.resolveCreate(), true, 'لم يُحل الإنشاء المعلّق');
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'لم يُدمَّر المقبض المتأخر عبر retirement');
    const afterResolve = fake.calls.slice(beforeResolve);
    assert.equal(afterResolve.some((call) => call.startsWith('attach:')), false, 'أُرفق المقبض المتأخر');
    assert.equal(afterResolve.some((call) => call.startsWith('reload:')), false, 'حُمّل المقبض المتأخر');
    assert.equal(afterResolve.some((call) => call.startsWith('listen:')), false, 'سُجّل مستمع على المقبض المتأخر');
    assert.equal(afterResolve.includes('pause:start'), false, 'أُوقف المقبض المتأخر');
    assert.equal(afterResolve.includes('resume'), false, 'استُؤنف المقبض المتأخر');
    t.mock.timers.tick(20);
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'تدمير مكرر للمقبض المتأخر');

    nextAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    const next = await nextAttempt;
    assert.equal(next.ok, true, 'لم تُنشأ جلسة بعد تنظيف المقبض المتأخر');
    assert.equal(fake.createCalls(), 2, 'تُرك المدير المتأخر جاهزاً للاستخدام');
    assert.equal(fake.destroyCalls(), 1);
    if (!next.ok) return;
    assert.equal(await next.manager.attach('slot-after-late-create', element), true);
  } finally {
    if (fake.createPending()) fake.rejectCreate(new Error('late create abort'));
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (nextAttempt) {
      const late = await nextAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('فشل تدمير المقبض المتأخر: يبقى المقعد محجوزاً ويُعاد التنظيف قبل البديل', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ createHangs: true, destroyFailures: 1 });
  const feedId = 'aani-test-create-late-destroy-fail';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let nextAttempt: Promise<Acquired> | null = null;
  try {
    const firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const first = await firstAttempt;
    assert.equal(first.ok, false, 'الإنشاء نجح رغم عدم استقرار create');
    assert.equal(fake.destroyCalls(), 0);

    assert.equal(fake.resolveCreate(), true, 'لم يُحل الإنشاء المعلّق');
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'لم تُحاول إعادة/تنظيف للمقبض المتأخر');
    assert.equal(fake.calls.includes('destroy:fail'), true, 'لم يُحاكَ فشل تدمير المقبض المتأخر');
    assert.equal(fake.createCalls(), 1, 'أُنشئ بديل رغم فشل تنظيف المقبض المتأخر');

    nextAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    const next = await nextAttempt;
    assert.equal(next.ok, true, 'لم يُنشأ البديل بعد نجاح إعادة التنظيف');
    assert.equal(fake.destroyCalls(), 2, 'لم تُعَد محاولة تنظيف المقبض المتأخر');
    assert.equal(fake.createCalls(), 2);
    const destroys = fake.calls
      .map((call, index) => (call === 'destroy' ? index : -1))
      .filter((index) => index >= 0);
    const creates = fake.calls
      .map((call, index) => (call.startsWith('create:') ? index : -1))
      .filter((index) => index >= 0);
    assert.ok(
      destroys[1] > creates[0] && destroys[1] < creates[1],
      'أُنشئ البديل قبل نجاح إعادة التنظيف',
    );
    if (next.ok) {
      assert.equal(await next.manager.attach('slot-retry-late-destroy', element), true);
    }
  } finally {
    if (fake.createPending()) fake.rejectCreate(new Error('late create abort'));
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (nextAttempt) {
      const late = await nextAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('رفض create بعد المهلة: تحرير المقعد مرة واحدة بلا مدير وهمي', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ createHangs: true });
  const feedId = 'aani-test-create-late-reject';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let nextAttempt: Promise<Acquired> | null = null;
  try {
    const firstAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const first = await firstAttempt;
    assert.equal(first.ok, false, 'الإنشاء نجح رغم عدم استقرار create');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0);

    const beforeReject = fake.calls.length;
    assert.equal(fake.rejectCreate(new Error('late create rejected')), true);
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 0, 'دُمّر بلا مقبض');
    assert.equal(
      fake.calls.slice(beforeReject).some((call) => call.startsWith('destroy')),
      false,
      'تدمير بعد رفض الإنشاء المتأخر',
    );

    nextAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    const next = await nextAttempt;
    assert.equal(next.ok, true, 'لم تُنشأ جلسة بعد رفض الإنشاء المتأخر');
    assert.equal(fake.createCalls(), 2, 'تُرك مدير وهمي بعد الرفض');
    assert.equal(fake.destroyCalls(), 0);
    if (next.ok) {
      assert.equal(await next.manager.attach('slot-after-reject', element), true);
    }
  } finally {
    if (fake.createPending()) fake.rejectCreate(new Error('late create abort'));
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (nextAttempt) {
      const late = await nextAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('الإنشاء الطبيعي قبل المهلة: إرفاق عادي ثم تدمير كما هو', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi();
  const feedId = 'aani-test-create-normal';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let acquiredAttempt: Promise<Acquired> | null = null;
  try {
    acquiredAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    const acquired = await acquiredAttempt;
    assert.equal(acquired.ok, true, 'الإنشاء الطبيعي فشل');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0);
    if (!acquired.ok) return;
    assert.equal(await acquired.manager.attach('slot-normal-create', element), true);
    // المؤقت أُلغي عند نجاح create: لا مهلة ولا تنظيف لاحق بعد حدّها.
    t.mock.timers.tick(20);
    await flushMicrotasks();
    assert.equal(acquired.manager.attached(), 1, 'أُزيلت الشريحة بعد انقضاء مهلة التجهيز');
    assert.equal(fake.destroyCalls(), 0, 'تدمير بعد نجاح الإنشاء');
  } finally {
    t.mock.timers.runAll();
    await flushMicrotasks();
    if (acquiredAttempt) {
      const late = await acquiredAttempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('حصول متزامن بعد مهلة create: طلب واحد لكل الجميع ولا مقابض مكررة', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fake = createFakeApi({ createHangs: true });
  const feedId = 'aani-test-create-concurrent';
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  const attempts: Array<Promise<Acquired>> = [];
  try {
    const timedOutAttempt = acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId,
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(fake.createPending(), true);
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const timedOut = await timedOutAttempt;
    assert.equal(timedOut.ok, false, 'الإنشاء الأول لم يُحسم بأول مهلة');
    assert.equal(fake.createCalls(), 1);
    assert.equal(fake.destroyCalls(), 0, 'دُمّر قبل نهاية create');

    const settled = [false, false, false];
    for (let i = 0; i < settled.length; i += 1) {
      attempts.push(acquireNativeFeedManager({
        api: fake.api,
        unitId: 'ca-app-pub-1/2',
        feedId,
        prepareTimeoutMs: 20,
      }).then((result) => {
        settled[i] = true;
        return result;
      }));
    }
    await flushMicrotasks();
    assert.deepEqual(settled, [false, false, false], 'استُخدم مدير قبل حسم الإنشاء الأول');
    assert.equal(fake.createCalls(), 1, 'طُلبت مقابض بديلة أثناء حسم الأول');
    assert.equal(fake.destroyCalls(), 0, 'دُمّر قبل حسم الأول');

    assert.equal(fake.resolveCreate(), true, 'لم يُحل الإنشاء المعلّق');
    await flushMicrotasks();
    assert.deepEqual(settled, [true, true, true], 'لم تُحسم كل الطلبات المتزامنة');
    const results = await Promise.all(attempts);
    for (const result of results) {
      assert.equal(result.ok, true, 'أحد الطلبات المتزامنة فشل');
    }
    const managers = results.map((result) => (result.ok ? result.manager : null));
    assert.ok(managers[0], 'لا مدير للطلب الأول');
    assert.equal(managers[1], managers[0], 'مدير مختلف للطلب الثاني');
    assert.equal(managers[2], managers[0], 'مدير مختلف للطلب الثالث');
    assert.equal(fake.createCalls(), 2, 'عدد مرات إنشاء المقابض غير متوقع');
    assert.equal(fake.destroyCalls(), 1, 'لم يُدمَّر المقبض المتأخر مرة واحدة');

    const manager = managers[0];
    if (!manager) return;
    assert.equal(await manager.attach('slot-concurrent', element), true);
    assert.equal(manager.attached(), 1);

    const releases = results.map((result) => (
      result.ok ? result.release : () => undefined
    ));
    releases[0]();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'دُمّر المدير قبل آخر مرجع');
    releases[1]();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 1, 'دُمّر المدير مع مرجع واحد باقٍ');
    releases[2]();
    await flushMicrotasks();
    assert.equal(fake.destroyCalls(), 2, 'لم يُدمَّر المدير بعد آخر مرجع');
  } finally {
    if (fake.createPending()) fake.rejectCreate(new Error('late create abort'));
    t.mock.timers.runAll();
    await flushMicrotasks();
    for (const attempt of attempts) {
      const late = await attempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

test('حدّ مهلة create: حسم واحد فقط بلا تنظيف أو نشر مكرر', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const beforeFake = createFakeApi({ createHangs: true });
  const atFake = createFakeApi({ createHangs: true });
  type Acquired = Awaited<ReturnType<typeof acquireNativeFeedManager>>;
  let beforeAttempt: Promise<Acquired> | null = null;
  let atAttempt: Promise<Acquired> | null = null;
  try {
    // قبل الحدّ بلحظة: الحل يسبق المؤقت فينجح الطلب ولا تنظيف.
    beforeAttempt = acquireNativeFeedManager({
      api: beforeFake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-create-boundary-before',
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(beforeFake.createPending(), true);
    t.mock.timers.tick(19);
    await flushMicrotasks();
    assert.equal(beforeFake.resolveCreate(), true, 'لم يُحل إنشاء ما قبل الحدّ');
    await flushMicrotasks();
    const before = await beforeAttempt;
    assert.equal(before.ok, true, 'حُسم الإنشاء قبل المهلة خطأً');
    assert.equal(beforeFake.destroyCalls(), 0);
    t.mock.timers.tick(1);
    await flushMicrotasks();
    assert.equal(beforeFake.destroyCalls(), 0, 'نُظّف نجاح عند الحدّ');
    if (before.ok) {
      assert.equal(await before.manager.attach('slot-boundary-before', element), true);
    }

    // عند الحدّ نفسه: المؤقت يسبق الحل فيفشل الطلب مرة واحدة ثم يُنظَّف المتأخر.
    atAttempt = acquireNativeFeedManager({
      api: atFake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-create-boundary-at',
      prepareTimeoutMs: 20,
    });
    await flushMicrotasks();
    assert.equal(atFake.createPending(), true);
    t.mock.timers.tick(20);
    await flushMicrotasks();
    const at = await atAttempt;
    assert.equal(at.ok, false, 'نجح الإنشاء عند حدّ المهلة');
    assert.equal(
      at.ok === false && at.error instanceof Error ? at.error.message : '',
      'native feed initialization timed out during create',
    );
    assert.equal(atFake.destroyCalls(), 0, 'دُمّر عند المهلة بلا مقبض');
    const beforeResolve = atFake.calls.length;
    assert.equal(atFake.resolveCreate(), true, 'لم يُحل إنشاء الحدّ المتأخر');
    await flushMicrotasks();
    assert.equal(atFake.destroyCalls(), 1, 'لم يُنظَّف مقبض الحدّ مرة واحدة');
    const lateCalls = atFake.calls.slice(beforeResolve);
    assert.equal(lateCalls.includes('destroy'), true);
    assert.equal(lateCalls.some((call) => call.startsWith('attach:')), false, 'إرفاق عند الحدّ');
    t.mock.timers.tick(20);
    await flushMicrotasks();
    assert.equal(atFake.destroyCalls(), 1, 'تدمير مكرر بعد الحدّ');
    assert.equal(atFake.createCalls(), 1, 'أُنشئ بديل تلقائي عند الحدّ');
  } finally {
    if (beforeFake.createPending()) beforeFake.rejectCreate(new Error('late create abort'));
    if (atFake.createPending()) atFake.rejectCreate(new Error('late create abort'));
    t.mock.timers.runAll();
    await flushMicrotasks();
    for (const attempt of [beforeAttempt, atAttempt]) {
      if (!attempt) continue;
      const late = await attempt.catch(() => null);
      if (late?.ok) late.release();
    }
    await flushMicrotasks();
    await destroyNativeFeedManagers();
    await flushMicrotasks();
    t.mock.timers.reset();
  }
});

/** عنصر DOM وهمي للتغطية: صفات + سلسلة آباء + مطابقة استثناء واحدة. */
type FakeOverlayElement = {
  attrs: Record<string, string>;
  parentElement: FakeOverlayElement | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  matches(selector: string): boolean;
  setAttrs(next: Record<string, string>): void;
};

/** موزّع طفرات الصفات الفعلي للـMutationObserver الوهمي (يُركَّب مع DOM الوهمي). */
let activeAttributeMutation: ((node: FakeOverlayElement, name: string) => void) | null = null;

function fakeOverlayElement(
  attrs: Record<string, string>,
  parent: FakeOverlayElement | null = null,
): FakeOverlayElement {
  const node: FakeOverlayElement = {
    attrs: { ...attrs },
    parentElement: parent,
    getAttribute(name) {
      return name in node.attrs ? node.attrs[name] : null;
    },
    setAttribute(name, value) {
      node.attrs[name] = value;
      activeAttributeMutation?.(node, name);
    },
    removeAttribute(name) {
      delete node.attrs[name];
      activeAttributeMutation?.(node, name);
    },
    matches(selector) {
      const match = /^\[([^=\]]+)="([^"]*)"\]$/.exec(selector.trim());
      if (!match) return false;
      return node.attrs[match[1]] === match[2];
    },
    setAttrs(next) {
      node.attrs = { ...next };
    },
  };
  return node;
}

/**
 * DOM وهمي + MutationObserver يحاكي `observe(target, options)` و`attributeFilter`
 * فعلاً: الطفرة لا توقظ المراقب إلا إذا كانت الصفة داخل المرشّح، والعنصر داخل
 * الهدف مع `subtree`، ثم يُنفَّذ الـcallback في ميكروتاسك مثل المتصفح.
 */
function installFakeOverlayDocument(initial: FakeOverlayElement[]) {
  const globals = globalThis as unknown as {
    document?: unknown;
    MutationObserver?: unknown;
  };
  const originalDocument = globals.document;
  const originalObserver = globals.MutationObserver;
  const previousMutation = activeAttributeMutation;
  const body = fakeOverlayElement({});
  let candidates = initial;
  let callbackCalls = 0;

  type FakeObserverOptions = {
    attributes?: boolean;
    subtree?: boolean;
    childList?: boolean;
    attributeFilter?: string[];
  };

  const observers = new Set<FakeMutationObserver>();

  class FakeMutationObserver {
    readonly callback: () => void;
    target: FakeOverlayElement | null = null;
    options: FakeObserverOptions = {};
    active = false;

    constructor(callback: () => void) {
      this.callback = callback;
    }

    observe(target: Element, options?: FakeObserverOptions): void {
      this.target = target as unknown as FakeOverlayElement;
      this.options = options ?? {};
      this.active = true;
      observers.add(this);
    }

    disconnect(): void {
      this.active = false;
      observers.delete(this);
    }

    notify(): void {
      if (!this.active) return;
      callbackCalls += 1;
      queueMicrotask(() => this.callback());
    }
  }

  const isInsideObservedTarget = (target: FakeOverlayElement, node: FakeOverlayElement): boolean => {
    let current: FakeOverlayElement | null = node;
    while (current) {
      if (current === target) return true;
      current = current.parentElement;
    }
    return false;
  };

  const dispatchAttributeMutation = (node: FakeOverlayElement, name: string): void => {
    for (const observer of [...observers]) {
      if (!observer.active) continue;
      const options = observer.options;
      if (!options.attributes) continue;
      const filter = options.attributeFilter;
      if (Array.isArray(filter) && !filter.includes(name)) continue;
      const target = observer.target;
      if (!target) continue;
      if (!options.subtree && target !== node) continue;
      if (!isInsideObservedTarget(target, node)) continue;
      observer.notify();
    }
  };

  activeAttributeMutation = dispatchAttributeMutation;
  globals.MutationObserver = FakeMutationObserver;
  globals.document = {
    body,
    querySelectorAll: () => candidates,
  };

  return {
    body,
    setCandidates(next: FakeOverlayElement[]) {
      candidates = next;
      // تغيير الأطفال/القائمة: يُوقظ المراقبين المتصلين (childList/subtree).
      for (const observer of [...observers]) {
        if (!observer.active) continue;
        if (observer.options.childList || observer.options.subtree) observer.notify();
      }
    },
    observedAttributeFilters: (): Array<string[] | undefined> => (
      [...observers].map((observer) => observer.options.attributeFilter)
    ),
    callbackCalls: () => callbackCalls,
    restore() {
      globals.document = originalDocument;
      globals.MutationObserver = originalObserver;
      activeAttributeMutation = previousMutation;
    },
  };
}

test('تغطية مغلقة لا تُعدّ نافذة مفتوحة: aria-modal=false أو aria-hidden في السلف', () => {
  const wrapper = fakeOverlayElement({ 'aria-hidden': 'true' });
  const closedPublishOptions = fakeOverlayElement(
    { role: 'dialog', 'aria-modal': 'false', 'aria-hidden': 'true' },
    wrapper,
  );
  assert.equal(isOpenOverlayElement(closedPublishOptions), false, 'قائمة النشر المغلقة نافذة مفتوحة');

  // نافذة مفتوحة فعلية: aria-modal=true وبلا aria-hidden.
  const openDialog = fakeOverlayElement({ role: 'dialog', 'aria-modal': 'true' });
  assert.equal(isOpenOverlayElement(openDialog), true, 'نافذة مفتوحة لم تُكتشف');

  // سلف مخفي: النافذة نفسها بلا aria-hidden لكن سلفها مخفي.
  const hiddenAncestor = fakeOverlayElement({ 'aria-hidden': 'true' });
  const dialogUnderHidden = fakeOverlayElement(
    { role: 'dialog', 'aria-modal': 'true' },
    hiddenAncestor,
  );
  assert.equal(isOpenOverlayElement(dialogUnderHidden), false, 'نافذة تحت سلف مخفي');

  // Radix مغلق بحالة data-state.
  const radixClosed = fakeOverlayElement({ role: 'dialog', 'data-state': 'closed' });
  assert.equal(isOpenOverlayElement(radixClosed), false, 'نافذة Radix مغلقة');
});

test('قائمة نشر مغلقة: لا pause عند إنشاء المدير، وفتح نافذة يوقف ثم إغلاقها يستأنف', async () => {
  const wrapper = fakeOverlayElement({ 'aria-hidden': 'true' });
  const publishOptions = fakeOverlayElement(
    { role: 'dialog', 'aria-modal': 'false', 'aria-hidden': 'true' },
    wrapper,
  );
  const fakeDom = installFakeOverlayDocument([publishOptions]);
  const overlay = createDocumentOverlayState();
  const fake = createFakeApi();
  let acquired: Awaited<ReturnType<typeof acquireNativeFeedManager>> | null = null;
  try {
    assert.equal(overlay.open(), false, 'القائمة المغلقة عُدّت مفتوحة');
    acquired = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-closed-publish-options',
      overlay,
    });
    assert.equal(acquired.ok, true);
    if (!acquired.ok) return;
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      0,
      'أُوقف الإعلان وقائمة النشر مغلقة',
    );
    assert.equal(await acquired.manager.attach('slot-a', element), true);

    // فتح نافذة حقيقية: إيقاف واحد بعد التحول.
    publishOptions.setAttrs({ role: 'dialog', 'aria-modal': 'true' });
    wrapper.setAttrs({ 'aria-hidden': 'false' });
    fakeDom.setCandidates([publishOptions]);
    await flushMicrotasks();
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      1,
      'فتح النافذة لم يوقف الإعلان',
    );

    // إغلاقها: استئناف مرة واحدة.
    publishOptions.setAttrs({
      role: 'dialog',
      'aria-modal': 'false',
      'aria-hidden': 'true',
    });
    wrapper.setAttrs({ 'aria-hidden': 'true' });
    fakeDom.setCandidates([publishOptions]);
    await flushMicrotasks();
    assert.equal(
      fake.calls.filter((call) => call === 'resume').length,
      1,
      'إغلاق النافذة لم يستأنف الإعلان',
    );
  } finally {
    if (acquired?.ok) {
      await acquired.manager.destroy();
      acquired.release();
    }
    await destroyNativeFeedManagers();
    fakeDom.restore();
  }
});

test('نافذة الشعبية تحمل إعلانها: لا تُعدّ نافذة مغطية لإعلانها، ونافذة أخرى فوقها تُوقفه', async () => {
  const popularity = fakeOverlayElement({
    role: 'dialog',
    'aria-modal': 'true',
    'data-ad-owner': 'popularity-sheet',
  });
  const fakeDom = installFakeOverlayDocument([popularity]);
  const overlay = createDocumentOverlayState('[data-ad-owner="popularity-sheet"]');
  const fake = createFakeApi();
  let acquired: Awaited<ReturnType<typeof acquireNativeFeedManager>> | null = null;
  try {
    assert.equal(overlay.open(), false, 'نافذة الشعبية أوقفت إعلانها');
    acquired = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-popularity-own-overlay',
      overlay,
    });
    assert.equal(acquired.ok, true);
    if (!acquired.ok) return;
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      0,
      'إعلان الشعبية أُوقف عند فتح نافذته',
    );

    // نافذة أخرى فوقها (سجل الشعبيات): تُوقع الإعلان.
    const logDialog = fakeOverlayElement({ role: 'dialog', 'aria-modal': 'true' });
    fakeDom.setCandidates([popularity, logDialog]);
    await flushMicrotasks();
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      1,
      'نافذة أخرى فوق الشعبية لم توقف الإعلان',
    );
  } finally {
    if (acquired?.ok) {
      await acquired.manager.destroy();
      acquired.release();
    }
    await destroyNativeFeedManagers();
    fakeDom.restore();
  }
});

test('aria-modal وحدها false→true توقف ثم true→false تستأنف عبر attributeFilter فعلي', async () => {
  const fakeDom = installFakeOverlayDocument([]);
  const dialog = fakeOverlayElement(
    { role: 'dialog', 'aria-modal': 'false' },
    fakeDom.body,
  );
  fakeDom.setCandidates([dialog]);
  const overlay = createDocumentOverlayState();
  const fake = createFakeApi();
  let acquired: Awaited<ReturnType<typeof acquireNativeFeedManager>> | null = null;
  try {
    assert.equal(overlay.open(), false, 'aria-modal=false عُدّت مفتوحة');
    acquired = await acquireNativeFeedManager({
      api: fake.api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-aria-modal-only',
      overlay,
    });
    assert.equal(acquired.ok, true);
    if (!acquired.ok) return;
    assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 0);

    // المراقب مرصود فعلاً بمرشّح يشمل aria-modal (وبقية الصفات المطلوبة).
    const filters = fakeDom.observedAttributeFilters();
    assert.equal(filters.length, 1, 'مراقب تغطية واحد متوقع');
    const filter = filters[0] ?? [];
    for (const attribute of ['aria-hidden', 'aria-modal', 'data-state', 'role']) {
      assert.ok(filter.includes(attribute), `attributeFilter ينقصه ${attribute}`);
    }

    // صفة خارج المرشّح: MutationObserver الوهمي لا يستدعي callback أصلاً.
    const beforeUnfiltered = fakeDom.callbackCalls();
    dialog.setAttribute('title', 'not-observed');
    await flushMicrotasks();
    assert.equal(
      fakeDom.callbackCalls(),
      beforeUnfiltered,
      'طفرة صفة خارج attributeFilter أيقظت المراقب',
    );
    assert.equal(fake.calls.filter((call) => call === 'pause:start').length, 0);

    // تغيير aria-modal وحدها: false ← true يوقف الإعلان.
    const beforeOpen = fakeDom.callbackCalls();
    dialog.setAttribute('aria-modal', 'true');
    assert.equal(
      fakeDom.callbackCalls(),
      beforeOpen + 1,
      'طفرة aria-modal لم تُمرَّر عبر المرشّح إلى المراقب',
    );
    await flushMicrotasks();
    assert.equal(
      fake.calls.filter((call) => call === 'pause:start').length,
      1,
      'aria-modal=true لم توقف الإعلان',
    );
    // لم تتغيّر غير aria-modal: aria-hidden غائب، role وdata-state كما هما.
    assert.equal(dialog.getAttribute('aria-hidden'), null, 'aria-hidden تغيّر في الاختبار');
    assert.equal(dialog.getAttribute('role'), 'dialog', 'role تغيّر في الاختبار');
    assert.equal(dialog.getAttribute('data-state'), null, 'data-state تغيّر في الاختبار');
    assert.equal(dialog.getAttribute('title'), 'not-observed');

    // إعادة aria-modal وحدها: true ← false تستأنف الإعلان.
    const beforeClose = fakeDom.callbackCalls();
    dialog.setAttribute('aria-modal', 'false');
    assert.equal(fakeDom.callbackCalls(), beforeClose + 1);
    await flushMicrotasks();
    assert.equal(
      fake.calls.filter((call) => call === 'resume').length,
      1,
      'aria-modal=false لم تستأنف الإعلان',
    );
    assert.equal(dialog.getAttribute('aria-hidden'), null);
    assert.equal(dialog.getAttribute('role'), 'dialog');
    assert.equal(dialog.getAttribute('data-state'), null);
  } finally {
    if (acquired?.ok) {
      await acquired.manager.destroy();
      acquired.release();
    }
    await destroyNativeFeedManagers();
    fakeDom.restore();
  }
});


test('تشخيص فشل تحميل الشريحة: العملية والنتيجة والحدث، والحدث المتأخر لا يعرض', async () => {
  await withManager('aani-test-load-diagnostic-fields', async ({ manager, fake }) => {
    const outcomes: string[] = [];
    const failures: Array<Record<string, unknown>> = [];
    assert.equal(await manager.attach('slot-diag', element, {
      onLoadSettled: (outcome, failure) => {
        outcomes.push(outcome);
        if (failure) failures.push({ ...failure });
      },
    }), true);
    assert.equal(await manager.reload('slot-diag'), true);
    // لا حدث Loaded/FailedToLoad: مهلة التحميل تحسم بفشل مؤقت وتشخيص العملية.
    await wait(25);
    assert.deepEqual(outcomes, ['failed']);
    assert.equal(failures[0]?.operation, 'load');
    assert.equal(failures[0]?.result, 'timeout');
    assert.equal(failures[0]?.nativePending, true);
    assert.equal(failures[0]?.loadEventReceived, false);
    // nativeAdLoaded متأخر بعد انتهاء المهلة لا يعيد الإبلاغ ولا يعرض إعلاناً متأخراً.
    fake.emit('nativeAdLoaded', {
      feedId: 'aani-test-load-diagnostic-fields',
      slotKey: 'slot-diag',
    });
    await tick();
    assert.deepEqual(outcomes, ['failed']);
  }, { loadTimeoutMs: 10 });
});

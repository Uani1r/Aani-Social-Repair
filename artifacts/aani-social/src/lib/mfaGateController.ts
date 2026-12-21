/**
 * آلة حالة بوابة MFA — منطق خالص بلا React، ملكٌ لهوية الحساب الحالية.
 *
 * السباقان الذين يغلقهما هذا الملف:
 *   1) تسرّب قرار حساب سابق: الحالة المخزّنة تحمل `userId` صاحبها، و`getSnapshot`
 *      يُشتق أثناء التصيير نفسه: إن كانت الحالة المخزّنة لهوية أخرى تُعاد
 *      `resolving` فوراً — قبل تنفيذ أي `useEffect`.
 *   2) كتابة نتيجة قديمة فوق حالة أحدث: لكل عملية تقييم جيل (generation) ورمز
 *      طلب؛ بعد كل `await` لا تُكتب النتيجة (ولا الخطأ ولا الـfinally) إلا إذا
 *      كان الرمز هو الأحدث والهوية ما زالت مطابقة ولم يُفكّك المكوّن.
 *
 * السياسة fail-closed:
 *   - بلا هوية (null) → resolving، ولا `allowed`.
 *   - أثناء resolving → resolving (لا يُمنح allowed).
 *   - فشل القراءة/الطلب → unavailable (لا يفتح التطبيق).
 *   - تجديد رمز لنفس الهوية يُقيَّم بصمت: تبقى الحالة المعروضة حتى يصل القرار.
 */

import {
  resolveMfaGate,
  type AssuranceLevel,
  type MfaFactor,
} from './accountMfa';

export type MfaGateStatus = 'resolving' | 'allowed' | 'blocked' | 'unavailable';

export type MfaGateState = {
  /** هوية صاحب القرار: null = بلا جلسة. */
  userId: string | null;
  status: MfaGateStatus;
  level: AssuranceLevel;
  enabled: boolean;
  factors: MfaFactor[];
  reason: 'challenge' | 'enroll' | null;
  message: string;
};

/** نتيجة قراءة حالة MFA من الخادم (بلا قرار — القرار في resolveMfaGate). */
export type MfaGateEvaluation =
  | { ok: true; enabled: boolean; level: AssuranceLevel; factors: MfaFactor[] }
  | { ok: false; message: string };

/** قارئ حالة MFA لهوية: يستقبل إشارة الإلغاء (قد يتجاهلها، والحرس هو الجيل). */
export type MfaGateFetch = (userId: string, signal: AbortSignal) => Promise<MfaGateEvaluation>;

export type MfaGateControllerOptions = {
  fetchEvaluation: MfaGateFetch;
  /** هل إعدادات Supabase متاحة؟ بلا إعداد لا فحص (السلوك السابق). */
  isConfigured?: () => boolean;
};

export type MfaGateController = {
  subscribe: (listener: () => void) => () => void;
  /** الحالة المرتبطة بالهوية المعروضة أثناء التصيير (مشتقة فوراً). */
  getSnapshot: (userId: string | null | undefined) => MfaGateState;
  /** تثبيت الهوية بعد التصيير: هوية جديدة تُبطل كل طلب سابق وتبدأ تقييمها. */
  setIdentity: (userId: string | null | undefined) => void;
  /** حدث مصادقة: تبديل/خروج يُبطل فوراً، وتجديد لنفس الهوية يُقيَّم بصمت. */
  syncIdentity: (userId: string | null | undefined) => void;
  /** إعادة تقييم صامتة للهوية الحالية (تبقى الحالة المعروضة حتى يصل القرار). */
  refresh: () => Promise<void>;
  /** إبطال كل الطلبات عند unmount — لا كتابة بعدها. */
  dispose: () => void;
  /** للاختبارات: عدد طلبات التقييم التي بدأت. */
  startedRequests: () => number;
};

export const MFA_GATE_UNAVAILABLE_MESSAGE =
  'تعذر التحقق من حالة الحماية. أعد تحميل التطبيق، وإذا تكرر فسجّل الخروج وادخل مجددًا.';

function resolvingFor(userId: string | null): MfaGateState {
  return {
    userId,
    status: 'resolving',
    level: 'unknown',
    enabled: false,
    factors: [],
    reason: null,
    message: '',
  };
}

function allowedFor(userId: string | null): MfaGateState {
  return {
    userId,
    status: 'allowed',
    level: 'unknown',
    enabled: false,
    factors: [],
    reason: null,
    message: '',
  };
}

function unavailableFor(userId: string, message: string): MfaGateState {
  return {
    userId,
    status: 'unavailable',
    level: 'unknown',
    enabled: false,
    factors: [],
    reason: null,
    message,
  };
}

function applyEvaluation(
  userId: string,
  evaluation: Extract<MfaGateEvaluation, { ok: true }>,
): MfaGateState {
  const gate = resolveMfaGate({
    enabled: evaluation.enabled,
    level: evaluation.level,
    factors: evaluation.factors,
  });
  if (gate.allow) {
    return {
      userId,
      status: 'allowed',
      level: evaluation.level,
      enabled: evaluation.enabled,
      factors: evaluation.factors,
      reason: null,
      message: '',
    };
  }
  return {
    userId,
    status: 'blocked',
    level: evaluation.level,
    enabled: evaluation.enabled,
    factors: evaluation.factors,
    reason: gate.reason,
    message: gate.message,
  };
}

export function createMfaGateController({
  fetchEvaluation,
  isConfigured = () => true,
}: MfaGateControllerOptions): MfaGateController {
  let settled: MfaGateState | null = null;
  let identity: string | null = null;
  let hasIdentity = false;
  let generation = 0;
  let disposed = false;
  let started = 0;
  let abortController: AbortController | null = null;
  const listeners = new Set<() => void>();
  // كائن resolving ثابت لكل هوية: getSnapshot يُعيد المرجع نفسه فلا حلقة في
  // useSyncExternalStore، ويبقى «resolving» بلا قرار لحساب آخر.
  const resolvingCache = new Map<string | null, MfaGateState>();
  const resolvingForCached = (userId: string | null): MfaGateState => {
    const cached = resolvingCache.get(userId);
    if (cached) return cached;
    const state = resolvingFor(userId);
    resolvingCache.set(userId, state);
    return state;
  };

  const notify = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  // إبطال كل ما هو قائم: جيل جديد + إلغاء الطلب الجاري (إن دعم الإلغاء).
  // الإلغاء ليس بديلاً عن الجيل: طلب قديم قد يكتمل رغم الإلغاء فيُتجاهل بالجيل.
  const invalidateInFlight = () => {
    generation += 1;
    if (abortController) {
      const previous = abortController;
      abortController = null;
      try {
        previous.abort();
      } catch {
        // فشل الإلغاء لا يُسقط البوابة — الجيل يكفي لمنع الكتابة.
      }
    }
  };

  const startEvaluation = (key: string, reset: boolean): Promise<void> => {
    if (disposed) return Promise.resolve();
    invalidateInFlight();
    const token = generation;

    if (!isConfigured()) {
      settled = allowedFor(key);
      notify();
      return Promise.resolve();
    }

    if (reset || !settled || settled.userId !== key) {
      settled = resolvingForCached(key);
      notify();
    }

    const controller = new AbortController();
    abortController = controller;
    started += 1;

    return (async () => {
      try {
        const result = await fetchEvaluation(key, controller.signal);
        // حرس الكتابة: لا نتيجة ولا خطأ من عملية قديمة أو بعد تبديل الهوية/unmount.
        if (disposed || token !== generation || !hasIdentity || identity !== key) return;
        settled = result.ok
          ? applyEvaluation(key, result)
          : unavailableFor(key, result.message || MFA_GATE_UNAVAILABLE_MESSAGE);
        notify();
      } catch {
        if (disposed || token !== generation || !hasIdentity || identity !== key) return;
        settled = unavailableFor(key, MFA_GATE_UNAVAILABLE_MESSAGE);
        notify();
      } finally {
        if (abortController === controller) abortController = null;
      }
    })();
  };

  const getSnapshot = (userId: string | null | undefined): MfaGateState => {
    const key = userId ?? null;
    if (settled !== null && settled.userId === key) return settled;
    return resolvingForCached(key);
  };

  const setIdentity = (userId: string | null | undefined): void => {
    if (disposed) return;
    const key = userId ?? null;
    // نفس الهوية: لا إعادة تقييم ولا وميض (تجديد الرمز يُقيَّم عبر refresh).
    if (hasIdentity && identity === key) return;

    hasIdentity = true;
    identity = key;
    // هوية جديدة أو خروج: إبطال فوري لكل عملية سابقة (جيل جديد + إلغاء).
    invalidateInFlight();
    settled = resolvingForCached(key);
    notify();
    if (key === null) return;
    void startEvaluation(key, false);
  };

  const refresh = (): Promise<void> => {
    if (disposed || !hasIdentity) return Promise.resolve();
    if (identity === null) {
      // بلا هوية: لا قرار — تبقى resolving وتُبطل أي عملية قديمة.
      invalidateInFlight();
      return Promise.resolve();
    }
    // تقييم صامت: لا reset للحالة، فلا وميض عند تجديد الرمز لنفس الهوية.
    return startEvaluation(identity, false);
  };

  const syncIdentity = (userId: string | null | undefined): void => {
    if (disposed) return;
    const key = userId ?? null;
    if (!hasIdentity || key !== identity) {
      setIdentity(key);
      return;
    }
    // نفس الهوية (تجديد رمز/حدث جلسة): تقييم صامت يحفظ الحالة المعروضة.
    if (key !== null) void refresh();
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    hasIdentity = false;
    // إبطال كل الطلبات الجارية: لن تُكتب أي نتيجة بعد unmount.
    invalidateInFlight();
    listeners.clear();
  };

  const subscribe = (listener: () => void): (() => void) => {
    if (disposed) return () => undefined;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return {
    subscribe,
    getSnapshot,
    setIdentity,
    syncIdentity,
    refresh,
    dispose,
    startedRequests: () => started,
  };
}

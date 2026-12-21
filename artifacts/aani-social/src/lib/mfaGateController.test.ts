import assert from 'node:assert/strict';
import test from 'node:test';

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import useMfaGate from '../hooks/useMfaGate';
import {
  createMfaGateController,
  MFA_GATE_UNAVAILABLE_MESSAGE,
  type MfaGateController,
  type MfaGateEvaluation,
} from './mfaGateController';
import {
  createSupabaseMfaGateFetcher,
  fetchSupabaseMfaGate,
  type MfaGateAuthClient,
} from './mfaGateReader';

/**
 * اختبارات سباقات الهوية في بوابة MFA (useMfaGate + mfaGateController).
 *
 * الطلبات هنا لا تُحسم فوراً: لكل طلب Deferred Promise يتحكم الاختبار في
 * ترتيب اكتماله (A ثم B أو B ثم A…)، لإثبات:
 *   - الحالة المعادة مربوطة بهوية صاحبها (أول render لحساب جديد = resolving).
 *   - نتيجة الطلب القديم (أو خطؤه أو فشله) لا تكتب فوق حالة أحدث.
 *   - الخروج يُبطل كل الطلبات، وتجديد الرمز لنفس الهوية يُقيَّم بصمت.
 *   - فشل التقييم الحالي fail-closed، وتفكيك المكوّن يوقف كل كتابة.
 *   - اختبار الـhook مباشرة (الحالة المعادة أثناء التصيير عبر react-dom/server).
 */

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type PendingRequest = {
  userId: string;
  signal: AbortSignal;
  deferred: Deferred<MfaGateEvaluation>;
};

function createTestController(configured = true) {
  const requests: PendingRequest[] = [];
  const controller = createMfaGateController({
    isConfigured: () => configured,
    fetchEvaluation: (userId, signal) => {
      const request = { userId, signal, deferred: deferred<MfaGateEvaluation>() };
      requests.push(request);
      return request.deferred.promise;
    },
  });
  return { controller, requests };
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

const ALLOWED: MfaGateEvaluation = { ok: true, enabled: false, level: 'aal1', factors: [] };

const VERIFIED_TOTP = {
  id: 'factor-totp-aani',
  factorType: 'totp',
  status: 'verified' as const,
  friendlyName: 'Aani Test',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const BLOCKED_CHALLENGE: MfaGateEvaluation = {
  ok: true,
  enabled: true,
  level: 'aal1',
  factors: [VERIFIED_TOTP],
};

const UNAVAILABLE: MfaGateEvaluation = { ok: false, message: 'تعذر التحقق (اختبار)' };

test('قرار الحساب مرتبط بهوية صاحبه: هوية جديدة تعيد resolving قبل أي أثر', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  assert.equal(requests.length, 1);
  assert.equal(controller.getSnapshot('user-a').status, 'resolving', 'A قبل النتيجة resolving');

  requests[0].deferred.resolve(ALLOWED);
  await flush();

  const allowedA = controller.getSnapshot('user-a');
  assert.equal(allowedA.status, 'allowed');
  assert.equal(allowedA.userId, 'user-a', 'الحالة تحمل هوية صاحبها');

  // قبل setIdentity('user-b') (أي قبل أي useEffect) — التصيير لـB يعيد resolving.
  const beforeEffectB = controller.getSnapshot('user-b');
  assert.equal(beforeEffectB.status, 'resolving', 'أول تصيير لـB لا يكشف allowed القديمة');
  assert.equal(beforeEffectB.userId, 'user-b');
  assert.equal(beforeEffectB.factors.length, 0);
  // كائن ثابت لنفس الهوية (استقرار getSnapshot لـuseSyncExternalStore).
  assert.equal(controller.getSnapshot('user-b'), beforeEffectB, 'نفس المرجع لنفس الهوية');

  // بلا هوية: resolving أيضاً (لا يُمنح allowed).
  const signedOut = controller.getSnapshot(null);
  assert.equal(signedOut.status, 'resolving');
  assert.equal(signedOut.userId, null);
});

test('نتيجة A المتأخرة بعد اكتمال B لا تتغير حالة B', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  controller.setIdentity('user-b');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].signal.aborted, true, 'طلب A أُلغي عند تبديل الهوية');

  // B ينتهي أولاً بنتيجة صحيحة.
  requests[1].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-b').status, 'allowed');

  // ثم ينتهي A المتأخر بنتيجة مختلفة — لا يكتب فوق B.
  requests[0].deferred.resolve(BLOCKED_CHALLENGE);
  await flush();
  const afterLateA = controller.getSnapshot('user-b');
  assert.equal(afterLateA.status, 'allowed', 'نتيجة A المتأخرة لا تغيّر حالة B');
  assert.equal(afterLateA.userId, 'user-b');
  assert.equal(controller.startedRequests(), 2);
});

test('A ← B ← C مع اكتمال C ثم A ثم B: تبقى حالة C وحدها', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  controller.setIdentity('user-b');
  controller.setIdentity('user-c');
  assert.equal(requests.length, 3);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(requests[1].signal.aborted, true);

  // الترتيب المعاكس: C ثم A ثم B.
  requests[2].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-c').status, 'allowed');

  requests[0].deferred.resolve(BLOCKED_CHALLENGE);
  requests[1].deferred.resolve(UNAVAILABLE);
  await flush();

  const stateC = controller.getSnapshot('user-c');
  assert.equal(stateC.status, 'allowed', 'حالة C وحدها تبقى');
  assert.equal(stateC.userId, 'user-c');
  assert.equal(controller.getSnapshot('user-b').status, 'resolving');
  assert.equal(controller.getSnapshot('user-a').status, 'resolving');
});

test('الخروج أثناء الطلب يبطل كل شيء ولا يمنح allowed', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  controller.setIdentity(null);
  assert.equal(requests[0].signal.aborted, true, 'الخروج يلغي الطلب الجاري');
  assert.equal(controller.getSnapshot(null).status, 'resolving', 'بلا هوية لا allowed');

  // الطلب القديم يكتمل بعد الخروج: لا يفتح شيئاً.
  requests[0].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot(null).status, 'resolving', 'نتيجة ما قبل الخروج لا تسمح');

  // refresh بلا هوية لا يبدأ طلباً ولا يمنح allowed.
  await controller.refresh();
  assert.equal(requests.length, 1);
  assert.equal(controller.getSnapshot(null).status, 'resolving');
});

test('الخروج ثم الدخول: حالة الحساب السابق لا تنتقل إلى الحساب الجديد', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  requests[0].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-a').status, 'allowed');

  controller.setIdentity(null);
  assert.equal(controller.getSnapshot(null).status, 'resolving');

  controller.setIdentity('user-b');
  assert.equal(requests.length, 2, 'طلب جديد لحساب B');
  assert.equal(controller.getSnapshot('user-b').status, 'resolving', 'B يبدأ resolving لا allowed من A');

  requests[1].deferred.resolve(BLOCKED_CHALLENGE);
  await flush();
  const stateB = controller.getSnapshot('user-b');
  assert.equal(stateB.status, 'blocked');
  assert.equal(stateB.reason, 'challenge');
  assert.equal(stateB.factors.length, 1);
  assert.equal(stateB.userId, 'user-b');
});

test('فشل الطلب القديم لا يغيّر حالة B', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  controller.setIdentity('user-b');
  requests[1].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-b').status, 'allowed');

  // خطأ A المتأخر (رفض الوعد) يُتجاهل.
  requests[0].deferred.reject(new Error('stale A failure'));
  await flush();
  assert.equal(controller.getSnapshot('user-b').status, 'allowed', 'خطأ A المتأخر لا يغيّر B');

  // ونتيجة A غير المتاحة (ok:false) المتأخرة تُتجاهل أيضاً.
  controller.setIdentity('user-a');
  controller.setIdentity('user-b');
  requests[3].deferred.resolve(BLOCKED_CHALLENGE);
  await flush();
  requests[2].deferred.resolve(UNAVAILABLE);
  await flush();
  const stateB = controller.getSnapshot('user-b');
  assert.equal(stateB.status, 'blocked', 'نتيجة A المتأخرة لا تغيّر B');
  assert.equal(stateB.reason, 'challenge');
});

test('تجديد الرمز لنفس الهوية: تقييم صامت بلا وميض ولا تسريب من حساب آخر', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  requests[0].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-a').status, 'allowed');

  // التقييم الصامت: الحالة المعروضة تبقى allowed أثناء الطلب.
  const refreshPromise = controller.refresh();
  assert.equal(requests.length, 2);
  assert.equal(controller.getSnapshot('user-a').status, 'allowed', 'لا وميض resolving أثناء التقييم الصامت');
  assert.equal(requests[1].signal.aborted, false);

  // حدث مصادقة لنفس الهوية يبدأ تقييماً صامتاً أحدث (يُبطل السابق).
  controller.syncIdentity('user-a');
  assert.equal(requests.length, 3);
  assert.equal(requests[1].signal.aborted, true, 'التقييم الأقدم أُلغي');
  assert.equal(controller.getSnapshot('user-a').status, 'allowed', 'لا وميض بعد حدث المصادقة');

  // نتيجة أول تقييم صامت وصلت متأخرة: تُتجاهل.
  requests[1].deferred.resolve(BLOCKED_CHALLENGE);
  await flush();
  assert.equal(controller.getSnapshot('user-a').status, 'allowed', 'نتيجة تقييم صامت أقدم تُتجاهل');

  // أحدث تقييم يصل بنتيجة blocked: تُطبَّق.
  requests[2].deferred.resolve(BLOCKED_CHALLENGE);
  await refreshPromise;
  await flush();
  const stateA = controller.getSnapshot('user-a');
  assert.equal(stateA.status, 'blocked');
  assert.equal(stateA.reason, 'challenge');
  assert.equal(stateA.userId, 'user-a');

  // تبديل الهوية عبر حدث مصادقة يُبطل فوراً ويعيد resolving للهوية الجديدة.
  controller.syncIdentity('user-b');
  assert.equal(requests.length, 4);
  assert.equal(requests[3].signal.aborted, false);
  assert.equal(controller.getSnapshot('user-b').status, 'resolving');
  assert.equal(controller.getSnapshot('user-a').status, 'resolving', 'A لم تعد هوية الحالية');
});

test('فشل تقييم الهوية الحالية: fail-closed ولا يفتح التطبيق', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  requests[0].deferred.resolve(UNAVAILABLE);
  await flush();
  const failed = controller.getSnapshot('user-a');
  assert.equal(failed.status, 'unavailable', 'فشل القراءة لا يصبح allowed');
  assert.equal(failed.userId, 'user-a');
  assert.equal(failed.factors.length, 0);
  assert.equal(failed.message, 'تعذر التحقق (اختبار)');

  // رفض الوعد (استثناء) يبقى fail-closed بالرسالة الافتراضية.
  const refreshPromise = controller.refresh();
  requests[1].deferred.reject(new Error('network'));
  await refreshPromise;
  await flush();
  const rejected = controller.getSnapshot('user-a');
  assert.equal(rejected.status, 'unavailable');
  assert.equal(rejected.userId, 'user-a');
  assert.match(rejected.message, /تعذر التحقق من حالة الحماية/);

  // حساب آخر فشله لا يترك أثراً على الحالة المعروضة للهوية الحالية.
  controller.setIdentity('user-b');
  requests[2].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-b').status, 'allowed');
});

test('unmount (dispose) أثناء الطلب: لا كتابة ولا نداء ولا طلب جديد بعدها', async () => {
  const { controller, requests } = createTestController();
  let notifications = 0;
  const unsubscribe = controller.subscribe(() => {
    notifications += 1;
  });
  controller.setIdentity('user-a');
  const afterStart = notifications;
  assert(afterStart >= 1, 'الاستماع أُخطر ببدء التقييم');

  controller.dispose();
  assert.equal(requests[0].signal.aborted, true, 'الطلب أُلغي عند unmount');

  // الطلب القديم يكتمل بعد unmount: لا كتابة ولا إشعار.
  requests[0].deferred.resolve(ALLOWED);
  await flush();
  assert.equal(controller.getSnapshot('user-a').status, 'resolving', 'لا كتابة بعد unmount');
  assert.equal(notifications, afterStart, 'لا إشعار بعد dispose');

  // refresh بعد dispose لا يبدأ طلباً، وunsubscribe آمن.
  await controller.refresh();
  assert.equal(requests.length, 1);
  unsubscribe();
});

test('وحدات التحكم بلا إعداد Supabase: السلوك السابق allowed لهوية موجودة، وresolving بلا هوية', async () => {
  const { controller, requests } = createTestController(false);
  assert.equal(controller.getSnapshot(null).status, 'resolving');
  controller.setIdentity('user-a');
  assert.equal(requests.length, 0, 'بلا إعداد لا طلب شبكة');
  const stateA = controller.getSnapshot('user-a');
  assert.equal(stateA.status, 'allowed');
  assert.equal(stateA.userId, 'user-a');
});

/**
 * اختبار الـhook مباشرة: الحالة المعادة أثناء التصيير (react-dom/server يُنفّذ
 * جسم المكوّن والـhook بلا آثار جانبية، فتُقرأ القيمة المعادة نفسها).
 */
type ProbeProps = { userId: string | undefined; controller?: MfaGateController };

function Probe({ userId, controller }: ProbeProps) {
  const gate = useMfaGate(userId, controller ? { controller } : undefined);
  return createElement('output', {
    'data-status': gate.state.status,
    'data-owner': gate.state.userId ?? '',
    'data-reason': gate.state.reason ?? '',
    'data-factors': String(gate.state.factors.length),
    'data-refresh': typeof gate.refresh === 'function' ? 'yes' : 'no',
  });
}

function renderProbe(props: ProbeProps): Record<string, string> {
  const markup = renderToStaticMarkup(createElement(Probe, props));
  const attributes: Record<string, string> = {};
  for (const match of markup.matchAll(/data-([a-z]+)="([^"]*)"/g)) {
    attributes[match[1]] = match[2];
  }
  return attributes;
}

test('useMfaGate: أول تصيير بعد تبديل الحساب يعيد resolving لا allowed الحساب السابق', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-a');
  requests[0].deferred.resolve(ALLOWED);
  await flush();

  // الحساب A نفسه: الحالة المقبولة تعود من الـhook.
  const stateA = renderProbe({ userId: 'user-a', controller });
  assert.equal(stateA.status, 'allowed');
  assert.equal(stateA.owner, 'user-a');
  assert.equal(stateA.refresh, 'yes');

  // الحساب B: أول تصيير (قبل أي useEffect) يعيد resolving وليس allowed A.
  const stateB = renderProbe({ userId: 'user-b', controller });
  assert.equal(stateB.status, 'resolving', 'الـhook لا يعيد allowed حساب آخر');
  assert.equal(stateB.owner, 'user-b');
  assert.equal(stateB.factors, '0');

  // بلا هوية: resolving أيضاً.
  const signedOut = renderProbe({ userId: undefined, controller });
  assert.equal(signedOut.status, 'resolving');
  assert.equal(signedOut.owner, '');

  // التصيير المتكرر لـB يبقى resolving (بلا كتابة من A بعد التصيير).
  assert.equal(renderProbe({ userId: 'user-b', controller }).status, 'resolving');
  assert.equal(controller.getSnapshot('user-a').status, 'allowed', 'قرار A المحفوظ لا يتغير بالتصيير');
});

test('useMfaGate: يعرض حالة الهوية الحالية المحسومة (blocked) وrefresh يعمل بلا وميض', async () => {
  const { controller, requests } = createTestController();
  controller.setIdentity('user-b');
  requests[0].deferred.resolve(BLOCKED_CHALLENGE);
  await flush();

  const blocked = renderProbe({ userId: 'user-b', controller });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.reason, 'challenge');
  assert.equal(blocked.factors, '1');
  assert.equal(blocked.owner, 'user-b');

  // refresh الصامت: يبدأ طلباً جديداً دون أن يعيد resolving في التصيير.
  const refreshPromise = controller.refresh();
  assert.equal(requests.length, 2);
  const duringRefresh = renderProbe({ userId: 'user-b', controller });
  assert.equal(duringRefresh.status, 'blocked', 'لا وميض أثناء التقييم الصامت');
  assert.equal(duringRefresh.owner, 'user-b');
  requests[1].deferred.resolve(ALLOWED);
  await refreshPromise;
  await flush();
  assert.equal(renderProbe({ userId: 'user-b', controller }).status, 'allowed');
});

test('useMfaGate بلا وحدة تحكم محقونة (المسار الافتراضي): يعيد resolving للهوية قبل أي تقييم', () => {
  // يستعمل الـhook وحدة تحكمه الحقيقية مع Supabase (بلا أثر جانبي في تصيير
  // الخادم): بلا نتيجة محسومة لا يُمنح allowed — التزام fail-closed.
  const attributes = renderProbe({ userId: 'user-a' });
  assert.equal(attributes.status, 'resolving');
  assert.equal(attributes.owner, 'user-a');
  assert.equal(attributes.refresh, 'yes');
});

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


/**
 * اختبارات حدّ الاتصال بين هوية التطبيق ونتيجة Supabase (mfaGateReader):
 * عميل Supabase وهمي بوعود Deferred — لا نتيجة فورية، والاختبار يتحكم في
 * ترتيب اكتمال الجلسة والقراءات الثلاث (المستوى، العوامل، المستخدم).
 */
type SessionReply = { data: { session: { user: { id: string } } | null } | null; error: unknown };
type UserReply = { data: { user: { id: string; app_metadata?: unknown } | null } | null; error: unknown };
type LevelReply = { data: { currentLevel?: unknown } | null; error: unknown };
type FactorsReply = { data: { all?: unknown } | null; error: unknown };

type FakeAuthClient = {
  client: MfaGateAuthClient;
  sessions: Deferred<SessionReply>[];
  users: Deferred<UserReply>[];
  levels: Deferred<LevelReply>[];
  factors: Deferred<FactorsReply>[];
};

function createFakeAuthClient(): FakeAuthClient {
  const sessions: Deferred<SessionReply>[] = [];
  const users: Deferred<UserReply>[] = [];
  const levels: Deferred<LevelReply>[] = [];
  const factors: Deferred<FactorsReply>[] = [];
  const client: MfaGateAuthClient = {
    auth: {
      getSession: () => {
        const request = deferred<SessionReply>();
        sessions.push(request);
        return request.promise;
      },
      getUser: () => {
        const request = deferred<UserReply>();
        users.push(request);
        return request.promise;
      },
      mfa: {
        getAuthenticatorAssuranceLevel: () => {
          const request = deferred<LevelReply>();
          levels.push(request);
          return request.promise;
        },
        listFactors: () => {
          const request = deferred<FactorsReply>();
          factors.push(request);
          return request.promise;
        },
      },
    },
  };
  return { client, sessions, users, levels, factors };
}

const ACTIVE_SIGNAL = new AbortController().signal;
const READ_FAILED = { message: 'test: supabase read failed' };
const UNAVAILABLE_RESULT: MfaGateEvaluation = {
  ok: false,
  message: MFA_GATE_UNAVAILABLE_MESSAGE,
};
const MAP_FACTOR_CREATED_AT = '2026-01-01T00:00:00.000Z';

const sessionReply = (id: string): SessionReply => ({
  data: { session: { user: { id } } },
  error: null,
});
const userReply = (id: string, mfaEnabled = false): UserReply => ({
  data: { user: { id, app_metadata: { mfa_enabled: mfaEnabled } } },
  error: null,
});
const userReplyWithoutFlag = (id: string): UserReply => ({
  data: { user: { id, app_metadata: {} } },
  error: null,
});
const levelReply = (level: 'aal1' | 'aal2' | 'unknown'): LevelReply => ({
  data: { currentLevel: level },
  error: null,
});
const factorsReply = (all: unknown[]): FactorsReply => ({ data: { all }, error: null });
const factorRow = (
  id: string,
  status: 'verified' | 'unverified' = 'verified',
  factorType = 'totp',
) => ({
  id,
  factor_type: factorType,
  status,
  friendly_name: id,
  created_at: MAP_FACTOR_CREATED_AT,
});

/** يمضي بقراءة كاملة (جلسة قبل، ثم القراءات الثلاث، ثم جلسة بعد) ويعيد النتيجة. */
async function readWith(options: {
  userId: string;
  before?: SessionReply;
  after?: SessionReply;
  level?: LevelReply;
  factors?: FactorsReply;
  user?: UserReply;
}): Promise<MfaGateEvaluation> {
  const fake = createFakeAuthClient();
  const promise = fetchSupabaseMfaGate(fake.client, options.userId, ACTIVE_SIGNAL);
  fake.sessions[0].resolve(options.before ?? sessionReply(options.userId));
  await flush();
  if (fake.levels.length > 0) fake.levels[0].resolve(options.level ?? levelReply('aal1'));
  if (fake.factors.length > 0) fake.factors[0].resolve(options.factors ?? factorsReply([]));
  if (fake.users.length > 0) fake.users[0].resolve(options.user ?? userReply(options.userId, false));
  await flush();
  if (fake.sessions.length > 1) {
    fake.sessions[1].resolve(options.after ?? sessionReply(options.userId));
  }
  return promise;
}

/** يمضي بالقراءة عبر وحدة التحكم الحقيقية ويعيد الحالة المحسومة للهوية. */
async function gateWith(options: {
  userId: string;
  after?: SessionReply;
  level?: LevelReply;
  factors?: FactorsReply;
  user?: UserReply;
}) {
  const fake = createFakeAuthClient();
  const controller = createMfaGateController({
    fetchEvaluation: (userId, signal) => fetchSupabaseMfaGate(fake.client, userId, signal),
  });
  controller.setIdentity(options.userId);
  fake.sessions[0].resolve(sessionReply(options.userId));
  await flush();
  if (fake.levels.length > 0) fake.levels[0].resolve(options.level ?? levelReply('aal1'));
  if (fake.factors.length > 0) fake.factors[0].resolve(options.factors ?? factorsReply([]));
  if (fake.users.length > 0) fake.users[0].resolve(options.user ?? userReply(options.userId, false));
  await flush();
  if (fake.sessions.length > 1) {
    fake.sessions[1].resolve(options.after ?? sessionReply(options.userId));
  }
  await flush();
  return controller.getSnapshot(options.userId);
}

test('fetchSupabaseMfaGate: طلب B يعيد مستخدم Supabase لحساب A → unavailable', async () => {
  // نتيجة getUser لحساب A تحمل سماحاً (بلا mfa_enabled) لكن الطلب للحساب B.
  const result = await readWith({
    userId: 'user-b',
    level: levelReply('aal2'),
    factors: factorsReply([factorRow('factor-a')]),
    user: userReply('user-a', false),
  });
  assert.deepEqual(result, UNAVAILABLE_RESULT, 'نتيجة A لا تُنسب إلى B');
});

test('fetchSupabaseMfaGate: لا مستخدم في نتيجة getUser → unavailable', async () => {
  const result = await readWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([]),
    user: { data: { user: null }, error: null },
  });
  assert.deepEqual(result, UNAVAILABLE_RESULT, 'غياب المستخدم يمنع allowed');
});

test('fetchSupabaseMfaGate: فشل أي قراءة من قراءات MFA أو الجلسة → unavailable لا allowed', async () => {
  const cases: Array<{ name: string; options: Parameters<typeof readWith>[0] }> = [
    { name: 'فشل جلسة ما قبل القراءات', options: { userId: 'user-a', before: { data: null, error: READ_FAILED } } },
    { name: 'فشل مستوى المصادقة', options: { userId: 'user-a', level: { data: null, error: READ_FAILED } } },
    { name: 'فشل قائمة العوامل', options: { userId: 'user-a', factors: { data: null, error: READ_FAILED } } },
    { name: 'فشل getUser', options: { userId: 'user-a', user: { data: null, error: READ_FAILED } } },
    { name: 'فشل جلسة ما بعد القراءات', options: { userId: 'user-a', after: { data: null, error: READ_FAILED } } },
  ];
  for (const entry of cases) {
    const result = await readWith(entry.options);
    assert.deepEqual(result, UNAVAILABLE_RESULT, entry.name);
  }
});

test('fetchSupabaseMfaGate: تبديل الجلسة أثناء القراءات لا يُقبل (بيانات مختلطة أو لحساب آخر)', async () => {
  // جلسة بداية لحساب آخر غير المطلوب: القراءات تبدأ بجلسة B والطلب للحساب A.
  const wrongStart = await readWith({
    userId: 'user-a',
    before: sessionReply('user-b'),
  });
  assert.deepEqual(wrongStart, UNAVAILABLE_RESULT, 'جلسة البداية لحساب آخر');

  // القراءات أعطت سماحاً لحساب A لكن الجلسة بعدها صارت لحساب B.
  const switched = await readWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([]),
    user: userReply('user-a', false),
    after: sessionReply('user-b'),
  });
  assert.deepEqual(switched, UNAVAILABLE_RESULT, 'تبديل الجلسة بعد القراءات');

  // قراءات مختلطة: المستوى aal2 من جلسة فيها عامل مؤكد، والقائمة من جلسة أخرى.
  const mixed = await readWith({
    userId: 'user-a',
    level: levelReply('aal2'),
    factors: factorsReply([factorRow('factor-b', 'unverified')]),
    user: userReply('user-a', false),
  });
  assert.deepEqual(mixed, UNAVAILABLE_RESULT, 'aal2 بلا عامل مؤكد في القائمة');
});

test('fetchSupabaseMfaGate: الحساب الصحيح ببيانات MFA صحيحة → النتائج السابقة كما هي', async () => {
  const off = await readWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([]),
    user: userReply('user-a', false),
  });
  assert.deepEqual(off, { ok: true, enabled: false, level: 'aal1', factors: [] });

  const noFlag = await readWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([]),
    user: userReplyWithoutFlag('user-a'),
  });
  assert.deepEqual(noFlag, { ok: true, enabled: false, level: 'aal1', factors: [] });

  const verifiedFactor = factorRow('factor-a');
  const mappedFactor = {
    id: 'factor-a',
    factorType: 'totp',
    status: 'verified',
    friendlyName: 'factor-a',
    createdAt: MAP_FACTOR_CREATED_AT,
  };

  const challenge = await readWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([verifiedFactor]),
    user: userReply('user-a', true),
  });
  assert.deepEqual(challenge, {
    ok: true,
    enabled: true,
    level: 'aal1',
    factors: [mappedFactor],
  });

  const allowed = await readWith({
    userId: 'user-a',
    level: levelReply('aal2'),
    factors: factorsReply([verifiedFactor]),
    user: userReply('user-a', true),
  });
  assert.deepEqual(allowed, {
    ok: true,
    enabled: true,
    level: 'aal2',
    factors: [mappedFactor],
  });
});

test('حدّ الاتصال (controller + reader + عميل Supabase): القرار لا يُنسب إلا لهوية صاحبه', async () => {
  const allowed = await gateWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([]),
    user: userReply('user-a', false),
  });
  assert.equal(allowed.status, 'allowed');
  assert.equal(allowed.userId, 'user-a');

  const challenge = await gateWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([factorRow('factor-a')]),
    user: userReply('user-a', true),
  });
  assert.equal(challenge.status, 'blocked');
  assert.equal(challenge.reason, 'challenge');
  assert.equal(challenge.userId, 'user-a');

  const enroll = await gateWith({
    userId: 'user-a',
    level: levelReply('aal1'),
    factors: factorsReply([]),
    user: userReply('user-a', true),
  });
  assert.equal(enroll.status, 'blocked');
  assert.equal(enroll.reason, 'enroll');

  const verified = await gateWith({
    userId: 'user-a',
    level: levelReply('aal2'),
    factors: factorsReply([factorRow('factor-a')]),
    user: userReply('user-a', true),
  });
  assert.equal(verified.status, 'allowed');

  // طلب B تعيد قراءاته مستخدم A مع سماح: unavailable لا allowed لـB.
  const mismatch = await gateWith({
    userId: 'user-b',
    level: levelReply('aal2'),
    factors: factorsReply([factorRow('factor-a')]),
    user: userReply('user-a', false),
  });
  assert.equal(mismatch.status, 'unavailable');
  assert.equal(mismatch.userId, 'user-b');
});

test('fetchSupabaseMfaGate: الطلب الملغى لا يمنح allowed', async () => {
  const fake = createFakeAuthClient();
  const abort = new AbortController();
  const promise = fetchSupabaseMfaGate(fake.client, 'user-a', abort.signal);
  fake.sessions[0].resolve(sessionReply('user-a'));
  await flush();
  fake.levels[0].resolve(levelReply('aal1'));
  fake.factors[0].resolve(factorsReply([]));
  fake.users[0].resolve(userReply('user-a', false));
  abort.abort();
  const result = await promise;
  assert.deepEqual(result, UNAVAILABLE_RESULT, 'الإلغاء لا ينتج ok:true');
});

test('تبديل الهوية أثناء قراءات Supabase: طلب A الملغى لا يغيّر حالة B', async () => {
  const fake = createFakeAuthClient();
  const controller = createMfaGateController({
    fetchEvaluation: (userId, signal) => fetchSupabaseMfaGate(fake.client, userId, signal),
  });
  controller.setIdentity('user-a');
  fake.sessions[0].resolve(sessionReply('user-a'));
  await flush();

  // تبديل الحساب إلى B قبل اكتمال قراءات A: يُبطل طلب A في القارئ والجيل.
  controller.setIdentity('user-b');
  assert.equal(controller.getSnapshot('user-b').status, 'resolving');
  assert.equal(fake.sessions.length, 2, 'طلب B يقرأ جلسته أولاً');
  fake.sessions[1].resolve(sessionReply('user-b'));
  await flush();
  fake.levels[1].resolve(levelReply('aal1'));
  fake.factors[1].resolve(factorsReply([]));
  fake.users[1].resolve(userReply('user-b', false));
  await flush();
  fake.sessions[2].resolve(sessionReply('user-b'));
  await flush();
  assert.equal(controller.getSnapshot('user-b').status, 'allowed');

  // قراءات A القديمة تكتمل بعد تبديل الهوية: لا تكتب فوق B.
  fake.levels[0].resolve(levelReply('aal2'));
  fake.factors[0].resolve(factorsReply([factorRow('factor-a')]));
  fake.users[0].resolve(userReply('user-a', false));
  await flush();
  const stateB = controller.getSnapshot('user-b');
  assert.equal(stateB.status, 'allowed', 'نتيجة A الملغاة لا تغيّر B');
  assert.equal(stateB.userId, 'user-b');
  assert.equal(stateB.factors.length, 0, 'عوامل A لا تنتقل إلى B');
});

test('createSupabaseMfaGateFetcher: يمّر userId إلى القراءة، وبلا إعداد Supabase لا شبكة', async () => {
  const fake = createFakeAuthClient();
  const fetcher = createSupabaseMfaGateFetcher(fake.client, () => true);
  const promise = fetcher('user-b', ACTIVE_SIGNAL);
  fake.sessions[0].resolve(sessionReply('user-b'));
  await flush();
  fake.levels[0].resolve(levelReply('aal2'));
  fake.factors[0].resolve(factorsReply([factorRow('factor-a')]));
  fake.users[0].resolve(userReply('user-a', false));
  const result = await promise;
  assert.deepEqual(result, UNAVAILABLE_RESULT, 'نتيجة حساب آخر لا تُقبل لهذا userId');

  const unconfigured = createSupabaseMfaGateFetcher(fake.client, () => false);
  const before = fake.sessions.length;
  const fallback = await unconfigured('user-a', ACTIVE_SIGNAL);
  assert.deepEqual(
    fallback,
    { ok: true, enabled: false, level: 'unknown', factors: [] },
    'السلوك السابق بلا إعداد',
  );
  assert.equal(fake.sessions.length, before, 'بلا إعداد لا قراءة شبكة');
});

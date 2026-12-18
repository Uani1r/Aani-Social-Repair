/**
 * تشخيص أخطاء AdMob — اختبارات تثبت:
 *  1. وصول payload الأصلي من `nativeAdFailedToLoad` إلى `onFailed` وحفظه.
 *  2. نقل `placementRun` لسبب الفشل ومرحلته وخطئه الأصلي (لا `no_inventory` للكل).
 *  3. حفظ خطأ `prepareInterstitial`/`showInterstitial` الأصلي في مسار القصص.
 *  4. تنقية النصوص ومنع اختراع رمز خطأ عند غيابه.
 *  5. عزل Debug بعلامة بناء صريحة وغياب التشخيص في Release (بديل + alias).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  adFailureReasonFor,
  createAdFailureDiagnostic,
  formatAdFailureDiagnostic,
  logAdFailureDiagnostic,
  readAdFailureDetails,
  sanitizeAdDiagnosticText,
} from './adFailureDiagnostics';
import * as releaseDiagnostics from './adFailureDiagnosticsRelease';
import {
  AdConsentError,
  runAdConsentFlow,
  type AdConsentFlowSteps,
} from '../adRewardRules';
import {
  acquireNativeFeedManager,
  createNativeFeedManager,
  destroyNativeFeedManagers,
  type NativeFeedApi,
  type NativeFeedReservation,
  type NativeFeedSessionHandle,
} from './nativeFeed';
import { createPlacementRun, type PlacementLease } from './placementRun';
import { createAdPreloadQueue, createStoryAdPreload } from './preload';

const APP_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const REPO_DIR = fileURLToPath(new URL('../../../../..', import.meta.url));
const read = (relative: string): string => readFileSync(`${APP_DIR}/${relative}`, 'utf8');
const readRepo = (relative: string): string => readFileSync(`${REPO_DIR}/${relative}`, 'utf8');

const flag = globalThis as { __AD_FAILURE_DIAGNOSTICS__?: boolean };

const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function withDiagnostics<T>(run: () => T): T {
  const previous = flag.__AD_FAILURE_DIAGNOSTICS__;
  flag.__AD_FAILURE_DIAGNOSTICS__ = true;
  try {
    return run();
  } finally {
    flag.__AD_FAILURE_DIAGNOSTICS__ = previous;
  }
}

type Listener = (event: unknown) => void;

function createNativeSession() {
  const listeners = new Map<string, Listener[]>();
  const session: NativeFeedSessionHandle = {
    attach() {
      return undefined;
    },
    detach() {
      return undefined;
    },
    async reload() {
      return undefined;
    },
    async addListener(event, listener) {
      const list = listeners.get(event) ?? [];
      list.push(listener as Listener);
      listeners.set(event, list);
      return {
        async remove() {
          const current = listeners.get(event) ?? [];
          const index = current.indexOf(listener as Listener);
          if (index >= 0) current.splice(index, 1);
        },
      };
    },
    async pause() {
      return undefined;
    },
    resume() {
      return undefined;
    },
    async destroy() {
      return undefined;
    },
  };
  return {
    session,
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload);
    },
  };
}

test('nativeFeed: payload الأصلي يصل onFailed ويُحفظ في تفاصيل الفشل', async () => {
  const fake = createNativeSession();
  const manager = createNativeFeedManager({
    feedId: 'aani-diag-feed',
    handle: fake.session,
  });
  assert.equal(await manager.ready(), true);
  const failedEvents: unknown[] = [];
  const settled: Array<{ outcome: string; state?: string; error?: unknown }> = [];
  assert.equal(await manager.attach('slot-a', { id: 'a' }, {
    onFailed: (event?: unknown) => failedEvents.push(event),
    onLoadSettled: (outcome, failure) => {
      settled.push({ outcome, state: failure?.state, error: failure?.error });
    },
  }), true);

  const payload = {
    feedId: 'aani-diag-feed',
    slotKey: 'slot-a',
    error: {
      code: 3,
      domain: 'com.google.android.gms.ads',
      message: 'No fill Bearer secret-token-value',
    },
  };
  fake.emit('nativeAdFailedToLoad', payload);
  await tick();

  assert.equal(failedEvents.length, 1, 'onFailed لم يُستدعَ مرة واحدة');
  assert.equal(failedEvents[0], payload, 'onFailed لم يستقبل الحدث الأصلي كما هو');
  assert.deepEqual(settled, [{ outcome: 'failed', state: 'sdk', error: payload }]);
  assert.equal(manager.failure('slot-a')?.state, 'sdk');
  assert.equal(manager.failure('slot-a')?.error, payload);

  await manager.detach('slot-a');
  await manager.destroy();
});

test('nativeFeed: مهلة التحميل تفصل حالتها عن خطأ SDK وتحفظ المهلة', async () => {
  const fake = createNativeSession();
  const manager = createNativeFeedManager({
    feedId: 'aani-diag-timeout',
    handle: fake.session,
    loadTimeoutMs: 5,
  });
  assert.equal(await manager.ready(), true);
  let failure: { state?: string } | null | undefined;
  let outcome = '';
  assert.equal(await manager.attach('slot-b', { id: 'b' }, {
    onLoadSettled: (next, details) => {
      outcome = next;
      failure = details;
    },
  }), true);
  assert.equal(await manager.reload('slot-b'), true);
  await tick(30);
  assert.equal(outcome, 'failed');
  assert.equal(failure?.state, 'timeout', 'مهلة التحميل لم تُحفظ كـtimeout');
  await manager.destroy();
});

function createLease(options: {
  attach?: () => Promise<boolean>;
  reload?: () => Promise<boolean>;
  loaded: () => Promise<'loaded' | 'failed'>;
  failure?: () => { state: 'timeout' | 'sdk' | 'cancelled'; error?: unknown } | null;
}): PlacementLease {
  return {
    attach: options.attach ?? (async () => true),
    reload: options.reload ?? (async () => true),
    loaded: options.loaded,
    dispose: async () => undefined,
    failure: options.failure ?? (() => null),
  };
}

type SettleRecord = {
  outcome: string;
  reason: string;
  failure?: { stage: string; error?: unknown };
};

function createRunHarness(input: {
  placement: string;
  consent?: () => Promise<boolean>;
  reserve?: () => Promise<NativeFeedReservation>;
  attach?: () => Promise<boolean>;
  reload?: () => Promise<boolean>;
  loaded?: () => Promise<'loaded' | 'failed'>;
  failure?: () => { state: 'timeout' | 'sdk' | 'cancelled'; error?: unknown } | null;
  acquire?: () => Promise<PlacementLease | null>;
}) {
  const queue = createAdPreloadQueue(2);
  const settles: SettleRecord[] = [];
  const run = createPlacementRun({
    queue,
    key: `diag:${input.placement}`,
    consent: input.consent ?? (async () => true),
    reserve: input.reserve,
    acquire: input.acquire ?? (async () => createLease({
      attach: input.attach,
      reload: input.reload,
      loaded: input.loaded ?? (async () => 'loaded'),
      failure: input.failure,
    })),
    settle: (outcome, reason, failure) => {
      settles.push({ outcome, reason, failure });
    },
  });
  return { run, settles };
}

test('placementRun: خطأ SDK الأصلي يصل للتشخيص بمرحلته (لا no_inventory)', async () => {
  const original = {
    code: 7,
    domain: 'com.google.android.gms.ads',
    message: 'ad failed to load',
  };
  const harness = createRunHarness({
    placement: 'home_feed',
    loaded: async () => 'failed',
    failure: () => ({ state: 'sdk', error: original }),
  });
  const outcome = harness.run.start();
  assert.equal(await outcome, 'none');
  assert.deepEqual(harness.settles, [{
    outcome: 'none',
    reason: 'error',
    failure: { stage: 'load', error: original },
  }]);
  const diagnostic = withDiagnostics(() => createAdFailureDiagnostic({
    placement: 'home_feed',
    stage: harness.settles[0].failure?.stage as 'load',
    error: harness.settles[0].failure?.error,
  }));
  assert.equal(diagnostic?.code, '7');
  assert.equal(diagnostic?.domain, 'com.google.android.gms.ads');
});

test('placementRun: مهلة الإرفاق/التحميل لا تُصنَّف no_inventory', async () => {
  const attachTimeout = createRunHarness({
    placement: 'reels',
    attach: async () => false,
    loaded: async () => 'failed',
    failure: () => ({ state: 'timeout' }),
  });
  assert.equal(await attachTimeout.run.start(), 'none');
  assert.deepEqual(attachTimeout.settles, [{
    outcome: 'none',
    reason: 'deadline',
    failure: { stage: 'attach' },
  }]);

  const loadTimeout = createRunHarness({
    placement: 'reels',
    loaded: async () => 'failed',
    failure: () => ({ state: 'timeout' }),
  });
  assert.equal(await loadTimeout.run.start(), 'none');
  assert.deepEqual(loadTimeout.settles, [{
    outcome: 'none',
    reason: 'deadline',
    failure: { stage: 'load' },
  }]);
});

test('placementRun: رفض الموافقة وفشلها منفصلان عن فشل التحميل', async () => {
  const consent = createRunHarness({
    placement: 'home_feed',
    consent: async () => false,
  });
  assert.equal(await consent.run.start(), 'none');
  assert.deepEqual(consent.settles, [{
    outcome: 'none',
    reason: 'consent',
    failure: { stage: 'consent' },
  }]);

  const consentError = new Error('consent request failed');
  const consentFailed = createRunHarness({
    placement: 'home_feed',
    consent: async () => {
      throw consentError;
    },
  });
  assert.equal(await consentFailed.run.start(), 'none');
  assert.deepEqual(consentFailed.settles, [{
    outcome: 'none',
    reason: 'error',
    failure: { stage: 'consent', error: consentError },
  }]);

  const inventory = createRunHarness({
    placement: 'home_feed',
    reserve: async () => ({ allowed: false, reason: 'daily_cap' }),
  });
  assert.equal(await inventory.run.start(), 'none');
  assert.deepEqual(inventory.settles, [{
    outcome: 'none',
    reason: 'no_inventory',
    failure: { stage: 'prepare' },
  }]);

  const attachNoInventory = createRunHarness({
    placement: 'home_feed',
    attach: async () => false,
  });
  assert.equal(await attachNoInventory.run.start(), 'none');
  assert.deepEqual(attachNoInventory.settles, [{
    outcome: 'none',
    reason: 'no_inventory',
    failure: { stage: 'attach' },
  }]);
});

test('placementRun: خطأ الاستيراد/المدير الأصلي يصل للتشخيص لا no_provider', async () => {
  const importError = new Error('admob import failed');
  const importHarness = createRunHarness({
    placement: 'reels',
    acquire: async () => {
      throw importError;
    },
  });
  assert.equal(await importHarness.run.start(), 'none');
  assert.deepEqual(importHarness.settles, [{
    outcome: 'none',
    reason: 'error',
    failure: { stage: 'prepare', error: importError },
  }]);

  const managerError = new Error('native feed create failed');
  const managerHarness = createRunHarness({
    placement: 'home_feed',
    acquire: async () => {
      throw managerError;
    },
  });
  assert.equal(await managerHarness.run.start(), 'none');
  assert.deepEqual(managerHarness.settles, [{
    outcome: 'none',
    reason: 'error',
    failure: { stage: 'prepare', error: managerError },
  }]);
});

test('Native Feed Manager: خطأ الإنشاء الأصلي يُحفظ في نتيجة الحصول', async () => {
  const createError = new Error('native feed create failed');
  const api: NativeFeedApi = {
    async create() {
      throw createError;
    },
    mediumTemplate: 'Medium',
  };
  const result = await acquireNativeFeedManager({
    api,
    unitId: 'ca-test/native-unit',
    feedId: 'aani-diag-manager-create',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.equal(result.ok === false ? result.error : null, createError);
  await destroyNativeFeedManagers();
});

test('Native Feed Manager: خطأ تسجيل المستمعين الأصلي يُحفظ ويُدمَّر المقبض', async () => {
  const initError = new Error('listen:nativeAdImpression failed');
  let destroys = 0;
  const handle: NativeFeedSessionHandle = {
    attach() {
      return undefined;
    },
    detach() {
      return undefined;
    },
    async reload() {
      return undefined;
    },
    async addListener(event) {
      if (event === 'nativeAdImpression') throw initError;
      return { remove: async () => undefined };
    },
    async pause() {
      return undefined;
    },
    resume() {
      return undefined;
    },
    async destroy() {
      destroys += 1;
    },
  };
  const api: NativeFeedApi = {
    async create() {
      return handle;
    },
    mediumTemplate: 'Medium',
  };
  const result = await acquireNativeFeedManager({
    api,
    unitId: 'ca-test/native-unit',
    feedId: 'aani-diag-manager-init',
  });
  assert.equal(result.ok, false);
  assert.equal(result.ok === false ? result.reason : null, 'error');
  assert.equal(result.ok === false ? result.error : null, initError);
  assert.equal(destroys, 1, 'المقبض لم يُدمَّر بعد فشل التهيئة');
  await destroyNativeFeedManagers();
});

test('Native Feed Manager: خطأ إيقاف الإنشاء الأصلي يُحفظ ويُدمَّر المقبض', async () => {
  const pauseError = new Error('startup pause failed');
  let destroys = 0;
  const handle: NativeFeedSessionHandle = {
    attach() {
      return undefined;
    },
    detach() {
      return undefined;
    },
    async reload() {
      return undefined;
    },
    async addListener() {
      return { remove: async () => undefined };
    },
    async pause() {
      throw pauseError;
    },
    resume() {
      return undefined;
    },
    async destroy() {
      destroys += 1;
    },
  };
  const api: NativeFeedApi = {
    async create() {
      return handle;
    },
    mediumTemplate: 'Medium',
  };
  const originalWarn = console.warn;
  console.warn = () => undefined;
  try {
    const result = await acquireNativeFeedManager({
      api,
      unitId: 'ca-test/native-unit',
      feedId: 'aani-diag-manager-pause',
      overlay: { open: () => true },
    });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false ? result.reason : null, 'error');
    assert.equal(result.ok === false ? result.error : null, pauseError);
    assert.equal(destroys, 1, 'المقبض لم يُدمَّر بعد فشل الإيقاف');
  } finally {
    console.warn = originalWarn;
  }
  await destroyNativeFeedManagers();
});

test('preload: استثناء prepareInterstitial الأصلي يُحفظ ولا يُستبدل بخطأ عام', async () => {
  const original = new Error('prepare failed code 3');
  const preload = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit-stories',
    prepareAd: async (unit, reportFailure) => {
      const queue = createAdPreloadQueue(2);
      const loaded = await queue.prepare(`stories:${unit}`, async () => {
        throw original;
      }, {
        deadlineMs: 100,
        onFailure: reportFailure,
      });
      if (loaded !== true) reportFailure({ state: 'error' });
    },
  });
  assert.equal(await preload.prepare(), false);
  const failure = preload.failure();
  assert.equal(failure?.state, 'error');
  assert.equal(failure?.state === 'error' ? failure.error : null, original);
});

test('preload: مهلة prepareInterstitial تُحفظ timeout منفصلة عن خطأ SDK', async () => {
  const preload = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit-stories',
    prepareAd: async (unit, reportFailure) => {
      const queue = createAdPreloadQueue(2);
      const loaded = await queue.prepare(`stories:${unit}`, async () => (
        new Promise<boolean>(() => undefined)
      ), {
        deadlineMs: 5,
        onFailure: reportFailure,
      });
      if (loaded !== true) reportFailure({ state: 'error' });
    },
  });
  assert.equal(await preload.prepare(), false);
  assert.deepEqual(preload.failure(), { state: 'timeout' });
});

test('preload: رمي prepareAd المباشر يُحفظ في failure بلا خطأ عام', async () => {
  const original = new Error('prepareInterstitial rejected directly');
  const preload = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit-direct',
    prepareAd: async () => {
      throw original;
    },
  });
  assert.equal(await preload.prepare(), false);
  const failure = preload.failure();
  assert.equal(failure?.state, 'error');
  assert.equal(failure?.state === 'error' ? failure.error : null, original);
});

test('تنقية النصوص ومنع اختراع رمز خطأ عند غيابه', () => {
  const secret = [
    'Bearer abc.def.ghi',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-value',
    'user@example.com',
    '123e4567-e89b-12d3-a456-426614174000',
    'imp-987654321',
    'x'.repeat(64),
  ].join(' ');
  const details = readAdFailureDetails({
    error: { message: secret },
  });
  assert.ok(details.message);
  for (const secretPart of [
    'abc.def.ghi',
    'eyJhbGciOiJIUzI1NiJ9',
    'user@example.com',
    '123e4567-e89b-12d3-a456-426614174000',
    'imp-987654321',
    'x'.repeat(64),
  ]) {
    assert.equal(details.message?.includes(secretPart), false, `لم يُحجب: ${secretPart}`);
  }
  assert.equal(details.code, undefined, 'رمز مخترع بلا خطأ SDK');

  const diagnostic = withDiagnostics(() => createAdFailureDiagnostic({
    placement: 'stories',
    stage: 'consent',
  }));
  assert.ok(diagnostic);
  assert.equal(diagnostic.code, undefined);
  const text = formatAdFailureDiagnostic(diagnostic);
  assert.ok(text.includes('الرمز: غير متوفر'), 'لم يُعلن غياب الرمز');
  assert.ok(text.includes('stories') && text.includes('consent'));
});

test('التنقية الموحدة: camelCase وsnake_case وkebab-case وقيم مقتبسة وغير مقتبسة', () => {
  const pairs: Array<[string, string]> = [
    ['accessToken', 'SECRET_ACCESS_CAMEL'],
    ['refreshToken', 'SECRET_REFRESH_CAMEL'],
    ['apiKey', 'SECRET_APIKEY_CAMEL'],
    ['clientSecret', 'SECRET_CLIENT_CAMEL'],
    ['access_token', 'SECRET_ACCESS_SNAKE'],
    ['refresh_token', 'SECRET_REFRESH_SNAKE'],
    ['api_key', 'SECRET_APIKEY_SNAKE'],
    ['client_secret', 'SECRET_CLIENT_SNAKE'],
    ['access-token', 'SECRET_ACCESS_KEBAB'],
    ['refresh-token', 'SECRET_REFRESH_KEBAB'],
    ['api-key', 'SECRET_APIKEY_KEBAB'],
    ['client-secret', 'SECRET_CLIENT_KEBAB'],
    ['sessionId', 'SECRET_SESSION_CAMEL'],
    ['session_id', 'SECRET_SESSION_SNAKE'],
    ['session-id', 'SECRET_SESSION_KEBAB'],
    ['x-api-key', 'SECRET_X_API_KEY'],
  ];
  for (const [key, secret] of pairs) {
    for (const value of [secret, `"${secret} with spaces"`, `'${secret} single'`]) {
      const text = sanitizeAdDiagnosticText(`${key}=${value}`);
      assert.ok(text, `نص فارغ للمفتاح ${key}`);
      assert.ok(text?.includes(key), `اسم المفتاح محجوب: ${key}`);
      assert.equal(text?.includes(secret), false, `لم تُحجب القيمة: ${secret}`);
      assert.equal(text?.includes('with spaces'), false, 'قيمة مقتبسة لم تُحجب بالكامل');
      assert.equal(text?.includes('single'), false, 'قيمة مفردة مقتبسة لم تُحجب');
      assert.ok(text?.includes('[محجوب]'), `البديل غائب للمفتاح ${key}`);
    }
  }
});

test('التنقية الموحدة: Authorization وCookie وBearer والرموز الطويلة والبريد وJWT', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-value';
  const uuid = '123e4567-e89b-12d3-a456-426614174000';
  const longToken = 'z'.repeat(64);
  const cases: Array<{ input: string; keys: string[]; secrets: string[] }> = [
    {
      input: `Authorization: Bearer ${jwt}`,
      keys: ['Authorization'],
      secrets: ['Bearer' + ' ' + jwt, jwt, 'eyJhbGciOiJIUzI1NiJ9', 'signature-value'],
    },
    {
      input: `authorization=Bearer bearer-secret-token`,
      keys: ['authorization'],
      secrets: ['bearer-secret-token'],
    },
    {
      input: `Authorization: "Bearer quoted-bearer-secret"`,
      keys: ['Authorization'],
      secrets: ['quoted-bearer-secret'],
    },
    {
      input: 'Cookie: sessionId=cookie-session-secret; token=cookie-token-secret',
      keys: ['Cookie'],
      secrets: ['cookie-session-secret', 'cookie-token-secret'],
    },
    {
      input: 'set-cookie: session_id=set-cookie-secret; Path=/; HttpOnly',
      keys: ['set-cookie'],
      secrets: ['set-cookie-secret'],
    },
    {
      input: 'Cookie: session=cookie-session accessToken=cookie-camel-secret',
      keys: ['Cookie', 'accessToken'],
      secrets: ['cookie-session', 'cookie-camel-secret'],
    },
    {
      input: 'Bearer standalone-bearer-secret',
      keys: ['Bearer'],
      secrets: ['standalone-bearer-secret'],
    },
    {
      input: `user@example.com ${jwt} ${uuid} imp-987654321 ${longToken}`,
      keys: [],
      secrets: ['user@example.com', jwt, uuid, 'imp-987654321', longToken],
    },
  ];
  for (const { input, keys, secrets } of cases) {
    const text = sanitizeAdDiagnosticText(input);
    assert.ok(text, `نص فارغ: ${input}`);
    for (const key of keys) {
      assert.ok(text?.includes(key), `اسم المفتاح محجوب: ${key} في ${text}`);
    }
    for (const secret of secrets) {
      assert.equal(text?.includes(secret), false, `لم يُحجب: ${secret} في ${text}`);
    }
    assert.ok(text?.includes('[محجوب]'), `البديل غائب: ${text}`);
  }
});

test('تنقية مسارات Debug: القراءة والبناء والعرض والتسجيل بلا خطأ خام', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-value';
  const error = {
    code: 3,
    domain: 'com.google.android.gms.ads',
    message: `Bearer bearer-secret user@example.com apiKey=api-secret ${jwt}`,
    nativeError: new Error(
      'Cookie: session=cookie-secret; accessToken=access-camel-secret secret=top-secret',
    ),
  };
  const details = readAdFailureDetails(error);
  const detailsText = [details.code, details.domain, details.message, details.raw]
    .filter(Boolean)
    .join(' ');
  for (const secret of [
    'bearer-secret',
    'user@example.com',
    'api-secret',
    'eyJhbGciOiJIUzI1NiJ9',
    'cookie-secret',
    'access-camel-secret',
    'top-secret',
  ]) {
    assert.equal(detailsText.includes(secret), false, `تسرّب في القراءة: ${secret}`);
  }
  assert.ok(detailsText.includes('apiKey'), 'اسم المفتاح محجوب في القراءة');

  const diagnostic = withDiagnostics(() => createAdFailureDiagnostic({
    placement: 'home_feed',
    stage: 'load',
    reason: adFailureReasonFor({ reason: 'error', stage: 'load' }),
    error,
  }));
  assert.ok(diagnostic);
  const formatted = formatAdFailureDiagnostic(diagnostic);
  for (const secret of [
    'bearer-secret',
    'user@example.com',
    'api-secret',
    'eyJhbGciOiJIUzI1NiJ9',
    'cookie-secret',
    'access-camel-secret',
    'top-secret',
  ]) {
    assert.equal(formatted.includes(secret), false, `تسرّب في العرض: ${secret}`);
  }
  assert.ok(formatted.includes('apiKey'), 'اسم المفتاح محجوب في العرض');
  assert.ok(formatted.includes('[محجوب]'));

  // حتى تشخيص مبني يدوياً بحقول خام: العرض ينقّي كل الحقول.
  const manual = formatAdFailureDiagnostic({
    placement: 'home_feed',
    stage: 'load',
    code: '3 accessToken=code-secret',
    domain: 'Authorization: Bearer domain-secret user@example.com',
    message: 'Cookie: session=message-cookie-secret',
    raw: `refresh_token=raw-secret ${jwt}`,
    canRequestAds: 'false apiKey=can-secret',
    at: 1,
  });
  for (const secret of [
    'code-secret',
    'domain-secret',
    'user@example.com',
    'message-cookie-secret',
    'raw-secret',
    'can-secret',
    'eyJhbGciOiJIUzI1NiJ9',
  ]) {
    assert.equal(manual.includes(secret), false, `تسرّب في العرض اليدوي: ${secret}`);
  }
  for (const key of ['accessToken', 'Authorization', 'Cookie', 'refresh_token', 'apiKey']) {
    assert.ok(manual.includes(key), `اسم المفتاح محجوب في العرض اليدوي: ${key}`);
  }

  let logged = '';
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    logged += args.map((value) => String(value)).join(' ');
  };
  try {
    withDiagnostics(() => logAdFailureDiagnostic(diagnostic));
  } finally {
    console.warn = originalWarn;
  }
  for (const secret of [
    'bearer-secret',
    'user@example.com',
    'api-secret',
    'eyJhbGciOiJIUzI1NiJ9',
    'cookie-secret',
    'access-camel-secret',
    'top-secret',
  ]) {
    assert.equal(logged.includes(secret), false, `تسرّب في التسجيل: ${secret}`);
  }
  assert.ok(logged.includes('apiKey'), 'اسم المفتاح محجوب في التسجيل');
});

function consentSteps(overrides: Partial<AdConsentFlowSteps> = {}): AdConsentFlowSteps {
  return {
    platform: 'android',
    initialize: async () => undefined,
    requestConsentInfo: async () => ({
      status: 'REQUIRED',
      canRequestAds: false,
      isConsentFormAvailable: true,
    }),
    showConsentForm: async () => ({
      status: 'REQUIRED',
      canRequestAds: true,
      isConsentFormAvailable: true,
    }),
    trackingStatus: async () => 'notDetermined',
    requestTracking: async () => undefined,
    ...overrides,
  };
}

test('تشخيص UMP/initialize: المرحلة الفعلية وcanRequestAds والخطأ الأصلي تصل إلى التشخيص', async () => {
  const infoError = new Error('UMP info failed Bearer secret-token');
  const infoResult = await runAdConsentFlow(consentSteps({
    requestConsentInfo: async () => {
      throw infoError;
    },
  }));
  assert.equal(infoResult.outcome, 'failed');
  assert.equal(infoResult.error, infoError);
  assert.equal(infoResult.diagnostic.stage, 'request_info');
  assert.equal(infoResult.diagnostic.canRequestAds, 'missing');

  const initError = new Error('initialize failed code 7');
  const initResult = await runAdConsentFlow(consentSteps({
    initialize: async () => {
      throw initError;
    },
  }));
  assert.equal(initResult.outcome, 'failed');
  assert.equal(initResult.error, initError);
  assert.equal(initResult.diagnostic.stage, 'initialize');
  assert.equal(initResult.diagnostic.canRequestAds, 'true');

  for (const result of [infoResult, initResult]) {
    const error = new AdConsentError(result.diagnostic, result.error);
    assert.equal(error.consentStage, result.diagnostic.stage);
    assert.equal(error.canRequestAds, result.diagnostic.canRequestAds);
    const details = readAdFailureDetails(error);
    assert.equal(details.domain, 'ump');
    assert.equal(details.consentStage, result.diagnostic.stage);
    assert.equal(details.canRequestAds, result.diagnostic.canRequestAds);
    assert.ok(details.message?.includes(`stage=${result.diagnostic.stage}`));
    assert.ok(details.message?.includes(`canRequestAds=${result.diagnostic.canRequestAds}`));
    assert.equal(details.message?.includes('secret-token'), false, 'لم يُحجب الرمز الحساس');

    const diagnostic = withDiagnostics(() => createAdFailureDiagnostic({
      placement: 'home_feed',
      stage: 'consent',
      reason: adFailureReasonFor({ reason: 'error', stage: 'consent' }),
      error,
    }));
    assert.ok(diagnostic);
    assert.equal(diagnostic.reason, 'consent_failed');
    assert.equal(diagnostic.consentStage, result.diagnostic.stage);
    assert.equal(diagnostic.canRequestAds, result.diagnostic.canRequestAds);
    assert.equal(diagnostic.domain, 'ump');
    const text = formatAdFailureDiagnostic(diagnostic);
    assert.ok(text.includes(`مرحلة الموافقة: ${result.diagnostic.stage}`));
    assert.ok(text.includes(`canRequestAds: ${result.diagnostic.canRequestAds}`));
    assert.ok(text.includes('السبب: فشل قراءة الموافقة/التهيئة'));
    assert.ok(text.includes(result.diagnostic.stage));
  }
});

test('تشخيص الفشل: مهلة SDK وفشل SDK الأصلي والتحميل بلا ظهور منفصلة', () => {
  assert.equal(adFailureReasonFor({ reason: 'deadline', stage: 'load' }), 'sdk_timeout');
  assert.equal(adFailureReasonFor({ reason: 'error', stage: 'load' }), 'sdk_error');
  assert.equal(adFailureReasonFor({ reason: 'error', stage: 'consent' }), 'consent_failed');
  assert.equal(adFailureReasonFor({ reason: 'consent', stage: 'consent' }), 'consent_denied');

  const timeout = withDiagnostics(() => createAdFailureDiagnostic({
    placement: 'home_feed',
    stage: 'load',
    reason: adFailureReasonFor({ reason: 'deadline', stage: 'load' }),
  }));
  const sdk = withDiagnostics(() => createAdFailureDiagnostic({
    placement: 'home_feed',
    stage: 'load',
    reason: adFailureReasonFor({ reason: 'error', stage: 'load' }),
    error: { code: 3, domain: 'com.google.android.gms.ads', message: 'ad failed to load' },
  }));
  const render = withDiagnostics(() => createAdFailureDiagnostic({
    placement: 'popularity_sheet',
    stage: 'load',
    reason: 'loaded_but_not_rendered',
  }));
  assert.ok(timeout && sdk && render);
  assert.equal(timeout.reason, 'sdk_timeout');
  assert.equal(timeout.code, undefined, 'رمز مخترع لمهلة');
  assert.equal(sdk.reason, 'sdk_error');
  assert.equal(sdk.code, '3');
  assert.equal(render.reason, 'loaded_but_not_rendered');
  assert.equal(render.code, undefined);
  const texts = [timeout, sdk, render].map(formatAdFailureDiagnostic);
  assert.ok(texts[0].includes('السبب: مهلة انتظار SDK'));
  assert.ok(texts[1].includes('السبب: فشل SDK الأصلي'));
  assert.ok(texts[2].includes('السبب: نجاح التحميل دون ظهور فعلي'));
  assert.equal(new Set(texts.map((text) => text.split('\n')[2])).size, 3, 'الأنواع الثلاثة غير متميزة');
});

test('العزل: بلا علامة بناء لا تشخيص، وبديل Release بلا نصوص ولا تسجيل', () => {
  const previous = flag.__AD_FAILURE_DIAGNOSTICS__;
  flag.__AD_FAILURE_DIAGNOSTICS__ = false;
  try {
    assert.equal(createAdFailureDiagnostic({
      placement: 'home_feed',
      stage: 'load',
      error: new Error('boom'),
    }), undefined, 'تشخيص بلا علامة البناء');
  } finally {
    flag.__AD_FAILURE_DIAGNOSTICS__ = previous;
  }

  assert.equal(releaseDiagnostics.AD_FAILURE_DIAGNOSTICS_ENABLED, false);
  assert.equal(releaseDiagnostics.createAdFailureDiagnostic({
    placement: 'popularity_sheet',
    stage: 'attach',
    error: new Error('boom'),
  }), undefined);
  assert.equal(releaseDiagnostics.formatAdFailureDiagnostic({
    placement: 'stories',
    stage: 'show',
    at: 1,
  }), '');
  let logs = 0;
  const originalWarn = console.warn;
  console.warn = () => {
    logs += 1;
  };
  try {
    releaseDiagnostics.logAdFailureDiagnostic({
      placement: 'home_feed',
      stage: 'load',
      at: 1,
    });
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(logs, 0, 'تسجيل في Release');

  const releaseSafe = releaseDiagnostics.sanitizeAdDiagnosticText(
    'accessToken=release-camel Cookie: session=release-cookie '
    + 'Authorization: Bearer release-bearer user@example.com',
  );
  assert.ok(releaseSafe, 'تنقية Release فارغة');
  for (const secret of [
    'release-camel',
    'release-cookie',
    'release-bearer',
    'user@example.com',
  ]) {
    assert.equal(releaseSafe?.includes(secret), false, `تسرّب في تنقية Release: ${secret}`);
  }
  for (const key of ['accessToken', 'Cookie', 'Authorization']) {
    assert.ok(releaseSafe?.includes(key), `اسم المفتاح محجوب في Release: ${key}`);
  }
  assert.ok(releaseSafe?.includes('[محجوب]'), 'بديل التنقية غائب في Release');

  const releaseModule = read('src/lib/ads/adFailureDiagnosticsRelease.ts');
  assert.equal(releaseModule.includes('console'), false, 'تسجيل في بديل Release');
  assert.equal(releaseModule.includes('تشخيص'), false, 'نص تشخيص في بديل Release');
  const releaseNote = read('src/components/ads/AdFailureNoteRelease.tsx');
  assert.equal(releaseNote.includes('return null;'), true);
  assert.equal(releaseNote.includes('data-ad-diagnostic'), false);
});

test('العزل: علامة بناء صريحة في Debug وحده (لا import.meta.env.DEV)', () => {
  const viteConfig = read('vite.config.ts');
  assert.equal(viteConfig.includes('__AD_FAILURE_DIAGNOSTICS__: JSON.stringify(adFailureDiagnostics)'), true);
  assert.equal(viteConfig.includes("process.env.VITE_AD_FAILURE_DIAGNOSTICS === 'true'"), true);
  assert.equal(viteConfig.includes('import.meta.env.DEV'), false, 'اعتماد import.meta.env.DEV');
  assert.equal(viteConfig.includes('adFailureDiagnosticsRelease.ts'), true, 'بديل Release غير مربوط');
  assert.equal(viteConfig.includes('AdFailureNoteRelease.tsx'), true, 'واجهة Release غير مربوطة');

  const debugWorkflow = readRepo('.github/workflows/android-debug-apk.yml');
  assert.equal(debugWorkflow.includes("VITE_AD_FAILURE_DIAGNOSTICS: 'true'"), true, 'علامة Debug غائبة');
  assert.equal(debugWorkflow.includes('تشخيص فشل الإعلان (Debug)'), true, 'فحص وصول التشخيص غائب');
  const releaseWorkflow = readRepo('.github/workflows/android-release.yml');
  const ciWorkflow = readRepo('.github/workflows/ci.yml');
  assert.equal(releaseWorkflow.includes('VITE_AD_FAILURE_DIAGNOSTICS'), false, 'علامة تشخيص في Release');
  assert.equal(ciWorkflow.includes('VITE_AD_FAILURE_DIAGNOSTICS'), false, 'علامة تشخيص في CI');
});

test('المكوّنات الأربعة تعرض التشخيص وتستقبل الحدث الأصلي', () => {
  const nativeAdFrame = read('src/components/ads/NativeAdFrame.tsx');
  const reelAdSlide = read('src/components/ads/ReelAdSlide.tsx');
  const popularityBanner = read('src/components/ads/PopularityAdBanner.tsx');
  const storyOverlay = read('src/components/ads/StoryAdOverlay.tsx');
  const note = read('src/components/ads/AdFailureNote.tsx');

  for (const [name, source] of [
    ['NativeAdFrame', nativeAdFrame],
    ['ReelAdSlide', reelAdSlide],
    ['PopularityAdBanner', popularityBanner],
  ] as const) {
    assert.equal(source.includes('onFailed: (event?: unknown)'), true, `${name}: onFailed لا يستقبل الحدث`);
    assert.equal(source.includes('createAdFailureDiagnostic({'), true, `${name}: لا يبني التشخيص`);
    assert.equal(source.includes('<AdFailureNote'), true, `${name}: لا يعرض التشخيص`);
    assert.equal(source.includes('if (state === \'none\') return <AdFailureNote'), true, `${name}: فشل بلا واجهة تشخيص`);
  }
  assert.equal(nativeAdFrame.includes('placement,') && nativeAdFrame.includes("reason === 'consent' ? 'consent' : 'load'"), true);
  assert.equal(reelAdSlide.includes("placement: 'reels'"), true);
  assert.equal(reelAdSlide.includes("reason === 'consent' ? 'consent' : 'load'"), true);
  assert.equal(popularityBanner.includes("placement: 'popularity_sheet'"), true);
  assert.equal(popularityBanner.includes("reason === 'consent' ? 'consent' : 'load'"), true);

  // خطأ الاستيراد الأصلي يُرمى للتشخيص، وخطأ إنشاء/تهيئة المدير الأصلي كذلك.
  for (const [name, source] of [
    ['NativeAdFrame', nativeAdFrame],
    ['ReelAdSlide', reelAdSlide],
    ['PopularityAdBanner', popularityBanner],
  ] as const) {
    assert.equal(source.includes('if (importFailed) throw importError;'), true, `${name}: خطأ الاستيراد لا يُمرَّر`);
    assert.equal(source.includes('if (acquired.error !== undefined) throw acquired.error;'), true, `${name}: خطأ المدير لا يُمرَّر`);
    assert.equal(source.includes('consent: runtime?.consent ?? ensureAdConsent') || source.includes('consent: () => ensureAdConsent()'), true, `${name}: بوابة الموافقة غير موصولة`);
  }

  assert.equal(storyOverlay.includes('result.diagnostic'), true, 'تشخيص القصص لا يصل للعارض');
  assert.equal(storyOverlay.includes('<AdFailureNote'), true, 'عارض القصص بلا واجهة تشخيص');
  assert.equal(storyOverlay.includes('showDiagnosticThenFinish'), true);

  assert.equal(note.includes('AD_FAILURE_DIAGNOSTICS_ENABLED'), true);
  assert.equal(note.includes('formatAdFailureDiagnostic'), true);
  assert.equal(note.includes('data-ad-diagnostic'), true);
  assert.equal(note.includes('data-ad-placement'), false, 'واجهة التشخيص تُعدّ بطاقة إعلان');

  const nativeFeed = read('src/lib/ads/nativeFeed.ts');
  assert.equal(nativeFeed.includes('onFailed?: (event?: unknown) => void;'), true);
  assert.equal(nativeFeed.includes('slot?.handlers.onFailed?.(event);'), true);
  assert.equal(nativeFeed.includes('initializationError?(): unknown;'), true);
  assert.equal(nativeFeed.includes('const error = manager.initializationError?.();'), true);

  const placementRun = read('src/lib/ads/placementRun.ts');
  assert.equal(placementRun.includes("consentResult.threw ? 'error' : 'consent'"), true);
  assert.equal(placementRun.includes("failureAt('consent', consentResult.error)"), true);

  const providerNative = read('src/lib/ads/providerNative.ts');
  assert.equal(providerNative.includes('onFailure: (failure) => reportFailure(failure)'), true);
  assert.equal(providerNative.includes("failureResult(placement, 'error', 'show', error)"), true);
  assert.equal(providerNative.includes("failureResult(placement, 'deadline', 'prepare')"), true);
  assert.equal(providerNative.includes("failureResult(placement, 'error', 'prepare', failure.error)"), true);
  assert.equal(providerNative.includes("failureResult(placement, 'error', 'prepare', error)"), true);
  assert.equal(providerNative.includes('Story interstitial preload failed'), false, 'خطأ عام بديل محفوظ');
});

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createCallAudioRouter,
  createWebSpeakerRouter,
  type CallAudioNativeBridge,
  type CallAudioRoute,
} from './callAudioRoute';

function createNativeBridge(options: { failOn?: CallAudioRoute[] } = {}) {
  const applied: CallAudioRoute[] = [];
  let resets = 0;
  let failOn = options.failOn ?? [];
  const bridge: CallAudioNativeBridge = {
    async setRoute(route) {
      if (failOn.includes(route)) throw new Error('audio_route_failed');
      applied.push(route);
    },
    async reset() {
      resets += 1;
    },
  };
  return {
    bridge,
    applied,
    resets: () => resets,
    setFailOn: (routes: CallAudioRoute[]) => { failOn = routes; },
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('a call starts with the speaker off and the earpiece route applied', async () => {
  const native = createNativeBridge();
  const router = createCallAudioRouter({ native: native.bridge });

  assert.equal(router.currentRoute(), 'earpiece');
  await router.start();

  assert.equal(router.currentRoute(), 'earpiece');
  assert.deepEqual(native.applied, ['earpiece']);
});

test('pressing the speaker button moves the route to the speaker and back', async () => {
  const native = createNativeBridge();
  const router = createCallAudioRouter({ native: native.bridge });
  await router.start();

  const toSpeaker = await router.toggle();
  assert.equal(toSpeaker, 'speaker');
  assert.equal(router.currentRoute(), 'speaker');

  const toEarpiece = await router.toggle();
  assert.equal(toEarpiece, 'earpiece');
  assert.equal(router.currentRoute(), 'earpiece');

  assert.deepEqual(native.applied, ['earpiece', 'speaker', 'earpiece']);
});

test('a failed route change keeps the previous route and reports the failure', async () => {
  const native = createNativeBridge({ failOn: ['speaker'] });
  const errors: unknown[] = [];
  const router = createCallAudioRouter({ native: native.bridge, onError: error => errors.push(error) });
  await router.start();

  const result = await router.toggle();

  // فشل التحويل: لا تُعلن حالة سبيكر جديدة.
  assert.equal(result, null);
  assert.equal(router.currentRoute(), 'earpiece');
  assert.equal(errors.length, 1);
  assert.deepEqual(native.applied, ['earpiece']);
});

test('repeated presses while a route change is in flight are ignored', async () => {
  const native = createNativeBridge();
  const router = createCallAudioRouter({ native: native.bridge });
  await router.start();

  const [first, second, third] = await Promise.all([
    router.toggle(),
    router.toggle(),
    router.toggle(),
  ]);

  assert.equal(first, 'speaker');
  assert.equal(second, null);
  assert.equal(third, null);
  // مسار واحد فقط طُلب من النظام في تلك اللحظة.
  assert.deepEqual(native.applied, ['earpiece', 'speaker']);
});

test('ending a call releases the audio resources and resets the route', async () => {
  const native = createNativeBridge();
  const router = createCallAudioRouter({ native: native.bridge });
  await router.start();
  await router.toggle();
  assert.equal(router.currentRoute(), 'speaker');

  await router.stop();

  assert.equal(native.resets(), 1);
  assert.equal(router.currentRoute(), 'earpiece');

  // مكالمة تالية تبدأ من سماعة الأذن من جديد.
  await router.start();
  assert.equal(router.currentRoute(), 'earpiece');
  assert.equal(native.applied[native.applied.length - 1], 'earpiece');
});

test('without a native bridge or real web routing no speaker state is claimed', async () => {
  const router = createCallAudioRouter({ native: null });
  await router.start();
  assert.equal(router.currentRoute(), 'earpiece');
  assert.equal(await router.toggle(), null);
  assert.equal(router.currentRoute(), 'earpiece');
});

test('the web fallback reports success only when setSinkId actually changed the output', async () => {
  const sinks: string[] = [];
  let fail = false;
  const element = {
    setSinkId: async (sinkId: string) => {
      if (fail) throw new Error('not allowed');
      sinks.push(sinkId);
    },
  };
  const router = createWebSpeakerRouter(
    () => element as unknown as HTMLAudioElement,
    async () => [{ kind: 'audiooutput', deviceId: 'speaker-1', label: 'Speaker' }],
  );

  assert.equal(await router(false), true);
  assert.equal(await router(true), true);
  assert.deepEqual(sinks, ['', 'speaker-1']);

  fail = true;
  assert.equal(await router(false), false);
});

test('a browser without setSinkId or without a speaker device cannot enable the speaker', async () => {
  const noCapability = createWebSpeakerRouter(() => ({}) as unknown as HTMLAudioElement);
  assert.equal(await noCapability(true), false);

  const noSpeaker = createWebSpeakerRouter(
    () => ({ setSinkId: async () => undefined }) as unknown as HTMLAudioElement,
    async () => [{ kind: 'audiooutput', deviceId: 'headset', label: 'Headset' }],
  );
  assert.equal(await noSpeaker(true), false);
});

test('a route change that completes after the call ended does not leak to the next call', async () => {
  const native = createNativeBridge();
  const deferred = createDeferred<void>();
  const slowBridge: CallAudioNativeBridge = {
    async setRoute(route) {
      if (route === 'speaker') await deferred.promise;
      await native.bridge.setRoute(route);
    },
    reset: native.bridge.reset,
  };
  const router = createCallAudioRouter({ native: slowBridge });
  await router.start();

  const toggling = router.toggle();
  await router.stop();
  deferred.resolve();
  assert.equal(await toggling, 'speaker');
  // بعد الإنهاء يبقى المسار الافتراضي حتى لو تأخر التحويل.
  await router.stop();
  assert.equal(router.currentRoute(), 'earpiece');
  assert.equal(native.resets(), 2);
});

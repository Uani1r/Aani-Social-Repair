/**
 * تشخيص زمني Native Feed — اختبار الوحدة النقي (Debug وحده بلا أسرار).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import * as releaseTiming from './nativeAdTimingRelease';

function withClock(startAt = 1_000) {
  let value = startAt;
  return {
    now: () => value,
    advance(ms: number) {
      value += ms;
    },
  };
}

/** يلتقط console.debug ويعيد ما سُجّل (لتأكيد عدم تسريب أي قيمة حرة). */
async function captureDebug(run: () => Promise<void> | void): Promise<unknown[][]> {
  const original = console.debug;
  const calls: unknown[][] = [];
  console.debug = (...args: unknown[]) => {
    calls.push(args);
  };
  try {
    await run();
  } finally {
    console.debug = original;
  }
  return calls;
}

test('التشخيص الزمني: مراحل آمنة ومدد من ساعة محقونة وبلا قيمة حرة', async () => {
  (globalThis as unknown as { __AD_FAILURE_DIAGNOSTICS__?: boolean }).__AD_FAILURE_DIAGNOSTICS__ = true;
  const timing = await import('./nativeAdTiming');
  const clock = withClock();
  const created = timing.createNativeAdTiming({
    placement: 'home_feed',
    now: clock.now,
  });
  const calls = await captureDebug(() => {
    created.mark('prepare_start');
    clock.advance(250);
    created.mark('consent_complete', 'ok');
    clock.advance(125);
    created.mark('consent_complete', 'Bearer secret-token-123');
    clock.advance(75);
    created.mark('manager_ready');
    clock.advance(50);
    created.mark('reservation_complete', 'denied');
    clock.advance(300);
    created.mark('sdk_load_start');
    clock.advance(700);
    created.mark('native_ad_loaded');
    created.markSnapshot('not_ready');
    clock.advance(120);
    created.mark('first_visual_impression');
    created.markSnapshot('enabled_loaded');
  });
  const entries = created.entries();
  assert.equal(entries.length, 10);
  assert.equal(entries[0].stage, 'prepare_start');
  assert.equal(entries[0].elapsedMs, 0);
  assert.equal(entries[1].stage, 'consent_complete');
  assert.equal(entries[1].detail, 'ok');
  assert.equal(entries[1].elapsedMs, 250);
  assert.equal(entries[2].detail, undefined, 'تفصيل حر داخل التشخيص');
  assert.equal(entries[2].elapsedMs, 375);
  assert.equal(entries[3].stage, 'manager_ready');
  assert.equal(entries[4].detail, 'denied');
  assert.equal(entries[5].stage, 'sdk_load_start');
  assert.equal(entries[6].stage, 'native_ad_loaded');
  assert.equal(entries[7].snapshot, 'not_ready');
  assert.equal(entries[8].stage, 'first_visual_impression');
  assert.equal(entries[9].snapshot, 'enabled_loaded');
  assert.equal(entries.some((entry) => entry.snapshot === 'ready'), false, 'ادعاء جاهزية اللقطة');
  assert.equal(created.elapsedMs(), 1620);
  // كل تسجيل Debug بلا قيمة حرة/سر: المرحلة والمدة فقط.
  for (const line of calls) {
    const record = line[1] as Record<string, unknown>;
    assert.equal(record.placement, 'home_feed');
    assert.equal(typeof record.stage, 'string');
    assert.equal(typeof record.elapsedMs, 'number');
    const detail = record.detail;
    assert.equal(
      typeof detail === 'string' ? detail.includes('Bearer') : false,
      false,
      'تسرّب تفصيل خام إلى سجل التشخيص',
    );
  }
  (globalThis as unknown as { __AD_FAILURE_DIAGNOSTICS__?: boolean }).__AD_FAILURE_DIAGNOSTICS__ = false;
});

test('حالة لقطة التمرير: Android مع androidScrollSnapshot وبلا visibleArea فقط، ولا ادعاء جاهزية', async () => {
  (globalThis as unknown as { __AD_FAILURE_DIAGNOSTICS__?: boolean }).__AD_FAILURE_DIAGNOSTICS__ = true;
  const timing = await import('./nativeAdTiming');
  assert.equal(
    timing.nativeAdSnapshotState({ platform: 'android', requested: true, loaded: false }),
    'not_ready',
  );
  assert.equal(
    timing.nativeAdSnapshotState({ platform: 'android', requested: true, loaded: true }),
    'enabled_loaded',
  );
  assert.equal(
    timing.nativeAdSnapshotState({ platform: 'android', requested: false, loaded: true }),
    'unsupported',
  );
  assert.equal(
    timing.nativeAdSnapshotState({ platform: 'ios', requested: true, loaded: true }),
    'unsupported',
  );
  assert.equal(
    timing.nativeAdSnapshotState({ platform: null, requested: true, loaded: true }),
    'unsupported',
  );
  (globalThis as unknown as { __AD_FAILURE_DIAGNOSTICS__?: boolean }).__AD_FAILURE_DIAGNOSTICS__ = false;

  const debugSource = read('nativeAdTiming.ts');
  const releaseSource = read('nativeAdTimingRelease.ts');
  for (const [name, source] of [['Debug', debugSource], ['Release', releaseSource]] as const) {
    assert.equal(/'ready'/.test(source), false, `${name}: قيمة ready بلا دليل من الإضافة`);
    assert.equal(source.includes("'enabled_loaded'"), true, `${name}: enabled_loaded مفقودة`);
    assert.equal(source.includes('unknown'), true, `${name}: unknown مفقودة`);
  }
});

test('بديل Release: بلا تسجيل وبلا نصوص وبلا مدد (API نفسه)', async () => {
  const calls = await captureDebug(() => {
    const timing = releaseTiming.createNativeAdTiming({
      placement: 'home_feed',
      now: () => 123,
    });
    timing.mark('prepare_start');
    timing.markSnapshot('enabled_loaded');
    assert.equal(releaseTiming.AD_TIMING_ENABLED, false);
    assert.deepEqual(timing.entries(), []);
    assert.equal(timing.elapsedMs(), 0);
  });
  assert.equal(calls.length, 0, 'تسجيل في بديل Release');
  assert.equal(
    releaseTiming.nativeAdSnapshotState({
      platform: 'android',
      requested: true,
      loaded: true,
    }),
    'enabled_loaded',
  );
});

function read(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`./${name}`, import.meta.url)),
    'utf8',
  );
}

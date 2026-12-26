/**
 * طلب إذن الموقع في «الأشخاص القريبون» — حالات قابلة للتعافي.
 *
 * يثبت: لا موقع محفوظ يعرض زر الطلب (لا انتظار)، والضغط يستدعي طلب الموقع
 * فعلياً، ولا تُعتبر الإحداثيات محددة قبل نجاح الحفظ، ورفض الإذن/تعذر GPS/
 * انتهاء المهلة/فشل الحفظ تعيد رسالة عربية، ولا يُكتب موقع غير محفوظ.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NearbyCoords } from './nearbyLocation';
import {
  LOCATION_DENIED_MESSAGE,
  LOCATION_GENERIC_MESSAGE,
  LOCATION_REQUEST_LABEL,
  LOCATION_SAVE_FAILED_MESSAGE,
  LOCATION_TIMEOUT_MESSAGE,
  LOCATION_UNAVAILABLE_MESSAGE,
  initialLocationPhase,
  locationErrorMessage,
  runNearbyLocationRequest,
} from './nearbyLocationFlow';

const coords: NearbyCoords = { latitude: 33.3, longitude: 44.4, accuracy: 12, timestamp: 1 };

test('لا موقع محفوظ: زر طلب الإذن بدل انتظار دائم', () => {
  assert.equal(initialLocationPhase(null), 'needs-permission');
  assert.equal(initialLocationPhase(coords), 'saved');
  assert.equal(LOCATION_REQUEST_LABEL, 'السماح بتحديد موقعي');
});

test('ضغط الزر يستدعي طلب الموقع فعلياً ثم يحفظ بعد الحصول على الإحداثيات', async () => {
  const events: string[] = [];
  const saved: NearbyCoords[] = [];

  const outcome = await runNearbyLocationRequest({
    request: async () => {
      events.push('request');
      return coords;
    },
    save: async (value) => {
      events.push('save');
      saved.push(value);
      return { error: null };
    },
  });

  assert.deepEqual(events, ['request', 'save']);
  assert.equal(outcome.status, 'located');
  if (outcome.status === 'located') assert.deepEqual(outcome.coords, coords);
  assert.deepEqual(saved, [coords]);
});

test('رفض الإذن: رسالة عربية والموقع غير محفوظ ولا يُستدعى الحفظ', async () => {
  let saveCalls = 0;
  const outcome = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('تم رفض إذن الوصول إلى الموقع.');
    },
    save: async () => {
      saveCalls += 1;
      return { error: null };
    },
  });

  assert.equal(outcome.status, 'denied');
  if (outcome.status !== 'located') assert.equal(outcome.message, LOCATION_DENIED_MESSAGE);
  assert.equal('coords' in outcome ? outcome.coords : null, null);
  assert.equal(saveCalls, 0);
});

test('تعذر GPS وانتهاء المهلة: رسالتان مختلفتان وقابلتان لإعادة المحاولة', async () => {
  const unavailable = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('الموقع غير متاح حالياً.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(unavailable.status, 'failed');
  if (unavailable.status !== 'located') assert.equal(unavailable.message, LOCATION_UNAVAILABLE_MESSAGE);

  const timeout = await runNearbyLocationRequest({
    request: async () => {
      throw new Error('انتهت مهلة تحديد الموقع.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(timeout.status, 'failed');
  if (timeout.status !== 'located') assert.equal(timeout.message, LOCATION_TIMEOUT_MESSAGE);
});

test('فشل الحفظ: لا يُعتبر الموقع محفوظاً ولا تُعاد إحداثيات', async () => {
  const outcome = await runNearbyLocationRequest({
    request: async () => coords,
    save: async () => ({ error: 'فشل حفظ الموقع.' }),
  });

  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'located') {
    assert.equal(outcome.message, LOCATION_SAVE_FAILED_MESSAGE);
    assert.equal(outcome.coords, null);
  }
});

test('استثناء الحفظ (شبكة): نفس فشل الحفظ، بلا اعتبار الموقع محدّداً', async () => {
  const outcome = await runNearbyLocationRequest({
    request: async () => coords,
    save: async () => {
      throw new Error('network');
    },
  });

  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'located') assert.equal(outcome.message, LOCATION_SAVE_FAILED_MESSAGE);
});

test('فشل فحص خدمة الموقع (استثناء) لا يُعتبر GPS مفعّلاً', async () => {
  let locationCalls = 0;
  let saveCalls = 0;
  const outcome = await runNearbyLocationRequest({
    ensureService: async () => {
      throw new Error('bridge check failed');
    },
    request: async () => {
      locationCalls += 1;
      return coords;
    },
    save: async () => {
      saveCalls += 1;
      return { error: null };
    },
  });
  assert.equal(outcome.status, 'service-disabled');
  assert.equal(locationCalls, 0);
  assert.equal(saveCalls, 0);
});

test('تصنيف رسالة الفشل بلا تفاصيل خادم', () => {
  assert.equal(locationErrorMessage(new Error('Permission denied')), LOCATION_DENIED_MESSAGE);
  assert.equal(locationErrorMessage(new Error('انتهت مهلة تحديد الموقع.')), LOCATION_TIMEOUT_MESSAGE);
  assert.equal(locationErrorMessage(new Error('الموقع غير متاح حالياً.')), LOCATION_UNAVAILABLE_MESSAGE);
  assert.equal(locationErrorMessage(new Error('boom')), LOCATION_GENERIC_MESSAGE);
  assert.equal(locationErrorMessage(null), LOCATION_GENERIC_MESSAGE);
});

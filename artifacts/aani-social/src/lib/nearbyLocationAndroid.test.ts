/**
 * جسر خدمة الموقع على Android — حالة الخدمة الفعلية قبل/بعد نافذة النظام.
 *
 * يثبت:
 *  1. GPS يعمل: لا نافذة ولا طلب تفعيل.
 *  2. GPS مطفأ والموافقة: يظهر الطلب ثم يُعاد الفحص؛ لا يُعتبر مفعلاً قبل تأكيد النظام.
 *  3. الرفض: يبقى مطفأً، بلا حلقة طلب تلقائية (نداء واحد للطلب).
 *  4. تعذر الطلب (استثناء): يُعاد الفحص أيضاً ولا يُدّعى التشغيل.
 *  5. الرفض يبقي enabled=false بلا استدعاء طلب الموقع/الحفظ.
 *  6. فشل الفحص الفعلي لا يُعتبر مفعّلاً ولا يتجاوز طلب التفعيل؛ وعدم توفر
 *     الجسر (ويب/iOS) يبقي المسار القديم enabled=true.
 *  7. فتح الشاشة: لا يُعتمد كاش/موقع قديم عند توقف الخدمة.
 *  8. دورة الموافقة الكاملة: ensureService يعيد true ثم request ثم save ثم located.
 *  9. فشل الحفظ لا يُعتبر الموقع محفوظاً حتى بعد تشغيل GPS.
 * 10. إذن التطبيق مرفوض مع GPS يعمل → denied برسالة الإذن.
 * 11. الواجهة لا تعيد طلب نافذة النظام من التحديث الدوري/Realtime.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ensureAndroidLocationService,
  createAndroidLocationServiceBridge,
} from './nearbyLocationAndroid';
import {
  LOCATION_DENIED_MESSAGE,
  LOCATION_SAVE_FAILED_MESSAGE,
  LOCATION_SERVICE_DISABLED_MESSAGE,
  resolveNearbyOpenPlan,
  runNearbyLocationRequest,
} from './nearbyLocationFlow';
import { phaseMessage } from './nearbyLocationPolicy';
import type { NearbyCoords, NearbyRegion } from './nearbyLocation';

const coords: NearbyCoords = { latitude: 33.3, longitude: 44.4, accuracy: 12, timestamp: 1 };

test('GPS يعمل والإذن ممنوح: المسار الطبيعي بلا نافذة نظام', async () => {
  const calls = { check: 0, request: 0 };
  const bridge = {
    checkLocationService: async () => {
      calls.check += 1;
      return { enabled: true };
    },
    requestLocationSettings: async () => {
      calls.request += 1;
      return { enabled: true };
    },
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: true, prompted: false });
  assert.equal(calls.check, 1);
  assert.equal(calls.request, 0);
});

test('GPS مطفأ والموافقة: نافذة النظام ثم إعادة فحص تؤكد التشغيل', async () => {
  const events: string[] = [];
  let enabled = false;
  const bridge = {
    checkLocationService: async () => {
      events.push('check');
      return { enabled };
    },
    requestLocationSettings: async () => {
      events.push('request');
      // المستخدم يوافق؛ النظام هو من يفعّل الخدمة.
      enabled = true;
      return { enabled: true };
    },
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: true, prompted: true });
  assert.deepEqual(events, ['check', 'request', 'check']);
});

test('GPS مطفأ والرفض: يبقى مطفأً ولا تكرار تلقائي للطلب', async () => {
  let requests = 0;
  const bridge = {
    checkLocationService: async () => ({ enabled: false }),
    requestLocationSettings: async () => {
      requests += 1;
      return { enabled: false };
    },
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: false, prompted: true });
  assert.equal(requests, 1);
});

test('نافذة النظام تدّعي enabled=true لكن إعادة الفحص تقول false: لا ندّعي التفعيل', async () => {
  let checks = 0;
  const bridge = {
    checkLocationService: async () => {
      checks += 1;
      return { enabled: false };
    },
    requestLocationSettings: async () => ({ enabled: true }),
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: false, prompted: true });
  assert.equal(checks, 2);
});

test('تعذر عرض نافذة النظام (استثناء): يبقى المسار آمناً ويُعاد الفحص', async () => {
  const bridge = {
    checkLocationService: async () => ({ enabled: false }),
    requestLocationSettings: async () => {
      throw new Error('SettingsClient unavailable');
    },
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: false, prompted: true });
});

test('فشل الفحص الفعلي لا يُعتبر مفعّلاً ولا يتجاوز طلب التفعيل', async () => {
  let checks = 0;
  let requests = 0;
  const bridge = {
    checkLocationService: async () => {
      checks += 1;
      throw new Error('LocationManager unavailable');
    },
    requestLocationSettings: async () => {
      requests += 1;
      return { enabled: true };
    },
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: false, prompted: true });
  assert.equal(requests, 1);
  assert.equal(checks, 2);
});

test('فشل الجسر في الفحص بعد الطلب: لا ندّعي أن GPS مفعّل', async () => {
  const bridge = {
    checkLocationService: async () => {
      throw new Error('bridge failure');
    },
    requestLocationSettings: async () => ({ enabled: false }),
  };
  const result = await ensureAndroidLocationService(bridge);
  assert.deepEqual(result, { enabled: false, prompted: true });
});

test('خارج Android (لا جسر): enabled=true بلا أي نداء', async () => {
  assert.equal(createAndroidLocationServiceBridge({ isAvailable: () => false }), null);
  // داخل Android لكن بلا الإضافة الأصلية (نسخة أقدم): لا جسر أيضاً.
  assert.equal(createAndroidLocationServiceBridge({
    isAvailable: () => true,
    isPluginAvailable: () => false,
  }), null);
  const result = await ensureAndroidLocationService(null);
  assert.deepEqual(result, { enabled: true, prompted: false });
});

test('فتح الشاشة وخدمة الموقع متوقفة: طلب التفعيل أولاً ولا يُعتمد موقع/كاش قديم', async () => {
  const events: string[] = [];
  const region: NearbyRegion = {
    governorate: { id: 'g1', nameAr: 'بغداد' },
    district: null,
    subDistrict: null,
  };
  const plan = await resolveNearbyOpenPlan({
    ensureService: async () => {
      events.push('ensure-service');
      return { enabled: false };
    },
    readCached: () => {
      events.push('read-cached');
      return region;
    },
    readSaved: async () => {
      events.push('read-saved');
      return region;
    },
  });
  assert.deepEqual(plan, { action: 'service-disabled' });
  assert.deepEqual(events, ['ensure-service']);
});

test('فتح الشاشة وخدمة الموقع مفعّلة: الكاش الحديث ثم المحفوظ ثم الطلب الفعلي', async () => {
  const cachedRegion: NearbyRegion = {
    governorate: { id: 'g1', nameAr: 'بغداد' },
    district: null,
    subDistrict: null,
  };
  const savedRegion: NearbyRegion = {
    governorate: { id: 'g2', nameAr: 'البصرة' },
    district: null,
    subDistrict: null,
  };

  const cachedPlan = await resolveNearbyOpenPlan({
    ensureService: async () => ({ enabled: true }),
    readCached: () => cachedRegion,
    readSaved: async () => savedRegion,
  });
  assert.deepEqual(cachedPlan, { action: 'cached', region: cachedRegion });

  const savedPlan = await resolveNearbyOpenPlan({
    ensureService: async () => ({ enabled: true }),
    readCached: () => null,
    readSaved: async () => savedRegion,
  });
  assert.deepEqual(savedPlan, { action: 'saved', region: savedRegion });

  const locatePlan = await resolveNearbyOpenPlan({
    ensureService: async () => ({ enabled: true }),
    readCached: () => null,
    readSaved: async () => null,
  });
  assert.deepEqual(locatePlan, { action: 'locate' });
});

test('رفض تشغيل GPS: حالة service-disabled ورسالتها، ولا طلب موقع ولا حفظ', async () => {
  let locationCalls = 0;
  let saveCalls = 0;
  const outcome = await runNearbyLocationRequest({
    ensureService: async () => ({ enabled: false }),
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
  if (outcome.status !== 'located') assert.equal(outcome.message, LOCATION_SERVICE_DISABLED_MESSAGE);
  assert.equal(locationCalls, 0);
  assert.equal(saveCalls, 0);
  assert.equal(phaseMessage('service-disabled', outcome.message), LOCATION_SERVICE_DISABLED_MESSAGE);
});

test('الموافقة على تشغيل GPS: فحص الخدمة ثم الموقع ثم الحفظ ثم located', async () => {
  const events: string[] = [];
  const outcome = await runNearbyLocationRequest({
    ensureService: async () => {
      events.push('ensure-service');
      return { enabled: true };
    },
    request: async () => {
      events.push('request-location');
      return coords;
    },
    save: async () => {
      events.push('save-location');
      return { error: null };
    },
  });
  assert.equal(outcome.status, 'located');
  assert.deepEqual(events, ['ensure-service', 'request-location', 'save-location']);
});

test('إذن التطبيق مرفوض وGPS يعمل: denied برسالة الإذن لا رسالة الخدمة', async () => {
  const outcome = await runNearbyLocationRequest({
    ensureService: async () => ({ enabled: true }),
    request: async () => {
      throw new Error('تم رفض إذن الوصول إلى الموقع.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(outcome.status, 'denied');
  if (outcome.status !== 'located') assert.equal(outcome.message, LOCATION_DENIED_MESSAGE);
  assert.notEqual(outcome.message, LOCATION_SERVICE_DISABLED_MESSAGE);
});

test('GPS يعمل لكن لا إحداثيات/مهلة: failed لا service-disabled', async () => {
  const outcome = await runNearbyLocationRequest({
    ensureService: async () => ({ enabled: true }),
    request: async () => {
      throw new Error('الموقع غير متاح حالياً.');
    },
    save: async () => ({ error: null }),
  });
  assert.equal(outcome.status, 'failed');
});

test('فشل الحفظ بعد تشغيل GPS: لا يُعتبر الموقع محفوظاً', async () => {
  const outcome = await runNearbyLocationRequest({
    ensureService: async () => ({ enabled: true }),
    request: async () => coords,
    save: async () => ({ error: 'فشل حفظ الموقع.' }),
  });
  assert.equal(outcome.status, 'failed');
  if (outcome.status !== 'located') assert.equal(outcome.message, LOCATION_SAVE_FAILED_MESSAGE);
});

test('التحديث الدوري وRealtime لا يستدعيان طلب تفعيل GPS', () => {
  const sheet = readFileSync(new URL('../components/NearbyUsersSheet.tsx', import.meta.url), 'utf8');
  // ensureService يُمرَّر في locate وresetLocation وفتح الشاشة (قرار الموقع الحالي).
  assert.equal(sheet.match(/ensureService:\s*ensureLocationService/g)?.length, 3);
  // فحص القائمة الدوري وهاندلر Realtime يستدعيان refresh فقط.
  const intervalBlock = sheet.slice(sheet.indexOf('const interval = window.setInterval'), sheet.indexOf('}, REFRESH_INTERVAL_MS);'));
  assert.match(intervalBlock, /void refresh\(\);/);
  assert.doesNotMatch(intervalBlock, /locate\(|ensureLocationService|requestCurrentLocation/);
  const realtimeHandlers = sheet.slice(sheet.indexOf(".on(\n          'postgres_changes'"), sheet.indexOf('.subscribe((status)'));
  assert.doesNotMatch(realtimeHandlers, /locate\(|ensureLocationService|requestCurrentLocation/);
  // رفض GPS لا يمسح المنطقة المختارة يدوياً: applyRegion يُستدعى بعد نجاح الحفظ فقط.
  const locateBlock = sheet.slice(sheet.indexOf('const locate = useCallback'), sheet.indexOf('// فتح الشاشة:'));
  assert.equal(locateBlock.indexOf('applyRegion(general)') > locateBlock.indexOf("if (outcome.status !== 'located')"), true);
});

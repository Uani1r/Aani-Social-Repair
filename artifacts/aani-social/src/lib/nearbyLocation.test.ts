import assert from 'node:assert/strict';
import test from 'node:test';

import {
  readCachedRegion,
  writeCachedRegion,
  regionDisplayName,
  type NearbyRegion,
  type CachedRegion,
} from './nearbyLocation';

// تخزين محلي وهمي (بيئة Node لا تحمل window.localStorage).
const store = new Map<string, string>();
const fakeLocalStorage = {
  getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
} as unknown as Storage;

Object.defineProperty(globalThis, 'localStorage', { value: fakeLocalStorage, writable: true });

const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const region: NearbyRegion = {
  governorate: { id: 'g1', nameAr: 'المثنى', latitude: 30.5, longitude: 45.5 },
  district: { id: 'd1', nameAr: 'الخضر', latitude: 30.3, longitude: 45.7 },
  subDistrict: { id: 's1', nameAr: 'الدراجي', latitude: 30.25, longitude: 45.65 },
};

test('regionDisplayName: يreturn deeper level', () => {
  assert.strictEqual(regionDisplayName(null), '');
  assert.strictEqual(regionDisplayName({ governorate: { id: 'g1', nameAr: 'المثنى' }, district: null, subDistrict: null }), 'المثنى');
  assert.strictEqual(regionDisplayName({ governorate: { id: 'g1', nameAr: 'المثنى' }, district: { id: 'd1', nameAr: 'الخضر' }, subDistrict: null }), 'الخضر');
  assert.strictEqual(regionDisplayName(region), 'الدراجي');
});

test('readCachedRegion/writeCachedRegion: دورة قراءة وكتابة', () => {
  store.clear();
  assert.strictEqual(readCachedRegion(userId), null);

  const cached: CachedRegion = { ...region, latitude: 30.25, longitude: 45.65, accuracy: 10, timestamp: 1234567890, capturedAt: '2027-01-01T00:00:00Z' };
  writeCachedRegion(userId, cached);

  const back = readCachedRegion(userId);
  assert.ok(back);
  assert.strictEqual(back?.governorate?.nameAr, 'المثنى');
  assert.strictEqual(back?.district?.nameAr, 'الخضر');
  assert.strictEqual(back?.subDistrict?.nameAr, 'الدراجي');
  assert.strictEqual(back?.latitude, 30.25);
  assert.strictEqual(back?.longitude, 45.65);
  assert.strictEqual(back?.accuracy, 10);

  // المسح
  writeCachedRegion(userId, null);
  assert.strictEqual(readCachedRegion(userId), null);
});

test('regionCacheKey: مفتاح فريد لكل مستخدم', () => {
  // regionCacheKey غير مصدّر؛ نتحقق عبر السلسلة المتوقعة
  const key = `aani_nearby_region_${userId}`;
  writeCachedRegion(userId, { ...region, latitude: 1, longitude: 2 });
  assert.ok(fakeLocalStorage.getItem(key));
});

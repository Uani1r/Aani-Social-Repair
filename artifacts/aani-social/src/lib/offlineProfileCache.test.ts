import assert from 'node:assert/strict';
import test from 'node:test';

import {
  OFFLINE_PROFILE_CACHE_MAX_AGE_MS,
  OFFLINE_PROFILE_CACHE_VERSION,
  clearOfflineProfileCache,
  offlineProfileCacheKey,
  readOfflineProfileCache,
  saveOfflineProfileCache,
} from './offlineProfileCache';
import { resolveAuthGate } from './authGate';
import { onboardingIsComplete, type OnboardingSnapshot } from './onboarding';
import type { Profile } from './types';

const USER_A = 'a0000000-0000-4000-8000-00000000000a';
const USER_B = 'a0000000-0000-4000-8000-00000000000b';
const NOW = Date.parse('2026-12-25T12:00:00.000Z');

const completeOnboarding: OnboardingSnapshot = {
  supported: true,
  state: {
    onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
    termsAcceptedAt: '2026-01-01T00:00:00.000Z',
    termsVersion: 'aani-terms-2026-11',
    username: 'account_a',
  },
};

const incompleteOnboarding: OnboardingSnapshot = {
  supported: true,
  state: {
    onboardingCompletedAt: null,
    termsAcceptedAt: null,
    termsVersion: null,
    username: null,
  },
};

const fullProfile = {
  id: USER_A,
  username: 'account_a',
  full_name: 'Account A',
  display_name: 'Account A',
  avatar_url: null,
  bio: 'نبذة',
  is_verified: true,
  is_deactivated: false,
  cover_url: 'https://example.test/cover.jpg',
  city: 'بغداد',
  location: 'العراق',
  birth_date: '1990-01-01',
  job: 'مهندس',
  notification_settings: { messages: true, followers: true, interactions: true, stories: true },
  appearance_preference: 'dark',
  language_preference: 'ar',
  font_preference: 'cairo',
  fcm_token: 'secret-token',
  is_private: true,
  is_nearby_visible: true,
} as unknown as Profile;

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

test('يحفظ نسخة محلية للحساب نفسه فقط ويستعيدها بعد إعادة التشغيل', () => {
  const storage = memoryStorage();
  const saved = saveOfflineProfileCache({
    userId: USER_A,
    profile: fullProfile,
    onboarding: completeOnboarding,
    now: NOW,
    storage,
  });
  assert.equal(saved, true);
  assert.ok(storage.data.has(offlineProfileCacheKey(USER_A)));

  const restored = readOfflineProfileCache(USER_A, { now: NOW + 60_000, storage });
  assert.ok(restored);
  assert.equal(restored!.profile.id, USER_A);
  assert.equal(restored!.profile.full_name, 'Account A');
  assert.equal(onboardingIsComplete(restored!.onboarding), true);
  assert.equal(restored!.onboarding.state?.onboardingCompletedAt, '2026-01-01T00:00:00.000Z');
});

test('كل حساب له مفتاح منفصل ولا تُستخدم نسخة حساب لحساب آخر', () => {
  const storage = memoryStorage();
  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage });
  assert.equal(readOfflineProfileCache(USER_B, { now: NOW, storage }), null);

  // نسخة منسوخة لحساب آخر تحت مفتاح B تُرفض لأن profile.id لا يطابق B.
  const raw = storage.data.get(offlineProfileCacheKey(USER_A))!;
  const envelope = JSON.parse(raw) as Record<string, unknown>;
  storage.setItem(offlineProfileCacheKey(USER_B), JSON.stringify({ ...envelope, userId: USER_B }));
  assert.equal(readOfflineProfileCache(USER_B, { now: NOW, storage }), null);

  // ولا تكتب دالة الحفظ ملفاً لحساب مختلف عن هوية الملف.
  const other = saveOfflineProfileCache({
    userId: USER_B,
    profile: fullProfile,
    onboarding: completeOnboarding,
    now: NOW,
    storage,
  });
  assert.equal(other, false);
});

test('إصدار التخزين مطلوب وتُرفض النسخة القديمة', () => {
  const storage = memoryStorage();
  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage });
  const raw = storage.data.get(offlineProfileCacheKey(USER_A))!;
  const envelope = JSON.parse(raw) as Record<string, unknown>;
  assert.equal(envelope.version, OFFLINE_PROFILE_CACHE_VERSION);
  storage.setItem(offlineProfileCacheKey(USER_A), JSON.stringify({ ...envelope, version: 99 }));
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW, storage }), null);
});

test('الصلاحية القصوى 7 أيام وتُرفض النسخة المنتهية أو ذات التاريخ المستقبلي البعيد', () => {
  const storage = memoryStorage();
  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage });
  assert.ok(readOfflineProfileCache(USER_A, { now: NOW + OFFLINE_PROFILE_CACHE_MAX_AGE_MS - 1, storage }));
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW + OFFLINE_PROFILE_CACHE_MAX_AGE_MS + 1, storage }), null);

  const raw = storage.data.get(offlineProfileCacheKey(USER_A))!;
  const envelope = JSON.parse(raw) as Record<string, unknown>;
  storage.setItem(offlineProfileCacheKey(USER_A), JSON.stringify({
    ...envelope,
    savedAt: new Date(NOW + 10 * 60 * 1000).toISOString(),
  }));
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW, storage }), null);
});

test('البيانات التالفة أو الحقول الخاطئة تُعامل كعدم وجود نسخة بلا رمي', () => {
  const storage = memoryStorage();
  storage.setItem(offlineProfileCacheKey(USER_A), '{not-json');
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW, storage }), null);

  storage.setItem(offlineProfileCacheKey(USER_A), JSON.stringify({ version: 1, userId: USER_A, savedAt: 'bad', profile: fullProfile, onboarding: { supported: true, completed: true, completedAt: '2026-01-01T00:00:00.000Z' } }));
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW, storage }), null);

  storage.setItem(offlineProfileCacheKey(USER_A), JSON.stringify({
    version: 1,
    userId: USER_A,
    savedAt: new Date(NOW).toISOString(),
    profile: { ...fullProfile, full_name: '' },
    onboarding: { supported: true, completed: true, completedAt: '2026-01-01T00:00:00.000Z' },
  }));
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW, storage }), null);
});

test('تعذر التخزين المحلي لا يُسقط التطبيق', () => {
  const throwing = {
    getItem: () => { throw new Error('storage denied'); },
    setItem: () => { throw new Error('quota'); },
    removeItem: () => { throw new Error('denied'); },
  };
  assert.equal(saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage: throwing }), false);
  assert.equal(readOfflineProfileCache(USER_A, { now: NOW, storage: throwing }), null);
  assert.doesNotThrow(() => clearOfflineProfileCache(USER_A, { storage: throwing }));
});

test('لا تُخزَّن الحقول الحساسة ولا رموز الجلسة ولا شارة التوثيق ولا حالة التعطيل', () => {
  const storage = memoryStorage();
  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage });
  const raw = storage.data.get(offlineProfileCacheKey(USER_A))!;
  const parsed = JSON.parse(raw) as Record<string, any>;
  assert.deepEqual(Object.keys(parsed.profile).sort(), ['avatar_url', 'bio', 'display_name', 'full_name', 'id', 'username']);
  for (const forbidden of [
    'is_verified', 'is_deactivated', 'cover_url', 'city', 'location', 'birth_date', 'job',
    'notification_settings', 'appearance_preference', 'language_preference', 'font_preference',
    'fcm_token', 'is_private', 'is_nearby_visible', 'suspension', 'suspended', 'role', 'permissions',
    'wallet', 'access_token', 'refresh_token', 'password', 'mfa',
  ]) {
    assert.equal(raw.includes(`"${forbidden}"`), false, `الحقل غير مخزَّن: ${forbidden}`);
  }
  const restored = readOfflineProfileCache(USER_A, { now: NOW, storage })!;
  assert.equal('is_verified' in restored.profile, false, 'لا شارة توثيق من النسخة المحلية');
});

test('حالة إكمال التسجيل المحفوظة تفرّق بين المكتمل وغير المكتمل ولا تمنح اكتمالاً بلا دليل', () => {
  const storage = memoryStorage();
  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage });
  assert.equal(onboardingIsComplete(readOfflineProfileCache(USER_A, { now: NOW, storage })!.onboarding), true);

  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: incompleteOnboarding, now: NOW, storage });
  const incomplete = readOfflineProfileCache(USER_A, { now: NOW, storage })!;
  assert.equal(incomplete.onboarding.supported, true);
  assert.equal(onboardingIsComplete(incomplete.onboarding), false);
  assert.equal(incomplete.onboarding.state, null);

  // لقطة غير مدعومة (ترحيل غير مطبق) تبقى مكتملة كما في منطق onboarding.
  saveOfflineProfileCache({
    userId: USER_A,
    profile: fullProfile,
    onboarding: { supported: false, state: null },
    now: NOW,
    storage,
  });
  assert.equal(onboardingIsComplete(readOfflineProfileCache(USER_A, { now: NOW, storage })!.onboarding), true);
});

test('النسخة المحلية لا تتجاوز بوابة إكمال التسجيل ولا تمنح الصلاحية الأمنية', () => {
  const storage = memoryStorage();
  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: incompleteOnboarding, now: NOW, storage });
  const incomplete = readOfflineProfileCache(USER_A, { now: NOW, storage })!;
  assert.equal(
    resolveAuthGate({
      authLoading: false,
      authResolved: true,
      hasUser: true,
      profileState: 'ready',
      onboardingComplete: onboardingIsComplete(incomplete.onboarding),
    }),
    'onboarding',
    'حساب غير مكتمل لا يدخل التطبيق الكامل',
  );

  saveOfflineProfileCache({ userId: USER_A, profile: fullProfile, onboarding: completeOnboarding, now: NOW, storage });
  const complete = readOfflineProfileCache(USER_A, { now: NOW, storage })!;
  assert.equal(
    resolveAuthGate({
      authLoading: false,
      authResolved: true,
      hasUser: true,
      profileState: 'ready',
      onboardingComplete: onboardingIsComplete(complete.onboarding),
    }),
    'app',
  );
  // حتى مع ملف مكتمل: لا توجد حقول صلاحيات/كتابة/MFA في النسخة المحلية.
  assert.equal('is_verified' in complete.profile, false);
  assert.equal('role' in complete.profile, false);
  assert.equal('permissions' in complete.profile, false);
});

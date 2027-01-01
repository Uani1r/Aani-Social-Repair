import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearPublicProfileCache,
  PUBLIC_PROFILE_CACHE_FRESH_TTL_MS,
  PUBLIC_PROFILE_CACHE_MAX_ENTRIES,
  PUBLIC_PROFILE_CACHE_STALE_TTL_MS,
  readPublicProfileCache,
  writePublicProfileCache,
  invalidatePublicProfileCache,
  invalidatePublicProfileCacheForProfile,
  type PublicProfileCacheInput,
} from './publicProfileCache';
function makeProfile(
  id: string,
  extra: Record<string, unknown> = {},
): PublicProfileCacheInput {
  return {
    id,
    username: `user_${id}`,
    full_name: `User ${id}`,
    avatar_url: null,
    bio: '',
    ...extra,
  } as PublicProfileCacheInput;
}
test('returns Fresh before the fresh TTL boundary', () => {
  clearPublicProfileCache();
  const now = 1_000_000;
  const profile = makeProfile('profile-1');
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-1', profile, now),
    true,
  );
  const result = readPublicProfileCache(
    'viewer-1',
    'profile-1',
    now + PUBLIC_PROFILE_CACHE_FRESH_TTL_MS - 1,
  );
  assert.equal(result?.status, 'Fresh');
  assert.equal(result?.profile?.id, 'profile-1');
});
test('returns Stale at and after the fresh TTL boundary while still inside stale TTL', () => {
  clearPublicProfileCache();
  const now = 2_000_000;
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-1',
      makeProfile('profile-1'),
      now,
    ),
    true,
  );
  const atFreshBoundary = readPublicProfileCache(
    'viewer-1',
    'profile-1',
    now + PUBLIC_PROFILE_CACHE_FRESH_TTL_MS,
  );
  assert.equal(atFreshBoundary?.status, 'Stale');
  assert.equal(atFreshBoundary?.profile?.id, 'profile-1');
  const beforeStaleBoundary = readPublicProfileCache(
    'viewer-1',
    'profile-1',
    now + PUBLIC_PROFILE_CACHE_STALE_TTL_MS - 1,
  );
  assert.equal(beforeStaleBoundary?.status, 'Stale');
  assert.equal(beforeStaleBoundary?.profile?.id, 'profile-1');
});
test('returns Expired and removes the entry at the exact stale TTL boundary (>=)', () => {
  clearPublicProfileCache();
  const now = 3_000_000;
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-1',
      makeProfile('profile-1'),
      now,
    ),
    true,
  );
  const result = readPublicProfileCache(
    'viewer-1',
    'profile-1',
    now + PUBLIC_PROFILE_CACHE_STALE_TTL_MS,
  );
  assert.equal(result?.status, 'Expired');
  assert.equal(result?.profile, null);
  assert.equal(result?.cachedAt, now);
  // يجب أن تكون النسخة حُذفت فعلياً، لا أن تبقى قابلة للقراءة.
  assert.equal(
    readPublicProfileCache(
      'viewer-1',
      'profile-1',
      now + PUBLIC_PROFILE_CACHE_STALE_TTL_MS,
    ),
    null,
  );
});
test('returns Expired after the stale TTL boundary', () => {
  clearPublicProfileCache();
  const now = 4_000_000;
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-1',
      makeProfile('profile-1'),
      now,
    ),
    true,
  );
  const result = readPublicProfileCache(
    'viewer-1',
    'profile-1',
    now + PUBLIC_PROFILE_CACHE_STALE_TTL_MS + 1,
  );
  assert.equal(result?.status, 'Expired');
  assert.equal(result?.profile, null);
});
test('isolates cached profiles between different viewers', () => {
  clearPublicProfileCache();
  const now = 5_000_000;
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-1',
      makeProfile('profile-1', { full_name: 'Visible to viewer 1' }),
      now,
    ),
    true,
  );
  assert.equal(
    writePublicProfileCache(
      'viewer-2',
      'profile-1',
      makeProfile('profile-1', { full_name: 'Visible to viewer 2' }),
      now,
    ),
    true,
  );
  const viewer1 = readPublicProfileCache('viewer-1', 'profile-1', now);
  const viewer2 = readPublicProfileCache('viewer-2', 'profile-1', now);
  assert.equal(viewer1?.profile?.full_name, 'Visible to viewer 1');
  assert.equal(viewer2?.profile?.full_name, 'Visible to viewer 2');
  assert.equal(
    readPublicProfileCache('viewer-3', 'profile-1', now),
    null,
  );
});
test('rejects verified, private, security, and conditional personal fields', () => {
  clearPublicProfileCache();
  const now = 6_000_000;
  const profile = makeProfile('profile-1', {
    is_verified: true,
    city: 'Private city',
    location: 'Private location',
    birth_date: '1990-01-01',
    job: 'Private job',
    website: 'https://private.example',
    phone_number: '123456789',
    founder_number: 123,
    notification_settings: {
      messages: true,
      followers: true,
      interactions: true,
      stories: true,
    },
    appearance_preference: 'dark',
    language_preference: 'en',
    hd_uploads: true,
    data_saver: true,
    font_preference: 'cairo',
    fcm_token: 'private-token',
    is_deactivated: true,
    is_nearby_visible: true,
    // حقول السماح/الإظهار لا تعني تخزين البيانات الشخصية نفسها.
    show_city: true,
    show_job: false,
    show_birth_date: true,
    show_phone: false,
    show_website: true,
    show_founder_number: false,
    // قيمة غير scalar لحقل مسموح: يجب تجاهلها.
    cover_position_x: { unexpected: true },
  });
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-1', profile, now),
    true,
  );
  const result = readPublicProfileCache('viewer-1', 'profile-1', now);
  assert.equal(result?.status, 'Fresh');
  assert.ok(result?.profile);
  const cached = result.profile as unknown as Record<string, unknown>;
  const forbiddenFields = [
    'is_verified',
    'city',
    'location',
    'birth_date',
    'job',
    'website',
    'phone_number',
    'founder_number',
    'notification_settings',
    'appearance_preference',
    'language_preference',
    'hd_uploads',
    'data_saver',
    'font_preference',
    'fcm_token',
    'is_deactivated',
    'is_nearby_visible',
  ];
  for (const field of forbiddenFields) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(cached, field),
      false,
      `Forbidden field must not be cached: ${field}`,
    );
  }
  // يجب الاحتفاظ بعلامات التحكم المسموح بها فقط.
  assert.equal(cached.show_city, true);
  assert.equal(cached.show_job, false);
  assert.equal(cached.show_birth_date, true);
  assert.equal(cached.show_phone, false);
  assert.equal(cached.show_website, true);
  assert.equal(cached.show_founder_number, false);
  // لا تقبل قيمة object في حقل يفترض أن يكون scalar.
  assert.equal(
    Object.prototype.hasOwnProperty.call(cached, 'cover_position_x'),
    false,
  );
});
test('enforces the 200-entry limit and evicts the least recently used entry', () => {
  clearPublicProfileCache();
  const now = 7_000_000;
  assert.equal(PUBLIC_PROFILE_CACHE_MAX_ENTRIES, 200);
  for (let index = 0; index < PUBLIC_PROFILE_CACHE_MAX_ENTRIES; index += 1) {
    const id = `profile-${index}`;
    assert.equal(
      writePublicProfileCache(
        'viewer-1',
        id,
        makeProfile(id),
        now,
      ),
      true,
    );
  }
  // اجعل أقدم عنصر مستخدماً مؤخراً حتى لا يُحذف.
  assert.equal(
    readPublicProfileCache('viewer-1', 'profile-0', now)?.status,
    'Fresh',
  );
  // إضافة العنصر رقم 201 يجب أن تحذف أقدم عنصر غير مستخدم مؤخراً.
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-200',
      makeProfile('profile-200'),
      now,
    ),
    true,
  );
  assert.equal(
    readPublicProfileCache('viewer-1', 'profile-0', now)?.status,
    'Fresh',
  );
  assert.equal(
    readPublicProfileCache('viewer-1', 'profile-1', now),
    null,
  );
  assert.equal(
    readPublicProfileCache('viewer-1', 'profile-200', now)?.status,
    'Fresh',
  );
});
test('does not expose the stored cache object through input or read results', () => {
  clearPublicProfileCache();
  const now = 8_000_000;
  const input = makeProfile('profile-1', {
    full_name: 'Original name',
    bio: 'Original bio',
  });
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-1', input, now),
    true,
  );
  // تعديل كائن الإدخال بعد الكتابة يجب ألا يغير النسخة المخزنة.
  input.full_name = 'Mutated input name';
  input.bio = 'Mutated input bio';
  const firstRead = readPublicProfileCache('viewer-1', 'profile-1', now);
  assert.equal(firstRead?.profile?.full_name, 'Original name');
  assert.equal(firstRead?.profile?.bio, 'Original bio');
  assert.ok(firstRead?.profile);
  // تعديل نسخة القراءة يجب ألا يغير النسخة الداخلية.
  (firstRead.profile as { full_name?: string }).full_name = 'Mutated read name';
  (firstRead.profile as { bio?: string }).bio = 'Mutated read bio';
  const secondRead = readPublicProfileCache('viewer-1', 'profile-1', now);
  assert.equal(secondRead?.profile?.full_name, 'Original name');
  assert.equal(secondRead?.profile?.bio, 'Original bio');
});
test('rejects mismatched profile identity and does not create a cache entry', () => {
  clearPublicProfileCache();
  const now = 9_000_000;
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'expected-profile',
      makeProfile('different-profile'),
      now,
    ),
    false,
  );
  assert.equal(
    readPublicProfileCache('viewer-1', 'expected-profile', now),
    null,
  );
});
test('invalidates only the requested viewer/profile cache entry', () => {
  clearPublicProfileCache();
  const now = 10_000_000;
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-1', makeProfile('profile-1'), now),
    true,
  );
  assert.equal(
    writePublicProfileCache('viewer-2', 'profile-1', makeProfile('profile-1'), now),
    true,
  );
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-2', makeProfile('profile-2'), now),
    true,
  );

  const beforeViewer1Profile1 = readPublicProfileCache('viewer-1', 'profile-1', now);
  const beforeViewer2Profile1 = readPublicProfileCache('viewer-2', 'profile-1', now);
  const beforeViewer1Profile2 = readPublicProfileCache('viewer-1', 'profile-2', now);
  assert.equal(beforeViewer1Profile1?.status, 'Fresh');
  assert.equal(beforeViewer2Profile1?.status, 'Fresh');
  assert.equal(beforeViewer1Profile2?.status, 'Fresh');

  invalidatePublicProfileCache('viewer-1', 'profile-1');

  const afterViewer1Profile1 = readPublicProfileCache('viewer-1', 'profile-1', now);
  const afterViewer2Profile1 = readPublicProfileCache('viewer-2', 'profile-1', now);
  const afterViewer1Profile2 = readPublicProfileCache('viewer-1', 'profile-2', now);

  assert.equal(afterViewer1Profile1?.status, 'Stale');
  assert.equal(afterViewer1Profile1?.profile?.id, 'profile-1');
  assert.equal(afterViewer1Profile1?.cachedAt, now);
  assert.equal(afterViewer2Profile1?.status, 'Fresh');
  assert.equal(afterViewer1Profile2?.status, 'Fresh');
});

test('invalidates a profile across all viewers without affecting other profiles', () => {
  clearPublicProfileCache();
  const now = 11_000_000;
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-1', makeProfile('profile-1'), now),
    true,
  );
  assert.equal(
    writePublicProfileCache('viewer-2', 'profile-1', makeProfile('profile-1'), now),
    true,
  );
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-2', makeProfile('profile-2'), now),
    true,
  );

  const beforeViewer1Profile1 = readPublicProfileCache('viewer-1', 'profile-1', now);
  const beforeViewer2Profile1 = readPublicProfileCache('viewer-2', 'profile-1', now);
  const beforeViewer1Profile2 = readPublicProfileCache('viewer-1', 'profile-2', now);
  assert.equal(beforeViewer1Profile1?.status, 'Fresh');
  assert.equal(beforeViewer2Profile1?.status, 'Fresh');
  assert.equal(beforeViewer1Profile2?.status, 'Fresh');

  invalidatePublicProfileCacheForProfile('profile-1');

  const afterViewer1Profile1 = readPublicProfileCache('viewer-1', 'profile-1', now);
  const afterViewer2Profile1 = readPublicProfileCache('viewer-2', 'profile-1', now);
  const afterViewer1Profile2 = readPublicProfileCache('viewer-1', 'profile-2', now);

  assert.equal(afterViewer1Profile1?.status, 'Stale');
  assert.equal(afterViewer1Profile1?.profile?.id, 'profile-1');
  assert.equal(afterViewer1Profile1?.cachedAt, now);
  assert.equal(afterViewer2Profile1?.status, 'Stale');
  assert.equal(afterViewer2Profile1?.profile?.id, 'profile-1');
  assert.equal(afterViewer2Profile1?.cachedAt, now);
  assert.equal(afterViewer1Profile2?.status, 'Fresh');
  assert.equal(afterViewer1Profile2?.profile?.id, 'profile-2');
});

test('a new write restores Fresh status after invalidation', () => {
  clearPublicProfileCache();
  const now1 = 12_000_000;
  const now2 = 12_000_001;
  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-1',
      makeProfile('profile-1'),
      now1,
    ),
    true,
  );

  invalidatePublicProfileCache('viewer-1', 'profile-1');

  const staleResult = readPublicProfileCache('viewer-1', 'profile-1', now1);
  assert.equal(staleResult?.status, 'Stale');

  assert.equal(
    writePublicProfileCache(
      'viewer-1',
      'profile-1',
      makeProfile('profile-1', { full_name: 'Updated profile name' }),
      now2,
    ),
    true,
  );

  const freshResult = readPublicProfileCache('viewer-1', 'profile-1', now2);
  assert.equal(freshResult?.status, 'Fresh');
  assert.equal(freshResult?.profile?.full_name, 'Updated profile name');
  assert.equal(freshResult?.profile?.id, 'profile-1');
  assert.equal(freshResult?.cachedAt, now2);
});

test('invalidation ignores blank viewer and profile identifiers', () => {
  clearPublicProfileCache();
  const now = 13_000_000;
  assert.equal(
    writePublicProfileCache('viewer-1', 'profile-1', makeProfile('profile-1'), now),
    true,
  );

  invalidatePublicProfileCache('', 'profile-1');
  invalidatePublicProfileCache('   ', 'profile-1');
  invalidatePublicProfileCache('viewer-1', '');
  invalidatePublicProfileCache('viewer-1', '   ');
  invalidatePublicProfileCacheForProfile('');
  invalidatePublicProfileCacheForProfile('   ');

  const result = readPublicProfileCache('viewer-1', 'profile-1', now);
  assert.equal(result?.status, 'Fresh');
  assert.equal(result?.profile?.id, 'profile-1');
});

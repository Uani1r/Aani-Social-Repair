import assert from 'node:assert/strict';
import test from 'node:test';

import type { Profile } from '../lib/types';
import { resolveReposterProfile } from './usePosts';

const TARGET_USER_ID = 'target-user';
const EXISTING_PROFILE: Profile = {
  id: TARGET_USER_ID,
  username: 'existing',
  full_name: 'Existing User',
  display_name: null,
  avatar_url: 'https://example.test/existing.jpg',
  bio: 'existing bio',
  is_verified: true,
};

const FETCHED_PROFILE_ROW = {
  id: TARGET_USER_ID,
  username: 'fetched',
  full_name: 'Fetched User',
  display_name: 'Fetched',
  avatar_url: 'https://example.test/fetched.jpg',
  gender: 'female',
  is_verified: false,
};

test('uses the profile already present in profMap without fetching', async () => {
  const profMap = new Map<string, Profile>([[TARGET_USER_ID, EXISTING_PROFILE]]);
  let fetchCount = 0;

  const result = await resolveReposterProfile(TARGET_USER_ID, profMap, async () => {
    fetchCount += 1;
    return { data: null };
  });

  assert.equal(fetchCount, 0, 'no fallback fetch when profMap already has the target');
  assert.equal(result.username, 'existing');
  assert.equal(result.avatar_url, 'https://example.test/existing.jpg');
});

test('fetches exactly once when the target is absent from profMap', async () => {
  const profMap = new Map<string, Profile>();
  let fetchCount = 0;

  const result = await resolveReposterProfile(TARGET_USER_ID, profMap, async () => {
    fetchCount += 1;
    return { data: FETCHED_PROFILE_ROW };
  });

  assert.equal(fetchCount, 1, 'exactly one fallback fetch when the target is missing');
  assert.equal(result.id, TARGET_USER_ID);
  assert.equal(result.username, 'fetched');
  assert.equal(result.full_name, 'Fetched User');
  assert.equal(result.avatar_url, 'https://example.test/fetched.jpg');
});

test('uses fallbackProfile when fallback fetch fails or returns invalid data', async () => {
  const profMap = new Map<string, Profile>();

  let fetchCount = 0;
  const failed = await resolveReposterProfile(TARGET_USER_ID, profMap, async () => {
    fetchCount += 1;
    return { data: null, error: { message: 'network error' } };
  });
  assert.equal(fetchCount, 1);
  assert.equal(failed.id, TARGET_USER_ID);
  assert.equal(failed.full_name, 'مستخدم');
  assert.equal(failed.username, '');

  fetchCount = 0;
  const invalid = await resolveReposterProfile(TARGET_USER_ID, profMap, async () => {
    fetchCount += 1;
    return { data: { username: 'no id' } };
  });
  assert.equal(fetchCount, 1);
  assert.equal(invalid.id, TARGET_USER_ID);
  assert.equal(invalid.full_name, 'مستخدم');

  fetchCount = 0;
  const thrown = await resolveReposterProfile(TARGET_USER_ID, profMap, async () => {
    fetchCount += 1;
    throw new Error('boom');
  });
  assert.equal(fetchCount, 1);
  assert.equal(thrown.id, TARGET_USER_ID);
  assert.equal(thrown.full_name, 'مستخدم');
});

test('reposter profile data stays correct in both cached and fetched cases', async () => {
  const cachedMap = new Map<string, Profile>([[TARGET_USER_ID, EXISTING_PROFILE]]);
  const cached = await resolveReposterProfile(TARGET_USER_ID, cachedMap, async () => {
    throw new Error('must not be called');
  });
  assert.equal(cached.username, 'existing');

  const fetched = await resolveReposterProfile(TARGET_USER_ID, new Map(), async () => ({
    data: FETCHED_PROFILE_ROW,
  }));
  assert.equal(fetched.username, 'fetched');
});

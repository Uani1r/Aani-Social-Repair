import assert from 'node:assert/strict';
import test from 'node:test';

import { isPureProfileTextPost } from './usePosts';

/**
 * فلترة تبويب «المنشورات الكتابية»: منشور نصي خالص لصاحب الملف فقط،
 * بلا أي وسائط أو صوت وبلا إعادة نشر. البيانات الأصلية لا تتغير.
 */

const OWNER = 'a0000000-0000-4000-8000-00000000000a';

function basePost(overrides: Record<string, unknown> = {}) {
  return {
    type: 'text' as const,
    user_id: OWNER,
    media_url: null,
    media_urls: null,
    media_asset_id: null,
    audio_url: null,
    sound_id: null,
    reposter_id: null,
    ...overrides,
  };
}

test('يقبل المنشور النصي الخالص لصاحب الملف', () => {
  assert.equal(isPureProfileTextPost(basePost(), OWNER), true);
});

test('يستبعد الصور والفيديو والوسائط المتعددة', () => {
  assert.equal(isPureProfileTextPost(basePost({ type: 'photo' }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ type: 'reel' }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ media_url: 'https://x/1.jpg' }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ media_urls: ['https://x/1.jpg'] }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ media_urls: [null, 'https://x/1.jpg'] }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ media_asset_id: 'asset-1' }), OWNER), false);
});

test('يستبعد الصوت المستقل وأي منشور بإعادة نشر', () => {
  assert.equal(isPureProfileTextPost(basePost({ audio_url: 'https://x/1.mp3' }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ sound_id: 'sound-1' }), OWNER), false);
  assert.equal(isPureProfileTextPost(basePost({ reposter_id: 'other-user' }), OWNER), false);
});

test('يستبعد منشورات حساب آخر ولا يتأثر بغياب الحقول الاختيارية', () => {
  assert.equal(isPureProfileTextPost(basePost({ user_id: 'other-user' }), OWNER), false);
  const minimal = {
    type: 'text' as const,
    user_id: OWNER,
    media_url: null,
    media_urls: null,
    media_asset_id: null,
  };
  assert.equal(isPureProfileTextPost(minimal, OWNER), true);
});

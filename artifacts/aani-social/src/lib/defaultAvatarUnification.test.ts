import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string) => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

const DEFAULT_AVATAR = read('components/DefaultAvatar.tsx');
const PROFILE_AVATAR = read('components/ProfileAvatar.tsx');
const PROFILE_PAGE = read('pages/ProfilePage.tsx');
const FOLLOW_REQUESTS = read('components/FollowRequestsSection.tsx');

test('DefaultAvatar: SVG موحد مع viewBox وأبعاد 100×100', () => {
  assert.equal(DEFAULT_AVATAR.includes('viewBox="0 0 100 100"'), true);
  assert.equal(DEFAULT_AVATAR.includes('preserveAspectRatio="xMidYMid meet"'), true);
});

test('DefaultAvatar: useId لمعرفات clipPath الفريدة (da-outer/head/torso)', () => {
  assert.equal(DEFAULT_AVATAR.includes("useId()"), true);
  assert.equal(DEFAULT_AVATAR.includes('da-outer-clip'), true);
  assert.equal(DEFAULT_AVATAR.includes('da-head-clip'), true);
  assert.equal(DEFAULT_AVATAR.includes('da-torso-clip'), true);
});

test('ProfileAvatar: يعرض الصورة الحقيقية ويعود للـSVG عند غياب/فشل', () => {
  assert.equal(PROFILE_AVATAR.includes('SignedImage'), true);
  assert.equal(PROFILE_AVATAR.includes('DefaultAvatar'), true);
  assert.equal(PROFILE_AVATAR.includes("if (!url || failed)"), true);
  assert.equal(PROFILE_AVATAR.includes('onFinalError'), true);
  assert.equal(PROFILE_AVATAR.includes('onUnavailable'), true);
  assert.equal(PROFILE_AVATAR.includes('setFailed(false)'), true);
});

test('ProfilePage: رأس الملف يستخدم DefaultAvatar عند عدم وجود صورة', () => {
  assert.equal(PROFILE_PAGE.includes('resolvedAvatarPreview && !avatarFailed ?'), true);
  assert.equal(PROFILE_PAGE.includes('<DefaultAvatar className="h-full w-full" />'), true);
  assert.equal(PROFILE_PAGE.includes('forgetMediaFailure(avatarPreview)'), true);
  assert.equal(PROFILE_PAGE.includes('if (avatarRetryCount === 0)'), true);
  assert.equal(PROFILE_PAGE.includes('setAvatarFailed(true)'), true);
});

test('FollowRequestsSection: ProfileAvatar مع أبعاد 56×56 وبديل عند الفشل', () => {
  assert.equal(FOLLOW_REQUESTS.includes('ProfileAvatar'), true);
  assert.equal(FOLLOW_REQUESTS.includes('h-14 w-14'), true);
  assert.equal(FOLLOW_REQUESTS.includes('overflow-hidden rounded-full'), true);
});

test('الصور الحقيقية تبقى دون تغيير (Avatar يستخدم img مع src)', () => {
  const AVATAR = read('components/Avatar.tsx');
  assert.equal(AVATAR.includes('<img'), true);
  assert.equal(AVATAR.includes('src={avatarUrl}'), true);
  assert.equal(AVATAR.includes('onError'), true);
});

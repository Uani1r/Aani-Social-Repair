import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import DefaultAvatar from '../components/DefaultAvatar';
import ProfileAvatar from '../components/ProfileAvatar';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string) => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

const DEFAULT_AVATAR_SRC = read('components/DefaultAvatar.tsx');
const PROFILE_AVATAR_SRC = read('components/ProfileAvatar.tsx');
const PROFILE_PAGE = read('pages/ProfilePage.tsx');
const FOLLOW_REQUESTS = read('components/FollowRequestsSection.tsx');

test('DefaultAvatar: SVG موحد مع viewBox وأبعاد 100×100', () => {
  assert.equal(DEFAULT_AVATAR_SRC.includes('viewBox="0 0 100 100"'), true);
  assert.equal(DEFAULT_AVATAR_SRC.includes('preserveAspectRatio="xMidYMid meet"'), true);
});

test('DefaultAvatar: useId لمعرفات clipPath الفريدة (da-outer/head/torso)', () => {
  assert.equal(DEFAULT_AVATAR_SRC.includes("useId()"), true);
  assert.equal(DEFAULT_AVATAR_SRC.includes('da-outer-clip'), true);
  assert.equal(DEFAULT_AVATAR_SRC.includes('da-head-clip'), true);
  assert.equal(DEFAULT_AVATAR_SRC.includes('da-torso-clip'), true);
});

test('10 نسخ من DefaultAvatar: جميع مراجع url(#...) تشير إلى معرفات موجودة وفريدة', () => {
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(
    createElement(
      'div',
      null,
      ...Array.from({ length: 10 }, () => createElement(DefaultAvatar, { className: 'h-8 w-8' })),
    ),
  );
  const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g), match => match[1]);
  assert.equal(ids.length, 30);
  assert.equal(new Set(ids).size, ids.length);
  const refs = Array.from(html.matchAll(/url\(#([^)]+)\)/g), match => match[1]);
  assert.ok(refs.length > 0, 'لا توجد مراجع clipPath');
  const idSet = new Set(ids);
  for (const ref of refs) {
    assert.ok(idSet.has(ref), `مرجع غير موجود: ${ref}`);
  }
});

test('10 نسخ من DefaultAvatar في صفحة واحدة: جميع معرفات clipPath فريدة', () => {
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(
    createElement(
      'div',
      null,
      ...Array.from({ length: 10 }, () => createElement(DefaultAvatar, { className: 'h-8 w-8' })),
    ),
  );
  const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g), match => match[1]);
  assert.equal(ids.length, 30, 'كل نسخة تحتوي 3 معرفات clipPath');
  assert.equal(new Set(ids).size, ids.length, 'لا يُسمح بتكرار معرفات clipPath');
});

test('ProfileAvatar: غياب الصورة يعرض DefaultAvatar', () => {
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(createElement(ProfileAvatar, { src: null, alt: 'avatar' }));
  assert.match(html, /viewBox="0 0 100 100"/);
  assert.doesNotMatch(html, /<img/);
});

test('ProfileAvatar: نجاح تحميل الصورة الحقيقية يعرض SignedImage', () => {
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(
    createElement(ProfileAvatar, { src: 'https://example.com/avatar.png', alt: 'avatar' }),
  );
  assert.match(html, /<img/);
  assert.match(html, /example\.com\/avatar\.png/);
});

test('ProfileAvatar: الفشل النهائي يعود إلى DefaultAvatar (عقود المصدر)', () => {
  assert.equal(PROFILE_AVATAR_SRC.includes('onFinalError'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('onUnavailable'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('setFailed(true)'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('if (!url || failed)'), true);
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

test('FollowRequestsSection: عقود الفشل (ProfileAvatar يعود للـSVG)', () => {
  assert.equal(PROFILE_AVATAR_SRC.includes('DefaultAvatar'), true);
});

test('الصور الحقيقية تبقى دون تغيير (Avatar يستخدم img مع src)', () => {
  const AVATAR = read('components/Avatar.tsx');
  assert.equal(AVATAR.includes('<img'), true);
  assert.equal(AVATAR.includes('src={avatarUrl}'), true);
  assert.equal(AVATAR.includes('onError'), true);
});

test('ProfileAvatar: مسافة بادئة/منتهية في src تُعامل كغياب → DefaultAvatar (React)', () => {
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(createElement(ProfileAvatar, { src: '   ', alt: 'avatar' }));
  assert.match(html, /viewBox="0 0 100 100"/);
  assert.doesNotMatch(html, /<img/);
});

test('ProfileAvatar: فشل SignedImage النهائي ينتقل إلى DefaultAvatar (عقود + React)', () => {
  // العقد: onFinalError و onUnavailable يضعان failed=true، والفرع (!url || failed)
  // يعرض DefaultAvatar. التصيير (React) للغياب (src=null) يثبت الفرع (DefaultAvatar).
  assert.equal(PROFILE_AVATAR_SRC.includes('onFinalError={() => setFailed(true)}'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('onUnavailable={() => setFailed(true)}'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('if (!url || failed)'), true);
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(createElement(ProfileAvatar, { src: null, alt: 'avatar' }));
  assert.match(html, /viewBox="0 0 100 100"/);
  assert.doesNotMatch(html, /<img/);
});

test('CallManager: CallAvatar يستخدم ProfileAvatar (بديل فعلي عند الفشل)', () => {
  const CALL_MANAGER = read('components/CallManager.tsx');
  assert.equal(CALL_MANAGER.includes('ProfileAvatar'), true);
  assert.equal(CALL_MANAGER.includes('src={peer.avatarUrl ?? null}'), true);
  assert.equal(CALL_MANAGER.includes('useMediaUrl(peer.avatarUrl'), false);
  assert.equal(CALL_MANAGER.includes('<img src={avatarUrl}'), false);
});

test('FollowRequestsSection: صورة صاحب طلب المتابعة فاشلة — بديل SVG (عقود)', () => {
  assert.equal(FOLLOW_REQUESTS.includes('ProfileAvatar'), true);
  assert.equal(FOLLOW_REQUESTS.includes('UserRound'), false);
  assert.equal(PROFILE_AVATAR_SRC.includes('onFinalError'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('onUnavailable'), true);
  assert.equal(PROFILE_AVATAR_SRC.includes('DefaultAvatar'), true);
});

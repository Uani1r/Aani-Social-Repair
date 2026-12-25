import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import TripleStarsGiftAnimation from '../components/gifts/TripleStarsGiftAnimation';
import GiftVisual, { isTripleStarsGiftName, isGoldenCrownGiftName } from '../components/gifts/GiftVisual';

const srcRoot = new URL('..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');
const animation = read('./components/gifts/TripleStarsGiftAnimation.tsx');
const giftVisual = read('./components/gifts/GiftVisual.tsx');

test('اسم تاج فقط (وليس تاج ذهبي) يطابق النجوم', () => {
  assert.equal(isTripleStarsGiftName('تاج'), true);
  assert.equal(isTripleStarsGiftName('  تاج  '), true);
  assert.equal(isTripleStarsGiftName('تاج ذهبي'), false);
  assert.equal(isTripleStarsGiftName('تاج ذهبي '.trim()), false);
  assert.equal(isGoldenCrownGiftName('تاج'), false);
});

test('SVG النجوم يحتفظ viewBox والـ gradient والـ filter', () => {
  assert.equal(animation.includes('viewBox="0 0 300 300"'), true);
  assert.equal(animation.includes('aria-label="نجوم ثلاثية متلألئة"'), true);
  assert.equal(animation.includes('data-triple-stars-gift-animation="true"'), true);
  for (const color of ['#FFFFFF', '#FFF8E7', '#F3E9D2', '#E8DEC8']) {
    assert.equal(animation.includes(color), true, `لون مفقود: ${color}`);
  }
  assert.equal(animation.includes('starLightCore-${prefix}'), true);
  assert.equal(animation.includes('softStarGlow-${prefix}'), true);
  assert.equal(animation.includes('starsSvg-${prefix}'), true);
});

test('النجوم الثلاث بمساراتها الأصلية', () => {
  const paths = [
    'M180 72 C184 128, 194 146, 238 150 C194 154, 184 172, 180 228 C176 172, 166 154, 122 150 C166 146, 176 128, 180 72 Z',
    'M92 66 C94.8 94, 101 103.2, 126 106 C101 108.8, 94.8 118, 92 146 C89.2 118, 83 108.8, 58 106 C83 103.2, 89.2 94, 92 66 Z',
    'M116 168 C118.2 190.5, 123 197.8, 143 200 C123 202.2, 118.2 209.5, 116 232 C113.8 209.5, 109 202.2, 89 200 C109 197.8, 113.8 190.5, 116 168 Z',
  ];
  for (const d of paths) {
    assert.equal(animation.includes(`d="${d}"`), true, `مسار مفقود: ${d.slice(0, 20)}`);
  }
  assert.equal((animation.match(/<path\b/g) ?? []).length, 3);
});

test('الحركة ومددها وتأخيراتها محفوظة', () => {
  assert.equal(animation.includes('opacity: 0.78'), true);
  assert.equal(animation.includes('opacity: 1'), true);
  assert.equal(animation.includes('scale(0.96)'), true);
  assert.equal(animation.includes('scale(1.04)'), true);
  assert.equal(animation.includes('gentleTwinkle'), true);
  assert.equal(animation.includes('3.8s ease-in-out infinite'), true);
  assert.equal(animation.includes('animation-duration: 4.2s'), true);
  assert.equal(animation.includes('animation-delay: 0s'), true);
  assert.equal(animation.includes('animation-duration: 3.4s'), true);
  assert.equal(animation.includes('animation-delay: 1.1s'), true);
  assert.equal(animation.includes('animation-duration: 3.9s'), true);
  assert.equal(animation.includes('animation-delay: 2.3s'), true);
  assert.equal(animation.includes('transform-box: fill-box'), true);
  assert.equal(animation.includes('transform-origin: center'), true);
});

test('معرّفات SVG فريدة عند ظهور نسختين', () => {
  assert.equal(animation.includes("import { useId } from 'react';"), true);
  assert.equal(animation.includes('const rawId = useId();'), true);
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(
    createElement('div', null, createElement(TripleStarsGiftAnimation), createElement(TripleStarsGiftAnimation)),
  );
  const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g), m => m[1]);
  assert.equal(ids.length, 6);
  assert.equal(new Set(ids).size, ids.length);
  for (const name of ['starsSvg', 'starLightCore', 'softStarGlow']) {
    assert.equal(ids.filter(id => id.startsWith(`${name}-`)).length, 2, `المعرّف غير فريد: ${name}`);
  }
});

test('GiftVisual يربط النجوم بالاسم تاج قبل مسار الصورة', () => {
  assert.equal(giftVisual.includes("import TripleStarsGiftAnimation from '@/components/gifts/TripleStarsGiftAnimation';"), true);
  assert.equal(giftVisual.includes("export const TRIPLE_STARS_GIFT_NAME = 'تاج';"), true);
  assert.equal(giftVisual.includes('isTripleStarsGiftName(name)'), true);
  assert.equal(giftVisual.includes('data-gift-visual="triple-stars"'), true);
  const starsBranch = giftVisual.indexOf('if (isTripleStarsGiftName(name))');
  const imageBranch = giftVisual.indexOf('if (imageUrl)');
  assert.ok(starsBranch >= 0, 'فرع النجوم غير موجود');
  assert.ok(imageBranch > starsBranch, 'يجب أن يسبق فرع النجوم مسار الصورة');
  assert.equal(giftVisual.includes('isFlowerBouquetGiftName(name) || isGoldenLionGiftName(name) || isGoldenCrownGiftName(name)'), true);
  assert.equal(giftVisual.includes('isTripleStarsGiftName(name) ||'), false);
});

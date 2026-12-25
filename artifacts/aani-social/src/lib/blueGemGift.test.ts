import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import BlueGemGiftAnimation from '../components/gifts/BlueGemGiftAnimation';
const srcRoot = new URL('..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');
const animation = read('./components/gifts/BlueGemGiftAnimation.tsx');
const giftVisual = read('./components/gifts/GiftVisual.tsx');
test('رسم الجوهرة يحتفظ بمقاس SVG وألوانه وتدرجاته', () => {
  assert.equal(animation.includes('viewBox="0 0 400 320"'), true);
  assert.equal(animation.includes('aria-label="جوهرة زرقاء بأشعة متحركة"'), true);
  assert.equal(animation.includes('data-blue-gem-gift-animation="true"'), true);
  for (const color of [
    '#A8ECFF',
    '#38BDF8',
    '#0284C7',
    '#0369A1',
    '#7DD3FC',
    '#0EA5E9',
    '#E0F2FE',
  ]) {
    assert.equal(animation.includes(color), true, `لون مفقود: ${color}`);
  }
  assert.equal(animation.includes('gemLight-${prefix}'), true);
  assert.equal(animation.includes('gemMid-${prefix}'), true);
  assert.equal(animation.includes('gemDeep-${prefix}'), true);
});
test('الأشعة الإحدى عشرة موجودة بإحداثياتها الأصلية وحركتها', () => {
  const rayPoints = [
    '198.4,126 200,82 201.6,126',
    '180,127 172,84 183,126.5',
    '220,127 228,84 217,126.5',
    '161,128.5 144,89 164,127.5',
    '239,128.5 256,89 236,127.5',
    '142,130.5 117,96 145,129',
    '258,130.5 283,96 255,129',
    '124,137 94,109 126.5,134.8',
    '276,137 306,109 273.5,134.8',
    '109,151 74,129 111,148.5',
    '291,151 326,129 289,148.5',
  ];
  for (const points of rayPoints) {
    assert.equal(animation.includes(`points="${points}"`), true, `شعاع مفقود أو متغير: ${points}`);
  }
  assert.equal(animation.includes('opacity: 0.42'), true);
  assert.equal(animation.includes('opacity: 0.96'), true);
  assert.equal(animation.includes('scale(0.95)'), true);
  assert.equal(animation.includes('scale(1.04)'), true);
  assert.equal(animation.includes('3.6s ease-in-out infinite'), true);
  assert.equal(animation.includes('animation-delay: 1.25s'), true);
  assert.equal((animation.match(/className={`gem-ray-/g) ?? []).length, 11);
});
test('جميع أوجه الجوهرة السفلية والعلوية محفوظة', () => {
  const facets = [
    '138,144 169,144 160,164',
    '169,144 231,144 200,166',
    '231,144 262,144 240,164',
    '138,144 160,164 114,182',
    '169,144 200,166 160,164',
    '231,144 240,164 200,166',
    '262,144 286,182 240,164',
    '114,182 160,164 150,182',
    '160,164 200,166 150,182',
    '200,166 240,164 250,182',
    '240,164 286,182 250,182',
    '150,182 200,166 200,182',
    '200,166 250,182 200,182',
    '114,182 150,182 200,294',
    '150,182 178,182 200,294',
    '178,182 200,182 200,294',
    '200,182 222,182 200,294',
    '222,182 250,182 200,294',
    '250,182 286,182 200,294',
  ];
  for (const points of facets) {
    assert.equal(animation.includes(`points="${points}"`), true, `وجه مفقود أو متغير: ${points}`);
  }
  assert.equal(animation.includes('strokeWidth="1.35"'), true);
  assert.equal(animation.includes('strokeOpacity="0.72"'), true);
});
test('معرّفات SVG وCSS فريدة عند ظهور نسختين من الجوهرة', () => {
  assert.equal(animation.includes("import { useId } from 'react';"), true);
  assert.equal(animation.includes('const rawId = useId();'), true);
  (globalThis as { React?: typeof React }).React = React;
  const html = renderToStaticMarkup(
    createElement(
      'div',
      null,
      createElement(BlueGemGiftAnimation),
      createElement(BlueGemGiftAnimation),
    ),
  );
  const ids = Array.from(html.matchAll(/\sid="([^"]+)"/g), match => match[1]);
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, ids.length);
  for (const name of ['gemSvg', 'gemLight', 'gemMid', 'gemDeep']) {
    assert.equal(
      ids.filter(id => id.startsWith(`${name}-`)).length,
      2,
      `المعرّف غير فريد أو ناقص: ${name}`,
    );
  }
  const classes = Array.from(html.matchAll(/\sclass="([^"]+)"/g), match => match[1]);
  assert.equal(classes.some(value => value.includes('gem-ray-')), true);
  assert.equal((html.match(/<polygon\b/g) ?? []).length, 60);
  assert.equal((html.match(/rayBreath-/g) ?? []).length >= 2, true);
});
test('GiftVisual يربط الجوهرة بالاسم الصحيح قبل مسار الصورة', () => {
  assert.equal(
    giftVisual.includes("import BlueGemGiftAnimation from '@/components/gifts/BlueGemGiftAnimation';"),
    true,
  );
  assert.equal(giftVisual.includes("export const BLUE_GEM_GIFT_NAME = 'جوهرة';"), true);
  assert.equal(giftVisual.includes("isBlueGemGiftName(name)"), true);
  assert.equal(giftVisual.includes('data-gift-visual="blue-gem"'), true);
  const gemBranch = giftVisual.indexOf('if (isBlueGemGiftName(name))');
  const imageBranch = giftVisual.indexOf('if (imageUrl)');
  assert.ok(gemBranch >= 0, 'فرع الجوهرة غير موجود');
  assert.ok(imageBranch > gemBranch, 'يجب أن يسبق فرع الجوهرة مسار الصورة');
  assert.equal(
    giftVisual.includes('<BlueGemGiftAnimation className="h-full w-full" />'),
    true,
  );
  // يجب عدم توسيع مساحة الأيقونة أو تغيير تصنيف الرسوم المتحركة الحالية.
  assert.equal(giftVisual.includes('isFlowerBouquetGiftName(name) || isGoldenLionGiftName(name) || isGoldenCrownGiftName(name)'), true);
  assert.equal(giftVisual.includes('isBlueGemGiftName(name) ||'), false);
});

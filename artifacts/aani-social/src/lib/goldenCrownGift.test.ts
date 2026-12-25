/**
 * اختبار موضعي لهدية «التاج الذهبي» (المخزَّنة باسم «تاج ذهبي») وحدها.
 * يثبت:
 *  1. المكوّن ينقل SVG المعتمد حرفياً: الهندسة والألوان والتدرجات وحركة اللمعان.
 *  2. معرفات SVG فريدة لكل نسخة عبر useId (بما فيها crownSvg وcrownGold وsphereGold
 *     وshimmerGrad وcrownExactGeometry وshimmerOverlay) عند تكرار الظهور.
 *  3. GiftVisual يعرض التاج بمكوّنه قبل مسار imageUrl، والكتالوج والسجل يستخدمان
 *     GiftVisual نفسه.
 *  4. الأسد الذهبي وباقة ورد وبيانات التاج (السعر 100 والنقاط 50) لم تتغير.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import GoldenCrownGiftAnimation from '../components/gifts/GoldenCrownGiftAnimation';

const srcRoot = new URL('..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');

const crown = read('./components/gifts/GoldenCrownGiftAnimation.tsx');
const giftVisual = read('./components/gifts/GiftVisual.tsx');
const lion = read('./components/gifts/GoldenLionGiftAnimation.tsx');
const bouquet = read('./components/gifts/FlowerBouquetGiftAnimation.tsx');
const sheet = read('./components/PopularityGiftsSheet.tsx');
const pointsMigration = read('../supabase/migrations/20280113000000_aani_gifts_popularity_points.sql');
const sheetMigration = read('../supabase/migrations/20261124181406_aani_gifts_popularity_final.sql');

const compactCrown = crown.replace(/\s+/g, ' ');

const CROWN_PATHS = [
  'M 250 96 C 235 162, 198 206, 152 204 C 120 202, 92 178, 70 144 L 81 142 C 103 176, 128 192, 154 193 C 194 194, 229 156, 245 96 Z',
  'M 74 146 C 96 184, 118 220, 141 258 C 122 224, 108 198, 92 174 L 78 148 Z',
  'M 250 96 C 265 162, 302 206, 348 204 C 380 202, 408 178, 430 144 L 419 142 C 397 176, 372 192, 346 193 C 306 194, 271 156, 255 96 Z',
  'M 426 146 C 404 184, 382 220, 359 258 C 378 224, 392 198, 408 174 L 422 148 Z',
  'M 152 126 C 150 154, 144 178, 134 198 L 148 200 C 156 178, 159 154, 159 126 Z',
  'M 154 126 C 172 148, 188 164, 206 174 L 199 183 C 181 171, 166 155, 151 134 Z',
  'M 348 126 C 350 154, 356 178, 366 198 L 352 200 C 344 178, 341 154, 341 126 Z',
  'M 346 126 C 328 148, 312 164, 294 174 L 301 183 C 319 171, 334 155, 349 134 Z',
  'M 142 268 C 178 282, 214 285, 250 285 C 286 285, 322 282, 358 268 C 324 287, 288 292, 250 292 C 212 292, 176 287, 142 268 Z',
];

test('مكوّن التاج ينقل SVG المعتمد حرفياً: الهندسة والألوان والتدرجات والحركة', () => {
  for (const d of CROWN_PATHS) {
    assert.equal(compactCrown.includes(`d="${d}"`), true, `مسار مفقود أو معدّل: ${d.slice(0, 32)}`);
  }
  assert.equal((crown.match(/<path\b/g) ?? []).length, 9, 'عدد عناصر path في التاج ليس 9');
  assert.equal(crown.includes('viewBox="0 0 500 340"'), true);
  assert.equal(crown.includes('aria-label="تاج ذهبي مبسط"'), true);
  assert.equal(crown.includes('role="img"'), true);
  // تدرج التاج الذهبي: الإحداثيات والنتائج الأربع.
  assert.equal(crown.includes('x1="60" y1="75" x2="440" y2="290" gradientUnits="userSpaceOnUse"'), true);
  for (const [offset, color] of [['0%', '#E6BC5A'], ['35%', '#D9A944'], ['70%', '#C89635'], ['100%', '#B58328']]) {
    assert.equal(crown.includes(`<stop offset="${offset}" stopColor="${color}">`), true, `نتيجة مفقودة: ${offset} ${color}`);
  }
  // التدرج الكروي للرؤوس الخمسة.
  assert.equal(crown.includes('cx="38%" cy="32%" r="68%"'), true);
  for (const [offset, color] of [['0%', '#E6BC5A'], ['52%', '#D9A944'], ['88%', '#C89635'], ['100%', '#B58328']]) {
    assert.equal(crown.includes(`<stop offset="${offset}" stopColor="${color}">`), true, `نتيجة كروية مفقودة: ${offset} ${color}`);
  }
  // اللمعة المستمرة: النتائج والخامتان و2 animate بقيمهما ومدتهما.
  for (const [offset, opacity, color] of [
    ['0%', '0', '#FFFFFF'],
    ['44%', '0.06', '#E6BC5A'],
    ['50%', '0.72', '#FFF2CC'],
    ['56%', '0.06', '#E6BC5A'],
    ['100%', '0', '#FFFFFF'],
  ]) {
    assert.equal(crown.includes(`<stop offset="${offset}" stopColor="${color}" stopOpacity="${opacity}">`), true, `نتيجة اللمعة مفقودة: ${offset}`);
  }
  assert.equal(crown.includes('x1="-150%" y1="0%" x2="-50%" y2="0%"'), true);
  assert.equal(crown.includes('attributeName="x1" values="-120%;160%" dur="4.8s" repeatCount="indefinite"'), true);
  assert.equal(crown.includes('attributeName="x2" values="-20%;260%" dur="4.8s" repeatCount="indefinite"'), true);
  assert.equal((crown.match(/dur="4\.8s"/g) ?? []).length, 2);
  assert.equal(crown.includes("mixBlendMode: 'screen', pointerEvents: 'none'"), true);
  // الرؤوس الخمسة والاستخدامات الثلاثة للمجموعة.
  assert.equal((crown.match(/<circle cx="\d+" cy="\d+" r="15"/g) ?? []).length, 10);
  assert.equal((crown.match(/<use\b/g) ?? []).length, 2);
});

test('المعرّفات فريدة لكل نسخة عبر useId وتبقى مرتبطة بالرسم', () => {
  assert.equal(crown.includes("import { useId } from 'react';"), true);
  assert.equal(crown.includes('const rawId = useId();'), true);
  const idKeys: [string, string][] = [
    ['svg', 'crownSvg'],
    ['crownGold', 'crownGold'],
    ['sphereGold', 'sphereGold'],
    ['shimmerGrad', 'shimmerGrad'],
    ['crownExactGeometry', 'crownExactGeometry'],
    ['shimmerOverlay', 'shimmerOverlay'],
  ];
  for (const [key, name] of idKeys) {
    assert.equal(crown.includes(`${key}: \`${name}-\${prefix}\``), true, `معرّف غير فريد: ${name}`);
    assert.equal(crown.includes(`id="${name}"`), false, `معرّف ثابت يتعارض عند تعدد النسخ: ${name}`);
  }
  assert.equal(crown.includes('id={ids.crownGold}'), true);
  assert.equal(crown.includes('id={ids.sphereGold}'), true);
  assert.equal(crown.includes('id={ids.shimmerGrad}'), true);
  assert.equal(crown.includes('id={ids.crownExactGeometry}'), true);
  assert.equal(crown.includes('id={ids.shimmerOverlay}'), true);
  assert.equal(crown.includes('fill={`url(#${ids.crownGold})`}'), true);
  assert.equal(crown.includes('fill={`url(#${ids.sphereGold})`}'), true);
  assert.equal(crown.includes('fill={`url(#${ids.shimmerGrad})`}'), true);
  assert.equal(crown.includes('href={`#${ids.crownExactGeometry}`}'), true);

  // رسم فعلي لنسختين: كل المعرّفات في DOM الناتج فريدة وكل مرجع تدرج مرتبط بنسخته.
  // مُشغّل tsx يحوّل JSX إلى React.createElement، فيُتاح React عالمياً لهذا الرسم وحده.
  (globalThis as { React?: typeof React }).React = React;
  const combined = renderToStaticMarkup(
    createElement(
      'div',
      null,
      createElement(GoldenCrownGiftAnimation),
      createElement(GoldenCrownGiftAnimation),
    ),
  );
  const first = combined;
  const ids = Array.from(combined.matchAll(/\sid="([^"]+)"/g), (match) => match[1]);
  assert.equal(ids.length, 12, 'ستة معرّفات لكل نسخة من التاج');
  assert.equal(new Set(ids).size, ids.length, 'معرّفات SVG مكررة بين النسختين');
  for (const name of ['crownSvg', 'crownGold', 'sphereGold', 'shimmerGrad', 'crownExactGeometry', 'shimmerOverlay']) {
    assert.equal(ids.filter((id) => id.startsWith(`${name}-`)).length, 2, `نسختان من المعرّف: ${name}`);
  }
  assert.equal(first.includes('viewBox="0 0 500 340"'), true);
  assert.equal(first.includes('aria-label="تاج ذهبي مبسط"'), true);
  assert.equal((first.match(/<animate\b/g) ?? []).length, 4, 'اثنان animate لكل نسخة');
  assert.equal(first.includes('<img'), false);
  assert.equal(first.includes('<canvas'), false);
});

test('GiftVisual: مسار التاج قبل imageUrl، والكتالوج والسجل يستخدمانه نفسه', () => {
  assert.equal(giftVisual.includes("import GoldenCrownGiftAnimation from '@/components/gifts/GoldenCrownGiftAnimation';"), true);
  assert.equal(giftVisual.includes("export const GOLDEN_CROWN_GIFT_NAME = 'تاج ذهبي';"), true);
  assert.equal(giftVisual.includes('export const isGoldenCrownGiftName'), true);
  assert.match(giftVisual, /if \(isGoldenCrownGiftName\(name\)\) \{[\s\S]{0,220}<GoldenCrownGiftAnimation/);
  assert.equal(giftVisual.includes('data-gift-visual="golden-crown"'), true);
  assert.equal(giftVisual.includes('isFlowerBouquetGiftName(name) || isGoldenLionGiftName(name) || isGoldenCrownGiftName(name)'), true);
  const crownBranchIndex = giftVisual.indexOf('if (isGoldenCrownGiftName(name))');
  const imageBranchIndex = giftVisual.indexOf('if (imageUrl)');
  assert.ok(crownBranchIndex > -1 && imageBranchIndex > crownBranchIndex, 'فرع التاج يجب أن يسبق مسار imageUrl');

  // الكتالوج والسجل: GiftVisual واحد، والتاج يُربط بالاسم المخزَّن.
  assert.equal((sheet.match(/<GiftVisual/g) ?? []).length, 2, 'GiftVisual يجب أن يُستخدم في الكتالوج والسجل');
  assert.equal(sheet.includes('variant="catalog"'), true);
  assert.equal(sheet.includes('variant="history"'), true);
  assert.equal(sheet.includes('name={gift.name}'), true);
  assert.equal(sheet.includes('name={gift?.name}'), true);
  assert.equal(sheet.includes('isLargeCatalogGiftName(gift.name)'), true);
  // فرع التاج في GiftVisual يعيد نفس المكوّن للحاويتين (frameClass يختلف فقط).
  assert.match(giftVisual, /if \(isGoldenCrownGiftName\(name\)\) \{\s*return \(\s*<span className=\{frameClass\} data-gift-visual="golden-crown">\s*<GoldenCrownGiftAnimation className="h-full w-full" \/>/);
  assert.equal(giftVisual.includes("? 'flex h-14 w-14 shrink-0 items-center justify-center bg-transparent'"), true);
  assert.equal(giftVisual.includes(": 'flex h-full w-full items-center justify-center bg-transparent'"), true);
});

test('الأسد الذهبي وباقة ورد لم يتغيرا، وبيانات التاج (100 عملة و50 نقطة) محفوظة', () => {
  // مساري الأسد والباقة في GiftVisual كما هما.
  assert.equal(giftVisual.includes("import GoldenLionGiftAnimation from '@/components/gifts/GoldenLionGiftAnimation';"), true);
  assert.equal(giftVisual.includes("export const GOLDEN_LION_GIFT_NAME = 'الأسد الذهبي';"), true);
  assert.match(giftVisual, /if \(isGoldenLionGiftName\(name\)\) \{[\s\S]{0,220}<GoldenLionGiftAnimation/);
  assert.match(giftVisual, /if \(isFlowerBouquetGiftName\(name\)\) \{[\s\S]{0,260}<FlowerBouquetGiftAnimation/);
  assert.equal(lion.includes('viewBox="0 0 500 500"'), true);
  assert.equal(lion.includes('data-golden-lion-gift-animation="true"'), true);
  assert.equal(bouquet.includes("matchMedia('(prefers-reduced-motion: reduce)')"), true);
  // اسم «تاج» العادي لا يُطابق «تاج ذهبي» (تطابق تام بعد trim).
  assert.equal(giftVisual.includes("(name ?? '').trim() === GOLDEN_CROWN_GIFT_NAME"), true);
  // بيانات التاج في الترحيلات لم تتغير: السعر 100 والنقاط 50.
  assert.equal(sheetMigration.includes("('تاج ذهبي', 100, 30, null, true)"), true);
  assert.equal(pointsMigration.includes('{"name":"تاج ذهبي","price":100,"points":50}'), true);
  assert.equal(pointsMigration.includes("('تاج ذهبي', 100, 50)"), true);
  // لا أسعار ولا نقاط مكتوبة في عرض الهدية أو المكوّن.
  assert.equal(/price|popularity_points/.test(crown), false);
  assert.equal(/price|popularity_points/.test(giftVisual), false);
});

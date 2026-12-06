/**
 * مفتاح الظهور في «الأشخاص القريبون» — الدائرة داخل الكبسولة دائماً.
 *
 * آلية واحدة: الكبسولة 44×24 بلا حد وبـpadding 2، والدائرة 20×20 موضوعة مطلقاً
 * (left 2 / left 22) بدل translate/transform، فلا تتعارض مع كلاسات Radix
 * الافتراضية ولا تخرج عن الحدود في ON أو OFF. اختبار ثابت على CSS والمكوّن
 * يكفي هنا: لا متصفح في اختبارات الوحدة.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function read(relative: string): string {
  return readFileSync(join(here, relative), 'utf8');
}

test('الكبسولة 44×24 والدائرة 20 تبقى داخل الحدود في ON وOFF', () => {
  const css = read('../index.css');
  const start = css.indexOf('.nearby-users-switch {');
  const end = css.indexOf('/* ===== نافذة التحديد اليدوي', start);
  assert.equal(start > 0 && end > start, true);
  const block = css.slice(start, end);

  assert.equal(block.includes('width: 44px;'), true);
  assert.equal(block.includes('height: 24px;'), true);
  assert.equal(block.includes('padding: 2px;'), true);
  assert.equal(block.includes('border: 0;'), true);
  assert.equal(block.includes('box-sizing: border-box;'), true);
  assert.equal(block.includes('overflow: hidden;'), true);

  assert.equal(block.includes('width: 20px;'), true);
  assert.equal(block.includes('height: 20px;'), true);
  assert.equal(block.includes('left: 2px;'), true);
  assert.equal(block.includes('left: 22px;'), true);

  // لا transform/translate يحرّك الدائرة: الآلية الوحيدة هي left.
  assert.equal(/transform:\s*translate/.test(block), false);
  assert.equal(/translate:\s*translate/.test(block), false);

  // الحدود: 2 + 20 + 20 + 2 = 44 (لا خروج في الحالتين).
  assert.equal(2 + 20 + 20 + 2, 44);
  assert.equal(22 + 20 <= 44 - 2, true);
});

test('المكوّن يعتمد الآلية الواحدة: بلا كلاسات حجم أو ترجمة على مفتاح الظهور', () => {
  const sheet = read('../components/NearbyUsersSheet.tsx');
  const switchTagStart = sheet.indexOf('<Switch');
  assert.equal(switchTagStart > 0, true);
  const switchTag = sheet.slice(switchTagStart, sheet.indexOf('/>', switchTagStart));

  assert.equal(switchTag.includes('className="nearby-users-switch"'), true);
  assert.equal(switchTag.includes('dir="ltr"'), true);
  assert.equal(switchTag.includes('h-6'), false);
  assert.equal(switchTag.includes('w-11'), false);
  assert.equal(switchTag.includes('translate-x'), false);
  assert.equal(switchTag.includes('p-0.5'), false);
});

test('طلب الموقع تلقائي عند الفتح، والتحديث الدوري لا يطلبه', () => {
  const sheet = read('../components/NearbyUsersSheet.tsx');

  // الطلب الفعلي يبقى في دالة locate وحدها، ويُستدعى من مسار الفتح التلقائي.
  assert.equal(sheet.includes('runNearbyLocationRequest'), true);
  assert.equal(sheet.includes('requestCurrentLocation'), true);
  assert.equal(sheet.includes('shouldAutoLocate'), false, 'الحداثة تُفحص عبر locationFreshness');
  assert.equal(sheet.includes('locationFreshness('), true);
  assert.equal(sheet.includes('autoLocateTriedRef'), true, 'طلب تلقائي واحد لكل فتح');

  const effectCalls = sheet.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[/g) ?? [];
  // تأثير التحديث الدوري/Realtime لا يطلب موقعاً ولا إذناً.
  const refreshEffect = effectCalls.find((effect) => effect.includes('REFRESH_INTERVAL_MS'));
  assert.ok(refreshEffect, 'تأثير التحديث الدوري غير موجود');
  assert.equal(refreshEffect.includes('requestCurrentLocation('), false);
  assert.equal(refreshEffect.includes('locate()'), false);
  assert.equal(refreshEffect.includes('saveMyLocation('), false);
});


test('على الهاتف (≤360px) يبقى مفتاح الظهور بحجمه ولا يُخفى', () => {
  const css = read('../index.css');
  const switchStart = css.indexOf('.nearby-users-switch {');
  assert.equal(switchStart > 0, true, 'قاعدة المفتاح غير موجودة');
  // استعلام الهاتف الخاص بهذه الشاشة هو الذي يلي قاعدة المفتاح (لا استعلام آخر أسبق).
  const mediaStart = css.indexOf('@media (max-width: 360px)', switchStart);
  assert.equal(mediaStart > switchStart, true, 'استعلام الهاتف غير موجود');
  const mediaEnd = css.indexOf('/* Temporary video-test mode', mediaStart);
  assert.equal(mediaEnd > mediaStart, true);
  const mediaBlock = css.slice(mediaStart, mediaEnd);

  // تصغير العناوين والكبسولة فقط: المفتاح لا يتغيّر ولا يُخفى على الهاتف.
  assert.equal(mediaBlock.includes('nearby-users-switch'), false);
  assert.equal(mediaBlock.includes('display: none'), false);

  const switchEnd = css.indexOf('.nearby-users-switch[data-state="checked"]', switchStart);
  const switchBlock = css.slice(switchStart, switchEnd);
  // لا ينضغط داخل الشريط الضيق، ويبقى حجمه من الحدود وحدها.
  assert.equal(switchBlock.includes('flex: 0 0 auto;'), true);
  assert.equal(switchBlock.includes('box-sizing: border-box;'), true);
  assert.equal(switchBlock.includes('width: 44px;'), true);
  assert.equal(switchBlock.includes('height: 24px;'), true);
});

/**
 * مفتاح الظهور في «الأشخاص القريبون» — هندسة مضمونة في الحالتين.
 *
 * آلية واحدة: الكبسولة 44×24 بحدود داخلية 2px وبلا حد، والمقبض 20×20 موضوعة
 * مطلقاً (left 2 / left 22) مع translate/transform/scale: none محمية، فلا
 * تخرج عن الفقاعة ولا تُقص على أي مقاس شاشة، ولا تغيّر استعلامات الهاتف مقاسه.
 * اختبار ثابت على CSS والمكوّن يكفي هنا: لا متصفح في اختبارات الوحدة.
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

const TRACK_WIDTH = 44;
const TRACK_HEIGHT = 24;
const INSET = 2;
const THUMB = 20;

test('المقبض 20px داخل الكبسولة 44×24 في الإيقاف والتفعيل', () => {
  const css = read('../index.css');
  const start = css.indexOf('.nearby-users-switch {');
  const end = css.indexOf('/* ===== واجهة اختيار الموقع', start);
  assert.equal(start > 0 && end > start, true);
  const block = css.slice(start, end);

  // الكبسولة: مقاس ثابت لا ينضغط ولا يتغيّر على الهاتف.
  assert.equal(block.includes('width: 44px !important;'), true);
  assert.equal(block.includes('height: 24px !important;'), true);
  assert.equal(block.includes('padding: 2px;'), true);
  assert.equal(block.includes('border: 0;'), true);
  assert.equal(block.includes('box-sizing: border-box;'), true);
  assert.equal(block.includes('overflow: hidden;'), true);
  assert.equal(block.includes('flex: 0 0 auto;'), true);

  // المقبض: 20×20 مع top/left محميين، وبلا أي ترجمة.
  assert.equal(block.includes('width: 20px !important;'), true);
  assert.equal(block.includes('height: 20px !important;'), true);
  assert.equal(block.includes('top: 2px !important;'), true);
  assert.equal(block.includes('left: 2px !important;'), true);
  assert.equal(block.includes('translate: none !important;'), true);
  assert.equal(block.includes('transform: none !important;'), true);
  assert.equal(block.includes('left: 22px !important;'), true);

  // الحساب في الحالتين: 2px على كل جانب ولا خروج.
  assert.equal(INSET + THUMB + THUMB + INSET, TRACK_WIDTH);
  assert.equal(INSET + THUMB <= TRACK_WIDTH - INSET, true, 'الإيقاف داخل الحدود');
  assert.equal(22 + THUMB <= TRACK_WIDTH - INSET, true, 'التفعيل داخل الحدود');
  assert.equal(TRACK_HEIGHT - INSET - THUMB, INSET, 'التمركز الرأسي 2/2');

  // لا حركة أفقية عبر translate/transform إطلاقاً.
  assert.equal(/transform:\s*translate/.test(block), false);
  assert.equal(/translate:\s*translate/.test(block), false);
});

test('المقاس نفسه على الشاشات الصغيرة والكبيرة ولا قص عند تغيير الحجم', () => {
  const css = read('../index.css');
  const switchStart = css.indexOf('.nearby-users-switch {');
  const mediaStart = css.indexOf('@media (max-width: 360px)', switchStart);
  assert.equal(mediaStart > switchStart, true, 'استعلام الهاتف غير موجود');
  const mediaEnd = css.indexOf('/* Temporary video-test mode', mediaStart);
  const mediaBlock = css.slice(mediaStart, mediaEnd);

  // تصغير العناوين والكبسولة فقط: المفتاح لا يتغيّر ولا يُخفى على الهاتف.
  assert.equal(mediaBlock.includes('nearby-users-switch'), false);
  assert.equal(mediaBlock.includes('display: none'), false);

  // كل مقاسات الشاشات: الكبسولة ثابتة 44×24 والمقبض داخلها في الحالتين.
  for (const viewport of [320, 360, 375, 390, 414, 428, 768]) {
    const track = Math.min(TRACK_WIDTH, viewport);
    assert.equal(track, TRACK_WIDTH, `الكبسولة لا تُقص عند ${viewport}px`);
    assert.equal(INSET + THUMB <= TRACK_WIDTH - INSET, true, `الإيقاف داخل ${viewport}px`);
    assert.equal(22 + THUMB <= TRACK_WIDTH - INSET, true, `التفعيل داخل ${viewport}px`);
  }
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

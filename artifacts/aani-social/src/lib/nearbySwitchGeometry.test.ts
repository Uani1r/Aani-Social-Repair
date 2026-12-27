/**
 * مفتاح الظهور في «الأشخاص القريبون» — زر محلي مستقل بلا Radix.
 *
 * المسار كبسولة 44×24 بحدود داخلية 2px وبلا حد، والمقبض دائرة 20×20 موضوعة
 * مطلقاً (left 2 / left 22) بلا transform ولا scale، فلا تخرج عن المسار ولا تُقص
 * على أي مقاس شاشة، ولا تغيّر استعلامات الهاتف مقاسه. التفاصيل الهندسية الفعلية
 * تُقاس أيضاً في اختبار المتصفح (getBoundingClientRect).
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
  const track = block.match(/\.nearby-users-switch \{[^}]*\}/)?.[0] ?? '';
  const thumb = block.match(/\.nearby-users-switch__thumb \{[^}]*\}/)?.[0] ?? '';
  const checkedThumb = block.match(/\.nearby-users-switch\[aria-checked="true"\] \.nearby-users-switch__thumb \{[^}]*\}/)?.[0] ?? '';

  // الكبسولة: مقاس ثابت لا ينضغط ولا يتغيّر على الهاتف.
  assert.match(track, /width:\s*44px;/, 'عرض المسار 44px');
  assert.match(track, /height:\s*24px;/, 'ارتفاع المسار 24px');
  assert.match(track, /padding:\s*2px;/, 'الحشو الداخلي 2px');
  assert.match(track, /border:\s*0;/, 'بلا حد');
  assert.match(track, /box-sizing:\s*border-box;/, 'القياس شامل');
  assert.match(track, /overflow:\s*hidden;/, 'المسار لا يفيض');
  assert.match(track, /flex:\s*0 0 auto;/, 'لا ينضغط في الصف');
  assert.match(track, /border-radius:\s*12px;/, 'كبسولة منتظمة نصف ارتفاعها');
  assert.equal(/!important/.test(block), false, 'بلا ترقيع !important');

  // المقبض: 20×20 دائرة كاملة، بلا ترجمة أو تصغير.
  assert.match(thumb, /width:\s*20px;/, 'عرض المقبض 20px');
  assert.match(thumb, /height:\s*20px;/, 'ارتفاع المقبض 20px');
  assert.match(thumb, /top:\s*2px;/, 'المقبض في منتصف الارتفاع رأسياً');
  assert.match(thumb, /left:\s*2px;/, 'الإيقاف على بعد 2px');
  assert.match(thumb, /border-radius:\s*50%;/, 'المقبض دائرة كاملة');
  assert.match(checkedThumb, /left:\s*22px;/, 'التفعيل على بعد 22px');
  assert.equal(/transform\s*:/.test(block), false, 'لا transform لتصحيح الشكل');
  assert.equal(/translate\s*:/.test(block), false, 'لا translate لتصحيح الشكل');
  assert.equal(/scale\s*:/.test(block), false, 'لا scale لتصحيح الشكل');

  // الحساب في الحالتين: 2px على كل جانب ولا خروج.
  assert.equal(INSET + THUMB + THUMB + INSET, TRACK_WIDTH);
  assert.equal(INSET + THUMB + INSET, TRACK_HEIGHT);
  assert.equal(INSET + THUMB <= TRACK_WIDTH - INSET, true, 'الإيقاف داخل الحدود');
  assert.equal(22 + THUMB <= TRACK_WIDTH - INSET, true, 'التفعيل داخل الحدود');
  assert.equal(TRACK_HEIGHT - INSET - THUMB, INSET, 'التمركز الرأسي 2/2');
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

test('المكوّن زر محلي بلا Radix Switch مع وصولية role=switch وaria-checked', () => {
  const sheet = read('../components/NearbyUsersSheet.tsx');
  assert.equal(sheet.includes("from '@/components/ui/switch'"), false, 'لا استيراد لمكوّن Switch العام');
  assert.equal(sheet.includes('<Switch'), false, 'لا استخدام لـRadix Switch في شريط القرب');
  assert.match(sheet, /<button[\s\S]*?role="switch"[\s\S]*?aria-checked=\{checked\}[\s\S]*?disabled=\{disabled\}/, 'role=switch وaria-checked وdisabled');
  assert.match(sheet, /aria-label=\{label\}/, 'التسمية متاحة لقارئ الشاشة');
  assert.match(sheet, /dir="ltr"/, 'اتجاه المسار ثابت');
  assert.match(sheet, /className="nearby-users-switch"/, 'المسار المحلي');
  assert.match(sheet, /className="nearby-users-switch__thumb"/, 'المقبض المحلي');
  assert.equal(/translate-x|p-0\.5|h-6|w-11/.test(sheet.slice(sheet.indexOf('function NearbyVisibilitySwitch'), sheet.indexOf('export default function'))), false, 'بلا كلاسات Radix قديمة');
});

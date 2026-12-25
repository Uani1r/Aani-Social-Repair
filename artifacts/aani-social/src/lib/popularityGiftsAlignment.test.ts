import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const sheetPath = fileURLToPath(new URL('../components/PopularityGiftsSheet.tsx', import.meta.url));
const sheet = readFileSync(sheetPath, 'utf8');

test('حاوية الأيقونة لجميع الهدايا موحدة 84px', () => {
  assert.match(sheet, /shrink-0 flex h-\[84px\] w-full items-center justify-center overflow-hidden bg-transparent/);
});

test('الجوهرة مكبرة إلى 72×72 مع object-contain', () => {
  const gvPath = fileURLToPath(new URL('../components/gifts/GiftVisual.tsx', import.meta.url));
  const gv = readFileSync(gvPath, 'utf8');
  assert.match(gv, /h-\[72px\] w-\[72px\] object-contain/);
});

test('البطاقات الكبيرة تستخدم تخطيطاً رأسياً ثابتاً مع padding 12px 8px', () => {
  assert.match(sheet, /flex flex-col items-center justify-start gap-\[clamp\(3px,0\.6dvh,6px\)\] p-\[12px_8px\]/);
});

test('حاوية الأيقونة تأتي قبل الاسم والسعر', () => {
  const iconIndex = sheet.indexOf('shrink-0 flex h-[84px] w-full items-center justify-center overflow-hidden bg-transparent');
  const nameIndex = sheet.indexOf('{gift.name}');
  const priceIndex = sheet.indexOf("freeGiftAccess ? 'مجانية'");
  assert.ok(iconIndex >= 0);
  assert.ok(nameIndex > iconIndex);
  assert.ok(priceIndex > iconIndex);
});

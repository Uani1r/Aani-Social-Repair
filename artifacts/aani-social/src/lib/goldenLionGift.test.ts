/**
 * اختبار هدية «الأسد الذهبي» وتوحيد عرض الهدايا وإزالة إطار الهدية من السجل.
 * يقرأ المصدر والترحيل واختبار SQL؛ السلوك الفعلي (الكتالوج والإرسال) يُثبَت في
 * supabase/tests/aani_golden_lion_gift.test.sql على PostgreSQL، والرسم والحركة
 * والسجل يُثبَّتان في tests/browser/golden-lion-gift.spec.ts على Chromium.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const srcRoot = new URL('..', import.meta.url);
const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, srcRoot)), 'utf8');
const readDir = (relativePath: string): string[] =>
  readdirSync(fileURLToPath(new URL(relativePath, srcRoot)));

const migration = read('../supabase/migrations/20280127000000_aani_golden_lion_gift.sql');
const sqlTest = read('../supabase/tests/aani_golden_lion_gift.test.sql');
const sheet = read('./components/PopularityGiftsSheet.tsx');
const giftVisual = read('./components/gifts/GiftVisual.tsx');
const lion = read('./components/gifts/GoldenLionGiftAnimation.tsx');
const bouquet = read('./components/gifts/FlowerBouquetGiftAnimation.tsx');
const giftsLib = read('./lib/gifts.ts');
const signedMedia = read('./components/SignedMedia.tsx');
const migrationFiles = readDir('../supabase/migrations').filter((name) => name.endsWith('.sql'));

const LION_PATHS = [
  'M 164 166 C 174 146 184 126 196 108 C 206 94 226 84 252 80 C 232 94 214 114 202 138 C 192 152 178 160 164 166 Z',
  'M 206 146 C 210 118 232 96 266 94 C 296 92 322 104 344 124 C 362 140 384 152 414 156 C 384 162 356 154 334 140 C 306 122 276 116 248 124 C 232 128 218 136 206 146 Z',
  'M 234 146 C 266 136 306 140 342 154 C 378 168 408 192 428 218 C 414 214 398 208 386 208 C 410 240 422 288 418 342 C 406 302 384 258 346 226 C 344 252 340 278 328 298 C 328 262 316 222 288 196 C 278 186 262 178 248 170 C 242 162 238 154 234 146 Z',
  'M 184 176 L 210 182 L 204 190 L 178 188 Z',
  'M 108 196 C 118 192 128 190 136 192 L 134 212 C 134 226 146 234 166 236 L 184 240 C 174 246 158 246 142 242 L 122 238 L 116 244 L 114 220 C 114 210 112 202 108 196 Z',
  'M 114 268 L 128 282 L 146 280 L 166 268 L 198 256 L 216 256 C 232 242 242 224 238 206 C 236 198 230 192 222 188 C 246 178 274 184 292 202 C 304 214 310 228 314 242 C 304 234 292 226 282 222 C 296 242 296 270 284 292 C 270 318 240 330 218 346 C 194 364 178 386 176 418 C 154 398 148 368 158 340 C 166 318 184 304 196 288 C 190 280 180 278 168 282 L 148 292 L 144 302 L 122 296 L 112 282 Z',
  'M 314 282 C 324 314 312 346 288 368 C 266 388 236 398 218 424 C 206 442 200 458 190 468 C 180 464 186 446 184 428 C 182 406 192 384 212 368 C 234 350 264 344 286 324 C 302 310 310 296 314 282 Z',
];

test('ترحيل الأسد الذهبي: إضافة 100/200 نشطة، آمن التكرار، ويتوقف عند اختلاف القيم', () => {
  assert.equal(migration.includes("values ('الأسد الذهبي', 100, 200, null, true)"), true);
  assert.equal(migration.includes('insert into public.gifts (name, price, popularity_points, image_url, is_active)'), true);
  // لا تعديل ولا حذف لأي هدية أخرى.
  assert.equal(/update\s+public\.gifts/i.test(migration), false, 'الترحيل يعدّل هدايا موجودة');
  assert.equal(/delete\s+from\s+public\.gifts/i.test(migration), false, 'الترحيل يحذف هدايا موجودة');
  // لا HTML ولا JavaScript في image_url.
  assert.equal(/<[a-z!][\s\S]*>/i.test(migration.replace(/^--.*$/gm, '')), false, 'وسم HTML داخل الترحيل');
  // شرط الوجود بالاسم + رفض التكرار.
  assert.match(migration, /select count\(\*\) into v_count\s+from public\.gifts\s+where name = 'الأسد الذهبي'/);
  assert.match(migration, /if v_count > 1 then\s+raise exception/);
  assert.match(migration, /if v_count = 0 then\s+insert into public\.gifts/);
  // القيم المختلفة تُرفض برسالة خطأ واضحة بلا تعديل صامت.
  assert.match(migration, /if v_gift\.price <> 100\s+or v_gift\.popularity_points <> 200\s+or v_gift\.is_active is not true\s+or v_gift\.image_url is not null then/);
  assert.match(migration, /raise exception\s+'gift «الأسد الذهبي» already exists with different values/);
  assert.equal(migration.includes('Refusing to modify the existing gift.'), true);
  assert.match(migration, /gift «الأسد الذهبي» already exists with expected values — no change/);

  // رقم الإصدار فريد (لا تكرار) وموجود بالاسم الصحيح. لا نشترط أن يكون
  // ترحيل الأسد أحدث ترحيل في المشروع (قد تُضاف ترحيلات لاحقة مثل الخصوصية).
  const versions = migrationFiles.map((name) => name.split('_')[0]);
  assert.equal(versions.filter((v) => v === '20280127000000').length, 1);
  assert.equal(migrationFiles.includes('20280127000000_aani_golden_lion_gift.sql'), true);
  assert.equal(versions.every((v) => /^[0-9]{14}$/.test(v)), true);
});

test('اختبار SQL يثبت الكتالوج والترتيب والإرسال المدفوع والمجاني وidempotency', () => {
  // الاسم والسعر والنقاط والتفعيل، وبلا تكرار.
  assert.equal(sqlTest.includes('expected exactly one الأسد الذهبي after re-applying migration'), true);
  assert.equal(sqlTest.includes("if v_gift.price <> 100 then"), true);
  assert.equal(sqlTest.includes("if v_gift.popularity_points <> 200 then"), true);
  assert.equal(sqlTest.includes("if v_gift.is_active is not true then"), true);
  // الهدايا السابقة باقية وعددها 7 وموضع باقة ورد السادس ولأسد السابع.
  assert.equal(sqlTest.includes("('باقة ورد', 100, 200, true)"), true);
  assert.equal(sqlTest.includes("if v_ordered[6] <> 'باقة ورد' then"), true);
  assert.equal(sqlTest.includes("if v_ordered[7] <> 'الأسد الذهبي' then"), true);
  // الإرسال المدفوع: خصم 100، price_paid=100، +200 نقطة، ومفتاح idempotency.
  assert.equal(sqlTest.includes("if (v_res->>'price_paid')::integer <> 100 then"), true);
  assert.equal(sqlTest.includes("if (v_res->>'popularity_points')::integer <> 200 then"), true);
  assert.equal(sqlTest.includes('v_after <> v_before - 100'), true);
  assert.equal(sqlTest.includes("where idempotency_key = 'lion-paid-1'"), true);
  // الإرسال المجاني ما زال بلا خصم ولنفس النقاط، وصلاحية المجاني فُحصت.
  assert.equal(sqlTest.includes('if public.aani_can_send_gifts_free() then'), true);
  assert.equal(sqlTest.includes('if not public.aani_can_send_gifts_free() then'), true);
  assert.equal(sqlTest.includes("if (v_res->>'price_paid')::integer <> 0 then"), true);
  assert.equal(sqlTest.includes('if v_after is distinct from v_before then'), true);
  // aani_send_gift تقرأ السعر والنقاط من سجل public.gifts (لا من قيم العميل).
  const freeGiftsMigration = read('../supabase/migrations/20280115000000_aani_admin_free_gifts.sql');
  assert.match(freeGiftsMigration, /select price, popularity_points into v_price, v_points from public\.gifts where id=p_gift_id and is_active=true;/);
  // لا تعديل على دالة الإرسال أو صلاحية الهدايا المجانية في ترحيل الأسد.
  assert.equal(/create\s+(or\s+replace\s+)?function\s+public\.aani_send_gift/i.test(migration), false);
  assert.equal(/alter\s+function\s+public\.aani_send_gift/i.test(migration), false);
  assert.equal(/create\s+(or\s+replace\s+)?function\s+public\.aani_can_send_gifts_free/i.test(migration), false);
  assert.equal(/grant\s+execute/i.test(migration), false);
});

test('مكوّن الأسد ينقل SVG الأصلي حرفياً: المسارات والألوان والحركة والشفافية', () => {
  for (const d of LION_PATHS) {
    assert.equal(lion.includes(`d="${d}"`), true, `مسار مفقود أو معدّل: ${d.slice(0, 32)}`);
  }
  assert.equal((lion.match(/<path\b/g) ?? []).length, 7, 'عدد عناصر path في الأسد ليس 7 (8 أجزاء: اثنان منها في path واحد)');
  assert.equal(lion.includes('viewBox="0 0 500 500"'), true);
  assert.equal(lion.includes('xmlns="http://www.w3.org/2000/svg"'), true);
  assert.equal(lion.includes('role="img"'), true);
  assert.equal(lion.includes('aria-label="رسم متجه متحرك لرأس أسد هندسي ذهبي بروفيل جانبي"'), true);
  // التدرج الذهبي وثلاث نتائجه وقيمه الأصلية.
  for (const color of ['#e8d084', '#f5e3a3', '#c9ad5c', '#ebd58e', '#8f722d', '#c9ad5c']) {
    assert.equal(lion.includes(color), true, `لون مفقود: ${color}`);
  }
  assert.equal(lion.includes('offset="0%"'), true);
  assert.equal(lion.includes('offset="50%"'), true);
  assert.equal(lion.includes('offset="100%"'), true);
  assert.equal(lion.includes('values="#e8d084;#f5e3a3;#c9ad5c;#e8d084"'), true);
  assert.equal(lion.includes('values="#c9ad5c;#ebd58e;#8f722d;#c9ad5c"'), true);
  assert.equal(lion.includes('values="#8f722d;#c9ad5c;#e8d084;#8f722d"'), true);
  assert.equal((lion.match(/attributeName="stop-color"/g) ?? []).length, 3);
  assert.equal((lion.match(/dur="6\.5s"/g) ?? []).length, 3);
  assert.equal((lion.match(/repeatCount="indefinite"/g) ?? []).length, 3);
  // خلفية شفافة وحركة مستمرة بلا صورة ثابتة أو إطار.
  assert.equal(lion.includes('maxWidth: \'440px\', maxHeight: \'440px\', display: \'block\''), true);
  assert.equal(lion.includes('<img'), false);
  assert.equal(lion.includes('<image'), false);
  assert.equal(lion.includes('<canvas'), false);
  assert.equal(/backgroundColor|background:/.test(lion), false, 'خلفية مضافة داخل مكوّن الأسد');
  // معرفات SVG فريدة لكل نسخة عبر useId مع بقاء الربط بالتدرج.
  assert.equal(lion.includes("import { useId } from 'react';"), true);
  assert.equal(lion.includes('const rawId = useId();'), true);
  assert.equal(lion.includes('id={`lion-svg-${prefix}`}') || lion.includes('svg: `lion-svg-${prefix}`'), true);
  assert.equal(lion.includes('gradient: `goldGradient-${prefix}`'), true);
  assert.equal(lion.includes('id={ids.gradient}'), true);
  assert.equal(lion.includes('fill={`url(#${ids.gradient})`}'), true);
  assert.equal(lion.includes('id="goldGradient"'), false, 'معرف تدرج ثابت يتعارض عند تعدد النسخ');
});

test('GiftVisual يوحّد اختيار الرسم بين القائمة والسجل ولا يغيّر بقية الهدايا', () => {
  // باقة ورد -> FlowerBouquetGiftAnimation (تبقى دون تغيير).
  assert.equal(giftVisual.includes("import FlowerBouquetGiftAnimation from '@/components/gifts/FlowerBouquetGiftAnimation';"), true);
  assert.equal(giftVisual.includes("export const FLOWER_BOUQUET_GIFT_NAME = 'باقة ورد';"), true);
  assert.match(giftVisual, /if \(isFlowerBouquetGiftName\(name\)\) \{[\s\S]{0,260}<FlowerBouquetGiftAnimation/);
  assert.equal(bouquet.includes("matchMedia('(prefers-reduced-motion: reduce)')"), true);
  // الأسد الذهبي -> GoldenLionGiftAnimation.
  assert.equal(giftVisual.includes("import GoldenLionGiftAnimation from '@/components/gifts/GoldenLionGiftAnimation';"), true);
  assert.equal(giftVisual.includes("export const GOLDEN_LION_GIFT_NAME = 'الأسد الذهبي';"), true);
  assert.match(giftVisual, /if \(isGoldenLionGiftName\(name\)\) \{[\s\S]{0,220}<GoldenLionGiftAnimation/);
  // بقية الهدايا -> image_url عبر SignedImage، وإلا الرمز الاحتياطي وحده.
  assert.equal(giftVisual.includes("import { SignedImage } from '@/components/SignedMedia';"), true);
  assert.match(giftVisual, /if \(imageUrl\) \{[\s\S]{0,260}<SignedImage[\s\S]{0,160}src=\{imageUrl\}/);
  assert.match(giftVisual, /\{giftEmoji\(name\)\}/);
  // الأسد يُرسم دائماً بمكوّنه المخصص قبل الوصول لفرع الصورة/الرمز.
  const lionBranchIndex = giftVisual.indexOf('if (isGoldenLionGiftName(name))');
  const imageBranchIndex = giftVisual.indexOf('if (imageUrl)');
  assert.ok(lionBranchIndex > -1 && imageBranchIndex > lionBranchIndex, 'فرع الأسد يجب أن يسبق الصورة/الرمز');
  // القائمة والسجل كلاهما يستخدم GiftVisual، والربط بالاسم لا بالترتيب.
  assert.equal(sheet.includes("import GiftVisual, { getGiftDisplayName } from '@/components/gifts/GiftVisual';"), true);
  assert.equal((sheet.match(/<GiftVisual/g) ?? []).length, 3, 'GiftVisual يجب أن يُستخدم في القائمة والسجل والهدية المميزة');
  assert.equal(sheet.includes('variant="catalog"'), true);
  assert.equal(sheet.includes('variant="history"'), true);
  assert.equal(sheet.includes('name={gift.name}'), true);
  assert.equal(sheet.includes('name={gift?.name}'), true);
  // حاوية السجل شفافة بلا أصناف صندوق/إطار/خلفية/زوايا/ظل.
  assert.equal(sheet.includes('<div className="shrink-0 bg-transparent">'), true);
  for (const oldBox of ['h-8 w-8 rounded-md', 'rounded-md bg-[#151517]', 'border border-[#2A2A2E]', 'rounded-md object-cover']) {
    assert.equal(sheet.includes(oldBox), false, `صندوق قديم حول هدية السجل: ${oldBox}`);
  }
  // GiftVisual نفسه لا يضيف خلفية أو إطاراً أو زوايا أو ظلاً.
  assert.equal(giftVisual.includes('bg-transparent'), true);
  for (const forbidden of ['rounded-', 'border-', 'shadow-', 'bg-[#', 'focus:']) {
    assert.equal(giftVisual.includes(forbidden), false, `تنسيق إطار/خلفية داخل GiftVisual: ${forbidden}`);
  }
  // SignedImage الحالية بقيت كما هي، وfetchReceivedGifts لم تتغير (الترتيب/pagination).
  assert.equal(signedMedia.includes('export function SignedImage'), true);
  assert.equal(giftsLib.includes('export const GIFT_PAGE_SIZE = 20;'), true);
  assert.match(giftsLib, /\.order\('created_at', \{ ascending: false \}\)\s*\.range\(from, from \+ pageSize\)/);
  assert.equal(sheet.includes('const next = await fetchReceivedGifts({ userId, page: page + 1 });'), true);
  assert.equal(sheet.includes("setItems(prev => [...prev, ...next.items]);"), true);
  // معلومات صف السجل باقية: المرسل، الاسم والنقاط، التاريخ، وزر التحميل.
  assert.equal(sheet.includes("{sender ? displayName(sender) : t('gifts.sender')}"), true);
  assert.equal(sheet.includes("{gift ? `${getGiftDisplayName(gift.name)} · ${t('gifts.pointsLabel', { count: gift.popularity_points })}` : t('gifts.gift')}"), true);
  assert.equal(sheet.includes('{formatDate(item.created_at)}'), true);
  assert.equal(sheet.includes("{loadingMore ? t('common.loading') : t('gifts.loadMore')}"), true);
  // نافذة السجل العامة وخلفيتها باقيتان.
  assert.equal(sheet.includes('bg-[#121214] overflow-hidden flex flex-col shadow-2xl'), true);
});

const earnFreeBtn = read('./components/EarnFreeAdButton.tsx');

test('PR #312: منع إهداء النفس (المالك) واختيار الهدية الأعلى قيمة وأنيميشن مستقل وتوحيد الأزرار', () => {
  assert.equal(sheet.includes('const isOwner = userId === currentUserId;'), true);
  assert.equal(sheet.includes('if (isOwner) return;'), true);
  assert.match(sheet, /const handleSend = async \(\) => \{\s*\n\s*if \(isOwner\) return;/);
  assert.equal(sheet.includes('if (!isOwner) await fetchCatalog();'), true);
  assert.match(sheet, /const fetchCatalog = async \(\) => \{\s*\n\s*if \(isOwner\) return;/);
  assert.equal(sheet.includes('{!isOwner && ('), true);
  assert.match(giftsLib, /if \(senderId && recipientId && senderId === recipientId\)/);
  assert.match(giftsLib, /\.order\('popularity_points', \{ ascending: false \}\)/);
  assert.match(giftsLib, /\.order\('created_at', \{ ascending: false \}\)/);
  assert.match(giftsLib, /\.order\('id', \{ ascending: false \}\)/);
  assert.match(giftsLib, /\.limit\(1\)/);
  assert.match(giftsLib, /\.from\('gifts'\)\s*\n\s*\.select\('id, name, image_url'\)/);
  const featuredStart = giftsLib.indexOf('export async function fetchFeaturedReceivedGift');
  const featuredEnd = giftsLib.indexOf('export async function sendGift');
  const featuredBlock = giftsLib.slice(featuredStart, featuredEnd);
  assert.equal(featuredBlock.includes('sender'), false, 'الهدية المميزة تقرأ بيانات مرسل');
  assert.equal(sheet.includes('data-featured-popularity-gift'), true);
  assert.equal(sheet.includes('data-gift-id={featuredGift.gift?.id ?? featuredGift.gift_id}'), true);
  assert.equal(sheet.includes("left: '50%'"), true);
  assert.equal(sheet.includes("top: '50%'"), true);
  assert.equal(sheet.includes("pointerEvents: 'none'"), true);
  assert.equal(sheet.includes("animation: 'featured-popularity-gift 2200ms ease-out forwards'"), true);
  const featuredStart2 = sheet.indexOf('data-featured-popularity-gift');
  const featuredEnd2 = sheet.indexOf('<style>');
  const featuredSection = sheet.slice(featuredStart2, featuredEnd2);
  assert.equal(featuredSection.includes('<GiftVisual'), true);
  // لا نص: لا عناصر <p>/<span>/<h*> ولا «نقطة» في طبقة الهدية المميزة.
  assert.equal(/<p\b|<span\b|<h[1-6]\b/.test(featuredSection), false, 'عنصر نص في الهدية المميزة');
  assert.equal(sheet.includes('featuredShownRef'), true);
  assert.equal(sheet.includes('featuredShownRef.current = false;'), true);
  assert.match(sheet, /window\.setTimeout\(\(\) => \{\s*\n\s*if \(active\) setFeaturedVisible\(false\);/);
  assert.equal(earnFreeBtn.includes('className?: string;'), true);
  assert.equal(earnFreeBtn.includes('className ??'), true);
  assert.equal(sheet.includes('popularity-action-button'), true);
  assert.equal(sheet.includes('h-11'), true);
  const css = read('../src/index.css');
  assert.match(css, /\.popularity-action-button \{\s*\n\s*height: 44px;/);
});

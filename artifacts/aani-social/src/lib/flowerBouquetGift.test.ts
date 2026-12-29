/**
 * اختبار هدية «باقة ورد» — يقرأ المصدر والترحيل (مكوّنات React + SQL)،
 * بينما السلوك الفعلي للإرسال والخصم والمسار المجاني يُثبت في
 * supabase/tests/aani_flower_bouquet_gift.test.sql على PostgreSQL.
 *
 * يثبت:
 *  1. سجل الهدية في الترحيل: الاسم والسعر 100 والنقاط 200 ونشطة وبلا image_url نصي.
 *  2. الترحيل آمن لإعادة التشغيل (شرط الاسم يمنع التكرار) وإصداره فريد وأحدث.
 *  3. الخانة السادسة بعد الهدايا الخمس الأقل/المساوية سعراً بلا فقدان أي هدية.
 *  4. معاينة الأنيميشن: شفافة، داخل مساحة الخانة، وبلا عناصر معاينة/صندوق أسود.
 *  5. اختيار الهدية يعرض 200 نقطة شعبية في الملخص، والسعر 100 أو «مجانية».
 *  6. المكوّن ينظّف الموارد ويتوقف عند الإخفاء ويحترم prefers-reduced-motion.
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

const migration = read('../supabase/migrations/20280126000000_aani_flower_bouquet_gift.sql');
const sqlTest = read('../supabase/tests/aani_flower_bouquet_gift.test.sql');
const sheet = read('./components/PopularityGiftsSheet.tsx');
const giftVisual = read('./components/gifts/GiftVisual.tsx');
const animation = read('./components/gifts/FlowerBouquetGiftAnimation.tsx');
const giftsLib = read('./lib/gifts.ts');
const migrationFiles = readDir('../supabase/migrations').filter((name) => name.endsWith('.sql'));

const BOUQUET_NAME = 'باقة ورد';

test('الترحيل يضيف «باقة ورد» بالسعر 100 والنقاط 200 ونشطة وبلا image_url نصي', () => {
  assert.equal(migration.includes("values ('باقة ورد', 100, 200, null, true)"), true);
  assert.equal(migration.includes('insert into public.gifts (name, price, popularity_points, image_url, is_active)'), true);
  // لا HTML ولا JavaScript في image_url.
  assert.equal(/<[a-z!][\s\S]*>/i.test(migration.replace(/^--.*$/gm, '')), false, 'وسم HTML داخل الترحيل');
  assert.equal(/(<script|javascript:)/i.test(migration.replace(/^--.*$/gm, '')), false, 'نص script داخل الترحيل');
  // لا تعديل ولا حذف لبيانات الهدايا الموجودة.
  assert.equal(/update\s+public\.gifts/i.test(migration), false, 'الترحيل يعدّل هدايا موجودة');
  assert.equal(/delete\s+from\s+public\.gifts/i.test(migration), false, 'الترحيل يحذف هدايا موجودة');
});

test('الترحيل آمن لإعادة التشغيل ولا يكرر الهدية، وإصداره فريد', () => {
  // شرط واضح بالاسم قبل الإدراج: يُدرج فقط عند انعدام السجل.
  assert.match(migration, /select count\(\*\) into v_count\s+from public\.gifts\s+where name = 'باقة ورد'/);
  assert.match(migration, /if v_count = 0 then\s+insert into public\.gifts/);
  assert.match(migration, /if v_count > 1 then\s+raise exception/);
  // إعادة تطبيق الترحيل في اختبار SQL تثبت وجود سجل واحد فقط.
  assert.equal(sqlTest.includes('expected exactly one باقة ورد after re-applying migration'), true);

  // لا تعارض في رقم الإصدار: 14 رقماً، فريد، وغير مستخدم لترحيل آخر.
  const versions = migrationFiles.map((name) => name.split('_')[0]);
  assert.equal(versions.filter((v) => v === '20280126000000').length, 1);
  assert.equal(versions.every((v) => /^[0-9]{14}$/.test(v)), true);
});

test('الكتالوج يرتّب حسب السعر ثم الإنشاء، و«باقة ورد» في الخانة السادسة بلا فقدان هدية', () => {
  // المصدر الحقيقي: قاعدة البيانات بترتيب السعر تصاعدياً ثم الأقدم إنشاءً.
  assert.match(giftsLib, /\.order\('price', \{ ascending: true \}\)\s*\.order\('created_at', \{ ascending: true \}\)/);

  // محاكاة كتالوج الإنتاج: الخمس السابقة أقدم إنشاءً، ثم باقة ورد، ثم الأسد الذهبي.
  const catalog = [
    { name: 'وردة', price: 5, popularity_points: 10, created_at: '2026-11-24T18:14:06Z' },
    { name: 'قلب', price: 10, popularity_points: 20, created_at: '2026-11-24T18:14:06Z' },
    { name: 'تاج', price: 25, popularity_points: 30, created_at: '2026-11-24T18:14:06Z' },
    { name: 'جوهرة', price: 50, popularity_points: 40, created_at: '2026-11-24T18:14:06Z' },
    { name: 'تاج ذهبي', price: 100, popularity_points: 50, created_at: '2026-11-24T18:14:06Z' },
    { name: BOUQUET_NAME, price: 100, popularity_points: 200, created_at: '2028-01-26T00:00:00Z' },
    { name: 'الأسد الذهبي', price: 100, popularity_points: 200, created_at: '2028-01-27T00:00:00Z' },
  ];
  const ordered = [...catalog].sort(
    (a, b) => a.price - b.price || a.created_at.localeCompare(b.created_at),
  );
  const slots = Array.from({ length: 7 }, (_, index) => ordered[index] ?? null);

  assert.equal(slots.filter((slot) => slot !== null).length, 7, 'اختفاء هدية من الخانات');
  assert.equal(slots[5]?.name, BOUQUET_NAME, 'الخانة السادسة ليست باقة ورد');
  assert.equal(slots[6]?.name, 'الأسد الذهبي', 'الخانة السابعة ليست الأسد الذهبي');
  assert.deepEqual(
    slots.slice(0, 5).map((slot) => slot?.name),
    ['وردة', 'قلب', 'تاج', 'جوهرة', 'تاج ذهبي'],
    'ترتيب الهدايا الخمس تغيّر',
  );
  // النافذة تبني سبع خانات من الكتالوج كما هو (بلا عنصر ثابت منفصل).
  assert.equal(sheet.includes('const GIFT_SLOT_COUNT = 7;'), true);
  assert.equal(sheet.includes('Array.from({ length: GIFT_SLOT_COUNT }, (_, index) => catalog[index] ?? null)'), true);
  // «باقة ورد» تُربط من سجل الكتالوج بالاسم لا برمز ثابت أو ترتيب أو صورة.
  assert.equal(giftVisual.includes("export const FLOWER_BOUQUET_GIFT_NAME = 'باقة ورد';"), true);
  assert.equal(giftVisual.includes('isFlowerBouquetGiftName(name)'), true);
  assert.equal(sheet.includes("import GiftVisual, { getGiftDisplayName } from '@/components/gifts/GiftVisual';"), true);
  assert.equal(sheet.includes('getGiftDisplayName(gift.name)'), true);
  // اختبار SQL يثبت الخانة السادسة على القاعدة الحقيقية.
  assert.equal(sqlTest.includes("if v_ordered[6] <> 'باقة ورد' then"), true);
});

test('معاينة الباقة المتحركة في الخانة: شفافة، محصورة، وبلا عناصر معاينة أو صندوق أسود', () => {
  // GiftVisual يربط باقة ورد بمكوّن الرسم ويعرض الصورة/الرمز لبقيتها.
  assert.equal(giftVisual.includes("import FlowerBouquetGiftAnimation from '@/components/gifts/FlowerBouquetGiftAnimation';"), true);
  assert.match(giftVisual, /<FlowerBouquetGiftAnimation[\s\S]{0,220}active=\{active\}[\s\S]{0,120}replayKey=/);
  assert.equal(giftVisual.includes('{giftEmoji(name)}'), true);
  // الشبكة تستخدم المكوّن المشترك لتمرير المعاينة الحقيقية للباقة.
  assert.equal(sheet.includes('<GiftVisual'), true);
  assert.equal(sheet.includes('active={open}'), true);
  assert.equal(sheet.includes("replayKey={selected ? 'selected' : 'idle'}"), true);
  assert.equal(sheet.includes('FlowerBouquetGiftAnimation'), false, 'ربط الباقة يجب أن يبقى مركزياً في GiftVisual');
  // حاوية المعاينة بلا خلفية داكنة وتحصر الرسم داخل حدود الخانة.
  // معاينة كبيرة ومرنة (حتى 96px) تُظهر تفاصيل الزهور والفيونكة دون تجاوز الخانة.
  assert.match(sheet, /shrink-0 flex h-\[84px\] w-full items-center justify-center overflow-hidden bg-transparent/);
  assert.equal(sheet.includes('overflow-hidden'), true);

  // المكوّن: Canvas شفاف (alpha: true) مع مسح كامل بدل تعبئة سوداء.
  assert.equal(animation.includes("getContext('2d', { alpha: true })"), true);
  assert.equal(animation.includes('ctx.clearRect(0, 0, state.w, state.h)'), true);
  assert.equal(animation.includes("'#000000'"), false, 'خلفية سوداء داخل المكوّن');
  assert.equal(animation.includes("style={{ background: 'transparent' }}"), true);
  assert.equal(animation.includes('block h-full w-full'), true);
  assert.equal(animation.includes('window.innerWidth'), false, 'قياس من نافذة المتصفح بدل الخانة');
  assert.equal(animation.includes('window.innerHeight'), false, 'قياس من نافذة المتصفح بدل الخانة');
  assert.equal(animation.includes('ResizeObserver'), true);
  assert.match(animation, /state\.scale = Math\.min\(state\.w \/ VIEW_WIDTH, state\.h \/ VIEW_HEIGHT\) \* 0\.92;/);
  assert.equal(animation.includes('state.oy = state.h * 0.5;'), true, 'التوسيط الرأسي');

  // بلا صفحة HTML أو iframe أو document.write أو Tailwind/خطوط خارجية.
  for (const forbidden of ['document.write', '<iframe', 'cdn.tailwindcss.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'DOCTYPE', 'replayBtn', 'copyCodeBtn', 'saveBtn', 'copyToast', 'باقة الأقحوان التفاعلية']) {
    assert.equal(animation.includes(forbidden), false, `عنصر معاينة غير مطلوب: ${forbidden}`);
  }
  // عناصر المصدر الجوهرية محفوظة: 12 زهرة، السيقان والأوراق، الفيونكة، البتلات، الغبار، النجوم.
  const flowerRows = animation.slice(
    animation.indexOf('const FLOWERS: FlowerConfig[] = ['),
    animation.indexOf('const FEET = ['),
  );
  assert.equal((flowerRows.match(/\{ x:/g) ?? []).length, 12, 'عدد الزهور ليس 12');
  for (const part of ['LEAVES', 'EXTRA_STEMS', 'drawSatinBow', 'driftingPetals', 'dustMotes', 'sparkles', 'drawPetal', 'drawStar']) {
    assert.equal(animation.includes(part), true, `عنصر مفقود من الرسم: ${part}`);
  }
});

test('اختيار «باقة ورد» يعرض 200 نقطة شعبية، و100 عملة أو «مجانية» حسب الصلاحية', () => {
  // الملخص يعرض نقاط الهدية من سجلها (200 للمستلم) واسمها.
  assert.equal(sheet.includes("{t('gifts.pointsForRecipient', { count: selectedGift.popularity_points })}"), true);
  assert.equal(sheet.includes('{getGiftDisplayName(selectedGift.name)}'), true);

  // السعر من سجل الكتالوج مع العملة الذهبية للمستخدم العادي.
  assert.match(sheet, /freeGiftAccess \? t\('gifts\.free'\) : \(<><GoldCoin size=\{12\} \/><span>\{gift\.price\}<\/span><\/>\)/);
  // صاحب صلاحية الهدايا المجانية يرى «مجانية» دون تغيير قواعد الصلاحيات.
  assert.equal(sheet.includes("supabase.rpc('aani_can_send_gifts_free')"), true);
  assert.equal(sheet.includes('setFreeGiftAccess(false)'), true);
  assert.equal(sheet.includes('const unaffordable = freeGiftAccess ? false : gift.price > balance;'), true);
  assert.match(sheet, /freeGiftAccess \? t\('gifts\.free'\) : \(<>\{t\('gifts\.price'\)\} \{selectedGift\.price\}<GoldCoin size=\{13\} \/><\/>\)/);

  // الاختيار/إلغاء الاختيار وملخص الهدية وزر الإرسال ومسار الإرسال الحالي كما هي.
  assert.equal(sheet.includes('setSelectedGift(prev => (prev?.id === gift.id ? null : gift));'), true);
  assert.equal(sheet.includes('await sendGift('), true);
  assert.equal(sheet.includes('disabled={!selectedGift || sending || (!freeGiftAccess && selectedGift.price > balance)}'), true);
  // لا منح صلاحية مجانية من الواجهة بمجرد اختيار الهدية.
  assert.equal(/aani_admin_grant_permission|setFreeGiftAccess\(true\)/.test(sheet), false);

  // اختبار SQL يثبت خصم 100 وprice_paid=100 و+200 نقطة، والمسار المجاني بلا خصم.
  assert.equal(sqlTest.includes("if (v_res->>'price_paid')::integer <> 100 then"), true);
  assert.equal(sqlTest.includes("if (v_res->>'popularity_points')::integer <> 200 then"), true);
  assert.equal(sqlTest.includes('v_after <> v_before - 100'), true);
  assert.equal(sqlTest.includes("if (v_res->>'price_paid')::integer <> 0 then"), true);
  assert.equal(sqlTest.includes('if v_after is distinct from v_before then'), true);
  // لا قيم سعر يرسلها العميل ضمن مسار الإرسال (sendGift يرسل معرّف الهدية وحده).
  assert.equal(/sendGift\([^)]*price/.test(sheet), false, 'قيم سعر من العميل في الواجهة');
});

test('المكوّن ينظف الموارد ويتوقف عند الإخفاء ويحترم prefers-reduced-motion', () => {
  assert.equal(animation.includes("matchMedia('(prefers-reduced-motion: reduce)')"), true);
  assert.equal(animation.includes('IntersectionObserver'), true);
  assert.equal(animation.includes("doc.addEventListener('visibilitychange', onVisibilityChange)"), true);
  assert.equal(animation.includes('cancelAnimationFrame(rafId)'), true);
  assert.equal(animation.includes('resizeObserver?.disconnect()'), true);
  assert.equal(animation.includes('intersectionObserver?.disconnect()'), true);
  assert.equal(animation.includes("win.removeEventListener('resize', resize)"), true);
  assert.equal(animation.includes("doc.removeEventListener('visibilitychange', onVisibilityChange)"), true);
  assert.equal(animation.includes("canvas.removeEventListener('pointermove', onPointerMove)"), true);
  assert.equal(animation.includes("canvas.removeEventListener('pointerleave', onPointerLeave)"), true);
  assert.equal(animation.includes("motionQuery.removeEventListener('change', onMotionPreferenceChange)"), true);
  assert.equal(animation.includes('if (!active) return undefined;'), true);
  assert.equal(animation.includes('reducedMotion'), true);
  // الظهور التدريجي وإعادة التشغيل محفوظان.
  assert.equal(animation.includes('revealDuration: 2.4'), true);
  assert.equal(animation.includes('triggerBursts'), true);
  assert.equal(animation.includes('replayKey'), true);
});

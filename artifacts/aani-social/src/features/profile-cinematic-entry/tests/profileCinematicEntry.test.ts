/**
 * عقد وحدة Profile Cinematic Entry (وحدة مستقلة).
 *
 * يثبت من المصادر الفعلية:
 *   - الاستحقاق Boolean فقط من الخادم، وأي فشل/غياب جلسة = false (لا حركة).
 *   - المنح والسحب يمرّان عبر RPC مستقلة، والرفض لا يُدّعى نجاحاً.
 *   - الحركة تُثبَّت مرة واحدة (لا تُعاد على تحديث البيانات).
 *   - التوقيت في service.ts يطابق متغيّرات CSS بالحرف.
 *   - الكلاس الموحّد .profile-info-reveal يستخدم نفس animation-delay ونفس
 *     animation-duration لكل المعلومات والاسم والشارة.
 *   - الحركة تستخدم transform وopacity وclip-path وstroke-dashoffset فقط،
 *     ولا تُنفَّذ إلا داخل الجذر المستحق.
 *   - الصفحة لا تحمل تفاصيل الحركة، والوحدة لا تستورد الصفحة (استقلال كامل).
 *   - احترام prefers-reduced-motion.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  CINEMATIC_ENTRY_DURATIONS,
  CINEMATIC_ENTRY_RPC,
  CINEMATIC_ENTRY_TIMELINE,
  fetchCinematicEntryEligibility,
  grantCinematicEntry,
  latchEligibility,
  parseEligibility,
  revokeCinematicEntry,
  toEligibilityState,
} from '../service';
import type { CinematicEntryClient } from '../types';

const MODULE_DIR = new URL('../', import.meta.url);
const MODULE_CSS = readFileSync(new URL('./profileCinematicEntry.css', MODULE_DIR), 'utf8');
const MODULE_TSX = readFileSync(new URL('./ProfileCinematicEntry.tsx', MODULE_DIR), 'utf8');
const MODULE_SERVICE = readFileSync(new URL('./service.ts', MODULE_DIR), 'utf8');
const MODULE_TYPES = readFileSync(new URL('./types.ts', MODULE_DIR), 'utf8');
const PROFILE_PAGE = readFileSync(new URL('../../../pages/ProfilePage.tsx', import.meta.url), 'utf8');
const PROFILE_CSS = readFileSync(new URL('../../../pages/ProfilePage.css', import.meta.url), 'utf8');

const CSS_NO_COMMENTS = MODULE_CSS.replace(/\/\*[\s\S]*?\*\//g, '');

function fakeClient(
  handler: (name: string, params?: Record<string, unknown>) => unknown,
  configured = true,
): CinematicEntryClient {
  return {
    configured,
    rpc: (name, params) => Promise.resolve({ data: handler(name, params), error: null }),
  };
}

test('الاستحقاق Boolean فقط: true حرفياً وإلا false', () => {
  assert.equal(parseEligibility(true), true);
  for (const other of [false, null, undefined, 'true', 1, {}, []]) {
    assert.equal(parseEligibility(other), false, `قيمة غير منطقية: ${String(other)}`);
  }
  assert.equal(toEligibilityState(true, false), 'granted');
  assert.equal(toEligibilityState(false, false), 'denied');
  assert.equal(toEligibilityState(true, true), 'denied', 'الفشل = لا حركة حتى لو وصلت قيمة');
});

test('أول نتيجة مؤكَّدة تُثبَّت فلا تتكرر الحركة عند تحديث البيانات', () => {
  assert.equal(latchEligibility('granted', 'denied'), 'granted');
  assert.equal(latchEligibility('denied', 'granted'), 'denied');
  assert.equal(latchEligibility('unknown', 'granted'), 'granted');
  assert.equal(latchEligibility('unknown', 'denied'), 'denied');
});

test('قراءة الاستحقاق: تعيد Boolean فقط، وأي فشل أو غياب إعداد = false', async () => {
  const granted = await fetchCinematicEntryEligibility(
    'user-1',
    fakeClient(name => {
      assert.equal(name, CINEMATIC_ENTRY_RPC.eligible);
      return true;
    }),
  );
  assert.equal(granted, true);

  const denied = await fetchCinematicEntryEligibility(
    'user-1',
    fakeClient(() => false),
  );
  assert.equal(denied, false);

  const erroring: CinematicEntryClient = {
    configured: true,
    rpc: () => Promise.resolve({ data: true, error: { message: 'boom' } }),
  };
  assert.equal(await fetchCinematicEntryEligibility('user-1', erroring), false);

  const throwing: CinematicEntryClient = {
    configured: true,
    rpc: () => {
      throw new Error('network');
    },
  };
  assert.equal(await fetchCinematicEntryEligibility('user-1', throwing), false);

  const unconfigured: CinematicEntryClient = {
    configured: false,
    rpc: () => Promise.resolve({ data: true, error: null }),
  };
  assert.equal(await fetchCinematicEntryEligibility('user-1', unconfigured), false);
  assert.equal(await fetchCinematicEntryEligibility('', fakeClient(() => true)), false);
});

test('المنح والسحب: يمرّان عبر RPC مستقلة والرفض لا يُدّعى نجاحاً', async () => {
  let grantedWith: Record<string, unknown> | undefined;
  const ok = await grantCinematicEntry('user-2', 'سبب', fakeClient((name, params) => {
    assert.equal(name, CINEMATIC_ENTRY_RPC.grant);
    grantedWith = params;
    return { ok: true, userId: 'user-2', granted: true };
  }));
  assert.deepEqual(ok, { ok: true });
  assert.equal(grantedWith?.p_user_id, 'user-2');
  assert.equal(grantedWith?.p_reason, 'سبب');

  const refused = await grantCinematicEntry('user-2', 'سبب', fakeClient(() => ({
    ok: false,
    error: 'لا تملك صلاحية إدارة الأدوار',
  })));
  assert.deepEqual(refused, { ok: false, error: 'لا تملك صلاحية إدارة الأدوار' });

  const revoked = await revokeCinematicEntry('user-2', 'سبب', fakeClient((name) => {
    assert.equal(name, CINEMATIC_ENTRY_RPC.revoke);
    return { ok: true, userId: 'user-2', granted: false };
  }));
  assert.deepEqual(revoked, { ok: true });

  const missing = await revokeCinematicEntry('user-2', 'سبب', fakeClient(() => ({
    ok: false,
    error: 'لا استحقاق فعّال لهذا الحساب لسحبه.',
  })));
  assert.equal(missing.ok, false);

  const broken = await grantCinematicEntry('user-2', 'سبب', {
    configured: true,
    rpc: () => Promise.resolve({ data: null, error: { message: 'failed' } }),
  });
  assert.equal(broken.ok, false);
});

test('التوقيت في service.ts يطابق متغيّرات CSS بالحرف', () => {
  const cssValue = (name: string): string => {
    const match = new RegExp(`--pce-${name}:\\s*(\\d+)ms`).exec(CSS_NO_COMMENTS);
    assert.ok(match, `المتغيّر --pce-${name} موجود في CSS`);
    return match![1];
  };
  assert.equal(Number(cssValue('logo')), CINEMATIC_ENTRY_TIMELINE.logoDraw);
  assert.equal(Number(cssValue('sep')), CINEMATIC_ENTRY_TIMELINE.separator);
  assert.equal(Number(cssValue('user')), CINEMATIC_ENTRY_TIMELINE.username);
  assert.equal(Number(cssValue('cover')), CINEMATIC_ENTRY_TIMELINE.cover);
  assert.equal(Number(cssValue('avatar')), CINEMATIC_ENTRY_TIMELINE.avatar);
  assert.equal(Number(cssValue('media')), CINEMATIC_ENTRY_TIMELINE.mediaFade);
  assert.equal(Number(cssValue('details')), CINEMATIC_ENTRY_TIMELINE.details);
  assert.equal(Number(cssValue('highlights')), CINEMATIC_ENTRY_TIMELINE.highlights);
  assert.equal(Number(cssValue('hl-fade')), CINEMATIC_ENTRY_TIMELINE.highlightsFade);
  assert.equal(Number(cssValue('page')), CINEMATIC_ENTRY_TIMELINE.page);
  assert.equal(Number(cssValue('total')), CINEMATIC_ENTRY_TIMELINE.total);

  assert.equal(Number(cssValue('logo-dur')), CINEMATIC_ENTRY_DURATIONS.logoDraw);
  assert.equal(Number(cssValue('sep-dur')), CINEMATIC_ENTRY_DURATIONS.separator);
  assert.equal(Number(cssValue('user-dur')), CINEMATIC_ENTRY_DURATIONS.username);
  assert.equal(Number(cssValue('cover-dur')), CINEMATIC_ENTRY_DURATIONS.cover);
  assert.equal(Number(cssValue('avatar-dur')), CINEMATIC_ENTRY_DURATIONS.avatar);
  assert.equal(Number(cssValue('media-dur')), CINEMATIC_ENTRY_DURATIONS.mediaFade);
  assert.equal(Number(cssValue('details-dur')), CINEMATIC_ENTRY_DURATIONS.details);
  assert.equal(Number(cssValue('highlights-dur')), CINEMATIC_ENTRY_DURATIONS.highlights);
  assert.equal(Number(cssValue('hl-fade-dur')), CINEMATIC_ENTRY_DURATIONS.highlightsFade);
  assert.equal(Number(cssValue('page-dur')), CINEMATIC_ENTRY_DURATIONS.page);

  // المراحل مرتّبة زمنياً كما في المتطلبات.
  assert.ok(CINEMATIC_ENTRY_TIMELINE.logoDraw < CINEMATIC_ENTRY_TIMELINE.separator);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.separator < CINEMATIC_ENTRY_TIMELINE.username);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.cover < CINEMATIC_ENTRY_TIMELINE.mediaFade);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.mediaFade < CINEMATIC_ENTRY_TIMELINE.details);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.details < CINEMATIC_ENTRY_TIMELINE.highlights);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.highlights < CINEMATIC_ENTRY_TIMELINE.highlightsFade);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.highlightsFade < CINEMATIC_ENTRY_TIMELINE.page);
  assert.ok(CINEMATIC_ENTRY_TIMELINE.total >= CINEMATIC_ENTRY_TIMELINE.page + CINEMATIC_ENTRY_DURATIONS.page);
});

test('الكلاس الموحّد .profile-info-reveal: تأخير ومدة واحدان للاسم والشارة وكل المعلومات', () => {
  const rules = Array.from(
    CSS_NO_COMMENTS.matchAll(/([^{}]+)\{([^{}]*)\}/g),
  ).filter(match => match[1].includes('.profile-info-reveal'));
  assert.ok(rules.length > 0, 'قواعد .profile-info-reveal موجودة');

  const timed = rules
    .map(match => match[2])
    .filter(body => /animation\s*:\s*pce-info-reveal/.test(body));
  assert.ok(timed.length >= 1, 'للكلاس قاعدة حركة');
  for (const body of timed) {
    assert.match(body, /var\(--pce-details-dur\)/, 'نفس مدة المرحلة الثالثة');
    assert.match(body, /var\(--pce-details\)/, 'نفس لحظة البدء');
    assert.match(body, /animation:\s*pce-info-reveal/, 'نفس الإطار المفتاحي');
    assert.match(body, /both/, 'حالة نهائية ثابتة بلا تكرار');
  }
  // كل قاعدة تحمل .profile-info-reveal تحت الجذر المستحق وحده.
  for (const match of rules) {
    const selector = match[1].trim();
    if (selector === '.profile-info-reveal') continue;
    assert.match(selector, /^\[data-profile-cinematic-root='active'\] /, `مقيَّدة بالجذر: ${selector}`);
  }
});

test('الحركة بـ transform وopacity وclip-path وstroke-dashoffset فقط، ومرة واحدة', () => {
  const keyframes = Array.from(CSS_NO_COMMENTS.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?)\n\}/g));
  assert.ok(keyframes.length >= 6, 'الإطارات المفتاحية الخمسة موجودة');
  const allowed = new Set(['opacity', 'transform', 'clip-path', 'stroke-dashoffset']);
  for (const [, body] of keyframes) {
    for (const declaration of Array.from(body.matchAll(/([a-z-]+)\s*:\s*([^;]+);/g))) {
      assert.ok(allowed.has(declaration[1]), `خاصية غير مسموحة في الحركة: ${declaration[1]}`);
    }
  }
  for (const forbidden of ['Typewriter', 'float', 'translateY(-100%)']) {
    assert.equal(CSS_NO_COMMENTS.includes(forbidden), false, `لا ${forbidden}`);
  }
  // لا تكرار: لا animation-iteration-count غير 1 ولا infinite.
  assert.equal(/infinite/.test(CSS_NO_COMMENTS), false, 'الحركة تعمل مرة واحدة');
  assert.equal(/animation-iteration-count/.test(CSS_NO_COMMENTS), false);
});

test('احترام prefers-reduced-motion يلغي كل حركة الوحدة', () => {
  const media = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(CSS_NO_COMMENTS);
  assert.ok(media, 'كتلة prefers-reduced-motion موجودة');
  const body = media![1];
  for (const selector of [
    '.profile-header-logo path',
    '.profile-header-identity-separator',
    '.profile-header-username',
    '.profile-highlights-title',
    '.profile-story-ring img',
    '.profile-info-reveal',
    '.profile-page-reveal',
    '.pce-draw',
  ]) {
    assert.ok(body.includes(selector), `يشمل ${selector}`);
  }
  assert.match(body, /animation:\s*none/);
  assert.match(MODULE_TSX, /prefersReducedMotion\(\)/, 'الخطاف يقرأ تفضيل تقليل الحركة أيضاً');
});

test('الوحدة مستقلة: الصفحة لا تحمل تفاصيل الحركة والوحدة لا تستورد الصفحة', () => {
  // الصفحة تستورد الوحدة من مدخلها وحده.
  assert.match(
    PROFILE_PAGE,
    /import ProfileCinematicEntry, \{ useProfileCinematicEntry \} from '@\/features\/profile-cinematic-entry\/ProfileCinematicEntry';/,
  );
  // نقط الربط الضرورية فقط: جذر الاستحقاق، الكلاسات الموحّدة، وطبقة الرسم.
  assert.match(PROFILE_PAGE, /data-profile-cinematic-root=\{cinematicEntry\.active \? 'active' : undefined\}/);
  assert.match(PROFILE_PAGE, /<ProfileCinematicEntry active=\{cinematicEntry\.active\} \/>/);
  assert.match(PROFILE_PAGE, /const cinematicEntry = useProfileCinematicEntry\(activeUserId\);/);
  assert.ok(
    PROFILE_PAGE.includes('user-identity-name-row w-fit min-w-0 max-w-full items-center gap-1 profile-info-reveal'),
    'الاسم: تسلسل مرجع الملف الشخصي (مسافة 4px) كما هو والكلاس في نهايته',
  );
  assert.ok(PROFILE_PAGE.includes('user-identity-badge profile-info-reveal'), 'شارة التوثيق');
  assert.ok(PROFILE_PAGE.includes('mb-4 flex items-center justify-between profile-info-reveal'), 'الإحصاءات');
  assert.ok(PROFILE_PAGE.includes('id="bioSection" className="mb-3 mt-2 profile-info-reveal"'), 'السيرة');
  assert.ok(PROFILE_PAGE.includes('profile-public-meta profile-info-reveal'), 'الموقع/الوظيفة/الميلاد/الروابط');
  assert.ok(PROFILE_PAGE.includes('profile-highlights-reveal'), 'أبرز القصص');
  assert.ok(PROFILE_PAGE.includes('profile-page-reveal'), 'بقية الصفحة');

  // لا توقيت ولا خصائص حركة في الصفحة نفسها.
  for (const forbidden of ['@keyframes', 'translateX', 'stroke-dashoffset', 'animationDelay', 'animationDuration', 'clip-path']) {
    assert.equal(PROFILE_PAGE.includes(forbidden), false, `الصفحة بلا «${forbidden}»`);
  }

  // الوحدة لا تستورد الصفحة ولا أي وحدة أخرى من التطبيق غير عميل Supabase.
  for (const source of [MODULE_TSX, MODULE_SERVICE, MODULE_TYPES]) {
    assert.equal(/from ['"]@\/pages\//.test(source), false, 'لا استيراد للصفحة');
    assert.equal(/from ['"]\.\.\/\.\./.test(source), false, 'لا استيراد لوحدات أخرى');
  }
  assert.equal(/from ['"]@\//.test(MODULE_TSX), false, 'المكوّن بلا استيرادات خارجية');
  assert.equal(/from ['"]@\//.test(MODULE_SERVICE), true);
  assert.match(MODULE_SERVICE, /from '@\/lib\/supabase';/, 'عميل Supabase وحده');
});

test('ShellBottomNav في المرحلة الخامسة داخل صفحة الملف وحدها بلا تغيير تصميمه', () => {
  // الشريط خارج جذر الصفحة (يعيش في Shell)، فيُوسم من الوحدة نفسها بسمة
  // مستقلة تُرفع بعد انتهاء الحركة، وحركته opacity وحدها (لا transform).
  assert.match(MODULE_TSX, /const BOTTOM_NAV_SELECTOR = 'nav\.mobile-nav';/);
  assert.match(MODULE_TSX, /const BOTTOM_NAV_ATTR = 'data-profile-cinematic-nav';/);
  assert.match(MODULE_TSX, /markProfileBottomNav\(true\)/, 'الوسم يُضاف عند بدء الحركة المستحقة');
  assert.match(MODULE_TSX, /markProfileBottomNav\(false\)/, 'الوسم يُرفع بعد انتهاء الحركة وعند الإزالة');
  assert.match(MODULE_TSX, /CINEMATIC_ENTRY_TIMELINE\.total \+ BOTTOM_NAV_SETTLE_MS/);

  // المرحلة الخامسة نفسها: نفس التأخير ونفس المدة ونفس الإطار المفتاحي.
  const pageDuration = Number(CSS_NO_COMMENTS.match(/--pce-page-dur:\s*(\d+)ms/)![1]);
  const pageDelay = Number(CSS_NO_COMMENTS.match(/--pce-page:\s*(\d+)ms/)![1]);
  assert.equal(pageDelay, CINEMATIC_ENTRY_TIMELINE.page, 'الشريط في المرحلة الخامسة (3500ms)');
  assert.equal(pageDuration, CINEMATIC_ENTRY_DURATIONS.page, 'مدة fade-in السريعة 300ms');

  const navRules = Array.from(
    CSS_NO_COMMENTS.matchAll(/\[data-profile-cinematic-nav='active'\]\s*\{([^}]*)\}/g),
  ).map(match => match[1]);
  const navAnimation = navRules.find(body => /animation\s*:/.test(body));
  assert.ok(navAnimation, 'قاعدة حركة شريط التنقل موجودة');
  assert.match(navAnimation!, /animation:\s*pce-fade-in/);
  assert.match(navAnimation!, /var\(--pce-page-dur\)/);
  assert.match(navAnimation!, /var\(--pce-page\)/);
  assert.match(navAnimation!, /both/);
  assert.equal(/transform|width|height|position|padding|margin/.test(navAnimation!), false,
    'لا تغيير في تصميم الشريط أو قياسه أو موضعه');

  // التأخير متاح للشريط أيضاً (المتغيّرات على السمة المستقلة، لا على الصفحة).
  assert.match(CSS_NO_COMMENTS, /\[data-profile-cinematic-root='active'\],\s*\n\s*\[data-profile-cinematic-nav='active'\]\s*\{[\s\S]*?--pce-page:\s*\d+ms/);

  // لا حركة على الشريط في بقية الصفحات: القاعدة معلّقة بسمة الوحدة وحدها، ولا
  // تعديل على ShellBottomNav أو Shell لإضافة كلاس أو حركة.
  assert.equal(/mobile-nav[^{]*\{[^}]*animation/.test(CSS_NO_COMMENTS.replace(navAnimation!, '')), false);
  assert.equal(/\.mobile-nav/.test(CSS_NO_COMMENTS), false, 'لا استهداف مباشر لكلاس الشريط');
  // تقليل الحركة يشمله أيضاً.
  const media = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(CSS_NO_COMMENTS);
  assert.ok(media && media[1].includes("[data-profile-cinematic-nav='active']"), 'الشريط داخل تقليل الحركة');
});

test('منطق الرسم في طبقة منفصلة: لا يضيف عنصراً في التدفق ولا يعيد تشغيل الحركة', () => {
  assert.match(MODULE_TSX, /data-pce-overlay="true"/, 'طبقة الرسم موسومة');
  assert.match(MODULE_TSX, /pathLength=\{1\}/, 'رسم الحدود بـstroke-dashoffset عبر pathLength');
  assert.match(MODULE_CSS, /\.pce-layer\s*\{[\s\S]*?position:\s*fixed/, 'الطبقة مثبَّتة لا تدفع شيئاً');
  assert.match(MODULE_CSS, /\.pce-layer\s*\{[\s\S]*?pointer-events:\s*none/, 'لا تحجب نقرة ولا تمريراً');
  assert.match(MODULE_TSX, /CINEMATIC_ENTRY_TIMELINE\.total/, 'تُزال الطبقة بعد انتهاء الحركة');
  // نظام إحداثيات واحد: القياس نسبةً إلى مستطيل الطبقة نفسه (لا النافذة)، بلا
  // تعويض scrollY ولا transform ولا viewBox يخلط مقياس النافذة بمقياس الطبقة.
  assert.match(MODULE_TSX, /layer\.getBoundingClientRect\(\)/, 'أصل الإحداثيات هو مستطيل الطبقة');
  assert.match(MODULE_TSX, /rect\.top - origin\.top/, 'الإحداثيات نسبية إلى الطبقة');
  assert.match(MODULE_TSX, /coverContainer\?\.querySelector<HTMLElement>\('img'\)/, 'الغلاف الفعلي (img) هو المرجع');
  assert.equal(/window\.scrollY|translate3d|scrollOffset/.test(MODULE_TSX), false, 'لا تعويض بتمرير النافذة');
  assert.equal(/viewBox=/.test(MODULE_TSX), false, 'لا viewBox يخلط مقياس النافذة بالطبقة');
  // الخطاف يقرأ الاستحقاق مرة واحدة لكل حساب (latch) ولا يعيد التشغيل.
  assert.match(MODULE_TSX, /latchEligibility\(currentEligibility,/);
  assert.match(MODULE_TSX, /if \(!profileUserId \|\| eligibility !== 'unknown'\) return;/);
});

test('عنوان «أبرز القصص» يستخدم كشف المعلومات (profile-info-reveal) لا pce-username', () => {
  // لا قاعدة حركة مستقلة لـ .profile-highlights-title بعد الآن: العنوان يشارك
  // .profile-info-reveal timing (مرحلة التفاصيل) rather than pce-username.
  const independentRule = /\[data-profile-cinematic-root='active'\] \.profile-highlights-title\s*\{[^}]*\}/
    .exec(CSS_NO_COMMENTS);
  assert.equal(independentRule, null, 'لا حركة مستقلة pce-username على العنوان');

  // العنوان يحمل .profile-info-reveal في الصفحة، فيرث timing التفاصيل.
  assert.ok(
    PROFILE_PAGE.includes('<h2 className="text-sm font-bold text-[#F7F9F9] profile-highlights-title profile-info-reveal">أبرز القصص</h2>'),
    'العنوان يحمل .profile-info-reveal',
  );

  // قواعد .profile-info-reveal تستخدم --pce-details و --pce-details-dur.
  const rules = Array.from(
    CSS_NO_COMMENTS.matchAll(/([^{}]+)\{([^{}]*)\}/g),
  ).filter(match => match[1].includes('.profile-info-reveal'));
  const timed = rules
    .map(match => match[2])
    .filter(body => /animation\s*:\s*pce-info-reveal/.test(body));
  assert.ok(timed.length >= 1, 'للكلاس قاعدة حركة');
  for (const body of timed) {
    assert.match(body, /var\(--pce-details-dur\)/, 'نفس مدة المرحلة الثالثة');
    assert.match(body, /var\(--pce-details\)/, 'نفس لحظة البدء');
    assert.match(body, /animation:\s*pce-info-reveal/, 'نفس الإطار المفتاحي');
  }

  // التوقيت: التفاصيل after الاسم (لا يسبق الاسم).
  assert.ok(CINEMATIC_ENTRY_TIMELINE.username < CINEMATIC_ENTRY_TIMELINE.details,
    'مرحلة التفاصيل بعد مرحلة الاسم');

  const media = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(CSS_NO_COMMENTS);
  assert.ok(media && media[1].includes('.profile-info-reveal'), 'العنوان داخل تقليل الحركة (عبر .profile-info-reveal)');
});

test('طبقة الرسم أسفل صف الصورة الشخصية وخلفية إطارها سوداء معتمة', () => {
  const layerRule = /\.pce-layer\s*\{([^}]*)\}/.exec(CSS_NO_COMMENTS);
  assert.ok(layerRule, 'قاعدة طبقة الرسم موجودة');
  const layerZ = Number(/z-index:\s*(-?\d+)/.exec(layerRule![1])?.[1]);
  assert.ok(Number.isFinite(layerZ), 'للطبقة z-index صريح');
  assert.ok(layerZ > 0, 'فوق الغلاف (z-index تلقائي)');
  assert.ok(layerZ < 20, 'أسفل حاوية الصورة الشخصية relative z-20');
  assert.ok(
    PROFILE_PAGE.includes('relative z-20 flex items-end justify-between px-4 pb-2'),
    'حاوية صف الصورة الشخصية z-20 كما هي',
  );
  // الاعتماد الحقيقي على ترتيب DOM: مساحة الرأس عليها isolation: isolate فتحصر
  // z-20 داخلها؛ لذلك الطبقة تُركَّب داخلها بعد الغلاف وقبل صف الصورة.
  const stageIndex = PROFILE_PAGE.indexOf('data-rose-stage="true"');
  const layerIndex = PROFILE_PAGE.indexOf('<ProfileCinematicEntry active={cinematicEntry.active} />');
  const rowIndex = PROFILE_PAGE.indexOf('relative z-20 flex items-end justify-between px-4 pb-2');
  assert.ok(stageIndex > 0 && layerIndex > stageIndex, 'طبقة الرسم داخل stacking context مساحة الرأس');
  assert.ok(rowIndex > layerIndex, 'طبقة الرسم قبل صف الصورة الشخصية في DOM (أسفلها)');
  assert.match(PROFILE_CSS, /\.aani-profile-hero\s*\{[^}]*isolation:\s*isolate/, 'مساحة الرأس تحصر الطبقات');
  const ringRule = /\.profile-story-ring\s*\{([^}]*)\}/.exec(PROFILE_CSS);
  assert.ok(ringRule, 'قاعدة إطار الصورة الشخصية موجودة');
  assert.match(ringRule![1], /background-color:\s*#000\b/, 'خلفية الإطار معتمة بالأسود');
  assert.match(ringRule![1], /border-radius:\s*9999px/, 'شكل الإطار كما هو');
  // لا تغيير في هندسة القياس: نصف القطر قطر الإطار كاملاً بلا خصم.
  assert.match(MODULE_TSX, /r=\{Math\.min\(avatar\.width, avatar\.height\) \/ 2\}/);
});

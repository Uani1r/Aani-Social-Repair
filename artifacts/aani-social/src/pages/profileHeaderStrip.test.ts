/**
 * عقد شريط رأس الملف الشخصي (مكوّن الشعار واسم المستخدم داخل الشريط الداكن).
 *
 * يثبت من المصادر الفعلية:
 *   - الكتلة الواحدة بترتيب LTR: شعار AaniBrandLogo الرسمي ثم الفاصل العمودي ثم
 *     اسم المستخدم من cleanUsername(person?.username) — بلا كبسولة ولا خلفية ولا
 *     إطار ولا ظل.
 *   - CSS الكتلة والشعار والفاصل والاسم بالقيم المطلوبة (gap 0 ومسافتان
 *     مستقلتان 3px ثم 8px، الفاصل 1×25 بلون rgba(255,255,255,0.25) بلا انكماش،
 *     الشعار 26px بلا خلفية، الاسم #F1F1F1 وزن 600 تباعد 0.3px ارتفاع سطر 1،
 *     القصّ بـellipsis مع min-width: 0).
 *   - التثبيت الكامل للشريط (fixed أعلى النافذة) وتعويض ارتفاعه في التدفق،
 *     وموضع مؤشر التحديث الخاص بصفحة الملف وحدها — بلا تغيير مواضع الرئيسية
 *     والبحث والريلز ولا منطق التحديث.
 *   - لا يبقى التثبيت القديم للاسم وحده ولا تلوين التمرير `.scrolled` ولا النص
 *     المكرر عبر `::after` ولا أي أثر لـsticky-username-wrapper.
 *   - الشعار هو AaniBrandLogo الرسمي (الرمز الأبيض بلا خلفية سوداء كاملة).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const PROFILE = readFileSync(new URL('./ProfilePage.tsx', import.meta.url), 'utf8');
const PROFILE_CSS = readFileSync(new URL('./ProfilePage.css', import.meta.url), 'utf8');
const SHELL = readFileSync(new URL('../components/shell/Shell.tsx', import.meta.url), 'utf8');
const INDICATOR = readFileSync(new URL('../components/shell/AaniRefreshIndicator.tsx', import.meta.url), 'utf8');
const INDEX_CSS = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const BRAND_LOGO = readFileSync(new URL('../components/AaniBrandLogo.tsx', import.meta.url), 'utf8');

/** جسم قاعدة CSS بسيطة بمحدّدها الحرفي (أول ظهور). */
function cssRule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`${escaped}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}

/** CSS بلا تعليقات: للتحقق من عدم بقاء تصريح قديم لا ذكره في شرح. */
const PROFILE_CSS_DECLARATIONS = PROFILE_CSS.replace(/\/\*[\s\S]*?\*\//g, '');

test('الكتلة داخل الشريط: AaniBrandLogo ثم الفاصل ثم اسم المستخدم بترتيب LTR', () => {
  assert.match(PROFILE, /import AaniBrandLogo from '@\/components\/AaniBrandLogo';/);
  const start = PROFILE.indexOf('<div className="profile-header-identity" dir="ltr">');
  assert.ok(start > 0, 'كتلة الشعار والاسم موجودة داخل الشريط');
  const end = PROFILE.indexOf('</div>', start);
  const block = PROFILE.slice(start, end);
  const logo = block.indexOf('<AaniBrandLogo className="profile-header-logo" viewBox="176 130 160 244" />');
  const separator = block.indexOf('profile-header-identity-separator');
  const name = block.indexOf('profile-header-username');
  assert.ok(logo >= 0, 'الشعار الرسمي داخل الكتلة');
  assert.ok(separator > logo, 'الفاصل بعد الشعار');
  assert.ok(name > separator, 'اسم المستخدم بعد الفاصل');
  assert.match(block, /aria-hidden="true"/, 'الفاصل زخرفي لا يُقرأ');
  assert.match(block, /\{username\}/, 'الاسم المعروض هو username المطهَّر');
  const conditional = block.indexOf('{username && (');
  assert.ok(conditional > logo, 'الفاصل والاسم داخل {username && …} فلا يظهران دون اسم');
  const guarded = block.slice(conditional, block.indexOf(')}', conditional));
  assert.ok(guarded.includes('profile-header-identity-separator'), 'الفاصل مشروط بوجود الاسم');
  assert.ok(guarded.includes('profile-header-username'), 'الاسم مشروط بوجود الاسم');
  assert.match(PROFILE, /const username = cleanUsername\(person\?\.username\);/);
  // بلا كبسولة ولا خلفية ولا إطار ولا ظل على الكتلة نفسها.
  assert.equal(/\brounded-/.test(block), false, 'لا كبسولة على الكتلة');
  assert.equal(/\bbg-/.test(block), false, 'لا خلفية على الكتلة');
  assert.equal(/\bborder(-|\b)/.test(block), false, 'لا إطار على الكتلة');
  assert.equal(/\bshadow-/.test(block), false, 'لا ظل على الكتلة');
});

test('CSS الكتلة: flex وLTR ومسافتان مستقلتان (3px ثم 8px) وإزاحة 2px نحو الغلاف', () => {
  const identity = cssRule(PROFILE_CSS, '.profile-header-identity');
  assert.match(identity, /display:\s*flex/);
  assert.match(identity, /align-items:\s*center/);
  assert.match(identity, /gap:\s*0/);
  assert.match(identity, /direction:\s*ltr/);
  assert.match(identity, /min-width:\s*0/);
  assert.match(identity, /padding:\s*0/);
  assert.match(identity, /border:\s*0/);
  assert.match(identity, /background:\s*none/);
  assert.match(identity, /box-shadow:\s*none/);
  assert.match(identity, /transform:\s*translateY\(2px\)/, 'الكتلة الثلاثية وحدها تقترب 2px من الغلاف');
  assert.equal(/border-radius/.test(identity), false, 'لا كبسولة');

  const logo = cssRule(PROFILE_CSS, '.profile-header-logo');
  assert.match(logo, /height:\s*26px/, 'صندوق الشعار 26px = رمز ظاهر نحو 23.2px مع إطار القصّ');
  assert.match(logo, /background:\s*transparent/);
  assert.match(logo, /flex-shrink:\s*0/);
  assert.equal(/margin-left/.test(logo), false, 'المسافة الأولى على الفاصل لا على الشعار');

  const separator = cssRule(PROFILE_CSS, '.profile-header-identity-separator');
  assert.match(separator, /flex-shrink:\s*0/);
  assert.match(separator, /width:\s*1px/);
  assert.match(separator, /height:\s*25px/);
  assert.match(separator, /margin-left:\s*3px/, 'Gap 1 بين الشعار والفاصل = 3px');
  assert.match(separator, /background:\s*rgba\(255,\s*255,\s*255,\s*0\.25\)/);

  const name = cssRule(PROFILE_CSS, '.profile-header-username');
  assert.match(name, /min-width:\s*0/);
  assert.match(name, /overflow:\s*hidden/);
  assert.match(name, /text-overflow:\s*ellipsis/);
  assert.match(name, /white-space:\s*nowrap/);
  assert.match(name, /color:\s*#F1F1F1/i);
  assert.match(name, /font-size:\s*16px/);
  assert.match(name, /margin-left:\s*8px/, 'Gap 2 بين الفاصل والاسم = 8px');
  assert.match(name, /font-weight:\s*600/);
  assert.match(name, /letter-spacing:\s*0\.3px/);
  assert.match(name, /line-height:\s*1;/);
  assert.match(name, /text-shadow:\s*none/);
  assert.match(name, /background:\s*transparent/);
});

test('الشعار الرسمي AaniBrandLogo: رمز أبيض بلا خلفية سوداء كاملة وإطار قصّ لشريط الملف وحده', () => {
  assert.match(
    PROFILE,
    /<AaniBrandLogo className="profile-header-logo" viewBox="176 130 160 244" \/>/,
    'إطار قصّ حول الرمز في شريط الملف وحده (بلا background)',
  );
  // إطار القصّ يخصّ شعار شريط الملف وحده، وبقية استعمالات الشعار كما هي.
  const usages = PROFILE.match(/<AaniBrandLogo\b[^>]*\/>/g) ?? [];
  assert.ok(usages.length >= 2, 'بقية استعمالات الشعار باقية');
  const cropped = usages.filter((usage) => usage.includes('viewBox='));
  assert.equal(cropped.length, 1, 'إطار القصّ في الشريط وحده لا في بطاقة «حول» ولا التحميل');
  assert.match(BRAND_LOGO, /aria-label="آني - Aani"/);
  assert.match(BRAND_LOGO, /stroke=\{AANI_LOGO_MARK\}/);
  assert.match(BRAND_LOGO, /\{background && <rect width="512" height="512" fill=\{AANI_LOGO_BACKGROUND\} \/>\}/);
  // viewBox اختياري والافتراضي الإطار الكامل 512×512 فلا يتغير بقية المستخدمين.
  assert.match(BRAND_LOGO, /viewBox\?: string;/, 'خاصية viewBox اختيارية');
  assert.match(BRAND_LOGO, /viewBox=\{viewBox \?\? AANI_LOGO_VIEWBOX\}/, 'الافتراضي إطار المصدر الكامل');
  assert.match(BRAND_LOGO, /from '\.\/aaniBrandGeometry'/, 'الهندسة المولَّدة كما هي');
});

test('التثبيت الكامل للشريط وتعويضه في التدفق', () => {
  const frame = cssRule(PROFILE_CSS, '.app-frame.is-profile');
  assert.match(frame, /--profile-header-safe-top:\s*env\(safe-area-inset-top,\s*44px\)/);
  assert.match(frame, /--profile-header-inset-height:\s*1px/);
  assert.match(frame, /--profile-header-bar-height:\s*52px/);
  assert.match(frame, /--profile-header-total-height:\s*calc\(/);

  const strip = cssRule(PROFILE_CSS, '.profile-header-container');
  assert.match(strip, /position:\s*fixed/);
  assert.match(strip, /top:\s*0;/);
  assert.match(strip, /z-index:\s*35/);
  assert.match(strip, /width:\s*min\(100%,\s*600px\)/);
  assert.match(strip, /padding-top:\s*var\(--profile-header-safe-top\)/);
  assert.match(strip, /background:\s*#000/);

  const spacer = cssRule(PROFILE_CSS, '.profile-header-spacer');
  assert.match(spacer, /height:\s*var\(--profile-header-total-height\)/);
  assert.match(PROFILE, /<div className="profile-header-spacer" aria-hidden="true" \/>/);

  const row = cssRule(PROFILE_CSS, '.profile-header-container > div.relative.z-30');
  assert.match(row, /min-height:\s*var\(--profile-header-bar-height\)/);
  assert.equal(/position:\s*sticky/.test(PROFILE_CSS_DECLARATIONS), false, 'لا تثبيت sticky متبقٍ في الصفحة');
});

test('مؤشر التحديث أسفل الشريط في صفحة الملف وحدها وبلا تغيير بقية الصفحات', () => {
  const profileIndicator = cssRule(PROFILE_CSS, '.app-frame.is-profile .aani-refresh-indicator');
  assert.match(profileIndicator, /top:\s*calc\(var\(--profile-header-total-height\) \+ 6px\)/);

  // مواضع بقية الصفحات كما هي في index.css، ولا قاعدة is-profile فيه.
  assert.match(INDEX_CSS, /\.aani-refresh-indicator \{[\s\S]*?top:\s*calc\(var\(--aani-refresh-safe-top, env\(safe-area-inset-top, 0px\)\) \+ 12px\)/);
  assert.match(INDEX_CSS, /\.aani-refresh-indicator\.is-below-header \{[\s\S]*?top:\s*calc\(var\(--aani-refresh-safe-top, env\(safe-area-inset-top, 0px\)\) \+ 72px\)/);
  assert.match(INDEX_CSS, /\.aani-refresh-indicator \{[\s\S]*?pointer-events:\s*none/);
  assert.equal(/is-profile\s+\.aani-refresh-indicator/.test(INDEX_CSS), false, 'لا تعديل لموضع المؤشر في index.css');

  // منطق التحديث والربط في Shell وAaniRefreshIndicator كما هو.
  assert.match(SHELL, /<AaniRefreshIndicator[\s\S]*?anchor=\{isFeedPath \? 'logo' : 'header'\}/);
  assert.match(INDICATOR, /data-aani-refresh-anchor=\{anchor\}/);
});

test('لا يبقى التثبيت القديم للاسم وحده ولا تلوين التمرير ولا النص المكرر بـ::after', () => {
  for (const [name, source] of [['ProfilePage.tsx', PROFILE], ['ProfilePage.css', PROFILE_CSS]] as const) {
    for (const legacy of ['sticky-username-wrapper', 'username-text', 'usernameWrapperRef', 'updateUsernameScrollState', 'data-username']) {
      assert.equal(source.includes(legacy), false, `${name}: بقي «${legacy}»`);
    }
  }
  assert.equal(/\.scrolled\b/.test(PROFILE_CSS), false, 'لا حالة .scrolled للاسم');
  assert.equal(/attr\(data-username\)/.test(PROFILE_CSS), false, 'لا نص مكرر عبر attr(data-username)');
  assert.equal(/text-shadow:\s*0 0 2px/.test(PROFILE_CSS), false, 'لا توهج تلوين تمرير');
  assert.equal(PROFILE.includes('id="usernameWrapper"'), false, 'لا عنصر #usernameWrapper');
  assert.equal(PROFILE.includes("classList.add('scrolled')"), false, 'لا تبديل صنف scrolled');
});

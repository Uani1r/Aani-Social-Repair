import { expect, test, type Page } from '@playwright/test';
import { waitForWelcomeToPass } from './welcomeWait';

/**
 * اختبار متصفح تبويب «المنشورات الكتابية» في الملف الشخصي:
 * الخانات الخمس متساوية وترتيبها RTL والأيقونات الأصلية والجديدة كما هي،
 * المؤشر الأزرق الوحيد تحت الزر النشط، القائمة تعرض المنشورات النصية الخالصة
 * لصاحب الملف فقط حتى آخر صفحة، وتعمل إعادة فتح الملف والتبويبات الأصلية
 * وحالات الخطأ والتحميل.
 */

const ACCOUNT_A = 'a0000000-0000-4000-8000-00000000000a';
const ACCOUNT_B = 'a0000000-0000-4000-8000-00000000000b';

const TAB_LABELS = [
  'المنشورات',
  'المنشورات الكتابية',
  'الفيديو',
  'إعادات النشر',
  'المنشورات المشار فيها',
];

function profileFixture(id: string, username: string, fullName: string) {
  return {
    id,
    username,
    full_name: fullName,
    display_name: fullName,
    avatar_url: null,
    cover_url: null,
    cover_position_x: 50,
    cover_position_y: 50,
    bio: '',
    gender: 'male',
    is_private: false,
    is_nearby_visible: false,
    is_deactivated: false,
    is_verified: false,
    show_city: false,
    show_job: false,
    show_birth_date: false,
    show_post_views: false,
    show_phone: false,
    show_website: false,
    show_founder_number: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function postRow(
  id: string,
  userId: string,
  content: string,
  createdAt: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    user_id: userId,
    content,
    post_metadata: [],
    media_url: null,
    media_urls: null,
    media_asset_id: null,
    type: 'text',
    destination: 'feed',
    visibility: 'public',
    hide_likes: false,
    hide_comments: false,
    comment_privacy: 'public',
    display_order: 0,
    created_at: createdAt,
    ...overrides,
  };
}

const PURE_TEXT_POSTS = Array.from({ length: 45 }, (_, index) => {
  const number = index + 1;
  const createdAt = new Date(Date.UTC(2026, 11, 30, 12, 0, 0) - index * 60_000).toISOString();
  return postRow(
    `10000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
    ACCOUNT_B,
    `نص كتابي ${number}`,
    createdAt,
  );
});

const OTHER_POSTS = [
  postRow(
    '20000000-0000-4000-8000-000000000001',
    ACCOUNT_B,
    'منشور بصورة',
    '2026-12-29T10:00:00.000Z',
    { type: 'photo', media_url: 'https://media.test.invalid/b.jpg', media_urls: ['https://media.test.invalid/b.jpg'] },
  ),
  postRow(
    '20000000-0000-4000-8000-000000000002',
    ACCOUNT_B,
    'منشور بصوت',
    '2026-12-29T09:00:00.000Z',
    { audio_url: 'https://media.test.invalid/b.mp3' },
  ),
  postRow(
    '20000000-0000-4000-8000-000000000003',
    ACCOUNT_B,
    'منشور بحقل صوت',
    '2026-12-29T08:00:00.000Z',
    { sound_id: 'sound-b' },
  ),
  postRow(
    '20000000-0000-4000-8000-000000000004',
    ACCOUNT_A,
    'منشور حساب آخر',
    '2026-12-29T07:00:00.000Z',
  ),
  postRow(
    '20000000-0000-4000-8000-000000000005',
    ACCOUNT_B,
    'إعادة نشر نصية',
    '2026-12-29T06:00:00.000Z',
    { reposter_id: ACCOUNT_B },
  ),
];

// صف الوسائط أولاً كي يظهر ضمن أول 40 صفاً في استعلام شبكة الملف العادي
// (الاستعلام الحقيقي يرتّب بـcreated_at، وهذا البديل يحفظ ترتيب الصفوف).
const POSTS = [OTHER_POSTS[0], ...PURE_TEXT_POSTS, ...OTHER_POSTS.slice(1)];

type TextPostsFixture = { fail?: boolean; delayMs?: number; stuck?: boolean };

async function openProfile(
  page: Page,
  options: {
    account: 'account-a' | 'account-b';
    profileId: string;
    textPostsFixture?: TextPostsFixture;
  },
): Promise<void> {
  await page.addInitScript(({ profiles, posts, textPostsFixture }) => {
    if (!sessionStorage.getItem('profile-tabs-init')) {
      localStorage.clear();
      sessionStorage.clear();
      sessionStorage.setItem('profile-tabs-init', '1');
    }
    (window as unknown as { __aaniProfileFieldsFixture?: unknown }).__aaniProfileFieldsFixture = { profiles };
    (window as unknown as { __aaniInteractionsFixture?: unknown }).__aaniInteractionsFixture = { posts };
    (window as unknown as { __aaniProfileTextPostsFixture?: unknown }).__aaniProfileTextPostsFixture = textPostsFixture ?? {};
  }, {
    profiles: {
      [ACCOUNT_A]: profileFixture(ACCOUNT_A, 'account_a', 'Account A'),
      [ACCOUNT_B]: profileFixture(ACCOUNT_B, 'account_b', 'Account B'),
    },
    posts: POSTS,
    textPostsFixture: options.textPostsFixture ?? null,
  });
  await page.goto(
    `/profile/${options.profileId}?auth=user&account=${options.account}&profileFields=1`,
    { waitUntil: 'domcontentloaded' },
  );
  await waitForWelcomeToPass(page);
}

/** تنقل داخلي عبر Wouter (pushState + popstate) بلا إعادة تحميل التطبيق. */
async function navigateClient(page: Page, path: string): Promise<void> {
  await page.evaluate((nextPath) => {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

function tabsBar(page: Page) {
  return page.locator('[aria-label="تبويبات الملف الشخصي"]');
}

function visibleTextContent(page: Page) {
  return page.locator('p.post-content:not([aria-hidden="true"])');
}

async function expectTextPostsVisible(page: Page): Promise<void> {
  const content = visibleTextContent(page);
  await expect(content.filter({ hasText: /^نص كتابي 1$/ })).toBeVisible({ timeout: 15_000 });
  await expect(content.filter({ hasText: /^نص كتابي 45$/ })).toBeVisible();
  for (const excluded of ['منشور بصورة', 'منشور بصوت', 'منشور بحقل صوت', 'منشور حساب آخر', 'إعادة نشر نصية']) {
    await expect(content.filter({ hasText: new RegExp(`^${excluded}$`) })).toHaveCount(0);
  }
  // لا شبكة وسائط (صور/ريلز) داخل التبويب الكتابي ولا عارض ريلز.
  await expect(page.locator('button[aria-label="فتح المنشور في عارض الملف الشخصي"]')).toHaveCount(0);
  await expect(page.locator('button[aria-label="فتح الريل في عارض الملف الشخصي"]')).toHaveCount(0);
  await expect(page.locator('.profile-reels-player')).toHaveCount(0);
}

async function indicatorMetrics(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('[aria-label="تبويبات الملف الشخصي"]');
    if (!bar) throw new Error('tabs bar is missing');
    const active = bar.querySelector('button[aria-current="page"]');
    if (!active) throw new Error('active tab is missing');
    const indicators = Array.from(bar.querySelectorAll('span')).filter((element) => {
      const className = element.getAttribute('class') ?? '';
      const rect = element.getBoundingClientRect();
      return className.includes('bg-[#1D9BF0]') && rect.width > 0 && rect.height > 0;
    });
    const buttonRect = active.getBoundingClientRect();
    return {
      count: indicators.length,
      indicators: indicators.map((element) => {
        const rect = element.getBoundingClientRect();
        return { centerX: rect.left + rect.width / 2, bottom: rect.bottom, width: rect.width };
      }),
      buttonCenterX: buttonRect.left + buttonRect.width / 2,
      buttonBottom: buttonRect.bottom,
    };
  });
}

test('التبويبات الخمس: ترتيب RTL وتساوي العرض والأيقونات والمؤشر الأزرق تحت الزر النشط', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });
  const buttons = bar.locator('button');
  await expect(buttons).toHaveCount(5);

  // ترتيب الخانات المرئي من اليمين إلى اليسار (لا ترتيب DOM فقط).
  const rects = await buttons.evaluateAll(nodes => nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, right: rect.right, width: rect.width };
  }));
  for (let index = 0; index < TAB_LABELS.length; index += 1) {
    await expect(buttons.nth(index)).toHaveAttribute('aria-label', TAB_LABELS[index]);
    if (index > 0) {
      expect(rects[index - 1].left).toBeGreaterThan(rects[index].right - 1);
    }
  }

  // تساوي العرض: كل زر 20% من مجموع عرض الأزرار بهامش لا يتجاوز 1.5px.
  const total = rects.reduce((sum, rect) => sum + rect.width, 0);
  for (const rect of rects) {
    expect(Math.abs(rect.width - total / 5)).toBeLessThan(1.5);
  }

  // الأيقونات: الخمس كلها بالمقاس نفسه (26px) وبسماكة الخط نفسها (1.5)
  // وبنفس المسارات الحرفية لكل تبويب.
  const icons = await buttons.evaluateAll(nodes => nodes.map((node) => {
    const svg = node.querySelector('svg');
    if (!svg) throw new Error('tab icon is missing');
    const box = svg.getBoundingClientRect();
    const glyph = svg.getBBox();
    return {
      viewBox: svg.getAttribute('viewBox'),
      widthAttr: svg.getAttribute('width'),
      heightAttr: svg.getAttribute('height'),
      className: svg.getAttribute('class'),
      strokeWidthAttr: svg.getAttribute('stroke-width'),
      boxWidth: box.width,
      boxHeight: box.height,
      glyphWidth: glyph.width,
      glyphHeight: glyph.height,
      children: Array.from(svg.children).map((child) => ({
        tag: child.tagName.toLowerCase(),
        d: child.getAttribute('d'),
        x: child.getAttribute('x'),
        y: child.getAttribute('y'),
        width: child.getAttribute('width'),
        height: child.getAttribute('height'),
        rx: child.getAttribute('rx'),
        strokeWidth: child.getAttribute('stroke-width'),
      })),
    };
  }));

  for (const index of [0, 1, 2, 3, 4]) {
    expect(icons[index].viewBox).toBe('0 0 24 24');
    expect(icons[index].widthAttr).toBeNull();
    expect(icons[index].heightAttr).toBeNull();
    expect(icons[index].strokeWidthAttr).toBeNull();
    expect(icons[index].className).toContain('h-[26px]');
    expect(icons[index].className).toContain('w-[26px]');
    expect(icons[index].boxWidth).toBeCloseTo(26, 0);
    expect(icons[index].boxHeight).toBeCloseTo(26, 0);
    for (const child of icons[index].children) {
      expect(child.strokeWidth).toBe('1.5');
    }
  }

  // الحجم المرئي الفعلي لمسارات الأيقونة (getBBox بوحدات viewBox) متناسق مع
  // الأيقونات المجاورة: لا أيقونة أصغر بصرياً بحجة اختلاف width/height وحده.
  const glyphRatio = (index: number) => Math.max(
    icons[index].glyphWidth / 24,
    icons[index].glyphHeight / 24,
  );
  for (const index of [0, 2, 3, 4]) {
    expect(Math.abs(glyphRatio(1) - glyphRatio(index))).toBeLessThanOrEqual(0.12);
    expect(glyphRatio(1)).toBeGreaterThanOrEqual(0.6);
  }
  // المنشورات: أربع مستطيلات.
  expect(icons[0].children.map(child => child.tag)).toEqual(['rect', 'rect', 'rect', 'rect']);
  expect(icons[0].children.map(child => [child.x, child.y, child.width, child.height, child.rx])).toEqual([
    ['3', '3', '7', '7', '1'],
    ['14', '3', '7', '7', '1'],
    ['14', '14', '7', '7', '1'],
    ['3', '14', '7', '7', '1'],
  ]);
  // الفيديو: إطار + مثلث.
  expect(icons[2].children.map(child => child.tag)).toEqual(['rect', 'path']);
  expect(icons[2].children[0]).toMatchObject({ x: '2', y: '2', width: '20', height: '20', rx: '5' });
  expect(icons[2].children[1].d).toBe('M10 8l6 4-6 4V8z');
  // إعادات النشر: مسار واحد.
  expect(icons[3].children.map(child => child.tag)).toEqual(['path']);
  expect(icons[3].children[0].d).toBe('M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15');
  // المنشورات المشار فيها: مسار + إطار.
  expect(icons[4].children.map(child => child.tag)).toEqual(['path', 'rect']);
  expect(icons[4].children[0].d).toBe('M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z');
  expect(icons[4].children[1]).toMatchObject({ x: '2', y: '2', width: '20', height: '20', rx: '5' });

  // المنشورات الكتابية: الأيقونة نفسها بمساريها الحرفيين، بمقاس 26×26.
  expect(icons[1].boxWidth).toBeCloseTo(26, 0);
  expect(icons[1].boxHeight).toBeCloseTo(26, 0);
  expect(icons[1].children.map(child => child.tag)).toEqual(['path', 'path']);
  expect(icons[1].children.map(child => child.d)).toEqual([
    'M12 4H7.5A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5V12',
    'M18.3 3.7a1.9 1.9 0 0 1 2.7 2.7L12.6 14.8l-3.4.7.7-3.4L18.3 3.7Z',
  ]);

  // المؤشر الأزرق: واحد فقط، تحت مركز الزر النشط لكل تبويب.
  for (const label of TAB_LABELS) {
    const button = bar.getByRole('button', { name: label, exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-current', 'page');
    const metrics = await indicatorMetrics(page);
    expect(metrics.count).toBe(1);
    expect(Math.abs(metrics.indicators[0].centerX - metrics.buttonCenterX)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(metrics.indicators[0].bottom - metrics.buttonBottom)).toBeLessThanOrEqual(1.5);
  }
});

test('المنشورات الكتابية: الفلترة والترقيم إلى ما بعد 40 وحفظ التبويب', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true }).click();
  await expect(bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true })).toHaveAttribute('aria-current', 'page');
  await expectTextPostsVisible(page);

  // كل المنشورات الـ45 ظاهرة (الدفعة الثانية بعد أول 40).
  const content = visibleTextContent(page);
  await expect(content.filter({ hasText: /^نص كتابي \d+$/ })).toHaveCount(45);

  const stored = await page.evaluate(profileId => sessionStorage.getItem(
    `aani.screen-state.v1:${encodeURIComponent(profileId)}:${encodeURIComponent('profile-content-tab')}`,
  ), ACCOUNT_B);
  expect(stored).toBe('"text-posts"');
});

test('إعادة فتح ملف موجود في الكاش تعيد التبويب والمنشورات الـ45 ولا تتسرب إلى حساب آخر', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true }).click();
  await expectTextPostsVisible(page);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي \d+$/ })).toHaveCount(45);

  // علامة تثبت أن التنقل داخلي بلا إعادة تحميل التطبيق.
  await page.evaluate(() => { (window as unknown as { __aaniTabNavMarker?: string }).__aaniTabNavMarker = 'kept'; });

  await navigateClient(page, `/profile/${ACCOUNT_A}?auth=user&account=account-a&profileFields=1`);
  const aBar = tabsBar(page);
  await expect(aBar).toBeVisible({ timeout: 20_000 });
  await expect(aBar.getByRole('button', { name: 'المنشورات', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);

  await navigateClient(page, `/profile/${ACCOUNT_B}?auth=user&account=account-a&profileFields=1`);
  const bBar = tabsBar(page);
  await expect(bBar).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => (window as unknown as { __aaniTabNavMarker?: string }).__aaniTabNavMarker)).toBe('kept');
  // التبويب المحفوظ يُستعاد، والمنشورات الـ45 تعود من الكاش بلا EmptyState.
  await expect(bBar.getByRole('button', { name: 'المنشورات الكتابية', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[role="status"][aria-label="لا يوجد"]')).toHaveCount(0);
  await expectTextPostsVisible(page);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي \d+$/ })).toHaveCount(45);
  await expect(visibleTextContent(page).filter({ hasText: /^منشور حساب آخر$/ })).toHaveCount(0);
});

test('التبويبات الأصلية الأربعة تحافظ على سلوكها بلا تسريب المنشورات الكتابية', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });

  // المنشورات: شبكة الوسائط فقط (صورة B)، بلا منشورات كتابية ولا عارض ريلز.
  await expect(bar.getByRole('button', { name: 'المنشورات', exact: true })).toHaveAttribute('aria-current', 'page');
  const gridPostButton = page.locator('button[aria-label="فتح المنشور في عارض الملف الشخصي"]');
  await expect(gridPostButton).toHaveCount(1, { timeout: 15_000 });
  await expect(gridPostButton).toBeVisible();
  await expect(gridPostButton.locator('img[alt="منشور بصورة"]')).toHaveCount(1);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);
  await expect(page.locator('.profile-reels-player')).toHaveCount(0);

  // الفيديو: خالٍ من ريلز الاختبار → لا منشورات كتابية ولا عارض ريلز.
  await bar.getByRole('button', { name: 'الفيديو', exact: true }).click();
  await expect(bar.getByRole('button', { name: 'الفيديو', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.profile-reels-player')).toHaveCount(0);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);

  // إعادات النشر: بلا إعادات في الاختبار → EmptyState، بلا منشورات كتابية.
  await bar.getByRole('button', { name: 'إعادات النشر', exact: true }).click();
  await expect(bar.getByRole('button', { name: 'إعادات النشر', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[role="status"][aria-label="لا يوجد"]')).toBeVisible();
  await expect(page.locator('.profile-reels-player')).toHaveCount(0);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);

  // المنشورات المشار فيها: التبويب يعمل كما كان ولا يعرض قائمة المنشورات الكتابية.
  await bar.getByRole('button', { name: 'المنشورات المشار فيها', exact: true }).click();
  await expect(bar.getByRole('button', { name: 'المنشورات المشار فيها', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);
  await expect(page.locator('.profile-reels-player')).toHaveCount(0);

  // ثم المنشورات الكتابية تعرض قائمتها هي وحدها.
  await bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true }).click();
  await expectTextPostsVisible(page);
});

test('فشل استعلام المنشورات الكتابية يعرض الخطأ وإعادة المحاولة ثم ينجح', async ({ page }) => {
  await openProfile(page, {
    account: 'account-a',
    profileId: ACCOUNT_B,
    textPostsFixture: { fail: true },
  });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true }).click();

  const alert = page.getByRole('alert').filter({ hasText: 'المنشورات الكتابية' });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await expect(alert).toContainText('تعذر تحميل المنشورات الكتابية');
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);
  await expect(page.locator('[role="status"][aria-label="لا يوجد"]')).toHaveCount(0);

  // إزالة الفشل ثم إعادة المحاولة تعرض المنشورات.
  await page.evaluate(() => {
    const fixture = (window as unknown as { __aaniProfileTextPostsFixture?: { fail?: boolean } }).__aaniProfileTextPostsFixture;
    if (fixture) fixture.fail = false;
  });
  await alert.getByRole('button', { name: 'إعادة المحاولة' }).click();
  await expect(alert).toHaveCount(0, { timeout: 15_000 });
  await expectTextPostsVisible(page);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي \d+$/ })).toHaveCount(45);
});

test('عدم تقدم الترقيم (صفحة مكررة) يوقف العملية بخطأ واضح بلا قائمة ناقصة', async ({ page }) => {
  await openProfile(page, {
    account: 'account-a',
    profileId: ACCOUNT_B,
    textPostsFixture: { stuck: true },
  });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });
  await bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true }).click();

  const alert = page.getByRole('alert').filter({ hasText: 'المنشورات الكتابية' });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await expect(alert).toContainText('ترقيم الصفحات لم يتقدم');
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي \d+$/ })).toHaveCount(0);
  await expect(page.locator('[role="status"][aria-label="لا يوجد"]')).toHaveCount(0);
});

test('لا يظهر EmptyState قبل انتهاء جلب المنشورات الكتابية', async ({ page }) => {
  await openProfile(page, {
    account: 'account-a',
    profileId: ACCOUNT_B,
    textPostsFixture: { delayMs: 1500 },
  });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });
  const textTab = bar.getByRole('button', { name: 'المنشورات الكتابية', exact: true });
  await textTab.click();
  await expect(textTab).toHaveAttribute('aria-current', 'page');

  // داخل مدة التأخير: لا EmptyState ولا قائمة بعد.
  await expect(page.locator('[role="status"][aria-label="لا يوجد"]')).toHaveCount(0);
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);

  // بعد انتهاء الجلب تظهر المنشورات.
  await expect(visibleTextContent(page).filter({ hasText: /^نص كتابي 1$/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[role="status"][aria-label="لا يوجد"]')).toHaveCount(0);
});

test('أيقونة المنشورات الكتابية تتبع نمط الأيقونات: بيضاء للنشط ورمادية لغير النشط في الداكن والفاتح', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const bar = tabsBar(page);
  await expect(bar).toBeVisible({ timeout: 20_000 });

  for (const theme of ['dark', 'light'] as const) {
    await page.evaluate((nextTheme) => {
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      document.documentElement.classList.toggle('light', nextTheme === 'light');
    }, theme);

    for (const label of TAB_LABELS) {
      const button = bar.getByRole('button', { name: label, exact: true });
      await button.click();
      await expect(button).toHaveAttribute('aria-current', 'page');
      const colors = await bar.locator('button svg').evaluateAll((nodes, activeLabel) => (
        nodes.map((node) => {
          const button = node.closest('button');
          const active = button?.getAttribute('aria-label') === activeLabel;
          return { active, color: getComputedStyle(node).color };
        })
      ), label);
      for (const entry of colors) {
        const expected = entry.active ? 'rgb(255, 255, 255)' : 'rgb(113, 118, 123)';
        expect(entry.color, `${theme}/${label}/${entry.active ? 'active' : 'inactive'}`).toBe(expected);
      }
    }
  }
});

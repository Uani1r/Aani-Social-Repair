import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

/**
 * اختبارات المتصفح لـ«زوار الملف» وروابط الملفات الشخصية في التعليقات والإعجابات.
 * كل البيانات وهمية عبر appRuntimeClient (لا شبكة ولا Supabase).
 */

const ME = 'a0000000-0000-4000-8000-00000000000a';

const VISITOR_ROWS = [
  {
    userId: 'visitor-newest',
    username: 'newest_visitor',
    fullName: 'أحدث زائر',
    displayName: null,
    avatarUrl: null,
    isPrivate: false,
    isVerified: true,
    lastVisitedAt: '2026-02-02T10:20:30.123456+00:00',
    visitCount: 3,
    isFollowing: false,
    followsMe: true,
    requestPending: false,
  },
  {
    userId: 'visitor-older',
    username: 'older_visitor',
    fullName: 'زائر أقدم',
    displayName: null,
    avatarUrl: null,
    isPrivate: true,
    isVerified: false,
    lastVisitedAt: '2026-02-01T09:00:00.000000+00:00',
    visitCount: 1,
    isFollowing: true,
    followsMe: false,
    requestPending: false,
  },
];

async function openAppProfile(page: Page, fixture: unknown): Promise<void> {
  await page.addInitScript((value) => {
    (window as unknown as { __aaniProfileVisitorsFixture?: unknown }).__aaniProfileVisitorsFixture = value;
    window.localStorage.clear();
    window.sessionStorage.clear();
  }, fixture);
  await page.goto('/profile?auth=user', { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toBeVisible({ timeout: 30_000 });
}

async function openOwnProfileSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'المزيد من خيارات الملف الشخصي' }).click();
  await expect(page.getByRole('dialog', { name: 'الإعدادات' })).toBeVisible();
}

test.describe('زر زوار الملف في الملف الشخصي', () => {
  test('يظهر فوق «تعديل الملف الشخصي» عند منح الصلاحية ويفتح الشاشة الكاملة', async ({ page }) => {
    await openAppProfile(page, { allowed: true, rows: VISITOR_ROWS });
    await openOwnProfileSettings(page);

    const visitorsRow = page.getByTestId('profile-visitors-entry');
    const editRow = page.locator('.profile-settings-row', { hasText: 'تعديل الملف الشخصي' });
    await expect(visitorsRow).toBeVisible();
    await expect(editRow).toBeVisible();
    const orderOk = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('.profile-settings-row'));
      const visitorsIndex = rows.findIndex(row => (row.textContent ?? '').includes('زوار الملف'));
      const editIndex = rows.findIndex(row => (row.textContent ?? '').includes('تعديل الملف الشخصي'));
      return visitorsIndex >= 0 && editIndex > visitorsIndex;
    });
    expect(orderOk).toBe(true);

    await visitorsRow.click();
    await expect(page).toHaveURL(/\/profile\/visitors$/);
    await expect(page.getByTestId('profile-visitors-screen')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'زوار الملف' })).toBeVisible();
    // التاريخ والوقت ظاهران بدقة التوقيت الأصلي.
    const timeCell = page.getByTestId('profile-visitor-time-visitor-newest');
    await expect(timeCell).toContainText('آخر زيارة');
    await expect(timeCell).toHaveAttribute('datetime', VISITOR_ROWS[0].lastVisitedAt);
    // زر المتابعة بحالات علاقة حقيقية.
    await expect(page.getByTestId('profile-visitor-visitor-newest').getByRole('button', { name: 'رد المتابعة' })).toBeVisible();
    await expect(page.getByTestId('profile-visitor-visitor-older').getByRole('button', { name: 'إلغاء المتابعة' })).toBeVisible();
    // الضغط على زر المتابعة لا يفتح الملف الشخصي.
    await page.getByTestId('profile-visitor-visitor-newest').getByRole('button', { name: 'رد المتابعة' }).click();
    await expect(page).toHaveURL(/\/profile\/visitors$/);
    await expect(page.getByTestId('profile-visitor-visitor-newest').getByRole('button', { name: 'إلغاء المتابعة' })).toBeVisible();
    // فتح الملف بالضغط على الصورة/الاسم.
    await page.getByTestId('profile-visitor-link-visitor-newest').click();
    await expect(page).toHaveURL(/\/profile\/visitor-newest$/);
    // الرجوع في الهاتف/المتصفح يعيد شاشة الزوار.
    await page.goBack();
    await expect(page.getByTestId('profile-visitors-screen')).toBeVisible();
  });

  test('لا يظهر الزر دون صلاحية (fail-closed) ولا تُسجَّل زيارة ذاتية', async ({ page }) => {
    await openAppProfile(page, { allowed: false, rows: VISITOR_ROWS });
    await openOwnProfileSettings(page);
    await expect(page.getByTestId('profile-visitors-entry')).toHaveCount(0);
    await expect(page.locator('.profile-settings-row', { hasText: 'تعديل الملف الشخصي' })).toBeVisible();
    const recorded = await page.evaluate(() => (
      (window as unknown as { __aaniRecordedProfileVisits?: string[] }).__aaniRecordedProfileVisits ?? []
    ));
    expect(recorded).toEqual([]);
  });
});

async function openSocialHarness(
  page: Page,
  view: 'visitors' | 'comments' | 'likes',
  fixtures: { visitors?: unknown; interactions?: unknown },
  path?: string,
): Promise<void> {
  await page.addInitScript((value) => {
    (window as unknown as { __aaniProfileVisitorsFixture?: unknown }).__aaniProfileVisitorsFixture = value.visitors;
    (window as unknown as { __aaniInteractionsFixture?: unknown }).__aaniInteractionsFixture = value.interactions;
  }, fixtures);
  const search = path ? `view=${view}&path=${encodeURIComponent(path)}` : `view=${view}`;
  await page.goto(`/profile-social-test.html?${search}`, { waitUntil: 'domcontentloaded' });
}

/** خطأ الهارنس إن وقع: نصّه يظهر في رسالة الفشل بدل صفحة بيضاء بلا سبب. */
async function harnessErrorText(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const fromWindow = (window as unknown as { __aaniHarnessError?: string | null }).__aaniHarnessError ?? null;
    const fromDom = document.querySelector('[data-testid="harness-error"]')?.textContent ?? null;
    return fromWindow ?? fromDom;
  });
}

async function expectNoHarnessError(page: Page): Promise<void> {
  await expect.poll(() => harnessErrorText(page), { timeout: 3000 }).toBeNull();
}

test.describe('شاشة زوار الملف الكاملة', () => {
  test('حالة الخطأ مع إعادة المحاولة، ثم الأحمال بالصفحات بلا تكرار', async ({ page }) => {
    await openSocialHarness(page, 'visitors', { visitors: { error: true, rows: [] } });
    await expect(page.getByTestId('profile-visitors-retry')).toBeVisible();
    await page.evaluate((rows) => {
      (window as unknown as { __aaniProfileVisitorsFixture?: unknown }).__aaniProfileVisitorsFixture = {
        allowed: true,
        rows,
      };
    }, Array.from({ length: 32 }, (_, index) => ({ ...VISITOR_ROWS[0], userId: `visitor-${index + 1}`, username: `visitor_${index + 1}` })));
    await page.getByTestId('profile-visitors-retry').click();
    await expect(page.locator('[data-testid^="profile-visitor-visitor-"]')).toHaveCount(30);
    await page.getByTestId('profile-visitors-load-more').click();
    await expect(page.locator('[data-testid^="profile-visitor-visitor-"]')).toHaveCount(32);
    await expect(page.getByTestId('profile-visitors-load-more')).toHaveCount(0);
  });

  test('حالة عدم وجود زوار', async ({ page }) => {
    await openSocialHarness(page, 'visitors', { visitors: { allowed: true, rows: [] } });
    await expect(page.getByTestId('profile-visitors-empty')).toBeVisible();
    await expect(page.getByText('لا يوجد زوار للملف بعد.')).toBeVisible();
  });

  test('username الزائر يفتح قائمة الحساب بلا انتقال، ولا عنصر تفاعلي متداخل', async ({ page }) => {
    await openSocialHarness(page, 'visitors', { visitors: { allowed: true, rows: VISITOR_ROWS } });
    await expectNoHarnessError(page);
    await page.evaluate((rows) => {
      (window as unknown as { __aaniProfileFieldsFixture?: unknown }).__aaniProfileFieldsFixture = {
        profiles: Object.fromEntries(rows.map(row => [row.userId, {
          username: row.username,
          founder_number: 0,
          created_at: '2020-05-15T17:08:00.000Z',
          show_founder_number: false,
        }])),
      };
    }, VISITOR_ROWS);
    const nested = await page.evaluate(() => document.querySelectorAll(
      'a [role="button"], button [role="button"], a button, button button, label [role="button"], [role="button"] [role="button"], [role="link"] [role="button"]',
    ).length);
    expect(nested, 'لا role=button داخل رابط أو زر أو عنصر تفاعلي').toBe(0);

    const row = page.getByTestId('profile-visitor-visitor-newest');
    const beforeUrl = page.url();
    await row.locator('.js-username-trigger').click();
    const pop = page.locator('.micro-account-popover.is-open');
    await expect(pop).toBeVisible();
    await expect(pop.locator('.mp-number')).toContainText('#0');
    expect(page.url()).toBe(beforeUrl);
    await expect(page.getByTestId('profile-visitors-screen')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
  });
});

test.describe('التعليقات وفتح الملفات الشخصية', () => {
  const interactions = {
    profiles: [
      { id: ME, username: 'me_user', full_name: 'أنا', avatar_url: null, is_verified: false, is_private: false },
      { id: 'author-root', username: 'root_author', full_name: 'صاحب التعليق', avatar_url: null, is_verified: true, is_private: false },
      { id: 'author-reply', username: 'reply_author', full_name: 'صاحب الرد', avatar_url: null, is_verified: false, is_private: true },
    ],
    posts: [{ id: 'post-1', user_id: 'post-owner', comments_disabled: false, hide_comments: false }],
    comments: [
      { id: 'comment-root', post_id: 'post-1', user_id: 'author-root', parent_id: null, content: 'تعليق رئيسي', image_url: null, created_at: '2026-02-01T10:00:00.000Z' },
      { id: 'comment-reply', post_id: 'post-1', user_id: 'author-reply', parent_id: 'comment-root', content: 'رد متداخل', image_url: null, created_at: '2026-02-01T10:05:00.000Z' },
    ],
    follows: [
      { follower_id: 'author-root', following_id: ME },
      { follower_id: ME, following_id: 'author-root' },
    ],
    followRequests: [],
  };

  test('الضغط على اسم/صورة صاحب التعليق والرد يفتح الملف الشخصي، وزر المتابعة لا يفتحه', async ({ page }) => {
    await openSocialHarness(page, 'comments', { interactions }, '/profile');
    await expectNoHarnessError(page);
    await expect(page.getByText('تعليق رئيسي')).toBeVisible();
    // زر المتابعة بحالة «أتابع» لصاحب التعليق الرئيسي.
    const rootComment = page.locator('#comment-comment-root');
    await expect(rootComment.getByRole('button', { name: 'إلغاء المتابعة' })).toBeVisible();
    await rootComment.getByRole('button', { name: 'إلغاء المتابعة' }).click();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile');
    // زر المتابعة للرد (حساب خاص) «طلب متابعة» ولا يفتح الملف.
    await rootComment.getByRole('button', { name: 'عرض ردّ واحد' }).click();
    const reply = page.locator('#comment-comment-reply');
    await expect(reply).toBeVisible();
    const replyFollow = reply.getByRole('button', { name: 'طلب متابعة' });
    await expect(replyFollow).toBeVisible();
    await replyFollow.click();
    await expect(reply.getByRole('button', { name: 'إلغاء طلب المتابعة' })).toBeVisible();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile');
    // رابطا الصورة والاسم معاً.
    await expect(rootComment.getByRole('link', { name: 'الملف الشخصي لـ صاحب التعليق' })).toHaveCount(2);
    // فتح الملف الشخصي بالضغط على اسم الصاحب.
    await rootComment.getByRole('link', { name: 'الملف الشخصي لـ صاحب التعليق' }).first().click();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile/author-root');
    await expect(page.getByTestId('profile-route-open')).toBeVisible();
  });

  test('فتح الملف من صورة صاحب الرد (رد متداخل) يعمل أيضاً', async ({ page }) => {
    await openSocialHarness(page, 'comments', { interactions }, '/profile');
    await expectNoHarnessError(page);
    const rootComment = page.locator('#comment-comment-root');
    await rootComment.getByRole('button', { name: 'عرض ردّ واحد' }).click();
    const reply = page.locator('#comment-comment-reply');
    await expect(reply.getByRole('link', { name: 'الملف الشخصي لـ صاحب الرد' })).toHaveCount(2);
    await reply.getByRole('link', { name: 'الملف الشخصي لـ صاحب الرد' }).first().click();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile/author-reply');
  });
});

test.describe('قائمة الإعجابات', () => {
  const interactions = {
    profiles: [
      { id: ME, username: 'me_user', full_name: 'أنا', avatar_url: null, is_verified: false, is_private: false },
      { id: 'liker-a', username: 'liker_a', full_name: 'معجب أول', avatar_url: null, is_verified: true, is_private: false },
      { id: 'liker-b', username: 'liker_b', full_name: 'معجب ثانٍ', avatar_url: null, is_verified: false, is_private: true },
    ],
    likes: [
      { post_id: 'post-1', user_id: 'liker-a', created_at: '2026-02-02T10:00:00.000Z' },
      { post_id: 'post-1', user_id: 'liker-b', created_at: '2026-02-01T10:00:00.000Z' },
    ],
    follows: [{ follower_id: 'liker-a', following_id: ME }],
    followRequests: [],
  };

  test('الصورة/الاسم رابط الملف، والمتابعة مستقلة، والإغلاق يعمل', async ({ page }) => {
    await openSocialHarness(page, 'likes', { interactions }, '/profile');
    await expectNoHarnessError(page);
    const sheet = page.getByRole('dialog', { name: 'الإعجابات' });
    await expect(sheet).toBeVisible();
    const first = sheet.locator('li', { hasText: 'معجب أول' });
    await first.getByRole('button', { name: 'رد المتابعة' }).click();
    await expect(first.getByRole('button', { name: 'إلغاء المتابعة' })).toBeVisible();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile');
    // زر المتابعة الخاص بالحساب الخاص يحافظ على آلية طلب المتابعة.
    const second = sheet.locator('li', { hasText: 'معجب ثانٍ' });
    await expect(second.getByRole('button', { name: 'طلب متابعة' })).toBeVisible();
    // الضغط على الاسم يفتح الملف ويغلق القائمة.
    await first.getByRole('link', { name: 'الملف الشخصي لـ معجب أول' }).click();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile/liker-a');
    await expect(sheet).toHaveCount(0);
  });

  test('username المعجب يفتح القائمة داخل الرابط بلا انتقال ولا تداخل تفاعلي', async ({ page }) => {
    await openSocialHarness(page, 'likes', { interactions }, '/profile');
    await expectNoHarnessError(page);
    await page.evaluate((ids) => {
      (window as unknown as { __aaniProfileFieldsFixture?: unknown }).__aaniProfileFieldsFixture = {
        profiles: Object.fromEntries(ids.map(([id, username]) => [id, {
          username,
          founder_number: 1,
          created_at: '2020-05-15T17:08:00.000Z',
          show_founder_number: false,
        }])),
      };
    }, [['liker-a', 'liker_a'], ['liker-b', 'liker_b']]);
    const sheet = page.getByRole('dialog', { name: 'الإعجابات' });
    const first = sheet.locator('li', { hasText: 'معجب أول' });
    const nested = await page.evaluate(() => document.querySelectorAll(
      'a [role="button"], button [role="button"], a button, button button, label [role="button"], [role="button"] [role="button"], [role="link"] [role="button"]',
    ).length);
    expect(nested, 'لا role=button داخل الرابط أو الزر').toBe(0);
    await first.locator('.js-username-trigger').click();
    const pop = page.locator('.micro-account-popover.is-open');
    await expect(pop).toBeVisible();
    await expect(pop.locator('.mp-number')).toContainText('#1');
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pop).toHaveCount(0);
  });
});

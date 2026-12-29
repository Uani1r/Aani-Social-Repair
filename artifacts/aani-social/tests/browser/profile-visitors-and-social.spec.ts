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

// 32 زائراً في استجابة واحدة: الأحدث أولاً بأوقات متناقصة ومعرّفات فريدة.
const VISITORS_32 = Array.from({ length: 32 }, (_, index) => ({
  userId: `visitor-${index + 1}`,
  username: `visitor_${index + 1}`,
  fullName: `زائر ${index + 1}`,
  displayName: null,
  avatarUrl: null,
  isPrivate: index % 7 === 0,
  isVerified: index === 0,
  lastVisitedAt: new Date(Date.UTC(2026, 1, 2, 10, 0, 0) - index * 60_000).toISOString(),
  visitCount: 1,
  isFollowing: false,
  followsMe: false,
  requestPending: false,
}));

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
  test('حالة الخطأ مع إعادة المحاولة، ثم 32 زائراً كاملةً في استجابة واحدة بلا تكرار ودون تحميل المزيد', async ({ page }) => {
    await openSocialHarness(page, 'visitors', { visitors: { error: true, rows: [] } });
    await expect(page.getByTestId('profile-visitors-retry')).toBeVisible();
    await page.evaluate((rows) => {
      (window as unknown as { __aaniProfileVisitorsFixture?: unknown }).__aaniProfileVisitorsFixture = {
        allowed: true,
        rows,
      };
    }, VISITORS_32);
    await page.getByTestId('profile-visitors-retry').click();

    const rows = page.locator('[data-testid^="profile-visitor-visitor-"]');
    await expect(rows).toHaveCount(32);
    // لا زر «تحميل المزيد»: كل الزوار ظهروا من الطلب الأول.
    await expect(page.getByTestId('profile-visitors-load-more')).toHaveCount(0);
    // الترتيب من الأحدث إلى الأقدم كما أعاده الخادم، وبلا تكرار في userId.
    const ids = await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid') ?? ''));
    expect(ids).toEqual(VISITORS_32.map(visitor => `profile-visitor-visitor-${visitor.userId}`));
    expect(new Set(ids).size).toBe(32);
    // العدد الإجمالي ظاهر وتاريخ آخر زيارة بالدقة الأصلية.
    await expect(page.getByTestId('profile-visitors-total')).toBeVisible();
    const timeCell = page.getByTestId('profile-visitor-time-visitor-1');
    await expect(timeCell).toContainText('آخر زيارة');
    await expect(timeCell).toHaveAttribute('datetime', VISITORS_32[0].lastVisitedAt);
  });

  test('حالة عدم وجود زوار', async ({ page }) => {
    await openSocialHarness(page, 'visitors', { visitors: { allowed: true, rows: [] } });
    await expect(page.getByTestId('profile-visitors-empty')).toBeVisible();
    await expect(page.getByText('لا يوجد زوار للملف بعد.')).toBeVisible();
    await expect(page.getByTestId('profile-visitors-load-more')).toHaveCount(0);
  });

  test('فتح الملف الشخصي من صورة الزائر واسمه، والمتابعة المستقلة بلا فتح الملف', async ({ page }) => {
    const rows = [
      { ...VISITOR_ROWS[0], userId: 'visitor-newest', username: 'newest_visitor', fullName: 'أحدث زائر' },
      { ...VISITOR_ROWS[1], userId: 'visitor-older', username: 'older_visitor', fullName: 'زائر أقدم' },
    ];
    await openSocialHarness(page, 'visitors', { visitors: { allowed: true, rows } });
    await expectNoHarnessError(page);
    await expect(page.locator('[data-testid^="profile-visitor-visitor-"]')).toHaveCount(2);
    await expect(page.getByTestId('profile-visitors-load-more')).toHaveCount(0);

    // زر المتابعة مستقل: يغيّر حالته الحقيقية ولا يفتح الملف الشخصي.
    const newest = page.getByTestId('profile-visitor-visitor-newest');
    await newest.getByRole('button', { name: 'رد المتابعة' }).click();
    await expect(newest.getByRole('button', { name: 'إلغاء المتابعة' })).toBeVisible();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile/visitors');
    await expect(page.getByTestId('profile-route-open')).toHaveCount(0);
    await expect(page.getByTestId('profile-visitor-visitor-visitor-older').getByRole('button', { name: 'إلغاء المتابعة' })).toBeVisible();

    // الضغط على صورة الزائر (الأفاتار) داخل الرابط يفتح ملفه الشخصي.
    const link = page.getByTestId('profile-visitor-link-visitor-newest');
    await expect(link).toContainText('أحدث زائر');
    const avatar = link.locator('span[aria-hidden="true"]').first();
    await expect(avatar).toBeVisible();
    await avatar.click();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile/visitor-newest');
    await expect(page.getByTestId('profile-route-open')).toBeVisible();

    // الرجوع ثم الضغط على الاسم يفتح الملف الشخصي أيضاً.
    await page.goBack();
    await expect(page.getByTestId('profile-visitor-link-visitor-newest')).toBeVisible();
    await page.getByTestId('profile-visitor-link-visitor-newest').getByText('أحدث زائر').click();
    await expect(page.getByTestId('route-location')).toHaveAttribute('data-location', '/profile/visitor-newest');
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
});

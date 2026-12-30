import { expect, test, type Page } from '@playwright/test';
import { waitForWelcomeToPass } from './welcomeWait';

/**
 * اختبار متصفح تبويب «المنشورات الكتابية» في الملف الشخصي:
 * الخانات الخمس متساوية، التبويبات الأصلية الأربعة باقية، القائمة العمودية
 * تعرض المنشورات النصية الخالصة لصاحب الملف فقط (حتى ما بعد أول 40 منشوراً)،
 * ولا تتسرب حالة التبويب المحفوظة بين حسابين.
 */

const ACCOUNT_A = 'a0000000-0000-4000-8000-00000000000a';
const ACCOUNT_B = 'a0000000-0000-4000-8000-00000000000b';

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

const POSTS = [...PURE_TEXT_POSTS, ...OTHER_POSTS];

async function openProfile(
  page: Page,
  options: { account: 'account-a' | 'account-b'; profileId: string },
): Promise<void> {
  await page.addInitScript(({ profiles, posts }) => {
    if (!sessionStorage.getItem('profile-tabs-init')) {
      localStorage.clear();
      sessionStorage.clear();
      sessionStorage.setItem('profile-tabs-init', '1');
    }
    (window as unknown as { __aaniProfileFieldsFixture?: unknown }).__aaniProfileFieldsFixture = { profiles };
    (window as unknown as { __aaniInteractionsFixture?: unknown }).__aaniInteractionsFixture = { posts };
  }, {
    profiles: {
      [ACCOUNT_A]: profileFixture(ACCOUNT_A, 'account_a', 'Account A'),
      [ACCOUNT_B]: profileFixture(ACCOUNT_B, 'account_b', 'Account B'),
    },
    posts: POSTS,
  });
  await page.goto(
    `/profile/${options.profileId}?auth=user&account=${options.account}&profileFields=1`,
    { waitUntil: 'domcontentloaded' },
  );
  await waitForWelcomeToPass(page);
}

test('التبويبات الخمس متساوية والعناصر الأصلية باقية والمنشورات الكتابية تُعرض حتى ما بعد 40', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });

  const tabsBar = page.locator('[aria-label="تبويبات الملف الشخصي"]');
  await expect(tabsBar).toBeVisible({ timeout: 20_000 });
  const buttons = tabsBar.locator('button');
  await expect(buttons).toHaveCount(5);
  const labels = ['المنشورات', 'المنشورات الكتابية', 'الفيديو', 'إعادات النشر', 'المنشورات المشار فيها'];
  for (let index = 0; index < labels.length; index += 1) {
    await expect(buttons.nth(index)).toHaveAttribute('aria-label', labels[index]);
    await expect(buttons.nth(index).locator('svg')).toHaveCount(1);
  }

  const widths = await buttons.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
  const total = widths.reduce((sum, width) => sum + width, 0);
  for (const width of widths) {
    expect(Math.abs(width - total / 5)).toBeLessThan(1.5);
  }

  await tabsBar.getByRole('button', { name: 'المنشورات الكتابية' }).click();
  await expect(tabsBar.getByRole('button', { name: 'المنشورات الكتابية' })).toHaveAttribute('aria-current', 'page');

  const visibleContent = page.locator('p.post-content:not([aria-hidden="true"])');
  await expect(visibleContent.filter({ hasText: /^نص كتابي 1$/ })).toBeVisible({ timeout: 15_000 });
  // ما بعد أول 40 منشوراً: الدفعة التالية من .range مضمّنة.
  await expect(visibleContent.filter({ hasText: /^نص كتابي 45$/ })).toBeVisible();
  for (const excluded of ['منشور بصورة', 'منشور بصوت', 'منشور بحقل صوت', 'منشور حساب آخر', 'إعادة نشر نصية']) {
    await expect(visibleContent.filter({ hasText: new RegExp(`^${excluded}$`) })).toHaveCount(0);
  }
  await expect(page.locator('section[aria-label="media grid"]')).toHaveCount(0);

  const stored = await page.evaluate(profileId => sessionStorage.getItem(
    `aani.screen-state.v1:${encodeURIComponent(profileId)}:${encodeURIComponent('profile-content-tab')}`,
  ), ACCOUNT_B);
  expect(stored).toBe('"text-posts"');

  // ملف حساب آخر لا يتبنّى تبويب B المحفوظ.
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_A });
  const otherBar = page.locator('[aria-label="تبويبات الملف الشخصي"]');
  await expect(otherBar).toBeVisible({ timeout: 20_000 });
  await expect(otherBar.getByRole('button', { name: 'المنشورات', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('p.post-content:not([aria-hidden="true"])').filter({ hasText: /^نص كتابي 1$/ })).toHaveCount(0);
});

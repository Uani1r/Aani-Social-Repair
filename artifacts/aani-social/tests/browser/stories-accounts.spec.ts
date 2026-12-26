import { expect, test, type Page } from '@playwright/test';

import { waitForWelcomeToPass } from './welcomeWait';

// ============================================================================
// قصص الحسابين: A يتابع B، B ينشر قصة نشطة → تظهر في شريط A، تُفتح وتُعرض،
// وعند نشر B قصة ثانية أثناء بقاء A في التطبيق يتحدث الشريط فوراً عبر حدث
// Realtime (بلا إعادة تحميل أو تسجيل خروج). العميل بديل في الذاكرة (لا شبكة).
// ============================================================================

const ACCOUNT_B_ID = 'a0000000-0000-4000-8000-00000000000b';
const APP_ORIGIN = 'http://127.0.0.1:4179';
const STORY_IMAGE_1 = `${APP_ORIGIN}/icons/icon-192.png`;
const STORY_IMAGE_2 = `${APP_ORIGIN}/icons/aani-notification.png`;

function storyRow(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: '51000000-0000-4000-8000-000000000001',
    user_id: ACCOUNT_B_ID,
    media_url: STORY_IMAGE_1,
    media_type: 'photo',
    thumbnail_url: null,
    caption: 'قصة الحساب B الأولى',
    is_close_friends: false,
    audience: 'all',
    duration_seconds: 60,
    timed_texts: [],
    created_at: new Date(now - 60_000).toISOString(),
    expires_at: new Date(now + 23 * 60 * 60 * 1000).toISOString(),
    filter_key: null,
    original_story_id: null,
    share_type: 'original',
    sound_id: null,
    sound_trim_start: null,
    sound_trim_end: null,
    ...overrides,
  };
}

async function openStoriesApp(page: Page, account: 'account-a' | 'account-b', rows: unknown[]) {
  await page.addInitScript((fixtureRows) => {
    (window as unknown as { __aaniStoryRows?: unknown[] }).__aaniStoryRows = fixtureRows;
  }, rows);
  await page.goto(`/feed?auth=user&account=${account}&stories=1`, { waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('main.main-content')).toHaveCount(1, { timeout: 30_000 });
}

const storyItemFor = (page: Page, displayNameText: string) =>
  page.locator('.unified-story-item').filter({
    has: page.locator('.unified-story-name', { hasText: displayNameText }),
  });

test('A يرى قصة B في الشريط ويفتحها، ثم يتحدث الشريط فوراً عند نشر B قصة ثانية بلا إعادة تحميل', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(`${error.name}: ${error.message}`));

  await openStoriesApp(page, 'account-a', [storyRow()]);

  const strip = page.locator('.unified-story-strip');
  await expect(strip).toBeVisible({ timeout: 30_000 });

  // قصتك + قصة B = عنصران فقط، بلا تكرار.
  await expect(page.locator('.unified-story-item')).toHaveCount(2);
  const accountBItem = storyItemFor(page, 'Account B');
  await expect(accountBItem).toHaveCount(1);
  await expect(accountBItem).toBeVisible();

  // فتح قصة B: العارض يعرض وسيط الصورة الصحيح فعلياً (تحميل ناجح).
  await accountBItem.click();
  const viewer = page.locator('[aria-label="عارض القصص"]');
  await expect(viewer).toBeVisible();
  const media = viewer.locator('img');
  await expect(media).toHaveCount(1);
  await expect(media).toHaveAttribute('src', STORY_IMAGE_1);
  expect(await media.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);

  // إغلاق العارض (زر X).
  await viewer.locator('button:has(svg.lucide-x)').click();
  await expect(viewer).toHaveCount(0);

  // B ينشر قصة ثانية أثناء بقاء A في التطبيق (بلا إعادة تحميل الصفحة).
  const storiesQueriesBefore = await page.evaluate(
    () => ((window as unknown as { __aaniRuntimeQueries?: Record<string, number> }).__aaniRuntimeQueries?.stories ?? 0),
  );
  await page.evaluate((secondStory) => {
    const holder = window as unknown as { __aaniStoryRows: unknown[] };
    holder.__aaniStoryRows = [...holder.__aaniStoryRows, secondStory];
    (window as unknown as {
      __aaniTestAuthControl?: { emitPostgresChange?: (table: string, payload?: unknown) => void };
    }).__aaniTestAuthControl?.emitPostgresChange?.('stories', {
      eventType: 'INSERT',
      new: secondStory,
    });
  }, storyRow({
    id: '51000000-0000-4000-8000-000000000002',
    media_url: STORY_IMAGE_2,
    caption: 'قصة الحساب B الثانية',
  }));

  // إعادة جلب فعلية ثم تحديث الشريط: لا عنصر جديد مكرر لـB، وقصته تحتوي قصتين.
  await expect.poll(async () => page.evaluate(
    () => ((window as unknown as { __aaniRuntimeQueries?: Record<string, number> }).__aaniRuntimeQueries?.stories ?? 0),
  ), { timeout: 10_000 }).toBeGreaterThan(storiesQueriesBefore);
  await expect(page.locator('.unified-story-item')).toHaveCount(2);
  await expect(storyItemFor(page, 'Account B')).toHaveCount(1);

  await storyItemFor(page, 'Account B').click();
  await expect(viewer).toBeVisible();
  // شريط التقدم يرسم شريحتين: القصتان صارتا في مجموعة B نفسها دون تكرار عنصر الشريط.
  await expect(viewer.locator('div.absolute.inset-x-2.z-30 > div')).toHaveCount(2);
  await expect(viewer.locator('img')).toHaveCount(1);
  expect(await viewer.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('قصتك: قصة الحساب نفسه تظهر بحلقة غير مشاهدة وتفتح من شريط القصص', async ({ page }) => {
  await openStoriesApp(page, 'account-b', [
    storyRow({
      id: '51000000-0000-4000-8000-000000000003',
      user_id: ACCOUNT_B_ID,
      media_url: STORY_IMAGE_1,
      caption: 'قصتي المنشورة',
    }),
  ]);

  await expect(page.locator('.unified-story-strip')).toBeVisible({ timeout: 30_000 });
  const myItem = page.locator('.unified-story-item').first();
  await expect(myItem.locator('.unified-story-label')).toHaveText('قصتك');
  await expect(myItem.locator('.unified-story-ring')).toHaveClass(/is-unseen/);
  await myItem.click();
  const viewer = page.locator('[aria-label="عارض القصص"]');
  await expect(viewer).toBeVisible();
  const image = viewer.locator('img');
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('src', STORY_IMAGE_1);
  expect(await image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
});

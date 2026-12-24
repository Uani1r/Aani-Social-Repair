import { expect, test, type Page } from '@playwright/test';

// عدّاد مشاهدات المنشورات في شبكة الملف الشخصي: الاختبار يشغّل المكوّن الحقيقي
// ProfileMediaGrid مع خدمة مشاهدات في الذاكرة (بلا شبكة).

type LogEntry = { type: 'fetch'; postIds: string[] } | { type: 'record'; postId: string };

const logOf = (page: Page) => page.evaluate(() => window.__postViewLog ?? []);
const recordCalls = async (page: Page) =>
  (await logOf(page)).filter((entry): entry is Extract<LogEntry, { type: 'record' }> => entry.type === 'record');

const badge = (page: Page, postId: string) =>
  page.locator(`[data-post-view-id="${postId}"] [data-testid="post-view-badge"]`);

async function openHarness(page: Page, query: string) {
  await page.goto(`/post-views-test.html${query}`);
  await page.waitForSelector('[data-testid="harness-ready"], [data-testid="harness-error"]', { timeout: 15_000 });
  const errorPanel = page.locator('[data-testid="harness-error"]');
  if (await errorPanel.count()) {
    throw new Error(`harness failed to mount: ${await errorPanel.innerText()}`);
  }
}

test('الشارة تظهر برمز العين والعدد في الزاوية السفلية اليمنى للمنشورات الأصلية فقط', async ({ page }) => {
  await openHarness(page, '?viewer=owner&show=1');

  // العدد الحقيقي يظهر لصاحب الحساب من قاعدة البيانات.
  await expect(badge(page, 'p-one')).toHaveText('7');
  await expect(badge(page, 'p-two')).toHaveText('3');
  await expect(badge(page, 'p-below')).toHaveText('2');

  // إعادات النشر ومنشورات الآخرين بلا شارة.
  await expect(page.locator('[data-post-view-id="p-repost"] [data-testid="post-view-badge"]')).toHaveCount(0);
  await expect(page.locator('[data-post-view-id="p-other"] [data-testid="post-view-badge"]')).toHaveCount(0);

  // رمز العين داخل الشارة، أبيض على خلفية سوداء شفافة.
  await expect(badge(page, 'p-one').locator('svg')).toHaveCount(1);
  const iconColor = await badge(page, 'p-one').locator('svg').evaluate(element => getComputedStyle(element).color);
  expect(iconColor).toBe('rgb(255, 255, 255)');
  const badgeClass = await badge(page, 'p-one').getAttribute('class');
  expect(badgeClass).toContain('bg-black/60');
  expect(badgeClass).toContain('text-white');
  expect(badgeClass).toContain('bottom-1.5');
  expect(badgeClass).toContain('right-1.5');

  // الموضع: الزاوية السفلية اليمنى داخل مربع المنشور.
  const tileBox = await page.locator('[data-post-view-id="p-one"]').boundingBox();
  const badgeBox = await badge(page, 'p-one').boundingBox();
  if (!tileBox || !badgeBox) throw new Error('tile and badge must be visible');
  expect(tileBox.x + tileBox.width - (badgeBox.x + badgeBox.width)).toBeLessThanOrEqual(10);
  expect(tileBox.y + tileBox.height - (badgeBox.y + badgeBox.height)).toBeLessThanOrEqual(10);

  // صاحب الحساب لا تُحتسب مشاهدته ولو ظهر المنشور بأكمله لأكثر من ثانية.
  await page.waitForTimeout(1300);
  expect(await recordCalls(page)).toEqual([]);
  await expect(badge(page, 'p-one')).toHaveText('7');
});

test('الزائر المسموح له: تُسجَّل المشاهدة بعد ثانية وتتحدث الشارة من قاعدة البيانات', async ({ page }) => {
  await openHarness(page, '?viewer=visitor&show=1');

  await expect(badge(page, 'p-one')).toHaveText('7');
  await expect(badge(page, 'p-two')).toHaveText('3');

  // قبل انتهاء ثانية الظهور لا تسجيل ولا زيادة.
  await page.waitForTimeout(400);
  expect(await recordCalls(page)).toEqual([]);
  await expect(badge(page, 'p-one')).toHaveText('7');

  // بعد ثانية الظهور: طلب تسجيل لكل منشور أصلي ظاهر، والعدد يرتفع من الخدمة.
  await expect.poll(async () => (await recordCalls(page)).length, { timeout: 4_000 }).toBe(2);
  const posts = (await recordCalls(page)).map(entry => entry.postId).sort();
  expect(posts).toEqual(['p-one', 'p-two']);
  await expect(badge(page, 'p-one')).toHaveText('8');
  await expect(badge(page, 'p-two')).toHaveText('4');

  // المنشور البعيد عن الشاشة لم يتحقق شرط ظهوره فلا تُسجَّل مشاهدته.
  expect((await recordCalls(page)).some(entry => entry.postId === 'p-below')).toBe(false);
  await expect(badge(page, 'p-below')).toHaveText('2');

  // تكرار الظهور لا يضاعف العدد.
  await page.waitForTimeout(1300);
  expect((await recordCalls(page)).length).toBe(2);
  await expect(badge(page, 'p-one')).toHaveText('8');

  // شارة الزائر تظهر بالعدد نفسه.
  await expect(badge(page, 'p-two').locator('svg')).toHaveCount(1);
});

test('شاشة إعادة الترتيب لا تُسجّل مشاهدات ولا تُظهر شارات', async ({ page }) => {
  await openHarness(page, '?viewer=visitor&mode=reorder');

  await page.waitForTimeout(1300);
  expect(await recordCalls(page)).toEqual([]);
  await expect(page.locator('[data-testid="post-view-badge"]')).toHaveCount(0);
});

test('القيمة الافتراضية مطفأة: لا شارة للمالك ولا للزائر، وتسجيل المشاهدة يستمر', async ({ page }) => {
  // المالك: الخيار مطفأ افتراضياً فلا شارة ولا مشاهدة مسجلة.
  await openHarness(page, '?viewer=owner');
  await expect(page.locator('[data-testid="post-view-badge"]')).toHaveCount(0);
  await page.waitForTimeout(1300);
  expect(await recordCalls(page)).toEqual([]);
  await expect(page.locator('[data-testid="post-view-badge"]')).toHaveCount(0);

  // تفعيل الخيار يُظهر العين والعدد معاً للمالك دون تسجيل مشاهدة.
  await page.getByTestId('toggle-show-views').click();
  await expect(badge(page, 'p-one')).toHaveText('7');
  await expect(badge(page, 'p-one').locator('svg')).toHaveCount(1);
  await expect(badge(page, 'p-two')).toHaveText('3');
  expect(await recordCalls(page)).toEqual([]);

  // الزائر: مطفأ افتراضياً فلا شارة، لكن المشاهدة تُسجَّل وتُحتسب في الخلفية.
  await openHarness(page, '?viewer=visitor');
  await expect(page.locator('[data-testid="post-view-badge"]')).toHaveCount(0);
  await expect.poll(async () => (await recordCalls(page)).length, { timeout: 4_000 }).toBe(2);
  await expect(page.locator('[data-testid="post-view-badge"]')).toHaveCount(0);

  // التفعيل يُظهر العين والعدد للأرقام المحدَّثة، والإطفاء يخفيهما معاً.
  await page.getByTestId('toggle-show-views').click();
  await expect(badge(page, 'p-one')).toHaveText('8');
  await expect(badge(page, 'p-one').locator('svg')).toHaveCount(1);
  await expect(badge(page, 'p-two')).toHaveText('4');
  await page.getByTestId('toggle-show-views').click();
  await expect(page.locator('[data-testid="post-view-badge"]')).toHaveCount(0);
});

import { expect, test } from '@playwright/test';

function storyHarnessUrl(params: Record<string, string>): string {
  return `/story-media-display-test.html?${new URLSearchParams(params).toString()}`;
}

test.describe('أبعاد عناصر الانتظار للوسائط المؤجلة', () => {
  test('SignedImageDeferred: img المراقب هو عنصر الانتظار ويحتفظ بالخصائص (pending=1)', async ({ page }) => {
    await page.goto(storyHarnessUrl({ viewer: 'story', media: '/story-media-test/portrait-9x16.svg', pending: '1' }), { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('story-media-harness')).toBeAttached({ timeout: 15_000 });

    const media = page.locator('[role="dialog"] [data-aani-media-state]');
    await expect(media).toHaveCount(1, { timeout: 15_000 });
    await expect(media).toHaveAttribute('data-aani-media-state', 'pending', { timeout: 15_000 });

    const tag = await media.evaluate(element => element.tagName);
    expect(tag).toBe('IMG');

    const box = await media.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const parent = element.parentElement as HTMLElement;
      const parentRect = parent.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        parentWidth: parentRect.width,
        parentHeight: parentRect.height,
      };
    });
    expect(Math.abs(box.width - box.parentWidth)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.height - box.parentHeight)).toBeLessThanOrEqual(0.5);
  });

  test('SignedVideoDeferred: عنصر يحمل data-aani-media-state (pending=1 smoke)', async ({ page }) => {
    await page.goto(storyHarnessUrl({ viewer: 'story', media: '/story-media-test/portrait-9x16.svg', type: 'video', pending: '1' }), { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('story-media-harness')).toBeAttached({ timeout: 15_000 });
    const media = page.locator('[role="dialog"] [data-aani-media-state]');
    await expect(media).toHaveCount(1, { timeout: 15_000 });
    const tag = await media.evaluate(element => element.tagName);
    expect(['IMG', 'VIDEO']).toContain(tag);
  });
});

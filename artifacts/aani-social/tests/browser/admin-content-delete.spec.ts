import { expect, test } from '@playwright/test';

/** زر الحذف الإداري في قائمتي الستوري والتعليق: يظهر فقط عند تمرير صلاحية متحققة،
 *  بنص «حذف*» وخلفية بيضاء ونص وأيقونة سوداء، ولا يظهر لصاحب المحتوى. */
test.describe('الحذف الإداري للقصة والتعليق — الواجهة', () => {
  test('المشرف المخوّل يرى «حذف*» أبيض بلا كلمة إدارة أو مشرف ويحذف العنصر المحدد', async ({ page }) => {
    await page.goto('/admin-content-delete-test.html?canAdminDelete=1', { waitUntil: 'domcontentloaded' });
    const storyHarness = page.getByTestId('story-harness');
    await storyHarness.getByRole('button', { name: 'خيارات الستوري' }).click();
    const storyDelete = storyHarness.getByRole('button', { name: 'حذف*' });
    await expect(storyDelete).toBeVisible();
    const storyVisual = await storyDelete.evaluate((el) => {
      const style = getComputedStyle(el);
      const icon = el.querySelector('svg');
      return { bg: style.backgroundColor, color: style.color, icon: icon ? getComputedStyle(icon).color : null, text: el.textContent ?? '' };
    });
    expect(storyVisual.bg).toBe('rgb(255, 255, 255)');
    expect(storyVisual.color).toBe('rgb(0, 0, 0)');
    expect(storyVisual.icon).toBe('rgb(0, 0, 0)');
    expect(storyVisual.text).toContain('حذف*');
    expect(storyVisual.text).not.toContain('إدارة');
    expect(storyVisual.text).not.toContain('مشرف');
    await storyDelete.click();
    await expect.poll(() => page.evaluate(() => (
      window as unknown as { __adminContentDeleteHarness: { storyDeleted: number } }
    ).__adminContentDeleteHarness.storyDeleted)).toBe(1);

    const commentHarness = page.getByTestId('comment-harness');
    await commentHarness.getByRole('button', { name: 'خيارات التعليق' }).click();
    const commentDelete = commentHarness.getByRole('button', { name: 'حذف*' });
    await expect(commentDelete).toBeVisible();
    const commentVisual = await commentDelete.evaluate((el) => {
      const style = getComputedStyle(el);
      const icon = el.querySelector('svg');
      return { bg: style.backgroundColor, color: style.color, icon: icon ? getComputedStyle(icon).color : null, text: el.textContent ?? '' };
    });
    expect(commentVisual.bg).toBe('rgb(255, 255, 255)');
    expect(commentVisual.color).toBe('rgb(0, 0, 0)');
    expect(commentVisual.icon).toBe('rgb(0, 0, 0)');
    expect(commentVisual.text).toContain('حذف*');
    await commentDelete.click();
    await expect.poll(() => page.evaluate(() => (
      window as unknown as { __adminContentDeleteHarness: { commentDeleted: number } }
    ).__adminContentDeleteHarness.commentDeleted)).toBe(1);
  });

  test('بدون صلاحية متحققة لا يظهر «حذف*» للقصة ولا للتعليق', async ({ page }) => {
    await page.goto('/admin-content-delete-test.html?canAdminDelete=0', { waitUntil: 'domcontentloaded' });
    const storyHarness = page.getByTestId('story-harness');
    await storyHarness.getByRole('button', { name: 'خيارات الستوري' }).click();
    await expect(storyHarness.getByRole('button', { name: 'إبلاغ عن الستوري' })).toBeVisible();
    await expect(storyHarness.getByRole('button', { name: 'حذف*' })).toHaveCount(0);

    const commentHarness = page.getByTestId('comment-harness');
    await commentHarness.getByRole('button', { name: 'خيارات التعليق' }).click();
    await expect(commentHarness.getByRole('button', { name: 'حذف*' })).toHaveCount(0);
  });
});

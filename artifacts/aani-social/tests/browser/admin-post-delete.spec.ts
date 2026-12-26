import { expect, test } from '@playwright/test';

/**
 * حذف المنشور الإداري: خيار «حذف*» يظهر في قائمة المنشور فقط للحساب الذي
 * يثبت الخادم أنه يملك admin.content.moderate، ولا لمالك المنشور ولا للزائر.
 * الزر أبيض بنص وأيقونة سوداء، ارتفاعه 64px، وبلا أي وصف إداري ظاهر.
 */
test.describe('PostOptionsSheet — خيار حذف المنشور الإداري', () => {
  test('المسؤول المخوّل غير المالك يرى حذف* وينفذ onDelete', async ({ page }) => {
    await page.goto('/post-options-test.html?allow=1', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'خيارات المنشور' }).click();

    const adminDelete = page.getByRole('button', { name: 'حذف*' });
    await expect(adminDelete).toBeVisible();
    await expect(adminDelete).toContainText('حذف*');

    const visual = await adminDelete.evaluate((el) => {
      const style = getComputedStyle(el);
      const icon = el.querySelector('svg');
      const text = el.querySelector('span[dir="rtl"]');
      return {
        backgroundColor: style.backgroundColor,
        color: style.color,
        height: el.getBoundingClientRect().height,
        width: el.getBoundingClientRect().width,
        parentWidth: el.parentElement?.getBoundingClientRect().width ?? 0,
        iconColor: icon ? getComputedStyle(icon).color : null,
        textColor: text ? getComputedStyle(text).color : null,
        text: text?.textContent ?? '',
      };
    });
    expect(visual.backgroundColor, 'الخلفية بيضاء').toBe('rgb(255, 255, 255)');
    expect(visual.color, 'لون النص أسود').toBe('rgb(0, 0, 0)');
    expect(visual.textColor, 'نص الزر أسود').toBe('rgb(0, 0, 0)');
    expect(visual.iconColor, 'أيقونة السلة سوداء').toBe('rgb(0, 0, 0)');
    expect(Math.round(visual.height), 'ارتفاع الزر 64px').toBe(64);
    expect(Math.abs(visual.width - visual.parentWidth), 'عرض كامل').toBeLessThanOrEqual(1);
    expect(visual.text, 'النص حرفياً').toBe('حذف*');

    // خيارات الزائر تبقى كما هي مع زر المسؤول.
    await expect(page.getByRole('button', { name: 'إبلاغ عن المنشور' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'مهتم', exact: true })).toBeVisible();

    await adminDelete.click();
    await expect.poll(
      () => page.evaluate(() => (window as unknown as { __postOptionsHarness: { deleted: number } }).__postOptionsHarness.deleted),
    ).toBe(1);
  });

  test('المسؤول غير المخوّل لا يرى حذف*', async ({ page }) => {
    await page.goto('/post-options-test.html?allow=0', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'خيارات المنشور' }).click();
    await expect(page.getByRole('button', { name: 'إبلاغ عن المنشور' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'حذف*' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'حذف المنشور' })).toHaveCount(0);
  });

  test('المالك يرى حذف المنشور ولا يرى حذف*', async ({ page }) => {
    await page.goto('/post-options-test.html?allow=1&owner=1', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'خيارات المنشور' }).click();
    await expect(page.getByRole('button', { name: 'حذف المنشور' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'حذف*' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'تعديل المنشور' })).toBeVisible();
  });
});

import { expect, test, type Page } from '@playwright/test';
import { waitForWelcomeToPass } from './welcomeWait';

// حقول الملف الجديدة: الهاتف والموقع الإلكتروني والرقم التأسيسي.
// يشغّل التطبيق الحقيقي (ProfilePage) على عميل Supabase في الذاكرة
// (appRuntimeClient) بلا شبكة. كل التحديثات تُحفظ في localStorage للمتصفح
// فتبقى بعد إعادة التحميل، وaani_public_profile يحاكي إخفاء الحقول حسب الأعلام.

const ACCOUNT_A = 'a0000000-0000-4000-8000-00000000000a';
const ACCOUNT_B = 'a0000000-0000-4000-8000-00000000000b';

function baseProfile(id: string, username: string, fullName: string) {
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
    show_phone: true,
    show_website: true,
    show_founder_number: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

const FIXTURE = {
  profiles: {
    [ACCOUNT_A]: {
      ...baseProfile(ACCOUNT_A, 'account_a', 'Account A'),
      job: 'Engineer',
      city: 'Baghdad',
      location: 'Baghdad',
      birth_date: '1990-01-01',
      show_job: true,
      show_city: true,
      show_birth_date: true,
      website: 'https://a.example',
      phone_number: '07701234567',
      founder_number: 5,
      show_founder_number: true,
    },
    [ACCOUNT_B]: {
      ...baseProfile(ACCOUNT_B, 'account_b', 'Account B'),
      job: 'Teacher',
      city: 'Basra',
      location: 'Basra',
      birth_date: '1992-02-02',
      show_job: true,
      show_city: true,
      show_birth_date: true,
      website: 'https://b.example',
      phone_number: '07801112223',
      founder_number: 7,
      show_phone: false,
      show_website: false,
      show_founder_number: false,
    },
  },
};

const OVERRIDES_KEY = 'aani-profile-fields-overrides';
const FAIL_KEY = 'aani-profile-fields-fail-read';

async function openProfile(
  page: Page,
  options: {
    account: 'account-a' | 'account-b';
    profileId: string;
    overrides?: Record<string, Record<string, unknown>>;
    readFails?: boolean;
    incompleteRead?: boolean;
  },
): Promise<void> {
  await page.addInitScript(({ fixture, overrides, readFails, incompleteRead, overridesKey, failKey }) => {
    const first = !sessionStorage.getItem('aani-pf-init');
    if (first) {
      localStorage.clear();
      sessionStorage.setItem('aani-pf-init', '1');
    }
    (window as unknown as { __aaniProfileFieldsFixture?: unknown }).__aaniProfileFieldsFixture = fixture;
    if (overrides) {
      const current = (() => {
        try {
          return JSON.parse(localStorage.getItem(overridesKey) || '{}');
        } catch {
          return {};
        }
      })();
      for (const [id, patch] of Object.entries(overrides)) {
        current[id] = { ...(current[id] ?? {}), ...patch };
      }
      localStorage.setItem(overridesKey, JSON.stringify(current));
    }
    if (first) {
      if (readFails) localStorage.setItem(failKey, '1');
      else if (incompleteRead) localStorage.setItem(failKey, 'incomplete');
      else localStorage.removeItem(failKey);
    }
  }, {
    fixture: FIXTURE,
    overrides: options.overrides ?? null,
    readFails: options.readFails === true,
    incompleteRead: options.incompleteRead === true,
    overridesKey: OVERRIDES_KEY,
    failKey: FAIL_KEY,
  });
  await page.goto(
    `/profile/${options.profileId}?auth=user&account=${options.account}&profileFields=1`,
    { waitUntil: 'domcontentloaded' },
  );
  await waitForWelcomeToPass(page);
}

async function openOwnEditor(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'المزيد من خيارات الملف الشخصي' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'المزيد من خيارات الملف الشخصي' }).click();
  await page.getByRole('button', { name: 'تعديل الملف الشخصي' }).click();
  await expect(page.locator('#profile-edit-title')).toBeVisible();
}

async function saveEditor(page: Page): Promise<void> {
  await page.locator('.profile-edit-overlay .profile-edit-save').click();
  await expect(page.locator('#profile-edit-title')).toHaveCount(0, { timeout: 15_000 });
}

async function lastProfileUpdate(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const updates = (window as unknown as { __aaniProfileUpdates?: Array<Record<string, unknown>> }).__aaniProfileUpdates ?? [];
    return updates[updates.length - 1] ?? {};
  });
}

test('تعديل الهاتف والموقع وحفظهما ثم إعادة تحميل الملف', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_A });
  await openOwnEditor(page);

  const phone = page.locator('#profile-edit-phone');
  const website = page.locator('#profile-edit-website');
  await expect(phone).toBeEnabled();
  await expect(website).toBeEnabled();
  await expect(phone).toHaveAttribute('type', 'tel');
  await expect(phone).toHaveAttribute('dir', 'ltr');
  await expect(phone).toHaveValue('07701234567');
  await expect(website).toHaveValue('https://a.example');

  await phone.fill('07709998888');
  await website.fill('https://new.example/path');
  await saveEditor(page);

  const update = await lastProfileUpdate(page);
  expect(update.phone_number).toBe('07709998888');
  expect(update.website).toBe('https://new.example/path');
  expect(update).not.toHaveProperty('founder_number');
  expect(update).not.toHaveProperty('show_founder_number');

  // إعادة تحميل الصفحة: القيم المحفوظة تبقى ولا تُصفّر عند فتح التعديل.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await expect(page.locator('.profile-public-meta')).toContainText('07709998888');
  await expect(page.locator('.profile-public-meta a')).toHaveAttribute('href', 'https://new.example/path');
  await openOwnEditor(page);
  await expect(page.locator('#profile-edit-phone')).toHaveValue('07709998888');
  await expect(page.locator('#profile-edit-website')).toHaveValue('https://new.example/path');
});

test('فشل aani_public_profile أثناء التحميل لا يمحو الهاتف أو الموقع عند حفظ حقل آخر', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_A, readFails: true });
  await openOwnEditor(page);

  await expect(page.getByTestId('conditional-fields-load-state')).toBeVisible();
  await expect(page.locator('#profile-edit-phone')).toBeDisabled();
  await expect(page.locator('#profile-edit-website')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'إعادة المحاولة' })).toBeVisible();

  await page.locator('#profile-edit-name').fill('Account A Updated');
  await saveEditor(page);

  const update = await lastProfileUpdate(page);
  expect(update.full_name).toBe('Account A Updated');
  expect(update).not.toHaveProperty('phone_number');
  expect(update).not.toHaveProperty('website');

  // بعد عودة القراءة: القيم الأصلية ما زالت محفوظة ولم تتحول إلى null.
  await page.evaluate((failKey) => window.localStorage.removeItem(failKey), FAIL_KEY);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await openOwnEditor(page);
  await expect(page.locator('#profile-edit-phone')).toHaveValue('07701234567');
  await expect(page.locator('#profile-edit-website')).toHaveValue('https://a.example');
});

test('استجابة aani_public_profile الناقصة لا تسمح بحفظ null فوق الهاتف والموقع', async ({ page }) => {
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_A, incompleteRead: true });
  await openOwnEditor(page);

  // استجابة بلا website تُرفض كفشل قراءة: الحقلان معطّلان ولا كتابة فوق القيم المحفوظة.
  await expect(page.getByTestId('conditional-fields-load-state')).toBeVisible();
  await expect(page.locator('#profile-edit-phone')).toBeDisabled();
  await expect(page.locator('#profile-edit-website')).toBeDisabled();

  await page.locator('#profile-edit-name').fill('Account A After Incomplete');
  await saveEditor(page);

  const update = await lastProfileUpdate(page);
  expect(update.full_name).toBe('Account A After Incomplete');
  expect(update).not.toHaveProperty('phone_number');
  expect(update).not.toHaveProperty('website');

  await page.evaluate((failKey) => window.localStorage.removeItem(failKey), FAIL_KEY);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForWelcomeToPass(page);
  await openOwnEditor(page);
  await expect(page.locator('#profile-edit-phone')).toHaveValue('07701234567');
  await expect(page.locator('#profile-edit-website')).toHaveValue('https://a.example');
});

test('إظهار وإخفاء الهاتف والموقع يظهر للحساب الآخر حسب الأعلام، والرقم التأسيسي أُزيل من الملف', async ({ page }) => {
  await openProfile(page, { account: 'account-b', profileId: ACCOUNT_B });
  await openOwnEditor(page);

  const phoneToggle = page.getByRole('switch', { name: 'إظهار رقم الهاتف في الملف الشخصي العام' });
  const websiteToggle = page.getByRole('switch', { name: 'إظهار الموقع الإلكتروني في الملف الشخصي العام' });
  await expect(phoneToggle).toHaveAttribute('aria-checked', 'false');
  // لا يوجد خيار إظهار/إخفاء للرقم التأسيسي في تعديل الملف.
  await expect(page.getByRole('switch', { name: 'إظهار الرقم التأسيسي في الملف الشخصي العام' })).toHaveCount(0);
  await expect(page.locator('#profile-edit-founder-number')).toHaveCount(0);
  await phoneToggle.click();
  await websiteToggle.click();
  await saveEditor(page);

  // الحساب A يعرض ملف B: الهاتف والموقع ظاهران، والرقم التأسيسي ليس في معلومات الملف.
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const meta = page.locator('.profile-public-meta');
  await expect(meta).toContainText('07801112223');
  await expect(meta.locator('a')).toHaveAttribute('href', 'https://b.example/');
  await expect(meta.locator('.founder-number-row')).toHaveCount(0);
  await expect(meta.locator('.profile-public-phone')).toHaveAttribute('dir', 'ltr');

  // B يخفي الحقول مرة أخرى، ثم يقرأ A الملف: لا أثر لأي قيمة مخفية في الصفحة.
  await openProfile(page, { account: 'account-b', profileId: ACCOUNT_B });
  await openOwnEditor(page);
  await page.getByRole('switch', { name: 'إظهار رقم الهاتف في الملف الشخصي العام' }).click();
  await page.getByRole('switch', { name: 'إظهار الموقع الإلكتروني في الملف الشخصي العام' }).click();
  await saveEditor(page);

  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B });
  const hiddenMeta = page.locator('.profile-public-meta');
  await expect(hiddenMeta).not.toContainText('07801112223');
  await expect(hiddenMeta.locator('.founder-number-row')).toHaveCount(0);
  await expect(page.locator('a[href="https://b.example/"]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('07801112223');
  await expect(page.locator('body')).not.toContainText('b.example');
});

test('الرقم التأسيسي أُزيل بالكامل من معلومات الملف ومن Edit Profile', async ({ page }) => {
  await openProfile(page, { account: 'account-b', profileId: ACCOUNT_B });
  await expect(page.locator('.profile-public-meta .founder-number-row')).toHaveCount(0);
  await expect(page.locator('.profile-public-meta')).not.toContainText('7');
  await openOwnEditor(page);
  await expect(page.getByRole('switch', { name: 'إظهار الرقم التأسيسي في الملف الشخصي العام' })).toHaveCount(0);
  await expect(page.locator('#profile-edit-founder-number')).toHaveCount(0);
  await expect(page.locator('.profile-edit-overlay')).not.toContainText('الرقم التأسيسي');
});

test('قائمة اليوزر: تفتح بالضغط على username وتعرض #0 وتاريخ ووقت الإنشاء ثم تُغلق بالنقر مرة أخرى أو Escape أو خارجها', async ({ page }) => {
  await openProfile(page, {
    account: 'account-a',
    profileId: ACCOUNT_B,
    overrides: {
      [ACCOUNT_B]: {
        founder_number: 0,
        show_founder_number: false,
        created_at: '2020-05-15T17:08:00.000Z',
      },
    },
  });
  const trigger = page.locator('.profile-header-username');
  await expect(trigger).toHaveText('account_b');
  // الشكل الأصلي: بلا أيقونة أو سهم بجانب اليوزر.
  await expect(page.locator('.profile-header-identity .js-username-trigger svg')).toHaveCount(0);
  await expect(page.locator('.micro-account-popover')).toHaveCount(0);

  const urlBefore = page.url();
  await trigger.click();
  const popover = page.locator('.micro-account-popover.is-open');
  await expect(popover).toBeVisible();
  await expect(popover.locator('.mp-number')).toContainText('#0');
  await expect(popover.locator('.mp-divider')).toHaveCount(1);
  await expect(popover.locator('.mp-date')).toContainText(/2020|٢٠٢٠/);
  await expect(popover.locator('.mp-time')).toContainText(/[0-9٠-٩]/);
  expect(page.url()).toBe(urlBefore);

  // الضغط على اليوزر نفسه يغلقها.
  await trigger.click();
  await expect(page.locator('.micro-account-popover')).toHaveCount(0);

  // Escape يغلقها.
  await trigger.click();
  await expect(page.locator('.micro-account-popover.is-open')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.micro-account-popover')).toHaveCount(0);

  // الضغط خارج القائمة يغلقها.
  await trigger.click();
  await expect(page.locator('.micro-account-popover.is-open')).toBeVisible();
  await page.locator('.profile-public-meta').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.micro-account-popover')).toHaveCount(0);
});

test('قائمة اليوزر تعرض #7 حتى مع show_founder_number=false، وعند فشل التحميل لا تعرض قيماً وهمية', async ({ page }) => {
  await openProfile(page, {
    account: 'account-a',
    profileId: ACCOUNT_B,
    overrides: { [ACCOUNT_B]: { founder_number: 7, show_founder_number: false } },
  });
  await page.locator('.profile-header-username').click();
  await expect(page.locator('.micro-account-popover.is-open .mp-number')).toContainText('#7');

  // فشل قراءة المصدر: رسالة خطأ مختصرة وزر إعادة محاولة بلا رقم أو تاريخ وهميين.
  await page.evaluate(() => window.localStorage.setItem('aani-profile-fields-fail-read', '1'));
  await openProfile(page, { account: 'account-a', profileId: ACCOUNT_B, readFails: true });
  await page.locator('.profile-header-username').click();
  const failed = page.locator('.micro-account-popover.is-open');
  await expect(failed).toBeVisible();
  await expect(failed.locator('.mp-number')).toHaveCount(0);
  await expect(failed.locator('.mp-date')).toHaveCount(0);
  await expect(failed.locator('.mp-time')).toHaveCount(0);
  await expect(failed.locator('.mp-error')).toBeVisible();
  await expect(failed.getByRole('button', { name: 'إعادة المحاولة' })).toBeVisible();
});

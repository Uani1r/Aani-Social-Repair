import { expect, test, type Locator, type Page } from '@playwright/test';

// ============================================================================
// استعادة قائمة «الاقتراحات» بعد زيارة حساب فُتح من بطاقة اقتراح:
//   1) الرجوع بالسحب من الحافة اليمنى وزر رجوع المتصفح يعيدان فتح الإشعارات
//      على تبويب «الاقتراحات» نفسه بالقائمة والترتيب والتخطيّات ومكان التمرير،
//      وبنفس الصفحات المحمّلة، بلا جلب جلسة اقتراحات جديدة.
//   2) زيارة ثانية (تكرار) تعمل بالمثل.
//   3) فتح الحساب من تبويب «الكل» (إشعارات المتابعة) لا يتغير: الرجوع لا يعيد
//      فتح الإشعارات ولا يفتح «الاقتراحات».
//   4) إغلاق الإشعارات العادي بزر X لا يعيد فتحها، والفتح الجديد يبدأ جلسة جديدة.
// البيانات وهمية في suggestionsRestoreFixture عبر window.__aaniSuggestionsRestoreFixture.
// ============================================================================

const HARNESS_URL = '/suggestions-restore-test.html';
const FIRST_PAGE = 20;
const TOTAL_SUGGESTIONS = 30;
const DISMISSED = 2;

type RestoreLog = {
  suggestionCalls: Array<{ limit: number; offset: number; seed: string }>;
};

async function suggestionCalls(page: Page): Promise<RestoreLog['suggestionCalls']> {
  return page.evaluate(() => {
    const holder = window as unknown as { __aaniSuggestionsRestoreLog?: RestoreLog };
    return holder.__aaniSuggestionsRestoreLog?.suggestionCalls ?? [];
  });
}

function cardsOf(page: Page): Locator {
  return page.locator('.aani-notifications-list > article');
}

function listOf(page: Page): Locator {
  return page.locator('.aani-notifications-list');
}

async function openNotifications(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(HARNESS_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('home-marker')).toBeVisible();
  await page.getByRole('button', { name: 'افتح الإشعارات' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}

async function openSuggestionsTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'الاقتراحات' }).click();
  await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
  await expect(cardsOf(page)).toHaveCount(FIRST_PAGE);
}

async function swipeBackFromProfile(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('[data-testid="profile-route"]');
    if (!target) return 'no-profile-main';
    const makeTouch = (clientX: number, clientY: number): Touch => {
      if (typeof Touch === 'function') {
        try {
          return new Touch({ identifier: 1, target, clientX, clientY });
        } catch {
          // WebKit يعرّف Touch بلا مُنشئ عام: نكمل بكائن لمس ونضبط خصائص الحدث.
        }
      }
      return { identifier: 1, target, clientX, clientY } as unknown as Touch;
    };
    const dispatchOne = (type: string, clientX: number, clientY: number, active: boolean) => {
      const touch = makeTouch(clientX, clientY);
      const touches = active ? [touch] : [];
      try {
        target.dispatchEvent(new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [touch],
        }));
        return;
      } catch {
        // WebKit قد يرفض كائن Touch غير أصلي في مُنشئ TouchEvent.
      }
      let event: Event;
      try {
        event = new TouchEvent(type, { bubbles: true, cancelable: true });
      } catch {
        event = new Event(type, { bubbles: true, cancelable: true });
      }
      Object.defineProperty(event, 'touches', { value: touches });
      Object.defineProperty(event, 'targetTouches', { value: touches });
      Object.defineProperty(event, 'changedTouches', { value: [touch] });
      target.dispatchEvent(event);
    };
    try {
      const startX = window.innerWidth - 12;
      const y = 320;
      dispatchOne('touchstart', startX, y, true);
      dispatchOne('touchmove', startX - 140, y + 5, true);
      dispatchOne('touchend', startX - 150, y + 6, false);
      return 'dispatched';
    } catch (error) {
      return `error:${error instanceof Error ? error.message : String(error)}`;
    }
  });
  expect(result, 'إيماءة السحب من الحافة متاحة').toBe('dispatched');
}

async function openSuggestionProfile(page: Page, index: number): Promise<string> {
  const card = cardsOf(page).nth(index);
  const cardText = await card.innerText();
  await card.locator('button[aria-label^="فتح ملف"]').click();
  await expect(page.getByTestId('profile-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('profile-path')).toContainText('/profile/s-');
  return cardText;
}

async function expectSuggestionsRestored(
  page: Page,
  expectedTexts: string[],
  expectedScrollTop: number,
): Promise<void> {
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
  await expect(cardsOf(page)).toHaveCount(expectedTexts.length);
  expect(await cardsOf(page).allInnerTexts()).toEqual(expectedTexts);
  await expect.poll(async () => {
    const current = await listOf(page).evaluate(element => element.scrollTop);
    return Math.abs(current - expectedScrollTop);
  }).toBeLessThanOrEqual(1);
}

async function loadAllSuggestions(page: Page): Promise<void> {
  const list = listOf(page);
  await list.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  // تحميل الصفحة الثانية عند الوصول لأسفل القائمة.
  await expect.poll(async () => cardsOf(page).count()).toBe(TOTAL_SUGGESTIONS);
  await expect(page.getByText('لا مزيد من الاقتراحات')).toBeVisible();
}

async function dismissTwoAndScroll(page: Page): Promise<{ texts: string[]; scrollTop: number }> {
  // تخطّي الاقتراحين الأولين: يبقيان مخفيين بعد الاستعادة.
  for (let dismissed = 0; dismissed < DISMISSED; dismissed += 1) {
    await cardsOf(page).nth(0).getByRole('button', { name: 'تخطي الاقتراح' }).click();
  }
  await expect(cardsOf(page)).toHaveCount(TOTAL_SUGGESTIONS - DISMISSED);
  const list = listOf(page);
  await list.evaluate(element => {
    element.scrollTop = 520;
  });
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(520);
  return { texts: await cardsOf(page).allInnerTexts(), scrollTop: 520 };
}

test.describe('الاقتراحات — استعادة القائمة عند الرجوع من ملف شخصي', () => {
  test('السحب من الحافة وزر الرجوع يعيدان تبويب الاقتراحات بالقائمة والترتيب والتمرير والصفحات نفسها', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));

    await openNotifications(page);
    await openSuggestionsTab(page);
    await loadAllSuggestions(page);
    expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, FIRST_PAGE]);

    const { texts, scrollTop } = await dismissTwoAndScroll(page);

    // زيارة أولى: فتح ملف من بطاقة اقتراح.
    const visitedCard = await openSuggestionProfile(page, 5);
    expect(visitedCard).toContain('حساب مقترح');
    const historyLengthOnProfile = await page.evaluate(() => window.history.length);

    // الرجوع بالسحب من الحافة اليمنى: تبويب الاقتراحات يعود، لا الرئيسية.
    await swipeBackFromProfile(page);
    await expectSuggestionsRestored(page, texts, scrollTop);
    // لا جلب صفحة أولى جديدة ولا جلسة اقتراحات جديدة.
    expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, FIRST_PAGE]);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLengthOnProfile);

    // زيارة ثانية (تكرار): ملف آخر من القائمة نفسها، ثم الرجوع بزر المتصفح.
    await openSuggestionProfile(page, 9);
    await page.goBack();
    await expectSuggestionsRestored(page, texts, scrollTop);
    expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, FIRST_PAGE]);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLengthOnProfile);

    // إغلاق الإشعارات بزر X لا يعيد فتحها تلقائياً لاحقاً.
    await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await page.waitForTimeout(350);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('فتح حساب من تبويب الإشعارات الأخرى لا يتغير ولا يعيد فتح الاقتراحات', async ({ page }) => {
    await openNotifications(page);
    // تبويب «الكل» افتراضياً: إشعار متابعة واحد.
    const notification = page.locator('.aani-notifications-list > article').first();
    await expect(notification).toBeVisible();
    await expect(notification).toContainText('متابع تجريبي');

    await notification.locator('button[aria-label*="متابع تجريبي"]').click();
    await expect(page.getByTestId('profile-route')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('profile-path')).toContainText('/profile/');

    // الرجوع: الرئيسية بلا إعادة فتح الإشعارات (السلوك السابق نفسه).
    await page.goBack();
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await page.waitForTimeout(350);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // لم تُفتح جلسة اقتراحات أصلاً.
    expect(await suggestionCalls(page)).toEqual([]);
  });

  test('الإغلاق العادي بزر X ثم الفتح من جديد يبدأ جلسة اقتراحات جديدة', async ({ page }) => {
    await openNotifications(page);
    await openSuggestionsTab(page);
    expect((await suggestionCalls(page)).length).toBe(1);

    await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // فتح جديد من الرئيسية: لا يُعاد فتح الشاشة تلقائياً، والتبويب المختار يبقى
    // كما هو (سلوك سابق)، لكن جلسة الاقتراحات تبدأ من جديد بأول صفحة وحدها.
    await page.getByRole('button', { name: 'افتح الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
    await expect(cardsOf(page)).toHaveCount(FIRST_PAGE);
    expect((await suggestionCalls(page)).length).toBe(2);
    expect((await suggestionCalls(page)).map(call => call.offset)).toEqual([0, 0]);
  });

  test('إغلاق X بعد استعادة الاقتراحات لا يستدعي رجوعاً إضافياً إلى الصفحة السابقة', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(HARNESS_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-marker')).toBeVisible();

    // اجعل للرئيسية مدخل سجل سابقاً على مسار مختلف كي يظهر أي رجوع إضافي.
    await page.getByTestId('go-before').click();
    await expect(page.getByTestId('home-path')).toHaveText('/before');
    await page.getByTestId('return-home').click();
    await expect(page.getByTestId('home-path')).toHaveText('/');

    await page.getByRole('button', { name: 'افتح الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await openSuggestionsTab(page);
    await openSuggestionProfile(page, 2);

    // الرجوع بزر الرجوع يعيد فتح الإشعارات على الاقتراحات.
    await page.goBack();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('profile-route')).toHaveCount(0);

    const beforeClose = await page.evaluate(() => {
      const w = window as unknown as { __aaniPopstateCount?: number };
      w.__aaniPopstateCount = 0;
      window.addEventListener('popstate', () => {
        w.__aaniPopstateCount = (w.__aaniPopstateCount ?? 0) + 1;
      });
      return {
        path: window.location.pathname,
        state: JSON.stringify(window.history.state ?? null),
        length: window.history.length,
      };
    });

    await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await expect(page.getByTestId('home-path')).toHaveText('/');
    await expect(page.getByTestId('profile-route')).toHaveCount(0);
    await page.waitForTimeout(350);

    const afterClose = await page.evaluate(() => {
      const w = window as unknown as { __aaniPopstateCount?: number };
      return {
        popstate: w.__aaniPopstateCount ?? 0,
        path: window.location.pathname,
        state: JSON.stringify(window.history.state ?? null),
        length: window.history.length,
      };
    });
    expect(afterClose).toEqual({ ...beforeClose, popstate: 0 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('الفتح اليدوي: زر الرجوع الطبيعي يغلق الإشعارات ويبقي المستخدم على المسار', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(HARNESS_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await page.getByTestId('go-before').click();
    await expect(page.getByTestId('home-path')).toHaveText('/before');
    await page.getByTestId('return-home').click();
    await expect(page.getByTestId('home-path')).toHaveText('/');

    // فتح يدوي عادي: زر الرجوع يغلق النافذة ويبقى على الرئيسية لا على الصفحة السابقة.
    await page.getByRole('button', { name: 'افتح الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await expect(page.getByTestId('home-path')).toHaveText('/');
    await expect(page.getByTestId('profile-route')).toHaveCount(0);
    await page.waitForTimeout(350);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // والإغلاق بزر X في الفتح اليدوي يستهلك مدخله ولا يغادر المسار.
    await page.getByRole('button', { name: 'افتح الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'إغلاق الإشعارات' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await expect(page.getByTestId('home-path')).toHaveText('/');
  });
});

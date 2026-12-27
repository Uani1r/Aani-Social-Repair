import { expect, test, type Locator, type Page } from '@playwright/test';

// ============================================================================
// شاشة «الأشخاص القريبون»:
//   1) فتح ملف من القائمة ثم الرجوع بالسحب من الحافة/زر المتصفح يعيد فتح
//      القائمة نفسها بنفس المنطقة والقائمة والترتيب وموضع التمرير، بلا طلب
//      موقع أو إعادة تهيئة من الصفر، ومع تكرار صحيح لزيارة ثانية.
//   2) مفتاح الظهور المحلي: قياسات فعلية للمسار 44×24 والمقبض 20×20 في
//      الحالتين وعلى مقاسات الهواتف، وبلا تشوّه أثناء الانتقال.
// البيانات وهمية في appRuntimeClient عبر window.__aaniTestAuth +
// window.__aaniNearbyFixture، فلا شبكة ولا Supabase حقيقي.
// ============================================================================

const HARNESS_URL = '/nearby-users-test.html';
const PEOPLE_COUNT = 40;

type TestWindow = Window & {
  __aaniTestAuth?: {
    account: 'account-a' | 'account-b';
    profileFails: boolean;
    failMessages: boolean;
  };
  __aaniNearbyFixture?: {
    location: Record<string, unknown>;
    governorates: Record<string, unknown>[];
    districts: Record<string, unknown>[];
    people: Record<string, unknown>[];
  };
  __aaniGeoRequests?: number;
  __aaniRuntimeQueries?: Record<string, number>;
  __aaniNearbyHarness?: {
    setProfileVisible: (visible: boolean) => void;
    setProfileNull: () => void;
  };
};

async function installFixture(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as TestWindow;
    w.__aaniTestAuth = { account: 'account-a', profileFails: false, failMessages: false };
    const now = Date.now();
    w.__aaniNearbyFixture = {
      location: {
        latitude: 33.3152,
        longitude: 44.3661,
        accuracy: 12,
        captured_at: new Date(now).toISOString(),
        governorate_id: 'gov-baghdad',
        district_id: 'dist-karkh',
        sub_district_id: null,
      },
      governorates: [
        { id: 'gov-baghdad', name_ar: 'بغداد', name_en: 'Baghdad', latitude: 33.3152, longitude: 44.3661 },
      ],
      districts: [
        { id: 'dist-karkh', name_ar: 'الكرخ', name_en: 'Karkh', governorate_id: 'gov-baghdad', latitude: 33.3152, longitude: 44.3661 },
      ],
      people: Array.from({ length: 40 }, (_, index) => ({
        id: `person-${index + 1}`,
        username: `person_${index + 1}`,
        full_name: `شخص ${index + 1}`,
        display_name: `شخص ${index + 1}`,
        avatar_url: null,
        governorate_name_ar: 'بغداد',
        district_name_ar: 'الكرخ',
        sub_district_name_ar: null,
        is_verified: false,
      })),
    };
    w.__aaniGeoRequests = 0;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition = () => {
        w.__aaniGeoRequests = (w.__aaniGeoRequests ?? 0) + 1;
      };
    }
  });
}

async function openNearby(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(HARNESS_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('home-marker')).toBeVisible();
  await page.getByRole('button', { name: 'افتح الأشخاص القريبين' }).click();
  await expect(page.locator('.nearby-screen')).toBeVisible();
  await expect(page.locator('.nearby-row')).toHaveCount(PEOPLE_COUNT);
  await expect(page.locator('.nearby-area__name')).toHaveText('بغداد');
}

async function selectKarkhDistrict(page: Page): Promise<void> {
  await page.locator('.nearby-area').click();
  await expect(page.locator('.nearby-sheet')).toBeVisible();
  await expect(page.locator('.nearby-sheet__item')).toHaveCount(1);
  await expect(page.locator('.nearby-sheet__item').first()).toContainText('الكرخ');
  await page.locator('.nearby-sheet__search input').fill('الكرخ');
  await expect(page.locator('.nearby-sheet__item')).toHaveCount(1);
  await page.locator('.nearby-sheet__item').first().click();
  await expect(page.locator('.nearby-sheet')).toHaveCount(0);
  await expect(page.locator('.nearby-area__name')).toHaveText('الكرخ');
  await expect(page.locator('.nearby-row')).toHaveCount(PEOPLE_COUNT);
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
        // WebKit قد يرفض كائن Touch غير أصلي في مُنشئ TouchEvent: نبني الحدث
        // ونضبط قوائم اللمس عليه مباشرة، فيصل بالترتيب نفسه إلى المستمعين.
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

async function listNames(page: Page): Promise<string[]> {
  return await page.locator('.nearby-row .nearby-row__name').allInnerTexts();
}

async function openProfileAtRow(page: Page, index: number): Promise<void> {
  await page.locator('.nearby-row').nth(index).dispatchEvent('click');
  await expect(page.getByTestId('profile-route')).toBeVisible();
  await expect(page.locator('.nearby-screen')).toHaveCount(0);
}

test.describe('الأشخاص القريبون — استعادة القائمة عند الرجوع من ملف شخصي', () => {
  test('السحب من الحافة والرجوع بالمتصفح يعيدان القائمة بنفس المنطقة والترتيب وموضع التمرير', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(`${error.name}: ${error.message}`));
    await installFixture(page);
    await openNearby(page);

    // اختيار القضاء (مع البحث) قبل فتح أي ملف: يجب أن يبقى محفوظاً عند الرجوع.
    await selectKarkhDistrict(page);
    const namesBefore = await listNames(page);
    expect(namesBefore).toHaveLength(PEOPLE_COUNT);
    expect(namesBefore[0]).toBe('شخص 1');
    expect(namesBefore[PEOPLE_COUNT - 1]).toBe(`شخص ${PEOPLE_COUNT}`);

    const rows = page.locator('.nearby-rows');
    await rows.evaluate(element => {
      element.scrollTop = 640;
    });
    await expect.poll(() => rows.evaluate(element => element.scrollTop)).toBe(640);
    const savedScrollTop = await rows.evaluate(element => element.scrollTop);
    expect(savedScrollTop).toBeGreaterThan(400);

    const queriesBefore = await page.evaluate(() => {
      const w = window as unknown as TestWindow;
      return w.__aaniRuntimeQueries?.user_nearby_locations ?? 0;
    });
    const geoBefore = await page.evaluate(() => (window as unknown as TestWindow).__aaniGeoRequests ?? 0);

    // زيارة أولى: فتح ملف مع الحفاظ على الموضع الحالي (dispatchEvent بلا تمرير).
    await openProfileAtRow(page, 11);
    await expect(page.getByTestId('profile-path')).toHaveText('/profile/person-12');
    const historyLengthOnProfile = await page.evaluate(() => window.history.length);

    // الرجوع بالسحب من الحافة اليمنى: القائمة تعود، لا الرئيسية.
    await swipeBackFromProfile(page);
    await expect(page.locator('.nearby-screen')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.nearby-area__name')).toHaveText('الكرخ');
    await expect(page.locator('.nearby-row')).toHaveCount(PEOPLE_COUNT);
    expect(await listNames(page)).toEqual(namesBefore);
    await expect.poll(() => rows.evaluate(element => element.scrollTop)).toBe(savedScrollTop);

    // لا طلب موقع جديد ولا إعادة تهيئة من الصفر.
    expect(await page.evaluate(() => (window as unknown as TestWindow).__aaniGeoRequests ?? 0)).toBe(geoBefore);
    expect(await page.evaluate(() => {
      const w = window as unknown as TestWindow;
      return w.__aaniRuntimeQueries?.user_nearby_locations ?? 0;
    })).toBe(queriesBefore);

    // زيارة ثانية: ملف آخر من القائمة، ثم الرجوع بزر المتصفح.
    await openProfileAtRow(page, 24);
    await expect(page.getByTestId('profile-path')).toHaveText('/profile/person-25');
    await page.goBack();
    await expect(page.locator('.nearby-screen')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('.nearby-area__name')).toHaveText('الكرخ');
    await expect(page.locator('.nearby-row')).toHaveCount(PEOPLE_COUNT);
    expect(await listNames(page)).toEqual(namesBefore);
    await expect.poll(() => rows.evaluate(element => element.scrollTop)).toBe(savedScrollTop);
    expect(await page.evaluate(() => (window as unknown as TestWindow).__aaniGeoRequests ?? 0)).toBe(geoBefore);
    expect(await page.locator('.nearby-screen').count()).toBe(1);
    expect(await page.evaluate(() => window.history.length)).toBe(historyLengthOnProfile);

    // إغلاق القائمة يدوياً لا يعيد فتحها تلقائياً لاحقاً.
    await page.locator('.nearby-top button[aria-label="رجوع"]').click();
    await expect(page.locator('.nearby-screen')).toHaveCount(0);
    await expect(page.getByTestId('home-marker')).toBeVisible();
    await page.waitForTimeout(350);
    await expect(page.locator('.nearby-screen')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});

type SwitchMeasurement = {
  track: { x: number; y: number; width: number; height: number; top: number; bottom: number; left: number; right: number };
  thumb: { x: number; y: number; width: number; height: number; top: number; bottom: number; left: number; right: number };
  role: string | null;
  ariaChecked: string | null;
  ariaLabel: string | null;
  disabled: boolean;
  borderRadius: string;
  thumbRadius: string;
  borderTopLeftRadius: string;
  borderTopRightRadius: string;
  borderBottomLeftRadius: string;
  borderBottomRightRadius: string;
  overflow: string;
  backgroundColor: string;
  transform: string;
  translate: string;
  scale: string;
};

async function measureSwitch(page: Page): Promise<SwitchMeasurement> {
  return await page.evaluate(() => {
    const track = document.querySelector<HTMLElement>('.nearby-users-switch');
    const thumb = document.querySelector<HTMLElement>('.nearby-users-switch__thumb');
    if (!track || !thumb) throw new Error('switch or thumb missing');
    const tr = track.getBoundingClientRect();
    const th = thumb.getBoundingClientRect();
    const ts = getComputedStyle(track);
    const ths = getComputedStyle(thumb);
    return {
      track: { x: tr.x, y: tr.y, width: tr.width, height: tr.height, top: tr.top, bottom: tr.bottom, left: tr.left, right: tr.right },
      thumb: { x: th.x, y: th.y, width: th.width, height: th.height, top: th.top, bottom: th.bottom, left: th.left, right: th.right },
      role: track.getAttribute('role'),
      ariaChecked: track.getAttribute('aria-checked'),
      ariaLabel: track.getAttribute('aria-label'),
      disabled: track.hasAttribute('disabled'),
      borderRadius: ts.borderRadius,
      thumbRadius: ths.borderRadius,
      borderTopLeftRadius: ths.borderTopLeftRadius,
      borderTopRightRadius: ths.borderTopRightRadius,
      borderBottomLeftRadius: ths.borderBottomLeftRadius,
      borderBottomRightRadius: ths.borderBottomRightRadius,
      overflow: ts.overflow,
      backgroundColor: ts.backgroundColor,
      transform: ths.transform,
      translate: ths.translate,
      scale: ths.scale,
    };
  });
}

function expectSwitchGeometry(measurement: SwitchMeasurement, checked: boolean) {
  expect(measurement.role).toBe('switch');
  expect(measurement.ariaChecked).toBe(checked ? 'true' : 'false');
  expect(measurement.ariaLabel).toBe('الظهور في قائمة الأشخاص القريبين');
  expect(measurement.track.width).toBe(44);
  expect(measurement.track.height).toBe(24);
  expect(measurement.borderRadius).toBe('12px');
  expect(measurement.overflow).toBe('hidden');
  expect(measurement.thumb.width).toBe(20);
  expect(measurement.thumb.height).toBe(20);
  expect(measurement.thumb.width).toBe(measurement.thumb.height);
  expect(measurement.thumbRadius === '50%' || Number.parseFloat(measurement.borderTopLeftRadius) === 10).toBe(true);
  expect(measurement.borderTopLeftRadius).toBe(measurement.borderTopRightRadius);
  expect(measurement.borderBottomLeftRadius).toBe(measurement.borderBottomRightRadius);
  expect(measurement.transform).toBe('none');
  expect(['none', '', undefined]).toContain(measurement.translate);
  expect(['none', '', undefined]).toContain(measurement.scale);

  // المقبض داخل المسار بالكامل، ومتمركز رأسياً بدقة، والمسافات 2/22 أو 22/2.
  expect(measurement.thumb.left).toBeGreaterThanOrEqual(measurement.track.left);
  expect(measurement.thumb.right).toBeLessThanOrEqual(measurement.track.right);
  expect(measurement.thumb.top).toBeGreaterThanOrEqual(measurement.track.top);
  expect(measurement.thumb.bottom).toBeLessThanOrEqual(measurement.track.bottom);
  const thumbCenterY = measurement.thumb.top + measurement.thumb.height / 2;
  const trackCenterY = measurement.track.top + measurement.track.height / 2;
  expect(Math.abs(thumbCenterY - trackCenterY)).toBeLessThanOrEqual(0.5);
  const leftGap = measurement.thumb.left - measurement.track.left;
  const rightGap = measurement.track.right - measurement.thumb.right;
  expect(leftGap).toBeCloseTo(checked ? 22 : 2, 1);
  expect(rightGap).toBeCloseTo(checked ? 2 : 22, 1);
  expect(measurement.backgroundColor).toBe(checked ? 'rgb(52, 211, 153)' : 'rgba(255, 255, 255, 0.25)');
}

test.describe('الأشخاص القريبون — مفتاح الظهور المحلي', () => {
  test('المسار 44×24 والمقبض 20×20 دائرة كاملة في التشغيل والإيقاف وعلى مقاسات الهواتف', async ({ page }) => {
    await installFixture(page);
    await openNearby(page);
    const toggle = page.locator('.nearby-users-switch');
    await expect(toggle).toBeVisible();

    const checked = await measureSwitch(page);
    expectSwitchGeometry(checked, true);

    // دعم لوحة المفاتيح: Space على زر role=switch يغلق الحالة (والحفظ ينجح هنا).
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(260);
    const unchecked = await measureSwitch(page);
    expectSwitchGeometry(unchecked, false);

    // إعادة التشغيل عبر مزامنة الملف الشخصي (بلا تغيير منطق الحفظ).
    await page.evaluate(() => {
      (window as unknown as TestWindow).__aaniNearbyHarness?.setProfileVisible(true);
    });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.waitForTimeout(260);
    expectSwitchGeometry(await measureSwitch(page), true);

    // أثناء الانتقال: الأبعاد والدائرة والداخلية لا تتغيّر في أي إطار.
    await page.evaluate(() => {
      const w = window as unknown as TestWindow & { __switchSamples?: Array<Record<string, number>> };
      w.__switchSamples = [];
      const start = performance.now();
      const sample = () => {
        const track = document.querySelector<HTMLElement>('.nearby-users-switch');
        const thumb = document.querySelector<HTMLElement>('.nearby-users-switch__thumb');
        if (track && thumb) {
          const tr = track.getBoundingClientRect();
          const th = thumb.getBoundingClientRect();
          w.__switchSamples!.push({
            trackWidth: tr.width,
            trackHeight: tr.height,
            thumbWidth: th.width,
            thumbHeight: th.height,
            inside:
              th.left >= tr.left && th.right <= tr.right && th.top >= tr.top && th.bottom <= tr.bottom ? 1 : 0,
            centeredY: Math.abs((th.top + th.height / 2) - (tr.top + tr.height / 2)) <= 0.5 ? 1 : 0,
          });
        }
        if (performance.now() - start < 420) window.requestAnimationFrame(sample);
      };
      window.requestAnimationFrame(sample);
    });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await page.waitForTimeout(450);
    const samples = await page.evaluate(() => {
      return (window as unknown as { __switchSamples?: Array<Record<string, number>> }).__switchSamples ?? [];
    });
    expect(samples.length).toBeGreaterThan(5);
    for (const sample of samples) {
      expect(sample.trackWidth).toBe(44);
      expect(sample.trackHeight).toBe(24);
      expect(sample.thumbWidth).toBe(20);
      expect(sample.thumbHeight).toBe(20);
      expect(sample.inside).toBe(1);
      expect(sample.centeredY).toBe(1);
    }

    // حالة disabled الصحيحة عند غياب الملف الشخصي.
    await page.evaluate(() => {
      (window as unknown as TestWindow).__aaniNearbyHarness?.setProfileNull();
    });
    await expect(toggle).toBeDisabled();
    expect((await measureSwitch(page)).disabled).toBe(true);
    expect((await measureSwitch(page)).ariaChecked).toBe('false');

    // نفس القياسات على مقاسات الهواتف المختلفة.
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 360, height: 640 },
      { width: 390, height: 844 },
      { width: 414, height: 896 },
      { width: 428, height: 926 },
      { width: 768, height: 1024 },
    ]) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(40);
      const measurement = await measureSwitch(page);
      expect(measurement.track.width, `عرض المسار على ${viewport.width}px`).toBe(44);
      expect(measurement.track.height, `ارتفاع المسار على ${viewport.width}px`).toBe(24);
      expect(measurement.thumb.width, `عرض المقبض على ${viewport.width}px`).toBe(20);
      expect(measurement.thumb.height, `ارتفاع المقبض على ${viewport.width}px`).toBe(20);
      expect(measurement.thumb.left).toBeGreaterThanOrEqual(measurement.track.left);
      expect(measurement.thumb.right).toBeLessThanOrEqual(measurement.track.right);
      expect(measurement.thumb.top).toBeGreaterThanOrEqual(measurement.track.top);
      expect(measurement.thumb.bottom).toBeLessThanOrEqual(measurement.track.bottom);
    }
  });
});

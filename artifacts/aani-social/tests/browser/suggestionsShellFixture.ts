import { expect, type Locator, type Page } from '@playwright/test';

// ============================================================================
// Shared fixture + navigation helpers for the Shell integration proofs:
// the harness mounts the app's real Shell, NotificationsModal and ProfilePage.
// The Supabase client is the in-memory App runtime test client; the
// aani_get_user_suggestions rows come from this fixture in memory, NOT from a
// real Supabase connection or the production database. The server signing
// route is covered separately by the API integration test.
// ============================================================================

export const SHELL_PAGE = '/suggestions-shell-test.html';
export const CURRENT_USER_ID = 'a0000000-0000-4000-8000-00000000000a';
export const ACTOR_ID = 'c0000000-0000-4000-8000-00000000000c';
export const FIRST_PAGE = 20;
export const TOTAL_SUGGESTIONS = 30;

const FIXTURE = 'public/story-media-test/square-1x1.svg';
const SIGNATURE = 'a'.repeat(40);
export const SIGNED_IMAGEKIT_TIMESTAMP = '4102444800';

export type SuggestionAvatarMode =
  | 'imagekit-signable'
  | 'storage'
  | 'none';

export function suggestionId(position: number): string {
  return `b0000000-0000-4000-8000-${String(position).padStart(12, '0')}`;
}

export function imageKitAvatarUrl(userId: string): string {
  return `https://ik.imagekit.io/anisocial/aani/${userId}/profile/avatar.webp`;
}

export function signedImageKitAvatarUrl(userId: string): string {
  return `${imageKitAvatarUrl(userId)}?ik-t=${SIGNED_IMAGEKIT_TIMESTAMP}&ik-s=${SIGNATURE}`;
}

export function storageAvatarUrl(userId: string): string {
  return `https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/${userId}/profile/avatar.webp`;
}

export function buildSuggestionRows(options: {
  count?: number;
  firstAvatar?: SuggestionAvatarMode;
  secondAvatar?: SuggestionAvatarMode;
} = {}): Array<Record<string, unknown>> {
  const count = options.count ?? TOTAL_SUGGESTIONS;
  return Array.from({ length: count }, (_, index) => {
    const position = index + 1;
    const id = suggestionId(position);
    let avatarUrl: string | null = null;
    if (position === 1 && options.firstAvatar) {
      avatarUrl = options.firstAvatar === 'imagekit-signable'
        ? imageKitAvatarUrl(id)
        : options.firstAvatar === 'storage'
          ? storageAvatarUrl(id)
          : null;
    }
    if (position === 2 && options.secondAvatar && options.secondAvatar !== 'none') {
      avatarUrl = options.secondAvatar === 'imagekit-signable'
        ? imageKitAvatarUrl(id)
        : storageAvatarUrl(id);
    }
    return {
      id,
      username: `suggested_${position}`,
      full_name: `حساب مقترح ${position}`,
      display_name: `حساب مقترح ${position}`,
      avatar_url: avatarUrl,
      is_verified: false,
      is_private: false,
      follows_me: false,
      mutual_count: 0,
      reason: 'discovery',
      reason_name: 'حساب مقترح لك',
    };
  });
}

export function buildShellFixture(options: {
  rows?: Array<Record<string, unknown>>;
  firstAvatar?: SuggestionAvatarMode;
  secondAvatar?: SuggestionAvatarMode;
} = {}) {
  const rows = options.rows ?? buildSuggestionRows({
    firstAvatar: options.firstAvatar,
    secondAvatar: options.secondAvatar,
  });
  return {
    rows,
    notifications: [
      {
        id: 'n-follow-1',
        user_id: CURRENT_USER_ID,
        content: 'بدأ بمتابعتك',
        type: 'follow',
        is_read: false,
        created_at: '2026-12-27T10:00:00.000Z',
        content_kind: null,
        metadata: null,
        reference_id: null,
        entity_id: null,
        actor_id: ACTOR_ID,
        comment_id: null,
      },
    ],
    profiles: [
      {
        id: CURRENT_USER_ID,
        username: 'account_a',
        full_name: 'Account A',
        display_name: 'Account A',
        avatar_url: null,
        gender: 'male',
        is_verified: false,
      },
      {
        id: ACTOR_ID,
        username: 'follower_actor',
        full_name: 'متابع تجريبي',
        display_name: 'متابع تجريبي',
        avatar_url: null,
        gender: 'male',
        is_verified: false,
      },
    ],
  };
}

export type AvatarRouteOptions = {
  /** فشل توقيع ImageKit من /api/media/imagekit-sign. */
  imageKitSignFails?: boolean;
  /** فشل توقيع تخزين Supabase (createSignedUrl). */
  storageSignFails?: boolean;
  /** فشل تحميل الرابط الموقّع نفسه (404) بعد نجاح التوقيع. */
  signedLoadFails?: boolean;
};

/** يسجّل اعتراض صور الاختبار: ImageKit يحتاج توقيعاً، وتخزين Supabase يوّقع. */
export async function installSuggestionsShellFixture(
  page: Page,
  fixture = buildShellFixture(),
  avatarOptions: AvatarRouteOptions = {},
): Promise<void> {
  const serveFixture = (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
    route.fulfill({ path: FIXTURE, contentType: 'image/svg+xml' });

  // ImageKit: الرابط المخزّن بلا توقيع يُرفض (403) كما في الملفات المحمية،
  // والموقّع الجديد من الخادم يُخدم صورة حقيقية.
  await page.route('https://ik.imagekit.io/**', route => {
    const url = route.request().url();
    if (!url.includes('ik-s=')) {
      return route.fulfill({ status: 403, contentType: 'text/plain', body: 'unsigned' });
    }
    if (avatarOptions.signedLoadFails) {
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' });
    }
    return serveFixture(route);
  });
  await page.route('**/api/media/imagekit-sign**', route => {
    if (avatarOptions.imageKitSignFails) {
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, error: 'forbidden' }),
      });
    }
    const requested = new URL(route.request().url()).searchParams.get('path') || '';
    // requested مثل /anisocial/aani/<uid>/profile/avatar.webp
    const signed = `https://ik.imagekit.io${requested}?ik-t=${SIGNED_IMAGEKIT_TIMESTAMP}&ik-s=${SIGNATURE}`;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        success: true,
        url: signed,
        expire: Number(SIGNED_IMAGEKIT_TIMESTAMP),
      }),
    });
  });
  // تخزين Supabase: الرابط القديم العام لا يُخدم؛ الموقّع من createSignedUrl.
  await page.route('https://auqqqwfjxrxizlmeweka.supabase.co/storage/**', route =>
    route.fulfill({ status: 404, contentType: 'text/plain', body: 'public url disabled' }));
  await page.route('https://storage.test.invalid/**', route => {
    if (avatarOptions.signedLoadFails) {
      return route.fulfill({ status: 404, contentType: 'text/plain', body: 'missing' });
    }
    return serveFixture(route);
  });

  await page.addInitScript(({ shellFixture, storageSignFails }) => {
    (window as unknown as { __aaniSuggestionsShellFixture?: unknown }).__aaniSuggestionsShellFixture = shellFixture;
    (window as unknown as { __aaniStorageSignFails?: unknown }).__aaniStorageSignFails = storageSignFails;
  }, { shellFixture: fixture, storageSignFails: avatarOptions.storageSignFails === true });
}

export async function openShell(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(SHELL_PAGE, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('feed-marker')).toBeVisible();
}

/**
 * Simulates a WebView/session restore that loses `aaniOverlayRestore` from the
 * saved notifications history entry: every `replaceState` write that carries
 * `aaniOverlayRestore` is stored without that field. The app still saves its
 * in-memory suggestions session and sets pendingSuggestionRestore, so the
 * fallback restore path is exercised on back navigation.
 */
export async function dropOverlayRestoreOnReplaceState(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = window.history.replaceState.bind(window.history);
    window.history.replaceState = ((state: unknown, unused: string, url?: string | URL | null) => {
      let next = state;
      if (state && typeof state === 'object' && 'aaniOverlayRestore' in (state as Record<string, unknown>)) {
        const copy = { ...(state as Record<string, unknown>) };
        delete copy.aaniOverlayRestore;
        next = copy;
        const holder = window as unknown as { __aaniStrippedOverlayRestore?: number };
        holder.__aaniStrippedOverlayRestore = (holder.__aaniStrippedOverlayRestore ?? 0) + 1;
      }
      return original(next, unused, url);
    }) as History['replaceState'];
  });
}

export async function openNotificationsFromShell(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'الإشعارات' });
  const dialog = page.getByRole('dialog');
  await expect(button).toBeVisible();
  // نقر الجرس قد يصل قبل جهوزية المعالج في WebKit أحياناً؛ نعيد المحاولة بينما
  // تبقى النافذة غير مفتوحة بدل إسقاط الاختبار على نقرة مفقودة.
  await expect(async () => {
    if (await dialog.isVisible()) return;
    await button.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

export function cardsOf(page: Page): Locator {
  return page.locator('.aani-notifications-list > article');
}

export function listOf(page: Page): Locator {
  return page.locator('.aani-notifications-list');
}

export async function openSuggestionsTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'الاقتراحات' }).click();
  await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
  await expect(cardsOf(page)).toHaveCount(FIRST_PAGE);
}

export async function suggestionCalls(page: Page): Promise<Array<{ limit: number; offset: number; seed: string }>> {
  return page.evaluate(() => {
    const holder = window as unknown as { __aaniSuggestionsShellCalls?: Array<{ limit: number; offset: number; seed: string }> };
    return holder.__aaniSuggestionsShellCalls ?? [];
  });
}

export async function loadAllSuggestions(page: Page): Promise<void> {
  const list = listOf(page);
  await list.evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(async () => cardsOf(page).count()).toBe(TOTAL_SUGGESTIONS);
  await expect(page.getByText('لا مزيد من الاقتراحات')).toBeVisible();
}

export async function dismissTwoAndScroll(page: Page): Promise<{ texts: string[]; scrollTop: number }> {
  for (let dismissed = 0; dismissed < 2; dismissed += 1) {
    await cardsOf(page).nth(0).getByRole('button', { name: 'تخطي الاقتراح' }).click();
  }
  await expect(cardsOf(page)).toHaveCount(TOTAL_SUGGESTIONS - 2);
  const list = listOf(page);
  await list.evaluate(element => {
    element.scrollTop = 520;
  });
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(520);
  return { texts: await cardsOf(page).allInnerTexts(), scrollTop: 520 };
}

export async function openSuggestionProfile(page: Page, index: number): Promise<string> {
  const card = cardsOf(page).nth(index);
  const cardText = await card.innerText();
  await card.locator('button[aria-label^="فتح ملف"]').click();
  await expect(page.getByTestId('profile-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('profile-path')).toContainText('/profile/b0000000-');
  return cardText;
}

export async function expectSuggestionsRestored(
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

/** إيماءة الرجوع من الحافة اليمنى على عنصر main الحقيقي في Shell. */
export async function swipeBackFromProfile(page: Page): Promise<void> {
  const result = await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>('main.main-content');
    if (!target) return 'no-shell-main';
    const makeTouch = (clientX: number, clientY: number): Touch => {
      if (typeof Touch === 'function') {
        try {
          return new Touch({ identifier: 1, target, clientX, clientY });
        } catch {
          // WebKit يعرّف Touch بلا مُنشئ عام.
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
      }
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
  expect(result, 'إيماءة سحب الحافة على Shell متاحة').toBe('dispatched');
}

export async function seedPreviousRoute(page: Page, previousPath: string, currentPath: string): Promise<void> {
  await page.evaluate(({ previous, current }) => {
    window.history.pushState({}, '', previous);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.history.pushState({}, '', current);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, { previous: previousPath, current: currentPath });
  await expect(page.getByTestId('feed-marker')).toBeVisible();
}

import { expect, test, type Page } from '@playwright/test';

const ID_A = 'a0000000-0000-4000-8000-00000000000a';
const ID_B = 'a0000000-0000-4000-8000-00000000000b';

function profileRow(id: string, username: string, name: string) {
  return {
    id,
    username,
    full_name: name,
    display_name: name,
    avatar_url: null,
    cover_url: null,
    cover_position_x: 50,
    cover_position_y: 50,
    bio: `${name} bio`,
    website: null,
    gender: 'male',
    is_private: false,
    is_nearby_visible: false,
    is_deactivated: false,
    is_verified: false,
    show_city: false,
    show_job: false,
    show_birth_date: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

const PROFILE_A = profileRow(ID_A, 'account_a', 'Account A');
const PROFILE_B = profileRow(ID_B, 'account_b', 'Account B');
const PROFILE_C = profileRow('c0000000-0000-4000-8000-00000000000c', 'account_c', 'Account C');

const OLD_MESSAGE = {
  id: '30000000-0000-4000-8000-00000000000a',
  sender_id: ID_A,
  recipient_id: ID_B,
  content: 'رسالة قديمة قبل الحظر',
  created_at: '2026-12-01T10:00:00.000Z',
  delivered_at: null,
  read_at: null,
};

async function openBlockHarness(page: Page, fixture: Record<string, unknown>) {
  await page.addInitScript((value) => {
    (window as unknown as { __aaniBlockFixture?: unknown }).__aaniBlockFixture = value;
  }, fixture);
  await page.goto('/blocking-test.html', { waitUntil: 'domcontentloaded' });
}

test('المحظور B يفتح ملف الحاظر A: شاشة «هذا المستخدم غير متوفر» وزر إغلاق فقط', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-b',
    path: `/profile/${ID_A}`,
    profiles: [PROFILE_B],
    blockStateByOther: { [ID_A]: 'blocked_by' },
  });

  const screen = page.getByTestId('profile-unavailable');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('هذا المستخدم غير متوفر');
  await expect(screen.getByRole('button', { name: 'إغلاق' })).toBeVisible();
  await expect(screen.locator('button')).toHaveCount(1);
  // لا اسم ولا صورة ولا غلاف ولا إحصاءات للحاظر
  await expect(page.getByText('Account A')).toHaveCount(0);
  await expect(page.locator('.profile-header-spacer')).toHaveCount(0);
});

test('الحاظر A يفتح ملف B: زر إلغاء الحظر مكان المتابعة ثم يعود زر المتابعة', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: `/profile/${ID_B}`,
    profiles: [PROFILE_A, PROFILE_B],
    blockStateByOther: { [ID_B]: 'blocked' },
    blockedIds: [ID_B],
    blockedList: [PROFILE_B],
  });

  const unblock = page.getByRole('button', { name: 'إلغاء الحظر' });
  await expect(unblock).toBeVisible();
  await expect(page.getByText('Account B', { exact: true }).first()).toBeVisible();

  await unblock.click();
  await expect(page.getByRole('button', { name: 'متابعة' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'إلغاء الحظر' })).toHaveCount(0);
});

test('البحث: A لا يجد B المحظور بينما يجد غيره', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/search',
    profiles: [PROFILE_A, PROFILE_B, PROFILE_C],
    blockedIds: [ID_B],
    blockStateByOther: { [ID_B]: 'blocked' },
  });

  const input = page.locator('.search-input');
  await input.fill('account_');
  await expect(page.locator(`.new-view a[href="/profile/${PROFILE_C.id}?from=search"]`)).toBeVisible();
  await expect(page.locator(`.new-view a[href="/profile/${ID_B}?from=search"]`)).toHaveCount(0);
  await expect(page.locator(`.new-view a[href="/profile/${ID_A}?from=search"]`)).toBeVisible();
});

test('البحث: B لا يجد A الذي حظره', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-b',
    path: '/search',
    profiles: [PROFILE_B, PROFILE_C],
    blockedIds: [],
    blockStateByOther: { [ID_A]: 'blocked_by' },
  });

  const input = page.locator('.search-input');
  await input.fill('account_b');
  await expect(page.locator(`.new-view a[href="/profile/${ID_B}?from=search"]`)).toBeVisible();
  await input.fill('account_a');
  await expect(page.locator('.new-view a[href^="/profile/"]')).toHaveCount(0);
});

test('المحادثة: B المحظور يرى شريط «هذا الحساب غير متوفر» بدل المحرر', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-b',
    path: `/messages/${ID_A}`,
    profiles: [PROFILE_B],
    messages: [OLD_MESSAGE],
    inboxSummaries: [],
    blockStateByOther: { [ID_A]: 'blocked_by' },
  });

  const bar = page.getByTestId('messages-blocked-unavailable');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('هذا الحساب غير متوفر');
  await expect(page.locator('form.messages-composer')).toHaveCount(0);
  await expect(page.locator('textarea')).toHaveCount(0);
  // السجل القديم محفوظ ولا يُحذف. الفحص على فقاعة الرسالة الظاهرة نفسها:
  // في WebKit قد يعيد span النص الداخلي (inline) صندوقاً بارتفاع صفر رغم
  // أن الفقاعة والنص ظاهران فعلاً.
  await expect(page.locator('.messages-bubble', { hasText: 'رسالة قديمة قبل الحظر' }).first()).toBeVisible();
});

test('المحادثة: A الحاظر يرى زر إلغاء الحظر مكان المحرر ويفتح المحرر بعد الضغط', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: `/messages/${ID_B}`,
    profiles: [PROFILE_A, PROFILE_B],
    messages: [OLD_MESSAGE],
    inboxSummaries: [],
    blockedIds: [ID_B],
    blockStateByOther: { [ID_B]: 'blocked' },
    blockedList: [PROFILE_B],
  });

  const unblockButton = page.getByTestId('messages-unblock-button');
  await expect(unblockButton).toBeVisible();
  await expect(unblockButton).toHaveText('إلغاء الحظر');
  await expect(page.locator('form.messages-composer')).toHaveCount(0);

  await unblockButton.click();
  await expect(page.locator('form.messages-composer')).toBeVisible();
  await expect(page.locator('form.messages-composer textarea')).toBeVisible();
  await expect(page.getByTestId('messages-unblock-button')).toHaveCount(0);
});

test('قائمة الحسابات المحظورة تعرض الحساب وتسمح بإلغاء الحظر', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/profile',
    profiles: [PROFILE_A, PROFILE_B],
    blockedIds: [ID_B],
    blockedList: [PROFILE_B],
    blockStateByOther: { [ID_B]: 'blocked' },
    follows: [],
    followRequests: [],
  });

  await expect(page.locator('.profile-screen')).toBeVisible();
  await page.getByRole('button', { name: 'المزيد من خيارات الملف الشخصي' }).click();
  await page.getByRole('button', { name: 'خصوصية الحساب' }).click();
  await page.getByRole('button', { name: 'الحسابات المحظورة' }).click();
  await expect(page.getByText('Account B')).toBeVisible();
  await page.getByRole('button', { name: 'إلغاء الحظر' }).click();
  await expect(page.getByText('Account B')).toHaveCount(0);
});

test('البحث يتحدث فوراً عند الحظر ورفع الحظر دون إعادة تحميل', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/search',
    profiles: [PROFILE_A, PROFILE_B, PROFILE_C],
    blockedIds: [],
    blockStateByOther: {},
  });

  const input = page.locator('.search-input');
  await input.fill('account_');
  const linkB = page.locator(`.new-view a[href="/profile/${ID_B}?from=search"]`);
  const linkC = page.locator(`.new-view a[href="/profile/${PROFILE_C.id}?from=search"]`);
  await expect(linkB).toBeVisible();
  await expect(linkC).toBeVisible();

  await page.evaluate(({ actor, target }) => {
    const fixture = (window as unknown as { __aaniBlockFixture: { blockedIds?: string[] } }).__aaniBlockFixture;
    fixture.blockedIds = [target];
    window.dispatchEvent(new CustomEvent('aani:block-changed', {
      detail: { actorId: actor, targetId: target, blocked: true },
    }));
  }, { actor: ID_A, target: ID_B });
  await expect(linkB).toHaveCount(0);
  await expect(linkC).toBeVisible();

  await page.evaluate(({ actor, target }) => {
    const fixture = (window as unknown as { __aaniBlockFixture: { blockedIds?: string[] } }).__aaniBlockFixture;
    fixture.blockedIds = [];
    window.dispatchEvent(new CustomEvent('aani:block-changed', {
      detail: { actorId: actor, targetId: target, blocked: false },
    }));
  }, { actor: ID_A, target: ID_B });
  await expect(linkB).toBeVisible();
});

test('المحادثة: الحظر من خيارات المحادثة يبدّل المحرر بزر إلغاء الحظر ثم يرفع الحظر', async ({ page }) => {
  page.on('dialog', dialog => { void dialog.accept(); });
  await openBlockHarness(page, {
    account: 'account-a',
    path: `/messages/${ID_B}`,
    profiles: [PROFILE_A, PROFILE_B],
    messages: [OLD_MESSAGE],
    inboxSummaries: [],
    blockedIds: [],
    blockStateByOther: {},
  });

  await expect(page.locator('form.messages-composer textarea')).toBeVisible();

  await page.getByRole('button', { name: 'خيارات المحادثة' }).click();
  await page.getByRole('menuitem', { name: 'الحظر' }).click();

  const unblockButton = page.getByTestId('messages-unblock-button');
  await expect(unblockButton).toBeVisible();
  await expect(page.locator('form.messages-composer')).toHaveCount(0);
  await expect(page.locator('.messages-bubble', { hasText: 'رسالة قديمة قبل الحظر' }).first()).toBeVisible();

  await unblockButton.click();
  await expect(page.locator('form.messages-composer textarea')).toBeVisible();
  await expect(page.getByTestId('messages-unblock-button')).toHaveCount(0);
});

test('الإشعارات: إشعار المحظور يختفي فوراً ويعود عند رفع الحظر', async ({ page }) => {
  const notification = {
    id: '70000000-0000-4000-8000-00000000000b',
    user_id: ID_A,
    actor_id: ID_B,
    type: 'like',
    content: 'أعجب بمنشورك',
    is_read: false,
    created_at: '2026-12-01T10:00:00.000Z',
  };
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/notifications',
    profiles: [PROFILE_A, PROFILE_B, PROFILE_C],
    notifications: [notification],
    blockedIds: [],
    blockStateByOther: {},
  });

  const rows = page.locator('button[aria-label="Account B أعجب بمنشورك"]');
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });

  await page.evaluate(({ actor, target }) => {
    const fixture = (window as unknown as { __aaniBlockFixture: { blockedIds?: string[] } }).__aaniBlockFixture;
    fixture.blockedIds = [target];
    window.dispatchEvent(new CustomEvent('aani:block-changed', {
      detail: { actorId: actor, targetId: target, blocked: true },
    }));
  }, { actor: ID_A, target: ID_B });
  await expect(rows).toHaveCount(0);

  await page.evaluate(({ actor, target }) => {
    const fixture = (window as unknown as { __aaniBlockFixture: { blockedIds?: string[] } }).__aaniBlockFixture;
    fixture.blockedIds = [];
    window.dispatchEvent(new CustomEvent('aani:block-changed', {
      detail: { actorId: actor, targetId: target, blocked: false },
    }));
  }, { actor: ID_A, target: ID_B });
  await expect(rows.first()).toBeVisible({ timeout: 20_000 });
});

type ChannelLogEntry = { topic: string; private: boolean };

async function readChannelLog(page: Page): Promise<ChannelLogEntry[]> {
  return await page.evaluate(() => (window as unknown as { __aaniChannelLog?: ChannelLogEntry[] }).__aaniChannelLog ?? []);
}

/**
 * قناة جلسات المكالمة (`aani-call-sessions-<owner>`) اشتراك postgres_changes
 * محصور بصفوف صاحبها عبر RLS ولا تنشر شيئاً، فهي القناة غير الخاصة الوحيدة
 * المسموح بها؛ ما عداها يجب أن يكون خاصاً (private) وألا يحمل معرّف الطرف الآخر.
 */
function expectOnlyPrivateChannels(log: ChannelLogEntry[]) {
  expect(
    log.every(entry => entry.private === true || entry.topic === `aani-call-sessions-${ID_A}`),
  ).toBe(true);
}

test('المكالمات: فشل RPC حالة الحظر يمنع المكالمة ولا يفتح أي قناة عامة', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/call',
    profiles: [PROFILE_A, PROFILE_B],
    blockStateError: true,
  });

  await page.getByTestId('start-call-audio').click();
  await expect(page.getByText('تعذر التحقق من حالة الحظر. حاول مرة أخرى.')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.aani-call-overlay')).toHaveCount(0);

  await page.waitForTimeout(300);
  const log = await readChannelLog(page);
  expect(log.length).toBeGreaterThan(0);
  expectOnlyPrivateChannels(log);
  expect(log.some(entry => entry.topic.includes(ID_B))).toBe(false);
});

test('المكالمات: الحظر المؤكد يمنع بدء المكالمة دون فتح قناة للطرف الآخر', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/call',
    profiles: [PROFILE_A, PROFILE_B],
    blockStateByOther: { [ID_B]: 'blocked' },
    blockedIds: [ID_B],
  });

  await page.getByTestId('start-call-audio').click();
  await expect(page.getByText('لا يمكن إجراء مكالمة مع هذا الحساب.')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.aani-call-overlay')).toHaveCount(0);

  await page.waitForTimeout(300);
  const log = await readChannelLog(page);
  expectOnlyPrivateChannels(log);
  expect(log.some(entry => entry.topic.includes(ID_B))).toBe(false);
});

test('المكالمات: فشل/انتهاء مهلة القناة الخاصة يعيد الاتصال بقناة خاصة فقط', async ({ page }) => {
  await openBlockHarness(page, {
    account: 'account-a',
    path: '/call',
    profiles: [PROFILE_A, PROFILE_B],
    channelStatus: 'TIMED_OUT',
    channelFailureCount: 1,
  });

  await expect.poll(
    async () => (await readChannelLog(page)).length,
    { timeout: 10_000 },
  ).toBeGreaterThan(1);

  const log = await readChannelLog(page);
  expectOnlyPrivateChannels(log);
  expect(
    log.every(entry => entry.topic === `aani-call-user-${ID_A}` || entry.topic === `aani-call-sessions-${ID_A}`),
  ).toBe(true);
});

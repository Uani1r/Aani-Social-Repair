import { expect, type Locator, type Page } from '@playwright/test';

import {
  buildSuggestionRows,
  cardsOf as suggestionCardsOf,
  CURRENT_USER_ID,
  installSuggestionsShellFixture,
  listOf,
  openNotificationsFromShell,
  openShell,
  suggestionCalls,
  TOTAL_SUGGESTIONS,
  type SuggestionAvatarMode,
} from './suggestionsShellFixture';

// ============================================================================
// Fixture + helpers for the notifications-back-restore proof: the same real
// Shell + real NotificationsModal harness as suggestions-restore.spec.ts, with
// an in-memory notifications list long enough to paginate (PAGE_SIZE = 20).
// Nothing here connects to Supabase or the network: the rows come from
// window.__aaniSuggestionsShellFixture and are served by the App runtime test
// client, which honours filters, ordering and .range pagination.
// ============================================================================

export const NOTIFICATIONS_PAGE_SIZE = 20;
export const TOTAL_NOTIFICATIONS = 26;

export type NotificationFixtureActor = {
  id: string;
  username: string;
  full_name: string;
  display_name: string;
  avatar_url: string | null;
  gender: string;
  is_verified: boolean;
};

/** خمسة أصحاب إشعارات مختلفون كي تتباعد بطاقات الإشعارات ولا تُدمج. */
export const NOTIFICATION_ACTORS: NotificationFixtureActor[] = [1, 2, 3, 4, 5].map(position => ({
  id: `c0000000-0000-4000-8000-00000000001${position}`,
  username: `notif_actor_${position}`,
  full_name: `صاحب إشعار ${position}`,
  display_name: `صاحب إشعار ${position}`,
  avatar_url: null,
  gender: 'male',
  is_verified: false,
}));

type NotificationRowSpec = {
  type: string;
  reference?: string;
  postId?: string;
  commentId?: string;
};

/**
 * صفوف الإشعارات بالترتيب الزمني (الأحدث أولاً — الصف 0 هو الأحدث).
 * الصفحة الأولى (0..19) تحمل مزيجاً من كل الأقسام (5 إعجابات، 6 تعليقات،
 * 4 متابعات، ردّان، 3 إعادات نشر) فيبقى كل قسم مصفّى أقصر من الشاشة فلا
 * يُحمّل «المزيد» تلقائياً، والصفحة الثانية (20..25) تكمل القائمة كي يُختبر
 * «تحميل المزيد» فعلياً في تبويب «الكل».
 * الصف 0 إعجاب بتعليق (يحمل comment_id) فيفتح وجهة التعليق، وبقية الإعجابات
 * إعجاب بمنشورات مختلفة فلا تُجمع في بطاقة واحدة.
 */
const NOTIFICATION_ROW_SPECS: NotificationRowSpec[] = [
  { type: 'like', reference: 'post-a', postId: 'post-a', commentId: 'cmt-a' },
  { type: 'comment', postId: 'post-c1', commentId: 'cmt-c1' },
  { type: 'follow' },
  { type: 'like', reference: 'post-b' },
  { type: 'comment', postId: 'post-c2', commentId: 'cmt-c2' },
  { type: 'like', reference: 'post-c' },
  { type: 'follow' },
  { type: 'reply', postId: 'post-c3', commentId: 'cmt-r1' },
  { type: 'like', reference: 'post-d' },
  { type: 'comment', postId: 'post-c4', commentId: 'cmt-c4' },
  { type: 'follow' },
  { type: 'reply', postId: 'post-c5', commentId: 'cmt-r2' },
  { type: 'repost', reference: 'post-rp1' },
  { type: 'comment', postId: 'post-c6', commentId: 'cmt-c6' },
  { type: 'like', reference: 'post-e' },
  { type: 'follow' },
  { type: 'comment', postId: 'post-c7', commentId: 'cmt-c7' },
  { type: 'repost', reference: 'post-rp2' },
  { type: 'comment', postId: 'post-c8', commentId: 'cmt-c8' },
  { type: 'repost', reference: 'post-rp3' },
  { type: 'like', reference: 'post-f' },
  { type: 'like', reference: 'post-g' },
  { type: 'comment', postId: 'post-c9', commentId: 'cmt-c9' },
  { type: 'follow' },
  { type: 'repost', reference: 'post-rp4' },
  { type: 'like', reference: 'post-h' },
];

const NOTIFICATION_CONTENT: Record<string, string> = {
  like: 'أعجب بمنشورك',
  comment: 'علّق على منشورك',
  reply: 'ردّ على تعليقك',
  follow: 'بدأ بمتابعتك',
  repost: 'أعاد نشر منشورك',
};

export function buildNotificationRows(): Array<Record<string, unknown>> {
  const baseTime = Date.UTC(2026, 11, 27, 12, 0, 0);
  return NOTIFICATION_ROW_SPECS.map((spec, index) => ({
    id: `n-${String(index).padStart(2, '0')}`,
    user_id: CURRENT_USER_ID,
    content: NOTIFICATION_CONTENT[spec.type] ?? 'إشعار تجريبي',
    type: spec.type,
    is_read: false,
    created_at: new Date(baseTime - index * 60_000).toISOString(),
    content_kind: null,
    metadata: null,
    reference_id: spec.reference ?? null,
    entity_id: null,
    actor_id: NOTIFICATION_ACTORS[index % NOTIFICATION_ACTORS.length].id,
    comment_id: spec.commentId ?? null,
    post_id: spec.postId ?? null,
  }));
}

/**
 * أربعة إشعارات وجهاتها الداخلية: ريلز، قصة، محادثة، مكالمة. تواريخها أحدث من
 * صفوف القائمة الأساسية فتظهر أولاً (البطاقات 0..3) في تبويب «الكل»، والبطاقتان
 * 0 و1 في تبويب «الإعجابات». إشعارا المحادثة والمكالمة من النوعين القديمين
 * اللذين تُخفيهما القائمة العامة عمداً، ويفعّل الهارنس إظهارهما للاختبار وحده.
 */
export function buildDestinationNotificationRows(): Array<Record<string, unknown>> {
  const baseTime = Date.UTC(2026, 11, 27, 12, 0, 0);
  const actor = (position: number) => NOTIFICATION_ACTORS[position % NOTIFICATION_ACTORS.length].id;
  const row = (
    id: string,
    position: number,
    fields: Record<string, unknown>,
  ): Record<string, unknown> => ({
    id,
    user_id: CURRENT_USER_ID,
    content: 'إشعار وجهة تجريبي',
    type: 'like',
    is_read: false,
    created_at: new Date(baseTime + (4 - position) * 60_000).toISOString(),
    content_kind: null,
    metadata: null,
    reference_id: null,
    entity_id: null,
    actor_id: actor(position),
    comment_id: null,
    post_id: null,
    ...fields,
  });
  return [
    row('dest-reel', 0, {
      type: 'like',
      content: 'أعجب بمنشورك',
      reference_id: 'post-reel-1',
      post_id: 'post-reel-1',
      actor_id: actor(0),
    }),
    row('dest-story', 1, {
      type: 'like',
      content: 'أعجب بقصتك',
      reference_id: 'story-dest-1',
      metadata: {
        kind: 'story_like',
        story_id: 'story-dest-1',
        story_owner_id: actor(1),
      },
      actor_id: actor(1),
    }),
    row('dest-message', 2, {
      type: 'message',
      content: 'رسالة جديدة',
      actor_id: actor(2),
    }),
    row('dest-call', 3, {
      type: 'call',
      content: 'اتصل بك',
      reference_id: 'call-dest-1',
      actor_id: actor(3),
    }),
  ];
}

export function buildNotificationsShellFixture(options: {
  firstAvatar?: SuggestionAvatarMode;
  secondAvatar?: SuggestionAvatarMode;
  destinations?: boolean;
} = {}) {
  return {
    rows: buildSuggestionRows(options),
    notifications: options.destinations
      ? [...buildDestinationNotificationRows(), ...buildNotificationRows()]
      : buildNotificationRows(),
    notificationsIncludeLegacyTypes: options.destinations === true,
    posts: options.destinations ? [{ id: 'post-reel-1', type: 'reel' }] : undefined,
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
      ...NOTIFICATION_ACTORS,
    ],
  };
}

export async function installNotificationsShellFixture(
  page: Page,
  options: { destinations?: boolean } = {},
): Promise<void> {
  await installSuggestionsShellFixture(page, buildNotificationsShellFixture(options));
}

export function notificationCards(page: Page): Locator {
  return page.locator('.aani-notifications-list > article');
}

/** نطاقات صفحات قائمة الإشعارات التي طلبها التطبيق فعلاً (0..19 ثم 20..39). */
export async function notificationPages(page: Page): Promise<Array<{ from: number; to: number }>> {
  return page.evaluate(() => {
    const holder = window as unknown as { __aaniNotificationsShellPages?: Array<{ from: number; to: number }> };
    return holder.__aaniNotificationsShellPages ?? [];
  });
}

export async function openNotifications(page: Page): Promise<void> {
  await openShell(page);
  await openNotificationsFromShell(page);
  await expect(notificationCards(page).first()).toBeVisible();
}

/** اختيار قسم من أقسام الإشعارات والتحقق من ظهوره محدداً. */
export async function selectNotificationsTab(page: Page, label: string): Promise<void> {
  await page.getByRole('tab', { name: label }).click();
  await expect(page.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true');
}

/** لقطة كاملة لما تعرضه الشاشة الآن: القسم والنصوص والترتيب والتمرير والصفحات. */
export async function notificationsSnapshot(page: Page, tabLabel: string): Promise<{
  tab: string;
  texts: string[];
  scrollTop: number;
  pages: Array<{ from: number; to: number }>;
}> {
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('tab', { name: tabLabel })).toHaveAttribute('aria-selected', 'true');
  await settleNotificationsList(page);
  const texts = await notificationCards(page).allInnerTexts();
  const scrollTop = await listOf(page).evaluate(element => element.scrollTop);
  return { tab: tabLabel, texts, scrollTop, pages: await notificationPages(page) };
}

/**
 * ينتظر استقرار القائمة بعد اختيار القسم: القائمة الأقصر من الشاشة تجعل
 * مراقب «المزيد» يطلب الصفحة الثانية تلقائياً، فلا تُؤخذ اللقطة قبل ثبات
 * عدد البطاقات.
 */
export async function settleNotificationsList(page: Page): Promise<void> {
  let previous = -1;
  let stableChecks = 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const count = await notificationCards(page).count();
    stableChecks = count === previous && count > 0 ? stableChecks + 1 : 0;
    previous = count;
    if (stableChecks >= 4) return;
    await page.waitForTimeout(100);
  }
}

/** يمرّر قائمة الإشعارات إلى موضع محدّد ويعيد الموضع الفعلي بعد التقييد. */
export async function scrollNotificationsTo(page: Page, top: number): Promise<number> {
  const achieved = await listOf(page).evaluate((element, value) => {
    element.scrollTop = value;
    return element.scrollTop;
  }, top);
  await expect.poll(() => listOf(page).evaluate(element => element.scrollTop)).toBe(achieved);
  return achieved;
}

/** يمرّر القائمة إلى أسفلها حتى تُحمَّل الصفحة التالية (تحميل المزيد). */
export async function loadMoreNotifications(page: Page, expectedCards: number): Promise<void> {
  await listOf(page).evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(async () => notificationCards(page).count()).toBe(expectedCards);
}

/** فتح الملف الشخصي لصاحب الإشعار من صورة البطاقة (رابط الصورة الموحّد). */
export async function openNotificationActorProfile(page: Page, cardIndex: number): Promise<void> {
  const card = notificationCards(page).nth(cardIndex);
  // نقرة DOM حقيقية على الرابط بلا تمرير تلقائي من المشغّل: تمرير القائمة قبل
  // النقر يغيّر موضع التمرير المحفوظ فيُفسد قياس الاستعادة.
  await card.locator('a[aria-label^="الانتقال إلى ملف"]').dispatchEvent('click');
  await expect(page.getByTestId('profile-route')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** فتح وجهة الإشعار من نص البطاقة (المنشور/التعليق/الملف الشخصي...). */
export async function openNotificationCard(page: Page, cardIndex: number): Promise<void> {
  await notificationCards(page).nth(cardIndex).locator('button').first().dispatchEvent('click');
}

/** الرجوع (زر المتصفح/الهاتف) والتحقق من استعادة الشاشة كما كانت بالضبط. */
export async function goBackAndExpectNotificationsRestored(
  page: Page,
  snapshot: { tab: string; texts: string[]; scrollTop: number; pages: Array<{ from: number; to: number }> },
): Promise<void> {
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId('profile-route')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: snapshot.tab })).toHaveAttribute('aria-selected', 'true');
  await settleNotificationsList(page);
  const restored = {
    texts: await notificationCards(page).allInnerTexts(),
    pages: await notificationPages(page),
    scrollTop: await settledScrollTop(page),
  };
  // القائمة بترتيبها والصفحات المحمّلة نفسها (بلا جلب صفحة أولى ولا أي صفحة).
  const debugInfo = await page.evaluate(() => JSON.stringify({
    debug: (window as unknown as { __aaniNotifyDebug?: unknown }).__aaniNotifyDebug ?? null,
    scrollNow: document.querySelector<HTMLElement>('.aani-notifications-list')?.scrollTop ?? -1,
    maxScroll: (() => {
      const list = document.querySelector<HTMLElement>('.aani-notifications-list');
      return list ? list.scrollHeight - list.clientHeight : -1;
    })(),
  }));
  expect({ texts: restored.texts, pages: restored.pages, dbg: debugInfo }).toEqual({
    texts: snapshot.texts,
    pages: snapshot.pages,
    dbg: debugInfo,
  });
  // وموضع التمرير نفسه بدقة بيكسل واحد.
  const debug = await page.evaluate(() => JSON.stringify(
    (window as unknown as { __aaniNotifyDebug?: unknown }).__aaniNotifyDebug ?? null,
  ));
  expect(restored.scrollTop, `موضع التمرير المستعاد [${debug}]`).toBeGreaterThanOrEqual(snapshot.scrollTop - 1);
  expect(restored.scrollTop, 'موضع التمرير المستعاد').toBeLessThanOrEqual(snapshot.scrollTop + 1);
}

/** ينتظر ثبات موضع تمرير القائمة (تكتمل الاستعادة على إطارات الرسم). */
export async function settledScrollTop(page: Page): Promise<number> {
  let previous = Number.NaN;
  let stableChecks = 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const current = await listOf(page).evaluate(element => element.scrollTop);
    stableChecks = current === previous ? stableChecks + 1 : 0;
    previous = current;
    if (stableChecks >= 4) return current;
    await page.waitForTimeout(100);
  }
  return previous;
}

/** تأكيد أن الانتقال الجديد إلى الرئيسية لا يستعيد الإشعارات. */
export async function expectNoNotificationsDialog(page: Page): Promise<void> {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('feed-route')).toBeVisible();
}

// ---------------------------------------------------------------------------
// Suggestions helpers reused for the non-regression proof (test 14)
// ---------------------------------------------------------------------------

export async function openSuggestionsTab(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'الاقتراحات' }).click();
  await expect(page.getByRole('tab', { name: 'الاقتراحات' })).toHaveAttribute('aria-selected', 'true');
  await expect(suggestionCardsOf(page)).toHaveCount(NOTIFICATIONS_PAGE_SIZE);
}

export async function loadAllSuggestions(page: Page): Promise<void> {
  await listOf(page).evaluate(element => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(async () => suggestionCardsOf(page).count()).toBe(TOTAL_SUGGESTIONS);
}

export async function openSuggestionProfileForRestore(page: Page, index: number): Promise<string> {
  const card = suggestionCardsOf(page).nth(index);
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
  await expect(suggestionCardsOf(page)).toHaveCount(expectedTexts.length);
  expect(await suggestionCardsOf(page).allInnerTexts()).toEqual(expectedTexts);
  await expect.poll(async () => {
    const current = await listOf(page).evaluate(element => element.scrollTop);
    return Math.abs(current - expectedScrollTop);
  }).toBeLessThanOrEqual(1);
}

export { listOf, openShell, suggestionCalls };

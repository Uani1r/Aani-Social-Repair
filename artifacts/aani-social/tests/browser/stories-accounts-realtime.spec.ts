import { expect, test, type BrowserContext } from '@playwright/test';
import { createClient, type Session } from '@supabase/supabase-js';

// ============================================================================
// تكامل حقيقي للحسابين A وB: جلستان مستقلتان عبر Supabase Auth، ونشر قصة B
// فعلياً في قاعدة الاختبار عبر RLS/PostgREST، ثم وصول INSERT إلى شريط A عبر
// Realtime الفعلي (websocket) دون إعادة تحميل الصفحة.
// ============================================================================

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY
  ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  ?? '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const APP_ORIGIN = 'http://127.0.0.1:4182';
const STORY_IMAGE = `${APP_ORIGIN}/icons/icon-192.png`;

type HarnessControl = {
  readonly userId: string | null;
  readonly hasLoaded: boolean;
  readonly supabaseUrl: string;
  readonly realtimeEvents: number;
  readonly probeEvents: number;
  readonly probeNotes: string[];
  channelStates: () => string[];
  realtimeAuthInfo: () => { hasToken: boolean; sub: string | null; role: string | null };
  refetch: () => Promise<void>;
  publishStory: (input: { mediaUrl: string; caption: string }) => Promise<string>;
};

type HarnessWindow = {
  __aaniStoriesTest?: HarnessControl;
};

function storageKeyFor(supabaseUrl: string): string {
  const host = new URL(supabaseUrl).hostname;
  return `sb-${host.split('.')[0]}-auth-token`;
}

async function seedSession(context: BrowserContext, session: Session, storageKey: string): Promise<void> {
  await context.addInitScript(({ key, stored }) => {
    window.localStorage.setItem(key, JSON.stringify(stored));
  }, { key: storageKey, stored: session });
}

async function recordWebSocketFrames(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const frames: Array<{ dir: 'in' | 'out'; data: string }> = [];
    (window as unknown as { __wsFrames?: typeof frames }).__wsFrames = frames;
    const decode = (value: unknown): string => {
      if (typeof value === 'string') return value;
      if (value instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(value));
      if (ArrayBuffer.isView(value)) {
        return new TextDecoder().decode(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      }
      return '[binary]';
    };
    const NativeWebSocket = window.WebSocket;
    class RecordingWebSocket extends NativeWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener('message', (event) => {
          frames.push({ dir: 'in', data: decode(event.data).slice(0, 1200) });
          if (frames.length > 120) frames.shift();
        });
      }
      send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void {
        frames.push({ dir: 'out', data: decode(data).slice(0, 1200) });
        if (frames.length > 120) frames.shift();
        super.send(data as string);
      }
    }
    window.WebSocket = RecordingWebSocket as unknown as typeof WebSocket;
  });
}

const storyItemFor = (page: import('@playwright/test').Page, username: string) =>
  page.locator('.unified-story-item').filter({
    has: page.locator('.unified-story-username', { hasText: username }),
  });

test('A يستقبل قصة B المنشورة فعلياً عبر Realtime دون إعادة تحميل', async ({ browser }) => {
  expect(SUPABASE_URL, 'VITE_SUPABASE_URL must point at the local test Supabase').toBeTruthy();
  expect(SUPABASE_ANON_KEY, 'VITE_SUPABASE_ANON_KEY must be set').toBeTruthy();
  expect(SUPABASE_SERVICE_ROLE_KEY, 'SUPABASE_SERVICE_ROLE_KEY must be set').toBeTruthy();

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const password = `Pass-${suffix}-A1!`;
  const usernameA = `real_a_${suffix}`;
  const usernameB = `real_b_${suffix}`;
  const emailA = `${usernameA}@test.local`;
  const emailB = `${usernameB}@test.local`;

  const createdA = await admin.auth.admin.createUser({ email: emailA, password, email_confirm: true });
  expect(createdA.error, createdA.error?.message).toBeNull();
  const createdB = await admin.auth.admin.createUser({ email: emailB, password, email_confirm: true });
  expect(createdB.error, createdB.error?.message).toBeNull();
  const userA = createdA.data.user;
  const userB = createdB.data.user;
  if (!userA || !userB) throw new Error('Failed to create test users A and B');

  const profileInsert = await admin.from('profiles').insert([
    {
      id: userA.id,
      username: usernameA,
      full_name: 'Real Account A',
      display_name: 'Real Account A',
      avatar_url: null,
      gender: null,
      is_verified: false,
    },
    {
      id: userB.id,
      username: usernameB,
      full_name: 'Real Account B',
      display_name: 'Real Account B',
      avatar_url: null,
      gender: null,
      is_verified: false,
    },
  ]);
  expect(profileInsert.error, profileInsert.error?.message).toBeNull();

  const followInsert = await admin.from('follows').insert({
    follower_id: userA.id,
    following_id: userB.id,
  });
  expect(followInsert.error, followInsert.error?.message).toBeNull();

  const clientA = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const clientB = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const signInA = await clientA.auth.signInWithPassword({ email: emailA, password });
  expect(signInA.error, signInA.error?.message).toBeNull();
  const signInB = await clientB.auth.signInWithPassword({ email: emailB, password });
  expect(signInB.error, signInB.error?.message).toBeNull();
  const sessionA = signInA.data.session;
  const sessionB = signInB.data.session;
  if (!sessionA || !sessionB) throw new Error('Failed to create independent sessions A and B');
  expect(sessionA.user.id).not.toBe(sessionB.user.id);

  const storageKey = storageKeyFor(SUPABASE_URL);
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  await seedSession(contextA, sessionA, storageKey);
  await seedSession(contextB, sessionB, storageKey);
  await recordWebSocketFrames(contextA);

  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageErrorsA: string[] = [];
  const consoleA: string[] = [];
  const consoleB: string[] = [];
  pageA.on('pageerror', error => pageErrorsA.push(`${error.name}: ${error.message}`));
  pageA.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      const line = `[A ${message.type()}] ${message.text()}`;
      consoleA.push(line);
      console.log(line);
    }
  });
  pageB.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      const line = `[B ${message.type()}] ${message.text()}`;
      consoleB.push(line);
      console.log(line);
    }
  });

  try {
    await pageA.goto('/stories-realtime-test.html', { waitUntil: 'domcontentloaded' });
    await pageB.goto('/stories-realtime-test.html', { waitUntil: 'domcontentloaded' });

    await expect.poll(
      () => pageA.evaluate(() => (window as unknown as HarnessWindow).__aaniStoriesTest?.userId ?? null),
      { timeout: 20_000 },
    ).toBe(userA.id);
    await expect.poll(
      () => pageB.evaluate(() => (window as unknown as HarnessWindow).__aaniStoriesTest?.userId ?? null),
      { timeout: 20_000 },
    ).toBe(userB.id);

    expect(
      await pageA.evaluate(() => (window as unknown as HarnessWindow).__aaniStoriesTest?.supabaseUrl ?? ''),
    ).toBe(SUPABASE_URL);

    // A أنهى الجلب الأولي (لا قصص بعد) واشترك في قناة Realtime الفعلية.
    await expect.poll(
      () => pageA.evaluate(() => (window as unknown as HarnessWindow).__aaniStoriesTest?.hasLoaded === true),
      { timeout: 20_000 },
    ).toBe(true);
    await expect.poll(
      () => pageA.evaluate(() => (window as unknown as HarnessWindow).__aaniStoriesTest?.channelStates?.() ?? []),
      { timeout: 20_000 },
    ).toContain('joined');

    const strip = pageA.locator('.unified-story-strip');
    await expect(strip).toBeVisible({ timeout: 20_000 });
    await expect(pageA.locator('.unified-story-item')).toHaveCount(1); // قصتك فقط

    // Readiness barrier: Realtime needs a short moment after the channel join
    // before the server's Postgres Changes subscription is active. Retry a real
    // probe insert until A receives one, then publish B's story.
    let pipelineReady = false;
    for (let attempt = 0; attempt < 15 && !pipelineReady; attempt += 1) {
      const readyNote = `ready-${attempt}-${suffix}`;
      const readyInsert = await admin.from('realtime_probe').insert({
        id: Date.now() + attempt,
        owner_id: userA.id,
        story_id: null,
        note: readyNote,
      });
      expect(readyInsert.error, readyInsert.error?.message).toBeNull();
      await pageA.waitForTimeout(800);
      pipelineReady = await pageA.evaluate((note) => {
        const control = (window as unknown as HarnessWindow).__aaniStoriesTest;
        return control?.probeNotes?.includes(note) ?? false;
      }, readyNote);
    }
    expect(pipelineReady, 'the realtime pipeline must deliver an event before publishing').toBe(true);
    await pageA.waitForTimeout(300);
    const timeOriginBefore = await pageA.evaluate(() => performance.timeOrigin);

    // B ينشر قصة فعلياً عبر جلسته المستقلة (RLS + PostgREST).
    const storyId = await pageB.evaluate(async ({ mediaUrl, caption }) => {
      const control = (window as unknown as HarnessWindow).__aaniStoriesTest;
      if (!control) throw new Error('Harness is not ready in B session');
      return await control.publishStory({ mediaUrl, caption });
    }, { mediaUrl: STORY_IMAGE, caption: 'قصة B المنشورة فعلياً عبر Realtime' });
    expect(storyId).toBeTruthy();

    const stored = await admin.from('stories').select('id,user_id,caption').eq('id', storyId).single();
    expect(stored.error, stored.error?.message).toBeNull();
    expect(stored.data?.user_id).toBe(userB.id);

    // تصل القصة إلى شريط A دون أي إعادة تحميل أو تفاعل.
    const accountBItem = storyItemFor(pageA, usernameB);
    try {
      await expect(accountBItem).toHaveCount(1, { timeout: 20_000 });
      await expect(accountBItem).toBeVisible();
    } catch (error) {
      // Diagnostics: one plain row (only auth.uid equality) and one row that
      // also exercises the actual aani_can_view_story policy function.
      const probeInsert = await admin
        .from('realtime_probe')
        .insert([
          { id: Date.now(), owner_id: userA.id, story_id: null, note: 'plain' },
          { id: Date.now() + 1, owner_id: userA.id, story_id: storyId, note: 'story_policy' },
        ]);
      await pageA.waitForTimeout(1000);
      const diagnostics = await pageA.evaluate(async () => {
        const control = (window as unknown as HarnessWindow).__aaniStoriesTest;
        const before = document.querySelectorAll('.unified-story-item').length;
        await control?.refetch();
        await new Promise(resolve => setTimeout(resolve, 500));
        return {
          channels: control?.channelStates?.() ?? [],
          realtimeAuth: control?.realtimeAuthInfo?.() ?? null,
          realtimeEvents: control?.realtimeEvents ?? 0,
          probeEvents: control?.probeEvents ?? 0,
          probeNotes: control?.probeNotes ?? [],
          itemsBeforeRefetch: before,
          itemsAfterRefetch: document.querySelectorAll('.unified-story-item').length,
          usernames: [...document.querySelectorAll('.unified-story-username')].map(node => node.textContent),
          wsFrames: ((window as unknown as {
            __wsFrames?: Array<{ dir: 'in' | 'out'; data: string }>;
          }).__wsFrames ?? [])
            .filter(frame => /stories|join|access_token|postgres_changes|phx_reply|phx_error|phx_join|realtime_probe/.test(frame.data))
            .slice(-6)
            .map(frame => ({ dir: frame.dir, data: frame.data.slice(0, 500) })),
        };
      });
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\n`
        + `A console: ${consoleA.join(' | ')}\n`
        + `B console: ${consoleB.join(' | ')}\n`
        + `probe insert error: ${probeInsert.error?.message ?? 'none'}\n`
        + `diagnostics: ${JSON.stringify(diagnostics)}`,
      );
    }
    await expect(pageA.locator('.unified-story-item')).toHaveCount(2);
    expect(await pageA.evaluate(() => performance.timeOrigin)).toBe(timeOriginBefore);
    expect(pageErrorsA).toEqual([]);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

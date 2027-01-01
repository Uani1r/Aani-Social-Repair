import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  SUPPORT_MAX_FILE_BYTES,
  isImageMime,
  supportFileSizeLabel,
  validateSupportFile,
} from './validation';
import { createSupportChatAdapter } from './supportChatAdapter';
import { ADMIN_PERMISSION_BY_KEY, adminIsDelegable } from '@/features/admin-panel/permissions/catalog';
import { CONSOLE_SECTIONS } from '@/features/admin-panel/console/sections';

const ADAPTER_SOURCE = readFileSync(new URL('./supportChatAdapter.ts', import.meta.url), 'utf8');
const PAGE_SOURCE = readFileSync(new URL('./SupportChatPage.tsx', import.meta.url), 'utf8');
const PROFILE_SOURCE = readFileSync(new URL('../../pages/ProfilePage.tsx', import.meta.url), 'utf8');
const APP_SOURCE = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');

test('الأنواع المسموحة للمرفقات: الصور والمستندات فقط ورفض ZIP وHTML', () => {
  assert.equal(validateSupportFile({ name: 'photo.jpg', type: 'image/jpeg', size: 100 }).ok, true);
  assert.equal(validateSupportFile({ name: 'doc.pdf', type: 'application/pdf', size: 100 }).ok, true);
  assert.equal(validateSupportFile({ name: 'sheet.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 100 }).ok, true);
  assert.equal(validateSupportFile({ name: 'data.csv', type: 'text/csv', size: 100 }).ok, true);
  assert.equal(validateSupportFile({ name: 'archive.zip', type: 'application/zip', size: 100 }).ok, false);
  assert.equal(validateSupportFile({ name: 'page.html', type: 'text/html', size: 100 }).ok, false);
  assert.equal(validateSupportFile({ name: 'script.js', type: 'text/javascript', size: 100 }).ok, false);
  assert.equal(validateSupportFile({ name: 'malware.exe', type: 'application/octet-stream', size: 100 }).ok, false);
  assert.equal(validateSupportFile({ name: 'fake.jpg', type: 'application/pdf', size: 100 }).ok, false);
  const over = validateSupportFile({ name: 'big.pdf', type: 'application/pdf', size: SUPPORT_MAX_FILE_BYTES + 1 });
  assert.equal(over.ok, false);
  if (!over.ok) assert.match(over.error, /5MB/);
});

test('تنسيق الحجم وتمييز الصور', () => {
  assert.equal(supportFileSizeLabel(2048), '2 KB');
  assert.equal(supportFileSizeLabel(2 * 1024 * 1024), '2.0 MB');
  assert.equal(isImageMime('image/png'), true);
  assert.equal(isImageMime('application/pdf'), false);
});

test('لا localStorage ولا مفتاح تجريبي ولا Adapter وهمي في شاشة الدعم والمحوّل', () => {
  for (const source of [ADAPTER_SOURCE, PAGE_SOURCE]) {
    assert.equal(source.includes('aani_support_thread_demo_v1'), false);
    assert.equal(source.includes('DEMO_STORAGE_KEY'), false);
    assert.equal(/localStorage\s*[.[]/.test(source), false);
    assert.equal(source.includes('window.SupportChatAdapter'), false);
    assert.equal(source.includes('SupportChatAdapterAdapter'), false);
  }
  for (const method of [
    'loadOrCreateThread',
    'loadMessages',
    'sendMessage',
    'uploadAttachment',
    'getAttachmentUrl',
    'subscribeToThread',
    'linkGuestThreadToUser',
    'closeGuestSession',
  ]) {
    assert.ok(ADAPTER_SOURCE.includes(`${method}(`), `المحوّل ينقصه ${method}`);
  }
});

test('المحوّل يتصل بمسارات الخادم الحقيقية بهوية الجلسة وidempotency', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init || {} });
    if (url.endsWith('/api/support/session')) {
      return new Response(JSON.stringify({
        success: true,
        actor: { kind: 'guest' },
        thread: { id: 't1', status: 'open', createdAt: '2026-01-01T00:00:00Z', lastActivityAt: '2026-01-01T00:00:00Z', expiresAt: '2026-01-08T00:00:00Z', channelTopic: 'support:t1:secret' },
        messages: [],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/api/support/thread')) {
      return new Response(JSON.stringify({
        success: true,
        actor: { kind: 'guest' },
        thread: { id: 't1', status: 'open', createdAt: '2026-01-01T00:00:00Z', lastActivityAt: '2026-01-01T00:00:00Z', expiresAt: '2026-01-08T00:00:00Z', channelTopic: 'support:t1:secret' },
        messages: [],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/api/support/messages')) {
      return new Response(JSON.stringify({
        success: true,
        duplicate: false,
        message: { id: 'm1', senderType: 'user', body: 'hi', createdAt: '2026-01-01T00:01:00Z', idempotencyKey: 'k1', attachment: null },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/api/support/attachments/t1/url')) {
      return new Response(JSON.stringify({ success: true, url: 'https://signed.example/a', expiresIn: 300 }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/api/support/attachments')) {
      return new Response(JSON.stringify({ success: true, attachment: { id: 'a1', fileName: 'p.png', mimeType: 'image/png', fileSize: 4 } }), { status: 201, headers: { 'content-type': 'application/json' } });
    }
    if (url.endsWith('/api/support/link') || url.endsWith('/api/support/close-guest-session')) {
      return new Response(JSON.stringify({ success: true, actor: { kind: 'account', userId: 'u1' }, thread: { id: 't2', status: 'open', createdAt: '2026-01-01T00:00:00Z', lastActivityAt: '2026-01-01T00:00:00Z', expiresAt: '2026-01-08T00:00:00Z', channelTopic: 'support:t2:secret' }, messages: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ success: false, error: 'unexpected' }), { status: 500 });
  };
  const adapter = createSupportChatAdapter({
    fetchImpl: fetchImpl as typeof fetch,
    getAccessToken: async () => 'token-123',
    resolveUrl: (path) => `https://api.example${path}`,
  });

  const session = await adapter.loadOrCreateThread();
  assert.equal(session.thread.id, 't1');
  assert.equal(calls[0].url, 'https://api.example/api/support/session');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal((calls[0].init.headers as Record<string, string>).authorization, 'Bearer token-123');
  assert.equal(calls[0].init.credentials, 'include');

  const sent = await adapter.sendMessage({ threadId: 't1', body: 'hi', idempotencyKey: 'k1' });
  assert.equal(sent.ok, true);
  assert.equal(sent.message.id, 'm1');
  const sentBody = JSON.parse(String(calls[1].init.body));
  assert.equal(sentBody.threadId, 't1');
  assert.equal(sentBody.idempotencyKey, 'k1');

  const file = {
    name: 'p.png',
    type: 'image/png',
    size: 4,
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
  } as unknown as File;
  const uploaded = await adapter.uploadAttachment('t1', file);
  assert.equal(uploaded.id, 'a1');
  const uploadCall = calls.find((call) => call.url.endsWith('/api/support/attachments') && call.init.method === 'POST');
  assert.ok(uploadCall);
  assert.equal((uploadCall!.init.headers as Record<string, string>)['x-aani-thread-id'], 't1');
  assert.equal((uploadCall!.init.headers as Record<string, string>)['x-aani-file-name'], 'p.png');

  const signed = await adapter.getAttachmentUrl('t1');
  assert.equal(signed.url, 'https://signed.example/a');

  await adapter.closeGuestSession();
  assert.ok(calls.some((call) => call.url.endsWith('/api/support/close-guest-session')));
});

test('فشل الخادم يعيد خطأً واضحاً بلا بيانات تجريبية', async () => {
  const adapter = createSupportChatAdapter({
    fetchImpl: (async () => new Response(JSON.stringify({ success: false, error: 'الخدمة متوقفة' }), { status: 503 })) as typeof fetch,
    getAccessToken: async () => null,
    resolveUrl: (path) => path,
  });
  await assert.rejects(() => adapter.loadOrCreateThread(), /الخدمة متوقفة/);
});

test('الاشتراك في قناة خاصة للمحادثة وإلغاء الاشتراك', async () => {
  let subscribed = false;
  let unsubscribed = false;
  let topic = '';
  let handler: ((message: unknown) => void) | null = null;
  const adapter = createSupportChatAdapter({
    fetchImpl: (async () => new Response('{}')) as typeof fetch,
    getAccessToken: async () => 'token',
    resolveUrl: (path) => path,
    setRealtimeAuth: async () => undefined,
    channelFactory: (nextTopic) => {
      topic = nextTopic;
      const channel = {
        on: (_type: unknown, _filter: unknown, callback: (message: unknown) => void) => {
          handler = callback;
          return channel;
        },
        subscribe: () => {
          subscribed = true;
          return channel;
        },
        unsubscribe: () => {
          unsubscribed = true;
        },
      };
      return channel;
    },
  });
  const received: unknown[] = [];
  const handle = adapter.subscribeToThread(
    { id: 't1', status: 'open', createdAt: '', lastActivityAt: '', expiresAt: '', channelTopic: 'support:t1:secret' },
    (payload) => received.push(payload),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(topic, 'support:t1:secret');
  assert.equal(subscribed, true);
  handler?.({ payload: { threadId: 't1', messageId: 'm9', senderType: 'support', body: 'رد' } });
  assert.equal((received[0] as { body?: string }).body, 'رد');
  handle.unsubscribe();
  assert.equal(unsubscribed, true);
});

test('صلاحية admin.support_chats.manage مستقلة واختيارية ومفوّضة وقسم اللوحة موجود', () => {
  const definition = ADMIN_PERMISSION_BY_KEY.get('admin.support_chats.manage');
  assert.ok(definition);
  assert.equal(definition?.capability, 'admin');
  assert.equal(definition?.optIn, true);
  assert.equal(adminIsDelegable('admin.support_chats.manage'), true);
  const section = CONSOLE_SECTIONS.find((item) => item.id === 'support-chats');
  assert.ok(section);
  assert.equal(section?.permission, 'admin.support_chats.manage');
  assert.equal(section?.label, 'طلبات الدعم');
  assert.equal(section?.order, 16);
});

test('شاشة الدعم مستقلة: مسار قبل حواجز المصادقة، بلا إيموجي، بترتيب LTR للحقل', () => {
  const signinBlock = APP_SOURCE.slice(APP_SOURCE.indexOf("gate === 'signin'"));
  const supportRoute = signinBlock.indexOf('<Route path="/support">');
  assert.ok(supportRoute >= 0, 'مسار الدعم غير مسجل قبل حواجز المصادقة');
  assert.ok(supportRoute < signinBlock.indexOf('<Route path="/login">'));
  assert.equal(PAGE_SOURCE.includes('emoji'), false);
  assert.ok(PAGE_SOURCE.includes("direction: 'ltr'")); // شريط الكتابة LTR
  assert.ok(PAGE_SOURCE.includes('dir="rtl"'));
  assert.ok(!PAGE_SOURCE.includes('مؤشر الكتابة'));
  assert.ok(!PAGE_SOURCE.includes('يكتب الآن'));
  // ربط مدخل مركز المساعدة الموجود بالشاشة بلا تغيير نصه أو موقعه.
  assert.ok(PROFILE_SOURCE.includes("onClick={() => { closeSettingsOverlay(); setLocation('/support'); }}"));
  assert.ok(PROFILE_SOURCE.includes('<span>مركز المساعدة</span>'));
  // الخروج وتبديل الحساب ينهيان الاشتراك ويبطلان جلسة الزائر.
  assert.ok(PAGE_SOURCE.includes("event === 'SIGNED_OUT'"));
  assert.ok(PAGE_SOURCE.includes('adapter.closeGuestSession()'));
  assert.ok(PAGE_SOURCE.includes('stopSubscription()'));
  assert.ok(PAGE_SOURCE.includes("options.event === 'SIGNED_IN'"));
  assert.ok(PAGE_SOURCE.includes("openSession('link')"));
});

test('أيقونة تبويب المنشورات الكتابية أخذت المقاس وصنف اللون الشرطي والأيقونات الأخرى لم تُمس', () => {
  const textPostsBlock = PROFILE_SOURCE.slice(
    PROFILE_SOURCE.indexOf("id: 'text-posts' as const"),
    PROFILE_SOURCE.indexOf("id: 'videos' as const"),
  );
  // المقاس نفسه للأيقونات المجاورة (26×26) مع لون التبويب الشرطي كما هو.
  assert.ok(textPostsBlock.includes("className={`h-[26px] w-[26px] ${active ? 'text-white' : 'text-[#71767B]'}`}"));
  assert.ok(textPostsBlock.includes('M12 4H7.5A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5V12'));
  assert.ok(textPostsBlock.includes('M18.3 3.7a1.9 1.9 0 0 1 2.7 2.7L12.6 14.8l-3.4.7.7-3.4L18.3 3.7Z'));
  // الأيقونات الأربع الأصلية تحتفظ بصنفها وحجمها الحاليين.
  for (const id of ["id: 'posts' as const", "id: 'videos' as const", "id: 'reposts' as const", "id: 'tagged' as const"]) {
    const start = PROFILE_SOURCE.indexOf(id);
    assert.ok(start > 0, `تبويب مفقود: ${id}`);
  }
  assert.equal((PROFILE_SOURCE.match(/h-\[26px\] w-\[26px\]/g) || []).length >= 4, true);
});

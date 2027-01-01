/**
 * صفحة اختبار لوحة الإدارة على الهاتف (Playwright) — بلا Supabase.
 *
 * تُركَّب فيها ConsoleShell الحقيقية بعميل Supabase مُحقون يعيد بيانات محلية
 * (لا شبكة)، مع شريط التنقل السفلي الحقيقي (ShellBottomNav) يُعرض بنفس شرط
 * المسار المستخدم في Shell.tsx (isAdminPanelPath). تُحوَّل صفحة الاختبار إلى
 * مسار اللوحة الحقيقي `/admin/panel` بلا إعادة تحميل، حتى يكون المسار المقاس هو
 * المسار الفعلي.
 *
 * عنوان مخصص `?path=/feed` يعرض الشريط السفلي (حالة تحكّم: الشريط يظهر خارج
 * اللوحة).
 *
 * `?dataset=accounts` يحمّل 25 حساباً من adminAccountsFixture.ts، فيُحاكي الخادم
 * بحثه وتصفيته وترتيبه وصفحاته وإجراءاته (توثيق/إلغاء/تعطيل/إعادة تفعيل) في
 * الذاكرة: الاختبار يقارن ما تعرضه الواجهة بما يعيده «الخادم» نفسه، ويُثبت أن
 * تحديث القائمة بعد إجراء إداري يعيد القراءة لا يعرض نجاحاً وهمياً.
 *
 * التشغيل: Playwright عبر vite.test.config.ts (لا مشروع Supabase ولا بيانات).
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Router, useLocation } from 'wouter';
import type { SupabaseClient } from '@supabase/supabase-js';

import ShellBottomNav from '@/components/shell/ShellBottomNav';
import ConsoleShell from '@/features/admin-panel/components/console/ConsoleShell';
import AppealsSection from '@/features/admin-panel/components/console/AppealsSection';
import AuditSection from '@/features/admin-panel/components/console/AuditSection';
import ReportsSection from '@/features/admin-panel/components/console/ReportsSection';
import SoundLibrarySection from '@/features/admin-panel/components/console/SoundLibrarySection';
import SupportChatsSection from '@/features/admin-panel/components/console/SupportChatsSection';
import { ADMIN_PANEL_PATH, isAdminPanelPath } from '@/features/admin-panel/console/navigation';
import { setAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import type { UseAdminPanelResult } from '@/features/admin-panel/hooks/useAdminPanel';
import {
  adminAccountsPage,
  createAdminAccountsFixture,
  type AdminAccountsFilter,
  type AdminAccountsFixtureRow,
  type AdminAccountsSort,
} from './adminAccountsFixture';
import {
  createUsernamesServerState,
  grantPayload,
  premiumListPayload,
  reservePayload,
  searchPayload,
} from './adminUsernamesFixture';
import '@/features/admin-panel/components/console/console.css';

const params = new URLSearchParams(window.location.search);
const forcedPath = params.get('path');
const accountsMode = params.get('dataset') === 'accounts';
/** `?dataset=roles` يحمّل حسابات موثّقة وغير موثّقة لقسم الأدوار والصلاحيات. */
const rolesMode = params.get('dataset') === 'roles';
/** `?dataset=appeals` يعرض قسم الطعون الحقيقي (محادثة واحدة مفتوحة). */
const appealsMode = params.get('dataset') === 'appeals';
/** `?dataset=reports` يعرض قسم البلاغات الحقيقي (بلاغ واحد معلّق). */
const reportsMode = params.get('dataset') === 'reports';
/** `?dataset=sounds` يفتح مكتبة الأصوات بقائمة قابلة للبحث والحذف. */
const soundsMode = params.get('dataset') === 'sounds';
/** `?dataset=sounds-denied` يعرض مكتبة الأصوات بلا صلاحية admin.content.moderate. */
const soundsDeniedMode = params.get('dataset') === 'sounds-denied';
/** `?dataset=support-chats` يعرض قسم محادثات الدعم بصلاحية ممنوحة/غير ممنوحة. */
const supportChatsDeniedMode = params.get('dataset') === 'support-chats-denied';
const supportChatsMode = params.get('dataset') === 'support-chats' || supportChatsDeniedMode;
/** `?dataset=audit` يعرض قسم سجلات التدقيق الحقيقي بصلاحية ممنوحة/غير ممنوحة. */
const auditDeniedMode = params.get('dataset') === 'audit-denied';
const auditMode = params.get('dataset') === 'audit' || auditDeniedMode;
const auditResetFail = params.get('audit-reset-fail') === '1';
/** `?audit-empty=1` يجعل «الخادم» يبدأ بسجل تدقيق فارغ. */
const auditEmpty = params.get('audit-empty') === '1';
/** `?audit-reset-delay=1` يجمّد استجابة إعادة التعيين حتى يُحرَّرها الاختبار. */
const auditResetDelay = params.get('audit-reset-delay') === '1';
const soundsDeleteFail = params.get('sounds-delete-fail') === '1';
const soundsRenameFail = params.get('sounds-rename-fail') === '1';
/** `?verify-fail=1` يجعل الخادم يرفض التوثيق، لاختبار عرض الخطأ في النافذة. */
const failVerify = params.get('verify-fail') === '1';
/** `?attachments=multi` يجعل للطعن مرفقين (صورة ومستند PDF). */
const multiAttachments = params.get('attachments') === 'multi';
/** `?signed=fail` يفشل إنشاء الرابط الموقّع، و`?signed=slow` يجعله بطيئاً. */
const signedMode = params.get('signed');
/**
 * مسارات المرفقات التي طُلب لها رابط موقّع (لا الرابط نفسه): يتحقق الاختبار
 * أن العرض يمرّ بـaccessSignedUrl للخادم لا برابط عام مُخترع.
 */
const signedPaths: string[] = [];
(window as unknown as { __aaniSignedUrls?: string[] }).__aaniSignedUrls = signedPaths;

/** صورة 1×1 بصيغة PNG كـdata URL: يُعرض المرفق بلا أي طلب شبكة. */
const STUB_SIGNED_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const APPEAL_ID = '70000000-0000-4000-8000-000000000001';
/** طعن واحد قابل للحسم: القرار يغيّر ما تعيده المحادثة والقائمة بعده. */
const appealState: { status: string } = { status: 'new' };
/** بلاغ واحد قابل للحسم: القرار يغيّر ما تعيده القائمة بعده. */
const REPORT_ID = '80000000-0000-4000-8000-000000000001';
const reportState: { status: string } = { status: 'pending' };
/** إعدادات الإعلانات: تُقرأ وتُكتب في الذاكرة كما يعيدها الخادم. */
const adsState = {
  globalEnabled: true,
  updatedAt: '2026-12-01T10:00:00.000Z',
  placements: {
    stories: { enabled: true, maxPerDay: 4, insertAfterItems: 6, minIntervalItems: 3 },
    home_feed: { enabled: true, maxPerDay: 5, insertAfterItems: 4, minIntervalItems: 2 },
    reels: { enabled: false, maxPerDay: 2, insertAfterItems: 3, minIntervalItems: 2 },
  } as Record<string, { enabled: boolean; maxPerDay: number; insertAfterItems: number; minIntervalItems: number }>,
};
const adsSaveFail = params.get('ads-save-fail') === '1';
/** «خادم» قسم اليوزرات المحاكى: القائمة والبحث والحجز والمنح في الذاكرة. */
const usernamesServer = createUsernamesServerState();
/** `?usernames-grant-fail=1` يجعل الخادم يرفض المنح برسالة واضحة. */
const usernamesGrantFail = params.get('usernames-grant-fail') === '1';
/** `?usernames-reserve-fail=1` يجعل الخادم يرفض الحجز اليدوي. */
const usernamesReserveFail = params.get('usernames-reserve-fail') === '1';
/** `?usernames-denied=1` يعرض اللوحة بلا صلاحية admin.users.manage. */
const usernamesDenied = params.get('usernames-denied') === '1';
/** «خادم» قسم محادثات الدعم المحاكى: محادثة واحدة وحالة ورسائل في الذاكرة. */
const supportThreadId = '91000000-0000-4000-8000-000000000001';
const supportReplyFailOnce = params.get('support-reply-fail') === '1';
let supportReplyFailuresLeft = supportReplyFailOnce ? 1 : 0;
let supportLastReplyKey: string | null = null;
let supportLastReplyId: string | null = null;
const supportState: {
  status: string;
  messages: Array<{
    id: string;
    senderType: string;
    body: string;
    createdAt: string;
    idempotencyKey?: string | null;
    attachment: { id: string; fileName: string; mimeType: string; fileSize: number } | null;
  }>;
} = {
  status: 'pending',
  messages: [{
    id: 'support-message-1',
    senderType: 'user',
    body: 'أحتاج مساعدة في الحساب',
    createdAt: '2026-12-01T10:00:00.000Z',
    attachment: {
      id: 'support-attachment-1',
      fileName: 'screenshot.png',
      mimeType: 'image/png',
      fileSize: 2048,
    },
  }],
};

/** «خادم» قسم سجلات التدقيق المحاكى: الصفوف وإعادة التعيين في الذاكرة. */
const auditState: { rows: Array<Record<string, unknown>> } = {
  rows: auditEmpty ? [] : [
    {
      id: 'audit-row-1',
      action: 'suspend_user',
      target_type: 'user',
      target_id: 'a0000000-0000-4000-8000-000000000004',
      reason: 'إجراء إداري للاختبار',
      result: 'ok',
      ref_type: 'user',
      ref_id: 'a0000000-0000-4000-8000-000000000004',
      sensitive: false,
      created_at: '2026-12-01T10:00:00.000Z',
      actor_user_id: 'a0000000-0000-4000-8000-000000000002',
      actor_username: 'admin_one',
      actor_full_name: 'المشرف الإداري',
      actor_is_verified: false,
      target_username: 'normal_user',
      target_full_name: 'مستخدم عادي',
      target_is_verified: false,
    },
    {
      id: 'audit-row-2',
      action: 'verify_user',
      target_type: 'user',
      target_id: 'a0000000-0000-4000-8000-000000000004',
      reason: 'إجراء إداري للاختبار',
      result: 'ok',
      ref_type: null,
      ref_id: null,
      sensitive: false,
      created_at: '2026-12-01T10:05:00.000Z',
      actor_user_id: 'a0000000-0000-4000-8000-000000000002',
      actor_username: 'admin_one',
      actor_full_name: 'المشرف الإداري',
      actor_is_verified: false,
      target_username: 'normal_user',
      target_full_name: 'مستخدم عادي',
      target_is_verified: false,
    },
  ],
};

/** تحكم اختبار تأجيل استجابة إعادة التعيين: count وما إذا كان الطلب معلّقاً. */
const auditResetControl: {
  started: number;
  pending: number;
  resolvers: Array<() => void>;
} = { started: 0, pending: 0, resolvers: [] };
(
  window as unknown as {
    __aaniAuditReset?: { started: number; pending: number };
    __aaniAuditResetRelease?: () => void;
  }
).__aaniAuditReset = auditResetControl;
(
  window as unknown as { __aaniAuditResetRelease?: () => void }
).__aaniAuditResetRelease = () => {
  for (const resolve of auditResetControl.resolvers.splice(0)) resolve();
};

type AdminBroadcastHandler = { event: string; callback: (message: unknown) => void };
const adminBroadcastHandlers: AdminBroadcastHandler[] = [];
(
  window as unknown as {
    __aaniSupportAdminEmit?: (event: string, payload: unknown) => void;
    __aaniSupportAdminPushUserMessage?: (body: string) => string;
  }
).__aaniSupportAdminEmit = (event, payload) => {
  for (const handler of [...adminBroadcastHandlers]) {
    if (handler.event === event) handler.callback({ payload });
  }
};
(
  window as unknown as { __aaniSupportAdminPushUserMessage?: (body: string) => string }
).__aaniSupportAdminPushUserMessage = (body) => {
  const id = `support-message-${supportState.messages.length + 1}`;
  supportState.messages.push({
    id,
    senderType: 'user',
    body,
    createdAt: '2026-12-01T10:10:00.000Z',
    attachment: null,
  });
  supportState.status = 'pending';
  (
    window as unknown as { __aaniSupportAdminEmit?: (event: string, payload: unknown) => void }
  ).__aaniSupportAdminEmit?.('support-thread-updated', {
    threadId: supportThreadId,
    status: supportState.status,
    messageId: id,
    senderType: 'user',
  });
  return id;
};

/**
 * قسم «إخفاء المتابعين»: «الخادم» يحاكي الحالة في الذاكرة (إخفاء/إلغاء)،
 * والبحث يعيد الصفوف المطابقة فقط بحالة is_hidden منطقية صريحة.
 */
const followListAccounts = [
  {
    id: 'a0000000-0000-4000-8000-000000000031',
    username: 'acct_to_hide',
    full_name: 'حساب للإخفاء',
    display_name: null as string | null,
    avatar_url: null as string | null,
    hidden: false,
  },
  {
    id: 'a0000000-0000-4000-8000-000000000032',
    username: 'acct_public',
    full_name: 'حساب ظاهر',
    display_name: null as string | null,
    avatar_url: null as string | null,
    hidden: false,
  },
];
/** `?follow-lists-hide-fail=1` يجعل الخادم يرفض الإخفاء بلا صلاحية. */
const followListHideFail = params.get('follow-lists-hide-fail') === '1';
/**
 * قسم «إخفاء الحسابات»: «الخادم» في الذاكرة، مستقل عن حسابات إخفاء المتابعين.
 * الحالة تبدأ «غير مخفي» ولا يُخفى أي حساب بلا طلب الإداري.
 */
const hiddenAccounts = [
  {
    id: 'b0000000-0000-4000-8000-000000000041',
    username: 'acct_visible_one',
    full_name: 'حساب ظاهر أول',
    display_name: null as string | null,
    avatar_url: null as string | null,
    hidden: false,
  },
  {
    id: 'b0000000-0000-4000-8000-000000000042',
    username: 'acct_visible_two',
    full_name: 'حساب ظاهر ثانٍ',
    display_name: null as string | null,
    avatar_url: null as string | null,
    hidden: false,
  },
];
/** `?hidden-accounts-fail=1` يجعل الخادم يرفض الإخفاء بلا صلاحية. */
const hiddenAccountActionFail = params.get('hidden-accounts-fail') === '1';
/** أصوات مكتبة الإدارة: تُحاكى القائمة والحذف في الذاكرة كما يعيدها الخادم. */
const soundRows = [
  {
    id: 'snd00000-0000-4000-8000-000000000001',
    title: 'الصوت الأصلي - محمد عباس',
    creator_id: 'a0000000-0000-4000-8000-000000000001',
    creator_username: 'mohammed',
    creator_full_name: 'محمد عباس',
    creator_display_name: 'محمد عباس',
    source_video_url: 'https://cdn.test/sound-one.mp4',
    preview_url: 'https://cdn.test/sound-one.m4a',
    created_at: '2026-12-01T10:00:00.000Z',
  },
  {
    id: 'snd00000-0000-4000-8000-000000000002',
    title: 'موسيقى هادئة للمساء',
    creator_id: 'a0000000-0000-4000-8000-000000000002',
    creator_username: 'sara',
    creator_full_name: 'سارة علي',
    creator_display_name: 'سارة علي',
    source_video_url: 'https://cdn.test/sound-two.mp4',
    preview_url: 'https://cdn.test/sound-two.m4a',
    created_at: '2026-12-02T10:00:00.000Z',
  },
];
const adsResponse = () => ({
  data: {
    ok: true,
    global_enabled: adsState.globalEnabled,
    updated_at: adsState.updatedAt,
    // مفاتيح الاستجابة مقصودة بترتيب غير ثابت: الواجهة هي التي تثبّت الترتيب.
    placements: Object.fromEntries(
      ['stories', 'home_feed', 'reels'].map((placement) => {
        const item = adsState.placements[placement];
        return [placement, {
          placement,
          enabled: item.enabled,
          max_ads_per_user_per_day: item.maxPerDay,
          insert_after_items: item.insertAfterItems,
          min_interval_items: item.minIntervalItems,
        }];
      }),
    ),
  },
  error: null,
});
/**
 * حالة وسام الوردة لكل حساب كما يعيدها الخادم: تُقرأ لتحديد الزر، ويغيّرها
 * المنح والسحب فقط. لا تُخترع حالة من الواجهة.
 */
const roseBadgeState = new Map<
  string,
  { enabled: boolean; x: number | null; y: number | null; scale: number | null }
>();

/**
 * كل نداء RPC يُسجَّل بوسائطه حتى يتحقق الاختبار مما أُرسل فعلاً (مثل
 * `p_reason` الثابت) ومن أن النقر المزدوج لا ينتج نداءين. يُقرأ من الصفحة عبر
 * `window.__aaniRpcCalls`.
 */
const rpcCalls: Array<{ name: string; params: Record<string, unknown> }> = [];
(window as unknown as { __aaniRpcCalls?: unknown }).__aaniRpcCalls = rpcCalls;

/**
 * `?target=` يغيّر نوع العنصر المبلّغ عنه في تفاصيل البلاغ، لاختبار زر العرض:
 * post (افتراضي)، video، reel، story، story-hidden، account، comment، deleted.
 */
const reportTargetMode = params.get('target') ?? 'post';

/**
 * كل فتح لعنصر مبلّغ عنه يُسجَّل هنا (لا تنقّل فعلي في صفحة الاختبار):
 * يُقرأ من الاختبار عبر `window.__aaniReportTargetOpens`.
 */
const reportTargetOpens: Array<Record<string, unknown>> = [];
(window as unknown as { __aaniReportTargetOpens?: unknown }).__aaniReportTargetOpens = reportTargetOpens;
window.addEventListener('aani:open-report-target', (event) => {
  const detail = (event as CustomEvent<Record<string, unknown>>).detail;
  reportTargetOpens.push(detail && typeof detail === 'object' ? detail : {});
});

if (!forcedPath) {
  // نفس العنوان بلا إعادة تحميل: المسار المقاس هو مسار اللوحة الحقيقي.
  window.history.replaceState(null, '', ADMIN_PANEL_PATH);
}

/** صف حساب واحد يكفي لاختبارات الورقة/الشارة القديمة.
 *  `?verified=1` يجعل الصف موثّقاً (is_verified = true) لاختبار الشارة. */
/**
 * `?longNames=1` يستبدل أسماء الحسابات والطعون والبلاغات بأسماء طويلة جداً
 * (عربية وإنجليزية ومختلطة وبلا مسافات) لاختبار عرض الاسم كاملاً في اللوحة
 * بلا قصّ ولا ellipsis. لا يغيّر بقية السلوك ولا الاختبارات الأخرى.
 */
const longNames = params.get('longNames') === '1';
const LONG_NAMES = [
  'عبد الرحمن محمد عبد الله الجبار الجبوري الأكبر',
  'Maximilian Alexander Montgomery',
  'علي Ali محمد 2000',
  'عبدالرحمنمحمدعبداللهالجبوريالأكبرالطويلجداًجداً',
  'فاطمة الزهراء عبد الكريم',
];
const LONG_USERNAMES = [
  'abdulrahman_aljabouri',
  'maximilian_montgomery',
  'ali_2000',
  'extreme_long_account_name_2000',
  'fatima_long_username',
];

const LEGACY_ROW: AdminAccountsFixtureRow = {
  id: 'a0000000-0000-4000-8000-000000000004',
  username: 'normal_user',
  full_name: 'مستخدم للاختبار',
  avatar_url: null,
  city: 'بغداد',
  email: 'normal@example.com',
  is_deactivated: false,
  is_verified: params.get('verified') === '1',
  created_at: '2026-01-01T00:00:00.000Z',
  suspended: false,
};

// بيانات قابلة للتغيّر: إجراء إداري واحد يغيّر ما تعيده القائمة التالية.
const rows: AdminAccountsFixtureRow[] = accountsMode || rolesMode
  ? createAdminAccountsFixture()
  : [{ ...LEGACY_ROW }];

if (longNames) {
  rows.forEach((row, index) => {
    row.full_name = LONG_NAMES[index % LONG_NAMES.length];
    row.username = LONG_USERNAMES[index % LONG_USERNAMES.length];
  });
}

function findRow(id: string): AdminAccountsFixtureRow | undefined {
  return rows.find((row) => row.id === id);
}

function detailsOf(row: AdminAccountsFixtureRow): Record<string, unknown> {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    avatarUrl: row.avatar_url,
    email: row.email,
    phone: null,
    birthDate: null,
    createdAt: row.created_at,
    city: row.city,
    location: null,
    country: null,
    lastSignInAt: null,
    ipAddress: null,
    devices: [],
    suspension: row.suspended
      ? {
          id: `s-${row.id}`,
          state: 'active',
          reason: 'تعطيل للاختبار',
          start_at: '2026-01-02T00:00:00.000Z',
          end_at: null,
        }
      : null,
    isDeactivated: row.is_deactivated,
    verified: row.is_verified,
  };
}

interface HarnessRpcParams {
  p_user_id?: string;
  p_suspension_id?: string;
  p_search?: string | null;
  p_limit?: number;
  p_offset?: number;
  p_filter?: string;
  p_sort?: string;
  p_decision?: string;
  p_note?: string;
  p_body?: string;
  /** قرار البلاغ: المصدر والفعل والسبب والمدة (20271225000000). */
  p_source?: string;
  p_report_id?: string;
  p_action?: string;
  p_reason?: string;
  p_duration_hours?: number | null;
  p_global_enabled?: boolean;
  p_placements?: Array<Record<string, unknown>>;
  p_sound_id?: string;
  p_new_title?: string;
  p_username?: string;
  p_target_username?: string;
  p_query?: string;
  p_idempotency_key?: string | null;
  p_status?: string;
  p_thread_id?: string;
  p_attachment_id?: string;
}

const fakeClient = {
  auth: {
    getSession: async () => ({ data: { session: { access_token: 'admin-test-token' } }, error: null }),
  },
  channel: () => {
    const local: AdminBroadcastHandler[] = [];
    const channel = {
      on: (eventName: string, configOrCallback: unknown, maybeCallback?: unknown) => {
        if (eventName === 'broadcast' && typeof maybeCallback === 'function') {
          const config = (configOrCallback && typeof configOrCallback === 'object')
            ? configOrCallback as { event?: string }
            : {};
          const entry: AdminBroadcastHandler = {
            event: String(config.event ?? ''),
            callback: maybeCallback as (message: unknown) => void,
          };
          adminBroadcastHandlers.push(entry);
          local.push(entry);
        }
        return channel;
      },
      subscribe: () => channel,
      unsubscribe: () => {
        for (const entry of local) {
          const index = adminBroadcastHandlers.indexOf(entry);
          if (index >= 0) adminBroadcastHandlers.splice(index, 1);
        }
        local.length = 0;
      },
    };
    return channel;
  },
  // التخزين: رابط موقّع قصير الصلاحية يُنشأ كما في الإنتاج، ويسجّل المسار
  // المطلوب وحده (لا الرابط) حتى يتحقق الاختبار من مسار العرض.
  storage: {
    from: () => ({
      createSignedUrl: async (path: string) => {
        signedPaths.push(path);
        if (signedMode === 'slow') await new Promise((resolve) => setTimeout(resolve, 600));
        if (signedMode === 'fail') {
          return { data: null, error: { message: 'تعذّر إنشاء رابط العرض.' } };
        }
        return { data: { signedUrl: STUB_SIGNED_URL }, error: null };
      },
    }),
  },
  rpc: async (name: string, rpcParams?: Record<string, unknown>) => {
    const query = (rpcParams ?? {}) as HarnessRpcParams;
    rpcCalls.push({ name, params: (rpcParams ?? {}) as Record<string, unknown> });

    // قسم «اليوزرات»: القائمة 36 فقط من «الخادم»، والبحث بالـusername فقط،
    // والحجز والمنح يغيّران الحالة ثم تعيد الواجهة القراءة من الخادم.
    if (name === 'aani_admin_premium_usernames') {
      return premiumListPayload(usernamesServer);
    }

    if (name === 'aani_admin_search_username_owners') {
      return searchPayload(usernamesServer, query.p_query, query.p_limit);
    }

    if (name === 'aani_admin_reserve_username') {
      if (usernamesReserveFail) {
        return { data: { ok: false, error: 'اسم المستخدم هذا مستخدم بالفعل' }, error: null };
      }
      return reservePayload(usernamesServer, query.p_username);
    }

    if (name === 'aani_admin_grant_premium_username') {
      if (usernamesGrantFail) {
        return { data: { ok: false, error: 'هذا الاسم المميز ممنوح لحساب آخر.' }, error: null };
      }
      return grantPayload(usernamesServer, query.p_username, query.p_target_username);
    }

    // قسم «إخفاء المتابعين»: البحث والحالة من «الخادم» في الذاكرة.
    if (name === 'aani_admin_search_follow_list_accounts') {
      const term = String(query.p_search ?? '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(query.p_limit ?? 20), 1), 50);
      if (!term) return { data: { rows: [] }, error: null };
      const matched = followListAccounts
        .filter((row) => [row.username, row.full_name].join(' ').toLowerCase().includes(term))
        .slice(0, limit)
        .map((row) => ({
          id: row.id,
          username: row.username,
          full_name: row.full_name,
          display_name: row.display_name,
          avatar_url: row.avatar_url,
          is_hidden: row.hidden,
        }));
      return { data: { rows: matched }, error: null };
    }

    if (name === 'aani_admin_hide_follow_lists' || name === 'aani_admin_unhide_follow_lists') {
      const hide = name === 'aani_admin_hide_follow_lists';
      if (followListHideFail) {
        return { data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } };
      }
      const row = followListAccounts.find((item) => item.id === String(query.p_user_id ?? ''));
      if (!row) return { data: null, error: { message: 'user not found' } };
      row.hidden = hide;
      return { data: { ok: true, user_id: row.id, hidden: hide }, error: null };
    }

    // قسم «إخفاء الحسابات»: البحث والحالة والإخفاء من «الخادم» في الذاكرة.
    if (name === 'aani_admin_search_hidden_accounts') {
      const term = String(query.p_search ?? '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(query.p_limit ?? 20), 1), 50);
      if (!term) return { data: { rows: [] }, error: null };
      const matched = hiddenAccounts
        .filter((row) => [row.username, row.full_name].join(' ').toLowerCase().includes(term))
        .slice(0, limit)
        .map((row) => ({
          id: row.id,
          username: row.username,
          full_name: row.full_name,
          display_name: row.display_name,
          avatar_url: row.avatar_url,
          is_hidden: row.hidden,
        }));
      return { data: { rows: matched }, error: null };
    }

    if (name === 'aani_admin_hide_account' || name === 'aani_admin_unhide_account') {
      const hide = name === 'aani_admin_hide_account';
      if (hiddenAccountActionFail) {
        return { data: null, error: { message: 'not authorized: admin.users.manage', code: '42501' } };
      }
      const row = hiddenAccounts.find((item) => item.id === String(query.p_user_id ?? ''));
      if (!row) return { data: { ok: false, error: 'لا يوجد حساب بهذا المعرّف.' }, error: null };
      row.hidden = hide;
      return { data: { ok: true, user_id: row.id, hidden: hide }, error: null };
    }

    // قسم «سجلات التدقيق»: القراءة وإعادة التعيين من «الخادم» في الذاكرة.
    if (name === 'aani_admin_read_audit_page') {
      const filter = String(query.p_filter ?? 'all');
      const term = String(query.p_search ?? '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(query.p_limit ?? 20), 1), 100);
      const offset = Math.max(Number(query.p_offset ?? 0), 0);
      const matchesFilter = (action: string) => {
        if (filter === 'all') return true;
        if (filter === 'moderation') return ['suspend_user', 'reinstate_user', 'delete_account'].includes(action);
        if (filter === 'permissions') return ['verify_user', 'unverify_user', 'grant_permission', 'revoke_permission'].includes(action);
        if (filter === 'promotion') return ['recommend_post', 'remove_recommendation'].includes(action);
        return true;
      };
      const matched = auditState.rows.filter((row) => (
        matchesFilter(String(row.action ?? ''))
        && (!term || [
          row.action,
          row.reason,
          row.actor_username,
          row.actor_full_name,
          row.target_username,
          row.target_full_name,
        ].map((value) => String(value ?? '')).join(' ').toLowerCase().includes(term))
      ));
      return {
        data: {
          filter,
          total: matched.length,
          limit,
          offset,
          rows: matched.slice(offset, offset + limit),
        },
        error: null,
      };
    }

    if (name === 'aani_admin_reset_audit_log') {
      if (auditResetFail) {
        return { data: null, error: { message: 'تعذّر إعادة تعيين سجلات التدقيق على الخادم.' } };
      }
      auditResetControl.started += 1;
      if (auditResetDelay) {
        auditResetControl.pending += 1;
        await new Promise<void>((resolve) => auditResetControl.resolvers.push(resolve));
        auditResetControl.pending -= 1;
      }
      const deletedCount = auditState.rows.length;
      auditState.rows = [];
      return { data: { ok: true, deleted_count: deletedCount }, error: null };
    }

    // قسم «محادثات الدعم»: قائمة/تفاصيل/رد/حالة من «الخادم» في الذاكرة.
    if (name === 'aani_admin_support_threads') {
      return {
        data: {
          total: 1,
          limit: 50,
          offset: 0,
          rows: [{
            id: supportThreadId,
            status: supportState.status,
            createdAt: '2026-12-01T10:00:00.000Z',
            lastActivityAt: '2026-12-01T10:00:00.000Z',
            expiresAt: '2099-01-01T10:00:00.000Z',
            createdVia: 'web',
            messageCount: supportState.messages.length,
            lastMessage: supportState.messages[supportState.messages.length - 1]?.body ?? '',
            waitingForSupport: supportState.status === 'pending',
            requester: { kind: 'guest', userId: null, fullName: null, username: null, avatarUrl: null },
          }],
        },
        error: null,
      };
    }

    if (name === 'aani_admin_support_thread') {
      return {
        data: {
          id: supportThreadId,
          status: supportState.status,
          createdAt: '2026-12-01T10:00:00.000Z',
          lastActivityAt: '2026-12-01T10:00:00.000Z',
          expiresAt: '2099-01-01T10:00:00.000Z',
          createdVia: 'web',
          requester: { kind: 'guest', userId: null, fullName: null, username: null, avatarUrl: null },
          messages: supportState.messages,
        },
        error: null,
      };
    }

    if (name === 'aani_admin_support_reply') {
      if (supportReplyFailuresLeft > 0) {
        supportReplyFailuresLeft -= 1;
        return { data: null, error: { message: 'تعذّر إرسال الرد الآن.' } };
      }
      const body = String(query.p_body ?? '');
      const key = typeof query.p_idempotency_key === 'string' ? query.p_idempotency_key : null;
      if (key && key === supportLastReplyKey && supportLastReplyId) {
        return { data: { id: supportLastReplyId, createdAt: '2026-12-01T10:05:00.000Z', duplicate: true }, error: null };
      }
      const id = `support-message-${supportState.messages.length + 1}`;
      const createdAt = '2026-12-01T10:05:00.000Z';
      supportState.messages.push({ id, senderType: 'support', body, createdAt, idempotencyKey: key, attachment: null });
      supportState.status = 'open';
      supportLastReplyKey = key;
      supportLastReplyId = id;
      return { data: { id, createdAt, duplicate: false }, error: null };
    }

    if (name === 'aani_admin_support_set_status') {
      supportState.status = String(query.p_status ?? supportState.status);
      return { data: { id: supportThreadId, status: supportState.status }, error: null };
    }

    if (name === 'aani_admin_console_counts') {
      return {
        data: {
          users: rows.length,
          appeals: 0,
          reports: 0,
          promotions: 0,
          audit: 0,
          messageReviewEligible: 0,
          devices: 0,
        },
        error: null,
      };
    }

    if (name === 'aani_admin_search_permission_accounts') {
      const term = String(query.p_search ?? '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(query.p_limit ?? 20), 1), 50);
      const offset = Math.max(Number(query.p_offset ?? 0), 0);
      const matched = rows
        .filter((row) =>
          !term ||
          [row.username, row.full_name, row.email].join(' ').toLowerCase().includes(term),
        )
        .sort((a, b) => {
          const byDate = b.created_at.localeCompare(a.created_at);
          return byDate !== 0 ? byDate : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
      const accounts = matched.slice(offset, offset + limit).map((row) => ({
        userId: row.id,
        username: row.username,
        fullName: row.full_name,
        avatarUrl: row.avatar_url,
        email: row.email,
        capability: 'none',
        protected: false,
        permissions: ['admin.reports.review'],
        is_verified: row.is_verified,
      }));
      return {
        data: { total: matched.length, limit, offset, rows: accounts },
        error: null,
      };
    }

    if (name === 'aani_admin_list_users') {
      if (!accountsMode) {
        return {
          data: { total: rows.length, limit: 20, offset: 0, filter: 'all', sort: 'newest', rows },
          error: null,
        };
      }
      return {
        data: adminAccountsPage(rows, {
          search: query.p_search ?? null,
          limit: query.p_limit ?? 20,
          offset: query.p_offset ?? 0,
          filter: (query.p_filter ?? 'all') as AdminAccountsFilter,
          sort: (query.p_sort ?? 'newest') as AdminAccountsSort,
        }),
        error: null,
      };
    }

    if (name === 'aani_admin_user_details') {
      const row = findRow(String(query.p_user_id ?? ''));
      if (!row) return { data: null, error: { message: 'user not found' } };
      return { data: detailsOf(row), error: null };
    }

    if (name === 'aani_admin_verify_user' || name === 'aani_admin_unverify_user') {
      if (failVerify) {
        return { data: null, error: { message: 'تعذّر تغيير حالة التوثيق على الخادم.' } };
      }
      const row = findRow(String(query.p_user_id ?? ''));
      if (!row) return { data: null, error: { message: 'user not found' } };
      row.is_verified = name === 'aani_admin_verify_user';
      return { data: { ok: true, changed: true, user_id: row.id }, error: null };
    }

    // وسام الوردة: الحالة تُحاكى في الذاكرة كما في الخادم (عمود واحد لكل حساب)،
    // والمنح والسحب يغيّرانها ثم تعيد القراءة الحالة الفعلية.
    if (name === 'aani_admin_rose_badge_state') {
      const row = findRow(String(query.p_user_id ?? ''));
      if (!row) return { data: null, error: { message: 'user not found' } };
      const placement = roseBadgeState.get(row.id);
      return {
        data: {
          ok: true,
          user_id: row.id,
          enabled: placement ? placement.enabled : false,
          x: placement ? placement.x : null,
          y: placement ? placement.y : null,
          scale: placement ? placement.scale : null,
        },
        error: null,
      };
    }

    if (name === 'aani_admin_grant_rose_badge' || name === 'aani_admin_revoke_rose_badge') {
      const row = findRow(String(query.p_user_id ?? ''));
      if (!row) return { data: null, error: { message: 'user not found' } };
      const enabled = name === 'aani_admin_grant_rose_badge';
      const current = roseBadgeState.get(row.id) ?? { enabled: false, x: null, y: null, scale: null };
      const changed = current.enabled !== enabled;
      roseBadgeState.set(row.id, { ...current, enabled });
      return {
        data: { ok: true, user_id: row.id, rose_badge_enabled: enabled, changed },
        error: null,
      };
    }

    if (name === 'aani_admin_suspend_user') {
      const row = findRow(String(query.p_user_id ?? ''));
      if (!row) return { data: null, error: { message: 'user not found' } };
      row.suspended = true;
      return { data: { ok: true, suspension_id: `s-${row.id}` }, error: null };
    }

    if (name === 'aani_admin_reinstate_user') {
      const suspensionId = String(query.p_suspension_id ?? '');
      const row = rows.find((candidate) => `s-${candidate.id}` === suspensionId);
      if (row) row.suspended = false;
      return { data: { ok: true, suspension_id: suspensionId }, error: null };
    }

    if (name === 'aani_admin_list_reports') {
      return {
        data: {
          total: 1,
          limit: 20,
          offset: 0,
          state: 'pending',
          rows: [{
            source: reportTargetMode === 'comment' ? 'comment_reports' : 'reports',
            kind: reportTargetMode === 'comment' ? 'comment' : 'post',
            id: REPORT_ID,
            reason: 'محتوى مخالف',
            details: 'تفاصيل البلاغ للاختبار',
            status: reportState.status,
            created_at: '2026-12-01T10:00:00.000Z',
            resolved_at: reportState.status === 'pending' ? null : '2026-12-02T10:00:00.000Z',
            resolution: reportState.status === 'pending' ? null : reportState.status,
            resolution_note: '',
            reporter_username: 'user1',
            reporter_full_name: longNames ? LONG_NAMES[0] : 'المستخدم الأول',
            reporter_avatar_url: null,
            target_user_id: 'a0000000-0000-4000-8000-000000000002',
            target_source: 'reported',
            target_available: true,
            target_username: 'user2',
            target_full_name: longNames ? LONG_NAMES[3] : 'المستخدم الثاني',
            target_avatar_url: null,
            target_excerpt: reportTargetMode === 'comment' ? null : 'نص المنشور المبلّغ عنه',
            target_content_id: reportTargetMode === 'comment'
              ? 'c0000000-0000-4000-8000-000000000001'
              : '90000000-0000-4000-8000-000000000001',
            content_available: true,
            target_comment_id: reportTargetMode === 'comment'
              ? 'c0000000-0000-4000-8000-000000000001'
              : null,
            target_post_id: reportTargetMode === 'comment'
              ? '90000000-0000-4000-8000-000000000001'
              : null,
          }],
        },
        error: null,
      };
    }

    if (name === 'aani_admin_report_details') {
      const pending = reportState.status === 'pending';
      const isAccount = reportTargetMode === 'account';
      const isStory = reportTargetMode === 'story' || reportTargetMode === 'story-hidden';
      const isComment = reportTargetMode === 'comment';
      const isDeleted = reportTargetMode === 'deleted';
      const isReel = reportTargetMode === 'reel';
      const isVideo = reportTargetMode === 'video';
      const postId = '90000000-0000-4000-8000-000000000001';
      const storyId = '9a000000-0000-4000-8000-000000000001';
      const commentId = 'c0000000-0000-4000-8000-000000000001';

      const source = isComment
        ? 'comment_reports'
        : isStory
          ? 'story_reports'
          : isAccount
            ? 'user_reports'
            : 'reports';
      const kind = isAccount ? 'account' : isStory ? 'story' : isComment ? 'comment' : isReel ? 'reel' : 'post';

      const preview = isAccount || isDeleted
        ? null
        : isComment
          ? {
            available: true,
            type: 'comment',
            content: 'تعليق مبلّغ عنه',
            post_id: postId,
            created_at: '2026-12-01T09:30:00.000Z',
          }
          : isStory
          ? {
            available: reportTargetMode !== 'story-hidden',
            type: 'story',
            caption: 'قصة للاختبار',
            media_url: 'https://cdn.test/story.png',
            ...(reportTargetMode === 'story-hidden'
              ? { reason: 'القصة خارج جمهورك المسموح؛ لا تُفتح لمجرّد وجود بلاغ.' }
              : {}),
          }
          : isVideo || isReel
            ? {
              available: true,
              type: isReel ? 'reel' : 'post',
              post_type: isReel ? 'reel' : 'video',
              media_url: 'https://cdn.test/media.mp4',
              destination: isReel ? 'reels' : 'feed',
              visibility: 'public',
              created_at: '2026-12-01T09:00:00.000Z',
            }
            : {
              available: true,
              type: 'post',
              post_type: reportTargetMode === 'photo' ? 'photo' : 'text',
              content: 'نص المنشور المبلّغ عنه',
              media_url: reportTargetMode === 'photo' ? 'https://cdn.test/photo.png' : null,
              media_count: reportTargetMode === 'photo' ? 1 : 0,
              destination: 'feed',
              visibility: 'public',
              created_at: '2026-12-01T09:00:00.000Z',
            };

      return {
        data: {
          source,
          kind,
          report: {
            id: isComment ? commentId : REPORT_ID,
            source,
            kind,
            reason: 'محتوى مخالف',
            details: 'تفاصيل البلاغ للاختبار',
            status: reportState.status,
            created_at: '2026-12-01T10:00:00.000Z',
            resolved_at: pending ? null : '2026-12-02T10:00:00.000Z',
            resolution: pending ? null : reportState.status,
            resolution_note: '',
          },
          reporter: {
            id: 'a0000000-0000-4000-8000-000000000001',
            username: 'user1',
            full_name: longNames ? LONG_NAMES[0] : 'المستخدم الأول',
            avatar_url: null,
            available: true,
            href: '/profile/a0000000-0000-4000-8000-000000000001',
          },
          target: {
            id: 'a0000000-0000-4000-8000-000000000002',
            username: 'user2',
            full_name: longNames ? LONG_NAMES[3] : 'المستخدم الثاني',
            avatar_url: null,
            available: true,
            source: isStory ? 'content_owner' : 'reported',
            preview: isAccount ? { available: true, type: 'account', username: 'user2' } : null,
            href: '/profile/a0000000-0000-4000-8000-000000000002',
          },
          content: {
            id: isAccount || isDeleted ? null : isStory ? storyId : isComment ? commentId : postId,
            available: !isAccount && !isDeleted,
            excerpt: isAccount || isDeleted || isStory || isComment ? null : 'نص المنشور المبلّغ عنه',
            preview,
          },
          allowed_actions: isAccount
            ? ['suspend_account', 'reject']
            : isComment
              ? []
              : ['delete_content', 'suspend_account', 'reject'],
          history: pending
            ? []
            : [{
              action: 'decide_report',
              decision: 'reject',
              result: 'ok',
              reason: 'مخالفة قواعد النشر',
              outcome_at: '2026-12-02T10:00:00.000Z',
              admin_username: 'admin',
              admin_full_name: 'مشرف',
            }],
          ...(isComment ? { comment: { id: commentId, post_id: postId } } : {}),
        },
        error: null,
      };
    }

    if (name === 'aani_admin_decide_report') {
      const decision = String(query.p_action ?? 'reject');
      reportState.status = decision === 'reject' ? 'rejected' : 'resolved';
      return {
        data: {
          ok: true,
          source: String(query.p_source ?? 'reports'),
          action: decision,
          suspended: decision === 'suspend_account',
        },
        error: null,
      };
    }

    if (name === 'aani_admin_list_appeal_threads') {
      return {
        data: {
          total: 1,
          limit: 20,
          offset: 0,
          rows: [{
            id: APPEAL_ID,
            status: appealState.status,
            appeal_reason: 'إساءة متكررة في النشر',
            notes: null,
            created_at: '2026-12-01T10:00:00.000Z',
            suspension_id: '50000000-0000-4000-8000-000000000001',
            suspension_reason: 'إساءة متكررة في النشر',
            suspension_end_at: null,
            user_id: 'a0000000-0000-4000-8000-000000000001',
            username: longNames ? LONG_USERNAMES[0] : 'user1',
            full_name: longNames ? LONG_NAMES[0] : 'المستخدم الأول',
            avatar_url: null,
            last_message: null,
            message_count: 0,
          }],
        },
        error: null,
      };
    }

    if (name === 'aani_admin_appeal_messages') {
      return {
        data: {
          appeal: {
            id: APPEAL_ID,
            status: appealState.status,
            reason: 'إساءة متكررة في النشر',
            notes: null,
            createdAt: '2026-12-01T10:00:00.000Z',
          },
          user: {
            id: 'a0000000-0000-4000-8000-000000000001',
            username: longNames ? LONG_USERNAMES[0] : 'user1',
            fullName: longNames ? LONG_NAMES[0] : 'المستخدم الأول',
            avatarUrl: null,
          },
          messages: [],
        },
        error: null,
      };
    }

    if (name === 'aani_admin_appeal_attachments') {
      const image = {
        bucket: 'appeal-attachments',
        path: 'a0000000-0000-4000-8000-000000000001/photo.png',
        mime: 'image/png',
      };
      const document = {
        bucket: 'appeal-attachments',
        path: 'a0000000-0000-4000-8000-000000000001/report.pdf',
        mime: 'application/pdf',
      };
      return {
        data: multiAttachments ? [image, document] : [image],
        error: null,
      };
    }

    if (name === 'aani_admin_appeal_reply') {
      return { data: { ok: true }, error: null };
    }

    if (name === 'aani_admin_review_appeal') {
      const decision = String(query.p_decision ?? '');
      if (decision === 'rejected' && String(query.p_note ?? '').trim().length === 0) {
        return { data: null, error: { message: 'ملاحظة القرار إلزامية عند رفض الطعن.' } };
      }
      appealState.status = decision === 'accepted'
        ? 'accepted'
        : decision === 'rejected'
          ? 'rejected'
          : 'under_review';
      return { data: { ok: true, decision }, error: null };
    }

    if (name === 'aani_admin_ads_settings') {
      return adsResponse();
    }

    if (name === 'aani_admin_list_sounds') {
      const search = String(query.p_search ?? '').trim().toLowerCase();
      const matched = soundRows.filter((row) => (
        !search
        || row.title.toLowerCase().includes(search)
        || row.creator_full_name.toLowerCase().includes(search)
        || row.creator_username.toLowerCase().includes(search)
      ));
      const limit = Number(query.p_limit ?? 20);
      const offset = Number(query.p_offset ?? 0);
      return {
        data: {
          total: matched.length,
          limit,
          offset,
          rows: matched.slice(offset, offset + limit),
        },
        error: null,
      };
    }

    if (name === 'aani_admin_rename_sound') {
      if (soundsRenameFail) {
        return { data: { ok: false, error: 'تعذّر حفظ اسم الصوت على الخادم.' }, error: null };
      }
      const soundId = String(query.p_sound_id ?? '');
      const nextTitle = String(query.p_new_title ?? '').trim();
      const row = soundRows.find((item) => item.id === soundId);
      if (!row) {
        return { data: { ok: false, error: 'الصوت غير موجود.' }, error: null };
      }
      if (!nextTitle) {
        return { data: { ok: false, error: 'عنوان الصوت فارغ.' }, error: null };
      }
      if (nextTitle.length > 120) {
        return { data: { ok: false, error: 'عنوان الصوت أطول من 120 حرفاً.' }, error: null };
      }
      row.title = nextTitle;
      return { data: { ok: true, sound_id: soundId, title: nextTitle }, error: null };
    }

    if (name === 'aani_admin_delete_sound') {
      if (soundsDeleteFail) {
        return { data: { ok: false, error: 'تعذّر حذف الصوت على الخادم.' }, error: null };
      }
      const soundId = String(query.p_sound_id ?? '');
      const index = soundRows.findIndex((row) => row.id === soundId);
      if (index < 0) {
        return {
          data: { ok: true, sound_id: soundId, deleted: false, already_deleted: true },
          error: null,
        };
      }
      soundRows.splice(index, 1);
      return {
        data: { ok: true, sound_id: soundId, deleted: true, already_deleted: false },
        error: null,
      };
    }

    if (name === 'aani_admin_ads_update_settings') {
      if (adsSaveFail) {
        return { data: null, error: { message: 'تعذّر حفظ إعدادات الإعلانات.' } };
      }
      adsState.globalEnabled = query.p_global_enabled === true;
      const incoming = Array.isArray(query.p_placements) ? query.p_placements : [];
      for (const row of incoming) {
        const placement = String(row.placement ?? '');
        const target = adsState.placements[placement];
        if (!target) continue;
        target.enabled = row.enabled === true;
        target.maxPerDay = Number(row.max_ads_per_user_per_day);
        target.insertAfterItems = Number(row.insert_after_items);
        target.minIntervalItems = Number(row.min_interval_items);
      }
      adsState.updatedAt = '2026-12-25T12:00:00.000Z';
      return adsResponse();
    }

    return { data: null, error: new Error(`unexpected rpc: ${name}`) };
  },
} as unknown as SupabaseClient;

// عميل محقون: لا يصل أي طلب إلى Supabase أو إلى أي شبكة.
setAdminPanelSupabaseClient(fakeClient);

const PANEL: UseAdminPanelResult = {
  actor: {
    userId: 'a0000000-0000-4000-8000-000000000002',
    capability: 'admin',
    permissions: ['admin.users.manage', 'admin.users.suspend'],
    authenticated: true,
  },
  loading: false,
  error: null,
  isAdmin: true,
  isFinancial: false,
  canAccessPanel: true,
  canAccessFinancial: false,
  hasPermission: () => true,
  refetch: async () => {},
};

/** لوحة بلا admin.users.manage: قسم اليوزرات يظهر معطّلاً بلا صلاحية. */
const PANEL_NO_USERNAMES: UseAdminPanelResult = {
  ...PANEL,
  hasPermission: (permission) => permission !== 'admin.users.manage',
};

/** لوحة بلا admin.support_chats.manage: قسم الدعم يعرض حالة عدم الصلاحية. */
const PANEL_NO_SUPPORT: UseAdminPanelResult = {
  ...PANEL,
  hasPermission: (permission) => permission !== 'admin.support_chats.manage',
};

/** لوحة بلا admin.audit.read: قسم التدقيق يعرض حالة عدم الصلاحية ويخفي زر إعادة التعيين. */
const PANEL_NO_AUDIT: UseAdminPanelResult = {
  ...PANEL,
  hasPermission: (permission) => permission !== 'admin.audit.read',
};

function Harness() {
  const [location] = useLocation();
  const panelPath = forcedPath ?? location;

  // قسم محادثات الدعم الحقيقي بصلاحية ممنوحة أو غير ممنوحة.
  if (supportChatsMode) {
    return (
      <>
        <div dir="rtl" data-testid="support-admin-harness">
          <SupportChatsSection panel={supportChatsDeniedMode ? PANEL_NO_SUPPORT : PANEL} />
        </div>
        <div data-testid="location" data-location={location} />
      </>
    );
  }

  // قسم سجلات التدقيق الحقيقي بصلاحية ممنوحة أو غير ممنوحة.
  if (auditMode) {
    return (
      <>
        <div dir="rtl" data-testid="audit-harness">
          <AuditSection panel={auditDeniedMode ? PANEL_NO_AUDIT : PANEL} />
        </div>
        <div data-testid="location" data-location={location} />
      </>
    );
  }

  // قسم مكتبة الأصوات بلا صلاحية: يُعرض حاجز الحرمان الخادمي.
  if (soundsDeniedMode) {
    return (
      <>
        <div dir="rtl" data-testid="sounds-denied-harness">
          <SoundLibrarySection panel={{ ...PANEL, hasPermission: () => false }} />
        </div>
        <div data-testid="location" data-location={location} />
      </>
    );
  }

  // قسم البلاغات الحقيقي: بلاغ واحد معلّق وأزرار قراره أسفل النافذة.
  if (reportsMode) {
    return (
      <>
        <div dir="rtl" data-testid="reports-harness">
          <ReportsSection panel={PANEL} />
        </div>
        <div data-testid="location" data-location={location} />
      </>
    );
  }

  // قسم الطعون الحقيقي: محادثة طعن واحدة وأزرار قرارها أسفل المحتوى.
  if (appealsMode) {
    return (
      <>
        <div dir="rtl" data-testid="appeals-harness">
          <AppealsSection />
        </div>
        <div data-testid="location" data-location={location} />
      </>
    );
  }

  return (
    <>
      {/* نفس شرط Shell.tsx: الشريط السفلي لا يُعرض في لوحة الإدارة. */}
      {!isAdminPanelPath(panelPath) && (
        <ShellBottomNav
          path={panelPath}
          messagesUnreadCount={0}
          hidden={false}
          onNavigationTap={() => {}}
        />
      )}
      <ConsoleShell panel={usernamesDenied ? PANEL_NO_USERNAMES : PANEL} />
      <div data-testid="location" data-location={location} />
    </>
  );
}

const container = document.getElementById('root');
if (!container) throw new Error('missing #root');

createRoot(container).render(
  <StrictMode>
    <Router>
      <Harness />
    </Router>
  </StrictMode>,
);

/*
 * Test-only harness for the suspended-account screens.
 *
 * It runs the real SuspensionScreen with a custom Supabase client injected through
 * setAdminPanelSupabaseClient. The injected client records storage uploads and RPC
 * calls and answers locally, so this proves the real screen path: validate the
 * reason, upload the supporting image into the caller's folder, then submit the
 * appeal through aani_admin_submit_appeal — with no network.
 *
 * The attachment preparation (image compression) is injected too, with a delay the
 * test sets itself, so the "preparing" state and rapid file replacement can be
 * exercised deterministically instead of by luck:
 *   window.__appealPrepareDelay  = ms applied to every pick
 *   window.__appealPrepareDelays = { 'first.png': 1200, ... } per file name
 * Without either the preparation resolves at once (the default path).
 *
 * state (query string):
 *   (absent)/status  first suspension, no appeal yet
 *   pending          an appeal is open (new) → review screen
 *   rejected         a decided rejection with its reason
 *   accepted         a decided acceptance
 */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SupabaseClient } from '@supabase/supabase-js';

import SuspensionScreen from '@/features/admin-panel/components/SuspensionScreen';
import { setAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import type { AdminMySuspension } from '@/features/admin-panel/types';
import type { Profile } from '@/lib/types';

const USER_ID = 'a0000000-0000-4000-8000-000000000004';
const SUSPENSION_ID = '50000000-0000-4000-8000-000000000001';
const ADMIN_ID = 'a0000000-0000-4000-8000-000000000002';

type UploadedFile = { path: string; name: string; size: number; type: string };
type HarnessWindow = Window & {
  __appealUploads?: string[];
  __appealUploadDetails?: UploadedFile[];
  __appealCalls?: Array<{ name: string; params: Record<string, unknown> }>;
  __appealPrepareDelay?: number;
  __appealPrepareDelays?: Record<string, number>;
};

const harnessWindow = window as unknown as HarnessWindow;

const mode = new URLSearchParams(window.location.search).get('state') ?? 'status';
// ?slow=1 يجعل الرفع بطيئاً لاختبار حالة التحميل، و?rpc=error يجعل الخادم
// يرفض الطلب لاختبار حالة الخطأ. لا يغيّر أي منهما منطق الشاشة الحقيقي.
const slow = new URLSearchParams(window.location.search).get('slow') === '1';
const rpcFailure = new URLSearchParams(window.location.search).get('rpc') === 'error';

const uploads: string[] = [];
const uploadDetails: UploadedFile[] = [];
const calls: Array<{ name: string; params: Record<string, unknown> }> = [];
harnessWindow.__appealUploads = uploads;
harnessWindow.__appealUploadDetails = uploadDetails;
harnessWindow.__appealCalls = calls;
(window as unknown as { __signedOut: boolean }).__signedOut = false;

const stubClient = {
  storage: {
    from: () => ({
      upload: async (path: string, body: File) => {
        if (slow) await new Promise((resolve) => setTimeout(resolve, 600));
        uploads.push(path);
        uploadDetails.push({
          path,
          name: body?.name ?? '',
          size: body?.size ?? 0,
          type: body?.type ?? '',
        });
        return { data: { path }, error: null };
      },
      createSignedUrl: async (path: string) => ({
        data: { signedUrl: `https://stub.invalid/${path}` },
        error: null,
      }),
    }),
  },
  rpc: async (name: string, params: Record<string, unknown>) => {
    calls.push({ name, params });
    if (rpcFailure) {
      return { data: null, error: { message: 'تعذّر تنفيذ الطلب: الحساب معطّل.' } };
    }
    return {
      data: { ok: true, appeal_id: '60000000-0000-4000-8000-000000000001', status: 'new' },
      error: null,
    };
  },
} as unknown as SupabaseClient;

setAdminPanelSupabaseClient(stubClient);

/**
 * تجهيز المرفق في الـharness: صورة PNG قابلة للفك تُعاد «مضغوطة» بنصف الحجم بعد
 * مؤخّر يضبطه الاختبار، فيُفتح مسار «الإرسال أثناء التجهيز» و«نتيجة قديمة تصل بعد
 * أحدث» بحسم زمني. غير ذلك (مستند، أو ملف غير صالح للفك) يبقى كما هو — كما يفعل
 * prepareAppealAttachment الحقيقي حين لا يُنتج ضغطاً أصغر.
 */
async function prepareAttachment(file: File): Promise<File> {
  const delay = harnessWindow.__appealPrepareDelays?.[file.name]
    ?? harnessWindow.__appealPrepareDelay
    ?? 0;
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));

  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const head = new Uint8Array(await file.slice(0, signature.length).arrayBuffer());
  const decodablePng = head.length === signature.length
    && signature.every((byte, index) => head[index] === byte);
  if (!file.type.startsWith('image/') || !decodablePng) return file;

  const bytes = new Uint8Array(Math.max(1, Math.floor(file.size / 2)));
  return new File([bytes], file.name, { type: file.type });
}

const suspension = {
  id: SUSPENSION_ID,
  user_id: USER_ID,
  state: 'active' as const,
  start_at: '2026-11-20T09:00:00.000Z',
  end_at: null,
  reason: 'إساءة متكررة في النشر',
  admin_id: ADMIN_ID,
  admin_username: 'admin1',
  effective_state: 'active' as const,
  created_at: '2026-11-20T09:00:00.000Z',
  updated_at: '2026-11-20T09:00:00.000Z',
};

const appealFor = () => {
  const base = {
    id: '60000000-0000-4000-8000-000000000001',
    suspension_id: SUSPENSION_ID,
    user_id: USER_ID,
    reason: 'أرى أن التعطيل غير مبرر',
    notes: null,
    attachments: [{ bucket: 'appeal-attachments', path: `${USER_ID}/photo.png`, mime: 'image/png', size: 1024 }],
    reviewer_id: adminId(),
    created_at: '2026-11-21T10:30:00.000Z',
    updated_at: '2026-11-21T10:30:00.000Z',
  };
  if (mode === 'pending') {
    return { ...base, status: 'new' as const, reviewer_id: null, review_note: null };
  }
  if (mode === 'rejected') {
    return { ...base, status: 'rejected' as const, review_note: 'مخالفة سياسة النشر' };
  }
  if (mode === 'accepted') {
    return { ...base, status: 'accepted' as const, review_note: 'قبول الطعن' };
  }
  return null;
};

function adminId() {
  return ADMIN_ID;
}

const data: AdminMySuspension = {
  suspended: mode !== 'accepted',
  suspension,
  appeal: appealFor(),
  canAppeal: mode !== 'pending',
};

const profile: Profile = {
  id: USER_ID,
  username: 'user4',
  full_name: 'المستخدم الرابع',
  avatar_url: null,
  bio: '',
};

function Harness() {
  const [refreshed, setRefreshed] = useState(0);
  return (
    <div>
      <SuspensionScreen
        data={data}
        profile={profile}
        userId={USER_ID}
        prepareAttachment={prepareAttachment}
        onRefresh={() => setRefreshed((count) => count + 1)}
        onSignOut={() => {
          (window as unknown as { __signedOut: boolean }).__signedOut = true;
        }}
      />
      <output data-testid="harness-refresh" data-count={String(refreshed)} hidden />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);

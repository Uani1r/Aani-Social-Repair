/*
 * Test-only harness for the suspended-account screens.
 *
 * It runs the real SuspensionScreen with a custom Supabase client injected through
 * setAdminPanelSupabaseClient. The injected client records storage uploads and RPC
 * calls and answers locally, so this proves the real screen path: validate the
 * reason, upload the supporting image into the caller's folder, then submit the
 * appeal through aani_admin_submit_appeal — with no network.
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

const mode = new URLSearchParams(window.location.search).get('state') ?? 'status';
// ?slow=1 يجعل الرفع بطيئاً لاختبار حالة التحميل، و?rpc=error يجعل الخادم
// يرفض الطلب لاختبار حالة الخطأ. لا يغيّر أي منهما منطق الشاشة الحقيقي.
const slow = new URLSearchParams(window.location.search).get('slow') === '1';
const rpcFailure = new URLSearchParams(window.location.search).get('rpc') === 'error';

const uploads: string[] = [];
const calls: Array<{ name: string; params: Record<string, unknown> }> = [];
(window as unknown as { __appealUploads: string[] }).__appealUploads = uploads;
(window as unknown as { __appealCalls: unknown[] }).__appealCalls = calls;
(window as unknown as { __signedOut: boolean }).__signedOut = false;

const stubClient = {
  storage: {
    from: () => ({
      upload: async (path: string) => {
        if (slow) await new Promise((resolve) => setTimeout(resolve, 600));
        uploads.push(path);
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

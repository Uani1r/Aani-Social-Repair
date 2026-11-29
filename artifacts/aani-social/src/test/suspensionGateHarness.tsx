/*
 * Test-only harness for the suspension gate.
 *
 * It runs the real useMySuspension hook and the real resolveSuspensionGate
 * decision, and the real admin-panel client wrapper, with a custom Supabase
 * client injected through setAdminPanelSupabaseClient. The injected client
 * records every RPC name and answers locally, so the harness proves that the
 * wrapper prefers it and that the app sends aani_admin_my_suspension once a
 * session user id exists. Nothing reaches Supabase or any other network.
 *
 * mode (query string):
 *   (absent)     not suspended → the gate opens
 *   suspended    the account is suspended (admin account) → the gate blocks
 *   fail         the RPC fails → the gate stays closed (fail-closed)
 */
import { createRoot } from 'react-dom/client';
import type { SupabaseClient } from '@supabase/supabase-js';

import { useMySuspension } from '@/features/admin-panel/hooks/useMySuspension';
import { setAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import { resolveSuspensionGate } from '@/features/admin-panel/services/suspensionGate';

// الحساب المستخدم في الجلسة هو الحساب الإداري: البوابة تُطبَّق عليه كما على
// أي مستخدم مصادق، ولا مدخل للدور في القرار.
const SESSION_USER_ID = 'a0000000-0000-4000-8000-000000000002';
const mode = new URLSearchParams(window.location.search).get('mode');

const rpcCalls: string[] = [];
(window as unknown as { __suspensionRpcCalls: string[] }).__suspensionRpcCalls = rpcCalls;

const adminSuspension = {
  id: '50000000-0000-4000-8000-000000000001',
  user_id: SESSION_USER_ID,
  state: 'active',
  start_at: '2026-11-01T00:00:00.000Z',
  end_at: null,
  reason: 'سبب اختباري',
  admin_id: 'a0000000-0000-4000-8000-000000000001',
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
};

const stubClient = {
  rpc: async (name: string) => {
    rpcCalls.push(name);
    if (mode === 'fail') {
      return { data: null, error: { message: 'تعذّر الاتصال بالخادم' } };
    }
    if (mode === 'suspended') {
      return { data: { suspended: true, suspension: adminSuspension, appeal: null }, error: null };
    }
    return { data: { suspended: false, suspension: null, appeal: null }, error: null };
  },
} as unknown as SupabaseClient;

// عميل مخصص له الأولوية على العميل المشترك (المستبدل ببديل في اختبار المتصفح).
setAdminPanelSupabaseClient(stubClient);

function Harness() {
  const result = useMySuspension(Boolean(SESSION_USER_ID));
  const gate = resolveSuspensionGate({
    enabled: Boolean(SESSION_USER_ID),
    state: result.state,
    hasData: Boolean(result.data),
  });
  return (
    <div
      id="suspension-gate"
      data-testid="suspension-gate"
      data-account="admin"
      data-gate={gate.screen}
      data-state={result.state}
      data-rpc={rpcCalls[0] ?? ''}
      data-calls={String(rpcCalls.length)}
      data-error={result.error ?? ''}
    >
      {gate.screen}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);

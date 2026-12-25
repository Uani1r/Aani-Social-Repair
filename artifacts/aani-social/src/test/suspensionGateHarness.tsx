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
 *   fail         the RPC fails → state error, no blocking screen (gate none)
 *   throw        the RPC rejects with TypeError('Load failed') → safe catch,
 *                state error, no unhandled rejection, gate none
 *   recover      first RPC fails, then the online event retries and succeeds
 *   suspended-then-fail   first RPC confirms suspension, later RPCs throw
 *                TypeError('Load failed') → confirmed suspension must remain
 *   suspended-then-clear  first RPC confirms suspension, later RPCs explicitly
 *                return not_suspended → gate opens only after that confirmation
 *   race-refresh first RPC confirms suspension; later slow answer is older than
 *                a newer fast answer for the same identity → older is ignored
 *   switch       the session moves from account A to account B without signing
 *                out; A's (slow) answer arrives after B's → it must be ignored
 *   signout      the session ends while A's check is still in flight → its
 *                answer must be ignored
 */
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SupabaseClient } from '@supabase/supabase-js';

import { useMySuspension } from '@/features/admin-panel/hooks/useMySuspension';
import { setAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import { resolveSuspensionGate } from '@/features/admin-panel/services/suspensionGate';

// الحساب المستخدم في الجلسة إداري: البوابة تُطبَّق عليه كما على أي مستخدم
// مصادق، ولا مدخل للدور في القرار.
const ACCOUNT_A = 'a0000000-0000-4000-8000-000000000002';
const ACCOUNT_B = 'a0000000-0000-4000-8000-000000000004';
const mode = new URLSearchParams(window.location.search).get('mode');
const initialUser = ACCOUNT_A;
const nextUser = mode === 'switch' ? ACCOUNT_B : mode === 'signout' ? null : ACCOUNT_A;

const rpcCalls: string[] = [];
(window as unknown as { __suspensionRpcCalls: string[] }).__suspensionRpcCalls = rpcCalls;
const unhandledRejections: string[] = [];
(window as unknown as { __suspensionUnhandled: string[] }).__suspensionUnhandled = unhandledRejections;
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? `${event.reason.name}: ${event.reason.message}` : String(event.reason);
  unhandledRejections.push(reason);
});

const suspensionFor = (userId: string) => ({
  id: '50000000-0000-4000-8000-000000000001',
  user_id: userId,
  state: 'active',
  start_at: '2026-11-01T00:00:00.000Z',
  end_at: null,
  reason: 'سبب اختباري',
  admin_id: 'a0000000-0000-4000-8000-000000000001',
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z',
});

const notSuspended = { data: { suspended: false, suspension: null, appeal: null }, error: null };
const suspendedForUser = (userId: string) => ({
  data: { suspended: true, suspension: suspensionFor(userId), appeal: null },
  error: null,
});
const suspendedA = suspendedForUser(ACCOUNT_A);
const suspendedB = suspendedForUser(ACCOUNT_B);

let callCount = 0;
const stubClient = {
  rpc: async (name: string) => {
    callCount += 1;
    rpcCalls.push(name);
    if (mode === 'fail') {
      return { data: null, error: { message: 'تعذّر الاتصال بالخادم' } };
    }
    if (mode === 'throw') {
      throw new TypeError('Load failed');
    }
    if (mode === 'recover') {
      if (callCount === 1) return { data: null, error: { message: 'Load failed' } };
      return notSuspended;
    }
    if (mode === 'suspended-then-fail') {
      if (callCount === 1) return suspendedA;
      throw new TypeError('Load failed');
    }
    if (mode === 'suspended-then-clear') {
      if (callCount === 1) return suspendedA;
      return notSuspended;
    }
    if (mode === 'race-refresh') {
      if (callCount === 1) return suspendedA;
      if (callCount === 2) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return suspendedA;
      }
      return notSuspended;
    }
    if (mode === 'switch') {
      // الطلب الأول (A) يتأخر؛ طلب B يصل أولاً فيجب ألا يطمسه تأخّر A.
      if (callCount === 1) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return notSuspended;
      }
      return suspendedB;
    }
    if (mode === 'signout') {
      // طلب A يتأخر ويصل بعد تسجيل الخروج فيجب أن يُهمَل.
      await new Promise((resolve) => setTimeout(resolve, 400));
      return notSuspended;
    }
    if (mode === 'suspended') return suspendedA;
    return notSuspended;
  },
} as unknown as SupabaseClient;

// عميل مخصص له الأولوية على العميل المشترك (المستبدل ببديل في اختبار المتصفح).
setAdminPanelSupabaseClient(stubClient);

function Harness() {
  const [userId, setUserId] = useState<string | null>(initialUser);

  // تبديل الهوية (أو تسجيل الخروج) بعد تركيب المكوّن، دون إعادة تحميل الصفحة.
  useEffect(() => {
    if (mode !== 'switch' && mode !== 'signout') return undefined;
    const timer = setTimeout(() => setUserId(nextUser), 60);
    return () => clearTimeout(timer);
  }, []);

  const result = useMySuspension(userId);
  const gate = resolveSuspensionGate({
    enabled: userId !== null,
    state: result.state,
    hasData: Boolean(result.data),
  });
  return (
    <>
      <div
        id="suspension-gate"
        data-testid="suspension-gate"
        data-account="admin"
        data-user={userId ?? ''}
        data-gate={gate.screen}
        data-state={result.state}
        data-rpc={rpcCalls[0] ?? ''}
        data-calls={String(rpcCalls.length)}
        data-error={result.error ?? ''}
      >
        {gate.screen}
      </div>
      <button type="button" data-testid="suspension-refresh" onClick={() => void result.refresh()}>
        refresh
      </button>
      <button type="button" data-testid="suspension-refetch" onClick={() => void result.refetch()}>
        refetch
      </button>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);

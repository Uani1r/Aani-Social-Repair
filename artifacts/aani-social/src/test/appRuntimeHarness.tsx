/*
 * Test-only harness that runs the real App.
 *
 * It mounts App (session gate → Shell → pages) exactly as
 * main.tsx does, inside the real ErrorBoundary and ThemeProvider. The Supabase
 * client is the in-memory fake from appRuntimeClient.ts (selected by
 * supabaseStub when app-runtime-test.html sets window.__aaniTestAuth), so no
 * Supabase project, network or secret is involved.
 *
 * The controls below change the session without reloading the page: sign out,
 * then sign in with a second account. They are the only test-only surface.
 * Their layer sits above the welcome overlay (12000) for the tests only, so a
 * session change can be triggered while the welcome screen is still showing.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'next-themes';

import App from '@/App';
import { ErrorBoundary } from '@/components/error-boundary';

type Control = {
  signIn: (account: 'account-a' | 'account-b') => void;
  signOut: () => Promise<void>;
};

const control = (window as unknown as { __aaniTestAuthControl?: Control }).__aaniTestAuthControl;
const coldOfflineGate = typeof window !== 'undefined'
  && (window as unknown as { __aaniColdOfflineGate?: unknown }).__aaniColdOfflineGate === true;
/*
 * الشريط مثبّت فوق التطبيق في الزاوية العليا ليكون متاحاً أثناء شاشة الترحيب،
 * فهو يعلو أي زر في الزاوية نفسها (مثل زر إغلاق الإعدادات). الاختبار الذي لا
 * يبدّل الجلسة ولا يحتاج الشريط يطلبه مخفياً فلا تعترض أدوات الاختبار نقره:
 * السلوك الافتراضي للتطبيق والاختبارات الأخرى كما هو.
 */
const sessionControlsHidden = typeof window !== 'undefined'
  && (window as unknown as { __aaniHideSessionControls?: unknown }).__aaniHideSessionControls === true;

/**
 * في اختبار التشغيل البارد فقط: تُحمَّل الوحدات كاملة قبل تركيب App، ثم يفتح
 * الاختبار البوابة بعد تفعيل انقطاع المتصفح فعلياً — فلا تسبق أي قراءة شبكة.
 */
function ColdOfflineGate({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(!coldOfflineGate);
  useEffect(() => {
    if (!coldOfflineGate) return undefined;
    const openGate = () => setOpen(true);
    window.addEventListener('aani:cold-offline-go', openGate);
    return () => window.removeEventListener('aani:cold-offline-go', openGate);
  }, []);
  if (!open) return <div data-testid="cold-offline-holding">cold offline holding</div>;
  return <>{children}</>;
}

function SessionControls() {
  return (
    <div
      id="app-runtime-controls"
      dir="rtl"
      style={{ position: 'fixed', top: 0, right: 0, zIndex: 13000, display: 'flex', gap: '8px', padding: '8px', background: '#111' }}
    >
      <button id="test-sign-out" type="button" onClick={() => void control?.signOut()}>
        خروج
      </button>
      <button id="test-sign-in-b" type="button" onClick={() => control?.signIn('account-b')}>
        دخول الحساب B
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider attribute="class" defaultTheme="dark" forcedTheme="dark" storageKey="aani-theme">
      <ColdOfflineGate>
        <App />
        {sessionControlsHidden ? null : <SessionControls />}
      </ColdOfflineGate>
    </ThemeProvider>
  </ErrorBoundary>,
);

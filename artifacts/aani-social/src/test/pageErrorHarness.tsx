/*
 * Test-only harness for the per-page error boundary inside KeepAliveRoute.
 *
 * Two pages behind the real KeepAliveRoute inside a real WouterRouter:
 *   - /probe/healthy renders normally.
 *   - /probe/crash throws during render.
 *
 * The proof is that the crash stays inside its own section (the Arabic fallback
 * with data-keepalive-error), the healthy page keeps working when navigating
 * back, and the crash never propagates to the tree's only ErrorBoundary (which
 * would show the global "Something went wrong" screen).
 */
import { createRoot } from 'react-dom/client';
import { Router as WouterRouter } from 'wouter';

import { KeepAliveRoute } from '@/lib/keepAliveRoute';

function HealthyPage() {
  return (
    <div data-testid="healthy-page">
      <p>صفحة سليمة</p>
    </div>
  );
}

// تنهار دائماً أثناء الرسم: الغرض إثبات أن الحاجز داخل الصفحة يلتقطها وحدها.
function CrashingPage(): never {
  throw new Error('test: page render failed');
}

function Nav() {
  const go = (path: string) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };
  return (
    <nav>
      <button id="go-healthy" type="button" onClick={() => go('/probe/healthy')}>
        سليمة
      </button>
      <button id="go-crash" type="button" onClick={() => go('/probe/crash')}>
        منهارة
      </button>
    </nav>
  );
}

function Harness() {
  return (
    <WouterRouter>
      <Nav />
      <KeepAliveRoute path="/probe/healthy" pageId="probe-healthy">
        <HealthyPage />
      </KeepAliveRoute>
      <KeepAliveRoute path="/probe/crash" pageId="probe-crash">
        <CrashingPage />
      </KeepAliveRoute>
    </WouterRouter>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);

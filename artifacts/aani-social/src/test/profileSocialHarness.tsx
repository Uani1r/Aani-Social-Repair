/**
 * هارنس اختبار المتصفح لـ«زوار الملف» وروابط الملفات الشخصية في التعليقات
 * والإعجابات: يركّب المكوّنات الحقيقية داخل Wouter Router مع عميل
 * appRuntimeClient الوهمي (لا شبكة ولا قاعدة). يُختار العرض بـ?view=.
 */

import { Component, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Route, Router, Switch, useLocation } from 'wouter';
import { Toaster } from 'sonner';

import ProfileVisitorsScreen from '@/features/profile-visitors/ProfileVisitorsScreen';
import CommentsDrawer from '@/components/CommentsDrawer';
import LikesListSheet from '@/components/LikesListSheet';
import '@/index.css';

const ME = 'a0000000-0000-4000-8000-00000000000a';

function LocationProbe() {
  const [location] = useLocation();
  return (
    <div data-testid="route-location" data-location={location} style={{ position: 'fixed', bottom: 0, height: 1, overflow: 'hidden' }}>
      {location}
    </div>
  );
}

function ProfileRouteProbe() {
  return <div data-testid="profile-route-open" data-profile-opened="true">الملف الشخصي مفتوح</div>;
}

function VisitorsView() {
  return (
    <div style={{ background: '#000', minHeight: '100vh' }}>
      <Switch>
        <Route path="/profile/visitors">
          <ProfileVisitorsScreen currentUserId={ME} />
        </Route>
        <Route path="/profile/:userId">
          <ProfileRouteProbe />
        </Route>
      </Switch>
    </div>
  );
}

function CommentsView() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <CommentsDrawer
        postId="post-1"
        currentUserId={ME}
        isOpen={open}
        onClose={() => setOpen(false)}
      />
      <Switch>
        <Route path="/profile/:userId">
          <ProfileRouteProbe />
        </Route>
      </Switch>
    </>
  );
}

function LikesView() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <LikesListSheet
        postId="post-1"
        currentUserId={ME}
        open={open}
        onClose={() => setOpen(false)}
      />
      <Switch>
        <Route path="/profile/:userId">
          <ProfileRouteProbe />
        </Route>
      </Switch>
    </>
  );
}

// العرض ومسار البداية يُقرآن مرة واحدة قبل الرسم الأول: replaceState يغيّر
// المسار ويمسح ?view=، فلو قُرئ العرض بعده سقط الاختبار على العرض الافتراضي.
const initialParams = new URLSearchParams(window.location.search);
const view = initialParams.get('view') ?? 'visitors';
const initialPath = initialParams.get('path') ?? (view === 'visitors' ? '/profile/visitors' : '/profile');
window.history.replaceState({}, '', initialPath);

function Harness({ initialView }: { initialView: string }) {
  return (
    <Router>
      <LocationProbe />
      {initialView === 'comments' ? <CommentsView /> : initialView === 'likes' ? <LikesView /> : <VisitorsView />}
    </Router>
  );
}

/**
 * حدود خطأ الهارنس: تُظهر خطأ الرسم في الصفحة نفسها (`harness-error`) وتسجّله
 * في `window.__aaniHarnessError`، فتعرض الاختبارات السبب بدل صفحة بيضاء.
 */
class HarnessBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state: { message: string | null } = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown) {
    const text = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
    (window as unknown as { __aaniHarnessError?: string }).__aaniHarnessError = text;
  }

  render() {
    if (this.state.message) {
      return (
        <pre data-testid="harness-error" dir="ltr" style={{ color: '#fca5a5', padding: 12, whiteSpace: 'pre-wrap', fontSize: 12 }}>
          {this.state.message}
        </pre>
      );
    }
    return this.props.children;
  }
}

window.addEventListener('error', event => {
  const holder = window as unknown as { __aaniHarnessError?: string };
  if (!holder.__aaniHarnessError) holder.__aaniHarnessError = `window.error: ${event.message}`;
});
window.addEventListener('unhandledrejection', event => {
  const holder = window as unknown as { __aaniHarnessError?: string };
  if (!holder.__aaniHarnessError) holder.__aaniHarnessError = `unhandledrejection: ${String(event.reason)}`;
});

// مسار البداية يُضبط قبل الرسم الأول (history.replaceState) حتى تعمل المسارات.

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <HarnessBoundary>
      <Toaster />
      <Harness initialView={view} />
    </HarnessBoundary>,
  );
}

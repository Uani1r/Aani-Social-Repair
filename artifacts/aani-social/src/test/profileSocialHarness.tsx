/**
 * هارنس اختبار المتصفح لـ«زوار الملف» وروابط الملفات الشخصية في التعليقات
 * والإعجابات: يركّب المكوّنات الحقيقية داخل Wouter Router مع عميل
 * appRuntimeClient الوهمي (لا شبكة ولا قاعدة). يُختار العرض بـ?view=.
 */

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Route, Router, Switch, useLocation } from 'wouter';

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

function Harness() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view') ?? 'visitors';
  return (
    <Router>
      <LocationProbe />
      {view === 'comments' ? <CommentsView /> : view === 'likes' ? <LikesView /> : <VisitorsView />}
    </Router>
  );
}

// مسار البداية يُضبط قبل الرسم الأول (history.replaceState) حتى تعمل المسارات.
{
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view') ?? 'visitors';
  const initialPath = params.get('path') ?? (view === 'visitors' ? '/profile/visitors' : '/profile');
  window.history.replaceState({}, '', initialPath);
}

const container = document.getElementById('root');
if (container) createRoot(container).render(<Harness />);

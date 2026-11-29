/**
 * صفحة اختبار لوحة الإدارة على الهاتف (Playwright) — بلا Supabase.
 *
 * تُركَّب فيها ConsoleShell الحقيقية بعميل Supabase مُحقون يعيد بيانات ثابتة
 * (لا شبكة)، مع شريط التنقل السفلي الحقيقي (ShellBottomNav) يُعرض بنفس شرط
 * المسار المستخدم في Shell.tsx (isAdminPanelPath). تُحوَّل صفحة الاختبار إلى
 * مسار اللوحة الحقيقي `/admin/panel` بلا إعادة تحميل، حتى يكون المسار المقاس هو
 * المسار الفعلي.
 *
 * عنوان مخصص `?path=/feed` يعرض الشريط السفلي (حالة تحكّم: الشريط يظهر خارج
 * اللوحة).
 *
 * التشغيل: Playwright عبر vite.test.config.ts (لا مشروع Supabase ولا بيانات).
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Router, useLocation } from 'wouter';
import type { SupabaseClient } from '@supabase/supabase-js';

import ShellBottomNav from '@/components/shell/ShellBottomNav';
import ConsoleShell from '@/features/admin-panel/components/console/ConsoleShell';
import { ADMIN_PANEL_PATH, isAdminPanelPath } from '@/features/admin-panel/console/navigation';
import { setAdminPanelSupabaseClient } from '@/features/admin-panel/services/client';
import type { UseAdminPanelResult } from '@/features/admin-panel/hooks/useAdminPanel';
import '@/features/admin-panel/components/console/console.css';

const params = new URLSearchParams(window.location.search);
const forcedPath = params.get('path');

if (!forcedPath) {
  // نفس العنوان بلا إعادة تحميل: المسار المقاس هو مسار اللوحة الحقيقي.
  window.history.replaceState(null, '', ADMIN_PANEL_PATH);
}

/** صف حساب واحد يكفي لفتح قائمة ⋯ في الاختبار.
 *  `?verified=1` يجعل الصف موثّقاً (is_verified = true) لاختبار الشارة. */
const ACCOUNT_ROW = {
  id: 'a0000000-0000-4000-8000-000000000004',
  username: 'normal_user',
  full_name: 'مستخدم للاختبار',
  avatar_url: null,
  city: 'بغداد',
  is_deactivated: false,
  is_verified: params.get('verified') === '1',
  created_at: '2026-01-01T00:00:00.000Z',
  suspended: false,
};

const fakeClient = {
  rpc: async (name: string) => {
    if (name === 'aani_admin_console_counts') {
      return {
        data: {
          users: 1,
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
    if (name === 'aani_admin_list_users') {
      return { data: { total: 1, limit: 20, offset: 0, rows: [ACCOUNT_ROW] }, error: null };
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

function Harness() {
  const [location] = useLocation();
  const panelPath = forcedPath ?? location;

  return (
    <>
      {/* نفس شرط Shell.tsx: الشريط السفلي لا يُعرض في لوحة الإدارة. */}
      {!isAdminPanelPath(panelPath) && (
        <ShellBottomNav
          path={panelPath}
          chromeHidden={false}
          messagesUnreadCount={0}
          onNavigationTap={() => {}}
        />
      )}
      <ConsoleShell panel={PANEL} />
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

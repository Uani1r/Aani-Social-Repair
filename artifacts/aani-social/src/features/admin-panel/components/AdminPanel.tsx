/**
 * لوحة الإدارة — نقطة الدخول `/admin/panel`.
 *
 * تُعرض للحسابات الإدارية المعتمدة فقط (لا الحساب المالي ولا الرسمي ولا العادي).
 * الصلاحية تُحسم خادمياً عبر useAdminPanel (fail-closed)، والهوية بصرية سوداء/
 * بيضاء وحدها: لا لون دلالي في شاشة الحرمان ولا في حالة التحميل.
 */

import { useAdminPanel } from '../hooks/useAdminPanel';
import ConsoleShell from './console/ConsoleShell';
import { ConsoleSurface, LoadingLine, Notice } from './console/ui';
import './console/console.css';

export default function AdminPanel() {
  const panel = useAdminPanel();

  if (panel.loading) {
    return (
      <ConsoleSurface>
        <div className="aani-console-shell">
          <LoadingLine text="جارٍ التحقق من صلاحية الإدارة…" />
        </div>
      </ConsoleSurface>
    );
  }

  if (!panel.canAccessPanel) {
    return (
      <ConsoleSurface>
        <div className="aani-console-gate">
          <h1 className="aani-console-gate__title">غير مصرّح بالدخول</h1>
          <p className="aani-console-gate__text">
            لوحة الإدارة محصورة في الحسابات الإدارية المعتمدة فقط. لا يدخلها الحساب المالي ولا الحساب
            الرسمي ولا أي حساب آخر. الصلاحية تُتحقق في الخادم، ولا تُستنتج من الواجهة.
          </p>
          {panel.error ? <Notice tone="strong">{panel.error.message}</Notice> : null}
        </div>
      </ConsoleSurface>
    );
  }

  return <ConsoleShell panel={panel} />;
}

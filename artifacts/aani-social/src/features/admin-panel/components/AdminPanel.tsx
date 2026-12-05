/**
 * لوحة الإدارة — نقطة الدخول `/admin/panel`.
 *
 * تُعرض للحسابات الإدارية المعتمدة وللحسابات المسجّلة التي مُنحت صلاحية
 * إدارية فعلية واحدة على الأقل (لا الحساب المالي ولا الرسمي).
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
            لوحة الإدارة للحسابات الإدارية المعتمدة وللحسابات المسجّلة التي مُنحت صلاحية إدارية
            فعلية واحدة على الأقل. لا يدخلها الحساب المالي ولا الحساب الرسمي ولا أي حساب بلا
            صلاحية. الصلاحية تُتحقق في الخادم (`aani_admin_actor`)، ولا تُستنتج من الواجهة.
          </p>
          {panel.error ? <Notice tone="strong">{panel.error.message}</Notice> : null}
        </div>
      </ConsoleSurface>
    );
  }

  return <ConsoleShell panel={panel} />;
}

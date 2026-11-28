import { useEffect, useState } from 'react';

import NotificationDiagnostics from './NotificationDiagnostics';
import { DIAGNOSTICS_ROUTE_PATH, readDiagnosticsFlag } from './diagnostics.config';
import { verifyDiagnosticAdmin } from './diagnostics.supabase';
import { safeErrorMessage } from './diagnostics.security';

/**
 * صفحة الأداة: بوابتان قبل أي عرض.
 *
 *   1. علم التشغيل (VITE_AANI_NOTIFICATION_DIAGNOSTICS): بلا قيمة → لا شيء.
 *   2. صلاحية خادمية: تُحسم من دالة الخادم وحدها، وأي فشل يعني رفضاً.
 *
 * إخفاء الرابط لا يكفي، والصلاحية لا تُستنتج من الواجهة مطلقاً.
 */

type GateState =
  | { status: 'checking' }
  | { status: 'ready'; detail: string }
  | { status: 'blocked'; detail: string };

export default function NotificationDiagnosticsPage() {
  const enabled = readDiagnosticsFlag();
  const [gate, setGate] = useState<GateState>({ status: 'checking' });

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const check = await verifyDiagnosticAdmin();
        if (cancelled) return;
        setGate(check.admin ? { status: 'ready', detail: check.detail } : { status: 'blocked', detail: check.detail });
      } catch (error) {
        if (!cancelled) setGate({ status: 'blocked', detail: safeErrorMessage(error) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled) return null;

  if (gate.status === 'checking') {
    return (
      <div dir="rtl" style={{ padding: 24, textAlign: 'center', lineHeight: 1.9 }}>
        <div style={{ fontWeight: 700 }}>جارٍ التحقق من صلاحية المسؤول…</div>
      </div>
    );
  }

  if (gate.status === 'blocked') {
    return (
      <div dir="rtl" style={{ padding: 24, textAlign: 'center', lineHeight: 1.9 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>غير مصرّح</div>
        <div style={{ fontSize: 13, opacity: 0.8 }}>
          فحص نظام الإشعارات متاح للمسؤول المعتمد فقط. الصلاحية تُتحقق في الخادم، ولا تُستنتج من الواجهة.
        </div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>{gate.detail}</div>
        <div style={{ fontSize: 12, opacity: 0.6, marginTop: 8 }}>المسار: {DIAGNOSTICS_ROUTE_PATH}</div>
      </div>
    );
  }

  return <NotificationDiagnostics adminDetail={gate.detail} />;
}

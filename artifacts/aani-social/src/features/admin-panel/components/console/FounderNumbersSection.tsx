/**
 * قسم مستقل — الرقم التأسيسي.
 *
 * مفتاح تشغيل/إيقاف منح الأرقام التأسيسية للحسابات الجديدة. الحالة الفعلية
 * (enabled, last_founder_number, updated_at) تُقرأ من Supabase عبر RPC
 * aani_admin_founder_numbers_state وتُغيَّر عبر aani_admin_founder_numbers_set_enabled
 * (تحقق خادمي + تدقيق). لا تحديث مباشر لجدول الإعدادات من العميل.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { adminFounderNumbersSetEnabled, adminFounderNumbersState } from '../../services/rpc';
import {
  ConsoleButton,
  LoadingLine,
  Notice,
  ResultLine,
  Toggle,
} from './ui';

export default function FounderNumbersSection() {
  const [enabled, setEnabled] = useState(false);
  const [lastNumber, setLastNumber] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await adminFounderNumbersState();
      if (result.ok && result.data) {
        setEnabled(result.data.enabled);
        setLastNumber(result.data.lastFounderNumber);
        setLoaded(true);
      } else {
        setLoaded(false);
        setError((result.ok ? 'نتيجة خادم غير صالحة.' : result.error) ?? 'تعذّر تحميل إعداد الرقم التأسيسي.');
      }
    } catch {
      setLoaded(false);
      setError('تعذّر تحميل إعداد الرقم التأسيسي.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = useCallback(async (next: boolean) => {
    if (saving || loading || !loaded) return;
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const result = await adminFounderNumbersSetEnabled(next);
      if (result.ok && result.data) {
        setEnabled(result.data.enabled);
        setLastNumber(result.data.lastFounderNumber);
        setMessage(result.data.enabled ? 'تم تشغيل الرقم التأسيسي.' : 'تم إيقاف الرقم التأسيسي.');
      } else {
        setError((result.ok ? 'نتيجة خادم غير صالحة.' : result.error) ?? 'تعذّر تغيير إعداد الرقم التأسيسي.');
      }
    } catch {
      setError('تعذّر تغيير إعداد الرقم التأسيسي.');
    }
    setSaving(false);
  }, [saving, loading, loaded]);

  return (
    <div className="aani-console-section">
      {loading && !loaded ? <LoadingLine text="جارٍ تحميل الإعداد…" /> : null}
      {error ? (
        <Notice tone="strong">
          تعذّر تحميل حالة الرقم التأسيسي: {error}
          {' '}
          <button
            type="button"
            className="aani-console-button aani-console-button--ghost"
            onClick={() => void load()}
            disabled={loading}
          >
            إعادة المحاولة
          </button>
        </Notice>
      ) : null}
      {loaded ? (
        <>
          <div className="aani-console-card">
            <h3 className="aani-console-card__title">تفعيل منح الأرقام التأسيسية</h3>
            <div className="aani-console-inline" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span>تفعيل منح الأرقام التأسيسية</span>
              <Toggle
                checked={enabled}
                onChange={(next) => void toggle(next)}
                label="تفعيل منح الأرقام التأسيسية"
                disabled={loading || saving}
              />
            </div>
            {message ? <ResultLine>{message}</ResultLine> : null}
            <Notice>
              الحالة: {enabled ? 'مفعّل' : 'مطفأ'} — آخر رقم تم تخصيصه:{' '}
              {new Intl.NumberFormat('ar').format(lastNumber)} — العداد الحالي:{' '}
              {new Intl.NumberFormat('ar').format(lastNumber)}. إيقاف الميزة لا يصفر
              العداد ولا يغيّر الأرقام المخصصة، وتشغيلها يمنح الأرقام للحسابات الجديدة فقط.
            </Notice>
          </div>
        </>
      ) : null}
    </div>
  );
}
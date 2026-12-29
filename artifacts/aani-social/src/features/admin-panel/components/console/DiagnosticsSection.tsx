/**
 * القسم 8 — فحص النظام والإشعارات.
 *
 * أرقام حقيقية من الخادم فقط: اتصال قاعدة البيانات، الأجهزة النشطة، قائمة
 * إرسال الإشعارات (pending/processing/sent/failed)، آخر خطأ إرسال، آخر سجل
 * تدقيق، ووقت آخر فحص. لا نجاح افتراضي: الحالة تُقرأ من `aani_admin_system_health`
 * وحدها، ولا تُعرض مفاتيح Firebase أو أي سرّ. أداة الفحص التفصيلية القائمة تبقى
 * في مسارها `/admin/notification-diagnostics`.
 */

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AdminSystemHealth } from '../../console/types';
import { FINAL_DELETE_DISABLED_REASON, MESSAGE_REVIEW_DISABLED_REASON, formatAdminDate } from '../../console/format';
import { consoleSystemHealth } from '../../services/console';
import { adminFounderNumbersSetEnabled, adminFounderNumbersState } from '../../services/rpc';
import {
  ConsoleButton,
  EmptyState,
  LoadingLine,
  Notice,
  ResultLine,
  StatusPill,
  Toggle,
} from './ui';

const notAvailable = 'غير متاح';

function outboxSummary(outbox: AdminSystemHealth['outbox']): string {
  const pending = outbox.pending ?? 0;
  const processing = outbox.processing ?? 0;
  const sent = outbox.sent ?? 0;
  const failed = outbox.failed ?? 0;
  return `قيد الانتظار ${new Intl.NumberFormat('ar').format(pending)} — قيد المعالجة ${new Intl.NumberFormat('ar').format(processing)} — مُرسل ${new Intl.NumberFormat('ar').format(sent)} — فشل ${new Intl.NumberFormat('ar').format(failed)}`;
}

export default function DiagnosticsSection() {
  const [health, setHealth] = useState<AdminSystemHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);

  const [founderEnabled, setFounderEnabled] = useState(false);
  const [founderLastNumber, setFounderLastNumber] = useState(0);
  const [founderLoading, setFounderLoading] = useState(true);
  const [founderSaving, setFounderSaving] = useState(false);
  // الحالة المؤكدة من الخادم وحدها: قبل نجاح القراءة لا يُعرض المفتاح ولا يُغيّر،
  // لأن false الافتراضية ليست «مطفأ» حقيقياً بل قيمة غير معروفة.
  const [founderLoaded, setFounderLoaded] = useState(false);
  const [founderMessage, setFounderMessage] = useState<string | null>(null);
  const [founderError, setFounderError] = useState<string | null>(null);

  const loadFounder = useCallback(async () => {
    setFounderLoading(true);
    setFounderError(null);
    try {
      const result = await adminFounderNumbersState();
      if (result.ok && result.data) {
        setFounderEnabled(result.data.enabled);
        setFounderLastNumber(result.data.lastFounderNumber);
        setFounderLoaded(true);
      } else {
        setFounderLoaded(false);
        setFounderError((result.ok ? 'نتيجة خادم غير صالحة.' : result.error) ?? 'تعذّر تحميل إعداد الرقم التأسيسي.');
      }
    } catch {
      setFounderLoaded(false);
      setFounderError('تعذّر تحميل إعداد الرقم التأسيسي.');
    }
    setFounderLoading(false);
  }, []);

  useEffect(() => {
    void loadFounder();
  }, [loadFounder]);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await consoleSystemHealth();
    if (result.ok) {
      setHealth(result.data);
      setLastRunAt(new Date().toISOString());
    } else {
      setHealth(null);
      setError(result.error);
      setLastRunAt(new Date().toISOString());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  const failed = health?.outbox.failed ?? 0;
  const pending = health?.outbox.pending ?? 0;

  const toggleFounder = useCallback(async (next: boolean) => {
    if (founderSaving || founderLoading || !founderLoaded) return;
    setFounderSaving(true);
    setFounderMessage(null);
    setFounderError(null);
    try {
      const result = await adminFounderNumbersSetEnabled(next);
      if (result.ok && result.data) {
        setFounderEnabled(result.data.enabled);
        setFounderLastNumber(result.data.lastFounderNumber);
        setFounderMessage(result.data.enabled ? 'تم تشغيل الرقم التأسيسي.' : 'تم إيقاف الرقم التأسيسي.');
      } else {
        setFounderError((result.ok ? 'نتيجة خادم غير صالحة.' : result.error) ?? 'تعذّر تغيير إعداد الرقم التأسيسي.');
      }
    } catch {
      setFounderError('تعذّر تغيير إعداد الرقم التأسيسي.');
    }
    setFounderSaving(false);
  }, [founderSaving, founderLoading, founderLoaded]);

  return (
    <div className="aani-console-section">
      <div className="aani-console-pagination">
        <span className="aani-console-pagination__label">
          آخر فحص: {lastRunAt ? formatAdminDate(lastRunAt) : 'لم يُشغّل بعد'}
        </span>
        <ConsoleButton disabled={loading} onClick={() => void run()}>
          <RefreshCw size={14} aria-hidden="true" />
          {loading ? 'جارٍ الفحص…' : 'تشغيل فحص شامل'}
        </ConsoleButton>
      </div>

      {loading && !health ? <LoadingLine text="جارٍ قراءة حالة النظام من الخادم…" /> : null}
      {error ? <Notice tone="strong">رفض الخادم الفحص: {error}</Notice> : null}

      {health ? (
        <>
          <div className="aani-console-grid">
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">اتصال قاعدة البيانات</span>
              <span className="aani-console-stat__value">
                {health.database ? 'متصل' : notAvailable}
              </span>
            </div>
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">الأجهزة النشطة</span>
              <span className="aani-console-stat__value">
                {new Intl.NumberFormat('ar').format(health.devicesActive)}
              </span>
            </div>
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">جلسات إدارية في الدقيقة الأخيرة</span>
              <span className="aani-console-stat__value">
                {new Intl.NumberFormat('ar').format(health.actorsOnline)}
              </span>
            </div>
            <div className="aani-console-stat">
              <span className="aani-console-stat__label">قائمة إرسال الإشعارات</span>
              <span className="aani-console-stat__value">
                {new Intl.NumberFormat('ar').format(pending)}
              </span>
            </div>
          </div>

          <div className="aani-console-card">
            <h3 className="aani-console-card__title">حالة الإرسال</h3>
            <Notice>{outboxSummary(health.outbox)}</Notice>
            <Notice>
              خدمة الإرسال: {failed > 0 ? `${failed} إرسال فشل مسجّل` : 'لا فشل مسجّل'} — آخر خطأ:{' '}
              {health.lastOutboxError ?? 'لا خطأ مسجّل'}
            </Notice>
            <Notice>
              آخر سجل تدقيق: {health.lastAuditAt ? formatAdminDate(health.lastAuditAt) : 'لا سجل بعد'} —
              وقت الفحص من الخادم: {formatAdminDate(health.checkedAt)}
            </Notice>
          </div>

          <div className="aani-console-card">
            <h3 className="aani-console-card__title">الحالة المعلنة من الخادم</h3>
            <div className="aani-console-inline">
              <StatusPill>
                مراجعة الرسائل: {health.messageReviewEnabled ? 'مفعّلة' : 'معطّلة'}
              </StatusPill>
              <StatusPill>
                الحذف النهائي: {health.finalDeleteEnabled ? 'مفعّل' : 'معطّل'}
              </StatusPill>
              <StatusPill>
                التفويض: {health.delegationEnabled ? 'مفعّل' : 'معطّل'}
              </StatusPill>
            </div>
            <Notice>{MESSAGE_REVIEW_DISABLED_REASON}</Notice>
            <Notice>{FINAL_DELETE_DISABLED_REASON}</Notice>
          </div>

          <a href="/admin/notification-diagnostics" className="aani-console-button aani-console-button--ghost aani-console-button--block">
            فتح أداة فحص الإشعارات التفصيلية
          </a>

          <Notice>
            لا تُعرض هنا أي مفاتيح Firebase ولا أسرار الإرسال. نجاح الإدراج في قائمة الانتظار ليس نجاح
            إرسال: الحالة أعلاه من الجدول وحده.
          </Notice>
        </>
      ) : null}

      <div className="aani-console-card">
        <h3 className="aani-console-card__title">الرقم التأسيسي</h3>
        {founderLoading ? <LoadingLine text="جارٍ تحميل الإعداد…" /> : null}
        {founderError ? (
          <Notice tone="strong">
            تعذّر تحميل حالة الرقم التأسيسي: {founderError}
            {' '}
            <button
              type="button"
              className="aani-console-button aani-console-button--ghost"
              onClick={() => void loadFounder()}
              disabled={founderLoading}
            >
              إعادة المحاولة
            </button>
          </Notice>
        ) : null}
        {founderLoaded ? (
          <>
            <div className="aani-console-inline" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span>تفعيل منح أرقام تسلسلية للحسابات الجديدة</span>
              <Toggle
                checked={founderEnabled}
                onChange={(next) => void toggleFounder(next)}
                label="الرقم التأسيسي"
                disabled={founderLoading || founderSaving}
              />
            </div>
            {founderMessage ? <ResultLine>{founderMessage}</ResultLine> : null}
            <Notice>
              الحالة: {founderEnabled ? 'مفعّل' : 'مطفأ'} — آخر رقم مخصص:{' '}
              {new Intl.NumberFormat('ar').format(founderLastNumber)}. إيقاف الميزة لا يصفر
              العداد ولا يغيّر الأرقام المخصصة.
            </Notice>
          </>
        ) : null}
      </div>

      {!health && !loading && !error ? <EmptyState>لا نتائج فحص.</EmptyState> : null}

      {lastRunAt ? <ResultLine>وقت تشغيل الفحص في هذه الجلسة: {formatAdminDate(lastRunAt)}</ResultLine> : null}
    </div>
  );
}

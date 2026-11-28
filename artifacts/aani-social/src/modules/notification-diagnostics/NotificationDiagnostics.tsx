import { useCallback, useEffect, useMemo, useState } from 'react';

import { DIAGNOSTICS_ROUTE_PATH, STATUS_LABELS } from './diagnostics.config';
import { runNotificationDiagnostics, type RunMode } from './diagnostics.engine';
import {
  causeAreaLabel,
  causeConfidenceLabel,
  fixScopeLabel,
  formatDateTime,
  formatDuration,
  reportToText,
  stageLabel,
  statusLabel,
  verdictLabel,
} from './diagnostics.report';
import { clearHistory, readHistory, readSwEvents } from './diagnostics.storage';
import { safeErrorMessage } from './diagnostics.security';
import type { DiagnosticReport, HistoryEntry, StageResult } from './diagnostics.types';

/**
 * واجهة «فحص نظام الإشعارات» — عربية، متوافقة مع الهاتف، وتُظهر الحالات
 * الخمس بوضوح: ناجح، فاشل، تحذير، لم يُختبر، غير مدعوم (مع بانتظار الجهاز
 * وغير المؤكد).
 *
 * الأزرار لا تدّعي نتيجة: كل زر يشغّل فحصاً حقيقياً ويُظهر ما أُثبت فقط.
 */

const STATUS_COLORS: Record<string, { background: string; color: string }> = {
  SUCCESS: { background: 'rgba(34, 197, 94, 0.16)', color: '#4ade80' },
  FAILED: { background: 'rgba(239, 68, 68, 0.16)', color: '#f87171' },
  WARNING: { background: 'rgba(245, 158, 11, 0.18)', color: '#fbbf24' },
  NOT_TESTED: { background: 'rgba(148, 163, 184, 0.18)', color: '#cbd5e1' },
  UNSUPPORTED: { background: 'rgba(148, 163, 184, 0.18)', color: '#cbd5e1' },
  WAITING_FOR_DEVICE: { background: 'rgba(59, 130, 246, 0.18)', color: '#60a5fa' },
  UNCONFIRMED: { background: 'rgba(168, 85, 247, 0.18)', color: '#c084fc' },
};

const cardStyle = {
  border: '1px solid rgba(148, 163, 184, 0.28)',
  borderRadius: 14,
  padding: 14,
  marginBottom: 12,
  background: 'rgba(15, 23, 42, 0.55)',
} as const;

const buttonStyle = {
  padding: '10px 14px',
  borderRadius: 10,
  border: '1px solid rgba(148, 163, 184, 0.4)',
  background: 'rgba(30, 41, 59, 0.85)',
  color: '#e2e8f0',
  fontSize: 14,
  fontWeight: 600,
  cursor: 'pointer',
} as const;

function StatusPill({ status }: { status: string }) {
  const colors = STATUS_COLORS[status] ?? STATUS_COLORS.NOT_TESTED;
  return (
    <span
      style={{
        ...colors,
        borderRadius: 999,
        padding: '2px 10px',
        fontSize: 12,
        fontWeight: 700,
        whiteSpace: 'nowrap',
      }}
    >
      {statusLabel(status)}
    </span>
  );
}

function StageRow({ stage }: { stage: StageResult }) {
  return (
    <div style={{ borderTop: '1px solid rgba(148, 163, 184, 0.18)', padding: '8px 0' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{stageLabel(stage.id)}</span>
        <StatusPill status={stage.status} />
      </div>
      <div style={{ fontSize: 13, opacity: 0.85, marginTop: 4, lineHeight: 1.7 }}>{stage.detail}</div>
      {stage.evidence.length > 0 && (
        <ul style={{ margin: '6px 0 0', paddingInlineStart: 18, fontSize: 12, opacity: 0.75, lineHeight: 1.7 }}>
          {stage.evidence.map((item, index) => (
            <li key={`${stage.id}-${index}-${item.label}`}>{`${item.label}: ${item.value || '—'}`}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Props = { adminDetail?: string };

export default function NotificationDiagnostics({ adminDetail }: Props) {
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [running, setRunning] = useState<RunMode | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [clickEvidence, setClickEvidence] = useState('');

  useEffect(() => {
    setHistory(readHistory());
  }, []);

  // الضغط على إشعار اختباري يفتح هذه الصفحة مع ?diag= — دليل على الفتح.
  useEffect(() => {
    try {
      const diagnosticId = new URLSearchParams(window.location.search).get('diag');
      if (!diagnosticId) return;
      setClickEvidence(diagnosticId);
      void readSwEvents(diagnosticId).then(events => {
        const clicked = events.some(event => event.stage === 'notification_clicked');
        setClickEvidence(`${diagnosticId}${clicked ? ' — سُجّل الضغط' : ''}`);
      });
    } catch {
      /* لا شيء */
    }
  }, []);

  const run = useCallback(async (mode: RunMode) => {
    if (running) return;
    setRunning(mode);
    setError('');
    setCopied('');
    try {
      const next = await runNotificationDiagnostics({ mode });
      setReport(next);
      setHistory(readHistory());
    } catch (failure) {
      setError(safeErrorMessage(failure));
    } finally {
      setRunning(null);
    }
  }, [running]);

  const copyReport = useCallback(async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(reportToText(report));
      setCopied('نُسخ التقرير بلا أسرار.');
    } catch (failure) {
      setError(`تعذر النسخ: ${safeErrorMessage(failure)}`);
    }
  }, [report]);

  const localStages = useMemo(
    () => (report ? report.stages.filter(stage => !stage.id.includes('received') && !['event-created', 'outbox-task', 'outbox-stored', 'worker-claim', 'device-found', 'firebase-request', 'firebase-response', 'notification-shown', 'notification-clicked'].includes(stage.id)) : []),
    [report],
  );
  const journeyStages = useMemo(
    () => (report ? report.stages.filter(stage => !localStages.includes(stage)) : []),
    [report, localStages],
  );

  return (
    <div dir="rtl" style={{ padding: 16, maxWidth: 860, margin: '0 auto', lineHeight: 1.8 }}>
      <h1 style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>فحص نظام الإشعارات</h1>
      <p style={{ fontSize: 13, opacity: 0.75, marginTop: 0 }}>
        أداة تشخيص مستقلة: تقرأ وتقيس، ولا تغيّر أي إعداد إنتاجي ولا ترسل إشعارات من تلقاء نفسها.
      </p>
      {adminDetail && (
        <p style={{ fontSize: 12, opacity: 0.6, marginTop: 0 }}>الصلاحية: {adminDetail}</p>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0 16px' }}>
        <button type="button" style={buttonStyle} disabled={running !== null} onClick={() => void run('check')}>
          {running === 'check' ? 'جارٍ الفحص…' : 'بدء الفحص الشامل'}
        </button>
        <button type="button" style={buttonStyle} disabled={running !== null} onClick={() => void run('check')}>
          إعادة الفحص
        </button>
        <button type="button" style={buttonStyle} disabled={running !== null} onClick={() => void run('display-test')}>
          {running === 'display-test' ? 'جارٍ الاختبار…' : 'اختبار إشعار'}
        </button>
        <button type="button" style={buttonStyle} disabled={running !== null} onClick={() => void run('push-test')}>
          {running === 'push-test' ? 'جارٍ اختبار Push…' : 'اختبار Push والجهاز في الخلفية'}
        </button>
      </div>

      {error && (
        <div style={{ ...cardStyle, borderColor: 'rgba(239, 68, 68, 0.6)' }}>
          <div style={{ color: '#f87171', fontWeight: 700, fontSize: 14 }}>خطأ في الأداة</div>
          <div style={{ fontSize: 13 }}>{error}</div>
        </div>
      )}

      {clickEvidence && (
        <div style={cardStyle}>
          <div style={{ fontSize: 13 }}>دليل فتح الإشعار: {clickEvidence}</div>
        </div>
      )}

      {!report && !running && (
        <div style={cardStyle}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>لم يجرَ فحص بعد</div>
          <div style={{ fontSize: 13, opacity: 0.8 }}>
            ابدأ بالفحص الشامل. لن يُعلن أي نجاح بلا دليل، ولن يُدَّعى وصول Push أثناء إغلاق التطبيق
            بلا حدث يسجّله عامل الخدمة.
          </div>
        </div>
      )}

      {report && (
        <>
          <div style={cardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 16, fontWeight: 800 }}>النتيجة: {verdictLabel(report.verdict)}</div>
              <StatusPill status={report.verdict === 'PASS' ? 'SUCCESS' : report.verdict === 'FAIL' ? 'FAILED' : 'UNCONFIRMED'} />
            </div>
            <div style={{ fontSize: 12, opacity: 0.8, lineHeight: 1.9, marginTop: 6 }}>
              <div>الوقت: {formatDateTime(report.startedAt)} ← {formatDateTime(report.finishedAt)} ({formatDuration(report.durationMs)})</div>
              <div>الجهاز: {report.platform.os} · {report.platform.browser} {report.platform.browserVersion}</div>
              <div>وضع العرض: {report.platform.displayMode} · HTTPS: {report.platform.secureContext ? 'نعم' : 'لا'} · الإذن: {report.permission}</div>
              {report.diagnosticId && <div>معرّف الاختبار: {report.diagnosticId}</div>}
              {report.lastSuccess && <div>آخر مرحلة ناجحة: {stageLabel(report.lastSuccess)}</div>}
              {report.firstFailure && <div>أول مرحلة غير مكتملة: {stageLabel(report.firstFailure)}</div>}
              <div>الأسرار المحذوفة: {report.redactions} · التخزين: {report.storage === 'local' ? 'محلي' : 'غير محفوظ'}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" style={buttonStyle} onClick={() => void copyReport()}>نسخ التقرير</button>
              <button
                type="button"
                style={buttonStyle}
                onClick={() => {
                  clearHistory();
                  setHistory([]);
                }}
              >
                مسح السجل المحلي
              </button>
            </div>
            {copied && <div style={{ fontSize: 12, color: '#4ade80', marginTop: 6 }}>{copied}</div>}
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>الفحص المحلي</div>
            {localStages.map(stage => <StageRow key={stage.id} stage={stage} />)}
          </div>

          {(journeyStages.length > 0 || report.journey) && (
            <div style={cardStyle}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>رحلة الإشعار</div>
              {report.journey && (
                <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 6, lineHeight: 1.9 }}>
                  <div>الإرسال: {report.journey.send.detail}</div>
                  <div>الدليل المسجّل من الجهاز: {report.journey.events.length} حدثاً</div>
                  <div>الانتظار: {Math.round(report.journey.waitedMs / 1000)} ثانية</div>
                  {report.journey.displayTest.attempted && <div>اختبار العرض المحلي: {report.journey.displayTest.detail}</div>}
                </div>
              )}
              {journeyStages.map(stage => <StageRow key={stage.id} stage={stage} />)}
            </div>
          )}

          <div style={cardStyle}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>الأسباب والتوصيات</div>
            {report.causes.length === 0 && (
              <div style={{ fontSize: 13, opacity: 0.8 }}>لا سبب مثبت من الأدلة المتاحة.</div>
            )}
            {report.causes.map(cause => (
              <div key={cause.code} style={{ borderTop: '1px solid rgba(148, 163, 184, 0.18)', padding: '8px 0' }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{cause.title}</div>
                <div style={{ fontSize: 12, opacity: 0.75 }}>
                  {causeConfidenceLabel(cause.confidence)} · {causeAreaLabel(cause.area)} · {fixScopeLabel(cause.fixScope)}
                  {cause.stage ? ` · ${stageLabel(cause.stage)}` : ''}
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>{cause.detail}</div>
                {cause.evidence.length > 0 && (
                  <ul style={{ margin: '4px 0 0', paddingInlineStart: 18, fontSize: 12, opacity: 0.75 }}>
                    {cause.evidence.filter(Boolean).map((evidence, index) => (
                      <li key={`${cause.code}-${index}`}>{evidence}</li>
                    ))}
                  </ul>
                )}
                <div style={{ fontSize: 13, marginTop: 4, color: '#93c5fd' }}>الإصلاح: {cause.fix}</div>
                {cause.file && <div style={{ fontSize: 12, opacity: 0.65 }}>الملف: {cause.file}</div>}
              </div>
            ))}
            {report.recommendations.length > 0 && (
              <ul style={{ margin: '8px 0 0', paddingInlineStart: 18, fontSize: 13, lineHeight: 1.9 }}>
                {report.recommendations.map((recommendation, index) => (
                  <li key={`rec-${index}`}>{recommendation}</li>
                ))}
              </ul>
            )}
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>ملاحظات الحدود</div>
            <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 12, opacity: 0.8, lineHeight: 1.9 }}>
              {report.notes.map((note, index) => (
                <li key={`note-${index}`}>{note}</li>
              ))}
            </ul>
          </div>
        </>
      )}

      <div style={cardStyle}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>آخر عمليات الفحص</div>
        {history.length === 0 && <div style={{ fontSize: 13, opacity: 0.8 }}>لا سجل محلي بعد.</div>}
        {history.map(entry => (
          <div key={entry.id} style={{ borderTop: '1px solid rgba(148, 163, 184, 0.18)', padding: '6px 0', fontSize: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span>{formatDateTime(entry.startedAt)}</span>
              <StatusPill status={entry.verdict === 'PASS' ? 'SUCCESS' : entry.verdict === 'FAIL' ? 'FAILED' : 'UNCONFIRMED'} />
            </div>
            <div style={{ opacity: 0.75 }}>
              {formatDuration(entry.durationMs)}
              {entry.firstFailure ? ` · ${stageLabel(entry.firstFailure)}` : ''}
              {entry.causeCodes.length > 0 ? ` · ${entry.causeCodes.join(', ')}` : ''}
            </div>
          </div>
        ))}
      </div>

      <p style={{ fontSize: 11, opacity: 0.5 }}>
        المسار: {DIAGNOSTICS_ROUTE_PATH} · الحالات: {Object.values(STATUS_LABELS).join(' · ')}
      </p>
    </div>
  );
}

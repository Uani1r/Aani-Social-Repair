// واجهة تشخيص مؤقتة لفتح محادثة الرسائل (`/messages/:userId`).
// تُعرض فقط عند وجود معامل الرابط `?aaniDiagnostic` أو علامة `window.__aaniDiagnosticMode`.
// لا تُعرض للمستخدمين العاديين في الإنتاج. لا تُرسل أي شيء للخادم تلقائياً.
//
// يقرأ من `window.__messagesDiagnosticLog` (مصفوفة التشخيص المؤقتة في messagesDiagnostic.ts)
// التي لا تحتفظ بمحتوى رسائل ولا أسماء مستخدمين ولا معرفات حسابات ولا رموز مصادقة.
//
// يُعرض عبر createPortal فوق كل الطبقات، مثل GlobalErrorDiagnostics و MediaDiagnosticAlert.

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bug, Copy, RefreshCw, Trash2, X } from 'lucide-react';

import {
  clearDiagnosticLog,
  DiagnosticEntry,
  getDiagnosticLog,
  subscribeDiagnosticLog,
} from '@/lib/messagesDiagnostic';

const styles = {
  fab: {
    position: 'fixed' as const,
    bottom: 'calc(env(safe-area-inset-bottom) + 78px)',
    insetInlineStart: 10,
    zIndex: 2147483646,
    display: 'flex' as const,
    alignItems: 'center' as const,
    gap: 6,
    border: '1px solid rgba(255,255,255,0.22)',
    borderRadius: 999,
    padding: '7px 13px',
    background: 'rgba(0,0,0,0.65)',
    color: '#fff',
    fontSize: 12,
    fontWeight: 700,
    backdropFilter: 'blur(6px)',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  overlay: {
    position: 'fixed' as const,
    inset: 0,
    zIndex: 2147483647,
    background: 'rgba(0,0,0,0.55)',
    display: 'flex' as const,
    alignItems: 'flex-start' as const,
    justifyContent: 'center' as const,
    padding: 'max(12px, env(safe-area-inset-top)) 12px 12px 12px',
  },
  panel: {
    background: '#0c0c10',
    color: '#f5f5f5',
    border: '1px solid rgba(255,255,255,0.18)',
    borderRadius: 14,
    width: '100%',
    maxWidth: 600,
    maxHeight: '88vh',
    display: 'flex' as const,
    flexDirection: 'column' as const,
    padding: 14,
    boxShadow: '0 20px 48px rgba(0,0,0,0.6)',
    fontFamily: 'inherit',
  },
  headerRow: {
    display: 'flex' as const,
    alignItems: 'center' as const,
    justifyContent: 'space-between' as const,
    gap: 8,
    marginBottom: 10,
  },
  title: { fontWeight: 800, fontSize: 15 },
  meta: {
    background: '#000',
    borderRadius: 8,
    padding: '8px 10px',
    fontSize: 12,
    lineHeight: 1.6,
    direction: 'ltr' as const,
    textAlign: 'left' as const,
    wordBreak: 'break-all' as const,
  },
  list: {
    flex: 1,
    minHeight: 140,
    overflowY: 'auto' as const,
    display: 'flex' as const,
    flexDirection: 'column' as const,
    gap: 8,
    margin: '10px 0',
  },
  card: {
    background: '#16161c',
    border: '1px solid rgba(255,255,255,0.09)',
    borderRadius: 10,
    padding: '8px 10px',
    fontSize: 12,
    lineHeight: 1.6,
  },
  stageChip: {
    display: 'inline-block' as const,
    background: 'rgba(59,130,246,0.15)',
    color: '#60a5fa',
    borderRadius: 999,
    padding: '1px 8px',
    fontSize: 11,
    fontWeight: 700,
    direction: 'ltr' as const,
  },
  resultChip: {
    display: 'inline-block' as const,
    borderRadius: 999,
    padding: '1px 8px',
    fontSize: 11,
    fontWeight: 700,
    direction: 'ltr' as const,
  },
  errorChip: {
    background: 'rgba(244,63,94,0.15)',
    color: '#fb7185',
  },
  endChip: {
    background: 'rgba(34,197,94,0.15)',
    color: '#4ade80',
  },
  startChip: {
    background: 'rgba(234,179,8,0.15)',
    color: '#facc15',
  },
  metaRow: {
    display: 'flex' as const,
    gap: 8,
    fontSize: 11,
    color: '#9ca3af',
    direction: 'ltr' as const,
    marginTop: 4,
    flexWrap: 'wrap' as const,
  },
  raw: {
    background: '#000',
    borderRadius: 8,
    padding: 8,
    fontSize: 12,
    maxHeight: 150,
    overflowY: 'auto' as const,
    whiteSpace: 'pre-wrap' as const,
    wordBreak: 'break-word' as const,
    direction: 'ltr' as const,
    textAlign: 'left' as const,
    marginTop: 4,
  },
  buttonRow: {
    display: 'flex' as const,
    gap: 8,
    flexWrap: 'wrap' as const,
    marginTop: 8,
  },
  primaryButton: {
    flex: '1 1 170px',
    display: 'flex' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    border: 'none',
    borderRadius: 10,
    padding: '12px 14px',
    fontSize: 13,
    fontWeight: 800,
    background: '#2563eb',
    color: '#fff',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  copyButton: {
    flex: '1 1 200px',
    display: 'flex' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    border: 'none',
    borderRadius: 10,
    padding: '12px 14px',
    fontSize: 13,
    fontWeight: 800,
    background: '#22c55e',
    color: '#04140a',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  clearButton: {
    flex: '1 1 150px',
    display: 'flex' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 6,
    padding: '12px 14px',
    fontSize: 13,
    fontWeight: 800,
    background: 'transparent',
    color: '#f87171',
    borderRadius: 10,
    border: '1px solid rgba(248,113,113,0.4)',
    cursor: 'pointer',
    fontFamily: 'inherit',
  },
  closeButton: {
    border: '1px solid rgba(255,255,255,0.25)',
    borderRadius: 10,
    padding: '8px 10px',
    background: 'transparent',
    color: '#f5f5f5',
    cursor: 'pointer',
    display: 'flex' as const,
    alignItems: 'center' as const,
    fontFamily: 'inherit',
  },
  empty: { color: '#9ca3af', fontSize: 13, padding: '14px 2px' },
  hint: { color: '#9ca3af', fontSize: 12, marginTop: 8, direction: 'rtl' as const, textAlign: 'center' },
} as const;

function resultStyle(result: DiagnosticEntry['result']) {
  switch (result) {
    case 'error': return styles.errorChip;
    case 'end': return styles.endChip;
    case 'start': return styles.startChip;
  }
}

export interface MessagesDiagnosticUIProps {
  /** whether diagnostic mode is active (set by MessagesPage based on URL param or window flag) */
  diagnosticMode: boolean;
}

/** بناء تقرير تشخيصي مقروء من السجل (لا contenuto بيانات شخصية). */
function buildDiagnosticReport(entries: DiagnosticEntry[]): string {
  const lines: string[] = [];
  lines.push('تقرير تشخيص فتح محادثة الرسائل (مؤقت — لا يحتوي على بيانات شخصية)');
  lines.push(`تم الإنشاء: ${new Date().toISOString()}`);
  lines.push(`عدد المدخلات: ${entries.length}`);
  lines.push('');

  entries.forEach((entry, index) => {
    const resultLabel = {
      start: 'بدء',
      end: 'انتهاء',
      error: 'خطأ',
    }[entry.result];
    lines.push(`[${index + 1}] ${entry.stage} — ${resultLabel} — ${entry.ts}ms`);
    if (entry.error) lines.push(`    الخطأ: ${entry.error}`);
    if (entry.stack) lines.push(`    track: ${entry.stack}`);
    lines.push('');
  });

  return lines.join('\n');
}

// تُعرض فقط عند وجود معامل الرابط `?aaniDiagnostic` أو علامة `window.__aaniDiagnosticMode`،
// وتتحدث تلقائياً عند إضافة مدخل أو مسح السجل (اشتراك في messagesDiagnostic.ts)،
// وتُعرض عبر createPortal فوق كل الطبقات مثل GlobalErrorDiagnostics.

type CopyState = 'idle' | 'copied' | 'failed';

export default function MessagesDiagnosticUI({ diagnosticMode }: MessagesDiagnosticUIProps) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [copyState, setCopyState] = useState<CopyState>('idle');

  // اشتراك حي: تتحدث اللوحة عند إضافة مدخل أو مسح السجل، حتى وهي مفتوحة.
  useEffect(() => {
    if (!diagnosticMode) return;
    const sync = () => setEntries(getDiagnosticLog());
    sync();
    return subscribeDiagnosticLog(sync);
  }, [diagnosticMode]);

  const handleCopy = useCallback(() => {
    const report = buildDiagnosticReport(entries);
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard || typeof clipboard.writeText !== 'function') {
      setCopyState('failed');
      return;
    }
    try {
      void clipboard.writeText(report).then(
        () => setCopyState('copied'),
        () => setCopyState('failed'),
      );
    } catch {
      // رفض متزامن من الحافظة: لا يُدّعى نجاح.
      setCopyState('failed');
    }
  }, [entries]);

  const handleClear = useCallback(() => {
    clearDiagnosticLog();
    setEntries(getDiagnosticLog());
    setCopyState('idle');
  }, []);

  // إذا لم يكن وضع التشخيص مفعلاً، لا تُعرض أي شيء.
  if (!diagnosticMode) return null;

  if (!open) {
    return createPortal(
      <button
        type="button"
        style={styles.fab}
        onClick={() => { setOpen(true); setEntries(getDiagnosticLog()); }}
        aria-label="تشخيص فتح المحادثة"
      >
        <Bug size={14} />
        تشخيص الفتح
      </button>,
      document.body,
    );
  }

  return createPortal(
    <div style={styles.overlay}>
      <div style={styles.panel} dir="rtl">
        <div style={styles.headerRow}>
          <span style={styles.title}>تشخيص فتح المحادثة (مؤقت)</span>
          <button
            type="button"
            style={styles.closeButton}
            aria-label="إغلاق"
            onClick={() => setOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div style={styles.meta}>
          <div>المسار: /messages/:userId</div>
          <div>عدد المدخلات المسجلة: {entries.length}</div>
          <div style={{ color: '#9ca3af' }}>يتحدث تلقائياً عند إضافة مدخل أو مسح السجل</div>
        </div>

        <div style={styles.list}>
          {entries.length === 0 ? (
            <p style={styles.empty}>السجل التشخيصي فارغ بعد. افتح محادثة (`/messages/:userId`) لتسجيل مراحل الفتح.</p>
          ) : (
            entries.map((entry, index) => (
              <div key={index} style={styles.card}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 2 }}>
                  <span style={styles.stageChip}>{entry.stage}</span>
                  <span style={{ ...styles.resultChip, ...resultStyle(entry.result) }}>
                    {entry.result === 'start' ? 'بدء' : entry.result === 'end' ? 'انتهاء' : 'خطأ'}
                  </span>
                  <span style={{ color: '#9ca3af', fontSize: 11 }}>{entry.ts}ms</span>
                </div>
                {entry.error && (
                  <div style={styles.raw}>
                    الخطأ: {entry.error}
                    {entry.stack ? `\n\ntrack:\n${entry.stack}` : ''}
                  </div>
                )}
                <div style={styles.metaRow}>
                  <span>مدخل #{index + 1}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div style={styles.buttonRow}>
          <button type="button" style={styles.copyButton} onClick={handleCopy} disabled={entries.length === 0}>
            <Copy size={15} />
            {copyState === 'copied'
              ? 'تم النسخ ✓'
              : copyState === 'failed'
                ? 'تعذر النسخ'
                : 'نسخ تقرير التشخيص'}
          </button>
          <button type="button" style={styles.clearButton} onClick={handleClear} disabled={entries.length === 0}>
            <Trash2 size={15} />
            مسح السجل
          </button>
        </div>

        <p style={styles.hint}>
          هذا السجل مؤقت وآمن: لا يُسجل محتوى الرسائل ولا أسماء المستخدمين ولا معرفات الحسابات ولا رموز المصادقة.
          يُعرض فقط عند تفعيل معامل الرابط `?aaniDiagnostic` ولا يُرسل أي شيء للخادم.
        </p>
      </div>
    </div>,
    document.body,
  );
}

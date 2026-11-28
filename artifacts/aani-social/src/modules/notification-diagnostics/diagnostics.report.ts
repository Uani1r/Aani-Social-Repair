import {
  AREA_LABELS,
  CONFIDENCE_LABELS,
  FIX_SCOPE_LABELS,
  STAGE_LABELS,
  STATUS_LABELS,
  VERDICT_LABELS,
} from './diagnostics.config';
import { scrubSecrets } from './diagnostics.security';
import type { DiagnosticReport, HistoryEntry, StageResult } from './diagnostics.types';

/**
 * بناء نص التقرير ونسخته للقراءة. كل نص يمرّ على `scrubSecrets` قبل الخروج:
 * لا رمز FCM ولا مفتاح ولا JWT في الحافظة ولا في السجل.
 */

export function stageLabel(id: StageResult['id']): string {
  return STAGE_LABELS[id] ?? String(id);
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function verdictLabel(verdict: string): string {
  return VERDICT_LABELS[verdict] ?? verdict;
}

export function causeConfidenceLabel(confidence: string): string {
  return CONFIDENCE_LABELS[confidence] ?? confidence;
}

export function causeAreaLabel(area: string): string {
  return AREA_LABELS[area] ?? area;
}

export function fixScopeLabel(scope: string): string {
  return FIX_SCOPE_LABELS[scope] ?? scope;
}

export function formatDuration(durationMs: number): string {
  const total = Math.max(0, Math.round(durationMs));
  if (total < 1000) return `${total} مللي ثانية`;
  const seconds = Math.round(total / 100) / 10;
  return `${seconds} ثانية`;
}

/** وقت مقروء بلا اعتماد على إعدادات جهاز: ISO مقلوب إلى صيغة بسيطة. */
export function formatDateTime(iso: string): string {
  if (typeof iso !== 'string' || !iso) return '—';
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

/** ملخّص مضغوط لسجل الفحص — بلا أي بيانات جهاز أو رموز. */
export function toHistoryEntry(report: DiagnosticReport): HistoryEntry {
  return {
    id: report.id,
    startedAt: report.startedAt,
    verdict: report.verdict,
    durationMs: report.durationMs,
    diagnosticId: report.diagnosticId,
    firstFailure: report.firstFailure,
    causeCodes: report.causes.map(cause => cause.code).slice(0, 12),
  };
}

export function reportToJson(report: DiagnosticReport): string {
  try {
    return scrubSecrets(JSON.stringify(report, null, 2));
  } catch {
    return '';
  }
}

/** تقرير نصي عربي منسّق للنسخ واللصق في المحادثة أو التذكرة. */
export function reportToText(report: DiagnosticReport): string {
  const lines: string[] = [];
  lines.push('# Aani Notification Diagnostics — فحص نظام الإشعارات');
  lines.push('');
  lines.push(`- المعرّف: ${report.id}`);
  if (report.diagnosticId) lines.push(`- معرّف الاختبار: ${report.diagnosticId}`);
  lines.push(`- الوقت: ${formatDateTime(report.startedAt)} ← ${formatDateTime(report.finishedAt)}`);
  lines.push(`- المدة: ${formatDuration(report.durationMs)}`);
  lines.push(`- النتيجة: ${verdictLabel(report.verdict)}`);
  lines.push(`- الجهاز: ${report.platform.os} · ${report.platform.browser} ${report.platform.browserVersion}`.trim());
  lines.push(`- وضع العرض: ${report.platform.displayMode} · HTTPS: ${report.platform.secureContext ? 'نعم' : 'لا'}`);
  lines.push(`- الإذن: ${report.permission}`);
  lines.push('');
  lines.push('## المراحل');
  for (const stage of report.stages) {
    lines.push(`- [${statusLabel(stage.status)}] ${stageLabel(stage.id)} — ${stage.detail}`);
    for (const item of stage.evidence) {
      if (!item.value) continue;
      lines.push(`  - ${item.label}: ${item.value}`);
    }
  }
  lines.push('');
  lines.push('## الأسباب (بالدليل)');
  if (report.causes.length === 0) {
    lines.push('- لا سبب مسجّل من الأدلة المتاحة.');
  }
  for (const cause of report.causes) {
    lines.push(`- ${cause.title} [${causeConfidenceLabel(cause.confidence)} · ${causeAreaLabel(cause.area)}]`);
    lines.push(`  - ${cause.detail}`);
    for (const evidence of cause.evidence) {
      if (!evidence) continue;
      lines.push(`  - دليل: ${evidence}`);
    }
    lines.push(`  - الإصلاح (${fixScopeLabel(cause.fixScope)}): ${cause.fix}`);
    if (cause.file) lines.push(`  - الملف: ${cause.file}`);
  }
  lines.push('');
  if (report.lastSuccess) lines.push(`- آخر مرحلة ناجحة: ${stageLabel(report.lastSuccess)}`);
  if (report.firstFailure) lines.push(`- أول مرحلة غير مكتملة: ${stageLabel(report.firstFailure)}`);
  lines.push(`- الأسرار المحذوفة من التقرير: ${report.redactions}`);
  lines.push('');
  for (const note of report.notes) lines.push(`> ${note}`);
  return scrubSecrets(lines.join('\n'));
}

/** عرض عربي قصير للتوصيات (مكرّرة مرّة واحدة، بحد أقصى). */
export function recommendationsFrom(causes: Array<{ fix: string }>, limit = 6): string[] {
  const unique: string[] = [];
  for (const cause of causes) {
    const fix = cause.fix.trim();
    if (!fix || unique.includes(fix)) continue;
    unique.push(fix);
    if (unique.length >= limit) break;
  }
  return unique;
}

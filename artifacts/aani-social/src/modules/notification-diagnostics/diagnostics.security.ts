import type { DiagnosticReport, StageResult } from './diagnostics.types';

/**
 * تنقية الأسرار: لا يخرج رمز FCM ولا مفتاح ولا JWT ولا مفتاح خدمة في تقرير
 * ولا في نسخة الحافظة. الدوال هنا نقية وقابلة للاختبار وحدها.
 */

export const REDACTED = '[محذوف]';

const PRIVATE_KEY_PATTERN = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const GOOGLE_KEY_PATTERN = /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const SUPABASE_SECRET_PATTERN = /\bsb_secret_[A-Za-z0-9_-]{5,}\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._-]{20,}/gi;
/** رمز FCM: نص طويل بلا مسافات، ويحمل نقطتين أحياناً. */
const FCM_PATTERN = /\b[A-Za-z0-9_-]{20,}:[A-Za-z0-9_-]{20,}\b/g;
const LONG_TOKEN_PATTERN = /\b[A-Za-z0-9_-]{80,}\b/g;

/** يستبدل كل نمط سرّي معروف بعلامة موحّدة. */
export function scrubSecrets(value: string): string {
  if (typeof value !== 'string' || !value) return '';
  let text = value;
  text = text.replace(PRIVATE_KEY_PATTERN, REDACTED);
  text = text.replace(JWT_PATTERN, REDACTED);
  text = text.replace(GOOGLE_KEY_PATTERN, REDACTED);
  text = text.replace(SUPABASE_SECRET_PATTERN, REDACTED);
  text = text.replace(BEARER_PATTERN, `Bearer ${REDACTED}`);
  text = text.replace(FCM_PATTERN, REDACTED);
  text = text.replace(LONG_TOKEN_PATTERN, REDACTED);
  return text;
}

/** عدد المواضع التي حُذفت من نص — لعرضه في التقرير. */
export function countRedactions(original: string, scrubbed: string): number {
  if (typeof original !== 'string' || typeof scrubbed !== 'string') return 0;
  if (!original || original === scrubbed) return 0;
  const found = scrubbed.split(REDACTED).length - 1;
  return found > 0 ? found : 1;
}

/** رسالة خطأ آمنة: بلا stack وبلا أسرار وبحد أقصى 300 محرف. */
export function safeErrorMessage(error: unknown): string {
  let raw = '';
  if (error instanceof Error) raw = error.message || error.name || '';
  else if (typeof error === 'string') raw = error;
  else if (error && typeof error === 'object') {
    const candidate = error as { message?: unknown; code?: unknown; details?: unknown };
    const parts: string[] = [];
    if (typeof candidate.code === 'string' && candidate.code) parts.push(candidate.code);
    if (typeof candidate.message === 'string' && candidate.message) parts.push(candidate.message);
    else if (typeof candidate.details === 'string' && candidate.details) parts.push(candidate.details);
    raw = parts.join(' — ');
  }
  const cleaned = scrubSecrets(raw).replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 300) : 'خطأ بلا رسالة.';
}

/** يخفي معظم معرّف ويُبقي آخر أربعة محارف للتمييز البصري. */
export function maskIdentifier(value: unknown, keep = 4): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return '';
  if (text.length <= keep) return '••••';
  return `••••${text.slice(-keep)}`;
}

export function truncateText(value: unknown, max = 240): string {
  const text = typeof value === 'string' ? value : '';
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…`;
}

/** ينقّي مرحلة واحدة قبل عرضها أو نسخها. */
export function redactStage(stage: StageResult): StageResult {
  return {
    ...stage,
    detail: scrubSecrets(stage.detail),
    evidence: stage.evidence.map(item => ({
      label: scrubSecrets(item.label),
      value: scrubSecrets(item.value),
    })),
  };
}

/** عدد الأسرار المحذوفة من تقرير كامل (بمقارنة نسخة منقّاة). */
export function countReportRedactions(report: DiagnosticReport): number {
  let json = '';
  try {
    json = JSON.stringify(report);
  } catch {
    return 0;
  }
  return countRedactions(json, scrubSecrets(json));
}

/**
 * ترتيب مسؤولية التقارير: يُسمح بالقراءة المركزية للمسؤول المعتمد فقط.
 * هذه دالة نقية للتعبير عن القاعدة؛ التحقق الفعلي في الخادم (RLS + RPC).
 */
export function canReadCentralReports(input: {
  signedIn: boolean;
  adminVerified: boolean;
}): boolean {
  return input.signedIn === true && input.adminVerified === true;
}

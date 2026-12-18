/**
 * تشخيص مؤقت لأخطاء Google AdMob — نسخة Debug وحدها.
 *
 * - يُفعَّل بعلامة بناء صريحة (`__AD_FAILURE_DIAGNOSTICS__`) تُحشى من
 *   `VITE_AD_FAILURE_DIAGNOSTICS === 'true'` في `vite.config.ts`، لا من
 *   شرط DEV: فبناء Debug الذي لا يضبط العلامة لا يعرض تشخيصاً.
 * - في Release يُستبدل هذا الملف كله (`vite.config.ts` alias) ببديل بلا نصوص
 *   تشخيص ولا تسجيل تفاصيل، فلا تبقى واجهة ولا نصوص في الحزمة النهائية.
 * - كل تفاصيل الخطأ تُنقّى قبل العرض أو التسجيل: لا رموز Bearer ولا JWT ولا
 *   بريد ولا معرّفات جلسة/حجز ولا قيم طويلة. ولا يُخترع رمز خطأ إن لم يصل.
 */

import type { AdPlacement } from './types';
import { sanitizeAdDiagnosticText } from './adDiagnosticSanitize';

export { sanitizeAdDiagnosticText };

declare const __AD_FAILURE_DIAGNOSTICS__: boolean | undefined;

/** هل علامة بناء التشخيص مفعّلة؟ (العلامة وحدها، لا شرط DEV) */
function readDiagnosticsFlag(): boolean {
  return typeof __AD_FAILURE_DIAGNOSTICS__ !== 'undefined'
    && __AD_FAILURE_DIAGNOSTICS__ === true;
}

/** قيمة العلامة عند تحميل الوحدة (للمكوّنات). */
export const AD_FAILURE_DIAGNOSTICS_ENABLED: boolean = readDiagnosticsFlag();

/** مواضع التشخيص: المواضع الأصلية الثلاثة + بانر نافذة وسم الشعبية. */
export type AdDiagnosticPlacement = AdPlacement | 'popularity_sheet';

/** مرحلة الفشل: من الموافقة حتى العرض. */
export type AdFailureStage = 'consent' | 'prepare' | 'attach' | 'load' | 'show';

/**
 * مرحلة UMP الفعلية التي توقف عندها مسار الموافقة/التهيئة.
 * (تطابق `AdConsentStage` في `adRewardRules` بلا استيراد وقت تشغيل.)
 */
export type AdFailureConsentStage =
  | 'bridge'
  | 'request_info'
  | 'form'
  | 'read_after_form'
  | 'initialize'
  | 'decision'
  | 'granted';

/** تصنيف الفشل للتشخيص: يفرّق المهلة وفشل SDK والتحميل بلا ظهور والرفض. */
export type AdFailureReason =
  | 'consent_denied'
  | 'consent_failed'
  | 'sdk_timeout'
  | 'sdk_error'
  | 'loaded_but_not_rendered'
  | 'no_inventory'
  | 'no_provider'
  | 'cancelled'
  | 'error';

export interface AdFailureDiagnostic {
  placement: AdDiagnosticPlacement;
  stage: AdFailureStage;
  /** السبب المصنَّف: مهلة/فشل SDK/تحميل بلا ظهور/رفض موافقة... إن وُجد. */
  reason?: AdFailureReason;
  /** مرحلة UMP الفعلية عند فشل الموافقة أو `AdMob.initialize()` إن وُجدت. */
  consentStage?: AdFailureConsentStage;
  /** قيمة `canRequestAds` الحقيقية من UMP وقت الفشل ('true'/'false'/'missing'). */
  canRequestAds?: string;
  /** معرف محاولة محلي غير شخصي (للارتباط داخل التشخيص فقط). */
  attemptId?: string;
  /** العملية الحقيقية التي انتهت أو انتهت مهلتها. */
  operation?: string;
  /** وقت بدء العملية (ميلي ثانية) ومدتها المنقضية. */
  startedAt?: number;
  elapsedMs?: number;
  /** نتيجة العملية: resolved أو rejected أو timeout. */
  result?: string;
  /** هل العملية الأصلية ما زالت معلّقة بعد انتهاء المهلة؟ */
  nativePending?: boolean;
  /** هل وصل حدث التحميل (nativeAdLoaded/nativeAdFailedToLoad)؟ */
  loadEventReceived?: boolean;
  /** رمز خطأ SDK الأصلي إن وصل؛ لا يُخترع أبداً. */
  code?: string;
  domain?: string;
  message?: string;
  /** الخطأ الخام بعد تنقيته. */
  raw?: string;
  at: number;
}

export interface AdFailureDetails {
  consentStage?: AdFailureConsentStage;
  canRequestAds?: string;
  attemptId?: string;
  operation?: string;
  startedAt?: number;
  elapsedMs?: number;
  result?: string;
  nativePending?: boolean;
  loadEventReceived?: boolean;
  code?: string;
  domain?: string;
  message?: string;
  raw?: string;
}

const CONSENT_STAGES: ReadonlySet<string> = new Set<string>([
  'bridge',
  'request_info',
  'form',
  'read_after_form',
  'initialize',
  'decision',
  'granted',
]);

function readConsentStage(value: unknown): AdFailureConsentStage | undefined {
  return typeof value === 'string' && CONSENT_STAGES.has(value)
    ? value as AdFailureConsentStage
    : undefined;
}

function readField(record: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function collectDetails(
  value: unknown,
  depth: number,
  out: AdFailureDetails,
  seen: Set<object>,
): void {
  if (value === undefined || value === null || depth > 4) return;
  if (typeof value === 'string') {
    if (!out.raw) out.raw = sanitizeAdDiagnosticText(value);
    if (!out.message) out.message = sanitizeAdDiagnosticText(value);
    return;
  }
  if (typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  const record = value as Record<string, unknown>;

  if (!out.code) {
    const code = readField(record, 'code') ?? readField(record, 'errorCode');
    if (typeof code === 'string' || typeof code === 'number') {
      out.code = sanitizeAdDiagnosticText(String(code), 40);
    }
  }
  if (!out.domain) {
    const domain = readField(record, 'domain');
    if (typeof domain === 'string') out.domain = sanitizeAdDiagnosticText(domain, 120);
  }
  if (!out.consentStage) {
    const consentStage = readConsentStage(readField(record, 'consentStage'));
    if (consentStage) out.consentStage = consentStage;
  }
  if (!out.canRequestAds) {
    const canRequestAds = readField(record, 'canRequestAds');
    if (typeof canRequestAds === 'boolean') {
      out.canRequestAds = canRequestAds ? 'true' : 'false';
    } else if (typeof canRequestAds === 'string') {
      const text = sanitizeAdDiagnosticText(canRequestAds, 20);
      if (text) out.canRequestAds = text;
    }
  }
  if (!out.message) {
    const message = readField(record, 'message') ?? readField(record, 'errorMessage');
    if (typeof message === 'string') out.message = sanitizeAdDiagnosticText(message);
    else if (message instanceof Error) out.message = sanitizeAdDiagnosticText(message.message);
  }
  if (!out.operation) {
    const operation = readField(record, 'operation');
    if (typeof operation === 'string') out.operation = sanitizeAdDiagnosticText(operation, 40);
  }
  if (!out.attemptId) {
    const attemptId = readField(record, 'attemptId');
    if (typeof attemptId === 'string') out.attemptId = sanitizeAdDiagnosticText(attemptId, 40);
  }
  if (!out.result) {
    const result = readField(record, 'result');
    if (typeof result === 'string') out.result = sanitizeAdDiagnosticText(result, 20);
  }
  if (out.startedAt === undefined) {
    const startedAt = readField(record, 'startedAt');
    if (typeof startedAt === 'number' && Number.isFinite(startedAt)) out.startedAt = startedAt;
  }
  if (out.elapsedMs === undefined) {
    const elapsedMs = readField(record, 'elapsedMs');
    if (typeof elapsedMs === 'number' && Number.isFinite(elapsedMs)) {
      out.elapsedMs = Math.max(0, Math.trunc(elapsedMs));
    }
  }
  if (out.nativePending === undefined) {
    const nativePending = readField(record, 'nativePending');
    if (typeof nativePending === 'boolean') out.nativePending = nativePending;
  }
  if (out.loadEventReceived === undefined) {
    const loadEventReceived = readField(record, 'loadEventReceived');
    if (typeof loadEventReceived === 'boolean') out.loadEventReceived = loadEventReceived;
  }
  if (!out.raw) {
    if (value instanceof Error) {
      out.raw = sanitizeAdDiagnosticText(`${value.name}: ${value.message}`);
    } else if (
      readField(record, 'error') === undefined
      && readField(record, 'cause') === undefined
      && readField(record, 'nativeError') === undefined
    ) {
      try {
        out.raw = sanitizeAdDiagnosticText(JSON.stringify(value));
      } catch {
        // قيمة غير قابلة للتحويل: لا خطأ خام مخترع.
      }
    }
  }
  for (const key of ['error', 'errorCode', 'nativeError', 'adError', 'cause']) {
    const nested = readField(record, key);
    if (nested !== undefined && nested !== value) {
      collectDetails(nested, depth + 1, out, seen);
    }
  }
}

/** يقرأ code/domain/message الأصليين من خطأ أو حدث SDK (دون اختراع رمز). */
export function readAdFailureDetails(error: unknown): AdFailureDetails {
  const out: AdFailureDetails = {};
  collectDetails(error, 0, out, new Set<object>());
  return out;
}

export function createAdFailureDiagnostic(input: {
  placement: AdDiagnosticPlacement;
  stage: AdFailureStage;
  reason?: AdFailureReason;
  error?: unknown;
  now?: () => number;
}): AdFailureDiagnostic | undefined {
  if (!readDiagnosticsFlag()) return undefined;
  const details = input.error === undefined ? {} : readAdFailureDetails(input.error);
  const clock = input.now ?? Date.now;
  return {
    placement: input.placement,
    stage: input.stage,
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
    ...details,
    at: clock(),
  };
}

const FAILURE_REASON_LABELS: Record<AdFailureReason, string> = {
  consent_denied: 'رفض الموافقة (قرار صريح)',
  consent_failed: 'فشل قراءة الموافقة/التهيئة (فشل مؤقت)',
  sdk_timeout: 'مهلة انتظار SDK',
  sdk_error: 'فشل SDK الأصلي',
  loaded_but_not_rendered: 'نجاح التحميل دون ظهور فعلي',
  no_inventory: 'لا مخزون',
  no_provider: 'لا مزوّد/وحدة',
  cancelled: 'أُلغي الطلب',
  error: 'خطأ',
};

/**
 * تصنيف سبب الفشل من سبب دورة الطلب ومرحلتها.
 *
 * - `deadline` → مهلة SDK (لا تُصنَّف فشل SDK أصلي ولا no_inventory).
 * - `consent` → رفض الموافقة الصريح، و`error` في مرحلة consent → فشل الموافقة/التهيئة.
 * - `error` في attach/load → فشل SDK الأصلي، و`no_inventory`/`no_provider` كما هما.
 * - `loaded_but_not_rendered` يُمرَّر صراحةً من مؤقّت الرسم فلا يُخلط بالمهلة.
 */
export function adFailureReasonFor(input: {
  reason: string;
  stage: AdFailureStage;
}): AdFailureReason {
  if (input.reason === 'deadline') return 'sdk_timeout';
  if (input.reason === 'consent') return 'consent_denied';
  if (input.reason === 'cancelled') return 'cancelled';
  if (input.reason === 'no_inventory') return 'no_inventory';
  if (input.reason === 'no_provider') return 'no_provider';
  if (input.stage === 'consent') return 'consent_failed';
  if (input.reason === 'error') return 'sdk_error';
  return 'error';
}

/** نص عربي قصير للتشخيص: الموضع والمرحلة والسبب والرمز (أو «غير متوفر» بلا اختراع). */
export function formatAdFailureDiagnostic(diagnostic: AdFailureDiagnostic): string {
  const safe = (value: string | undefined, maxLength = 400): string | undefined => (
    value === undefined ? undefined : sanitizeAdDiagnosticText(value, maxLength)
  );
  const lines = [
    `الموضع: ${diagnostic.placement}`,
    `المرحلة: ${diagnostic.stage}`,
  ];
  if (diagnostic.reason) {
    lines.push(`السبب: ${FAILURE_REASON_LABELS[diagnostic.reason]}`);
  }
  if (diagnostic.consentStage) {
    lines.push(`مرحلة الموافقة: ${diagnostic.consentStage}`);
  }
  const canRequestAds = safe(diagnostic.canRequestAds, 40);
  if (diagnostic.canRequestAds) {
    lines.push(`canRequestAds: ${canRequestAds}`);
  }
  if (diagnostic.attemptId) lines.push(`المحاولة: ${safe(diagnostic.attemptId, 40)}`);
  if (diagnostic.operation) lines.push(`العملية: ${safe(diagnostic.operation, 40)}`);
  if (diagnostic.startedAt !== undefined) lines.push(`بدأت: ${diagnostic.startedAt}`);
  if (diagnostic.elapsedMs !== undefined) lines.push(`المدة: ${diagnostic.elapsedMs}ms`);
  if (diagnostic.result) lines.push(`النتيجة: ${safe(diagnostic.result, 20)}`);
  if (diagnostic.nativePending !== undefined) {
    lines.push(`العملية الأصلية معلّقة: ${diagnostic.nativePending ? 'نعم' : 'لا'}`);
  }
  if (diagnostic.loadEventReceived !== undefined) {
    lines.push(`حدث التحميل وصل: ${diagnostic.loadEventReceived ? 'نعم' : 'لا'}`);
  }
  const code = safe(diagnostic.code, 40) ?? 'غير متوفر';
  const domain = safe(diagnostic.domain, 120) ?? 'غير متوفر';
  const message = safe(diagnostic.message) ?? 'غير متوفرة';
  lines.push(
    `الرمز: ${code}`,
    `النطاق: ${domain}`,
    `الرسالة: ${message}`,
  );
  const raw = safe(diagnostic.raw);
  if (raw) lines.push(`الخطأ الخام: ${raw}`);
  return lines.join('\n');
}

/** تسجيل تشخيصي في Debug وحده؛ لا تسجيل معرّفات أو بيانات حجز أو أسرار. */
export function logAdFailureDiagnostic(diagnostic: AdFailureDiagnostic): void {
  if (!readDiagnosticsFlag()) return;
  try {
    console.warn('[ads][ad-failure]', formatAdFailureDiagnostic(diagnostic));
  } catch {
    // تعذّر التسجيل لا يُغيّر سلوك الإعلان.
  }
}

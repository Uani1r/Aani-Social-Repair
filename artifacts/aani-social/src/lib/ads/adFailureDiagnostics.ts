/**
 * تشخيص مؤقت لأخطاء Google AdMob — نسخة Debug وحدها.
 *
 * - يُفعَّل بعلامة بناء صريحة (`__AD_FAILURE_DIAGNOSTICS__`) تُحشى من
 *   `VITE_AD_FAILURE_DIAGNOSTICS === 'true'` في `vite.config.ts`، لا من
 *   `import.meta.env.DEV`: فبناء Debug الذي لا يضبط العلامة لا يعرض تشخيصاً.
 * - في Release يُستبدل هذا الملف كله (`vite.config.ts` alias) ببديل بلا نصوص
 *   تشخيص ولا تسجيل تفاصيل، فلا تبقى واجهة ولا نصوص في الحزمة النهائية.
 * - كل تفاصيل الخطأ تُنقّى قبل العرض أو التسجيل: لا رموز Bearer ولا JWT ولا
 *   بريد ولا معرّفات جلسة/حجز ولا قيم طويلة. ولا يُخترع رمز خطأ إن لم يصل.
 */

import type { AdPlacement } from './types';

declare const __AD_FAILURE_DIAGNOSTICS__: boolean | undefined;

/** هل علامة بناء التشخيص مفعّلة؟ (العلامة وحدها، لا `import.meta.env.DEV`) */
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

export interface AdFailureDiagnostic {
  placement: AdDiagnosticPlacement;
  stage: AdFailureStage;
  /** رمز خطأ SDK الأصلي إن وصل؛ لا يُخترع أبداً. */
  code?: string;
  domain?: string;
  message?: string;
  /** الخطأ الخام بعد تنقيته. */
  raw?: string;
  at: number;
}

export interface AdFailureDetails {
  code?: string;
  domain?: string;
  message?: string;
  raw?: string;
}

const REDACTED = '[محجوب]';

/** حجب الأسرار والمعرّفات من نص التشخيص (لا يُسجَّل ما يُعرّف مستخدماً أو حجزاً). */
export function sanitizeAdDiagnosticText(value: unknown, maxLength = 400): string | undefined {
  if (typeof value !== 'string') return undefined;
  let text = value.trim();
  if (!text) return undefined;
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, REDACTED)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, REDACTED)
    .replace(/\bimp-[A-Za-z0-9_-]+/gi, `imp-${REDACTED}`)
    .replace(/[A-Za-z0-9._~+/=-]{40,}/g, REDACTED);
  const limit = Number.isFinite(maxLength) ? Math.max(1, Math.trunc(maxLength)) : 400;
  if (text.length > limit) text = `${text.slice(0, limit)}…`;
  return text;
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
  if (!out.message) {
    const message = readField(record, 'message') ?? readField(record, 'errorMessage');
    if (typeof message === 'string') out.message = sanitizeAdDiagnosticText(message);
    else if (message instanceof Error) out.message = sanitizeAdDiagnosticText(message.message);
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
  error?: unknown;
  now?: () => number;
}): AdFailureDiagnostic | undefined {
  if (!readDiagnosticsFlag()) return undefined;
  const details = input.error === undefined ? {} : readAdFailureDetails(input.error);
  const clock = input.now ?? Date.now;
  return {
    placement: input.placement,
    stage: input.stage,
    ...details,
    at: clock(),
  };
}

/** نص عربي قصير للتشخيص: الموضع والمرحلة والرمز (أو «غير متوفر» بلا اختراع). */
export function formatAdFailureDiagnostic(diagnostic: AdFailureDiagnostic): string {
  const lines = [
    `الموضع: ${diagnostic.placement}`,
    `المرحلة: ${diagnostic.stage}`,
    `الرمز: ${diagnostic.code ?? 'غير متوفر'}`,
    `النطاق: ${diagnostic.domain ?? 'غير متوفر'}`,
    `الرسالة: ${diagnostic.message ?? 'غير متوفرة'}`,
  ];
  if (diagnostic.raw) lines.push(`الخطأ الخام: ${diagnostic.raw}`);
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

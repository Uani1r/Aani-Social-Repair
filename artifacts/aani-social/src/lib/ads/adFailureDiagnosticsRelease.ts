/**
 * بديل تشخيص أخطاء AdMob في Release: نفسه الواجهة بلا أي نصوص تشخيص ولا
 * تسجيل تفاصيل. يُختار في `vite.config.ts` (alias) عند غياب علامة البناء
 * الصريحة `VITE_AD_FAILURE_DIAGNOSTICS === 'true'`، فلا يبقى التشخيص في
 * حزمة Release ولا في بناء Debug لم يضبط العلامة.
 */

import type { AdPlacement } from './types';

export type AdDiagnosticPlacement = AdPlacement | 'popularity_sheet';

export type AdFailureStage = 'consent' | 'prepare' | 'attach' | 'load' | 'show';

export interface AdFailureDiagnostic {
  placement: AdDiagnosticPlacement;
  stage: AdFailureStage;
  code?: string;
  domain?: string;
  message?: string;
  raw?: string;
  at: number;
}

export const AD_FAILURE_DIAGNOSTICS_ENABLED = false;

export function createAdFailureDiagnostic(_input: {
  placement: AdDiagnosticPlacement;
  stage: AdFailureStage;
  error?: unknown;
  now?: () => number;
}): AdFailureDiagnostic | undefined {
  return undefined;
}

export function formatAdFailureDiagnostic(_diagnostic: AdFailureDiagnostic): string {
  return '';
}

export function logAdFailureDiagnostic(_diagnostic: AdFailureDiagnostic): void {
  // لا تسجيل في Release.
}

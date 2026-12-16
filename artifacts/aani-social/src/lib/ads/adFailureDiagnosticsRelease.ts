/**
 * Release stubs for the debug ads diagnostics module: same exported API,
 * with no display strings and no logging. Selected by `vite.config.ts` unless
 * the explicit build flag enables the real module.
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

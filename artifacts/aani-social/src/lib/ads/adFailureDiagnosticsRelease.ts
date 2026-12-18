/**
 * Release stubs for the debug ads diagnostics module: same exported API,
 * with no display strings and no logging. Selected by `vite.config.ts` unless
 * the explicit build flag enables the real module.
 */

import type { AdPlacement } from './types';

export { sanitizeAdDiagnosticText } from './adDiagnosticSanitize';

export type AdDiagnosticPlacement = AdPlacement | 'popularity_sheet';

export type AdFailureStage = 'consent' | 'prepare' | 'attach' | 'load' | 'show';

export type AdFailureConsentStage =
  | 'bridge'
  | 'request_info'
  | 'form'
  | 'read_after_form'
  | 'initialize'
  | 'decision'
  | 'granted';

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
  reason?: AdFailureReason;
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
  at: number;
}

export const AD_FAILURE_DIAGNOSTICS_ENABLED = false;

export function createAdFailureDiagnostic(_input: {
  placement: AdDiagnosticPlacement;
  stage: AdFailureStage;
  reason?: AdFailureReason;
  error?: unknown;
  now?: () => number;
}): AdFailureDiagnostic | undefined {
  return undefined;
}

export function adFailureReasonFor(_input: {
  reason: string;
  stage: AdFailureStage;
}): AdFailureReason {
  return 'error';
}

export function formatAdFailureDiagnostic(_diagnostic: AdFailureDiagnostic): string {
  return '';
}

export function logAdFailureDiagnostic(_diagnostic: AdFailureDiagnostic): void {
  // No logging in Release.
}

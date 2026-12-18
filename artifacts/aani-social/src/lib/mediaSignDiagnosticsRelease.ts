/**
 * Release stubs for the debug ImageKit signing diagnostics module: same exported
 * API, with no display strings and no logging. Selected by `vite.config.ts` unless
 * the explicit build flag enables the real module.
 */

export type MediaSignStage = 'config' | 'session' | 'api_base' | 'signer' | 'image';

export type MediaSignLinkState = 'video' | 'missing' | 'expired' | 'valid' | null;

export type MediaSignTransport = 'timeout' | 'network' | null;

export type MediaSignOutcome =
  | 'signed'
  | 'no_session'
  | 'api_base_invalid'
  | 'unauthorized'
  | 'forbidden'
  | 'missing_rpc'
  | 'signer_route_not_found'
  | 'imagekit_not_configured'
  | 'supabase_not_configured'
  | 'service_unavailable'
  | 'signer_invalid_response'
  | 'signer_error'
  | 'timeout_or_network'
  | 'image_load_failed';

export interface MediaSignFacts {
  sessionPresent: boolean | null;
  accessTokenPresent: boolean | null;
  apiHost: string;
  signerStatus: number | null;
  serverErrorCode: string | null;
  linkState: MediaSignLinkState;
  fallbackReturned: boolean;
  signerSucceeded: boolean | null;
}

export interface MediaSignDiagnostic extends MediaSignFacts {
  stage: MediaSignStage;
  outcome: MediaSignOutcome;
  transport: MediaSignTransport;
  imageLoadFailed: boolean;
  at: number;
}

export interface MediaSignDiagnosticInput extends MediaSignFacts {
  stage: MediaSignStage;
  outcome: MediaSignOutcome;
  transport?: MediaSignTransport;
  imageLoadFailed?: boolean;
  now?: () => number;
}

export const MEDIA_SIGN_DIAGNOSTICS_ENABLED = false;

export function readMediaSignDiagnosticsFlag(): boolean {
  return false;
}

export function apiHostForDiagnostic(_url: string | null | undefined): string {
  return '';
}

// الوظائف التشغيلية مشتركة مع Debug: لا تُستبدل ولا تعيد null في Release.
export {
  isStableMediaSignFailure,
  normalizeMediaSignServerCode,
  readSafeServerErrorCode,
} from './mediaSignOperational';

export function classifyMediaSignerOutcome(_input: {
  status: number | null;
  serverErrorCode?: string | null;
  transport?: MediaSignTransport;
}): MediaSignOutcome {
  return 'signer_error';
}

export function createMediaSignDiagnostic(
  _input: MediaSignDiagnosticInput,
): MediaSignDiagnostic | undefined {
  return undefined;
}

export function formatMediaSignDiagnostic(_diagnostic: MediaSignDiagnostic): string {
  return '';
}

export function logMediaSignDiagnostic(
  _diagnostic: MediaSignDiagnostic | undefined,
): void {
  // No logging in Release.
}

export type MediaSignLogDetailKey = 'status' | 'serverErrorCode' | 'transport' | 'problem';

export type MediaSignLogDetail = string | number | boolean | null | undefined;

export function logMediaSignWarning(
  _message: string,
  _details?: Partial<Record<MediaSignLogDetailKey, MediaSignLogDetail>>,
): void {
  // No logging in Release.
}

export function mediaSignFactsKey(_raw: string | null | undefined): string {
  return '';
}

export function rememberMediaSignFacts(
  _raw: string | null | undefined,
  _facts: MediaSignFacts,
): void {
  // No state in Release.
}

export function lastMediaSignFacts(_raw: string | null | undefined): MediaSignFacts | null {
  return null;
}

export function reportSignedImageLoadError(
  _raw: string | null | undefined,
  _linkState: MediaSignLinkState = null,
): MediaSignDiagnostic | undefined {
  return undefined;
}

export function clearMediaSignFacts(): void {
  // No state in Release.
}

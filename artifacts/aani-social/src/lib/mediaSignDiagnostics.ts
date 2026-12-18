/**
 * تشخيص آمن لتوقيع روابط ImageKit — نسخة Debug وحدها.
 *
 * - يُفعَّل بعلامة بناء صريحة (`__MEDIA_SIGN_DIAGNOSTICS__`) تُحشى من
 *   `VITE_MEDIA_SIGN_DIAGNOSTICS === 'true'` في `vite.config.ts`، لا من شرط DEV.
 * - في Release يُستبدل هذا الملف كله (`vite.config.ts` alias) ببديل بلا نصوص
 *   تشخيص ولا تسجيل، فلا تبقى حقائق ولا سجلات في الحزمة النهائية.
 * - لا يُسجَّل رمز جلسة ولا مفتاح ولا رابط كامل موقّع ولا query params ولا مسار
 *   ملف/مستخدم ولا رسالة خادم خام: الحقائق الآمنة وحدها (حضور الجلسة والرمز
 *   بلا قيمتهما، مضيف خدمة الـAPI وحده، المرحلة، حالة HTTP، كود خطأ خادمي
 *   معروف، حالة الرابط المخزَّن، وهل فشل تحميل عنصر `<img>` فعلاً).
 * - `mediaProbe` ليس دليلاً على تحميل الصورة: الفشل هنا يُبلَّغ من `onError`
 *   الفعلي لعنصر `<img>` في `SignedMedia`/`Avatar`، مع بقاء الفحص المستقل.
 */

export type MediaSignStage = 'session' | 'api_base' | 'signer' | 'image';

export type MediaSignLinkState = 'video' | 'missing' | 'expired' | 'valid' | null;

export type MediaSignTransport = 'timeout' | 'network' | null;

/**
 * تصنيف الفشل للتشخيص: يفرّق بلا جلسة، 401، 403، 404/PGRST202 (دالة ناقصة)،
 * 503 (إعداد ImageKit ناقص)، مهلة/شبكة، وفشل تحميل الصورة بعد نجاح التوقيع.
 */
export type MediaSignOutcome =
  | 'signed'
  | 'no_session'
  | 'api_base_invalid'
  | 'unauthorized'
  | 'forbidden'
  | 'missing_rpc'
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
  /** مضيف خدمة الـAPI وحده (بلا مخطط/مسار/استعلام). */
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

declare const __MEDIA_SIGN_DIAGNOSTICS__: boolean | undefined;

/** هل علامة بناء التشخيص مفعّلة؟ (العلامة وحدها، لا شرط DEV) */
export function readMediaSignDiagnosticsFlag(): boolean {
  return typeof __MEDIA_SIGN_DIAGNOSTICS__ !== 'undefined'
    && __MEDIA_SIGN_DIAGNOSTICS__ === true;
}

/** قيمة العلامة عند تحميل الوحدة (للواجهة والاختبار). */
export const MEDIA_SIGN_DIAGNOSTICS_ENABLED: boolean = readMediaSignDiagnosticsFlag();

/** مضيف الرابط وحده (بلا مخطط ولا مسار ولا استعلام ولا بيانات اعتماد). */
export function apiHostForDiagnostic(url: string | null | undefined): string {
  if (typeof url !== 'string') return '';
  const value = url.trim();
  if (!value) return '';
  // الرابط النسبي على الويب: لا مضيف يُدَّعى.
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return '';
  try {
    const parsed = new URL(value);
    return parsed.hostname || '';
  } catch {
    return '';
  }
}

/** رسائل مسار التوقيع المعروفة فقط: تُترجم إلى كود آمن بلا رابط أو مسار. */
const SAFE_SERVER_CODES: Record<string, string> = {
  'Authentication service is not configured.': 'supabase_not_configured',
  'Authentication is required.': 'auth_required',
  'ImageKit is not configured. Set IMAGEKIT_URL_ENDPOINT and IMAGEKIT_PRIVATE_KEY.': 'imagekit_not_configured',
  'A single absolute ImageKit path is required.': 'invalid_path',
  'The session is invalid or expired.': 'invalid_session',
  'This media is not accessible.': 'media_not_accessible',
  'Could not sign this media URL.': 'sign_failed',
};

/**
 * كود خطأ خادمي آمن من جسم الرد: `code` من PostgREST (مثل `PGRST202`) أو رسالة
 * مسار التوقيع المعروفة فقط. لا نص خام ولا مسار ملفات يُسجَّل.
 */
export function readSafeServerErrorCode(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  if (typeof record.code === 'string') {
    const code = record.code.trim();
    if (/^[A-Za-z0-9_]{1,40}$/.test(code)) return code.toUpperCase();
  }
  if (typeof record.error === 'string') {
    return SAFE_SERVER_CODES[record.error.trim()] ?? null;
  }
  return null;
}

/** تصنيف نتيجة التوقيع من حالة HTTP والكود الآمن وسبب الفشل (بلا نص خام). */
export function classifyMediaSignerOutcome(input: {
  status: number | null;
  serverErrorCode?: string | null;
  transport?: MediaSignTransport;
}): MediaSignOutcome {
  if (input.transport === 'timeout' || input.transport === 'network') {
    return 'timeout_or_network';
  }
  if (input.serverErrorCode === 'PGRST202') return 'missing_rpc';
  if (input.serverErrorCode === 'imagekit_not_configured') return 'imagekit_not_configured';
  if (input.serverErrorCode === 'supabase_not_configured') return 'supabase_not_configured';
  if (input.status === 401) return 'unauthorized';
  if (input.status === 403) return 'forbidden';
  if (input.status === 404) return 'missing_rpc';
  if (input.status === 503) return 'service_unavailable';
  if (input.status !== null && input.status >= 200 && input.status < 300) {
    return 'signer_invalid_response';
  }
  return 'signer_error';
}

/** يصنع تشخيصاً آمناً في Debug وحده؛ بلا علامة البناء يعيد undefined. */
export function createMediaSignDiagnostic(
  input: MediaSignDiagnosticInput,
): MediaSignDiagnostic | undefined {
  if (!readMediaSignDiagnosticsFlag()) return undefined;
  const now = input.now ?? Date.now;
  return {
    stage: input.stage,
    outcome: input.outcome,
    sessionPresent: input.sessionPresent,
    accessTokenPresent: input.accessTokenPresent,
    apiHost: input.apiHost,
    signerStatus: input.signerStatus,
    serverErrorCode: input.serverErrorCode,
    linkState: input.linkState,
    fallbackReturned: input.fallbackReturned,
    signerSucceeded: input.signerSucceeded,
    transport: input.transport ?? null,
    imageLoadFailed: Boolean(input.imageLoadFailed),
    at: now(),
  };
}

function presence(value: boolean | null): string {
  return value === null ? 'unknown' : value ? 'yes' : 'no';
}

/** سطر تشخيصي آمن: حقائق مفصولة، بلا أي رابط أو استعلام أو رمز. */
export function formatMediaSignDiagnostic(diagnostic: MediaSignDiagnostic): string {
  return [
    `stage=${diagnostic.stage}`,
    `outcome=${diagnostic.outcome}`,
    `session=${presence(diagnostic.sessionPresent)}`,
    `accessToken=${presence(diagnostic.accessTokenPresent)}`,
    `apiHost=${diagnostic.apiHost || 'unknown'}`,
    `signerStatus=${diagnostic.signerStatus ?? 'none'}`,
    `serverCode=${diagnostic.serverErrorCode ?? 'none'}`,
    `link=${diagnostic.linkState ?? 'none'}`,
    `fallback=${diagnostic.fallbackReturned ? 'returned' : 'none'}`,
    `signerOk=${presence(diagnostic.signerSucceeded)}`,
    `transport=${diagnostic.transport ?? 'none'}`,
    `imageLoadFailed=${diagnostic.imageLoadFailed ? 'yes' : 'no'}`,
  ].join(' ');
}

/** تسجيل تشخيصي في Debug وحده؛ لا يرمي ولا يمسّ دورة التوقيع. */
export function logMediaSignDiagnostic(
  diagnostic: MediaSignDiagnostic | undefined,
): void {
  if (!readMediaSignDiagnosticsFlag() || !diagnostic) return;
  try {
    console.warn('[media][imagekit-sign]', formatMediaSignDiagnostic(diagnostic));
  } catch {
    // تعذّر التسجيل لا يغيّر نتيجة التوقيع.
  }
}

/** حقائق آخر توقيع لكل قيمة مخزَّنة، فيصل منها سبب فشل عنصر `<img>` — بلا تسجيل. */
const signFacts = new Map<string, MediaSignFacts>();
const SIGN_FACTS_LIMIT = 40;

/** يحفظ حقائق التوقيع الآمنة للذاكرة في Debug وحده (بلا قيمة رمز أو رابط). */
export function rememberMediaSignFacts(
  raw: string | null | undefined,
  facts: MediaSignFacts,
): void {
  if (!readMediaSignDiagnosticsFlag()) return;
  if (typeof raw !== 'string') return;
  const key = raw.trim();
  if (!key) return;
  if (signFacts.has(key)) signFacts.delete(key);
  signFacts.set(key, { ...facts });
  while (signFacts.size > SIGN_FACTS_LIMIT) {
    const oldest = signFacts.keys().next().value;
    if (oldest === undefined) break;
    signFacts.delete(oldest);
  }
}

/** حقائق آخر توقيع لهذه القيمة إن وُجدت (Debug وحده). */
export function lastMediaSignFacts(raw: string | null | undefined): MediaSignFacts | null {
  if (!readMediaSignDiagnosticsFlag()) return null;
  if (typeof raw !== 'string') return null;
  const facts = signFacts.get(raw.trim());
  return facts ? { ...facts } : null;
}

/**
 * فشل تحميل عنصر `<img>` فعلاً (من `onError` في `SignedMedia`/`Avatar`، لا من
 * `mediaProbe`): يُبلَّغ بحقائق آخر توقيع إن وُجدت، فيُفرَّق «الموقّع ردّ 200 ثم فشل
 * تحميل الصورة» عن «التوقيع نفسه فشل».
 */
export function reportSignedImageLoadError(
  raw: string | null | undefined,
  linkState: MediaSignLinkState = null,
): MediaSignDiagnostic | undefined {
  const key = typeof raw === 'string' ? raw.trim() : '';
  const facts = key ? signFacts.get(key) ?? null : null;
  const diagnostic = createMediaSignDiagnostic({
    stage: 'image',
    outcome: 'image_load_failed',
    sessionPresent: facts ? facts.sessionPresent : null,
    accessTokenPresent: facts ? facts.accessTokenPresent : null,
    apiHost: facts ? facts.apiHost : '',
    signerStatus: facts ? facts.signerStatus : null,
    serverErrorCode: facts ? facts.serverErrorCode : null,
    linkState: facts && facts.linkState !== null ? facts.linkState : linkState,
    fallbackReturned: facts ? facts.fallbackReturned : false,
    signerSucceeded: facts ? facts.signerSucceeded : null,
    imageLoadFailed: true,
  });
  logMediaSignDiagnostic(diagnostic);
  return diagnostic;
}

/** يمحو الحقائق المحفوظة (اختبار وحده؛ لا يمسّ الذاكرة أو التهدئة). */
export function clearMediaSignFacts(): void {
  signFacts.clear();
}

/**
 * تنقية موحّدة لنصوص تشخيصات الإعلانات قبل عرضها أو تسجيلها.
 *
 * - تحجب قيم المفاتيح الحساسة فقط، وتبقي اسم المفتاح نفسه ظاهراً.
 * - تغطي camelCase وsnake_case وkebab-case، وAuthorization وCookie وBearer،
 *   والقيم بين علامات اقتباس أو دونها.
 * - تحجب أيضاً JWT والبريد الإلكتروني وUUID والرموز الطويلة.
 */

export const AD_DIAGNOSTIC_REDACTED = '[محجوب]';

const REDACTED = AD_DIAGNOSTIC_REDACTED;

const SENSITIVE_KEY = [
  '(?:x[-_]?)?api[-_]?key',
  'access[-_]?token',
  'refresh[-_]?token',
  'id[-_]?token',
  'auth[-_]?token',
  'bearer[-_]?token',
  'session(?:[-_]?id)?',
  'set[-_]?cookie',
  'cookie',
  'authorization',
  'bearer',
  'jwt',
  'sid',
  'token',
  'client[-_]?secret',
  'secret',
  'password',
  'passwd',
  'pwd',
  'credential(?:s)?',
].join('|');

const SENSITIVE_KEY_GROUP = `(?:${SENSITIVE_KEY})`;

const QUOTED_SRC = [
  '"(?:[^"\\\\]|\\\\.)*"',
  "'(?:[^'\\\\]|\\\\.)*'",
  '`[^`]*`',
].join('|');

const BRACKETED_SRC = `\\[[^\\]]*\\]`;
const TOKEN_SRC = `(?:${BRACKETED_SRC}|[^\\s,;)\\]}]+)`;
const VALUE_SRC = `(?:${QUOTED_SRC}|(?:Bearer|Basic)\\s+${TOKEN_SRC}|${TOKEN_SRC})`;

const KEY_VALUE_RE = new RegExp(
  `(^|[^A-Za-z0-9])(${SENSITIVE_KEY_GROUP})("?)(\\s*[:=]\\s*)(${VALUE_SRC})`,
  'gi',
);

const COOKIE_VALUE_RE = new RegExp(
  `(^|[^A-Za-z0-9])((?:set[-_]?)?cookie)("?)(\\s*[:=]\\s*)`
  + `(${QUOTED_SRC}|(?:(?!\\s+${SENSITIVE_KEY_GROUP}\\s*[:=])[\\s\\S])+?)`
  + `(?=\\s+${SENSITIVE_KEY_GROUP}\\s*[:=]|[,)\\]}\\r\\n]|$)`,
  'gi',
);

const BEARER_RE = new RegExp(`\\bBearer\\s+${TOKEN_SRC}`, 'gi');

function preserveQuotes(value: string): string {
  if (value.length === 0) return REDACTED;
  const quote = value[0];
  if (quote === '"' || quote === "'" || quote === '`') {
    return `${quote}${REDACTED}${quote}`;
  }
  return REDACTED;
}

function redactMatchedValue(
  _match: string,
  prefix: string,
  key: string,
  keyQuote: string,
  separator: string,
  value: string,
): string {
  return `${prefix}${key}${keyQuote}${separator}${preserveQuotes(value)}`;
}

export function sanitizeAdDiagnosticText(
  value: unknown,
  maxLength = 400,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  let text = value.trim();
  if (!text) return undefined;
  text = text
    .replace(COOKIE_VALUE_RE, redactMatchedValue)
    .replace(KEY_VALUE_RE, redactMatchedValue)
    .replace(BEARER_RE, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, REDACTED)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, REDACTED)
    .replace(/\b(?:imp|sess)[-_][A-Za-z0-9._~+/=-]+/gi, REDACTED)
    .replace(/[A-Za-z0-9._~+/=-]{40,}/g, REDACTED);
  const limit = Number.isFinite(maxLength) ? Math.max(1, Math.trunc(maxLength)) : 400;
  if (text.length > limit) {
    text = limit > 1 ? `${text.slice(0, limit - 1)}…` : text.slice(0, limit);
  }
  return text;
}

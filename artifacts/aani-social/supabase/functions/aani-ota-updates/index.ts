// خادم تحديثات OTA مستضاف ذاتياً (Supabase Edge Function + Storage) لتطبيق آني.
//
// - POST فقط لفحص التحديثات ببروتوكول Capgo الرسمي (نفس حقول طلب الإضافة).
// - يقرأ بيانات الإصدار المنشور من الحاوية المستقلة `aani-ota` (ملف latest.json).
// - يقبل app_id المطابق حصراً لـ`com.aani.social`.
// - لا عمليات رفع من هنا: الرفع بسكربت النشر بمفتاح الخدمة، والدالة للقراءة فقط.
// - لا يسجّل device_id ولا أي بيانات شخصية.
// - إن لا يوجد إصدار أحدث: 200 بالجسم الذي تتوقعه الإضافة بالضبط.
// - التحقق من JWT معطّل لهذه الدالة وحدها في supabase/config.toml.

export const AANI_OTA_APP_ID = "com.aani.social";
export const AANI_OTA_BUCKET = "aani-ota";
export const AANI_OTA_LATEST_OBJECT = "latest.json";

const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const CORS_ALLOWED_HEADERS = [
  "content-type",
  "apikey",
  "authorization",
  "x-client-info",
].join(", ");

export type AaniOtaDeps = {
  fetchImpl: typeof fetch;
  env: (name: string) => string | undefined;
};

type PublishedRelease = {
  version: string;
  url: string;
  checksum: string;
  createdAt: string;
  appId: string;
};

class InvalidReleaseError extends Error {}

class UpstreamError extends Error {}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function corsPreflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS,
      "Access-Control-Max-Age": "600",
    },
  });
}

function noNewVersionResponse(): Response {
  return jsonResponse(
    { error: "no_new_version_available", message: "No new version available" },
    200,
  );
}

type Semver = { core: [number, number, number]; prerelease: string | null };

export function parseSemver(value: unknown): Semver | null {
  if (typeof value !== "string" || !SEMVER_RE.test(value)) return null;
  const [withoutBuild] = value.split("+");
  const dash = withoutBuild.indexOf("-");
  const corePart = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  const prerelease = dash === -1 ? null : withoutBuild.slice(dash + 1);
  const [major, minor, patch] = corePart.split(".").map(Number);
  return { core: [major, minor, patch], prerelease };
}

function comparePrerelease(leftPrerelease: string, rightPrerelease: string): number {
  const left = leftPrerelease.split(".");
  const right = rightPrerelease.split(".");
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const leftPart = left[i];
    const rightPart = right[i];
    if (leftPart === undefined) return -1;
    if (rightPart === undefined) return 1;
    if (leftPart === rightPart) continue;
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      const leftNumber = BigInt(leftPart);
      const rightNumber = BigInt(rightPart);
      if (leftNumber !== rightNumber) return leftNumber < rightNumber ? -1 : 1;
      continue;
    }
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}

export function compareSemver(a: Semver, b: Semver): number {
  for (let i = 0; i < 3; i += 1) {
    if (a.core[i] !== b.core[i]) return a.core[i] < b.core[i] ? -1 : 1;
  }
  if (a.prerelease === b.prerelease) return 0;
  if (a.prerelease === null) return 1;
  if (b.prerelease === null) return -1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

function requireSupabaseUrl(deps: AaniOtaDeps): string {
  const raw = deps.env("SUPABASE_URL")?.trim();
  if (!raw) return "";
  const base = trimTrailingSlashes(raw);
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== "https:" || parsed.hostname.length === 0) return "";
    return base;
  } catch {
    return "";
  }
}

function validatePublishedRelease(
  raw: unknown,
  supabaseUrl: string,
): PublishedRelease {
  if (!raw || typeof raw !== "object") {
    throw new InvalidReleaseError("release metadata is not an object");
  }
  const data = raw as Record<string, unknown>;
  if (data.appId !== AANI_OTA_APP_ID) {
    throw new InvalidReleaseError("release appId mismatch");
  }
  if (!parseSemver(data.version)) {
    throw new InvalidReleaseError("release version is invalid");
  }
  if (typeof data.url !== "string") {
    throw new InvalidReleaseError("release url is missing");
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(data.url);
  } catch {
    throw new InvalidReleaseError("release url is malformed");
  }
  if (parsedUrl.protocol !== "https:" || parsedUrl.hostname.length === 0) {
    throw new InvalidReleaseError("release url must be https");
  }
  const expectedPrefix =
    `${supabaseUrl}/storage/v1/object/public/${AANI_OTA_BUCKET}/`;
  if (!data.url.startsWith(expectedPrefix)) {
    throw new InvalidReleaseError("release url is outside the OTA bucket");
  }
  if (
    typeof data.checksum !== "string" ||
    !/^[0-9a-f]{64}$/i.test(data.checksum)
  ) {
    throw new InvalidReleaseError("release checksum is invalid");
  }
  if (
    typeof data.createdAt !== "string" ||
    Number.isNaN(Date.parse(data.createdAt))
  ) {
    throw new InvalidReleaseError("release createdAt is invalid");
  }
  return {
    version: data.version as string,
    url: data.url,
    checksum: data.checksum,
    createdAt: data.createdAt,
    appId: data.appId,
  };
}

async function readPublishedRelease(
  deps: AaniOtaDeps,
  supabaseUrl: string,
): Promise<PublishedRelease | null> {
  const latestUrl =
    `${supabaseUrl}/storage/v1/object/public/${AANI_OTA_BUCKET}/${AANI_OTA_LATEST_OBJECT}`;
  let response: Response;
  try {
    response = await deps.fetchImpl(latestUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "Cache-Control": "no-cache",
      },
    });
  } catch {
    throw new UpstreamError("failed to read latest release");
  }

  if (response.status === 404) return null;
  if (!response.ok) {
    if (response.status === 400) {
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      const error = (body as Record<string, unknown> | null)?.error;
      if (error === "not_found" || error === "NotFound") return null;
    }
    throw new UpstreamError("storage returned an error");
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new InvalidReleaseError("latest.json is not valid JSON");
  }
  return validatePublishedRelease(parsed, supabaseUrl);
}

export function createAaniOtaUpdatesHandler(
  deps: AaniOtaDeps,
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return corsPreflightResponse();
    if (request.method !== "POST") {
      return jsonResponse(
        { error: "method_not_allowed", message: "Method not allowed" },
        405,
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        { error: "invalid_request", message: "Request body must be JSON" },
        400,
      );
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse(
        { error: "invalid_request", message: "Request body must be a JSON object" },
        400,
      );
    }
    const payload = body as Record<string, unknown>;

    if (payload.app_id !== AANI_OTA_APP_ID) {
      return jsonResponse(
        { error: "invalid_app_id", message: "Unsupported app_id" },
        400,
      );
    }

    const supabaseUrl = requireSupabaseUrl(deps);
    if (!supabaseUrl) {
      return jsonResponse(
        { error: "ota_not_configured", message: "OTA server is not configured" },
        503,
      );
    }

    let release: PublishedRelease | null;
    try {
      release = await readPublishedRelease(deps, supabaseUrl);
    } catch (error) {
      if (error instanceof InvalidReleaseError) {
        return jsonResponse(
          { error: "invalid_release_data", message: "Published release metadata is invalid" },
          502,
        );
      }
      return jsonResponse(
        { error: "update_check_failed", message: "Unable to read published release" },
        502,
      );
    }

    if (!release) return noNewVersionResponse();

    const clientVersion = parseSemver(payload.version_name);
    if (clientVersion && compareSemver(parseSemver(release.version)!, clientVersion) <= 0) {
      return noNewVersionResponse();
    }

    return jsonResponse(
      { version: release.version, url: release.url, checksum: release.checksum },
      200,
    );
  };
}

if (import.meta.main) {
  Deno.serve(
    createAaniOtaUpdatesHandler({
      fetchImpl: fetch,
      env: (name: string) => Deno.env.get(name),
    }),
  );
}

// اختبارات Deno لدالة OTA المستضافة ذاتياً (بلا شبكة ولا أسرار):
//   * إصدار أحدث ⇒ 200 يحمل version وurl وchecksum فقط.
//   * لا إصدار أحدث ⇒ 200 بالجسم الذي تتوقعه الإضافة بالضبط.
//   * app_id غير مطابق ⇒ 400 قبل أي قراءة.
//   * رابط غير HTTPS ⇒ رفض بيانات الإصدار (502) ولا يُرسل للتطبيق.
//   * checksum غير صالح ⇒ رفض بيانات الإصدار (502).
//   * preflight وطريقة غير POST.
//
// يُشغَّل بـ: deno test --allow-read tests/aani-ota-updates.test.ts

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  AANI_OTA_APP_ID,
  compareSemver,
  createAaniOtaUpdatesHandler,
  parseSemver,
} from "../aani-ota-updates/index.ts";

const SUPABASE_URL = "https://test.supabase.local";
const VALID_CHECKSUM =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function release(overrides: Record<string, unknown> = {}) {
  return {
    version: "1.0.2",
    url: `${SUPABASE_URL}/storage/v1/object/public/aani-ota/bundles/1.0.2-1.zip`,
    checksum: VALID_CHECKSUM,
    createdAt: "2027-01-02T00:00:00.000Z",
    appId: AANI_OTA_APP_ID,
    ...overrides,
  };
}

function deps(
  latest: Record<string, unknown> | null | Error,
  calls: string[] = [],
) {
  const env: Record<string, string> = { SUPABASE_URL };
  const fetchImpl = ((input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (latest instanceof Error) return Promise.reject(latest);
    if (latest === null) {
      return Promise.resolve(
        new Response(JSON.stringify({ error: "not_found" }), { status: 404 }),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify(latest), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  }) as unknown as typeof fetch;
  return {
    fetchImpl,
    env: (name: string) => env[name],
    calls,
  };
}

function request(
  body: unknown,
  options: { method?: string; headers?: Record<string, string> } = {},
): Request {
  const method = options.method ?? "POST";
  const hasBody = method !== "OPTIONS" && method !== "GET" && method !== "HEAD";
  return new Request(`${SUPABASE_URL}/functions/v1/aani-ota-updates`, {
    method,
    headers: {
      "content-type": "application/json",
      origin: "https://aani-social.test",
      ...(options.headers ?? {}),
    },
    body: hasBody ? JSON.stringify(body) : undefined,
  });
}

Deno.test("OTA: مقارنة SemVer 2.0.0 للـprerelease مطابقة لسكربت النشر", async () => {
  const compare = (a: string, b: string) =>
    compareSemver(parseSemver(a)!, parseSemver(b)!);
  assert(compare("1.0.0-beta.10", "1.0.0-beta.2") === 1);
  assert(compare("1.0.0-beta.2", "1.0.0-beta.10") === -1);
  assert(compare("1.0.0-alpha", "1.0.0-beta") === -1);
  assert(compare("1.0.0", "1.0.0-beta.10") === 1);
  assert(compare("1.0.0+git.1", "1.0.0+git.2") === 0);

  const fixtureUrl = new URL(
    "../../../scripts/tests/semver-cases.json",
    import.meta.url,
  );
  const cases = JSON.parse(await Deno.readTextFile(fixtureUrl)) as Array<{
    a: string;
    b: string;
    expected: number;
  }>;
  assert(cases.length > 0);
  for (const { a, b, expected } of cases) {
    assertEquals(compare(a, b), expected, `${a} vs ${b}`);
    assertEquals(compare(b, a), expected === 0 ? 0 : -expected, `${b} vs ${a}`);
  }
});

Deno.test("OTA: إصدار أحدث يعيد version وurl وchecksum", async () => {
  const d = deps(release());
  const handler = createAaniOtaUpdatesHandler(d);
  const response = await handler(
    request({
      app_id: AANI_OTA_APP_ID,
      version_name: "1.0.1",
      device_id: "device-123",
      platform: "android",
    }),
  );

  assertEquals(response.status, 200);
  assertEquals(response.headers.get("access-control-allow-origin"), "*");
  const json = await response.json();
  assertEquals(json, {
    version: "1.0.2",
    url: release().url,
    checksum: VALID_CHECKSUM,
  });
  assertEquals(d.calls.length, 1);
  assert(d.calls[0].endsWith("/storage/v1/object/public/aani-ota/latest.json"));
});

Deno.test("OTA: لا تحديث يعيد 200 بالجسم المتوقع بالضبط", async () => {
  const handler = createAaniOtaUpdatesHandler(deps(release()));
  const same = await handler(
    request({ app_id: AANI_OTA_APP_ID, version_name: "1.0.2" }),
  );
  assertEquals(same.status, 200);
  assertEquals(await same.json(), {
    error: "no_new_version_available",
    message: "No new version available",
  });

  const newerClient = await handler(
    request({ app_id: AANI_OTA_APP_ID, version_name: "1.0.3" }),
  );
  assertEquals(newerClient.status, 200);
  assertEquals(await newerClient.json(), {
    error: "no_new_version_available",
    message: "No new version available",
  });
});

Deno.test("OTA: لا إصدار منشور يعيد لا تحديث متاح", async () => {
  const handler = createAaniOtaUpdatesHandler(deps(null));
  const response = await handler(
    request({ app_id: AANI_OTA_APP_ID, version_name: "1.0.0" }),
  );
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    error: "no_new_version_available",
    message: "No new version available",
  });
});

Deno.test("OTA: app_id غير مطابق يُرفض قبل قراءة التخزين", async () => {
  const d = deps(release());
  const handler = createAaniOtaUpdatesHandler(d);
  const response = await handler(
    request({ app_id: "com.other.app", version_name: "1.0.0" }),
  );
  assertEquals(response.status, 400);
  assertEquals(await response.json(), {
    error: "invalid_app_id",
    message: "Unsupported app_id",
  });
  assertEquals(d.calls.length, 0);

  const missing = await handler(request({ version_name: "1.0.0" }));
  assertEquals(missing.status, 400);
  assertEquals(d.calls.length, 0);
});

Deno.test("OTA: رابط تنزيل غير HTTPS يُرفض", async () => {
  const handler = createAaniOtaUpdatesHandler(
    deps(
      release({
        url: "http://test.supabase.local/storage/v1/object/public/aani-ota/bundles/1.0.2-1.zip",
      }),
    ),
  );
  const response = await handler(
    request({ app_id: AANI_OTA_APP_ID, version_name: "1.0.1" }),
  );
  assertEquals(response.status, 502);
  const json = await response.json();
  assertEquals(json.error, "invalid_release_data");
});

Deno.test("OTA: checksum غير صالح يُرفض", async () => {
  for (const checksum of ["", "abc123", "z".repeat(64), "a".repeat(65)]) {
    const handler = createAaniOtaUpdatesHandler(
      deps(release({ checksum })),
    );
    const response = await handler(
      request({ app_id: AANI_OTA_APP_ID, version_name: "1.0.1" }),
    );
    assertEquals(response.status, 502);
    assertEquals((await response.json()).error, "invalid_release_data");
  }
});

Deno.test("OTA: preflight وطريقة غير POST", async () => {
  const d = deps(release());
  const handler = createAaniOtaUpdatesHandler(d);

  const preflight = await handler(
    request({}, {
      method: "OPTIONS",
      headers: {
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type, apikey, authorization",
      },
    }),
  );
  assertEquals(preflight.status, 204);
  assertEquals(preflight.headers.get("access-control-allow-origin"), "*");
  assert(
    (preflight.headers.get("access-control-allow-methods") ?? "").includes("POST"),
  );
  assert(
    (preflight.headers.get("access-control-allow-headers") ?? "")
      .toLowerCase()
      .includes("content-type"),
  );
  assertEquals(d.calls.length, 0);

  const getResponse = await handler(request({}, { method: "GET" }));
  assertEquals(getResponse.status, 405);
  assertEquals(getResponse.headers.get("access-control-allow-origin"), "*");
});

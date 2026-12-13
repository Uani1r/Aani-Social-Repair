/**
 * اختبار تشخيص وسائط الآخرين بسلوك فعلي:
 *   - تنظيف الرابط (لا توقيع ولا استعلام ولا بيانات اعتماد في أي صف).
 *   - حلّ العنوان: مطلق، أو نسبي على عنوان التطبيق، أو غير مدعوم (لا يُطلب).
 *   - شروط الطلب نفسها كالصورة (no-cors + credentials include + no-store) والرابط نفسه.
 *   - الرفض ليس «شبكة مؤكدة»: `blocked_or_unreachable` يبقي الالتباس قائماً.
 *   - opaque ليست رفضاً ولا رمزاً: `cors_or_opaque` والحالة null.
 *   - المهلة منفصلة، والحالة لا تُدّعى إلا إن قُرئت فعلاً.
 *   - الجسم لا يُقرأ ويُلغى، وطلب واحد لكل رابط فاشل.
 *   - سلوك تحميل الصور الأصلي لم يتغيّر، والتشخيص داخل onError وحده.
 *   - تغطية صور الحسابات والأغلفة ورأس الملف والمنشورات.
 * لا يعتمد على مجرد وجود أسماء دوال في الملفات.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  classifyProbeResult,
  clearMediaProbes,
  probeMediaFailureOnce,
  probeMediaUrl,
  readMediaProbes,
  recordMediaProbe,
  resolveProbeTarget,
  sanitizeMediaUrlForLog,
} from '@/lib/mediaProbe';

type StubBody = {
  cancel: () => Promise<void>;
  text: () => Promise<string>;
  json: () => Promise<unknown>;
};

type StubResponse = {
  status: number;
  type?: string;
  headers: { get: (name: string) => string | null };
  body: StubBody;
};

/** ما يثبت أن التشخيص لم يمسّ الجسم: هل أُلغي؟ وهل قُرئ؟ */
type StubState = { cancelled: boolean; bodyTouched: boolean };

/**
 * استجابة مُصطنعة بترويسات ونوع فقط، وجسمها يرمي إن قُرئ — فأي قراءة
 * للجسم تُكشف في الاختبار ولا تمرّ صامتة.
 */
function stubResponse(
  status: number,
  headers: Record<string, string> = {},
  type = 'basic',
): { response: StubResponse; state: StubState } {
  const normalized = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const state: StubState = { cancelled: false, bodyTouched: false };
  const response: StubResponse = {
    status,
    type,
    headers: { get: name => normalized.get(name.toLowerCase()) ?? null },
    body: {
      cancel: async () => {
        state.cancelled = true;
      },
      text: () => {
        state.bodyTouched = true;
        throw new Error('قُرئ جسم استجابة التشخيص');
      },
      json: () => {
        state.bodyTouched = true;
        throw new Error('قُرئ جسم استجابة التشخيص');
      },
    },
  };
  return { response, state };
}

/** fetch مُستبدل يسجّل كل نداء ويعيد استجابة أو يرمي. */
function stubFetch(result: StubResponse | Error) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (result instanceof Error) throw result;
    return result;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

/** خطأ باسم محدّد كما يرميه المتصفح عند الإلغاء. */
function namedError(name: string, message = name): Error {
  const error = new Error(message);
  (error as Error & { name: string }).name = name;
  return error;
}

/** ينتظر انتهاء الوعود المعلّقة قبل قراءة الحلقة. */
async function flush(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 0));
}

/** يسكت تحذير التشخيص أثناء الاختبار ثم يعيده. */
async function withSilencedWarnings(run: () => Promise<void>): Promise<void> {
  const original = console.warn;
  console.warn = () => undefined;
  try {
    await run();
  } finally {
    console.warn = original;
  }
}

test('تنظيف الرابط: مضيف ومسار فقط بلا توقيع ولا استعلام ولا بيانات اعتماد', () => {
  const imageKit = sanitizeMediaUrlForLog(
    'https://ik.imagekit.io/aani/aani/u1/photo.jpg?ik-s=secret&ik-t=123#frag',
  );
  assert.equal(imageKit.host, 'ik.imagekit.io');
  assert.equal(imageKit.path, '/aani/aani/u1/photo.jpg');
  assert.equal(JSON.stringify(imageKit).includes('secret'), false, 'التوقيع لم يُحذف');
  assert.equal(JSON.stringify(imageKit).includes('ik-t'), false, 'الاستعلام لم يُحذف');

  const storage = sanitizeMediaUrlForLog(
    'https://x.supabase.co/storage/v1/object/sign/aani-media/u2/a.jpg?token=abc',
  );
  assert.equal(storage.host, 'x.supabase.co');
  assert.equal(storage.path, '/storage/v1/object/sign/aani-media/u2/a.jpg');
  assert.equal(JSON.stringify(storage).includes('abc'), false, 'التوكن لم يُحذف');

  // بيانات اعتماد مكتوبة في العنوان نفسه (`user:pass@`) لا تبقى في المضيف.
  const credentials = sanitizeMediaUrlForLog('https://u3r:pa55@cdn.example.com/a/b.jpg?v=1');
  assert.equal(credentials.host, 'cdn.example.com');
  assert.equal(JSON.stringify(credentials).includes('pa55'), false, 'بيانات الاعتماد لم تُحذف');

  assert.deepEqual(sanitizeMediaUrlForLog('aani-media/u1/b.png?x=1'), {
    host: '',
    path: 'aani-media/u1/b.png',
  });
  assert.deepEqual(sanitizeMediaUrlForLog('blob:https://localhost/1-2-3'), {
    host: '',
    path: 'local-preview',
  });
  assert.deepEqual(sanitizeMediaUrlForLog(null), { host: '', path: '' });
});

test('العنوان: مطلق أو نسبي يُحلّ على عنوان التطبيق، وغير المدعوم لا يُخمَّن', () => {
  // مطلق: يُطلب كما هو (الاستعلام يبقى للطلب، ويُنظَّف في السجل وحده).
  assert.deepEqual(resolveProbeTarget('https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x'), {
    kind: 'absolute',
    url: 'https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x',
  });
  // `//host/path` مطلق بلا مخطط: يُكمَل بـhttps لا بعنوان الصفحة الحالية.
  assert.deepEqual(resolveProbeTarget('//cdn.example.com/a/p.jpg'), {
    kind: 'absolute',
    url: 'https://cdn.example.com/a/p.jpg',
  });
  // نسبي: يُحلّ على عنوان التطبيق الحالي، ولا يُترك نسبياً ليفشل بلا معنى.
  assert.deepEqual(
    resolveProbeTarget('aani-media/u1/a.jpg?token=abc', 'https://app.example.com/perfil/9'),
    { kind: 'relative', url: 'https://app.example.com/perfil/aani-media/u1/a.jpg?token=abc' },
  );
  assert.deepEqual(resolveProbeTarget('/aani-media/u1/a.jpg', 'https://app.example.com/perfil/9'), {
    kind: 'relative',
    url: 'https://app.example.com/aani-media/u1/a.jpg',
  });
  // نسبي بلا أساس: لا يُخمَّن مضيف ولا يُطلب.
  assert.deepEqual(resolveProbeTarget('aani-media/u1/a.jpg', ''), { kind: 'relative', url: null });
  assert.deepEqual(resolveProbeTarget('aani-media/u1/a.jpg'), { kind: 'relative', url: null });
  // لا يُطلب blob: لمعاينة محلية، ولا data:، ولا مخطط غير http/https.
  assert.deepEqual(resolveProbeTarget('blob:https://localhost/preview'), {
    kind: 'unsupported',
    url: null,
  });
  assert.deepEqual(resolveProbeTarget('data:image/png;base64,AAA'), {
    kind: 'unsupported',
    url: null,
  });
  assert.deepEqual(resolveProbeTarget('ftp://host/p.jpg'), { kind: 'unsupported', url: null });
  assert.deepEqual(resolveProbeTarget('file:///sdcard/p.jpg'), { kind: 'unsupported', url: null });
  assert.deepEqual(resolveProbeTarget('chrome-extension://abc/p.jpg'), {
    kind: 'unsupported',
    url: null,
  });
  assert.deepEqual(resolveProbeTarget(null), { kind: 'unsupported', url: null });
  assert.deepEqual(resolveProbeTarget('   '), { kind: 'unsupported', url: null });
});

test('الطلب: لا شيء للمخطط غير المدعوم أو النسبي بلا أساس، وطلب مطلق للمسار النسبي', async () => {
  const skipped = stubResponse(200, { 'content-type': 'image/png' });
  const skippedFetch = stubFetch(skipped.response);
  // معاينة محلية قبل الرفع: ليست طلباً ولا صفاً إطلاقاً.
  assert.equal(
    await probeMediaUrl('blob:https://localhost/preview', { fetchImpl: skippedFetch.impl }),
    null,
  );
  assert.equal(
    await probeMediaUrl('data:image/png;base64,AAA', { fetchImpl: skippedFetch.impl }),
    null,
  );
  // مخطط غير مدعوم، أو نسبي بلا عنوان أساس: صف بلا طلب ولا نسبة فشل شبكة.
  for (const raw of ['ftp://host/p.jpg', 'file:///sdcard/p.jpg', 'aani-media/u1/a.jpg']) {
    const entry = await probeMediaUrl(raw, { fetchImpl: skippedFetch.impl, baseUrl: '' });
    assert.equal(entry?.outcome, 'unsupported', `${raw} لم يُصنَّف غير مدعوم`);
    assert.equal(entry?.status, null);
    assert.equal(entry?.statusReadable, false);
  }
  assert.equal(skippedFetch.calls.length, 0, 'رابط غير مدعوم أو نسبي بلا أساس طُلب');
  assert.equal(await probeMediaUrl('', { fetchImpl: skippedFetch.impl }), null);
  assert.equal(await probeMediaUrl(null, { fetchImpl: skippedFetch.impl }), null);

  // النسبي بأساس صحيح: طلب واحد بعنوان مطلق محسوب، لا برابط نسبي.
  const relative = stubResponse(200, { 'content-type': 'image/webp' });
  const relativeFetch = stubFetch(relative.response);
  const entry = await probeMediaUrl('aani-media/u1/a.jpg?token=abc', {
    fetchImpl: relativeFetch.impl,
    baseUrl: 'https://app.example.com/perfil/9',
  });
  assert.equal(relativeFetch.calls.length, 1, 'المسار النسبي لم يُطلب مرة واحدة');
  assert.equal(
    relativeFetch.calls[0].url,
    'https://app.example.com/perfil/aani-media/u1/a.jpg?token=abc',
  );
  assert.equal(entry?.outcome, 'ok');
  assert.equal(entry?.host, 'app.example.com');
  assert.equal(entry?.path, '/perfil/aani-media/u1/a.jpg');
});

test('التصنيف: الرفض ليس «شبكة مؤكدة»، وopaque ليست رفضاً، والحالة لا تُدّعى', () => {
  // رفض بلا استجابة: CSP أو سياسة محتوى أو شبكة — لا يميّزها JS، فيبقى الالتباس.
  const blocked = classifyProbeResult({ statusReadable: false, status: null, contentType: null });
  assert.equal(blocked, 'blocked_or_unreachable');
  for (const transportClaim of ['network', 'not_fetchable', 'dns_error', 'tls_error', 'offline']) {
    assert.notEqual(blocked, transportClaim, 'صُنِّف الرفض كسبب نقل مؤكد');
  }
  // نوع استجابة لا يقول شيئاً (error) لا يغيّر الحكم: يبقى ملتبساً.
  assert.equal(
    classifyProbeResult({
      statusReadable: false,
      status: null,
      contentType: null,
      responseType: 'error',
    }),
    'blocked_or_unreachable',
  );
  // opaque: وصلت الاستجابة والمتصفح يخفي الحالة والترويسات ⇒ لا رمز ولا رفض.
  assert.equal(
    classifyProbeResult({
      statusReadable: false,
      status: null,
      contentType: null,
      responseType: 'opaque',
    }),
    'cors_or_opaque',
  );
  assert.equal(
    classifyProbeResult({
      statusReadable: false,
      status: null,
      contentType: null,
      responseType: 'opaqueredirect',
    }),
    'cors_or_opaque',
  );
  // المهلة منفصلة عن الرفض وعن opaque.
  const timedOut = classifyProbeResult({
    statusReadable: false,
    status: null,
    contentType: null,
    aborted: true,
  });
  assert.equal(timedOut, 'timeout');
  assert.notEqual(timedOut, 'blocked_or_unreachable');
  // الحالة تُقرأ فقط إذا قُرئت فعلاً.
  assert.equal(
    classifyProbeResult({ statusReadable: true, status: 200, contentType: 'image/webp' }),
    'ok',
  );
  assert.equal(
    classifyProbeResult({ statusReadable: true, status: 200, contentType: 'text/html; charset=utf-8' }),
    'not_image',
  );
  assert.equal(
    classifyProbeResult({ statusReadable: true, status: 403, contentType: 'text/html' }),
    'http',
  );
  assert.equal(classifyProbeResult({ statusReadable: true, status: 404, contentType: null }), 'http');
});

test('الطلب بنفس شروط الصورة، والجسم لا يُقرأ', async () => {
  const stub = stubResponse(200, { 'content-type': 'image/jpeg', 'content-length': '2048' });
  const fetchStub = stubFetch(stub.response);
  const entry = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x', {
    fetchImpl: fetchStub.impl,
    baseUrl: '',
  });
  assert.equal(fetchStub.calls.length, 1, 'أكثر من طلب واحد');
  const init = fetchStub.calls[0].init ?? {};
  assert.equal(init.mode, 'no-cors', 'وضع الطلب ليس وضع الصورة');
  assert.equal(init.credentials, 'include', 'بيانات الاعتماد تختلف عن طلب الصورة');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.method, 'GET');
  // الرابط المطلوب هو نفسه: لا تغيير في الصلاحيات ولا في الهوية.
  assert.equal(fetchStub.calls[0].url, 'https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x');
  assert.equal(entry?.outcome, 'ok');
  assert.equal(entry?.status, 200);
  assert.equal(entry?.statusReadable, true);
  assert.equal(entry?.contentType, 'image/jpeg');
  assert.equal(entry?.bytes, 2048);
  // الجسم يُلغى ولا يُقرأ: التشخيص لا يُنزّل وسائط.
  assert.equal(stub.state.cancelled, true, 'جسم الاستجابة لم يُلغَ');
  assert.equal(stub.state.bodyTouched, false, 'قُرئ جسم الاستجابة');
});

test('opaque: الحالة null ولا يُدّعى رمز، والنتيجة cors_or_opaque', async () => {
  const stub = stubResponse(0, {}, 'opaque');
  const entry = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg', {
    fetchImpl: stubFetch(stub.response).impl,
    baseUrl: '',
  });
  assert.equal(entry?.outcome, 'cors_or_opaque');
  assert.equal(entry?.status, null, 'ادّعاء رمز حالة في استجابة opaque');
  assert.equal(entry?.statusReadable, false);
  assert.equal(entry?.contentType, null, 'ادّعاء نوع محتوى في استجابة opaque');
  assert.equal(entry?.bytes, null);
  assert.equal(stub.state.cancelled, true, 'جسم opaque لم يُلغَ');
  assert.equal(stub.state.bodyTouched, false, 'قُرئ جسم opaque');
});

test('الرفض والمهلة: blocked_or_unreachable وtimeout — بلا ادّعاء شبكة ولا رمز', async () => {
  const refused = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u3/p.jpg', {
    fetchImpl: stubFetch(new TypeError('Failed to fetch')).impl,
    baseUrl: '',
  });
  assert.equal(refused?.outcome, 'blocked_or_unreachable');
  assert.equal(refused?.status, null);
  assert.equal(refused?.statusReadable, false);
  assert.equal(refused?.contentType, null);
  assert.notEqual(refused?.outcome, 'network', 'نُسب الرفض إلى الشبكة بلا دليل');

  const aborted = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u4/p.jpg', {
    fetchImpl: stubFetch(namedError('AbortError')).impl,
    baseUrl: '',
  });
  assert.equal(aborted?.outcome, 'timeout');
  assert.notEqual(aborted?.outcome, 'blocked_or_unreachable', 'المهلة اختلطت بالرفض');
  assert.equal(aborted?.status, null);

  // رفض واستجابة مقروءة في الجلسة نفسها يبقيان مختلفين.
  const readable = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u4/r.jpg', {
    fetchImpl: stubFetch(stubResponse(200, { 'content-type': 'image/png' }).response).impl,
    baseUrl: '',
  });
  assert.equal(readable?.outcome, 'ok');
  assert.equal(readable?.status, 200);
});

test('السجل: لا توقيع ولا توكن ولا بيانات اعتماد ولا رابط خام', async () => {
  clearMediaProbes();
  const stub = stubResponse(200, { 'content-type': 'image/png' });
  const entry = await probeMediaUrl(
    'https://x.supabase.co/storage/v1/object/sign/aani-media/u2/a.jpg?token=abc123&ik-s=deadbeef',
    { fetchImpl: stubFetch(stub.response).impl, baseUrl: '' },
  );
  // الصف لا يحمل حقلاً للرابط نفسه: مضيف ومسار ونتيجة فقط.
  assert.deepEqual(Object.keys(entry ?? {}).sort(), [
    'bytes',
    'contentType',
    'host',
    'kind',
    'outcome',
    'path',
    'status',
    'statusReadable',
  ]);
  const logged = JSON.stringify(entry);
  assert.equal(logged.includes('abc123'), false, 'التوكن ظهر في السجل');
  assert.equal(logged.includes('deadbeef'), false, 'التوقيع ظهر في السجل');
  assert.equal(logged.includes('token='), false, 'الاستعلام ظهر في السجل');
  assert.equal(logged.includes('http'), false, 'الرابط الخام ظهر في السجل');
  assert.equal(entry?.host, 'x.supabase.co');
  assert.equal(entry?.path, '/storage/v1/object/sign/aani-media/u2/a.jpg');
});

test('طلب واحد لكل رابط فاشل: تكرار الفشل لا يضاعف التشخيص', async () => {
  await withSilencedWarnings(async () => {
    clearMediaProbes();
    const stub = stubResponse(403, { 'content-type': 'text/html' });
    const fetchStub = stubFetch(stub.response);
    const link = 'https://ik.imagekit.io/aani/aani/u5/p.jpg?ik-s=secret';

    probeMediaFailureOnce(link, { fetchImpl: fetchStub.impl, baseUrl: '' });
    probeMediaFailureOnce(link, { fetchImpl: fetchStub.impl, baseUrl: '' });
    probeMediaFailureOnce(link, { fetchImpl: fetchStub.impl, baseUrl: '' });
    await flush();
    assert.equal(fetchStub.calls.length, 1, 'الرابط نفسه طُلب أكثر من مرة');
    const entries = readMediaProbes();
    assert.equal(entries.length, 1, 'صف لكل فشل بدل صف لكل رابط');
    assert.equal(entries[0].outcome, 'http');
    assert.equal(entries[0].status, 403);

    // رابط ثانٍ: طلب ثانٍ وصف ثانٍ.
    probeMediaFailureOnce('https://ik.imagekit.io/aani/aani/u5/other.jpg', {
      fetchImpl: fetchStub.impl,
      baseUrl: '',
    });
    await flush();
    assert.equal(fetchStub.calls.length, 2, 'رابط ثانٍ لم يُشخَّص');
    assert.equal(readMediaProbes().length, 2);

    // بلا رابط: لا طلب ولا صف.
    probeMediaFailureOnce(null, { fetchImpl: fetchStub.impl, baseUrl: '' });
    probeMediaFailureOnce('   ', { fetchImpl: fetchStub.impl, baseUrl: '' });
    await flush();
    assert.equal(fetchStub.calls.length, 2, 'نداء بلا رابط طُلب');
    assert.equal(readMediaProbes().length, 2);
  });
});

test('حلقة الذاكرة: الأحدث وحده يُحفظ، والقراءة نسخة، والمسح يُفرّغ', () => {
  clearMediaProbes();
  for (let index = 0; index < 45; index += 1) {
    recordMediaProbe({
      kind: 'imagekit',
      host: 'ik.imagekit.io',
      path: `/aani/u1/${index}.jpg`,
      status: index === 0 ? 403 : 200,
      statusReadable: index !== 0,
      contentType: 'image/jpeg',
      bytes: null,
      outcome: index === 0 ? 'http' : 'ok',
    });
  }
  const entries = readMediaProbes();
  assert.equal(entries.length, 40, 'الحلقة تجاوزت حدها');
  assert.equal(entries[entries.length - 1].path, '/aani/u1/44.jpg', 'الأحدث غائب');
  assert.equal(entries[0].path, '/aani/u1/5.jpg', 'الحد الأدنى غير محفوظ');
  entries[0].status = 999;
  assert.equal(readMediaProbes()[0].status, 200, 'القراءة ليست نسخة');
  clearMediaProbes();
  assert.deepEqual(readMediaProbes(), []);
});

test('سلوك تحميل الصور لم يتغيّر: التشخيص داخل onError وحده ولا يوقف العرض', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const read = (relative: string): string => readFileSync(`${root}${relative}`, 'utf8');

  const avatar = read('components/Avatar.tsx');
  const signed = read('components/SignedMedia.tsx');
  const profile = read('pages/ProfilePage.tsx');

  // الصورة تُعرض من الرابط نفسه، والشرط والمحاولة الواحدة والبديل كما هي.
  assert.equal(avatar.includes('src={avatarUrl}'), true, 'Avatar لم يعد يعرض رابط الصورة');
  assert.equal(avatar.includes('if (avatarUrl && !failed)'), true, 'شرط عرض صورة الحساب تغيّر');
  assert.equal(avatar.includes('setRetryCount(value => value + 1)'), true, 'المحاولة الواحدة اختفت');
  assert.equal(avatar.includes('<DefaultAvatar'), true, 'الأيقونة البديلة اختفت');

  assert.equal(signed.includes('src={url}'), true, 'SignedImage لم يعد يعرض الرابط الموقّع');
  assert.equal(
    signed.includes('data-aani-media-state="ready"'),
    true,
    'حالة العرض الجاهزة اختفت',
  );
  assert.equal(signed.includes('forgetMediaFailure(src)'), true, 'إعادة المحاولة الواحدة اختفت');

  // التشخيص بعد فشل الصورة فقط، لا داخل مسار الطلب ولا قبل العرض.
  const avatarProbe = avatar.indexOf('probeMediaFailureOnce(profile?.avatar_url)');
  assert.ok(avatarProbe > avatar.indexOf('onError='), 'تشخيص Avatar خارج onError');
  assert.ok(
    avatarProbe < avatar.indexOf('setFailed(true)'),
    'تشخيص Avatar خارج معالجة فشل الصورة',
  );
  const signedProbe = signed.indexOf('probeMediaFailureOnce(src)');
  assert.ok(signedProbe > signed.indexOf('onError={event =>'), 'تشخيص SignedImage خارج onError');
  assert.ok(
    signedProbe < signed.indexOf('autoRetriedRef.current = true'),
    'تشخيص SignedImage خارج معالجة فشل الصورة',
  );

  // نتيجة التشخيص لا تُنتظر ولا تُقرأ في مسار العرض: الفشل يبقى معروضاً كما هو.
  for (const [name, source] of [
    ['Avatar', avatar],
    ['SignedMedia', signed],
    ['ProfilePage', profile],
  ] as const) {
    assert.equal(source.includes('await probeMediaFailureOnce'), false, `${name} ينتظر التشخيص`);
    assert.equal(
      /= probeMediaFailureOnce\(/.test(source),
      false,
      `${name} يبني العرض على نتيجة التشخيص`,
    );
    assert.equal(
      /probeMediaUrl\(/.test(source),
      false,
      `${name} يطلب التشخيص مباشرة في مسار العرض`,
    );
  }
});

test('تغطية العرض: الأفاتار والأغلفة ورأس الملف والمنشورات', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const read = (relative: string): string => readFileSync(`${root}${relative}`, 'utf8');

  // صور المستخدمين الآخرين في كل القوائم والمنشورات وصفحات الملفات.
  const avatar = read('components/Avatar.tsx');
  assert.equal(avatar.includes('probeMediaFailureOnce(profile?.avatar_url)'), true, 'Avatar لا يُشخّص');

  // صور المنشورات والأبرز والأرشيف والتعليقات.
  const signed = read('components/SignedMedia.tsx');
  assert.equal(signed.includes('probeMediaFailureOnce(src)'), true, 'SignedImage لا يُشخّص');

  // صورة الحساب والغلاف في رأس الملف (مالك أو آخر).
  const profile = read('pages/ProfilePage.tsx');
  assert.equal(
    profile.includes('probeMediaFailureOnce(avatarPreview)'),
    true,
    'صورة رأس الملف لا تُشخّص',
  );
  assert.equal(profile.includes('probeMediaFailureOnce(coverPreview)'), true, 'الغلاف لا يُشخّص');
});

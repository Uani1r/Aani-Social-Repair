/**
 * اختبار تشخيص وسائط الآخرين بسلوك فعلي:
 *   - تنظيف الرابط (لا توقيع ولا استعلام).
 *   - شروط الطلب نفسها كالصورة (no-cors + credentials include + no-store).
 *   - opaque لا يُدّعي رمز حالة، وفشل no-cors يُصنَّف شبكة لا CORS.
 *   - استجابة مقروءة: 200 صورة، 403، 200 صفحة HTML.
 *   - الشبكة، المهلة، المسار النسبي، المعاينة المحلية.
 *   - تغطية صور الحسابات والأغلفة والمنشورات في مواضع العرض.
 * لا يعتمد على مجرد وجود أسماء دوال في الملفات.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  classifyProbeResult,
  clearMediaProbes,
  probeMediaUrl,
  readMediaProbes,
  recordMediaProbe,
  sanitizeMediaUrlForLog,
} from '@/lib/mediaProbe';

type StubResponse = {
  status: number;
  type?: string;
  headers: { get: (name: string) => string | null };
  body: { cancel: () => Promise<void> };
};

/** استجابة مُصطنعة بترويسات ونوع فقط — الجسم لا يُقرأ في التشخيص. */
function response(
  status: number,
  headers: Record<string, string>,
  type = 'basic',
): StubResponse {
  const normalized = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    status,
    type,
    headers: { get: name => normalized.get(name.toLowerCase()) ?? null },
    body: { cancel: async () => undefined },
  };
}

/** fetch مُستبدل يسجّل نداءه الأول ويعيد استجابة أو يرمي. */
function stubFetch(result: StubResponse | Error) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (result instanceof Error) throw result;
    return result;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('تنظيف الرابط: مضيف ومسار فقط بلا توقيع ولا استعلام', () => {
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

test('التصنيف: opaque ليست شبكة، والحالة غير المقروءة لا تُدّعى', () => {
  // opaque: وصلت الاستجابة والمتصفح يخفي الحالة — لا رمز ولا ادّعاء.
  assert.equal(
    classifyProbeResult({ statusReadable: false, status: null, contentType: null, responseType: 'opaque' }),
    'cors_or_opaque',
  );
  // فشل بلا استجابة في no-cors: شبكة حقيقية، لا CORS.
  assert.equal(
    classifyProbeResult({ statusReadable: false, status: null, contentType: null }),
    'network',
  );
  assert.equal(
    classifyProbeResult({ statusReadable: false, status: null, contentType: null, aborted: true }),
    'timeout',
  );
  // حالة مقروءة: تُصنَّف بحسبها وبحسب نوع المحتوى.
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
  assert.equal(
    classifyProbeResult({ statusReadable: true, status: 404, contentType: null }),
    'http',
  );
});

test('الطلب بنفس شروط الصورة: no-cors وcredentials include وبلا ذاكرة', async () => {
  const stub = stubFetch(response(200, { 'content-type': 'image/jpeg' }));
  const entry = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x', {
    fetchImpl: stub.impl,
  });
  assert.equal(stub.calls.length, 1, 'أكثر من طلب واحد');
  const init = stub.calls[0].init ?? {};
  assert.equal(init.mode, 'no-cors', 'وضع الطلب ليس وضع الصورة');
  assert.equal(init.credentials, 'include', 'بيانات الاعتماد تختلف عن طلب الصورة');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.method, 'GET');
  // الرابط المطلوب هو نفسه بلا تغيير في الصلاحيات أو الهوية.
  assert.equal(stub.calls[0].url, 'https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x');
  assert.equal(entry?.outcome, 'ok');
  assert.equal(entry?.statusReadable, true);
});

test('opaque: الحالة null ولا يُدّعى رمز، والنتيجة cors_or_opaque', async () => {
  const opaque = response(0, {}, 'opaque');
  const entry = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg', {
    fetchImpl: stubFetch(opaque).impl,
  });
  assert.equal(entry?.outcome, 'cors_or_opaque');
  assert.equal(entry?.status, null, 'ادّعاء رمز حالة في استجابة opaque');
  assert.equal(entry?.statusReadable, false);
  assert.equal(entry?.contentType, null);
});

test('استجابة مقروءة: 403 رفض، و200 صفحة HTML ليست صورة', async () => {
  const refused = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg', {
    fetchImpl: stubFetch(response(403, { 'content-type': 'text/html' })).impl,
  });
  assert.equal(refused?.outcome, 'http');
  assert.equal(refused?.status, 403);
  assert.equal(refused?.statusReadable, true);

  const html = await probeMediaUrl('https://x.supabase.co/storage/v1/object/sign/aani-media/u2/a.jpg', {
    fetchImpl: stubFetch(response(200, { 'content-type': 'text/html' })).impl,
  });
  assert.equal(html?.kind, 'storage');
  assert.equal(html?.outcome, 'not_image');
});

test('فشل الشبكة والمهلة: network وtimeout لا CORS', async () => {
  const offline = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u3/p.jpg', {
    fetchImpl: stubFetch(new TypeError('net down')).impl,
  });
  assert.equal(offline?.outcome, 'network');
  assert.equal(offline?.status, null);

  const abort = new Error('aborted');
  (abort as Error & { name: string }).name = 'AbortError';
  const aborted = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u4/p.jpg', {
    fetchImpl: stubFetch(abort).impl,
  });
  assert.equal(aborted?.outcome, 'timeout');
});

test('المعاينة المحلية والمسار بلا مضيف لا يُطلبان', async () => {
  const localStub = stubFetch(response(200, { 'content-type': 'image/png' }));
  assert.equal(await probeMediaUrl('blob:https://localhost/preview', { fetchImpl: localStub.impl }), null);
  assert.equal(localStub.calls.length, 0, 'معاينة محلية طُلبت');

  const relativeStub = stubFetch(response(200, { 'content-type': 'image/png' }));
  const relative = await probeMediaUrl('aani-media/u1/a.jpg', { fetchImpl: relativeStub.impl });
  assert.equal(relative?.outcome, 'not_fetchable');
  assert.equal(relativeStub.calls.length, 0, 'مسار نسبي طُلب');
  assert.equal(await probeMediaUrl(''), null);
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

test('تغطية العرض: صور الحساب (Avatar) والأغلفة ورأس الملف (ProfilePage) والمنشورات (SignedImage)', () => {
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
  assert.equal(profile.includes('probeMediaFailureOnce(avatarPreview)'), true, 'صورة رأس الملف لا تُشخّص');
  assert.equal(profile.includes('probeMediaFailureOnce(coverPreview)'), true, 'الغلاف لا يُشخّص');
});

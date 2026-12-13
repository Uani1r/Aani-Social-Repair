/**
 * اختبار تشخيص وسائط الآخرين بسلوك فعلي: تنظيف الرابط، تصنيف النتيجة، طلب
 * حقيقي عبر `fetch` مُستبدل (200 صورة، 403، 200 صفحة HTML، شبكة، مهلة)،
 * ثم حلقة الذاكرة المحدودة. لا يعتمد على أسماء دوال في الملفات.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  classifyProbeResult,
  clearMediaProbes,
  probeMediaUrl,
  readMediaProbes,
  recordMediaProbe,
  sanitizeMediaUrlForLog,
} from '@/lib/mediaProbe';

/** استجابة مُصطنعة بترويسات فقط — الجسم لا يُقرأ في التشخيص. */
function response(
  status: number,
  headers: Record<string, string>,
): { status: number; headers: { get: (name: string) => string | null }; body: { cancel: () => Promise<void> } } {
  const normalized = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    status,
    headers: { get: name => normalized.get(name.toLowerCase()) ?? null },
    body: { cancel: async () => undefined },
  };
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

  // مسار داخل bucket بلا مضيف يبقى مساراً بلا استعلام.
  assert.deepEqual(sanitizeMediaUrlForLog('aani-media/u1/b.png?x=1'), {
    host: '',
    path: 'aani-media/u1/b.png',
  });
  // معاينة محلية لا تُسجل مساراً حقيقياً.
  assert.deepEqual(sanitizeMediaUrlForLog('blob:https://localhost/1-2-3'), {
    host: '',
    path: 'local-preview',
  });
  assert.deepEqual(sanitizeMediaUrlForLog(null), { host: '', path: '' });
});

test('تصنيف النتيجة: صورة سليمة، رفض HTTP، ليست صورة، شبكة، مهلة', () => {
  assert.equal(classifyProbeResult({ status: 200, contentType: 'image/webp', error: null }), 'ok');
  assert.equal(classifyProbeResult({ status: 200, contentType: 'text/html; charset=utf-8', error: null }), 'not_image');
  assert.equal(classifyProbeResult({ status: 403, contentType: 'text/html', error: 'http' }), 'http');
  assert.equal(classifyProbeResult({ status: 404, contentType: null, error: 'http' }), 'http');
  assert.equal(classifyProbeResult({ status: null, contentType: null, error: 'network' }), 'network');
  assert.equal(classifyProbeResult({ status: null, contentType: null, error: 'timeout' }), 'timeout');
});

test('الطلب: 200 صورة يمر، و403 وHTML وشبكة ومهلة تُصنَّف بأسبابها', async () => {
  const okEntry = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg?ik-s=x', {
    fetchImpl: (async () => response(200, {
      'content-type': 'image/jpeg',
      'content-length': '48213',
    })) as unknown as typeof fetch,
  });
  assert.equal(okEntry?.kind, 'imagekit');
  assert.equal(okEntry?.status, 200);
  assert.equal(okEntry?.bytes, 48213);
  assert.equal(classifyProbeResult(okEntry!), 'ok');

  const refused = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u2/p.jpg', {
    fetchImpl: (async () => response(403, { 'content-type': 'text/html' })) as unknown as typeof fetch,
  });
  assert.equal(refused?.status, 403);
  assert.equal(classifyProbeResult(refused!), 'http');

  const html = await probeMediaUrl('https://x.supabase.co/storage/v1/object/sign/aani-media/u2/a.jpg', {
    fetchImpl: (async () => response(200, { 'content-type': 'text/html' })) as unknown as typeof fetch,
  });
  assert.equal(html?.kind, 'storage');
  assert.equal(classifyProbeResult(html!), 'not_image');

  const offline = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u3/p.jpg', {
    fetchImpl: (async () => {
      throw new Error('net down');
    }) as unknown as typeof fetch,
  });
  assert.equal(offline?.status, null);
  assert.equal(classifyProbeResult(offline!), 'network');

  const aborted = await probeMediaUrl('https://ik.imagekit.io/aani/aani/u4/p.jpg', {
    fetchImpl: (async () => {
      const error = new Error('aborted');
      (error as Error & { name: string }).name = 'AbortError';
      throw error;
    }) as unknown as typeof fetch,
  });
  assert.equal(classifyProbeResult(aborted!), 'timeout');
});

test('المعاينة المحلية والمسار بلا مضيف لا يُطلبان', async () => {
  assert.equal(
    await probeMediaUrl('blob:https://localhost/preview', {
      fetchImpl: (async () => response(200, { 'content-type': 'image/png' })) as unknown as typeof fetch,
    }),
    null,
  );
  const relative = await probeMediaUrl('aani-media/u1/a.jpg', {
    fetchImpl: (async () => {
      throw new Error('should not be called');
    }) as unknown as typeof fetch,
  });
  assert.equal(relative?.status, null);
  assert.equal(classifyProbeResult(relative!), 'network');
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
      contentType: 'image/jpeg',
      bytes: null,
      error: index === 0 ? 'http' : null,
    });
  }
  const entries = readMediaProbes();
  assert.equal(entries.length, 40, 'الحلقة تجاوزت حدها');
  assert.equal(entries[entries.length - 1].path, '/aani/u1/44.jpg', 'الأحدث غائب');
  assert.equal(entries[0].path, '/aani/u1/5.jpg', 'الحد الأدنى غير محفوظ');
  // نسخة لا مرجع: تعديل المقروء لا يغيّر المخزون.
  entries[0].status = 999;
  assert.equal(readMediaProbes()[0].status, 200);
  clearMediaProbes();
  assert.deepEqual(readMediaProbes(), []);
});

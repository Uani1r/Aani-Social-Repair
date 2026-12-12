import assert from 'node:assert/strict';
import test from 'node:test';

import { mediaDisplayState } from '@/lib/mediaAccess';

// الفشل لا يُعرض نجاحاً: قبل انتهاء المحاولة «انتظار»، وبعدها بلا رابط
// «فشل» صريح، ومع رابط «نجاح». البكسل الشفاف السابق كان يجعل الفشل والانتظار
// شيئاً واحداً لا يُعرف ولا يُشخَّص.

test('حالة الوسائط: انتظار ثم نجاح أو فشل صريح', () => {
  assert.equal(mediaDisplayState(null, false), 'pending');
  assert.equal(mediaDisplayState(undefined, false), 'pending');
  assert.equal(mediaDisplayState(null, true), 'failed');
  assert.equal(mediaDisplayState('', true), 'failed');
  assert.equal(mediaDisplayState('https://ik.imagekit.io/aani/x.jpg', false), 'ready');
  assert.equal(mediaDisplayState('blob:abc', true), 'ready');
});

test('الفشل لا يُعدّ نجاحاً ولو كان الرابط غير معرّف', () => {
  const states = [null, '', undefined, 'https://example.test/a.png'].map(url =>
    mediaDisplayState(url, true),
  );
  assert.deepEqual(states, ['failed', 'failed', 'failed', 'ready']);
});

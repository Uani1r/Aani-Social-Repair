import assert from 'node:assert/strict';
import test from 'node:test';

import { applyBackDecision, decideBackToMessage, type BackDecision } from './messageBack';

test('decideBackToMessage: دخول داخلي مع سجل سابق → consume (يقول القائمة ← محادثة)', () => {
  const decision = decideBackToMessage({ historyLength: 2, internalEntry: true });
  assert.deepEqual(decision, { kind: 'consume' });
});

test('decideBackToMessage: دخول داخلي مع سجل أطول → consume (قائمة ← محادثة أ ← محادثة ب)', () => {
  const decision = decideBackToMessage({ historyLength: 4, internalEntry: true });
  assert.deepEqual(decision, { kind: 'consume' });
});

test('decideBackToMessage: دخول داخلي بدون سجل سابق → replace إلى /messages', () => {
  const decision = decideBackToMessage({ historyLength: 1, internalEntry: true });
  assert.deepEqual(decision, { kind: 'replace', to: '/messages' });
});

test('decideBackToMessage: دخول خارجي (إشعار/رابط خارجي) مع سجل طويل → replace إلى /messages، لا consume', () => {
  // حتى لو كان سجل المتصفح أطول من مدخل واحد، الدخول المباشر من خارج التطبيق
  // لا يجب أن يستهلك مدخلاً سابقاً غير معروف.
  const decision = decideBackToMessage({ historyLength: 5, internalEntry: false });
  assert.deepEqual(decision, { kind: 'replace', to: '/messages' });
});

test('decideBackToMessage: السجل الفارغ → replace إلى /messages بغض النظر عن العلامة', () => {
  assert.deepEqual(
    decideBackToMessage({ historyLength: 0, internalEntry: true }),
    { kind: 'replace', to: '/messages' },
  );
  assert.deepEqual(
    decideBackToMessage({ historyLength: 0, internalEntry: false }),
    { kind: 'replace', to: '/messages' },
  );
});

test('applyBackDecision: consume يستدعي onConsume مرة واحدة فقط', () => {
  let consumeCalls = 0;
  let replaceCalls = 0;
  const decision: BackDecision = { kind: 'consume' };
  applyBackDecision(decision, {
    onConsume: () => { consumeCalls += 1; },
    onReplace: () => { replaceCalls += 1; },
  });
  assert.equal(consumeCalls, 1);
  assert.equal(replaceCalls, 0);
});

test('applyBackDecision: replace يستدعي onReplace بالوجهة الصحيحة مرة واحدة فقط', () => {
  let consumeCalls = 0;
  let replaceTo: string | null = null;
  const decision: BackDecision = { kind: 'replace', to: '/messages' };
  applyBackDecision(decision, {
    onConsume: () => { consumeCalls += 1; },
    onReplace: (to) => { replaceTo = to; },
  });
  assert.equal(consumeCalls, 0);
  assert.equal(replaceTo, '/messages');
});

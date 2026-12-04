import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SUSPENDED_PARTNER_NOTICE,
  hidesComposer,
  normalizePartnerSuspension,
  partnerSuspensionNotice,
  resolveComposerAvailability,
} from './messagesPartnerSuspension';

test('ردّ الخادم: Boolean وحده يعطي حكماً، وغيره unknown', () => {
  assert.equal(normalizePartnerSuspension(true), 'suspended');
  assert.equal(normalizePartnerSuspension(false), 'active');
  assert.equal(normalizePartnerSuspension(null), 'unknown');
  assert.equal(normalizePartnerSuspension(undefined), 'unknown');
  assert.equal(normalizePartnerSuspension('true'), 'unknown');
  assert.equal(normalizePartnerSuspension(1), 'unknown');
  assert.equal(normalizePartnerSuspension({ suspended: true }), 'unknown');
});

test('المعطّل المؤكد وحده يُخفي صندوق الكتابة', () => {
  assert.equal(resolveComposerAvailability('suspended'), 'partner_suspended');
  assert.equal(resolveComposerAvailability('active'), 'enabled');
  assert.equal(resolveComposerAvailability('unknown'), 'enabled');
  assert.equal(hidesComposer('suspended'), true);
  assert.equal(hidesComposer('active'), false);
  assert.equal(hidesComposer('unknown'), false);
});

test('اللافتة بنص واحد ثابت، ولا تُعرض للحساب النشط', () => {
  assert.equal(partnerSuspensionNotice('suspended'), SUSPENDED_PARTNER_NOTICE);
  assert.equal(SUSPENDED_PARTNER_NOTICE, 'هذا الحساب معطّل');
  assert.equal(partnerSuspensionNotice('active'), null);
  assert.equal(partnerSuspensionNotice('unknown'), null);
});

test('صندوق الكتابة والإرسال يُخفى مع المعطّل ويبقى مع النشط', () => {
  // الصندوق يُعرض كاملاً (حقول + إرسال) في الحالتين.
  const shown = resolveComposerAvailability('active');
  const hidden = resolveComposerAvailability('suspended');
  assert.equal(shown === 'enabled', true);
  assert.equal(hidden === 'partner_suspended', true);

  // الواجهة لا تفرض حجباً من الدور أو من حالة محلية: القرار من الحالة فقط.
  assert.equal(resolveComposerAvailability('unknown'), 'enabled');
  assert.equal(resolveComposerAvailability('suspended') === resolveComposerAvailability('unknown'), false);
});

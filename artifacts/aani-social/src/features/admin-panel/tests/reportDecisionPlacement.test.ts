/**
 * قرار البلاغ في لوحة الإدارة — موضعه وشرطه (بلا React ولا متصفح).
 *
 * يُثبت:
 *   * أزرار القرار **أسفل نافذة البلاغ** لا أعلاها (لا `actions` في الرأس)،
 *     وبعد التفاصيل والأطراف وسبب القرار.
 *   * السبب إلزامي: الزرّان معطّلان حتى يُكتب سبب القرار.
 *   * القرار يُحسم عبر الخادم وحده (`aani_admin_resolve_report`).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const reports = readFileSync(
  new URL('../components/console/ReportsSection.tsx', import.meta.url),
  'utf8',
);

test('أزرار قرار البلاغ أسفل النافذة لا أعلاها', () => {
  // لا أزرار في رأس النافذة (`actions` prop)، ولا صف أزرار أعلى المحتوى.
  assert.equal(reports.includes('actions={'), false, 'لا أزرار أعلى نافذة البلاغ');

  const detailsIndex = reports.indexOf('تفاصيل البلاغ');
  const noteIndex = reports.indexOf('سبب القرار');
  const decisionIndex = reports.indexOf('report-decision-actions');

  assert.ok(detailsIndex > 0, 'تفاصيل البلاغ موجودة');
  assert.ok(noteIndex > detailsIndex, 'سبب القرار بعد التفاصيل والأطراف');
  assert.ok(decisionIndex > noteIndex, 'القرار أسفل السبب لا أعلى النافذة');
});

test('قرار البلاغ: سبب مكتوب إلزامي، والقرار خادمي', () => {
  // الزرّان معطّلان بلا سبب، وبلا صلاحية المراجعة، وأثناء تنفيذ قرار.
  assert.match(
    reports,
    /disabled=\{action\.busy \|\| !canReview \|\| note\.trim\(\)\.length === 0\}/,
  );
  assert.match(reports, /testId="report-accept"/);
  assert.match(reports, /testId="report-reject"/);
  assert.match(reports, /report-decision-actions/);
  // الحسم عبر الدالة القائمة وحدها، ولا تغيير حالة محلي قبل رد الخادم.
  assert.match(reports, /consoleResolveReport\(/);
  assert.match(reports, /if \(ok\) \{/);
});

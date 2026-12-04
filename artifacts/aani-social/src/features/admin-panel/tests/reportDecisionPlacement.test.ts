/**
 * قرار البلاغ في لوحة الإدارة — موضعه وشرطه (بلا React ولا متصفح).
 *
 * يُثبت:
 *   * أزرار القرار **أسفل نافذة البلاغ** لا أعلاها (لا `actions` في الرأس)،
 *     وبعد التفاصيل والأطراف والمعاينة وسبب القرار.
 *   * السبب إلزامي: الأزرار معطّلة حتى يُكتب سبب القرار.
 *   * ثلاثة قرارات منفصلة: حذف المحتوى الهدف، تعطيل الحساب الهدف، رفض بلا أثر.
 *   * القرار يُحسم عبر الخادم وحده (`aani_admin_decide_report`).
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

test('قرار البلاغ: سبب مكتوب إلزامي، وثلاثة أفعال، والقرار خادمي', () => {
  // الأزرار معطّلة بلا سبب، وبلا صلاحية المراجعة، وأثناء تنفيذ قرار.
  assert.match(
    reports,
    /disabled=\{action\.busy \|\| !canReview \|\| note\.trim\(\)\.length === 0\}/,
  );
  assert.match(reports, /testId="report-accept"/);
  assert.match(reports, /testId="report-suspend"/);
  assert.match(reports, /testId="report-reject"/);
  assert.match(reports, /report-decision-actions/);
  // الأفعال الثلاثة نفسها، وكل قرار يُنفَّذ عبر الخادم وحده.
  assert.match(reports, /decide\('delete_content'\)/);
  assert.match(reports, /decide\('suspend_account'\)/);
  assert.match(reports, /decide\('reject'\)/);
  assert.match(reports, /consoleDecideReport\(/);
  assert.match(reports, /if \(ok\) \{/);
});


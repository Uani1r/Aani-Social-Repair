/**
 * عرض مرفق الطعن في لوحة الإدارة — بلا React ولا متصفح ولا شبكة.
 *
 * يُثبت:
 *   * تصنيف المرفق: صورة ⇒ «عرض الصورة»، مستند ⇒ «عرض المرفق».
 *   * الزر يظهر **تحت شرح الطعن** (السبب والملاحظات) لا أعلى المحادثة.
 *   * الصورة تُفتح داخل التطبيق بنافذة عرض (لا تبويب جديد) وتُغلق بزرها أو
 *     Escape، ولا يُعرض الرابط الموقّع نصاً ولا في رابط <a> (لا تسريب).
 *   * الرابط الموقّع قصير الصلاحية نفسه (`appealAttachmentSignedUrl`) هو
 *     المستخدم، ولا يُبنى رابط عام.
 *   * التكبير 1×..4× بخطوة 0.5، والتصغير/التكبير لا يخرجان عن الحدين.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  APPEAL_IMAGE_MAX_ZOOM,
  APPEAL_IMAGE_MIN_ZOOM,
  APPEAL_IMAGE_ZOOM_STEP,
  appealAttachmentActionLabel,
  appealAttachmentFileName,
  clampAppealImageZoom,
  isImageAppealAttachmentFile,
  nextAppealImageZoom,
} from '../console/appealAttachmentDisplay';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const appeals = read('../components/console/AppealsSection.tsx');
const viewer = read('../components/console/AppealImageViewer.tsx');
const css = read('../components/console/console.css');

test('المرفق صورة أم مستند: النوع المعلن أولاً والامتداد بديلاً', () => {
  // صور: النوع من الخادم.
  assert.equal(isImageAppealAttachmentFile({ path: 'u/photo.png', mime: 'image/png' }), true);
  assert.equal(isImageAppealAttachmentFile({ path: 'u/photo.jpg', mime: 'image/jpeg' }), true);
  assert.equal(isImageAppealAttachmentFile({ path: 'u/photo.webp', mime: 'image/webp' }), true);
  // مستندات: PDF/DOC/DOCX ليست صوراً.
  assert.equal(isImageAppealAttachmentFile({ path: 'u/report.pdf', mime: 'application/pdf' }), false);
  assert.equal(
    isImageAppealAttachmentFile({
      path: 'u/notes.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    }),
    false,
  );
  // نوع معلن غير صورة لا يُعرض في <img> حتى لو كان الامتداد صورة.
  assert.equal(isImageAppealAttachmentFile({ path: 'u/photo.png', mime: 'application/pdf' }), false);
  // نوع غائب: الامتداد وحده.
  assert.equal(isImageAppealAttachmentFile({ path: 'u/photo.webp', mime: null }), true);
  assert.equal(isImageAppealAttachmentFile({ path: 'u/report.pdf' }), false);
  assert.equal(isImageAppealAttachmentFile({ path: 'u/archive.zip', mime: null }), false);
  assert.equal(isImageAppealAttachmentFile(null), false);
});

test('نص الزر: «عرض الصورة» للصورة و«عرض المرفق» للمستند', () => {
  assert.equal(appealAttachmentActionLabel({ path: 'u/photo.png', mime: 'image/png' }), 'عرض الصورة');
  assert.equal(appealAttachmentActionLabel({ path: 'u/report.pdf', mime: 'application/pdf' }), 'عرض المرفق');
  assert.equal(appealAttachmentActionLabel(null), 'عرض المرفق');
  // اسم الملف وحده (بلا مجلد صاحبه) للعرض المختصر.
  assert.equal(appealAttachmentFileName({ path: 'user-id/photo.png' }), 'photo.png');
  assert.equal(appealAttachmentFileName({ path: '' }), 'مرفق');
});

test('التكبير: 1×..4× بخطوة 0.5 ولا يخرج عن الحدين', () => {
  assert.equal(APPEAL_IMAGE_MIN_ZOOM, 1);
  assert.equal(APPEAL_IMAGE_MAX_ZOOM, 4);
  assert.equal(APPEAL_IMAGE_ZOOM_STEP, 0.5);

  assert.equal(clampAppealImageZoom(0), 1);
  assert.equal(clampAppealImageZoom(-3), 1);
  assert.equal(clampAppealImageZoom(2.2), 2);
  assert.equal(clampAppealImageZoom(2.4), 2.5);
  assert.equal(clampAppealImageZoom(9), 4);
  assert.equal(clampAppealImageZoom(Number.NaN), 1);

  assert.equal(nextAppealImageZoom(1, 1), 1.5);
  assert.equal(nextAppealImageZoom(1, -1), 1);
  assert.equal(nextAppealImageZoom(3.5, 1), 4);
  assert.equal(nextAppealImageZoom(4, 1), 4);
  assert.equal(nextAppealImageZoom(1.5, -1), 1);
});

test('قسم الطعون: الزر تحت الشرح مباشرة والصورة تُفتح داخل التطبيق', () => {
  const chatIndex = appeals.indexOf('aani-console-chat');
  const explanationIndex = appeals.indexOf('data-testid="appeal-explanation"');
  const attachmentsIndex = appeals.indexOf('data-testid="appeal-attachments"');

  // الزر بعد شرح الطعن (السبب والملاحظات)، وكلاهما داخل محادثة الطعن.
  assert.ok(chatIndex > 0 && explanationIndex > chatIndex, 'الشرح داخل المحادثة');
  assert.ok(attachmentsIndex > explanationIndex, 'زر العرض تحت الشرح لا فوقه');

  // المرفقات تُقرأ للمسؤول المخوّل وحده.
  assert.match(appeals, /fetchAppealAttachments/);
  // الرابط الموقّع القصير نفسه، وللمسار وحده.
  assert.match(appeals, /appealAttachmentSignedUrl\(attachment\.path\)/);
  assert.match(appeals, /setImageViewer\(\{ path: attachment\.path, url: result\.url \}\)/);
  // المستند وحده يُفتح بتبويب عرض، والصورة لا تمرّ بـwindow.open.
  const imageBranch = appeals.indexOf('isImageAppealAttachmentFile(attachment)');
  const documentBranch = appeals.indexOf('window.open(result.url');
  assert.ok(imageBranch > 0 && documentBranch > imageBranch, 'الصورة تُعرض داخل التطبيق أولاً');

  // تعدد المرفقات: كل مرفق بزرّه، ولا رابط معروض في الصفحة.
  assert.match(appeals, /attachments\.map\(/);
  assert.doesNotMatch(appeals, /<a\s/);
  assert.doesNotMatch(appeals, /\{result\.url\}/);
  assert.match(appeals, /setImageViewer\(null\)/);
  assert.match(appeals, /appealAttachmentActionLabel\(attachment\)/);
});

test('العارض: إغلاق بزر وEscape، وتكبير وتصغير داخل التطبيق', () => {
  assert.match(viewer, /createPortal/);
  assert.match(viewer, /data-testid="appeal-image-viewer"/);
  assert.match(viewer, /data-testid="appeal-image"/);
  assert.match(viewer, /data-testid="appeal-image-close"/);
  assert.match(viewer, /data-testid="appeal-image-zoom-in"/);
  assert.match(viewer, /data-testid="appeal-image-zoom-out"/);
  assert.match(viewer, /event\.key === 'Escape'/);
  assert.match(viewer, /nextAppealImageZoom/);
  // لا تبويب جديد ولا رابط معروض: الرابط في src الصورة وحدها (مرة واحدة).
  assert.doesNotMatch(viewer, /window\.open/);
  assert.equal((viewer.match(/\{src\}/g) ?? []).length, 1);

  assert.match(css, /\.aani-console-viewer \{/);
  assert.match(css, /z-index: 2147483600/);
  assert.match(css, /\.aani-console-viewer__stage \{[^}]*overflow: auto/);
});

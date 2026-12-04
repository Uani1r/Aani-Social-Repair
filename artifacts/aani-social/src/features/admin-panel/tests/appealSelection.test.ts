/**
 * حارس اختيار مرفق الطعن + عقد النموذج — بلا React ولا متصفح ولا شبكة.
 *
 * يُثبت السباق الذي كان يسمح بإرسال ملف قديم أو باستبدال أحدث نتيجةً بقديمة:
 *   * الاختيار الجديد يُبطل ما قبله، فلا تُقبل نتيجة اختيار قديم.
 *   * الإلغاء (إزالة الملف أو مغادرة الشاشة) يُبطل كل اختيار مفتوح.
 *   * النموذج: حالة «جارٍ تجهيز الصورة...»، زر إرسال معطّل أثناء التجهيز،
 *     ومسح الملف السابق عند فتح اختيار جديد.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createAppealSelectionGate } from '../services/appealSelection';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const form = read('../components/suspension/SuspensionAppealForm.tsx');
const screen = read('../components/SuspensionScreen.tsx');
const css = read('../components/SuspensionScreen.css');

test('حارس الاختيار: أحدث اختيار يُبطل ما قبله', () => {
  const gate = createAppealSelectionGate();

  const first = gate.begin();
  const second = gate.begin();

  assert.equal(gate.isCurrent(first), false);
  assert.equal(gate.isCurrent(second), true);
  // نتيجة الاختيار الأول لا تُقبل، والأحدث تُقبل.
  assert.equal(gate.settle(first, 'first.png'), null);
  assert.equal(gate.settle(second, 'second.png'), 'second.png');
  // نفس الرمز يُقبل مرة أخرى (لا يستهلكه settle).
  assert.equal(gate.settle(second, 'second.png'), 'second.png');
});

test('حارس الاختيار: تبديل سريع — النتائج المتأخرة لا تستبدل الأحدث', () => {
  const gate = createAppealSelectionGate();
  const tokens = [gate.begin(), gate.begin(), gate.begin(), gate.begin()];

  // الأحدث يصل أولاً، ثم تصل نتائج الاختيارات السابقة متأخرة.
  assert.equal(gate.settle(tokens[3], 'd.png'), 'd.png');
  assert.equal(gate.isCurrent(tokens[3]), true);
  assert.equal(gate.settle(tokens[1], 'b.png'), null);
  assert.equal(gate.settle(tokens[0], 'a.png'), null);
  assert.equal(gate.settle(tokens[2], 'c.png'), null);
  assert.equal(gate.isCurrent(tokens[3]), true);
});

test('حارس الاختيار: الإلغاء يُسقط النتيجة المنتظرة', () => {
  const gate = createAppealSelectionGate();
  const token = gate.begin();

  gate.cancel();

  assert.equal(gate.isCurrent(token), false);
  assert.equal(gate.settle(token, 'photo.png'), null);

  // اختيار جديد بعد الإلغاء يُقبل عادةً.
  const next = gate.begin();
  assert.equal(gate.settle(next, 'photo.png'), 'photo.png');
});

test('نموذج الطعن: تجهيز ظاهر، إرسال معطّل، وملف سابق ممسوح', () => {
  // الحارس الحقيقي مستخدم في النموذج.
  assert.match(form, /createAppealSelectionGate/);
  assert.match(form, /const selection = useRef\(createAppealSelectionGate\(\)\)/);
  const tokenIndex = form.indexOf('const token = selection.current.begin();');
  const clearIndex = form.indexOf('setFile(null);\n    setPreviewUrl(null);\n    setPreparing(true);');
  const settleIndex = form.indexOf('const prepared = selection.current.settle(token, candidate);');
  assert.ok(tokenIndex > 0, 'كل اختيار يفتح رمزاً');
  assert.ok(clearIndex > tokenIndex, 'الاختيار الجديد يمسح الملف السابق قبل التجهيز');
  assert.ok(settleIndex > clearIndex, 'النتيجة تُقبل بالرمز بعد انتهاء التجهيز');
  assert.match(form, /if \(!prepared\) return;/);

  // حالة واضحة أثناء التجهيز.
  assert.match(form, /const \[preparing, setPreparing\] = useState\(false\)/);
  assert.match(form, /data-testid="suspension-preparing"/);
  assert.match(form, /role="status"/);
  assert.match(form, /جارٍ تجهيز الصورة/);
  assert.match(css, /\.aani-susp__preparing/);
  assert.match(css, /@keyframes aani-susp-spin/);

  // زر الإرسال معطّل أثناء التجهيز، وكل مسارات الإرسال تتحقق منه.
  assert.match(form, /disabled=\{busy \|\| preparing\}/);
  assert.match(form, /جارٍ التجهيز/);
  assert.match(form, /if \(busy \|\| preparing\) return;/);

  // مغادرة الشاشة تُبطل التجهيز الجاري.
  assert.match(form, /selection.current.cancel\(\)/);
});

test('شاشة التعطيل: تجهيز المرفق قابل للحقن في اختبار المتصفح', () => {
  assert.match(screen, /prepareAttachment\?: \(file: File\) => Promise<File>/);
  assert.match(screen, /prepareAttachment=\{prepareAttachment\}/);
  // الافتراضي هو الضغط الحقيقي، فلا يتغيّر سلوك الإنتاج.
  assert.match(form, /prepareAttachment = prepareAppealAttachment/);
});

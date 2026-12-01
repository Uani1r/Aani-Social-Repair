/**
 * حارس ثابت لترتيب خطافات App: يمنع تكرار الخطأ الذي أسقط التطبيق بعد PR #156.
 *
 * الخطأ الذي وقع فعلاً:
 *   1. `useRoute` داخل Array.some في App (خطاف داخل callback: عدد الخطافات
 *      يعتمد على المسار الحالي).
 *   2. `useLocation` في App بعد شرطي عودة مبكرين (authLoading / legalDocument)،
 *      فعدد الخطافات يختلف بين رسم الانتظار ورسم الدخول/القشرة.
 *
 * النتيجة في الحالتين: «Rendered more hooks than during the previous render»
 * أثناء الرسم ← الحاجز العام يعرض «Something went wrong» بدل التطبيق.
 *
 * الاختبار يقرأ المصدر لا التشغيل: اختبار المتصفح (app-runtime.spec.ts) يُثبت
 * السلوك، وهذا يُثبت الشكل. الاثنان معاً يمنعان العودة.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const source = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8');

/** يُزيل التعليقات (// و /* *\/) قبل البحث عن نداءات الخطافات. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*$/gm, '');
}

const appStart = source.indexOf('function App()');
const appEnd = source.indexOf('export default App;');

describe('App: ترتيب خطافات React ثابت في كل رسم', () => {
  it('يحتوي على دالة App ونهايتها', () => {
    assert.notStrictEqual(appStart, -1);
    assert.notStrictEqual(appEnd, -1);
    assert.ok(appEnd > appStart);
  });

  it('لا خطاف React بعد أول شرط عودة مبكر', () => {
    const body = stripComments(source.slice(appStart, appEnd));
    const firstEarlyReturn = body.search(/\n {2}if \(/);
    assert.notStrictEqual(
      firstEarlyReturn,
      -1,
      'App يجب أن يُبقي بوابة العودة المبكرة (انتظار/شروط)',
    );
    const afterGate = body.slice(firstEarlyReturn);
    const hooks = afterGate.match(/\buse[A-Z][A-Za-z0-9_]*\(/g) ?? [];
    assert.deepEqual(
      hooks,
      [],
      `خطافات بعد شرط عودة مبكر (تغيّر ترتيب الخطافات): ${hooks.join(', ')}`,
    );
  });

  it('لا خطاف React داخل callback على مصفوفة', () => {
    const cleaned = stripComments(source);
    const offenders = cleaned.match(/\.(some|map|filter|forEach)\([\s\S]{0,200}?use[A-Z][A-Za-z0-9_]*\(/g) ?? [];
    assert.deepEqual(
      offenders,
      [],
      `خطاف داخل callback على مصفوفة: ${offenders.join(' | ')}`,
    );
  });

  it('قرار المسار غير المعروف يعيش في مكوّن داخل WouterRouter', () => {
    assert.ok(!/const \[match\] = useRoute\(path\)/.test(source));
    assert.ok(source.includes('<RouteNotFound />'));
  });
});

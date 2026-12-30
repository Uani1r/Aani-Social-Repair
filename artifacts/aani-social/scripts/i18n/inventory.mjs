#!/usr/bin/env node
/**
 * مولّد جرد نصوص الترجمة (ar / ckb / en) لتطبيق آني — تحليل AST.
 *
 * يفحص كل ملفات الواجهة في `src` بمحلّل TypeScript ويستخرج:
 *  - النصوص الظاهرة للمستخدم داخل JSX (JSXText).
 *  - النصوص في خصائص aria-label / title / placeholder / alt / label.
 *  - نصوص toast / alert / confirm / prompt.
 *  - النصوص العربية الثابتة داخل أي literal أو template (مع استثناءات موثّقة).
 *  - النصوص الإنجليزية الظاهرة في JSX والخصائص دون المرور عبر i18n.
 *  - المفاتيح المستخدمة فعلياً، والمفاتيح الناقصة من ملفات اللغة، والمفاتيح غير المستخدمة.
 *
 * التعليقات لا تُحسب لأن AST لا يحتويها أصلاً، وأسماء المسارات والمستوردات
 * وأنماط className لا تُحسب نصوصاً ظاهرة.
 *
 * الناتج يُكتب في `docs/I18N_AR_CKB_INVENTORY.md`. التشغيل:
 *   node artifacts/aani-social/scripts/i18n/inventory.mjs
 */
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, '..', '..');
const srcRoot = join(appRoot, 'src');
const docPath = join(appRoot, 'docs', 'I18N_AR_CKB_INVENTORY.md');

const ARABIC = /[\u0600-\u06FF]/;
const LATIN_LETTER = /[A-Za-z]/;
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);
const SKIPPED_DIRS = new Set(['test', 'locales', '__snapshots__', 'node_modules']);
const UI_ATTRIBUTES = new Set([
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'title',
  'placeholder',
  'alt',
  'label',
]);
const UI_CALLS = new Set(['alert', 'confirm', 'prompt']);
const TOAST_METHODS = new Set(['error', 'success', 'info', 'warning', 'message']);

function sectionOf(filePath) {
  const p = filePath.split(sep).join('/');
  const rules = [
    [/pages\/AuthPage\.tsx$/, 'auth'],
    [/components\/(auth|PasswordRecoverySheet)/, 'auth'],
    [/pages\/OnboardingPage\.tsx$/, 'onboarding'],
    [/pages\/MessagesPage\.tsx$|components\/Chat|components\/messages\/|lib\/messages/, 'messages'],
    [/pages\/FeedPage\.tsx$|components\/FeedPostCard|Sheet$/, 'feed'],
    [/pages\/SearchPage\.tsx$|components\/UserSuggestionCard/, 'search'],
    [/pages\/ReelsPage\.tsx$|components\/ReelSlide|FeedReelViewer/, 'reels'],
    [/pages\/ProfilePage\.tsx$|components\/Profile|features\/profile/, 'profile'],
    [/NotificationsModal|lib\/notification|modules\/notification/, 'notifications'],
    [/ProfileSettingsPreferences|pages\/AccountSettingsPage|components\/SettingsModal/, 'settings'],
    [/features\/admin-panel|pages\/AdminSandbox/, 'admin'],
    [/components\/CallManager|lib\/call/, 'calls'],
    [/components\/ads|lib\/ads\//, 'ads'],
    [/components\/gifts|lib\/gifts|lib\/golden|lib\/flower/, 'gifts'],
    [/features\/qi-payments|pages\/QiPurchasesPage/, 'payments'],
    [/components\/CommentsDrawer|components\/Comment|components\/comments\//, 'comments'],
    [/components\/StoriesBar|components\/Stor|components\/story\//, 'stories'],
    [/components\/share\/|ShareSheet|components\/shell\/Shell|components\/Shell/, 'common'],
    [/components\/global|GlobalError|error-boundary/, 'errors'],
    [/^lib\//, 'common'],
  ];
  for (const [pattern, section] of rules) {
    if (pattern.test(p)) return section;
  }
  return 'common';
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      if (SKIPPED_DIRS.has(entry)) continue;
      walk(full, out);
      continue;
    }
    if (/\.test\.(t|j)sx?$/.test(entry)) continue;
    if (entry.endsWith('.d.ts')) continue;
    if (!EXTENSIONS.has(entry.slice(entry.lastIndexOf('.')))) continue;
    out.push(full);
  }
  return out;
}

function flatten(value, prefix = '', out = new Map()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') out.set(path, child);
    else if (child && typeof child === 'object') flatten(child, path, out);
  }
  return out;
}

const locales = Object.fromEntries(
  ['ar', 'ckb', 'en'].map(code => [
    code,
    flatten(JSON.parse(readFileSync(join(srcRoot, 'i18n', 'locales', `${code}.json`), 'utf8'))),
  ]),
);

function classifyText(text, node, parent) {
  const value = text.replace(/\s+/g, ' ').trim();
  if (!value) return 'فارغ';
  if (value.length <= 1) return 'رمز مفرد';
  if (/@keyframes|@media|transform:|animation:|rgba?\(|var\(--/.test(value)) return 'كود CSS';
  if (node.parent && ts.isJsxElement(node.parent) && /^style$/.test(node.parent.openingElement.tagName.getText())) return 'كود CSS';
  if (/^(https?:|data:|blob:|mailto:|tel:)/i.test(value)) return 'معرّف/رابط';
  if (/^[\w@#./:[\]-]+$/.test(value) && !ARABIC.test(value)) return 'معرّف تقني';
  if (/^[\d\s٠-٩۰-۹.,:%/+-]+$/.test(value)) return 'رقم/رمز';
  if (parent && ts.isImportDeclaration(parent)) return 'مسار استيراد';
  if (parent && ts.isExportDeclaration(parent)) return 'مسار تصدير';
  if (parent && ts.isCallExpression(parent)) {
    const callee = parent.expression.getText().slice(0, 80);
    if (/\bconsole\.(log|error|warn|info|debug)\b/.test(callee)) return 'سجل تقني (console)';
    if (ts.isNewExpression(parent) && /Error$/.test(callee)) return 'رسالة خطأ داخلية';
    if (/^throw\b/.test(callee)) return 'رسالة خطأ داخلية';
  }
  if (parent && ts.isNewExpression(parent)) {
    const callee = parent.expression.getText();
    if (/Error$/.test(callee)) return 'رسالة خطأ داخلية';
  }
  return '';
}

const files = walk(srcRoot).sort();
const keyUses = new Map();
const remaining = [];
const exclusions = new Map();
const converted = [];
const untranslatedEnglish = [];
let keyCallCount = 0;

for (const file of files) {
  const rel = relative(srcRoot, file).split(sep).join('/');
  const source = readFileSync(file, 'utf8');
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const usesI18n = /from ['"](@\/i18n|\.{1,2}\/[^'"]*i18n)['"]/.test(source) || /useTranslation\s*\(/.test(source);

  let fileKeys = 0;
  let fileRemaining = 0;
  const seenInFile = new Set();

  const report = (node, text, kindLabel, forcedReason = '') => {
    const value = text.replace(/\s+/g, ' ').trim();
    if (!value) return;
    const keyId = `${node.getStart(sf)}:${value.slice(0, 80)}`;
    if (seenInFile.has(keyId)) return;
    seenInFile.add(keyId);
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const parent = node.parent;
    let reason = forcedReason || classifyText(value, node, parent);
    // جدول أرقام/حروف التطبيع في البحث ليس نص واجهة.
    if (!reason && /SearchPage\.tsx$/.test(rel) && value.length <= 2 && /^[٠-٩۰-۹اأإآهةيىوئ'\s]+$/.test(value)) {
      reason = 'جدول تطبيع للبحث';
    }
    if (!reason && /^['"]?[a-z0-9:_-]+['"]?$/i.test(value) && !ARABIC.test(value) && kindLabel !== 'JSX') {
      reason = 'معرّف تقني';
    }
    if (reason) {
      exclusions.set(reason, (exclusions.get(reason) ?? 0) + 1);
      return;
    }
    remaining.push({
      file: rel,
      line,
      text: value.slice(0, 160),
      section: sectionOf(rel),
      kind: kindLabel,
      status: usesI18n ? 'الملف محوَّل — النص لم يُحوَّل' : 'الملف غير محوَّل',
    });
    fileRemaining += 1;
  };

  const visit = (node) => {
    // مفاتيح الترجمة المستخدمة فعلياً.
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const calleeName = ts.isIdentifier(expr) ? expr.text : '';
      if (calleeName === 't' || calleeName === 'translate') {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg) && arg.text.includes('.')) {
          const key = arg.text;
          const list = keyUses.get(key) ?? [];
          list.push(rel);
          keyUses.set(key, list);
          fileKeys += 1;
          keyCallCount += 1;
        }
      }
      if (calleeName === 'translateIn') {
        const arg = node.arguments[1];
        if (arg && ts.isStringLiteralLike(arg) && arg.text.includes('.')) {
          const key = arg.text;
          const list = keyUses.get(key) ?? [];
          list.push(rel);
          keyUses.set(key, list);
          fileKeys += 1;
          keyCallCount += 1;
        }
      }
      // toast.success/etc و alert/confirm/prompt.
      if (ts.isPropertyAccessExpression(expr)) {
        const base = ts.isIdentifier(expr.expression) ? expr.expression.text : '';
        if (base === 'toast' && TOAST_METHODS.has(expr.name.text)) {
          const arg = node.arguments[0];
          if (arg && ts.isStringLiteralLike(arg)) report(node, arg.text, 'toast/alert');
          if (arg && ts.isTemplateExpression(arg)) report(node, templateText(arg), 'toast/alert (ديناميكي)');
        }
      }
      if (ts.isIdentifier(expr) && UI_CALLS.has(expr.text)) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) report(node, arg.text, 'toast/alert');
        if (arg && ts.isTemplateExpression(arg)) report(node, templateText(arg), 'toast/alert (ديناميكي)');
      }
    }

    // سمات JSX الظاهرة.
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(sf);
      if (UI_ATTRIBUTES.has(name) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          report(node.initializer, node.initializer.text, 'سمة JSX');
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          const expr = node.initializer.expression;
          if (ts.isStringLiteralLike(expr)) report(expr, expr.text, 'سمة JSX');
          if (ts.isTemplateExpression(expr)) report(expr, templateText(expr), 'سمة JSX (ديناميكي)');
        }
      }
    }

    // نص JSX المباشر.
    if (ts.isJsxText(node)) {
      const text = node.getText(sf).replace(/\s+/g, ' ').trim();
      if (text && (ARABIC.test(text) || (LATIN_LETTER.test(text) && /[A-Za-z]{2,}/.test(text)))) {
        report(node, text, 'JSX');
      }
    }

    // تعبير JSX نصي: {'...'} أو {`...`}.
    if (ts.isJsxExpression(node) && node.parent && ts.isJsxElement(node.parent)) {
      const expr = node.expression;
      if (expr && ts.isStringLiteralLike(expr) && (ARABIC.test(expr.text) || /[A-Za-z]{2,}/.test(expr.text))) {
        report(expr, expr.text, 'JSX');
      }
      if (expr && ts.isTemplateExpression(expr) && (ARABIC.test(templateText(expr)) || /[A-Za-z]{2,}/.test(templateText(expr)))) {
        report(expr, templateText(expr), 'JSX (ديناميكي)');
      }
    }

    // كل literal عربي متبقٍ في الشيفرة (سواء ظهر في JSX أم لا).
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const text = node.text;
      if (ARABIC.test(text) && !isAlreadyUiNode(node)) {
        report(node, text, 'literal عربي');
      }
    }
    if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (ARABIC.test(node.text)) {
        const full = node.parent && ts.isTemplateExpression(node.parent)
          ? templateText(node.parent)
          : node.getText(sf);
        report(node, full, node.parent && ts.isTemplateExpression(node.parent) ? 'ديناميكي (template)' : 'literal عربي');
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(sf);

  if (usesI18n) converted.push({ file: rel, keys: fileKeys, remaining: fileRemaining });
}

function templateText(node) {
  let out = node.head.text;
  for (const span of node.templateSpans) {
    out += '${…}' + span.literal.text;
  }
  return out;
}

function isAlreadyUiNode(node) {
  let current = node.parent;
  if (current && ts.isJsxExpression(current) && current.expression === node) return true;
  if (current && ts.isJsxAttribute(current)) {
    const name = current.name.getText();
    if (UI_ATTRIBUTES.has(name)) return true;
  }
  if (current && ts.isCallExpression(current)) {
    const expr = current.expression;
    if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === 'toast' && TOAST_METHODS.has(expr.name.text)) return true;
    if (ts.isIdentifier(expr) && UI_CALLS.has(expr.text)) return true;
  }
  return false;
}

// مفاتيح ناقصة/غير مستخدمة/قيم فارغة.
const allKeys = new Set(locales.ar.keys());
const missingIn = { ar: [], ckb: [], en: [] };
for (const code of ['ar', 'ckb', 'en']) {
  const set = new Set(locales[code].keys());
  for (const key of allKeys) if (!set.has(key)) missingIn[code].push(key);
  for (const key of set) if (!allKeys.has(key)) allKeys.add(key);
}
for (const key of keyUses.keys()) {
  if (!locales.ar.has(key)) missingIn.ar.push(key);
}
const usedKeys = [...keyUses.keys()].sort();
const unusedKeys = [...locales.ar.keys()].filter(key => !keyUses.has(key)).sort();
const emptyValues = [];
for (const code of ['ar', 'ckb', 'en']) {
  for (const [key, value] of locales[code]) {
    if (!value.trim()) emptyValues.push(`${code}:${key}`);
  }
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

const remainingByFile = new Map();
for (const entry of remaining) {
  remainingByFile.set(entry.file, (remainingByFile.get(entry.file) ?? 0) + 1);
}
const remainingFiles = [...remainingByFile.entries()].sort((a, b) => b[1] - a[1]);
const convertedSorted = converted.sort((a, b) => a.file.localeCompare(b.file));
const convertedSet = new Set(convertedSorted.map(entry => entry.file));
const arabicRemaining = remaining.filter(entry => ARABIC.test(entry.text));
const englishRemaining = remaining.filter(entry => !ARABIC.test(entry.text) && LATIN_LETTER.test(entry.text));
const otherRemaining = remaining.filter(entry => !ARABIC.test(entry.text) && !LATIN_LETTER.test(entry.text));

const out = [];
out.push('# جرد نصوص الترجمة ar / ckb / en');
out.push('');
out.push('> هذا الملف **مولَّد آلياً** بالتشغيل:');
out.push('> `node artifacts/aani-social/scripts/i18n/inventory.mjs`.');
out.push('> لا تُحرَّر جداوله يدوياً — عدّل الكود ثم أعد التشغيل.');
out.push('');
out.push('## 1. المنهجية');
out.push('');
out.push('- التحليل يجري على شجرة AST من TypeScript (`typescript.createSourceFile`) وليس regex فقط.');
out.push('- يُفحص: JSXText، وسمات `aria-label` و`title` و`placeholder` و`alt` و`label`،');
out.push('  واستدعاءات `toast.*` و`alert` و`confirm` و`prompt`، وكل literal أو template عربي،');
out.push('  والنصوص الإنجليزية الظاهرة في JSX والسمات دون المرور بـ i18n.');
out.push('- التعليقات ومستوردات المسارات و`className` وأكواد CSS لا تُعدّ نصوص واجهة.');
out.push('- يُعدّ النص مغطّى فقط إذا كان موضع عرضه مربوطاً بـ `t()`/`translateIn()`، لا بمجرد وجود مفتاح في JSON.');
out.push('- الفحص لا يكتشف تلقائياً النصوص المولّدة من الخادم أو المخزّنة في قاعدة البيانات (تُعالج في كود العرض، مثل server message mapping).');
out.push('- الاتجاه: ar وckb من اليمين إلى اليسار (rtl)، وen من اليسار إلى اليمين (ltr).');
out.push('');
out.push('## 2. أرقام الجرد الحالية');
out.push('');
out.push(`- ملفات المصدر المفحوصة (AST): ${files.length}`);
out.push(`- الملفات التي تستورد i18n: ${convertedSorted.length}`);
out.push(`- مفاتيح i18n مستخدمة فعلياً في الكود: ${usedKeys.length} (موضع استدعاء: ${keyCallCount})`);
out.push(`- إجمالي المفاتيح في ar.json: ${locales.ar.size} / ckb.json: ${locales.ckb.size} / en.json: ${locales.en.size}`);
out.push(`- مفاتيح غير مستخدمة في الكود: ${unusedKeys.length}`);
out.push(`- مفاتيح ناقصة: ar=${missingIn.ar.length} ckb=${missingIn.ckb.length} en=${missingIn.en.length}`);
out.push(`- قيم فارغة: ${emptyValues.length}`);
out.push(`- نصوص واجهة ثابتة غير محوَّلة إلى i18n: ${remaining.length} (عربية: ${arabicRemaining.length}، إنجليزية: ${englishRemaining.length}، أخرى بلا حروف عربية/لاتينية: ${otherRemaining.length})`);
out.push('');
out.push('### أسباب الاستثناء (نصوص لا تظهر للمستخدم أو تقنية)');
out.push('');
out.push('| السبب | العدد |');
out.push('|---|---|');
for (const [reason, count] of [...exclusions.entries()].sort((a, b) => b[1] - a[1])) {
  out.push(`| ${escapeCell(reason)} | ${count} |`);
}
out.push('');
out.push('## 3. الملفات المحوَّلة إلى i18n');
out.push('');
out.push('| الملف | مفاتيح مستخدمة | نصوص واجهة مترجمة | نصوص واجهة متبقية |');
out.push('|---|---|---|---|');
for (const entry of convertedSorted) {
  out.push(`| [${escapeCell(entry.file)}](../src/${escapeCell(entry.file)}) | ${entry.keys} | ${entry.keys > 0 ? 'نعم' : '—'} | ${entry.remaining} |`);
}
out.push('');
out.push('## 4. الملفات التي ما زالت تحتوي نصوص واجهة غير مترجمة (مرتّبة بالعدد)');
out.push('');
out.push('| الملف | القسم | عدد النصوص | محوَّل؟ |');
out.push('|---|---|---|---|');
for (const [file, count] of remainingFiles) {
  out.push(`| [${escapeCell(file)}](../src/${escapeCell(file)}) | ${sectionOf(file)} | ${count} | ${convertedSet.has(file) ? 'نعم (جزئياً)' : 'لا'} |`);
}
out.push('');
out.push('## 5. المفاتيح الناقصة أو غير المستخدمة');
out.push('');
out.push(`- ناقصة من ar (${missingIn.ar.length}): ${missingIn.ar.map(key => `\`${key}\``).join(', ') || 'لا يوجد'}`);
out.push(`- ناقصة من ckb (${missingIn.ckb.length}): ${missingIn.ckb.map(key => `\`${key}\``).join(', ') || 'لا يوجد'}`);
out.push(`- ناقصة من en (${missingIn.en.length}): ${missingIn.en.map(key => `\`${key}\``).join(', ') || 'لا يوجد'}`);
out.push(`- قيم فارغة (${emptyValues.length}): ${emptyValues.map(key => `\`${key}\``).join(', ') || 'لا يوجد'}`);
out.push(`- غير مستخدمة (${unusedKeys.length}): ${unusedKeys.map(key => `\`${key}\``).join(', ') || 'لا يوجد'}`);
out.push('');
out.push('## 6. قائمة النصوص غير المحوَّلة (تفصيل كامل)');
out.push('');
out.push(`<details><summary>${remaining.length} نصاً — المسار والسطر والنص والقسم والنوع</summary>`);
out.push('');
out.push('| المسار | السطر | النص | القسم | النوع | الحالة |');
out.push('|---|---|---|---|---|---|');
for (const entry of remaining) {
  out.push(`| ${escapeCell(entry.file)} | ${entry.line} | ${escapeCell(entry.text)} | ${entry.section} | ${entry.kind} | ${escapeCell(entry.status)} |`);
}
out.push('');
out.push('</details>');
out.push('');
out.push('## 7. اختبار الحروف الكردية والخطوط');
out.push('');
out.push('- الحروف المختبرة: ڤ گ چ پ ژ ڵ ڕ ێ ۆ ە.');
out.push('- اختبار الوحدة يتحقق من وجودها داخل `ckb.json` ومن إدراجها في نص مع interpolation وأرقام.');
out.push('- في `src/index.css` بديل خطوط للكردية وحدها عبر `html[lang="ckb"] body *`، فلا يمسّ العربية ولا الإنجليزية.');
out.push('- اختبار المتصفح `tests/browser/i18n-ckb.spec.ts` يعمل على التطبيق الحقيقي ويتحقق من الاتجاه والتبديل.');

mkdirSync(dirname(docPath), { recursive: true });
writeFileSync(docPath, out.join('\n') + '\n', 'utf8');
console.log(`inventory: ${files.length} files, ${convertedSorted.length} i18n files, ${usedKeys.length} keys used, ${remaining.length} untranslated UI strings (${arabicRemaining.length} ar / ${englishRemaining.length} en / ${otherRemaining.length} other), ${unusedKeys.length} unused keys, ${emptyValues.length} empty -> ${relative(appRoot, docPath)}`);

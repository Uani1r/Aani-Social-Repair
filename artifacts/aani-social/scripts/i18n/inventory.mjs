#!/usr/bin/env node
/**
 * مولّد جرد نصوص الترجمة (ar / ckb / en) لتطبيق آني.
 *
 * يفحص كل ملفات الواجهة في `src` ويستخرج:
 *  - كل مفتاح ترجمة مستخدم فعلاً في الكود (`t('...')` و`translateIn('...')`)؛
 *  - كل نص عربي ثابت ما زال مكتوباً في المصدر (literal أو نص JSX) ولم يُحوَّل
 *    إلى مفتاح، مع مساره ورقم سطره وقسمه؛
 *  - الملفات المحوَّلة (التي تستورد وحدة i18n) ونسبة ما بقي فيها.
 *
 * الترجمة تعمل فوق i18next وreact-i18next (انظر `src/i18n/index.ts`)، وهذا
 * الجرد يفحص المصدر وحده فلا يحتاج تشغيل التطبيق ولا شبكة.
 *
 * الناتج يُكتب في `docs/I18N_AR_CKB_INVENTORY.md`. التشغيل:
 *   node artifacts/aani-social/scripts/i18n/inventory.mjs
 * لا شبكة ولا اعتماديات خارجية.
 */
import { readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, '..', '..');
const srcRoot = join(appRoot, 'src');
const docPath = join(appRoot, 'docs', 'I18N_AR_CKB_INVENTORY.md');

const ARABIC = /[\u0600-\u06FF]/;
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx']);
const SKIPPED_DIRS = new Set(['test', 'locales', '__snapshots__', 'node_modules']);

/** القسم الذي يتبع له الملف حسب مجلد الترجمة (domains في locales/*.json). */
function sectionOf(path) {
  const p = path.split(sep).join('/');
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
    [/ProfileSettingsPreferences|pages\/AccountSettingsPage/, 'settings'],
    [/features\/admin-panel|pages\/AdminSandbox/, 'admin'],
    [/components\/CallManager|lib\/call/, 'calls'],
    [/components\/ads|lib\/ads\//, 'ads'],
    [/components\/gifts|lib\/gifts|lib\/golden|lib\/flower/, 'gifts'],
    [/features\/qi-payments|pages\/QiPurchasesPage/, 'payments'],
    [/components\/CommentsDrawer|components\/Comment|components\/comments\//, 'comments'],
    [/components\/Stor|components\/story\//, 'stories'],
    [/components\/share\/|ShareSheet|components\/Shell|components\/shell\//, 'common'],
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

/** أسباب استثناء النص من الترجمة. */
function classifyExclusion(text, line, isJsxText) {
  if (/^\s*(\/\/|\*|\/\*|\*\/)/.test(line)) return 'تعليق';
  if (/console\.(log|error|warn|info|debug)/.test(line)) return 'سجل تقني (console)';
  if (/encodeURIComponent|mailto:/.test(line)) return 'قالب بريد/رابط';
  if (/throw new Error\(/.test(line) && /^[a-z]/.test(text)) return 'رسالة خطأ داخلية (بالإنجليزية)';
  if (/^(https?:|data:|blob:)/.test(text)) return 'معرّف/رابط';
  if (!isJsxText && /^[\w.[\]-]+$/.test(text)) return 'معرّف تقني';
  if (isJsxText && text.length <= 1) return 'رمز مفرد';
  return '';
}

const files = walk(srcRoot).sort();
const convertedFiles = [];
const remaining = [];
const excludedCounts = new Map();
const keysUsed = new Map();
let totalKeysUsed = 0;
let totalRemaining = 0;

for (const file of files) {
  const rel = relative(srcRoot, file).split(sep).join('/');
  const source = readFileSync(file, 'utf8');
  const usesI18n = /from ['"](@\/i18n|\.{1,2}\/[^'"]*i18n)['"]/.test(source)
    || /useTranslation\s*\(/.test(source);
  const lines = source.split('\n');

  // المفاتيح المستخدمة فعلاً في هذا الملف.
  let fileKeys = 0;
  for (const line of lines) {
    const keyRegex = /\b(?:t|translateIn)\s*\(\s*['"]([A-Za-z0-9_.-]+)['"]/g;
    let match;
    while ((match = keyRegex.exec(line)) !== null) {
      const key = match[1];
      if (!key.includes('.')) continue;
      const current = keysUsed.get(key) ?? [];
      current.push(rel);
      keysUsed.set(key, current);
      fileKeys += 1;
      totalKeysUsed += 1;
    }
  }

  // النصوص العربية الثابتة الباقية في المصدر.
  let fileRemaining = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!ARABIC.test(line)) continue;
    const isComment = /^\s*(\/\/|\*|\/\*|\*\/)/.test(line);
    const quoted = [];
    if (!isComment) {
      const literalRegex = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
      let match;
      while ((match = literalRegex.exec(line)) !== null) {
        if (ARABIC.test(match[2])) quoted.push({ text: match[2], jsx: false });
      }
    }
    const entries = quoted;
    if (!isComment && quoted.length === 0) {
      // نص JSX بين وسمين أو سطر إيضاح مرئي.
      const jsxText = line.replace(/^[^{}<]*>/, '').replace(/<.*$/, '').trim();
      if (ARABIC.test(jsxText)) entries.push({ text: jsxText, jsx: true });
    }
    if (entries.length === 0 && isComment) {
      excludedCounts.set('تعليق', (excludedCounts.get('تعليق') ?? 0) + 1);
      continue;
    }
    for (const entry of entries) {
      const reason = classifyExclusion(entry.text, line, entry.jsx);
      const isDynamic = /`/.test(line) && entry.text.includes('${');
      if (reason) {
        excludedCounts.set(reason, (excludedCounts.get(reason) ?? 0) + 1);
      }
      remaining.push({
        file: rel,
        line: index + 1,
        text: entry.text.replace(/\s+/g, ' ').slice(0, 140),
        section: sectionOf(rel),
        kind: entry.jsx ? 'ثابت (JSX)' : (isDynamic ? 'ديناميكي (template)' : 'ثابت'),
        status: usesI18n ? 'الملف محوَّل — نص لم يُحوَّل بعد' : 'الملف غير محوَّل',
        reason,
      });
      fileRemaining += 1;
      totalRemaining += 1;
    }
  }

  if (usesI18n) {
    convertedFiles.push({ file: rel, keys: fileKeys, remaining: fileRemaining });
  }
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

const sortedKeys = [...keysUsed.keys()].sort();
const convertedList = convertedFiles.sort((a, b) => a.file.localeCompare(b.file));
const remainingByFile = new Map();
for (const entry of remaining) {
  remainingByFile.set(entry.file, (remainingByFile.get(entry.file) ?? 0) + 1);
}
const remainingFiles = [...remainingByFile.entries()].sort((a, b) => b[1] - a[1]);

const lines = [];
lines.push('# جرد نصوص الترجمة ar / ckb / en');
lines.push('');
lines.push('> هذا الملف **مولَّد آلياً** بالتشغيل:');
lines.push('> `node artifacts/aani-social/scripts/i18n/inventory.mjs`.');
lines.push('> لا تُحرَّر جداوله يدوياً — عدّل الكود ثم أعد التشغيل.');
lines.push('');
lines.push('## 1. المنهجية');
lines.push('');
lines.push('- المصدر الوحيد للمفاتيح هو [ar.json](../src/i18n/locales/ar.json)، وهو اللغة');
lines.push('  الافتراضية و`fallbackLng = \'ar\'`.');
lines.push('- الكردية السورانية (ckb) بالحروف العربية في [ckb.json](../src/i18n/locales/ckb.json)');
lines.push('  وتحتوي كل مفاتيح `ar.json` دون نقص، والإنجليزية في [en.json](../src/i18n/locales/en.json).');
lines.push('- الاتجاه: ar وckb من اليمين إلى اليسار (rtl)، وen من اليسار إلى اليمين (ltr).');
lines.push('- المفاتيح منظّمة في المجالات: common, navigation, settings, auth, onboarding,');
lines.push('  profile, feed, posts, comments, messages, stories, reels, search, notifications,');
lines.push('  privacy, errors, validation, success, admin, gifts, ads, payments, media, calls,');
lines.push('  support, legal.');
lines.push('- الاختبار الآلي [i18n.test.ts](../src/i18n/i18n.test.ts) يثبت تطابق المفاتيح،');
lines.push('  وعدم وجود قيم فارغة أو مفاتيح مكررة، والعربية الافتراضية، والحفظ والاستعادة،');
lines.push('  وتبديل الاتجاه، والأولوية (الاختيار المحلي ثم تفضيل الحساب ثم العربية)،');
lines.push('  وعدم تأثر بقية التفضيلات، وصيغ الجمع، والحروف الكردية الخاصة.');
lines.push('');
lines.push('## 2. أرقام الجرد الحالية');
lines.push('');
lines.push(`- ملفات المصدر المفحوصة: ${files.length}`);
lines.push(`- الملفات المحوَّلة إلى مفاتيح i18n: ${convertedList.length}`);
lines.push(`- مفاتيح i18n مستخدمة في الكود: ${sortedKeys.length} (موضع استدعاء: ${totalKeysUsed})`);
lines.push(`- نصوص عربية ثابتة ما زالت في المصدر: ${totalRemaining}`);
lines.push('');
lines.push('### أسباب الاستثناء (لا تُترجم)');
lines.push('');
lines.push('| السبب | العدد | التوضيح |');
lines.push('|---|---|---|');
const exclusionNotes = {
  'تعليق': 'تعليق في الكود لا يراه المستخدم',
  'سجل تقني (console)': 'نص تشخيصي في السجلات لا يظهر للمستخدم',
  'قالب بريد/رابط': 'نص بريد يبقى عربياً لأنه يُرسل إلى فريق الدعم',
  'رسالة خطأ داخلية (بالإنجليزية)': 'نص تقني داخلي',
  'معرّف/رابط': 'معرّف لا يُترجم',
  'معرّف تقني': 'معرّف برمجي',
  'رمز مفرد': 'رمز أو علامة مفردة',
};
for (const [reason, count] of [...excludedCounts.entries()].sort((a, b) => b[1] - a[1])) {
  lines.push(`| ${escapeCell(reason)} | ${count} | ${escapeCell(exclusionNotes[reason] ?? '')} |`);
}
lines.push('');
lines.push('## 3. الملفات المحوَّلة إلى i18n');
lines.push('');
lines.push('| الملف | مفاتيح مستخدمة | نصوص عربية متبقية في الملف |');
lines.push('|---|---|---|');
for (const entry of convertedList) {
  lines.push(`| [${escapeCell(entry.file)}](../src/${escapeCell(entry.file)}) | ${entry.keys} | ${entry.remaining} |`);
}
lines.push('');
lines.push('## 4. الملفات التي ما زالت تحتوي نصوصاً عربية ثابتة (مرتّبة بالعدد)');
lines.push('');
lines.push('| الملف | القسم | عدد النصوص | محوَّل؟ |');
lines.push('|---|---|---|---|');
const convertedSet = new Set(convertedList.map(entry => entry.file));
for (const [file, count] of remainingFiles) {
  lines.push(`| [${escapeCell(file)}](../src/${escapeCell(file)}) | ${sectionOf(file)} | ${count} | ${convertedSet.has(file) ? 'نعم (جزئياً)' : 'لا'} |`);
}
lines.push('');
lines.push('## 5. المفاتيح المستخدمة في الكود');
lines.push('');
lines.push('| المفتاح | الملفات |');
lines.push('|---|---|');
for (const key of sortedKeys) {
  const filesForKey = [...new Set(keysUsed.get(key))].sort();
  lines.push(`| \`${escapeCell(key)}\` | ${filesForKey.map(file => escapeCell(file)).join(', ')} |`);
}
lines.push('');
lines.push('## 6. قائمة النصوص العربية الثابتة الباقية (تفصيل كامل)');
lines.push('');
lines.push(`<details><summary>${remaining.length} نصاً — المسار والنص والقسم والنوع وحالة ckb وسبب الاستثناء</summary>`);
lines.push('');
lines.push('| المسار | السطر | النص | المفتاح | القسم | ثابت/ديناميكي | حالة ckb | سبب الاستثناء |');
lines.push('|---|---|---|---|---|---|---|---|');
for (const entry of remaining) {
  lines.push(`| ${escapeCell(entry.file)} | ${entry.line} | ${escapeCell(entry.text)} | — | ${entry.section} | ${entry.kind} | ${escapeCell(entry.status)} | ${escapeCell(entry.reason)} |`);
}
lines.push('');
lines.push('</details>');
lines.push('');
lines.push('## 7. اختبار الحروف الكردية والخطوط');
lines.push('');
lines.push('- الحروف المختبرة: ڤ گ چ پ ژ ڵ ڕ ێ ۆ ە.');
lines.push('- اختبار الوحدة يتحقق من وجودها داخل `ckb.json` ومن إدراجها في نص مع');
lines.push('  interpolation وأرقام، ولا يغيّر الخط العربي ولا أحجام النصوص.');
lines.push('- في `src/index.css` بديل خطوط للكردية وحدها عبر');
lines.push('  `html[lang="ckb"] body *` (Noto Sans Arabic / IBM Plex Sans Arabic /');
lines.push('  Vazirmatn ثم sans-serif)، فلا يمسّ العربية ولا الإنجليزية.');
lines.push('- اختبار المتصفح `tests/browser/i18n-ckb.spec.ts` يعمل على التطبيق الحقيقي');
lines.push('  ويتحقق بصرياً من اتصال الحروف وظهورها في واجهة فعلية.');
lines.push('');

mkdirSync(dirname(docPath), { recursive: true });
writeFileSync(docPath, lines.join('\n'), 'utf8');
console.log(`inventory: ${files.length} files, ${convertedList.length} converted, ${sortedKeys.length} keys, ${remaining.length} hardcoded Arabic strings -> ${relative(appRoot, docPath)}`);

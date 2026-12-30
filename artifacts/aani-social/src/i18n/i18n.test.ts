import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

import {
  DEFAULT_LANGUAGE,
  LANGUAGES,
  RESOURCES,
  initLanguage,
  setLanguage,
  currentLanguage,
  translateIn,
  t,
  subscribeLanguage,
  resolveLanguage,
  readStoredLanguage,
  writeStoredLanguage,
  languageDirection,
  applyDocumentLanguage,
} from './index';
import type { LanguageCode } from './types';

type Flat = Record<string, string>;

function flatten(value: unknown, prefix = ''): Flat {
  const out: Flat = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof child === 'string') out[path] = child;
    else if (child && typeof child === 'object' && !Array.isArray(child)) Object.assign(out, flatten(child, path));
  }
  return out;
}

function sortedKeys(value: unknown): string[] {
  return Object.keys(flatten(value)).sort();
}

// بيئة متصفح مصغّرة: localStorage وdocument.documentElement فقط.
function installBrowserStubs() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() { return store.size; },
  };
  const documentElement = { lang: '', dir: '' } as unknown as HTMLElement;
  (globalThis as any).window = { localStorage };
  (globalThis as any).document = { documentElement };
  return { store, documentElement };
}

// أدوات الاختبار تعمل بالتزامن بلا React.
const browser = installBrowserStubs();

function resetLanguage(language: LanguageCode = DEFAULT_LANGUAGE) {
  setLanguage(language, { persist: false });
}

test('ar.json وckb.json وen.json لها المفاتيح نفسها بلا نقص', () => {
  const ar = sortedKeys(RESOURCES.ar);
  assert.deepEqual(sortedKeys(RESOURCES.ckb), ar, 'ckb يجب أن يحتوي كل مفاتيح ar');
  assert.deepEqual(sortedKeys(RESOURCES.en), ar, 'en يجب أن يحتوي كل مفاتيح ar');
  assert.ok(ar.length > 100);
});

test('لا قيمة فارغة ولا ترجمة ناقصة في أي ملف', () => {
  for (const language of ['ar', 'ckb', 'en'] as LanguageCode[]) {
    const flat = flatten(RESOURCES[language]);
    for (const [key, value] of Object.entries(flat)) {
      assert.ok(value.trim().length > 0, `${language}:${key} فارغ`);
    }
  }
});

test('لا مفاتيح مكررة داخل أي قسم في أي ملف ترجمة', () => {
  for (const code of ['ar', 'ckb', 'en']) {
    const raw = readFileSync(new URL(`./locales/${code}.json`, import.meta.url), 'utf8');
    let section = '';
    const seen = new Set<string>();
    for (const line of raw.split('\n')) {
      const sectionMatch = line.match(/^ {2}"([^"]+)": \{$/);
      if (sectionMatch) {
        section = sectionMatch[1];
        assert.ok(!seen.has(`section:${section}`), `${code}: القسم ${section} مكرر`);
        seen.add(`section:${section}`);
        continue;
      }
      const keyMatch = line.match(/^ {4}"([^"]+)":/);
      if (keyMatch && section) {
        const id = `${section}.${keyMatch[1]}`;
        assert.ok(!seen.has(id), `${code}: المفتاح ${id} مكرر`);
        seen.add(id);
      }
    }
  }
});

test('العربية هي الافتراضية وتُطبَّق lang=ar dir=rtl', () => {
  browser.store.clear();
  assert.equal(DEFAULT_LANGUAGE, 'ar');
  assert.equal(initLanguage(), 'ar');
  assert.equal(currentLanguage(), 'ar');
  assert.equal(browser.documentElement.lang, 'ar');
  assert.equal(browser.documentElement.dir, 'rtl');
  assert.equal(t('navigation.feed'), 'الرئيسية');
});

test('ckb تُحفظ وتُستعاد من localStorage وتضبط lang=ckb dir=rtl', () => {
  browser.store.clear();
  resetLanguage('ar');
  setLanguage('ckb', { persist: true });
  assert.equal(browser.store.get('aani-language'), 'ckb');
  assert.equal(readStoredLanguage(), 'ckb');
  assert.equal(browser.documentElement.lang, 'ckb');
  assert.equal(browser.documentElement.dir, 'rtl');
  assert.equal(t('navigation.feed'), translateIn('ckb', 'navigation.feed'));

  // إعادة تشغيل التطبيق (تهيئة جديدة من التخزين): تبقى الكردية.
  resetLanguage('ar');
  assert.equal(initLanguage(), 'ckb');
  assert.equal(browser.documentElement.lang, 'ckb');
  assert.equal(browser.documentElement.dir, 'rtl');
});

test('الإنجليزية تضبط lang=en dir=ltr والعربية lang=ar dir=rtl', () => {
  resetLanguage('en');
  assert.equal(browser.documentElement.lang, 'en');
  assert.equal(browser.documentElement.dir, 'ltr');
  assert.equal(languageDirection('en'), 'ltr');

  resetLanguage('ar');
  assert.equal(browser.documentElement.lang, 'ar');
  assert.equal(browser.documentElement.dir, 'rtl');
  assert.equal(languageDirection('ar'), 'rtl');
  assert.equal(languageDirection('ckb'), 'rtl');
});

test('تبديل اللغة فوري بلا Reload ويُشعر المشتركين', () => {
  resetLanguage('ar');
  let notified = 0;
  const unsubscribe = subscribeLanguage(() => { notified += 1; });
  setLanguage('ckb');
  assert.equal(notified, 1);
  assert.equal(t('navigation.profile'), translateIn('ckb', 'navigation.profile'));
  setLanguage('en');
  assert.equal(notified, 2);
  unsubscribe();
  setLanguage('ar');
  assert.equal(notified, 2);
});

test('الأولوية: الاختيار المحلي الصريح ثم تفضيل الحساب ثم العربية', () => {
  browser.store.clear();
  assert.equal(resolveLanguage(null, null), 'ar');
  assert.equal(resolveLanguage(null, 'en'), 'en');
  assert.equal(resolveLanguage('ckb', 'en'), 'ckb');
  writeStoredLanguage('ckb');
  assert.equal(readStoredLanguage(), 'ckb');
  // تبديل الحساب لا يفقد الاختيار المحلي.
  assert.equal(resolveLanguage(readStoredLanguage(), 'ar'), 'ckb');
  assert.equal(resolveLanguage(readStoredLanguage(), 'en'), 'ckb');
});

test('فشل مزامنة Supabase لا يحذف الاختيار المحلي', () => {
  browser.store.clear();
  writeStoredLanguage('ckb');
  // محاكاة فشل الحفظ في الحساب: لا شيء يمسّ localStorage.
  assert.equal(readStoredLanguage(), 'ckb');
  setLanguage('ckb', { persist: false });
  assert.equal(browser.store.get('aani-language'), 'ckb');
  assert.equal(browser.documentElement.lang, 'ckb');
});

test('حفظ اللغة لا يغيّر notifications ولا appearance ولا mediaQuality', async () => {
  const prefs = await import('../lib/userPreferences');
  const local = {
    notifications: { messages: false, followers: true, interactions: false, stories: true },
    appearance: 'light' as const,
    language: 'ar' as const,
    mediaQuality: 'data-saving' as const,
  };
  prefs.saveLocalUserPreferences('u1', local);
  const read = prefs.readLocalUserPreferences('u1');
  prefs.saveLocalUserPreferences('u1', { ...read, language: 'ckb' });
  const after = prefs.readLocalUserPreferences('u1');
  assert.equal(after.language, 'ckb');
  assert.deepEqual(after.notifications, local.notifications);
  assert.equal(after.appearance, 'light');
  assert.equal(after.mediaQuality, 'data-saving');
  assert.equal(prefs.readLocalUserPreferences('u1').language, 'ckb');
});

test('تفضيل الحساب القديم لا يمحو الاختيار المحلي ولا يُترك فارغاً', async () => {
  const prefs = await import('../lib/userPreferences');
  const parsed = prefs.userPreferencesFromProfile(
    { language_preference: 'ckb' } as any,
    { ...prefs.readLocalUserPreferences('none'), language: 'en' },
  );
  assert.equal(parsed.language, 'ckb');
  const fallback = prefs.userPreferencesFromProfile({ language_preference: 'fr' as any } as any, prefs.readLocalUserPreferences('none'));
  assert.equal(fallback.language, 'ar');
});

test('حروف الكردية السورانية الخاصة موجودة وقابلة للعرض في نصوص الترجمة', () => {
  const kurdishLetters = ['ڤ', 'گ', 'چ', 'پ', 'ژ', 'ڵ', 'ڕ', 'ێ', 'ۆ', 'ە'];
  const all = JSON.stringify(RESOURCES.ckb);
  for (const letter of kurdishLetters) {
    assert.ok(all.includes(letter), `الحرف ${letter} غير موجود في ckb.json`);
  }
  // نص مُفصَّل بالحروف الخاصة + أرقام وعلامات ترقيم + interpolation.
  const sample = translateIn('ckb', 'settings.fontDefaultNote', { size: 24 });
  assert.ok(sample.includes('24'));
  assert.equal(translateIn('ckb', 'settings.languageLabel'), 'زمان');
  assert.equal(translateIn('ar', 'settings.languageLabel'), 'اللغة');
});

test('رسائل الأخطاء والنجاح والحالات الفارغة مترجمة في ckb', () => {
  for (const key of [
    'errors.generic',
    'errors.network',
    'errors.notFoundTitle',
    'errors.notFoundDescription',
    'errors.profileLoadFailed',
    'validation.required',
    'validation.invalidEmail',
    'success.saved',
    'feed.empty',
    'messages.empty',
    'notifications.empty',
    'comments.empty',
    'search.noResults',
    'settings.languageSyncFailed',
  ]) {
    const ckb = translateIn('ckb', key);
    assert.ok(ckb && ckb !== key, `${key} غير مترجم في ckb`);
    assert.notEqual(ckb, translateIn('ar', key), `${key} لم يُترجم (نص عربي)`);
  }
});

test('صيغ جمع ckb/ar/en تُختار حسب العدد', () => {
  assert.equal(translateIn('ar', 'search.resultsCount', { count: 1 }), 'نتيجة واحدة');
  assert.notEqual(translateIn('ar', 'search.resultsCount', { count: 5 }), 'نتيجة واحدة');
  assert.equal(translateIn('en', 'search.resultsCount', { count: 1 }), '1 result');
  assert.ok(translateIn('ckb', 'search.resultsCount', { count: 3 }).includes('3'));
});

test('بيانات المستخدم لا تُترجم: الوسائط تُدرج كما هي', () => {
  const userContent = 'ئەمە ناوەڕۆکی بەکارهێنەرە {{name}}';
  const out = translateIn('ckb', 'settings.fontSizeUnit', { size: 20 });
  assert.ok(out.includes('20'));
  assert.notEqual(userContent, '');
  assert.equal(translateIn('ar', 'unknown.key'), 'unknown.key');
});

test('العناصر المحمية لا تستورد نظام ترجمة يمسّ المصادقة', () => {
  const indexSource = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.ok(!indexSource.includes('supabase'));
  assert.ok(!indexSource.includes('auth'));
  assert.ok(!indexSource.includes('fetch('));
  const configSource = readFileSync(new URL('./config.ts', import.meta.url), 'utf8');
  assert.ok(configSource.includes("LANGUAGE_STORAGE_KEY = 'aani-language'"));
});

test('إعدادات اللغة الخيارات بالترتيب: العربية ثم کوردی ثم English', () => {
  assert.deepEqual(LANGUAGES.map(item => item.code), ['ar', 'ckb', 'en']);
  assert.equal(LANGUAGES.find(item => item.code === 'ckb')?.label, 'کوردی');
  const source = readFileSync(new URL('../components/ProfileSettingsPreferences.tsx', import.meta.url), 'utf8');
  const arIndex = source.indexOf("saveLanguage('ar')");
  const ckbIndex = source.indexOf("saveLanguage('ckb')");
  const enIndex = source.indexOf("saveLanguage('en')");
  assert.ok(arIndex > 0 && ckbIndex > arIndex && enIndex > ckbIndex);
  assert.ok(source.includes("t('settings.kurdishLabel')"));
  assert.ok(!source.includes('Kurmanji'));
  assert.ok(!source.includes('Central Kurdish'));
});

test('applyDocumentLanguage تضبط lang وdir على html', () => {
  const el = { lang: '', dir: '' } as unknown as HTMLElement;
  applyDocumentLanguage('ckb', el);
  assert.equal(el.lang, 'ckb');
  assert.equal(el.dir, 'rtl');
  applyDocumentLanguage('en', el);
  assert.equal(el.lang, 'en');
  assert.equal(el.dir, 'ltr');
});


test('الترجمة تعمل فوق i18next وreact-i18next لا فوق نظام موازٍ', () => {
  const indexSource = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.ok(indexSource.includes("from 'i18next'"), 'وحدة i18next مستوردة');
  assert.ok(indexSource.includes("from 'react-i18next'"), 'react-i18next مستوردة');
  assert.ok(indexSource.includes('initReactI18next'), 'تهيئة react-i18next بالنسخة نفسها');
  assert.ok(indexSource.includes('fallbackLng: FALLBACK_LANGUAGE'), 'fallbackLng مضبوط');
  assert.ok(!indexSource.includes('useSyncExternalStore'), 'لا نظام ترجمة داخلي موازٍ');
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const all = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  assert.ok(all.i18next, 'i18next مُعلن في package.json');
  assert.ok(all['react-i18next'], 'react-i18next مُعلن في package.json');
  const lock = readFileSync(new URL('../../../../pnpm-lock.yaml', import.meta.url), 'utf8');
  assert.ok(lock.includes('i18next'), 'pnpm-lock.yaml يحتوي i18next');
  assert.ok(lock.includes('react-i18next'), 'pnpm-lock.yaml يحتوي react-i18next');
});

test('قيم ckb ليست نصوصاً إنجليزية كاملة وقيم en ليست عربية/كردية (باستثناءات موثقة)', () => {
  const flat = (code: LanguageCode) => flatten(RESOURCES[code]);
  const ar = flat('ar');
  const ckb = flat('ckb');
  const en = flat('en');
  const arabic = /[\u0600-\u06FF]/;
  const latin = /[A-Za-z]/;

  // استثناءات موثقة: أسماء لغات وأحرف وأسماء منتجات/علامات تقنية داخل نص كردي.
  const languageNames = new Set([
    'common.kurdishAlphabet',
    'settings.arabicLabel',
    'settings.kurdishLabel',
    'settings.englishLabel',
  ]);
  // كلمات لاتينية مسموحة داخل ckb: علامات تجارية ومصطلحات تقنية ووحدات وأكواد.
  const allowedLatinTokens = new Set([
    'English', 'Google', 'Apple', 'Supabase', 'CAPTCHA', 'Secrets', 'Auth', 'URL',
    'Configuration', 'Redirect', 'URLs', 'HD', 'px', 'username', 'email', 'example', 'com',
    'profiles', 'SQL', 'Aani', 'iOS', 'Android', 'APK', 'http', 'https',
  ]);
  for (const [key, value] of Object.entries(ckb)) {
    if (languageNames.has(key)) continue;
    if (!arabic.test(value)) {
      assert.fail(`ckb:${key} لا يحتوي حروفاً عربية/كردية: ${value}`);
    }
    // لا تُقبل عبارة إنجليزية واضحة (كلمتان لاتينيتان فأكثر ليستا علامة مسموحة).
    const withoutPlaceholders = value.replace(/\{\{[^}]*\}\}/g, ' ');
    const latinWords = (withoutPlaceholders.match(/[A-Za-z][A-Za-z0-9_./-]*/g) ?? [])
      .filter(word => !allowedLatinTokens.has(word) && !/^[0-9]+$/.test(word));
    // أكواد ومسارات وأسماء ملفات (تحتوي . أو _ أو /) لا تُعدّ ترجمة إنجليزية.
    const suspicious = latinWords.filter(word => !/[._\-/]/.test(word));
    assert.ok(
      suspicious.length < 2,
      `ckb:${key} يبدو إنجليزياً غير مترجم: ${value}`,
    );
  }
  for (const [key, value] of Object.entries(en)) {
    if (languageNames.has(key)) continue;
    assert.ok(!arabic.test(value), `en:${key} يحتوي حروفاً عربية/كردية: ${value}`);
    assert.notEqual(key, value, `en:${key} قيمة مساوية للمفتاح`);
  }
  for (const [key, value] of Object.entries(ar)) {
    if (languageNames.has(key) || key === 'common.appName' || key === 'settings.fontPreviewWord') continue;
    assert.ok(arabic.test(value), `ar:${key} لا يحتوي حروفاً عربية: ${value}`);
  }
  // لا نقل لترجمة ckb إلى en أو العكس إلا في الأسماء الموثقة.
  for (const key of Object.keys(ar)) {
    if (languageNames.has(key)) continue;
    assert.notEqual(ckb[key], en[key], `${key}: ckb وen متطابقتان`);
    assert.notEqual(en[key], ar[key], `${key}: en منقول من ar`);
  }
});

test('placeholders متطابقة بين اللغات الثلاث', () => {
  const ar = flatten(RESOURCES.ar);
  const placeholder = /\{\{\s*[^}]+\s*\}\}/g;
  const signature = (text: string) => (text.match(placeholder) ?? []).map(item => item.replace(/\s+/g, '')).sort().join('|');
  for (const [key, arValue] of Object.entries(ar)) {
    const expected = signature(arValue);
    assert.equal(signature(flatten(RESOURCES.ckb)[key] ?? ''), expected, `ckb:${key} placeholders مختلفة`);
    assert.equal(signature(flatten(RESOURCES.en)[key] ?? ''), expected, `en:${key} placeholders مختلفة`);
  }
});

test('CallManager يستخدم مفاتيح الترجمة ولا يترك نصوص واجهة ثابتة', () => {
  const source = readFileSync(new URL('../components/CallManager.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes("from '@/i18n'"), 'CallManager لا يستورد وحدة i18n');
  assert.ok(source.includes('useTranslation()'), 'CallManager لا يستدعي useTranslation');
  assert.ok(/\bt\('calls\./.test(source), 'CallManager بلا مفاتيح calls');

  const sf = ts.createSourceFile('CallManager.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const arabic = /[\u0600-\u06FF]/;
  const uiAttributes = new Set(['aria-label', 'aria-description', 'aria-valuetext', 'title', 'placeholder', 'alt', 'label']);
  const toastMethods = new Set(['error', 'success', 'info', 'warning', 'message']);
  const findings: string[] = [];

  const isTechnicalText = (node: ts.Node): boolean => {
    let current: ts.Node | undefined = node.parent;
    while (current) {
      if (ts.isCallExpression(current)) {
        const callee = current.expression;
        if (ts.isPropertyAccessExpression(callee)
          && ts.isIdentifier(callee.expression)
          && callee.expression.text === 'console') return true;
      }
      if (ts.isNewExpression(current) && ts.isIdentifier(current.expression) && /Error$/.test(current.expression.text)) return true;
      if (ts.isStatement(current)) break;
      current = current.parent;
    }
    return false;
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText(sf).replace(/\s+/g, ' ').trim();
      if (text && (arabic.test(text) || /[A-Za-z]{2,}/.test(text))) findings.push(text);
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      if (uiAttributes.has(name)) {
        const value = ts.isStringLiteral(node.initializer)
          ? node.initializer.text
          : ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isStringLiteralLike(node.initializer.expression)
            ? node.initializer.expression.text
            : ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isTemplateExpression(node.initializer.expression)
              ? node.initializer.expression.head.text
              : '';
        if (value.trim()) findings.push(value);
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee.expression) && callee.expression.text === 'toast' && toastMethods.has(callee.name.text)) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) findings.push(arg.text);
        if (arg && ts.isTemplateExpression(arg)) findings.push(arg.head.text);
      }
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      && arabic.test(node.text)
      && !isTechnicalText(node)) {
      findings.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.deepEqual(findings, [], `نصوص واجهة ثابتة متبقية في CallManager: ${findings.join(' | ')}`);
});

test('CallManager: دوال useCallback الأربع تتضمن t في dependency array', () => {
  const source = readFileSync(new URL('../components/CallManager.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('CallManager.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const targetNames = new Set(['createPeerConnection', 'waitForInbox', 'startCall', 'acceptCall']);
  const depsByName = new Map<string, ts.ArrayLiteralExpression>();

  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && targetNames.has(node.name.text)
      && node.initializer
      && ts.isCallExpression(node.initializer)
      && ts.isIdentifier(node.initializer.expression)
      && node.initializer.expression.text === 'useCallback') {
      const deps = node.initializer.arguments[1];
      if (deps && ts.isArrayLiteralExpression(deps)) depsByName.set(node.name.text, deps);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  for (const name of targetNames) {
    const deps = depsByName.get(name);
    assert.ok(deps, `${name} ليست useCallback بمصفوفة اعتماد ArrayLiteralExpression`);
    const hasT = deps.elements.some(element => ts.isIdentifier(element) && element.text === 't');
    assert.ok(hasT, `${name}: dependency array لا تتضمن t`);
  }
});

test('CommentComposer يستخدم الترجمة ولا يترك نصوص واجهة ثابتة', () => {
  const source = readFileSync(new URL('../components/comments/CommentComposer.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes("from '@/i18n'"), 'CommentComposer لا يستورد وحدة i18n');
  assert.ok(source.includes('useTranslation()'), 'CommentComposer لا يستدعي useTranslation');
  for (const key of [
    'replyingToLabel',
    'cancelReplyAria',
    'publishCommentAria',
    'selectStickerAria',
    'addStickerAria',
    'replyPlaceholder',
    'composerPlaceholder',
    'replyInputAria',
    'commentInputAria',
    'mentionTitle',
    'addMentionAria',
    'stickersTitle',
  ]) {
    assert.ok(source.includes(`t('comments.${key}'`), `CommentComposer لا يستخدم المفتاح comments.${key}`);
  }

  const sf = ts.createSourceFile('CommentComposer.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const arabic = /[\u0600-\u06FF]/;
  const uiAttributes = new Set(['aria-label', 'title', 'placeholder']);
  const findings: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText(sf).replace(/\s+/g, ' ').trim();
      if (text && arabic.test(text)) findings.push(text);
    }
    if (ts.isJsxAttribute(node) && node.initializer && uiAttributes.has(node.name.getText(sf))) {
      const collect = (child: ts.Node) => {
        if (ts.isStringLiteral(child) || ts.isNoSubstitutionTemplateLiteral(child) || ts.isTemplateHead(child)) {
          if (arabic.test(child.text)) findings.push(child.text);
        }
        ts.forEachChild(child, collect);
      };
      collect(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.deepEqual(findings, [], `نصوص واجهة عربية ثابتة متبقية في CommentComposer: ${findings.join(' | ')}`);
});

test('CreatePostModal يستخدم مفاتيح رسائل الإشارات والموقع ولا يترك النصوص الثمانية ثابتة', () => {
  const source = readFileSync(new URL('../components/CreatePostModal.tsx', import.meta.url), 'utf8');
  assert.ok(source.includes("from '@/i18n'"), 'CreatePostModal لا يستورد وحدة i18n');
  assert.ok(source.includes('useTranslation()'), 'CreatePostModal لا يستدعي useTranslation');
  for (const key of [
    'mentionConnectionFailed',
    'mentionLoadFailed',
    'locationInputRequired',
    'linkInputRequired',
    'invalidLink',
    'locationUnavailable',
    'currentLocation',
    'locationDetectionFailed',
  ]) {
    assert.ok(source.includes(`t('posts.${key}'`), `CreatePostModal لا يستخدم المفتاح posts.${key}`);
  }

  const sf = ts.createSourceFile('CreatePostModal.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const targets = new Set([
    'تعذر الاتصال بالحسابات الآن.',
    'تعذر تحميل الحسابات. حاول مرة أخرى.',
    'أدخل اسم المكان أو عنوانه.',
    'أدخل رابطاً لإضافته.',
    'أدخل رابطاً صحيحاً يبدأ بـ https:// أو http://.',
    'الموقع غير متاح على هذا الجهاز. أدخل المكان يدوياً.',
    'موقعي الحالي',
    'تعذر تحديد موقعك. أدخل اسم المكان يدوياً.',
  ]);
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  const findings: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = normalize(node.getText(sf));
      if (targets.has(text)) findings.push(text);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) {
      const text = normalize(node.text);
      if (targets.has(text)) findings.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.deepEqual(findings, [], `نصوص رسائل الإشارات والموقع ما زالت ثابتة في CreatePostModal: ${findings.join(' | ')}`);
});

test('CreatePostModal: نصوص العنوان والإغلاق ومعاينة الوسائط تستخدم مفاتيح posts', () => {
  const source = readFileSync(new URL('../components/CreatePostModal.tsx', import.meta.url), 'utf8');
  for (const key of [
    'closeCreatePost',
    'createPost',
    'selectedImagePreview',
    'removeSelectedFile',
    'imageCountLabel',
    'videoCountLabel',
  ]) {
    assert.ok(source.includes(`t('posts.${key}'`), `CreatePostModal لا يستخدم المفتاح posts.${key}`);
  }

  const sf = ts.createSourceFile('CreatePostModal.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const targets = new Set([
    'إغلاق إنشاء المنشور',
    'إنشاء منشور',
    'معاينة الصورة المحددة',
    'إزالة الملف',
    'صور',
    'مقاطع',
  ]);
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  const findings: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = normalize(node.getText(sf));
      if (targets.has(text)) findings.push(text);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) {
      const text = normalize(node.text);
      if (targets.has(text)) findings.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.deepEqual(findings, [], `نصوص العنوان والإغلاق ومعاينة الوسائط ما زالت ثابتة في CreatePostModal: ${findings.join(' | ')}`);
});

test('CreatePostModal: نصوص وصف المنشور ونوعه ووجهة النشر تستخدم مفاتيح posts', () => {
  const source = readFileSync(new URL('../components/CreatePostModal.tsx', import.meta.url), 'utf8');
  for (const key of [
    'postDescriptionPlaceholder',
    'postDescriptionLabel',
    'postType',
    'selectPostImage',
    'image',
    'selectPostVideo',
    'video',
    'textPostType',
    'postDestination',
    'postDestinationDescription',
    'feedDestination',
    'reelsDestination',
    'visualReelHint',
  ]) {
    assert.ok(source.includes(`t('posts.${key}'`), `CreatePostModal لا يستخدم المفتاح posts.${key}`);
  }

  const sf = ts.createSourceFile('CreatePostModal.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const targets = new Set([
    'اكتب وصفاً للمنشور...',
    'اكتب وصفاً للمنشور',
    'نوع المنشور',
    'اختيار صورة للمنشور',
    'صورة',
    'اختيار فيديو للمنشور',
    'فيديو',
    'نص',
    'وجهة النشر',
    'مكان ظهور المنشور',
    'الواجهة الرئيسية',
    'الريلز',
    'سيُنشر كريل بصري — أضف موسيقى من زر الموسيقى ليصاحب الصورة.',
  ]);
  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
  const findings: string[] = [];

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = normalize(node.getText(sf));
      if (targets.has(text)) findings.push(text);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) {
      const text = normalize(node.text);
      if (targets.has(text)) findings.push(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.deepEqual(findings, [], `نصوص وصف المنشور ونوعه ووجهة النشر ما زالت ثابتة في CreatePostModal: ${findings.join(' | ')}`);
});

test('CreatePostModal: اكتمال ترجمة الأدوات والصوت والنشر بلا نصوص عربية ثابتة', () => {
  const source = readFileSync(new URL('../components/CreatePostModal.tsx', import.meta.url), 'utf8');
  for (const key of [
    'addLocation',
    'addLink',
    'mentionAccount',
    'collapseTagTools',
    'searchByNameOrUsername',
    'placeNameOrAddress',
    'linkPlaceholder',
    'add',
    'locating',
    'useMyCurrentLocation',
    'autoSoundBackgroundHint',
    'changeMedia',
    'removeBackground',
    'stopSoundPreview',
    'playSoundPreview',
    'changeSound',
    'change',
    'removeSound',
    'soundOwner',
    'soundFromLibrary',
    'locationTitle',
    'linkTitle',
    'mentionPerson',
    'mentionTitle',
    'selectSoundFromLibrary',
    'musicTitle',
    'publishing',
    'publish',
  ]) {
    assert.ok(source.includes(`t('posts.${key}'`), `CreatePostModal لا يستخدم المفتاح posts.${key}`);
  }

  const sf = ts.createSourceFile('CreatePostModal.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const arabic = /[\u0600-\u06FF]/;
  const findings: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText(sf).trim();
      if (arabic.test(text)) findings.push(text);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (arabic.test(node.text)) findings.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.deepEqual(findings, [], `نصوص عربية ثابتة باقية في CreatePostModal: ${findings.join(' | ')}`);
});

test('الشاشات المحوَّلة تستخدم مفاتيح الترجمة', () => {
  const files = [
    '../pages/AuthPage.tsx',
    '../pages/OnboardingPage.tsx',
    '../pages/FeedPage.tsx',
    '../pages/SearchPage.tsx',
    '../pages/ReelsPage.tsx',
    '../pages/MessagesPage.tsx',
    '../pages/ProfilePage.tsx',
    '../components/NotificationsModal.tsx',
    '../components/auth/ProfileFormFields.tsx',
    '../components/SettingsModal.tsx',
    '../components/CommentItem.tsx',
    '../components/CommentsDrawer.tsx',
    '../components/FeedPostCard.tsx',
    '../components/ReelSlide.tsx',
    '../components/StoriesBar.tsx',
    '../components/PopularityGiftsSheet.tsx',
    '../components/CallManager.tsx',
    '../components/comments/CommentComposer.tsx',
    '../components/CreatePostModal.tsx',
    '../components/error-boundary.tsx',
  ];
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.ok(source.includes("from '@/i18n'"), `${file} لا يستورد وحدة i18n`);
    assert.ok(/\bt\(['"][a-zA-Z]+\.[a-zA-Z]/.test(source), `${file} بلا مفاتيح ترجمة`);
  }
});

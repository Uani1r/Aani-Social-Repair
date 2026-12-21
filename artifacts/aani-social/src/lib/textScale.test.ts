import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  APP_FONT_SCALE_VAR,
  FONT_SCALE_BOOT_SCRIPT,
  injectFontScaleBootScript,
  isScaledFontSizeValue,
  scaleCssFontSizes,
  scaleFontSizeValue,
  scaleInlineFontSizeSource,
  scaleSourceText,
} from './textScale';
import {
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  normalizeFontSize,
} from './fontPreferences';

const srcDir = path.resolve(import.meta.dirname, '..');
const appDir = path.resolve(srcDir, '..');
const SCALE_REF = 'var(--app-font-scale, 1)';
const FIXED_PX_OR_REM = /(\d+(?:\.\d+)?)(px|rem)\b/;

function read(relativePath: string): string {
  return readFileSync(path.join(srcDir, relativePath), 'utf8');
}

function readApp(relativePath: string): string {
  return readFileSync(path.join(appDir, relativePath), 'utf8');
}

function listUiSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listUiSourceFiles(fullPath, out);
      continue;
    }
    if (!/\.(css|ts|tsx|js|jsx)$/.test(entry.name)) continue;
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    const relative = path.relative(srcDir, fullPath).replace(/\\/g, '/');
    if (relative === 'lib/textScale.ts' || relative === 'lib/textScaleVitePlugin.ts') continue;
    out.push(relative);
  }
  return out;
}

test('أحجام Tailwind القياسية text-xs…text-9xl مربوطة كلها بـ --app-font-scale', () => {
  const css = read('index.css');
  assert.ok(css.includes(`--${APP_FONT_SCALE_VAR.slice(2)}: 1;`), 'قيمة المقياس الافتراضية 1 في :root');
  assert.ok(css.includes('--app-font-size: 16px;'), 'الحجم الأساسي 16px في :root');
  const tokens = ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl'];
  for (const token of tokens) {
    const line = css.match(new RegExp(`--text-${token}: ([^;]+);`));
    assert.ok(line, `الحجم القياسي text-${token} موجود`);
    assert.match(line[1], /var\(--app-font-scale\)/, `text-${token} يتبع مقياس النص`);
  }
  // font-size على html لا يُلمس (لا تتغير قياسات rem الخاصة بالتخطيط).
  assert.equal(/(?:^|\n)\s*html\s*\{[^}]*font-size\s*:/m.test(css), false, 'html بلا font-size مباشر');
  // `--app-font-size` ليس تصريح font-size: negative lookbehind يستثني
  // المتغيّرات المخصصة (--font-size-*) أيضاً.
  assert.equal(/(?:^|\n)\s*:root\s*\{[^}]*(?<![\w-])font-size\s*:/m.test(css), false, ':root بلا font-size');
});

test('الأحجام المخصصة (px/rem) تتحول إلى calc مع الحفاظ على 0 والقيم المحجمة مسبقاً', () => {
  assert.equal(scaleFontSizeValue('13px'), `calc(13px * ${SCALE_REF})`);
  assert.equal(scaleFontSizeValue('13.5px'), `calc(13.5px * ${SCALE_REF})`);
  assert.equal(scaleFontSizeValue('1.25rem'), `calc(1.25rem * ${SCALE_REF})`);
  assert.equal(scaleFontSizeValue('0'), '0');
  assert.equal(scaleFontSizeValue('0px'), '0px');
  assert.equal(scaleFontSizeValue('1em'), '1em');
  assert.equal(scaleFontSizeValue('100%'), '100%');
  assert.equal(scaleFontSizeValue(`calc(13px * ${SCALE_REF})`), `calc(13px * ${SCALE_REF})`);
  assert.equal(scaleFontSizeValue('var(--text-sm)'), 'var(--text-sm)');
  assert.equal(isScaledFontSizeValue(`calc(13px * ${SCALE_REF})`), true);
  assert.equal(isScaledFontSizeValue('13px'), false);
});

test('CSS المباشر: font-size وحدها تُحجَّم، والأبعاد غير النصية وRTL لا تُلمس', () => {
  const css = [
    '.card {',
    '  font-size: 13px;',
    '  width: 24px;',
    '  height: 48px;',
    '  padding: 12px 16px;',
    '  margin: 8px;',
    '  border-width: 1px;',
    '  border-radius: 12px;',
    '  gap: 10px;',
    '  direction: rtl;',
    '  text-align: right;',
    '  font-weight: 700;',
    '  line-height: 20px;',
    '}',
  ].join('\n');
  const out = scaleCssFontSizes(css);
  assert.match(out, new RegExp(`font-size: calc\\(13px \\* ${SCALE_REF.replace(/[()]/g, '\\$&')}\\);`));
  for (const line of [
    'width: 24px;',
    'height: 48px;',
    'padding: 12px 16px;',
    'margin: 8px;',
    'border-width: 1px;',
    'border-radius: 12px;',
    'gap: 10px;',
    'direction: rtl;',
    'text-align: right;',
    'font-weight: 700;',
    'line-height: 20px;',
  ]) {
    assert.ok(out.includes(line), `لم يُلمس: ${line}`);
  }
  // إعادة التطبيق idempotent: لا ضرب مزدوج.
  assert.equal(scaleCssFontSizes(out), out);
});

test('أصناف Tailwind العشوائية (font-size المولَّد) وclamp و!important تُحجَّم', () => {
  const arbitrary = '.text-\\[13px\\] { font-size: 13px; }';
  const out = scaleCssFontSizes(arbitrary);
  assert.match(out, new RegExp(`font-size: calc\\(13px \\* ${SCALE_REF.replace(/[()]/g, '\\$&')}\\);`));
  assert.ok(out.includes('.text-\\[13px\\]'), 'المحدد لم يُلمس');

  const clamp = '.title { font-size: clamp(30px, 4vw, 42px); }';
  const clampOut = scaleCssFontSizes(clamp);
  assert.match(clampOut, /clamp\(calc\(30px \* var\(--app-font-scale, 1\)\), 4vw, calc\(42px \* var\(--app-font-scale, 1\)\)\)/);

  const important = '.bold { font-size: 15px !important; }';
  assert.match(scaleCssFontSizes(important), /font-size: calc\(15px \* var\(--app-font-scale, 1\)\) !important;/);

  // utility قياسي محجَّم أصلاً من @theme inline لا يُضرب مرة ثانية.
  const standard = '.text-sm { font-size: calc(0.875rem * var(--app-font-scale)); }';
  assert.equal(scaleCssFontSizes(standard), standard);

  const customProperty = ':root { --font-size-panel: 13px; font-size: 14px; }';
  const propOut = scaleCssFontSizes(customProperty);
  assert.ok(propOut.includes('--font-size-panel: 13px;'), 'متغيرات الحجم المخصصة ليست تصريح font-size');
  assert.match(propOut, new RegExp(`font-size: calc\\(14px \\* ${SCALE_REF.replace(/[()]/g, '\\$&')}\\);`));
});

test('أنماط React المضمّنة fontSize (رقم أو نص) تُحجَّم والخصائص الأخرى لا تُلمس', () => {
  const source = [
    "import React from 'react';",
    "const style = { fontSize: 13, lineHeight: 1.6, width: 24 };",
    "const title = { fontSize: '18px', fontWeight: 700 };",
    "const tiny = { fontSize: 0, height: 20 };",
    "const rem = { fontSize: '1.1rem' };",
    'const icon = <Icon size={24} strokeWidth={1.5} />;',
    "const css = `.x { font-size: 21px; width: 12px; direction: rtl; }`;",
  ].join('\n');
  const out = scaleInlineFontSizeSource(source);
  assert.ok(out.includes(`fontSize: 'calc(13px * ${SCALE_REF})'`));
  assert.ok(out.includes(`fontSize: 'calc(18px * ${SCALE_REF})'`));
  assert.ok(out.includes(`fontSize: 'calc(1.1rem * ${SCALE_REF})'`));
  assert.ok(out.includes('fontSize: 0'), 'الصفر يبقى صفراً');
  assert.ok(out.includes('size={24}'), 'أحجام الأيقونات لا تُلمس');
  assert.ok(out.includes('strokeWidth={1.5}'));
  assert.ok(out.includes('width: 24'));
  assert.ok(out.includes('height: 20'));
  assert.ok(out.includes('lineHeight: 1.6'));
  assert.ok(out.includes('fontWeight: 700'));
  assert.ok(out.includes('fontSize: 0'));

  // CSS داخل نص <style> في TSX يُحجَّم، وبقية القيم تبقى.
  const withCss = scaleSourceText(source);
  assert.match(withCss, /\.x \{ font-size: calc\(21px \* var\(--app-font-scale, 1\)\); width: 12px; direction: rtl; \}/);
  // idempotent.
  assert.equal(scaleSourceText(withCss), withCss);
});

test('لا توجد قيم font-size ثابتة (CSS أو inline) خارج مقياس النص في واجهات المستخدم', () => {
  const files = listUiSourceFiles(srcDir);
  assert.ok(files.length > 100, 'مسح مصادر واجهة المستخدم يجد الملفات فعلاً');
  const uncovered: string[] = [];

  for (const relative of files) {
    const source = read(relative);
    const transformed = scaleSourceText(source);

    // تصريحات CSS: value فيه px/rem ويخلو من مقياس النص.
    const declaration = /(?<![\w-])font-size\s*:\s*([^;}{]+)/g;
    for (const match of transformed.matchAll(declaration)) {
      const value = match[1];
      if (FIXED_PX_OR_REM.test(value) && !value.includes('--app-font-scale')) {
        const line = transformed.slice(0, match.index).split('\n').length;
        uncovered.push(`${relative}:${line} font-size: ${value.trim()}`);
      }
    }

    // أنماط React: fontSize رقم أو نص px/rem ما زال خارج calc.
    const inlineNumeric = /\bfontSize\s*:\s*(\d+(?:\.\d+)?)(?=\s*[,}])/g;
    const inlineString = /\bfontSize\s*:\s*(['"])(\d+(?:\.\d+)?)(px|rem)\1/g;
    for (const match of transformed.matchAll(inlineNumeric)) {
      if (Number(match[1]) !== 0) {
        const line = transformed.slice(0, match.index).split('\n').length;
        uncovered.push(`${relative}:${line} fontSize: ${match[1]}`);
      }
    }
    for (const match of transformed.matchAll(inlineString)) {
      if (Number(match[2]) !== 0) {
        const line = transformed.slice(0, match.index).split('\n').length;
        uncovered.push(`${relative}:${line} fontSize: '${match[2]}${match[3]}'`);
      }
    }
  }

  assert.deepEqual(uncovered, [], `حجم ثابت غير مغطى:\n${uncovered.join('\n')}`);
});

test('برنامج Vite المساعد مربوط بكل إعدادات Vite (التطبيق والاختبار وأداء الريلز)', () => {
  for (const configName of ['vite.config.ts', 'vite.test.config.ts', 'vite.reels-perf.config.ts']) {
    const config = readApp(configName);
    assert.match(config, /textScalePlugin/, `${configName} يستورد البرنامج المساعد`);
    assert.match(config, /plugins:\s*\[[\s\S]*textScalePlugin\(\)/, `${configName} يفعّل تحجيم النصوص`);
  }
});

test('نص المقياس المبكر في <head> يُضاف مرة واحدة وبقيم النطاق 12–24', () => {
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
  const out = injectFontScaleBootScript(html);
  assert.equal(out.includes('data-aani-font-scale-boot'), true);
  assert.ok(out.includes(`'--app-font-scale'`));
  assert.ok(out.includes('String(size / 16)'));
  assert.ok(out.includes('value >= 12 && value <= 24'));
  assert.equal(injectFontScaleBootScript(out), out, 'لا يُضاف مرتين');
  assert.ok(FONT_SCALE_BOOT_SCRIPT.startsWith('<script'));
  assert.ok(FONT_SCALE_BOOT_SCRIPT.endsWith('</script>'));
});

test('النطاق 12–24 والحجم الافتراضي 16 يبقيان كما هما', () => {
  assert.equal(MIN_FONT_SIZE, 12);
  assert.equal(MAX_FONT_SIZE, 24);
  assert.equal(DEFAULT_FONT_SIZE, 16);
  assert.equal(normalizeFontSize(12), 12);
  assert.equal(normalizeFontSize(16), 16);
  assert.equal(normalizeFontSize(24), 24);
  assert.equal(normalizeFontSize(11), 12);
  assert.equal(normalizeFontSize(25), 24);
});

/*
 * حراسة System UI / Edge-to-Edge على Android وiOS — فحص مصدر ثابت، بلا
 * Gradle ولا Xcode ولا جهاز.
 *
 * يثبت:
 *  1. Android: Edge-to-Edge مفعّل من MainActivity عبر WindowCompat، ومعالجة
 *     Window Insets تبقى لـSystemBars في Capacitor وحده (بلا مستمع مكرر).
 *  2. Android: شريطا الحالة والتنقل شفافان، الخلفية سوداء، والأيقونات فاتحة،
 *     وتباين شريط التنقل (scrim/divider) معطّل على API 29+.
 *  3. Capacitor: SystemBars مهيأ بـinsetsHandling=native وviewport-fit=cover
 *     حتى لا تظهر مساحة رمادية خلف أشرطة النظام ولا تتكرر الحشوات.
 *  4. iOS: خلفية النافذة والـWebView سوداء، وStatus Bar بنمط Light Content،
 *     وSafe Area الخاصة بالمحتوى لم تُلغَ، وSceneDelegate لم يتغير.
 *  5. الثيم الفاتح: نمط أشرطة النظام يتبع الثيم الحالي (DARK/LIGHT) من
 *     systemBarsSync.ts ولا يُفرض الأسود على المحتوى.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (...parts: string[]): string => readFileSync(join(APP_ROOT, ...parts), 'utf8');

const mainActivity = read('android/app/src/main/java/com/aani/social/MainActivity.java');
const styles = read('android/app/src/main/res/values/styles.xml');
const stylesV27 = read('android/app/src/main/res/values-v27/styles.xml');
const stylesV29 = read('android/app/src/main/res/values-v29/styles.xml');
const colors = read('android/app/src/main/res/values/colors.xml');
const capacitorConfig = read('capacitor.config.ts');
const infoPlist = read('ios/App/App/Info.plist');
const bridgeViewController = read('ios/App/App/AaniBridgeViewController.swift');
const sceneDelegate = read('ios/App/App/SceneDelegate.swift');
const systemBarsSync = read('src/lib/systemBarsSync.ts');
const mainTsx = read('src/main.tsx');

function stripJavaComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

test('Android: Edge-to-Edge يُفعَّل مرة واحدة قبل إنشاء الجسر وبلا Insets مكررة', () => {
  const code = stripJavaComments(mainActivity);
  assert.match(code, /import\s+androidx\.core\.view\.WindowCompat;/);
  assert.match(code, /WindowCompat\.enableEdgeToEdge\(getWindow\(\)\);/);
  const edgeIndex = code.indexOf('WindowCompat.enableEdgeToEdge(getWindow())');
  const superIndex = code.indexOf('super.onCreate(');
  assert.ok(edgeIndex > -1 && superIndex > edgeIndex, 'Edge-to-Edge يجب أن يُفعَّل قبل super.onCreate');
  // لا مستمع Insets ثانٍ ولا تعديل يدوي لحشوة الجذر: SystemBars في Capacitor وحده.
  assert.doesNotMatch(code, /setOnApplyWindowInsetsListener|setDecorFitsSystemWindows|setPadding\(/);
});

test('Android: أشرطة النظام شفافة فوق خلفية سوداء وأيقونات فاتحة', () => {
  assert.match(colors, /<color name="app_window_background">#000000<\/color>/);
  assert.match(styles, /name="AppTheme\.NoActionBar\.Base"/);
  for (const item of [
    'android:windowBackground">@color/app_window_background',
    'android:windowDrawsSystemBarBackgrounds">true',
    'android:statusBarColor">@android:color/transparent',
    'android:navigationBarColor">@android:color/transparent',
    'android:windowLightStatusBar">false',
  ]) {
    assert.ok(styles.includes(item), `styles.xml ينقصه ${item}`);
  }
  assert.match(styles, /<style name="AppTheme\.NoActionBar" parent="AppTheme\.NoActionBar\.Base" \/>/);
});

test('Android: API 27+ أيقونات تنقل فاتحة وAPI 29+ بلا Contrast Scrim', () => {
  assert.match(stylesV27, /android:windowLightNavigationBar">false/);
  assert.match(stylesV29, /android:windowLightNavigationBar">false/);
  assert.match(stylesV29, /android:enforceStatusBarContrast">false/);
  assert.match(stylesV29, /android:enforceNavigationBarContrast">false/);
  for (const source of [stylesV27, stylesV29]) {
    assert.match(source, /parent="AppTheme\.NoActionBar\.Base"/);
  }
});

test('Capacitor: SystemBars يملك Insets ونمط الأيقونات الافتراضي داكن', () => {
  assert.match(capacitorConfig, /SystemBars:\s*\{/);
  assert.match(capacitorConfig, /insetsHandling:\s*'native'/);
  assert.match(capacitorConfig, /initialViewportFitValueHint:\s*'cover'/);
  assert.match(capacitorConfig, /style:\s*'DARK'/);
  assert.match(capacitorConfig, /hidden:\s*false/);
});

test('iOS: خلفية النافذة والـWebView سوداء بلا إلغاء Safe Area أو تغيير SceneDelegate', () => {
  assert.match(bridgeViewController, /view\.backgroundColor = background/);
  assert.match(bridgeViewController, /webView\?\.backgroundColor = background/);
  assert.match(bridgeViewController, /webView\?\.scrollView\.backgroundColor = background/);
  assert.match(bridgeViewController, /let background = UIColor\.black/);
  // Safe Area تبقى كما تديرها Capacitor وCSS.
  assert.doesNotMatch(bridgeViewController, /contentInsetAdjustmentBehavior|additionalSafeAreaInsets/);
  // SceneDelegate لم يتغير عن إنشاء النافذة والـBridge.
  assert.match(sceneDelegate, /window\?\.rootViewController = AaniBridgeViewController\(\)/);
  assert.match(sceneDelegate, /SceneDelegateProxy\.shared\.scene/);
});

test('iOS: Status Bar بنمط Light Content مع View-Controller Based Appearance', () => {
  assert.match(infoPlist, /<key>UIViewControllerBasedStatusBarAppearance<\/key>\s*<true\/>/);
  assert.match(infoPlist, /<key>UIStatusBarStyle<\/key>\s*<string>UIStatusBarStyleLightContent<\/string>/);
});

test('الثيم الفاتح والداكن: أيقونات الأشرطة تتبع الثيم الحالي', () => {
  assert.match(systemBarsSync, /SystemBarsStyle\.Light : SystemBarsStyle\.Dark/);
  assert.match(systemBarsSync, /classList\.contains\('light'\)/);
  assert.match(systemBarsSync, /MutationObserver/);
  assert.match(systemBarsSync, /SystemBars\.setStyle\(\{ style \}\)/);
  assert.match(mainTsx, /import \{ installSystemBarsThemeSync \} from '@\/lib\/systemBarsSync'/);
  assert.match(mainTsx, /installSystemBarsThemeSync\(\);/);
  // لا فرض للون أسود على محتوى الواجهة الفاتح: الثيم يبقى من CSS.
  assert.doesNotMatch(systemBarsSync, /style\.background|backgroundColor|document\.body\.style/);
});

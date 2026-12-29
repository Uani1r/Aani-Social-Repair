/**
 * مزامنة نمط شريطي النظام (Status Bar وNavigation Bar) مع ثيم التطبيق الحالي.
 *
 * Capacitor 8 يضمّن SystemBars في @capacitor/core: النمط DARK يعني أيقونات
 * فاتحة على خلفية داكنة، وLIGHT يعني أيقونات داكنة على خلفية فاتحة. الثيم
 * الافتراضي في التطبيق داكن، وعند تفعيل الثيم الفاتح (class="light" على
 * documentElement) تتبعه أيقونات الشريطين بلا تغيير تصميم المحتوى.
 */
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';

export function systemBarsStyleForTheme(isLight: boolean): SystemBarsStyle {
  return isLight ? SystemBarsStyle.Light : SystemBarsStyle.Dark;
}

export function isDocumentLightTheme(root: Element | null = typeof document !== 'undefined' ? document.documentElement : null): boolean {
  return Boolean(root?.classList.contains('light') && !root?.classList.contains('dark'));
}

export function applySystemBarsForTheme(root?: Element | null): void {
  if (!Capacitor.isNativePlatform()) return;
  const style = systemBarsStyleForTheme(isDocumentLightTheme(root));
  void SystemBars.setStyle({ style }).catch(() => {});
}

/** يطبّق النمط الآن ثم عند تبدّل صنف الثيم على documentElement. */
export function installSystemBarsThemeSync(): () => void {
  if (typeof document === 'undefined' || !Capacitor.isNativePlatform()) return () => {};
  const root = document.documentElement;
  applySystemBarsForTheme(root);
  const observer = new MutationObserver(() => applySystemBarsForTheme(root));
  observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

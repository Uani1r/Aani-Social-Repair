import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'next-themes';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';
import { registerNativeOAuthListener } from '@/lib/oauthNative';
import { applyFontSettings, readLocalFontPreference, readLocalFontSize } from '@/lib/fontPreferences';
import { installSystemBarsThemeSync } from '@/lib/systemBarsSync';
import { initLanguage } from '@/i18n';

import './index.css';

// اللغة المحفوظة محلياً تُطبَّق على html (lang/dir) وعلى i18next قبل الرسم الأول،
// فلا تظهر الواجهة باتجاه خاطئ ثم تتبدّل.
initLanguage();

// الخط وحجم النص المحفوظان محلياً يُطبّقان قبل الرسم الأول (وقبل الجلسة والحساب)،
// فلا تظهر الواجهة بخط افتراضي ثم تتبدّل: الافتراضي Geeza Pro في :root
// (وعلى Android يظهر بديله Noto Naskh Arabic)، والقيم من CSS variables فقط.
if (typeof document !== 'undefined') {
  applyFontSettings(readLocalFontPreference(), readLocalFontSize());
}

if (typeof window !== 'undefined' && (window as any)?.Capacitor?.isNativePlatform?.()) {
  // مستمع واحد فقط حتى مع نداءات متزامنة؛ والرابط البارد يُعالَج بعد تثبيته.
  void registerNativeOAuthListener();
}

// أيقونات شريط الحالة وشريط التنقل تتبع الثيم الحالي (داكن افتراضياً).
installSystemBarsThemeSync();

// حاجز أخطاء React فقط (بلا أي مستمع عام لـ window): عند فشل الرسم تعرض
// واجهة استعادة وزنها "إعادة المحاولة" يعيد تركيب الشجرة عبر تصفير الحالة.
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider attribute="class" defaultTheme="dark" forcedTheme="dark" storageKey="aani-theme">
      <App />
    </ThemeProvider>
  </ErrorBoundary>,
);

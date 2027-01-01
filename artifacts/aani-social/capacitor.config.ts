import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aani.social',
  appName: 'آني | Ani',
  webDir: 'dist/public',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SystemBars: {
      // Capacitor owns window insets: on new WebView the page receives the real
      // safe-area values; on older WebView the WebView is padded by Capacitor.
      insetsHandling: 'native',
      initialViewportFitValueHint: 'cover',
      // Light icons on the dark default theme; main.tsx switches this with the theme.
      style: 'DARK',
      hidden: false,
      animation: 'NONE',
    },
    CapacitorUpdater: {
      autoUpdate: 'atBackground',
      appReadyTimeout: 10000,
      autoDeleteFailed: true,
      autoDeletePrevious: false,
      allowModifyUrl: false,
    },
  },
};

export default config;
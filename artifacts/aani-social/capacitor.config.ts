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
      // Self-hosted OTA: our Supabase Edge Function + Storage bucket aani-ota.
      updateUrl:
        'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/aani-ota-updates',
      // Empty string disables Capgo Cloud stats reporting.
      statsUrl: '',
      // Empty string disables the default Capgo Cloud channel endpoint; no
      // self-hosted channel endpoint exists yet, so nothing incomplete is set.
      channelUrl: '',
    },
  },
};

export default config;
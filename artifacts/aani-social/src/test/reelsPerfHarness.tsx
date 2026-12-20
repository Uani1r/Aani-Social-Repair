/*
 * Test-only harness for measuring the real reels transition experience.
 *
 * It mounts the real App (Shell + ReelsPage + ReelSlide + mediaPreload) at
 * `/reels`, with five reel posts from appRuntimeClient's `reelsFixture`.
 * Playwright intercepts the `.mp4` URLs and serves tests/fixtures/flower.mp4
 * with latency/range handling so timings reflect real decoding and network
 * readiness rather than missing media.
 *
 * No Supabase project, network, or secret: the in-memory client is selected by
 * `window.__aaniTestAuth` in reels-perf-test.html.
 */
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from 'next-themes';

import App from '@/App';
import { ErrorBoundary } from '@/components/error-boundary';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider attribute="class" defaultTheme="dark" forcedTheme="dark" storageKey="aani-theme">
      <App />
    </ThemeProvider>
  </ErrorBoundary>,
);

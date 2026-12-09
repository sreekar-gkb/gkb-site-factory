// Static output only: the finished site is plain HTML/CSS/JS files that any host can serve.
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  trailingSlash: 'ignore',
  // All CSS is inlined: a phone's first screen waited for four separate stylesheets (first paint 2.3 s on a throttled
  // phone; Sakae and Elaan, 9 Dec 2026, LCP 2.7 and 3.6 s). About 15 KB compressed per page, no extra round trips.
  build: { format: 'directory', inlineStylesheets: 'always' },
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
  vite: { build: { chunkSizeWarningLimit: 800 } },
});

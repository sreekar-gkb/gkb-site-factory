// Static output only: the finished site is plain HTML/CSS/JS files that any host can serve.
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  trailingSlash: 'ignore',
  // Shared CSS is one file cached for a year (_headers), so every page after the first loads without it;
  // only tiny per-page styles (under 4 KB) are inlined.
  build: { format: 'directory', inlineStylesheets: 'auto' },
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
  vite: { build: { chunkSizeWarningLimit: 800 } },
});

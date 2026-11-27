// Static output only: the finished site is plain HTML/CSS/JS files that any host can serve.
import { defineConfig } from 'astro/config';

export default defineConfig({
  output: 'static',
  trailingSlash: 'ignore',
  // CSS is inlined into each page: no render-blocking stylesheet requests on slow phone connections.
  build: { format: 'directory', inlineStylesheets: 'always' },
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  devToolbar: { enabled: false },
  vite: { build: { chunkSizeWarningLimit: 800 } },
});

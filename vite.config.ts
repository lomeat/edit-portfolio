import { defineConfig } from 'vite';
import { cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { localAdminPlugin } from './dev/admin-plugin.mjs';

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  server: { host: '0.0.0.0' },
  build: { copyPublicDir: false },
  plugins: [localAdminPlugin(), {
    name: 'web-videos-only',
    async closeBundle() {
      await cp(
        fileURLToPath(new URL('./public/videos/web', import.meta.url)),
        fileURLToPath(new URL('./dist/videos/web', import.meta.url)),
        { recursive: true },
      );
    },
  }],
});

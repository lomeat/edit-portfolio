import { defineConfig } from 'vite';
import { cp } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { videos } = JSON.parse(readFileSync(new URL('./public/videos/web/manifest.json', import.meta.url), 'utf8'));

export default defineConfig({
  define: {
    __REEL_VERSIONS__: JSON.stringify(Object.fromEntries(videos.map(({ src, outputSha256 }: { src: string; outputSha256: string }) => [src, outputSha256]))),
  },
  esbuild: { jsx: 'automatic' },
  server: { host: '0.0.0.0' },
  build: { copyPublicDir: false },
  plugins: [{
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

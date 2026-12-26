import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const engineEntry = (file: string) => fileURLToPath(new URL(`./engine/${file}`, import.meta.url));

/**
 * As páginas da documentação são geradas por `scripts/gen-site-pages.mjs`, então entram no build
 * por varredura: todo `index.html` em `docs/<página>/` e em `docs/api/<endereço antigo>/`.
 */
const docsPages = (): Record<string, string> => {
  const docs = fileURLToPath(new URL('./docs', import.meta.url));
  const inputs: Record<string, string> = {};
  for (const folder of ['', 'api']) {
    for (const name of ['', ...readdirSync(join(docs, folder))]) {
      const page = join(docs, folder, name, 'index.html');
      if (existsSync(page)) inputs[['docs', folder, name].filter(Boolean).join('_').replace(/-/g, '_')] = page;
    }
  }
  return inputs;
};

export default defineConfig({
  resolve: {
    extensions: ['.mts', '.ts', '.tsx', '.mjs', '.js', '.jsx', '.json'],
    alias: [
      { find: /^@voxel\/engine$/, replacement: engineEntry('index.ts') },
      { find: /^@voxel\/engine\/worker$/, replacement: engineEntry('worker.ts') },
      { find: /^@voxel\/engine\/chunk-worker$/, replacement: engineEntry('chunk-worker.ts') },
    ],
  },
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        tiny: fileURLToPath(new URL('./examples/tiny-voxels/index.html', import.meta.url)),
        geo: fileURLToPath(new URL('./examples/geo-voxels/index.html', import.meta.url)),
        lidar: fileURLToPath(new URL('./examples/lidar/index.html', import.meta.url)),
        fluid_lab: fileURLToPath(new URL('./examples/fluid-lab/index.html', import.meta.url)),
        ...docsPages(),
      },
    },
  },
  server: {
    proxy: {
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ws/, '')
      }
    }
  }
});

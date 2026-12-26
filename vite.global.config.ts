import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    preserveSymlinks: true,
  },
  build: {
    outDir: 'dist-lib',
    emptyOutDir: false,
    minify: true,
    lib: {
      entry: path.resolve(import.meta.dirname, 'src/runtime/global.ts'),
      name: 'StarfallGlobal',
      formats: ['iife'],
      fileName: () => 'starfall.global.js',
    },
  },
  plugins: [
    {
      name: 'copy-global-to-demo-dist',
      closeBundle() {
        const built = path.resolve(import.meta.dirname, 'dist-lib/starfall.global.js');
        const distDir = path.resolve(import.meta.dirname, 'dist');
        if (fs.existsSync(built) && fs.existsSync(distDir)) {
          fs.copyFileSync(built, path.join(distDir, 'starfall.global.js'));
        }
      },
    },
  ],
});

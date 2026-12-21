import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { starfallVite } from './src/integrations/vite.js';

export default defineConfig({
  root: 'demo',
  base: './',
  publicDir: 'public',
  resolve: {
    preserveSymlinks: true,
    alias: {
      starfallcss: path.resolve(__dirname, 'src/index.ts'),
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'demo/index.html'),
        kissa: path.resolve(__dirname, 'demo/apps/kissa/index.html'),
      },
    },
  },
  plugins: [
    starfallVite({
      dts: true,
    }),
  ],
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
  },
});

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
      starfallcss: path.resolve(import.meta.dirname, 'src/index.ts'),
    },
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'demo/index.html'),
        kissa: path.resolve(import.meta.dirname, 'demo/apps/kissa/index.html'),
        verdant: path.resolve(import.meta.dirname, 'demo/apps/verdant/index.html'),
        monolith: path.resolve(import.meta.dirname, 'demo/apps/monolith/index.html'),
        solarium: path.resolve(import.meta.dirname, 'demo/apps/solarium/index.html'),
        orbital: path.resolve(import.meta.dirname, 'demo/apps/orbital/index.html'),
        chrono: path.resolve(import.meta.dirname, 'demo/apps/chrono/index.html'),
        synth: path.resolve(import.meta.dirname, 'demo/apps/synth/index.html'),
        press: path.resolve(import.meta.dirname, 'demo/apps/press/index.html'),
        nocturne: path.resolve(import.meta.dirname, 'demo/apps/nocturne/index.html'),
        glacier: path.resolve(import.meta.dirname, 'demo/apps/glacier/index.html'),
      },
    },
  },
  plugins: [
    starfallVite({
      dts: true,
      augmentHelper: false,
    }),
  ],
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
  },
});

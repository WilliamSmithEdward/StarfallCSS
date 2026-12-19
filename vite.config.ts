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
  },
  plugins: [
    starfallVite({
      scanDirs: [path.resolve(__dirname, 'demo')],
    }),
  ],
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
  },
});

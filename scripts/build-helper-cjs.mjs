import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const rootDir = path.resolve(import.meta.dirname, '..');
const helperDistDir = path.join(rootDir, 'dist-lib', 'helper');
const cjsOutDir = path.join(helperDistDir, 'cjs');

await build({
  root: rootDir,
  logLevel: 'warn',
  configFile: false,
  resolve: {
    preserveSymlinks: true,
  },
  build: {
    outDir: cjsOutDir,
    emptyOutDir: true,
    minify: false,
    sourcemap: true,
    lib: {
      entry: path.join(rootDir, 'src', 'helper', 'sf.ts'),
      formats: ['cjs'],
      fileName: () => 'sf.js',
    },
  },
});

// Copy generated declaration files from `dist-lib/helper/` alongside a CommonJS
// package marker so TypeScript `"module": "Node16"` CJS projects resolve
// `starfallcss/helper` cleanly via the `"require"` export condition (#161.5).
for (const entry of fs.readdirSync(helperDistDir)) {
  if (entry.endsWith('.d.ts') || entry.endsWith('.d.ts.map')) {
    fs.copyFileSync(path.join(helperDistDir, entry), path.join(cjsOutDir, entry));
  }
}

fs.writeFileSync(
  path.join(cjsOutDir, 'package.json'),
  `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`,
  'utf8'
);

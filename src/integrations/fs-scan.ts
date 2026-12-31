import fs from 'node:fs';
import path from 'node:path';
import { stripComments } from '../core/parser.js';
import type { StarfallAST, StarfallDiagnostic } from '../core/types.js';
import {
  generateStarfallTypes,
  generateStrictStarfallTypes,
  generateTypesFromAst,
  type StarfallTypegenResult,
  type StrictStarfallTypesOptions,
  type StrictStarfallTypesResult,
} from '../core/typegen.js';

export const MARKUP_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.jsx',
  '.tsx',
  '.js',
  '.ts',
  '.vue',
  '.svelte',
  '.astro',
  '.twig',
  '.php',
  '.erb',
]);

export const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-lib',
  'coverage',
  'vendor',
  'var',
  'storage',
  'tmp',
  'log',
]);

/** Compiled/published subdirectories inside `public/` (Symfony AssetMapper/Encore/bundles, Laravel Vite, Rails). */
export const IGNORED_PUBLIC_SUBDIRS = new Set(['assets', 'build', 'bundles']);

/**
 * Returns true when a project-relative path passes through an ignored build/cache/vendor
 * directory, a hidden dot-directory, or a published `public/{assets,build,bundles}` output tree.
 */
export function isIgnoredProjectPath(relPath: string): boolean {
  const parts = relPath.split(/[\\/]/).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (IGNORED_DIRS.has(seg) || (seg.startsWith('.') && seg !== '.' && seg !== '..')) {
      return true;
    }
    if (seg === 'public' && i + 1 < parts.length && IGNORED_PUBLIC_SUBDIRS.has(parts[i + 1])) {
      return true;
    }
  }
  return false;
}

/** Returns true when `filePath` uses a Starfall template extension (`.sf.css` or `.sf`). */
export function isStarfallTemplateFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return lower.endsWith('.sf.css') || lower.endsWith('.sf');
}

/** Recursively walks file and directory targets, skipping hidden/build directories, and collects paths matching `predicate`. */
export function collectProjectFiles(
  targets: string[],
  predicate: (filePath: string) => boolean
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  const addIfMatch = (candidatePath: string) => {
    const resolved = path.resolve(candidatePath);
    if (!seen.has(resolved) && predicate(resolved)) {
      seen.add(resolved);
      found.push(resolved);
    }
  };

  const walk = (targetPath: string, parentDirName?: string) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(targetPath);
    } catch {
      return;
    }
    if (stat.isFile()) {
      addIfMatch(targetPath);
      return;
    }

    const currentDirName = parentDirName ?? path.basename(targetPath);
    for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
      if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      if (
        entry.isDirectory() &&
        currentDirName === 'public' &&
        IGNORED_PUBLIC_SUBDIRS.has(entry.name)
      ) {
        continue;
      }
      const full = path.join(targetPath, entry.name);
      if (entry.isDirectory()) {
        walk(full, entry.name);
      } else {
        addIfMatch(full);
      }
    }
  };

  for (const target of targets) {
    walk(target);
  }
  return found;
}

function resolveLocalImportPath(baseDir: string, spec: string): string | null {
  if (spec === 'starfall:ui' || /^https?:\/\//i.test(spec) || spec.startsWith('url(')) {
    return null;
  }
  const candidates = [
    path.resolve(baseDir, spec),
    path.resolve(baseDir, `${spec}.sf.css`),
    path.resolve(baseDir, `${spec}.sf`),
  ];
  for (const cand of candidates) {
    try {
      if (fs.statSync(cand).isFile()) {
        return cand;
      }
    } catch {
      // Candidate does not exist
    }
  }
  return null;
}

/**
 * Reads a `.sf` / `.sf.css` file and recursively inlines local `@import "./buttons.sf.css"`
 * or extensionless `@import "./buttons"` directives while preserving `@import "starfall:ui";`
 * and standard CSS url()/http imports.
 */
export function readTemplateWithLocalImports(
  filePath: string,
  visited: Set<string> = new Set()
): string {
  const abs = path.resolve(filePath);
  if (visited.has(abs) || !fs.existsSync(abs)) return '';
  visited.add(abs);

  const raw = stripComments(fs.readFileSync(abs, 'utf8'));
  const baseDir = path.dirname(abs);
  const lines = raw.split('\n');
  const outLines: string[] = [`@starfall-source ${JSON.stringify(abs)} 1;`];

  for (let idx = 0; idx < lines.length; idx++) {
    const lineText = lines[idx];
    const m = /^\s*@(?:import|use)\s+['"]([^'"]+)['"]\s*;\s*$/.exec(lineText);
    if (m) {
      const resolved = resolveLocalImportPath(baseDir, m[1].trim());
      if (resolved) {
        const inlined = readTemplateWithLocalImports(resolved, visited);
        if (inlined) {
          outLines.push(inlined);
        }
        outLines.push(`@starfall-source ${JSON.stringify(abs)} ${idx + 2};`);
        continue;
      }
    }
    outLines.push(lineText);
  }

  return outLines.join('\n');
}

/**
 * Loads explicitly configured `.sf.css` files, or auto-discovers all `.sf` / `.sf.css`
 * files under `rootDir` when `configuredTemplates` is omitted.
 */
export function loadStarfallTemplates(
  rootDir: string,
  configuredTemplates?: string[]
): { files: string[]; source: string } {
  const files =
    configuredTemplates && configuredTemplates.length > 0
      ? configuredTemplates.map((p) => path.resolve(rootDir, p)).filter((p) => fs.existsSync(p))
      : collectProjectFiles([rootDir], isStarfallTemplateFile);

  const visited = new Set<string>();
  const source = files
    .map((f) => readTemplateWithLocalImports(f, visited))
    .filter(Boolean)
    .join('\n\n');

  return { files: visited.size > 0 ? [...visited] : files, source };
}

/** Reads all scannable markup/source files under `scanDirs` (or `rootDir`), excluding `.d.ts` declarations. */
export function loadScannedMarkup(
  rootDir: string,
  scanDirs?: string[]
): Array<{ filePath: string; content: string }> {
  const dirs = (scanDirs && scanDirs.length > 0 ? scanDirs : [rootDir]).map((d) =>
    path.resolve(rootDir, d)
  );
  const files = collectProjectFiles(dirs, (f) => {
    if (f.endsWith('.d.ts')) return false;
    return MARKUP_EXTENSIONS.has(path.extname(f).toLowerCase());
  });
  return files.map((filePath) => ({
    filePath,
    content: fs.readFileSync(filePath, 'utf8'),
  }));
}

/** Normalizes CRLF line endings to LF for cross-platform `--check` and disk-diff parity (`#164.3`). */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Generates TypeScript `.d.ts` declarations from template source or a pre-parsed `StarfallAST`
 * and writes to disk only when the contents change (prevents HMR/watch rebuild loops).
 */
export function writeStarfallTypesIfChanged(
  rootDir: string,
  dtsOption: string | boolean | undefined,
  sourceOrAst: string | StarfallAST,
  attribute?: string
): StarfallTypegenResult | null {
  if (!dtsOption) return null;
  const relPath = typeof dtsOption === 'string' ? dtsOption : 'starfall-env.d.ts';
  const outPath = path.resolve(rootDir, relPath);
  const typegen =
    typeof sourceOrAst === 'string'
      ? generateStarfallTypes(sourceOrAst, { attribute })
      : generateTypesFromAst(sourceOrAst, { attribute });
  try {
    if (
      normalizeLineEndings(fs.readFileSync(outPath, 'utf8')) === normalizeLineEndings(typegen.dts)
    ) {
      return typegen;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, typegen.dts, 'utf8');
  return typegen;
}

/**
 * Generates strict TypeScript `.d.ts` declarations (`SfTemplateName`, `SfInterfaceName`,
 * `SfHelperRegistry` augmentation) matching `starfall types` and writes to disk only when changed.
 */
export function writeStrictStarfallTypesIfChanged(
  rootDir: string,
  dtsPath: string | undefined,
  ast: StarfallAST,
  options: StrictStarfallTypesOptions = {}
): StrictStarfallTypesResult | null {
  if (!dtsPath) return null;
  const outPath = path.resolve(rootDir, dtsPath);
  const generated = generateStrictStarfallTypes(ast, options);
  try {
    if (
      normalizeLineEndings(fs.readFileSync(outPath, 'utf8')) === normalizeLineEndings(generated.dts)
    ) {
      return generated;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, generated.dts, 'utf8');
  return generated;
}

export function normalizeDiagnosticFile(
  file: string | undefined,
  rootDir: string
): string | undefined {
  if (!file || file === 'starfall:ui') return file;
  return path.isAbsolute(file) ? path.relative(rootDir, file) : file;
}

export function formatDiagnostic(
  diag: StarfallDiagnostic,
  rootDir: string,
  fallbackPrefix?: string
): string {
  const rel = normalizeDiagnosticFile(diag.file, rootDir);
  const lineSuffix =
    diag.line !== undefined
      ? diag.column !== undefined
        ? `:${diag.line}:${diag.column}`
        : `:${diag.line}`
      : '';
  if (rel && rel !== 'starfall:ui') {
    return `[${rel}${lineSuffix}] ${diag.message}`;
  }
  if (fallbackPrefix) {
    return `[${fallbackPrefix}${lineSuffix}] ${diag.message}`;
  }
  return diag.message;
}

/**
 * Detects `.sf.css` templates placed inside Symfony's `assets/` directory when
 * `config/packages/asset_mapper.yaml` exists without excluding `*.sf.css`, preventing
 * `bin/console asset-map:compile` from failing on `@import "starfall:ui"` or publishing
 * raw templates into `public/assets/`.
 */
export function checkSymfonyAssetMapperPreflight(
  rootDir: string,
  templateFiles: readonly string[]
): StarfallDiagnostic[] {
  let yamlContent: string | null = null;
  for (const candidate of [
    'config/packages/asset_mapper.yaml',
    'config/packages/asset_mapper.yml',
  ]) {
    try {
      yamlContent = fs.readFileSync(path.resolve(rootDir, candidate), 'utf8');
      break;
    } catch {
      // Not a Symfony AssetMapper project or file absent
    }
  }
  if (yamlContent === null) return [];

  const uncommented = yamlContent
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const hashIdx = line.indexOf('#');
      return hashIdx >= 0 ? line.slice(0, hashIdx) : line;
    })
    .join('\n');
  if (uncommented.includes('excluded_patterns') && uncommented.includes('.sf.css')) {
    return [];
  }

  const diagnostics: StarfallDiagnostic[] = [];
  for (const absFile of templateFiles) {
    const rel = path.relative(rootDir, absFile).replace(/\\/g, '/');
    if (rel.startsWith('assets/') && rel.toLowerCase().endsWith('.sf.css')) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_SYMFONY_ASSETMAPPER_EXPOSED_TEMPLATE',
        file: rel,
        line: 1,
        column: 1,
        message: `Template "${rel}" sits inside Symfony's "assets/" directory without being excluded in config/packages/asset_mapper.yaml. "bin/console asset-map:compile" parses all *.css files and will fail on @import "starfall:ui" or publish raw templates to public/assets/. Move templates outside assets/ (e.g. "styles/") or add "*/**/*.sf.css" to asset_mapper.excluded_patterns.`,
      });
    }
  }
  return diagnostics;
}

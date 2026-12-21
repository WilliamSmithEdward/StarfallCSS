import path from 'node:path';
import { compileStarfall } from '../core/compiler.js';
import type { CompileOptions } from '../core/types.js';
import {
  loadScannedMarkup,
  loadStarfallTemplates,
  writeStarfallTypesIfChanged,
} from './fs-scan.js';

export interface StarfallPostcssOptions extends CompileOptions {
  /** Paths to `.sf` or `.sf.css` files. Auto-discovered when omitted. */
  templates?: string[];
  /** Directories or files to scan for `data-sf` tokens. Defaults to `rootDir` (`process.cwd()`). */
  scanDirs?: string[];
  /** Optional output path for auto-generated `.d.ts` autocomplete declarations (e.g. 'src/starfall-env.d.ts'). */
  dts?: string | boolean;
  /** Project root directory override. Defaults to `process.cwd()`. */
  rootDir?: string;
}

export interface MinimalPostcssAtRule {
  params?: string;
  replaceWith(css: string): void;
}

export interface MinimalPostcssRoot {
  source?: { input?: { file?: string } };
  toString(): string;
  walkAtRules(name: string, callback: (rule: MinimalPostcssAtRule) => void): void;
}

export interface MinimalPostcssHelpers {
  result?: {
    messages?: Array<Record<string, unknown>>;
  };
}

const POSTCSS_IMPORT_TARGETS = new Set(['starfall', 'starfall.css', 'virtual:starfall.css']);

/**
 * Zero-config PostCSS plugin for StarfallCSS (Next.js, Nuxt, Astro, Remix, Webpack).
 * Replaces `@starfall;` or `@import "starfall.css";` with compiled Starfall `@layer` CSS,
 * emits optional `.d.ts` TypeScript autocomplete, and registers watch dependencies for HMR.
 */
export function starfallPostcss(options: StarfallPostcssOptions = {}) {
  return {
    postcssPlugin: 'postcss-starfallcss',
    Once(root: MinimalPostcssRoot, helpers?: MinimalPostcssHelpers) {
      const targetRules: MinimalPostcssAtRule[] = [];

      root.walkAtRules('starfall', (atRule) => {
        targetRules.push(atRule);
      });

      root.walkAtRules('import', (atRule) => {
        const cleanParam = (atRule.params ?? '').trim().replace(/^['"]|['"]$/g, '');
        if (POSTCSS_IMPORT_TARGETS.has(cleanParam)) {
          targetRules.push(atRule);
        }
      });

      if (targetRules.length === 0) return;

      const rootDir = options.rootDir ?? process.cwd();
      const { files: templateFiles, source } = loadStarfallTemplates(rootDir, options.templates);
      writeStarfallTypesIfChanged(rootDir, options.dts, source, options.attribute);

      const scanned = options.content ? [] : loadScannedMarkup(rootDir, options.scanDirs);
      const content = options.content ?? scanned.map((m) => m.content);
      const compiled = compileStarfall(source, { ...options, content });

      const messages = helpers?.result?.messages;
      if (!options.onDiagnostic) {
        for (const diag of compiled.diagnostics) {
          const rel =
            diag.file && path.isAbsolute(diag.file) ? path.relative(rootDir, diag.file) : diag.file;
          const loc = rel ? `[${rel}${diag.line ? `:${diag.line}` : ''}] ` : '';
          const formatted = `${loc}${diag.message}`;
          if (messages) {
            messages.push({
              type: 'warning',
              plugin: 'postcss-starfallcss',
              text: formatted,
            });
          } else {
            console.warn(`[starfall] ${formatted}`);
          }
        }
      }
      const parentFile = root.source?.input?.file;
      if (messages) {
        for (const tf of templateFiles) {
          messages.push({
            type: 'dependency',
            plugin: 'postcss-starfallcss',
            file: tf,
            parent: parentFile,
          });
        }
        for (const sf of scanned) {
          messages.push({
            type: 'dependency',
            plugin: 'postcss-starfallcss',
            file: sf.filePath,
            parent: parentFile,
          });
        }
        const watchedDirs =
          options.scanDirs && options.scanDirs.length > 0
            ? options.scanDirs.map((d) => path.resolve(rootDir, d))
            : [rootDir];
        for (const dir of watchedDirs) {
          messages.push({
            type: 'dir-dependency',
            plugin: 'postcss-starfallcss',
            dir,
            parent: parentFile,
          });
        }
      }

      for (const rule of targetRules) {
        rule.replaceWith(compiled.css);
      }
    },
  };
}

starfallPostcss.postcss = true;

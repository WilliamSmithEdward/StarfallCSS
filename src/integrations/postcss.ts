import path from 'node:path';
import { compileStarfallAst } from '../core/compiler.js';
import { parseStarfall } from '../core/parser.js';
import type { CompileOptions } from '../core/types.js';
import { getContrastThemesFilePath, loadStarfallConfig, resolveContrastThemes } from './config.js';
import {
  formatDiagnostic,
  loadScannedMarkup,
  loadStarfallTemplates,
  writeStrictStarfallTypesIfChanged,
} from './fs-scan.js';

export interface StarfallPostcssOptions extends CompileOptions {
  /** Paths to `.sf` or `.sf.css` files. Auto-discovered when omitted. */
  templates?: string[];
  /** Directories or files to scan for `data-sf` tokens. Defaults to `rootDir` (`process.cwd()`). */
  scanDirs?: string[];
  /** Optional output path for auto-generated `.d.ts` autocomplete declarations (e.g. 'src/starfall-env.d.ts'). */
  dts?: string | boolean;
  /** Include built-in `starfall:ui` templates in generated strict `.d.ts` output. Defaults to false. */
  includeStdlib?: boolean;
  /** Emit `declare module 'starfallcss/helper'` augmentation in generated `.d.ts` output. Defaults to true. */
  augmentHelper?: boolean;
  /** Emit `declare global` JSX `HTMLAttributes` augmentation in generated `.d.ts` output. Defaults to true. */
  augmentJsx?: boolean;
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
      const { config: fileConfig, configPath } = loadStarfallConfig(rootDir);
      const mergedOptions: CompileOptions = {
        attribute: options.attribute ?? fileConfig.attribute,
        includeReset: options.includeReset ?? fileConfig.includeReset,
        includeHiddenReset: options.includeHiddenReset ?? fileConfig.includeHiddenReset,
        includeFocusReset: options.includeFocusReset ?? fileConfig.includeFocusReset,
        includeScriptLineHeight:
          options.includeScriptLineHeight ?? fileConfig.includeScriptLineHeight,
        includeInterpolateSize: options.includeInterpolateSize ?? fileConfig.includeInterpolateSize,
        includeTheme: options.includeTheme ?? fileConfig.includeTheme,
        includeDefaultDarkTheme:
          options.includeDefaultDarkTheme ?? fileConfig.includeDefaultDarkTheme,
        autoMotionReduce: options.autoMotionReduce ?? fileConfig.autoMotionReduce,
        rtlSelector: options.rtlSelector ?? fileConfig.rtlSelector,
        prependLayers: options.prependLayers ?? fileConfig.prependLayers,
        layers: options.layers ?? fileConfig.layers,
        minify: options.minify ?? fileConfig.minify,
        sourceMap: options.sourceMap ?? fileConfig.sourceMap,
        sourceMapIncludeContent:
          options.sourceMapIncludeContent ?? fileConfig.sourceMapIncludeContent,
        treeShakeStdlib: options.treeShakeStdlib ?? fileConfig.treeShakeStdlib,
        treeShakeTemplates: options.treeShakeTemplates ?? fileConfig.treeShakeTemplates,
        safelist: options.safelist ?? fileConfig.safelist,
        contrastThemes: resolveContrastThemes(fileConfig, rootDir, options.contrastThemes),
        contrastPairs: options.contrastPairs ?? fileConfig.contrastPairs,
        contrastIgnoreSelectors:
          options.contrastIgnoreSelectors ?? fileConfig.contrastIgnoreSelectors,
        ...options,
      };
      const { files: templateFiles, source } = loadStarfallTemplates(
        rootDir,
        options.templates ?? fileConfig.templates
      );
      const ast = parseStarfall(source, {
        imports: mergedOptions.imports,
        file: mergedOptions.file,
      });
      const dtsTarget = options.dts ?? fileConfig.types;
      if (dtsTarget) {
        const dtsPath = typeof dtsTarget === 'string' ? dtsTarget : 'starfall-env.d.ts';
        writeStrictStarfallTypesIfChanged(rootDir, dtsPath, ast, {
          includeStdlib: options.includeStdlib,
          augmentHelper: options.augmentHelper ?? fileConfig.augmentHelper,
          augmentJsx: options.augmentJsx ?? fileConfig.augmentJsx,
          attribute: mergedOptions.attribute,
        });
      }

      const scanDirs = options.scanDirs ?? fileConfig.content;
      const scanned = options.content ? [] : loadScannedMarkup(rootDir, scanDirs);
      const content = options.content ?? scanned.map((m) => m.content);
      const compiled = compileStarfallAst(ast, { ...mergedOptions, content });

      const messages = helpers?.result?.messages;
      if (!options.onDiagnostic) {
        for (const diag of compiled.diagnostics) {
          const formatted = formatDiagnostic(diag, rootDir);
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
      const contrastThemesFile = getContrastThemesFilePath(fileConfig, rootDir);
      if (messages) {
        if (configPath) {
          messages.push({
            type: 'dependency',
            plugin: 'postcss-starfallcss',
            file: configPath,
            parent: parentFile,
          });
        }
        if (contrastThemesFile) {
          messages.push({
            type: 'dependency',
            plugin: 'postcss-starfallcss',
            file: contrastThemesFile,
            parent: parentFile,
          });
        }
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

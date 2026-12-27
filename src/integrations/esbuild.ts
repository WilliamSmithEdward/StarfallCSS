import path from 'node:path';
import { compileStarfallAst } from '../core/compiler.js';
import { extractUtilityFirstLocations } from '../core/extractor.js';
import { parseStarfall } from '../core/parser.js';
import type { CompileOptions } from '../core/types.js';
import { getContrastThemesFilePath, loadStarfallConfig, resolveContrastThemes } from './config.js';
import {
  formatDiagnostic,
  loadScannedMarkup,
  loadStarfallTemplates,
  writeStrictStarfallTypesIfChanged,
} from './fs-scan.js';

export interface EsbuildOnResolveArgs {
  path: string;
  importer: string;
  resolveDir: string;
}

export interface EsbuildOnResolveResult {
  path?: string;
  namespace?: string;
  pluginData?: unknown;
}

export interface EsbuildOnLoadArgs {
  path: string;
  namespace: string;
  pluginData?: unknown;
}

export interface EsbuildOnLoadResult {
  contents: string;
  loader: 'css' | 'text';
  resolveDir?: string;
  watchFiles?: string[];
}

export interface EsbuildPluginBuild {
  initialOptions?: {
    absWorkingDir?: string;
    minify?: boolean;
  };
  onResolve(
    options: { filter: RegExp; namespace?: string },
    callback: (args: EsbuildOnResolveArgs) => EsbuildOnResolveResult | null | undefined
  ): void;
  onLoad(
    options: { filter: RegExp; namespace?: string },
    callback: (args: EsbuildOnLoadArgs) => EsbuildOnLoadResult | null | undefined
  ): void;
}

export interface EsbuildPlugin {
  name: string;
  setup(build: EsbuildPluginBuild): void;
}

export interface StarfallEsbuildOptions extends Omit<CompileOptions, 'content' | 'tokens'> {
  /** Root project directory (defaults to esbuild `absWorkingDir` or `process.cwd()`). */
  root?: string;
  /** Explicit `.sf` / `.sf.css` template paths (defaults to config or auto-discovery). */
  templates?: string[];
  /** Explicit markup files or directories to scan for `data-sf` tokens. */
  content?: string[];
  /** Output mode: `'css'` (emits bundled CSS) or `'inline'` (exports compiled CSS string for strict-CSP `<style nonce>`). Appending `?raw` or `?inline` to any import also forces inline text mode. */
  mode?: 'css' | 'inline';
  /** Optional `.d.ts` output path (or `true` for `starfall-env.d.ts`). */
  dts?: boolean | string;
  /** Include built-in `starfall:ui` templates in generated strict `.d.ts` output. Defaults to false. */
  includeStdlib?: boolean;
  /** Emit `declare module 'starfallcss/helper'` augmentation in generated `.d.ts` output. Defaults to true. */
  augmentHelper?: boolean;
  /** Emit `declare global` JSX `HTMLAttributes` augmentation in generated `.d.ts` output. Defaults to true. */
  augmentJsx?: boolean;
}

const VIRTUAL_NS = 'starfall-css';
const VIRTUAL_SPEC_RE = /^(?:virtual:)?starfall\.css(?:\?(?:raw|inline))?$/;
const SF_FILE_RE = /\.sf(?:\.css)?(?:\?(?:raw|inline))?$/;

/**
 * Zero-dependency esbuild plugin (`starfallcss/esbuild`) supporting both emitted `.css`
 * bundles and virtual inline-text CSS imports (`?raw` / `?inline` / `mode: 'inline'`)
 * for strict-CSP nonce-pinned webviews, with full watch-mode file invalidation.
 */
export function starfallEsbuild(options: StarfallEsbuildOptions = {}): EsbuildPlugin {
  return {
    name: 'starfallcss',
    setup(build: EsbuildPluginBuild) {
      const rootDir = path.resolve(
        options.root ?? build.initialOptions?.absWorkingDir ?? process.cwd()
      );

      build.onResolve({ filter: VIRTUAL_SPEC_RE }, (args) => {
        const isInline =
          args.path.endsWith('?raw') || args.path.endsWith('?inline') || options.mode === 'inline';
        return {
          path: isInline ? 'starfall.css?inline' : 'starfall.css',
          namespace: VIRTUAL_NS,
          pluginData: { isVirtual: true, isInline },
        };
      });

      build.onResolve({ filter: SF_FILE_RE }, (args) => {
        const qIdx = args.path.indexOf('?');
        const cleanPath = qIdx >= 0 ? args.path.slice(0, qIdx) : args.path;
        const query = qIdx >= 0 ? args.path.slice(qIdx) : '';
        const isInline = query === '?raw' || query === '?inline' || options.mode === 'inline';
        const resolvedPath = path.resolve(args.resolveDir || rootDir, cleanPath);
        return {
          path: resolvedPath,
          namespace: VIRTUAL_NS,
          pluginData: { isVirtual: false, isInline, targetFile: resolvedPath },
        };
      });

      build.onLoad({ filter: /.*/, namespace: VIRTUAL_NS }, (args) => {
        const pluginData = (args.pluginData ?? {}) as {
          isVirtual?: boolean;
          isInline?: boolean;
          targetFile?: string;
        };
        const { config, configPath } = loadStarfallConfig(rootDir);
        const attribute = options.attribute ?? config.attribute ?? 'data-sf';
        const templatePaths = pluginData.targetFile
          ? [pluginData.targetFile]
          : options.templates && options.templates.length > 0
            ? options.templates
            : config.templates;
        const contentPaths =
          options.content && options.content.length > 0 ? options.content : config.content;

        const { files: templateFiles, source: templateSource } = loadStarfallTemplates(
          rootDir,
          templatePaths
        );
        const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
        const ast = parseStarfall(templateSource);

        const utilityLocations =
          (options.sourceMap ?? config.sourceMap)
            ? extractUtilityFirstLocations(
                scannedMarkup.map((m) => ({
                  file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
                  content: m.content,
                })),
                attribute
              )
            : undefined;

        const compiled = compileStarfallAst(ast, {
          includeReset: options.includeReset ?? config.includeReset,
          includeHiddenReset: options.includeHiddenReset ?? config.includeHiddenReset,
          includeFocusReset: options.includeFocusReset ?? config.includeFocusReset,
          includeScriptLineHeight:
            options.includeScriptLineHeight ?? config.includeScriptLineHeight,
          includeInterpolateSize: options.includeInterpolateSize ?? config.includeInterpolateSize,
          includeTheme: options.includeTheme ?? config.includeTheme,
          includeDefaultDarkTheme:
            options.includeDefaultDarkTheme ?? config.includeDefaultDarkTheme,
          autoMotionReduce: options.autoMotionReduce ?? config.autoMotionReduce,
          rtlSelector: options.rtlSelector ?? config.rtlSelector,
          prependLayers: options.prependLayers ?? config.prependLayers,
          layers: options.layers ?? config.layers,
          minify: options.minify ?? config.minify ?? build.initialOptions?.minify,
          sourceMap: options.sourceMap ?? config.sourceMap,
          sourceMapFile: options.sourceMapFile,
          sourceMapBaseDir: options.sourceMapBaseDir ?? rootDir,
          sourceMapIncludeContent:
            options.sourceMapIncludeContent ?? config.sourceMapIncludeContent,
          treeShakeStdlib: options.treeShakeStdlib ?? config.treeShakeStdlib,
          treeShakeTemplates: options.treeShakeTemplates ?? config.treeShakeTemplates,
          safelist: options.safelist ?? config.safelist,
          contrastThemes: resolveContrastThemes(config, rootDir, options.contrastThemes),
          contrastPairs: options.contrastPairs ?? config.contrastPairs,
          contrastIgnoreSelectors:
            options.contrastIgnoreSelectors ?? config.contrastIgnoreSelectors,
          warnDynamicSf: options.warnDynamicSf,
          themeOverrides: options.themeOverrides,
          utilityLocations,
          attribute,
          content: scannedMarkup.map((m) => m.content),
        });

        for (const diag of compiled.diagnostics) {
          console.warn(`[starfall:esbuild] ${formatDiagnostic(diag, rootDir)}`);
        }

        if (options.dts) {
          const dtsPath = typeof options.dts === 'string' ? options.dts : 'starfall-env.d.ts';
          writeStrictStarfallTypesIfChanged(rootDir, dtsPath, ast, {
            includeStdlib: options.includeStdlib,
            augmentHelper: options.augmentHelper ?? config.augmentHelper,
            augmentJsx: options.augmentJsx ?? config.augmentJsx,
            attribute,
          });
        }

        const contrastThemesFile = getContrastThemesFilePath(config, rootDir);
        const watchFiles = [
          ...templateFiles,
          ...scannedMarkup.map((m) => m.filePath),
          ...(configPath ? [configPath] : []),
          ...(contrastThemesFile ? [contrastThemesFile] : []),
        ];

        return {
          contents: compiled.css,
          loader: pluginData.isInline ? 'text' : 'css',
          resolveDir: rootDir,
          watchFiles,
        };
      });
    },
  };
}

export default starfallEsbuild;

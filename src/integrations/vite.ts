import path from 'node:path';
import { compileStarfallAst } from '../core/compiler.js';
import { matchesAllowFilePattern } from '../core/linter/shared.js';
import { parseStarfall } from '../core/parser.js';
import type { CompileOptions, StarfallAST } from '../core/types.js';
import { getContrastThemesFilePath, loadStarfallConfig, resolveContrastThemes } from './config.js';
import {
  formatDiagnostic,
  isIgnoredProjectPath,
  isStarfallTemplateFile,
  loadScannedMarkup,
  loadStarfallTemplates,
  MARKUP_EXTENSIONS,
  readTemplateWithLocalImports,
  writeStrictStarfallTypesIfChanged,
} from './fs-scan.js';

export interface StarfallViteOptions extends Omit<CompileOptions, 'content'> {
  /** Paths to `.sf` or `.sf.css` template files. Auto-discovered when omitted. */
  templates?: string[];
  /** Directories or files to scan for `data-sf` attributes and `sf()` calls. Defaults to Vite root. */
  scanDirs?: string[];
  /** Optional output path for auto-generated `.d.ts` autocomplete declarations (e.g. 'src/starfall-env.d.ts'). */
  dts?: string | boolean;
  /** Optional path/glob filter selecting which `.sf.css` modules contribute to the merged `dts` file in multi-entry builds. */
  dtsScope?: string[];
  /** Include built-in `starfall:ui` templates in generated strict `.d.ts` output. Defaults to false. */
  includeStdlib?: boolean;
  /** Emit `declare module 'starfallcss/helper'` augmentation in generated `.d.ts` output. Defaults to true. */
  augmentHelper?: boolean;
  /** Emit `declare global` JSX `HTMLAttributes` augmentation in generated `.d.ts` output. Defaults to true. */
  augmentJsx?: boolean;
}

export interface MinimalVitePlugin<M = any> {
  name: string;
  enforce?: 'pre' | 'post';
  configResolved?(config: { root: string }): void;
  resolveId?(id: string, importer?: string): string | null | undefined;
  load?(id: string): string | null | undefined;
  buildEnd?(): void;
  handleHotUpdate?(ctx: {
    file: string;
    modules?: M[];
    server: {
      moduleGraph: {
        getModuleById(id: string): M | undefined;
        invalidateModule(mod: M): void;
      };
      ws: { send(payload: { type: string }): void };
    };
  }): M[] | void;
}

const VIRTUAL_IDS = new Set(['virtual:starfall.css', 'starfall.css']);
const RESOLVED_VIRTUAL_ID = '\0virtual:starfall.css';

function mergeStarfallAsts(asts: Iterable<StarfallAST>): StarfallAST {
  const merged: StarfallAST = {
    themes: [],
    macros: {},
    interfaces: {},
    interfaceOrder: [],
    templates: {},
    templateOrder: [],
    layeredCss: [],
    keyframes: [],
    properties: [],
    rawCss: [],
    diagnostics: [],
  };
  const seenTemplates = new Set<string>();
  const seenInterfaces = new Set<string>();

  for (const ast of asts) {
    merged.themes.push(...ast.themes);
    for (const [mName, macro] of Object.entries(ast.macros)) {
      merged.macros[mName] = macro;
    }
    for (const iName of ast.interfaceOrder ?? Object.keys(ast.interfaces ?? {})) {
      const iface =
        ast.interfaces && Object.hasOwn(ast.interfaces, iName) ? ast.interfaces[iName] : undefined;
      if (!iface) continue;
      merged.interfaces![iName] = iface;
      if (!seenInterfaces.has(iName)) {
        seenInterfaces.add(iName);
        merged.interfaceOrder!.push(iName);
      }
    }
    for (const tName of ast.templateOrder) {
      const tpl = Object.hasOwn(ast.templates, tName) ? ast.templates[tName] : undefined;
      if (!tpl) continue;
      merged.templates[tName] = tpl;
      if (!seenTemplates.has(tName)) {
        seenTemplates.add(tName);
        merged.templateOrder.push(tName);
      }
    }
    merged.layeredCss.push(...ast.layeredCss);
    if (ast.keyframes) merged.keyframes!.push(...ast.keyframes);
    if (ast.properties) merged.properties!.push(...ast.properties);
    merged.rawCss.push(...ast.rawCss);
  }

  return merged;
}

/**
 * Zero-config Vite plugin for StarfallCSS.
 * Supports `import 'starfall.css'`, `import 'virtual:starfall.css'`, and direct `.sf.css` imports.
 */
export function starfallVite(options: StarfallViteOptions = {}): MinimalVitePlugin {
  let projectRoot = process.cwd();
  const loadedSfModules = new Set<string>();
  const moduleAsts = new Map<string, StarfallAST>();
  let lastDtsConfig: {
    target: string | boolean | undefined;
    includeStdlib?: boolean;
    augmentHelper?: boolean;
    augmentJsx?: boolean;
    attribute?: string;
  } = {
    target: options.dts,
    includeStdlib: options.includeStdlib,
    augmentHelper: options.augmentHelper,
    augmentJsx: options.augmentJsx,
    attribute: options.attribute,
  };

  const emitMergedDts = () => {
    if (!lastDtsConfig.target || moduleAsts.size === 0) return;
    const selected: StarfallAST[] = [];
    const sortedEntries = [...moduleAsts.entries()].sort(([a], [b]) => a.localeCompare(b));
    for (const [modKey, ast] of sortedEntries) {
      if (
        options.dtsScope &&
        options.dtsScope.length > 0 &&
        modKey !== RESOLVED_VIRTUAL_ID &&
        !matchesAllowFilePattern(path.relative(projectRoot, modKey), options.dtsScope) &&
        !matchesAllowFilePattern(modKey, options.dtsScope)
      ) {
        continue;
      }
      selected.push(ast);
    }
    if (selected.length === 0) return;
    const mergedAst = selected.length === 1 ? selected[0] : mergeStarfallAsts(selected);
    const dtsPath =
      typeof lastDtsConfig.target === 'string' ? lastDtsConfig.target : 'starfall-env.d.ts';
    writeStrictStarfallTypesIfChanged(projectRoot, dtsPath, mergedAst, {
      includeStdlib: lastDtsConfig.includeStdlib,
      augmentHelper: lastDtsConfig.augmentHelper,
      augmentJsx: lastDtsConfig.augmentJsx,
      attribute: lastDtsConfig.attribute,
    });
  };

  const compileAndEmit = (source: string, moduleKey: string): string => {
    const { config: fileConfig } = loadStarfallConfig(projectRoot);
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
      contrastThemes: resolveContrastThemes(fileConfig, projectRoot, options.contrastThemes),
      contrastPairs: options.contrastPairs ?? fileConfig.contrastPairs,
      contrastIgnoreSelectors:
        options.contrastIgnoreSelectors ?? fileConfig.contrastIgnoreSelectors,
      ...options,
    };
    const ast = parseStarfall(source, { imports: mergedOptions.imports, file: mergedOptions.file });
    moduleAsts.set(moduleKey, ast);
    lastDtsConfig = {
      target: options.dts ?? fileConfig.types,
      includeStdlib: options.includeStdlib,
      augmentHelper: options.augmentHelper ?? fileConfig.augmentHelper,
      augmentJsx: options.augmentJsx ?? fileConfig.augmentJsx,
      attribute: mergedOptions.attribute,
    };
    emitMergedDts();
    const scanDirs = options.scanDirs ?? fileConfig.content;
    const content = loadScannedMarkup(projectRoot, scanDirs).map((m) => m.content);
    const compiled = compileStarfallAst(ast, { ...mergedOptions, content });
    if (!mergedOptions.onDiagnostic) {
      for (const diag of compiled.diagnostics) {
        console.warn(`[starfall] ${formatDiagnostic(diag, projectRoot)}`);
      }
    }
    return compiled.css;
  };

  return {
    name: 'vite-plugin-starfallcss',
    enforce: 'pre',
    configResolved(config) {
      projectRoot = config.root;
    },
    resolveId(id, importer) {
      if (VIRTUAL_IDS.has(id)) {
        return RESOLVED_VIRTUAL_ID;
      }
      if (isStarfallTemplateFile(id)) {
        const baseDir = importer ? path.dirname(importer) : projectRoot;
        const absPath = path.isAbsolute(id) ? id : path.resolve(baseDir, id);
        return `\0starfall:${absPath}.css`;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_ID) {
        const { config: fileConfig } = loadStarfallConfig(projectRoot);
        const { source } = loadStarfallTemplates(
          projectRoot,
          options.templates ?? fileConfig.templates
        );
        return compileAndEmit(source, RESOLVED_VIRTUAL_ID);
      }

      if (id.startsWith('\0starfall:') && id.endsWith('.css')) {
        loadedSfModules.add(id);
        const realPath = id.slice('\0starfall:'.length, -'.css'.length);
        return compileAndEmit(readTemplateWithLocalImports(realPath), realPath);
      }

      return null;
    },
    buildEnd() {
      emitMergedDts();
    },
    handleHotUpdate({ file, modules, server }) {
      if (file.endsWith('.d.ts')) return;
      const absFile = path.resolve(file);
      if (isIgnoredProjectPath(path.relative(projectRoot, absFile))) return;
      const ext = path.extname(file).toLowerCase();
      const { config: fileConfig, configPath } = loadStarfallConfig(projectRoot);
      const contrastThemesFile = getContrastThemesFilePath(fileConfig, projectRoot);
      const isWatchedMeta =
        (configPath && absFile === path.resolve(configPath)) ||
        (contrastThemesFile && absFile === path.resolve(contrastThemesFile));
      if (isStarfallTemplateFile(file) || MARKUP_EXTENSIONS.has(ext) || isWatchedMeta) {
        const invalidated: unknown[] = [];
        const virtualMod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
        if (virtualMod) {
          server.moduleGraph.invalidateModule(virtualMod);
          invalidated.push(virtualMod);
        }
        for (const modId of loadedSfModules) {
          const sfMod = server.moduleGraph.getModuleById(modId);
          if (sfMod) {
            server.moduleGraph.invalidateModule(sfMod);
            invalidated.push(sfMod);
          }
        }
        if (invalidated.length > 0) {
          return [...(modules ?? []), ...invalidated];
        }
      }
    },
  };
}

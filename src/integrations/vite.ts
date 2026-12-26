import path from 'node:path';
import { compileStarfallAst } from '../core/compiler.js';
import { parseStarfall } from '../core/parser.js';
import type { CompileOptions } from '../core/types.js';
import { getContrastThemesFilePath, loadStarfallConfig, resolveContrastThemes } from './config.js';
import {
  formatDiagnostic,
  isStarfallTemplateFile,
  loadScannedMarkup,
  loadStarfallTemplates,
  MARKUP_EXTENSIONS,
  readTemplateWithLocalImports,
  writeStarfallTypesIfChanged,
} from './fs-scan.js';

export interface StarfallViteOptions extends Omit<CompileOptions, 'content'> {
  /** Paths to `.sf` or `.sf.css` template files. Auto-discovered when omitted. */
  templates?: string[];
  /** Directories or files to scan for `data-sf` attributes and `sf()` calls. Defaults to Vite root. */
  scanDirs?: string[];
  /** Optional output path for auto-generated `.d.ts` autocomplete declarations (e.g. 'src/starfall-env.d.ts'). */
  dts?: string | boolean;
}

export interface MinimalVitePlugin<M = any> {
  name: string;
  enforce?: 'pre' | 'post';
  configResolved?(config: { root: string }): void;
  resolveId?(id: string, importer?: string): string | null | undefined;
  load?(id: string): string | null | undefined;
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

/**
 * Zero-config Vite plugin for StarfallCSS.
 * Supports `import 'starfall.css'`, `import 'virtual:starfall.css'`, and direct `.sf.css` imports.
 */
export function starfallVite(options: StarfallViteOptions = {}): MinimalVitePlugin {
  let projectRoot = process.cwd();
  const loadedSfModules = new Set<string>();

  const compileAndEmit = (source: string): string => {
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
      ...options,
    };
    const ast = parseStarfall(source, { imports: mergedOptions.imports, file: mergedOptions.file });
    writeStarfallTypesIfChanged(
      projectRoot,
      options.dts ?? fileConfig.types,
      ast,
      mergedOptions.attribute
    );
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
        return compileAndEmit(source);
      }

      if (id.startsWith('\0starfall:') && id.endsWith('.css')) {
        loadedSfModules.add(id);
        const realPath = id.slice('\0starfall:'.length, -'.css'.length);
        return compileAndEmit(readTemplateWithLocalImports(realPath));
      }

      return null;
    },
    handleHotUpdate({ file, modules, server }) {
      if (file.endsWith('.d.ts')) return;
      const ext = path.extname(file).toLowerCase();
      const { config: fileConfig, configPath } = loadStarfallConfig(projectRoot);
      const contrastThemesFile = getContrastThemesFilePath(fileConfig, projectRoot);
      const absFile = path.resolve(file);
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
        if (invalidated.length > 0 && (isStarfallTemplateFile(file) || isWatchedMeta || modules)) {
          return [...(modules ?? []), ...invalidated];
        }
      }
    },
  };
}

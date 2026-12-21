import path from 'node:path';
import { compileStarfall } from '../core/compiler.js';
import type { CompileOptions } from '../core/types.js';
import {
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
        const { source } = loadStarfallTemplates(projectRoot, options.templates);
        writeStarfallTypesIfChanged(projectRoot, options.dts, source, options.attribute);
        const content = loadScannedMarkup(projectRoot, options.scanDirs).map((m) => m.content);
        const compiled = compileStarfall(source, { ...options, content });
        if (!options.onDiagnostic) {
          for (const d of compiled.diagnostics) {
            const rel = d.file && path.isAbsolute(d.file) ? path.relative(projectRoot, d.file) : d.file;
            const loc = rel ? `${rel}${d.line ? `:${d.line}` : ''} ` : '';
            console.warn(`[starfall] ${loc}${d.message}`);
          }
        }
        return compiled.css;
      }

      if (id.startsWith('\0starfall:') && id.endsWith('.css')) {
        loadedSfModules.add(id);
        const realPath = id.slice('\0starfall:'.length, -'.css'.length);
        const source = readTemplateWithLocalImports(realPath);
        writeStarfallTypesIfChanged(projectRoot, options.dts, source, options.attribute);
        const content = loadScannedMarkup(projectRoot, options.scanDirs).map((m) => m.content);
        const compiled = compileStarfall(source, { ...options, content });
        if (!options.onDiagnostic) {
          for (const d of compiled.diagnostics) {
            const rel = d.file && path.isAbsolute(d.file) ? path.relative(projectRoot, d.file) : d.file;
            const loc = rel ? `${rel}${d.line ? `:${d.line}` : ''} ` : '';
            console.warn(`[starfall] ${loc}${d.message}`);
          }
        }
        return compiled.css;
      }

      return null;
    },
    handleHotUpdate({ file, modules, server }) {
      const ext = path.extname(file).toLowerCase();
      if (isStarfallTemplateFile(file) || MARKUP_EXTENSIONS.has(ext)) {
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
        if (invalidated.length > 0 && (isStarfallTemplateFile(file) || modules)) {
          return [...(modules ?? []), ...invalidated];
        }
      }
    },
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { compileStarfall } from '../core/compiler.js';
import type { CompileOptions } from '../core/types.js';

export interface StarfallViteOptions extends Omit<CompileOptions, 'content'> {
  /** Paths to `.sf` or `.sf.css` template files relative to project root. */
  templates?: string[];
  /** Directories or files to scan for `data-sf` attributes and `sf()` calls. */
  scanDirs?: string[];
}

const MARKUP_EXTENSIONS = new Set([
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

function collectMarkupFiles(dirPath: string, out: string[] = []): string[] {
  if (!fs.existsSync(dirPath)) return out;
  const stat = fs.statSync(dirPath);
  if (stat.isFile()) {
    if (MARKUP_EXTENSIONS.has(path.extname(dirPath).toLowerCase())) {
      out.push(dirPath);
    }
    return out;
  }

  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === 'dist-lib' ||
      entry.name.startsWith('.')
    ) {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectMarkupFiles(full, out);
    } else if (MARKUP_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

export interface MinimalVitePlugin {
  name: string;
  enforce?: 'pre' | 'post';
  configResolved?(config: { root: string }): void;
  resolveId?(id: string, importer?: string): string | null | undefined;
  load?(id: string): string | null | undefined;
  handleHotUpdate?(ctx: {
    file: string;
    server: {
      moduleGraph: {
        getModuleById(id: string): unknown;
        invalidateModule(mod: unknown): void;
      };
      ws: { send(payload: { type: string }): void };
    };
  }): void;
}

const VIRTUAL_ID = 'virtual:starfall.css';
const RESOLVED_VIRTUAL_ID = '\0virtual:starfall.css';

/**
 * Vite plugin for StarfallCSS.
 * Supports `import 'virtual:starfall.css'` as well as direct `.sf.css` imports.
 */
export function starfallVite(options: StarfallViteOptions = {}): MinimalVitePlugin {
  let projectRoot = process.cwd();

  const readScannedContent = (): string[] => {
    const dirs = options.scanDirs ?? [projectRoot];
    const files: string[] = [];
    for (const d of dirs) {
      collectMarkupFiles(path.resolve(projectRoot, d), files);
    }
    return files.map((f) => fs.readFileSync(f, 'utf8'));
  };

  const readConfiguredTemplates = (): string => {
    if (!options.templates || options.templates.length === 0) return '';
    return options.templates
      .map((tplPath) => {
        const resolved = path.resolve(projectRoot, tplPath);
        return fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
      })
      .join('\n\n');
  };

  return {
    name: 'vite-plugin-starfallcss',
    enforce: 'pre',
    configResolved(config) {
      projectRoot = config.root;
    },
    resolveId(id, importer) {
      if (id === VIRTUAL_ID) {
        return RESOLVED_VIRTUAL_ID;
      }
      if (id.endsWith('.sf.css')) {
        const baseDir = importer ? path.dirname(importer) : projectRoot;
        const absPath = path.isAbsolute(id) ? id : path.resolve(baseDir, id);
        // Append virtual `.css` suffix so Vite treats the compiled result as standard CSS
        return `\0starfall:${absPath}.css`;
      }
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL_ID) {
        const templateSource = readConfiguredTemplates();
        const content = readScannedContent();
        return compileStarfall(templateSource, {
          ...options,
          content,
        }).css;
      }

      if (id.startsWith('\0starfall:') && id.endsWith('.css')) {
        const realPath = id.slice('\0starfall:'.length, -'.css'.length);
        const source = fs.readFileSync(realPath, 'utf8');
        const content = readScannedContent();
        return compileStarfall(source, {
          ...options,
          content,
        }).css;
      }

      return null;
    },
    handleHotUpdate({ file, server }) {
      const ext = path.extname(file).toLowerCase();
      if (file.endsWith('.sf.css') || MARKUP_EXTENSIONS.has(ext)) {
        const virtualMod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
        if (virtualMod) {
          server.moduleGraph.invalidateModule(virtualMod);
        }
        if (file.endsWith('.sf.css')) {
          const sfMod = server.moduleGraph.getModuleById(`\0starfall:${file}.css`);
          if (sfMod) {
            server.moduleGraph.invalidateModule(sfMod);
          }
        }
      }
    },
  };
}

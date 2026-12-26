import fs from 'node:fs';
import path from 'node:path';
import { resolveThemePalettes } from '../core/compiler.js';
import { parseStarfall } from '../core/parser.js';
import { tokenToCssVarName } from '../core/theme.js';
import {
  generateTypesFromAst,
  type StarfallTypegenResult,
  type TemplateSchemaEntry,
} from '../core/typegen.js';
import type { StarfallAST } from '../core/types.js';
import type { loadStarfallConfig } from '../integrations/config.js';
import { collectProjectFiles, isStarfallTemplateFile } from '../integrations/fs-scan.js';

export type StarfallLoadedConfig = ReturnType<typeof loadStarfallConfig>['config'];

export interface LspServerContext {
  readonly rootDir: string;
  readonly documents: Map<string, OpenDocument>;
  getConfig(): StarfallLoadedConfig;
  getAttribute(): string;
  buildWorkspaceIndex(): WorkspaceIndex;
}

export interface OpenDocument {
  uri: string;
  filePath: string;
  languageId: string;
  version: number;
  text: string;
}

export interface SymbolLocation {
  file: string;
  line: number;
  col: number;
}

export interface WorkspaceIndex {
  ast: StarfallAST;
  typegen: StarfallTypegenResult;
  palettes: { light: Record<string, string>; dark: Record<string, string> };
  templateFiles: Array<{ file: string; content: string }>;
  templateLocs: Map<string, SymbolLocation>;
  interfaceLocs: Map<string, SymbolLocation>;
  macroLocs: Map<string, SymbolLocation>;
  tokenLocs: Map<string, SymbolLocation>;
  variantLocs: Map<string, Array<{ template: string } & SymbolLocation>>;
  slotLocs: Map<string, Array<{ template: string } & SymbolLocation>>;
  templateEntryMap: Map<string, TemplateSchemaEntry>;
  cssVarToToken: Map<string, string>;
}

export function indexFileSymbols(
  filePath: string,
  content: string,
  templateLocs: Map<string, SymbolLocation>,
  interfaceLocs: Map<string, SymbolLocation>,
  macroLocs: Map<string, SymbolLocation>,
  tokenLocs: Map<string, SymbolLocation>,
  variantLocs: Map<string, Array<{ template: string } & SymbolLocation>>,
  slotLocs: Map<string, Array<{ template: string } & SymbolLocation>>
): void {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  let currentTemplate = '';
  let inTheme = false;
  let themeDepth = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const trimmed = lineText.trim();
    if (!trimmed || trimmed.startsWith('//')) continue;

    const ifaceMatch = /^@interface\s+([a-zA-Z_][a-zA-Z0-9_-]*)/.exec(trimmed);
    if (ifaceMatch) {
      currentTemplate = '';
      const col = lineText.indexOf(ifaceMatch[1]) + 1;
      interfaceLocs.set(ifaceMatch[1], { file: filePath, line: i + 1, col });
      continue;
    }

    const tplMatch =
      /^@(?:abstract\s+template|template\s+abstract|template|blueprint)\s+([a-zA-Z_][a-zA-Z0-9_-]*)/.exec(
        trimmed
      );
    if (tplMatch) {
      currentTemplate = tplMatch[1];
      const col = lineText.indexOf(tplMatch[1]) + 1;
      templateLocs.set(currentTemplate, { file: filePath, line: i + 1, col });
      continue;
    }

    const macroMatch = /^@macro\s+([a-zA-Z_][a-zA-Z0-9_-]*)/.exec(trimmed);
    if (macroMatch) {
      const col = lineText.indexOf(macroMatch[1]) + 1;
      macroLocs.set(macroMatch[1], { file: filePath, line: i + 1, col });
      continue;
    }

    if (/^@theme\b/.test(trimmed) && trimmed.includes('{')) {
      inTheme = true;
      themeDepth = 0;
    }
    if (inTheme) {
      const tokMatch = /\$([a-zA-Z_][a-zA-Z0-9_.-]*)\s*:/.exec(lineText);
      if (tokMatch && !tokenLocs.has(tokMatch[1])) {
        const col = lineText.indexOf(`$${tokMatch[1]}`) + 1;
        tokenLocs.set(tokMatch[1], { file: filePath, line: i + 1, col });
      }
      for (const ch of trimmed) {
        if (ch === '{') themeDepth++;
        else if (ch === '}') themeDepth--;
      }
      if (themeDepth <= 0) inTheme = false;
      continue;
    }

    if (currentTemplate) {
      const varMatch = /^@variant\s+([a-zA-Z0-9_:+,\s-]+?)\s*\{/.exec(trimmed);
      if (varMatch) {
        for (const rawName of varMatch[1].split(',')) {
          const name = rawName.trim();
          if (!name) continue;
          const col = Math.max(1, lineText.indexOf(name) + 1);
          const list = variantLocs.get(name) ?? [];
          list.push({ template: currentTemplate, file: filePath, line: i + 1, col });
          variantLocs.set(name, list);
          if (name.includes(':')) {
            const shortName = name.slice(name.indexOf(':') + 1).trim();
            const shortList = variantLocs.get(shortName) ?? [];
            shortList.push({ template: currentTemplate, file: filePath, line: i + 1, col });
            variantLocs.set(shortName, shortList);
          }
        }
        continue;
      }

      const slotMatch = /^@slot\s+(?:required\s+)?(@?[a-zA-Z][a-zA-Z0-9_-]*)/.exec(trimmed);
      if (slotMatch) {
        const rawSlot = slotMatch[1];
        const normSlot = rawSlot.startsWith('@') ? rawSlot : `@${rawSlot}`;
        const col = Math.max(1, lineText.indexOf(rawSlot) + 1);
        const list = slotLocs.get(normSlot) ?? [];
        list.push({ template: currentTemplate, file: filePath, line: i + 1, col });
        slotLocs.set(normSlot, list);
      }
    }
  }
}

export function buildLspWorkspaceIndex(
  ctx: Omit<LspServerContext, 'buildWorkspaceIndex'>
): WorkspaceIndex {
  const config = ctx.getConfig();
  const diskFiles =
    config.templates && config.templates.length > 0
      ? config.templates.map((p) => path.resolve(ctx.rootDir, p))
      : collectProjectFiles([ctx.rootDir], isStarfallTemplateFile);

  const fileContents = new Map<string, string>();
  for (const f of diskFiles) {
    try {
      fileContents.set(path.resolve(f), fs.readFileSync(f, 'utf8'));
    } catch {
      // Skip missing or unreadable file
    }
  }

  // Overlay open unsaved `.sf.css` / `.sf` editor buffers
  for (const doc of ctx.documents.values()) {
    if (isStarfallTemplateFile(doc.filePath)) {
      fileContents.set(path.resolve(doc.filePath), doc.text);
    }
  }

  const templateFiles: Array<{ file: string; content: string }> = [];
  const combinedSources: string[] = [];
  const templateLocs = new Map<string, SymbolLocation>();
  const interfaceLocs = new Map<string, SymbolLocation>();
  const macroLocs = new Map<string, SymbolLocation>();
  const tokenLocs = new Map<string, SymbolLocation>();
  const variantLocs = new Map<string, Array<{ template: string } & SymbolLocation>>();
  const slotLocs = new Map<string, Array<{ template: string } & SymbolLocation>>();

  for (const [absPath, content] of [...fileContents.entries()].sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    templateFiles.push({ file: absPath, content });
    combinedSources.push(`@starfall-source ${JSON.stringify(absPath)} 1;\n${content}`);
    indexFileSymbols(
      absPath,
      content,
      templateLocs,
      interfaceLocs,
      macroLocs,
      tokenLocs,
      variantLocs,
      slotLocs
    );
  }

  const ast = parseStarfall(combinedSources.join('\n\n'));
  const typegen = generateTypesFromAst(ast, {
    attribute: ctx.getAttribute(),
    augmentJsx: false,
  });
  const palettes = resolveThemePalettes(ast, {
    includeDefaultDarkTheme: config.includeDefaultDarkTheme,
  });
  const templateEntryMap = new Map<string, TemplateSchemaEntry>();
  for (const entry of typegen.schema) {
    templateEntryMap.set(entry.name, entry);
  }

  const cssVarToToken = new Map<string, string>();
  for (const k of [...Object.keys(palettes.light), ...Object.keys(palettes.dark)]) {
    cssVarToToken.set(tokenToCssVarName(k), k);
  }

  return {
    ast,
    typegen,
    palettes,
    templateFiles,
    templateLocs,
    interfaceLocs,
    macroLocs,
    tokenLocs,
    variantLocs,
    slotLocs,
    templateEntryMap,
    cssVarToToken,
  };
}

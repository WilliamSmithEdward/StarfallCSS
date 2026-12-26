import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  auditStarfallDuplicates,
  lintCascadeShadowing,
  lintLayoutSafety,
} from '../core/auditor.js';
import { compileStarfallAst, resolveThemePalettes } from '../core/compiler.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  extractDynamicSfWarnings,
  tokenizeAttributeValue,
} from '../core/extractor.js';
import { formatStarfall } from '../core/formatter.js';
import {
  collectDefinedCssClasses,
  collectDomQueryClasses,
  findUnusedStarfallSymbols,
  lintContainerOpacity,
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintNoInlineStyles,
  lintStarfallSource,
  lintTemplateSlotContracts,
  lintUnusedCssSelectors,
  type StarfallLintConfig,
} from '../core/linter.js';
import { parseStarfall } from '../core/parser.js';
import { SYSTEM_COLOR_TOKENS, tokenToCssVarName } from '../core/theme.js';
import {
  explainStarfall,
  findAttributeConflicts,
  generateTypesFromAst,
  inspectStarfallCapabilities,
  validateStarfallAttribute,
  type StarfallTypegenResult,
  type TemplateSchemaEntry,
} from '../core/typegen.js';
import type { StarfallAST, StarfallDiagnostic } from '../core/types.js';
import { KNOWN_UTILITY_EXAMPLES, resolveUtilityToken } from '../core/utilities.js';
import { loadStarfallConfig, resolveContrastThemes } from '../integrations/config.js';
import {
  collectProjectFiles,
  isStarfallTemplateFile,
  loadScannedMarkup,
} from '../integrations/fs-scan.js';

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export interface LspDiagnostic {
  range: LspRange;
  severity: 1 | 2 | 3 | 4;
  code?: string;
  source: 'starfallcss';
  message: string;
}

export interface LspCompletionItem {
  label: string;
  kind: number;
  detail?: string;
  documentation?: string;
}

export interface LspHover {
  contents: {
    kind: 'markdown';
    value: string;
  };
  range?: LspRange;
}

export interface LspTextEdit {
  range: LspRange;
  newText: string;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

interface OpenDocument {
  uri: string;
  filePath: string;
  languageId: string;
  version: number;
  text: string;
}

interface SymbolLocation {
  file: string;
  line: number;
  col: number;
}

interface WorkspaceIndex {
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

const LSP_DIRECTIVES: Array<{ label: string; detail: string }> = [
  { label: '@theme', detail: 'Declare Starfall theme tokens' },
  { label: '@theme bridge', detail: 'Declare single-source runtime bridge tokens (light + dark)' },
  { label: '@theme dark', detail: 'Declare dark-mode theme token overrides' },
  { label: '@theme light', detail: 'Declare light-mode theme token overrides' },
  {
    label: '@theme density:compact',
    detail: 'Declare density-scoped token overrides ([data-density="compact"])',
  },
  { label: '@template', detail: 'Declare a reusable @template component' },
  {
    label: '@abstract template',
    detail:
      'Declare a zero-emission abstract base template with virtual defaults and @abstract hooks',
  },
  {
    label: '@abstract',
    detail:
      'Declare a pure abstract @block, @slot, @variant, or @state hook inside @abstract template',
  },
  {
    label: '@interface',
    detail: 'Declare a zero-emission compile-time @interface contract for templates',
  },
  {
    label: '@require',
    detail:
      'Declare a structural requirement inside @interface (focus-visible, min-width: 0 on @slot)',
  },
  {
    label: '@contrast-bg',
    detail: 'Annotate an explicit surface background expression for static WCAG contrast checks',
  },
  { label: '@macro', detail: 'Declare a parameterized @macro mixin' },
  { label: '@use', detail: 'Compose template styles (top-level or nested)' },
  { label: '@contains', detail: 'Declare companion child templates or @slot contracts' },
  { label: '@include', detail: 'Invoke a @macro inside a style block' },
  { label: '@block', detail: 'Declare a named overridable style block' },
  { label: '@slot', detail: 'Declare a donut-scoped child @slot' },
  { label: '@variant', detail: 'Declare a template @variant modifier' },
  { label: '@state', detail: 'Declare an interactive @state block' },
  { label: '@apply', detail: 'Apply Starfall utility tokens inside a rule' },
  { label: '@parent', detail: 'Splice inherited parent block statements' },
  { label: '@default', detail: 'Apply default variant(s) in sf.templates' },
  { label: '@vars', detail: 'Declare scoped reactive CSS custom properties' },
  { label: '@for', detail: 'Compile-time bounded @for loop' },
  { label: '@each', detail: 'Compile-time bounded @each loop' },
  { label: '@motion-reduce', detail: '@media (prefers-reduced-motion: reduce)' },
  { label: '@motion-safe', detail: '@media (prefers-reduced-motion: no-preference)' },
  { label: '@rtl', detail: 'Right-to-left directional rule (:dir(rtl) / [dir="rtl"])' },
  { label: '@ltr', detail: 'Left-to-right directional rule (:dir(ltr) / [dir="ltr"])' },
  { label: '@forced-colors', detail: '@media (forced-colors: active) High Contrast rule' },
  { label: '@contrast-more', detail: '@media (prefers-contrast: more) contrast rule' },
  { label: '@dark', detail: 'Dark theme scoped nested rule' },
  { label: '@light', detail: 'Light theme scoped nested rule' },
  { label: '@cq', detail: 'First-class container query (@cq(name < 420px) / @cq(>= 640px))' },
  { label: '@container', detail: 'CSS container query block with $container.* token support' },
  { label: '@lang', detail: 'Script-aware language modifier (@lang(ur) / @lang(hi, mr, ar))' },
  { label: '@keyframes', detail: 'First-class tree-shakeable animation @keyframes block' },
  { label: '@property', detail: 'First-class typed CSS Houdini @property rule' },
  { label: '@layer', detail: 'Place raw CSS inside an explicit sf.* cascade layer' },
];

function uriToFsPath(uri: string): string {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri);
    } catch {
      return uri.replace(/^file:\/\//, '');
    }
  }
  return uri;
}

function fsPathToUri(filePath: string): string {
  try {
    return pathToFileURL(path.resolve(filePath)).href;
  } catch {
    return `file:///${filePath.replace(/\\/g, '/')}`;
  }
}

function offsetToPosition(text: string, offset: number): LspPosition {
  const limit = Math.max(0, Math.min(offset, text.length));
  let line = 0;
  let character = 0;
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      character = 0;
    } else {
      character++;
    }
  }
  return { line, character };
}

function positionToOffset(text: string, pos: LspPosition): number {
  let line = 0;
  let i = 0;
  while (i < text.length && line < pos.line) {
    if (text.charCodeAt(i) === 10) line++;
    i++;
  }
  return Math.min(text.length, i + Math.max(0, pos.character));
}

function lineColToRange(text: string, line1: number, col1: number, tokenLen: number = 1): LspRange {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const line0 = Math.max(0, Math.min(lines.length - 1, line1 - 1));
  const lineText = lines[line0] ?? '';
  const startChar = Math.max(0, Math.min(lineText.length, col1 - 1));
  const endChar = Math.min(lineText.length, Math.max(startChar + 1, startChar + tokenLen));
  return {
    start: { line: line0, character: startChar },
    end: { line: line0, character: endChar },
  };
}

function extractWordAtPosition(
  text: string,
  pos: LspPosition
): { word: string; startChar: number; endChar: number; lineText: string } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const lineText = lines[pos.line] ?? '';
  const isWordChar = (ch: string | undefined): boolean =>
    Boolean(ch && /[a-zA-Z0-9_.:@$/!-]/.test(ch));

  let start = Math.max(0, Math.min(lineText.length, pos.character));
  while (start > 0 && isWordChar(lineText[start - 1])) start--;
  let end = Math.max(0, Math.min(lineText.length, pos.character));
  while (end < lineText.length && isWordChar(lineText[end])) end++;
  return {
    word: lineText.slice(start, end),
    startChar: start,
    endChar: end,
    lineText,
  };
}

function findDataSfAttributeAtPosition(
  text: string,
  pos: LspPosition,
  attribute: string
): { attrValue: string; valueStartOffset: number; cursorInValue: number } | null {
  const offset = positionToOffset(text, pos);
  const escaped = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attrRe = new RegExp(`(?:^|[\\s:])${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'g');
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(text)) !== null) {
    const rawVal = m[1] ?? m[2] ?? '';
    const quoteChar = m[1] !== undefined ? '"' : "'";
    const valStart = m.index + m[0].indexOf(quoteChar) + 1;
    const valEnd = valStart + rawVal.length;
    if (offset >= valStart && offset <= valEnd) {
      return {
        attrValue: rawVal,
        valueStartOffset: valStart,
        cursorInValue: offset - valStart,
      };
    }
  }
  return null;
}

function indexFileSymbols(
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

export interface StarfallLspServerOptions {
  /** Override HTML attribute name (defaults to config or `'data-sf'`). */
  attribute?: string;
  /** Callback invoked whenever the server emits a JSON-RPC notification (e.g. `publishDiagnostics`). */
  onNotification?: (notification: JsonRpcNotification) => void;
}

/**
 * Lightweight, zero-dependency StarfallCSS Language Server (LSP 3.17 JSON-RPC 2.0).
 * Provides live diagnostics, autocomplete, hover documentation, go-to-definition,
 * and `starfall format` formatting for `.sf.css`/`.sf` and HTML/TS/JS/JSX/TSX `data-sf`.
 */
export class StarfallLspServer {
  private readonly rootDir: string;
  private readonly options: StarfallLspServerOptions;
  private readonly documents = new Map<string, OpenDocument>();
  private initialized = false;
  private shutdownRequested = false;

  constructor(rootDir: string, options: StarfallLspServerOptions = {}) {
    this.rootDir = path.resolve(rootDir);
    this.options = options;
  }

  private getConfig() {
    try {
      return loadStarfallConfig(this.rootDir).config;
    } catch {
      return {};
    }
  }

  private getAttribute(): string {
    return this.options.attribute ?? this.getConfig().attribute ?? 'data-sf';
  }

  private buildWorkspaceIndex(): WorkspaceIndex {
    const config = this.getConfig();
    const diskFiles =
      config.templates && config.templates.length > 0
        ? config.templates.map((p) => path.resolve(this.rootDir, p))
        : collectProjectFiles([this.rootDir], isStarfallTemplateFile);

    const fileContents = new Map<string, string>();
    for (const f of diskFiles) {
      try {
        fileContents.set(path.resolve(f), fs.readFileSync(f, 'utf8'));
      } catch {
        // Skip missing or unreadable file
      }
    }

    // Overlay open unsaved `.sf.css` / `.sf` editor buffers
    for (const doc of this.documents.values()) {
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
      attribute: this.getAttribute(),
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

  private emitNotification(method: string, params: unknown): void {
    this.options.onNotification?.({ jsonrpc: '2.0', method, params });
  }

  public computeDiagnostics(uri: string): LspDiagnostic[] {
    const doc = this.documents.get(uri);
    if (!doc) return [];

    const config = this.getConfig();
    const attribute = this.getAttribute();
    const index = this.buildWorkspaceIndex();
    const diagnostics: LspDiagnostic[] = [];

    const pushDiag = (d: StarfallDiagnostic, fallbackLen: number = 1) => {
      const len = Math.max(1, d.token?.length ?? fallbackLen);
      diagnostics.push({
        range: lineColToRange(doc.text, d.line ?? 1, d.column ?? 1, len),
        severity: d.level === 'error' ? 1 : 2,
        code: d.code,
        source: 'starfallcss',
        message: d.message,
      });
    };

    if (isStarfallTemplateFile(doc.filePath)) {
      let resolvedContrastThemes: Record<string, Record<string, string>> | undefined;
      try {
        resolvedContrastThemes = resolveContrastThemes(config, this.rootDir);
      } catch {
        resolvedContrastThemes = undefined;
      }
      const compiled = compileStarfallAst(index.ast, {
        attribute,
        includeDefaultDarkTheme: config.includeDefaultDarkTheme,
        autoMotionReduce: config.autoMotionReduce,
        rtlSelector: config.rtlSelector,
        contrastThemes: resolvedContrastThemes,
        contrastPairs: config.contrastPairs,
      });
      const absTarget = path.resolve(doc.filePath);

      for (const d of compiled.diagnostics) {
        if (!d.file || path.resolve(d.file) === absTarget) {
          pushDiag(d);
        }
      }

      const relFile = path.relative(this.rootDir, absTarget).replace(/\\/g, '/');
      if (config.lint) {
        for (const d of lintStarfallSource(doc.text, relFile, config.lint)) {
          pushDiag(d);
        }
      }

      const lintCfg: StarfallLintConfig = config.lint ?? {};
      if (
        lintCfg.noDuplicates &&
        (lintCfg.noDuplicates === true || lintCfg.noDuplicates.enabled !== false)
      ) {
        const dupOpts = typeof lintCfg.noDuplicates === 'object' ? lintCfg.noDuplicates : {};
        const dupAudit = auditStarfallDuplicates(index.ast, dupOpts);
        for (const d of dupAudit.diagnostics) {
          if (!d.file || path.resolve(d.file) === absTarget) {
            pushDiag(d);
          }
        }
      }
      if (
        lintCfg.cascadeShadowing &&
        (lintCfg.cascadeShadowing === true || lintCfg.cascadeShadowing.enabled !== false)
      ) {
        for (const d of lintCascadeShadowing(index.ast, lintCfg.cascadeShadowing)) {
          if (!d.file || path.resolve(d.file) === absTarget) {
            pushDiag(d);
          }
        }
      }
      if (
        lintCfg.layoutSafety &&
        (lintCfg.layoutSafety === true || lintCfg.layoutSafety.enabled !== false)
      ) {
        for (const d of lintLayoutSafety(index.ast, lintCfg.layoutSafety)) {
          if (!d.file || path.resolve(d.file) === absTarget) {
            pushDiag(d);
          }
        }
      }
      if (
        lintCfg.noContainerOpacity &&
        (lintCfg.noContainerOpacity === true || lintCfg.noContainerOpacity.enabled !== false)
      ) {
        for (const d of lintContainerOpacity(index.ast, lintCfg.noContainerOpacity)) {
          if (!d.file || path.resolve(d.file) === absTarget) {
            pushDiag(d);
          }
        }
      }
      if (
        lintCfg.unusedCssSelectors &&
        (lintCfg.unusedCssSelectors === true || lintCfg.unusedCssSelectors.enabled !== false)
      ) {
        const scannedMarkup = loadScannedMarkup(this.rootDir, config.content).map((m) => m.content);
        for (const openDoc of this.documents.values()) {
          if (!isStarfallTemplateFile(openDoc.filePath)) scannedMarkup.push(openDoc.text);
        }
        for (const d of lintUnusedCssSelectors(
          [{ file: relFile, content: doc.text }],
          scannedMarkup,
          lintCfg.unusedCssSelectors,
          { safelist: config.safelist }
        )) {
          pushDiag(d);
        }
      }
      if (
        lintCfg.unusedTokens ||
        lintCfg.unusedTemplates ||
        lintCfg.unusedMacros ||
        lintCfg.unusedKeyframes
      ) {
        const scannedMarkup = loadScannedMarkup(this.rootDir, config.content).map((m) => m.content);
        for (const openDoc of this.documents.values()) {
          if (!isStarfallTemplateFile(openDoc.filePath)) scannedMarkup.push(openDoc.text);
        }
        const unused = findUnusedStarfallSymbols(
          index.ast,
          index.templateFiles,
          scannedMarkup,
          attribute
        );
        if (lintCfg.unusedTokens) {
          for (const tok of unused.unusedTokens) {
            if (!tok.file || path.resolve(tok.file) === absTarget) {
              pushDiag({
                level: 'warning',
                code: 'SF_UNUSED_TOKEN',
                token: `$${tok.name}`,
                line: tok.line,
                column: tok.column,
                message: `Unused @theme token "$${tok.name}".`,
              });
            }
          }
        }
        if (lintCfg.unusedTemplates) {
          for (const tpl of unused.unusedTemplates) {
            if (!tpl.file || path.resolve(tpl.file) === absTarget) {
              pushDiag({
                level: 'warning',
                code: 'SF_UNUSED_TEMPLATE',
                token: tpl.name,
                line: tpl.line,
                column: tpl.column,
                message: `Unused @template "${tpl.name}".`,
              });
            }
          }
        }
        if (lintCfg.unusedMacros) {
          for (const mac of unused.unusedMacros) {
            if (!mac.file || path.resolve(mac.file) === absTarget) {
              pushDiag({
                level: 'warning',
                code: 'SF_UNUSED_MACRO',
                token: mac.name,
                line: mac.line,
                column: mac.column,
                message: `Unused @macro "${mac.name}".`,
              });
            }
          }
        }
        if (lintCfg.unusedKeyframes) {
          for (const kf of unused.unusedKeyframes) {
            if (!kf.file || path.resolve(kf.file) === absTarget) {
              pushDiag({
                level: 'warning',
                code: 'SF_UNUSED_KEYFRAME',
                token: kf.name,
                line: kf.line,
                column: kf.column,
                message: `Unused @keyframes "${kf.name}".`,
              });
            }
          }
        }
      }

      return diagnostics;
    }

    // Markup / TS / JS / JSX / TSX diagnostics for `data-sf`
    const relFile = path.relative(this.rootDir, doc.filePath).replace(/\\/g, '/');
    const spans = extractCheckableSpans(doc.text, attribute);
    for (const span of spans) {
      const pos = offsetToPosition(doc.text, span.offset);
      const attrDiags = validateStarfallAttribute(span.attrValue, index.typegen, {
        file: relFile,
        line: pos.line + 1,
      });
      for (const d of attrDiags) {
        const tokIdx = d.token ? span.attrValue.indexOf(d.token) : -1;
        const tokOffset = tokIdx >= 0 ? span.offset + tokIdx : span.offset;
        const startPos = offsetToPosition(doc.text, tokOffset);
        const endPos = offsetToPosition(doc.text, tokOffset + Math.max(1, d.token?.length ?? 1));
        diagnostics.push({
          range: { start: startPos, end: endPos },
          severity: d.level === 'error' ? 1 : 2,
          code: d.code,
          source: 'starfallcss',
          message: d.message,
        });
      }

      if (span.isStaticAttribute) {
        for (const conflict of findAttributeConflicts(span.attrValue)) {
          diagnostics.push({
            range: {
              start: pos,
              end: offsetToPosition(doc.text, span.offset + Math.max(1, span.attrValue.length)),
            },
            severity: 2,
            code: 'SF_ATTRIBUTE_CONFLICT',
            source: 'starfallcss',
            message: `Conflict on "${conflict.property}" (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner}).`,
          });
        }
      }
    }

    if (config.lint?.forbidClassesOnDataSf) {
      for (const d of lintMarkupForbiddenClasses(
        doc.text,
        relFile,
        attribute,
        config.lint.forbidClassesOnDataSf
      )) {
        pushDiag(d);
      }
    }

    if (
      config.lint?.noDeadClasses &&
      (config.lint.noDeadClasses === true || config.lint.noDeadClasses.enabled !== false)
    ) {
      const compiledForClasses = compileStarfallAst(index.ast, { attribute });
      const cssTexts = [compiledForClasses.css];
      if (typeof config.lint.noDeadClasses === 'object') {
        for (const extCss of config.lint.noDeadClasses.externalCss ?? []) {
          const absExt = path.resolve(this.rootDir, extCss);
          try {
            cssTexts.push(fs.readFileSync(absExt, 'utf8'));
          } catch {
            // Skip missing or unreadable file
          }
        }
      }
      const definedClasses = collectDefinedCssClasses(cssTexts);
      const domHooks = collectDomQueryClasses([doc.text]);
      const candidates = {
        templates: index.typegen.schema.filter((s) => !s.isStdlib).map((s) => s.name),
        slots: [...new Set(index.typegen.schema.flatMap((s) => s.slots))],
      };
      for (const d of lintDeadClasses(
        doc.text,
        relFile,
        attribute,
        definedClasses,
        domHooks,
        candidates,
        config.lint.noDeadClasses
      )) {
        pushDiag(d);
      }
    }

    if (config.lint?.noInlineStyles) {
      for (const d of lintNoInlineStyles(doc.text, relFile, config.lint.noInlineStyles)) {
        pushDiag(d);
      }
    }

    if (
      config.lint?.warnDynamicSf &&
      (config.lint.warnDynamicSf === true || config.lint.warnDynamicSf.enabled !== false)
    ) {
      for (const d of extractDynamicSfWarnings(doc.text, relFile, attribute)) {
        pushDiag(d);
      }
    }

    for (const d of lintTemplateSlotContracts(
      doc.text,
      relFile,
      attribute,
      index.typegen.schema,
      config.lint?.validateSlotContracts
    )) {
      pushDiag(d);
    }

    return diagnostics;
  }

  private computeCompletions(uri: string, pos: LspPosition): LspCompletionItem[] {
    const doc = this.documents.get(uri);
    if (!doc) return [];

    const index = this.buildWorkspaceIndex();
    const items: LspCompletionItem[] = [];
    const seen = new Set<string>();
    const addItem = (item: LspCompletionItem) => {
      if (!seen.has(item.label)) {
        seen.add(item.label);
        items.push(item);
      }
    };

    if (isStarfallTemplateFile(doc.filePath)) {
      const lines = doc.text.replace(/\r\n?/g, '\n').split('\n');
      const linePrefix = (lines[pos.line] ?? '').slice(0, pos.character);

      if (
        /\bimplements\s+[a-zA-Z0-9_,\s-]*$/.test(linePrefix) ||
        (/^\s*@interface\b/.test(linePrefix) && /\bextends\s+[a-zA-Z0-9_,\s-]*$/.test(linePrefix))
      ) {
        for (const iface of Object.values(index.ast.interfaces ?? {})) {
          addItem({
            label: iface.name,
            kind: 8, // Interface
            detail:
              iface.extends && iface.extends.length > 0
                ? `@interface extends ${iface.extends.join(', ')}`
                : '@interface contract',
          });
        }
        return items;
      }

      if (
        /@(?:use|contains)\s+(?:required\s+)?[a-zA-Z0-9_@,\s-]*$/.test(linePrefix) ||
        /\bextends\s+[a-zA-Z0-9_-]*$/.test(linePrefix)
      ) {
        for (const entry of index.typegen.schema) {
          addItem({
            label: entry.name,
            kind: 7, // Class
            detail: entry.abstract
              ? `@abstract template${entry.extends ? ` extends ${entry.extends}` : ''}`
              : entry.extends
                ? `@template extends ${entry.extends}`
                : '@template',
          });
        }
        return items;
      }

      if (/@include\s+[a-zA-Z0-9_-]*$/.test(linePrefix)) {
        for (const m of Object.values(index.ast.macros)) {
          const sig = m.params
            .map((p) => (p.defaultValue ? `$${p.name}: ${p.defaultValue}` : `$${p.name}`))
            .join(', ');
          addItem({
            label: m.name,
            kind: 3, // Function
            detail: `@macro ${m.name}(${sig})`,
          });
        }
        return items;
      }

      if (/\$(?:[a-zA-Z0-9_.-]*)$/.test(linePrefix)) {
        for (const [key, val] of Object.entries(index.palettes.light)) {
          const darkVal = index.palettes.dark[key];
          addItem({
            label: `$${key}`,
            kind: 16, // Color / Variable
            detail: darkVal && darkVal !== val ? `light: ${val} | dark: ${darkVal}` : val,
          });
        }
        for (const [key, kw] of Object.entries(SYSTEM_COLOR_TOKENS)) {
          addItem({
            label: `$${key}`,
            kind: 16,
            detail: `CSS system color (${kw})`,
          });
        }
        return items;
      }

      if (/var\(\s*--sf-[a-zA-Z0-9_-]*$/.test(linePrefix)) {
        for (const [cssVar, key] of index.cssVarToToken) {
          addItem({
            label: cssVar,
            kind: 6, // Variable
            detail: index.palettes.light[key] ?? '',
          });
        }
        return items;
      }

      if (/@apply\s+/.test(linePrefix)) {
        for (const util of KNOWN_UTILITY_EXAMPLES) {
          addItem({ label: util, kind: 12, detail: 'Starfall utility' });
        }
        return items;
      }

      if (/(?:^|\s)@[a-zA-Z-]*$/.test(linePrefix)) {
        for (const d of LSP_DIRECTIVES) {
          addItem({ label: d.label, kind: 14, detail: d.detail });
        }
        return items;
      }

      for (const d of LSP_DIRECTIVES) {
        addItem({ label: d.label, kind: 14, detail: d.detail });
      }
      return items;
    }

    // Inside HTML/TS/JS/JSX/TSX `data-sf="..."` attribute
    const attrCtx = findDataSfAttributeAtPosition(doc.text, pos, this.getAttribute());
    if (!attrCtx) return [];

    const existingTokens = tokenizeAttributeValue(attrCtx.attrValue).flatMap(expandGroupedTokens);
    const activeEntries: TemplateSchemaEntry[] = [];
    for (const tok of existingTokens) {
      const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
      const entry = index.templateEntryMap.get(base);
      if (entry) activeEntries.push(entry);
    }

    // Active template's variants, slots, and states first
    for (const entry of activeEntries) {
      for (const v of entry.variants) {
        addItem({ label: v, kind: 20, detail: `@variant on ${entry.name}` });
      }
      for (const sl of entry.slots) {
        addItem({ label: sl, kind: 5, detail: `@slot on ${entry.name}` });
      }
      for (const st of entry.states ?? []) {
        addItem({ label: `${st}:`, kind: 14, detail: `@state modifier on ${entry.name}` });
      }
    }

    for (const entry of index.typegen.schema) {
      if (entry.abstract) continue;
      addItem({
        label: entry.name,
        kind: 7,
        detail: entry.extends ? `@template extends ${entry.extends}` : '@template',
      });
      for (const sl of entry.slots) {
        addItem({ label: sl, kind: 5, detail: `@slot (${entry.name})` });
      }
    }

    const caps = inspectStarfallCapabilities();
    for (const st of caps.states) {
      addItem({ label: `${st}:`, kind: 14, detail: 'Starfall state modifier' });
    }
    for (const mod of ['rtl:', 'ltr:', 'forced-colors:', 'contrast-more:', 'motion-reduce:']) {
      addItem({ label: mod, kind: 14, detail: 'Starfall accessibility/direction modifier' });
    }
    for (const util of KNOWN_UTILITY_EXAMPLES) {
      addItem({ label: util, kind: 12, detail: 'Built-in Starfall utility' });
    }

    return items;
  }

  private computeHover(uri: string, pos: LspPosition): LspHover | null {
    const doc = this.documents.get(uri);
    if (!doc) return null;

    const index = this.buildWorkspaceIndex();
    const { word, startChar, endChar, lineText } = extractWordAtPosition(doc.text, pos);
    if (!word) return null;

    const wordRange: LspRange = {
      start: { line: pos.line, character: startChar },
      end: { line: pos.line, character: endChar },
    };

    if (isStarfallTemplateFile(doc.filePath)) {
      if (word.startsWith('$')) {
        const key = word.slice(1);
        if (Object.hasOwn(SYSTEM_COLOR_TOKENS, key)) {
          return {
            range: wordRange,
            contents: {
              kind: 'markdown',
              value: `**\`$${key}\`**: CSS System Color \`${SYSTEM_COLOR_TOKENS[key]}\``,
            },
          };
        }
        const lightVal = index.palettes.light[key];
        const darkVal = index.palettes.dark[key];
        if (lightVal !== undefined || darkVal !== undefined) {
          const cssVar = tokenToCssVarName(key);
          const parts = [`**\`$${key}\`** (\`${cssVar}\`)`];
          if (lightVal !== undefined) parts.push(`- Light: \`${lightVal}\``);
          if (darkVal !== undefined) parts.push(`- Dark: \`${darkVal}\``);
          return { range: wordRange, contents: { kind: 'markdown', value: parts.join('\n') } };
        }
      }

      if (word.startsWith('--sf-')) {
        const key = index.cssVarToToken.get(word);
        if (key) {
          const lightVal = index.palettes.light[key];
          const darkVal = index.palettes.dark[key];
          return {
            range: wordRange,
            contents: {
              kind: 'markdown',
              value: `**\`${word}\`** (\`$${key}\`)\n- Light: \`${lightVal ?? 'n/a'}\`\n- Dark: \`${darkVal ?? 'n/a'}\``,
            },
          };
        }
      }

      const tplEntry = index.templateEntryMap.get(word);
      if (tplEntry) {
        const headerTag = tplEntry.abstract ? '@abstract template' : '@template';
        const lines = [
          `**\`${headerTag} ${tplEntry.name}\`**${tplEntry.extends ? ` extends \`${tplEntry.extends}\`` : ''}${tplEntry.implements && tplEntry.implements.length > 0 ? ` implements ${tplEntry.implements.map((i) => `\`${i}\``).join(', ')}` : ''}`,
        ];
        if (tplEntry.abstractMembers && tplEntry.abstractMembers.length > 0) {
          lines.push(
            `- Abstract hooks: ${tplEntry.abstractMembers.map((m) => `\`@${m.kind} ${m.name}\``).join(', ')}`
          );
        }
        if (tplEntry.variants.length > 0)
          lines.push(`- Variants: ${tplEntry.variants.map((v) => `\`${v}\``).join(', ')}`);
        if (tplEntry.slots.length > 0)
          lines.push(`- Slots: ${tplEntry.slots.map((s) => `\`${s}\``).join(', ')}`);
        if (tplEntry.requiredSlots && tplEntry.requiredSlots.length > 0)
          lines.push(
            `- Required slots: ${tplEntry.requiredSlots.map((s) => `\`${s}\``).join(', ')}`
          );
        if (tplEntry.contains && tplEntry.contains.length > 0)
          lines.push(`- Contains: ${tplEntry.contains.map((c) => `\`${c}\``).join(', ')}`);
        if (tplEntry.blocks.length > 0)
          lines.push(`- Blocks: ${tplEntry.blocks.map((b) => `\`${b}\``).join(', ')}`);
        return { range: wordRange, contents: { kind: 'markdown', value: lines.join('\n') } };
      }

      if (index.ast.interfaces && Object.hasOwn(index.ast.interfaces, word)) {
        const iface = index.ast.interfaces[word];
        const lines = [
          `**\`@interface ${iface.name}\`**${iface.extends && iface.extends.length > 0 ? ` extends ${iface.extends.map((e) => `\`${e}\``).join(', ')}` : ''}`,
        ];
        const slots = iface.members
          .filter((m) => m.kind === 'slot')
          .map((m) => `\`@${m.name}${m.optional ? '?' : ''}\``);
        const variants = iface.members
          .filter((m) => m.kind === 'variant')
          .map((m) => `\`${m.name}\``);
        const states = iface.members.filter((m) => m.kind === 'state').map((m) => `\`${m.name}\``);
        const blocks = iface.members.filter((m) => m.kind === 'block').map((m) => `\`${m.name}\``);
        if (slots.length > 0) lines.push(`- Slots: ${slots.join(', ')}`);
        if (variants.length > 0) lines.push(`- Variants: ${variants.join(', ')}`);
        if (states.length > 0) lines.push(`- States: ${states.join(', ')}`);
        if (blocks.length > 0) lines.push(`- Blocks: ${blocks.join(', ')}`);
        return { range: wordRange, contents: { kind: 'markdown', value: lines.join('\n') } };
      }

      if (Object.hasOwn(index.ast.macros, word)) {
        const macro = index.ast.macros[word];
        const sig = macro.params
          .map((p) => (p.defaultValue ? `$${p.name}: ${p.defaultValue}` : `$${p.name}`))
          .join(', ');
        return {
          range: wordRange,
          contents: { kind: 'markdown', value: `**\`@macro ${macro.name}(${sig})\`**` },
        };
      }

      if (lineText.trimStart().startsWith('@apply')) {
        const util = resolveUtilityToken(word);
        if (util) {
          const decls = util.declarations.map(([p, v]) => `${p}: ${v};`).join('\n');
          return {
            range: wordRange,
            contents: {
              kind: 'markdown',
              value: `**\`${word}\`** (\`sf.${util.layer}\`)\n\`\`\`css\n${decls}\n\`\`\``,
            },
          };
        }
      }

      return null;
    }

    // Hover inside `data-sf="..."` attribute
    const attrCtx = findDataSfAttributeAtPosition(doc.text, pos, this.getAttribute());
    if (!attrCtx) return null;

    const explained = explainStarfall(attrCtx.attrValue, index.typegen);
    const match = explained.find((item) => item.token === word);
    if (!match) return null;

    return {
      range: wordRange,
      contents: {
        kind: 'markdown',
        value: `**\`${match.token}\`** (\`${match.layer}\`)\n\n${match.detail}`,
      },
    };
  }

  private computeDefinition(uri: string, pos: LspPosition): LspLocation | null {
    const doc = this.documents.get(uri);
    if (!doc) return null;

    const index = this.buildWorkspaceIndex();
    const { word, lineText } = extractWordAtPosition(doc.text, pos);
    if (!word) return null;

    const toLocation = (loc: SymbolLocation | undefined): LspLocation | null => {
      if (!loc) return null;
      return {
        uri: fsPathToUri(loc.file),
        range: {
          start: { line: Math.max(0, loc.line - 1), character: Math.max(0, loc.col - 1) },
          end: {
            line: Math.max(0, loc.line - 1),
            character: Math.max(0, loc.col - 1 + word.length),
          },
        },
      };
    };

    if (isStarfallTemplateFile(doc.filePath)) {
      if (word.startsWith('$')) {
        return toLocation(index.tokenLocs.get(word.slice(1)));
      }
      if (word.startsWith('--sf-')) {
        const key = index.cssVarToToken.get(word);
        return key ? toLocation(index.tokenLocs.get(key)) : null;
      }
      if (/@include\b/.test(lineText) && index.macroLocs.has(word)) {
        return toLocation(index.macroLocs.get(word));
      }
      if (index.interfaceLocs.has(word)) {
        return toLocation(index.interfaceLocs.get(word));
      }
      if (index.templateLocs.has(word)) {
        return toLocation(index.templateLocs.get(word));
      }
      if (index.macroLocs.has(word)) {
        return toLocation(index.macroLocs.get(word));
      }
      return null;
    }

    // Go-to-definition from `data-sf="..."` in HTML/TS/JS/JSX/TSX
    const attrCtx = findDataSfAttributeAtPosition(doc.text, pos, this.getAttribute());
    if (!attrCtx) return null;

    const cleanName = word.includes('(') ? word.slice(0, word.indexOf('(')) : word;
    if (index.templateLocs.has(cleanName)) {
      return toLocation(index.templateLocs.get(cleanName));
    }

    const activeTemplates = tokenizeAttributeValue(attrCtx.attrValue)
      .flatMap(expandGroupedTokens)
      .map((t) => (t.includes('(') ? t.slice(0, t.indexOf('(')) : t))
      .filter((t) => index.templateEntryMap.has(t));

    if (word.startsWith('@')) {
      const candidates = index.slotLocs.get(word) ?? [];
      const preferred =
        candidates.find((c) => activeTemplates.includes(c.template)) ?? candidates[0];
      return toLocation(preferred);
    }

    const varCandidates = index.variantLocs.get(word) ?? [];
    if (varCandidates.length > 0) {
      const preferred =
        varCandidates.find((c) => activeTemplates.includes(c.template)) ?? varCandidates[0];
      return toLocation(preferred);
    }

    return null;
  }

  private computeFormatting(uri: string): LspTextEdit[] {
    const doc = this.documents.get(uri);
    if (!doc || !isStarfallTemplateFile(doc.filePath)) return [];

    try {
      const formatted = formatStarfall(doc.text, { verifySafety: true });
      if (!formatted.changed) return [];
      const lines = doc.text.split('\n');
      const lastLine = Math.max(0, lines.length - 1);
      const lastChar = (lines[lastLine] ?? '').length;
      return [
        {
          range: {
            start: { line: 0, character: 0 },
            end: { line: lastLine, character: lastChar },
          },
          newText: formatted.output,
        },
      ];
    } catch {
      return [];
    }
  }

  private publishDocumentDiagnostics(uri: string): void {
    const diagnostics = this.computeDiagnostics(uri);
    this.emitNotification('textDocument/publishDiagnostics', { uri, diagnostics });
    // When a `.sf.css` / `.sf` buffer changes, refresh diagnostics for all other open buffers too
    const changedDoc = this.documents.get(uri);
    if (changedDoc && isStarfallTemplateFile(changedDoc.filePath)) {
      for (const otherUri of this.documents.keys()) {
        if (otherUri === uri) continue;
        const otherDiags = this.computeDiagnostics(otherUri);
        this.emitNotification('textDocument/publishDiagnostics', {
          uri: otherUri,
          diagnostics: otherDiags,
        });
      }
    }
  }

  /**
   * Handles a single incoming JSON-RPC 2.0 request or notification and returns
   * a response for requests (or `null` for notifications).
   */
  public handleMessage(msg: JsonRpcRequest): JsonRpcResponse | null {
    const { id, method, params = {} } = msg;
    const isRequest = id !== undefined;
    const reply = (result: unknown): JsonRpcResponse | null =>
      isRequest ? { jsonrpc: '2.0', id: id ?? null, result } : null;

    switch (method) {
      case 'initialize':
        this.initialized = true;
        return reply({
          capabilities: {
            textDocumentSync: 1,
            completionProvider: {
              triggerCharacters: ['@', '$', ':', '-', ' ', '"', "'"],
            },
            hoverProvider: true,
            definitionProvider: true,
            documentFormattingProvider: true,
          },
          serverInfo: {
            name: 'starfallcss-lsp',
            version: '1.6.0',
          },
        });
      case 'initialized':
        return null;
      case 'shutdown':
        this.shutdownRequested = true;
        return reply(null);
      case 'exit':
        return null;
      case 'textDocument/didOpen': {
        const td = params.textDocument as
          { uri: string; languageId?: string; version?: number; text: string } | undefined;
        if (td?.uri) {
          this.documents.set(td.uri, {
            uri: td.uri,
            filePath: uriToFsPath(td.uri),
            languageId: td.languageId ?? '',
            version: td.version ?? 1,
            text: td.text ?? '',
          });
          this.publishDocumentDiagnostics(td.uri);
        }
        return null;
      }
      case 'textDocument/didChange': {
        const td = params.textDocument as { uri: string; version?: number } | undefined;
        const changes = params.contentChanges as Array<{ text: string }> | undefined;
        if (td?.uri && changes && changes.length > 0) {
          const existing = this.documents.get(td.uri);
          const nextText = changes[changes.length - 1].text;
          if (existing) {
            existing.text = nextText;
            existing.version = td.version ?? existing.version + 1;
          } else {
            this.documents.set(td.uri, {
              uri: td.uri,
              filePath: uriToFsPath(td.uri),
              languageId: '',
              version: td.version ?? 1,
              text: nextText,
            });
          }
          this.publishDocumentDiagnostics(td.uri);
        }
        return null;
      }
      case 'textDocument/didSave': {
        const td = params.textDocument as { uri: string } | undefined;
        if (td?.uri) {
          if (typeof params.text === 'string' && this.documents.has(td.uri)) {
            this.documents.get(td.uri)!.text = params.text;
          }
          this.publishDocumentDiagnostics(td.uri);
        }
        return null;
      }
      case 'textDocument/didClose': {
        const td = params.textDocument as { uri: string } | undefined;
        if (td?.uri) {
          this.documents.delete(td.uri);
          this.emitNotification('textDocument/publishDiagnostics', {
            uri: td.uri,
            diagnostics: [],
          });
        }
        return null;
      }
      case 'textDocument/completion': {
        const td = params.textDocument as { uri: string } | undefined;
        const pos = params.position as LspPosition | undefined;
        const items = td?.uri && pos ? this.computeCompletions(td.uri, pos) : [];
        return reply({ isIncomplete: false, items });
      }
      case 'textDocument/hover': {
        const td = params.textDocument as { uri: string } | undefined;
        const pos = params.position as LspPosition | undefined;
        return reply(td?.uri && pos ? this.computeHover(td.uri, pos) : null);
      }
      case 'textDocument/definition': {
        const td = params.textDocument as { uri: string } | undefined;
        const pos = params.position as LspPosition | undefined;
        return reply(td?.uri && pos ? this.computeDefinition(td.uri, pos) : null);
      }
      case 'textDocument/formatting': {
        const td = params.textDocument as { uri: string } | undefined;
        return reply(td?.uri ? this.computeFormatting(td.uri) : []);
      }
      default:
        if (!isRequest) return null;
        return {
          jsonrpc: '2.0',
          id: id ?? null,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
    }
  }

  public isInitialized(): boolean {
    return this.initialized;
  }

  public isShutdown(): boolean {
    return this.shutdownRequested;
  }
}

export function createStarfallLspServer(
  rootDir: string = process.cwd(),
  options: StarfallLspServerOptions = {}
): StarfallLspServer {
  return new StarfallLspServer(rootDir, options);
}

/** Encodes a JSON-RPC message with standard LSP `Content-Length` framing. */
export function encodeLspMessage(payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
  return Buffer.concat([header, body]);
}

/** Incremental byte-accurate LSP `Content-Length` frame parser. */
export class LspMessageParser {
  private buffer: Buffer = Buffer.alloc(0);

  public push(chunk: Buffer): JsonRpcRequest[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages: JsonRpcRequest[] = [];

    while (true) {
      const sepIdx = this.buffer.indexOf('\r\n\r\n');
      if (sepIdx === -1) break;
      const headerText = this.buffer.subarray(0, sepIdx).toString('ascii');
      const lenMatch = /Content-Length:\s*(\d+)/i.exec(headerText);
      if (!lenMatch) {
        this.buffer = this.buffer.subarray(sepIdx + 4);
        continue;
      }
      const contentLength = Number.parseInt(lenMatch[1], 10);
      const bodyStart = sepIdx + 4;
      if (this.buffer.length < bodyStart + contentLength) break;

      const jsonText = this.buffer.subarray(bodyStart, bodyStart + contentLength).toString('utf8');
      this.buffer = this.buffer.subarray(bodyStart + contentLength);
      try {
        messages.push(JSON.parse(jsonText) as JsonRpcRequest);
      } catch {
        // Ignore malformed JSON frame
      }
    }

    return messages;
  }
}

/**
 * Starts the StarfallCSS LSP server on stdio (`process.stdin` / `process.stdout`).
 */
export function startStarfallLspServer(
  rootDir: string = process.cwd(),
  options: Omit<StarfallLspServerOptions, 'onNotification'> = {}
): StarfallLspServer {
  const writeFrame = (payload: unknown) => {
    process.stdout.write(encodeLspMessage(payload));
  };

  const server = createStarfallLspServer(rootDir, {
    ...options,
    onNotification: writeFrame,
  });

  const parser = new LspMessageParser();
  process.stdin.on('data', (chunk: Buffer | string) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    for (const msg of parser.push(buf)) {
      if (msg.method === 'exit') {
        process.exit(server.isShutdown() ? 0 : 1);
      }
      const response = server.handleMessage(msg);
      if (response) {
        writeFrame(response);
      }
    }
  });

  process.stdin.resume();
  return server;
}

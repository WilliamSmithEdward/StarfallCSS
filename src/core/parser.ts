import { STARFALL_UI_STDLIB } from './stdlib.js';
import { isUnsafeKey, suggestClosest } from './theme.js';
import type {
  InterfaceNode,
  KeyframeNode,
  LayeredCssBlock,
  MacroNode,
  PropertyRuleNode,
  StarfallAST,
  StarfallDiagnostic,
  StarfallImportResolver,
  TemplateNode,
} from './types.js';
import {
  parseInterfaceNode,
  parseMacroNode,
  parsePropertyRuleNode,
  parseTemplateNode,
  parseThemeBlock,
} from './parser/blocks.js';
import {
  AST_SOURCE_CONTENTS,
  CANONICAL_SF_LAYERS,
  extractDirectiveArg,
  getAstLocation,
  getAstSourceContents,
  getRawCssLocations,
  getThemeTokenLocations,
  locFromCtx,
  MAX_LOOP_ITERATIONS,
  parseNamedAssignment,
  RAW_CSS_LOCATIONS,
  setAstLocation,
  splitBlockItems,
  stripComments,
  type AstLocation,
  type ParseSourceContext,
  type SegmentItem,
} from './parser/scanner.js';
import {
  evaluateForLoopBounds,
  parseLayeredCssDirective,
  parseNestedBlockStatement,
  parseRuleStatements,
} from './parser/statements.js';

function lookupVirtualImport(
  target: string,
  imports: StarfallImportResolver
): string | null | undefined {
  if (typeof imports === 'function') {
    return (
      imports(target) ??
      imports(`${target}.sf.css`) ??
      imports(`${target}.sf`) ??
      imports(target.replace(/^\.\//, ''))
    );
  }
  const candidates = [
    target,
    `${target}.sf.css`,
    `${target}.sf`,
    target.replace(/^\.\//, ''),
    `${target.replace(/^\.\//, '')}.sf.css`,
    `${target.replace(/^\.\//, '')}.sf`,
  ];
  for (const key of candidates) {
    if (Object.hasOwn(imports, key)) {
      return imports[key];
    }
  }
  return undefined;
}

const STRIPPED_STDLIB_BLOCK = `@starfall-stdlib-start;\n${stripComments(STARFALL_UI_STDLIB)}\n@starfall-stdlib-end;`;

function expandImportsInSource(
  rawSource: string,
  imports?: StarfallImportResolver,
  visited: Set<string> = new Set()
): string {
  const stripped = stripComments(rawSource);
  return stripped.replace(
    /^[ \t]*@(?:import|use)\s+["']([^"']+)["'][ \t]*;/gm,
    (fullMatch, spec: string) => {
      const cleanSpec = spec.trim();
      if (cleanSpec === 'starfall:ui') {
        if (visited.has('starfall:ui')) return '';
        visited.add('starfall:ui');
        return STRIPPED_STDLIB_BLOCK;
      }
      if (imports && !/^https?:\/\//i.test(cleanSpec)) {
        if (visited.has(cleanSpec)) return '';
        const resolved = lookupVirtualImport(cleanSpec, imports);
        if (typeof resolved === 'string') {
          visited.add(cleanSpec);
          return expandImportsInSource(resolved, imports, visited);
        }
      }
      return fullMatch;
    }
  );
}

function extractSourceContentsMap(rawSource: string, defaultFile?: string): Record<string, string> {
  const map = new Map<string, string>();
  const lines = rawSource.replace(/\r\n?/g, '\n').split('\n');
  let currentFile = defaultFile ?? 'input.sf.css';
  let buffer: string[] = [];
  let sawMarker = false;

  const flush = () => {
    if (buffer.length > 0 && !isUnsafeKey(currentFile)) {
      map.set(currentFile, buffer.join('\n'));
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('@starfall-source ') && trimmed.endsWith(';')) {
      const inner = trimmed.slice('@starfall-source '.length, -1).trim();
      const lastSpace = inner.lastIndexOf(' ');
      if (lastSpace > 1) {
        const rawPath = inner.slice(0, lastSpace).trim();
        if (rawPath.startsWith('"') && rawPath.endsWith('"')) {
          try {
            if (sawMarker) flush();
            sawMarker = true;
            currentFile = JSON.parse(rawPath) as string;
            buffer = [];
            continue;
          } catch {
            // Fall through
          }
        }
      }
    }
    buffer.push(line);
  }
  flush();
  return Object.fromEntries(map);
}

export function parseStarfall(
  source: string | string[],
  options: { imports?: StarfallImportResolver; file?: string } = {}
): StarfallAST {
  const diagnostics: StarfallDiagnostic[] = [];
  const joinedSource = Array.isArray(source) ? source.join('\n\n') : source;
  const sourceContents = extractSourceContentsMap(joinedSource, options.file);
  const expandedSource = expandImportsInSource(joinedSource, options.imports);
  if (expandedSource.includes('@starfall-stdlib-start;')) {
    sourceContents['starfall:ui'] = STARFALL_UI_STDLIB;
  }
  const topItems = splitBlockItems(expandedSource, 1, 1);

  const macrosMap = new Map<string, MacroNode>();
  const interfacesMap = new Map<string, InterfaceNode>();
  const templatesMap = new Map<string, TemplateNode>();
  const keyframesList: KeyframeNode[] = [];
  const propertiesList: PropertyRuleNode[] = [];
  const rawCssLocs: Array<AstLocation | undefined> = [];

  const ast: StarfallAST = {
    themes: [],
    macros: {},
    interfaces: {},
    interfaceOrder: [],
    templates: {},
    templateOrder: [],
    layeredCss: [],
    keyframes: keyframesList,
    properties: propertiesList,
    rawCss: [],
    diagnostics,
  };
  AST_SOURCE_CONTENTS.set(ast, sourceContents);
  RAW_CSS_LOCATIONS.set(ast, rawCssLocs);

  let inStdlib = false;
  let stdlibStartLine = 1;
  let savedFile = options.file;
  let savedDelta = 0;
  const ctx: ParseSourceContext = { file: options.file, lineDelta: 0 };

  for (const item of topItems) {
    if (item.type === 'statement') {
      if (item.header === '@starfall-stdlib-start') {
        savedFile = ctx.file;
        savedDelta = ctx.lineDelta;
        stdlibStartLine = item.line;
        ctx.file = 'starfall:ui';
        ctx.lineDelta = 1 - (item.line + 1);
        inStdlib = true;
        continue;
      }
      if (item.header === '@starfall-stdlib-end') {
        inStdlib = false;
        ctx.file = savedFile;
        ctx.lineDelta = savedDelta - (item.line - stdlibStartLine);
        continue;
      }
      const sourceMarker = extractDirectiveArg(item.header, '@starfall-source');
      if (sourceMarker !== null) {
        const lastSpace = sourceMarker.lastIndexOf(' ');
        if (lastSpace > 1) {
          const rawPath = sourceMarker.slice(0, lastSpace).trim();
          const nextLine = Number(sourceMarker.slice(lastSpace + 1));
          if (rawPath.startsWith('"') && rawPath.endsWith('"') && Number.isInteger(nextLine)) {
            try {
              ctx.file = JSON.parse(rawPath) as string;
              ctx.lineDelta = nextLine - (item.line + 1);
            } catch {
              // Ignore malformed source marker
            }
          }
        }
        continue;
      }
      if (/^@theme\s+dark\s*:\s*inherit$/i.test(item.header)) {
        ast.themes.push(
          setAstLocation({ mode: 'dark-inherit', tokens: {} }, locFromCtx(ctx, item.line))
        );
        continue;
      }
      if (extractDirectiveArg(item.header, '@import') !== null) {
        ast.rawCss.push(`${item.header};`);
        rawCssLocs.push(locFromCtx(ctx, item.line, item.column));
      }
      continue;
    }

    const { header, body = '' } = item;
    const bodyStart = item.bodyLine ?? item.line;
    const bodyStartCol = item.bodyColumn ?? 1;
    const itemLoc = locFromCtx(ctx, item.line, item.column);

    if (header === '@theme' || extractDirectiveArg(header, '@theme') !== null) {
      ast.themes.push(
        setAstLocation(parseThemeBlock(header, body, ctx, bodyStart, bodyStartCol), itemLoc)
      );
      continue;
    }

    const keyframesName = extractDirectiveArg(header, '@keyframes');
    if (keyframesName !== null && keyframesName.trim()) {
      const kfNode = setAstLocation<KeyframeNode>(
        {
          name: keyframesName.trim(),
          body: body.trim(),
          ...(inStdlib ? { isStdlib: true } : {}),
        },
        itemLoc
      );
      keyframesList.push(kfNode);
      continue;
    }

    if (extractDirectiveArg(header, '@property') !== null) {
      const propNode = parsePropertyRuleNode(header, body, itemLoc);
      if (propNode) {
        propertiesList.push(propNode);
        continue;
      }
    }

    if (extractDirectiveArg(header, '@macro') !== null) {
      const macro = parseMacroNode(header, body, diagnostics, ctx, item.line, bodyStart);
      if (macro && !isUnsafeKey(macro.name)) {
        macrosMap.set(macro.name, macro);
      }
      continue;
    }

    if (extractDirectiveArg(header, '@interface') !== null) {
      const iface = parseInterfaceNode(header, body, diagnostics, ctx, item.line, bodyStart);
      if (iface && !isUnsafeKey(iface.name)) {
        if (inStdlib) iface.isStdlib = true;
        if (!interfacesMap.has(iface.name)) {
          ast.interfaceOrder!.push(iface.name);
        }
        interfacesMap.set(iface.name, iface);
      }
      continue;
    }

    if (
      /^@abstract\s+(?:template|blueprint)\b/.test(header) ||
      extractDirectiveArg(header, '@template') !== null ||
      extractDirectiveArg(header, '@blueprint') !== null
    ) {
      const tpl = parseTemplateNode(header, body, diagnostics, ctx, item.line, bodyStart);
      if (tpl && !isUnsafeKey(tpl.name)) {
        if (inStdlib) {
          tpl.isStdlib = true;
          for (const sl of tpl.slots) sl.isStdlib = true;
          for (const v of tpl.variants) {
            v.isStdlib = true;
            for (const sl of v.slots ?? []) sl.isStdlib = true;
          }
          for (const st of tpl.states) {
            for (const sl of st.slots ?? []) sl.isStdlib = true;
          }
        }
        if (!templatesMap.has(tpl.name)) {
          ast.templateOrder.push(tpl.name);
        }
        templatesMap.set(tpl.name, tpl);
      }
      continue;
    }

    if (
      extractDirectiveArg(header, '@for') !== null ||
      extractDirectiveArg(header, '@each') !== null
    ) {
      const loopStmt = parseNestedBlockStatement(item, diagnostics, ctx);
      if (loopStmt) {
        const layeredNode: LayeredCssBlock = setAstLocation(
          {
            layer: 'utilities',
            statements: [loopStmt],
          },
          locFromCtx(ctx, item.line)
        );
        ast.layeredCss.push(layeredNode);
      }
      continue;
    }

    // Layer-safe raw CSS blocks: `@layer sf.utilities { ... }`, `@layer reset { ... }`, or `@raw(utilities) { ... }`
    const layeredDirective = parseLayeredCssDirective(header);
    if (layeredDirective) {
      if (layeredDirective.tier) {
        const layeredNode: LayeredCssBlock = setAstLocation(
          {
            layer: layeredDirective.tier,
            statements: parseRuleStatements(body, diagnostics, ctx, bodyStart),
          },
          locFromCtx(ctx, item.line)
        );
        ast.layeredCss.push(layeredNode);
        continue;
      }

      if (layeredDirective.isRawDirective || layeredDirective.rawTier.startsWith('sf.')) {
        const normalizedTarget = layeredDirective.rawTier.startsWith('sf.')
          ? layeredDirective.rawTier
          : `sf.${layeredDirective.rawTier}`;
        const hint = suggestClosest(normalizedTarget, CANONICAL_SF_LAYERS);
        diagnostics.push({
          level: 'error',
          code: 'SF_UNKNOWN_LAYER',
          token: layeredDirective.rawTier,
          suggestion: hint ?? undefined,
          ...locFromCtx(ctx, item.line),
          message: `Unknown Starfall cascade layer "${layeredDirective.rawTier}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
    }

    // Standard top-level CSS block (e.g. @font-face, custom selectors)
    ast.rawCss.push(`${header} {\n${body}\n}`);
    rawCssLocs.push(itemLoc);
  }

  ast.macros = Object.fromEntries(macrosMap);
  ast.interfaces = Object.fromEntries(interfacesMap);
  ast.templates = Object.fromEntries(templatesMap);
  return ast;
}

export {
  evaluateForLoopBounds,
  getAstLocation,
  getAstSourceContents,
  getRawCssLocations,
  getThemeTokenLocations,
  MAX_LOOP_ITERATIONS,
  parseNamedAssignment,
  splitBlockItems,
  stripComments,
  type AstLocation,
  type SegmentItem,
};

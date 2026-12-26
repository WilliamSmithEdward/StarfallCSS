import { isEscapedAt, splitTopLevel } from '../filters.js';
import { isUnsafeKey } from '../theme.js';
import type { StarfallAST, StarfallLayerTier, TemplateParam, ThemeBlock } from '../types.js';

export const MAX_LOOP_ITERATIONS = 128;

export interface AstLocation {
  file?: string;
  line: number;
  column?: number;
}

export const AST_LOCATIONS = new WeakMap<object, AstLocation>();
export const AST_SOURCE_CONTENTS = new WeakMap<StarfallAST, Record<string, string>>();
export const THEME_TOKEN_LOCATIONS = new WeakMap<ThemeBlock, Record<string, AstLocation>>();
export const RAW_CSS_LOCATIONS = new WeakMap<StarfallAST, Array<AstLocation | undefined>>();

export function setAstLocation<T extends object>(node: T, loc: AstLocation | undefined): T {
  if (loc) {
    AST_LOCATIONS.set(node, loc);
  }
  return node;
}

export function getAstLocation(node: object): AstLocation | undefined {
  return AST_LOCATIONS.get(node);
}

/** Returns raw source contents captured during `parseStarfall` keyed by source file path (for Source Map v3 `sourcesContent`). */
export function getAstSourceContents(ast: StarfallAST): Record<string, string> {
  return AST_SOURCE_CONTENTS.get(ast) ?? {};
}

/** Returns per-token `AstLocation`s captured inside a parsed `@theme` block. */
export function getThemeTokenLocations(theme: ThemeBlock): Record<string, AstLocation> {
  return THEME_TOKEN_LOCATIONS.get(theme) ?? {};
}

/** Returns per-entry `AstLocation`s parallel to `ast.rawCss`. */
export function getRawCssLocations(ast: StarfallAST): Array<AstLocation | undefined> {
  return RAW_CSS_LOCATIONS.get(ast) ?? [];
}

export interface ParseSourceContext {
  file?: string;
  lineDelta: number;
}

export function locFromCtx(
  ctx: ParseSourceContext,
  concatLine: number,
  column?: number
): AstLocation {
  const line = Math.max(1, concatLine + ctx.lineDelta);
  const loc: AstLocation = ctx.file ? { file: ctx.file, line } : { line };
  if (column !== undefined && column > 0) {
    loc.column = column;
  }
  return loc;
}

export const STARFALL_LAYER_MAP = new Map<string, StarfallLayerTier>([
  ['reset', 'reset'],
  ['sf.reset', 'reset'],
  ['tokens', 'tokens'],
  ['sf.tokens', 'tokens'],
  ['templates', 'templates'],
  ['sf.templates', 'templates'],
  ['slots', 'slots'],
  ['sf.slots', 'slots'],
  ['variants', 'variants'],
  ['sf.variants', 'variants'],
  ['utilities', 'utilities'],
  ['sf.utilities', 'utilities'],
  ['states', 'states'],
  ['sf.states', 'states'],
  ['overrides', 'overrides'],
  ['sf.overrides', 'overrides'],
]);

export const CANONICAL_SF_LAYERS = [
  'sf.reset',
  'sf.tokens',
  'sf.templates',
  'sf.slots',
  'sf.variants',
  'sf.utilities',
  'sf.states',
  'sf.overrides',
];

/**
 * Strips block comments and line comments while preserving strings and URLs (`https://...`).
 */
export function stripComments(input: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];

    if (quote) {
      out += ch;
      if (ch === quote && !isEscapedAt(input, i)) {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    // Block comment /* ... */ (replace non-newline bytes with spaces to preserve horizontal column offsets)
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        out += input[i] === '\n' ? '\n' : input[i] === '\r' ? '\r' : ' ';
        i++;
      }
      if (i < input.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Line comment // ... (avoid matching https:// and unquoted url(//...))
    if (ch === '/' && next === '/' && input[i - 1] !== ':' && input[i - 1] !== '(') {
      i += 2;
      while (i < input.length && input[i] !== '\n') {
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

export interface SegmentItem {
  type: 'statement' | 'block';
  header: string;
  body?: string;
  line: number;
  column?: number;
  bodyLine?: number;
  bodyColumn?: number;
}

/**
 * Splits a CSS-like block body into sequential `;`-terminated statements and `{ ... }` blocks,
 * tracking 1-based line and column numbers for structured diagnostics and source maps.
 */
export function splitBlockItems(
  source: string,
  startLine: number = 1,
  startColumn: number = 1
): SegmentItem[] {
  const items: SegmentItem[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;
  let i = 0;
  let line = startLine;
  let col = startColumn;
  let headerLine = 0;
  let headerCol = 0;

  while (i < source.length) {
    const ch = source[i];

    if (quote) {
      current += ch;
      if (ch === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      if (ch === quote && !isEscapedAt(source, i)) {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (!headerLine) {
        headerLine = line;
        headerCol = col;
      }
      quote = ch;
      current += ch;
      col++;
      i++;
      continue;
    }

    if (ch === '(' || ch === '[') {
      if (!headerLine) {
        headerLine = line;
        headerCol = col;
      }
      parenDepth++;
      current += ch;
      col++;
      i++;
      continue;
    }

    if (ch === ')' || ch === ']') {
      if (!headerLine) {
        headerLine = line;
        headerCol = col;
      }
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      col++;
      i++;
      continue;
    }

    // Preserve compile-time interpolation `#{...}` without treating `{` as a block opener
    if (ch === '#' && source[i + 1] === '{') {
      if (!headerLine) {
        headerLine = line;
        headerCol = col;
      }
      let interpDepth = 1;
      current += '#{';
      i += 2;
      col += 2;
      while (i < source.length && interpDepth > 0) {
        const ic = source[i];
        if (ic === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        if (ic === '{') interpDepth++;
        else if (ic === '}') interpDepth--;
        current += ic;
        i++;
      }
      continue;
    }

    if (parenDepth === 0 && ch === ';') {
      const trimmed = current.trim();
      if (trimmed) {
        items.push({
          type: 'statement',
          header: trimmed,
          line: headerLine || line,
          column: headerCol || col,
        });
      }
      current = '';
      headerLine = 0;
      headerCol = 0;
      col++;
      i++;
      continue;
    }

    if (parenDepth === 0 && ch === '{') {
      const header = current.trim();
      const itemLine = headerLine || line;
      const itemCol = headerCol || col;
      const bodyStartLine = line;
      const bodyStartCol = col + 1;
      current = '';
      headerLine = 0;
      headerCol = 0;
      let braceDepth = 1;
      let j = i + 1;
      col++;
      let innerQuote: string | null = null;

      while (j < source.length && braceDepth > 0) {
        const innerCh = source[j];
        if (innerCh === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        if (innerQuote) {
          if (innerCh === innerQuote && !isEscapedAt(source, j)) {
            innerQuote = null;
          }
        } else if (innerCh === '"' || innerCh === "'") {
          innerQuote = innerCh;
        } else if (innerCh === '{') {
          braceDepth++;
        } else if (innerCh === '}') {
          braceDepth--;
        }
        j++;
      }

      const body = source.slice(i + 1, braceDepth === 0 ? j - 1 : j);
      items.push({
        type: 'block',
        header,
        body,
        line: itemLine,
        column: itemCol,
        bodyLine: bodyStartLine,
        bodyColumn: bodyStartCol,
      });
      i = j;
      continue;
    }

    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      if (!headerLine && !/\s/.test(ch)) {
        headerLine = line;
        headerCol = col;
      }
      col++;
    }
    current += ch;
    i++;
  }

  const trailing = current.trim();
  if (trailing) {
    items.push({
      type: 'statement',
      header: trailing,
      line: headerLine || line,
      column: headerCol || col,
    });
  }

  return items;
}

/**
 * Extracts the trimmed argument after a Starfall `@directive` separated by any whitespace
 * (space, tab, or newline). Returns `null` if `header` does not start with `directive`
 * followed by whitespace.
 */
export function extractDirectiveArg(header: string, directive: string): string | null {
  if (!header.startsWith(directive)) return null;
  const nextCh = header[directive.length];
  if (!nextCh || !/\s/.test(nextCh)) return null;
  return header.slice(directive.length + 1).trim();
}

/**
 * Parses `@layer <tier>` and `@raw[(<tier>)]` top-level block headers into a normalized
 * cascade-layer descriptor, returning `null` for unrelated CSS at-rules.
 */

export const NAMED_ASSIGNMENT_PREFIX_RE = /^\$?([a-zA-Z_][a-zA-Z0-9_-]*)\s*[:=]/;

/**
 * Parses a named `key: value` or `key = value` parameter/argument entry in linear time
 * (supporting optional leading `$` and multi-line values without regex backtracking).
 */
export function parseNamedAssignment(entry: string): { name: string; value: string } | null {
  const match = NAMED_ASSIGNMENT_PREFIX_RE.exec(entry);
  if (!match) return null;
  const value = entry.slice(match[0].length).trim();
  if (!value) return null;
  return { name: match[1], value };
}

export function parseParamList(rawParams: string | undefined): TemplateParam[] {
  if (!rawParams || !rawParams.trim()) return [];
  const entries = splitTopLevel(rawParams.trim(), ',');
  const params: TemplateParam[] = [];

  for (const entry of entries) {
    if (!entry) continue;
    // Support both `pad: 6` and `pad = 6` (including multi-line default expressions)
    const named = parseNamedAssignment(entry);
    const name = (named ? named.name : entry.replace(/^\$/, '')).trim();
    if (!name || isUnsafeKey(name)) continue;
    params.push({
      name,
      defaultValue: named ? named.value : '',
    });
  }
  return params;
}

export function splitNameAndBalancedParams(
  input: string
): { name: string; rawParams?: string; remainder: string } | null {
  const nameMatch = input.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)/);
  if (!nameMatch) return null;
  const name = nameMatch[1];
  let idx = name.length;
  while (idx < input.length && /\s/.test(input[idx])) idx++;

  if (input[idx] !== '(') {
    return { name, remainder: input.slice(idx).trim() };
  }

  let depth = 1;
  let j = idx + 1;
  let quote: string | null = null;
  while (j < input.length && depth > 0) {
    const ch = input[j];
    if (quote) {
      if (ch === quote && !isEscapedAt(input, j)) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
    }
    j++;
  }
  if (depth !== 0) return null;

  return {
    name,
    rawParams: input.slice(idx + 1, j - 1),
    remainder: input.slice(j).trim(),
  };
}

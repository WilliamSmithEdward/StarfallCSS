import { expandGroupedTokens, tokenizeAttributeValue } from './extractor.js';
import { isEscapedAt, splitTopLevel } from './filters.js';
import { STARFALL_UI_STDLIB } from './stdlib.js';
import { DEFAULT_BREAKPOINTS, isUnsafeKey, suggestClosest } from './theme.js';
import { DEFAULT_CONTAINERS } from './utilities.js';
import type {
  AbstractMemberDecl,
  BlockNode,
  ContainsContract,
  InterfaceMember,
  InterfaceNode,
  InterfaceRequirement,
  KeyframeNode,
  LayeredCssBlock,
  MacroNode,
  PropertyRuleNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StarfallImportResolver,
  StarfallLayerTier,
  StateNode,
  TemplateNode,
  TemplateParam,
  ThemeBlock,
  VariantNode,
} from './types.js';

export const MAX_LOOP_ITERATIONS = 128;

export interface AstLocation {
  file?: string;
  line: number;
  column?: number;
}

const AST_LOCATIONS = new WeakMap<object, AstLocation>();
const AST_SOURCE_CONTENTS = new WeakMap<StarfallAST, Record<string, string>>();
const THEME_TOKEN_LOCATIONS = new WeakMap<ThemeBlock, Record<string, AstLocation>>();
const RAW_CSS_LOCATIONS = new WeakMap<StarfallAST, Array<AstLocation | undefined>>();

function setAstLocation<T extends object>(node: T, loc: AstLocation | undefined): T {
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

interface ParseSourceContext {
  file?: string;
  lineDelta: number;
}

function locFromCtx(ctx: ParseSourceContext, concatLine: number, column?: number): AstLocation {
  const line = Math.max(1, concatLine + ctx.lineDelta);
  const loc: AstLocation = ctx.file ? { file: ctx.file, line } : { line };
  if (column !== undefined && column > 0) {
    loc.column = column;
  }
  return loc;
}

const STARFALL_LAYER_MAP = new Map<string, StarfallLayerTier>([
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

const CANONICAL_SF_LAYERS = [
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
function extractDirectiveArg(header: string, directive: string): string | null {
  if (!header.startsWith(directive)) return null;
  const nextCh = header[directive.length];
  if (!nextCh || !/\s/.test(nextCh)) return null;
  return header.slice(directive.length + 1).trim();
}

/**
 * Parses `@layer <tier>` and `@raw[(<tier>)]` top-level block headers into a normalized
 * cascade-layer descriptor, returning `null` for unrelated CSS at-rules.
 */
function parseLayeredCssDirective(
  header: string
): { isRawDirective: boolean; rawTier: string; tier?: StarfallLayerTier } | null {
  if (header === '@raw') {
    return { isRawDirective: true, rawTier: 'utilities', tier: 'utilities' };
  }
  if (header.startsWith('@raw(')) {
    if (header.endsWith(')')) {
      const rawTier = header.slice('@raw('.length, -1).trim() || 'utilities';
      return { isRawDirective: true, rawTier, tier: STARFALL_LAYER_MAP.get(rawTier) };
    }
    return { isRawDirective: true, rawTier: header.slice('@raw'.length).trim() };
  }
  const rawArg = extractDirectiveArg(header, '@raw');
  if (rawArg !== null) {
    return { isRawDirective: true, rawTier: rawArg, tier: STARFALL_LAYER_MAP.get(rawArg) };
  }
  const layerArg = extractDirectiveArg(header, '@layer');
  if (layerArg !== null) {
    return { isRawDirective: false, rawTier: layerArg, tier: STARFALL_LAYER_MAP.get(layerArg) };
  }
  return null;
}

const NAMED_ASSIGNMENT_PREFIX_RE = /^\$?([a-zA-Z_][a-zA-Z0-9_-]*)\s*[:=]/;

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

function parseParamList(rawParams: string | undefined): TemplateParam[] {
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

function normalizeContainerQueryCondition(rawCond: string): string {
  const trimmed = rawCond.trim();
  const inner =
    trimmed.startsWith('(') && trimmed.endsWith(')') ? trimmed.slice(1, -1).trim() : trimmed;
  const cmpMatch = /^(<=|>=|<|>)\s*(.+)$/.exec(inner);
  if (cmpMatch) {
    return `(width ${cmpMatch[1]} ${cmpMatch[2].trim()})`;
  }
  if (Object.hasOwn(DEFAULT_CONTAINERS, inner)) {
    return `(min-width: ${DEFAULT_CONTAINERS[inner]})`;
  }
  if (Object.hasOwn(DEFAULT_CONTAINERS, `cq-${inner}`)) {
    return `(min-width: ${DEFAULT_CONTAINERS[`cq-${inner}`]})`;
  }
  return trimmed.startsWith('(') ? trimmed : `(${trimmed})`;
}

function expandBlockNestedHeader(header: string): string {
  // Unified `@sm { ... }`, `@md { ... }`, `@lg { ... }`, and `@media md { ... }`
  const directBpMatch = header.match(/^@(?:media\s+)?([a-zA-Z0-9]+)$/);
  if (directBpMatch && Object.hasOwn(DEFAULT_BREAKPOINTS, directBpMatch[1])) {
    return `@media (min-width: ${DEFAULT_BREAKPOINTS[directBpMatch[1]]})`;
  }
  // Unified `@cq-md { ... }`, `@container md { ... }`, and `@container cq-md { ... }`
  const cqMatch =
    header.match(/^@(?:container\s+)?(cq-[a-zA-Z0-9_-]+)$/) ??
    header.match(/^@container\s+([a-zA-Z0-9_-]+)$/);
  if (cqMatch) {
    const key = cqMatch[1].startsWith('cq-') ? cqMatch[1] : `cq-${cqMatch[1]}`;
    if (Object.hasOwn(DEFAULT_CONTAINERS, key)) {
      return `@container (min-width: ${DEFAULT_CONTAINERS[key]})`;
    }
  }
  // Named / comparison container queries (#117 & #118):
  // `@cq(sidebar < 420px)`, `@cq sidebar (< 420px)`, `@cq (< 420px)`, `@cq sidebar sm`, `@container sidebar (< 420px)`
  const cqCallMatch = /^@cq\(([^)]+)\)$/.exec(header);
  if (cqCallMatch) {
    const inside = cqCallMatch[1].trim();
    const namedCmp = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+(<=|>=|<|>)\s+(.+)$/.exec(inside);
    if (namedCmp) {
      return `@container ${namedCmp[1]} (width ${namedCmp[2]} ${namedCmp[3].trim()})`;
    }
    const namedThreshold = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+([a-zA-Z0-9_$.-]+)$/.exec(inside);
    if (namedThreshold) {
      const cond = normalizeContainerQueryCondition(namedThreshold[2]);
      return `@container ${namedThreshold[1]} ${cond}`;
    }
    return `@container ${normalizeContainerQueryCondition(inside)}`;
  }
  const cqSpaceMatch = /^@(?:cq|container)\s+([\s\S]+)$/.exec(header);
  if (cqSpaceMatch) {
    const rest = cqSpaceMatch[1].trim();
    const namedParen = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+(\([\s\S]+\))$/.exec(rest);
    if (namedParen) {
      return `@container ${namedParen[1]} ${normalizeContainerQueryCondition(namedParen[2])}`;
    }
    const anonParen = /^(\([\s\S]+\))$/.exec(rest);
    if (anonParen) {
      return `@container ${normalizeContainerQueryCondition(anonParen[1])}`;
    }
    const namedSize = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+([a-zA-Z0-9_$.-]+)$/.exec(rest);
    if (namedSize) {
      const cond = normalizeContainerQueryCondition(namedSize[2]);
      return `@container ${namedSize[1]} ${cond}`;
    }
  }
  // Script-aware `@lang(ur)` or `@lang(hi, mr, bn, te, ar, arz)` (#118)
  const langMatch = /^@lang\(([^)]+)\)$/.exec(header);
  if (langMatch) {
    const langs = langMatch[1]
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
    if (langs.length === 1) {
      return `&:lang(${langs[0]})`;
    }
    if (langs.length > 1) {
      return `&:where(${langs.map((l) => `:lang(${l})`).join(', ')})`;
    }
  }
  // Support shorthand `@dark { ... }` and `@light { ... }` inside templates
  if (header === '@dark') {
    return ':where([data-theme="dark"], :host([data-theme="dark"]), .dark) &';
  }
  if (header === '@light') {
    return ':where([data-theme="light"], :host([data-theme="light"]), .light) &';
  }
  if (header === '@starting' || header === '@starting-style') {
    return '@starting-style';
  }
  if (header === '@print') {
    return '@media print';
  }
  if (header === '@motion-safe') {
    return '@media (prefers-reduced-motion: no-preference)';
  }
  if (header === '@motion-reduce') {
    return '@media (prefers-reduced-motion: reduce)';
  }
  if (header === '@forced-colors') {
    return '@media (forced-colors: active)';
  }
  if (header === '@contrast-more') {
    return '@media (prefers-contrast: more)';
  }
  if (header === '@contrast-less') {
    return '@media (prefers-contrast: less)';
  }
  if (header === '@rtl' || header === '@ltr') {
    return header;
  }
  return header;
}

/**
 * Computes and validates static iteration bounds for a `@for` loop.
 * Returns the sequence of integer values on success, or an error message if bounds are invalid or exceed `MAX_LOOP_ITERATIONS`.
 */
export function evaluateForLoopBounds(
  fromRaw: string,
  toRaw: string,
  inclusive: boolean,
  stepRaw: string | undefined
): { values: number[] } | { error: string } {
  const fromVal = Number(fromRaw.trim());
  const toVal = Number(toRaw.trim());
  const stepVal = stepRaw !== undefined && stepRaw.trim() !== '' ? Number(stepRaw.trim()) : 1;

  if (!Number.isInteger(fromVal) || !Number.isInteger(toVal) || !Number.isInteger(stepVal)) {
    return {
      error: `Invalid @for bounds ("${fromRaw}" to "${toRaw}"${stepRaw ? ` step "${stepRaw}"` : ''}): start, end, and step must be integers.`,
    };
  }
  if (stepVal === 0) {
    return { error: 'Invalid @for step: step must be non-zero.' };
  }
  if (stepVal > 0 && fromVal > toVal) {
    return {
      error: `Invalid @for range: start (${fromVal}) exceeds end (${toVal}) with positive step ${stepVal}.`,
    };
  }
  if (stepVal < 0 && fromVal < toVal) {
    return {
      error: `Invalid @for range: start (${fromVal}) is less than end (${toVal}) with negative step ${stepVal}.`,
    };
  }

  const distance = Math.abs(toVal - fromVal);
  const absStep = Math.abs(stepVal);
  let count: number;
  if (inclusive) {
    count = Math.floor(distance / absStep) + 1;
  } else {
    count = distance === 0 ? 0 : Math.ceil(distance / absStep);
  }

  if (count > MAX_LOOP_ITERATIONS) {
    return {
      error: `@for loop exceeds the maximum static bound of ${MAX_LOOP_ITERATIONS} iterations (requested ${count}).`,
    };
  }

  const values: number[] = [];
  if (stepVal > 0) {
    for (let cur = fromVal; inclusive ? cur <= toVal : cur < toVal; cur += stepVal) {
      values.push(cur);
    }
  } else {
    for (let cur = fromVal; inclusive ? cur >= toVal : cur > toVal; cur += stepVal) {
      values.push(cur);
    }
  }
  return { values };
}

const FOR_FROM_RE =
  /^\$([a-zA-Z_][a-zA-Z0-9_-]*)\s+from\s+(\S+)\s+(to|through|until)\s+(\S+)(?:\s+step\s+(\S+))?$/;
const FOR_RANGE_RE = /^\$([a-zA-Z_][a-zA-Z0-9_-]*)\s+in\s+([^\s.]+)\.\.(\S+)(?:\s+step\s+(\S+))?$/;
const EACH_IN_RE = /^\$([a-zA-Z_][a-zA-Z0-9_-]*)\s+in\s+([\s\S]+)$/;

function parseNestedBlockStatement(
  item: SegmentItem,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext
): RuleStatement | null {
  const loc = locFromCtx(ctx, item.line, item.column);
  const bodyStart = item.bodyLine ?? item.line;
  const bodyCol = item.bodyColumn ?? 1;

  const forArg = extractDirectiveArg(item.header, '@for');
  if (forArg !== null) {
    const fromMatch = FOR_FROM_RE.exec(forArg);
    const rangeMatch = fromMatch ? null : FOR_RANGE_RE.exec(forArg);
    if (!fromMatch && !rangeMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `Malformed @for header "${item.header}". Expected "@for $i from 0 to 8 { ... }" or "@for $i in 0..8 { ... }".`,
      });
      return null;
    }

    const variable = (fromMatch ? fromMatch[1] : rangeMatch![1]).trim();
    if (isUnsafeKey(variable)) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: variable,
        ...loc,
        message: `Invalid @for variable name "$${variable}".`,
      });
      return null;
    }

    const from = (fromMatch ? fromMatch[2] : rangeMatch![2]).trim();
    const inclusive = fromMatch ? fromMatch[3] !== 'until' : true;
    const to = (fromMatch ? fromMatch[4] : rangeMatch![3]).trim();
    const step = (fromMatch ? fromMatch[5] : rangeMatch![4])?.trim();

    // Validate literal numeric bounds immediately at parse time
    if (!from.includes('$') && !to.includes('$') && !(step && step.includes('$'))) {
      const checked = evaluateForLoopBounds(from, to, inclusive, step);
      if ('error' in checked) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_LOOP',
          token: item.header,
          ...loc,
          message: checked.error,
        });
      }
    }

    return setAstLocation<RuleStatement>(
      {
        kind: 'for',
        variable,
        from,
        to,
        inclusive,
        ...(step ? { step } : {}),
        statements: parseRuleStatements(item.body ?? '', diagnostics, ctx, bodyStart),
      },
      loc
    );
  }

  const eachArg = extractDirectiveArg(item.header, '@each');
  if (eachArg !== null) {
    const eachMatch = EACH_IN_RE.exec(eachArg);
    if (!eachMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `Malformed @each header "${item.header}". Expected "@each $item in a, b, c { ... }".`,
      });
      return null;
    }

    const variable = eachMatch[1].trim();
    if (isUnsafeKey(variable)) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: variable,
        ...loc,
        message: `Invalid @each variable name "$${variable}".`,
      });
      return null;
    }

    const rawList = eachMatch[2].trim();
    const values = (
      rawList.includes(',') ? splitTopLevel(rawList, ',') : splitTopLevel(rawList, ' ')
    )
      .map((v) => v.trim())
      .filter(Boolean);

    if (values.length === 0) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `@each loop "${item.header}" has an empty value list.`,
      });
      return null;
    }

    if (values.length > MAX_LOOP_ITERATIONS) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `@each loop exceeds the maximum static bound of ${MAX_LOOP_ITERATIONS} items (got ${values.length}).`,
      });
    }

    return setAstLocation<RuleStatement>(
      {
        kind: 'each',
        variable,
        values,
        statements: parseRuleStatements(item.body ?? '', diagnostics, ctx, bodyStart),
      },
      loc
    );
  }

  return setAstLocation<RuleStatement>(
    {
      kind: 'nested',
      selector: expandBlockNestedHeader(item.header),
      statements: parseRuleStatements(item.body ?? '', diagnostics, ctx, bodyStart, bodyCol),
    },
    loc
  );
}

function parseUseTargets(
  useArg: string,
  loc: AstLocation,
  diagnostics: StarfallDiagnostic[]
): Array<Extract<RuleStatement, { kind: 'use' }>> {
  const entries = splitTopLevel(useArg, ',').filter(Boolean);
  const out: Array<Extract<RuleStatement, { kind: 'use' }>> = [];

  for (const entry of entries) {
    const trimmed = entry.trim();
    const parenIdx = trimmed.indexOf('(');
    if (parenIdx === -1) {
      out.push(setAstLocation({ kind: 'use', name: trimmed }, loc));
    } else if (trimmed.endsWith(')')) {
      const name = trimmed.slice(0, parenIdx).trim();
      const argsStr = trimmed.slice(parenIdx + 1, -1).trim();
      const args = argsStr ? splitTopLevel(argsStr, ',') : [];
      out.push(setAstLocation({ kind: 'use', name, args }, loc));
    } else {
      diagnostics.push({
        level: 'warning',
        code: 'SF_INVALID_INCLUDE',
        token: `@use ${trimmed}`,
        ...loc,
        message: `Malformed @use directive: "@use ${trimmed}"`,
      });
    }
  }
  return out;
}

function parseRuleStatementItems(
  item: SegmentItem,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext
): RuleStatement[] {
  if (item.type === 'block') {
    const nested = parseNestedBlockStatement(item, diagnostics, ctx);
    return nested ? [nested] : [];
  }

  const loc = locFromCtx(ctx, item.line, item.column);
  const text = item.header;
  if (text === '@parent') {
    return [setAstLocation<RuleStatement>({ kind: 'parent' }, loc)];
  }

  const contrastBgArg = extractDirectiveArg(text, '@contrast-bg');
  if (contrastBgArg !== null && contrastBgArg.trim()) {
    return [
      setAstLocation<RuleStatement>({ kind: 'contrast-bg', value: contrastBgArg.trim() }, loc),
    ];
  }

  const applyArg = extractDirectiveArg(text, '@apply');
  if (applyArg !== null) {
    const rawTokens = tokenizeAttributeValue(applyArg).flatMap(expandGroupedTokens);
    return [setAstLocation<RuleStatement>({ kind: 'apply', tokens: rawTokens }, loc)];
  }

  const useArg = extractDirectiveArg(text, '@use');
  if (useArg !== null) {
    return parseUseTargets(useArg, loc, diagnostics);
  }

  const includeArg = extractDirectiveArg(text, '@include');
  if (includeArg !== null) {
    const rest = includeArg;
    const parenIdx = rest.indexOf('(');
    if (parenIdx === -1) {
      return [setAstLocation<RuleStatement>({ kind: 'include', name: rest, args: [] }, loc)];
    }
    if (rest.endsWith(')')) {
      const name = rest.slice(0, parenIdx).trim();
      const argsStr = rest.slice(parenIdx + 1, -1).trim();
      const args = argsStr ? splitTopLevel(argsStr, ',') : [];
      return [setAstLocation<RuleStatement>({ kind: 'include', name, args }, loc)];
    }
    diagnostics.push({
      level: 'warning',
      code: 'SF_INVALID_INCLUDE',
      token: text,
      ...loc,
      message: `Malformed @include directive: "${text}"`,
    });
    return [];
  }

  // Standard CSS declaration: `property: value`
  const colonIdx = text.indexOf(':');
  if (colonIdx > 0) {
    const prop = text.slice(0, colonIdx).trim();
    const val = text.slice(colonIdx + 1).trim();
    return [
      setAstLocation<RuleStatement>({ kind: 'declaration', property: prop, value: val }, loc),
    ];
  }

  diagnostics.push({
    level: 'warning',
    code: 'SF_UNRECOGNIZED_STATEMENT',
    token: text,
    ...loc,
    message: `Unrecognized statement in style block: "${text}"`,
  });
  return [];
}

function parseSlotTargetAndRequired(rawTarget: string): { target: string; required: boolean } {
  const trimmed = rawTarget.trim();
  const leadReq = /^required\s+([\s\S]+)$/i.exec(trimmed);
  if (leadReq) {
    return { target: leadReq[1].trim(), required: true };
  }
  const trailReq = /^([\s\S]+?)\s+required$/i.exec(trimmed);
  if (trailReq) {
    return { target: trailReq[1].trim(), required: true };
  }
  return { target: trimmed, required: false };
}

function parseSlotBody(
  rawTarget: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1
): SlotNode {
  const { target, required } = parseSlotTargetAndRequired(rawTarget);
  const items = splitBlockItems(body, startLine);
  const statements: RuleStatement[] = [];
  const blockOrder: string[] = [];
  const blocksMap = new Map<string, BlockNode>();

  for (const item of items) {
    if (item.type === 'block') {
      const nestedSlotArg =
        item.header === '@slot' ? '' : extractDirectiveArg(item.header, '@slot');
      if (nestedSlotArg !== null) {
        const nestedTarget = parseSlotTargetAndRequired(nestedSlotArg).target || 'child';
        const loc = locFromCtx(ctx, item.line);
        diagnostics.push({
          level: 'error',
          code: 'SF_NESTED_SLOT',
          token: nestedTarget,
          suggestion: `@slot ${nestedTarget}`,
          ...loc,
          message: `Nested "@slot ${nestedTarget}" inside "@slot ${target}" is not supported. Declare "@slot ${nestedTarget}" as a sibling inside the parent @template instead.`,
        });
        continue;
      }
      const blockName = extractDirectiveArg(item.header, '@block');
      if (blockName !== null) {
        if (isUnsafeKey(blockName)) {
          continue;
        }
        if (!blocksMap.has(blockName)) {
          blockOrder.push(blockName);
        }
        const blkNode: BlockNode = {
          name: blockName,
          statements: parseRuleStatements(
            item.body ?? '',
            diagnostics,
            ctx,
            item.bodyLine ?? item.line
          ),
        };
        setAstLocation(blkNode, locFromCtx(ctx, item.line));
        blocksMap.set(blockName, blkNode);
        continue;
      }
    }
    statements.push(...parseRuleStatementItems(item, diagnostics, ctx));
  }

  return setAstLocation(
    {
      target,
      ...(required ? { required: true } : {}),
      statements,
      blockOrder: blockOrder.length > 0 ? blockOrder : undefined,
      blocks: blockOrder.length > 0 ? Object.fromEntries(blocksMap) : undefined,
    },
    locFromCtx(ctx, startLine)
  );
}

function parseStatementsAndSlots(
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1
): { statements: RuleStatement[]; slots: SlotNode[] } {
  const items = splitBlockItems(body, startLine);
  const statements: RuleStatement[] = [];
  const slots: SlotNode[] = [];

  for (const item of items) {
    const slotTarget = item.type === 'block' ? extractDirectiveArg(item.header, '@slot') : null;
    if (slotTarget !== null) {
      slots.push(
        parseSlotBody(slotTarget, item.body ?? '', diagnostics, ctx, item.bodyLine ?? item.line)
      );
    } else {
      statements.push(...parseRuleStatementItems(item, diagnostics, ctx));
    }
  }

  return { statements, slots };
}

function parseRuleStatements(
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1,
  startCol: number = 1
): RuleStatement[] {
  const items = splitBlockItems(body, startLine, startCol);
  const statements: RuleStatement[] = [];

  for (const item of items) {
    statements.push(...parseRuleStatementItems(item, diagnostics, ctx));
  }

  return statements;
}

function parseThemeBlock(
  header: string,
  body: string,
  ctx: ParseSourceContext = { lineDelta: 0 },
  bodyStartLine: number = 1,
  bodyStartCol: number = 1
): ThemeBlock {
  const rest = header.slice('@theme'.length).trim().toLowerCase();
  const mode: ThemeBlock['mode'] =
    rest === '' || rest === 'default'
      ? 'default'
      : rest === 'dark'
        ? 'dark'
        : rest === 'light'
          ? 'light'
          : rest === 'bridge'
            ? 'bridge'
            : rest === 'all'
              ? 'all'
              : /^[a-z][a-z0-9_:-]*$/.test(rest) && !isUnsafeKey(rest)
                ? rest
                : 'default';

  const tokensMap = new Map<string, string>();
  const tokenLocsMap = new Map<string, AstLocation>();
  const items = splitBlockItems(body, bodyStartLine, bodyStartCol);

  for (const item of items) {
    if (item.type === 'statement') {
      const colonIdx = item.header.indexOf(':');
      if (colonIdx > 0) {
        const key = item.header.slice(0, colonIdx).trim().replace(/^\$/, '');
        if (isUnsafeKey(key)) {
          continue;
        }
        const val = item.header.slice(colonIdx + 1).trim();
        tokensMap.set(key, val);
        tokenLocsMap.set(key, locFromCtx(ctx, item.line, item.column));
      }
    } else if (item.type === 'block') {
      // Allow nested groups in @theme e.g. `color { primary: #6366f1; }`
      const prefix = item.header.replace(/^\$/, '').trim();
      const nested = parseThemeBlock(
        '@theme',
        item.body ?? '',
        ctx,
        item.bodyLine ?? item.line,
        item.bodyColumn ?? 1
      );
      const nestedLocs = getThemeTokenLocations(nested);
      for (const [k, v] of Object.entries(nested.tokens)) {
        const fullKey = `${prefix}.${k}`;
        if (!isUnsafeKey(fullKey)) {
          tokensMap.set(fullKey, v);
          if (Object.hasOwn(nestedLocs, k)) tokenLocsMap.set(fullKey, nestedLocs[k]);
        }
      }
    }
  }

  const block: ThemeBlock = { mode, tokens: Object.fromEntries(tokensMap) };
  THEME_TOKEN_LOCATIONS.set(block, Object.fromEntries(tokenLocsMap));
  return block;
}

function splitNameAndBalancedParams(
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

function parseTemplateHeader(
  header: string,
  diagnostics: StarfallDiagnostic[],
  loc?: AstLocation
): {
  name: string;
  abstract: boolean;
  params: TemplateParam[];
  extendsName?: string;
  extraTraits: string[];
  implementsList: string[];
} | null {
  // Formats supported:
  // @template card
  // @abstract template base-pane implements xl-panel-surface
  // @template abstract base-pane
  // @template card(pad: 6, tint: $color.primary | alpha(25%))
  // @template glass-card extends card implements xl-resizable, xl-scrollable-list
  // @template glass-btn extends ui-btn, pressable
  let isAbstract = false;
  let rest = header.trim();
  if (/^@abstract\s+(?:template|blueprint)\s+/.test(rest)) {
    isAbstract = true;
    rest = rest.replace(/^@abstract\s+(?:template|blueprint)\s+/, '').trim();
  } else if (/^@(?:template|blueprint)\s+abstract\s+/.test(rest)) {
    isAbstract = true;
    rest = rest.replace(/^@(?:template|blueprint)\s+abstract\s+/, '').trim();
  } else {
    rest = rest.replace(/^@(?:template|blueprint)\s+/, '').trim();
  }

  const parsed = splitNameAndBalancedParams(rest);
  if (!parsed) {
    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_TEMPLATE_HEADER',
      token: header,
      ...(loc ?? {}),
      message: `Invalid @template header: "${header}"`,
    });
    return null;
  }

  let parentsRaw = '';
  let implementsRaw = '';
  if (parsed.remainder) {
    const rem = parsed.remainder.trim();
    const implMatch = /\bimplements\s+/.exec(rem);
    const extMatch = /\bextends\s+/.exec(rem);

    if (!extMatch && !implMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_TEMPLATE_HEADER',
        token: header,
        ...(loc ?? {}),
        message: `Invalid @template header: "${header}"`,
      });
      return null;
    }

    if (extMatch && implMatch) {
      if (extMatch.index < implMatch.index) {
        if (extMatch.index !== 0) {
          diagnostics.push({
            level: 'error',
            code: 'SF_INVALID_TEMPLATE_HEADER',
            token: header,
            ...(loc ?? {}),
            message: `Invalid @template header: "${header}"`,
          });
          return null;
        }
        parentsRaw = rem.slice(extMatch.index + extMatch[0].length, implMatch.index).trim();
        implementsRaw = rem.slice(implMatch.index + implMatch[0].length).trim();
      } else {
        if (implMatch.index !== 0) {
          diagnostics.push({
            level: 'error',
            code: 'SF_INVALID_TEMPLATE_HEADER',
            token: header,
            ...(loc ?? {}),
            message: `Invalid @template header: "${header}"`,
          });
          return null;
        }
        implementsRaw = rem.slice(implMatch.index + implMatch[0].length, extMatch.index).trim();
        parentsRaw = rem.slice(extMatch.index + extMatch[0].length).trim();
      }
    } else if (extMatch) {
      if (extMatch.index !== 0) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_TEMPLATE_HEADER',
          token: header,
          ...(loc ?? {}),
          message: `Invalid @template header: "${header}"`,
        });
        return null;
      }
      parentsRaw = rem.slice(extMatch[0].length).trim();
    } else if (implMatch) {
      if (implMatch.index !== 0) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_TEMPLATE_HEADER',
          token: header,
          ...(loc ?? {}),
          message: `Invalid @template header: "${header}"`,
        });
        return null;
      }
      implementsRaw = rem.slice(implMatch[0].length).trim();
    }

    const validListRe = /^[a-zA-Z0-9_,\s-]+$/;
    if (
      (parentsRaw && !validListRe.test(parentsRaw)) ||
      (implementsRaw && !validListRe.test(implementsRaw)) ||
      (extMatch && !parentsRaw) ||
      (implMatch && !implementsRaw)
    ) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_TEMPLATE_HEADER',
        token: header,
        ...(loc ?? {}),
        message: `Invalid @template header: "${header}"`,
      });
      return null;
    }
  }

  const parents = parentsRaw
    ? parentsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const implementsList = implementsRaw
    ? implementsRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => Boolean(s) && !isUnsafeKey(s))
    : [];

  return {
    name: parsed.name,
    abstract: isAbstract,
    params: parseParamList(parsed.rawParams),
    extendsName: parents[0],
    extraTraits: parents.slice(1),
    implementsList,
  };
}

function parseInterfaceNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  headerLine: number = 1,
  bodyLine: number = 1
): InterfaceNode | null {
  const ifaceLoc = locFromCtx(ctx, headerLine);
  const rest = extractDirectiveArg(header, '@interface')?.trim() ?? '';
  const nameMatch = /^([a-zA-Z_][a-zA-Z0-9_-]*)(?:\s+extends\s+([a-zA-Z0-9_,\s-]+))?$/.exec(rest);
  if (!nameMatch) {
    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_INTERFACE_BODY',
      token: header,
      ...ifaceLoc,
      message: `Invalid @interface header: "${header}". Expected "@interface <name> [extends <parent>, ...]".`,
    });
    return null;
  }

  const name = nameMatch[1];
  if (isUnsafeKey(name)) return null;
  const extendsList = nameMatch[2]
    ? nameMatch[2]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => Boolean(s) && !isUnsafeKey(s))
    : [];

  const members: InterfaceMember[] = [];
  const requirements: InterfaceRequirement[] = [];
  const items = splitBlockItems(body, bodyLine);

  for (const item of items) {
    const itemLoc = locFromCtx(ctx, item.line, item.column);
    if (item.type === 'block') {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_INTERFACE_BODY',
        token: item.header,
        ...itemLoc,
        message: `@interface "${name}" cannot contain concrete CSS blocks ("${item.header} { ... }"). Declare contract members with ";" instead.`,
      });
      continue;
    }

    const stmtText = item.header.trim();
    const memberMatch = /^@(slot|variant|state|block)\s+(@?[a-zA-Z_][a-zA-Z0-9_:-]*?)(\?)?$/.exec(
      stmtText
    );
    if (memberMatch) {
      const kind = memberMatch[1] as InterfaceMember['kind'];
      const rawName = memberMatch[2];
      const cleanName = kind === 'slot' ? rawName.replace(/^@/, '') : rawName;
      const optional = Boolean(memberMatch[3]);
      if (!isUnsafeKey(cleanName)) {
        members.push(
          setAstLocation(
            { kind, name: cleanName, ...(optional ? { optional: true } : {}) },
            itemLoc
          )
        );
      }
      continue;
    }

    const reqArg = extractDirectiveArg(stmtText, '@require');
    if (reqArg !== null) {
      const trimmedReq = reqArg.trim();
      if (/^:?\s*focus-visible$/i.test(trimmedReq)) {
        requirements.push(setAstLocation({ kind: 'focus-visible' }, itemLoc));
        continue;
      }
      const minWMatch = /^min-width\s*:\s*0\s+on\s+(?:@slot\s+)?(@?[a-zA-Z_][a-zA-Z0-9_-]*)$/i.exec(
        trimmedReq
      );
      if (minWMatch) {
        requirements.push(
          setAstLocation(
            { kind: 'min-width-zero', targetSlot: minWMatch[1].replace(/^@/, '') },
            itemLoc
          )
        );
        continue;
      }
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_INTERFACE_BODY',
        token: stmtText,
        ...itemLoc,
        message: `Unrecognized @require constraint "${stmtText}" in @interface "${name}". Expected "@require focus-visible;" or "@require min-width: 0 on @slot <name>;".`,
      });
      continue;
    }

    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_INTERFACE_BODY',
      token: stmtText,
      ...itemLoc,
      message: `@interface "${name}" cannot declare CSS properties or unknown statements ("${stmtText}"). Use @slot, @variant, @state, @block, or @require.`,
    });
  }

  return setAstLocation<InterfaceNode>(
    {
      name,
      ...(extendsList.length > 0 ? { extends: extendsList } : {}),
      members,
      requirements,
    },
    ifaceLoc
  );
}

function isGroupedVariantBody(items: SegmentItem[]): boolean {
  if (items.length === 0) return false;
  return items.every(
    (item) =>
      item.type === 'block' &&
      !item.header.startsWith('&') &&
      !item.header.startsWith('@') &&
      /^[a-zA-Z0-9_-]+$/.test(item.header)
  );
}

function parseTemplateVarsBlock(
  blkBody: string,
  innerStart: number,
  varsMap: Map<string, string>
): void {
  const varItems = splitBlockItems(blkBody, innerStart);
  for (const vItem of varItems) {
    if (vItem.type !== 'statement') continue;
    const colonIdx = vItem.header.indexOf(':');
    if (colonIdx > 0) {
      const varKey = vItem.header.slice(0, colonIdx).trim().replace(/^\$/, '');
      if (isUnsafeKey(varKey)) continue;
      varsMap.set(varKey, vItem.header.slice(colonIdx + 1).trim());
    } else {
      // Support bare reactive variable declarations like `@vars { $mx; $my; }`
      const bareKey = vItem.header.trim().replace(/^\$/, '');
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(bareKey) && !isUnsafeKey(bareKey)) {
        varsMap.set(bareKey, '');
      }
    }
  }
}

function parseTemplateVariantBlock(
  rawVar: string,
  blkBody: string,
  innerStart: number,
  itemLoc: AstLocation,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext
): VariantNode[] {
  const out: VariantNode[] = [];
  const subItems = splitBlockItems(blkBody, innerStart);

  if (!rawVar.includes(':') && isGroupedVariantBody(subItems)) {
    for (const sub of subItems) {
      const parsedSub = parseStatementsAndSlots(
        sub.body ?? '',
        diagnostics,
        ctx,
        sub.bodyLine ?? sub.line
      );
      out.push(
        setAstLocation(
          {
            group: rawVar,
            name: sub.header.trim(),
            statements: parsedSub.statements,
            slots: parsedSub.slots.length > 0 ? parsedSub.slots : undefined,
          },
          locFromCtx(ctx, sub.line)
        )
      );
    }
    return out;
  }

  const parsedVar = parseStatementsAndSlots(blkBody, diagnostics, ctx, innerStart);
  const slots = parsedVar.slots.length > 0 ? parsedVar.slots : undefined;
  const variantTargets = rawVar
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const vTarget of variantTargets) {
    if (vTarget.includes('+')) {
      const parts = vTarget
        .split('+')
        .map((p) => p.trim())
        .filter(Boolean);
      out.push(
        setAstLocation({ name: parts.join('+'), statements: parsedVar.statements, slots }, itemLoc)
      );
      continue;
    }
    const colonIdx = vTarget.indexOf(':');
    if (colonIdx > 0) {
      out.push(
        setAstLocation(
          {
            group: vTarget.slice(0, colonIdx).trim(),
            name: vTarget.slice(colonIdx + 1).trim(),
            statements: parsedVar.statements,
            slots,
          },
          itemLoc
        )
      );
    } else {
      out.push(setAstLocation({ name: vTarget, statements: parsedVar.statements, slots }, itemLoc));
    }
  }
  return out;
}

function parseTemplateNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  headerLine: number = 1,
  bodyLine: number = 1
): TemplateNode | null {
  const tplLoc = locFromCtx(ctx, headerLine);
  const parsedHeader = parseTemplateHeader(header, diagnostics, tplLoc);
  if (!parsedHeader) return null;

  const varsMap = new Map<string, string>();
  const blocksMap = new Map<string, BlockNode>();

  const node: TemplateNode = setAstLocation(
    {
      name: parsedHeader.name,
      extends: parsedHeader.extendsName,
      ...(parsedHeader.abstract ? { abstract: true } : {}),
      ...(parsedHeader.implementsList.length > 0
        ? { implements: parsedHeader.implementsList }
        : {}),
      params: parsedHeader.params,
      vars: {},
      uses: [...parsedHeader.extraTraits],
      baseStatements: [],
      blockOrder: [],
      blocks: {},
      variants: [],
      states: [],
      slots: [],
    },
    tplLoc
  );

  const items = splitBlockItems(body, bodyLine);

  for (const item of items) {
    const itemLoc = locFromCtx(ctx, item.line);
    const innerStart = item.bodyLine ?? item.line;
    if (item.type === 'statement') {
      // Pure abstract member declaration: `@abstract @block surface;` / `@abstract @slot body;` / `@block abstract surface;`
      const absMatch =
        /^@abstract\s+@?(block|slot|variant|state)\s+(@?[a-zA-Z_][a-zA-Z0-9_:-]*)$/.exec(
          item.header.trim()
        ) ??
        /^@(block|slot|variant|state)\s+abstract\s+(@?[a-zA-Z_][a-zA-Z0-9_:-]*)$/.exec(
          item.header.trim()
        );
      if (absMatch) {
        const kind = absMatch[1] as AbstractMemberDecl['kind'];
        const cleanName = kind === 'slot' ? absMatch[2].replace(/^@/, '') : absMatch[2];
        if (!node.abstract) {
          diagnostics.push({
            level: 'error',
            code: 'SF_ABSTRACT_IN_CONCRETE_TEMPLATE',
            token: item.header.trim(),
            ...itemLoc,
            message: `Abstract member "${item.header.trim()}" is only valid inside an @abstract template (declare "@abstract template ${node.name}" or provide a concrete block).`,
          });
        } else if (!isUnsafeKey(cleanName)) {
          const decl = setAstLocation<AbstractMemberDecl>({ kind, name: cleanName }, itemLoc);
          node.abstractMembers = [...(node.abstractMembers ?? []), decl];
        }
        continue;
      }

      const useArg = extractDirectiveArg(item.header, '@use');
      if (useArg !== null) {
        if (useArg.includes('(')) {
          node.baseStatements.push(...parseUseTargets(useArg, itemLoc, diagnostics));
        } else {
          const names = useArg
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          node.uses.push(...names);
        }
        continue;
      }

      const containsArg = extractDirectiveArg(item.header, '@contains');
      if (containsArg !== null) {
        const reqMatch = /^required\s+([\s\S]+)$/i.exec(containsArg.trim());
        const groupRequired = Boolean(reqMatch);
        const listStr = reqMatch ? reqMatch[1] : containsArg;
        const parsedContracts: ContainsContract[] = [];
        for (const rawEntry of listStr.split(',')) {
          let clean = rawEntry.trim();
          if (!clean) continue;
          let itemRequired = groupRequired;
          const itemReq = /^required\s+(\S+)$/i.exec(clean);
          if (itemReq) {
            itemRequired = true;
            clean = itemReq[1];
          }
          if (!/^@?[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean) || isUnsafeKey(clean)) continue;
          const kind: ContainsContract['kind'] = clean.startsWith('@') ? 'slot' : 'template';
          parsedContracts.push({
            target: clean,
            kind,
            ...(itemRequired ? { required: true } : {}),
          });
        }
        if (parsedContracts.length > 0) {
          node.contains = [...(node.contains ?? []), ...parsedContracts];
        }
        continue;
      }

      const defaultArg =
        extractDirectiveArg(item.header, '@default') ??
        extractDirectiveArg(item.header, '@defaults');
      if (defaultArg !== null) {
        const rawDefs = defaultArg
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        node.defaults = [...(node.defaults ?? []), ...rawDefs];
        continue;
      }

      node.baseStatements.push(...parseRuleStatementItems(item, diagnostics, ctx));
      continue;
    }

    const blkHeader = item.header;
    const blkBody = item.body ?? '';

    if (blkHeader === '@vars' || extractDirectiveArg(blkHeader, '@vars') !== null) {
      parseTemplateVarsBlock(blkBody, innerStart, varsMap);
      continue;
    }

    const blockName = extractDirectiveArg(blkHeader, '@block');
    if (blockName !== null) {
      if (isUnsafeKey(blockName)) {
        continue;
      }
      if (!blocksMap.has(blockName)) {
        node.blockOrder.push(blockName);
      }
      blocksMap.set(
        blockName,
        setAstLocation(
          {
            name: blockName,
            statements: parseRuleStatements(blkBody, diagnostics, ctx, innerStart),
          },
          itemLoc
        )
      );
      continue;
    }

    const rawVar = extractDirectiveArg(blkHeader, '@variant');
    if (rawVar !== null) {
      node.variants.push(
        ...parseTemplateVariantBlock(rawVar, blkBody, innerStart, itemLoc, diagnostics, ctx)
      );
      continue;
    }

    const rawStateArg = extractDirectiveArg(blkHeader, '@state');
    if (rawStateArg !== null) {
      const rawStates = rawStateArg
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedSt = parseStatementsAndSlots(blkBody, diagnostics, ctx, innerStart);
      for (const st of rawStates) {
        const sNode: StateNode = setAstLocation(
          {
            name: st,
            statements: parsedSt.statements,
            slots: parsedSt.slots.length > 0 ? parsedSt.slots : undefined,
          },
          itemLoc
        );
        node.states.push(sNode);
      }
      continue;
    }

    const slotTarget = extractDirectiveArg(blkHeader, '@slot');
    if (slotTarget !== null) {
      node.slots.push(parseSlotBody(slotTarget, blkBody, diagnostics, ctx, innerStart));
      continue;
    }

    // Standard nested selector, @for/@each, @media, @container, @rtl/@ltr, @forced-colors/@contrast-more, or @dark/@light inside template root
    const nestedStmt = parseNestedBlockStatement(item, diagnostics, ctx);
    if (nestedStmt) node.baseStatements.push(nestedStmt);
  }

  node.vars = Object.fromEntries(varsMap);
  node.blocks = Object.fromEntries(blocksMap);
  return node;
}

function parseMacroNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  headerLine: number = 1,
  bodyLine: number = 1
): MacroNode | null {
  const loc = locFromCtx(ctx, headerLine);
  const rest = extractDirectiveArg(header, '@macro') ?? '';
  const parsed = splitNameAndBalancedParams(rest);
  if (!parsed || parsed.remainder.length > 0) {
    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_MACRO_HEADER',
      token: header,
      ...loc,
      message: `Invalid @macro header: "${header}"`,
    });
    return null;
  }

  return setAstLocation(
    {
      name: parsed.name,
      params: parseParamList(parsed.rawParams),
      statements: parseRuleStatements(body, diagnostics, ctx, bodyLine),
    },
    loc
  );
}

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

function parsePropertyRuleNode(
  header: string,
  body: string,
  loc: AstLocation
): PropertyRuleNode | null {
  const propName = extractDirectiveArg(header, '@property')?.trim();
  if (!propName || !propName.startsWith('--')) return null;
  const items = splitBlockItems(body);
  let syntax: string | undefined;
  let inherits: string | undefined;
  let initialValue: string | undefined;
  for (const it of items) {
    if (it.type !== 'statement') continue;
    const colon = it.header.indexOf(':');
    if (colon <= 0) continue;
    const k = it.header.slice(0, colon).trim().toLowerCase();
    const v = it.header.slice(colon + 1).trim();
    if (k === 'syntax') syntax = v;
    else if (k === 'inherits') inherits = v;
    else if (k === 'initial-value') initialValue = v;
  }
  return setAstLocation<PropertyRuleNode>(
    {
      name: propName,
      ...(syntax !== undefined ? { syntax } : {}),
      ...(inherits !== undefined ? { inherits } : {}),
      ...(initialValue !== undefined ? { initialValue } : {}),
      rawBody: body.trim(),
    },
    loc
  );
}

/**
 * Parses a `.sf` or `.sf.css` Starfall stylesheet (or array of stylesheets) into a structured AST.
 */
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
        if (inStdlib) tpl.isStdlib = true;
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

import { expandGroupedTokens, tokenizeAttributeValue } from './extractor.js';
import { isEscapedAt, splitTopLevel } from './filters.js';
import { STARFALL_UI_STDLIB } from './stdlib.js';
import { DEFAULT_BREAKPOINTS, suggestClosest } from './theme.js';
import { DEFAULT_CONTAINERS } from './utilities.js';
import type {
  BlockNode,
  LayeredCssBlock,
  MacroNode,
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

export interface AstLocation {
  file?: string;
  line: number;
}

const AST_LOCATIONS = new WeakMap<object, AstLocation>();

function setAstLocation<T extends object>(node: T, loc: AstLocation | undefined): T {
  if (loc) {
    AST_LOCATIONS.set(node, loc);
  }
  return node;
}

export function getAstLocation(node: object): AstLocation | undefined {
  return AST_LOCATIONS.get(node);
}

interface ParseSourceContext {
  file?: string;
  lineDelta: number;
}

function locFromCtx(ctx: ParseSourceContext, concatLine: number): AstLocation {
  const line = Math.max(1, concatLine + ctx.lineDelta);
  return ctx.file ? { file: ctx.file, line } : { line };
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

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        if (input[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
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
  bodyLine?: number;
}

/**
 * Splits a CSS-like block body into sequential `;`-terminated statements and `{ ... }` blocks,
 * tracking 1-based line numbers for structured diagnostics.
 */
export function splitBlockItems(source: string, startLine: number = 1): SegmentItem[] {
  const items: SegmentItem[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;
  let i = 0;
  let line = startLine;
  let headerLine = 0;

  while (i < source.length) {
    const ch = source[i];

    if (quote) {
      current += ch;
      if (ch === '\n') line++;
      if (ch === quote && !isEscapedAt(source, i)) {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (!headerLine) headerLine = line;
      quote = ch;
      current += ch;
      i++;
      continue;
    }

    if (ch === '(' || ch === '[') {
      if (!headerLine) headerLine = line;
      parenDepth++;
      current += ch;
      i++;
      continue;
    }

    if (ch === ')' || ch === ']') {
      if (!headerLine) headerLine = line;
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      i++;
      continue;
    }

    if (parenDepth === 0 && ch === ';') {
      const trimmed = current.trim();
      if (trimmed) {
        items.push({ type: 'statement', header: trimmed, line: headerLine || line });
      }
      current = '';
      headerLine = 0;
      i++;
      continue;
    }

    if (parenDepth === 0 && ch === '{') {
      const header = current.trim();
      const itemLine = headerLine || line;
      const bodyStartLine = line;
      current = '';
      headerLine = 0;
      let braceDepth = 1;
      let j = i + 1;
      let innerQuote: string | null = null;

      while (j < source.length && braceDepth > 0) {
        const innerCh = source[j];
        if (innerCh === '\n') line++;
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
        bodyLine: bodyStartLine,
      });
      i = j;
      continue;
    }

    if (ch === '\n') {
      line++;
    } else if (!headerLine && !/\s/.test(ch)) {
      headerLine = line;
    }
    current += ch;
    i++;
  }

  const trailing = current.trim();
  if (trailing) {
    items.push({ type: 'statement', header: trailing, line: headerLine || line });
  }

  return items;
}

function parseParamList(rawParams: string | undefined): TemplateParam[] {
  if (!rawParams || !rawParams.trim()) return [];
  const entries = splitTopLevel(rawParams.trim(), ',');
  const params: TemplateParam[] = [];

  for (const entry of entries) {
    if (!entry) continue;
    // Support both `pad: 6` and `pad = 6`
    const sepMatch = entry.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_-]*)\s*(?::|=)\s*(.+)$/);
    if (sepMatch) {
      params.push({
        name: sepMatch[1].replace(/^\$/, '').trim(),
        defaultValue: sepMatch[2].trim(),
      });
    } else {
      params.push({
        name: entry.replace(/^\$/, '').trim(),
        defaultValue: '',
      });
    }
  }
  return params;
}

function expandBlockNestedHeader(header: string): string {
  // Unified `@sm { ... }`, `@md { ... }`, `@lg { ... }`, and `@media md { ... }`
  const directBpMatch = header.match(/^@(?:media\s+)?([a-zA-Z0-9]+)$/);
  if (directBpMatch && DEFAULT_BREAKPOINTS[directBpMatch[1]]) {
    return `@media (min-width: ${DEFAULT_BREAKPOINTS[directBpMatch[1]]})`;
  }
  // Unified `@cq-md { ... }`, `@container md { ... }`, and `@container cq-md { ... }`
  const cqMatch = header.match(/^@(?:container\s+)?(cq-[a-zA-Z0-9_-]+)$/) ??
    header.match(/^@container\s+([a-zA-Z0-9_-]+)$/);
  if (cqMatch) {
    const key = cqMatch[1].startsWith('cq-') ? cqMatch[1] : `cq-${cqMatch[1]}`;
    if (DEFAULT_CONTAINERS[key]) {
      return `@container (min-width: ${DEFAULT_CONTAINERS[key]})`;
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
  return header;
}

function parseSlotBody(
  target: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1
): SlotNode {
  const items = splitBlockItems(body, startLine);
  const statements: RuleStatement[] = [];
  const blockOrder: string[] = [];
  const blocksMap = new Map<string, BlockNode>();

  for (const item of items) {
    if (item.type === 'block' && (item.header === '@slot' || item.header.startsWith('@slot '))) {
      const nestedTarget = item.header.slice('@slot'.length).trim() || 'child';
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
    if (item.type === 'block' && item.header.startsWith('@block ')) {
      const blockName = item.header.slice('@block '.length).trim();
      if (blockName === '__proto__' || blockName === 'constructor' || blockName === 'prototype') {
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
    } else if (item.type === 'statement') {
      statements.push(...parseRuleStatements(`${item.header};`, diagnostics, ctx, item.line));
    } else {
      const nestedHeader = expandBlockNestedHeader(item.header);
      const nestedStmt: RuleStatement = {
        kind: 'nested',
        selector: nestedHeader,
        statements: parseRuleStatements(
          item.body ?? '',
          diagnostics,
          ctx,
          item.bodyLine ?? item.line
        ),
      };
      setAstLocation(nestedStmt, locFromCtx(ctx, item.line));
      statements.push(nestedStmt);
    }
  }

  return setAstLocation(
    {
      target,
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
    if (item.type === 'block' && item.header.startsWith('@slot ')) {
      const target = item.header.slice('@slot '.length).trim();
      slots.push(
        parseSlotBody(target, item.body ?? '', diagnostics, ctx, item.bodyLine ?? item.line)
      );
    } else if (item.type === 'statement') {
      statements.push(...parseRuleStatements(`${item.header};`, diagnostics, ctx, item.line));
    } else {
      const nestedHeader = expandBlockNestedHeader(item.header);
      const nestedStmt: RuleStatement = {
        kind: 'nested',
        selector: nestedHeader,
        statements: parseRuleStatements(
          item.body ?? '',
          diagnostics,
          ctx,
          item.bodyLine ?? item.line
        ),
      };
      setAstLocation(nestedStmt, locFromCtx(ctx, item.line));
      statements.push(nestedStmt);
    }
  }

  return { statements, slots };
}

function parseRuleStatements(
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1
): RuleStatement[] {
  const items = splitBlockItems(body, startLine);
  const statements: RuleStatement[] = [];

  for (const item of items) {
    const loc = locFromCtx(ctx, item.line);
    if (item.type === 'statement') {
      const text = item.header;
      if (text === '@parent') {
        statements.push(setAstLocation({ kind: 'parent' }, loc));
        continue;
      }

      if (text.startsWith('@apply ')) {
        const rawTokens = tokenizeAttributeValue(text.slice('@apply '.length)).flatMap(
          expandGroupedTokens
        );
        statements.push(setAstLocation({ kind: 'apply', tokens: rawTokens }, loc));
        continue;
      }

      if (text.startsWith('@include ')) {
        const rest = text.slice('@include '.length).trim();
        const parenIdx = rest.indexOf('(');
        if (parenIdx === -1) {
          statements.push(setAstLocation({ kind: 'include', name: rest, args: [] }, loc));
        } else if (rest.endsWith(')')) {
          const name = rest.slice(0, parenIdx).trim();
          const argsStr = rest.slice(parenIdx + 1, -1).trim();
          const args = argsStr ? splitTopLevel(argsStr, ',') : [];
          statements.push(setAstLocation({ kind: 'include', name, args }, loc));
        } else {
          diagnostics.push({
            level: 'warning',
            code: 'SF_INVALID_INCLUDE',
            token: text,
            ...loc,
            message: `Malformed @include directive: "${text}"`,
          });
        }
        continue;
      }

      // Standard CSS declaration: `property: value`
      const colonIdx = text.indexOf(':');
      if (colonIdx > 0) {
        const prop = text.slice(0, colonIdx).trim();
        const val = text.slice(colonIdx + 1).trim();
        statements.push(
          setAstLocation({ kind: 'declaration', property: prop, value: val }, loc)
        );
      } else {
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNRECOGNIZED_STATEMENT',
          token: text,
          ...loc,
          message: `Unrecognized statement in style block: "${text}"`,
        });
      }
      continue;
    }

    // Nested block item (e.g. `&:hover { ... }`, `@media md { ... }`, `@dark { ... }`)
    const nestedHeader = expandBlockNestedHeader(item.header);
    statements.push(
      setAstLocation(
        {
          kind: 'nested',
          selector: nestedHeader,
          statements: parseRuleStatements(
            item.body ?? '',
            diagnostics,
            ctx,
            item.bodyLine ?? item.line
          ),
        },
        loc
      )
    );
  }

  return statements;
}

function parseThemeBlock(header: string, body: string): ThemeBlock {
  const rest = header.slice('@theme'.length).trim().toLowerCase();
  const mode: ThemeBlock['mode'] =
    rest === 'dark' ? 'dark' : rest === 'light' ? 'light' : 'default';

  const tokensMap = new Map<string, string>();
  const items = splitBlockItems(body);

  for (const item of items) {
    if (item.type === 'statement') {
      const colonIdx = item.header.indexOf(':');
      if (colonIdx > 0) {
        const key = item.header.slice(0, colonIdx).trim().replace(/^\$/, '');
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
          continue;
        }
        const val = item.header.slice(colonIdx + 1).trim();
        tokensMap.set(key, val);
      }
    } else if (item.type === 'block') {
      // Allow nested groups in @theme e.g. `color { primary: #6366f1; }`
      const prefix = item.header.replace(/^\$/, '').trim();
      const nested = parseThemeBlock('@theme', item.body ?? '');
      for (const [k, v] of Object.entries(nested.tokens)) {
        const fullKey = `${prefix}.${k}`;
        if (fullKey !== '__proto__' && fullKey !== 'constructor' && fullKey !== 'prototype') {
          tokensMap.set(fullKey, v);
        }
      }
    }
  }

  return { mode, tokens: Object.fromEntries(tokensMap) };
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
): { name: string; params: TemplateParam[]; extendsName?: string; extraTraits: string[] } | null {
  // Formats supported:
  // @template card
  // @template card(pad: 6, tint: $color.primary | alpha(25%))
  // @template glass-card extends card
  // @template glass-btn extends ui-btn, pressable
  const rest = header.replace(/^@(?:template|blueprint)\s+/, '').trim();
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
  if (parsed.remainder) {
    const extMatch = parsed.remainder.match(/^extends\s+([a-zA-Z0-9_,\s-]+)$/);
    if (!extMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_TEMPLATE_HEADER',
        token: header,
        ...(loc ?? {}),
        message: `Invalid @template header: "${header}"`,
      });
      return null;
    }
    parentsRaw = extMatch[1];
  }

  const parents = parentsRaw
    ? parentsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  return {
    name: parsed.name,
    params: parseParamList(parsed.rawParams),
    extendsName: parents[0],
    extraTraits: parents.slice(1),
  };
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
      if (item.header.startsWith('@use ')) {
        const names = item.header
          .slice('@use '.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        node.uses.push(...names);
        continue;
      }

      if (item.header.startsWith('@default ') || item.header.startsWith('@defaults ')) {
        const rawDefs = item.header
          .replace(/^@defaults?\s+/, '')
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        node.defaults = [...(node.defaults ?? []), ...rawDefs];
        continue;
      }

      node.baseStatements.push(
        ...parseRuleStatements(`${item.header};`, diagnostics, ctx, item.line)
      );
      continue;
    }

    const blkHeader = item.header;
    const blkBody = item.body ?? '';

    if (blkHeader === '@vars' || blkHeader.startsWith('@vars ')) {
      const varItems = splitBlockItems(blkBody, innerStart);
      for (const vItem of varItems) {
        if (vItem.type === 'statement') {
          const colonIdx = vItem.header.indexOf(':');
          if (colonIdx > 0) {
            const varKey = vItem.header.slice(0, colonIdx).trim().replace(/^\$/, '');
            if (varKey === '__proto__' || varKey === 'constructor' || varKey === 'prototype') {
              continue;
            }
            const varVal = vItem.header.slice(colonIdx + 1).trim();
            varsMap.set(varKey, varVal);
          } else {
            // Support bare reactive variable declarations like `@vars { $mx; $my; }`
            const bareKey = vItem.header.trim().replace(/^\$/, '');
            if (
              /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(bareKey) &&
              bareKey !== '__proto__' &&
              bareKey !== 'constructor' &&
              bareKey !== 'prototype'
            ) {
              varsMap.set(bareKey, '');
            }
          }
        }
      }
      continue;
    }

    if (blkHeader.startsWith('@block ')) {
      const blockName = blkHeader.slice('@block '.length).trim();
      if (blockName === '__proto__' || blockName === 'constructor' || blockName === 'prototype') {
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

    if (blkHeader.startsWith('@variant ')) {
      const rawVar = blkHeader.slice('@variant '.length).trim();
      const subItems = splitBlockItems(blkBody, innerStart);

      if (!rawVar.includes(':') && isGroupedVariantBody(subItems)) {
        for (const sub of subItems) {
          const parsedSub = parseStatementsAndSlots(
            sub.body ?? '',
            diagnostics,
            ctx,
            sub.bodyLine ?? sub.line
          );
          const vNode: VariantNode = setAstLocation(
            {
              group: rawVar,
              name: sub.header.trim(),
              statements: parsedSub.statements,
              slots: parsedSub.slots.length > 0 ? parsedSub.slots : undefined,
            },
            locFromCtx(ctx, sub.line)
          );
          node.variants.push(vNode);
        }
      } else {
        const parsedVar = parseStatementsAndSlots(blkBody, diagnostics, ctx, innerStart);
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
            node.variants.push(
              setAstLocation(
                {
                  name: parts.join('+'),
                  statements: parsedVar.statements,
                  slots: parsedVar.slots.length > 0 ? parsedVar.slots : undefined,
                },
                itemLoc
              )
            );
            continue;
          }
          const colonIdx = vTarget.indexOf(':');
          if (colonIdx > 0) {
            node.variants.push(
              setAstLocation(
                {
                  group: vTarget.slice(0, colonIdx).trim(),
                  name: vTarget.slice(colonIdx + 1).trim(),
                  statements: parsedVar.statements,
                  slots: parsedVar.slots.length > 0 ? parsedVar.slots : undefined,
                },
                itemLoc
              )
            );
          } else {
            node.variants.push(
              setAstLocation(
                {
                  name: vTarget,
                  statements: parsedVar.statements,
                  slots: parsedVar.slots.length > 0 ? parsedVar.slots : undefined,
                },
                itemLoc
              )
            );
          }
        }
      }
      continue;
    }

    if (blkHeader.startsWith('@state ')) {
      const rawStates = blkHeader
        .slice('@state '.length)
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

    if (blkHeader.startsWith('@slot ')) {
      const target = blkHeader.slice('@slot '.length).trim();
      node.slots.push(parseSlotBody(target, blkBody, diagnostics, ctx, innerStart));
      continue;
    }

    // Standard nested selector, @media, @container, or @dark/@light inside template root
    const nestedSelector = expandBlockNestedHeader(blkHeader);
    node.baseStatements.push(
      setAstLocation(
        {
          kind: 'nested',
          selector: nestedSelector,
          statements: parseRuleStatements(blkBody, diagnostics, ctx, innerStart),
        },
        itemLoc
      )
    );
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
  const rest = header.slice('@macro '.length).trim();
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
    if (Object.prototype.hasOwnProperty.call(imports, key)) {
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

/**
 * Parses a `.sf` or `.sf.css` Starfall stylesheet (or array of stylesheets) into a structured AST.
 */
export function parseStarfall(
  source: string | string[],
  options: { imports?: StarfallImportResolver; file?: string } = {}
): StarfallAST {
  const diagnostics: StarfallDiagnostic[] = [];
  const joinedSource = Array.isArray(source) ? source.join('\n\n') : source;
  const expandedSource = expandImportsInSource(joinedSource, options.imports);
  const topItems = splitBlockItems(expandedSource, 1);

  const macrosMap = new Map<string, MacroNode>();
  const templatesMap = new Map<string, TemplateNode>();

  const ast: StarfallAST = {
    themes: [],
    macros: {},
    templates: {},
    templateOrder: [],
    layeredCss: [],
    rawCss: [],
    diagnostics,
  };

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
      if (item.header.startsWith('@starfall-source ')) {
        const rest = item.header.slice('@starfall-source '.length).trim();
        const lastSpace = rest.lastIndexOf(' ');
        if (lastSpace > 1) {
          const rawPath = rest.slice(0, lastSpace).trim();
          const nextLine = Number(rest.slice(lastSpace + 1));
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
      if (item.header.startsWith('@import ')) {
        ast.rawCss.push(`${item.header};`);
      }
      continue;
    }

    const { header, body = '' } = item;
    const bodyStart = item.bodyLine ?? item.line;

    if (header === '@theme' || header.startsWith('@theme ')) {
      ast.themes.push(parseThemeBlock(header, body));
      continue;
    }

    if (header.startsWith('@macro ')) {
      const macro = parseMacroNode(header, body, diagnostics, ctx, item.line, bodyStart);
      if (
        macro &&
        macro.name !== '__proto__' &&
        macro.name !== 'constructor' &&
        macro.name !== 'prototype'
      ) {
        macrosMap.set(macro.name, macro);
      }
      continue;
    }

    if (header.startsWith('@template ') || header.startsWith('@blueprint ')) {
      const tpl = parseTemplateNode(header, body, diagnostics, ctx, item.line, bodyStart);
      if (
        tpl &&
        tpl.name !== '__proto__' &&
        tpl.name !== 'constructor' &&
        tpl.name !== 'prototype'
      ) {
        if (inStdlib) tpl.isStdlib = true;
        if (!templatesMap.has(tpl.name)) {
          ast.templateOrder.push(tpl.name);
        }
        templatesMap.set(tpl.name, tpl);
      }
      continue;
    }

    // Layer-safe raw CSS blocks: `@layer sf.utilities { ... }`, `@layer reset { ... }`, or `@raw(utilities) { ... }`
    if (
      header.startsWith('@layer ') ||
      header === '@raw' ||
      header.startsWith('@raw(') ||
      header.startsWith('@raw ')
    ) {
      let rawTier = '';
      const isRawDirective =
        header === '@raw' || header.startsWith('@raw(') || header.startsWith('@raw ');
      if (header === '@raw') {
        rawTier = 'utilities';
      } else if (header.startsWith('@raw(') && header.endsWith(')')) {
        rawTier = header.slice('@raw('.length, -1).trim() || 'utilities';
      } else if (header.startsWith('@raw ')) {
        rawTier = header.slice('@raw '.length).trim();
      } else {
        rawTier = header.slice('@layer '.length).trim();
      }

      const mappedTier = STARFALL_LAYER_MAP.get(rawTier);
      if (mappedTier) {
        const layeredNode: LayeredCssBlock = setAstLocation(
          {
            layer: mappedTier,
            statements: parseRuleStatements(body, diagnostics, ctx, bodyStart),
          },
          locFromCtx(ctx, item.line)
        );
        ast.layeredCss.push(layeredNode);
        continue;
      }

      if (isRawDirective || rawTier.startsWith('sf.')) {
        const normalizedTarget = rawTier.startsWith('sf.') ? rawTier : `sf.${rawTier}`;
        const hint = suggestClosest(normalizedTarget, CANONICAL_SF_LAYERS);
        diagnostics.push({
          level: 'error',
          code: 'SF_UNKNOWN_LAYER',
          token: rawTier,
          suggestion: hint ?? undefined,
          ...locFromCtx(ctx, item.line),
          message: `Unknown Starfall cascade layer "${rawTier}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
    }

    // Standard top-level CSS block (e.g. @keyframes, @font-face, custom selectors)
    ast.rawCss.push(`${header} {\n${body}\n}`);
  }

  ast.macros = Object.fromEntries(macrosMap);
  ast.templates = Object.fromEntries(templatesMap);
  return ast;
}

import { splitTopLevel } from './filters.js';
import { STARFALL_UI_STDLIB } from './stdlib.js';
import { DEFAULT_BREAKPOINTS } from './theme.js';
import { DEFAULT_CONTAINERS } from './utilities.js';
import type {
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StateNode,
  TemplateNode,
  TemplateParam,
  ThemeBlock,
  VariantNode,
} from './types.js';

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
      if (ch === quote && input[i - 1] !== '\\') {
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

    // Line comment // ... (avoid matching https://)
    if (ch === '/' && next === '/' && input[i - 1] !== ':') {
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

interface SegmentItem {
  type: 'statement' | 'block';
  header: string;
  body?: string;
}

/**
 * Splits a CSS-like block body into sequential `;`-terminated statements and `{ ... }` blocks.
 */
function splitBlockItems(source: string): SegmentItem[] {
  const items: SegmentItem[] = [];
  let current = '';
  let quote: string | null = null;
  let parenDepth = 0;
  let i = 0;

  while (i < source.length) {
    const ch = source[i];

    if (quote) {
      current += ch;
      if (ch === quote && source[i - 1] !== '\\') {
        quote = null;
      }
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      i++;
      continue;
    }

    if (ch === '(' || ch === '[') {
      parenDepth++;
      current += ch;
      i++;
      continue;
    }

    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      i++;
      continue;
    }

    if (parenDepth === 0 && ch === ';') {
      const trimmed = current.trim();
      if (trimmed) {
        items.push({ type: 'statement', header: trimmed });
      }
      current = '';
      i++;
      continue;
    }

    if (parenDepth === 0 && ch === '{') {
      const header = current.trim();
      current = '';
      let braceDepth = 1;
      let j = i + 1;
      let innerQuote: string | null = null;

      while (j < source.length && braceDepth > 0) {
        const innerCh = source[j];
        if (innerQuote) {
          if (innerCh === innerQuote && source[j - 1] !== '\\') {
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

      const body = source.slice(i + 1, j - 1);
      items.push({ type: 'block', header, body });
      i = j;
      continue;
    }

    current += ch;
    i++;
  }

  const trailing = current.trim();
  if (trailing) {
    items.push({ type: 'statement', header: trailing });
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
  // Support shorthand `@media md` -> `@media (min-width: 768px)`
  const mediaMatch = header.match(/^@media\s+([a-zA-Z0-9]+)$/);
  if (mediaMatch && DEFAULT_BREAKPOINTS[mediaMatch[1]]) {
    return `@media (min-width: ${DEFAULT_BREAKPOINTS[mediaMatch[1]]})`;
  }
  // Support shorthand `@container cq-md` or `@container md`
  const cqMatch = header.match(/^@container\s+([a-zA-Z0-9_-]+)$/);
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
  return header;
}

function parseRuleStatements(body: string, diagnostics: StarfallDiagnostic[]): RuleStatement[] {
  const items = splitBlockItems(body);
  const statements: RuleStatement[] = [];

  for (const item of items) {
    if (item.type === 'statement') {
      const text = item.header;
      if (text === '@parent') {
        statements.push({ kind: 'parent' });
        continue;
      }

      if (text.startsWith('@apply ')) {
        const rawTokens = text
          .slice('@apply '.length)
          .split(/\s+/)
          .map((t) => t.trim())
          .filter((t) => t && t !== '|');
        statements.push({ kind: 'apply', tokens: rawTokens });
        continue;
      }

      if (text.startsWith('@include ')) {
        const rest = text.slice('@include '.length).trim();
        const parenIdx = rest.indexOf('(');
        if (parenIdx === -1) {
          statements.push({ kind: 'include', name: rest, args: [] });
        } else if (rest.endsWith(')')) {
          const name = rest.slice(0, parenIdx).trim();
          const argsStr = rest.slice(parenIdx + 1, -1).trim();
          const args = argsStr ? splitTopLevel(argsStr, ',') : [];
          statements.push({ kind: 'include', name, args });
        } else {
          diagnostics.push({
            level: 'warning',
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
        statements.push({ kind: 'declaration', property: prop, value: val });
      } else {
        diagnostics.push({
          level: 'warning',
          message: `Unrecognized statement in style block: "${text}"`,
        });
      }
      continue;
    }

    // Nested block item (e.g. `&:hover { ... }`, `@media md { ... }`, `@dark { ... }`)
    const nestedHeader = expandBlockNestedHeader(item.header);
    statements.push({
      kind: 'nested',
      selector: nestedHeader,
      statements: parseRuleStatements(item.body ?? '', diagnostics),
    });
  }

  return statements;
}

function parseThemeBlock(header: string, body: string): ThemeBlock {
  const rest = header.slice('@theme'.length).trim().toLowerCase();
  const mode: ThemeBlock['mode'] =
    rest === 'dark' ? 'dark' : rest === 'light' ? 'light' : 'default';

  const tokens: Record<string, string> = {};
  const items = splitBlockItems(body);

  for (const item of items) {
    if (item.type === 'statement') {
      const colonIdx = item.header.indexOf(':');
      if (colonIdx > 0) {
        const key = item.header.slice(0, colonIdx).trim().replace(/^\$/, '');
        const val = item.header.slice(colonIdx + 1).trim();
        tokens[key] = val;
      }
    } else if (item.type === 'block') {
      // Allow nested groups in @theme e.g. `color { primary: #6366f1; }`
      const prefix = item.header.replace(/^\$/, '').trim();
      const nested = parseThemeBlock('@theme', item.body ?? '');
      for (const [k, v] of Object.entries(nested.tokens)) {
        tokens[`${prefix}.${k}`] = v;
      }
    }
  }

  return { mode, tokens };
}

function parseTemplateHeader(
  header: string,
  diagnostics: StarfallDiagnostic[]
): { name: string; params: TemplateParam[]; extendsName?: string } | null {
  // Formats supported:
  // @template card
  // @template card(pad: 6, radius: xl)
  // @template glass-card extends card
  // @template hero-card(pad: 8) extends glass-card
  const rest = header.replace(/^@(?:template|blueprint)\s+/, '').trim();
  const match = rest.match(
    /^([a-zA-Z_][a-zA-Z0-9_-]*)(?:\(([^)]*)\))?(?:\s+extends\s+([a-zA-Z_][a-zA-Z0-9_-]*))?$/
  );

  if (!match) {
    diagnostics.push({
      level: 'error',
      message: `Invalid @template header: "${header}"`,
    });
    return null;
  }

  return {
    name: match[1],
    params: parseParamList(match[2]),
    extendsName: match[3],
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
  diagnostics: StarfallDiagnostic[]
): TemplateNode | null {
  const parsedHeader = parseTemplateHeader(header, diagnostics);
  if (!parsedHeader) return null;

  const node: TemplateNode = {
    name: parsedHeader.name,
    extends: parsedHeader.extendsName,
    params: parsedHeader.params,
    vars: {},
    uses: [],
    baseStatements: [],
    blockOrder: [],
    blocks: {},
    variants: [],
    states: [],
    slots: [],
  };

  const items = splitBlockItems(body);

  for (const item of items) {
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

      node.baseStatements.push(...parseRuleStatements(`${item.header};`, diagnostics));
      continue;
    }

    const blkHeader = item.header;
    const blkBody = item.body ?? '';

    if (blkHeader === '@vars' || blkHeader.startsWith('@vars ')) {
      const varItems = splitBlockItems(blkBody);
      for (const vItem of varItems) {
        if (vItem.type === 'statement') {
          const colonIdx = vItem.header.indexOf(':');
          if (colonIdx > 0) {
            const varKey = vItem.header.slice(0, colonIdx).trim().replace(/^\$/, '');
            const varVal = vItem.header.slice(colonIdx + 1).trim();
            node.vars[varKey] = varVal;
          }
        }
      }
      continue;
    }

    if (blkHeader.startsWith('@block ')) {
      const blockName = blkHeader.slice('@block '.length).trim();
      if (!node.blocks[blockName]) {
        node.blockOrder.push(blockName);
      }
      node.blocks[blockName] = {
        name: blockName,
        statements: parseRuleStatements(blkBody, diagnostics),
      };
      continue;
    }

    if (blkHeader.startsWith('@variant ')) {
      const rawVar = blkHeader.slice('@variant '.length).trim();
      const subItems = splitBlockItems(blkBody);

      if (!rawVar.includes(':') && isGroupedVariantBody(subItems)) {
        for (const sub of subItems) {
          const vNode: VariantNode = {
            group: rawVar,
            name: sub.header.trim(),
            statements: parseRuleStatements(sub.body ?? '', diagnostics),
          };
          node.variants.push(vNode);
        }
      } else {
        const colonIdx = rawVar.indexOf(':');
        if (colonIdx > 0) {
          node.variants.push({
            group: rawVar.slice(0, colonIdx).trim(),
            name: rawVar.slice(colonIdx + 1).trim(),
            statements: parseRuleStatements(blkBody, diagnostics),
          });
        } else {
          node.variants.push({
            name: rawVar,
            statements: parseRuleStatements(blkBody, diagnostics),
          });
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
      const stmts = parseRuleStatements(blkBody, diagnostics);
      for (const st of rawStates) {
        const sNode: StateNode = { name: st, statements: stmts };
        node.states.push(sNode);
      }
      continue;
    }

    if (blkHeader.startsWith('@slot ')) {
      const target = blkHeader.slice('@slot '.length).trim();
      const slotNode: SlotNode = {
        target,
        statements: parseRuleStatements(blkBody, diagnostics),
      };
      node.slots.push(slotNode);
      continue;
    }

    // Standard nested selector, @media, @container, or @dark/@light inside template root
    const nestedSelector = expandBlockNestedHeader(blkHeader);
    node.baseStatements.push({
      kind: 'nested',
      selector: nestedSelector,
      statements: parseRuleStatements(blkBody, diagnostics),
    });
  }

  return node;
}

function parseMacroNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[]
): MacroNode | null {
  const rest = header.slice('@macro '.length).trim();
  const match = rest.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)(?:\(([^)]*)\))?$/);
  if (!match) {
    diagnostics.push({
      level: 'error',
      message: `Invalid @macro header: "${header}"`,
    });
    return null;
  }

  return {
    name: match[1],
    params: parseParamList(match[2]),
    statements: parseRuleStatements(body, diagnostics),
  };
}

/**
 * Parses a `.sf` or `.sf.css` Starfall stylesheet into a structured AST.
 */
export function parseStarfall(source: string): StarfallAST {
  const diagnostics: StarfallDiagnostic[] = [];
  let expandedSource = stripComments(source);
  if (/^\s*@(?:import|use)\s+["']?starfall:ui["']?\s*;/m.test(expandedSource)) {
    expandedSource = expandedSource.replace(
      /^\s*@(?:import|use)\s+["']?starfall:ui["']?\s*;/gm,
      ''
    );
    expandedSource = `${stripComments(STARFALL_UI_STDLIB)}\n\n${expandedSource}`;
  }
  const topItems = splitBlockItems(expandedSource);

  const ast: StarfallAST = {
    themes: [],
    macros: {},
    templates: {},
    templateOrder: [],
    rawCss: [],
    diagnostics,
  };

  for (const item of topItems) {
    if (item.type === 'statement') {
      if (item.header.startsWith('@import ')) {
        ast.rawCss.push(`${item.header};`);
      }
      continue;
    }

    const { header, body = '' } = item;

    if (header === '@theme' || header.startsWith('@theme ')) {
      ast.themes.push(parseThemeBlock(header, body));
      continue;
    }

    if (header.startsWith('@macro ')) {
      const macro = parseMacroNode(header, body, diagnostics);
      if (macro) {
        ast.macros[macro.name] = macro;
      }
      continue;
    }

    if (header.startsWith('@template ') || header.startsWith('@blueprint ')) {
      const tpl = parseTemplateNode(header, body, diagnostics);
      if (tpl) {
        if (!ast.templates[tpl.name]) {
          ast.templateOrder.push(tpl.name);
        }
        ast.templates[tpl.name] = tpl;
      }
      continue;
    }

    // Standard top-level CSS block (e.g. @keyframes, @font-face, custom selectors)
    ast.rawCss.push(`${header} {\n${body}\n}`);
  }

  return ast;
}

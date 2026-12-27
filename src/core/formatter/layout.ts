import { isEscapedAt } from '../filters.js';
import { parseStarfall } from '../parser.js';
import {
  IGNORE_END_RE,
  IGNORE_NEXT_RE,
  IGNORE_START_RE,
  isIdentChar,
  normalizeValueText,
  splitLineComment,
} from './normalize.js';

/**
 * Counts net parentheses delta on a code snippet (ignoring strings and comments).
 */
export function scanDelimiters(code: string): {
  braceDelta: number;
  leadingCloseBraces: number;
  parenDelta: number;
  leadingCloseParens: number;
  endsWithOpenBrace: boolean;
  isEmptyBlockLine: boolean;
} {
  let quote: string | null = null;
  let inBlockComment = false;
  let braceDelta = 0;
  let leadingCloseBraces = 0;
  let seenNonCloseBrace = false;
  let parenDelta = 0;
  let leadingCloseParens = 0;
  let seenNonCloseParen = false;
  let lastSignificant = '';
  let openBraceCount = 0;
  let closeBraceCount = 0;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      if (ch === quote && !isEscapedAt(code, i)) quote = null;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      seenNonCloseBrace = true;
      seenNonCloseParen = true;
      lastSignificant = ch;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }

    // Skip compile-time interpolation `#{...}` so its braces do not affect block nesting
    if (ch === '#' && next === '{') {
      seenNonCloseBrace = true;
      seenNonCloseParen = true;
      let interpDepth = 1;
      i += 2;
      while (i < code.length && interpDepth > 0) {
        if (code[i] === '{') interpDepth++;
        else if (code[i] === '}') interpDepth--;
        i++;
      }
      i--;
      lastSignificant = '}';
      continue;
    }

    if (ch === ' ' || ch === '\t') continue;

    if (ch === '}') {
      braceDelta--;
      closeBraceCount++;
      if (!seenNonCloseBrace) leadingCloseBraces++;
      lastSignificant = '}';
      continue;
    }

    seenNonCloseBrace = true;

    if (ch === '{') {
      braceDelta++;
      openBraceCount++;
      lastSignificant = '{';
      continue;
    }

    if (ch === ')') {
      parenDelta--;
      if (!seenNonCloseParen) leadingCloseParens++;
      lastSignificant = ')';
      continue;
    }

    seenNonCloseParen = true;

    if (ch === '(') {
      parenDelta++;
      lastSignificant = '(';
      continue;
    }

    lastSignificant = ch;
  }

  const trimmed = code.trim();
  const isEmptyBlockLine =
    openBraceCount === 1 && closeBraceCount === 1 && /\{\s*\}$/.test(trimmed);

  return {
    braceDelta,
    leadingCloseBraces,
    parenDelta,
    leadingCloseParens,
    endsWithOpenBrace: lastSignificant === '{',
    isEmptyBlockLine,
  };
}

/**
 * Expands compact single-line non-empty blocks like `@template a { color: red; }`
 * into canonical multi-line lines while preserving empty blocks (`{}`), strings, and comments.
 */
export function expandCompactLines(rawLines: string[]): string[] {
  const expanded: string[] = [];
  let inIgnoreRegion = false;
  let ignoreNextRemaining = 0;
  let inMultilineBlockComment = false;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();

    if (inMultilineBlockComment) {
      expanded.push(rawLine);
      if (trimmed.includes('*/')) {
        inMultilineBlockComment = false;
      }
      continue;
    }

    if (IGNORE_START_RE.test(trimmed)) {
      inIgnoreRegion = true;
      expanded.push(rawLine);
      continue;
    }
    if (IGNORE_END_RE.test(trimmed)) {
      inIgnoreRegion = false;
      expanded.push(rawLine);
      continue;
    }
    if (inIgnoreRegion) {
      expanded.push(rawLine);
      continue;
    }
    if (IGNORE_NEXT_RE.test(trimmed)) {
      ignoreNextRemaining = 1;
      expanded.push(rawLine);
      continue;
    }
    if (ignoreNextRemaining > 0) {
      expanded.push(rawLine);
      if (trimmed.length > 0 && !trimmed.startsWith('//')) {
        ignoreNextRemaining--;
      }
      continue;
    }

    // Track multi-line /* ... */ comments verbatim
    const { code, comment } = splitLineComment(rawLine);
    if (hasUnclosedBlockComment(code)) {
      inMultilineBlockComment = true;
      expanded.push(rawLine);
      continue;
    }

    // Check if this single line contains a non-empty `{ ... }` block
    const delim = scanDelimiters(code);
    if (
      delim.isEmptyBlockLine ||
      (!code.includes('{') && !code.includes('}')) ||
      (delim.endsWithOpenBrace && delim.braceDelta === 1 && delim.leadingCloseBraces === 0) ||
      (code.trim() === '}' && !comment)
    ) {
      expanded.push(rawLine);
      continue;
    }

    // Split tokens around `{`, `}`, and top-level `;` inside compact single-line blocks
    const pieces = splitCompactStatementLine(code);
    if (pieces.length <= 1) {
      expanded.push(rawLine);
      continue;
    }

    if (comment) {
      pieces[pieces.length - 1] = `${pieces[pieces.length - 1]} ${comment}`.trim();
    }
    for (const p of pieces) {
      expanded.push(p);
    }
  }

  return expanded;
}

export function hasUnclosedBlockComment(code: string): boolean {
  let quote: string | null = null;
  let open = false;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];
    if (open) {
      if (ch === '*' && next === '/') {
        open = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (ch === quote && !isEscapedAt(code, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '/' && next === '*') {
      open = true;
      i++;
    }
  }
  return open;
}

export function splitCompactStatementLine(code: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: string | null = null;
  let inBlockComment = false;
  let parenDepth = 0;

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (inBlockComment) {
      cur += ch;
      if (ch === '*' && next === '/') {
        cur += '/';
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === quote && !isEscapedAt(code, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      cur += '/*';
      i++;
      continue;
    }
    if (ch === '#' && next === '{') {
      let interpDepth = 1;
      cur += '#{';
      i += 2;
      while (i < code.length && interpDepth > 0) {
        const ic = code[i];
        if (ic === '{') interpDepth++;
        else if (ic === '}') interpDepth--;
        cur += ic;
        i++;
      }
      i--;
      continue;
    }
    if (ch === '(' || ch === '[') {
      parenDepth++;
      cur += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      cur += ch;
      continue;
    }

    if (ch === '{' && parenDepth === 0) {
      // Check if it is an empty `{}` block
      let look = i + 1;
      while (look < code.length && (code[look] === ' ' || code[look] === '\t')) look++;
      if (code[look] === '}') {
        cur += '{}';
        i = look;
        continue;
      }
      cur += '{';
      if (cur.trim().length > 0) out.push(cur.trim());
      cur = '';
      continue;
    }

    if (ch === '}' && parenDepth === 0) {
      if (cur.trim().length > 0) out.push(cur.trim());
      out.push('}');
      cur = '';
      continue;
    }

    if (ch === ';' && parenDepth === 0) {
      cur += ';';
      if (cur.trim().length > 0) out.push(cur.trim());
      cur = '';
      continue;
    }

    cur += ch;
  }

  if (cur.trim().length > 0) {
    out.push(cur.trim());
  }
  return out;
}

/**
 * Extracts normalized comment words from a Starfall source string for safety verification.
 */
export function extractCommentWords(source: string): string[] {
  const words: string[] = [];
  let quote: string | null = null;
  let inUrl = false;

  const pushWords = (text: string) => {
    for (const w of text.trim().split(/\s+/)) {
      if (w) words.push(w);
    }
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      if (ch === quote && !isEscapedAt(source, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (
      (ch === 'u' || ch === 'U') &&
      source.slice(i, i + 4).toLowerCase() === 'url(' &&
      (i === 0 || !isIdentChar(source[i - 1]))
    ) {
      inUrl = true;
      i += 3;
      continue;
    }
    if (inUrl) {
      if (ch === ')') inUrl = false;
      continue;
    }

    if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const body = end === -1 ? source.slice(i + 2) : source.slice(i + 2, end);
      pushWords(body);
      i = end === -1 ? source.length : end + 1;
      continue;
    }

    if (ch === '/' && next === '/' && source[i - 1] !== ':') {
      const nl = source.indexOf('\n', i + 2);
      const body = nl === -1 ? source.slice(i + 2) : source.slice(i + 2, nl);
      pushWords(body);
      i = nl === -1 ? source.length : nl;
    }
  }

  return words;
}

export function normalizeAstValueForCompare(val: string, lowercaseHex: boolean): string {
  return normalizeValueText(val, lowercaseHex).replace(/\s+/g, ' ').trim();
}

const VENDOR_PREFIX_SAFETY_PAIRS = new Map<string, string>([
  ['backdrop-filter', '-webkit-backdrop-filter'],
  ['background-clip', '-webkit-background-clip'],
  ['appearance', '-webkit-appearance'],
  ['user-select', '-webkit-user-select'],
  ['mask-image', '-webkit-mask-image'],
]);

function normalizeVendorPrefixedStatementsForCompare(items: unknown[]): unknown[] {
  if (items.length < 2) return items;
  const out = [...items];
  const getDeclProp = (item: unknown): string | null => {
    if (
      item &&
      typeof item === 'object' &&
      (item as Record<string, unknown>).kind === 'declaration' &&
      typeof (item as Record<string, unknown>).property === 'string'
    ) {
      return ((item as Record<string, unknown>).property as string).trim().toLowerCase();
    }
    return null;
  };
  let changed = true;
  let guard = 0;
  while (changed && guard < out.length * 2) {
    changed = false;
    guard++;
    for (let i = 0; i < out.length; i++) {
      const prop = getDeclProp(out[i]);
      if (!prop) continue;
      const prefixed = VENDOR_PREFIX_SAFETY_PAIRS.get(prop);
      if (!prefixed) continue;
      const twinIdx = out.findIndex((it, idx) => idx > i && getDeclProp(it) === prefixed);
      if (twinIdx > i) {
        const [twin] = out.splice(twinIdx, 1);
        out.splice(i, 0, twin);
        changed = true;
        break;
      }
    }
  }
  return out;
}

export function serializeAstForSafetyCheck(source: string, lowercaseHex: boolean): string {
  // Parse without expanding external @imports so we compare the exact file's own AST
  const ast = parseStarfall(source, {
    imports: () => null,
  });

  const stripBlock = (node: Record<string, unknown>): unknown => {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(node).sort()) {
      const val = node[key];
      if (val === undefined) continue;
      if (typeof val === 'string') {
        out[key] = normalizeAstValueForCompare(val, lowercaseHex);
      } else if (Array.isArray(val)) {
        const normalizedArr =
          key === 'statements' || key === 'baseStatements'
            ? normalizeVendorPrefixedStatementsForCompare(val)
            : val;
        out[key] = normalizedArr.map((item) =>
          item && typeof item === 'object'
            ? stripBlock(item as Record<string, unknown>)
            : typeof item === 'string'
              ? normalizeAstValueForCompare(item, lowercaseHex)
              : item
        );
      } else if (val && typeof val === 'object') {
        out[key] = stripBlock(val as Record<string, unknown>);
      } else {
        out[key] = val;
      }
    }
    return out;
  };

  return JSON.stringify({
    themes: ast.themes.map((t) => stripBlock(t as unknown as Record<string, unknown>)),
    macros: stripBlock(ast.macros as unknown as Record<string, unknown>),
    interfaces: stripBlock((ast.interfaces ?? {}) as unknown as Record<string, unknown>),
    interfaceOrder: ast.interfaceOrder ?? [],
    templates: stripBlock(ast.templates as unknown as Record<string, unknown>),
    templateOrder: ast.templateOrder,
    layeredCss: ast.layeredCss.map((b) => stripBlock(b as unknown as Record<string, unknown>)),
    keyframes: (ast.keyframes ?? []).map((k) =>
      stripBlock(k as unknown as Record<string, unknown>)
    ),
    properties: (ast.properties ?? []).map((p) =>
      stripBlock(p as unknown as Record<string, unknown>)
    ),
    rawCss: ast.rawCss.map((c) => normalizeAstValueForCompare(c, lowercaseHex)),
  });
}

import { isEscapedAt } from './filters.js';
import { parseStarfall } from './parser.js';

export interface StarfallFormatOptions {
  /** Number of spaces per indentation level. Defaults to 2. */
  indentSize?: number;
  /** Output line ending style. Defaults to 'lf'. */
  lineEnding?: 'lf' | 'crlf';
  /** Maximum consecutive blank lines preserved inside blocks. Defaults to 1. */
  maxConsecutiveBlankLines?: number;
  /** Lowercase hex color literals outside strings and comments. Defaults to true. */
  lowercaseHex?: boolean;
  /** Re-parse input and output to guarantee AST and comment equivalence. Defaults to true. */
  verifySafety?: boolean;
}

export interface StarfallFormatResult {
  output: string;
  changed: boolean;
  verified: boolean;
}

export class StarfallFormatSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StarfallFormatSafetyError';
  }
}

const IGNORE_NEXT_RE = /^\/\/\s*starfall-format-ignore\b(?!-(?:start|end))/i;
const IGNORE_START_RE = /^\/\/\s*starfall-format-ignore-start\b/i;
const IGNORE_END_RE = /^\/\/\s*starfall-format-ignore-end\b/i;

function isHexDigit(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 70) || // A-F
    (code >= 97 && code <= 102) // a-f
  );
}

function isIdentChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === '_' ||
    ch === '-'
  );
}

/**
 * Splits a single line into code + optional trailing `//` comment,
 * ignoring `//` inside quotes, `url(...)`, or `http://`/`https://`.
 */
function splitLineComment(line: string): { code: string; comment: string } {
  let quote: string | null = null;
  let inBlockComment = false;
  let inUrl = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      if (ch === quote && !isEscapedAt(line, i)) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }

    if (
      (ch === 'u' || ch === 'U') &&
      line.slice(i, i + 4).toLowerCase() === 'url(' &&
      (i === 0 || !isIdentChar(line[i - 1]))
    ) {
      inUrl = true;
      i += 3;
      continue;
    }

    if (inUrl && ch === ')') {
      inUrl = false;
      continue;
    }

    if (ch === '/' && next === '/' && !inUrl) {
      const prev = i > 0 ? line[i - 1] : '';
      if (prev !== ':') {
        return {
          code: line.slice(0, i),
          comment: line.slice(i),
        };
      }
    }
  }

  return { code: line, comment: '' };
}

function formatLineCommentText(comment: string): string {
  const trimmed = comment.trimEnd();
  if (!trimmed.startsWith('//')) return trimmed;
  if (trimmed.length === 2) return '//';
  const third = trimmed[2];
  if (third === ' ' || third === '\t' || third === '/' || third === '=' || third === '-') {
    return trimmed;
  }
  return `// ${trimmed.slice(2)}`;
}

/**
 * Normalizes spacing around Starfall pipe operators (`|`) and optionally lowercases
 * hex color literals (`#AABBCC` -> `#aabbcc`), leaving strings, `url(...)`, and comments untouched.
 */
function normalizeValueText(input: string, lowercaseHex: boolean): string {
  let out = '';
  let quote: string | null = null;
  let inBlockComment = false;
  let inUrl = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (quote) {
      out += ch;
      if (ch === quote && !isEscapedAt(input, i)) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '/*';
      i++;
      continue;
    }

    if (
      (ch === 'u' || ch === 'U') &&
      input.slice(i, i + 4).toLowerCase() === 'url(' &&
      (i === 0 || !isIdentChar(input[i - 1]))
    ) {
      inUrl = true;
      out += input.slice(i, i + 4);
      i += 3;
      continue;
    }

    if (inUrl) {
      out += ch;
      if (ch === ')') inUrl = false;
      continue;
    }

    // Normalize whitespace runs to a single space
    if (ch === ' ' || ch === '\t') {
      if (out.length > 0 && !out.endsWith(' ')) {
        out += ' ';
      }
      continue;
    }

    // Normalize pipe filter spacing: ` | ` (avoid CSS namespace `||` or `|=` attribute selectors)
    if (ch === '|' && next !== '|' && next !== '=' && input[i - 1] !== '|') {
      out = out.trimEnd();
      if (out.length > 0 && !out.endsWith('(')) {
        out += ' ';
      }
      out += '|';
      // Skip following spaces and add one space if followed by content
      let look = i + 1;
      while (look < input.length && (input[look] === ' ' || input[look] === '\t')) {
        look++;
      }
      if (look < input.length && input[look] !== ')' && input[look] !== ';') {
        out += ' ';
      }
      i = look - 1;
      continue;
    }

    // Lowercase hex colors (#RGB, #RGBA, #RRGGBB, #RRGGBBAA)
    if (lowercaseHex && ch === '#' && (i === 0 || !isIdentChar(input[i - 1]))) {
      let end = i + 1;
      while (end < input.length && isHexDigit(input[end])) {
        end++;
      }
      const hexLen = end - (i + 1);
      if (
        (hexLen === 3 || hexLen === 4 || hexLen === 6 || hexLen === 8) &&
        !isIdentChar(input[end])
      ) {
        out += `#${input.slice(i + 1, end).toLowerCase()}`;
        i = end - 1;
        continue;
      }
    }

    out += ch;
  }

  return out.trim();
}

/**
 * Formats parameter lists like `(pad: 6, radius: xl)` with clean spacing.
 */
function normalizeParamList(content: string, lowercaseHex: boolean): string {
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (quote) {
      cur += ch;
      if (ch === quote && !isEscapedAt(content, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim().length > 0) parts.push(cur);

  return parts
    .map((part) => {
      const trimmed = part.trim();
      const colonIdx = findTopLevelColon(trimmed);
      if (colonIdx !== -1) {
        const key = trimmed.slice(0, colonIdx).trim();
        const val = normalizeValueText(trimmed.slice(colonIdx + 1), lowercaseHex);
        return `${key}: ${val}`;
      }
      return normalizeValueText(trimmed, lowercaseHex);
    })
    .join(', ');
}

function findTopLevelColon(input: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(input, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ':' && depth === 0) return i;
  }
  return -1;
}

function formatBlockHeader(header: string, lowercaseHex: boolean): string {
  const trimmed = header.trim();
  if (!trimmed) return '';

  // Starfall @template / @abstract template / @macro / @interface header with optional parameter list
  if (/^@(?:abstract\s+template|template|macro|interface)\b/.test(trimmed)) {
    const openParen = trimmed.indexOf('(');
    if (openParen !== -1) {
      let depth = 0;
      let closeParen = -1;
      let quote: string | null = null;
      for (let i = openParen; i < trimmed.length; i++) {
        const ch = trimmed[i];
        if (quote) {
          if (ch === quote && !isEscapedAt(trimmed, i)) quote = null;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          continue;
        }
        if (ch === '(') depth++;
        else if (ch === ')') {
          depth--;
          if (depth === 0) {
            closeParen = i;
            break;
          }
        }
      }
      if (closeParen !== -1) {
        const before = trimmed.slice(0, openParen).replace(/\s+/g, ' ').trim();
        const inner = normalizeParamList(trimmed.slice(openParen + 1, closeParen), lowercaseHex);
        const after = trimmed
          .slice(closeParen + 1)
          .replace(/\s+/g, ' ')
          .trim();
        return after ? `${before}(${inner}) ${after}` : `${before}(${inner})`;
      }
    }
  }

  return normalizeValueText(trimmed, lowercaseHex);
}

const VALID_DECL_PROP_RE = /^(?:--[a-zA-Z0-9_-]+|\$[a-zA-Z0-9_.-]+|[a-zA-Z-][a-zA-Z0-9-]*)$/;

function isDeclarationColon(body: string, colonIdx: number): boolean {
  if (colonIdx <= 0) return false;
  // Never split `::pseudo-element`
  if (body[colonIdx + 1] === ':') return false;
  const lhs = body.slice(0, colonIdx).trim();
  if (!VALID_DECL_PROP_RE.test(lhs)) return false;
  // If this line ends with `,` (multi-line selector list like `a:hover,`), distinguish
  // tag pseudo-class selectors (`a:hover,`) from multi-line values (`background: url(...),`)
  if (body.endsWith(',')) {
    const after = body.slice(colonIdx + 1);
    if (!after.startsWith(' ') && !after.startsWith('\t')) {
      return false;
    }
  }
  return true;
}

function formatSingleDeclaration(code: string, lowercaseHex: boolean): string {
  const trimmed = code.trim();
  if (!trimmed) return '';

  const hasSemi = trimmed.endsWith(';');
  const body = hasSemi ? trimmed.slice(0, -1).trimEnd() : trimmed;
  const suffix = hasSemi ? ';' : '';

  if (/^@parent\b/.test(body)) {
    return `@parent${suffix}`;
  }

  if (/^@import\b/.test(body)) {
    const rest = body.slice('@import'.length).trim();
    return `@import ${rest}${suffix}`;
  }

  if (/^@apply\b/.test(body)) {
    const rest = normalizeValueText(body.slice('@apply'.length), lowercaseHex);
    return `@apply ${rest}${suffix}`;
  }

  if (/^@theme\s+dark\s*:\s*inherit$/i.test(body)) {
    return `@theme dark: inherit${suffix}`;
  }

  if (/^@include\b/.test(body)) {
    const rest = body.slice('@include'.length).trim();
    const openParen = rest.indexOf('(');
    if (openParen !== -1 && rest.endsWith(')')) {
      const name = rest.slice(0, openParen).trim();
      const args = normalizeParamList(rest.slice(openParen + 1, -1), lowercaseHex);
      return `@include ${name}(${args})${suffix}`;
    }
    return `@include ${normalizeValueText(rest, lowercaseHex)}${suffix}`;
  }

  if (/^@use\b/.test(body)) {
    const rest = body.slice('@use'.length).trim();
    const openParen = rest.indexOf('(');
    if (openParen !== -1 && rest.endsWith(')')) {
      const name = rest.slice(0, openParen).trim();
      const args = normalizeParamList(rest.slice(openParen + 1, -1), lowercaseHex);
      return `@use ${name}(${args})${suffix}`;
    }
    return `@use ${normalizeValueText(rest, lowercaseHex)}${suffix}`;
  }

  if (/^@(?:default|contains|abstract|require|contrast-bg|slot|variant|state|block)\b/.test(body)) {
    return `${normalizeValueText(body, lowercaseHex)}${suffix}`;
  }

  // Standard property or $var declaration: `prop: value;`
  const colonIdx = findTopLevelColon(body);
  if (isDeclarationColon(body, colonIdx)) {
    const prop = body.slice(0, colonIdx).trim();
    const valRaw = body.slice(colonIdx + 1).trim();
    if (valRaw.length === 0) {
      return `${prop}:${suffix}`;
    }
    const val = normalizeValueText(valRaw, lowercaseHex);
    return `${prop}: ${val}${suffix}`;
  }

  return `${normalizeValueText(body, lowercaseHex)}${suffix}`;
}

/**
 * Counts net parentheses delta on a code snippet (ignoring strings and comments).
 */
function scanDelimiters(code: string): {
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
function expandCompactLines(rawLines: string[]): string[] {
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

function hasUnclosedBlockComment(code: string): boolean {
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

function splitCompactStatementLine(code: string): string[] {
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
function extractCommentWords(source: string): string[] {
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

function normalizeAstValueForCompare(val: string, lowercaseHex: boolean): string {
  return normalizeValueText(val, lowercaseHex).replace(/\s+/g, ' ').trim();
}

function serializeAstForSafetyCheck(source: string, lowercaseHex: boolean): string {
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
        out[key] = val.map((item) =>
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

/**
 * Formats a StarfallCSS `.sf.css` / `.sf` source file into a canonical, readable layout
 * and verifies AST and comment equivalence before returning.
 */
export function formatStarfall(
  source: string,
  options: StarfallFormatOptions = {}
): StarfallFormatResult {
  const indentSize = Math.max(1, Math.min(8, options.indentSize ?? 2));
  const lineEnding = options.lineEnding ?? 'lf';
  const maxBlank = Math.max(0, options.maxConsecutiveBlankLines ?? 1);
  const lowercaseHex = options.lowercaseHex ?? true;
  const verifySafety = options.verifySafety ?? true;
  const eol = lineEnding === 'crlf' ? '\r\n' : '\n';

  const normalizedInput = source.replace(/\r\n?/g, '\n');
  if (normalizedInput.trim().length === 0) {
    return {
      output: '',
      changed: source !== '',
      verified: true,
    };
  }

  const rawLines = expandCompactLines(normalizedInput.split('\n'));
  const formattedLines: string[] = [];

  let braceDepth = 0;
  let parenDepth = 0;
  let inContinuationDecl = false;
  let inIgnoreRegion = false;
  let ignoreNextBlockDepth: number | null = null;
  let ignoreNextPending = false;
  let inMultilineBlockComment = false;
  let prevKind: 'none' | 'blank' | 'open' | 'close' | 'import' | 'decl' | 'comment' = 'none';
  let consecutiveBlanks = 0;

  const indentStr = (level: number) => ' '.repeat(Math.max(0, level) * indentSize);

  const pushBlankIfAllowed = () => {
    if (formattedLines.length === 0) return;
    if (prevKind === 'open') return;
    if (consecutiveBlanks >= maxBlank) return;
    formattedLines.push('');
    prevKind = 'blank';
    consecutiveBlanks++;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    // Handle multi-line block comments /* ... */
    if (inMultilineBlockComment) {
      const stripped = rawLine.trimEnd();
      if (stripped.trim().startsWith('*')) {
        formattedLines.push(`${indentStr(braceDepth)} ${stripped.trim()}`);
      } else if (stripped.trim().length === 0) {
        formattedLines.push('');
      } else {
        formattedLines.push(`${indentStr(braceDepth)}${stripped.trim()}`);
      }
      if (stripped.includes('*/')) {
        inMultilineBlockComment = false;
        prevKind = 'comment';
        consecutiveBlanks = 0;
      }
      continue;
    }

    // Handle suppression regions verbatim
    if (IGNORE_START_RE.test(trimmed)) {
      inIgnoreRegion = true;
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }
    if (IGNORE_END_RE.test(trimmed)) {
      inIgnoreRegion = false;
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }
    if (inIgnoreRegion) {
      const delim = scanDelimiters(splitLineComment(rawLine).code);
      braceDepth = Math.max(0, braceDepth + delim.braceDelta);
      parenDepth = Math.max(0, parenDepth + delim.parenDelta);
      formattedLines.push(rawLine.trimEnd());
      prevKind = trimmed.length === 0 ? 'blank' : 'decl';
      consecutiveBlanks = trimmed.length === 0 ? consecutiveBlanks + 1 : 0;
      continue;
    }
    if (IGNORE_NEXT_RE.test(trimmed)) {
      ignoreNextPending = true;
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }
    if (ignoreNextPending || ignoreNextBlockDepth !== null) {
      const delim = scanDelimiters(splitLineComment(rawLine).code);
      const depthBefore = braceDepth;
      braceDepth = Math.max(0, braceDepth + delim.braceDelta);
      parenDepth = Math.max(0, parenDepth + delim.parenDelta);
      formattedLines.push(rawLine.trimEnd());
      if (ignoreNextPending && trimmed.length > 0 && !trimmed.startsWith('//')) {
        ignoreNextPending = false;
        if (delim.braceDelta > 0) {
          ignoreNextBlockDepth = depthBefore;
        }
      } else if (ignoreNextBlockDepth !== null && braceDepth <= ignoreNextBlockDepth) {
        ignoreNextBlockDepth = null;
      }
      prevKind = trimmed.length === 0 ? 'blank' : 'decl';
      consecutiveBlanks = trimmed.length === 0 ? consecutiveBlanks + 1 : 0;
      continue;
    }

    // Blank line
    if (trimmed.length === 0) {
      pushBlankIfAllowed();
      continue;
    }

    // Pure line comment
    if (trimmed.startsWith('//')) {
      // Ensure a blank line after a closing brace before a comment introducing the next block
      if (prevKind === 'close' && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }

    // Pure block comment line(s)
    if (trimmed.startsWith('/*')) {
      if (prevKind === 'close' && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      formattedLines.push(`${indentStr(braceDepth)}${trimmed}`);
      if (!trimmed.includes('*/')) {
        inMultilineBlockComment = true;
      }
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }

    const { code, comment } = splitLineComment(rawLine);
    if (hasUnclosedBlockComment(code)) {
      inMultilineBlockComment = true;
      formattedLines.push(`${indentStr(braceDepth)}${rawLine.trim()}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }

    const codeTrimmed = code.trim();
    const delim = scanDelimiters(codeTrimmed);
    const formattedComment = comment ? ` ${formatLineCommentText(comment)}` : '';

    // Closing brace line
    if (delim.leadingCloseBraces > 0 && codeTrimmed === '}') {
      // Remove any trailing blank lines directly before `}`
      while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
        formattedLines.pop();
      }
      braceDepth = Math.max(0, braceDepth - 1);
      parenDepth = 0;
      inContinuationDecl = false;
      formattedLines.push(`${indentStr(braceDepth)}}${formattedComment}`);
      prevKind = 'close';
      consecutiveBlanks = 0;
      continue;
    }

    // Empty single-line block: `@template foo extends bar {}`
    if (delim.isEmptyBlockLine) {
      if ((prevKind === 'close' || prevKind === 'import') && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      const openIdx = codeTrimmed.lastIndexOf('{');
      const header = formatBlockHeader(codeTrimmed.slice(0, openIdx), lowercaseHex);
      formattedLines.push(`${indentStr(braceDepth)}${header} {}${formattedComment}`);
      prevKind = 'close';
      consecutiveBlanks = 0;
      continue;
    }

    // Opening block header: `@template card {`, `@block surface {`, `&:hover {`
    if (delim.endsWithOpenBrace && delim.braceDelta > 0) {
      if ((prevKind === 'close' || prevKind === 'import') && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      const header = formatBlockHeader(codeTrimmed.slice(0, -1), lowercaseHex);
      const lineIndent = Math.max(0, braceDepth - delim.leadingCloseBraces);
      formattedLines.push(`${indentStr(lineIndent)}${header} {${formattedComment}`);
      braceDepth = Math.max(0, braceDepth + delim.braceDelta);
      parenDepth = 0;
      inContinuationDecl = false;
      prevKind = 'open';
      consecutiveBlanks = 0;
      continue;
    }

    // Multi-line continuation inside an open declaration or parenthesized expression
    if (inContinuationDecl || parenDepth > 0) {
      const effectiveParen = Math.max(0, parenDepth - delim.leadingCloseParens);
      const extraIndent =
        inContinuationDecl && parenDepth === 0 ? 1 : effectiveParen + (inContinuationDecl ? 1 : 0);
      const formattedChunk = normalizeValueText(codeTrimmed, lowercaseHex);
      formattedLines.push(
        `${indentStr(braceDepth + extraIndent)}${formattedChunk}${formattedComment}`
      );
      parenDepth = Math.max(0, parenDepth + delim.parenDelta);
      if (codeTrimmed.endsWith(';') && parenDepth === 0) {
        inContinuationDecl = false;
      }
      prevKind = 'decl';
      consecutiveBlanks = 0;
      continue;
    }

    // Multi-line selector list continuation (e.g. `&:hover,`, `0%,`, `[data-sf~="x"] ::-webkit-scrollbar-track,`) before `{`
    if (
      codeTrimmed.endsWith(',') &&
      !codeTrimmed.startsWith('@') &&
      !isDeclarationColon(codeTrimmed, findTopLevelColon(codeTrimmed))
    ) {
      if (prevKind === 'close' && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      formattedLines.push(
        `${indentStr(braceDepth)}${normalizeValueText(codeTrimmed, lowercaseHex)}${formattedComment}`
      );
      prevKind = 'decl';
      consecutiveBlanks = 0;
      continue;
    }

    // Standard declaration or directive
    const isImport = /^@import\b/.test(codeTrimmed);
    if (isImport && prevKind === 'close' && maxBlank > 0) {
      pushBlankIfAllowed();
    } else if (!isImport && prevKind === 'import' && maxBlank > 0) {
      pushBlankIfAllowed();
    } else if (!isImport && prevKind === 'close' && maxBlank > 0) {
      pushBlankIfAllowed();
    }

    const formattedDecl = formatSingleDeclaration(codeTrimmed, lowercaseHex);
    formattedLines.push(`${indentStr(braceDepth)}${formattedDecl}${formattedComment}`);

    // Detect if this declaration continues onto the next line (no trailing `;` and not a selector)
    parenDepth = Math.max(0, parenDepth + delim.parenDelta);
    if (
      !codeTrimmed.endsWith(';') &&
      (parenDepth > 0 || codeTrimmed.endsWith(':') || codeTrimmed.endsWith(','))
    ) {
      inContinuationDecl = true;
    } else if (codeTrimmed.endsWith(';') && parenDepth === 0) {
      inContinuationDecl = false;
    }

    prevKind = isImport ? 'import' : 'decl';
    consecutiveBlanks = 0;
  }

  // Trim leading/trailing blank lines
  while (formattedLines.length > 0 && formattedLines[0] === '') {
    formattedLines.shift();
  }
  while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
    formattedLines.pop();
  }

  const output = formattedLines.length > 0 ? `${formattedLines.join(eol)}${eol}` : '';

  if (verifySafety) {
    const beforeComments = extractCommentWords(normalizedInput);
    const afterComments = extractCommentWords(output);
    if (
      beforeComments.length !== afterComments.length ||
      beforeComments.some((w, idx) => w !== afterComments[idx])
    ) {
      throw new StarfallFormatSafetyError(
        'Formatter safety check failed: comment text changed during formatting.'
      );
    }

    const beforeAst = serializeAstForSafetyCheck(normalizedInput, lowercaseHex);
    const afterAst = serializeAstForSafetyCheck(output, lowercaseHex);
    if (beforeAst !== afterAst) {
      throw new StarfallFormatSafetyError(
        'Formatter safety check failed: formatted output changed the Starfall AST.'
      );
    }
  }

  return {
    output,
    changed: output !== source,
    verified: verifySafety,
  };
}

/**
 * Produces a concise unified diff between `before` and `after` for `--diff` output.
 */
export function formatUnifiedDiff(filePath: string, before: string, after: string): string {
  if (before === after) return '';
  const oldLines = before.replace(/\r\n?/g, '\n').split('\n');
  const newLines = after.replace(/\r\n?/g, '\n').split('\n');

  const lines: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const maxLen = Math.max(oldLines.length, newLines.length);
  let i = 0;

  while (i < maxLen) {
    if (oldLines[i] === newLines[i]) {
      i++;
      continue;
    }
    const start = Math.max(0, i - 2);
    let end = i;
    while (end < maxLen && oldLines[end] !== newLines[end]) {
      end++;
    }
    const ctxEnd = Math.min(maxLen, end + 2);
    lines.push(`@@ -${start + 1},${ctxEnd - start} +${start + 1},${ctxEnd - start} @@`);
    for (let k = start; k < ctxEnd; k++) {
      if (oldLines[k] === newLines[k]) {
        if (oldLines[k] !== undefined) lines.push(` ${oldLines[k]}`);
      } else {
        if (oldLines[k] !== undefined) lines.push(`-${oldLines[k]}`);
        if (newLines[k] !== undefined) lines.push(`+${newLines[k]}`);
      }
    }
    i = ctxEnd;
  }

  return `${lines.join('\n')}\n`;
}

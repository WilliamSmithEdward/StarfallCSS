import { isEscapedAt } from '../filters.js';

export const IGNORE_NEXT_RE = /^\/\/\s*starfall-format-ignore\b(?!-(?:start|end))/i;
export const IGNORE_START_RE = /^\/\/\s*starfall-format-ignore-start\b/i;
export const IGNORE_END_RE = /^\/\/\s*starfall-format-ignore-end\b/i;

export function isHexDigit(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 70) || // A-F
    (code >= 97 && code <= 102) // a-f
  );
}

export function isIdentChar(ch: string | undefined): boolean {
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
export function splitLineComment(line: string): { code: string; comment: string } {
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

export function formatLineCommentText(comment: string): string {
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
export function normalizeValueText(input: string, lowercaseHex: boolean): string {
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
export function normalizeParamList(content: string, lowercaseHex: boolean): string {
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

export function findTopLevelColon(input: string): number {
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

export function formatBlockHeader(header: string, lowercaseHex: boolean): string {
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

export function isDeclarationColon(body: string, colonIdx: number): boolean {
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

export function formatSingleDeclaration(code: string, lowercaseHex: boolean): string {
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

  if (
    /^@(?:default|contains|abstract|require|contrast-bg|contrast-ignore|contrast-role|slot|variant|state|block)\b/.test(
      body
    )
  ) {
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

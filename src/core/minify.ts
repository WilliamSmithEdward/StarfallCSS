import { isEscapedAt } from './filters.js';

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isIdentOrValueChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === '_' ||
    ch === '-' ||
    ch === '%' ||
    ch === '#' ||
    ch === '.' ||
    ch === ')' ||
    ch === ']' ||
    ch === '"' ||
    ch === "'"
  );
}

/**
 * Deterministic, cross-platform CSS minifier (linear-time single-pass scanner).
 * Strips comments and redundant whitespace while preserving strings, `calc()` / math
 * operator spacing, media queries, and descendant combinators, always emitting LF.
 */
export function minifyCss(input: string): string {
  const src = input.replace(/\r\n?/g, '\n');
  let out = '';
  let i = 0;
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;
  const mathParenDepths: number[] = [];
  let pendingSpace = false;

  const lastOut = (): string => (out.length > 0 ? out[out.length - 1] : '');

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (quote) {
      out += ch;
      if (ch === quote && !isEscapedAt(src, i)) {
        quote = null;
      }
      i++;
      continue;
    }

    // Strip block comments `/* ... */` (preserving `/*! ... */` license comments)
    if (ch === '/' && next === '*') {
      const keep = src[i + 2] === '!';
      const end = src.indexOf('*/', i + 2);
      if (keep) {
        if (pendingSpace) {
          out += ' ';
          pendingSpace = false;
        }
        out += end === -1 ? src.slice(i) : src.slice(i, end + 2);
      }
      i = end === -1 ? src.length : end + 2;
      continue;
    }

    if (isWhitespace(ch)) {
      pendingSpace = true;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (pendingSpace && isIdentOrValueChar(lastOut())) {
        out += ' ';
      }
      pendingSpace = false;
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    // Remove redundant semicolons immediately before `}`
    if (ch === '}' && lastOut() === ';') {
      out = out.slice(0, -1);
    }

    if (ch === '(') {
      // Detect CSS math functions where `+` and `-` require surrounding spaces
      const lowerTail = out.slice(-6).toLowerCase();
      const isMathFn =
        /(?:^|[^a-z-])(?:calc|min|max|clamp)$/.test(lowerTail) || mathParenDepths.length > 0;
      if (pendingSpace) {
        const prev = lastOut();
        // Keep space before `(` in `@media (min-width: ...)`, `and (`, `not (`, `or (`
        if (prev && prev !== '(' && prev !== '{' && prev !== ';' && prev !== ',' && prev !== ':') {
          out += ' ';
        }
      }
      pendingSpace = false;
      parenDepth++;
      if (isMathFn) {
        mathParenDepths.push(parenDepth);
      }
      out += '(';
      i++;
      continue;
    }

    if (ch === ')') {
      pendingSpace = false;
      if (
        mathParenDepths.length > 0 &&
        mathParenDepths[mathParenDepths.length - 1] === parenDepth
      ) {
        mathParenDepths.pop();
      }
      parenDepth = Math.max(0, parenDepth - 1);
      out += ')';
      i++;
      continue;
    }

    if (ch === '{' || ch === '}' || ch === ';') {
      pendingSpace = false;
      out += ch;
      i++;
      continue;
    }

    if (ch === ',') {
      pendingSpace = false;
      out += ',';
      i++;
      continue;
    }

    if (ch === '>') {
      pendingSpace = false;
      out += '>';
      i++;
      continue;
    }

    if (ch === '+' || ch === '~') {
      const inMath = mathParenDepths.length > 0;
      if (inMath && ch === '+') {
        if (pendingSpace && lastOut() !== '(' && lastOut() !== ' ') {
          out += ' ';
        }
        pendingSpace = false;
        out += '+';
        // Preserve space after `+` inside calc()
        if (isWhitespace(next)) {
          out += ' ';
        }
      } else {
        pendingSpace = false;
        out += ch;
      }
      i++;
      continue;
    }

    if (ch === ':') {
      // Preserve descendant combinator before pseudo-class/pseudo-element (e.g. `[data-sf~="x"] :hover`, `div :where(...)`)
      const prev = lastOut();
      if (pendingSpace && (prev === ']' || prev === ')' || isIdentOrValueChar(prev))) {
        out += ' ';
      }
      pendingSpace = false;
      out += ':';
      i++;
      continue;
    }

    // Regular token character
    if (pendingSpace) {
      const prev = lastOut();
      if (
        prev &&
        prev !== '{' &&
        prev !== '}' &&
        prev !== ';' &&
        prev !== ',' &&
        prev !== '(' &&
        prev !== '>' &&
        prev !== '~' &&
        (prev !== '+' || mathParenDepths.length > 0) &&
        prev !== ':' &&
        prev !== ' '
      ) {
        out += ' ';
      }
      pendingSpace = false;
    }

    out += ch;
    i++;
  }

  return out.trim();
}

import { DEFAULT_THEME_LIGHT, tokenToCssVar } from '../theme.js';
import type { StarfallDiagnosticCode } from '../types.js';

export type ParamScope = Record<string, string>;

export interface ValueDiagnostic {
  code: StarfallDiagnosticCode;
  message: string;
  token?: string;
  suggestion?: string;
}

export type ValueDiagnosticHandler = (msg: string, detail?: ValueDiagnostic) => void;

export function emitValueDiag(
  onDiagnostic: ValueDiagnosticHandler | undefined,
  detail: ValueDiagnostic
): void {
  if (onDiagnostic) {
    onDiagnostic(detail.message, detail);
  }
}

export interface ParsedFilter {
  name: string;
  args: string[];
}

/**
 * Returns true when character at `index` in `str` is preceded by an odd number of backslashes.
 */
export function isEscapedAt(str: string, index: number): boolean {
  let backslashes = 0;
  for (let k = index - 1; k >= 0 && str[k] === '\\'; k--) {
    backslashes++;
  }
  return (backslashes & 1) === 1;
}

/**
 * Splits a string by a delimiter character only at top-level parenthesis/quote depth.
 */
export function splitTopLevel(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: string | null = null;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && !isEscapedAt(input, i)) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      current += ch;
      continue;
    }
    if (depth === 0 && ch === delimiter) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }

  if (current.trim().length > 0 || parts.length > 0) {
    parts.push(current.trim());
  }
  return parts;
}

export function normalizePercent(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (trimmed.endsWith('%')) return trimmed;
  const num = Number(trimmed);
  if (!Number.isNaN(num)) {
    if (num >= 0 && num <= 1) {
      return `${Math.round(num * 10000) / 100}%`;
    }
    return `${num}%`;
  }
  return trimmed;
}

export function parseFilterCall(raw: string): ParsedFilter {
  const trimmed = raw.trim();
  const openIdx = trimmed.indexOf('(');
  if (openIdx === -1 || !trimmed.endsWith(')')) {
    return { name: trimmed, args: [] };
  }
  const name = trimmed.slice(0, openIdx).trim();
  const inner = trimmed.slice(openIdx + 1, -1).trim();
  const args = inner.length === 0 ? [] : splitTopLevel(inner, ',');
  return { name, args };
}

/**
 * Evaluates a simple bounded compile-time arithmetic expression inside `#{...}`
 * (supports integer/float `+`, `-`, `*` on literal numbers and bound `$param` values).
 */
export function tryEvalInterpolationArithmetic(expr: string, params: ParamScope): string | null {
  const substituted = expr.replace(/\$([a-zA-Z_][a-zA-Z0-9_-]*)/g, (full, name: string) =>
    Object.hasOwn(params, name) ? params[name] : full
  );
  // Check if the expression consists solely of numbers, whitespace, and +, -, *
  if (!/^[0-9.\s+\-*]+$/.test(substituted)) return null;
  const tokens = substituted.match(/\d+(?:\.\d+)?|[+\-*]/g);
  if (!tokens || tokens.length === 0) return null;

  // Handle multiplication first, then addition/subtraction (left-to-right, no eval)
  const addTerms: Array<{ sign: number; val: number }> = [];
  let idx = 0;
  let currentSign = 1;
  while (idx < tokens.length) {
    if (tokens[idx] === '+') {
      currentSign = 1;
      idx++;
      continue;
    }
    if (tokens[idx] === '-') {
      currentSign = -1;
      idx++;
      continue;
    }
    let termVal = Number(tokens[idx]);
    if (!Number.isFinite(termVal)) return null;
    idx++;
    while (idx + 1 < tokens.length && tokens[idx] === '*') {
      const rhs = Number(tokens[idx + 1]);
      if (!Number.isFinite(rhs)) return null;
      termVal *= rhs;
      idx += 2;
    }
    addTerms.push({ sign: currentSign, val: termVal });
    currentSign = 1;
  }

  if (addTerms.length === 0) return null;
  const total = addTerms.reduce((acc, t) => acc + t.sign * t.val, 0);
  if (!Number.isFinite(total)) return null;
  return String(Math.round(total * 10000) / 10000);
}

/**
 * Replaces `$`-prefixed matches outside quoted CSS strings in linear time.
 */
export function replaceOutsideStrings(
  segment: string,
  pattern: RegExp,
  replacer: (match: RegExpExecArray) => string
): string {
  let result = '';
  let i = 0;
  let quote: '"' | "'" | null = null;

  while (i < segment.length) {
    const ch = segment[i];
    if (quote) {
      result += ch;
      if (ch === '\\' && i + 1 < segment.length) {
        result += segment[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      result += ch;
      i += 1;
      continue;
    }

    if (ch === '$') {
      pattern.lastIndex = i;
      const m = pattern.exec(segment);
      if (m) {
        const matchLen = m[0].length;
        result += replacer(m);
        i += matchLen;
        continue;
      }
    }

    result += ch;
    i += 1;
  }

  return result;
}

export const DYNAMIC_LOOKUP_RE =
  /\$(color|space|radius|shadow|font|text|ease)\([ \t]*(\$?[a-zA-Z0-9_.-]+)[ \t]*\)/y;
export const DOTTED_TOKEN_RE = /\$([a-zA-Z_][a-zA-Z0-9_.-]*)/y;

/**
 * Decodes an inline arbitrary CSS value (from `[prop:val]` or `key:[val]`):
 * converts unescaped `_` into spaces, preserves escaped `\_` as literal `_`,
 * and expands `$token` references outside quoted strings into `var(--sf-...)`.
 */
export function decodeArbitraryCssValue(raw: string): string {
  let unescaped = '';
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '\\' && raw[i + 1] === '_') {
      unescaped += '_';
      i++;
    } else if (raw[i] === '_') {
      unescaped += ' ';
    } else {
      unescaped += raw[i];
    }
  }
  return replaceOutsideStrings(unescaped, DOTTED_TOKEN_RE, (m) => {
    const path = m[1].replace(/\.$/, '');
    return tokenToCssVar(path);
  });
}

export function collectGroupSubKeys(group: string, knownTokens: ReadonlySet<string>): string[] {
  const prefix = `${group}.`;
  const out: string[] = [];
  for (const key of knownTokens) {
    if (key.startsWith(prefix)) {
      out.push(key.slice(prefix.length));
    }
  }
  return out;
}

/**
 * Resolves token references (`$color.primary`, `$space(pad)`, `$size`) inside an atomic CSS fragment.
 */

export function parseLengthToRem(val: string): number | null {
  const trimmed = val.trim();
  const remMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)rem$/);
  if (remMatch) return Number(remMatch[1]);

  const pxMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)px$/);
  if (pxMatch) return Number(pxMatch[1]) / 16;

  // Resolve built-in Starfall CSS custom properties like `var(--sf-text-lg)` or `var(--sf-space-2_5)`
  const varMatch = trimmed.match(/^var\(--sf-([a-zA-Z0-9_-]+)(?:,[^)]+)?\)$/);
  if (varMatch) {
    const rawKey = varMatch[1]
      .replace(/(\d)_(\d)/g, '$1.$2')
      .replace(/^(text|space|radius)-/, '$1.');
    const mapped = Object.hasOwn(DEFAULT_THEME_LIGHT, rawKey)
      ? DEFAULT_THEME_LIGHT[rawKey]
      : undefined;
    if (mapped) return parseLengthToRem(mapped);
  }

  return null;
}

export function buildFluidClamp(
  minExpr: string,
  maxExpr: string,
  minVpExpr: string = '360px',
  maxVpExpr: string = '1280px'
): string {
  const minRem = parseLengthToRem(minExpr);
  const maxRem = parseLengthToRem(maxExpr);
  const minVpRem = parseLengthToRem(minVpExpr) ?? 22.5;
  const maxVpRem = parseLengthToRem(maxVpExpr) ?? 80;

  if (minRem === null || maxRem === null || maxVpRem <= minVpRem) {
    return `clamp(${minExpr}, 2.5vw, ${maxExpr})`;
  }

  const slope = (maxRem - minRem) / (maxVpRem - minVpRem);
  const intercept = minRem - slope * minVpRem;
  const slopeVw = Math.round(slope * 100 * 1000) / 1000;
  const interceptRem = Math.round(intercept * 1000) / 1000;

  const sign = slopeVw >= 0 ? '+' : '-';
  const preferred =
    interceptRem === 0 ? `${slopeVw}vw` : `${interceptRem}rem ${sign} ${Math.abs(slopeVw)}vw`;

  return `clamp(${minExpr}, ${preferred}, ${maxExpr})`;
}

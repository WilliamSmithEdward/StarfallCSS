import { isEscapedAt, splitTopLevel } from './filters.js';
import type { StarfallDiagnostic } from './types.js';

/**
 * Splits a raw `data-sf` attribute string into clean Starfall tokens,
 * keeping parenthesized template calls like `card(pad: 8, radius: 2xl)` intact
 * while ignoring visual pipe dividers (`|`) and JS falsy string leaks.
 */
export function tokenizeAttributeValue(value: string): string[] {
  const rawTokens: string[] = [];
  let current = '';
  let parenDepth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(' || ch === '[') {
      parenDepth++;
      current += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      continue;
    }
    if (parenDepth === 0 && /\s/.test(ch)) {
      const trimmed = current.trim();
      if (trimmed) rawTokens.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const trailing = current.trim();
  if (trailing) rawTokens.push(trailing);

  return rawTokens.filter(
    (t) =>
      t.length > 0 &&
      t !== '|' &&
      t !== 'false' &&
      t !== 'null' &&
      t !== 'undefined' &&
      !t.includes('${')
  );
}

const GROUPED_MODIFIER_PREFIX_RE = /^(!?(?:@?[a-zA-Z0-9_/<>=-]+:)+|!)\(/;

function parseGroupedModifier(rawToken: string): { prefix: string; inner: string } | null {
  const trimmed = rawToken.trim();
  if (!trimmed.endsWith(')')) return null;
  const prefixMatch = GROUPED_MODIFIER_PREFIX_RE.exec(trimmed);
  if (!prefixMatch) return null;

  const openIdx = prefixMatch[0].length - 1;
  let depth = 1;
  for (let i = openIdx + 1; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '(' || ch === '[') {
      depth++;
    } else if (ch === ')' || ch === ']') {
      depth--;
      if (depth === 0) {
        if (i !== trimmed.length - 1 || ch !== ')') return null;
        const inner = trimmed.slice(openIdx + 1, i);
        return inner.length > 0 ? { prefix: prefixMatch[1], inner } : null;
      }
    }
  }
  return null;
}

function replaceTopLevelCommas(input: string): string {
  let out = '';
  let depth = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(' || ch === '[') {
      depth++;
      out += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      out += ch;
    } else if (ch === ',' && depth === 0) {
      out += ' ';
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Returns true when `token` uses grouped modifier shorthand, such as
 * `hover:(lift border:primary/60)` or `@md:(row between pad:6)`.
 */
export function isGroupedModifierToken(token: string): boolean {
  return parseGroupedModifier(token) !== null;
}

/**
 * Expands a grouped modifier token like `hover:(lift ring:accent)` or nested
 * `@md:(row hover:(lift ring:accent))` into flat atomic Starfall utility tokens.
 */
export function expandGroupedTokens(rawToken: string): string[] {
  const trimmed = rawToken.trim();
  const parsed = parseGroupedModifier(trimmed);
  if (!parsed) return [trimmed];

  const innerTokens = tokenizeAttributeValue(replaceTopLevelCommas(parsed.inner));
  const out: string[] = [];
  for (const sub of innerTokens) {
    for (const expandedSub of expandGroupedTokens(sub)) {
      out.push(`${parsed.prefix}${expandedSub}`);
    }
  }
  return out;
}

/**
 * If `source` starts a JS line comment or block comment at `index`,
 * returns the index immediately after the comment; otherwise returns `-1`.
 */
function skipJsComment(source: string, index: number): number {
  if (source[index] !== '/') return -1;
  const next = source[index + 1];
  if (next === '/') {
    const nl = source.indexOf('\n', index + 2);
    return nl === -1 ? source.length : nl + 1;
  }
  if (next === '*') {
    const end = source.indexOf('*/', index + 2);
    return end === -1 ? source.length : end + 2;
  }
  return -1;
}

/**
 * Finds balanced delimited slices such as `{ ... }` or `( ... )` starting at `openIndex`,
 * properly handling single quotes, double quotes, and JS template literals with `${...}`.
 */
function readBalancedSlice(
  source: string,
  openIndex: number,
  openChar: '{' | '(' | '[',
  closeChar: '}' | ')' | ']'
): { content: string; endIndex: number } | null {
  if (source[openIndex] !== openChar) return null;
  let depth = 1;
  let i = openIndex + 1;

  while (i < source.length && depth > 0) {
    const ch = source[i];

    const afterComment = skipJsComment(source, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (ch === '`') {
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          const interp = readBalancedSlice(source, i + 1, '{', '}');
          if (interp) {
            i = interp.endIndex;
            continue;
          }
        }
        if (source[i] === '`') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return {
          content: source.slice(openIndex + 1, i),
          endIndex: i + 1,
        };
      }
    }
    i++;
  }

  return null;
}

type JsScanMode = 'loose' | 'strings' | 'strict-sf';

/**
 * Unified linear-time JS/TS expression token scanner supporting:
 * - `'loose'`: extracts strings, template literals, and object key/value pairs (for build tree-shaking)
 * - `'strings'`: extracts only quoted string and template literal tokens
 * - `'strict-sf'`: extracts `SfInput` literals, arrays, and `SfDictionary` pairs without leaking bare values
 */
function scanJsTokens(expr: string, out: Set<string>, mode: JsScanMode): void {
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];

    const afterComment = skipJsComment(expr, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }

    // In strict-sf mode, skip nested non-sf helper calls like `sf.vars({ mx: '120px' })`
    if (mode === 'strict-sf' && /[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[a-zA-Z0-9_$.]/.test(expr[j])) j++;
      const ident = expr.slice(i, j);
      let k = j;
      while (k < expr.length && /\s/.test(expr[k])) k++;
      if (expr[k] === '(') {
        const callSlice = readBalancedSlice(expr, k, '(', ')');
        if (callSlice) {
          if (ident === 'sf') {
            scanJsTokens(callSlice.content, out, 'strict-sf');
          }
          i = callSlice.endIndex;
          continue;
        }
      }
      i = j;
      continue;
    }

    // Single or double-quoted string literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let buf = '';
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          buf += expr[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (expr[i] === quote) {
          i++;
          break;
        }
        buf += expr[i];
        i++;
      }
      for (const tok of tokenizeAttributeValue(buf)) {
        out.add(tok);
      }
      continue;
    }

    // Template literal `... ${ ... } ...`
    if (ch === '`') {
      let staticBuf = '';
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          staticBuf += expr[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (expr[i] === '$' && expr[i + 1] === '{') {
          staticBuf += ' ';
          const interp = readBalancedSlice(expr, i + 1, '{', '}');
          if (interp) {
            scanJsTokens(interp.content, out, mode);
            i = interp.endIndex;
            continue;
          }
        }
        if (expr[i] === '`') {
          i++;
          break;
        }
        staticBuf += expr[i];
        i++;
      }
      for (const tok of tokenizeAttributeValue(staticBuf)) {
        out.add(tok);
      }
      continue;
    }

    // Array of SfInput in strict-sf mode: `['lg', active && 'hover:lift']`
    if (mode === 'strict-sf' && ch === '[') {
      const slice = readBalancedSlice(expr, i, '[', ']');
      if (slice) {
        scanJsTokens(slice.content, out, 'strict-sf');
        i = slice.endIndex;
        continue;
      }
    }

    // Object literal keys inside expressions e.g. `{ elevated: active, loading }`
    if (ch === '{' && mode !== 'strings') {
      const block = readBalancedSlice(expr, i, '{', '}');
      if (block) {
        if (mode === 'strict-sf') {
          extractStrictSfDictionary(block.content, out);
        } else {
          extractObjectKeysAndValues(block.content, out);
        }
        i = block.endIndex;
        continue;
      }
    }

    i++;
  }
}

interface ParsedObjectEntry {
  raw: string;
  key: string | null;
  value: string;
}

function parseObjectEntries(objBody: string): ParsedObjectEntry[] {
  const entries: ParsedObjectEntry[] = [];
  for (const rawEntry of splitTopLevel(objBody, ',')) {
    const raw = rawEntry.trim();
    if (!raw) continue;
    const colonIdx = findTopLevelChar(raw, ':');
    if (colonIdx === -1) {
      entries.push({ raw, key: null, value: '' });
      continue;
    }
    const rawKey = raw.slice(0, colonIdx).trim();
    const value = raw.slice(colonIdx + 1).trim();
    const key = (unquoteLiteral(rawKey) ?? rawKey).trim();
    entries.push({ raw, key, value });
  }
  return entries;
}

function extractStrictSfDictionary(objBody: string, out: Set<string>): void {
  for (const { raw, key, value } of parseObjectEntries(objBody)) {
    if (raw.startsWith('...')) continue;
    if (key === null) {
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(raw)) {
        out.add(raw);
      }
      continue;
    }
    if (!key || !value) continue;

    if (key.includes(':') || /\s/.test(key) || key.startsWith('[')) {
      if (value !== 'false' && value !== 'null' && value !== 'undefined') {
        for (const tok of tokenizeAttributeValue(key)) {
          out.add(tok);
        }
      }
    } else if (/^[!@$a-zA-Z_-][a-zA-Z0-9_.-]*$/.test(key)) {
      extractKeyValueExpr(key, value, out);
    }
  }
}

function extractFromJsExpression(expr: string, out: Set<string>): void {
  scanJsTokens(expr, out, 'loose');
}

const BLADE_DIRECTIVE_RE = /@(?:if|elseif|else|endif|unless|endunless)\b/;
const BLADE_DIRECTIVE_AT_RE = /^@(if|elseif|else|endif|unless|endunless)\b/;

function hasInterpolatedTemplateSyntax(raw: string): boolean {
  return raw.includes('{') || raw.includes('<%') || BLADE_DIRECTIVE_RE.test(raw);
}

function extractInterpolatedAttribute(raw: string, out: Set<string>, mode: JsScanMode): void {
  let staticBuf = '';
  let idx = 0;
  while (idx < raw.length) {
    if (raw[idx] === '$' && raw[idx + 1] === '{') {
      staticBuf += ' ';
      const interp = readBalancedSlice(raw, idx + 1, '{', '}');
      if (interp) {
        scanJsTokens(interp.content, out, mode);
        idx = interp.endIndex;
        continue;
      }
    }
    if (raw[idx] === '{' && raw[idx + 1] === '{') {
      const closeIdx = raw.indexOf('}}', idx + 2);
      if (closeIdx !== -1) {
        staticBuf += ' ';
        scanJsTokens(raw.slice(idx + 2, closeIdx), out, mode);
        idx = closeIdx + 2;
        continue;
      }
    }
    if (raw[idx] === '{' && raw[idx + 1] === '%') {
      const closeIdx = raw.indexOf('%}', idx + 2);
      if (closeIdx !== -1) {
        staticBuf += ' ';
        idx = closeIdx + 2;
        continue;
      }
    }
    if (raw[idx] === '{' && raw[idx + 1] === '#') {
      const closeIdx = raw.indexOf('#}', idx + 2);
      if (closeIdx !== -1) {
        staticBuf += ' ';
        idx = closeIdx + 2;
        continue;
      }
    }
    if (raw[idx] === '<' && raw[idx + 1] === '%') {
      const closeIdx = raw.indexOf('%>', idx + 2);
      if (closeIdx !== -1) {
        staticBuf += ' ';
        scanJsTokens(raw.slice(idx + 2, closeIdx), out, mode);
        idx = closeIdx + 2;
        continue;
      }
    }
    if (raw[idx] === '@') {
      const bladeMatch = BLADE_DIRECTIVE_AT_RE.exec(raw.slice(idx));
      if (bladeMatch) {
        const keyword = bladeMatch[1];
        let nextIdx = idx + bladeMatch[0].length;
        if (keyword === 'if' || keyword === 'elseif' || keyword === 'unless') {
          while (nextIdx < raw.length && /\s/.test(raw[nextIdx])) nextIdx++;
          if (raw[nextIdx] === '(') {
            const cond = readBalancedSlice(raw, nextIdx, '(', ')');
            if (cond) {
              staticBuf += ' ';
              idx = cond.endIndex;
              continue;
            }
          }
        } else {
          staticBuf += ' ';
          idx = nextIdx;
          continue;
        }
      }
    }
    if (raw[idx] === '{') {
      const interp = readBalancedSlice(raw, idx, '{', '}');
      if (interp) {
        staticBuf += ' ';
        scanJsTokens(interp.content, out, mode);
        idx = interp.endIndex;
        continue;
      }
    }
    staticBuf += raw[idx];
    idx++;
  }
  for (const tok of tokenizeAttributeValue(staticBuf)) {
    out.add(tok);
  }
}

function findTopLevelChar(input: string, targetChar: string, startFrom: number = 0): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = startFrom; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(input, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && ch === targetChar) {
      return i;
    }
  }
  return -1;
}

function unquoteLiteral(raw: string): string | null {
  if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
    return raw.slice(1, -1);
  }
  return null;
}

function extractKeyValueExpr(key: string, rawVal: string, out: Set<string>): void {
  const val = rawVal.trim();
  if (!val) return;

  // Nested ternary: `pad: compact ? 4 : 8` or `hover: active ? ['lift', 'ring'] : ['lift']`
  const qIdx = findTopLevelChar(val, '?');
  if (qIdx > 0) {
    const cIdx = findTopLevelChar(val, ':', qIdx + 1);
    if (cIdx > qIdx) {
      extractKeyValueExpr(key, val.slice(qIdx + 1, cIdx), out);
      extractKeyValueExpr(key, val.slice(cIdx + 1), out);
      return;
    }
  }

  // Numeric literal: `{ pad: 8, cols: 3, gap: 2.5 }`
  if (/^-?\d+(?:\.\d+)?$/.test(val)) {
    out.add(`${key}:${val}`);
    return;
  }

  // Quoted string literal: `{ radius: '2xl', '@md': '(hstack between pad:8)' }`
  const strLit = unquoteLiteral(val);
  if (strLit !== null) {
    const clean = strLit.trim();
    if (!clean) return;
    if (clean.startsWith('(') && clean.endsWith(')')) {
      out.add(`${key}:${clean.replace(/\s+/g, ' ')}`);
    } else if (!/\s/.test(clean)) {
      out.add(`${key}:${clean}`);
    }
    return;
  }

  // Grouped modifier array literal: `{ hover: ['lift', 'border:primary/60'] }`
  if (val.startsWith('[') && val.endsWith(']') && !val.startsWith('[{')) {
    const innerItems = new Set<string>();
    extractFromJsExpression(val, innerItems);
    if (innerItems.size > 0) {
      out.add(`${key}:(${[...innerItems].join(' ')})`);
    }
    return;
  }

  // Boolean flag expression: `{ featured: isFeatured, loading: busy }`
  if (
    /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(key) &&
    val !== 'false' &&
    val !== 'null' &&
    val !== 'undefined'
  ) {
    out.add(key);
  }
}

function extractVariantMapTokens(variantsBody: string, out: Set<string>): void {
  // Extract all string literals inside variants (array items, string shorthands, object-map values)
  extractFromJsExpression(variantsBody, out);

  // Also extract boolean shorthand keys: `variants: { pill: true, glass: true }`
  for (const { key, value } of parseObjectEntries(variantsBody)) {
    if (value === 'true' && key) {
      for (const tok of tokenizeAttributeValue(key)) {
        out.add(tok);
      }
    }
  }
}

function extractObjectKeysAndValues(objBody: string, out: Set<string>): void {
  for (const { raw, key, value } of parseObjectEntries(objBody)) {
    if (raw.startsWith('...')) {
      extractFromJsExpression(raw.slice(3), out);
      continue;
    }

    if (key === null) {
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(raw)) {
        out.add(raw);
      }
      continue;
    }
    if (!value) continue;

    // `sf.create()` recipe configuration blocks:
    if (key === 'variants' && value.startsWith('{') && value.endsWith('}')) {
      extractVariantMapTokens(value.slice(1, -1), out);
      continue;
    }
    if ((key === 'defaults' || key === 'when') && value.startsWith('{') && value.endsWith('}')) {
      continue;
    }

    // Extract quoted keys, standalone strings, and nested objects/arrays
    extractFromJsExpression(raw, out);

    if (value.startsWith('{') || value.startsWith('[{')) {
      continue;
    }

    if (/^[!@$a-zA-Z_-][a-zA-Z0-9_.:-]*$/.test(key)) {
      extractKeyValueExpr(key, value, out);
    }
  }
}

interface AttrRegexBundle {
  plainAttr: RegExp;
  boundAttr: RegExp;
  attrBracePrefix: RegExp;
  setAttrPrefix: RegExp;
  datasetAssign: RegExp | null;
}

const ATTR_REGEX_CACHE = new Map<string, AttrRegexBundle>();
const MAX_ATTR_REGEX_CACHE = 32;
const SF_CALL_PREFIX_RE =
  /\b(?:sfSlot|sf(?:\.(?:create|set|toggle|state|stagger|dialog|toast(?:\.promise)?|tooltip))?)\s*\(/g;
const DIRECT_SF_RE = /\bsf\s*\(/g;
const SF_SLOT_RE = /\bsfSlot\s*\(/g;
const SF_CREATE_RE = /\bsf\.create\s*\(/g;

function attributeToDatasetKey(attribute: string): string | null {
  if (!attribute.startsWith('data-') || attribute.length <= 5) return null;
  const rest = attribute.slice(5);
  return rest.replace(/-([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

/**
 * Reads a JS/TS right-hand assignment expression starting at `startIndex` up to a top-level
 * `;`, `}`, `,`, `)`, or newline (unless continued by an operator/ternary), balancing quotes,
 * template literals, parentheses, brackets, and braces.
 */
function readJsAssignmentExpr(
  source: string,
  startIndex: number
): { expr: string; endIndex: number } {
  let i = startIndex;
  while (i < source.length && (source[i] === ' ' || source[i] === '\t')) i++;
  const exprStart = i;
  let depth = 0;

  while (i < source.length) {
    const ch = source[i];
    const afterComment = skipJsComment(source, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '`') {
      i++;
      while (i < source.length) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          const interp = readBalancedSlice(source, i + 1, '{', '}');
          if (interp) {
            i = interp.endIndex;
            continue;
          }
        }
        if (source[i] === '`') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
      i++;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (depth === 0) break;
      depth--;
      i++;
      continue;
    }
    if (depth === 0 && (ch === ';' || ch === ',')) {
      break;
    }
    if (depth === 0 && ch === '\n') {
      const prevTrimmed = source.slice(exprStart, i).trimEnd();
      const nextTrimmed = source.slice(i + 1).trimStart();
      const continues =
        prevTrimmed.endsWith('?') ||
        prevTrimmed.endsWith(':') ||
        prevTrimmed.endsWith('+') ||
        prevTrimmed.endsWith('&&') ||
        prevTrimmed.endsWith('||') ||
        nextTrimmed.startsWith('?') ||
        nextTrimmed.startsWith(':') ||
        nextTrimmed.startsWith('+');
      if (!continues) break;
    }
    i++;
  }

  return { expr: source.slice(exprStart, i).trim(), endIndex: i };
}

/**
 * Checks whether a JS/TS expression assigned to `dataset.sf` or `setAttribute('data-sf', ...)`
 * contains an opaque runtime expression that cannot be statically resolved for tree-shaking.
 */
function hasOpaqueDynamicSfExpr(rawExpr: string): boolean {
  const expr = rawExpr.trim();
  if (!expr) return false;
  if (expr === '""' || expr === "''" || expr === '``' || expr === 'null' || expr === 'undefined') {
    return false;
  }

  // Static quoted string literal
  if (
    (expr.startsWith('"') && expr.endsWith('"') && !expr.slice(1, -1).includes('"')) ||
    (expr.startsWith("'") && expr.endsWith("'") && !expr.slice(1, -1).includes("'"))
  ) {
    return false;
  }

  // Known statically scanned helper calls `sf(...)` / `sfSlot(...)`
  if (/^(?:sf|sfSlot)\s*\(/.test(expr)) {
    const open = expr.indexOf('(');
    const slice = readBalancedSlice(expr, open, '(', ')');
    if (slice && slice.endIndex === expr.length) {
      return false;
    }
  }

  // Unwrap outer parentheses `( ... )`
  if (expr.startsWith('(') && expr.endsWith(')')) {
    const slice = readBalancedSlice(expr, 0, '(', ')');
    if (slice && slice.endIndex === expr.length) {
      return hasOpaqueDynamicSfExpr(slice.content);
    }
  }

  // Ternary `cond ? a : b` -> safe iff both branches are statically resolvable
  const qIdx = findTopLevelChar(expr, '?');
  if (qIdx > 0) {
    const cIdx = findTopLevelChar(expr, ':', qIdx + 1);
    if (cIdx > qIdx) {
      return (
        hasOpaqueDynamicSfExpr(expr.slice(qIdx + 1, cIdx)) ||
        hasOpaqueDynamicSfExpr(expr.slice(cIdx + 1))
      );
    }
  }

  // Logical `cond && 'token'` -> safe if RHS is statically resolvable
  const andIdx = expr.indexOf('&&');
  if (andIdx > 0) {
    const rhs = expr.slice(andIdx + 2).trim();
    if (!hasOpaqueDynamicSfExpr(rhs)) return false;
  }

  // Concatenation `a + b` -> safe if all operands are statically resolvable
  const plusIdx = findTopLevelChar(expr, '+');
  if (plusIdx > 0) {
    return (
      hasOpaqueDynamicSfExpr(expr.slice(0, plusIdx)) ||
      hasOpaqueDynamicSfExpr(expr.slice(plusIdx + 1))
    );
  }

  // Template literal `` `static ${interp} ...` `` -> check each `${interp}`
  if (expr.startsWith('`') && expr.endsWith('`')) {
    let i = 1;
    while (i < expr.length - 1) {
      if (expr[i] === '\\') {
        i += 2;
        continue;
      }
      if (expr[i] === '$' && expr[i + 1] === '{') {
        const interp = readBalancedSlice(expr, i + 1, '{', '}');
        if (interp) {
          if (hasOpaqueDynamicSfExpr(interp.content)) return true;
          i = interp.endIndex;
          continue;
        }
      }
      i++;
    }
    return false;
  }

  // Array join `[...].filter(Boolean).join(' ')`
  if (expr.startsWith('[')) {
    const arrSlice = readBalancedSlice(expr, 0, '[', ']');
    if (arrSlice) {
      const rest = expr.slice(arrSlice.endIndex).trim();
      if (/^(?:\.filter\([^)]*\))*\.join\(\s*['"]\s*['"]\s*\)$/.test(rest)) {
        const items = splitTopLevel(arrSlice.content, ',');
        return items.some((it) => hasOpaqueDynamicSfExpr(it));
      }
    }
  }

  return true;
}

function getAttrRegexBundle(attribute: string): AttrRegexBundle {
  const cached = ATTR_REGEX_CACHE.get(attribute);
  if (cached) return cached;
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dsKey = attributeToDatasetKey(attribute);
  const escapedDsKey = dsKey ? dsKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
  const bundle: AttrRegexBundle = {
    plainAttr: new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'g'),
    boundAttr: new RegExp(
      `(?:v-bind:|:|\\[)${escapedAttr}\\]?\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
      'g'
    ),
    attrBracePrefix: new RegExp(`${escapedAttr}\\s*=\\s*\\{`, 'g'),
    setAttrPrefix: new RegExp(`\\.setAttribute\\s*\\(\\s*['"]${escapedAttr}['"]\\s*,`, 'g'),
    datasetAssign: escapedDsKey
      ? new RegExp(`\\.dataset(?:\\.${escapedDsKey}|\\[['"]${escapedDsKey}['"]\\])\\s*=(?!=)`, 'g')
      : null,
  };
  if (ATTR_REGEX_CACHE.size >= MAX_ATTR_REGEX_CACHE) {
    ATTR_REGEX_CACHE.clear();
  }
  ATTR_REGEX_CACHE.set(attribute, bundle);
  return bundle;
}

/**
 * Extracts all Starfall tokens referenced in HTML, JSX/TSX, Vue, Svelte, Astro,
 * Twig, PHP/Blade, and `sf(...)` helper invocations.
 */
export function extractTokensFromContent(
  content: string,
  attribute: string = 'data-sf'
): Set<string> {
  const tokens = new Set<string>();
  const { plainAttr, boundAttr, attrBracePrefix, setAttrPrefix, datasetAssign } =
    getAttrRegexBundle(attribute);

  // 1a. Plain HTML / Twig / Svelte / JS-template-literal string attributes:
  //     Handles both static `data-sf="btn primary"` and interpolated
  //     HTML strings like `data-sf="row ${active ? 'bg:primary/18' : 'bg:transparent'}"`
  plainAttr.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = plainAttr.exec(content)) !== null) {
    const raw = match[1] ?? match[2] ?? '';
    if (hasInterpolatedTemplateSyntax(raw)) {
      extractInterpolatedAttribute(raw, tokens, 'loose');
    } else {
      for (const tok of tokenizeAttributeValue(raw)) {
        tokens.add(tok);
      }
    }
  }

  // 1b. Vue / Angular bound JS expression attributes: :data-sf="sf('grid gap:4', { active })"
  boundAttr.lastIndex = 0;
  while ((match = boundAttr.exec(content)) !== null) {
    const expr = match[1] ?? match[2] ?? '';
    extractFromJsExpression(expr, tokens);
  }

  // 2. JSX / Svelte balanced curly attribute expressions: data-sf={ ... }
  attrBracePrefix.lastIndex = 0;
  while ((match = attrBracePrefix.exec(content)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openBraceIdx, '{', '}');
    if (slice) {
      extractFromJsExpression(slice.content, tokens);
    }
  }

  // 3. Balanced `sf(...)` and `sf.create/set/toggle/state/stagger/dialog/toast/tooltip(...)` calls anywhere in JS/TS/JSX/Vue/Svelte
  SF_CALL_PREFIX_RE.lastIndex = 0;
  while ((match = SF_CALL_PREFIX_RE.exec(content)) !== null) {
    if (match.index > 0 && content[match.index - 1] === '.') continue;
    const callHead = match[0];
    if (callHead.includes('.toast')) {
      tokens.add('ui-toast-stack');
      tokens.add('ui-toast');
      tokens.add('glass');
      if (callHead.includes('.promise')) {
        tokens.add('primary');
        tokens.add('success');
        tokens.add('danger');
      }
    } else if (callHead.includes('.tooltip')) {
      tokens.add('ui-tooltip');
    }
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openParenIdx, '(', ')');
    if (slice) {
      extractFromJsExpression(slice.content, tokens);
    }
  }

  // 4. Vanilla DOM `.setAttribute('data-sf', ...)` calls
  setAttrPrefix.lastIndex = 0;
  while ((match = setAttrPrefix.exec(content)) !== null) {
    const openParenIdx = content.indexOf('(', match.index);
    if (openParenIdx >= 0) {
      const slice = readBalancedSlice(content, openParenIdx, '(', ')');
      if (slice) {
        const commaIdx = slice.content.indexOf(',');
        if (commaIdx >= 0) {
          extractFromJsExpression(slice.content.slice(commaIdx + 1), tokens);
        }
      }
    }
  }

  // 5. Imperative DOM `el.dataset.sf = ...` assignments (strings, conditional template literals, ternaries)
  if (datasetAssign) {
    datasetAssign.lastIndex = 0;
    while ((match = datasetAssign.exec(content)) !== null) {
      const { expr } = readJsAssignmentExpr(content, match.index + match[0].length);
      if (expr) {
        extractFromJsExpression(expr, tokens);
      }
    }
  }

  return tokens;
}

/**
 * Scans JS/TS/markup content for imperative `el.dataset.sf = ...` or `setAttribute('data-sf', ...)`
 * assignments containing opaque runtime expressions that cannot be statically tracked under `--tree-shake`.
 */
export function extractDynamicSfWarnings(
  content: string,
  file: string,
  attribute: string = 'data-sf'
): StarfallDiagnostic[] {
  const diagnostics: StarfallDiagnostic[] = [];
  const { setAttrPrefix, datasetAssign } = getAttrRegexBundle(attribute);
  const norm = content.replace(/\r\n?/g, '\n');

  const getLineCol = (offset: number): { line: number; column: number } => {
    let line = 1;
    let column = 1;
    for (let i = 0; i < offset && i < norm.length; i++) {
      if (norm.charCodeAt(i) === 10) {
        line++;
        column = 1;
      } else {
        column++;
      }
    }
    return { line, column };
  };

  if (datasetAssign) {
    datasetAssign.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = datasetAssign.exec(norm)) !== null) {
      const { expr } = readJsAssignmentExpr(norm, m.index + m[0].length);
      if (expr && hasOpaqueDynamicSfExpr(expr)) {
        const pos = getLineCol(m.index);
        diagnostics.push({
          level: 'warning',
          code: 'SF_DYNAMIC_SF_UNTRACKED',
          token: expr.length > 60 ? `${expr.slice(0, 57)}...` : expr,
          file,
          line: pos.line,
          column: pos.column,
          message: `Dynamic "${attribute}" assignment "${expr.length > 60 ? `${expr.slice(0, 57)}...` : expr}" cannot be statically resolved for tree-shaking. Use static conditional branches, sf(...), or add dynamic templates/variants to "safelist" in starfall.config.json.`,
        });
      }
    }
  }

  setAttrPrefix.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = setAttrPrefix.exec(norm)) !== null) {
    const openParenIdx = norm.indexOf('(', m.index);
    if (openParenIdx < 0) continue;
    const slice = readBalancedSlice(norm, openParenIdx, '(', ')');
    if (!slice) continue;
    const commaIdx = findTopLevelChar(slice.content, ',');
    if (commaIdx < 0) continue;
    const expr = slice.content.slice(commaIdx + 1).trim();
    if (expr && hasOpaqueDynamicSfExpr(expr)) {
      const pos = getLineCol(m.index);
      diagnostics.push({
        level: 'warning',
        code: 'SF_DYNAMIC_SF_UNTRACKED',
        token: expr.length > 60 ? `${expr.slice(0, 57)}...` : expr,
        file,
        line: pos.line,
        column: pos.column,
        message: `Dynamic setAttribute("${attribute}", ...) expression "${expr.length > 60 ? `${expr.slice(0, 57)}...` : expr}" cannot be statically resolved for tree-shaking. Use static conditional branches or pin dynamic names in "safelist".`,
      });
    }
  }

  return diagnostics;
}

/**
 * Records the first-occurrence `file:line:column` location of each scanned `data-sf` token
 * across project markup files (used to map generated `sf.utilities` rules in Source Map v3).
 */
export function extractUtilityFirstLocations(
  files: ReadonlyArray<{ file: string; content: string }>,
  attribute: string = 'data-sf'
): Record<string, { file: string; line: number; column: number }> {
  const map: Record<string, { file: string; line: number; column: number }> = {};
  for (const { file, content } of files) {
    const norm = content.replace(/\r\n?/g, '\n');
    const spans = extractCheckableSpans(norm, attribute);
    let cursor = 0;
    let line = 1;
    let column = 1;
    const locate = (offset: number): { line: number; column: number } => {
      if (offset < cursor) {
        cursor = 0;
        line = 1;
        column = 1;
      }
      while (cursor < offset && cursor < norm.length) {
        if (norm.charCodeAt(cursor) === 10) {
          line++;
          column = 1;
        } else {
          column++;
        }
        cursor++;
      }
      return { line, column };
    };

    for (const span of spans) {
      const pos = locate(span.offset);
      const tokens = tokenizeAttributeValue(span.attrValue).flatMap((t) => expandGroupedTokens(t));
      for (const tok of tokens) {
        if (!Object.hasOwn(map, tok)) {
          map[tok] = { file, line: pos.line, column: pos.column };
        }
      }
    }
  }
  return map;
}

export interface ExtractedCheckSpan {
  /** Attribute or space-joined token list extracted at `offset`. */
  attrValue: string;
  /** Character index in `content` where this span starts. */
  offset: number;
  /** True only for plain static `data-sf="..."` / `data-sf='...'` attributes. */
  isStaticAttribute: boolean;
  /** Lowercased HTML tag name (e.g. `'button'`, `'div'`) when extracted from an HTML element start tag. */
  hostTag?: string;
  /** Raw opening element tag head (`<tag ...>`) for optional host-attribute inspection (e.g. `role`, `tabindex`). */
  hostTagHead?: string;
}

function extractHostTagContext(
  content: string,
  attrOffset: number
): { hostTag?: string; hostTagHead?: string } {
  // Scan backward up to 600 chars to locate the opening `<tagName` for this attribute
  const scanStart = Math.max(0, attrOffset - 600);
  let openIdx = -1;
  for (let i = attrOffset; i >= scanStart; i--) {
    const ch = content[i];
    if (ch === '>') break;
    if (ch === '<') {
      openIdx = i;
      break;
    }
  }
  if (openIdx === -1) return {};
  const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)(?=[\s/>])/.exec(
    content.slice(openIdx, openIdx + 48)
  );
  if (!tagMatch) return {};
  const closeLimit = Math.min(content.length, attrOffset + 400);
  let closeIdx = content.indexOf('>', attrOffset);
  if (closeIdx === -1 || closeIdx > closeLimit) closeIdx = closeLimit;
  return {
    hostTag: tagMatch[1].toLowerCase(),
    hostTagHead: content.slice(openIdx, closeIdx + 1),
  };
}

function extractStrictVariantMapTokens(variantsBody: string, out: Set<string>): void {
  for (const { key, value } of parseObjectEntries(variantsBody)) {
    if (key === null) continue;
    if (value === 'true' && key) {
      for (const tok of tokenizeAttributeValue(key)) {
        out.add(tok);
      }
    } else if (value.startsWith('{') && value.endsWith('}')) {
      for (const sub of parseObjectEntries(value.slice(1, -1))) {
        if (sub.key !== null) {
          scanJsTokens(sub.value, out, 'strings');
        }
      }
    } else {
      scanJsTokens(value, out, 'strings');
    }
  }
}

function extractBoundAttributeExprTokens(expr: string, out: Set<string>): void {
  const trimmed = expr.trim();
  if (!trimmed) return;

  // Check if top-level expression is a function call `fn(...)`
  const callHead = /^([a-zA-Z_$][a-zA-Z0-9_$.]*)\s*\(/.exec(trimmed);
  if (callHead) {
    const fnName = callHead[1];
    const openParen = trimmed.indexOf('(');
    const callSlice = readBalancedSlice(trimmed, openParen, '(', ')');
    if (callSlice && callSlice.endIndex === trimmed.length) {
      if (fnName === 'sf') {
        // Handled by step 4 (`directSfRe`) to avoid duplicate span work
        return;
      }
      // Custom `sf.create()` recipe invocation `recipe(variantProps, ...overrides)`:
      // skip `args[0]` (variant prop names/values) and validate `args.slice(1)` (`SfInput` overrides)!
      const args = splitTopLevel(callSlice.content, ',');
      for (let idx = 1; idx < args.length; idx++) {
        scanJsTokens(args[idx], out, 'strict-sf');
      }
      return;
    }
  }

  scanJsTokens(trimmed, out, 'strings');
}

function extractSfCreateRecipeTokens(callBody: string, out: Set<string>): void {
  const args = splitTopLevel(callBody, ',');
  if (args.length === 0) return;

  // 1st arg: base template string(s) e.g. `'ui-btn'`
  scanJsTokens(args[0], out, 'strings');

  // 2nd arg: `{ variants, defaults, compound }`
  const cfgRaw = args[1]?.trim() ?? '';
  if (!cfgRaw.startsWith('{') || !cfgRaw.endsWith('}')) return;

  for (const { key, value } of parseObjectEntries(cfgRaw.slice(1, -1))) {
    if (key === 'variants' && value.startsWith('{') && value.endsWith('}')) {
      extractStrictVariantMapTokens(value.slice(1, -1), out);
    } else if (key === 'compound' && value.startsWith('[') && value.endsWith(']')) {
      for (const ruleEntry of splitTopLevel(value.slice(1, -1), ',')) {
        const ruleTrimmed = ruleEntry.trim();
        if (!ruleTrimmed.startsWith('{') || !ruleTrimmed.endsWith('}')) continue;
        for (const prop of parseObjectEntries(ruleTrimmed.slice(1, -1))) {
          if (prop.key === 'apply') {
            scanJsTokens(prop.value, out, 'strict-sf');
          }
        }
      }
    }
  }
}

function isHtmlCommentBoundaryBefore(ch: string | undefined): boolean {
  return ch === undefined || ch === '>' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

/**
 * Masks HTML comments (`<!-- ... -->`) in strict O(n) linear time with equal-length
 * spaces (preserving newlines and character offsets) without regex backtracking.
 */
function maskHtmlComments(content: string): string {
  const openToken = '<!--';
  const closeToken = '-->';
  let cursor = content.indexOf(openToken);
  if (cursor < 0) return content;

  const parts: string[] = [];
  let emitted = 0;

  while (cursor >= 0) {
    const prev = cursor > 0 ? content[cursor - 1] : undefined;
    if (!isHtmlCommentBoundaryBefore(prev)) {
      cursor = content.indexOf(openToken, cursor + openToken.length);
      continue;
    }

    const closeIdx = content.indexOf(closeToken, cursor + openToken.length);
    if (closeIdx < 0) {
      break;
    }

    const endIdx = closeIdx + closeToken.length;
    if (cursor > emitted) {
      parts.push(content.slice(emitted, cursor));
    }
    const masked = content
      .slice(cursor, endIdx)
      .split('\n')
      .map((line) => ' '.repeat(line.length))
      .join('\n');
    parts.push(masked);
    emitted = endIdx;
    cursor = content.indexOf(openToken, emitted);
  }

  if (emitted === 0) return content;
  if (emitted < content.length) {
    parts.push(content.slice(emitted));
  }
  return parts.join('');
}

/**
 * Masks Twig comments (`{# ... #}`) in strict O(n) linear time with equal-length
 * spaces (preserving newlines and character offsets) without regex backtracking.
 */
function maskTwigComments(content: string): string {
  const openToken = '{#';
  const closeToken = '#}';
  let cursor = content.indexOf(openToken);
  if (cursor < 0) return content;

  const parts: string[] = [];
  let emitted = 0;

  while (cursor >= 0) {
    const closeIdx = content.indexOf(closeToken, cursor + openToken.length);
    if (closeIdx < 0) {
      break;
    }

    const endIdx = closeIdx + closeToken.length;
    if (cursor > emitted) {
      parts.push(content.slice(emitted, cursor));
    }
    const masked = content
      .slice(cursor, endIdx)
      .split('\n')
      .map((line) => ' '.repeat(line.length))
      .join('\n');
    parts.push(masked);
    emitted = endIdx;
    cursor = content.indexOf(openToken, emitted);
  }

  if (emitted === 0) return content;
  if (emitted < content.length) {
    parts.push(content.slice(emitted));
  }
  return parts.join('');
}

/**
 * Extracts checkable `data-sf` spans (including static attributes, interpolated HTML/Twig/Blade/Svelte
 * attributes, JSX `data-sf={...}`, Vue `:data-sf="..."`, direct `sf(...)` calls, and `sf.create(...)`
 * recipes) with character offsets for line-accurate `starfall check` diagnostics.
 */
export function extractCheckableSpans(
  content: string,
  attribute: string = 'data-sf'
): ExtractedCheckSpan[] {
  const spans: ExtractedCheckSpan[] = [];
  const { plainAttr, boundAttr, attrBracePrefix, setAttrPrefix, datasetAssign } =
    getAttrRegexBundle(attribute);
  const scanContent = maskTwigComments(maskHtmlComments(content));

  const pushDynamicSpan = (subTokens: Set<string>, offset: number): void => {
    if (subTokens.size > 0) {
      spans.push({
        attrValue: [...subTokens].join(' '),
        offset,
        isStaticAttribute: false,
      });
    }
  };

  // 1. Plain & interpolated HTML / Twig / Blade / Svelte string attributes
  plainAttr.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = plainAttr.exec(scanContent)) !== null) {
    const raw = match[1] ?? match[2] ?? '';
    if (hasInterpolatedTemplateSyntax(raw)) {
      const subTokens = new Set<string>();
      extractInterpolatedAttribute(raw, subTokens, 'strings');
      pushDynamicSpan(subTokens, match.index);
    } else {
      const hostCtx = extractHostTagContext(scanContent, match.index);
      spans.push({
        attrValue: raw,
        offset: match.index,
        isStaticAttribute: true,
        ...hostCtx,
      });
    }
  }

  // 2. Vue / Angular bound attributes `:data-sf="..."` (extract string literals / recipe override args; `sf(...)` calls are handled in step 4)
  boundAttr.lastIndex = 0;
  while ((match = boundAttr.exec(scanContent)) !== null) {
    const expr = match[1] ?? match[2] ?? '';
    const subTokens = new Set<string>();
    extractBoundAttributeExprTokens(expr, subTokens);
    pushDynamicSpan(subTokens, match.index);
  }

  // 3. JSX / Svelte curly expression attributes `data-sf={...}`
  attrBracePrefix.lastIndex = 0;
  while ((match = attrBracePrefix.exec(scanContent)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openBraceIdx, '{', '}');
    if (slice) {
      const subTokens = new Set<string>();
      extractBoundAttributeExprTokens(slice.content, subTokens);
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 4. Direct `sf(...)` helper calls (excluding member calls like `obj.sf(...)` or `sf.toast(...)`)
  DIRECT_SF_RE.lastIndex = 0;
  while ((match = DIRECT_SF_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
    if (slice) {
      const subTokens = new Set<string>();
      scanJsTokens(slice.content, subTokens, 'strict-sf');
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 5. Typed `sf.create('base', { variants, compound })` recipes (excluding member calls like `obj.sf.create(...)`)
  SF_CREATE_RE.lastIndex = 0;
  while ((match = SF_CREATE_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
    if (slice) {
      const subTokens = new Set<string>();
      extractSfCreateRecipeTokens(slice.content, subTokens);
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 6. Typed `sfSlot('template', '@slot')` calls
  SF_SLOT_RE.lastIndex = 0;
  while ((match = SF_SLOT_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
    if (slice) {
      const subTokens = new Set<string>();
      scanJsTokens(slice.content, subTokens, 'strings');
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 7. Imperative `el.dataset.sf = ...` assignments
  if (datasetAssign) {
    datasetAssign.lastIndex = 0;
    while ((match = datasetAssign.exec(scanContent)) !== null) {
      const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
      if (expr) {
        const subTokens = new Set<string>();
        scanJsTokens(expr, subTokens, 'strings');
        pushDynamicSpan(subTokens, match.index);
      }
    }
  }

  // 8. Imperative `el.setAttribute('data-sf', ...)` calls
  setAttrPrefix.lastIndex = 0;
  while ((match = setAttrPrefix.exec(scanContent)) !== null) {
    const openParenIdx = scanContent.indexOf('(', match.index);
    if (openParenIdx < 0) continue;
    const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
    if (!slice) continue;
    const commaIdx = findTopLevelChar(slice.content, ',');
    if (commaIdx < 0) continue;
    const subTokens = new Set<string>();
    scanJsTokens(slice.content.slice(commaIdx + 1), subTokens, 'strings');
    pushDynamicSpan(subTokens, match.index);
  }

  spans.sort((a, b) => a.offset - b.offset);
  return spans;
}

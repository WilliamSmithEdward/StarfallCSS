import { isEscapedAt, splitTopLevel } from '../filters.js';
import { tokenizeAttributeValue } from './tokens.js';

/**
 * If `source` starts a JS line comment or block comment at `index`,
 * returns the index immediately after the comment; otherwise returns `-1`.
 */
export function skipJsComment(source: string, index: number): number {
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
export function readBalancedSlice(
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

/**
 * Skips balanced TypeScript generic type arguments `<...>` starting at `openIndex` (`source[openIndex] === '<'`).
 * Returns the index immediately after the matching `>`, or `-1` if unbalanced / not a generic argument list.
 */
export function skipBalancedGenericArgs(source: string, openIndex: number): number {
  if (source[openIndex] !== '<') return -1;
  let angleDepth = 1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let i = openIndex + 1;

  while (i < source.length && angleDepth > 0) {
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
    // Arrow function `=>` inside type args should not close `<`
    if (ch === '=' && source[i + 1] === '>') {
      i += 2;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') {
      if (parenDepth === 0) return -1;
      parenDepth--;
    } else if (ch === '[') bracketDepth++;
    else if (ch === ']') {
      if (bracketDepth === 0) return -1;
      bracketDepth--;
    } else if (ch === '{') braceDepth++;
    else if (ch === '}') {
      if (braceDepth === 0) return -1;
      braceDepth--;
    } else if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      if (ch === '<') {
        angleDepth++;
      } else if (ch === '>') {
        angleDepth--;
        if (angleDepth === 0) return i + 1;
      } else if (ch === ';') {
        return -1;
      }
    }
    i++;
  }
  return -1;
}

/**
 * Reads a balanced `(...)` call slice after optional whitespace and optional TypeScript generic `<...>`.
 */
export function readCallAfterOptionalGenerics(
  source: string,
  afterIdentIndex: number
): { content: string; endIndex: number } | null {
  let k = afterIdentIndex;
  while (k < source.length && /\s/.test(source[k])) k++;
  if (source[k] === '<') {
    const afterGenerics = skipBalancedGenericArgs(source, k);
    if (afterGenerics === -1) return null;
    k = afterGenerics;
    while (k < source.length && /\s/.test(source[k])) k++;
  }
  if (source[k] !== '(') return null;
  return readBalancedSlice(source, k, '(', ')');
}

/**
 * Finds the top-level JS/TS ternary `?` and its matching `:` outside quotes, template literals,
 * comments, and nested delimiters, ignoring optional chaining (`?.`) and nullish coalescing (`??`).
 */
export function findTopLevelTernary(expr: string): { qIdx: number; cIdx: number } | null {
  let depth = 0;
  let qIdx = -1;
  let ternaryDepth = 0;
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    const afterComment = skipJsComment(expr, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          i += 2;
          continue;
        }
        if (expr[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '`') {
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          i += 2;
          continue;
        }
        if (expr[i] === '$' && expr[i + 1] === '{') {
          const interp = readBalancedSlice(expr, i + 1, '{', '}');
          if (interp) {
            i = interp.endIndex;
            continue;
          }
        }
        if (expr[i] === '`') {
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
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }
    if (depth === 0) {
      if (ch === '?') {
        const next = expr[i + 1];
        const prev = expr[i - 1];
        // Ignore optional chaining `?.` and nullish coalescing `??`
        if (next === '.' || next === '?' || prev === '?') {
          i += next === '?' || next === '.' ? 2 : 1;
          continue;
        }
        if (qIdx === -1) {
          qIdx = i;
        }
        ternaryDepth++;
      } else if (ch === ':' && qIdx !== -1) {
        ternaryDepth--;
        if (ternaryDepth === 0) {
          return { qIdx, cIdx: i };
        }
      }
    }
    i++;
  }
  return null;
}

export function findTopLevelLogicalAnd(expr: string): number {
  let depth = 0;
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    const afterComment = skipJsComment(expr, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          i += 2;
          continue;
        }
        if (expr[i] === q) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '`') {
      i++;
      while (i < expr.length) {
        if (expr[i] === '\\') {
          i += 2;
          continue;
        }
        if (expr[i] === '$' && expr[i + 1] === '{') {
          const interp = readBalancedSlice(expr, i + 1, '{', '}');
          if (interp) {
            i = interp.endIndex;
            continue;
          }
        }
        if (expr[i] === '`') {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === '&' && expr[i + 1] === '&') {
      return i;
    }
    i++;
  }
  return -1;
}

const COMPARISON_COND_RE =
  /(?:===|!==|==|!=|<=|>=|\.(?:includes|startsWith|endsWith|test|match)\s*\()/;

/**
 * Masks Twig comments (`{# ... #}`) in strict O(n) linear time with equal-length
 * spaces (preserving newlines and character offsets) without regex backtracking.
 */
export function maskTwigComments(content: string): string {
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

export function findTopLevelShorthandTernary(expr: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(expr, i)) quote = null;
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
    if (depth === 0 && ch === '?') {
      const prev = expr[i - 1];
      const next = expr[i + 1];
      // Skip optional chaining (`?.`) and nullish coalescing (`??`)
      if (next === '.' || next === '?' || prev === '?') continue;
      return i;
    }
  }
  return -1;
}

export type JsScanMode = 'loose' | 'strings' | 'strict-sf';

/**
 * Unified linear-time JS/TS/Twig expression token scanner supporting:
 * - `'loose'`: extracts strings, template literals, and object key/value pairs (for build tree-shaking)
 * - `'strings'`: extracts only quoted string and template literal tokens
 * - `'strict-sf'`: extracts `SfInput` literals, arrays, and `SfDictionary` pairs without leaking bare values
 */
export function scanJsTokens(expr: string, out: Set<string>, mode: JsScanMode): void {
  const trimmed = expr.trim();
  if (!trimmed) return;

  // Process top-level comma-separated argument/item lists independently so ternaries inside
  // one argument never discard earlier arguments (e.g. `sf('btn', a === 'x' ? 'primary' : 'ghost')`)
  const commaParts = splitTopLevel(trimmed, ',');
  if (commaParts.length > 1) {
    for (const part of commaParts) {
      scanJsTokens(part, out, mode);
    }
    return;
  }

  // Skip ternary condition literals (left of `?`), scanning only consequent and alternate branches (#146)
  const ternary = findTopLevelTernary(trimmed);
  if (ternary) {
    scanJsTokens(trimmed.slice(ternary.qIdx + 1, ternary.cIdx), out, mode);
    scanJsTokens(trimmed.slice(ternary.cIdx + 1), out, mode);
    return;
  }

  // Twig shorthand ternary without `: else` (e.g. `{{ user.role == 'admin' ? 'danger' }}`)
  const shortQIdx = findTopLevelShorthandTernary(trimmed);
  if (shortQIdx > 0) {
    scanJsTokens(trimmed.slice(shortQIdx + 1), out, mode);
    return;
  }

  // Skip comparison conditions left of `&&` (e.g. `cmd.group === 'Copy' && 'accent'`)
  const andIdx = findTopLevelLogicalAnd(trimmed);
  if (andIdx > 0) {
    const lhs = trimmed.slice(0, andIdx).trim();
    const rhs = trimmed.slice(andIdx + 2).trim();
    if (COMPARISON_COND_RE.test(lhs)) {
      scanJsTokens(rhs, out, mode);
      return;
    }
  }

  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];

    const afterComment = skipJsComment(trimmed, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }

    // In strict-sf mode, skip nested non-sf helper calls like `sf.vars({ mx: '120px' })`
    if (mode === 'strict-sf' && /[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < trimmed.length && /[a-zA-Z0-9_$.]/.test(trimmed[j])) j++;
      const ident = trimmed.slice(i, j);
      const callSlice = readCallAfterOptionalGenerics(trimmed, j);
      if (callSlice) {
        if (
          ident === 'sf' ||
          ident === 'sfSlot' ||
          ident === 'sf.template' ||
          ident === 'sf.slot'
        ) {
          scanJsTokens(callSlice.content, out, 'strict-sf');
        }
        i = callSlice.endIndex;
        continue;
      }
      i = j;
      continue;
    }

    // Recurse into parenthesized groups `(cond === 'foo' ? 'a' : 'b')` so nested ternaries skip conditions
    if (ch === '(') {
      const parenSlice = readBalancedSlice(trimmed, i, '(', ')');
      if (parenSlice) {
        scanJsTokens(parenSlice.content, out, mode);
        i = parenSlice.endIndex;
        continue;
      }
    }

    // Single or double-quoted string literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let buf = '';
      i++;
      while (i < trimmed.length) {
        if (trimmed[i] === '\\') {
          buf += trimmed[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (trimmed[i] === quote) {
          i++;
          break;
        }
        buf += trimmed[i];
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
      while (i < trimmed.length) {
        if (trimmed[i] === '\\') {
          staticBuf += trimmed[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (trimmed[i] === '$' && trimmed[i + 1] === '{') {
          staticBuf += ' ';
          const interp = readBalancedSlice(trimmed, i + 1, '{', '}');
          if (interp) {
            scanJsTokens(interp.content, out, mode);
            i = interp.endIndex;
            continue;
          }
        }
        if (trimmed[i] === '`') {
          i++;
          break;
        }
        staticBuf += trimmed[i];
        i++;
      }
      for (const tok of tokenizeAttributeValue(staticBuf)) {
        out.add(tok);
      }
      continue;
    }

    // Array of SfInput in strict-sf mode: `['lg', active && 'hover:lift']`
    if (mode === 'strict-sf' && ch === '[') {
      const slice = readBalancedSlice(trimmed, i, '[', ']');
      if (slice) {
        scanJsTokens(slice.content, out, 'strict-sf');
        i = slice.endIndex;
        continue;
      }
    }

    // Object literal keys inside expressions e.g. `{ elevated: active, loading }`
    if (ch === '{' && mode !== 'strings') {
      const block = readBalancedSlice(trimmed, i, '{', '}');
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

export interface ParsedObjectEntry {
  raw: string;
  key: string | null;
  value: string;
}

export function parseObjectEntries(objBody: string): ParsedObjectEntry[] {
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

export function extractStrictSfDictionary(objBody: string, out: Set<string>): void {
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

export function extractFromJsExpression(expr: string, out: Set<string>): void {
  scanJsTokens(expr, out, 'loose');
}

const BLADE_DIRECTIVE_RE = /@(?:if|elseif|else|endif|unless|endunless)\b/;
const BLADE_DIRECTIVE_AT_RE = /^@(if|elseif|else|endif|unless|endunless)\b/;

export function hasInterpolatedTemplateSyntax(raw: string): boolean {
  return raw.includes('{') || raw.includes('<%') || BLADE_DIRECTIVE_RE.test(raw);
}

export function extractInterpolatedAttribute(
  raw: string,
  out: Set<string>,
  mode: JsScanMode,
  onTwigExpr?: (expr: string) => void
): void {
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
        let innerExpr = raw.slice(idx + 2, closeIdx);
        if (innerExpr.startsWith('-') || innerExpr.startsWith('~')) innerExpr = innerExpr.slice(1);
        if (innerExpr.endsWith('-') || innerExpr.endsWith('~')) innerExpr = innerExpr.slice(0, -1);
        if (onTwigExpr) {
          onTwigExpr(innerExpr);
        } else {
          scanJsTokens(innerExpr, out, mode);
        }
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

export function findTopLevelChar(input: string, targetChar: string, startFrom: number = 0): number {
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

export function unquoteLiteral(raw: string): string | null {
  if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
    return raw.slice(1, -1);
  }
  return null;
}

export function extractKeyValueExpr(key: string, rawVal: string, out: Set<string>): void {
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

export function extractVariantMapTokens(variantsBody: string, out: Set<string>): void {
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

export function extractObjectKeysAndValues(objBody: string, out: Set<string>): void {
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

export interface AttrRegexBundle {
  plainAttr: RegExp;
  plainAttrOpen: RegExp;
  boundAttr: RegExp;
  attrBracePrefix: RegExp;
  keyedAttrPrefix: RegExp;
  setAttrPrefix: RegExp;
  datasetAssign: RegExp | null;
}

/**
 * Linear-time scanner for plain & interpolated HTML/Twig/Blade/Svelte/JS-template attributes
 * (`data-sf="..."` / `data-sf='...'`), stepping cleanly across balanced `${...}`, `{{ ... }}`,
 * `{% ... %}`, and `{# ... #}` regions so nested matching quotes never truncate the attribute.
 */
export function forEachPlainAttrMatch(
  source: string,
  plainAttrOpen: RegExp,
  callback: (raw: string, matchIndex: number) => void
): void {
  plainAttrOpen.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = plainAttrOpen.exec(source)) !== null) {
    const quote = match[1];
    const valueStart = plainAttrOpen.lastIndex;
    let pos = valueStart;
    let end = -1;
    while (pos < source.length) {
      const ch = source[pos];
      if (ch === '\\') {
        pos += 2;
        continue;
      }
      if (ch === '$' && source[pos + 1] === '{') {
        const interp = readBalancedSlice(source, pos + 1, '{', '}');
        if (interp) {
          pos = interp.endIndex;
          continue;
        }
      }
      if (ch === '{' && source[pos + 1] === '{') {
        const closeIdx = source.indexOf('}}', pos + 2);
        if (closeIdx >= 0) {
          pos = closeIdx + 2;
          continue;
        }
      }
      if (ch === '{' && source[pos + 1] === '%') {
        const closeIdx = source.indexOf('%}', pos + 2);
        if (closeIdx >= 0) {
          pos = closeIdx + 2;
          continue;
        }
      }
      if (ch === '{' && source[pos + 1] === '#') {
        const closeIdx = source.indexOf('#}', pos + 2);
        if (closeIdx >= 0) {
          pos = closeIdx + 2;
          continue;
        }
      }
      if (ch === quote) {
        end = pos;
        break;
      }
      pos++;
    }
    if (end < 0) continue;
    plainAttrOpen.lastIndex = end + 1;
    callback(source.slice(valueStart, end), match.index);
  }
}

/** Returns true when `matchIndex` is preceded by a `case` keyword (e.g. `case 'data-sf':`). */
export function isPrecededByCaseKeyword(source: string, matchIndex: number): boolean {
  let end = matchIndex;
  while (end > 0 && /\s/.test(source[end - 1])) end--;
  if (end < 4) return false;
  if (source.slice(end - 4, end) !== 'case') return false;
  const before = source[end - 5];
  return before === undefined || !/[a-zA-Z0-9_$]/.test(before);
}

const ATTR_REGEX_CACHE = new Map<string, AttrRegexBundle>();
const MAX_ATTR_REGEX_CACHE = 32;
export const SF_CALL_PREFIX_RE =
  /\b(?:sfSlot|sf(?:\.(?:template|slot|create|set|toggle|state|stagger|dialog|toast(?:\.promise)?|tooltip))?)(?=\s*(?:<|\())/g;
export const DIRECT_SF_RE = /\b(?:sf(?:\.template)?)(?=\s*(?:<|\())/g;
export const SF_SLOT_RE = /\b(?:sfSlot|sf\.slot)(?=\s*(?:<|\())/g;
export const SF_CREATE_RE = /\bsf\.create(?=\s*(?:<|\())/g;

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
export function readJsAssignmentExpr(
  source: string,
  startIndex: number
): { expr: string; endIndex: number } {
  let i = startIndex;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    const afterComment = skipJsComment(source, i);
    if (afterComment !== -1) {
      i = afterComment;
      continue;
    }
    break;
  }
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
    if (depth === 0 && (ch === '\n' || (ch === '\r' && source[i + 1] !== '\n'))) {
      const prevTrimmed = source.slice(exprStart, i).trimEnd();
      const nextTrimmed = source.slice(i + 1).trimStart();
      const continues =
        prevTrimmed.endsWith('?') ||
        prevTrimmed.endsWith(':') ||
        prevTrimmed.endsWith('+') ||
        prevTrimmed.endsWith('~') ||
        prevTrimmed.endsWith('.') ||
        prevTrimmed.endsWith('&&') ||
        prevTrimmed.endsWith('||') ||
        prevTrimmed.endsWith('??') ||
        nextTrimmed.startsWith('?') ||
        nextTrimmed.startsWith(':') ||
        nextTrimmed.startsWith('+') ||
        nextTrimmed.startsWith('~') ||
        nextTrimmed.startsWith('&&') ||
        nextTrimmed.startsWith('||') ||
        nextTrimmed.startsWith('??') ||
        nextTrimmed.startsWith('.');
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
export function hasOpaqueDynamicSfExpr(rawExpr: string): boolean {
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

  // Known statically scanned helper calls `sf(...)` / `sfSlot(...)` / `sf.template(...)` / `sf.slot(...)`
  // with optional balanced TypeScript generic type arguments (`#149`, `#150`)
  const sfCallHead = /^(?:sfSlot|sf(?:\.(?:template|slot|set|state))?)\b/.exec(expr);
  if (sfCallHead) {
    const slice = readCallAfterOptionalGenerics(expr, sfCallHead[0].length);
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
  const ternary = findTopLevelTernary(expr);
  if (ternary) {
    return (
      hasOpaqueDynamicSfExpr(expr.slice(ternary.qIdx + 1, ternary.cIdx)) ||
      hasOpaqueDynamicSfExpr(expr.slice(ternary.cIdx + 1))
    );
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
      if (/^(?:\.filter\([^)]*\)\s*)*\.join\(\s*['"]\s*['"]\s*\)$/.test(rest)) {
        const items = splitTopLevel(arrSlice.content, ',');
        return items.some((it) => hasOpaqueDynamicSfExpr(it));
      }
    }
  }

  return true;
}

export function getAttrRegexBundle(attribute: string): AttrRegexBundle {
  const cached = ATTR_REGEX_CACHE.get(attribute);
  if (cached) return cached;
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const dsKey = attributeToDatasetKey(attribute);
  const escapedDsKey = dsKey ? dsKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
  const bundle: AttrRegexBundle = {
    plainAttr: new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'g'),
    plainAttrOpen: new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(["'])`, 'g'),
    boundAttr: new RegExp(
      `(?:v-bind:|:|\\[)${escapedAttr}\\]?\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
      'g'
    ),
    attrBracePrefix: new RegExp(`${escapedAttr}\\s*=\\s*\\{`, 'g'),
    keyedAttrPrefix: new RegExp(`['"]${escapedAttr}['"]\\s*(?:=>|:)`, 'g'),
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

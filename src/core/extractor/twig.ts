import { isEscapedAt, splitTopLevel } from '../filters.js';
import {
  extractStrictSfDictionary,
  findTopLevelChar,
  findTopLevelLogicalAnd,
  findTopLevelShorthandTernary,
  findTopLevelTernary,
  parseObjectEntries,
  readBalancedSlice,
} from './js-scan.js';
import { tokenizeAttributeValue } from './tokens.js';

const NON_TOKEN_TWIG_CALLS = new Set([
  'attributes.render',
  'attributes.without',
  'attributes.only',
  'attributes.has',
  'attributes.all',
  'attribute',
  'is_granted',
  'path',
  'url',
  'asset',
  'csrf_token',
  'trans',
  'constant',
]);

const TOKEN_CARRYING_TWIG_FILTERS = new Set(['default', 'merge']);
const SF_TWIG_HELPER_CALLS = new Set([
  'sf',
  'sf_merge',
  'sf_attrs',
  'sf.attrs',
  'sf.merge',
  'html_classes',
]);

export const TWIG_SF_MACRO_CALL_RE = /\b(?:sf_attrs|sf_merge|sf\.attrs|sf\.merge)\s*\(/g;

/**
 * Strips Twig whitespace-control markers (`-` and Twig 3 line-trim `~`) that appear
 * immediately adjacent to `{{` / `}}` or `{%` / `%}` delimiters (e.g. `{{- expr -}}`,
 * `{{~ expr ~}}`, `{%~ set x = ... ~%}`) while leaving leading spaces or unary `-1` untouched.
 */
export function stripTwigTrimMarkers(rawInner: string): string {
  let out = rawInner;
  if (out.startsWith('-') || out.startsWith('~')) {
    out = out.slice(1);
  }
  if (out.endsWith('-') || out.endsWith('~')) {
    out = out.slice(0, -1);
  }
  return out.trim();
}

function splitTopLevelOperator(input: string, op: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < input.length; i++) {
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
    if (depth === 0 && input.startsWith(op, i)) {
      // Do not split `||` when splitting single-char `|`
      if (op === '|' && (input[i + 1] === '|' || input[i - 1] === '|')) {
        continue;
      }
      parts.push(input.slice(start, i));
      i += op.length - 1;
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

/**
 * Collects same-file Twig `{% set varName = expr %}` (and simple block `{% set varName %}...{% endset %}`)
 * bindings in strict O(n) linear time so `{{ varName }}` and `{{ map[key] }}` inside `data-sf`
 * resolve their static/conditional branches cleanly without manual `safelist` entries.
 */
export function collectTwigSetBindings(source: string): Map<string, string[]> {
  const bindings = new Map<string, string[]>();
  if (!source.includes('{%')) return bindings;

  const addBinding = (name: string, expr: string) => {
    const trimmed = expr.trim();
    if (!trimmed) return;
    const list = bindings.get(name) ?? [];
    list.push(trimmed);
    bindings.set(name, list);
  };

  let cursor = source.indexOf('{%');
  while (cursor >= 0) {
    const closeIdx = source.indexOf('%}', cursor + 2);
    if (closeIdx < 0) break;
    const rawInner = source.slice(cursor + 2, closeIdx);
    const inner = stripTwigTrimMarkers(rawInner);

    if (/^set\s+/.test(inner)) {
      const rest = inner.slice(3).trim();
      const identMatch = /^([a-zA-Z_][a-zA-Z0-9_]*)/.exec(rest);
      if (identMatch) {
        const varName = identMatch[1];
        const afterIdent = rest.slice(varName.length).trimStart();
        if (afterIdent.startsWith('=')) {
          addBinding(varName, afterIdent.slice(1));
        } else if (afterIdent.length === 0) {
          // Block form `{% set varName %}...{% endset %}`
          const endTagIdx = source.indexOf('endset', closeIdx + 2);
          if (endTagIdx > closeIdx) {
            const openEndTag = source.lastIndexOf('{%', endTagIdx);
            if (openEndTag > closeIdx) {
              const body = source.slice(closeIdx + 2, openEndTag).trim();
              if (body && !body.includes('<')) {
                addBinding(varName, JSON.stringify(body));
              }
            }
          }
        }
      }
    }

    cursor = source.indexOf('{%', closeIdx + 2);
  }

  return bindings;
}

function scanHashValues(
  objBody: string,
  out: Set<string>,
  bindings?: ReadonlyMap<string, string[]>,
  visited?: Set<string>
): void {
  for (const entry of parseObjectEntries(objBody)) {
    if (entry.value) {
      scanTwigExpressionTokens(entry.value, out, bindings, visited);
    }
  }
}

/**
 * Extracts Starfall tokens from a Twig `{{ ... }}`, keyed hash value, or `sf_attrs(...)` expression:
 * - Resolves same-file `{% set %}` variables and `{ key: 'token' }[expr]` lookup maps (values only)
 * - Skips non-token Symfony/Twig helper arguments (`attributes.render('data-sf')`, `|join(' ')`, `|split(',')`)
 * - Preserves token-carrying filters (`|default('ghost')`, `|merge(['pad:4'])`)
 * - Supports conditional object maps inside `sf(...)`, `sf_merge(...)`, `sf_attrs(...)`, and `html_classes(...)`
 */
export function scanTwigExpressionTokens(
  expr: string,
  out: Set<string>,
  bindings?: ReadonlyMap<string, string[]>,
  visited: Set<string> = new Set()
): void {
  const trimmed = expr.trim();
  if (!trimmed) return;

  // 1. Top-level Twig pipe filters: `baseExpr|default('ghost')|join(' ')|trim`
  const pipeParts = splitTopLevelOperator(trimmed, '|');
  if (pipeParts.length > 1) {
    scanTwigExpressionTokens(pipeParts[0], out, bindings, visited);
    for (let idx = 1; idx < pipeParts.length; idx++) {
      const seg = pipeParts[idx].trim();
      const fnMatch = /^([a-zA-Z_][a-zA-Z0-9_.]*)\s*\(/.exec(seg);
      if (fnMatch) {
        const filterName = fnMatch[1];
        if (TOKEN_CARRYING_TWIG_FILTERS.has(filterName)) {
          const openParen = seg.indexOf('(', fnMatch[1].length);
          const slice = readBalancedSlice(seg, openParen, '(', ')');
          if (slice) {
            scanTwigExpressionTokens(slice.content, out, bindings, visited);
          }
        }
      }
    }
    return;
  }

  // 2. Top-level null-coalescing `a ?? b`
  const nullCoalParts = splitTopLevelOperator(trimmed, '??');
  if (nullCoalParts.length > 1) {
    for (const part of nullCoalParts) {
      scanTwigExpressionTokens(part, out, bindings, visited);
    }
    return;
  }

  // 3. Top-level Twig string concatenation `a ~ b` (and JS `+` concatenation)
  const tildeParts = splitTopLevelOperator(trimmed, '~');
  if (tildeParts.length > 1) {
    for (const part of tildeParts) {
      scanTwigExpressionTokens(part, out, bindings, visited);
    }
    return;
  }

  // 4. Comma-separated argument/item lists
  const commaParts = splitTopLevel(trimmed, ',');
  if (commaParts.length > 1) {
    for (const part of commaParts) {
      scanTwigExpressionTokens(part, out, bindings, visited);
    }
    return;
  }

  // 5. Full ternary `cond ? a : b` and Twig shorthand ternary `cond ? a`
  const ternary = findTopLevelTernary(trimmed);
  if (ternary) {
    scanTwigExpressionTokens(trimmed.slice(ternary.qIdx + 1, ternary.cIdx), out, bindings, visited);
    scanTwigExpressionTokens(trimmed.slice(ternary.cIdx + 1), out, bindings, visited);
    return;
  }
  const shortQIdx = findTopLevelShorthandTernary(trimmed);
  if (shortQIdx > 0) {
    scanTwigExpressionTokens(trimmed.slice(shortQIdx + 1), out, bindings, visited);
    return;
  }

  // 6. JS logical `cond && 'token'`
  const andIdx = findTopLevelLogicalAnd(trimmed);
  if (andIdx > 0) {
    scanTwigExpressionTokens(trimmed.slice(andIdx + 2), out, bindings, visited);
    return;
  }

  // 7. Unwrap outer parentheses `( ... )`
  if (trimmed.startsWith('(')) {
    const paren = readBalancedSlice(trimmed, 0, '(', ')');
    if (paren && paren.endIndex === trimmed.length) {
      scanTwigExpressionTokens(paren.content, out, bindings, visited);
      return;
    }
  }

  // 8. Array literal `['ui-btn', active ? 'primary']`
  if (trimmed.startsWith('[')) {
    const arr = readBalancedSlice(trimmed, 0, '[', ']');
    if (arr && arr.endIndex === trimmed.length) {
      for (const item of splitTopLevel(arr.content, ',')) {
        scanTwigExpressionTokens(item, out, bindings, visited);
      }
      return;
    }
  }

  // 9. Inline Twig hash lookup map `{ draft: 'ghost', published: 'success' }[status]`
  if (trimmed.startsWith('{')) {
    const brace = readBalancedSlice(trimmed, 0, '{', '}');
    if (brace) {
      const rest = trimmed.slice(brace.endIndex).trimStart();
      if (rest.startsWith('[')) {
        scanHashValues(brace.content, out, bindings, visited);
        return;
      }
      // Plain `{ ... }` inside a Twig expression (e.g. from `{% set m = { ... } %}`): scan values only
      scanHashValues(brace.content, out, bindings, visited);
      return;
    }
  }

  // 10. Single quoted string literal `'ui-card | pad:6'` or `"ui-card"`
  if ((trimmed.startsWith("'") || trimmed.startsWith('"')) && trimmed.length >= 2) {
    const q = trimmed[0];
    let i = 1;
    let buf = '';
    while (i < trimmed.length) {
      if (trimmed[i] === '\\') {
        buf += trimmed[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (trimmed[i] === q) {
        if (i === trimmed.length - 1) {
          for (const tok of tokenizeAttributeValue(buf)) {
            out.add(tok);
          }
          return;
        }
        break;
      }
      buf += trimmed[i];
      i++;
    }
  }

  // 11. Function / method call `fn(args)`
  const callMatch = /^([a-zA-Z_$][a-zA-Z0-9_$.]*)\s*\(/.exec(trimmed);
  if (callMatch) {
    const fnName = callMatch[1];
    const openParen = trimmed.indexOf('(', fnName.length);
    const callSlice = readBalancedSlice(trimmed, openParen, '(', ')');
    if (callSlice && callSlice.endIndex === trimmed.length) {
      if (NON_TOKEN_TWIG_CALLS.has(fnName)) {
        return;
      }
      if (SF_TWIG_HELPER_CALLS.has(fnName)) {
        scanSfTwigHelperArgs(fnName, callSlice.content, out, bindings, visited);
        return;
      }
      // For unknown method/function calls (e.g. `obj.render('data-sf')`), skip attribute-getter names
      if (
        fnName.endsWith('.render') ||
        fnName.endsWith('.without') ||
        fnName.endsWith('.only') ||
        fnName.endsWith('.has')
      ) {
        return;
      }
    }
  }

  // 12. Same-file `{% set %}` variable lookup (`tone` or `toneMap[status]`)
  if (bindings && bindings.size > 0 && visited.size < 4) {
    const varLookup = /^([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*\[)?/.exec(trimmed);
    if (varLookup) {
      const varName = varLookup[1];
      const rest = trimmed.slice(varName.length).trimStart();
      let isExactRef = rest.length === 0;
      let isIndexed = false;
      if (!isExactRef && rest.startsWith('[')) {
        const idxSlice = readBalancedSlice(rest, 0, '[', ']');
        if (idxSlice && idxSlice.endIndex === rest.length) {
          isExactRef = true;
          isIndexed = true;
        }
      }
      if (isExactRef && !visited.has(varName)) {
        const boundExprs = bindings.get(varName);
        if (boundExprs && boundExprs.length > 0) {
          const nextVisited = new Set(visited);
          nextVisited.add(varName);
          for (const boundExpr of boundExprs) {
            if (isIndexed && boundExpr.startsWith('{')) {
              const brace = readBalancedSlice(boundExpr, 0, '{', '}');
              if (brace) {
                scanHashValues(brace.content, out, bindings, nextVisited);
                continue;
              }
            }
            scanTwigExpressionTokens(boundExpr, out, bindings, nextVisited);
          }
          return;
        }
      }
    }
  }

  // 13. Fallback: scan any remaining string literals / parenthesized groups while skipping non-token calls
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i;
      while (j < trimmed.length && /[a-zA-Z0-9_$.]/.test(trimmed[j])) j++;
      const ident = trimmed.slice(i, j);
      let k = j;
      while (k < trimmed.length && /\s/.test(trimmed[k])) k++;
      if (trimmed[k] === '(') {
        const callSlice = readBalancedSlice(trimmed, k, '(', ')');
        if (callSlice) {
          if (SF_TWIG_HELPER_CALLS.has(ident)) {
            scanSfTwigHelperArgs(ident, callSlice.content, out, bindings, visited);
          } else if (
            !NON_TOKEN_TWIG_CALLS.has(ident) &&
            !ident.endsWith('.render') &&
            !ident.endsWith('.without') &&
            !ident.endsWith('.only') &&
            !ident.endsWith('.has')
          ) {
            scanTwigExpressionTokens(callSlice.content, out, bindings, visited);
          }
          i = callSlice.endIndex;
          continue;
        }
      }
      i = j;
      continue;
    }
    if (ch === '(') {
      const slice = readBalancedSlice(trimmed, i, '(', ')');
      if (slice) {
        scanTwigExpressionTokens(slice.content, out, bindings, visited);
        i = slice.endIndex;
        continue;
      }
    }
    if (ch === '{') {
      const brace = readBalancedSlice(trimmed, i, '{', '}');
      if (brace) {
        scanHashValues(brace.content, out, bindings, visited);
        i = brace.endIndex;
        continue;
      }
    }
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
            scanTwigExpressionTokens(interp.content, out, bindings, visited);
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
    if (ch === "'" || ch === '"') {
      const q = ch;
      let buf = '';
      i++;
      while (i < trimmed.length) {
        if (trimmed[i] === '\\') {
          buf += trimmed[i + 1] ?? '';
          i += 2;
          continue;
        }
        if (trimmed[i] === q) {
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
    i++;
  }
}

/**
 * Scans arguments of Twig `sf(...)`, `sf_merge(attributes, ...)`, `sf_attrs(attributes, ...)`,
 * and `html_classes(...)`, supporting both string/expression args and `{ primary: isPrimary }` maps.
 */
export function scanSfTwigHelperArgs(
  fnName: string,
  argsContent: string,
  out: Set<string>,
  bindings?: ReadonlyMap<string, string[]>,
  visited: Set<string> = new Set()
): void {
  const args = splitTopLevel(argsContent, ',');
  const startIdx =
    (fnName === 'sf_merge' ||
      fnName === 'sf_attrs' ||
      fnName === 'sf.attrs' ||
      fnName === 'sf.merge') &&
    args.length > 1 &&
    /^[a-zA-Z_][a-zA-Z0-9_.]*$/.test(args[0].trim())
      ? 1
      : 0;

  for (let idx = startIdx; idx < args.length; idx++) {
    const arg = args[idx].trim();
    if (!arg) continue;
    if (arg.startsWith('{') && arg.endsWith('}')) {
      const brace = readBalancedSlice(arg, 0, '{', '}');
      if (brace && brace.endIndex === arg.length) {
        extractStrictSfDictionary(brace.content, out);
        continue;
      }
    }
    scanTwigExpressionTokens(arg, out, bindings, visited);
  }
}

/**
 * Extracts CSS class names from Twig `html_classes('base', { active: isActive, 'is-open': open })`
 * arguments (including unquoted conditional map keys) for `lint.unusedCssSelectors`.
 */
export function extractTwigHtmlClasses(
  argsContent: string,
  addClassTokens: (raw: string) => void
): void {
  for (const rawArg of splitTopLevel(argsContent, ',')) {
    const arg = rawArg.trim();
    if (!arg) continue;
    if (arg.startsWith('{') && arg.endsWith('}')) {
      const brace = readBalancedSlice(arg, 0, '{', '}');
      if (brace && brace.endIndex === arg.length) {
        for (const entry of parseObjectEntries(brace.content)) {
          if (
            entry.key &&
            entry.value !== 'false' &&
            entry.value !== 'null' &&
            entry.value !== 'undefined'
          ) {
            addClassTokens(entry.key);
          }
        }
        continue;
      }
    }
    if ((arg.startsWith("'") || arg.startsWith('"')) && arg.length >= 2 && arg.endsWith(arg[0])) {
      addClassTokens(arg.slice(1, -1));
      continue;
    }
    const colon = findTopLevelChar(arg, ':');
    const q = findTopLevelChar(arg, '?');
    if (q > 0 && colon > q) {
      extractTwigHtmlClasses(arg.slice(q + 1, colon), addClassTokens);
      extractTwigHtmlClasses(arg.slice(colon + 1), addClassTokens);
    } else if (q > 0) {
      extractTwigHtmlClasses(arg.slice(q + 1), addClassTokens);
    }
  }
}

/**
 * Collects identifier names from `expressions` that match same-file Twig `{% set %}` bindings
 * (following transitive `{% set a = b %}` references up to depth 4) so `starfall refactor rename`
 * updates only `{% set %}` variables actually used for `data-sf` / `data-sf-slot` styling.
 */
export function resolveReferencedTwigSetVars(
  expressions: readonly string[],
  bindings: ReadonlyMap<string, string[]>
): Set<string> {
  const referenced = new Set<string>();
  if (bindings.size === 0 || expressions.length === 0) return referenced;

  const queue: Array<{ expr: string; depth: number }> = expressions.map((expr) => ({
    expr,
    depth: 0,
  }));

  while (queue.length > 0) {
    const { expr, depth } = queue.shift()!;
    if (depth > 4) continue;
    // Strip quoted string literals before collecting identifier tokens so token names inside strings are ignored
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (ch === "'" || ch === '"' || ch === '`') {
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
      if (/[a-zA-Z_]/.test(ch)) {
        const prev = i > 0 ? expr[i - 1] : '';
        let j = i + 1;
        while (j < expr.length && /[a-zA-Z0-9_]/.test(expr[j])) j++;
        const ident = expr.slice(i, j);
        // Skip member properties like `obj.tone`
        if (prev !== '.' && bindings.has(ident) && !referenced.has(ident)) {
          referenced.add(ident);
          for (const boundExpr of bindings.get(ident) ?? []) {
            queue.push({ expr: boundExpr, depth: depth + 1 });
          }
        }
        i = j;
        continue;
      }
      i++;
    }
  }

  return referenced;
}

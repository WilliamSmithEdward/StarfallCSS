import { isEscapedAt, splitTopLevel } from './filters.js';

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

const GROUPED_MODIFIER_RE = /^(!?(?:@?[a-zA-Z0-9_-]+:)+|!)\(([\s\S]+)\)$/;

/**
 * Returns true when `token` uses grouped modifier shorthand, such as
 * `hover:(lift border:primary/60)` or `@md:(row between pad:6)`.
 */
export function isGroupedModifierToken(token: string): boolean {
  return GROUPED_MODIFIER_RE.test(token.trim());
}

/**
 * Expands a grouped modifier token like `hover:(lift ring:accent)` or nested
 * `@md:(row hover:(lift ring:accent))` into flat atomic Starfall utility tokens.
 */
export function expandGroupedTokens(rawToken: string): string[] {
  const trimmed = rawToken.trim();
  const match = trimmed.match(GROUPED_MODIFIER_RE);
  if (!match) return [trimmed];

  const prefix = match[1];
  const innerRaw = match[2].replace(/,/g, ' ');
  const innerTokens = tokenizeAttributeValue(innerRaw);
  const out: string[] = [];
  for (const sub of innerTokens) {
    for (const expandedSub of expandGroupedTokens(sub)) {
      out.push(`${prefix}${expandedSub}`);
    }
  }
  return out;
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

    // Skip JS line comments `// ...` and block comments `/* ... */`
    if (ch === '/' && source[i + 1] === '/') {
      const nl = source.indexOf('\n', i + 2);
      i = nl === -1 ? source.length : nl + 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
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

    // Skip JS line comments `// ...` and block comments `/* ... */`
    if (ch === '/' && expr[i + 1] === '/') {
      const nl = expr.indexOf('\n', i + 2);
      i = nl === -1 ? expr.length : nl + 1;
      continue;
    }
    if (ch === '/' && expr[i + 1] === '*') {
      const end = expr.indexOf('*/', i + 2);
      i = end === -1 ? expr.length : end + 2;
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

function extractStrictSfDictionary(objBody: string, out: Set<string>): void {
  for (const entry of splitTopLevel(objBody, ',')) {
    const trimmed = entry.trim();
    if (!trimmed || trimmed.startsWith('...')) continue;
    const colonIdx = findTopLevelChar(trimmed, ':');
    if (colonIdx === -1) {
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(trimmed)) {
        out.add(trimmed);
      }
      continue;
    }
    const rawKey = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();
    if (!rawVal) continue;
    const cleanKey = (unquoteLiteral(rawKey) ?? rawKey).trim();
    if (!cleanKey) continue;

    if (cleanKey.includes(':') || /\s/.test(cleanKey) || cleanKey.startsWith('[')) {
      if (rawVal !== 'false' && rawVal !== 'null' && rawVal !== 'undefined') {
        for (const tok of tokenizeAttributeValue(cleanKey)) {
          out.add(tok);
        }
      }
    } else if (/^[!@$a-zA-Z_-][a-zA-Z0-9_.-]*$/.test(cleanKey)) {
      extractKeyValueExpr(cleanKey, rawVal, out);
    }
  }
}

function extractFromJsExpression(expr: string, out: Set<string>): void {
  scanJsTokens(expr, out, 'loose');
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
    if (raw[idx] === '<' && raw[idx + 1] === '%') {
      const closeIdx = raw.indexOf('%>', idx + 2);
      if (closeIdx !== -1) {
        staticBuf += ' ';
        scanJsTokens(raw.slice(idx + 2, closeIdx), out, mode);
        idx = closeIdx + 2;
        continue;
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
  if (
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith('"') && raw.endsWith('"'))
  ) {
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
  if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(key) && val !== 'false' && val !== 'null' && val !== 'undefined') {
    out.add(key);
  }
}

function extractVariantMapTokens(variantsBody: string, out: Set<string>): void {
  // Extract all string literals inside variants (array items, string shorthands, object-map values)
  extractFromJsExpression(variantsBody, out);

  // Also extract boolean shorthand keys: `variants: { pill: true, glass: true }`
  for (const entry of splitTopLevel(variantsBody, ',')) {
    const trimmed = entry.trim();
    const colonIdx = findTopLevelChar(trimmed, ':');
    if (colonIdx === -1) continue;
    const rawKey = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();
    const cleanKey = (unquoteLiteral(rawKey) ?? rawKey).trim();
    if (rawVal === 'true' && cleanKey) {
      for (const tok of tokenizeAttributeValue(cleanKey)) {
        out.add(tok);
      }
    }
  }
}

function extractObjectKeysAndValues(objBody: string, out: Set<string>): void {
  const entries = splitTopLevel(objBody, ',');
  for (const entry of entries) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('...')) {
      extractFromJsExpression(trimmed.slice(3), out);
      continue;
    }

    const colonIdx = findTopLevelChar(trimmed, ':');
    if (colonIdx === -1) {
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(trimmed)) {
        out.add(trimmed);
      }
      continue;
    }

    const rawKey = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();
    if (!rawVal) continue;

    const cleanKey = (unquoteLiteral(rawKey) ?? rawKey).trim();

    // `sf.create()` recipe configuration blocks:
    if (cleanKey === 'variants' && rawVal.startsWith('{') && rawVal.endsWith('}')) {
      extractVariantMapTokens(rawVal.slice(1, -1), out);
      continue;
    }
    if (
      (cleanKey === 'defaults' || cleanKey === 'when') &&
      rawVal.startsWith('{') &&
      rawVal.endsWith('}')
    ) {
      continue;
    }

    // Extract quoted keys, standalone strings, and nested objects/arrays
    extractFromJsExpression(trimmed, out);

    if (rawVal.startsWith('{') || rawVal.startsWith('[{')) {
      continue;
    }

    if (/^[!@$a-zA-Z_-][a-zA-Z0-9_.:-]*$/.test(cleanKey)) {
      extractKeyValueExpr(cleanKey, rawVal, out);
    }
  }
}

interface AttrRegexBundle {
  plainAttr: RegExp;
  boundAttr: RegExp;
  attrBracePrefix: RegExp;
  setAttrPrefix: RegExp;
}

const ATTR_REGEX_CACHE = new Map<string, AttrRegexBundle>();
const MAX_ATTR_REGEX_CACHE = 32;
const SF_CALL_PREFIX_RE =
  /\bsf(?:\.(?:create|set|toggle|state|stagger|dialog|toast(?:\.promise)?|tooltip))?\s*\(/g;
const DIRECT_SF_RE = /\bsf\s*\(/g;
const SF_CREATE_RE = /\bsf\.create\s*\(/g;

function getAttrRegexBundle(attribute: string): AttrRegexBundle {
  const cached = ATTR_REGEX_CACHE.get(attribute);
  if (cached) return cached;
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bundle: AttrRegexBundle = {
    plainAttr: new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'g'),
    boundAttr: new RegExp(
      `(?:v-bind:|:|\\[)${escapedAttr}\\]?\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
      'g'
    ),
    attrBracePrefix: new RegExp(`${escapedAttr}\\s*=\\s*\\{`, 'g'),
    setAttrPrefix: new RegExp(`\\.setAttribute\\s*\\(\\s*['"]${escapedAttr}['"]\\s*,`, 'g'),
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
  const { plainAttr, boundAttr, attrBracePrefix, setAttrPrefix } = getAttrRegexBundle(attribute);

  // 1a. Plain HTML / Twig / Svelte / JS-template-literal string attributes:
  //     Handles both static `data-sf="btn primary"` and interpolated
  //     HTML strings like `data-sf="row ${active ? 'bg:primary/18' : 'bg:transparent'}"`
  plainAttr.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = plainAttr.exec(content)) !== null) {
    const raw = match[1] ?? match[2] ?? '';
    if (raw.includes('{') || raw.includes('<%')) {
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

  return tokens;
}

export interface ExtractedCheckSpan {
  /** Attribute or space-joined token list extracted at `offset`. */
  attrValue: string;
  /** Character index in `content` where this span starts. */
  offset: number;
  /** True only for plain static `data-sf="..."` / `data-sf='...'` attributes. */
  isStaticAttribute: boolean;
}

function extractStrictVariantMapTokens(variantsBody: string, out: Set<string>): void {
  for (const entry of splitTopLevel(variantsBody, ',')) {
    const trimmed = entry.trim();
    const colonIdx = findTopLevelChar(trimmed, ':');
    if (colonIdx === -1) continue;
    const rawKey = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();
    const cleanKey = (unquoteLiteral(rawKey) ?? rawKey).trim();

    if (rawVal === 'true' && cleanKey) {
      for (const tok of tokenizeAttributeValue(cleanKey)) {
        out.add(tok);
      }
    } else if (rawVal.startsWith('{') && rawVal.endsWith('}')) {
      for (const sub of splitTopLevel(rawVal.slice(1, -1), ',')) {
        const subTrim = sub.trim();
        const subColon = findTopLevelChar(subTrim, ':');
        if (subColon > -1) {
          scanJsTokens(subTrim.slice(subColon + 1), out, 'strings');
        }
      }
    } else {
      scanJsTokens(rawVal, out, 'strings');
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

  for (const entry of splitTopLevel(cfgRaw.slice(1, -1), ',')) {
    const trimmed = entry.trim();
    const colonIdx = findTopLevelChar(trimmed, ':');
    if (colonIdx === -1) continue;
    const rawKey = trimmed.slice(0, colonIdx).trim();
    const rawVal = trimmed.slice(colonIdx + 1).trim();
    const cleanKey = (unquoteLiteral(rawKey) ?? rawKey).trim();

    if (cleanKey === 'variants' && rawVal.startsWith('{') && rawVal.endsWith('}')) {
      extractStrictVariantMapTokens(rawVal.slice(1, -1), out);
    } else if (cleanKey === 'compound' && rawVal.startsWith('[') && rawVal.endsWith(']')) {
      for (const ruleEntry of splitTopLevel(rawVal.slice(1, -1), ',')) {
        const ruleTrimmed = ruleEntry.trim();
        if (!ruleTrimmed.startsWith('{') || !ruleTrimmed.endsWith('}')) continue;
        for (const propEntry of splitTopLevel(ruleTrimmed.slice(1, -1), ',')) {
          const pTrim = propEntry.trim();
          const pColon = findTopLevelChar(pTrim, ':');
          if (pColon === -1) continue;
          const pKey = (
            unquoteLiteral(pTrim.slice(0, pColon).trim()) ?? pTrim.slice(0, pColon)
          ).trim();
          if (pKey === 'apply') {
            scanJsTokens(pTrim.slice(pColon + 1), out, 'strict-sf');
          }
        }
      }
    }
  }
}

/**
 * Extracts checkable `data-sf` spans (including static attributes, interpolated HTML/Twig/Svelte
 * attributes, JSX `data-sf={...}`, Vue `:data-sf="..."`, direct `sf(...)` calls, and `sf.create(...)`
 * recipes) with character offsets for line-accurate `starfall check` diagnostics.
 */
export function extractCheckableSpans(
  content: string,
  attribute: string = 'data-sf'
): ExtractedCheckSpan[] {
  const spans: ExtractedCheckSpan[] = [];
  const { plainAttr, boundAttr, attrBracePrefix } = getAttrRegexBundle(attribute);

  // 1. Plain & interpolated HTML / Twig / Svelte string attributes
  plainAttr.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = plainAttr.exec(content)) !== null) {
    const raw = match[1] ?? match[2] ?? '';
    if (raw.includes('{') || raw.includes('<%')) {
      const subTokens = new Set<string>();
      extractInterpolatedAttribute(raw, subTokens, 'strings');
      if (subTokens.size > 0) {
        spans.push({
          attrValue: [...subTokens].join(' '),
          offset: match.index,
          isStaticAttribute: false,
        });
      }
    } else {
      spans.push({
        attrValue: raw,
        offset: match.index,
        isStaticAttribute: true,
      });
    }
  }

  // 2. Vue / Angular bound attributes `:data-sf="..."` (extract string literals / recipe override args; `sf(...)` calls are handled in step 4)
  boundAttr.lastIndex = 0;
  while ((match = boundAttr.exec(content)) !== null) {
    const expr = match[1] ?? match[2] ?? '';
    const subTokens = new Set<string>();
    extractBoundAttributeExprTokens(expr, subTokens);
    if (subTokens.size > 0) {
      spans.push({
        attrValue: [...subTokens].join(' '),
        offset: match.index,
        isStaticAttribute: false,
      });
    }
  }

  // 3. JSX / Svelte curly expression attributes `data-sf={...}`
  attrBracePrefix.lastIndex = 0;
  while ((match = attrBracePrefix.exec(content)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openBraceIdx, '{', '}');
    if (slice) {
      const subTokens = new Set<string>();
      extractBoundAttributeExprTokens(slice.content, subTokens);
      if (subTokens.size > 0) {
        spans.push({
          attrValue: [...subTokens].join(' '),
          offset: match.index,
          isStaticAttribute: false,
        });
      }
    }
  }

  // 4. Direct `sf(...)` helper calls (excluding member calls like `obj.sf(...)` or `sf.toast(...)`)
  DIRECT_SF_RE.lastIndex = 0;
  while ((match = DIRECT_SF_RE.exec(content)) !== null) {
    if (match.index > 0 && content[match.index - 1] === '.') continue;
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openParenIdx, '(', ')');
    if (slice) {
      const subTokens = new Set<string>();
      scanJsTokens(slice.content, subTokens, 'strict-sf');
      if (subTokens.size > 0) {
        spans.push({
          attrValue: [...subTokens].join(' '),
          offset: match.index,
          isStaticAttribute: false,
        });
      }
    }
  }

  // 5. Typed `sf.create('base', { variants, compound })` recipes
  SF_CREATE_RE.lastIndex = 0;
  while ((match = SF_CREATE_RE.exec(content)) !== null) {
    const openParenIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(content, openParenIdx, '(', ')');
    if (slice) {
      const subTokens = new Set<string>();
      extractSfCreateRecipeTokens(slice.content, subTokens);
      if (subTokens.size > 0) {
        spans.push({
          attrValue: [...subTokens].join(' '),
          offset: match.index,
          isStaticAttribute: false,
        });
      }
    }
  }

  spans.sort((a, b) => a.offset - b.offset);
  return spans;
}

import { isEscapedAt } from '../filters.js';
import { LOGICAL_PROPERTY_SUGGESTIONS, type BlockScopeFrame } from './shared.js';

export interface SimplifiedColorPipe {
  expr: string;
  kind: 'alpha' | 'darken' | 'lighten' | 'mix';
}

function formatPipePct(num: number): string {
  const rounded = Math.round(num * 100) / 100;
  return `${rounded}%`;
}

function parsePercentToken(tok: string): number | null {
  if (!tok.endsWith('%')) return null;
  const numStr = tok.slice(0, -1);
  if (!/^\d+(?:\.\d+)?$/.test(numStr)) return null;
  const pct = Number(numStr);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return pct;
}

function parseColorMixOperand(raw: string): { color: string; pct?: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Split top-level whitespace parts (respecting parentheses like `var(--sf-color-primary)`)
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if ((ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') && depth === 0) {
      if (cur) {
        parts.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur) parts.push(cur);

  if (parts.length === 1) {
    return { color: parts[0] };
  }
  if (parts.length === 2) {
    const pctRight = parsePercentToken(parts[1]);
    if (pctRight !== null) return { color: parts[0], pct: pctRight };
    const pctLeft = parsePercentToken(parts[0]);
    if (pctLeft !== null) return { color: parts[1], pct: pctLeft };
  }
  return null;
}

function normalizeColorMixTokenRef(rawColor: string): string | null {
  if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(rawColor)) return rawColor;
  const varMatch = /^var\(\s*--sf-color-([a-zA-Z0-9_-]+)\s*\)$/.exec(rawColor);
  if (varMatch) return `$color.${varMatch[1]}`;
  return null;
}

function isBlackKeywordOrHex(raw: string): boolean {
  const lower = raw.toLowerCase();
  return lower === 'black' || lower === '#000' || lower === '#000000';
}

function isWhiteKeywordOrHex(raw: string): boolean {
  const lower = raw.toLowerCase();
  return lower === 'white' || lower === '#fff' || lower === '#ffffff';
}

function resolvePairMixWeights(p1?: number, p2?: number): { w1: number; w2: number } | null {
  if (p1 !== undefined && p2 !== undefined) {
    if (Math.abs(p1 + p2 - 100) > 0.01) return null;
    return { w1: p1, w2: p2 };
  }
  if (p1 !== undefined) return { w1: p1, w2: 100 - p1 };
  if (p2 !== undefined) return { w1: 100 - p2, w2: p2 };
  return { w1: 50, w2: 50 };
}

export function simplifyColorMixToPipe(
  callText: string,
  alphaOnly: boolean = false
): SimplifiedColorPipe | null {
  const lower = callText.toLowerCase();
  if (!lower.startsWith('color-mix(') || !callText.endsWith(')')) return null;
  const inner = callText.slice('color-mix('.length, -1).trim();
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur.trim());
  if (parts.length !== 3) return null;

  const space = parts[0].toLowerCase().replace(/\s+/g, ' ');
  if (space !== 'in srgb' && space !== 'in oklab' && space !== 'in oklch') return null;

  const op1 = parseColorMixOperand(parts[1]);
  const op2 = parseColorMixOperand(parts[2]);
  if (!op1 || !op2) return null;

  const weights = resolvePairMixWeights(op1.pct, op2.pct);
  if (!weights) return null;

  const tok1 = normalizeColorMixTokenRef(op1.color);
  const tok2 = normalizeColorMixTokenRef(op2.color);

  // 1. Alpha (`transparent` paired with a Starfall color token)
  if (tok1 && op2.color.toLowerCase() === 'transparent') {
    return { expr: `${tok1} | alpha(${formatPipePct(weights.w1)})`, kind: 'alpha' };
  }
  if (tok2 && op1.color.toLowerCase() === 'transparent') {
    return { expr: `${tok2} | alpha(${formatPipePct(weights.w2)})`, kind: 'alpha' };
  }

  if (alphaOnly) return null;

  // 2. Darken (`black` / `#000` paired with a Starfall color token)
  if (tok1 && isBlackKeywordOrHex(op2.color)) {
    return { expr: `${tok1} | darken(${formatPipePct(weights.w2)})`, kind: 'darken' };
  }
  if (tok2 && isBlackKeywordOrHex(op1.color)) {
    return { expr: `${tok2} | darken(${formatPipePct(weights.w1)})`, kind: 'darken' };
  }

  // 3. Lighten (`white` / `#fff` paired with a Starfall color token)
  if (tok1 && isWhiteKeywordOrHex(op2.color)) {
    return { expr: `${tok1} | lighten(${formatPipePct(weights.w2)})`, kind: 'lighten' };
  }
  if (tok2 && isWhiteKeywordOrHex(op1.color)) {
    return { expr: `${tok2} | lighten(${formatPipePct(weights.w1)})`, kind: 'lighten' };
  }

  // 4. Mix (two Starfall color tokens)
  if (tok1 && tok2) {
    if (op1.pct !== undefined && op2.pct === undefined) {
      return { expr: `${tok2} | mix(${tok1}, ${formatPipePct(op1.pct)})`, kind: 'mix' };
    }
    return { expr: `${tok1} | mix(${tok2}, ${formatPipePct(weights.w2)})`, kind: 'mix' };
  }

  return null;
}

/**
 * Safely rewrites verbose `color-mix(in srgb|oklab|oklch, ...)` expressions into Starfall
 * color pipes (`alpha()`, `darken()`, `lighten()`, `mix()`) outside comments and strings (`#123`).
 * Automatically parenthesizes expressions inside nested function calls or compound values with trailing tokens.
 */
export function rewriteColorMixToPipe(
  source: string,
  options: { alphaOnly?: boolean } = {}
): {
  output: string;
  replacedCount: number;
} {
  const alphaOnly = options.alphaOnly === true;
  let out = '';
  let i = 0;
  let quote: '"' | "'" | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  let outerParenDepth = 0;
  let replacedCount = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (quote) {
      out += ch;
      if (ch === quote && !isEscapedAt(source, i)) quote = null;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '/*';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '/' && source[i - 1] !== ':' && source[i - 1] !== '(') {
      inLineComment = true;
      out += '//';
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    if ((ch === 'c' || ch === 'C') && source.slice(i, i + 10).toLowerCase() === 'color-mix(') {
      let depth = 1;
      let k = i + 10;
      while (k < source.length && depth > 0) {
        if (source[k] === '(') depth++;
        else if (source[k] === ')') depth--;
        k++;
      }
      if (depth === 0) {
        const callText = source.slice(i, k);
        const simplified = simplifyColorMixToPipe(callText, alphaOnly);
        if (simplified) {
          let look = k;
          while (look < source.length && (source[look] === ' ' || source[look] === '\t')) look++;
          const nextNonWs = source[look];
          const needsParens =
            outerParenDepth > 0 ||
            (nextNonWs !== undefined &&
              nextNonWs !== ';' &&
              nextNonWs !== '}' &&
              nextNonWs !== '\n' &&
              nextNonWs !== '\r');
          out += needsParens ? `(${simplified.expr})` : simplified.expr;
          replacedCount++;
          i = k;
          continue;
        }
      }
    }

    if (ch === '(') outerParenDepth++;
    else if (ch === ')') outerParenDepth = Math.max(0, outerParenDepth - 1);

    out += ch;
    i++;
  }

  return { output: replacedCount > 0 ? out : source, replacedCount };
}

/**
 * Safely rewrites verbose `color-mix(in srgb|oklab, $color.<token> <N>%, transparent)`
 * expressions into `$color.<token> | alpha(<N>%)` outside comments and strings (`#117`).
 */
export function rewriteColorMixAlphaToPipe(source: string): {
  output: string;
  replacedCount: number;
} {
  return rewriteColorMixToPipe(source, { alphaOnly: true });
}

export const PHYSICAL_APPLY_UTILITY_MAP: Record<string, string> = {
  'pl:': 'ps:',
  'pr:': 'pe:',
  'ml:': 'ms:',
  'mr:': 'me:',
  'left:': 'start:',
  'right:': 'end:',
  'border-l': 'border-s',
  'border-r': 'border-e',
  'radius-l:': 'radius-s:',
  'radius-r:': 'radius-e:',
  'text:left': 'text:start',
  'text:right': 'text:end',
};

/**
 * Safely rewrites physical directional CSS properties (`margin-left`, `padding-right`,
 * `border-left`, `left`, `right`, `text-align: left|right`, and physical `@apply` utilities)
 * to CSS Logical Properties outside `@theme`, `@interface`, and `@rtl`/`@ltr` scopes (`#124`).
 */
export function rewritePhysicalToLogicalProperties(
  source: string,
  options: { includeUtilities?: boolean } = {}
): { output: string; replacedCount: number } {
  const includeUtilities = options.includeUtilities === true;
  const scopeStack: BlockScopeFrame[] = [];
  let out = '';
  let curStmt = '';
  let quote: '"' | "'" | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  let parenDepth = 0;
  let replacedCount = 0;

  const inTheme = () => scopeStack.some((f) => f.isTheme);
  const inInterface = () => scopeStack.some((f) => f.isInterface);
  const inTemplateOrMacro = () => scopeStack.some((f) => f.isTemplateOrMacro);
  const inDirectional = () => scopeStack.some((f) => f.isDirectionalScope);

  const transformStatement = (rawStmt: string): string => {
    if (inTheme() || inInterface() || inDirectional()) return rawStmt;
    if (!inTemplateOrMacro() && !includeUtilities) return rawStmt;

    const leadLen = rawStmt.length - rawStmt.trimStart().length;
    const lead = rawStmt.slice(0, leadLen);
    const trimmed = rawStmt.slice(leadLen);
    if (!trimmed) return rawStmt;

    if (trimmed.startsWith('@apply ')) {
      const rest = trimmed.slice('@apply '.length);
      let changed = false;
      const rewritten = rest.replace(/\S+/g, (tok) => {
        for (const [phys, log] of Object.entries(PHYSICAL_APPLY_UTILITY_MAP)) {
          if (
            tok === phys ||
            (phys.endsWith(':') && tok.startsWith(phys)) ||
            (phys.startsWith('border-') && (tok === phys || tok.startsWith(`${phys}:`)))
          ) {
            changed = true;
            replacedCount++;
            return tok.startsWith(phys) ? `${log}${tok.slice(phys.length)}` : log;
          }
        }
        return tok;
      });
      return changed ? `${lead}@apply ${rewritten}` : rawStmt;
    }

    if (trimmed.startsWith('@')) return rawStmt;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) return rawStmt;
    const propRaw = trimmed.slice(0, colonIdx);
    const propLower = propRaw.trim().toLowerCase();
    const afterColon = trimmed.slice(colonIdx + 1);

    if (Object.hasOwn(LOGICAL_PROPERTY_SUGGESTIONS, propLower)) {
      const logicalProp = LOGICAL_PROPERTY_SUGGESTIONS[propLower];
      const propTrail = propRaw.slice(propRaw.trimEnd().length);
      replacedCount++;
      return `${lead}${logicalProp}${propTrail}:${afterColon}`;
    }

    if (propLower === 'text-align' || propLower === 'float' || propLower === 'clear') {
      const valLeadLen = afterColon.length - afterColon.trimStart().length;
      const valTrailLen = afterColon.length - afterColon.trimEnd().length;
      const valCore = afterColon.trim();
      const valLower = valCore.toLowerCase();
      if (valLower === 'left' || valLower === 'right') {
        const logicalVal =
          propLower === 'text-align'
            ? valLower === 'left'
              ? 'start'
              : 'end'
            : valLower === 'left'
              ? 'inline-start'
              : 'inline-end';
        replacedCount++;
        const vLead = afterColon.slice(0, valLeadLen);
        const vTrail = valTrailLen > 0 ? afterColon.slice(afterColon.length - valTrailLen) : '';
        return `${lead}${propRaw}:${vLead}${logicalVal}${vTrail}`;
      }
    }

    return rawStmt;
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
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
      curStmt += ch;
      if (ch === quote && !isEscapedAt(source, i)) quote = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      if (curStmt) {
        out += curStmt;
        curStmt = '';
      }
      inBlockComment = true;
      out += '/*';
      i++;
      continue;
    }
    if (ch === '/' && next === '/' && source[i - 1] !== ':' && source[i - 1] !== '(') {
      if (curStmt) {
        out += curStmt;
        curStmt = '';
      }
      inLineComment = true;
      out += '//';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      curStmt += ch;
      continue;
    }
    if (ch === '#' && next === '{') {
      let d = 1;
      curStmt += '#{';
      i += 2;
      while (i < source.length && d > 0) {
        curStmt += source[i];
        if (source[i] === '{') d++;
        else if (source[i] === '}') d--;
        i++;
      }
      i--;
      continue;
    }
    if (ch === '(' || ch === '[') {
      parenDepth++;
      curStmt += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      curStmt += ch;
      continue;
    }
    if (parenDepth === 0 && ch === '{') {
      const header = curStmt.trim();
      const lowerHeader = header.toLowerCase();
      scopeStack.push({
        header,
        isTheme: lowerHeader === '@theme' || lowerHeader.startsWith('@theme '),
        isInterface: lowerHeader.startsWith('@interface '),
        isTemplateOrMacro:
          lowerHeader.startsWith('@template ') ||
          lowerHeader.startsWith('@abstract template ') ||
          lowerHeader.startsWith('@blueprint ') ||
          lowerHeader.startsWith('@macro '),
        isDirectionalScope:
          lowerHeader === '@rtl' ||
          lowerHeader === '@ltr' ||
          lowerHeader.includes('[dir="rtl"]') ||
          lowerHeader.includes('[dir="ltr"]') ||
          lowerHeader.includes(':dir(rtl)') ||
          lowerHeader.includes(':dir(ltr)'),
      });
      out += curStmt + '{';
      curStmt = '';
      continue;
    }
    if (parenDepth === 0 && ch === '}') {
      if (curStmt) {
        out += transformStatement(curStmt);
        curStmt = '';
      }
      scopeStack.pop();
      out += '}';
      continue;
    }
    if (parenDepth === 0 && ch === ';') {
      out += transformStatement(curStmt) + ';';
      curStmt = '';
      continue;
    }
    curStmt += ch;
  }

  if (curStmt) {
    out += curStmt;
  }

  return { output: replacedCount > 0 ? out : source, replacedCount };
}

import { DEFAULT_THEME_LIGHT, suggestClosest, tokenToCssVar, tokenToCssVarName } from './theme.js';

export type ParamScope = Record<string, string>;

interface ParsedFilter {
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

function normalizePercent(raw: string): string {
  const trimmed = raw.trim();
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

function parseFilterCall(raw: string): ParsedFilter {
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
 * Replaces `$`-prefixed matches outside quoted CSS strings in linear time.
 */
function replaceOutsideStrings(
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
      const m = pattern.exec(segment.slice(i));
      if (m) {
        result += replacer(m);
        i += m[0].length;
        continue;
      }
    }

    result += ch;
    i += 1;
  }

  return result;
}

const DYNAMIC_LOOKUP_RE = /^\$(color|space|radius|shadow|font|text|ease)\([ \t]*([a-zA-Z0-9_.-]+)[ \t]*\)/;
const DOTTED_TOKEN_RE = /^\$([a-zA-Z_][a-zA-Z0-9_.-]*)/;

/**
 * Resolves token references (`$color.primary`, `$space(pad)`, `$size`) inside an atomic CSS fragment.
 */
function resolveTokensInSegment(
  segment: string,
  params: ParamScope,
  onDiagnostic?: (msg: string) => void,
  activeParams: Set<string> = new Set()
): string {
  // 1. Dynamic lookup functions like $space(pad), $radius(r), $color(tone) (skipping quoted CSS strings)
  let out = replaceOutsideStrings(
    segment,
    DYNAMIC_LOOKUP_RE,
    (m) => {
      const group = m[1];
      const argName = m[2];
      const cleanArg = argName.replace(/^\$/, '');
      const bound = params[cleanArg] ?? cleanArg;
      // If bound value is already a CSS length, hex color, or var(), use it directly
      if (
        bound.startsWith('#') ||
        bound.startsWith('var(') ||
        bound.startsWith('rgb') ||
        bound.startsWith('hsl') ||
        bound.startsWith('oklch') ||
        bound.startsWith('color-mix(') ||
        /^-?\d+(\.\d+)?(px|rem|em|%|vh|vw|dvh|ch|deg|ms|s)$/.test(bound)
      ) {
        return bound;
      }
      if (bound.startsWith('$')) {
        if (activeParams.has(cleanArg)) {
          return tokenToCssVar(`${group}.${cleanArg}`);
        }
        const nextActive = new Set(activeParams);
        nextActive.add(cleanArg);
        return resolveTokensInSegment(bound, params, onDiagnostic, nextActive);
      }
      return tokenToCssVar(`${group}.${bound}`);
    }
  );

  // 2. Dotted theme tokens or parameter variables: $color.primary, $space.2.5, $pad (skipping quoted CSS strings)
  out = replaceOutsideStrings(
    out,
    DOTTED_TOKEN_RE,
    (m) => {
      const rawPath = m[1];
      // Clean trailing dot if any
      const path = rawPath.replace(/\.$/, '');
      if (Object.prototype.hasOwnProperty.call(params, path) && !activeParams.has(path)) {
        const paramVal = params[path];
        // Prevent direct and mutual parameter recursion
        if (paramVal !== `$${path}`) {
          const nextActive = new Set(activeParams);
          nextActive.add(path);
          return evaluateValueExpression(paramVal, params, onDiagnostic, nextActive);
        }
      }
      return tokenToCssVar(path);
    }
  );

  return out;
}

function parseLengthToRem(val: string): number | null {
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
    const mapped = DEFAULT_THEME_LIGHT[rawKey];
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
    interceptRem === 0
      ? `${slopeVw}vw`
      : `${interceptRem}rem ${sign} ${Math.abs(slopeVw)}vw`;

  return `clamp(${minExpr}, ${preferred}, ${maxExpr})`;
}

const KNOWN_PIPE_FILTERS = [
  'alpha',
  'opacity',
  'lighten',
  'tint',
  'darken',
  'shade',
  'mix',
  'scale',
  'mul',
  'div',
  'add',
  'plus',
  'sub',
  'minus',
  'min',
  'max',
  'clamp',
  'autofit',
  'autofill',
  'ease',
  'delay',
  'for',
  'props',
  'blur',
  'saturate',
  'contrast',
  'brightness',
  'bevel',
  'ring',
  'fallback',
  'default',
  'var',
  'fluid',
  'glow',
  'drop-shadow',
  'elevation',
  'important',
];

const NAMED_EASING_CURVES: Record<string, string> = {
  spring: 'cubic-bezier(0.22, 1, 0.36, 1)',
  snappy: 'cubic-bezier(0.16, 1, 0.3, 1)',
  bounce: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  out: 'var(--sf-ease-out)',
  'in-out': 'var(--sf-ease-in-out)',
  linear: 'linear',
};

function applyFilter(
  baseValue: string,
  filter: ParsedFilter,
  params: ParamScope,
  onDiagnostic?: (msg: string) => void,
  activeParams: Set<string> = new Set()
): string {
  const resolvedArgs = filter.args.map((a) =>
    evaluateValueExpression(a, params, onDiagnostic, activeParams)
  );

  switch (filter.name) {
    case 'alpha':
    case 'opacity': {
      const pct = normalizePercent(resolvedArgs[0] ?? '50%');
      return `color-mix(in oklab, ${baseValue} ${pct}, transparent)`;
    }
    case 'lighten':
    case 'tint': {
      const pct = normalizePercent(resolvedArgs[0] ?? '10%');
      return `color-mix(in oklab, ${baseValue}, white ${pct})`;
    }
    case 'darken':
    case 'shade': {
      const pct = normalizePercent(resolvedArgs[0] ?? '10%');
      return `color-mix(in oklab, ${baseValue}, black ${pct})`;
    }
    case 'mix': {
      const other = resolvedArgs[0] ?? 'transparent';
      const pct = normalizePercent(resolvedArgs[1] ?? '50%');
      return `color-mix(in oklab, ${baseValue}, ${other} ${pct})`;
    }
    case 'scale':
    case 'mul': {
      const factor = resolvedArgs[0] ?? '1';
      return `calc(${baseValue} * ${factor})`;
    }
    case 'div': {
      const divisor = resolvedArgs[0] ?? '1';
      return `calc(${baseValue} / ${divisor})`;
    }
    case 'add':
    case 'plus': {
      const delta = resolvedArgs[0] ?? '0px';
      return `calc(${baseValue} + ${delta})`;
    }
    case 'sub':
    case 'minus': {
      const delta = resolvedArgs[0] ?? '0px';
      return `calc(${baseValue} - ${delta})`;
    }
    case 'min': {
      const bound = resolvedArgs[0] ?? '100%';
      return `min(${baseValue}, ${bound})`;
    }
    case 'max': {
      const bound = resolvedArgs[0] ?? '0px';
      return `max(${baseValue}, ${bound})`;
    }
    case 'clamp': {
      const minBound = resolvedArgs[0] ?? '0px';
      const maxBound = resolvedArgs[1] ?? '100%';
      return `clamp(${minBound}, ${baseValue}, ${maxBound})`;
    }
    case 'autofit':
    case 'autofill': {
      const mode = filter.name === 'autofill' ? 'auto-fill' : 'auto-fit';
      const maxTrack = resolvedArgs[0] ?? '1fr';
      return `repeat(${mode}, minmax(min(100%, ${baseValue}), ${maxTrack}))`;
    }
    case 'ease': {
      const rawCurve = (resolvedArgs[0] ?? 'out').trim();
      const curve = NAMED_EASING_CURVES[rawCurve] ?? rawCurve;
      return `${baseValue} ${curve}`;
    }
    case 'delay': {
      const wait = (resolvedArgs[0] ?? '0ms').trim();
      return `${baseValue} ${wait}`;
    }
    case 'for':
    case 'props': {
      const targets = resolvedArgs.map((p) => p.trim()).filter(Boolean);
      const propList = targets.length > 0 ? targets : ['all'];
      return propList.map((prop) => `${prop} ${baseValue}`).join(', ');
    }
    case 'blur': {
      if (resolvedArgs.length === 0) {
        return `blur(${baseValue})`;
      }
      return `${baseValue} blur(${resolvedArgs[0]})`;
    }
    case 'saturate':
    case 'contrast':
    case 'brightness': {
      if (resolvedArgs.length === 0) {
        return `${filter.name}(${normalizePercent(baseValue)})`;
      }
      return `${baseValue} ${filter.name}(${normalizePercent(resolvedArgs[0])})`;
    }
    case 'bevel': {
      const hiColor = resolvedArgs[0] ?? 'white';
      const hiPct = normalizePercent(resolvedArgs[1] ?? '10%');
      return `${baseValue}, inset 0 1px 0 0 color-mix(in oklab, ${hiColor} ${hiPct}, transparent)`;
    }
    case 'ring': {
      const ringColor = resolvedArgs[0] ?? 'currentColor';
      const ringPct = normalizePercent(resolvedArgs[1] ?? '24%');
      const ringWidth = resolvedArgs[2] ?? '1px';
      return `${baseValue}, 0 0 0 ${ringWidth} color-mix(in oklab, ${ringColor} ${ringPct}, transparent)`;
    }
    case 'fallback':
    case 'default': {
      const fb = resolvedArgs[0] ?? 'initial';
      const varMatch = baseValue.match(/^var\((--[a-zA-Z0-9_-]+)\)$/);
      if (varMatch) {
        return `var(${varMatch[1]}, ${fb})`;
      }
      return baseValue || fb;
    }
    case 'var': {
      return `var(${tokenToCssVarName(baseValue)})`;
    }
    case 'fluid': {
      const maxVal = resolvedArgs[0] ?? baseValue;
      const minVp = resolvedArgs[1] ?? '360px';
      const maxVp = resolvedArgs[2] ?? '1280px';
      return buildFluidClamp(baseValue, maxVal, minVp, maxVp);
    }
    case 'glow': {
      const spread = resolvedArgs[0] ?? '28px';
      const pct = normalizePercent(resolvedArgs[1] ?? '38%');
      return `0 0 ${spread} -4px color-mix(in oklab, ${baseValue} ${pct}, transparent)`;
    }
    case 'drop-shadow': {
      const spread = resolvedArgs[0] ?? '12px';
      const pct = normalizePercent(resolvedArgs[1] ?? '38%');
      return `drop-shadow(0 0 ${spread} color-mix(in oklab, ${baseValue} ${pct}, transparent))`;
    }
    case 'elevation': {
      const level = (resolvedArgs[0] ?? 'md').trim();
      const pct = normalizePercent(resolvedArgs[1] ?? '32%');
      const presets: Record<string, string> = {
        sm: `0 4px 12px -2px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.22))`,
        md: `0 10px 24px -6px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.32)), 0 2px 6px -2px rgb(0 0 0 / 0.18)`,
        lg: `0 18px 40px -10px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.42)), 0 4px 12px -4px rgb(0 0 0 / 0.24)`,
        xl: `0 26px 56px -12px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.52)), 0 8px 20px -6px rgb(0 0 0 / 0.28)`,
      };
      return presets[level] ?? presets.md;
    }
    case 'important': {
      return baseValue.endsWith('!important') ? baseValue : `${baseValue} !important`;
    }
    default: {
      if (onDiagnostic && filter.name) {
        const hint = suggestClosest(filter.name, KNOWN_PIPE_FILTERS);
        onDiagnostic(
          `Unknown pipe filter "${filter.name}".${hint ? ` Did you mean "${hint}"?` : ''}`
        );
      }
      return baseValue;
    }
  }
}

/**
 * Evaluates a Starfall CSS property value containing `$token` lookups,
 * parameter substitutions, parenthesized pipe groups `($color.primary | alpha(20%))`,
 * and top-level Twig-style pipe chains (`1px solid $color.primary | alpha(30%)`).
 */
export function evaluateValueExpression(
  raw: string,
  params: ParamScope = {},
  onDiagnostic?: (msg: string) => void,
  activeParams: Set<string> = new Set()
): string {
  let expr = raw.trim();
  if (!expr) return expr;

  // First evaluate parenthesized pipe expressions like `0 0 24px ($color.primary | alpha(35%))`
  expr = evaluateParenthesizedPipes(expr, params, onDiagnostic, activeParams);

  // Split top-level pipe chain if present
  const pipeSegments = splitTopLevel(expr, '|');
  if (pipeSegments.length === 1) {
    return resolveTokensInSegment(pipeSegments[0], params, onDiagnostic, activeParams);
  }

  // Handle compound CSS prefixes like `1px solid $color.primary | alpha(30%)`
  // while keeping whole-expression base values intact for distributor/appender filters
  // such as `for(...)`, `ease(...)`, `delay(...)`, `bevel(...)`, `ring(...)`, or `important`.
  const firstSeg = pipeSegments[0];
  const firstFilter = parseFilterCall(pipeSegments[1]);
  const wholeValueFilter =
    firstFilter.name === 'for' ||
    firstFilter.name === 'props' ||
    firstFilter.name === 'ease' ||
    firstFilter.name === 'delay' ||
    firstFilter.name === 'bevel' ||
    firstFilter.name === 'ring' ||
    firstFilter.name === 'important' ||
    ((firstFilter.name === 'blur' ||
      firstFilter.name === 'saturate' ||
      firstFilter.name === 'contrast' ||
      firstFilter.name === 'brightness') &&
      firstFilter.args.length > 0);

  const spaceAtoms = wholeValueFilter ? [] : splitTopLevel(firstSeg, ' ').filter(Boolean);
  let prefix = '';
  let targetAtom = firstSeg;

  if (spaceAtoms.length > 1) {
    prefix = `${resolveTokensInSegment(spaceAtoms.slice(0, -1).join(' '), params, onDiagnostic, activeParams)} `;
    targetAtom = spaceAtoms[spaceAtoms.length - 1];
  }

  let acc = resolveTokensInSegment(targetAtom, params, onDiagnostic, activeParams);
  for (let i = 1; i < pipeSegments.length; i++) {
    const filter = i === 1 ? firstFilter : parseFilterCall(pipeSegments[i]);
    acc = applyFilter(acc, filter, params, onDiagnostic, activeParams);
  }

  return `${prefix}${acc}`;
}

function evaluateParenthesizedPipes(
  input: string,
  params: ParamScope,
  onDiagnostic?: (msg: string) => void,
  activeParams: Set<string> = new Set()
): string {
  let result = '';
  let i = 0;
  let outerQuote: string | null = null;

  while (i < input.length) {
    const cur = input[i];
    if (outerQuote) {
      result += cur;
      if (cur === outerQuote && !isEscapedAt(input, i)) {
        outerQuote = null;
      }
      i++;
      continue;
    }
    if (cur === '"' || cur === "'") {
      outerQuote = cur;
      result += cur;
      i++;
      continue;
    }

    // Check if an identifier immediately precedes '(' (i.e. CSS function like calc(...), var(...), rgb(...))
    if (cur === '(') {
      const prevChar = i > 0 ? input[i - 1] : '';
      const isFunctionCall = /[a-zA-Z0-9_-]/.test(prevChar);

      // Find matching closing paren
      let depth = 1;
      let j = i + 1;
      let quote: string | null = null;
      while (j < input.length && depth > 0) {
        const ch = input[j];
        if (quote) {
          if (ch === quote && !isEscapedAt(input, j)) quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '(') {
          depth++;
        } else if (ch === ')') {
          depth--;
        }
        j++;
      }

      const inner = input.slice(i + 1, depth === 0 ? j - 1 : j);
      if (!isFunctionCall && depth === 0 && splitTopLevel(inner, '|').length > 1) {
        result += evaluateValueExpression(inner, params, onDiagnostic, activeParams);
      } else {
        result += `(${evaluateParenthesizedPipes(inner, params, onDiagnostic, activeParams)}${depth === 0 ? ')' : ''}`;
      }
      i = j;
      continue;
    }

    result += cur;
    i++;
  }

  return result;
}

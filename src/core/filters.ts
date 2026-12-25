import {
  DEFAULT_THEME_LIGHT,
  suggestClosest,
  SYSTEM_COLOR_TOKENS,
  tokenToCssVar,
  tokenToCssVarName,
} from './theme.js';
import type { StarfallDiagnosticCode } from './types.js';

export type ParamScope = Record<string, string>;

export interface ValueDiagnostic {
  code: StarfallDiagnosticCode;
  message: string;
  token?: string;
  suggestion?: string;
}

export type ValueDiagnosticHandler = (msg: string, detail?: ValueDiagnostic) => void;

function emitValueDiag(
  onDiagnostic: ValueDiagnosticHandler | undefined,
  detail: ValueDiagnostic
): void {
  if (onDiagnostic) {
    onDiagnostic(detail.message, detail);
  }
}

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
 * Evaluates a simple bounded compile-time arithmetic expression inside `#{...}`
 * (supports integer/float `+`, `-`, `*` on literal numbers and bound `$param` values).
 */
function tryEvalInterpolationArithmetic(expr: string, params: ParamScope): string | null {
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
 * Expands `#{...}` compile-time interpolations (for `@for`, `@each`, and parameterized `@macro`s)
 * inside selectors, strings, property names, and CSS values in linear time.
 */
export function interpolateParams(
  input: string,
  params: ParamScope,
  onDiagnostic?: ValueDiagnosticHandler,
  knownTokens?: ReadonlySet<string>
): string {
  if (!input.includes('#{')) return input;
  let out = '';
  let i = 0;

  while (i < input.length) {
    if (input[i] === '#' && input[i + 1] === '{') {
      let depth = 1;
      let j = i + 2;
      while (j < input.length && depth > 0) {
        if (input[j] === '{') depth++;
        else if (input[j] === '}') depth--;
        j++;
      }
      if (depth === 0) {
        const inner = input.slice(i + 2, j - 1).trim();
        const bareKey = inner.replace(/^\$/, '');
        if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(bareKey) && Object.hasOwn(params, bareKey)) {
          out += params[bareKey];
        } else {
          const arith = tryEvalInterpolationArithmetic(inner, params);
          if (arith !== null) {
            out += arith;
          } else {
            out += evaluateValueExpression(inner, params, onDiagnostic, new Set(), knownTokens);
          }
        }
        i = j;
        continue;
      }
    }
    out += input[i];
    i++;
  }

  return out;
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

const DYNAMIC_LOOKUP_RE =
  /\$(color|space|radius|shadow|font|text|ease)\([ \t]*(\$?[a-zA-Z0-9_.-]+)[ \t]*\)/y;
const DOTTED_TOKEN_RE = /\$([a-zA-Z_][a-zA-Z0-9_.-]*)/y;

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

function collectGroupSubKeys(group: string, knownTokens: ReadonlySet<string>): string[] {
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
function resolveTokensInSegment(
  segment: string,
  params: ParamScope,
  onDiagnostic?: ValueDiagnosticHandler,
  activeParams: Set<string> = new Set(),
  knownTokens?: ReadonlySet<string>
): string {
  // 1. Dynamic lookup functions like $space(pad), $radius(r), $color(tone) (skipping quoted CSS strings)
  let out = replaceOutsideStrings(segment, DYNAMIC_LOOKUP_RE, (m) => {
    const group = m[1];
    const argName = m[2];
    const cleanArg = argName.replace(/^\$/, '');
    const hasParam = Object.hasOwn(params, cleanArg);
    const bound = hasParam ? params[cleanArg] : cleanArg;
    // If bound value is already a CSS length, hex color, or var(), use it directly
    if (
      bound.startsWith('#') ||
      bound.startsWith('var(') ||
      bound.startsWith('rgb') ||
      bound.startsWith('hsl') ||
      bound.startsWith('oklch') ||
      bound.startsWith('oklab') ||
      bound.startsWith('color-mix(') ||
      /^-?\d+(\.\d+)?(px|rem|em|%|vh|vw|dvh|lvh|svh|ch|deg|ms|s)$/.test(bound)
    ) {
      return bound;
    }
    if (bound.startsWith('$')) {
      if (activeParams.has(cleanArg)) {
        return tokenToCssVar(`${group}.${cleanArg}`);
      }
      const nextActive = new Set(activeParams);
      nextActive.add(cleanArg);
      return resolveTokensInSegment(bound, params, onDiagnostic, nextActive, knownTokens);
    }
    const fullKey = `${group}.${bound}`;
    if (knownTokens && !knownTokens.has(fullKey)) {
      const subKeys = collectGroupSubKeys(group, knownTokens);
      const candidates = hasParam ? subKeys : [...Object.keys(params), ...subKeys];
      const hint = suggestClosest(bound, candidates);
      emitValueDiag(onDiagnostic, {
        code: 'SF_UNKNOWN_TOKEN',
        token: `$${group}(${cleanArg})`,
        suggestion: hint ? `$${group}(${hint})` : undefined,
        message: `Unknown ${group} token or parameter "${bound}" in $${group}(${cleanArg}).${hint ? ` Did you mean "${hint}"?` : ''}`,
      });
    }
    return tokenToCssVar(fullKey);
  });

  // 2. Dotted theme tokens or parameter variables: $color.primary, $space.2.5, $pad (skipping quoted CSS strings)
  out = replaceOutsideStrings(out, DOTTED_TOKEN_RE, (m) => {
    const rawPath = m[1];
    // Clean trailing dot if any
    const path = rawPath.replace(/\.$/, '');
    if (Object.hasOwn(SYSTEM_COLOR_TOKENS, path)) {
      return SYSTEM_COLOR_TOKENS[path];
    }
    if (Object.hasOwn(params, path)) {
      if (!activeParams.has(path)) {
        const paramVal = params[path];
        // Prevent direct and mutual parameter recursion
        if (paramVal !== `$${path}`) {
          const nextActive = new Set(activeParams);
          nextActive.add(path);
          return evaluateValueExpression(paramVal, params, onDiagnostic, nextActive, knownTokens);
        }
      }
      return tokenToCssVar(path);
    }
    if (knownTokens && !knownTokens.has(path)) {
      const candidates = [...Object.keys(params), ...knownTokens];
      const hint = suggestClosest(path, candidates);
      emitValueDiag(onDiagnostic, {
        code: 'SF_UNKNOWN_TOKEN',
        token: `$${path}`,
        suggestion: hint ? `$${hint}` : undefined,
        message: `Unknown token "$${path}".${hint ? ` Did you mean "$${hint}"?` : ''}`,
      });
    }
    return tokenToCssVar(path);
  });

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

export const KNOWN_PIPE_FILTERS = [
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

const STANDARD_CSS_EASINGS = new Set([
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'step-start',
  'step-end',
]);

const ELEVATION_LEVELS = ['sm', 'md', 'lg', 'xl'] as const;

function isValidPercentArg(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    /^-?\d+(?:\.\d+)?%?$/.test(trimmed) || trimmed.startsWith('var(') || trimmed.startsWith('calc(')
  );
}

function validatePercentFilterArg(
  filterName: string,
  arg: string | undefined,
  onDiagnostic?: ValueDiagnosticHandler
): void {
  if (arg !== undefined && !isValidPercentArg(arg)) {
    emitValueDiag(onDiagnostic, {
      code: 'SF_INVALID_PIPE_ARG',
      token: arg,
      message: `Invalid percentage argument "${arg}" for ${filterName}(). Expected a percentage like "20%" or decimal "0.2".`,
    });
  }
}

function mixOklabPercent(
  filterName: string,
  firstColor: string,
  secondColor: string,
  rawPct: string | undefined,
  defaultPct: string,
  onDiagnostic: ValueDiagnosticHandler | undefined,
  percentOnFirst: boolean = false
): string {
  validatePercentFilterArg(filterName, rawPct, onDiagnostic);
  const pctSource = rawPct && rawPct.trim().length > 0 ? rawPct : defaultPct;
  const pct = normalizePercent(pctSource);
  return percentOnFirst
    ? `color-mix(in oklab, ${firstColor} ${pct}, ${secondColor})`
    : `color-mix(in oklab, ${firstColor}, ${secondColor} ${pct})`;
}

const WHOLE_VALUE_FILTERS = new Set([
  'for',
  'props',
  'ease',
  'delay',
  'bevel',
  'ring',
  'important',
]);

const OPTICAL_FILTERS = new Set(['blur', 'saturate', 'contrast', 'brightness']);

function applyFilter(
  baseValue: string,
  filter: ParsedFilter,
  params: ParamScope,
  onDiagnostic?: ValueDiagnosticHandler,
  activeParams: Set<string> = new Set(),
  knownTokens?: ReadonlySet<string>
): string {
  const resolvedArgs = filter.args.map((a) =>
    evaluateValueExpression(a, params, onDiagnostic, activeParams, knownTokens)
  );

  switch (filter.name) {
    case 'alpha':
    case 'opacity': {
      return mixOklabPercent(
        filter.name,
        baseValue,
        'transparent',
        resolvedArgs[0],
        '50%',
        onDiagnostic,
        true
      );
    }
    case 'lighten':
    case 'tint': {
      return mixOklabPercent(filter.name, baseValue, 'white', resolvedArgs[0], '10%', onDiagnostic);
    }
    case 'darken':
    case 'shade': {
      return mixOklabPercent(filter.name, baseValue, 'black', resolvedArgs[0], '10%', onDiagnostic);
    }
    case 'mix': {
      if (resolvedArgs.length === 0 || !resolvedArgs[0]) {
        emitValueDiag(onDiagnostic, {
          code: 'SF_INVALID_PIPE_ARG',
          token: 'mix',
          message: 'Pipe filter "mix()" requires a target color (e.g. "mix($color.accent, 40%)").',
        });
      }
      return mixOklabPercent(
        'mix',
        baseValue,
        resolvedArgs[0] ?? 'transparent',
        resolvedArgs[1],
        '50%',
        onDiagnostic
      );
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
      const hasNamedCurve = Object.hasOwn(NAMED_EASING_CURVES, rawCurve);
      const isValidCurve =
        hasNamedCurve ||
        STANDARD_CSS_EASINGS.has(rawCurve) ||
        rawCurve.startsWith('cubic-bezier(') ||
        rawCurve.startsWith('steps(') ||
        rawCurve.startsWith('linear(') ||
        rawCurve.startsWith('var(');
      if (resolvedArgs.length > 0 && !isValidCurve) {
        const hint = suggestClosest(rawCurve, [
          ...Object.keys(NAMED_EASING_CURVES),
          ...STANDARD_CSS_EASINGS,
        ]);
        emitValueDiag(onDiagnostic, {
          code: 'SF_INVALID_PIPE_ARG',
          token: rawCurve,
          suggestion: hint ?? undefined,
          message: `Unknown ease() curve "${rawCurve}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
      const curve = hasNamedCurve ? NAMED_EASING_CURVES[rawCurve] : rawCurve;
      return `${baseValue} ${curve}`;
    }
    case 'delay': {
      const wait = (resolvedArgs[0] ?? '0ms').trim();
      return `${baseValue} ${wait}`;
    }
    case 'for':
    case 'props': {
      const targets = resolvedArgs.map((p) => p.trim()).filter(Boolean);
      if (targets.length === 0) {
        emitValueDiag(onDiagnostic, {
          code: 'SF_INVALID_PIPE_ARG',
          token: filter.name,
          message: `Pipe filter "${filter.name}()" requires at least one CSS property (e.g. "${filter.name}(transform, opacity)").`,
        });
      }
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
      validatePercentFilterArg(filter.name, resolvedArgs[0], onDiagnostic);
      return `${baseValue} ${filter.name}(${normalizePercent(resolvedArgs[0])})`;
    }
    case 'bevel': {
      const mixed = mixOklabPercent(
        'bevel',
        resolvedArgs[0] ?? 'white',
        'transparent',
        resolvedArgs[1],
        '10%',
        onDiagnostic,
        true
      );
      return `${baseValue}, inset 0 1px 0 0 ${mixed}`;
    }
    case 'ring': {
      const mixed = mixOklabPercent(
        'ring',
        resolvedArgs[0] ?? 'currentColor',
        'transparent',
        resolvedArgs[1],
        '24%',
        onDiagnostic,
        true
      );
      const ringWidth = resolvedArgs[2] ?? '1px';
      return `${baseValue}, 0 0 0 ${ringWidth} ${mixed}`;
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
      const spread = resolvedArgs[0]?.trim() || '28px';
      const mixed = mixOklabPercent(
        'glow',
        baseValue,
        'transparent',
        resolvedArgs[1],
        '38%',
        onDiagnostic,
        true
      );
      return `0 0 ${spread} -4px ${mixed}`;
    }
    case 'drop-shadow': {
      const spread = resolvedArgs[0]?.trim() || '12px';
      const mixed = mixOklabPercent(
        'drop-shadow',
        baseValue,
        'transparent',
        resolvedArgs[1],
        '38%',
        onDiagnostic,
        true
      );
      return `drop-shadow(0 0 ${spread} ${mixed})`;
    }
    case 'elevation': {
      const level = (resolvedArgs[0] ?? 'md').trim();
      const rawPct = resolvedArgs[1];
      validatePercentFilterArg('elevation', rawPct, onDiagnostic);
      const pct = normalizePercent(rawPct && rawPct.trim().length > 0 ? rawPct : '32%');
      switch (level) {
        case 'sm':
          return `0 4px 12px -2px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.22))`;
        case 'md':
          return `0 10px 24px -6px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.32)), 0 2px 6px -2px rgb(0 0 0 / 0.18)`;
        case 'lg':
          return `0 18px 40px -10px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.42)), 0 4px 12px -4px rgb(0 0 0 / 0.24)`;
        case 'xl':
          return `0 26px 56px -12px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.52)), 0 8px 20px -6px rgb(0 0 0 / 0.28)`;
        default: {
          if (resolvedArgs.length > 0 && !level.startsWith('var(')) {
            const hint = suggestClosest(level, ELEVATION_LEVELS);
            emitValueDiag(onDiagnostic, {
              code: 'SF_INVALID_PIPE_ARG',
              token: level,
              suggestion: hint ?? 'md',
              message: `Invalid elevation() level "${level}". Expected "sm", "md", "lg", or "xl".${hint ? ` Did you mean "${hint}"?` : ''}`,
            });
          }
          return `0 10px 24px -6px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.32)), 0 2px 6px -2px rgb(0 0 0 / 0.18)`;
        }
      }
    }
    case 'important': {
      return baseValue.endsWith('!important') ? baseValue : `${baseValue} !important`;
    }
    default: {
      if (filter.name) {
        const hint = suggestClosest(filter.name, KNOWN_PIPE_FILTERS);
        emitValueDiag(onDiagnostic, {
          code: 'SF_UNKNOWN_PIPE',
          token: filter.name,
          suggestion: hint ?? undefined,
          message: `Unknown pipe filter "${filter.name}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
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
  onDiagnostic?: ValueDiagnosticHandler,
  activeParams: Set<string> = new Set(),
  knownTokens?: ReadonlySet<string>
): string {
  let expr = raw.trim();
  if (!expr) return expr;

  // Fast path: plain CSS values without any `|` pipe skip recursive parenthesized-pipe scanning and top-level pipe splitting
  if (!expr.includes('|')) {
    return resolveTokensInSegment(expr, params, onDiagnostic, activeParams, knownTokens);
  }

  // First evaluate parenthesized pipe expressions like `0 0 24px ($color.primary | alpha(35%))`
  if (expr.includes('(')) {
    expr = evaluateParenthesizedPipes(expr, params, onDiagnostic, activeParams, knownTokens);
  }

  // Split top-level pipe chain if present
  const pipeSegments = splitTopLevel(expr, '|');
  if (pipeSegments.length === 0) {
    return '';
  }
  if (pipeSegments.length === 1) {
    return resolveTokensInSegment(pipeSegments[0], params, onDiagnostic, activeParams, knownTokens);
  }

  const parsedFilters = pipeSegments.slice(1).map(parseFilterCall);
  const hasExplicitFallback = parsedFilters.some(
    (f) => f.name === 'fallback' || f.name === 'default' || f.name === 'var'
  );
  const baseKnownTokens = hasExplicitFallback ? undefined : knownTokens;

  // Handle compound CSS prefixes like `1px solid $color.primary | alpha(30%)`
  // while keeping whole-expression base values intact for distributor/appender filters
  // such as `for(...)`, `ease(...)`, `delay(...)`, `bevel(...)`, `ring(...)`, or `important`.
  const firstSeg = pipeSegments[0];
  const firstFilter = parsedFilters[0];
  const wholeValueFilter =
    WHOLE_VALUE_FILTERS.has(firstFilter.name) ||
    (OPTICAL_FILTERS.has(firstFilter.name) && firstFilter.args.length > 0);

  const spaceAtoms = wholeValueFilter ? [] : splitTopLevel(firstSeg, ' ').filter(Boolean);
  let prefix = '';
  let targetAtom = firstSeg;

  if (spaceAtoms.length > 1) {
    prefix = `${resolveTokensInSegment(spaceAtoms.slice(0, -1).join(' '), params, onDiagnostic, activeParams, knownTokens)} `;
    targetAtom = spaceAtoms[spaceAtoms.length - 1];
  }

  let acc = resolveTokensInSegment(targetAtom, params, onDiagnostic, activeParams, baseKnownTokens);
  for (const filter of parsedFilters) {
    acc = applyFilter(acc, filter, params, onDiagnostic, activeParams, knownTokens);
  }

  return `${prefix}${acc}`;
}

function evaluateParenthesizedPipes(
  input: string,
  params: ParamScope,
  onDiagnostic?: ValueDiagnosticHandler,
  activeParams: Set<string> = new Set(),
  knownTokens?: ReadonlySet<string>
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
        result += evaluateValueExpression(inner, params, onDiagnostic, activeParams, knownTokens);
      } else {
        result += `(${evaluateParenthesizedPipes(inner, params, onDiagnostic, activeParams, knownTokens)}${depth === 0 ? ')' : ''}`;
      }
      i = j;
      continue;
    }

    result += cur;
    i++;
  }

  return result;
}

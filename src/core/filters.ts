import { tokenToCssVar, tokenToCssVarName } from './theme.js';

export type ParamScope = Record<string, string>;

interface ParsedFilter {
  name: string;
  args: string[];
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
      if (ch === quote && input[i - 1] !== '\\') {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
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
 * Resolves token references (`$color.primary`, `$space(pad)`, `$size`) inside an atomic CSS fragment.
 */
function resolveTokensInSegment(segment: string, params: ParamScope): string {
  // 1. Dynamic lookup functions like $space(pad), $radius(r), $color(tone)
  let out = segment.replace(
    /\$(color|space|radius|shadow|font|text|ease)\(\s*([a-zA-Z0-9_.-]+)\s*\)/g,
    (_match, group: string, argName: string) => {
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
        return resolveTokensInSegment(bound, params);
      }
      return tokenToCssVar(`${group}.${bound}`);
    }
  );

  // 2. Dotted theme tokens or parameter variables: $color.primary, $space.2.5, $pad
  out = out.replace(/\$([a-zA-Z_][a-zA-Z0-9_.-]*)/g, (_match, rawPath: string) => {
    // Clean trailing dot if any
    const path = rawPath.replace(/\.$/, '');
    if (Object.prototype.hasOwnProperty.call(params, path)) {
      const paramVal = params[path];
      // Prevent self-recursion if paramVal is identical
      if (paramVal !== `$${path}`) {
        return evaluateValueExpression(paramVal, params);
      }
    }
    return tokenToCssVar(path);
  });

  return out;
}

function applyFilter(baseValue: string, filter: ParsedFilter, params: ParamScope): string {
  const resolvedArgs = filter.args.map((a) => evaluateValueExpression(a, params));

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
    default:
      return baseValue;
  }
}

/**
 * Evaluates a Starfall CSS property value containing `$token` lookups,
 * parameter substitutions, parenthesized pipe groups `($color.primary | alpha(20%))`,
 * and top-level Twig-style pipe chains (`1px solid $color.primary | alpha(30%)`).
 */
export function evaluateValueExpression(raw: string, params: ParamScope = {}): string {
  let expr = raw.trim();
  if (!expr) return expr;

  // First evaluate parenthesized pipe expressions like `0 0 24px ($color.primary | alpha(35%))`
  expr = evaluateParenthesizedPipes(expr, params);

  // Split top-level pipe chain if present
  const pipeSegments = splitTopLevel(expr, '|');
  if (pipeSegments.length === 1) {
    return resolveTokensInSegment(pipeSegments[0], params);
  }

  // Handle compound CSS prefixes like `1px solid $color.primary | alpha(30%)`
  // so the filter applies to the trailing CSS value atom `$color.primary`.
  const firstSeg = pipeSegments[0];
  const spaceAtoms = splitTopLevel(firstSeg, ' ').filter(Boolean);
  let prefix = '';
  let targetAtom = firstSeg;

  if (spaceAtoms.length > 1) {
    prefix = `${spaceAtoms.slice(0, -1).join(' ')} `;
    targetAtom = spaceAtoms[spaceAtoms.length - 1];
  }

  let acc = resolveTokensInSegment(targetAtom, params);
  for (let i = 1; i < pipeSegments.length; i++) {
    const filter = parseFilterCall(pipeSegments[i]);
    acc = applyFilter(acc, filter, params);
  }

  return `${prefix}${acc}`;
}

function evaluateParenthesizedPipes(input: string, params: ParamScope): string {
  let result = '';
  let i = 0;

  while (i < input.length) {
    // Check if an identifier immediately precedes '(' (i.e. CSS function like calc(...), var(...), rgb(...))
    if (input[i] === '(') {
      const prevChar = i > 0 ? input[i - 1] : '';
      const isFunctionCall = /[a-zA-Z0-9_-]/.test(prevChar);

      // Find matching closing paren
      let depth = 1;
      let j = i + 1;
      let quote: string | null = null;
      while (j < input.length && depth > 0) {
        const ch = input[j];
        if (quote) {
          if (ch === quote && input[j - 1] !== '\\') quote = null;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '(') {
          depth++;
        } else if (ch === ')') {
          depth--;
        }
        j++;
      }

      const inner = input.slice(i + 1, j - 1);
      if (!isFunctionCall && splitTopLevel(inner, '|').length > 1) {
        result += evaluateValueExpression(inner, params);
      } else {
        result += `(${evaluateParenthesizedPipes(inner, params)})`;
      }
      i = j;
      continue;
    }

    result += input[i];
    i++;
  }

  return result;
}

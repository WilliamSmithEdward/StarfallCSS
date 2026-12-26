import {
  applyFilter,
  KNOWN_PIPE_FILTERS,
  OPTICAL_FILTERS,
  WHOLE_VALUE_FILTERS,
} from './filters/apply.js';
import {
  buildFluidClamp,
  collectGroupSubKeys,
  decodeArbitraryCssValue,
  DOTTED_TOKEN_RE,
  DYNAMIC_LOOKUP_RE,
  emitValueDiag,
  isEscapedAt,
  parseFilterCall,
  replaceOutsideStrings,
  splitTopLevel,
  tryEvalInterpolationArithmetic,
  type ParamScope,
  type ValueDiagnostic,
  type ValueDiagnosticHandler,
} from './filters/tokens.js';
import { suggestClosest, SYSTEM_COLOR_TOKENS, tokenToCssVar } from './theme.js';

export { buildFluidClamp, decodeArbitraryCssValue, isEscapedAt, KNOWN_PIPE_FILTERS, splitTopLevel };
export type { ParamScope, ValueDiagnostic, ValueDiagnosticHandler };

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
    const resolvedFilterArgs = filter.args.map((a) =>
      evaluateValueExpression(a, params, onDiagnostic, activeParams, knownTokens)
    );
    acc = applyFilter(acc, filter, resolvedFilterArgs, onDiagnostic);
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

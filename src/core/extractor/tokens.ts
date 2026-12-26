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

export function parseGroupedModifier(rawToken: string): { prefix: string; inner: string } | null {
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

export function replaceTopLevelCommas(input: string): string {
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

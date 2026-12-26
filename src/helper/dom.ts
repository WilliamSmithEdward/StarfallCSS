export type SfDictionaryValue =
  boolean | string | number | ReadonlyArray<string | false | null | undefined> | null | undefined;
export type SfDictionary = Record<string, SfDictionaryValue>;
export type SfInput = string | number | boolean | null | undefined | SfDictionary | SfInput[];

export function splitSfTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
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
    if (depth === 0 && /\s/.test(ch)) {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const trailing = current.trim();
  if (trailing) tokens.push(trailing);
  return tokens;
}

export function formatSfPair(
  key: string,
  val: string | number | ReadonlyArray<string | false | null | undefined>
): string | null {
  if (Array.isArray(val)) {
    const active = val.map((v) => (typeof v === 'string' ? v.trim() : '')).filter(Boolean);
    return active.length > 0 ? `${key}:(${active.join(' ')})` : null;
  }
  const str = String(val).trim();
  if (!str) return null;
  if (str.startsWith('(') && str.endsWith(')')) {
    return `${key}:${str.replace(/\s+/g, ' ')}`;
  }
  return `${key}:${str.replace(/\s+/g, '_')}`;
}

export function sfJoin(...inputs: SfInput[]): string {
  const out: string[] = [];

  const pushInput = (item: SfInput): void => {
    if (item === null || item === undefined || typeof item === 'boolean') {
      return;
    }

    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed);
      return;
    }

    if (typeof item === 'number') {
      if (!Number.isNaN(item)) out.push(String(item));
      return;
    }

    if (Array.isArray(item)) {
      for (const sub of item) {
        pushInput(sub);
      }
      return;
    }

    if (typeof item === 'object') {
      for (const [key, val] of Object.entries(item)) {
        if (val === null || val === undefined || val === false || val === '') {
          continue;
        }
        if (val === true) {
          out.push(key);
        } else {
          const formatted = formatSfPair(key, val);
          if (formatted) out.push(formatted);
        }
      }
    }
  };

  for (const input of inputs) {
    pushInput(input);
  }

  return out.join(' ');
}

/**
 * Formats a dictionary of reactive template variables with leading `$` prefixes:
 * `sf.vars({ x: '180px', hue: '#22d3ee' })` -> `'$x:180px $hue:#22d3ee'`
 */
export function sfVars(vars: Record<string, string | number | null | undefined>): string {
  const parts: string[] = [];
  for (const [rawKey, val] of Object.entries(vars)) {
    if (val === null || val === undefined || val === '') continue;
    const key = rawKey.startsWith('$') || rawKey.startsWith('--') ? rawKey : `$${rawKey}`;
    const pair = formatSfPair(key, val);
    if (pair) parts.push(pair);
  }
  return parts.join(' ');
}

export function toSfCssVar(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.startsWith('--')) return trimmed;
  const clean = trimmed.replace(/^\$/, '');
  return `--sf-${clean.replace(/(\d)\.(\d)/g, '$1_$2').replace(/\./g, '-')}`;
}

export function decodeInlineVarValue(value: string): string {
  if (!value.includes('_')) return value;
  let out = '';
  let preserveDepth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (preserveDepth === 0 && (value.startsWith('url(', i) || value.startsWith('var(', i))) {
      out += value.slice(i, i + 4);
      i += 3;
      preserveDepth = 1;
      continue;
    }
    if (preserveDepth > 0) {
      if (ch === '(') preserveDepth++;
      else if (ch === ')') preserveDepth--;
      out += ch;
      continue;
    }
    out += ch === '_' ? ' ' : ch;
  }
  return out;
}

export function syncInlineCustomProperty(el: Element, key: string, value: string | null): void {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return;
  if (!key.startsWith('$') && !key.startsWith('--')) return;
  const cssVar = toSfCssVar(key);
  if (value === null) {
    el.style.removeProperty(cssVar);
  } else {
    const cleanVal = decodeInlineVarValue(value);
    if (el.style.getPropertyValue(cssVar) !== cleanVal) {
      el.style.setProperty(cssVar, cleanVal);
    }
  }
}

/**
 * Updates boolean flags and dynamic `key:value` or `$var:value` tokens in-place
 * on an element's `data-sf` attribute without clobbering existing static tokens.
 * Also fast-paths `$var` updates onto CSS custom properties for 120fps animations.
 */
export function sfSet(el: Element, updates: SfDictionary, attribute: string = 'data-sf'): string {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = splitSfTokens(current);

  for (const [key, val] of Object.entries(updates)) {
    if (typeof val === 'boolean' || val === null || val === undefined || val === '') {
      const keyParts = splitSfTokens(key).filter((t) => t !== '|');
      if (keyParts.length > 1) {
        for (const part of keyParts) {
          const pIdx = tokens.indexOf(part);
          if (val === true) {
            if (pIdx === -1) tokens.push(part);
          } else if (pIdx !== -1) {
            tokens.splice(pIdx, 1);
          }
        }
        continue;
      }

      const singleKey = keyParts[0] ?? key;
      const idx = tokens.findIndex((t) => t === singleKey || t.startsWith(`${singleKey}:`));
      if (val === true) {
        if (idx === -1) tokens.push(singleKey);
        else tokens[idx] = singleKey;
      } else {
        if (idx !== -1) tokens.splice(idx, 1);
        syncInlineCustomProperty(el, singleKey, null);
      }
    } else {
      const formatted = formatSfPair(key, val);
      const prefix = `${key}:`;
      const idx = tokens.findIndex((t) => t === key || t.startsWith(prefix));
      if (!formatted) {
        if (idx !== -1) tokens.splice(idx, 1);
        syncInlineCustomProperty(el, key, null);
      } else {
        if (idx === -1) {
          tokens.push(formatted);
        } else {
          tokens[idx] = formatted;
        }
        if (!Array.isArray(val)) {
          syncInlineCustomProperty(el, key, String(val));
        }
      }
    }
  }

  const next = tokens.join(' ');
  if (next !== current) {
    el.setAttribute(attribute, next);
  }
  return next;
}

/**
 * Toggles a single flag, grouped modifier, or space-separated token list on an element's
 * `data-sf` attribute, returning `true` if active and `false` otherwise.
 */
export function sfToggle(
  el: Element,
  token: string,
  force?: boolean,
  attribute: string = 'data-sf'
): boolean {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = splitSfTokens(current);
  const targets = splitSfTokens(token).filter((t) => t !== '|');
  if (targets.length === 0) return false;

  const allExist = targets.every((t) => tokens.includes(t));
  const shouldHave = force !== undefined ? force : !allExist;

  if (shouldHave) {
    let changed = false;
    for (const t of targets) {
      if (!tokens.includes(t)) {
        tokens.push(t);
        changed = true;
      }
      if (t.startsWith('$') || t.startsWith('--')) {
        const colonIdx = t.indexOf(':');
        if (colonIdx > 1) syncInlineCustomProperty(el, t.slice(0, colonIdx), t.slice(colonIdx + 1));
      }
    }
    if (changed) el.setAttribute(attribute, tokens.join(' '));
  } else {
    for (const t of targets) {
      if (t.startsWith('$') || t.startsWith('--')) {
        const colonIdx = t.indexOf(':');
        syncInlineCustomProperty(el, colonIdx > 1 ? t.slice(0, colonIdx) : t, null);
      }
    }
    const filtered = tokens.filter((t) => !targets.includes(t));
    if (filtered.length !== tokens.length) {
      el.setAttribute(attribute, filtered.join(' '));
    }
  }

  return shouldHave;
}

export type WidenSfState<T> = {
  [K in keyof T]: T[K] extends boolean
    ? boolean
    : T[K] extends number
      ? number
      : T[K] extends string
        ? string
        : T[K];
};

/**
 * Creates a reactive JS Proxy bound to an element's `data-sf` attribute.
 * Mutating any property (`ui.loading = true`, `ui.$pct = '85%'`) updates the DOM automatically.
 */
export function sfState<T extends SfDictionary>(
  el: Element,
  initial: T,
  attribute: string = 'data-sf'
): WidenSfState<T> {
  const store: SfDictionary = { ...initial };
  sfSet(el, store, attribute);

  return new Proxy(store as WidenSfState<T>, {
    set(target, prop, value) {
      if (typeof prop === 'string') {
        (target as SfDictionary)[prop] = value;
        sfSet(el, { [prop]: value }, attribute);
      }
      return true;
    },
    deleteProperty(target, prop) {
      if (typeof prop === 'string') {
        delete (target as SfDictionary)[prop];
        sfSet(el, { [prop]: null }, attribute);
      }
      return true;
    },
  });
}

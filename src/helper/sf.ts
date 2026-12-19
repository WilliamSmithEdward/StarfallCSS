export type SfDictionary = Record<string, boolean | string | number | null | undefined>;
export type SfInput =
  | string
  | number
  | boolean
  | null
  | undefined
  | SfDictionary
  | SfInput[];

function formatSfPair(key: string, val: string | number): string {
  return `${key}:${String(val).trim().replace(/\s+/g, '_')}`;
}

function sfJoin(...inputs: SfInput[]): string {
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
          out.push(formatSfPair(key, val));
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
function sfVars(vars: Record<string, string | number | null | undefined>): string {
  const parts: string[] = [];
  for (const [rawKey, val] of Object.entries(vars)) {
    if (val === null || val === undefined || val === '') continue;
    const key = rawKey.startsWith('$') || rawKey.startsWith('--') ? rawKey : `$${rawKey}`;
    parts.push(formatSfPair(key, val));
  }
  return parts.join(' ');
}

function syncInlineCustomProperty(el: Element, key: string, value: string | null): void {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return;
  if (!key.startsWith('$') && !key.startsWith('--')) return;
  const cssVar = key.startsWith('--')
    ? key
    : `--sf-${key.slice(1).replace(/\./g, '-')}`;
  if (value === null) {
    el.style.removeProperty(cssVar);
  } else {
    el.style.setProperty(cssVar, value.replace(/_/g, ' '));
  }
}

/**
 * Updates boolean flags and dynamic `key:value` or `$var:value` tokens in-place
 * on an element's `data-sf` attribute without clobbering existing static tokens.
 * Also fast-paths `$var` updates onto CSS custom properties for 120fps animations.
 */
function sfSet(
  el: Element,
  updates: SfDictionary,
  attribute: string = 'data-sf'
): string {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = current
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const [key, val] of Object.entries(updates)) {
    if (typeof val === 'boolean' || val === null || val === undefined || val === '') {
      const idx = tokens.findIndex(
        (t) => t === key || t.startsWith(`${key}:`)
      );
      if (val === true) {
        if (idx === -1) tokens.push(key);
        else tokens[idx] = key;
      } else {
        if (idx !== -1) tokens.splice(idx, 1);
        syncInlineCustomProperty(el, key, null);
      }
    } else {
      const formatted = formatSfPair(key, val);
      const prefix = `${key}:`;
      const idx = tokens.findIndex((t) => t === key || t.startsWith(prefix));
      if (idx === -1) {
        tokens.push(formatted);
      } else {
        tokens[idx] = formatted;
      }
      syncInlineCustomProperty(el, key, String(val));
    }
  }

  const next = tokens.join(' ');
  el.setAttribute(attribute, next);
  return next;
}

/**
 * Toggles a single flag or variant token on an element's `data-sf` attribute,
 * returning `true` if the token is now present and `false` otherwise.
 */
function sfToggle(
  el: Element,
  token: string,
  force?: boolean,
  attribute: string = 'data-sf'
): boolean {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = current
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const exists = tokens.includes(token);
  const shouldHave = force !== undefined ? force : !exists;

  if (shouldHave && !exists) {
    tokens.push(token);
    el.setAttribute(attribute, tokens.join(' '));
  } else if (!shouldHave && exists) {
    const filtered = tokens.filter((t) => t !== token);
    el.setAttribute(attribute, filtered.join(' '));
  }

  return shouldHave;
}

export interface SfHelper {
  (...inputs: SfInput[]): string;
  vars: typeof sfVars;
  set: typeof sfSet;
  toggle: typeof sfToggle;
}

export const sf: SfHelper = Object.assign(sfJoin, {
  vars: sfVars,
  set: sfSet,
  toggle: sfToggle,
});

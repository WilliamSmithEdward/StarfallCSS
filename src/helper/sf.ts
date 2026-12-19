export type SfDictionary = Record<string, boolean | string | number | null | undefined>;
export type SfInput =
  | string
  | number
  | boolean
  | null
  | undefined
  | SfDictionary
  | SfInput[];

/**
 * Ergonomic single-attribute helper for React, Vue, Svelte, Solid, Angular, and Vanilla JS.
 *
 * - Strings & arrays join cleanly: `sf('btn primary', isWide && 'w:full')`
 * - Object boolean values toggle flags: `sf('card', { elevated: isPinned, 'ring:primary': isSelected })`
 * - Object string/number values bind dynamic tokens: `sf('grid gap:4', { cols: count, w: `${pct}%` })`
 */
export function sf(...inputs: SfInput[]): string {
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
          out.push(`${key}:${String(val).replace(/\s+/g, '_')}`);
        }
      }
    }
  };

  for (const input of inputs) {
    pushInput(input);
  }

  return out.join(' ');
}

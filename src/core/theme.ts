export { deriveAccessibleBrandTokens } from '../helper/sf.js';

/**
 * Guards against prototype-pollution keys when indexing plain JS objects.
 */
export function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

export const SYSTEM_COLOR_TOKENS: Record<string, string> = {
  'sys.canvas': 'Canvas',
  'sys.canvas-text': 'CanvasText',
  'sys.button-face': 'ButtonFace',
  'sys.button-text': 'ButtonText',
  'sys.button-border': 'ButtonBorder',
  'sys.highlight': 'Highlight',
  'sys.highlight-text': 'HighlightText',
  'sys.selected-item': 'SelectedItem',
  'sys.selected-item-text': 'SelectedItemText',
  'sys.link-text': 'LinkText',
  'sys.visited-text': 'VisitedText',
  'sys.active-text': 'ActiveText',
  'sys.gray-text': 'GrayText',
  'sys.field': 'Field',
  'sys.field-text': 'FieldText',
  'sys.mark': 'Mark',
  'sys.mark-text': 'MarkText',
};

export const DEFAULT_BREAKPOINTS: Record<string, string> = {
  sm: '640px',
  md: '768px',
  lg: '1024px',
  xl: '1280px',
  '2xl': '1536px',
};

export const SEMANTIC_Z_TOKENS: Record<string, string> = {
  'z.base': '0',
  'z.raised': '10',
  'z.sticky': '20',
  'z.dropdown': '30',
  'z.overlay': '40',
  'z.modal': '50',
  'z.popover': '60',
  'z.toast': '70',
  'z.tooltip': '80',
};

export const DEFAULT_THEME_LIGHT: Record<string, string> = {
  // Brand & Semantic Palette (WCAG AA >= 4.5:1 across bg, surface, and surface-2)
  'color.primary': '#3f34c2',
  'color.brand': '#3f34c2',
  'color.on-brand': '#eef2ff',
  'color.accent': '#0c637d',
  'color.secondary': '#6624cc',
  'color.success': '#066a4e',
  'color.warning': '#9a4406',
  'color.danger': '#b91c1c',
  'color.info': '#1e40af',
  'color.white': '#ffffff',
  'color.black': '#000000',

  // Surfaces & Typography (Light)
  'color.bg': '#f3f6fc',
  'color.surface': '#fafcff',
  'color.surface-2': '#edf2f9',
  'color.surface-3': '#dfe7f3',
  'color.fg': '#111827',
  'color.muted': '#43526a',
  'color.subtle': '#4e5e76',
  'color.border': '#e2e8f0',
  'color.border-strong': '#cbd5e1',

  // Spacing scale
  'space.0': '0px',
  'space.0.5': '0.125rem',
  'space.1': '0.25rem',
  'space.1.5': '0.375rem',
  'space.2': '0.5rem',
  'space.2.5': '0.625rem',
  'space.3': '0.75rem',
  'space.3.5': '0.875rem',
  'space.4': '1rem',
  'space.5': '1.25rem',
  'space.6': '1.5rem',
  'space.7': '1.75rem',
  'space.8': '2rem',
  'space.10': '2.5rem',
  'space.12': '3rem',
  'space.14': '3.5rem',
  'space.16': '4rem',
  'space.20': '5rem',
  'space.24': '6rem',

  // Radii
  'radius.none': '0px',
  'radius.xs': '0.25rem',
  'radius.sm': '0.375rem',
  'radius.md': '0.5rem',
  'radius.lg': '0.75rem',
  'radius.xl': '1rem',
  'radius.2xl': '1.5rem',
  'radius.3xl': '2rem',
  'radius.full': '9999px',

  // Shadows
  'shadow.xs': '0 1px 2px 0 rgb(15 23 42 / 0.05)',
  'shadow.sm': '0 1px 3px 0 rgb(15 23 42 / 0.08), 0 1px 2px -1px rgb(15 23 42 / 0.06)',
  'shadow.md': '0 4px 12px -2px rgb(15 23 42 / 0.10), 0 2px 6px -2px rgb(15 23 42 / 0.06)',
  'shadow.lg': '0 12px 28px -6px rgb(15 23 42 / 0.14), 0 4px 12px -4px rgb(15 23 42 / 0.08)',
  'shadow.xl': '0 24px 48px -12px rgb(15 23 42 / 0.20)',
  'shadow.2xl': '0 28px 56px -12px rgb(15 23 42 / 0.25)',
  'shadow.glow': '0 0 28px -4px color-mix(in oklab, var(--sf-color-primary) 45%, transparent)',

  // Typography
  'font.sans':
    "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  'font.mono':
    "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  'text.xs': '0.75rem',
  'text.sm': '0.875rem',
  'text.base': '1rem',
  'text.lg': '1.125rem',
  'text.xl': '1.25rem',
  'text.2xl': '1.5rem',
  'text.3xl': '1.875rem',
  'text.4xl': '2.25rem',
  'text.5xl': '3rem',
  'text.6xl': '3.75rem',

  // Motion
  'ease.out': 'cubic-bezier(0.16, 1, 0.3, 1)',
  'ease.in-out': 'cubic-bezier(0.4, 0, 0.2, 1)',
  'ease.spring': 'cubic-bezier(0.34, 1.56, 0.64, 1)',

  // Semantic z-index layering scale
  ...SEMANTIC_Z_TOKENS,
};

export const DEFAULT_THEME_DARK: Record<string, string> = {
  'color.primary': '#8f98fb',
  'color.brand': '#3f36b8',
  'color.on-brand': '#eef2ff',
  'color.accent': '#2ad6ee',
  'color.secondary': '#b494fb',
  'color.success': '#34d399',
  'color.warning': '#fbbf24',
  'color.danger': '#f87171',
  'color.info': '#60a5fa',

  'color.bg': '#070b16',
  'color.surface': '#0d1426',
  'color.surface-2': '#141e36',
  'color.surface-3': '#1d2a49',
  'color.fg': '#dce4f2',
  'color.muted': '#94a6c2',
  'color.subtle': '#8295b5',
  'color.border': '#1e293b',
  'color.border-strong': '#334155',

  'shadow.xs': '0 1px 2px 0 rgb(0 0 0 / 0.35)',
  'shadow.sm': '0 2px 6px -1px rgb(0 0 0 / 0.45)',
  'shadow.md': '0 8px 20px -4px rgb(0 0 0 / 0.55)',
  'shadow.lg': '0 16px 36px -8px rgb(0 0 0 / 0.65)',
  'shadow.xl': '0 28px 60px -12px rgb(0 0 0 / 0.75)',
  'shadow.2xl': '0 32px 64px -12px rgb(0 0 0 / 0.82)',
  'shadow.glow': '0 0 32px -4px color-mix(in oklab, var(--sf-color-primary) 50%, transparent)',
};

/**
 * Converts a Starfall token path like `color.primary` or `$space.2.5`
 * into its CSS custom property name `--sf-color-primary` or `--sf-space-2_5`.
 */
export function tokenToCssVarName(rawKey: string): string {
  const clean = rawKey.trim().replace(/^\$/, '');
  // Replace dots between numeric decimals (e.g. 2.5 -> 2_5) and path dots with hyphens
  const normalized = clean
    .replace(/(\d)\.(\d)/g, '$1_$2')
    .replace(/\./g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '-');
  return `--sf-${normalized}`;
}

/**
 * Wraps a Starfall token key (e.g. `color.primary` or `$space.4`) in a CSS `var(--sf-...)` expression.
 */
export function tokenToCssVar(rawKey: string, fallback?: string): string {
  const varName = tokenToCssVarName(rawKey);
  return fallback ? `var(${varName}, ${fallback})` : `var(${varName})`;
}

let sharedLevRow = new Int32Array(64);

/**
 * Zero-allocation 1D Levenshtein edit distance & closest-token suggestion helper
 * used by both `.sf.css` template compilation and `data-sf` attribute validation.
 */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let aLen = a.length;
  let bLen = b.length;
  if (aLen === 0) return bLen;
  if (bLen === 0) return aLen;

  // Strip common prefix and suffix before running DP
  let start = 0;
  while (start < aLen && start < bLen && a.charCodeAt(start) === b.charCodeAt(start)) {
    start++;
  }
  while (aLen > start && bLen > start && a.charCodeAt(aLen - 1) === b.charCodeAt(bLen - 1)) {
    aLen--;
    bLen--;
  }

  let m = aLen - start;
  let n = bLen - start;
  if (m === 0) return n;
  if (n === 0) return m;

  // Keep the DP row sized to the shorter substring
  let s1 = a;
  let s2 = b;
  if (n > m) {
    s1 = b;
    s2 = a;
    const tmp = m;
    m = n;
    n = tmp;
  }

  if (sharedLevRow.length < n + 1) {
    sharedLevRow = new Int32Array(n + 16);
  }
  const row = sharedLevRow;
  for (let j = 0; j <= n; j++) row[j] = j;

  for (let i = 1; i <= m; i++) {
    let prevDiag = row[0];
    row[0] = i;
    const ca = s1.charCodeAt(start + i - 1);
    for (let j = 1; j <= n; j++) {
      const temp = row[j];
      const cost = ca === s2.charCodeAt(start + j - 1) ? 0 : 1;
      const ins = row[j] + 1;
      const del = row[j - 1] + 1;
      const sub = prevDiag + cost;
      row[j] = ins < del ? (ins < sub ? ins : sub) : del < sub ? del : sub;
      prevDiag = temp;
    }
  }
  return row[n];
}

/**
 * Finds the closest candidate string within a Levenshtein edit-distance threshold for typo suggestions.
 */
export function suggestClosest(
  target: string,
  candidates: Iterable<string>,
  maxDist?: number
): string | null {
  const limit = maxDist ?? Math.max(2, Math.min(4, Math.floor(target.length * 0.4)));
  const targetLower = target.toLowerCase();
  const targetLen = target.length;
  let best: string | null = null;
  let bestDist = limit + 1;

  for (const cand of candidates) {
    if (Math.abs(cand.length - targetLen) >= bestDist) continue;
    const d = levenshtein(targetLower, cand.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = cand;
      if (d === 0) break;
    }
  }
  return bestDist <= limit ? best : null;
}

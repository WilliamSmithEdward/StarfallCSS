import { toSfCssVar } from './dom.js';

export interface SfThemeInput {
  [key: string]: string | number | SfThemeInput | null | undefined;
}

export interface SfThemeOptions {
  /** Element to apply CSS custom properties onto. Defaults to `document.documentElement`. */
  target?: HTMLElement;
  /** Optional `data-theme` mode ('dark' | 'light') to set on the target element. */
  mode?: 'dark' | 'light';
  /** Optional opt-in to auto-derive WCAG AA `color.brand` & `color.on-brand` from `color.primary`. Defaults to false (use `sf.brand()` for 1-line seed derivation). */
  autoBrand?: boolean;
}

export interface SfBrandOptions extends SfThemeOptions {
  /** Optional `$color.secondary` seed hex (auto-adjusted for foreground contrast when provided). */
  secondary?: string;
}

export interface SfThemeHandle {
  applied: Record<string, string>;
  reset(): void;
}

export type SfRgbTuple = [number, number, number];

export function parseHexRgb(hex: string): SfRgbTuple | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function rgbToHex([r, g, b]: SfRgbTuple): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function relativeLuminance([r, g, b]: SfRgbTuple): number {
  const chan = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

export function wcagContrastRatio(a: SfRgbTuple, b: SfRgbTuple): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function ensureWcagContrast(
  fg: SfRgbTuple,
  bg: SfRgbTuple,
  minRatio: number,
  preferLighter: boolean
): string {
  if (wcagContrastRatio(fg, bg) >= minRatio) return rgbToHex(fg);
  const pole: SfRgbTuple = preferLighter ? [255, 255, 255] : [0, 0, 0];
  let lo = 0;
  let hi = 1;
  let best = pole;
  for (let step = 0; step < 14; step++) {
    const mid = (lo + hi) / 2;
    const candidate: SfRgbTuple = [
      fg[0] + (pole[0] - fg[0]) * mid,
      fg[1] + (pole[1] - fg[1]) * mid,
      fg[2] + (pole[2] - fg[2]) * mid,
    ];
    if (wcagContrastRatio(candidate, bg) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return rgbToHex(best);
}

const DEFAULT_DARK_SURFACE_RGB: SfRgbTuple = [20, 30, 54];
const DEFAULT_LIGHT_SURFACE_RGB: SfRgbTuple = [233, 239, 250];

function defaultSurfaceRgb(mode: 'light' | 'dark'): SfRgbTuple {
  return mode === 'dark' ? DEFAULT_DARK_SURFACE_RGB : DEFAULT_LIGHT_SURFACE_RGB;
}

function adjustColorForSurface(color: string, surfRgb: SfRgbTuple, mode: 'light' | 'dark'): string {
  const rgb = parseHexRgb(color);
  return rgb ? ensureWcagContrast(rgb, surfRgb, 4.7, mode === 'dark') : color;
}

/**
 * Derives WCAG 2.1 AA-compliant foreground `primary`, solid button `brand`, and `onBrand` tokens
 * from a single brand seed color against either Light or Dark surfaces.
 */
export function deriveAccessibleBrandTokens(
  seedColor: string,
  surfaceHex: string,
  mode: 'light' | 'dark',
  adjustPrimaryForSurface: boolean = true
): { primary: string; brand: string; onBrand: string } {
  const seedRgb = parseHexRgb(seedColor);
  // Default fallback surfaces use surface-2 (brightest dark card / darkest light card) so >= 4.7:1 holds across bg, surface, and surface-2!
  const surfRgb = parseHexRgb(surfaceHex) ?? defaultSurfaceRgb(mode);

  if (!seedRgb) {
    return {
      primary: seedColor,
      brand: `color-mix(in oklab, ${seedColor}, black 28%)`,
      onBrand: '#f8fafc',
    };
  }

  const primary = adjustPrimaryForSurface
    ? ensureWcagContrast(seedRgb, surfRgb, 4.7, mode === 'dark')
    : rgbToHex(seedRgb);

  const lightInk: SfRgbTuple = [248, 250, 252];
  const brand = ensureWcagContrast(seedRgb, lightInk, 4.85, false);

  return {
    primary,
    brand,
    onBrand: rgbToHex(lightInk),
  };
}

function detectActiveThemeMode(
  target: HTMLElement | null,
  explicitMode?: 'dark' | 'light'
): 'dark' | 'light' {
  if (explicitMode) return explicitMode;
  const attr =
    target?.getAttribute('data-theme') ??
    target?.closest?.('[data-theme]')?.getAttribute('data-theme') ??
    (typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null);
  if (attr === 'light') return 'light';
  if (attr === 'dark') return 'dark';
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function readReferenceSurfaceHex(target: HTMLElement | null, mode: 'dark' | 'light'): string {
  const fallback = mode === 'dark' ? '#141e36' : '#e9effa';
  if (
    target &&
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    typeof getComputedStyle === 'function'
  ) {
    // Only trust target's live computed surface when target is ALREADY in `mode`
    // (prevents reading stale dark surface-2 before `data-theme="light"` is applied!)
    const domMode = detectActiveThemeMode(target);
    if (domMode === mode) {
      try {
        const s2 = getComputedStyle(target).getPropertyValue('--sf-color-surface-2').trim();
        const rgb = parseHexRgb(s2);
        if (rgb) {
          const lum = relativeLuminance(rgb);
          if ((mode === 'dark' && lum < 0.35) || (mode === 'light' && lum > 0.45)) {
            return s2;
          }
        }
      } catch {
        // Fallback to canonical default surface-2 reference
      }
    }
  }
  return fallback;
}

function flattenThemeTokens(
  obj: SfThemeInput,
  prefix: string = '',
  out: Record<string, string | null> = {}
): Record<string, string | null> {
  for (const [rawKey, val] of Object.entries(obj)) {
    const cleanKey = rawKey.replace(/^\$/, '');
    if (val && typeof val === 'object') {
      flattenThemeTokens(val, prefix ? `${prefix}.${cleanKey}` : cleanKey, out);
      continue;
    }
    const fullPath = prefix ? `${prefix}.${cleanKey}` : cleanKey;
    const cssVar = toSfCssVar(fullPath);
    out[cssVar] = val === null || val === undefined || val === '' ? null : String(val);
  }
  return out;
}

/**
 * Applies flat (`'color.primary'`) or nested (`{ color: { primary: '#34d399' } }`) Starfall design tokens
 * live onto `:root` (or any scoped DOM container), returning a one-call `.reset()` handle.
 */
export function sfTheme(tokens: SfThemeInput, options: SfThemeOptions = {}): SfThemeHandle {
  const target =
    options.target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const prevMode = target?.getAttribute('data-theme') ?? null;
  const flat = flattenThemeTokens(tokens);

  // Optional opt-in WCAG AA solid brand + foreground derivation when `autoBrand: true`
  if (
    options.autoBrand === true &&
    flat['--sf-color-primary'] &&
    parseHexRgb(flat['--sf-color-primary']) &&
    !('--sf-color-brand' in flat)
  ) {
    const activeMode = detectActiveThemeMode(target, options.mode);
    const refSurface = readReferenceSurfaceHex(target, activeMode);
    const derived = deriveAccessibleBrandTokens(
      flat['--sf-color-primary'],
      refSurface,
      activeMode,
      true
    );
    flat['--sf-color-primary'] = derived.primary;
    flat['--sf-color-brand'] = derived.brand;
    if (!('--sf-color-on-brand' in flat)) {
      flat['--sf-color-on-brand'] = derived.onBrand;
    }
  }

  const prevValues: Record<string, string> = {};
  const applied: Record<string, string> = {};

  if (target) {
    if (options.mode) {
      target.setAttribute('data-theme', options.mode);
    }
    for (const [cssVar, nextVal] of Object.entries(flat)) {
      prevValues[cssVar] = target.style.getPropertyValue(cssVar);
      if (nextVal === null) {
        target.style.removeProperty(cssVar);
      } else {
        target.style.setProperty(cssVar, nextVal);
        applied[cssVar] = nextVal;
      }
    }
  } else {
    for (const [cssVar, nextVal] of Object.entries(flat)) {
      if (nextVal !== null) applied[cssVar] = nextVal;
    }
  }

  return {
    applied,
    reset() {
      if (!target) return;
      if (options.mode) {
        if (prevMode === null) target.removeAttribute('data-theme');
        else target.setAttribute('data-theme', prevMode);
      }
      for (const [cssVar, oldVal] of Object.entries(prevValues)) {
        if (oldVal) target.style.setProperty(cssVar, oldVal);
        else target.style.removeProperty(cssVar);
      }
    },
  };
}

/**
 * One-line WCAG 2.1 AA live brand & accent palette applicator.
 * Pass 1 or 2 seed hex colors (`sf.brand('#34d399', '#38bdf8')`) and Starfall automatically derives
 * accessible foreground `primary`, `accent`, solid button `brand`, and `on-brand` tokens for the
 * active Light or Dark surface, returning a `.reset()` handle.
 */
export function sfBrand(
  primaryHex: string,
  accentHex?: string | SfBrandOptions,
  maybeOptions?: SfBrandOptions
): SfThemeHandle {
  const accent = typeof accentHex === 'string' ? accentHex : undefined;
  const opts: SfBrandOptions =
    (typeof accentHex === 'object' && accentHex !== null ? accentHex : maybeOptions) ?? {};

  const target = opts.target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const mode = detectActiveThemeMode(target, opts.mode);
  const refSurface = readReferenceSurfaceHex(target, mode);
  const surfRgb: SfRgbTuple = parseHexRgb(refSurface) ?? defaultSurfaceRgb(mode);

  const derived = deriveAccessibleBrandTokens(primaryHex, refSurface, mode, true);
  const colorPatch: Record<string, string> = {
    primary: derived.primary,
    brand: derived.brand,
    'on-brand': derived.onBrand,
  };

  if (accent) {
    colorPatch.accent = adjustColorForSurface(accent, surfRgb, mode);
  }

  if (opts.secondary) {
    colorPatch.secondary = adjustColorForSurface(opts.secondary, surfRgb, mode);
  }

  return sfTheme({ color: colorPatch }, { ...opts, autoBrand: false });
}

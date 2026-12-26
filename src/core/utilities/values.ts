import { decodeArbitraryCssValue } from '../filters.js';
import { SYSTEM_COLOR_TOKENS, tokenToCssVar } from '../theme.js';
import {
  BLUR_SIZES,
  HEX_COLOR_RE,
  KNOWN_RADIUS_SCALES,
  MAX_WIDTHS,
  NAMED_COLORS,
  SYSTEM_COLOR_NAME_MAP,
} from './tables.js';

export function isRawCssUnit(val: string): boolean {
  return (
    val === '0' ||
    val === 'auto' ||
    /^-?\d+(\.\d+)?(px|rem|em|%|vh|vw|dvh|dvw|lvh|lvw|svh|svw|ch|ex|cap|ic|lh|rlh|vmin|vmax|vi|vb|cqw|cqh|cqi|cqb|fr)$/.test(
      val
    )
  );
}

export function isCssMathOrVarFunction(val: string): boolean {
  return (
    val.endsWith(')') &&
    (val.startsWith('calc(') ||
      val.startsWith('min(') ||
      val.startsWith('max(') ||
      val.startsWith('clamp(') ||
      val.startsWith('var(') ||
      val.startsWith('env('))
  );
}

export const KNOWN_THEME_SPACES = new Set([
  '0',
  '0.5',
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '5',
  '6',
  '7',
  '8',
  '10',
  '12',
  '14',
  '16',
  '20',
  '24',
]);

export const TOKEN_REF_RE = /^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/;

export function tryResolveSpaceValue(val: string, allowAuto: boolean = true): string | null {
  if (val === '0') return '0px';
  if (val === 'px') return '1px';
  if (val === 'auto') return allowAuto ? 'auto' : null;
  if (isRawCssUnit(val)) return val;
  if (isCssMathOrVarFunction(val)) return decodeArbitraryCssValue(val);
  if (TOKEN_REF_RE.test(val)) return tokenToCssVar(val);
  // Negative spacing e.g. -2
  if (val.startsWith('-') && /^\d+(\.\d+)?$/.test(val.slice(1))) {
    const pos = val.slice(1);
    if (KNOWN_THEME_SPACES.has(pos)) {
      return `calc(${tokenToCssVar(`space.${pos}`)} * -1)`;
    }
    return `-${Number(pos) * 0.25}rem`;
  }
  if (/^\d+(\.\d+)?$/.test(val)) {
    if (KNOWN_THEME_SPACES.has(val)) {
      return tokenToCssVar(`space.${val}`);
    }
    return `${Number(val) * 0.25}rem`;
  }
  return null;
}

export function resolveSpaceValue(val: string): string {
  return tryResolveSpaceValue(val, true) ?? val;
}

export function tryResolveSizeValue(val: string, axis: 'w' | 'h' | 'max-w' = 'w'): string | null {
  if (axis === 'max-w' && Object.hasOwn(MAX_WIDTHS, val)) return MAX_WIDTHS[val];
  if (val === 'full') return '100%';
  if (val === 'screen') return axis === 'h' ? '100dvh' : '100vw';
  if (
    val === 'dvh' ||
    val === 'svh' ||
    val === 'lvh' ||
    val === 'dvw' ||
    val === 'svw' ||
    val === 'lvw'
  ) {
    return `100${val}`;
  }
  if (val === 'auto' || val === 'none') return val;
  if (val === 'fit') return 'fit-content';
  if (val === 'min') return 'min-content';
  if (val === 'max') return 'max-content';

  // Fractions like 1/2, 2/3, 3/4
  const fracMatch = val.match(/^(\d+)\/(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0) {
      return `${Math.round((num / den) * 1000000) / 10000}%`;
    }
  }

  return tryResolveSpaceValue(val, true);
}

export function resolveSizeValue(val: string, axis: 'w' | 'h' | 'max-w' = 'w'): string {
  return tryResolveSizeValue(val, axis) ?? val;
}

export function resolveColorValue(raw: string): string | null {
  if (!raw) return null;

  // Support `primary/15` or `#38bdf8/25` inline opacity shorthand (only when `/` is outside CSS function parens)
  const lastCloseParen = raw.lastIndexOf(')');
  const slashIdx = raw.lastIndexOf('/');
  if (slashIdx > 0 && slashIdx > lastCloseParen) {
    const basePart = raw.slice(0, slashIdx);
    const alphaPart = raw.slice(slashIdx + 1);
    if (!/^\d+(?:\.\d+)?%?$/.test(alphaPart)) return null;
    const resolvedBase = resolveColorValue(basePart);
    if (!resolvedBase) return null;
    const pct = alphaPart.endsWith('%') ? alphaPart : `${alphaPart}%`;
    return `color-mix(in oklab, ${resolvedBase} ${pct}, transparent)`;
  }

  if (raw === 'transparent' || raw === 'currentColor') return raw;
  if (raw === 'current') return 'currentColor';
  if (SYSTEM_COLOR_NAME_MAP.has(raw)) {
    return SYSTEM_COLOR_NAME_MAP.get(raw)!;
  }
  if (NAMED_COLORS.has(raw)) {
    return tokenToCssVar(`color.${raw}`);
  }
  if (raw.startsWith('$')) {
    const cleanSys = raw.slice(1);
    if (Object.hasOwn(SYSTEM_COLOR_TOKENS, cleanSys)) {
      return SYSTEM_COLOR_TOKENS[cleanSys];
    }
    return tokenToCssVar(raw);
  }
  if (HEX_COLOR_RE.test(raw)) {
    return raw;
  }
  if (raw.endsWith(')')) {
    if (raw.startsWith('var(')) {
      const inner = raw.slice(4, -1);
      const commaIdx = inner.indexOf(',');
      if (commaIdx === -1) return raw;
      const varName = inner.slice(0, commaIdx);
      const fallback = decodeArbitraryCssValue(inner.slice(commaIdx + 1));
      return `var(${varName},${fallback})`;
    }
    if (
      raw.startsWith('rgb(') ||
      raw.startsWith('rgba(') ||
      raw.startsWith('hsl(') ||
      raw.startsWith('hsla(') ||
      raw.startsWith('oklch(') ||
      raw.startsWith('oklab(') ||
      raw.startsWith('color-mix(')
    ) {
      return decodeArbitraryCssValue(raw);
    }
  }
  return null;
}

export function resolveRadiusValue(val: string): string | null {
  if (KNOWN_RADIUS_SCALES.has(val)) {
    return tokenToCssVar(`radius.${val}`);
  }
  if (val.startsWith('$')) {
    return tokenToCssVar(val);
  }
  return isRawCssUnit(val) ? val : null;
}

export function tryResolveLengthOrNumberPx(val: string): string | null {
  if (/^-?\d+(?:\.\d+)?$/.test(val)) return `${val}px`;
  if (isRawCssUnit(val) && val !== 'auto') return val;
  if (isCssMathOrVarFunction(val)) return decodeArbitraryCssValue(val);
  if (TOKEN_REF_RE.test(val)) return tokenToCssVar(val);
  return null;
}

export function isColorLikeValue(val: string): boolean {
  return (
    val.startsWith('#') ||
    val.startsWith('rgb') ||
    val.startsWith('hsl') ||
    val.startsWith('okl') ||
    val.startsWith('color-mix(') ||
    val.startsWith('var(--sf-color-') ||
    val === 'currentColor' ||
    val === 'transparent'
  );
}

export function resolveBlurValue(val: string): string | null {
  return Object.hasOwn(BLUR_SIZES, val)
    ? BLUR_SIZES[val]
    : val.startsWith('$')
      ? tokenToCssVar(val)
      : isRawCssUnit(val)
        ? val
        : null;
}

export function resolveTimeValue(val: string): string | null {
  if (val.startsWith('$')) return tokenToCssVar(val);
  if (!/^\d+(?:\.\d+)?(?:ms|s)?$/.test(val)) return null;
  return /^\d+(?:\.\d+)?$/.test(val) ? `${val}ms` : val;
}

export function parseWidthColorPair(val: string): { width: string; color: string } | null {
  const compoundColon = val.indexOf(':');
  if (compoundColon <= 0) return null;
  const wRaw = val.slice(0, compoundColon);
  const cRaw = val.slice(compoundColon + 1);
  const width = /^\d+$/.test(wRaw) ? `${wRaw}px` : isRawCssUnit(wRaw) ? wRaw : null;
  const color = resolveColorValue(cRaw);
  return width && color ? { width, color } : null;
}

export function resolveBorderDeclarations(
  props: string[],
  val: string
): Array<[string, string]> | null {
  if (val === '0' || val === 'none') {
    return props.map((p) => [p, 'none']);
  }
  // Compound `width:color` shorthand e.g. `border:2:primary/50` or `border-l:3:accent`
  const pair = parseWidthColorPair(val);
  if (pair) {
    return props.map((p) => [p, `${pair.width} solid ${pair.color}`]);
  }
  if (/^\d+$/.test(val)) {
    return props.map((p) => [p, `${val}px solid var(--sf-color-border)`]);
  }
  const c = resolveColorValue(val);
  if (c) {
    return props.map((p) => [`${p}-color`, c]);
  }
  if (isRawCssUnit(val)) {
    return props.map((p) => [`${p}-width`, val]);
  }
  return null;
}

export const VALID_PLACE_KEYWORDS = new Set(['start', 'end', 'center', 'stretch', 'baseline']);

export function isValidPlaceItems(val: string): boolean {
  const parts = val.split('_').filter(Boolean);
  return (
    (parts.length === 1 || parts.length === 2) && parts.every((p) => VALID_PLACE_KEYWORDS.has(p))
  );
}

export function isValidFlexShorthand(val: string): boolean {
  const parts = decodeArbitraryCssValue(val).split(/\s+/).filter(Boolean);
  if (parts.length === 0 || parts.length > 3) return false;
  return parts.every(
    (p) =>
      p === 'auto' ||
      p === 'content' ||
      p === 'none' ||
      p === 'initial' ||
      /^\d+(?:\.\d+)?$/.test(p) ||
      isRawCssUnit(p) ||
      p.startsWith('var(') ||
      p.startsWith('calc(')
  );
}

export function isValidGridTrackList(val: string): boolean {
  const decoded = decodeArbitraryCssValue(val).trim();
  if (!decoded) return false;
  if (
    decoded.startsWith('repeat(') ||
    decoded.startsWith('minmax(') ||
    decoded.startsWith('fit-content(') ||
    decoded.startsWith('var(')
  ) {
    return decoded.endsWith(')');
  }
  const atoms = decoded.split(/\s+/).filter(Boolean);
  return (
    atoms.length > 0 &&
    atoms.every(
      (a) =>
        a === 'auto' ||
        a === 'min-content' ||
        a === 'max-content' ||
        isRawCssUnit(a) ||
        a.startsWith('minmax(') ||
        a.startsWith('fit-content(') ||
        a.startsWith('repeat(') ||
        a.startsWith('var(') ||
        a.startsWith('calc(') ||
        a.startsWith('clamp(')
    )
  );
}

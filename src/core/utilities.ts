import { buildFluidClamp, decodeArbitraryCssValue } from './filters.js';
import { DEFAULT_BREAKPOINTS, suggestClosest, tokenToCssVar, tokenToCssVarName } from './theme.js';

export interface ResolvedUtility {
  rawToken: string;
  layer: 'utilities' | 'states' | 'overrides';
  declarations: Array<[string, string]>;
  pseudoSuffix?: string;
  extraHoverDeclarations?: Array<[string, string]>;
  extraActiveDeclarations?: Array<[string, string]>;
  extraSelectorRules?: Array<{ suffix: string; declarations: Array<[string, string]> }>;
  mediaQuery?: string;
  containerQuery?: string;
  themeScope?: 'dark' | 'light';
  groupState?: string;
  peerState?: string;
  keyframeName?: string;
}

export const DEFAULT_CONTAINERS: Record<string, string> = {
  'cq-xs': '240px',
  'cq-sm': '340px',
  'cq-md': '480px',
  'cq-lg': '640px',
  'cq-xl': '800px',
};

export const KEYFRAME_DEFINITIONS: Record<string, string> = {
  'sf-rise': `@keyframes sf-rise {\n  from { opacity: 0; transform: translateY(14px); }\n  to { opacity: 1; transform: translateY(0); }\n}`,
  'sf-fade': `@keyframes sf-fade {\n  from { opacity: 0; }\n  to { opacity: 1; }\n}`,
  'sf-pop': `@keyframes sf-pop {\n  0% { opacity: 0; transform: scale(0.92); }\n  100% { opacity: 1; transform: scale(1); }\n}`,
  'sf-float': `@keyframes sf-float {\n  0%, 100% { transform: translateY(0); }\n  50% { transform: translateY(-6px); }\n}`,
  'sf-pulse': `@keyframes sf-pulse {\n  0%, 100% { opacity: 1; }\n  50% { opacity: 0.52; }\n}`,
  'sf-spin': `@keyframes sf-spin {\n  to { transform: rotate(360deg); }\n}`,
  'sf-shimmer': `@keyframes sf-shimmer {\n  0% { background-position: 200% 0; }\n  100% { background-position: -200% 0; }\n}`,
};

export const KNOWN_UTILITY_EXAMPLES: string[] = [
  'row',
  'inline-row',
  'col',
  'stack',
  'grid',
  'cols:3',
  'gap:4',
  'center',
  'middle',
  'between',
  'pad:4',
  'px:4',
  'py:2',
  'm:0',
  'mx:auto',
  'w:full',
  'h:full',
  'max-w:md',
  'bg:surface',
  'bg:primary/15',
  'text:sm',
  'text:muted',
  'font:bold',
  'font:mono',
  'border',
  'radius:xl',
  'pill',
  'glass',
  'glow',
  'gradient-text',
  'shadow:lg',
  'lift',
  'press',
  'transition',
  'animate:rise',
  'animate:float',
  'container',
  'hstack',
  'vstack',
  'auto-grid',
  'auto-grid:240px',
  'stagger',
  'stagger:70ms',
  'divide-y',
  'divide-x',
  'circle',
  'rounded',
  'collapse-rows',
  'expand-rows',
  'balance',
  'pretty',
  'tabular-nums',
  'subgrid',
  'cover',
  'contain',
];

function buildStaggerRules(): Array<{ suffix: string; declarations: Array<[string, string]> }> {
  const rules: Array<{ suffix: string; declarations: Array<[string, string]> }> = [];
  for (let n = 2; n <= 12; n++) {
    rules.push({
      suffix: ` > :nth-child(${n})`,
      declarations: [['animation-delay', `calc(var(--sf-stagger, 65ms) * ${n - 1})`]],
    });
  }
  return rules;
}

const STAGGER_RULES = buildStaggerRules();

const NAMED_COLORS = new Set([
  'primary',
  'brand',
  'on-brand',
  'accent',
  'secondary',
  'success',
  'warning',
  'danger',
  'info',
  'bg',
  'surface',
  'surface-2',
  'surface-3',
  'fg',
  'muted',
  'subtle',
  'border',
  'border-strong',
  'white',
  'black',
]);

const TEXT_SIZES: Record<string, [string, string]> = {
  xs: ['var(--sf-text-xs)', '1rem'],
  sm: ['var(--sf-text-sm)', '1.25rem'],
  base: ['var(--sf-text-base)', '1.5rem'],
  lg: ['var(--sf-text-lg)', '1.75rem'],
  xl: ['var(--sf-text-xl)', '1.75rem'],
  '2xl': ['var(--sf-text-2xl)', '2rem'],
  '3xl': ['var(--sf-text-3xl)', '2.25rem'],
  '4xl': ['var(--sf-text-4xl)', '2.5rem'],
  '5xl': ['var(--sf-text-5xl)', '1.1'],
  '6xl': ['var(--sf-text-6xl)', '1.05'],
};

const FONT_WEIGHTS: Record<string, string> = {
  thin: '100',
  light: '300',
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900',
};

const MAX_WIDTHS: Record<string, string> = {
  xs: '20rem',
  sm: '24rem',
  md: '28rem',
  lg: '32rem',
  xl: '36rem',
  '2xl': '42rem',
  '3xl': '48rem',
  '4xl': '56rem',
  '5xl': '64rem',
  '6xl': '72rem',
  '7xl': '80rem',
  prose: '65ch',
  full: '100%',
  screen: '100vw',
  none: 'none',
};

const FLUID_SPACE_PROPS: Record<string, string> = {
  'fluid-pad': 'padding',
  'fluid-p': 'padding',
  'fluid-px': 'padding-inline',
  'fluid-py': 'padding-block',
  'fluid-gap': 'gap',
  'fluid-m': 'margin',
  'fluid-mt': 'margin-top',
  'fluid-mb': 'margin-bottom',
};

const KNOWN_UTILITY_KEYS = [
  'cols',
  'rows',
  'order',
  'auto-grid',
  'stagger',
  'span',
  'row-span',
  'fit',
  'object',
  'gap',
  'gap-x',
  'gap-y',
  'space-y',
  'space-x',
  'items',
  'justify',
  'content',
  'place-items',
  'self',
  'flex',
  'grow',
  'shrink',
  'p',
  'pad',
  'px',
  'py',
  'pt',
  'pr',
  'pb',
  'pl',
  'm',
  'mx',
  'my',
  'mt',
  'mr',
  'mb',
  'ml',
  'w',
  'h',
  'size',
  'square',
  'circle',
  'min-w',
  'max-w',
  'min-h',
  'max-h',
  'aspect',
  'bg',
  'fg',
  'color',
  'text',
  'border',
  'border-t',
  'border-b',
  'border-l',
  'border-r',
  'border-x',
  'border-y',
  'border-w',
  'radius',
  'radius-t',
  'radius-b',
  'radius-l',
  'radius-r',
  'rounded',
  'shadow',
  'ring',
  'font',
  'leading',
  'tracking',
  'align',
  'line-clamp',
  'truncate',
  'opacity',
  'blur',
  'backdrop',
  'scrollbar',
  'scale',
  'x',
  'y',
  'rotate',
  'glow',
  'gradient-text',
  'bg-gradient',
  'gradient',
  'from',
  'via',
  'to',
  'animate',
  'delay',
  'duration',
  'fluid-text',
  ...Object.keys(FLUID_SPACE_PROPS),
  'cursor',
  'select',
  'pointer',
  'outline',
  'outline-offset',
  'accent',
  'caret',
  'resize',
  'isolation',
  'whitespace',
  'appearance',
  'table',
  'list',
  'overflow',
  'overflow-x',
  'overflow-y',
  'inset',
  'top',
  'right',
  'bottom',
  'left',
  'z',
];

const BLUR_SIZES: Record<string, string> = {
  none: '0px',
  xs: '2px',
  sm: '4px',
  md: '8px',
  lg: '16px',
  xl: '24px',
  '2xl': '40px',
};

export const STATE_PSEUDO_MAP: Record<string, string> = {
  hover: ':hover',
  focus: ':focus-visible',
  'focus-within': ':focus-within',
  active: ':active',
  disabled: ':is(:disabled, [aria-disabled="true"], [data-disabled])',
  busy: '[aria-busy="true"]',
  loading: ':is([aria-busy="true"], [data-loading="true"])',
  selected: ':is([aria-selected="true"], [data-selected="true"], [data-state="active"])',
  open: ':is([open], :popover-open, [aria-expanded="true"], [data-state="open"], [data-open="true"])',
  closed: ':is([aria-expanded="false"], [data-state="closed"])',
  checked: ':is(:checked, [aria-checked="true"], [data-state="checked"])',
  current: ':is([aria-current="page"], [aria-current="true"], [data-active="true"])',
  invalid: ':is(:invalid, [aria-invalid="true"], [data-invalid])',
  empty: ':empty',
  first: ':first-child',
  last: ':last-child',
  odd: ':nth-child(odd)',
  even: ':nth-child(even)',
  placeholder: '::placeholder',
  'has-checked': ':has(:is(:checked, [aria-checked="true"], [data-state="checked"]))',
  'has-focus': ':has(:focus-visible)',
  'has-invalid': ':has(:is(:invalid, [aria-invalid="true"], [data-invalid]))',
  'has-open': ':has(:is([open], :popover-open, [aria-expanded="true"], [data-state="open"]))',
};

/**
 * Resolves a named Starfall state (including `not-*` negations like `not-disabled` or `not-last`)
 * into its CSS pseudo/attribute selector suffix.
 */
export function resolveStateSelector(stateName: string): string | null {
  if (Object.hasOwn(STATE_PSEUDO_MAP, stateName)) {
    return STATE_PSEUDO_MAP[stateName];
  }
  if (stateName.startsWith('not-')) {
    const innerKey = stateName.slice('not-'.length);
    const inner = Object.hasOwn(STATE_PSEUDO_MAP, innerKey) ? STATE_PSEUDO_MAP[innerKey] : undefined;
    if (inner && !inner.startsWith('::')) {
      return `:not(${inner})`;
    }
  }
  return null;
}

function isRawCssUnit(val: string): boolean {
  return (
    val === '0' ||
    val === 'auto' ||
    /^-?\d+(\.\d+)?(px|rem|em|%|vh|vw|dvh|dvw|lvh|lvw|svh|svw|ch|ex|cap|ic|lh|rlh|vmin|vmax|vi|vb|cqw|cqh|cqi|cqb|fr)$/.test(
      val
    )
  );
}

function isCssMathOrVarFunction(val: string): boolean {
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

const KNOWN_THEME_SPACES = new Set([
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

function tryResolveSpaceValue(val: string, allowAuto: boolean = true): string | null {
  if (val === '0') return '0px';
  if (val === 'px') return '1px';
  if (val === 'auto') return allowAuto ? 'auto' : null;
  if (isRawCssUnit(val)) return val;
  if (isCssMathOrVarFunction(val)) return decodeArbitraryCssValue(val);
  if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(val)) return tokenToCssVar(val);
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

function tryResolveSizeValue(val: string, axis: 'w' | 'h' | 'max-w' = 'w'): string | null {
  if (axis === 'max-w' && Object.hasOwn(MAX_WIDTHS, val)) return MAX_WIDTHS[val];
  if (val === 'full') return '100%';
  if (val === 'screen') return axis === 'h' ? '100dvh' : '100vw';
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

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const KNOWN_RADIUS_SCALES = new Set(['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full']);
const ALLOWED_SHADOWS = new Set(['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'glow']);
const ALLOWED_ALIGNS = new Set(['left', 'center', 'right', 'justify', 'start', 'end']);
const ALLOWED_OVERFLOWS = new Set(['auto', 'hidden', 'clip', 'visible', 'scroll']);
const ALLOWED_POINTERS = new Set(['none', 'auto', 'all']);
const ALLOWED_SELECTS = new Set(['none', 'text', 'all', 'auto']);
const ALLOWED_WHITESPACE = new Set(['normal', 'nowrap', 'pre', 'pre-line', 'pre-wrap', 'break-spaces']);
const ALLOWED_CURSORS = new Set([
  'auto',
  'default',
  'pointer',
  'wait',
  'text',
  'move',
  'help',
  'not-allowed',
  'none',
  'progress',
  'grab',
  'grabbing',
  'col-resize',
  'row-resize',
  'ew-resize',
  'ns-resize',
  'zoom-in',
  'zoom-out',
]);
const LEADING_MAP: Record<string, string> = {
  none: '1',
  tight: '1.25',
  snug: '1.375',
  normal: '1.5',
  relaxed: '1.65',
  loose: '2',
};
const TRACKING_MAP: Record<string, string> = {
  tighter: '-0.04em',
  tight: '-0.02em',
  normal: '0em',
  wide: '0.03em',
  wider: '0.06em',
  widest: '0.1em',
};
const RESIZE_MAP: Record<string, string> = {
  none: 'none',
  y: 'vertical',
  vertical: 'vertical',
  x: 'horizontal',
  horizontal: 'horizontal',
  both: 'both',
};
const ANIMATE_MAP: Record<string, [string, string]> = {
  rise: ['sf-rise 520ms var(--sf-ease-out) backwards', 'sf-rise'],
  fade: ['sf-fade 420ms var(--sf-ease-out) backwards', 'sf-fade'],
  pop: ['sf-pop 380ms var(--sf-ease-spring) backwards', 'sf-pop'],
  float: ['sf-float 4.2s ease-in-out infinite', 'sf-float'],
  pulse: ['sf-pulse 2.2s ease-in-out infinite', 'sf-pulse'],
  spin: ['sf-spin 1s linear infinite', 'sf-spin'],
  shimmer: ['sf-shimmer 2.8s linear infinite', 'sf-shimmer'],
};
const GRADIENT_PRESETS: Record<string, string> = {
  brand: 'linear-gradient(135deg, var(--sf-color-primary), var(--sf-color-secondary))',
  aurora:
    'linear-gradient(135deg, color-mix(in oklab, var(--sf-color-primary) 85%, transparent), color-mix(in oklab, var(--sf-color-accent) 85%, transparent))',
  sunset: 'linear-gradient(135deg, #f43f5e, #f59e0b)',
  ocean: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
};
const GRADIENT_DIR_MAP: Record<string, string> = {
  'to-r': 'to right',
  'to-l': 'to left',
  'to-t': 'to top',
  'to-b': 'to bottom',
  'to-tr': 'to top right',
  'to-tl': 'to top left',
  'to-br': 'to bottom right',
  'to-bl': 'to bottom left',
};
const ITEMS_MAP: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  stretch: 'stretch',
  baseline: 'baseline',
};
const JUSTIFY_MAP: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  between: 'space-between',
  around: 'space-around',
  evenly: 'space-evenly',
  stretch: 'stretch',
};
const CONTENT_MAP: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  between: 'space-between',
  around: 'space-around',
  evenly: 'space-evenly',
  stretch: 'stretch',
};
const SELF_MAP: Record<string, string> = {
  auto: 'auto',
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  stretch: 'stretch',
  baseline: 'baseline',
};
const ALLOWED_OBJECT_FITS = new Set(['contain', 'cover', 'fill', 'none', 'scale-down']);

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
  if (NAMED_COLORS.has(raw)) {
    return tokenToCssVar(`color.${raw}`);
  }
  if (raw.startsWith('$')) {
    return tokenToCssVar(raw);
  }
  if (HEX_COLOR_RE.test(raw)) {
    return raw;
  }
  if (
    raw.endsWith(')') &&
    (raw.startsWith('rgb(') ||
      raw.startsWith('rgba(') ||
      raw.startsWith('hsl(') ||
      raw.startsWith('hsla(') ||
      raw.startsWith('oklch(') ||
      raw.startsWith('oklab(') ||
      raw.startsWith('color-mix(') ||
      raw.startsWith('var('))
  ) {
    return raw.replace(/_/g, ' ');
  }
  return null;
}

function resolveRadiusValue(val: string): string | null {
  if (KNOWN_RADIUS_SCALES.has(val)) {
    return tokenToCssVar(`radius.${val}`);
  }
  if (val.startsWith('$')) {
    return tokenToCssVar(val);
  }
  return isRawCssUnit(val) ? val : null;
}

function resolveBorderDeclarations(
  props: string[],
  val: string
): Array<[string, string]> | null {
  if (val === '0' || val === 'none') {
    return props.map((p) => [p, 'none']);
  }
  // Compound `width:color` shorthand e.g. `border:2:primary/50` or `border-l:3:accent`
  const compoundColon = val.indexOf(':');
  if (compoundColon > 0) {
    const wRaw = val.slice(0, compoundColon);
    const cRaw = val.slice(compoundColon + 1);
    const w = /^\d+$/.test(wRaw) ? `${wRaw}px` : isRawCssUnit(wRaw) ? wRaw : null;
    const c = resolveColorValue(cRaw);
    if (w && c) {
      return props.map((p) => [p, `${w} solid ${c}`]);
    }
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

/**
 * Resolves a core (unprefixed) Starfall utility token into CSS declarations.
 * Returns null if the token is not a recognized utility (e.g. it is a template or variant name).
 */
export function resolveCoreUtility(
  rawCoreToken: string
): {
  declarations: Array<[string, string]>;
  extraHoverDeclarations?: Array<[string, string]>;
  extraActiveDeclarations?: Array<[string, string]>;
  extraSelectorRules?: Array<{ suffix: string; declarations: Array<[string, string]> }>;
  keyframeName?: string;
} | null {
  // Normalize leading-minus negative tokens like `-mt:2`, `-mx-4`, `-top:2`, `-translate-y:2`, `-rotate:45`
  let coreToken = rawCoreToken;
  if (coreToken.startsWith('-') && !coreToken.startsWith('--')) {
    const negMatch = coreToken.match(
      /^-(m|mx|my|mt|mr|mb|ml|top|right|bottom|left|inset|x|y|translate-x|translate-y|rotate|z)(?::|-)(.+)$/
    );
    if (negMatch && !negMatch[2].startsWith('-')) {
      coreToken = `${negMatch[1]}:-${negMatch[2]}`;
    }
  }

  // 1. Arbitrary CSS escape hatch: [grid-template-columns:1fr_2fr], [border-color:$color.primary], [color:var(--my\_ink)]
  if (coreToken.startsWith('[') && coreToken.endsWith(']')) {
    const inner = coreToken.slice(1, -1);
    const colonIdx = inner.indexOf(':');
    if (colonIdx > 0) {
      const prop = inner.slice(0, colonIdx).trim();
      const rawVal = inner.slice(colonIdx + 1).trim();
      if (
        rawVal.length > 0 &&
        /^(?:--[a-zA-Z0-9_-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/.test(prop)
      ) {
        return { declarations: [[prop, decodeArbitraryCssValue(rawVal)]] };
      }
    }
    return null;
  }

  // 2. Inline CSS custom property assignment: --progress:73% or $hue:240
  if (coreToken.startsWith('--')) {
    const colonIdx = coreToken.indexOf(':');
    if (colonIdx > 2) {
      const prop = coreToken.slice(0, colonIdx);
      const rawVal = coreToken.slice(colonIdx + 1);
      if (rawVal.length > 0 && /^--[a-zA-Z0-9_-]+$/.test(prop)) {
        return { declarations: [[prop, decodeArbitraryCssValue(rawVal)]] };
      }
    }
    return null;
  }
  if (coreToken.startsWith('$')) {
    const colonIdx = coreToken.indexOf(':');
    if (colonIdx > 1) {
      const key = coreToken.slice(1, colonIdx);
      const rawVal = coreToken.slice(colonIdx + 1);
      if (rawVal.length > 0 && /^[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(key)) {
        return { declarations: [[tokenToCssVarName(key), decodeArbitraryCssValue(rawVal)]] };
      }
    }
    return null;
  }

  // 3. Standalone single-word utilities
  switch (coreToken) {
    case 'row':
    case 'flex':
      return { declarations: [['display', 'flex'], ['flex-direction', 'row']] };
    case 'hstack':
    case 'h-stack':
      return {
        declarations: [
          ['display', 'flex'],
          ['flex-direction', 'row'],
          ['align-items', 'center'],
        ],
      };
    case 'inline-row':
    case 'inline-flex':
      return { declarations: [['display', 'inline-flex'], ['flex-direction', 'row']] };
    case 'col':
    case 'stack':
    case 'flex-col':
    case 'vstack':
    case 'v-stack':
      return { declarations: [['display', 'flex'], ['flex-direction', 'column']] };
    case 'inline-col':
      return { declarations: [['display', 'inline-flex'], ['flex-direction', 'column']] };
    case 'wrap':
      return { declarations: [['flex-wrap', 'wrap']] };
    case 'nowrap':
      return { declarations: [['flex-wrap', 'nowrap']] };
    case 'grid':
      return { declarations: [['display', 'grid']] };
    case 'inline-grid':
      return { declarations: [['display', 'inline-grid']] };
    case 'subgrid':
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-rows', 'subgrid'],
        ],
      };
    case 'cover':
      return {
        declarations: [
          ['object-fit', 'cover'],
          ['width', '100%'],
          ['height', '100%'],
        ],
      };
    case 'contain':
      return { declarations: [['object-fit', 'contain']] };
    case 'balance':
      return { declarations: [['text-wrap', 'balance']] };
    case 'pretty':
      return { declarations: [['text-wrap', 'pretty']] };
    case 'tabular-nums':
      return { declarations: [['font-variant-numeric', 'tabular-nums']] };
    case 'block':
    case 'inline-block':
    case 'inline':
      return { declarations: [['display', coreToken]] };
    case 'hidden':
      return { declarations: [['display', 'none']] };
    case 'center':
    case 'items-center':
      return { declarations: [['align-items', 'center']] };
    case 'middle':
      return { declarations: [['align-items', 'center'], ['justify-content', 'center']] };
    case 'place-center':
      return { declarations: [['display', 'grid'], ['place-items', 'center']] };
    case 'between':
    case 'justify-between':
      return { declarations: [['justify-content', 'space-between']] };
    case 'around':
      return { declarations: [['justify-content', 'space-around']] };
    case 'evenly':
      return { declarations: [['justify-content', 'space-evenly']] };
    case 'start':
      return { declarations: [['align-items', 'flex-start']] };
    case 'end':
      return { declarations: [['align-items', 'flex-end']] };
    case 'stretch':
      return { declarations: [['align-items', 'stretch']] };
    case 'grow':
    case 'flex-1':
      return { declarations: [['flex', '1 1 0%']] };
    case 'auto-grid':
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-columns', 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))'],
        ],
      };
    case 'collapse-rows':
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-rows', '0fr'],
        ],
      };
    case 'expand-rows':
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-rows', '1fr'],
        ],
      };
    case 'divide-y':
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['border-top', '1px solid var(--sf-color-border)']],
          },
        ],
      };
    case 'divide-x':
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['border-left', '1px solid var(--sf-color-border)']],
          },
        ],
      };
    case 'stagger':
      return {
        declarations: [['--sf-stagger', '65ms']],
        extraSelectorRules: STAGGER_RULES,
      };
    case 'border':
      return { declarations: [['border', '1px solid var(--sf-color-border)']] };
    case 'border-t':
      return { declarations: [['border-top', '1px solid var(--sf-color-border)']] };
    case 'border-b':
      return { declarations: [['border-bottom', '1px solid var(--sf-color-border)']] };
    case 'border-l':
      return { declarations: [['border-left', '1px solid var(--sf-color-border)']] };
    case 'border-r':
      return { declarations: [['border-right', '1px solid var(--sf-color-border)']] };
    case 'border-x':
      return {
        declarations: [
          ['border-left', '1px solid var(--sf-color-border)'],
          ['border-right', '1px solid var(--sf-color-border)'],
        ],
      };
    case 'border-y':
      return {
        declarations: [
          ['border-top', '1px solid var(--sf-color-border)'],
          ['border-bottom', '1px solid var(--sf-color-border)'],
        ],
      };
    case 'pill':
    case 'circle':
      return { declarations: [['border-radius', '9999px']] };
    case 'rounded':
      return { declarations: [['border-radius', 'var(--sf-radius-lg)']] };
    case 'ring':
      return { declarations: [['box-shadow', '0 0 0 2px var(--sf-color-primary)']] };
    case 'glass':
      return {
        declarations: [
          ['background', 'color-mix(in oklab, var(--sf-color-surface) 65%, transparent)'],
          ['backdrop-filter', 'blur(16px)'],
          ['-webkit-backdrop-filter', 'blur(16px)'],
          ['border', '1px solid color-mix(in oklab, var(--sf-color-fg) 10%, transparent)'],
        ],
      };
    case 'italic':
      return { declarations: [['font-style', 'italic']] };
    case 'uppercase':
    case 'lowercase':
    case 'capitalize':
      return { declarations: [['text-transform', coreToken]] };
    case 'underline':
      return { declarations: [['text-decoration', 'underline']] };
    case 'no-underline':
      return { declarations: [['text-decoration', 'none']] };
    case 'truncate':
      return {
        declarations: [
          ['overflow', 'hidden'],
          ['text-overflow', 'ellipsis'],
          ['white-space', 'nowrap'],
        ],
      };
    case 'nowrap-text':
      return { declarations: [['white-space', 'nowrap']] };
    case 'pre':
      return { declarations: [['white-space', 'pre-wrap']] };
    case 'break-all':
      return { declarations: [['word-break', 'break-all']] };
    case 'break-words':
      return { declarations: [['overflow-wrap', 'break-word']] };
    case 'break-keep':
      return { declarations: [['word-break', 'keep-all']] };
    case 'break-normal':
      return { declarations: [['overflow-wrap', 'normal'], ['word-break', 'normal']] };
    case 'relative':
    case 'absolute':
    case 'fixed':
    case 'sticky':
    case 'static':
      return { declarations: [['position', coreToken]] };
    case 'transition':
      return {
        declarations: [
          [
            'transition',
            'transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out), background-color 180ms var(--sf-ease-out), border-color 180ms var(--sf-ease-out), color 180ms var(--sf-ease-out), opacity 180ms var(--sf-ease-out)',
          ],
        ],
      };
    case 'lift':
      return {
        declarations: [['transform', 'translateY(-3px)']],
      };
    case 'press':
      return {
        declarations: [['transform', 'scale(0.98)']],
      };
    case 'container':
      return {
        declarations: [['container-type', 'inline-size']],
      };
    case 'glow':
      return {
        declarations: [['box-shadow', 'var(--sf-shadow-glow)']],
      };
    case 'gradient-text':
      return {
        declarations: [
          [
            'background-image',
            'linear-gradient(135deg, var(--sf-color-fg) 15%, var(--sf-color-primary) 58%, var(--sf-color-accent) 100%)',
          ],
          ['-webkit-background-clip', 'text'],
          ['background-clip', 'text'],
          ['color', 'transparent'],
          ['-webkit-text-fill-color', 'transparent'],
        ],
      };
    // Telepathic one-word aliases so developers never get tripped up by prefixes
    case 'bold':
      return { declarations: [['font-weight', '700']] };
    case 'semibold':
      return { declarations: [['font-weight', '600']] };
    case 'medium':
      return { declarations: [['font-weight', '500']] };
    case 'mono':
      return { declarations: [['font-family', 'var(--sf-font-mono)']] };
    case 'sans':
      return { declarations: [['font-family', 'var(--sf-font-sans)']] };
    case 'pointer':
      return { declarations: [['cursor', 'pointer']] };
    case 'no-select':
      return { declarations: [['user-select', 'none']] };
    case 'divider':
      return {
        declarations: [
          ['width', '100%'],
          ['height', '1px'],
          ['background', 'var(--sf-color-border)'],
          ['border', 'none'],
        ],
      };
    case 'skeleton':
      return {
        declarations: [
          [
            'background-image',
            'linear-gradient(90deg, var(--sf-color-surface-2) 0%, var(--sf-color-surface-3) 50%, var(--sf-color-surface-2) 100%)',
          ],
          ['background-size', '200% 100%'],
          ['animation', 'sf-shimmer 2.2s linear infinite'],
        ],
        keyframeName: 'sf-shimmer',
      };
    case 'sr-only':
      return {
        declarations: [
          ['position', 'absolute'],
          ['width', '1px'],
          ['height', '1px'],
          ['padding', '0'],
          ['margin', '-1px'],
          ['overflow', 'hidden'],
          ['clip', 'rect(0, 0, 0, 0)'],
          ['white-space', 'nowrap'],
          ['border-width', '0'],
        ],
      };
    case 'not-sr-only':
      return {
        declarations: [
          ['position', 'static'],
          ['width', 'auto'],
          ['height', 'auto'],
          ['padding', '0'],
          ['margin', '0'],
          ['overflow', 'visible'],
          ['clip', 'auto'],
          ['white-space', 'normal'],
        ],
      };
    case 'border-collapse':
      return { declarations: [['border-collapse', 'collapse']] };
    case 'border-separate':
      return { declarations: [['border-collapse', 'separate']] };
    case 'table-fixed':
      return { declarations: [['table-layout', 'fixed']] };
    case 'table-auto':
      return { declarations: [['table-layout', 'auto']] };
    case 'list-none':
      return { declarations: [['list-style-type', 'none']] };
    case 'appearance-none':
      return {
        declarations: [
          ['appearance', 'none'],
          ['-webkit-appearance', 'none'],
        ],
      };
    case 'scroll-smooth':
      return { declarations: [['scroll-behavior', 'smooth']] };
    case 'isolate':
      return { declarations: [['isolation', 'isolate']] };
    case 'outline-none':
      return { declarations: [['outline', 'none']] };
  }

  // 4. Key:Value utilities (also accept unambiguous hyphen form like pad-4, gap-3, rounded-lg)
  let key = '';
  let val = '';
  const colonIdx = coreToken.indexOf(':');
  if (colonIdx > 0) {
    key = coreToken.slice(0, colonIdx);
    val = coreToken.slice(colonIdx + 1);
  } else {
    const hyphenMatch = coreToken.match(
      /^(p|pad|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|gap|w|h|radius|rounded|shadow|cols|span|z|opacity)-(.+)$/
    );
    if (hyphenMatch) {
      key = hyphenMatch[1];
      val = hyphenMatch[2];
    }
  }

  if (!key || !val) return null;

  // 4a. First-class bracketed arbitrary value on any utility key:
  // e.g. `w:[calc(100%_-_2rem)]`, `cols:[220px_1fr]`, `shadow:[0_12px_32px_rgb(0_0_0/0.3)]`, `bg:[$color.primary]`
  if (val.startsWith('[') && val.endsWith(']')) {
    const arb = decodeArbitraryCssValue(val.slice(1, -1).trim());
    if (!arb) return null;
    const resolvedArb = resolveBracketedUtilityKey(key, arb);
    if (resolvedArb) return resolvedArb;
    return null;
  }

  switch (key) {
    // Grid & Flex
    case 'cols':
      if (val === 'auto-fit' || val === 'auto-fill') {
        return {
          declarations: [['grid-template-columns', `repeat(${val}, minmax(220px, 1fr))`]],
        };
      }
      if (val === 'none' || val === 'subgrid') {
        return { declarations: [['grid-template-columns', val]] };
      }
      if (/^\d+$/.test(val)) {
        return {
          declarations: [['grid-template-columns', `repeat(${val}, minmax(0, 1fr))`]],
        };
      }
      return isValidGridTrackList(val)
        ? { declarations: [['grid-template-columns', decodeArbitraryCssValue(val)]] }
        : null;
    case 'rows':
      if (val === 'none' || val === 'subgrid') {
        return { declarations: [['grid-template-rows', val]] };
      }
      if (/^\d+$/.test(val)) {
        return {
          declarations: [['grid-template-rows', `repeat(${val}, minmax(0, 1fr))`]],
        };
      }
      return isValidGridTrackList(val)
        ? { declarations: [['grid-template-rows', decodeArbitraryCssValue(val)]] }
        : null;
    case 'order':
      if (val === 'first') return { declarations: [['order', '-9999']] };
      if (val === 'last') return { declarations: [['order', '9999']] };
      if (val === 'none') return { declarations: [['order', '0']] };
      return /^-?\d+$/.test(val) ? { declarations: [['order', val]] } : null;
    case 'auto-grid': {
      const minW = tryResolveSizeValue(val, 'w');
      if (!minW) return null;
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-columns', `repeat(auto-fit, minmax(min(100%, ${minW}), 1fr))`],
        ],
      };
    }
    case 'stagger': {
      let step: string | null = null;
      if (/^\d+$/.test(val)) step = `${val}ms`;
      else if (/^\d+(?:\.\d+)?(?:ms|s)$/.test(val)) step = val;
      else if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(val)) step = tokenToCssVar(val);
      else if (isCssMathOrVarFunction(val)) step = decodeArbitraryCssValue(val);
      if (!step) return null;
      return {
        declarations: [['--sf-stagger', step]],
        extraSelectorRules: STAGGER_RULES,
      };
    }
    case 'span':
      if (val === 'full') return { declarations: [['grid-column', '1 / -1']] };
      return /^\d+$/.test(val) ? { declarations: [['grid-column', `span ${val} / span ${val}`]] } : null;
    case 'row-span':
      if (val === 'full') return { declarations: [['grid-row', '1 / -1']] };
      return /^\d+$/.test(val) ? { declarations: [['grid-row', `span ${val} / span ${val}`]] } : null;
    case 'fit':
    case 'object':
      return ALLOWED_OBJECT_FITS.has(val) ? { declarations: [['object-fit', val]] } : null;
    case 'gap': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['gap', sp]] } : null;
    }
    case 'gap-x': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['column-gap', sp]] } : null;
    }
    case 'gap-y': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['row-gap', sp]] } : null;
    }
    case 'space-y': {
      const sp = tryResolveSpaceValue(val, true);
      if (!sp) return null;
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['margin-top', sp]],
          },
        ],
      };
    }
    case 'space-x': {
      const sp = tryResolveSpaceValue(val, true);
      if (!sp) return null;
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['margin-left', sp]],
          },
        ],
      };
    }
    case 'items':
      return Object.hasOwn(ITEMS_MAP, val) ? { declarations: [['align-items', ITEMS_MAP[val]]] } : null;
    case 'justify':
      return Object.hasOwn(JUSTIFY_MAP, val) ? { declarations: [['justify-content', JUSTIFY_MAP[val]]] } : null;
    case 'content':
      return Object.hasOwn(CONTENT_MAP, val) ? { declarations: [['align-content', CONTENT_MAP[val]]] } : null;
    case 'place-items':
      return isValidPlaceItems(val)
        ? { declarations: [['place-items', val.replace(/_/g, ' ')]] }
        : null;
    case 'self':
      return Object.hasOwn(SELF_MAP, val) ? { declarations: [['align-self', SELF_MAP[val]]] } : null;
    case 'flex':
      if (val === '1') return { declarations: [['flex', '1 1 0%']] };
      if (val === 'auto') return { declarations: [['flex', '1 1 auto']] };
      if (val === 'initial') return { declarations: [['flex', '0 1 auto']] };
      if (val === 'none') return { declarations: [['flex', 'none']] };
      return isValidFlexShorthand(val)
        ? { declarations: [['flex', decodeArbitraryCssValue(val)]] }
        : null;
    case 'grow':
      return /^\d+(?:\.\d+)?$/.test(val) ? { declarations: [['flex-grow', val]] } : null;
    case 'shrink':
      return /^\d+(?:\.\d+)?$/.test(val) ? { declarations: [['flex-shrink', val]] } : null;

    // Padding
    case 'p':
    case 'pad': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding', sp]] } : null;
    }
    case 'px':
    case 'pad-x': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding-inline', sp]] } : null;
    }
    case 'py':
    case 'pad-y': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding-block', sp]] } : null;
    }
    case 'pt':
    case 'pad-t': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding-top', sp]] } : null;
    }
    case 'pr':
    case 'pad-r': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding-right', sp]] } : null;
    }
    case 'pb':
    case 'pad-b': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding-bottom', sp]] } : null;
    }
    case 'pl':
    case 'pad-l': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['padding-left', sp]] } : null;
    }

    // Margin
    case 'm': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin', sp]] } : null;
    }
    case 'mx': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin-inline', sp]] } : null;
    }
    case 'my': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin-block', sp]] } : null;
    }
    case 'mt': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin-top', sp]] } : null;
    }
    case 'mr': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin-right', sp]] } : null;
    }
    case 'mb': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin-bottom', sp]] } : null;
    }
    case 'ml': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['margin-left', sp]] } : null;
    }

    // Sizing
    case 'w': {
      const sz = tryResolveSizeValue(val, 'w');
      return sz ? { declarations: [['width', sz]] } : null;
    }
    case 'h': {
      const sz = tryResolveSizeValue(val, 'h');
      return sz ? { declarations: [['height', sz]] } : null;
    }
    case 'size':
    case 'square': {
      const s = tryResolveSizeValue(val, 'w');
      return s ? { declarations: [['width', s], ['height', s]] } : null;
    }
    case 'circle': {
      const s = tryResolveSizeValue(val, 'w');
      if (!s) return null;
      return {
        declarations: [
          ['width', s],
          ['height', s],
          ['border-radius', '9999px'],
        ],
      };
    }
    case 'min-w': {
      const sz = tryResolveSizeValue(val, 'w');
      return sz ? { declarations: [['min-width', sz]] } : null;
    }
    case 'max-w': {
      const sz = tryResolveSizeValue(val, 'max-w');
      return sz ? { declarations: [['max-width', sz]] } : null;
    }
    case 'min-h': {
      const sz = tryResolveSizeValue(val, 'h');
      return sz ? { declarations: [['min-height', sz]] } : null;
    }
    case 'max-h': {
      const sz = tryResolveSizeValue(val, 'h');
      return sz ? { declarations: [['max-height', sz]] } : null;
    }
    case 'aspect': {
      if (val === 'square') return { declarations: [['aspect-ratio', '1 / 1']] };
      if (val === 'video') return { declarations: [['aspect-ratio', '16 / 9']] };
      if (val === 'auto') return { declarations: [['aspect-ratio', 'auto']] };
      const ratioMatch = val.match(/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/);
      if (ratioMatch) {
        return {
          declarations: [
            ['aspect-ratio', ratioMatch[2] ? `${ratioMatch[1]} / ${ratioMatch[2]}` : ratioMatch[1]],
          ],
        };
      }
      if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(val)) {
        return { declarations: [['aspect-ratio', tokenToCssVar(val)]] };
      }
      if (isCssMathOrVarFunction(val)) {
        return { declarations: [['aspect-ratio', decodeArbitraryCssValue(val)]] };
      }
      return null;
    }

    // Surfaces & Borders
    case 'bg': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['background', c]] } : null;
    }
    case 'fg':
    case 'color': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['color', c]] } : null;
    }
    case 'text': {
      if (val === 'left' || val === 'center' || val === 'right' || val === 'justify') {
        return { declarations: [['text-align', val]] };
      }
      if (val === 'balance' || val === 'pretty' || val === 'nowrap') {
        return { declarations: [['text-wrap', val]] };
      }
      if (TEXT_SIZES[val]) {
        const [fs, lh] = TEXT_SIZES[val];
        return { declarations: [['font-size', fs], ['line-height', lh]] };
      }
      const c = resolveColorValue(val);
      if (c) return { declarations: [['color', c]] };
      if (isRawCssUnit(val)) return { declarations: [['font-size', val]] };
      return null;
    }
    case 'border': {
      const decls = resolveBorderDeclarations(['border'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-t': {
      const decls = resolveBorderDeclarations(['border-top'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-b': {
      const decls = resolveBorderDeclarations(['border-bottom'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-l': {
      const decls = resolveBorderDeclarations(['border-left'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-r': {
      const decls = resolveBorderDeclarations(['border-right'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-x': {
      const decls = resolveBorderDeclarations(['border-left', 'border-right'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-y': {
      const decls = resolveBorderDeclarations(['border-top', 'border-bottom'], val);
      return decls ? { declarations: decls } : null;
    }
    case 'border-w': {
      const bw =
        /^-?\d+(?:\.\d+)?$/.test(val)
          ? `${val}px`
          : isRawCssUnit(val) && val !== 'auto'
            ? val
            : isCssMathOrVarFunction(val)
              ? decodeArbitraryCssValue(val)
              : /^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(val)
                ? tokenToCssVar(val)
                : null;
      return bw ? { declarations: [['border-width', bw]] } : null;
    }
    case 'radius':
    case 'rounded':
    case 'round': {
      const r = resolveRadiusValue(val);
      return r ? { declarations: [['border-radius', r]] } : null;
    }
    case 'radius-t': {
      const r = resolveRadiusValue(val);
      return r ? { declarations: [['border-top-left-radius', r], ['border-top-right-radius', r]] } : null;
    }
    case 'radius-b': {
      const r = resolveRadiusValue(val);
      return r ? { declarations: [['border-bottom-left-radius', r], ['border-bottom-right-radius', r]] } : null;
    }
    case 'radius-l': {
      const r = resolveRadiusValue(val);
      return r ? { declarations: [['border-top-left-radius', r], ['border-bottom-left-radius', r]] } : null;
    }
    case 'radius-r': {
      const r = resolveRadiusValue(val);
      return r ? { declarations: [['border-top-right-radius', r], ['border-bottom-right-radius', r]] } : null;
    }
    case 'shadow': {
      if (val === 'none') return { declarations: [['box-shadow', 'none']] };
      if (val.startsWith('$')) return { declarations: [['box-shadow', tokenToCssVar(val)]] };
      if (ALLOWED_SHADOWS.has(val)) {
        return { declarations: [['box-shadow', tokenToCssVar(`shadow.${val}`)]] };
      }
      return null;
    }
    case 'ring': {
      if (val === '0' || val === 'none') {
        return { declarations: [['box-shadow', 'none']] };
      }
      const compoundColon = val.indexOf(':');
      if (compoundColon > 0) {
        const wRaw = val.slice(0, compoundColon);
        const cRaw = val.slice(compoundColon + 1);
        const w = /^\d+$/.test(wRaw) ? `${wRaw}px` : isRawCssUnit(wRaw) ? wRaw : null;
        const c = resolveColorValue(cRaw);
        if (w && c) return { declarations: [['box-shadow', `0 0 0 ${w} ${c}`]] };
      }
      if (/^\d+$/.test(val)) {
        return { declarations: [['box-shadow', `0 0 0 ${val}px var(--sf-color-primary)`]] };
      }
      if (isRawCssUnit(val)) {
        return { declarations: [['box-shadow', `0 0 0 ${val} var(--sf-color-primary)`]] };
      }
      const c = resolveColorValue(val);
      return c ? { declarations: [['box-shadow', `0 0 0 2px ${c}`]] } : null;
    }

    // Typography
    case 'font':
      if (val === 'sans' || val === 'mono') {
        return { declarations: [['font-family', tokenToCssVar(`font.${val}`)]] };
      }
      if (FONT_WEIGHTS[val]) {
        return { declarations: [['font-weight', FONT_WEIGHTS[val]]] };
      }
      if (/^\d{3}$/.test(val)) {
        return { declarations: [['font-weight', val]] };
      }
      return null;
    case 'leading': {
      if (LEADING_MAP[val]) return { declarations: [['line-height', LEADING_MAP[val]]] };
      if (val.startsWith('$')) return { declarations: [['line-height', tokenToCssVar(val)]] };
      if (/^\d+(?:\.\d+)?$/.test(val) || isRawCssUnit(val)) {
        return { declarations: [['line-height', val]] };
      }
      return null;
    }
    case 'tracking': {
      if (TRACKING_MAP[val]) return { declarations: [['letter-spacing', TRACKING_MAP[val]]] };
      if (val.startsWith('$')) return { declarations: [['letter-spacing', tokenToCssVar(val)]] };
      if (isRawCssUnit(val)) return { declarations: [['letter-spacing', val]] };
      return null;
    }
    case 'align':
      return ALLOWED_ALIGNS.has(val) ? { declarations: [['text-align', val]] } : null;
    case 'line-clamp':
    case 'truncate':
      if (val === 'none') {
        return {
          declarations: [
            ['overflow', 'visible'],
            ['display', 'block'],
            ['-webkit-box-orient', 'horizontal'],
            ['-webkit-line-clamp', 'unset'],
          ],
        };
      }
      if (!/^\d+$/.test(val)) return null;
      return {
        declarations: [
          ['overflow', 'hidden'],
          ['display', '-webkit-box'],
          ['-webkit-box-orient', 'vertical'],
          ['-webkit-line-clamp', val],
        ],
      };

    // Effects, Positioning & Misc
    case 'opacity': {
      if (val.startsWith('$')) return { declarations: [['opacity', tokenToCssVar(val)]] };
      if (!/^\d+(?:\.\d+)?%?$/.test(val)) return null;
      const num = Number(val.replace(/%$/, ''));
      const op = val.endsWith('%') || num > 1 ? String(num / 100) : val;
      return { declarations: [['opacity', op]] };
    }
    case 'blur': {
      const resolved = BLUR_SIZES[val] ?? (val.startsWith('$') ? tokenToCssVar(val) : isRawCssUnit(val) ? val : null);
      return resolved ? { declarations: [['filter', `blur(${resolved})`]] } : null;
    }
    case 'backdrop-blur':
    case 'backdrop': {
      const resolved = BLUR_SIZES[val] ?? (val.startsWith('$') ? tokenToCssVar(val) : isRawCssUnit(val) ? val : null);
      if (!resolved) return null;
      const b = `blur(${resolved})`;
      return {
        declarations: [
          ['backdrop-filter', b],
          ['-webkit-backdrop-filter', b],
        ],
      };
    }
    case 'view-transition':
      return { declarations: [['view-transition-name', val]] };
    case 'scrollbar':
      if (val === 'none') {
        return { declarations: [['scrollbar-width', 'none']] };
      }
      if (val === 'thin') {
        return { declarations: [['scrollbar-width', 'thin']] };
      }
      return null;
    case 'scale': {
      if (val.startsWith('$')) return { declarations: [['transform', `scale(${tokenToCssVar(val)})`]] };
      if (!/^-?\d+(?:\.\d+)?%?$/.test(val)) return null;
      const num = Number(val.replace(/%$/, ''));
      const sc = val.endsWith('%') || Math.abs(num) > 4 ? String(num / 100) : val;
      return { declarations: [['transform', `scale(${sc})`]] };
    }
    case 'translate-y':
    case 'y': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['transform', `translateY(${sp})`]] } : null;
    }
    case 'translate-x':
    case 'x': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['transform', `translateX(${sp})`]] } : null;
    }
    case 'rotate': {
      let deg: string | null = null;
      if (/^-?\d+(\.\d+)?$/.test(val)) deg = `${val}deg`;
      else if (/^-?\d+(\.\d+)?(?:deg|rad|grad|turn)$/.test(val)) deg = val;
      else if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(val)) deg = tokenToCssVar(val);
      else if (isCssMathOrVarFunction(val)) deg = decodeArbitraryCssValue(val);
      return deg ? { declarations: [['transform', `rotate(${deg})`]] } : null;
    }
    case 'glow': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [
          ['box-shadow', `0 0 28px -4px color-mix(in oklab, ${c} 48%, transparent)`],
        ],
      };
    }
    case 'gradient-text': {
      if (val === 'brand' || val === 'aurora') {
        return {
          declarations: [
            [
              'background-image',
              'linear-gradient(135deg, var(--sf-color-primary) 0%, var(--sf-color-accent) 52%, var(--sf-color-secondary) 100%)',
            ],
            ['-webkit-background-clip', 'text'],
            ['background-clip', 'text'],
            ['color', 'transparent'],
            ['-webkit-text-fill-color', 'transparent'],
          ],
        };
      }
      return null;
    }
    case 'bg-gradient':
    case 'gradient': {
      if (GRADIENT_PRESETS[val]) {
        return { declarations: [['background-image', GRADIENT_PRESETS[val]]] };
      }
      if (val === 'none') {
        return { declarations: [['background-image', 'none']] };
      }
      if (val === 'radial') {
        return {
          declarations: [
            [
              'background-image',
              'radial-gradient(in oklab circle at center, var(--sf-grad-stops, var(--sf-grad-from, var(--sf-color-primary)), var(--sf-grad-to, transparent)))',
            ],
          ],
        };
      }
      const dir = GRADIENT_DIR_MAP[val] ?? (/^-?\d+(\.\d+)?deg$/.test(val) ? val : null);
      if (dir) {
        return {
          declarations: [
            ['--sf-grad-dir', dir],
            [
              'background-image',
              'linear-gradient(in oklab var(--sf-grad-dir, 135deg), var(--sf-grad-stops, var(--sf-grad-from, var(--sf-color-primary)), var(--sf-grad-to, transparent)))',
            ],
          ],
        };
      }
      return null;
    }
    case 'from': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [
          ['--sf-grad-from', c],
          [
            'background-image',
            'linear-gradient(in oklab var(--sf-grad-dir, 135deg), var(--sf-grad-stops, var(--sf-grad-from, transparent), var(--sf-grad-to, transparent)))',
          ],
        ],
      };
    }
    case 'via': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [
          [
            '--sf-grad-stops',
            `var(--sf-grad-from, transparent), ${c}, var(--sf-grad-to, transparent)`,
          ],
        ],
      };
    }
    case 'to': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['--sf-grad-to', c]] } : null;
    }
    case 'animate': {
      if (ANIMATE_MAP[val]) {
        return {
          declarations: [['animation', ANIMATE_MAP[val][0]]],
          keyframeName: ANIMATE_MAP[val][1],
        };
      }
      return null;
    }
    case 'delay': {
      if (val.startsWith('$')) {
        const v = tokenToCssVar(val);
        return { declarations: [['animation-delay', v], ['transition-delay', v]] };
      }
      if (!/^\d+(?:\.\d+)?(?:ms|s)?$/.test(val)) return null;
      const ms = /^\d+(?:\.\d+)?$/.test(val) ? `${val}ms` : val;
      return {
        declarations: [
          ['animation-delay', ms],
          ['transition-delay', ms],
        ],
      };
    }
    case 'duration': {
      if (val.startsWith('$')) {
        const v = tokenToCssVar(val);
        return { declarations: [['transition-duration', v], ['animation-duration', v]] };
      }
      if (!/^\d+(?:\.\d+)?(?:ms|s)?$/.test(val)) return null;
      const ms = /^\d+(?:\.\d+)?$/.test(val) ? `${val}ms` : val;
      return {
        declarations: [
          ['transition-duration', ms],
          ['animation-duration', ms],
        ],
      };
    }
    case 'fluid-text': {
      const parts = val.split(':');
      if (parts.length === 2) {
        const minExpr = TEXT_SIZES[parts[0]]
          ? TEXT_SIZES[parts[0]][0]
          : isRawCssUnit(parts[0])
            ? parts[0]
            : null;
        const maxExpr = TEXT_SIZES[parts[1]]
          ? TEXT_SIZES[parts[1]][0]
          : isRawCssUnit(parts[1])
            ? parts[1]
            : null;
        if (minExpr && maxExpr) {
          return {
            declarations: [['font-size', buildFluidClamp(minExpr, maxExpr)]],
          };
        }
      }
      return null;
    }
    case 'fluid-pad':
    case 'fluid-p':
    case 'fluid-px':
    case 'fluid-py':
    case 'fluid-gap':
    case 'fluid-m':
    case 'fluid-mt':
    case 'fluid-mb': {
      const parts = val.split(':');
      const cssProp = FLUID_SPACE_PROPS[key];
      if (parts.length === 2 && cssProp) {
        const minExpr = tryResolveSpaceValue(parts[0], false);
        const maxExpr = tryResolveSpaceValue(parts[1], false);
        if (minExpr && maxExpr) {
          return {
            declarations: [[cssProp, buildFluidClamp(minExpr, maxExpr)]],
          };
        }
      }
      return null;
    }
    case 'cursor':
      return ALLOWED_CURSORS.has(val) ? { declarations: [['cursor', val]] } : null;
    case 'select':
      return ALLOWED_SELECTS.has(val) ? { declarations: [['user-select', val]] } : null;
    case 'pointer':
      return ALLOWED_POINTERS.has(val) ? { declarations: [['pointer-events', val]] } : null;
    case 'outline': {
      if (val === '0' || val === 'none') {
        return { declarations: [['outline', 'none']] };
      }
      const compoundColon = val.indexOf(':');
      if (compoundColon > 0) {
        const wRaw = val.slice(0, compoundColon);
        const cRaw = val.slice(compoundColon + 1);
        const w = /^\d+$/.test(wRaw) ? `${wRaw}px` : isRawCssUnit(wRaw) ? wRaw : null;
        const c = resolveColorValue(cRaw);
        if (w && c) return { declarations: [['outline', `${w} solid ${c}`]] };
      }
      if (/^\d+$/.test(val)) {
        return { declarations: [['outline', `${val}px solid var(--sf-color-primary)`]] };
      }
      const c = resolveColorValue(val);
      return c ? { declarations: [['outline', `2px solid ${c}`]] } : null;
    }
    case 'outline-offset': {
      const off =
        /^-?\d+(?:\.\d+)?$/.test(val)
          ? `${val}px`
          : isRawCssUnit(val) && val !== 'auto'
            ? val
            : isCssMathOrVarFunction(val)
              ? decodeArbitraryCssValue(val)
              : /^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(val)
                ? tokenToCssVar(val)
                : null;
      return off ? { declarations: [['outline-offset', off]] } : null;
    }
    case 'accent': {
      if (val === 'auto') return { declarations: [['accent-color', 'auto']] };
      const c = resolveColorValue(val);
      return c ? { declarations: [['accent-color', c]] } : null;
    }
    case 'caret': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['caret-color', c]] } : null;
    }
    case 'resize':
      return Object.hasOwn(RESIZE_MAP, val) ? { declarations: [['resize', RESIZE_MAP[val]]] } : null;
    case 'isolation':
      return val === 'isolate' || val === 'auto' ? { declarations: [['isolation', val]] } : null;
    case 'whitespace':
    case 'white-space':
      return ALLOWED_WHITESPACE.has(val) ? { declarations: [['white-space', val]] } : null;
    case 'appearance':
      if (val === 'none' || val === 'auto') {
        return {
          declarations:
            val === 'none'
              ? [
                  ['appearance', 'none'],
                  ['-webkit-appearance', 'none'],
                ]
              : [['appearance', 'auto']],
        };
      }
      return null;
    case 'table':
      if (val === 'fixed' || val === 'auto') {
        return { declarations: [['table-layout', val]] };
      }
      return null;
    case 'list':
      if (val === 'none' || val === 'disc' || val === 'decimal') {
        return { declarations: [['list-style-type', val]] };
      }
      return null;
    case 'overflow':
    case 'overflow-x':
    case 'overflow-y':
      return ALLOWED_OVERFLOWS.has(val) ? { declarations: [[key, val]] } : null;
    case 'inset': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [['inset', sp]] } : null;
    }
    case 'top':
    case 'right':
    case 'bottom':
    case 'left': {
      const sp = tryResolveSpaceValue(val, true);
      return sp ? { declarations: [[key, sp]] } : null;
    }
    case 'z':
      return /^(?:auto|-?\d+)$/.test(val) ? { declarations: [['z-index', val]] } : null;
    default:
      return null;
  }
}

const VALID_PLACE_KEYWORDS = new Set(['start', 'end', 'center', 'stretch', 'baseline']);

function isValidPlaceItems(val: string): boolean {
  const parts = val.split('_').filter(Boolean);
  return (parts.length === 1 || parts.length === 2) && parts.every((p) => VALID_PLACE_KEYWORDS.has(p));
}

function isValidFlexShorthand(val: string): boolean {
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

function isValidGridTrackList(val: string): boolean {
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

const BRACKET_SINGLE_PROP_MAP = new Map<string, string>([
  ['w', 'width'],
  ['h', 'height'],
  ['min-w', 'min-width'],
  ['max-w', 'max-width'],
  ['min-h', 'min-height'],
  ['max-h', 'max-height'],
  ['p', 'padding'],
  ['pad', 'padding'],
  ['px', 'padding-inline'],
  ['pad-x', 'padding-inline'],
  ['py', 'padding-block'],
  ['pad-y', 'padding-block'],
  ['pt', 'padding-top'],
  ['pad-t', 'padding-top'],
  ['pr', 'padding-right'],
  ['pad-r', 'padding-right'],
  ['pb', 'padding-bottom'],
  ['pad-b', 'padding-bottom'],
  ['pl', 'padding-left'],
  ['pad-l', 'padding-left'],
  ['m', 'margin'],
  ['mx', 'margin-inline'],
  ['my', 'margin-block'],
  ['mt', 'margin-top'],
  ['mr', 'margin-right'],
  ['mb', 'margin-bottom'],
  ['ml', 'margin-left'],
  ['gap', 'gap'],
  ['gap-x', 'column-gap'],
  ['gap-y', 'row-gap'],
  ['cols', 'grid-template-columns'],
  ['rows', 'grid-template-rows'],
  ['span', 'grid-column'],
  ['row-span', 'grid-row'],
  ['order', 'order'],
  ['flex', 'flex'],
  ['grow', 'flex-grow'],
  ['shrink', 'flex-shrink'],
  ['aspect', 'aspect-ratio'],
  ['bg', 'background'],
  ['fg', 'color'],
  ['color', 'color'],
  ['border-w', 'border-width'],
  ['radius', 'border-radius'],
  ['rounded', 'border-radius'],
  ['round', 'border-radius'],
  ['shadow', 'box-shadow'],
  ['leading', 'line-height'],
  ['tracking', 'letter-spacing'],
  ['opacity', 'opacity'],
  ['outline', 'outline'],
  ['outline-offset', 'outline-offset'],
  ['accent', 'accent-color'],
  ['caret', 'caret-color'],
  ['inset', 'inset'],
  ['top', 'top'],
  ['right', 'right'],
  ['bottom', 'bottom'],
  ['left', 'left'],
  ['z', 'z-index'],
]);

function resolveBracketedUtilityKey(
  key: string,
  arb: string
): {
  declarations: Array<[string, string]>;
  extraSelectorRules?: Array<{ suffix: string; declarations: Array<[string, string]> }>;
} | null {
  const singleProp = BRACKET_SINGLE_PROP_MAP.get(key);
  if (singleProp) {
    return { declarations: [[singleProp, arb]] };
  }
  switch (key) {
    case 'size':
    case 'square':
      return { declarations: [['width', arb], ['height', arb]] };
    case 'circle':
      return {
        declarations: [
          ['width', arb],
          ['height', arb],
          ['border-radius', '9999px'],
        ],
      };
    case 'auto-grid':
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-columns', `repeat(auto-fit, minmax(min(100%, ${arb}), 1fr))`],
        ],
      };
    case 'stagger':
      return { declarations: [['--sf-stagger', arb]], extraSelectorRules: STAGGER_RULES };
    case 'space-y':
      return {
        declarations: [],
        extraSelectorRules: [{ suffix: ' > :where(* + *)', declarations: [['margin-top', arb]] }],
      };
    case 'space-x':
      return {
        declarations: [],
        extraSelectorRules: [{ suffix: ' > :where(* + *)', declarations: [['margin-left', arb]] }],
      };
    case 'text': {
      const isColorLike =
        arb.startsWith('#') ||
        arb.startsWith('rgb') ||
        arb.startsWith('hsl') ||
        arb.startsWith('okl') ||
        arb.startsWith('color-mix(') ||
        arb.startsWith('var(--sf-color-') ||
        arb === 'currentColor' ||
        arb === 'transparent';
      return { declarations: [[isColorLike ? 'color' : 'font-size', arb]] };
    }
    case 'font':
      return { declarations: [[/^\d+$/.test(arb) ? 'font-weight' : 'font-family', arb]] };
    case 'border':
    case 'border-t':
    case 'border-b':
    case 'border-l':
    case 'border-r':
    case 'border-x':
    case 'border-y': {
      const props =
        key === 'border'
          ? ['border']
          : key === 'border-t'
            ? ['border-top']
            : key === 'border-b'
              ? ['border-bottom']
              : key === 'border-l'
                ? ['border-left']
                : key === 'border-r'
                  ? ['border-right']
                  : key === 'border-x'
                    ? ['border-left', 'border-right']
                    : ['border-top', 'border-bottom'];
      if (arb.includes(' ')) {
        return { declarations: props.map((p) => [p, arb]) };
      }
      const isColor =
        arb.startsWith('#') ||
        arb.startsWith('rgb') ||
        arb.startsWith('hsl') ||
        arb.startsWith('okl') ||
        arb.startsWith('color-mix(') ||
        arb.startsWith('var(--sf-color-');
      return {
        declarations: props.map((p) => [`${p}-${isColor ? 'color' : 'width'}`, arb]),
      };
    }
    case 'radius-t':
      return { declarations: [['border-top-left-radius', arb], ['border-top-right-radius', arb]] };
    case 'radius-b':
      return {
        declarations: [['border-bottom-left-radius', arb], ['border-bottom-right-radius', arb]],
      };
    case 'radius-l':
      return {
        declarations: [['border-top-left-radius', arb], ['border-bottom-left-radius', arb]],
      };
    case 'radius-r':
      return {
        declarations: [['border-top-right-radius', arb], ['border-bottom-right-radius', arb]],
      };
    case 'ring':
      return { declarations: [['box-shadow', arb.includes(' ') ? arb : `0 0 0 ${arb} var(--sf-color-primary)`]] };
    case 'blur':
      return { declarations: [['filter', `blur(${arb})`]] };
    case 'backdrop':
    case 'backdrop-blur':
      return {
        declarations: [
          ['backdrop-filter', `blur(${arb})`],
          ['-webkit-backdrop-filter', `blur(${arb})`],
        ],
      };
    case 'x':
    case 'translate-x':
      return { declarations: [['transform', `translateX(${arb})`]] };
    case 'y':
    case 'translate-y':
      return { declarations: [['transform', `translateY(${arb})`]] };
    case 'rotate':
      return { declarations: [['transform', `rotate(${arb})`]] };
    case 'scale':
      return { declarations: [['transform', `scale(${arb})`]] };
    case 'duration':
      return { declarations: [['transition-duration', arb], ['animation-duration', arb]] };
    case 'delay':
      return { declarations: [['animation-delay', arb], ['transition-delay', arb]] };
    default:
      return null;
  }
}

/**
 * Resolves a full `data-sf` inline token including stackable modifiers
 * (`@md:`, `@dark:`, `hover:`, `focus:`, `busy:`, `!`).
 */
export function resolveUtilityToken(rawToken: string): ResolvedUtility | null {
  let token = rawToken.trim();
  const allowsEscapedUnderscore =
    token.includes('[') && token.endsWith(']') && !token.replace(/\\_/g, '').includes('\\');
  if (
    !token ||
    token === '|' ||
    token === 'false' ||
    token === 'null' ||
    token === 'undefined' ||
    /['";{}<>`]/.test(token) ||
    (token.includes('\\') && !allowsEscapedUnderscore)
  ) {
    return null;
  }

  let isOverride = false;
  if (token.startsWith('!')) {
    isOverride = true;
    token = token.slice(1);
  }

  const pseudos: string[] = [];
  let mediaQuery: string | undefined;
  let containerQuery: string | undefined;
  let themeScope: 'dark' | 'light' | undefined;
  let groupState: string | undefined;
  let peerState: string | undefined;

  const appendQuery = (prev: string | undefined, next: string) =>
    prev ? `${prev} and ${next}` : next;

  // Ignore single-attribute slot role tokens like `@item`, `@label`, `@chevron`
  if (/^@[a-zA-Z][a-zA-Z0-9_-]*$/.test(token)) {
    return null;
  }
  // Peel off modifier prefixes (`@md:`, `@cq-md:`, `@dark:`, `@print:`, `@motion-safe:`, `group-*:`, `peer-*:`, `not-*:`, `hover:`, etc.)
  let changed = true;
  while (changed) {
    changed = false;
    if (token.startsWith('group-')) {
      const gColon = token.indexOf(':');
      if (gColon > 6) {
        const gKey = token.slice('group-'.length, gColon);
        const gSel =
          gKey === 'hover'
            ? ':hover'
            : gKey === 'focus'
              ? ':focus-within'
              : resolveStateSelector(gKey);
        if (gSel) {
          groupState = gSel;
          token = token.slice(gColon + 1);
          changed = true;
          continue;
        }
      }
    }

    if (token.startsWith('peer-')) {
      const pColon = token.indexOf(':');
      if (pColon > 5) {
        const pKey = token.slice('peer-'.length, pColon);
        const pSel =
          pKey === 'placeholder-shown' ? ':placeholder-shown' : resolveStateSelector(pKey);
        if (pSel) {
          peerState = pSel;
          token = token.slice(pColon + 1);
          changed = true;
          continue;
        }
      }
    }

    if (token.startsWith('@')) {
      const colonIdx = token.indexOf(':');
      if (colonIdx > 1) {
        const mod = token.slice(1, colonIdx);
        if (mod === 'dark' || mod === 'light') {
          themeScope = mod;
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (mod === 'print') {
          mediaQuery = appendQuery(mediaQuery, 'print');
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (mod === 'motion-safe') {
          mediaQuery = appendQuery(mediaQuery, '(prefers-reduced-motion: no-preference)');
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (mod === 'motion-reduce') {
          mediaQuery = appendQuery(mediaQuery, '(prefers-reduced-motion: reduce)');
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (Object.hasOwn(DEFAULT_BREAKPOINTS, mod)) {
          mediaQuery = appendQuery(mediaQuery, `(min-width: ${DEFAULT_BREAKPOINTS[mod]})`);
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (Object.hasOwn(DEFAULT_CONTAINERS, mod)) {
          containerQuery = appendQuery(containerQuery, `(min-width: ${DEFAULT_CONTAINERS[mod]})`);
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
      }
    }

    const stateColon = token.indexOf(':');
    if (stateColon > 0) {
      const candidateState = token.slice(0, stateColon);
      const resolvedState = resolveStateSelector(candidateState);
      if (resolvedState) {
        pseudos.push(resolvedState);
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
    }
  }

  if (token.startsWith('!')) {
    isOverride = true;
    token = token.slice(1);
  }

  const hasConditional = Boolean(
    pseudos.length > 0 ||
      mediaQuery ||
      containerQuery ||
      themeScope ||
      groupState ||
      peerState
  );
  const layer: ResolvedUtility['layer'] = isOverride
    ? 'overrides'
    : hasConditional
      ? 'states'
      : 'utilities';

  // Standalone `lift` / `press` without explicit pseudo/group/peer state adds transition + :hover / :active
  const isStandaloneMotion = pseudos.length === 0 && !groupState && !peerState;
  const core =
    token === 'lift' && isStandaloneMotion
      ? {
          declarations: [
            [
              'transition',
              'transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out)',
            ] as [string, string],
          ],
          extraHoverDeclarations: [['transform', 'translateY(-3px)'] as [string, string]],
        }
      : token === 'press' && isStandaloneMotion
        ? {
            declarations: [['transition', 'transform 120ms var(--sf-ease-out)'] as [string, string]],
            extraActiveDeclarations: [['transform', 'scale(0.97)'] as [string, string]],
          }
        : resolveCoreUtility(token);

  if (!core) return null;

  return {
    rawToken,
    layer,
    declarations: core.declarations,
    pseudoSuffix: pseudos.length > 0 ? pseudos.join('') : undefined,
    extraHoverDeclarations: core.extraHoverDeclarations,
    extraActiveDeclarations: core.extraActiveDeclarations,
    extraSelectorRules: core.extraSelectorRules,
    mediaQuery,
    containerQuery,
    themeScope,
    groupState,
    peerState,
    keyframeName: core.keyframeName,
  };
}

const KNOWN_MODIFIERS = [
  ...Object.keys(STATE_PSEUDO_MAP),
  ...Object.keys(DEFAULT_BREAKPOINTS).map((b) => `@${b}`),
  ...Object.keys(DEFAULT_CONTAINERS).map((c) => `@${c}`),
  '@dark',
  '@light',
  '@print',
  '@motion-safe',
  '@motion-reduce',
  'group-hover',
  'group-focus',
  'group-open',
  'peer-checked',
  'peer-invalid',
  'peer-focus',
];

const KNOWN_MODIFIER_SET = new Set(KNOWN_MODIFIERS);
const KNOWN_UTILITY_KEY_SET = new Set(KNOWN_UTILITY_KEYS);
const SINGLE_WORD_UTILITIES = KNOWN_UTILITY_EXAMPLES.filter((u) => !u.includes(':'));

const KNOWN_VALUE_POOLS: Record<string, string[]> = {
  cols: ['auto-fit', 'auto-fill', 'subgrid', 'none'],
  rows: ['subgrid', 'none'],
  order: ['first', 'last', 'none'],
  'max-w': Object.keys(MAX_WIDTHS),
  aspect: ['square', 'video', 'auto'],
  bg: [...NAMED_COLORS, 'transparent', 'current'],
  text: [
    ...NAMED_COLORS,
    ...Object.keys(TEXT_SIZES),
    'left',
    'center',
    'right',
    'justify',
    'balance',
    'pretty',
  ],
  fg: [...NAMED_COLORS],
  color: [...NAMED_COLORS],
  border: [...NAMED_COLORS, 'none', '0'],
  ring: [...NAMED_COLORS, 'none', '0'],
  outline: [...NAMED_COLORS, 'none', '0'],
  accent: [...NAMED_COLORS, 'auto'],
  caret: [...NAMED_COLORS, 'transparent'],
  resize: ['none', 'y', 'x', 'both'],
  radius: ['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'],
  rounded: ['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'],
  shadow: ['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', 'glow'],
  glow: [...NAMED_COLORS],
  blur: Object.keys(BLUR_SIZES),
  backdrop: Object.keys(BLUR_SIZES),
  scrollbar: ['none', 'thin'],
  gradient: ['brand', 'aurora', 'sunset', 'ocean', 'radial', 'none', ...Object.keys(GRADIENT_DIR_MAP)],
  'bg-gradient': ['brand', 'aurora', 'sunset', 'ocean', 'radial', 'none', ...Object.keys(GRADIENT_DIR_MAP)],
  'gradient-text': ['brand', 'aurora'],
  align: ['left', 'center', 'right', 'justify', 'start', 'end'],
  overflow: ['auto', 'hidden', 'clip', 'visible', 'scroll'],
  'overflow-x': ['auto', 'hidden', 'clip', 'visible', 'scroll'],
  'overflow-y': ['auto', 'hidden', 'clip', 'visible', 'scroll'],
  pointer: ['none', 'auto', 'all'],
  select: ['none', 'text', 'all', 'auto'],
  cursor: ['auto', 'default', 'pointer', 'wait', 'text', 'move', 'not-allowed', 'none', 'progress', 'grab', 'grabbing'],
  whitespace: ['normal', 'nowrap', 'pre', 'pre-line', 'pre-wrap', 'break-spaces'],
  isolation: ['isolate', 'auto'],
  appearance: ['none', 'auto'],
  table: ['fixed', 'auto'],
  list: ['none', 'disc', 'decimal'],
  font: ['sans', 'mono', ...Object.keys(FONT_WEIGHTS)],
  animate: ['rise', 'fade', 'pop', 'float', 'pulse', 'spin', 'shimmer'],
  leading: ['none', 'tight', 'snug', 'normal', 'relaxed', 'loose'],
  tracking: ['tighter', 'tight', 'normal', 'wide', 'wider', 'widest'],
  items: Object.keys(ITEMS_MAP),
  justify: Object.keys(JUSTIFY_MAP),
  content: Object.keys(CONTENT_MAP),
  self: Object.keys(SELF_MAP),
  fit: [...ALLOWED_OBJECT_FITS],
  object: [...ALLOWED_OBJECT_FITS],
};

/**
 * Suggests a verified Starfall utility fix while preserving valid modifier prefixes,
 * numeric scale arguments, and inline `/alpha` suffixes (e.g. `hver:lift` -> `hover:lift`,
 * `@md:colls:4` -> `@md:cols:4`, `raduis:2xl` -> `radius:2xl`, `bg:primry/20` -> `bg:primary/20`).
 */
export function suggestUtilityFix(rawToken: string): string | null {
  let rem = rawToken.trim();
  if (!rem || resolveUtilityToken(rem)) return null;

  let prefixAcc = '';
  if (rem.startsWith('!')) {
    prefixAcc += '!';
    rem = rem.slice(1);
  }

  const isKnownModifier = (mod: string): boolean => {
    if (KNOWN_MODIFIER_SET.has(mod)) return true;
    if (mod.startsWith('not-') && resolveStateSelector(mod)) return true;
    if (mod.startsWith('group-') && resolveStateSelector(mod.slice(6))) return true;
    if (mod.startsWith('peer-') && resolveStateSelector(mod.slice(5))) return true;
    return false;
  };

  while (rem.includes(':')) {
    const colonIdx = rem.indexOf(':');
    const seg = rem.slice(0, colonIdx);
    const after = rem.slice(colonIdx + 1);
    if (isKnownModifier(seg)) {
      prefixAcc += `${seg}:`;
      rem = after;
      continue;
    }
    if (resolveUtilityToken(after)) {
      const fixedMod = suggestClosest(seg, KNOWN_MODIFIERS, 2);
      if (fixedMod) {
        const cand = `${prefixAcc}${fixedMod}:${after}`;
        if (resolveUtilityToken(cand)) return cand;
      }
    }
    break;
  }

  const colonIdx = rem.indexOf(':');
  if (colonIdx > 0) {
    const key = rem.slice(0, colonIdx);
    const val = rem.slice(colonIdx + 1);

    if (!KNOWN_UTILITY_KEY_SET.has(key)) {
      const fixedKey = suggestClosest(key, KNOWN_UTILITY_KEYS, 2);
      if (fixedKey) {
        const cand = `${prefixAcc}${fixedKey}:${val}`;
        if (resolveUtilityToken(cand)) return cand;
      }
    } else if (Object.hasOwn(KNOWN_VALUE_POOLS, key)) {
      const slashIdx = val.indexOf('/');
      const baseVal = slashIdx > 0 ? val.slice(0, slashIdx) : val;
      const alphaSuffix = slashIdx > 0 ? val.slice(slashIdx) : '';
      const fixedVal = suggestClosest(baseVal, KNOWN_VALUE_POOLS[key], 2);
      if (fixedVal) {
        const cand = `${prefixAcc}${key}:${fixedVal}${alphaSuffix}`;
        if (resolveUtilityToken(cand)) return cand;
      }
    }
  } else {
    const fixedWord = suggestClosest(rem, SINGLE_WORD_UTILITIES, 2);
    if (fixedWord) {
      const cand = `${prefixAcc}${fixedWord}`;
      if (resolveUtilityToken(cand)) return cand;
    }
  }

  return null;
}

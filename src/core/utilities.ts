import { buildFluidClamp, decodeArbitraryCssValue } from './filters.js';
import {
  DEFAULT_BREAKPOINTS,
  SEMANTIC_Z_TOKENS,
  suggestClosest,
  SYSTEM_COLOR_TOKENS,
  tokenToCssVar,
  tokenToCssVarName,
} from './theme.js';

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
  dirScope?: 'rtl' | 'ltr';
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
  'ps:4',
  'pe:4',
  'm:0',
  'mx:auto',
  'ms:4',
  'me:4',
  'start:0',
  'end:0',
  'inset-inline:0',
  'inset-block:0',
  'w:full',
  'h:full',
  'max-w:md',
  'bg:surface',
  'bg:primary/15',
  'text:sm',
  'text:muted',
  'text:start',
  'text:end',
  'font:bold',
  'font:mono',
  'border',
  'border-s',
  'border-e',
  'radius:xl',
  'rounded-s:lg',
  'rounded-e:lg',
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
  'allow-discrete',
  'transition-discrete',
  'transition-normal',
  'interpolate-size',
  'interpolate-keywords',
  'interpolate-numeric',
  'anchor-name:menu',
  'anchor:menu',
  'anchor-area:bottom-start',
  'anchor-try:flip-both',
  'scroll-timeline:page/y',
  'view-timeline:reveal',
  'anim-timeline:view',
  'anim-range:entry',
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

const SYSTEM_COLOR_NAME_MAP = new Map<string, string>();
for (const [key, cssKeyword] of Object.entries(SYSTEM_COLOR_TOKENS)) {
  const shortName = key.replace(/^sys\./, '');
  SYSTEM_COLOR_NAME_MAP.set(shortName, cssKeyword);
  SYSTEM_COLOR_NAME_MAP.set(cssKeyword, cssKeyword);
  SYSTEM_COLOR_NAME_MAP.set(cssKeyword.toLowerCase(), cssKeyword);
}
const SYSTEM_COLOR_NAMES = Object.keys(SYSTEM_COLOR_TOKENS).map((k) => k.replace(/^sys\./, ''));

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

export const KNOWN_UTILITY_KEYS = [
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
  'space-inline',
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
  'ps',
  'pe',
  'pbs',
  'pbe',
  'm',
  'mx',
  'my',
  'mt',
  'mr',
  'mb',
  'ml',
  'ms',
  'me',
  'mbs',
  'mbe',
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
  'border-s',
  'border-e',
  'border-bs',
  'border-be',
  'border-inline',
  'border-block',
  'border-x',
  'border-y',
  'border-w',
  'radius',
  'radius-t',
  'radius-b',
  'radius-l',
  'radius-r',
  'radius-s',
  'radius-e',
  'rounded',
  'rounded-s',
  'rounded-e',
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
  'container',
  'inset',
  'inset-x',
  'inset-y',
  'inset-inline',
  'inset-block',
  'inset-s',
  'inset-e',
  'start',
  'end',
  'top',
  'right',
  'bottom',
  'left',
  'z',
  'anchor-name',
  'anchor',
  'position-anchor',
  'anchor-area',
  'position-area',
  'anchor-try',
  'position-try',
  'anchor-visible',
  'scroll-timeline',
  'view-timeline',
  'anim-timeline',
  'anim-range',
];

const BLUR_SIZES: Record<string, string> = {
  none: '0px',
  xs: '2px',
  sm: '4px',
  md: '8px',
  lg: '16px',
  xl: '24px',
  '2xl': '40px',
  '3xl': '64px',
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
  pressed: ':is([aria-pressed="true"], [data-pressed="true"])',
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
    const inner = Object.hasOwn(STATE_PSEUDO_MAP, innerKey)
      ? STATE_PSEUDO_MAP[innerKey]
      : undefined;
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

const TOKEN_REF_RE = /^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/;

function tryResolveSpaceValue(val: string, allowAuto: boolean = true): string | null {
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

function tryResolveSizeValue(val: string, axis: 'w' | 'h' | 'max-w' = 'w'): string | null {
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

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const KNOWN_RADIUS_SCALES = new Set(['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full']);
const ALLOWED_SHADOWS = new Set(['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'glow']);
const ALLOWED_ALIGNS = new Set(['left', 'center', 'right', 'justify', 'start', 'end']);
const ALLOWED_OVERFLOWS = new Set(['auto', 'hidden', 'clip', 'visible', 'scroll']);
const ALLOWED_POINTERS = new Set(['none', 'auto', 'all']);
const ALLOWED_SELECTS = new Set(['none', 'text', 'all', 'auto']);
const ALLOWED_WHITESPACE = new Set([
  'normal',
  'nowrap',
  'pre',
  'pre-line',
  'pre-wrap',
  'break-spaces',
]);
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

function resolveRadiusValue(val: string): string | null {
  if (KNOWN_RADIUS_SCALES.has(val)) {
    return tokenToCssVar(`radius.${val}`);
  }
  if (val.startsWith('$')) {
    return tokenToCssVar(val);
  }
  return isRawCssUnit(val) ? val : null;
}

function tryResolveLengthOrNumberPx(val: string): string | null {
  if (/^-?\d+(?:\.\d+)?$/.test(val)) return `${val}px`;
  if (isRawCssUnit(val) && val !== 'auto') return val;
  if (isCssMathOrVarFunction(val)) return decodeArbitraryCssValue(val);
  if (TOKEN_REF_RE.test(val)) return tokenToCssVar(val);
  return null;
}

function isColorLikeValue(val: string): boolean {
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

const SPACE_UTILITY_PROPS = new Map<string, { prop: string; allowAuto: boolean }>([
  ['gap', { prop: 'gap', allowAuto: false }],
  ['gap-x', { prop: 'column-gap', allowAuto: false }],
  ['gap-y', { prop: 'row-gap', allowAuto: false }],
  ['p', { prop: 'padding', allowAuto: false }],
  ['pad', { prop: 'padding', allowAuto: false }],
  ['px', { prop: 'padding-inline', allowAuto: false }],
  ['pad-x', { prop: 'padding-inline', allowAuto: false }],
  ['py', { prop: 'padding-block', allowAuto: false }],
  ['pad-y', { prop: 'padding-block', allowAuto: false }],
  ['pt', { prop: 'padding-top', allowAuto: false }],
  ['pad-t', { prop: 'padding-top', allowAuto: false }],
  ['pr', { prop: 'padding-right', allowAuto: false }],
  ['pad-r', { prop: 'padding-right', allowAuto: false }],
  ['pb', { prop: 'padding-bottom', allowAuto: false }],
  ['pad-b', { prop: 'padding-bottom', allowAuto: false }],
  ['pl', { prop: 'padding-left', allowAuto: false }],
  ['pad-l', { prop: 'padding-left', allowAuto: false }],
  ['ps', { prop: 'padding-inline-start', allowAuto: false }],
  ['pad-s', { prop: 'padding-inline-start', allowAuto: false }],
  ['pis', { prop: 'padding-inline-start', allowAuto: false }],
  ['pe', { prop: 'padding-inline-end', allowAuto: false }],
  ['pad-e', { prop: 'padding-inline-end', allowAuto: false }],
  ['pie', { prop: 'padding-inline-end', allowAuto: false }],
  ['pbs', { prop: 'padding-block-start', allowAuto: false }],
  ['pbe', { prop: 'padding-block-end', allowAuto: false }],
  ['m', { prop: 'margin', allowAuto: true }],
  ['mx', { prop: 'margin-inline', allowAuto: true }],
  ['my', { prop: 'margin-block', allowAuto: true }],
  ['mt', { prop: 'margin-top', allowAuto: true }],
  ['mr', { prop: 'margin-right', allowAuto: true }],
  ['mb', { prop: 'margin-bottom', allowAuto: true }],
  ['ml', { prop: 'margin-left', allowAuto: true }],
  ['ms', { prop: 'margin-inline-start', allowAuto: true }],
  ['mis', { prop: 'margin-inline-start', allowAuto: true }],
  ['me', { prop: 'margin-inline-end', allowAuto: true }],
  ['mie', { prop: 'margin-inline-end', allowAuto: true }],
  ['mbs', { prop: 'margin-block-start', allowAuto: true }],
  ['mbe', { prop: 'margin-block-end', allowAuto: true }],
  ['inset', { prop: 'inset', allowAuto: true }],
  ['inset-x', { prop: 'inset-inline', allowAuto: true }],
  ['inset-inline', { prop: 'inset-inline', allowAuto: true }],
  ['inset-y', { prop: 'inset-block', allowAuto: true }],
  ['inset-block', { prop: 'inset-block', allowAuto: true }],
  ['inset-s', { prop: 'inset-inline-start', allowAuto: true }],
  ['inset-e', { prop: 'inset-inline-end', allowAuto: true }],
  ['inset-bs', { prop: 'inset-block-start', allowAuto: true }],
  ['inset-be', { prop: 'inset-block-end', allowAuto: true }],
  ['start', { prop: 'inset-inline-start', allowAuto: true }],
  ['end', { prop: 'inset-inline-end', allowAuto: true }],
  ['top', { prop: 'top', allowAuto: true }],
  ['right', { prop: 'right', allowAuto: true }],
  ['bottom', { prop: 'bottom', allowAuto: true }],
  ['left', { prop: 'left', allowAuto: true }],
]);

const RADIUS_SIDE_PROPS = new Map<string, string[]>([
  ['radius', ['border-radius']],
  ['rounded', ['border-radius']],
  ['round', ['border-radius']],
  ['radius-t', ['border-top-left-radius', 'border-top-right-radius']],
  ['radius-b', ['border-bottom-left-radius', 'border-bottom-right-radius']],
  ['radius-l', ['border-top-left-radius', 'border-bottom-left-radius']],
  ['radius-r', ['border-top-right-radius', 'border-bottom-right-radius']],
  ['radius-s', ['border-start-start-radius', 'border-end-start-radius']],
  ['rounded-s', ['border-start-start-radius', 'border-end-start-radius']],
  ['radius-e', ['border-start-end-radius', 'border-end-end-radius']],
  ['rounded-e', ['border-start-end-radius', 'border-end-end-radius']],
  ['radius-ss', ['border-start-start-radius']],
  ['rounded-ss', ['border-start-start-radius']],
  ['radius-se', ['border-start-end-radius']],
  ['rounded-se', ['border-start-end-radius']],
  ['radius-es', ['border-end-start-radius']],
  ['rounded-es', ['border-end-start-radius']],
  ['radius-ee', ['border-end-end-radius']],
  ['rounded-ee', ['border-end-end-radius']],
]);

function resolveBlurValue(val: string): string | null {
  return Object.hasOwn(BLUR_SIZES, val)
    ? BLUR_SIZES[val]
    : val.startsWith('$')
      ? tokenToCssVar(val)
      : isRawCssUnit(val)
        ? val
        : null;
}

function resolveTimeValue(val: string): string | null {
  if (val.startsWith('$')) return tokenToCssVar(val);
  if (!/^\d+(?:\.\d+)?(?:ms|s)?$/.test(val)) return null;
  return /^\d+(?:\.\d+)?$/.test(val) ? `${val}ms` : val;
}

function parseWidthColorPair(val: string): { width: string; color: string } | null {
  const compoundColon = val.indexOf(':');
  if (compoundColon <= 0) return null;
  const wRaw = val.slice(0, compoundColon);
  const cRaw = val.slice(compoundColon + 1);
  const width = /^\d+$/.test(wRaw) ? `${wRaw}px` : isRawCssUnit(wRaw) ? wRaw : null;
  const color = resolveColorValue(cRaw);
  return width && color ? { width, color } : null;
}

const SIZE_UTILITY_PROPS = new Map<string, { prop: string; axis: 'w' | 'h' | 'max-w' }>([
  ['w', { prop: 'width', axis: 'w' }],
  ['h', { prop: 'height', axis: 'h' }],
  ['min-w', { prop: 'min-width', axis: 'w' }],
  ['max-w', { prop: 'max-width', axis: 'max-w' }],
  ['min-h', { prop: 'min-height', axis: 'h' }],
  ['max-h', { prop: 'max-height', axis: 'h' }],
]);

const BORDER_SIDE_PROPS = new Map<string, string[]>([
  ['border', ['border']],
  ['border-t', ['border-top']],
  ['border-b', ['border-bottom']],
  ['border-l', ['border-left']],
  ['border-r', ['border-right']],
  ['border-s', ['border-inline-start']],
  ['border-is', ['border-inline-start']],
  ['border-e', ['border-inline-end']],
  ['border-ie', ['border-inline-end']],
  ['border-bs', ['border-block-start']],
  ['border-be', ['border-block-end']],
  ['border-inline', ['border-inline']],
  ['border-block', ['border-block']],
  ['border-x', ['border-left', 'border-right']],
  ['border-y', ['border-top', 'border-bottom']],
]);

function resolveBorderDeclarations(props: string[], val: string): Array<[string, string]> | null {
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

export type CoreUtilityResult = {
  declarations: Array<[string, string]>;
  extraHoverDeclarations?: Array<[string, string]>;
  extraActiveDeclarations?: Array<[string, string]>;
  extraSelectorRules?: Array<{ suffix: string; declarations: Array<[string, string]> }>;
  keyframeName?: string;
};

function buildStaticSingleWordUtilities(): Map<string, CoreUtilityResult> {
  const map = new Map<string, CoreUtilityResult>();
  const add = (keys: string | string[], result: CoreUtilityResult) => {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      map.set(key, result);
    }
  };

  add(['row', 'flex'], {
    declarations: [
      ['display', 'flex'],
      ['flex-direction', 'row'],
    ],
  });
  add(['hstack', 'h-stack'], {
    declarations: [
      ['display', 'flex'],
      ['flex-direction', 'row'],
      ['align-items', 'center'],
    ],
  });
  add(['inline-row', 'inline-flex'], {
    declarations: [
      ['display', 'inline-flex'],
      ['flex-direction', 'row'],
    ],
  });
  add(['col', 'stack', 'flex-col', 'vstack', 'v-stack'], {
    declarations: [
      ['display', 'flex'],
      ['flex-direction', 'column'],
    ],
  });
  add('inline-col', {
    declarations: [
      ['display', 'inline-flex'],
      ['flex-direction', 'column'],
    ],
  });
  add('wrap', { declarations: [['flex-wrap', 'wrap']] });
  add('nowrap', { declarations: [['flex-wrap', 'nowrap']] });
  add('grid', { declarations: [['display', 'grid']] });
  add('inline-grid', { declarations: [['display', 'inline-grid']] });
  add('subgrid', {
    declarations: [
      ['display', 'grid'],
      ['grid-template-rows', 'subgrid'],
    ],
  });
  add('cover', {
    declarations: [
      ['object-fit', 'cover'],
      ['width', '100%'],
      ['height', '100%'],
    ],
  });
  add('contain', { declarations: [['object-fit', 'contain']] });
  add('balance', { declarations: [['text-wrap', 'balance']] });
  add('pretty', { declarations: [['text-wrap', 'pretty']] });
  add('tabular-nums', { declarations: [['font-variant-numeric', 'tabular-nums']] });
  for (const disp of ['block', 'inline-block', 'inline']) {
    add(disp, { declarations: [['display', disp]] });
  }
  add('hidden', { declarations: [['display', 'none']] });
  add(['center', 'items-center'], { declarations: [['align-items', 'center']] });
  add('middle', {
    declarations: [
      ['align-items', 'center'],
      ['justify-content', 'center'],
    ],
  });
  add('place-center', {
    declarations: [
      ['display', 'grid'],
      ['place-items', 'center'],
    ],
  });
  add(['between', 'justify-between'], { declarations: [['justify-content', 'space-between']] });
  add('around', { declarations: [['justify-content', 'space-around']] });
  add('evenly', { declarations: [['justify-content', 'space-evenly']] });
  add('start', { declarations: [['align-items', 'flex-start']] });
  add('end', { declarations: [['align-items', 'flex-end']] });
  add('stretch', { declarations: [['align-items', 'stretch']] });
  add(['grow', 'flex-1'], { declarations: [['flex', '1 1 0%']] });
  add('auto-grid', {
    declarations: [
      ['display', 'grid'],
      ['grid-template-columns', 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))'],
    ],
  });
  add('collapse-rows', {
    declarations: [
      ['display', 'grid'],
      ['grid-template-rows', '0fr'],
    ],
  });
  add('expand-rows', {
    declarations: [
      ['display', 'grid'],
      ['grid-template-rows', '1fr'],
    ],
  });
  add('divide-y', {
    declarations: [],
    extraSelectorRules: [
      {
        suffix: ' > :where(* + *)',
        declarations: [['border-top', '1px solid var(--sf-color-border)']],
      },
    ],
  });
  add('divide-x', {
    declarations: [],
    extraSelectorRules: [
      {
        suffix: ' > :where(* + *)',
        declarations: [['border-left', '1px solid var(--sf-color-border)']],
      },
    ],
  });
  add('divide-inline', {
    declarations: [],
    extraSelectorRules: [
      {
        suffix: ' > :where(* + *)',
        declarations: [['border-inline-start', '1px solid var(--sf-color-border)']],
      },
    ],
  });
  add('stagger', {
    declarations: [['--sf-stagger', '65ms']],
    extraSelectorRules: STAGGER_RULES,
  });
  for (const [borderKey, props] of BORDER_SIDE_PROPS) {
    add(borderKey, {
      declarations: props.map((prop): [string, string] => [
        prop,
        '1px solid var(--sf-color-border)',
      ]),
    });
  }
  add(['pill', 'circle'], { declarations: [['border-radius', '9999px']] });
  add('rounded', { declarations: [['border-radius', 'var(--sf-radius-lg)']] });
  add('ring', { declarations: [['box-shadow', '0 0 0 2px var(--sf-color-primary)']] });
  add('glass', {
    declarations: [
      ['background', 'color-mix(in oklab, var(--sf-color-surface) 65%, transparent)'],
      ['backdrop-filter', 'blur(16px)'],
      ['-webkit-backdrop-filter', 'blur(16px)'],
      ['border', '1px solid color-mix(in oklab, var(--sf-color-fg) 10%, transparent)'],
    ],
  });
  add('italic', { declarations: [['font-style', 'italic']] });
  for (const tf of ['uppercase', 'lowercase', 'capitalize']) {
    add(tf, { declarations: [['text-transform', tf]] });
  }
  add('underline', { declarations: [['text-decoration', 'underline']] });
  add('no-underline', { declarations: [['text-decoration', 'none']] });
  add('truncate', {
    declarations: [
      ['overflow', 'hidden'],
      ['text-overflow', 'ellipsis'],
      ['white-space', 'nowrap'],
    ],
  });
  add('nowrap-text', { declarations: [['white-space', 'nowrap']] });
  add('pre', { declarations: [['white-space', 'pre-wrap']] });
  add('break-all', { declarations: [['word-break', 'break-all']] });
  add('break-words', { declarations: [['overflow-wrap', 'break-word']] });
  add('break-keep', { declarations: [['word-break', 'keep-all']] });
  add('break-normal', {
    declarations: [
      ['overflow-wrap', 'normal'],
      ['word-break', 'normal'],
    ],
  });
  for (const pos of ['relative', 'absolute', 'fixed', 'sticky', 'static']) {
    add(pos, { declarations: [['position', pos]] });
  }
  add('transition', {
    declarations: [
      [
        'transition',
        'transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out), background-color 180ms var(--sf-ease-out), border-color 180ms var(--sf-ease-out), color 180ms var(--sf-ease-out), opacity 180ms var(--sf-ease-out)',
      ],
    ],
  });
  add('lift', { declarations: [['transform', 'translateY(-3px)']] });
  add('press', { declarations: [['transform', 'scale(0.98)']] });
  add('container', { declarations: [['container-type', 'inline-size']] });
  add('glow', { declarations: [['box-shadow', 'var(--sf-shadow-glow)']] });
  add('gradient-text', {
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
  });
  // Telepathic one-word aliases
  add('bold', { declarations: [['font-weight', '700']] });
  add('semibold', { declarations: [['font-weight', '600']] });
  add('medium', { declarations: [['font-weight', '500']] });
  add('mono', { declarations: [['font-family', 'var(--sf-font-mono)']] });
  add('sans', { declarations: [['font-family', 'var(--sf-font-sans)']] });
  add('pointer', { declarations: [['cursor', 'pointer']] });
  add('no-select', { declarations: [['user-select', 'none']] });
  add('divider', {
    declarations: [
      ['width', '100%'],
      ['height', '1px'],
      ['background', 'var(--sf-color-border)'],
      ['border', 'none'],
    ],
  });
  add('skeleton', {
    declarations: [
      [
        'background-image',
        'linear-gradient(90deg, var(--sf-color-surface-2) 0%, var(--sf-color-surface-3) 50%, var(--sf-color-surface-2) 100%)',
      ],
      ['background-size', '200% 100%'],
      ['animation', 'sf-shimmer 2.2s linear infinite'],
    ],
    keyframeName: 'sf-shimmer',
  });
  add('sr-only', {
    declarations: [
      ['position', 'absolute'],
      ['width', '1px'],
      ['height', '1px'],
      ['padding', '0'],
      ['margin', '-1px'],
      ['overflow', 'hidden'],
      ['clip', 'rect(0, 0, 0, 0)'],
      ['clip-path', 'inset(50%)'],
      ['white-space', 'nowrap'],
      ['border-width', '0'],
    ],
  });
  add('not-sr-only', {
    declarations: [
      ['position', 'static'],
      ['width', 'auto'],
      ['height', 'auto'],
      ['padding', '0'],
      ['margin', '0'],
      ['overflow', 'visible'],
      ['clip', 'auto'],
      ['clip-path', 'none'],
      ['white-space', 'normal'],
    ],
  });
  add('border-collapse', { declarations: [['border-collapse', 'collapse']] });
  add('border-separate', { declarations: [['border-collapse', 'separate']] });
  add('table-fixed', { declarations: [['table-layout', 'fixed']] });
  add('table-auto', { declarations: [['table-layout', 'auto']] });
  add('list-none', { declarations: [['list-style-type', 'none']] });
  add('appearance-none', {
    declarations: [
      ['appearance', 'none'],
      ['-webkit-appearance', 'none'],
    ],
  });
  add('scroll-smooth', { declarations: [['scroll-behavior', 'smooth']] });
  add('isolate', { declarations: [['isolation', 'isolate']] });
  add('outline-none', { declarations: [['outline', 'none']] });
  add('allow-discrete', { declarations: [['transition-behavior', 'allow-discrete']] });
  add('transition-discrete', { declarations: [['transition-behavior', 'allow-discrete']] });
  add('transition-normal', { declarations: [['transition-behavior', 'normal']] });
  add('interpolate-size', { declarations: [['interpolate-size', 'allow-keywords']] });
  add('interpolate-keywords', { declarations: [['interpolate-size', 'allow-keywords']] });
  add('interpolate-numeric', { declarations: [['interpolate-size', 'numeric-only']] });

  return map;
}

const STATIC_SINGLE_WORD_UTILITIES = buildStaticSingleWordUtilities();
const NEGATIVE_CORE_UTILITY_RE =
  /^-(m|mx|my|mt|mr|mb|ml|ms|me|mbs|mbe|top|right|bottom|left|start|end|inset|inset-x|inset-y|inset-inline|inset-block|inset-s|inset-e|x|y|translate-x|translate-y|rotate|z)(?::|-)(.+)$/;
const HYPHEN_KEY_VALUE_RE =
  /^(p|pad|px|py|pt|pr|pb|pl|ps|pe|pbs|pbe|m|mx|my|mt|mr|mb|ml|ms|me|mbs|mbe|gap|w|h|radius|rounded|shadow|cols|span|z|opacity)-(.+)$/;
const VIEW_TRANSITION_IDENT_RE = /^(?:none|-?[a-zA-Z_][a-zA-Z0-9_-]*)$/;

/**
 * Resolves a core (unprefixed) Starfall utility token into CSS declarations.
 * Returns null if the token is not a recognized utility (e.g. it is a template or variant name).
 */
export function resolveCoreUtility(rawCoreToken: string): CoreUtilityResult | null {
  // Normalize leading-minus negative tokens like `-mt:2`, `-mx-4`, `-top:2`, `-translate-y:2`, `-rotate:45`
  let coreToken = rawCoreToken;
  if (coreToken.startsWith('-') && !coreToken.startsWith('--')) {
    const negMatch = NEGATIVE_CORE_UTILITY_RE.exec(coreToken);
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
      if (rawVal.length > 0 && /^(?:--[a-zA-Z0-9_-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/.test(prop)) {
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

  // 3. O(1) static single-word utility lookup (zero per-call allocations)
  const staticHit = STATIC_SINGLE_WORD_UTILITIES.get(coreToken);
  if (staticHit) return staticHit;

  // 4. Key:Value utilities (also accept unambiguous hyphen form like pad-4, gap-3, rounded-lg)
  let key = '';
  let val = '';
  const colonIdx = coreToken.indexOf(':');
  if (colonIdx > 0) {
    key = coreToken.slice(0, colonIdx);
    val = coreToken.slice(colonIdx + 1);
  } else {
    const hyphenMatch = HYPHEN_KEY_VALUE_RE.exec(coreToken);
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
    return arb ? resolveBracketedUtilityKey(key, arb) : null;
  }

  // 4b. Table-driven spacing, sizing, border, and radius families
  const spaceSpec = SPACE_UTILITY_PROPS.get(key);
  if (spaceSpec) {
    const sp = tryResolveSpaceValue(val, spaceSpec.allowAuto);
    return sp ? { declarations: [[spaceSpec.prop, sp]] } : null;
  }
  const sizeSpec = SIZE_UTILITY_PROPS.get(key);
  if (sizeSpec) {
    const sz = tryResolveSizeValue(val, sizeSpec.axis);
    return sz ? { declarations: [[sizeSpec.prop, sz]] } : null;
  }
  const borderProps = BORDER_SIDE_PROPS.get(key);
  if (borderProps) {
    const decls = resolveBorderDeclarations(borderProps, val);
    return decls ? { declarations: decls } : null;
  }
  const radiusProps = RADIUS_SIDE_PROPS.get(key);
  if (radiusProps) {
    const r = resolveRadiusValue(val);
    return r ? { declarations: radiusProps.map((prop): [string, string] => [prop, r]) } : null;
  }

  return resolveKeyValueUtility(key, val);
}

function resolveKeyValueUtility(key: string, val: string): CoreUtilityResult | null {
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
      else if (TOKEN_REF_RE.test(val)) step = tokenToCssVar(val);
      else if (isCssMathOrVarFunction(val)) step = decodeArbitraryCssValue(val);
      if (!step) return null;
      return {
        declarations: [['--sf-stagger', step]],
        extraSelectorRules: STAGGER_RULES,
      };
    }
    case 'span':
      if (val === 'full') return { declarations: [['grid-column', '1 / -1']] };
      return /^\d+$/.test(val)
        ? { declarations: [['grid-column', `span ${val} / span ${val}`]] }
        : null;
    case 'row-span':
      if (val === 'full') return { declarations: [['grid-row', '1 / -1']] };
      return /^\d+$/.test(val)
        ? { declarations: [['grid-row', `span ${val} / span ${val}`]] }
        : null;
    case 'fit':
    case 'object':
      return ALLOWED_OBJECT_FITS.has(val) ? { declarations: [['object-fit', val]] } : null;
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
    case 'space-inline': {
      const sp = tryResolveSpaceValue(val, true);
      if (!sp) return null;
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['margin-inline-start', sp]],
          },
        ],
      };
    }
    case 'items':
      return Object.hasOwn(ITEMS_MAP, val)
        ? { declarations: [['align-items', ITEMS_MAP[val]]] }
        : null;
    case 'justify':
      return Object.hasOwn(JUSTIFY_MAP, val)
        ? { declarations: [['justify-content', JUSTIFY_MAP[val]]] }
        : null;
    case 'content':
      return Object.hasOwn(CONTENT_MAP, val)
        ? { declarations: [['align-content', CONTENT_MAP[val]]] }
        : null;
    case 'place-items':
      return isValidPlaceItems(val)
        ? { declarations: [['place-items', val.replace(/_/g, ' ')]] }
        : null;
    case 'self':
      return Object.hasOwn(SELF_MAP, val)
        ? { declarations: [['align-self', SELF_MAP[val]]] }
        : null;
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

    // Sizing shortcuts
    case 'size':
    case 'square': {
      const s = tryResolveSizeValue(val, 'w');
      return s
        ? {
            declarations: [
              ['width', s],
              ['height', s],
            ],
          }
        : null;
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
      if (TOKEN_REF_RE.test(val)) {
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
      if (
        val === 'left' ||
        val === 'center' ||
        val === 'right' ||
        val === 'justify' ||
        val === 'start' ||
        val === 'end'
      ) {
        return { declarations: [['text-align', val]] };
      }
      if (val === 'balance' || val === 'pretty' || val === 'nowrap') {
        return { declarations: [['text-wrap', val]] };
      }
      if (Object.hasOwn(TEXT_SIZES, val)) {
        const [fs, lh] = TEXT_SIZES[val];
        return {
          declarations: [
            ['font-size', fs],
            ['line-height', lh],
          ],
        };
      }
      const c = resolveColorValue(val);
      if (c) return { declarations: [['color', c]] };
      if (isRawCssUnit(val)) return { declarations: [['font-size', val]] };
      return null;
    }
    case 'border-w': {
      const bw = tryResolveLengthOrNumberPx(val);
      return bw ? { declarations: [['border-width', bw]] } : null;
    }
    case 'shadow': {
      if (val === 'none') return { declarations: [['box-shadow', 'none']] };
      if (TOKEN_REF_RE.test(val)) return { declarations: [['box-shadow', tokenToCssVar(val)]] };
      if (ALLOWED_SHADOWS.has(val)) {
        return { declarations: [['box-shadow', tokenToCssVar(`shadow.${val}`)]] };
      }
      return null;
    }
    case 'ring': {
      if (val === '0' || val === 'none') {
        return { declarations: [['box-shadow', 'none']] };
      }
      const pair = parseWidthColorPair(val);
      if (pair) return { declarations: [['box-shadow', `0 0 0 ${pair.width} ${pair.color}`]] };
      const w = tryResolveLengthOrNumberPx(val);
      if (w) return { declarations: [['box-shadow', `0 0 0 ${w} var(--sf-color-primary)`]] };
      const c = resolveColorValue(val);
      return c ? { declarations: [['box-shadow', `0 0 0 2px ${c}`]] } : null;
    }

    // Typography
    case 'font':
      if (val === 'sans' || val === 'mono') {
        return { declarations: [['font-family', tokenToCssVar(`font.${val}`)]] };
      }
      if (Object.hasOwn(FONT_WEIGHTS, val)) {
        return { declarations: [['font-weight', FONT_WEIGHTS[val]]] };
      }
      if (/^\d{3}$/.test(val)) {
        return { declarations: [['font-weight', val]] };
      }
      return null;
    case 'leading': {
      if (Object.hasOwn(LEADING_MAP, val))
        return { declarations: [['line-height', LEADING_MAP[val]]] };
      if (TOKEN_REF_RE.test(val)) return { declarations: [['line-height', tokenToCssVar(val)]] };
      if (/^\d+(?:\.\d+)?$/.test(val) || isRawCssUnit(val)) {
        return { declarations: [['line-height', val]] };
      }
      return null;
    }
    case 'tracking': {
      if (Object.hasOwn(TRACKING_MAP, val))
        return { declarations: [['letter-spacing', TRACKING_MAP[val]]] };
      if (TOKEN_REF_RE.test(val)) return { declarations: [['letter-spacing', tokenToCssVar(val)]] };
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
      if (TOKEN_REF_RE.test(val)) return { declarations: [['opacity', tokenToCssVar(val)]] };
      if (!/^\d+(?:\.\d+)?%?$/.test(val)) return null;
      const num = Number(val.replace(/%$/, ''));
      const op = val.endsWith('%') || num > 1 ? String(num / 100) : val;
      return { declarations: [['opacity', op]] };
    }
    case 'blur': {
      const resolved = resolveBlurValue(val);
      return resolved ? { declarations: [['filter', `blur(${resolved})`]] } : null;
    }
    case 'backdrop-blur':
    case 'backdrop': {
      const resolved = resolveBlurValue(val);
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
      return VIEW_TRANSITION_IDENT_RE.test(val)
        ? { declarations: [['view-transition-name', val]] }
        : null;
    case 'scrollbar':
      if (val === 'none') {
        return { declarations: [['scrollbar-width', 'none']] };
      }
      if (val === 'thin') {
        return { declarations: [['scrollbar-width', 'thin']] };
      }
      return null;
    case 'scale': {
      if (TOKEN_REF_RE.test(val))
        return { declarations: [['transform', `scale(${tokenToCssVar(val)})`]] };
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
      else if (TOKEN_REF_RE.test(val)) deg = tokenToCssVar(val);
      else if (isCssMathOrVarFunction(val)) deg = decodeArbitraryCssValue(val);
      return deg ? { declarations: [['transform', `rotate(${deg})`]] } : null;
    }
    case 'glow': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [['box-shadow', `0 0 28px -4px color-mix(in oklab, ${c} 48%, transparent)`]],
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
      if (Object.hasOwn(GRADIENT_PRESETS, val)) {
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
      const dir = Object.hasOwn(GRADIENT_DIR_MAP, val)
        ? GRADIENT_DIR_MAP[val]
        : /^-?\d+(\.\d+)?deg$/.test(val)
          ? val
          : null;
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
      if (Object.hasOwn(ANIMATE_MAP, val)) {
        return {
          declarations: [['animation', ANIMATE_MAP[val][0]]],
          keyframeName: ANIMATE_MAP[val][1],
        };
      }
      return null;
    }
    case 'delay': {
      const ms = resolveTimeValue(val);
      return ms
        ? {
            declarations: [
              ['animation-delay', ms],
              ['transition-delay', ms],
            ],
          }
        : null;
    }
    case 'duration': {
      const ms = resolveTimeValue(val);
      return ms
        ? {
            declarations: [
              ['transition-duration', ms],
              ['animation-duration', ms],
            ],
          }
        : null;
    }
    case 'fluid-text': {
      const parts = val.split(':');
      if (parts.length === 2) {
        const minExpr = Object.hasOwn(TEXT_SIZES, parts[0])
          ? TEXT_SIZES[parts[0]][0]
          : isRawCssUnit(parts[0])
            ? parts[0]
            : null;
        const maxExpr = Object.hasOwn(TEXT_SIZES, parts[1])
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
      const cssProp = Object.hasOwn(FLUID_SPACE_PROPS, key) ? FLUID_SPACE_PROPS[key] : undefined;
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
      const pair = parseWidthColorPair(val);
      if (pair) return { declarations: [['outline', `${pair.width} solid ${pair.color}`]] };
      if (/^\d+$/.test(val)) {
        return { declarations: [['outline', `${val}px solid var(--sf-color-primary)`]] };
      }
      const c = resolveColorValue(val);
      return c ? { declarations: [['outline', `2px solid ${c}`]] } : null;
    }
    case 'outline-offset': {
      const off = tryResolveLengthOrNumberPx(val);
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
      return Object.hasOwn(RESIZE_MAP, val)
        ? { declarations: [['resize', RESIZE_MAP[val]]] }
        : null;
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
    case 'container': {
      if (val === 'size' || val === 'inline-size' || val === 'normal') {
        return { declarations: [['container-type', val]] };
      }
      const slashIdx = val.indexOf('/');
      if (slashIdx > 0) {
        const cName = val.slice(0, slashIdx).trim();
        const cType = val.slice(slashIdx + 1).trim();
        if (
          /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(cName) &&
          (cType === 'size' || cType === 'inline-size' || cType === 'normal')
        ) {
          return {
            declarations: [
              ['container-type', cType],
              ['container-name', cName],
            ],
          };
        }
        return null;
      }
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(val)) {
        return {
          declarations: [
            ['container-type', 'inline-size'],
            ['container-name', val],
          ],
        };
      }
      return null;
    }
    case 'z':
      if (Object.hasOwn(SEMANTIC_Z_TOKENS, `z.${val}`)) {
        return { declarations: [['z-index', tokenToCssVar(`z.${val}`)]] };
      }
      return /^(?:auto|-?\d+)$/.test(val) ? { declarations: [['z-index', val]] } : null;

    // CSS Anchor Positioning (`anchor-name:*`, `anchor:*`, `anchor-area:*`, `anchor-try:*`, `anchor-visible:*`)
    case 'anchor-name': {
      if (val === 'none') return { declarations: [['anchor-name', 'none']] };
      const clean = val.startsWith('--') ? val.slice(2) : val;
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) return null;
      return { declarations: [['anchor-name', `--${clean}`]] };
    }
    case 'anchor':
    case 'position-anchor': {
      if (val === 'auto' || val === 'none') return { declarations: [['position-anchor', val]] };
      const clean = val.startsWith('--') ? val.slice(2) : val;
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) return null;
      return { declarations: [['position-anchor', `--${clean}`]] };
    }
    case 'anchor-area':
    case 'position-area': {
      const ANCHOR_AREA_MAP: Record<string, string> = {
        top: 'top',
        bottom: 'bottom',
        left: 'left',
        right: 'right',
        center: 'center',
        'top-start': 'top span-inline-end',
        'top-end': 'top span-inline-start',
        'top-left': 'top left',
        'top-right': 'top right',
        'bottom-start': 'bottom span-inline-end',
        'bottom-end': 'bottom span-inline-start',
        'bottom-left': 'bottom left',
        'bottom-right': 'bottom right',
        'left-start': 'left span-block-end',
        'left-end': 'left span-block-start',
        'right-start': 'right span-block-end',
        'right-end': 'right span-block-start',
        'block-start': 'block-start',
        'block-end': 'block-end',
        'inline-start': 'inline-start',
        'inline-end': 'inline-end',
        'span-all': 'span-all',
      };
      if (Object.hasOwn(ANCHOR_AREA_MAP, val)) {
        return { declarations: [['position-area', ANCHOR_AREA_MAP[val]]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['position-area', arb]] } : null;
      }
      return null;
    }
    case 'anchor-try':
    case 'position-try': {
      const ANCHOR_TRY_MAP: Record<string, string> = {
        none: 'none',
        'flip-block': 'flip-block',
        'flip-inline': 'flip-inline',
        'flip-start': 'flip-start',
        'flip-both': 'flip-block, flip-inline',
        all: 'flip-block, flip-inline, flip-block flip-inline',
      };
      if (Object.hasOwn(ANCHOR_TRY_MAP, val)) {
        return { declarations: [['position-try-fallbacks', ANCHOR_TRY_MAP[val]]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['position-try-fallbacks', arb]] } : null;
      }
      return null;
    }
    case 'anchor-visible': {
      const ALLOWED_VIS = new Set(['always', 'anchors-valid', 'anchors-visible', 'no-overflow']);
      return ALLOWED_VIS.has(val) ? { declarations: [['position-visibility', val]] } : null;
    }

    // Scroll-Driven Animations (`scroll-timeline:*`, `view-timeline:*`, `anim-timeline:*`, `anim-range:*`)
    case 'scroll-timeline':
    case 'view-timeline': {
      const slashIdx = val.indexOf('/');
      const rawName = slashIdx > 0 ? val.slice(0, slashIdx) : val;
      const axis = slashIdx > 0 ? val.slice(slashIdx + 1) : 'block';
      const clean = rawName.startsWith('--') ? rawName.slice(2) : rawName;
      const ALLOWED_AXES = new Set(['block', 'inline', 'x', 'y']);
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean) || !ALLOWED_AXES.has(axis)) return null;
      return {
        declarations: [
          [`${key}-name`, `--${clean}`],
          [`${key}-axis`, axis],
        ],
      };
    }
    case 'anim-timeline': {
      const TIMELINE_MAP: Record<string, string> = {
        auto: 'auto',
        none: 'none',
        scroll: 'scroll()',
        'scroll-x': 'scroll(x)',
        'scroll-y': 'scroll(y)',
        'scroll-block': 'scroll(block)',
        'scroll-inline': 'scroll(inline)',
        'scroll-root': 'scroll(root)',
        view: 'view()',
        'view-x': 'view(x)',
        'view-y': 'view(y)',
        'view-block': 'view(block)',
        'view-inline': 'view(inline)',
      };
      if (Object.hasOwn(TIMELINE_MAP, val)) {
        return { declarations: [['animation-timeline', TIMELINE_MAP[val]]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['animation-timeline', arb]] } : null;
      }
      const clean = val.startsWith('--') ? val.slice(2) : val;
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) {
        return { declarations: [['animation-timeline', `--${clean}`]] };
      }
      return null;
    }
    case 'anim-range': {
      const ALLOWED_RANGES = new Set([
        'normal',
        'cover',
        'contain',
        'entry',
        'exit',
        'entry-crossing',
        'exit-crossing',
      ]);
      if (ALLOWED_RANGES.has(val)) {
        return { declarations: [['animation-range', val]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['animation-range', arb]] } : null;
      }
      return null;
    }
    default:
      return null;
  }
}

const VALID_PLACE_KEYWORDS = new Set(['start', 'end', 'center', 'stretch', 'baseline']);

function isValidPlaceItems(val: string): boolean {
  const parts = val.split('_').filter(Boolean);
  return (
    (parts.length === 1 || parts.length === 2) && parts.every((p) => VALID_PLACE_KEYWORDS.has(p))
  );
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
  ['ps', 'padding-inline-start'],
  ['pad-s', 'padding-inline-start'],
  ['pis', 'padding-inline-start'],
  ['pe', 'padding-inline-end'],
  ['pad-e', 'padding-inline-end'],
  ['pie', 'padding-inline-end'],
  ['pbs', 'padding-block-start'],
  ['pbe', 'padding-block-end'],
  ['m', 'margin'],
  ['mx', 'margin-inline'],
  ['my', 'margin-block'],
  ['mt', 'margin-top'],
  ['mr', 'margin-right'],
  ['mb', 'margin-bottom'],
  ['ml', 'margin-left'],
  ['ms', 'margin-inline-start'],
  ['mis', 'margin-inline-start'],
  ['me', 'margin-inline-end'],
  ['mie', 'margin-inline-end'],
  ['mbs', 'margin-block-start'],
  ['mbe', 'margin-block-end'],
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
  ['shadow', 'box-shadow'],
  ['leading', 'line-height'],
  ['tracking', 'letter-spacing'],
  ['opacity', 'opacity'],
  ['outline', 'outline'],
  ['outline-offset', 'outline-offset'],
  ['accent', 'accent-color'],
  ['caret', 'caret-color'],
  ['inset', 'inset'],
  ['inset-x', 'inset-inline'],
  ['inset-inline', 'inset-inline'],
  ['inset-y', 'inset-block'],
  ['inset-block', 'inset-block'],
  ['inset-s', 'inset-inline-start'],
  ['inset-e', 'inset-inline-end'],
  ['inset-bs', 'inset-block-start'],
  ['inset-be', 'inset-block-end'],
  ['start', 'inset-inline-start'],
  ['end', 'inset-inline-end'],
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
  const radiusProps = RADIUS_SIDE_PROPS.get(key);
  if (radiusProps) {
    return { declarations: radiusProps.map((p): [string, string] => [p, arb]) };
  }

  switch (key) {
    case 'size':
    case 'square':
      return {
        declarations: [
          ['width', arb],
          ['height', arb],
        ],
      };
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
    case 'space-inline':
      return {
        declarations: [],
        extraSelectorRules: [
          { suffix: ' > :where(* + *)', declarations: [['margin-inline-start', arb]] },
        ],
      };
    case 'text':
      return { declarations: [[isColorLikeValue(arb) ? 'color' : 'font-size', arb]] };
    case 'font':
      return { declarations: [[/^\d+$/.test(arb) ? 'font-weight' : 'font-family', arb]] };
    case 'border':
    case 'border-t':
    case 'border-b':
    case 'border-l':
    case 'border-r':
    case 'border-s':
    case 'border-is':
    case 'border-e':
    case 'border-ie':
    case 'border-bs':
    case 'border-be':
    case 'border-inline':
    case 'border-block':
    case 'border-x':
    case 'border-y': {
      const props = BORDER_SIDE_PROPS.get(key) ?? ['border'];
      if (arb.includes(' ')) {
        return { declarations: props.map((p) => [p, arb]) };
      }
      const suffix = isColorLikeValue(arb) ? 'color' : 'width';
      return {
        declarations: props.map((p) => [`${p}-${suffix}`, arb]),
      };
    }
    case 'ring':
      return {
        declarations: [
          ['box-shadow', arb.includes(' ') ? arb : `0 0 0 ${arb} var(--sf-color-primary)`],
        ],
      };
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
      return {
        declarations: [
          ['transition-duration', arb],
          ['animation-duration', arb],
        ],
      };
    case 'delay':
      return {
        declarations: [
          ['animation-delay', arb],
          ['transition-delay', arb],
        ],
      };
    case 'anchor-area':
    case 'position-area':
      return { declarations: [['position-area', arb]] };
    case 'anchor-try':
    case 'position-try':
      return { declarations: [['position-try-fallbacks', arb]] };
    case 'anim-timeline':
      return { declarations: [['animation-timeline', arb]] };
    case 'anim-range':
      return { declarations: [['animation-range', arb]] };
    default:
      return null;
  }
}

const RESOLVED_UTILITY_CACHE = new Map<string, ResolvedUtility | null>();
const MAX_RESOLVED_UTILITY_CACHE_SIZE = 2048;
const AT_MEDIA_MODIFIERS = new Map<string, string>([
  ['print', 'print'],
  ['motion-safe', '(prefers-reduced-motion: no-preference)'],
  ['motion-reduce', '(prefers-reduced-motion: reduce)'],
  ['forced-colors', '(forced-colors: active)'],
  ['contrast-more', '(prefers-contrast: more)'],
  ['contrast-less', '(prefers-contrast: less)'],
]);

/**
 * Resolves a full `data-sf` inline token including stackable modifiers
 * (`@md:`, `@dark:`, `hover:`, `focus:`, `busy:`, `!`).
 */
export function resolveUtilityToken(rawToken: string): ResolvedUtility | null {
  const trimmed = rawToken.trim();
  const cacheable = trimmed.length > 0 && !trimmed.startsWith('$') && !trimmed.startsWith('--');
  if (cacheable && RESOLVED_UTILITY_CACHE.has(trimmed)) {
    return RESOLVED_UTILITY_CACHE.get(trimmed)!;
  }

  const resolved = resolveUtilityTokenUncached(trimmed);
  if (cacheable) {
    if (RESOLVED_UTILITY_CACHE.size >= MAX_RESOLVED_UTILITY_CACHE_SIZE) {
      RESOLVED_UTILITY_CACHE.clear();
    }
    RESOLVED_UTILITY_CACHE.set(trimmed, resolved);
  }
  return resolved;
}

function resolveUtilityTokenUncached(rawToken: string): ResolvedUtility | null {
  let token = rawToken;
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
  let dirScope: 'rtl' | 'ltr' | undefined;
  let groupState: string | undefined;
  let peerState: string | undefined;

  const appendQuery = (prev: string | undefined, next: string) => {
    if (!prev) return next;
    // CSS media types (e.g. `print`) must precede media feature expressions in `@media`
    if (!next.startsWith('(') && prev.startsWith('(')) return `${next} and ${prev}`;
    return `${prev} and ${next}`;
  };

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
        if (mod === 'rtl' || mod === 'ltr') {
          dirScope = mod;
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        const staticMedia = AT_MEDIA_MODIFIERS.get(mod);
        if (staticMedia) {
          mediaQuery = appendQuery(mediaQuery, staticMedia);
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
        // Named container modifier: `@sidebar/sm:...`, `@panel/md:...`, `@sidebar/<420px:...`, `@sidebar/>=600px:...`
        const slashIdx = mod.indexOf('/');
        if (slashIdx > 0 && slashIdx < mod.length - 1) {
          const cName = mod.slice(0, slashIdx);
          const cCond = mod.slice(slashIdx + 1);
          if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(cName)) {
            const thresholdKey = cCond.startsWith('cq-') ? cCond : `cq-${cCond}`;
            let resolvedCond: string | null = null;
            if (Object.hasOwn(DEFAULT_CONTAINERS, thresholdKey)) {
              resolvedCond = `(min-width: ${DEFAULT_CONTAINERS[thresholdKey]})`;
            } else {
              const cmpMatch = /^(<=|>=|<|>)(\d+(?:\.\d+)?(?:px|rem|em|ch|%))$/.exec(cCond);
              if (cmpMatch) {
                resolvedCond = `(width ${cmpMatch[1]} ${cmpMatch[2]})`;
              }
            }
            if (resolvedCond) {
              containerQuery = `${cName} ${resolvedCond}`;
              token = token.slice(colonIdx + 1);
              changed = true;
              continue;
            }
          }
        }
      }
    }

    const stateColon = token.indexOf(':');
    if (stateColon > 0) {
      const candidateState = token.slice(0, stateColon);
      if (Object.hasOwn(DEFAULT_CONTAINERS, candidateState)) {
        containerQuery = appendQuery(
          containerQuery,
          `(min-width: ${DEFAULT_CONTAINERS[candidateState]})`
        );
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
      if (candidateState === 'rtl' || candidateState === 'ltr') {
        dirScope = candidateState;
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
      const bareMedia = AT_MEDIA_MODIFIERS.get(candidateState);
      if (bareMedia) {
        mediaQuery = appendQuery(mediaQuery, bareMedia);
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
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
    dirScope ||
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
            declarations: [
              ['transition', 'transform 120ms var(--sf-ease-out)'] as [string, string],
            ],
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
    dirScope,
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
  '@rtl',
  '@ltr',
  'rtl',
  'ltr',
  '@print',
  '@motion-safe',
  '@motion-reduce',
  'motion-safe',
  'motion-reduce',
  '@forced-colors',
  '@contrast-more',
  '@contrast-less',
  'forced-colors',
  'contrast-more',
  'contrast-less',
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
  bg: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'transparent', 'current'],
  text: [
    ...NAMED_COLORS,
    ...SYSTEM_COLOR_NAMES,
    ...Object.keys(TEXT_SIZES),
    'left',
    'center',
    'right',
    'justify',
    'start',
    'end',
    'balance',
    'pretty',
  ],
  fg: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES],
  color: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES],
  border: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  'border-s': [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  'border-e': [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  ring: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  outline: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  accent: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'auto'],
  caret: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'transparent'],
  resize: Object.keys(RESIZE_MAP),
  radius: [...KNOWN_RADIUS_SCALES],
  rounded: [...KNOWN_RADIUS_SCALES],
  'radius-s': [...KNOWN_RADIUS_SCALES],
  'radius-e': [...KNOWN_RADIUS_SCALES],
  'rounded-s': [...KNOWN_RADIUS_SCALES],
  'rounded-e': [...KNOWN_RADIUS_SCALES],
  shadow: ['none', ...ALLOWED_SHADOWS],
  glow: [...NAMED_COLORS],
  blur: Object.keys(BLUR_SIZES),
  backdrop: Object.keys(BLUR_SIZES),
  scrollbar: ['none', 'thin'],
  gradient: [...Object.keys(GRADIENT_PRESETS), 'radial', 'none', ...Object.keys(GRADIENT_DIR_MAP)],
  'bg-gradient': [
    ...Object.keys(GRADIENT_PRESETS),
    'radial',
    'none',
    ...Object.keys(GRADIENT_DIR_MAP),
  ],
  'gradient-text': ['brand', 'aurora'],
  align: [...ALLOWED_ALIGNS],
  overflow: [...ALLOWED_OVERFLOWS],
  'overflow-x': [...ALLOWED_OVERFLOWS],
  'overflow-y': [...ALLOWED_OVERFLOWS],
  pointer: [...ALLOWED_POINTERS],
  select: [...ALLOWED_SELECTS],
  cursor: [...ALLOWED_CURSORS],
  whitespace: [...ALLOWED_WHITESPACE],
  isolation: ['isolate', 'auto'],
  appearance: ['none', 'auto'],
  table: ['fixed', 'auto'],
  list: ['none', 'disc', 'decimal'],
  font: ['sans', 'mono', ...Object.keys(FONT_WEIGHTS)],
  animate: Object.keys(ANIMATE_MAP),
  leading: Object.keys(LEADING_MAP),
  tracking: Object.keys(TRACKING_MAP),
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

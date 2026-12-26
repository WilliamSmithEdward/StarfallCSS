import { SYSTEM_COLOR_TOKENS } from '../theme.js';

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

export const STAGGER_RULES = buildStaggerRules();

export const NAMED_COLORS = new Set([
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

export const SYSTEM_COLOR_NAME_MAP = new Map<string, string>();
for (const [key, cssKeyword] of Object.entries(SYSTEM_COLOR_TOKENS)) {
  const shortName = key.replace(/^sys\./, '');
  SYSTEM_COLOR_NAME_MAP.set(shortName, cssKeyword);
  SYSTEM_COLOR_NAME_MAP.set(cssKeyword, cssKeyword);
  SYSTEM_COLOR_NAME_MAP.set(cssKeyword.toLowerCase(), cssKeyword);
}
export const SYSTEM_COLOR_NAMES = Object.keys(SYSTEM_COLOR_TOKENS).map((k) =>
  k.replace(/^sys\./, '')
);

export const TEXT_SIZES: Record<string, [string, string]> = {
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

export const FONT_WEIGHTS: Record<string, string> = {
  thin: '100',
  light: '300',
  normal: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
  black: '900',
};

export const MAX_WIDTHS: Record<string, string> = {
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

export const FLUID_SPACE_PROPS: Record<string, string> = {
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

export const BLUR_SIZES: Record<string, string> = {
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

export const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
export const KNOWN_RADIUS_SCALES = new Set([
  'none',
  'xs',
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  '3xl',
  'full',
]);
export const ALLOWED_SHADOWS = new Set(['xs', 'sm', 'md', 'lg', 'xl', '2xl', 'glow']);
export const ALLOWED_ALIGNS = new Set(['left', 'center', 'right', 'justify', 'start', 'end']);
export const ALLOWED_OVERFLOWS = new Set(['auto', 'hidden', 'clip', 'visible', 'scroll']);
export const ALLOWED_POINTERS = new Set(['none', 'auto', 'all']);
export const ALLOWED_SELECTS = new Set(['none', 'text', 'all', 'auto']);
export const ALLOWED_WHITESPACE = new Set([
  'normal',
  'nowrap',
  'pre',
  'pre-line',
  'pre-wrap',
  'break-spaces',
]);
export const ALLOWED_CURSORS = new Set([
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
export const LEADING_MAP: Record<string, string> = {
  none: '1',
  tight: '1.25',
  snug: '1.375',
  normal: '1.5',
  relaxed: '1.65',
  loose: '2',
};
export const TRACKING_MAP: Record<string, string> = {
  tighter: '-0.04em',
  tight: '-0.02em',
  normal: '0em',
  wide: '0.03em',
  wider: '0.06em',
  widest: '0.1em',
};
export const RESIZE_MAP: Record<string, string> = {
  none: 'none',
  y: 'vertical',
  vertical: 'vertical',
  x: 'horizontal',
  horizontal: 'horizontal',
  both: 'both',
};
export const ANIMATE_MAP: Record<string, [string, string]> = {
  rise: ['sf-rise 520ms var(--sf-ease-out) backwards', 'sf-rise'],
  fade: ['sf-fade 420ms var(--sf-ease-out) backwards', 'sf-fade'],
  pop: ['sf-pop 380ms var(--sf-ease-spring) backwards', 'sf-pop'],
  float: ['sf-float 4.2s ease-in-out infinite', 'sf-float'],
  pulse: ['sf-pulse 2.2s ease-in-out infinite', 'sf-pulse'],
  spin: ['sf-spin 1s linear infinite', 'sf-spin'],
  shimmer: ['sf-shimmer 2.8s linear infinite', 'sf-shimmer'],
};
export const GRADIENT_PRESETS: Record<string, string> = {
  brand: 'linear-gradient(135deg, var(--sf-color-primary), var(--sf-color-secondary))',
  aurora:
    'linear-gradient(135deg, color-mix(in oklab, var(--sf-color-primary) 85%, transparent), color-mix(in oklab, var(--sf-color-accent) 85%, transparent))',
  sunset: 'linear-gradient(135deg, #f43f5e, #f59e0b)',
  ocean: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
};
export const GRADIENT_DIR_MAP: Record<string, string> = {
  'to-r': 'to right',
  'to-l': 'to left',
  'to-t': 'to top',
  'to-b': 'to bottom',
  'to-tr': 'to top right',
  'to-tl': 'to top left',
  'to-br': 'to bottom right',
  'to-bl': 'to bottom left',
};
export const ITEMS_MAP: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  stretch: 'stretch',
  baseline: 'baseline',
};
export const JUSTIFY_MAP: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  between: 'space-between',
  around: 'space-around',
  evenly: 'space-evenly',
  stretch: 'stretch',
};
export const CONTENT_MAP: Record<string, string> = {
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  between: 'space-between',
  around: 'space-around',
  evenly: 'space-evenly',
  stretch: 'stretch',
};
export const SELF_MAP: Record<string, string> = {
  auto: 'auto',
  start: 'flex-start',
  end: 'flex-end',
  center: 'center',
  stretch: 'stretch',
  baseline: 'baseline',
};
export const ALLOWED_OBJECT_FITS = new Set(['contain', 'cover', 'fill', 'none', 'scale-down']);

export const SPACE_UTILITY_PROPS = new Map<string, { prop: string; allowAuto: boolean }>([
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

export const RADIUS_SIDE_PROPS = new Map<string, string[]>([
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

export const SIZE_UTILITY_PROPS = new Map<string, { prop: string; axis: 'w' | 'h' | 'max-w' }>([
  ['w', { prop: 'width', axis: 'w' }],
  ['h', { prop: 'height', axis: 'h' }],
  ['min-w', { prop: 'min-width', axis: 'w' }],
  ['max-w', { prop: 'max-width', axis: 'max-w' }],
  ['min-h', { prop: 'min-height', axis: 'h' }],
  ['max-h', { prop: 'max-height', axis: 'h' }],
]);

export const BORDER_SIDE_PROPS = new Map<string, string[]>([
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

export const STATIC_SINGLE_WORD_UTILITIES = buildStaticSingleWordUtilities();

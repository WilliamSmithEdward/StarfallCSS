import { DEFAULT_BREAKPOINTS, tokenToCssVar } from './theme.js';

export interface ResolvedUtility {
  rawToken: string;
  layer: 'utilities' | 'states' | 'overrides';
  declarations: Array<[string, string]>;
  pseudoSuffix?: string;
  extraHoverDeclarations?: Array<[string, string]>;
  extraActiveDeclarations?: Array<[string, string]>;
  mediaQuery?: string;
  containerQuery?: string;
  themeScope?: 'dark' | 'light';
  groupHover?: boolean;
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
];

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

const BLUR_SIZES: Record<string, string> = {
  none: '0px',
  xs: '2px',
  sm: '4px',
  md: '8px',
  lg: '16px',
  xl: '24px',
  '2xl': '40px',
};

const PSEUDO_MAP: Record<string, string> = {
  hover: ':hover',
  focus: ':focus-visible',
  'focus-within': ':focus-within',
  active: ':active',
  disabled: ':is(:disabled, [aria-disabled="true"], [data-disabled])',
  busy: '[aria-busy="true"]',
  selected: ':is([aria-selected="true"], [data-selected="true"], [data-state="active"])',
  open: ':is([open], [aria-expanded="true"], [data-state="open"], [data-open="true"])',
  closed: ':is([aria-expanded="false"], [data-state="closed"])',
  checked: ':is(:checked, [aria-checked="true"], [data-state="checked"])',
  current: ':is([aria-current="page"], [aria-current="true"], [data-active="true"])',
  invalid: ':is(:invalid, [aria-invalid="true"], [data-invalid])',
};

function isRawCssUnit(val: string): boolean {
  return (
    val === '0' ||
    val === 'auto' ||
    /^-?\d+(\.\d+)?(px|rem|em|%|vh|vw|dvh|dvw|ch|ex|vmin|vmax|fr)$/.test(val)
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

export function resolveSpaceValue(val: string): string {
  if (val === '0') return '0px';
  if (val === 'px') return '1px';
  if (isRawCssUnit(val)) return val;
  if (val.startsWith('$')) return tokenToCssVar(val);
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
  return val;
}

export function resolveSizeValue(val: string, axis: 'w' | 'h' | 'max-w' = 'w'): string {
  if (axis === 'max-w' && MAX_WIDTHS[val]) return MAX_WIDTHS[val];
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

  return resolveSpaceValue(val);
}

export function resolveColorValue(raw: string): string | null {
  if (!raw) return null;

  // Support `primary/15` or `#38bdf8/25` inline opacity shorthand
  const slashIdx = raw.indexOf('/');
  if (slashIdx > 0) {
    const basePart = raw.slice(0, slashIdx);
    const alphaPart = raw.slice(slashIdx + 1);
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
  if (
    raw.startsWith('#') ||
    raw.startsWith('rgb(') ||
    raw.startsWith('hsl(') ||
    raw.startsWith('oklch(') ||
    raw.startsWith('var(')
  ) {
    return raw;
  }
  return null;
}

function resolveRadiusValue(val: string): string {
  if (['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', 'full'].includes(val)) {
    return tokenToCssVar(`radius.${val}`);
  }
  return isRawCssUnit(val) ? val : tokenToCssVar(`radius.${val}`);
}

/**
 * Resolves a core (unprefixed) Starfall utility token into CSS declarations.
 * Returns null if the token is not a recognized utility (e.g. it is a template or variant name).
 */
export function resolveCoreUtility(
  coreToken: string
): {
  declarations: Array<[string, string]>;
  extraHoverDeclarations?: Array<[string, string]>;
  extraActiveDeclarations?: Array<[string, string]>;
  keyframeName?: string;
} | null {
  // 1. Arbitrary CSS escape hatch: [grid-template-columns:1fr_2fr]
  if (coreToken.startsWith('[') && coreToken.endsWith(']')) {
    const inner = coreToken.slice(1, -1);
    const colonIdx = inner.indexOf(':');
    if (colonIdx > 0) {
      const prop = inner.slice(0, colonIdx).trim();
      const val = inner.slice(colonIdx + 1).trim().replace(/_/g, ' ');
      return { declarations: [[prop, val]] };
    }
  }

  // 2. Inline CSS custom property assignment: --progress:73% or $hue:240
  if (coreToken.startsWith('--')) {
    const colonIdx = coreToken.indexOf(':');
    if (colonIdx > 2) {
      const prop = coreToken.slice(0, colonIdx);
      const val = coreToken.slice(colonIdx + 1).replace(/_/g, ' ');
      return { declarations: [[prop, val]] };
    }
  }
  if (coreToken.startsWith('$')) {
    const colonIdx = coreToken.indexOf(':');
    if (colonIdx > 1) {
      const key = coreToken.slice(1, colonIdx);
      const val = coreToken.slice(colonIdx + 1).replace(/_/g, ' ');
      return { declarations: [[`--sf-${key.replace(/\./g, '-')}`, val]] };
    }
  }

  // 3. Standalone single-word utilities
  switch (coreToken) {
    case 'row':
    case 'flex':
      return { declarations: [['display', 'flex'], ['flex-direction', 'row']] };
    case 'inline-row':
    case 'inline-flex':
      return { declarations: [['display', 'inline-flex'], ['flex-direction', 'row']] };
    case 'col':
    case 'stack':
    case 'flex-col':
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
      return { declarations: [['flex', '1 1 0%']] };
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
    case 'pill':
      return { declarations: [['border-radius', '9999px']] };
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
    case 'scroll-smooth':
      return { declarations: [['scroll-behavior', 'smooth']] };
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

  switch (key) {
    // Grid & Flex
    case 'cols':
      if (val === 'auto-fit') {
        return {
          declarations: [['grid-template-columns', 'repeat(auto-fit, minmax(220px, 1fr))']],
        };
      }
      if (/^\d+$/.test(val)) {
        return {
          declarations: [['grid-template-columns', `repeat(${val}, minmax(0, 1fr))`]],
        };
      }
      return { declarations: [['grid-template-columns', val.replace(/_/g, ' ')]] };
    case 'span':
      if (val === 'full') return { declarations: [['grid-column', '1 / -1']] };
      return { declarations: [['grid-column', `span ${val} / span ${val}`]] };
    case 'gap':
      return { declarations: [['gap', resolveSpaceValue(val)]] };
    case 'gap-x':
      return { declarations: [['column-gap', resolveSpaceValue(val)]] };
    case 'gap-y':
      return { declarations: [['row-gap', resolveSpaceValue(val)]] };
    case 'items': {
      const map: Record<string, string> = {
        start: 'flex-start',
        end: 'flex-end',
        center: 'center',
        stretch: 'stretch',
        baseline: 'baseline',
      };
      return { declarations: [['align-items', map[val] ?? val]] };
    }
    case 'justify': {
      const map: Record<string, string> = {
        start: 'flex-start',
        end: 'flex-end',
        center: 'center',
        between: 'space-between',
        around: 'space-around',
        evenly: 'space-evenly',
      };
      return { declarations: [['justify-content', map[val] ?? val]] };
    }
    case 'self': {
      const map: Record<string, string> = {
        start: 'flex-start',
        end: 'flex-end',
        center: 'center',
        stretch: 'stretch',
      };
      return { declarations: [['align-self', map[val] ?? val]] };
    }
    case 'flex':
      if (val === '1') return { declarations: [['flex', '1 1 0%']] };
      if (val === 'auto') return { declarations: [['flex', '1 1 auto']] };
      if (val === 'none') return { declarations: [['flex', 'none']] };
      return { declarations: [['flex', val.replace(/_/g, ' ')]] };
    case 'grow':
      return { declarations: [['flex-grow', val]] };
    case 'shrink':
      return { declarations: [['flex-shrink', val]] };

    // Padding
    case 'p':
    case 'pad':
      return { declarations: [['padding', resolveSpaceValue(val)]] };
    case 'px':
    case 'pad-x':
      return { declarations: [['padding-inline', resolveSpaceValue(val)]] };
    case 'py':
    case 'pad-y':
      return { declarations: [['padding-block', resolveSpaceValue(val)]] };
    case 'pt':
    case 'pad-t':
      return { declarations: [['padding-top', resolveSpaceValue(val)]] };
    case 'pr':
    case 'pad-r':
      return { declarations: [['padding-right', resolveSpaceValue(val)]] };
    case 'pb':
    case 'pad-b':
      return { declarations: [['padding-bottom', resolveSpaceValue(val)]] };
    case 'pl':
    case 'pad-l':
      return { declarations: [['padding-left', resolveSpaceValue(val)]] };

    // Margin
    case 'm':
      return { declarations: [['margin', resolveSpaceValue(val)]] };
    case 'mx':
      return { declarations: [['margin-inline', resolveSpaceValue(val)]] };
    case 'my':
      return { declarations: [['margin-block', resolveSpaceValue(val)]] };
    case 'mt':
      return { declarations: [['margin-top', resolveSpaceValue(val)]] };
    case 'mr':
      return { declarations: [['margin-right', resolveSpaceValue(val)]] };
    case 'mb':
      return { declarations: [['margin-bottom', resolveSpaceValue(val)]] };
    case 'ml':
      return { declarations: [['margin-left', resolveSpaceValue(val)]] };

    // Sizing
    case 'w':
      return { declarations: [['width', resolveSizeValue(val, 'w')]] };
    case 'h':
      return { declarations: [['height', resolveSizeValue(val, 'h')]] };
    case 'size': {
      const s = resolveSizeValue(val, 'w');
      return { declarations: [['width', s], ['height', s]] };
    }
    case 'min-w':
      return { declarations: [['min-width', resolveSizeValue(val, 'w')]] };
    case 'max-w':
      return { declarations: [['max-width', resolveSizeValue(val, 'max-w')]] };
    case 'min-h':
      return { declarations: [['min-height', resolveSizeValue(val, 'h')]] };
    case 'max-h':
      return { declarations: [['max-height', resolveSizeValue(val, 'h')]] };
    case 'aspect':
      if (val === 'square') return { declarations: [['aspect-ratio', '1 / 1']] };
      if (val === 'video') return { declarations: [['aspect-ratio', '16 / 9']] };
      return { declarations: [['aspect-ratio', val]] };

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
      if (val === '0' || val === 'none') {
        return { declarations: [['border', 'none']] };
      }
      const c = resolveColorValue(val);
      if (c) return { declarations: [['border-color', c]] };
      if (isRawCssUnit(val)) return { declarations: [['border-width', val]] };
      return null;
    }
    case 'border-w':
      return { declarations: [['border-width', isRawCssUnit(val) ? val : `${val}px`]] };
    case 'radius':
    case 'rounded':
    case 'round':
      return { declarations: [['border-radius', resolveRadiusValue(val)]] };
    case 'shadow':
      if (val === 'none') return { declarations: [['box-shadow', 'none']] };
      return { declarations: [['box-shadow', tokenToCssVar(`shadow.${val}`)]] };
    case 'ring': {
      const c = resolveColorValue(val) ?? 'var(--sf-color-primary)';
      return { declarations: [['box-shadow', `0 0 0 2px ${c}`]] };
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
      const map: Record<string, string> = {
        none: '1',
        tight: '1.25',
        snug: '1.375',
        normal: '1.5',
        relaxed: '1.65',
        loose: '2',
      };
      return { declarations: [['line-height', map[val] ?? val]] };
    }
    case 'tracking': {
      const map: Record<string, string> = {
        tighter: '-0.04em',
        tight: '-0.02em',
        normal: '0em',
        wide: '0.03em',
        wider: '0.06em',
        widest: '0.1em',
      };
      return { declarations: [['letter-spacing', map[val] ?? val]] };
    }
    case 'align':
      return { declarations: [['text-align', val]] };
    case 'line-clamp':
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
      const num = Number(val);
      const op = !Number.isNaN(num) && num > 1 ? String(num / 100) : val;
      return { declarations: [['opacity', op]] };
    }
    case 'blur':
      return { declarations: [['filter', `blur(${BLUR_SIZES[val] ?? val})`]] };
    case 'backdrop-blur':
    case 'backdrop': {
      const b = `blur(${BLUR_SIZES[val] ?? val})`;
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
      const num = Number(val);
      const sc = !Number.isNaN(num) && num > 4 ? String(num / 100) : val;
      return { declarations: [['transform', `scale(${sc})`]] };
    }
    case 'translate-y':
    case 'y':
      return { declarations: [['transform', `translateY(${resolveSpaceValue(val)})`]] };
    case 'translate-x':
    case 'x':
      return { declarations: [['transform', `translateX(${resolveSpaceValue(val)})`]] };
    case 'rotate': {
      const deg = /^-?\d+(\.\d+)?$/.test(val) ? `${val}deg` : val;
      return { declarations: [['transform', `rotate(${deg})`]] };
    }
    case 'glow': {
      const c = resolveColorValue(val) ?? 'var(--sf-color-primary)';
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
    case 'bg-gradient': {
      const gradients: Record<string, string> = {
        brand:
          'linear-gradient(135deg, var(--sf-color-primary), var(--sf-color-secondary))',
        aurora:
          'linear-gradient(135deg, color-mix(in oklab, var(--sf-color-primary) 85%, transparent), color-mix(in oklab, var(--sf-color-accent) 85%, transparent))',
        sunset: 'linear-gradient(135deg, #f43f5e, #f59e0b)',
        ocean: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
      };
      if (gradients[val]) {
        return { declarations: [['background-image', gradients[val]]] };
      }
      return null;
    }
    case 'animate': {
      const anims: Record<string, [string, string]> = {
        rise: ['sf-rise 520ms var(--sf-ease-out) both', 'sf-rise'],
        fade: ['sf-fade 420ms var(--sf-ease-out) both', 'sf-fade'],
        pop: ['sf-pop 380ms var(--sf-ease-spring) both', 'sf-pop'],
        float: ['sf-float 4.2s ease-in-out infinite', 'sf-float'],
        pulse: ['sf-pulse 2.2s ease-in-out infinite', 'sf-pulse'],
        spin: ['sf-spin 1s linear infinite', 'sf-spin'],
        shimmer: ['sf-shimmer 2.8s linear infinite', 'sf-shimmer'],
      };
      if (anims[val]) {
        return {
          declarations: [['animation', anims[val][0]]],
          keyframeName: anims[val][1],
        };
      }
      return null;
    }
    case 'delay': {
      const ms = /^\d+$/.test(val) ? `${val}ms` : val;
      return {
        declarations: [
          ['animation-delay', ms],
          ['transition-delay', ms],
        ],
      };
    }
    case 'duration': {
      const ms = /^\d+$/.test(val) ? `${val}ms` : val;
      return {
        declarations: [
          ['transition-duration', ms],
          ['animation-duration', ms],
        ],
      };
    }
    case 'cursor':
      return { declarations: [['cursor', val]] };
    case 'select':
      return { declarations: [['user-select', val]] };
    case 'pointer':
      return { declarations: [['pointer-events', val]] };
    case 'overflow':
      return { declarations: [['overflow', val]] };
    case 'overflow-x':
      return { declarations: [['overflow-x', val]] };
    case 'overflow-y':
      return { declarations: [['overflow-y', val]] };
    case 'inset':
      return { declarations: [['inset', resolveSpaceValue(val)]] };
    case 'top':
    case 'right':
    case 'bottom':
    case 'left':
      return { declarations: [[key, resolveSpaceValue(val)]] };
    case 'z':
      return { declarations: [['z-index', val]] };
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
  if (
    !token ||
    token === '|' ||
    token === 'false' ||
    token === 'null' ||
    token === 'undefined' ||
    /['";{}<>`\\]/.test(token)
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
  let groupHover = false;

  // Peel off modifier prefixes (`@md:`, `@cq-md:`, `@dark:`, `group-hover:`, `hover:`, etc.)
  let changed = true;
  while (changed) {
    changed = false;
    if (token.startsWith('group-hover:')) {
      groupHover = true;
      token = token.slice('group-hover:'.length);
      changed = true;
      continue;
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
        if (DEFAULT_BREAKPOINTS[mod]) {
          mediaQuery = `(min-width: ${DEFAULT_BREAKPOINTS[mod]})`;
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (DEFAULT_CONTAINERS[mod]) {
          containerQuery = `(min-width: ${DEFAULT_CONTAINERS[mod]})`;
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
      }
    }

    for (const [prefix, selector] of Object.entries(PSEUDO_MAP)) {
      if (token.startsWith(`${prefix}:`)) {
        pseudos.push(selector);
        token = token.slice(prefix.length + 1);
        changed = true;
        break;
      }
    }
  }

  if (token.startsWith('!')) {
    isOverride = true;
    token = token.slice(1);
  }

  // Special case: standalone `lift` without `hover:` acts as transition + hover lift
  if (token === 'lift' && pseudos.length === 0) {
    return {
      rawToken,
      layer: isOverride ? 'overrides' : mediaQuery || themeScope ? 'states' : 'utilities',
      declarations: [['transition', 'transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out)']],
      extraHoverDeclarations: [['transform', 'translateY(-3px)']],
      mediaQuery,
      themeScope,
    };
  }

  if (token === 'press' && pseudos.length === 0) {
    return {
      rawToken,
      layer: isOverride ? 'overrides' : mediaQuery || themeScope ? 'states' : 'utilities',
      declarations: [['transition', 'transform 120ms var(--sf-ease-out)']],
      extraActiveDeclarations: [['transform', 'scale(0.97)']],
      mediaQuery,
      themeScope,
    };
  }

  const core = resolveCoreUtility(token);
  if (!core) return null;

  const hasConditional = Boolean(
    pseudos.length > 0 || mediaQuery || containerQuery || themeScope || groupHover
  );
  const layer: ResolvedUtility['layer'] = isOverride
    ? 'overrides'
    : hasConditional
      ? 'states'
      : 'utilities';

  return {
    rawToken,
    layer,
    declarations: core.declarations,
    pseudoSuffix: pseudos.length > 0 ? pseudos.join('') : undefined,
    extraHoverDeclarations: core.extraHoverDeclarations,
    extraActiveDeclarations: core.extraActiveDeclarations,
    mediaQuery,
    containerQuery,
    themeScope,
    groupHover,
    keyframeName: core.keyframeName,
  };
}

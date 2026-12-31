import {
  forEachPlainAttrMatch,
  isPrecededByCaseKeyword,
  readJsAssignmentExpr,
} from './extractor/js-scan.js';
import { stripTwigTrimMarkers } from './extractor/twig.js';

export interface TailwindConversionResult {
  /** Clean pipe-grouped `data-sf` attribute value. */
  attribute: string;
  /** Layout & positioning tokens (e.g. `row`, `between`, `gap:4`). */
  layout: string[];
  /** Spacing, sizing, and surface tokens (e.g. `px:6`, `radius:2xl`, `bg:surface`). */
  surface: string[];
  /** Typography tokens (e.g. `text:sm`, `semibold`, `tracking:tight`). */
  typography: string[];
  /** Motion & effect tokens (e.g. `transition`, `backdrop:md`). */
  effects: string[];
  /** Responsive, dark-mode, and pseudo/ARIA state tokens (e.g. `@md:cols:3`, `hover:lift`). */
  states: string[];
  /** Custom non-Tailwind class names that were not mapped (e.g. `js-trigger`, `my-hook`). */
  unmapped: string[];
  /** Count of original input classes. */
  inputCount: number;
  /** Count of resulting Starfall tokens (excluding visual `|` dividers). */
  outputCount: number;
}

export interface TailwindMarkupMigrationResult {
  /** Converted HTML, JSX/TSX, Vue, Svelte, or Twig markup string. */
  code: string;
  /** Number of `class` / `className` attributes migrated to `data-sf`. */
  convertedAttributes: number;
  /** Total Tailwind utility classes replaced across the file. */
  classesBefore: number;
  /** Total Starfall tokens emitted across the file. */
  tokensAfter: number;
  /** Deduplicated custom / non-Tailwind class names preserved in `class` / `className`. */
  unmapped: string[];
}

const NAMED_TW_STARFALL_COLORS = new Set([
  'brand',
  'on-brand',
  'primary',
  'secondary',
  'accent',
  'surface',
  'surface-2',
  'border',
  'border-strong',
  'muted',
  'subtle',
  'fg',
  'bg',
  'success',
  'warning',
  'danger',
]);

const TW_COLOR_PALETTES: Array<[RegExp, string]> = [
  [/^(indigo|violet|blue)-(?:50|[1-9]00|950)$/, 'primary'],
  [/^(cyan|sky|teal)-(?:50|[1-9]00|950)$/, 'accent'],
  [/^(purple|fuchsia|pink)-(?:50|[1-9]00|950)$/, 'secondary'],
  [/^(emerald|green|lime)-(?:50|[1-9]00|950)$/, 'success'],
  [/^(amber|yellow|orange)-(?:50|[1-9]00|950)$/, 'warning'],
  [/^(rose|red)-(?:50|[1-9]00|950)$/, 'danger'],
  [/^(slate|gray|zinc|neutral|stone)-(950|900)$/, 'surface'],
  [/^(slate|gray|zinc|neutral|stone)-800$/, 'surface-2'],
  [/^(slate|gray|zinc|neutral|stone)-700$/, 'border-strong'],
  [/^(slate|gray|zinc|neutral|stone)-(200|300|600)$/, 'border'],
  [/^(slate|gray|zinc|neutral|stone)-(400|500)$/, 'muted'],
  [/^(slate|gray|zinc|neutral|stone)-(50|100)$/, 'fg'],
];

function mapTailwindColor(rawColor: string, role: 'bg' | 'text' | 'border' = 'bg'): string | null {
  const slashIdx = rawColor.indexOf('/');
  const base = slashIdx > 0 ? rawColor.slice(0, slashIdx) : rawColor;
  const alpha = slashIdx > 0 ? rawColor.slice(slashIdx) : '';

  if (base.startsWith('[') && base.endsWith(']')) {
    return `${base.slice(1, -1)}${alpha}`;
  }
  if (
    role === 'text' &&
    (base === 'white' || /^(slate|gray|zinc|neutral|stone)-(50|100)$/.test(base))
  ) {
    return `on-brand${alpha}`;
  }
  if (base === 'white' || base === 'black' || base === 'transparent' || base === 'current') {
    return `${base}${alpha}`;
  }
  if (NAMED_TW_STARFALL_COLORS.has(base)) {
    return `${base}${alpha}`;
  }
  if (role === 'bg' && !alpha && /^(indigo|violet|blue)-[67]00$/.test(base)) {
    return 'brand';
  }
  for (const [pattern, target] of TW_COLOR_PALETTES) {
    if (pattern.test(base)) {
      return `${target}${alpha}`;
    }
  }
  return null;
}

type BucketedToken = { token: string; bucket: 'layout' | 'surface' | 'typography' | 'effects' };

const EXACT_TW_MAP: Record<string, BucketedToken> = {
  flex: { token: 'row', bucket: 'layout' },
  'flex-row': { token: 'row', bucket: 'layout' },
  'inline-flex': { token: 'inline-row', bucket: 'layout' },
  'flex-col': { token: 'col', bucket: 'layout' },
  'flex-wrap': { token: 'wrap', bucket: 'layout' },
  'flex-nowrap': { token: 'nowrap', bucket: 'layout' },
  'flex-1': { token: 'grow', bucket: 'layout' },
  grow: { token: 'grow', bucket: 'layout' },
  'shrink-0': { token: 'shrink:0', bucket: 'layout' },
  grid: { token: 'grid', bucket: 'layout' },
  'inline-grid': { token: 'inline-grid', bucket: 'layout' },
  block: { token: 'block', bucket: 'layout' },
  'inline-block': { token: 'inline-block', bucket: 'layout' },
  hidden: { token: 'hidden', bucket: 'layout' },
  'items-center': { token: 'center', bucket: 'layout' },
  'items-start': { token: 'start', bucket: 'layout' },
  'items-end': { token: 'end', bucket: 'layout' },
  'items-stretch': { token: 'stretch', bucket: 'layout' },
  'justify-center': { token: 'justify:center', bucket: 'layout' },
  'justify-between': { token: 'between', bucket: 'layout' },
  'justify-around': { token: 'around', bucket: 'layout' },
  'justify-evenly': { token: 'evenly', bucket: 'layout' },
  'justify-end': { token: 'justify:end', bucket: 'layout' },
  'place-items-center': { token: 'place-center', bucket: 'layout' },
  relative: { token: 'relative', bucket: 'layout' },
  absolute: { token: 'absolute', bucket: 'layout' },
  fixed: { token: 'fixed', bucket: 'layout' },
  sticky: { token: 'sticky', bucket: 'layout' },
  '@container': { token: 'container', bucket: 'layout' },

  border: { token: 'border', bucket: 'surface' },
  'border-t': { token: 'border-t', bucket: 'surface' },
  'border-b': { token: 'border-b', bucket: 'surface' },
  'border-0': { token: 'border:0', bucket: 'surface' },
  'border-none': { token: 'border:none', bucket: 'surface' },
  'divide-y': { token: 'divide-y', bucket: 'surface' },
  'divide-x': { token: 'divide-x', bucket: 'surface' },
  'aspect-square': { token: 'aspect:square', bucket: 'layout' },
  'aspect-video': { token: 'aspect:video', bucket: 'layout' },
  subgrid: { token: 'subgrid', bucket: 'layout' },
  'object-cover': { token: 'cover', bucket: 'surface' },
  'object-contain': { token: 'contain', bucket: 'surface' },
  rounded: { token: 'radius:md', bucket: 'surface' },
  'rounded-full': { token: 'pill', bucket: 'surface' },
  shadow: { token: 'shadow:sm', bucket: 'surface' },
  ring: { token: 'ring', bucket: 'surface' },
  'ring-2': { token: 'ring', bucket: 'surface' },

  italic: { token: 'italic', bucket: 'typography' },
  uppercase: { token: 'uppercase', bucket: 'typography' },
  lowercase: { token: 'lowercase', bucket: 'typography' },
  capitalize: { token: 'capitalize', bucket: 'typography' },
  underline: { token: 'underline', bucket: 'typography' },
  'no-underline': { token: 'no-underline', bucket: 'typography' },
  truncate: { token: 'truncate', bucket: 'typography' },
  'whitespace-nowrap': { token: 'nowrap-text', bucket: 'typography' },
  'whitespace-normal': { token: 'whitespace:normal', bucket: 'typography' },
  'whitespace-pre': { token: 'whitespace:pre', bucket: 'typography' },
  'whitespace-pre-line': { token: 'whitespace:pre-line', bucket: 'typography' },
  'whitespace-pre-wrap': { token: 'pre', bucket: 'typography' },
  'whitespace-break-spaces': { token: 'whitespace:break-spaces', bucket: 'typography' },
  'break-all': { token: 'break-all', bucket: 'typography' },
  'break-words': { token: 'break-words', bucket: 'typography' },
  'break-keep': { token: 'break-keep', bucket: 'typography' },
  'break-normal': { token: 'break-normal', bucket: 'typography' },
  'text-balance': { token: 'balance', bucket: 'typography' },
  'text-pretty': { token: 'pretty', bucket: 'typography' },
  'tabular-nums': { token: 'tabular-nums', bucket: 'typography' },
  'font-bold': { token: 'bold', bucket: 'typography' },
  'font-semibold': { token: 'semibold', bucket: 'typography' },
  'font-medium': { token: 'medium', bucket: 'typography' },
  'font-mono': { token: 'mono', bucket: 'typography' },
  'font-sans': { token: 'sans', bucket: 'typography' },

  transition: { token: 'transition', bucket: 'effects' },
  'transition-all': { token: 'transition', bucket: 'effects' },
  'transition-colors': { token: 'transition', bucket: 'effects' },
  'transition-transform': { token: 'transition', bucket: 'effects' },
  'cursor-pointer': { token: 'pointer', bucket: 'effects' },
  'cursor-not-allowed': { token: 'cursor:not-allowed', bucket: 'effects' },
  'select-none': { token: 'no-select', bucket: 'effects' },
  'pointer-events-none': { token: 'pointer:none', bucket: 'effects' },
  'outline-none': { token: 'outline:none', bucket: 'effects' },
  'resize-none': { token: 'resize:none', bucket: 'effects' },
  'resize-y': { token: 'resize:y', bucket: 'effects' },
  'resize-x': { token: 'resize:x', bucket: 'effects' },
  resize: { token: 'resize:both', bucket: 'effects' },
  isolate: { token: 'isolate', bucket: 'layout' },
  'backdrop-blur': { token: 'backdrop:md', bucket: 'effects' },
  'animate-spin': { token: 'animate:spin', bucket: 'effects' },
  'animate-pulse': { token: 'animate:pulse', bucket: 'effects' },
  'sr-only': { token: 'sr-only', bucket: 'layout' },
  'not-sr-only': { token: 'not-sr-only', bucket: 'layout' },
  'border-collapse': { token: 'border-collapse', bucket: 'layout' },
  'border-separate': { token: 'border-separate', bucket: 'layout' },
  'table-fixed': { token: 'table-fixed', bucket: 'layout' },
  'table-auto': { token: 'table-auto', bucket: 'layout' },
  'list-none': { token: 'list-none', bucket: 'typography' },
  'appearance-none': { token: 'appearance:none', bucket: 'effects' },
};

const SPACE_LAYOUT_KEYS = new Set([
  'gap',
  'gap-x',
  'gap-y',
  'space-x',
  'space-y',
  'inset',
  'top',
  'right',
  'bottom',
  'left',
  'z',
]);

const TW_TEXT_SIZES = new Set(['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl']);
const TW_TEXT_ALIGNS = new Set(['left', 'center', 'right', 'justify']);

const TW_SPACE_SIZE_RE =
  /^(-)?(gap|gap-x|gap-y|space-x|space-y|p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|w|h|size|min-w|max-w|min-h|max-h|inset|top|right|bottom|left|z)-(.+)$/;
const TW_NEGATIVE_SPACE_KEYS_RE = /^(?:m|mx|my|mt|mr|mb|ml|inset|top|right|bottom|left|z)$/;
const TW_VALID_SPACE_SCALE_RE =
  /^(?:\d+(?:\.\d+)?(?:\/\d+)?(?:px|rem|em|%|vh|vw|dvh|svh|lvh|dvw|svw|lvw|ch)?|px|auto|full|screen|dvh|svh|lvh|dvw|svw|lvw|min|max|fit|prose|none|xs|sm|md|lg|xl|[2-7]xl)$/;
const TW_VISUAL_PROP_RE =
  /^(rounded|shadow|blur|backdrop-blur|opacity|duration|delay|line-clamp|overflow|overflow-x|overflow-y|leading|tracking)-(.+)$/;

function unwrapBracketValue(raw: string): { isBracket: boolean; inner: string; emitted: string } {
  const isBracket = raw.startsWith('[') && raw.endsWith(']');
  const inner = isBracket ? raw.slice(1, -1) : raw;
  const emitted = isBracket && inner.includes('_') ? raw : inner;
  return { isBracket, inner, emitted };
}

function convertSpaceOrSizeToken(core: string): BucketedToken | null {
  const spaceMatch = TW_SPACE_SIZE_RE.exec(core);
  if (!spaceMatch) return null;
  const [, neg, k, rawVal] = spaceMatch;
  if (neg && !TW_NEGATIVE_SPACE_KEYS_RE.test(k)) return null;

  const { isBracket, emitted } = unwrapBracketValue(rawVal);
  if (!isBracket && !TW_VALID_SPACE_SCALE_RE.test(rawVal)) return null;

  const bucket = SPACE_LAYOUT_KEYS.has(k) ? 'layout' : 'surface';
  return { token: `${neg ?? ''}${k === 'p' ? 'pad' : k}:${emitted}`, bucket };
}

function convertVisualPropertyToken(core: string): BucketedToken | null {
  const propMatch = TW_VISUAL_PROP_RE.exec(core);
  if (!propMatch) return null;
  const [, k, v] = propMatch;
  const { isBracket, inner: innerV, emitted: cleanV } = unwrapBracketValue(v);

  if (k === 'rounded' && (isBracket || /^(?:none|xs|sm|md|lg|xl|2xl|3xl|full)$/.test(v))) {
    return { token: `radius:${cleanV}`, bucket: 'surface' };
  }
  if (k === 'shadow') {
    if (isBracket) return { token: `[box-shadow:${innerV}]`, bucket: 'surface' };
    if (v === '2xs') return { token: 'shadow:xs', bucket: 'surface' };
    if (v === 'inner') {
      return { token: '[box-shadow:inset_0_2px_4px_0_rgb(0_0_0/0.15)]', bucket: 'surface' };
    }
    if (/^(?:none|xs|sm|md|lg|xl|2xl|glow)$/.test(v)) {
      return { token: `shadow:${v}`, bucket: 'surface' };
    }
  }
  if (k === 'backdrop-blur' && (isBracket || /^(?:none|xs|sm|md|lg|xl|2xl|3xl)$/.test(v))) {
    return { token: `backdrop:${cleanV}`, bucket: 'effects' };
  }
  if (k === 'blur' && (isBracket || /^(?:none|xs|sm|md|lg|xl|2xl|3xl)$/.test(v))) {
    return { token: `blur:${cleanV}`, bucket: 'effects' };
  }
  if (k === 'leading' && (isBracket || /^(?:none|tight|snug|normal|relaxed|loose|\d+)$/.test(v))) {
    return { token: `leading:${cleanV}`, bucket: 'typography' };
  }
  if (k === 'tracking' && (isBracket || /^(?:tighter|tight|normal|wide|wider|widest)$/.test(v))) {
    return { token: `tracking:${cleanV}`, bucket: 'typography' };
  }
  if (k === 'line-clamp' && /^(?:none|\d+)$/.test(v)) {
    return { token: `line-clamp:${v}`, bucket: 'typography' };
  }
  if (k.startsWith('overflow') && /^(?:auto|hidden|clip|visible|scroll)$/.test(v)) {
    return { token: `${k}:${v}`, bucket: 'layout' };
  }
  if ((k === 'opacity' || k === 'duration' || k === 'delay') && (isBracket || /^\d+$/.test(v))) {
    return { token: `${k}:${cleanV}`, bucket: 'effects' };
  }
  return null;
}

function convertColorPrefixedToken(core: string): BucketedToken | null {
  if (core.startsWith('text-')) {
    const rest = core.slice('text-'.length);
    if (TW_TEXT_SIZES.has(rest) || TW_TEXT_ALIGNS.has(rest)) {
      return { token: `text:${rest}`, bucket: 'typography' };
    }
    const mapped = mapTailwindColor(rest, 'text');
    return mapped ? { token: `text:${mapped}`, bucket: 'typography' } : null;
  }

  if (core.startsWith('bg-')) {
    const rest = core.slice('bg-'.length);
    const gradDirMatch = rest.match(/^(?:gradient|linear)-(to-(?:tr|tl|br|bl|r|l|t|b))$/);
    if (gradDirMatch) {
      return { token: `gradient:${gradDirMatch[1]}`, bucket: 'surface' };
    }
    if (rest === 'radial') {
      return { token: 'gradient:radial', bucket: 'surface' };
    }
    const mapped = mapTailwindColor(rest, 'bg');
    return mapped ? { token: `bg:${mapped}`, bucket: 'surface' } : null;
  }

  if (core.startsWith('from-') || core.startsWith('via-') || core.startsWith('to-')) {
    const dashIdx = core.indexOf('-');
    const stopKey = core.slice(0, dashIdx);
    const rest = core.slice(dashIdx + 1);
    const mapped = mapTailwindColor(rest, 'border');
    return mapped ? { token: `${stopKey}:${mapped}`, bucket: 'surface' } : null;
  }

  if (core.startsWith('border-')) {
    const rest = core.slice('border-'.length);
    if (/^\d+$/.test(rest)) return { token: `border-w:${rest}`, bucket: 'surface' };
    const mapped = mapTailwindColor(rest, 'border');
    return mapped ? { token: `border:${mapped}`, bucket: 'surface' } : null;
  }

  if (core.startsWith('ring-')) {
    const rest = core.slice('ring-'.length);
    if (!/^\d+$/.test(rest) && !rest.startsWith('offset')) {
      const mapped = mapTailwindColor(rest, 'border');
      return mapped ? { token: `ring:${mapped}`, bucket: 'surface' } : null;
    }
    return null;
  }

  if (core.startsWith('accent-')) {
    const rest = core.slice('accent-'.length);
    if (rest === 'auto') return { token: 'accent:auto', bucket: 'effects' };
    const mapped = mapTailwindColor(rest, 'border');
    return mapped ? { token: `accent:${mapped}`, bucket: 'effects' } : null;
  }

  if (core.startsWith('caret-')) {
    const rest = core.slice('caret-'.length);
    const mapped = mapTailwindColor(rest, 'border');
    return mapped ? { token: `caret:${mapped}`, bucket: 'effects' } : null;
  }

  return null;
}

function convertCoreTailwindToken(core: string): BucketedToken | null {
  // Arbitrary bracket property e.g. `[grid-template-columns:1fr_2fr]`
  if (core.startsWith('[') && core.endsWith(']')) {
    return { token: core, bucket: 'layout' };
  }
  if (Object.hasOwn(EXACT_TW_MAP, core)) {
    return EXACT_TW_MAP[core];
  }

  // Hover lift & simple transform patterns
  if (/^-translate-y-/.test(core)) {
    return { token: 'lift', bucket: 'effects' };
  }
  if (/^translate-x-(.+)$/.test(core)) {
    return { token: `x:${core.slice('translate-x-'.length)}`, bucket: 'effects' };
  }
  if (/^scale-(\d+)$/.test(core)) {
    return { token: `scale:${core.slice('scale-'.length)}`, bucket: 'effects' };
  }

  // Grid columns & spans
  const colsMatch = core.match(/^grid-cols-(\d+)$/);
  if (colsMatch) return { token: `cols:${colsMatch[1]}`, bucket: 'layout' };

  const spanMatch = core.match(/^col-span-(full|\d+)$/);
  if (spanMatch) return { token: `span:${spanMatch[1]}`, bucket: 'layout' };

  return (
    convertSpaceOrSizeToken(core) ??
    convertVisualPropertyToken(core) ??
    convertColorPrefixedToken(core)
  );
}

const COLLAPSIBLE_STATE_PREFIXES = new Set<string>();

function isCollapsibleModifierPrefix(rawPrefix: string): boolean {
  const clean = rawPrefix.startsWith('!') ? rawPrefix.slice(1) : rawPrefix;
  if (clean.startsWith('@')) return true;
  return TW_STATE_PREFIXES.has(clean) || COLLAPSIBLE_STATE_PREFIXES.has(clean);
}

function collapseSharedStatePrefixes(rawStates: string[]): string[] {
  const prefixGroups = new Map<string, string[]>();
  const order: Array<{ kind: 'raw'; token: string } | { kind: 'group'; prefix: string }> = [];

  for (const st of rawStates) {
    // Only peel genuine modifier prefixes (e.g. `hover`, `disabled`, `@md`, `open`, `!hover`), never utility keys like `!text`
    const m = st.match(/^(!?(?:@?[a-zA-Z0-9_-]+)):(.+)$/);
    if (!m || !isCollapsibleModifierPrefix(m[1])) {
      order.push({ kind: 'raw', token: st });
      continue;
    }
    const [, prefix, rest] = m;
    const existing = prefixGroups.get(prefix);
    if (existing) {
      existing.push(rest);
    } else {
      prefixGroups.set(prefix, [rest]);
      order.push({ kind: 'group', prefix });
    }
  }

  return order.map((entry) => {
    if (entry.kind === 'raw') return entry.token;
    const items = prefixGroups.get(entry.prefix) ?? [];
    return items.length >= 2
      ? `${entry.prefix}:(${items.join(' ')})`
      : `${entry.prefix}:${items[0]}`;
  });
}

const TW_AT_PREFIXES = new Set([
  'sm',
  'md',
  'lg',
  'xl',
  '2xl',
  'dark',
  'light',
  'print',
  'motion-safe',
  'motion-reduce',
]);

const TW_STATE_PREFIXES = new Set([
  'hover',
  'active',
  'disabled',
  'open',
  'checked',
  'first',
  'last',
  'odd',
  'even',
  'empty',
  'placeholder',
  'invalid',
  'group-hover',
  'group-focus',
  'group-open',
  'peer-checked',
  'peer-invalid',
  'peer-focus',
  'focus-within',
]);

const TW_SPECIAL_PREFIX_MAP = new Map<string, string>([
  ['focus', 'focus'],
  ['focus-visible', 'focus'],
  ['data-[state=open]', 'open'],
  ['aria-expanded', 'open'],
  ['data-[state=closed]', 'closed'],
  ['data-[state=checked]', 'checked'],
  ['aria-checked', 'checked'],
  ['data-[state=active]', 'selected'],
  ['aria-selected', 'selected'],
  ['aria-pressed', 'pressed'],
  ['aria-busy', 'busy'],
]);
for (const mapped of TW_SPECIAL_PREFIX_MAP.values()) {
  COLLAPSIBLE_STATE_PREFIXES.add(mapped);
}

function peelTailwindModifiers(raw: string): { token: string; prefixes: string[]; bang: string } {
  let token = raw;
  let bang = '';
  if (token.startsWith('!')) {
    bang = '!';
    token = token.slice(1);
  }

  const prefixes: string[] = [];
  let scanning = true;
  while (scanning) {
    scanning = false;
    const colonIdx = token.indexOf(':');
    if (colonIdx > 0 && !token.startsWith('[')) {
      const p = token.slice(0, colonIdx);
      const rest = token.slice(colonIdx + 1);
      if (TW_AT_PREFIXES.has(p)) {
        prefixes.push(`@${p}`);
        token = rest;
        scanning = true;
      } else if (TW_STATE_PREFIXES.has(p)) {
        prefixes.push(p);
        token = rest;
        scanning = true;
      } else {
        const special = TW_SPECIAL_PREFIX_MAP.get(p);
        if (special) {
          prefixes.push(special);
          token = rest;
          scanning = true;
        }
      }
    }
  }

  // Handle Tailwind important modifier placed after prefixes (e.g. `md:!p-8`, `hover:!bg-red-500`)
  if (token.startsWith('!')) {
    bang = '!';
    token = token.slice(1);
  }

  return { token, prefixes, bang };
}

function collapseSemanticShortcuts(layout: string[], surface: string[], effects: string[]): void {
  // Collapse `row` + `col` (from Tailwind `flex flex-col`) into `col`
  if (layout.includes('col')) {
    const rowIdx = layout.indexOf('row');
    if (rowIdx >= 0) layout.splice(rowIdx, 1);
  }

  // Collapse `center` + `justify:center` into `middle`
  const centerIdx = layout.indexOf('center');
  const justCenterIdx = layout.indexOf('justify:center');
  if (centerIdx >= 0 && justCenterIdx >= 0) {
    layout.splice(justCenterIdx, 1);
    layout[layout.indexOf('center')] = 'middle';
  }

  // Collapse `bg:surface` + `backdrop:md` + `border` into `glass` when all three appear
  if (
    (surface.includes('bg:surface') || surface.some((s) => s.startsWith('bg:surface/'))) &&
    effects.includes('backdrop:md') &&
    surface.includes('border')
  ) {
    const bgIdx = surface.findIndex((s) => s === 'bg:surface' || s.startsWith('bg:surface/'));
    if (bgIdx >= 0) surface[bgIdx] = 'glass';
    const borderIdx = surface.indexOf('border');
    if (borderIdx >= 0) surface.splice(borderIdx, 1);
    const blurIdx = effects.indexOf('backdrop:md');
    if (blurIdx >= 0) effects.splice(blurIdx, 1);
  }
}

/**
 * Converts a Tailwind `class="..."` string into a clean, pipe-grouped Starfall `data-sf` value.
 */
export function fromTailwind(classString: string): TailwindConversionResult {
  const rawClasses = classString.trim().split(/\s+/).filter(Boolean);

  const layout: string[] = [];
  const surface: string[] = [];
  const typography: string[] = [];
  const effects: string[] = [];
  const states: string[] = [];
  const unmapped: string[] = [];
  const hasRingClass = rawClasses.some((c) => /(?:^|:)ring(?:$|-)/.test(c));

  const pushUnique = (arr: string[], val: string) => {
    if (!arr.includes(val)) arr.push(val);
  };

  for (const raw of rawClasses) {
    const { token, prefixes, bang } = peelTailwindModifiers(raw);

    if (token === 'group' || token === 'peer') {
      pushUnique(layout, token);
      continue;
    }

    // Focus helper classes intentionally folded into ring
    if (
      (token.startsWith('outline-') && (token !== 'outline-none' || hasRingClass)) ||
      token.startsWith('ring-offset')
    ) {
      continue;
    }

    const converted = convertCoreTailwindToken(token);
    if (!converted) {
      pushUnique(unmapped, raw);
      continue;
    }

    if (prefixes.length > 0 || bang) {
      const prefixChain = prefixes.length > 0 ? `${prefixes.join(':')}:` : '';
      pushUnique(states, `${bang}${prefixChain}${converted.token}`);
    } else if (converted.bucket === 'layout') {
      pushUnique(layout, converted.token);
    } else if (converted.bucket === 'surface') {
      pushUnique(surface, converted.token);
    } else if (converted.bucket === 'typography') {
      pushUnique(typography, converted.token);
    } else {
      pushUnique(effects, converted.token);
    }
  }

  collapseSemanticShortcuts(layout, surface, effects);
  const compactStates = collapseSharedStatePrefixes(states);

  const groups = [
    layout.join(' '),
    [...surface, ...typography, ...effects].join(' '),
    compactStates.join(' '),
  ].filter((g) => g.length > 0);

  const outputCount =
    layout.length + surface.length + typography.length + effects.length + compactStates.length;

  return {
    attribute: groups.join(' | '),
    layout,
    surface,
    typography,
    effects,
    states: compactStates,
    unmapped,
    inputCount: rawClasses.length,
    outputCount,
  };
}

/**
 * Splits a Twig-interpolated `class="..."` value into static class segments and preserved
 * Twig `{{ ... }}` / `{% ... %}` / `{# ... #}` blocks. Returns `null` if the value contains
 * non-Twig dynamic syntax (such as JSX `{expr}`, JS `${expr}`, or ERB `<% ... %>`).
 */
function splitTwigDynamicClassValue(
  rawValue: string
): { staticParts: string[]; preservedTwigParts: string[] } | null {
  if (rawValue.includes('<%') || rawValue.includes('${')) return null;
  const staticParts: string[] = [];
  const preservedTwigParts: string[] = [];
  let buf = '';
  let blockBuf = '';
  let twigBlockDepth = 0;
  let i = 0;

  while (i < rawValue.length) {
    if (rawValue[i] === '{') {
      const next = rawValue[i + 1];
      if (next === '{' || next === '%' || next === '#') {
        const closeToken = next === '{' ? '}}' : next === '%' ? '%}' : '#}';
        const closeIdx = rawValue.indexOf(closeToken, i + 2);
        if (closeIdx < 0) return null;
        const tagText = rawValue.slice(i, closeIdx + 2);

        if (next === '%') {
          const inner = stripTwigTrimMarkers(rawValue.slice(i + 2, closeIdx));
          if (/^(?:if|for|block|apply|filter|verbatim)\b/.test(inner)) {
            if (twigBlockDepth === 0 && buf.trim()) {
              staticParts.push(buf.trim());
              buf = '';
            }
            twigBlockDepth++;
            blockBuf += tagText;
            i = closeIdx + 2;
            continue;
          }
          if (/^end(?:if|for|block|apply|filter|verbatim)\b/.test(inner)) {
            if (twigBlockDepth === 0) return null;
            blockBuf += tagText;
            twigBlockDepth--;
            if (twigBlockDepth === 0) {
              preservedTwigParts.push(blockBuf);
              blockBuf = '';
            }
            i = closeIdx + 2;
            continue;
          }
        }

        if (twigBlockDepth > 0) {
          blockBuf += tagText;
        } else {
          if (buf.trim()) staticParts.push(buf.trim());
          buf = '';
          preservedTwigParts.push(tagText);
        }
        i = closeIdx + 2;
        continue;
      }
      // Single `{` (JSX/Svelte) -> bail out to avoid touching non-Twig expressions
      if (twigBlockDepth === 0) return null;
    }
    if (twigBlockDepth > 0) {
      blockBuf += rawValue[i];
    } else {
      buf += rawValue[i];
    }
    i++;
  }
  if (twigBlockDepth !== 0) return null;
  if (buf.trim()) staticParts.push(buf.trim());
  return { staticParts, preservedTwigParts };
}

/**
 * Migrates `class="..."` and `className="..."` attributes across full HTML, JSX/TSX,
 * Vue, Svelte, Twig, and PHP FormBuilder markup into Starfall `data-sf="..."` attributes
 * while preserving any custom non-Tailwind class names and Twig `{{ ... }}` / `{% ... %}` blocks.
 */
export function convertTailwindMarkup(
  markup: string,
  options: { attribute?: string } = {}
): TailwindMarkupMigrationResult {
  const attribute = options.attribute ?? 'data-sf';
  let convertedAttributes = 0;
  let classesBefore = 0;
  let tokensAfter = 0;
  const unmappedSet = new Set<string>();

  // 1. Plain & Twig-interpolated HTML/JSX/Vue/Svelte/Twig `class="..."` / `className="..."`
  const classOpenRe = /(?:^|\s)(?:className|class)\s*=\s*(["'])/g;
  const plainEdits: Array<{ start: number; end: number; replacement: string }> = [];
  forEachPlainAttrMatch(markup, classOpenRe, (rawValue, matchIdx) => {
    if (!rawValue.trim()) return;
    const eqIdx = markup.indexOf('=', matchIdx);
    if (eqIdx < 0) return;
    const attrHeader = markup.slice(matchIdx, eqIdx);
    const trimmedHeader = attrHeader.trimEnd();
    const attrName = trimmedHeader.endsWith('className')
      ? 'className'
      : trimmedHeader.endsWith('class')
        ? 'class'
        : null;
    if (!attrName) return;
    const lead = attrHeader.slice(0, trimmedHeader.length - attrName.length);

    let quoteIdx = eqIdx + 1;
    while (quoteIdx < markup.length && /\s/.test(markup[quoteIdx])) quoteIdx++;
    const quote = markup[quoteIdx];
    const endIdx = quoteIdx + 1 + rawValue.length + 1;

    let staticInput = rawValue;
    let preservedTwig: string[] = [];
    if (rawValue.includes('{') || rawValue.includes('<%')) {
      const split = splitTwigDynamicClassValue(rawValue);
      if (!split || split.staticParts.length === 0) return;
      staticInput = split.staticParts.join(' ');
      preservedTwig = split.preservedTwigParts;
    }

    const conv = fromTailwind(staticInput);
    if (conv.outputCount === 0) return;

    convertedAttributes++;
    classesBefore += conv.inputCount - conv.unmapped.length;
    tokensAfter += conv.outputCount;
    for (const cls of conv.unmapped) {
      unmappedSet.add(cls);
    }

    const remainingClassParts = [...conv.unmapped, ...preservedTwig];
    const replacement =
      remainingClassParts.length > 0
        ? `${lead}${attrName}=${quote}${remainingClassParts.join(' ')}${quote} ${attribute}=${quote}${conv.attribute}${quote}`
        : `${lead}${attribute}=${quote}${conv.attribute}${quote}`;
    plainEdits.push({ start: matchIdx, end: endIdx, replacement });
  });

  let code = markup;
  if (plainEdits.length > 0) {
    let cursor = 0;
    let built = '';
    for (const edit of plainEdits) {
      built += code.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
    }
    code = built + code.slice(cursor);
  }

  // 2. Keyed Twig hashes (`{ class: '...' }`, `{ 'class': '...' }`) & PHP FormBuilder arrays (`['class' => '...']`)
  const keyedClassRe = /("class"|'class'|\bclass)\s*(=>|:)/g;
  const keyedEdits: Array<{ start: number; end: number; replacement: string }> = [];
  let km: RegExpExecArray | null;
  while ((km = keyedClassRe.exec(code)) !== null) {
    if (isPrecededByCaseKeyword(code, km.index)) continue;
    let prevIdx = km.index - 1;
    while (prevIdx >= 0 && /\s/.test(code[prevIdx])) prevIdx--;
    const prevCh = prevIdx >= 0 ? code[prevIdx] : '';
    if (prevCh !== '{' && prevCh !== ',' && prevCh !== '[') continue;

    const origKey = km[1];
    const op = km[2];
    const afterKey = km.index + km[0].length;
    const { expr, endIndex } = readJsAssignmentExpr(code, afterKey);
    const trimmedExpr = expr.trim();
    if (trimmedExpr.length < 2) continue;
    const q = trimmedExpr[0];
    if ((q !== "'" && q !== '"') || trimmedExpr[trimmedExpr.length - 1] !== q) continue;
    const rawStart = code.indexOf(trimmedExpr, afterKey);
    if (rawStart < 0 || rawStart + trimmedExpr.length > endIndex) continue;
    const rawVal = code.slice(rawStart + 1, rawStart + trimmedExpr.length - 1);
    if (!rawVal.trim() || rawVal.includes(q) || rawVal.includes('{') || rawVal.includes('<%')) {
      continue;
    }

    const conv = fromTailwind(rawVal);
    if (conv.outputCount === 0) continue;

    convertedAttributes++;
    classesBefore += conv.inputCount - conv.unmapped.length;
    tokensAfter += conv.outputCount;
    for (const cls of conv.unmapped) {
      unmappedSet.add(cls);
    }

    const keyQuote = code[km.index] === '"' ? '"' : "'";
    const sep = op === '=>' ? ' => ' : ': ';
    const sfEntry = `${keyQuote}${attribute}${keyQuote}${sep}${q}${conv.attribute}${q}`;
    const replacement =
      conv.unmapped.length > 0
        ? `${origKey}${sep}${q}${conv.unmapped.join(' ')}${q}, ${sfEntry}`
        : sfEntry;

    keyedEdits.push({
      start: km.index,
      end: rawStart + trimmedExpr.length,
      replacement,
    });
    keyedClassRe.lastIndex = Math.max(keyedClassRe.lastIndex, endIndex);
  }

  if (keyedEdits.length > 0) {
    let cursor = 0;
    let built = '';
    for (const edit of keyedEdits) {
      built += code.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
    }
    code = built + code.slice(cursor);
  }

  return { code, convertedAttributes, classesBefore, tokensAfter, unmapped: [...unmappedSet] };
}

/**
 * Refactors a Tailwind `class="..."` string into a structured, extendable
 * Twig-style Starfall `@template` with `@block layout`, `@block surface`, and states.
 */
export function tailwindToTemplate(
  templateName: string,
  classString: string
): { templateCss: string; usageHtml: string; conversion: TailwindConversionResult } {
  const safeName = templateName.trim().replace(/[^a-zA-Z0-9_-]/g, '-') || 'migrated-box';
  const conv = fromTailwind(classString);

  const lines: string[] = [`@template ${safeName} {`];

  if (conv.layout.length > 0) {
    lines.push('  @block layout {');
    lines.push(`    @apply ${conv.layout.join(' ')};`);
    lines.push('  }');
  }

  const surfaceAndEffects = [...conv.surface, ...conv.effects];
  if (surfaceAndEffects.length > 0) {
    if (lines.length > 1) lines.push('');
    lines.push('  @block surface {');
    lines.push(`    @apply ${surfaceAndEffects.join(' ')};`);
    lines.push('  }');
  }

  if (conv.typography.length > 0) {
    if (lines.length > 1) lines.push('');
    lines.push('  @block typography {');
    lines.push(`    @apply ${conv.typography.join(' ')};`);
    lines.push('  }');
  }

  if (conv.states.length > 0) {
    if (lines.length > 1) lines.push('');
    lines.push('  @block interactions {');
    lines.push(`    @apply ${conv.states.join(' ')};`);
    lines.push('  }');
  }

  lines.push('}');

  return {
    templateCss: lines.join('\n'),
    usageHtml: `<div data-sf="${safeName}">...</div>`,
    conversion: conv,
  };
}

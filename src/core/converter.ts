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

function mapTailwindColor(rawColor: string, role: 'bg' | 'text' | 'border' = 'bg'): string | null {
  const slashIdx = rawColor.indexOf('/');
  const base = slashIdx > 0 ? rawColor.slice(0, slashIdx) : rawColor;
  const alpha = slashIdx > 0 ? rawColor.slice(slashIdx) : '';

  if (base.startsWith('[') && base.endsWith(']')) {
    return `${base.slice(1, -1)}${alpha}`;
  }
  if (role === 'text' && (base === 'white' || /^(slate|gray|zinc|neutral|stone)-(50|100)$/.test(base))) {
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
  if (/^(indigo|violet|blue)-(?:50|[1-9]00|950)$/.test(base)) {
    return `primary${alpha}`;
  }
  if (/^(cyan|sky|teal)-(?:50|[1-9]00|950)$/.test(base)) {
    return `accent${alpha}`;
  }
  if (/^(purple|fuchsia|pink)-(?:50|[1-9]00|950)$/.test(base)) {
    return `secondary${alpha}`;
  }
  if (/^(emerald|green|lime)-(?:50|[1-9]00|950)$/.test(base)) {
    return `success${alpha}`;
  }
  if (/^(amber|yellow|orange)-(?:50|[1-9]00|950)$/.test(base)) {
    return `warning${alpha}`;
  }
  if (/^(rose|red)-(?:50|[1-9]00|950)$/.test(base)) {
    return `danger${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral|stone)-(950|900)$/.test(base)) {
    return `surface${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral|stone)-800$/.test(base)) {
    return `surface-2${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral|stone)-700$/.test(base)) {
    return `border-strong${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral|stone)-(200|300|600)$/.test(base)) {
    return `border${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral|stone)-(400|500)$/.test(base)) {
    return `muted${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral|stone)-(50|100)$/.test(base)) {
    return `fg${alpha}`;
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

function convertCoreTailwindToken(core: string): BucketedToken | null {
  // Arbitrary bracket property e.g. `[grid-template-columns:1fr_2fr]`
  if (core.startsWith('[') && core.endsWith(']')) {
    return { token: core, bucket: 'layout' };
  }

  const exact = EXACT_TW_MAP[core];
  if (exact) return exact;

  // Hover lift patterns e.g. `-translate-y-0.5`, `-translate-y-1`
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

  // Gap, Space-x/y, Padding, Margin (including leading-minus negatives), Sizing, Positioning
  const spaceMatch = core.match(
    /^(-)?(gap|gap-x|gap-y|space-x|space-y|p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|w|h|size|min-w|max-w|min-h|max-h|inset|top|right|bottom|left|z)-(.+)$/
  );
  if (spaceMatch) {
    const [, neg, k, rawVal] = spaceMatch;
    if (neg && !/^(?:m|mx|my|mt|mr|mb|ml|inset|top|right|bottom|left|z)$/.test(k)) {
      return null;
    }
    const isBracket = rawVal.startsWith('[') && rawVal.endsWith(']');
    const isValidScale =
      isBracket ||
      /^(?:\d+(?:\.\d+)?(?:\/\d+)?(?:px|rem|em|%|vh|vw|dvh|svh|ch)?|px|auto|full|screen|dvh|svh|min|max|fit|prose|none|xs|sm|md|lg|xl|[2-7]xl)$/.test(
        rawVal
      );
    if (isValidScale) {
      const cleanVal = isBracket ? rawVal.slice(1, -1) : rawVal;
      const bucket = SPACE_LAYOUT_KEYS.has(k) ? 'layout' : 'surface';
      return { token: `${neg ?? ''}${k === 'p' ? 'pad' : k}:${cleanVal}`, bucket };
    }
  }

  // Rounded, Shadow, Blur, Backdrop-blur, Opacity, Duration, Delay, Line-clamp
  const propMatch = core.match(
    /^(rounded|shadow|blur|backdrop-blur|opacity|duration|delay|line-clamp|overflow|overflow-x|overflow-y|leading|tracking)-(.+)$/
  );
  if (propMatch) {
    const [, k, v] = propMatch;
    const isBracket = v.startsWith('[') && v.endsWith(']');
    const cleanV = isBracket ? v.slice(1, -1) : v;
    if (k === 'rounded' && (isBracket || /^(?:none|xs|sm|md|lg|xl|2xl|3xl|full)$/.test(v))) {
      return { token: `radius:${cleanV}`, bucket: 'surface' };
    }
    if (k === 'shadow') {
      if (isBracket) return { token: `[box-shadow:${cleanV}]`, bucket: 'surface' };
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
  }

  // Text size, alignment, or color
  if (core.startsWith('text-')) {
    const rest = core.slice('text-'.length);
    if (TW_TEXT_SIZES.has(rest) || TW_TEXT_ALIGNS.has(rest)) {
      return { token: `text:${rest}`, bucket: 'typography' };
    }
    const mapped = mapTailwindColor(rest, 'text');
    return mapped ? { token: `text:${mapped}`, bucket: 'typography' } : null;
  }

  // Backgrounds & Gradients (`bg-gradient-to-r`, Tailwind v4 `bg-linear-to-br`, `from-*`, `via-*`, `to-*`)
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

function collapseSharedStatePrefixes(rawStates: string[]): string[] {
  const prefixGroups = new Map<string, string[]>();
  const order: Array<{ kind: 'raw'; token: string } | { kind: 'group'; prefix: string }> = [];

  for (const st of rawStates) {
    // Only peel the top-level modifier prefix (e.g. `hover`, `disabled`, `@md`, `open`)
    const m = st.match(/^(!?(?:@?[a-zA-Z0-9_-]+)):(.+)$/);
    if (!m) {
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
    return items.length >= 2 ? `${entry.prefix}:(${items.join(' ')})` : `${entry.prefix}:${items[0]}`;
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

/**
 * Converts a Tailwind `class="..."` string into a clean, pipe-grouped Starfall `data-sf` value.
 */
export function fromTailwind(classString: string): TailwindConversionResult {
  const rawClasses = classString
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const layout: string[] = [];
  const surface: string[] = [];
  const typography: string[] = [];
  const effects: string[] = [];
  const states: string[] = [];
  const unmapped: string[] = [];
  const hasRingClass = rawClasses.some((c) => c.includes('ring'));

  const pushUnique = (arr: string[], val: string) => {
    if (!arr.includes(val)) arr.push(val);
  };

  for (const raw of rawClasses) {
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
        } else if (p === 'focus' || p === 'focus-visible') {
          prefixes.push('focus');
          token = rest;
          scanning = true;
        } else if (TW_STATE_PREFIXES.has(p)) {
          prefixes.push(p);
          token = rest;
          scanning = true;
        } else if (p === 'data-[state=open]' || p === 'aria-expanded') {
          prefixes.push('open');
          token = rest;
          scanning = true;
        } else if (p === 'data-[state=closed]') {
          prefixes.push('closed');
          token = rest;
          scanning = true;
        } else if (p === 'data-[state=checked]' || p === 'aria-checked') {
          prefixes.push('checked');
          token = rest;
          scanning = true;
        } else if (p === 'data-[state=active]' || p === 'aria-selected') {
          prefixes.push('selected');
          token = rest;
          scanning = true;
        } else if (p === 'aria-busy') {
          prefixes.push('busy');
          token = rest;
          scanning = true;
        }
      }
    }

    // Handle Tailwind important modifier placed after prefixes (e.g. `md:!p-8`, `hover:!bg-red-500`)
    if (token.startsWith('!')) {
      bang = '!';
      token = token.slice(1);
    }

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
    } else {
      if (converted.bucket === 'layout') pushUnique(layout, converted.token);
      else if (converted.bucket === 'surface') pushUnique(surface, converted.token);
      else if (converted.bucket === 'typography') pushUnique(typography, converted.token);
      else pushUnique(effects, converted.token);
    }
  }

  // Collapse `row` + `col` (from Tailwind `flex flex-col`) into `col`
  if (layout.includes('col')) {
    const rowIdx = layout.indexOf('row');
    if (rowIdx >= 0) layout.splice(rowIdx, 1);
  }

  // Collapse `row` + `center` + `justify:center` into `row middle`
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
 * Migrates `class="..."` and `className="..."` attributes across full HTML, JSX/TSX,
 * Vue, Svelte, or Twig markup into Starfall `data-sf="..."` attributes while preserving
 * any custom non-Tailwind class names (such as `.js-*` hooks or custom CSS classes).
 */
export function convertTailwindMarkup(
  markup: string,
  options: { attribute?: string } = {}
): TailwindMarkupMigrationResult {
  const attribute = options.attribute ?? 'data-sf';
  let convertedAttributes = 0;
  let classesBefore = 0;
  let tokensAfter = 0;

  const code = markup.replace(
    /(^|\s)(className|class)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    (fullMatch, lead: string, attrName: string, dblVal?: string, sglVal?: string) => {
      const quote = dblVal !== undefined ? '"' : "'";
      const rawValue = dblVal ?? sglVal ?? '';
      // Skip dynamic template expressions like Twig `{{ ... }}`, Svelte `{...}`, or ERB `<%= ... %>`
      if (!rawValue.trim() || rawValue.includes('{') || rawValue.includes('<%')) {
        return fullMatch;
      }

      const conv = fromTailwind(rawValue);
      if (conv.outputCount === 0) {
        return fullMatch;
      }

      convertedAttributes++;
      classesBefore += conv.inputCount - conv.unmapped.length;
      tokensAfter += conv.outputCount;

      if (conv.unmapped.length > 0) {
        return `${lead}${attrName}=${quote}${conv.unmapped.join(' ')}${quote} ${attribute}=${quote}${conv.attribute}${quote}`;
      }
      return `${lead}${attribute}=${quote}${conv.attribute}${quote}`;
    }
  );

  return { code, convertedAttributes, classesBefore, tokensAfter };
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

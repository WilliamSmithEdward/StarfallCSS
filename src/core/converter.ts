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
  /** Count of original input classes. */
  inputCount: number;
  /** Count of resulting Starfall tokens (excluding visual `|` dividers). */
  outputCount: number;
}

function mapTailwindColor(rawColor: string, role: 'bg' | 'text' | 'border' = 'bg'): string {
  const slashIdx = rawColor.indexOf('/');
  const base = slashIdx > 0 ? rawColor.slice(0, slashIdx) : rawColor;
  const alpha = slashIdx > 0 ? rawColor.slice(slashIdx) : '';

  if (role === 'text' && (base === 'white' || /^(slate|gray|zinc|neutral)-(50|100)$/.test(base))) {
    return `on-brand${alpha}`;
  }
  if (base === 'white' || base === 'black' || base === 'transparent' || base === 'current') {
    return `${base}${alpha}`;
  }
  if (role === 'bg' && !alpha && /^(indigo|violet|blue)-[67]00$/.test(base)) {
    return 'brand';
  }
  if (/^(indigo|violet|blue)-[4567]00$/.test(base) || base === 'primary') {
    return `primary${alpha}`;
  }
  if (/^(cyan|sky|teal)-[456]00$/.test(base) || base === 'accent') {
    return `accent${alpha}`;
  }
  if (/^(purple|fuchsia)-[456]00$/.test(base)) {
    return `secondary${alpha}`;
  }
  if (/^(emerald|green)-[4567]00$/.test(base)) {
    return `success${alpha}`;
  }
  if (/^(amber|yellow|orange)-[456]00$/.test(base)) {
    return `warning${alpha}`;
  }
  if (/^(rose|red)-[567]00$/.test(base)) {
    return `danger${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral)-(950|900)$/.test(base)) {
    return `surface${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral)-800$/.test(base)) {
    return `surface-2${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral)-700$/.test(base)) {
    return `border-strong${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral)-(200|300)$/.test(base)) {
    return `border${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral)-(400|500)$/.test(base)) {
    return `muted${alpha}`;
  }
  if (/^(slate|gray|zinc|neutral)-(50|100)$/.test(base)) {
    return `fg${alpha}`;
  }
  return `surface-2${alpha}`;
}

function convertCoreTailwindToken(
  core: string
): { token: string; bucket: 'layout' | 'surface' | 'typography' | 'effects' } | null {
  // Arbitrary bracket property e.g. `[grid-template-columns:1fr_2fr]`
  if (core.startsWith('[') && core.endsWith(']')) {
    return { token: core, bucket: 'layout' };
  }

  // Exact single-token mappings
  const exactMap: Record<
    string,
    { token: string; bucket: 'layout' | 'surface' | 'typography' | 'effects' }
  > = {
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
    'select-none': { token: 'no-select', bucket: 'effects' },
    'pointer-events-none': { token: 'pointer:none', bucket: 'effects' },
    'backdrop-blur': { token: 'backdrop:md', bucket: 'effects' },
    'animate-spin': { token: 'animate:spin', bucket: 'effects' },
    'animate-pulse': { token: 'animate:pulse', bucket: 'effects' },
    'sr-only': { token: 'sr-only', bucket: 'layout' },
  };

  if (exactMap[core]) return exactMap[core];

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

  // Gap, Padding, Margin, Sizing, Positioning
  const spaceMatch = core.match(
    /^(gap|gap-x|gap-y|p|px|py|pt|pr|pb|pl|m|mx|my|mt|mr|mb|ml|w|h|size|min-w|max-w|min-h|max-h|inset|top|right|bottom|left|z)-(.+)$/
  );
  if (spaceMatch) {
    const [, k, rawVal] = spaceMatch;
    const cleanVal = rawVal.startsWith('[') && rawVal.endsWith(']') ? rawVal.slice(1, -1) : rawVal;
    const bucket = ['gap', 'gap-x', 'gap-y', 'inset', 'top', 'right', 'bottom', 'left', 'z'].includes(k)
      ? 'layout'
      : 'surface';
    return { token: `${k === 'p' ? 'pad' : k}:${cleanVal}`, bucket };
  }

  // Rounded, Shadow, Blur, Backdrop-blur, Opacity, Duration, Delay, Line-clamp
  const propMatch = core.match(
    /^(rounded|shadow|blur|backdrop-blur|opacity|duration|delay|line-clamp|overflow|overflow-x|overflow-y|leading|tracking)-(.+)$/
  );
  if (propMatch) {
    const [, k, v] = propMatch;
    if (k === 'rounded') return { token: `radius:${v}`, bucket: 'surface' };
    if (k === 'shadow') return { token: `shadow:${v}`, bucket: 'surface' };
    if (k === 'backdrop-blur') return { token: `backdrop:${v}`, bucket: 'effects' };
    if (k === 'leading' || k === 'tracking' || k === 'line-clamp') {
      return { token: `${k}:${v}`, bucket: 'typography' };
    }
    if (k.startsWith('overflow')) return { token: `${k}:${v}`, bucket: 'layout' };
    return { token: `${k}:${v}`, bucket: 'effects' };
  }

  // Text size, alignment, or color
  if (core.startsWith('text-')) {
    const rest = core.slice('text-'.length);
    if (['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl'].includes(rest)) {
      return { token: `text:${rest}`, bucket: 'typography' };
    }
    if (['left', 'center', 'right', 'justify'].includes(rest)) {
      return { token: `text:${rest}`, bucket: 'typography' };
    }
    return { token: `text:${mapTailwindColor(rest, 'text')}`, bucket: 'typography' };
  }

  // Backgrounds & Borders
  if (core.startsWith('bg-')) {
    const rest = core.slice('bg-'.length);
    if (rest.startsWith('gradient-to-')) {
      return { token: 'bg-gradient:brand', bucket: 'surface' };
    }
    return { token: `bg:${mapTailwindColor(rest, 'bg')}`, bucket: 'surface' };
  }
  if (core.startsWith('border-')) {
    const rest = core.slice('border-'.length);
    if (/^\d+$/.test(rest)) return { token: `border-w:${rest}`, bucket: 'surface' };
    return { token: `border:${mapTailwindColor(rest, 'border')}`, bucket: 'surface' };
  }
  if (core.startsWith('ring-')) {
    const rest = core.slice('ring-'.length);
    if (!/^\d+$/.test(rest) && !rest.startsWith('offset')) {
      return { token: `ring:${mapTailwindColor(rest, 'border')}`, bucket: 'surface' };
    }
    return null;
  }

  // Focus outline noise stripped cleanly when ring is used
  if (core.startsWith('outline-') || core.startsWith('from-') || core.startsWith('via-') || core.startsWith('to-')) {
    return null;
  }

  return null;
}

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
        if (['sm', 'md', 'lg', 'xl', '2xl', 'dark', 'light'].includes(p)) {
          prefixes.push(`@${p}`);
          token = rest;
          scanning = true;
        } else if (p === 'focus' || p === 'focus-visible') {
          prefixes.push('focus');
          token = rest;
          scanning = true;
        } else if (
          ['hover', 'active', 'disabled', 'open', 'checked', 'group-hover', 'focus-within'].includes(p)
        ) {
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

    if (token === 'group') {
      pushUnique(layout, 'group');
      continue;
    }

    const converted = convertCoreTailwindToken(token);
    if (!converted) continue;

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

  const groups = [
    layout.join(' '),
    [...surface, ...typography, ...effects].join(' '),
    states.join(' '),
  ].filter((g) => g.length > 0);

  const outputCount =
    layout.length + surface.length + typography.length + effects.length + states.length;

  return {
    attribute: groups.join(' | '),
    layout,
    surface,
    typography,
    effects,
    states,
    inputCount: rawClasses.length,
    outputCount,
  };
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

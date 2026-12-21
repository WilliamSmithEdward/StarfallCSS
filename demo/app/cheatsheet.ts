import { escapeHtml } from './highlight.js';

export type CheatCategory =
  | 'Templates & Blocks'
  | 'Pipe Filters'
  | 'Layout & Spacing'
  | 'Surface & States';

export interface CheatItem {
  category: CheatCategory;
  syntax: string;
  output: string;
  note: string;
}

const CHEAT_ITEMS: CheatItem[] = [
  // Templates & Blocks
  {
    category: 'Surface & States',
    syntax: "sf.brand('#34d399', '#38bdf8')  /  from:primary/20 to:accent/10",
    output: '1-line WCAG AA live brand switcher (.reset()) + 2-token oklab inline gradients',
    note: 'Gradients support optional via:*, gradient:to-r / gradient:radial, and full Tailwind migration.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'ui-select / ui-textarea / ui-checkbox / ui-btn xs / ui-btn icon',
    output: 'Zero-JS tree-shaken form controls & compact/icon button variants in starfall:ui',
    note: 'Unused starfall:ui templates compile to 0.0 bytes in production CSS.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'npx starfall check --fix  /  npx starfall build --watch',
    output: '1-command auto-repair for data-sf typos + zero-config live watch rebuilds',
    note: 'Also exported programmatically as fixStarfallAttribute(attr, sfSource).',
  },
  {
    category: 'Layout & Spacing',
    syntax: 'sr-only / focus:not-sr-only / border-collapse / table-fixed / list-none',
    output: 'Accessible skip-links, bracket-free table layouts, list resets, and appearance:none',
    note: 'Also mapped automatically in fromTailwind() and npx starfall migrate.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@slot cell { @block spacing { ... } @block typography { ... } }',
    output: 'Surgical slot-level @block inheritance across multi-tier extends chains',
    note: 'Child templates can override @block typography inside @slot cell while keeping sibling @block spacing and all other @slots intact.',
  },
  {
    category: 'Pipe Filters',
    syntax: '160ms | scale($speed) | ease(spring) | delay(20ms) | for(transform, opacity)',
    output: 'Expands multi-property CSS transition tuples without repeating calc() or curves',
    note: 'Named curves: spring, snappy, bounce, out, in-out, linear (or custom cubic-bezier).',
  },
  {
    category: 'Pipe Filters',
    syntax: '210px | fluid(270px) | autofit  /  $w | add(1.5rem) | clamp(16rem, 42vw)',
    output: 'repeat(auto-fit, minmax(min(100%, clamp(...)), 1fr)) & bounded CSS math',
    note: 'Also supports autofill, div(n), min(bound), max(bound). Follow the 3-Pipe Rule (@vars) for longer expressions.',
  },
  {
    category: 'Pipe Filters',
    syntax: '12px | fluid(20px) | blur | saturate(165%)  /  $color.primary | elevation(lg) | bevel',
    output: 'Chainable optical filter/backdrop-filter & multi-layer specular box-shadow',
    note: 'Also supports contrast(pct), brightness(pct), and ring(color, pct, width).',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@default primary, sm; (inside @template)',
    output: 'Applies default @variant rules & @slots in sf.templates / sf.slots with 0 JS',
    note: 'Explicit variants in HTML live in sf.variants, overriding @default naturally via @layer.',
  },
  {
    category: 'Surface & States',
    syntax: 'outline:none / outline:2:primary / accent:primary / caret:accent / resize:y',
    output: 'Zero-style-hack native input, range, radio, checkbox, and textarea utilities',
    note: 'Also mapped automatically in fromTailwind() and npx starfall migrate.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'ui-table (striped, compact) / ui-progress ($value:78% + @bar)',
    output: 'Tree-shaken data table & reactive progress bar inside @import "starfall:ui"',
    note: 'Also adds ui-btn outline and ui-badge danger; unused primitives compile to 0 bytes.',
  },
  {
    category: 'Surface & States',
    syntax: 'not-disabled:hover:lift / not-last:border-b / border-l:3:accent / radius-l:none',
    output: ':not(...) negated states + 1-token directional width:color borders & attached radii',
    note: 'Also supports leading-minus negative tokens (-mt:2, -mx:4) and @state not-disabled.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@variant outline + primary { ... }',
    output: '@layer sf.variants { [data-sf~="tpl"][data-sf~="outline"][data-sf~="primary"] }',
    note: 'Zero-JS CSS compound variants (including nested @slot overrides) in one block.',
  },
  {
    category: 'Surface & States',
    syntax: "sf('ui-card', { pad: compact ? 4 : 8, hover: ['lift', 'ring:accent'] })",
    output: 'Emits "ui-card pad:4 hover:(lift ring:accent)" & extracts all branches statically',
    note: '0 KB build-time extractor captures object key:value pairs, ternaries, and modifier arrays.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'npx starfall migrate src --write / convertTailwindMarkup(jsx)',
    output: 'Rewrites class/className="..." to piped data-sf across HTML, JSX, Vue & Twig',
    note: 'Preserves custom non-Tailwind class hooks (like .js-trigger) automatically.',
  },
  {
    category: 'Surface & States',
    syntax: 'peer + peer-invalid:(block animate:fade) / peer-checked:...',
    output: 'Sibling CSS ~ combinator without JS form-error state boilerplate',
    note: 'Completes the relational triad alongside group-* and has-*.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'npx starfall explain "btn primary | px:8 hover:lift"',
    output: 'Prints exact @layer tier and CSS resolution for every token',
    note: 'Also exported programmatically via explainStarfall(attr, source).',
  },
  {
    category: 'Layout & Spacing',
    syntax: 'balance / pretty / tabular-nums / subgrid / cover / @print:hidden',
    output: 'Headline text-wrap balance, CSS subgrid, object-fit, and print/motion guards',
    note: 'Also supports @motion-safe:(...) and @motion-reduce:(...) modifiers.',
  },
  {
    category: 'Surface & States',
    syntax: 'has-checked:(border:primary bg:primary/12) / has-focus:... / has-invalid:...',
    output: 'Relational CSS :has() parent styling without React/Vue state boilerplate',
    note: 'Also works inside .sf.css templates via @state has-checked { ... }.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'ui-dialog (sm/lg/xl/full/drawer/sheet/glass/danger) / ui-toast / ui-tooltip / sf.dialog() / sf.toast() / sf.tooltip()',
    output: 'Zero-JS native HTML5 [popover], <dialog>, and toggle switch primitives',
    note: 'Includes smooth @starting-style entry transitions and frosted ::backdrop.',
  },
  {
    category: 'Surface & States',
    syntax: 'hover:(lift border:primary/60) @md:(hstack between pad:8)',
    output: 'Grouped state & breakpoint modifiers without repeating prefixes',
    note: 'Works identically in static HTML data-sf, JSX sf(), and .sf.css @apply.',
  },
  {
    category: 'Templates & Blocks',
    syntax: "sf.create('ui-btn', { variants: { tone: ['primary', 'danger'], pill: true } })",
    output: 'Zero-stutter variant recipe factory + SfVariantProps<typeof btn>',
    note: 'Supports arrays, booleans, token strings, and object maps; replaces cva + tailwind-merge.',
  },
  {
    category: 'Surface & States',
    syntax: "sf.theme({ color: { primary: '#34d399' } }) / sf.stagger(els, ...)",
    output: '1-line nested CSS token updater with .reset() + staggered choreography',
    note: 'Applies tokens globally or scoped to any container element.',
  },
  {
    category: 'Layout & Spacing',
    syntax: 'auto-grid:240px / stagger:70ms / divide-y / hstack / circle:10',
    output: 'Auto-fit responsive CSS Grid, pure-CSS child stagger, dividers & stacks',
    note: 'Replaces repeat(auto-fit, minmax(...)) and JS delay loops in one word.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'ui-accordion / ui-tabs / ui-alert / ui-avatar',
    output: 'Built-in compound @slot templates inside @import "starfall:ui"',
    note: 'ui-accordion works on native HTML5 <details> with 0 bytes of JavaScript.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@import "starfall:ui";',
    output: 'Loads extendable ui-card, ui-btn, ui-badge, ui-input, ui-prose, ui-skeleton',
    note: 'Start with zero CSS setup and override any @block via extends.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@template card(pad: 6) { ... }',
    output: '@layer sf.templates { [data-sf~="card"] { ... } }',
    note: 'Defines a reusable style template with optional parameter defaults.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@template glass extends card { ... }',
    output: 'Inherits blocks, params, states, slots, and variants',
    note: 'Twig-style single inheritance with selective @block overrides.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@block surface { @parent; ... }',
    output: 'Preserves parent block rules, then appends/overrides',
    note: 'Omit @parent to replace the inherited block completely.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@use focus-ring, pressable;',
    output: 'Composes horizontal trait templates',
    note: 'Mixes reusable traits into a template before its own blocks run.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@variant primary { ... }',
    output: '@layer sf.variants { [data-sf~="tpl"][data-sf~="primary"] }',
    note: 'Scoped to the template so variants never collide across components.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@slot item { ... } -> data-sf="@item | bold"',
    output: '@scope ([data-sf~="tpl"]) to ([data-sf~="tpl"]) { [data-sf~="@item"] }',
    note: 'Single-attribute compound child slot with full @layer inline override support.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@variant collapsed { @slot label { @apply hidden; } }',
    output: 'Donut-scoped @scope variant/state rules inside @layer sf.variants',
    note: 'Parent variants and @state blocks restyle inner @slots and inherit via extends.',
  },
  {
    category: 'Templates & Blocks',
    syntax: "starfallVite({ dts: 'src/starfall-env.d.ts' })",
    output: 'Generates TypeScript JSX data-sf autocomplete & StarfallTemplateRegistry',
    note: 'Also available on CLI via starfall build --types starfall-env.d.ts.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$text.base | fluid($text.3xl, 360px, 1280px)',
    output: 'clamp(1rem, calc(... + ... * 100vw), 1.875rem)',
    note: 'Zero-breakpoint fluid viewport interpolation for typography and spacing tokens.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$color.primary | elevation(lg) / glow(14px, 45%)',
    output: 'Multi-layer oklab tinted box-shadow or drop-shadow()',
    note: 'Reacts dynamically to theme variables and live color mood changes.',
  },
  {
    category: 'Layout & Spacing',
    syntax: 'fluid-text:lg:4xl / fluid-pad:4:10 / fluid-py:8:20 / fluid-px:4:12',
    output: 'Inline CSS clamp() fluid typography, section padding, and gap utilities',
    note: 'Responsive fluid scaling right inside data-sf without breakpoint prefixes.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@slot header { ... }',
    output: '@scope ([data-sf~="tpl"]) to ([data-sf~="tpl"]) { header }',
    note: 'Donut-scoped child styling that never leaks into nested components.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@vars { $mx: 50%; $hue: $color.primary; }',
    output: 'Reactive CSS custom properties with pipe-filter support',
    note: 'Override live inline via $mx:180px or sf.set(el, { $mx: "180px" }).',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'data-sf="card(pad: 8, radius: 2xl)"',
    output: 'Inline parameterized template invocation',
    note: 'Applies the template with custom argument overrides right in HTML.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@theme { $color.primary: #10b981; }',
    output: 'Auto-derives WCAG AA Light & Dark primary, brand, and on-brand tokens',
    note: 'Set one brand seed hex color to theme buttons, badges, rings, and glows safely.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@md { ... } / @cq-md { ... } / @dark { ... }',
    output: 'Unified breakpoint, container-query, and theme blocks inside @template',
    note: 'Identical @md, @cq-md, and @dark names in both HTML data-sf and .sf.css.',
  },
  {
    category: 'Templates & Blocks',
    syntax: 'starfallVite({ dts: true }) / npx starfall check',
    output: 'Zero-config .sf.css auto-discovery, .d.ts typegen, and CI typo linter',
    note: 'Also includes npx starfall init to scaffold a starter file in one second.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@dark { ... } / @container md { ... }',
    output: 'Scoped dark-mode and container-query blocks inside @template',
    note: 'Zero dark-mode selector boilerplate inside templates.',
  },
  {
    category: 'Templates & Blocks',
    syntax: '@macro glow(c: $color.primary) { ... }',
    output: 'Invoked via @include glow($color.accent);',
    note: 'Parameterized rule factory for zero-duplication patterns.',
  },

  // Pipe Filters
  {
    category: 'Pipe Filters',
    syntax: '$color.primary | alpha(20%)',
    output: 'color-mix(in oklab, var(--sf-color-primary) 20%, transparent)',
    note: 'Works dynamically at runtime with CSS variables and dark mode.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$color.primary | lighten(15%)',
    output: 'color-mix(in oklab, var(--sf-color-primary), white 15%)',
    note: 'Perceptually uniform oklab tinting.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$color.primary | darken(15%)',
    output: 'color-mix(in oklab, var(--sf-color-primary), black 15%)',
    note: 'Perceptually uniform oklab shading.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$color.primary | mix($color.accent, 40%)',
    output: 'color-mix(in oklab, var(--sf-color-primary), var(--sf-color-accent) 40%)',
    note: 'Blends any two theme tokens or colors.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$space.4 | scale(1.5)',
    output: 'calc(var(--sf-space-4) * 1.5)',
    note: 'Multiplies spacing or sizing tokens cleanly.',
  },
  {
    category: 'Pipe Filters',
    syntax: '$brand.cta | fallback(#6366f1)',
    output: 'var(--sf-brand-cta, #6366f1)',
    note: 'Adds a safe fallback to any CSS custom property.',
  },

  // Layout & Spacing
  {
    category: 'Layout & Spacing',
    syntax: 'row / col / middle / between',
    output: 'Flexbox row, column, dual-axis center, space-between',
    note: 'Human-readable flex layout primitives.',
  },
  {
    category: 'Layout & Spacing',
    syntax: 'grid cols:3 @md:cols:4 gap:4',
    output: 'Responsive CSS Grid with theme spacing',
    note: 'Also supports cols:auto-fit for automatic responsive cards.',
  },
  {
    category: 'Layout & Spacing',
    syntax: 'pad:6 / px:4 / py:2.5 / mx:auto',
    output: 'padding: var(--sf-space-6), margin-inline: auto',
    note: 'Accepts both pad:4 and p:4 (or p-4) plus raw units like pad:18px.',
  },

  {
    category: 'Layout & Spacing',
    syntax: 'container + @cq-md:row',
    output: 'container-type: inline-size + @container (min-width: 480px)',
    note: 'True component-level responsive design independent of viewport width.',
  },

  // Surface, Typography & States
  {
    category: 'Surface & States',
    syntax: 'bg:primary/15 border:primary/40',
    output: 'Inline oklab alpha shorthand for backgrounds & borders',
    note: 'Works with named theme tokens and hex colors like bg:#38bdf8/20.',
  },
  {
    category: 'Surface & States',
    syntax: 'glass / pill / lift / ring:accent',
    output: 'Frosted backdrop blur, 9999px radius, hover elevation, ring',
    note: 'High-leverage one-word visual polish utilities.',
  },
  {
    category: 'Surface & States',
    syntax: 'hover:... / focus:... / busy:... / invalid:...',
    output: 'Routes to @layer sf.states with pseudo or ARIA selectors',
    note: 'busy: maps to [aria-busy="true"]; invalid: maps to [aria-invalid="true"].',
  },
  {
    category: 'Surface & States',
    syntax: '@sm:... / @md:... / @lg:... / @dark:...',
    output: 'Responsive breakpoint and theme modifiers',
    note: 'Stackable with state prefixes, e.g. @md:hover:bg:primary.',
  },
  {
    category: 'Surface & States',
    syntax: 'animate:rise / animate:float / delay:150',
    output: 'Tree-shaken @keyframes emitted only when used',
    note: 'Also includes animate:fade, pop, pulse, spin, and shimmer.',
  },
  {
    category: 'Surface & States',
    syntax: 'gradient-text / glow:accent',
    output: 'Multi-stop oklab gradient text clip and ambient glow',
    note: 'Zero-config display polish in one word.',
  },
  {
    category: 'Surface & States',
    syntax: 'group + group-hover:x:4px',
    output: ':where([data-sf~="group"]:hover) [data-sf~="group-hover:x:4px"]',
    note: 'Animate child icons or labels when hovering a parent card.',
  },
  {
    category: 'Surface & States',
    syntax: 'sf.pointer(el, { tilt: 15 }) / sf.scroll(el) / sf.morph(fn)',
    output: '1-line spring pointer tracking, scroll progress, and View Transitions',
    note: 'Replaces 30+ lines of getBoundingClientRect and FLIP boilerplate.',
  },
  {
    category: 'Surface & States',
    syntax: 'open:... / closed:... / checked:... / current:...',
    output: 'Matches native HTML5, ARIA, and Radix/Headless-UI data-state attributes',
    note: 'Zero selector config for data-state="open" or aria-expanded="true".',
  },
  {
    category: 'Templates & Blocks',
    syntax: "fromTailwind('flex p-6 ...') / tailwindToTemplate('card', ...)",
    output: 'Converts Tailwind classes into piped data-sf or @template blocks',
    note: 'Built directly into starfallcss core for instant migration.',
  },
  {
    category: 'Surface & States',
    syntax: 'sf.spring(el, { $rx: 0 }, { stiffness: 180 })',
    output: 'Zero-dependency Hooke spring physics driving data-sf',
    note: 'Velocity-preserving .to({ $rx: 12 }) animation with automatic sleep.',
  },
  {
    category: 'Surface & States',
    syntax: 'const ui = sf.state(el, { glass: true })',
    output: 'Reactive JS Proxy bound directly to data-sf',
    note: 'Mutating ui.glass = false updates the DOM attribute automatically.',
  },
  {
    category: 'Surface & States',
    syntax: 'bold / semibold / mono / pointer / skeleton',
    output: 'One-word telepathic aliases + animated loading shimmer',
    note: 'Works alongside font:bold, font:mono, and cursor:pointer.',
  },
  {
    category: 'Surface & States',
    syntax: 'sf.set(el, { $mx: "180px", active: true })',
    output: '120fps in-place dynamic data-sf updater + sf.toggle()',
    note: 'Mutates dynamic tokens and CSS variables cleanly without clobbering.',
  },
  {
    category: 'Surface & States',
    syntax: '!pad:0 / [grid-template-columns:1fr_2fr]',
    output: 'Routes to top @layer sf.overrides / arbitrary CSS escape hatch',
    note: 'Guaranteed top-layer override without specificity wars.',
  },
];

const CATEGORIES = [
  'All',
  'Templates & Blocks',
  'Pipe Filters',
  'Layout & Spacing',
  'Surface & States',
];

export function mountCheatSheet(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): void {
  let activeCategory = 'All';
  let query = '';

  container.innerHTML = `
    <div data-sf="col gap:4">
      <div data-sf="row wrap between center gap:3">
        <div id="cs-cats" data-sf="row wrap gap:1.5" role="tablist" aria-label="Cheat sheet categories"></div>
        <div data-sf="w:full @md:w:72">
          <input
            id="cs-search"
            type="search"
            placeholder="Search syntax, filters, @block, glass..."
            data-sf="ui-input"
            aria-label="Filter cheat sheet"
          />
        </div>
      </div>

      <div id="cs-list" data-sf="grid cols:1 @md:cols:2 gap:3 | [grid-auto-rows:1fr]"></div>
    </div>
  `;

  const catsEl = container.querySelector<HTMLElement>('#cs-cats')!;
  const searchEl = container.querySelector<HTMLInputElement>('#cs-search')!;
  const listEl = container.querySelector<HTMLElement>('#cs-list')!;

  let currentFiltered: CheatItem[] = [];

  catsEl.innerHTML = CATEGORIES.map(
    (cat) => `
      <button
        type="button"
        role="tab"
        data-cat="${cat}"
        data-sf="tab-pill"
        aria-selected="${cat === activeCategory}"
      >
        ${cat}
      </button>
    `
  ).join('');

  const catButtons = Array.from(catsEl.querySelectorAll<HTMLButtonElement>('button[data-cat]'));

  const renderList = () => {
    const q = query.trim().toLowerCase();
    currentFiltered = CHEAT_ITEMS.filter((item) => {
      const catOk = activeCategory === 'All' || item.category === activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        item.syntax.toLowerCase().includes(q) ||
        item.output.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q)
      );
    });

    if (currentFiltered.length === 0) {
      listEl.innerHTML = `
        <div data-sf="glass-panel | span:full middle py:10 text:center">
          <p data-sf="m:0 text:sm text:muted">No entries matched "${escapeHtml(query)}".</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = currentFiltered
      .map(
        (item, idx) => `
        <button
          type="button"
          data-cs-idx="${idx}"
          data-sf="glass-panel ui-focus | !p:4 gap:1.5 h:full justify:start align:left cursor:pointer hover:border:primary/50"
          title="Click to copy syntax"
        >
          <div data-sf="row wrap between center gap:2 w:full min-w:0">
            <code data-sf="font:mono text:xs font:bold text:primary break-words min-w:0">${escapeHtml(item.syntax)}</code>
            <span data-sf="text:xs text:subtle shrink:0">${escapeHtml(item.category)}</span>
          </div>
          <code data-sf="font:mono text:xs text:accent truncate w:full">${escapeHtml(item.output)}</code>
          <span data-sf="text:xs text:muted">${escapeHtml(item.note)}</span>
        </button>
      `
      )
      .join('');
  };

  catButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat ?? 'All';
      catButtons.forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      renderList();
    });
  });

  listEl.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-cs-idx]');
    if (!btn) return;
    const item = currentFiltered[Number(btn.dataset.csIdx)];
    if (item) {
      onCopy(item.syntax, item.syntax);
    }
  });

  searchEl.addEventListener('input', () => {
    query = searchEl.value;
    renderList();
  });

  renderList();
}

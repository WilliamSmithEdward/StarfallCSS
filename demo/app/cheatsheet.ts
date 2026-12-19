export interface CheatItem {
  category: string;
  syntax: string;
  output: string;
  note: string;
}

const CHEAT_ITEMS: CheatItem[] = [
  // Templates & Blocks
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
            data-sf="input-field"
            aria-label="Filter cheat sheet"
          />
        </div>
      </div>

      <div id="cs-list" data-sf="grid cols:1 @md:cols:2 gap:3"></div>
    </div>
  `;

  const catsEl = container.querySelector<HTMLElement>('#cs-cats')!;
  const searchEl = container.querySelector<HTMLInputElement>('#cs-search')!;
  const listEl = container.querySelector<HTMLElement>('#cs-list')!;

  const escapeHtml = (s: string): string =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const render = () => {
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

    catsEl.querySelectorAll<HTMLButtonElement>('button[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat ?? 'All';
        render();
      });
    });

    const q = query.trim().toLowerCase();
    const filtered = CHEAT_ITEMS.filter((item) => {
      const catOk = activeCategory === 'All' || item.category === activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      return (
        item.syntax.toLowerCase().includes(q) ||
        item.output.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div data-sf="glass-panel | span:full middle py:10 text:center">
          <p data-sf="m:0 text:sm text:muted">No entries matched "${escapeHtml(query)}".</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered
      .map(
        (item, idx) => `
        <button
          type="button"
          data-cs-idx="${idx}"
          data-sf="glass-panel | !p:4 gap:1.5 align:left cursor:pointer hover:border:primary/50"
          title="Click to copy syntax"
        >
          <div data-sf="row between center gap:2 w:full">
            <code data-sf="font:mono text:xs font:bold text:primary">${escapeHtml(item.syntax)}</code>
            <span data-sf="text:xs text:subtle">${escapeHtml(item.category)}</span>
          </div>
          <code data-sf="font:mono text:xs text:accent truncate w:full">${escapeHtml(item.output)}</code>
          <span data-sf="text:xs text:muted">${escapeHtml(item.note)}</span>
        </button>
      `
      )
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('button[data-cs-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = filtered[Number(btn.dataset.csIdx)];
        if (item) {
          onCopy(item.syntax, item.syntax);
        }
      });
    });
  };

  searchEl.addEventListener('input', () => {
    query = searchEl.value;
    render();
  });

  render();
}

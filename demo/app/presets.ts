export interface ShowdownApproach {
  id: string;
  label: string;
  badge: string;
  attrTokens: string;
  runtimeJs: string;
  overrideSafety: string;
  portability: string;
  verdict: string;
  codeLang: string;
  code: string;
}

export const SHOWDOWN_APPROACHES: ShowdownApproach[] = [
  {
    id: 'starfall',
    label: 'StarfallCSS',
    badge: 'Recommended',
    attrTokens: '1 attribute, 4 readable words',
    runtimeJs: '0 KB (static) / 2 KB (CDN)',
    overrideSafety: 'Guaranteed via native @layer',
    portability: 'Any HTML, React, Vue, Svelte, Twig',
    verdict:
      'Reusable Twig-like templates with block inheritance, pipe filters, and inline overrides that always win in pure CSS.',
    codeLang: 'html + .sf.css',
    code: `<!-- 1. Usage anywhere: clean, scannable, single HTML5 attribute -->
<button data-sf="btn primary lg | px:8 hover:lift" aria-busy="false">
  Deploy Release
</button>

/* 2. Reusable template: extend blocks without breaking layout or focus */
@template cta-btn extends btn {
  @block surface {
    @parent;
    background: $color.primary | mix($color.accent, 30%);
  }
}`,
  },
  {
    id: 'tailwind',
    label: 'Utility Class Soup',
    badge: '24 classes',
    attrTokens: '24 flat classes + JS merger',
    runtimeJs: '~7 KB (clsx + tailwind-merge)',
    overrideSafety: 'Breaks without JS tailwind-merge',
    portability: 'Locked to JS wrapper components',
    verdict:
      'Fast to prototype, but reuse traps styles inside React/Vue wrappers, and passing px-8 to a component with px-4 silently loses.',
    codeLang: 'tsx',
    code: `// Needs clsx + tailwind-merge at runtime just to override px-4 with px-8
import { twMerge } from 'tailwind-merge';
import clsx from 'clsx';

<button
  className={twMerge(
    clsx(
      'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3',
      'text-base font-semibold text-white bg-indigo-600 border border-indigo-400',
      'shadow-lg transition-all hover:bg-indigo-500 focus-visible:outline-2',
      'disabled:opacity-45 disabled:pointer-events-none',
      isBusy && 'opacity-75 cursor-progress'
    ),
    'px-8 hover:-translate-y-0.5'
  )}
>
  Deploy Release
</button>`,
  },
  {
    id: 'bem',
    label: 'BEM + Sass',
    badge: 'Specificity wars',
    attrTokens: '4 verbose BEM classes + inline style',
    runtimeJs: '0 KB',
    overrideSafety: 'Source-order roulette / !important',
    portability: 'HTML portable, manual naming overhead',
    verdict:
      'Rigid naming conventions and no selective block inheritance. Overriding one property often leads to specificity escalation.',
    codeLang: 'html + scss',
    code: `<button class="c-btn c-btn--primary c-btn--lg u-px-8 u-hover-lift">
  Deploy Release
</button>

/* If .c-btn--lg appears after .u-px-8 in the bundle, u-px-8 loses! */
.c-btn--lg {
  padding: 0.875rem 1.5rem;
}
.u-px-8 {
  padding-inline: 2rem !important; /* Forced into !important */
}`,
  },
  {
    id: 'cssinjs',
    label: 'Runtime CSS-in-JS',
    badge: 'Framework-locked',
    attrTokens: 'JS props + generated hashes',
    runtimeJs: '12 to 16 KB runtime engine',
    overrideSafety: 'JS prop interpolation',
    portability: 'React-only (incompatible with RSC/Twig)',
    verdict:
      'Adds bundle weight, runtime serialization overhead, and SSR streaming friction while locking your design system to one JS framework.',
    codeLang: 'tsx',
    code: `const DeployButton = styled(BaseButton)<{ $busy?: boolean }>\`
  padding-inline: 2rem;
  background: \${({ theme }) => alpha(theme.colors.primary, 0.9)};
  opacity: \${({ $busy }) => ($busy ? 0.75 : 1)};
  &:hover {
    transform: translateY(-2px);
  }
\`;`,
  },
];

export interface PlaygroundPreset {
  id: string;
  title: string;
  tagline: string;
  sfSource: string;
  htmlSource: string;
}

export const PLAYGROUND_PRESETS: PlaygroundPreset[] = [
  {
    id: 'glass-pricing',
    title: '1. Twig Inheritance & Glass Card',
    tagline: 'extends + @block + @parent + pipe filters',
    sfSource: `@theme dark {
  $color.primary: #818cf8;
  $color.accent: #22d3ee;
}

@macro aurora-glow(hue: $color.primary) {
  box-shadow: 0 16px 40px -10px ($hue | alpha(40%));
}

@template base-card(pad: 6) {
  @block layout {
    @apply col gap:4;
    padding: $space(pad);
  }

  @block surface {
    background: $color.surface;
    border: 1px solid $color.border;
    border-radius: $radius.2xl;
  }

  @slot header {
    @apply row between center pb:3;
    border-bottom: 1px solid $color.border;
  }
}

// Override ONLY surface while preserving border & radius via @parent!
@template glass-card extends base-card {
  @block surface {
    @parent;
    background: $color.surface | alpha(68%);
    backdrop-filter: blur(18px);
    border-color: $color.primary | alpha(35%);
  }

  @variant featured {
    border-color: $color.accent | alpha(65%);
    @include aurora-glow($color.accent);
  }
}

@template action-btn {
  @apply inline-row middle gap:2 px:5 py:3 radius:xl font:semibold text:sm transition;
  cursor: pointer;
  background: $color.brand;
  color: $color.on-brand;
  border: 1px solid $color.primary | alpha(55%);

  @state hover {
    background: $color.brand | lighten(8%);
    transform: translateY(-2px);
  }
}`,
    htmlSource: `<div data-sf="col gap:5 max-w:md mx:auto p:4">
  <article data-sf="glass-card featured | pad:7">
    <header>
      <div data-sf="col gap:0.5">
        <span data-sf="text:xs font:bold uppercase tracking:wider text:accent">
          Starship Pro
        </span>
        <h3 data-sf="m:0 text:xl font:bold">Design System Tier</h3>
      </div>
      <span data-sf="px:3 py:1 pill text:xs font:semibold bg:accent/15 text:accent">
        Most Popular
      </span>
    </header>

    <div data-sf="row end gap:1.5 my:1">
      <span data-sf="text:4xl font:extrabold">$19</span>
      <span data-sf="text:sm text:muted pb:1">/ month</span>
    </div>

    <p data-sf="m:0 text:sm text:muted leading:relaxed">
      Inherit layout blocks across every framework, pipe tokens through color-mix filters, and override inline without specificity hacks.
    </p>

    <button data-sf="action-btn | w:full mt:2">
      Start Free Trial
    </button>
  </article>
</div>`,
  },
  {
    id: 'buttons-aria',
    title: '2. Variants & Zero-JS ARIA States',
    tagline: '@variant + disabled / aria-busy + inline overrides',
    sfSource: `@template sf-btn {
  @block layout {
    @apply inline-row middle gap:2 px:4 py:2.5 radius:lg text:sm font:semibold select:none;
    cursor: pointer;
  }

  @block surface {
    background: $color.surface-2;
    color: $color.fg;
    border: 1px solid $color.border-strong;
  }

  @block motion {
    transition: all 160ms $ease.out;
  }

  @state hover {
    transform: translateY(-1px);
  }

  @state disabled {
    opacity: 0.42;
    pointer-events: none;
  }

  @state busy {
    opacity: 0.75;
    cursor: progress;
    border-style: dashed;
  }

  @variant tone {
    primary {
      background: $color.brand;
      color: $color.on-brand;
      border-color: $color.primary | alpha(55%);
    }
    danger {
      background: $color.danger | alpha(16%);
      color: $color.danger;
      border-color: $color.danger | alpha(45%);
    }
    ghost {
      background: transparent;
      border-color: transparent;
    }
  }

  @variant lg {
    @apply px:6 py:3 text:base radius:xl;
  }
}`,
    htmlSource: `<div data-sf="col gap:5 p:5">
  <div data-sf="row wrap gap:3 center">
    <button data-sf="sf-btn primary">Primary</button>
    <button data-sf="sf-btn tone:danger">Delete Project</button>
    <button data-sf="sf-btn ghost">Cancel</button>
  </div>

  <div data-sf="row wrap gap:3 center">
    <!-- Native HTML & ARIA attributes style automatically with zero JS ternaries -->
    <button data-sf="sf-btn primary" aria-busy="true">
      Syncing Cluster...
    </button>
    <button data-sf="sf-btn" disabled>
      Archived
    </button>
  </div>

  <div data-sf="p:4 radius:xl bg:surface-2 border">
    <p data-sf="m:0 mb:3 text:xs text:muted">
      Notice how inline "px:10 pill" cleanly overrides "lg" padding & radius via @layer:
    </p>
    <button data-sf="sf-btn primary lg | px:10 pill">
      Guaranteed Inline Override
    </button>
  </div>
</div>`,
  },
  {
    id: 'donut-slots',
    title: '3. Donut-Scoped @slot Table',
    tagline: 'One parent attribute styles semantic children safely',
    sfSource: `@template clean-table {
  @apply w:full overflow:hidden radius:xl;
  border-collapse: collapse;
  background: $color.surface;
  border: 1px solid $color.border;

  @slot th {
    @apply px:4 py:3 align:left text:xs font:bold uppercase tracking:wider;
    background: $color.surface-2;
    color: $color.muted;
    border-bottom: 1px solid $color.border;
  }

  @slot td {
    @apply px:4 py:3 text:sm;
    border-bottom: 1px solid $color.border | alpha(60%);
  }

  @slot tr:hover td {
    background: $color.primary | alpha(7%);
  }
}

@template status-chip {
  @apply inline-row center px:2.5 py:0.5 pill text:xs font:semibold;
  background: $color.success | alpha(15%);
  color: $color.success;

  @variant pending {
    background: $color.warning | alpha(16%);
    color: $color.warning;
  }
}`,
    htmlSource: `<div data-sf="p:4">
  <!-- Just ONE attribute on <table> styles th, td, and hover rows via @scope! -->
  <table data-sf="clean-table">
    <thead>
      <tr>
        <th>Node</th>
        <th>Region</th>
        <th>Latency</th>
        <th>Health</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td data-sf="font:mono font:semibold">edge-iad-01</td>
        <td data-sf="text:muted">US East</td>
        <td data-sf="font:mono">11 ms</td>
        <td><span data-sf="status-chip">Healthy</span></td>
      </tr>
      <tr>
        <td data-sf="font:mono font:semibold">edge-fra-04</td>
        <td data-sf="text:muted">EU Central</td>
        <td data-sf="font:mono">18 ms</td>
        <td><span data-sf="status-chip">Healthy</span></td>
      </tr>
      <tr>
        <td data-sf="font:mono font:semibold">edge-hnd-02</td>
        <td data-sf="text:muted">AP Northeast</td>
        <td data-sf="font:mono">42 ms</td>
        <td><span data-sf="status-chip pending">Warming</span></td>
      </tr>
    </tbody>
  </table>
</div>`,
  },
  {
    id: 'macros-filters',
    title: '4. Macros & Chained Pipe Filters',
    tagline: '@macro + @include + chained oklab color-mix pipes',
    sfSource: `@macro tinted-pill(hue: $color.primary) {
  @apply inline-row center gap:2 px:3.5 py:1.5 pill text:xs font:semibold;
  background: $hue | alpha(15%);
  color: $hue | darken(16%);
  border: 1px solid $hue | alpha(38%);
  box-shadow: 0 0 20px ($hue | alpha(22%));

  @dark {
    color: $hue | lighten(18%);
  }
}

@template badge-primary {
  @include tinted-pill($color.primary);
}

@template badge-cyan {
  @include tinted-pill($color.accent);
}

@template badge-emerald {
  @include tinted-pill($color.success);
}

@template badge-amber {
  @include tinted-pill($color.warning);
}`,
    htmlSource: `<div data-sf="col gap:4 p:6 radius:2xl bg:surface border">
  <h4 data-sf="m:0 text:base font:bold">Parameterized @macro + Pipe Filters</h4>
  <p data-sf="m:0 text:sm text:muted">
    One 6-line @macro generates cohesive translucent surfaces, borders, text tints, and glows for any token:
  </p>
  <div data-sf="row wrap gap:2.5 pt:1">
    <span data-sf="badge-primary">Cascade Layers</span>
    <span data-sf="badge-cyan">Zero Specificity Wars</span>
    <span data-sf="badge-emerald">HTML5 Compliant</span>
    <span data-sf="badge-amber">2 KB Optional Runtime</span>
  </div>
</div>`,
  },
  {
    id: 'pure-inline',
    title: '5. Zero-Template Pure Inline',
    tagline: 'No .sf.css required: build straight inside data-sf',
    sfSource: `// Look ma, zero templates!
// You can start 100% inline in HTML and promote to @template only when you want reuse.`,
    htmlSource: `<div data-sf="grid cols:1 @sm:cols:2 gap:4 p:4">
  <div data-sf="col gap:2 p:5 radius:2xl glass lift animate:rise">
    <span data-sf="text:xs font:semibold uppercase tracking:wider text:muted">
      Bundle Footprint
    </span>
    <span data-sf="text:3xl font:extrabold gradient-text:brand">0.0 KB</span>
    <span data-sf="text:xs text:muted">
      Static build mode emits pure CSS with zero client JS.
    </span>
  </div>

  <div data-sf="col gap:2 p:5 radius:2xl bg:primary/12 border border:primary/35 lift animate:rise delay:100">
    <span data-sf="text:xs font:semibold uppercase tracking:wider text:accent">
      Override Guarantee
    </span>
    <span data-sf="text:3xl font:extrabold text:fg">100%</span>
    <span data-sf="text:xs text:muted">
      Native @layer hierarchy replaces tailwind-merge.
    </span>
  </div>
</div>`,
  },
  {
    id: 'reactive-vars-calls',
    title: '6. Reactive @vars & Template Calls',
    tagline: 'card(pad: 8) + @vars + group-hover + animations',
    sfSource: `@template metric-box(pad: 5, radius: xl) {
  @vars {
    $tint: $color.primary;
  }

  @apply col gap:2 transition;
  padding: $space(pad);
  border-radius: $radius(radius);
  background: $tint | alpha(12%);
  border: 1px solid $tint | alpha(38%);

  @state hover {
    border-color: $tint | alpha(75%);
    box-shadow: 0 10px 28px -8px ($tint | alpha(40%));
  }
}`,
    htmlSource: `<div data-sf="col gap:4 p:4">
  <!-- Pass arguments straight to the template OR override reactive $vars inline! -->
  <div data-sf="metric-box(pad: 7, radius: 2xl) group | animate:rise">
    <div data-sf="row between center">
      <strong data-sf="text:base font:bold">Parameterized Call: metric-box(pad: 7)</strong>
      <span data-sf="text:accent font:bold transition group-hover:x:4px">-&gt;</span>
    </div>
    <span data-sf="text:xs text:muted">Hover the card to see group-hover:x:4px glide!</span>
  </div>

  <div data-sf="metric-box | $tint:#10b981 animate:rise delay:100">
    <strong data-sf="text:base font:bold">Live $tint:#10b981 Override</strong>
    <span data-sf="text:xs text:muted">
      Every oklab pipe filter inside metric-box updates from one $tint token.
    </span>
  </div>
</div>`,
  },
  {
    id: 'stdlib-ui-kit',
    title: '7. Built-In starfall:ui Kit',
    tagline: '@import "starfall:ui" + ui-prose + ui-card + ui-skeleton',
    sfSource: `// One import gives you extendable ui-card, ui-btn, ui-badge, ui-input, ui-prose & ui-skeleton!
@import "starfall:ui";

@template docs-card extends ui-card {
  @block surface {
    @parent;
    border-color: $color.primary | alpha(40%);
  }

  @dark {
    box-shadow: $shadow.lg;
  }
}`,
    htmlSource: `<div data-sf="col gap:4 p:4 max-w:lg mx:auto">
  <article data-sf="docs-card glass">
    <header>
      <span data-sf="ui-badge accent">starfall:ui</span>
      <span data-sf="mono text:xs text:muted">Zero CSS setup</span>
    </header>

    <!-- ui-prose styles semantic Markdown HTML from one parent attribute -->
    <div data-sf="ui-prose">
      <h2>Instant Typography &amp; Primitives</h2>
      <p>
        Import <code>starfall:ui</code> to get accessible cards, buttons, prose, and shimmer skeletons, then customize any <code>@block</code> with Twig inheritance.
      </p>
      <blockquote>
        Override <code>@block surface</code> without touching layout or focus rings.
      </blockquote>
    </div>

    <div data-sf="col gap:2 pt:1">
      <span data-sf="text:xs text:subtle">Built-in ui-skeleton shimmer:</span>
      <div data-sf="ui-skeleton | h:3 w:2/3"></div>
    </div>

    <footer>
      <button data-sf="ui-btn ghost sm">Read Spec</button>
      <button data-sf="ui-btn primary sm">Extend Template</button>
    </footer>
  </article>
</div>`,
  },
];

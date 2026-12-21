import { compileStarfall } from '../../src/index.js';
import { escapeHtml, highlightStarfallCode } from './highlight.js';

export interface TutorialChapter {
  num: number;
  id: string;
  shortLabel: string;
  title: string;
  badge: string;
  summary: string;
  takeaways: [string, string, string];
  sfSource: string;
  htmlSource: string;
}

export const TUTORIAL_URL =
  'https://github.com/WilliamSmithEdward/StarfallCSS/blob/main/Tutorial.md';

export const TUTORIAL_CHAPTERS: TutorialChapter[] = [
  {
    num: 1,
    id: 'ch1-first-60s',
    shortLabel: '1. First 60s',
    title: 'Your First 60 Seconds: One Attribute, Zero Setup',
    badge: 'Chapter 1 of 10',
    summary:
      'Every element in StarfallCSS is styled through a single valid HTML5 data-sf attribute. Import the built-in starfall:ui starter kit (or drop one CDN script tag) and use optional | pipe dividers to keep layout and state tweaks scannable.',
    takeaways: [
      'Use | inside data-sf as a visual divider: [template & variants] | [layout tweaks] | [states].',
      '@import "starfall:ui" gives you accessible ui-card, ui-btn, ui-badge, and 17 more tree-shaken primitives.',
      'Grouped modifiers like hover:(lift border:primary/55) eliminate repeated hover: prefixes.',
    ],
    sfSource: `// Zero custom CSS required to start: load the built-in UI kit!
@import "starfall:ui";`,
    htmlSource: `<div data-sf="p:4 max-w:md mx:auto">
  <article data-sf="ui-card glass | gap:3.5 hover:(lift border:primary/55)">
    <header>
      <span data-sf="ui-badge primary">Chapter 1</span>
      <span data-sf="mono text:xs text:muted">1 HTML attribute</span>
    </header>
    <h3 data-sf="m:0 text:xl bold balance">Zero class soup. Instant clarity.</h3>
    <p data-sf="m:0 text:xs text:muted leading:relaxed">
      Works identically in plain HTML, React, Vue, Svelte, Astro, HTMX, and Symfony Twig.
    </p>
    <button type="button" data-sf="ui-btn primary | w:full">Launch First App</button>
  </article>
</div>`,
  },
  {
    num: 2,
    id: 'ch2-templates-layers',
    shortLabel: '2. @template & @layer',
    title: 'Reusable @templates & Guaranteed @layer Overrides',
    badge: 'Chapter 2 of 10',
    summary:
      'When a pattern repeats, promote it into a parameterized @template with named @block sections. Because Starfall compiles into 8 native CSS @layer tiers (sf.templates < sf.utilities < sf.states < sf.overrides), inline tweaks always win without tailwind-merge.',
    takeaways: [
      'Pass parameters inline like info-card(pad: 7) or use defaults like info-card.',
      'Inline utilities (pad:9, border:accent/60) sit in sf.utilities and always beat sf.templates.',
      'Prefix any token with ! (such as !radius:none) to route it to sf.overrides without CSS !important.',
    ],
    sfSource: `@template info-card(pad: 5, radius: 2xl) {
  @block layout {
    @apply col gap:2.5;
    padding: $space(pad);
  }

  @block surface {
    background: $color.surface;
    border: 1px solid $color.border;
    border-radius: $radius(radius);
  }
}`,
    htmlSource: `<div data-sf="col gap:3 p:4">
  <div data-sf="info-card">
    <strong data-sf="text:sm bold">1. Default @template (pad: 5, radius: 2xl)</strong>
    <span data-sf="text:xs text:muted">Clean single-word markup in sf.templates.</span>
  </div>

  <div data-sf="info-card(pad: 6) | border:accent/60 !radius:md">
    <strong data-sf="text:sm bold text:accent">2. Inline @layer Override Wins Automatically</strong>
    <span data-sf="text:xs text:muted">border:accent/60 (sf.utilities) &amp; !radius:md (sf.overrides) win in pure CSS.</span>
  </div>
</div>`,
  },
  {
    num: 3,
    id: 'ch3-twig-inheritance',
    shortLabel: '3. Twig Inheritance',
    title: 'Twig-Style Inheritance: extends, @block, @parent; & @use',
    badge: 'Chapter 3 of 10',
    summary:
      'Extend any template and override only the @block you want to customize. Call @parent; inside a block to keep inherited rules and layer new declarations on top, or omit @parent; to replace that block cleanly without touching layout or focus rings.',
    takeaways: [
      'extends inherits parameters, @vars, @blocks, @variants, @states, and @slots automatically.',
      '@parent; splices the parent block declarations in place before adding your customizations.',
      'Use @use traitName (or extends base, traitName) to mix in horizontal traits like focus rings.',
    ],
    sfSource: `@template base-tile {
  @block layout {
    @apply col gap:2 p:5;
  }
  @block surface {
    background: $color.surface;
    border: 2px solid $color.primary | alpha(45%);
    border-radius: $radius.2xl;
  }
}

@template aurora-tile extends base-tile {
  @block surface {
    @parent; // keeps base-tile's 2px border & 2xl radius!
    background: linear-gradient(135deg, ($color.primary | alpha(16%)), ($color.accent | alpha(12%)));
  }
}

@template dashed-tile extends base-tile {
  @block surface {
    // @parent omitted: replaces ONLY surface while keeping layout!
    background: transparent;
    border: 1px dashed $color.border-strong;
    border-radius: $radius.lg;
  }
}`,
    htmlSource: `<div data-sf="grid cols:1 @sm:cols:2 gap:3 p:4">
  <div data-sf="aurora-tile">
    <span data-sf="text:xs bold uppercase text:accent">With @parent;</span>
    <strong data-sf="text:sm bold">Keeps 2px border &amp; 2xl radius</strong>
    <span data-sf="text:xs text:muted">Augments surface while inheriting layout.</span>
  </div>

  <div data-sf="dashed-tile">
    <span data-sf="text:xs bold uppercase text:primary">Without @parent;</span>
    <strong data-sf="text:sm bold">Replaces surface cleanly</strong>
    <span data-sf="text:xs text:muted">@block layout remains 100% shared.</span>
  </div>
</div>`,
  },
  {
    num: 4,
    id: 'ch4-variants-states',
    shortLabel: '4. Variants & States',
    title: 'Scoped @variants, @default, Compound a + b & Zero-JS States',
    badge: 'Chapter 4 of 10',
    summary:
      'Define template-scoped @variants, zero-JS compound @variant outline + primary blocks, and @default fallbacks. Pair them with native HTML5, ARIA, and relational :has() / peer-* states so interactive UI runs with 0 bytes of JavaScript.',
    takeaways: [
      '@default neutral, sm; applies defaults in sf.templates so explicit sf.variants override cleanly.',
      '@variant outline + primary matches in pure CSS when both variant tokens appear on data-sf.',
      'has-checked:(...), open:, busy:, and not-last: wire native HTML/ARIA state with zero JS.',
    ],
    sfSource: `@import "starfall:ui";

@template status-pill {
  @apply inline-row center pill font:semibold;
  border: 1px solid transparent;

  @variant tone {
    neutral {
      background: $color.surface-2;
      color: $color.muted;
    }
    primary {
      background: $color.brand;
      color: $color.on-brand;
    }
    outline {
      background: transparent;
    }
  }

  @variant sm { @apply px:2.5 py:0.5 text:xs; }
  @variant lg { @apply px:4 py:1.5 text:sm; }

  @variant outline + primary {
    background: transparent;
    color: $color.primary;
    border-color: $color.primary;
  }

  @default tone:neutral, sm;
}`,
    htmlSource: `<div data-sf="col gap:3.5 p:4">
  <div data-sf="row wrap center gap:2">
    <span data-sf="status-pill">Default (neutral + sm)</span>
    <span data-sf="status-pill primary">Solid Primary</span>
    <span data-sf="status-pill outline primary">Compound (outline + primary)</span>
  </div>

  <label data-sf="hstack between p:3.5 radius:xl bg:surface border pointer transition has-checked:(border:primary bg:primary/12)">
    <div data-sf="col gap:0.5">
      <strong data-sf="text:xs bold">Relational CSS :has() + ui-switch</strong>
      <span data-sf="text:xs text:muted">Click to toggle parent highlight with 0 lines of JS</span>
    </div>
    <input type="checkbox" role="switch" data-sf="ui-switch" checked />
  </label>
</div>`,
  },
  {
    num: 5,
    id: 'ch5-compound-slots',
    shortLabel: '5. Compound @slots',
    title: 'Multi-Part Compound Shells with Donut-Scoped @slots',
    badge: 'Chapter 5 of 10',
    summary:
      'Style multi-part components from one parent template using @slot. Starfall emits native CSS @scope (parent) to (parent) rules so styles never leak into nested components, and parent @variants or @states can restyle inner @slots directly.',
    takeaways: [
      'Children stay single-attribute too: write data-sf="@item" or data-sf="@item | text:accent bold".',
      'Parent @variant compact { @slot badge { @apply hidden; } } coordinates child parts in pure CSS.',
      'All @slot and variant-slot rules inherit automatically when another template extends the parent.',
    ],
    sfSource: `@template nav-shell {
  @apply col gap:1.5 p:3 radius:2xl bg:surface border;

  @slot header {
    @apply hstack between px:2.5 pb:2.5 border-b text:xs font:bold;
  }

  @slot item {
    @apply hstack between gap:2 px:3 py:2 radius:lg text:xs semibold pointer transition;
    color: $color.muted;
    &:hover {
      background: $color.surface-2;
      color: $color.fg;
    }
  }

  @slot count {
    @apply px:2 py:0.5 pill mono text:xs bg:primary/16 text:primary;
  }

  @variant compact {
    @slot count {
      @apply hidden;
    }
  }
}`,
    htmlSource: `<div data-sf="grid cols:1 @sm:cols:2 gap:3 p:4">
  <nav data-sf="nav-shell">
    <header><span>Full Shell</span><span data-sf="text:accent mono">@scope</span></header>
    <div data-sf="@item | bg:primary/12 text:fg"><span>Deployments</span><span data-sf="@count">14</span></div>
    <div data-sf="@item"><span>Edge Logs</span><span data-sf="@count">3</span></div>
  </nav>

  <nav data-sf="nav-shell compact">
    <header><span>compact Variant</span><span data-sf="text:muted mono">hides @count</span></header>
    <div data-sf="@item"><span>Deployments</span><span data-sf="@count">14</span></div>
    <div data-sf="@item"><span>Edge Logs</span><span data-sf="@count">3</span></div>
  </nav>
</div>`,
  },
  {
    num: 6,
    id: 'ch6-theme-pipes',
    shortLabel: '6. @theme & Pipes',
    title: '1-Line WCAG @theme & Oklab / Fluid Pipe Filters (|)',
    badge: 'Chapter 6 of 10',
    summary:
      'Set a single brand hex in @theme and Starfall auto-derives WCAG 2.1 AA Light and Dark foreground (primary) and solid fill (brand + on-brand) tokens. Pipe any token through oklab color-mix, elevation, and viewport-fluid clamp() filters.',
    takeaways: [
      '@theme { $color.primary: #10b981; } auto-derives accessible Light & Dark brand + on-brand tokens.',
      '$color.primary | alpha(15%) and | mix($color.accent, 45%) compile to live CSS color-mix(in oklab).',
      '$text.lg | fluid($text.2xl) emits mathematical clamp() slopes without breakpoint media queries.',
    ],
    sfSource: `@import "starfall:ui";

@theme {
  // 1 seed hex auto-derives accessible Light & Dark brand + primary tokens!
  $color.primary: #10b981;
}

@template fluid-showcase {
  @apply col gap:3 radius:2xl;
  padding: $space.4 | fluid($space.7);
  background: $color.primary | alpha(11%);
  border: 1px solid $color.primary | mix($color.accent, 35%) | alpha(45%);
  box-shadow: $color.primary | elevation(md);

  @slot h3 {
    @apply m:0 font:extrabold tracking:tight;
    font-size: $text.lg | fluid($text.2xl);
  }
}`,
    htmlSource: `<div data-sf="p:4">
  <section data-sf="fluid-showcase">
    <div data-sf="hstack between">
      <span data-sf="ui-badge primary">Auto WCAG @theme</span>
      <code data-sf="mono text:xs text:primary">fluid() + oklab</code>
    </div>
    <h3>One brand color updates every pipe filter.</h3>
    <div data-sf="row wrap gap:2 pt:1">
      <button type="button" data-sf="ui-btn primary sm">Solid Brand CTA</button>
      <button type="button" data-sf="ui-btn outline sm">Outline Accent</button>
    </div>
  </section>
</div>`,
  },
  {
    num: 7,
    id: 'ch7-reactive-sf',
    shortLabel: '7. @vars & sf()',
    title: 'Reactive @vars, Typed sf.create() Recipes & 120fps Springs',
    badge: 'Chapter 7 of 10',
    summary:
      'Declare reactive @vars inside templates and drive them straight from HTML ($value:82%) or via starfallcss/helper (~1 KB, 0 deps): sf() dictionary shorthands, sf.create() typed variant recipes (replacing cva + tailwind-merge), and sf.pointer() / sf.spring().',
    takeaways: [
      'Inline $var:value tokens (like $value:82%) bind directly to CSS custom properties (--sf-value).',
      "sf('ui-card', { pad: compact ? 4 : 8, hover: ['lift', 'ring:accent'] }) extracts statically at 0 KB.",
      'sf.create() + SfVariantProps gives full TypeScript variant props; sf.pointer(el) adds 120fps 3D tilt.',
    ],
    sfSource: `@import "starfall:ui";

// Companion TypeScript recipe (starfallcss/helper):
// const cta = sf.create('ui-btn', {
//   variants: { tone: { primary: 'primary', outline: 'outline' } },
//   defaults: { tone: 'primary' },
// });`,
    htmlSource: `<div data-sf="col gap:3.5 p:4">
  <div data-sf="ui-card | !p:4 gap:2.5">
    <div data-sf="hstack between text:xs">
      <strong data-sf="bold">Reactive @vars on ui-progress</strong>
      <code data-sf="mono text:primary">$value:82%</code>
    </div>
    <div data-sf="ui-progress | $value:82%">
      <div data-sf="@bar"></div>
    </div>
  </div>

  <div data-sf="ui-card | !p:4 gap:2.5">
    <div data-sf="hstack between text:xs">
      <strong data-sf="bold">Variant + Inline $value Override</strong>
      <code data-sf="mono text:success">ui-progress success | $value:96%</code>
    </div>
    <div data-sf="ui-progress success | $value:96%">
      <div data-sf="@bar"></div>
    </div>
  </div>
</div>`,
  },
  {
    num: 8,
    id: 'ch8-modals-overlays',
    shortLabel: '8. Modals, Toasts & Tips',
    title: 'Modals, Toasts & Tooltips: ui-dialog, ui-toast & ui-tooltip',
    badge: 'Chapter 8 of 10',
    summary:
      'Ship complete overlay UX with zero third-party UI libraries: ui-dialog (sm/lg/xl/full/drawer/sheet/glass/danger + sf.dialog()), ui-toast (sf.toast() & sf.toast.promise() with pause-on-hover and Undo actions), and ui-tooltip (0 KB hover/focus tooltips plus sf.tooltip() event popups).',
    takeaways: [
      'ui-dialog supports scrollable @body, pinned header/footer, drawer/sheet/danger variants, and sf.dialog() Promise + busy/lock guards.',
      'sf.toast({ title, tone, action }) and sf.toast.promise(...) manage stacked toasts with pause-on-hover timers automatically.',
      'Add data-tooltip="..." + ui-tooltip (top/bottom/left/right/accent) for 0 KB hover/focus tips, or sf.tooltip(el, "Copied!") on any event.',
    ],
    sfSource: `@import "starfall:ui";

// Customize any built-in modal via Twig block inheritance:
@template confirm-modal extends ui-dialog {
  @block surface {
    @parent;
    border-color: $color.primary | alpha(55%);
  }
}

// 1-line helpers in starfallcss/helper:
// const modal = sf.dialog(el); await modal.open();
// sf.toast.promise(save(), { loading: 'Saving...', success: 'Saved!', error: 'Failed' });
// sf.tooltip(btn, 'Copied!', { duration: 1600, accent: true });`,
    htmlSource: `<div data-sf="col gap:3 p:4">
  <div data-sf="ui-card glass | !p:4 gap:3">
    <div data-sf="hstack between">
      <strong data-sf="text:sm bold">Modals, Drawers, Toasts &amp; Tooltips</strong>
      <span data-sf="ui-badge primary">0 KB UI libs</span>
    </div>
    <div data-sf="row wrap gap:2">
      <button type="button" data-sf="ui-btn primary sm" onclick="this.nextElementSibling.showModal()">
        Open Modal
      </button>
      <dialog data-sf="confirm-modal glass">
        <header>
          <strong data-sf="text:sm bold text:fg">Confirm Production Deploy</strong>
          <form method="dialog"><button data-sf="ui-btn ghost xs">ESC</button></form>
        </header>
        <div data-sf="@body">
          <p data-sf="m:0 leading:relaxed">
            Styled with <code>data-sf="confirm-modal glass"</code>. Scrollable <code>@body</code>, pinned header/footer, and blurred <code>::backdrop</code>.
          </p>
        </div>
        <footer>
          <form method="dialog" data-sf="row gap:2">
            <button data-sf="ui-btn ghost sm">Cancel</button>
            <button data-sf="ui-btn primary sm">Deploy Now</button>
          </form>
        </footer>
      </dialog>

      <button type="button" data-sf="ui-btn outline sm" onclick="this.nextElementSibling.showModal()">
        Open Drawer
      </button>
      <dialog data-sf="ui-dialog drawer glass">
        <header>
          <strong data-sf="text:sm bold text:fg">Slide-Over Drawer</strong>
          <form method="dialog"><button data-sf="ui-btn ghost xs">ESC</button></form>
        </header>
        <div data-sf="@body">
          <p data-sf="m:0">Exact same <code>&lt;dialog&gt;</code> markup with <code>data-sf="ui-dialog drawer glass"</code>.</p>
        </div>
        <footer>
          <form method="dialog"><button data-sf="ui-btn primary sm">Done</button></form>
        </footer>
      </dialog>

      <button type="button" data-tooltip="Pure CSS hover & focus tooltip!" data-sf="ui-btn accent sm | ui-tooltip">
        Hover Tooltip
      </button>
    </div>

    <!-- Built-in ui-toast card preview -->
    <div data-sf="ui-toast success glass">
      <span data-sf="@icon">OK</span>
      <div data-sf="col gap:0.5 grow">
        <strong data-sf="@title">Edge Release Live</strong>
        <p data-sf="@body">Trigger stacked toasts via sf.toast() or sf.toast.promise().</p>
      </div>
      <button type="button" data-sf="@action">Undo</button>
    </div>
  </div>
</div>`,
  },
  {
    num: 9,
    id: 'ch9-production-cli',
    shortLabel: '9. Production & CLI',
    title: 'Multi-File @import, .d.ts Autocomplete, CLI & Tailwind Migration',
    badge: 'Chapter 9 of 10',
    summary:
      'Split design systems across partial .sf.css files with @import, generate starfall-env.d.ts for JSX IDE autocomplete, lint templates and HTML attributes in CI with npx starfall check, and batch-migrate Tailwind folders with npx starfall migrate.',
    takeaways: [
      'Split files cleanly with @import "./tokens"; and enable IDE types via starfallVite({ dts: true }).',
      'Run npx starfall check to catch typos and npx starfall explain "<data-sf>" to inspect @layer tiers.',
      'Run npx starfall migrate src --write (or convertTailwindMarkup) to convert class/className to data-sf.',
    ],
    sfSource: `// Production CLI Workflow:
//   npx starfall init
//   npx starfall build --types src/starfall-env.d.ts
//   npx starfall check
//   npx starfall migrate src --write
@import "starfall:ui";`,
    htmlSource: `<div data-sf="col gap:3 p:4">
  <div data-sf="ui-alert success">
    <span data-sf="@icon">OK</span>
    <div data-sf="col gap:0.5">
      <h4 data-sf="@title">You Are Ready to Ship StarfallCSS</h4>
      <p data-sf="@body">Unused starfall:ui templates tree-shake to 0 bytes automatically.</p>
    </div>
  </div>

  <table data-sf="ui-table striped compact">
    <thead>
      <tr><th>Tool</th><th>Command / Config</th></tr>
    </thead>
    <tbody>
      <tr><td data-sf="mono semibold">Vite / PostCSS</td><td data-sf="mono text:xs">starfallVite({ dts: true })</td></tr>
      <tr><td data-sf="mono semibold">CI Typo Check</td><td data-sf="mono text:xs">npx starfall check</td></tr>
      <tr><td data-sf="mono semibold">Tailwind Migrate</td><td data-sf="mono text:xs">npx starfall migrate src --write</td></tr>
    </tbody>
  </table>
</div>`,
  },
  {
    num: 10,
    id: 'ch10-mobile-ios',
    shortLabel: '10. Mobile & iOS',
    title: 'Mobile, Tablet & iOS Safari Ergonomics',
    badge: 'Chapter 10 of 10',
    summary:
      'Keep mobile and tablet layouts overflow-free with min-w:0 grid guards, shrinkable header badges (!shrink:1 max-w:full truncate), @lg:cols:3 for button-heavy cards, fixed iOS headers (instead of sticky overscroll bounce), 100lvh canvases, and touch-tap sf.pointer() springs.',
    takeaways: [
      'Guard grid children with min-w:0 and add !shrink:1 min-w:0 max-w:full truncate on long card-header badges.',
      'Prefer cols:1 @lg:cols:3 for button-heavy cards and hide version/Ctrl+K pills below @sm on phones.',
      'Use fixed top:0 (with shell padding-top) and 100lvh on iOS Safari; sf.pointer() handles touch taps natively.',
    ],
    sfSource: `@import "starfall:ui";

@template mobile-safe-card extends ui-card {
  min-width: 0;
  max-width: 100%;
}`,
    htmlSource: `<div data-sf="col gap:3 p:4 min-w:0">
  <div data-sf="mobile-safe-card | gap:3">
    <div data-sf="row wrap @sm:nowrap between center gap:2 min-w:0">
      <strong data-sf="text:xs uppercase tracking:wider text:primary shrink:0">Mobile-Safe Header</strong>
      <code data-sf="ui-badge accent | mono !shrink:1 min-w:0 max-w:full truncate">extends ui-card -&gt; min-w:0</code>
    </div>
    <p data-sf="m:0 text:xs text:muted leading:relaxed">
      No horizontal viewport blowout on 390px iPhone, no button bleeds on 768px iPad, and touch-tap friendly sf.pointer() springs.
    </p>
    <div data-sf="row wrap gap:2">
      <span data-sf="ui-badge primary">overflow-x: clip</span>
      <span data-sf="ui-badge success">100lvh canvas</span>
      <span data-sf="ui-badge | hidden @sm:inline-row">@sm+ only pill</span>
    </div>
  </div>
</div>`,
  },
];

export function mountTutorial(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void,
  onOpenInPlayground?: (sfSource: string, htmlSource: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let activeIdx = 0;
  let transitionSeq = 0;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  container.innerHTML = `
    <div data-sf="col gap:5">
      <div data-sf="glass-panel | !p:4 gap:3">
        <div data-sf="row wrap between center gap:3">
          <div
            id="tut-tabs"
            data-sf="relative row wrap gap:1.5 isolate"
            role="tablist"
            aria-label="Tutorial chapters"
          >
            <div
              id="tut-tab-glider"
              aria-hidden="true"
              data-sf="absolute top:0 left:0 radius:lg pointer:none opacity:0"
              style="z-index:0;background:color-mix(in oklab, var(--sf-color-primary) 17%, transparent);border:1px solid color-mix(in oklab, var(--sf-color-primary) 46%, transparent);box-shadow:0 0 18px -4px color-mix(in oklab, var(--sf-color-primary) 34%, transparent);transition:transform 360ms cubic-bezier(0.22, 1, 0.36, 1), width 360ms cubic-bezier(0.22, 1, 0.36, 1), height 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;"
            ></div>
          </div>
          <span id="tut-progress-label" data-sf="mono text:xs font:bold text:primary shrink:0 tabular-nums">1 / 10 (10%)</span>
        </div>
        <div id="tut-progress-bar" data-sf="ui-progress sm">
          <div data-sf="@bar"></div>
        </div>
      </div>

      <div data-sf="grid cols:1 @lg:cols:12 gap:5">
        <div data-sf="glass-panel | justify:between gap:4 @lg:span:5 overflow:hidden @lg:min-h:592px">
          <div id="tut-lesson-stage" data-sf="col gap:3.5">
            <div data-sf="row wrap between center gap:2">
              <span id="tut-badge" data-sf="badge primary | mono"></span>
              <a
                href="${TUTORIAL_URL}"
                target="_blank"
                rel="noopener noreferrer"
                data-sf="text:xs font:semibold text:accent no-underline hover:underline"
              >
                Read Full Tutorial.md -&gt;
              </a>
            </div>

            <h3 id="tut-title" data-sf="m:0 text:xl font:extrabold tracking:tight leading:snug"></h3>
            <p id="tut-summary" data-sf="m:0 text:sm text:muted leading:relaxed"></p>

            <div data-sf="col gap:2 pt:1">
              <span data-sf="text:xs font:bold uppercase tracking:wider text:subtle">Key Takeaways</span>
              <div id="tut-takeaways" data-sf="col gap:2"></div>
            </div>
          </div>

          <div data-sf="col gap:3 pt:3 border-t">
            <div data-sf="row wrap gap:2">
              <button id="tut-open-pg" type="button" data-sf="btn sm primary | grow">
                Try Chapter in Playground -&gt;
              </button>
              <button id="tut-copy" type="button" data-sf="btn sm ghost | border border:border-strong">
                Copy Code
              </button>
            </div>

            <div data-sf="row between center gap:2">
              <button id="tut-prev" type="button" data-sf="btn xs ghost | shrink:0">
                &lt;- Previous
              </button>
              <span id="tut-step-foot" data-sf="text:xs text:muted mono text:center truncate min-w:0"></span>
              <button id="tut-next" type="button" data-sf="btn xs accent | shrink:0">
                Next Chapter -&gt;
              </button>
            </div>
          </div>
        </div>

        <div data-sf="glass-panel | !p:0 col overflow:hidden @lg:span:7 @lg:min-h:592px">
          <div data-sf="relative row wrap between center gap:2 px:4 py:3 border-b bg:surface-2/60 overflow:hidden">
            <div data-sf="row center gap:2">
              <span id="tut-live-dot" data-sf="size:2.5 pill bg:success"></span>
              <span data-sf="text:xs font:semibold">Live Chapter Output</span>
            </div>
            <span id="tut-tpl-meta" data-sf="mono text:xs text:muted"></span>
            <div
              id="tut-shimmer-line"
              aria-hidden="true"
              data-sf="absolute bottom:0 left:0 h:0.5 w:1/3 bg-gradient:aurora pointer:none opacity:0"
            ></div>
          </div>
          <div id="tut-preview-host" data-theme="${mode}" data-sf="w:full grow overflow:hidden"></div>
        </div>
      </div>

      <div data-sf="grid cols:1 @lg:cols:2 gap:5">
        <div data-sf="code-window" data-theme="dark">
          <header>
            <div data-sf="row center gap:2">
              <span data-sf="size:2.5 pill bg:primary"></span>
              <span>styles.sf.css</span>
            </div>
            <span data-sf="text:xs text:subtle">Starfall Template</span>
          </header>
          <pre id="tut-sf-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto h:365px text:#c7d3e6"></pre>
        </div>

        <div data-sf="code-window" data-theme="dark">
          <header>
            <div data-sf="row center gap:2">
              <span data-sf="size:2.5 pill bg:accent"></span>
              <span>markup.html</span>
            </div>
            <span data-sf="text:xs text:subtle">Single HTML Attribute</span>
          </header>
          <pre id="tut-html-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto h:365px text:#c7d3e6"></pre>
        </div>
      </div>
    </div>
  `;

  const tabsEl = container.querySelector<HTMLElement>('#tut-tabs')!;
  const tabGliderEl = container.querySelector<HTMLElement>('#tut-tab-glider')!;
  const progLabelEl = container.querySelector<HTMLElement>('#tut-progress-label')!;
  const progBarEl = container.querySelector<HTMLElement>('#tut-progress-bar')!;
  const lessonStageEl = container.querySelector<HTMLElement>('#tut-lesson-stage')!;
  const badgeEl = container.querySelector<HTMLElement>('#tut-badge')!;
  const titleEl = container.querySelector<HTMLElement>('#tut-title')!;
  const summaryEl = container.querySelector<HTMLElement>('#tut-summary')!;
  const takeawaysEl = container.querySelector<HTMLElement>('#tut-takeaways')!;
  const stepFootEl = container.querySelector<HTMLElement>('#tut-step-foot')!;
  const tplMetaEl = container.querySelector<HTMLElement>('#tut-tpl-meta')!;
  const shimmerLineEl = container.querySelector<HTMLElement>('#tut-shimmer-line')!;
  const previewHost = container.querySelector<HTMLElement>('#tut-preview-host')!;
  const sfCodeEl = container.querySelector<HTMLElement>('#tut-sf-code')!;
  const htmlCodeEl = container.querySelector<HTMLElement>('#tut-html-code')!;
  const openPgBtn = container.querySelector<HTMLButtonElement>('#tut-open-pg')!;
  const copyBtn = container.querySelector<HTMLButtonElement>('#tut-copy')!;
  const prevBtn = container.querySelector<HTMLButtonElement>('#tut-prev')!;
  const nextBtn = container.querySelector<HTMLButtonElement>('#tut-next')!;

  const shadow = previewHost.attachShadow({ mode: 'open' });

  // Mount persistent tab buttons once so the active pill glider and CSS transitions interpolate smoothly
  const tabButtons: HTMLButtonElement[] = TUTORIAL_CHAPTERS.map((item, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.dataset.tutIdx = String(idx);
    btn.setAttribute(
      'data-sf',
      'relative z:10 inline-row center px:2.5 py:1.5 radius:lg text:xs font:semibold select:none nowrap-text pointer transition outline:none focus:ring:primary'
    );
    btn.textContent = item.shortLabel;
    btn.addEventListener('click', () => {
      goToChapter(idx);
    });
    tabsEl.appendChild(btn);
    return btn;
  });

  const syncTabGlider = () => {
    const activeBtn = tabButtons[activeIdx];
    if (!activeBtn) return;
    const w = activeBtn.offsetWidth;
    const h = activeBtn.offsetHeight;
    if (w > 0 && h > 0) {
      tabGliderEl.style.width = `${w}px`;
      tabGliderEl.style.height = `${h}px`;
      tabGliderEl.style.transform = `translate3d(${activeBtn.offsetLeft}px, ${activeBtn.offsetTop}px, 0)`;
      tabGliderEl.style.opacity = '1';
    }
  };

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncTabGlider());
    ro.observe(tabsEl);
  }

  tabsEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (activeIdx + 1) % TUTORIAL_CHAPTERS.length;
      goToChapter(next);
      tabButtons[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (activeIdx - 1 + TUTORIAL_CHAPTERS.length) % TUTORIAL_CHAPTERS.length;
      goToChapter(prev);
      tabButtons[prev]?.focus();
    }
  });

  const cancelAnims = (el: Element | null | undefined) => {
    if (!el || typeof el.getAnimations !== 'function') return;
    for (const anim of el.getAnimations()) {
      anim.cancel();
    }
  };

  const syncTabsAndProgress = () => {
    const ch = TUTORIAL_CHAPTERS[activeIdx];
    const pct = Math.round(((activeIdx + 1) / TUTORIAL_CHAPTERS.length) * 1000) / 10;

    tabButtons.forEach((btn, idx) => {
      const isSelected = idx === activeIdx;
      btn.setAttribute('aria-selected', String(isSelected));
      btn.tabIndex = isSelected ? 0 : -1;
      btn.style.color = isSelected ? 'var(--sf-color-primary)' : 'var(--sf-color-muted)';
    });

    syncTabGlider();

    progLabelEl.textContent = `${ch.num} / ${TUTORIAL_CHAPTERS.length} (${Math.round(pct)}%)`;
    progBarEl.style.setProperty('--sf-value', `${pct}%`);
    prevBtn.disabled = activeIdx === 0;
    nextBtn.textContent =
      activeIdx === TUTORIAL_CHAPTERS.length - 1 ? 'Restart Chapter 1' : 'Next Chapter ->';
    stepFootEl.textContent = ch.shortLabel;
  };

  interface CachedChapterBuild {
    sfHighlighted: string;
    htmlHighlighted: string;
    css: string;
    templateCount: number;
  }
  const chapterBuildCache = new Map<string, CachedChapterBuild>();

  const getChapterBuild = (ch: TutorialChapter): CachedChapterBuild => {
    let cached = chapterBuildCache.get(ch.id);
    if (!cached) {
      const compiled = compileStarfall(ch.sfSource, { content: [ch.htmlSource] });
      cached = {
        sfHighlighted: highlightStarfallCode(ch.sfSource),
        htmlHighlighted: highlightStarfallCode(ch.htmlSource),
        css: compiled.css,
        templateCount: compiled.emittedTemplates.length,
      };
      chapterBuildCache.set(ch.id, cached);
    }
    return cached;
  };

  const applyChapterContent = () => {
    const ch = TUTORIAL_CHAPTERS[activeIdx];
    const built = getChapterBuild(ch);
    badgeEl.textContent = ch.badge;
    titleEl.textContent = ch.title;
    summaryEl.textContent = ch.summary;

    takeawaysEl.innerHTML = ch.takeaways
      .map(
        (point, i) => `
          <div class="tut-takeaway-item" data-sf="row start gap:2.5 p:2.5 radius:lg bg:surface-2 border">
            <span data-sf="inline-row middle circle:5 shrink:0 mono text:xs bold bg:primary/18 text:primary">${i + 1}</span>
            <span data-sf="text:xs text:fg leading:relaxed">${escapeHtml(point)}</span>
          </div>
        `
      )
      .join('');

    sfCodeEl.scrollTop = 0;
    htmlCodeEl.scrollTop = 0;
    sfCodeEl.innerHTML = built.sfHighlighted;
    htmlCodeEl.innerHTML = built.htmlHighlighted;

    tplMetaEl.textContent = `${built.templateCount} template(s) / 0 warnings`;

    previewHost.setAttribute('data-theme', mode);
    shadow.innerHTML = `
      <style>
        ${built.css}
        :host {
          display: flex;
          flex-direction: column;
          height: 100%;
        }
        .tut-sandbox {
          background: var(--sf-color-bg);
          color: var(--sf-color-fg);
          font-family: var(--sf-font-sans);
          min-height: 410px;
          height: 100%;
          display: flex;
          flex-direction: column;
          justify-content: center;
          padding: 1.5rem;
          overflow: hidden;
        }
        .tut-sandbox-stage {
          width: 100%;
          will-change: transform, opacity;
        }
      </style>
      <div class="tut-sandbox" data-theme="${mode}">
        <div class="tut-sandbox-stage">
          ${ch.htmlSource}
        </div>
      </div>
    `;
  };

  const runEnterChoreography = (dir: 1 | -1) => {
    if (reducedMotion || typeof lessonStageEl.animate !== 'function') return;

    const springEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const dx = dir * 18;

    cancelAnims(lessonStageEl);
    lessonStageEl.animate(
      [
        { opacity: 0, transform: `translate3d(${dx}px, 0, 0)` },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ],
      { duration: 340, easing: springEasing, fill: 'backwards' }
    );

    const takeawayItems = takeawaysEl.querySelectorAll<HTMLElement>('.tut-takeaway-item');
    takeawayItems.forEach((item, i) => {
      cancelAnims(item);
      item.animate(
        [
          { opacity: 0, transform: `translate3d(${dir * 14}px, 6px, 0)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: 320,
          delay: 35 + i * 42,
          easing: springEasing,
          fill: 'backwards',
        }
      );
    });

    const sandboxStage = shadow.querySelector<HTMLElement>('.tut-sandbox-stage');
    if (sandboxStage) {
      cancelAnims(sandboxStage);
      sandboxStage.animate(
        [
          { opacity: 0, transform: `translate3d(${dir * 20}px, 4px, 0) scale(0.985)` },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        { duration: 370, delay: 15, easing: springEasing, fill: 'backwards' }
      );
    }

    cancelAnims(shimmerLineEl);
    shimmerLineEl.animate(
      [
        { opacity: 0, transform: `translate3d(${dir > 0 ? '-40%' : '240%'}, 0, 0)` },
        { opacity: 0.95, offset: 0.35 },
        { opacity: 0, transform: `translate3d(${dir > 0 ? '240%' : '-40%'}, 0, 0)` },
      ],
      { duration: 520, easing: springEasing }
    );

    cancelAnims(sfCodeEl);
    sfCodeEl.animate(
      [
        { opacity: 0.12, transform: 'translate3d(0, 8px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ],
      { duration: 300, delay: 20, easing: springEasing, fill: 'backwards' }
    );

    cancelAnims(htmlCodeEl);
    htmlCodeEl.animate(
      [
        { opacity: 0.12, transform: 'translate3d(0, 8px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
      ],
      { duration: 300, delay: 60, easing: springEasing, fill: 'backwards' }
    );
  };

  const goToChapter = (nextIdx: number) => {
    if (nextIdx === activeIdx || nextIdx < 0 || nextIdx >= TUTORIAL_CHAPTERS.length) return;

    const prevIdx = activeIdx;
    const dir: 1 | -1 =
      prevIdx === TUTORIAL_CHAPTERS.length - 1 && nextIdx === 0
        ? -1
        : nextIdx > prevIdx
          ? 1
          : -1;

    activeIdx = nextIdx;
    const seq = ++transitionSeq;

    // Immediately glide the tab indicator pill and aurora progress bar at t=0ms
    syncTabsAndProgress();

    if (reducedMotion || typeof lessonStageEl.animate !== 'function') {
      applyChapterContent();
      return;
    }

    const exitDx = -dir * 12;
    const sandboxStage = shadow.querySelector<HTMLElement>('.tut-sandbox-stage');

    cancelAnims(lessonStageEl);
    const exitAnim = lessonStageEl.animate(
      [
        { opacity: 1, transform: 'translate3d(0, 0, 0)' },
        { opacity: 0, transform: `translate3d(${exitDx}px, 0, 0)` },
      ],
      { duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
    );

    if (sandboxStage) {
      cancelAnims(sandboxStage);
      sandboxStage.animate(
        [
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          { opacity: 0, transform: `translate3d(${exitDx}px, 0, 0) scale(0.99)` },
        ],
        { duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
      );
    }

    exitAnim.onfinish = () => {
      if (seq !== transitionSeq) return;
      applyChapterContent();
      runEnterChoreography(dir);
    };
  };

  prevBtn.addEventListener('click', () => {
    if (activeIdx > 0) {
      goToChapter(activeIdx - 1);
    }
  });

  nextBtn.addEventListener('click', () => {
    goToChapter((activeIdx + 1) % TUTORIAL_CHAPTERS.length);
  });

  openPgBtn.addEventListener('click', () => {
    const ch = TUTORIAL_CHAPTERS[activeIdx];
    onOpenInPlayground?.(ch.sfSource, ch.htmlSource);
  });

  copyBtn.addEventListener('click', () => {
    const ch = TUTORIAL_CHAPTERS[activeIdx];
    const htmlHeader = '<' + '!-- markup.html --' + '>';
    const combined = `/* styles.sf.css */\n${ch.sfSource}\n\n${htmlHeader}\n${ch.htmlSource}`;
    onCopy(combined, `Chapter ${ch.num} code`);
  });

  syncTabsAndProgress();
  applyChapterContent();
  window.requestAnimationFrame(() => syncTabGlider());

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      previewHost.setAttribute('data-theme', nextMode);
      shadow.querySelector('.tut-sandbox')?.setAttribute('data-theme', nextMode);
    },
  };
}

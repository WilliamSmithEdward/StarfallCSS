# StarfallCSS

[![CI](https://github.com/WilliamSmithEdward/StarfallCSS/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/WilliamSmithEdward/StarfallCSS/actions/workflows/ci.yml)
[![Security](https://github.com/WilliamSmithEdward/StarfallCSS/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/WilliamSmithEdward/StarfallCSS/actions/workflows/security.yml)
[![Malware scan](https://github.com/WilliamSmithEdward/StarfallCSS/actions/workflows/malware-scan.yml/badge.svg?branch=main)](https://github.com/WilliamSmithEdward/StarfallCSS/actions/workflows/malware-scan.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/WilliamSmithEdward/StarfallCSS/badge)](https://scorecard.dev/viewer/?uri=github.com/WilliamSmithEdward/StarfallCSS)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/WilliamSmithEdward/StarfallCSS/blob/main/LICENSE)

**Twig-inspired declarative CSS in one standards-compliant HTML attribute.**

StarfallCSS brings Twig's best ideas (template inheritance via `extends`, named `@block` overrides, `@parent`, parameterized `@macro` rules, and `|` pipe filters) to modern native CSS (`@layer`, `@scope`, CSS Custom Properties, and `color-mix(in oklab, ...)`).

Every element gets styled through a single `data-sf` attribute that is 100% valid HTML5, works identically across React, Vue, Svelte, Angular, Astro, HTMX, Web Components, Twig, and Blade, and resolves inline overrides deterministically in pure CSS without `tailwind-merge` or `!important`.

---

## Start Here: Step-by-Step Zero-to-Master Tutorial

New to StarfallCSS? Follow the **10-chapter walkthrough** from your very first HTML attribute to complete design-system mastery:

- **[Read the Full Step-by-Step Walkthrough (`Tutorial.md`)](./Tutorial.md)**
- **[Explore the 10-App Live Showcase Gallery (`KISSA`, `VERDANT`, `MONOLITH`, `SOLARIUM`, `ORBITAL`, `CHRONO`, `SYNTH`, `PRESS`, `NOCTURNE`, `GLACIER`)](https://williamsmithedward.github.io/StarfallCSS/#showcase)**
- **[Try the Interactive 10-Chapter Tutorial & Live Studio](https://williamsmithedward.github.io/StarfallCSS/#tutorial)**
- **[AI Coding Agent Implementation Guide (`AgentImplementation.md`)](./AgentImplementation.md)**

| Chapter | What You Learn |
| --- | --- |
| **[1. Your First 60 Seconds](./Tutorial.md#chapter-1-your-first-60-seconds-one-attribute-zero-setup)** | Single `data-sf` attribute, `starfall:ui`, 1-tag CDN vs. zero-config Vite/PostCSS |
| **[2. Reusable `@template`s & `@layer`s](./Tutorial.md#chapter-2-reusable-templates--why-inline-overrides-always-win)** | Parameterized templates (`card(pad: 8)`) and why inline tweaks always win in pure CSS |
| **[3. Twig-Style Inheritance](./Tutorial.md#chapter-3-twig-style-inheritance-extends-block-parent-and-use)** | `extends`, selective `@block` overrides, `@parent;`, and horizontal `@use` traits |
| **[4. Variants, `@default` & Zero-JS States](./Tutorial.md#chapter-4-scoped-variants-default-grouped-modifiers-and-zero-js-states)** | Scoped/compound `@variant`s, `@default`, `hover:(...)`, `:has()`, `peer-*`, and HTML5 primitives |
| **[5. Multi-Part Compound `@slot`s](./Tutorial.md#chapter-5-multi-part-compound-components-with-donut-scoped-slots)** | Donut `@scope` child slots (`data-sf="@item"`) and parent variant/state slot restyling |
| **[6. 1-Line WCAG `@theme` & Pipe Filters](./Tutorial.md#chapter-6-1-line-wcag-theme--expressive-pipe-filters-)** | Automatic Light/Dark contrast tokens + `alpha()`, `elevation()`, and `fluid()` `clamp()` pipes |
| **[7. Reactive `@vars` & `sf.create()`](./Tutorial.md#chapter-7-reactive-vars-typed-sfcreate-recipes-and-120fps-spring-motion)** | Typed variant recipes (`SfVariantProps`), `sf.theme()`, and 120fps `sf.pointer()` / `sf.spring()` |
| **[8. Modals, Toasts & Tooltips](./Tutorial.md#chapter-8-modals-toasts--tooltips-ui-dialog-ui-toast-ui-tooltip)** | Native `ui-dialog` (`drawer`/`sheet`/`glass`/`danger`), `ui-toast` (`sf.toast.promise`), and `ui-tooltip` |
| **[9. Production, `.d.ts` Types & Migration](./Tutorial.md#chapter-9-scaling-in-production-multi-file-import-dts-types-cli--tailwind-migration)** | Multi-file `@import`, IDE `.d.ts` autocomplete, `starfall check`, and `starfall migrate` |
| **[10. Mobile, Tablet & iOS Safari Polish](./Tutorial.md#chapter-10-mobile-tablet--ios-safari-polish)** | Overflow-proof grid guards, `100lvh` fixed canvases, `fixed` headers, and touch-safe springs |

---

## Why StarfallCSS?

- **One attribute, zero class soup (with grouped modifiers):** Group `[template + variants] | [layout tweaks] | [states & breakpoints]` cleanly inside `data-sf`, and bundle modifiers with `hover:(...)` or `@md:(...)` so you never repeat prefixes:
  ```html
  <button data-sf="btn primary lg | w:full @md:(w:auto px:8) | hover:(lift ring:accent)" aria-busy="false">
    Deploy Release
  </button>
  ```
- **Twig-style template inheritance, `@interface` contracts & `@abstract template` bases:** Override just `@block surface` in a child template (or call `@parent;` to augment it) without risking breaking `@block layout` or focus accessibility. Enforce zero-emission structural contracts across component families with `@interface ... { @slot ...; @state ...; @require focus-visible; }` + `implements`, and share concrete virtual defaults with pure abstract hooks via `@abstract template`.
- **Dynamic pipe filters (`|`) for color, fluid layout & depth:** Write `$color.primary | alpha(15%)`, `$text.base | fluid($text.3xl)` (`clamp()` viewport interpolation), `$color.primary | elevation(lg)`, or `$color.accent | glow(14px)`. Filters compile to native CSS (`clamp()`, `color-mix(in oklab, ...)`), reacting live to CSS custom properties and dark mode.
- **Guaranteed overrides via native `@layer`:** Starfall emits rules into explicit Cascade Layers:
  ```css
  @layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;
  ```
  An inline utility like `pad:8` always overrides a template's `pad:4` in pure CSS.
- **Compound single-attribute `@slot` children:** Style semantic child elements (`<header>`, `<footer>`, `<th>`, `<td>`) or named compound parts (`data-sf="@nav-item | bold"`, `data-sf="@label"`) from a single parent attribute using donut-scoped `@scope` without bleeding into nested components. Parent `@variant` and `@state` blocks can restyle inner `@slot`s directly and inherit cleanly through `extends`.
- **Auto-generated TypeScript `.d.ts` IDE Autocomplete & Typed `starfallcss/helper`:** Pass `dts: 'src/starfall-env.d.ts'` to `starfallVite()`, `starfallEsbuild()`, or `starfallPostcss()`, or run `starfall types` / `starfall build --types`, to emit identical strict `.d.ts` definitions that augment both JSX `HTMLAttributes` (`data-sf`) and `starfallcss/helper` (`sf.template`, `sf.slot`, `sfSlot`, `sf.set`, and `sf.state`) with project-specific template, variant, slot, and state checking. `starfallcss/helper` ships dual ESM and CommonJS exports (safe for `"module": "Node16"` CJS projects and bundler tree-shaking).
- **Dual-mode delivery:**
  - **0 KB Static Build Mode:** Vite plugin, PostCSS plugin, and standalone CLI (`starfall build`) emit pure `.css`.
  - **~2 KB Browser Micro-Runtime:** Optional drop-in `<script>` for zero-build HTML/CDN prototypes or 120fps arbitrary runtime values.
- **Zero-friction dynamic reactivity & ergonomics:**
  - **Built-in `@import "starfall:ui";` Starter Kit:** Get extendable `ui-card`, `ui-spotlight`, `ui-btn`, `ui-badge`, `ui-input`, `ui-select`, `ui-textarea`, `ui-checkbox`, `ui-switch`, `ui-popover`, `ui-dialog` (`sm`/`lg`/`xl`/`full`/`drawer`/`sheet`/`glass`/`danger`), `ui-toast-stack`, `ui-toast`, `ui-tooltip` (`bottom`/`left`/`right`/`tip-accent`/`rich`), `ui-accordion` (works on native `<details>` with `0` JS), `ui-tabs`, `ui-alert`, `ui-avatar`, `ui-table`, `ui-progress`, `ui-prose`, `ui-kbd`, and `ui-skeleton` templates out of the box.
  - **Type-Safe `sf.create()` Component Recipes (`SfVariantProps`):** Define typed `variants`, `defaults`, and `compound` rules without `cva`, `clsx`, or `tailwind-merge`. Caller overrides automatically win via native `@layer`.
  - **One-line `sf.brand()`, `sf.theme()`, `sf.dialog()`, `sf.toast()`, `sf.tooltip()`, `sf.stagger()`, `sf.pointer()`, `sf.scroll()`, `sf.morph()`, `sf.spring()`, & `sf.state()`:** Derive accessible WCAG AA palettes live, drive native `<dialog>` modals, pause-on-hover toast stacks (`sf.toast.promise()`), event-driven tooltips, staggered entrances, 3D tilt, scroll progress, View Transitions, Hooke spring physics, and reactive JS Proxies directly via `data-sf`.
  - **Human-first layout & motion shorthands:** Use `auto-grid:240px` (replaces `repeat(auto-fit, minmax(min(100%, 240px), 1fr))`), `stagger:70ms` (pure-CSS `:nth-child` entrance delays), `hstack`, `vstack`, `divide-y`, `circle:10`, `truncate:2`, `fluid-text:lg:3xl`, `fluid-pad:4:8`, and `fluid-gap:3:6`.
  - **Instant Tailwind Migration (`npx starfall migrate`, `convertTailwindMarkup`, `fromTailwind`):** Batch-convert entire HTML, React JSX/TSX, Vue, Svelte, or Twig files from Tailwind `class`/`className` to piped `data-sf` attributes while preserving custom class hooks.
  - **Headless-UI & ARIA auto-states:** `open:`, `closed:`, `checked:`, `selected:`, `pressed:`, and `current:` match native HTML5, WAI-ARIA (`aria-pressed`, `aria-expanded`, `aria-checked`, `aria-selected`), and Radix/Headless-UI `data-state="..."` attributes automatically.
  - **Reactive `@vars`, named multi-theme/density blocks & `@dark`:** Declare `@vars { $mx: 50%; $hue: $color.primary; }`, `@theme sepia { ... }`, `@theme density:compact { ... }`, and `@dark { ... }` inside templates, pipe variables through filters (`$hue | alpha(20%)`), and update them live at 120fps via `sf.set()`.
  - **Modern native CSS primitives (`anchor:*`, `anim-timeline:*`, `allow-discrete`, `interpolate-size`):** Zero-JS CSS Anchor Positioning (`anchor-name:menu`, `anchor:menu`, `anchor-area:bottom-start`, `anchor-try:flip-both`), compositor-thread scroll-driven animations (`scroll-timeline:page/y`, `view-timeline:reveal`, `anim-timeline:view`, `anim-range:entry`), discrete `<dialog>` exit transitions (`allow-discrete`), and `0 -> auto` height transitions (`interpolate-size`).
  - **Inline parameterized calls & telepathic aliases:** Invoke `data-sf="card(pad: 8, radius: 2xl)"` and use natural one-word aliases (`bold`, `mono`, `pointer`, `skeleton`, `line-clamp:2`, `gradient-text`, `glow`, `group-hover:`, `container:sidebar` + `@sidebar/sm:` / `cq-sm:`).

---

## Quick Start

### 1. Define Reusable Templates (`styles.sf.css`)

```css
@theme dark {
  $color.primary: #818cf8;
  $color.accent: #22d3ee;
}

@macro aurora-glow(hue: $color.primary) {
  box-shadow: 0 12px 32px -8px ($hue | alpha(40%));
}

@template card(pad: 6) {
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

@template glass-card extends card {
  @block surface {
    @parent;
    background: $color.surface | alpha(68%);
    backdrop-filter: blur(16px);
  }

  @variant featured {
    border-color: $color.accent | alpha(65%);
    @include aurora-glow($color.accent);
  }
}
```

### 2. Apply Everything in One HTML Attribute

```html
<article data-sf="glass-card featured | pad:8 hover:lift">
  <header>
    <h3 data-sf="m:0 text:xl font:bold">Aurora Edge Cluster</h3>
    <span data-sf="px:3 py:1 pill text:xs bg:accent/15 text:accent">MIT Open Source</span>
  </header>
  <p data-sf="m:0 text:sm text:muted">
    Portable across every framework and server template engine.
  </p>
</article>
```

### 3. Ergonomic `sf()`, `sf.create()`, `sf.theme()`, and `sf.set()` Helpers

```tsx
import { sf, type SfVariantProps } from 'starfallcss/helper';

// Type-safe component recipe (replaces cva + clsx + tailwind-merge with zero-stutter shorthands):
const button = sf.create('ui-btn', {
  variants: {
    tone: ['primary', 'outline', 'danger'],
    size: ['sm', 'lg'],
    pill: true,
    elevated: 'shadow:lg hover:lift',
  },
  defaults: { tone: 'primary', size: 'sm' },
});

export function ActionButton(props: SfVariantProps<typeof button> & { fullWidth?: boolean }) {
  return (
    <button
      data-sf={button(props, {
        'w:full': props.fullWidth,
        hover: ['lift', 'ring:accent'],
      })}
    >
      Deploy
    </button>
  );
}

// 1-line WCAG 2.1 AA live brand switcher (auto-tunes Light/Dark primary, brand, on-brand & accent):
const preview = sf.brand('#34d399', '#38bdf8');
```

### 4. Scaling to Production Components: Slot-Level `@block`s & Non-Color Pipe Chains

As multi-part components grow beyond simple cards into 8-slot data grids, shells, and modals, `@slot` blocks can define their own internal `@block` hooks (`@block spacing`, `@block typography`, `@block chrome`), and pipe filters scale cleanly beyond color to **motion choreography, intrinsic grids, bounded geometry, and optical surfaces**:

```css
@template data-grid {
  // The 3-Pipe Readability Rule: keep pipe chains to 2-3 stages by naming intermediate steps in @vars
  @vars {
    $kpi-track: 150px | fluid(210px);
    $row-motion: 160ms | ease(spring);
  }

  @block frame { @apply col radius:xl border overflow:hidden; }
  @block surface { background: $color.surface; }

  @slot kpi-strip {
    display: grid;
    grid-template-columns: $kpi-track | autofit; // repeat(auto-fit, minmax(min(100%, clamp(...)), 1fr))
  }

  @slot row {
    transition: $row-motion | for(background-color, transform);
  }

  @slot cell {
    border-bottom: 1px solid $color.border | alpha(55%);
    @block spacing { @apply px:4 py:3; }
    @block typography { font-size: $text.sm; }
  }
}

// 12-line production subclass: inherits every @slot, overrides ONLY surface glass + cell typography!
@template telemetry-ledger extends data-grid {
  @block surface {
    background: $color.surface | alpha(78%);
    backdrop-filter: 12px | fluid(18px) | blur | saturate(160%);
  }
  @slot cell {
    @block typography {
      font-family: $font.mono;
      font-variant-numeric: tabular-nums;
    }
  }
}
```

---

## Integrations

### Zero-Config Vite Plugin

```ts
import { defineConfig } from 'vite';
import { starfallVite } from 'starfallcss/vite';

export default defineConfig({
  // Auto-discovers *.sf.css files, scans project markup, and emits starfall-env.d.ts:
  plugins: [starfallVite({ dts: true })],
});
```

Then import `import 'starfall.css';` (to merge all auto-discovered `*.sf.css` files across your project) or import a specific `./styles.sf.css` file directly. For TypeScript projects importing `.sf.css`, `.sf`, `?raw`, `?inline`, or `starfall.css` modules, add `"types": ["starfallcss/client"]` to `tsconfig.json` (or `/// <reference types="starfallcss/client" />` in a `.d.ts` file). For Next.js, Nuxt, Astro, or Webpack, add `starfallPostcss({ dts: true })` from `starfallcss/postcss` and place `@import "starfall.css";` (or `@starfall;`) in your global stylesheet. For esbuild pipelines, Electron apps, or webviews, use `starfallEsbuild()` from `starfallcss/esbuild` (supporting both `.css` outputs and `?raw` / `?inline` CSS string imports with zero extra dependencies). Inside any `.sf.css` file, split templates across separate files using `@import "./tokens.sf.css";` or extensionless `@import "./components/buttons";` (or load external files in zero-build HTML via `<link rel="starfall" href="./styles.sf.css" />`).

### Standalone CLI (`init`, `build`, `check`, `audit`, `find`, `refactor`, `impact`, `context`, `types`, `format`, `explain`, `schema`, `migrate`, `contrast`, `verify`, `lsp`)

```bash
# 1. Scaffold a starter starfall.sf.css file (or add --symfony / --twig for full Symfony AssetMapper + Twig macros)
npx starfall init
npx starfall init --symfony

# 2. Zero-flag build, watch, CI freshness check, bundle budgets, minification, precision source maps, and tree-shaking
npx starfall build --types src/starfall-env.d.ts
npx starfall build --minify --sourcemap --tree-shake --focus-reset --max-gzip-kb 15 --max-utility-pct 35
npx starfall build --sourcemap=inline
npx starfall build --check
npx starfall build --watch

# 3. Generate and CI-check strict TypeScript types (zero `any`, including interfaces & abstract subclasses)
npx starfall types --out src/starfall-types.d.ts
npx starfall types --out src/starfall-types.d.ts --check

# 4. Format, validate (JSON or SARIF v2.1.0), DRY/budget/selector audit, search, refactor, inspect, migrate, or verify
npx starfall format
npx starfall format --check --json
npx starfall format --diff
npx starfall check --strict --json
npx starfall check --strict --sarif
npx starfall check --fix --json
npx starfall audit --duplicates --fuzzy --markup-duplicates --tokens --z-index --unused-selectors --budget --json
npx starfall audit --fuzzy --limit 10 --json
npx starfall audit --tokens --exact-only --token-categories space,radius,text --json
npx starfall audit --tokens --fix
npx starfall find "hstack gap:2 middle" --json
npx starfall refactor rename template old-card new-card --write
npx starfall refactor rename interface old-row new-row --write
npx starfall impact ui-card --json
npx starfall context --files src/Card.tsx --compact
npx starfall schema --json
npx starfall explain "ui-btn primary | px:8 hover:lift" --computed --json
npx starfall explain --at src/Card.tsx:42 --computed --json
npx starfall migrate src --json
npx starfall migrate --css legacy.css --write
npx starfall contrast --theme --json
npx starfall verify --themes light,dark --dirs ltr,rtl --json
npx starfall lsp
```

### Editor Tooling (LSP)

StarfallCSS includes a zero-dependency JSON-RPC 2.0 Language Server (`npx starfall lsp`) providing live inline diagnostics, context-aware autocomplete, hover documentation, go-to-definition, and format-on-save across `.sf.css` / `.sf` files and `data-sf="..."` attributes for any LSP-compatible editor (VS Code support is maintained separately in [OpenCSS-VSCode](https://github.com/WilliamSmithEdward/OpenCSS-VSCode)).

### ESLint, Prettier, Stylelint & Starfall Formatter

ESLint and Prettier work out of the box on HTML, JSX/TSX, Vue, Svelte, Astro, and JS/TS files (`data-sf` is a standard HTML5 `data-*` attribute). For `.sf.css` / `.sf` template files, ignore `*.sf.css`, `*.sf`, and generated `starfall-env.d.ts` in `.prettierignore`, Stylelint `ignoreFiles`, and ESLint `ignores`, then format templates with `npx starfall format` (`npx starfall format --check` in CI, with automatic AST and comment safety verification) and lint them with `npx starfall check --strict`.

### Static `0.0 KB` Build vs. `~2 KB` Micro-Runtime Boundary

| Capability | Static Build (`0.0 KB` JS) | Optional Micro-Runtime (`~2 KB` JS) |
| --- | --- | --- |
| `@template`, `extends`, `@block`, `@parent`, `@macro` | Yes (compiled CSS) | Yes (zero-build `<script>`) |
| Compound `@slot` (`data-sf="@item"`) & variant-scoped slots | Yes (native `@scope`) | Yes |
| `fluid()`, `alpha()`, `elevation()`, `glow()` pipe filters | Yes (`clamp()` & `oklab`) | Yes |
| Headless UI states (`open:`, `checked:`, `aria-*`) & `@vars` | Yes (pure CSS) | Yes |
| Arbitrary CMS / DB utility tokens unknown at build time | Pre-scanned only | Synthesized on demand |

### Programmatic Compiler API

```ts
import {
  auditThemeContrastFromAst,
  compileStarfall,
  compileStarfallAst,
  generateTypesFromAst,
  parseStarfall,
} from 'starfallcss';

// One-shot compile
const result = compileStarfall(sfTemplateSource, {
  content: [htmlSource],
  attribute: 'data-sf', // configurable (e.g. 'sf')
});

// Single-parse AST reuse (compile + typegen + WCAG contrast audit without re-parsing)
const ast = parseStarfall(sfTemplateSource);
const compiled = compileStarfallAst(ast, { content: [htmlSource] });
const types = generateTypesFromAst(ast);
const contrast = auditThemeContrastFromAst(ast);

console.log(result.css, compiled.emittedTemplates, types.schema.length, contrast.ok);
```

---

## Running Locally & Building the Demo Site

```bash
# Run unit tests
npm test

# Start the interactive demo & playground dev server
npm run dev

# Build both the library (dist-lib/) and GitHub-Pages-ready static demo site (dist/)
npm run build

# Preview the built static demo site locally
npm run preview
```

The static demo build outputs to `dist/` with relative asset paths (`base: './'`), `.nojekyll`, and a GitHub Pages workflow at `.github/workflows/deploy-pages.yml`.

Live demo: https://williamsmithedward.github.io/StarfallCSS/

---

## AI Coding Agent Adoption

Using Claude Code, Codex, Antigravity, Cursor, Windsurf, or Copilot? Point your agent to [AgentImplementation.md](./AgentImplementation.md) (or copy its drop-in `AGENTS.md` / `CLAUDE.md` section) for the complete grammar, canonical token table, layer-safe escape-hatch ladder (`key:[val]`, `[prop:val]`, `@layer sf.*`), multi-part & theme-aware motion blueprints, WCAG 2.1 AA contrast invariants, and `npx starfall check --json` self-verification loop.

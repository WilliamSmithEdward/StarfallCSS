# StarfallCSS: Agent Implementation Guide

This specification is written specifically for AI coding agents (Antigravity, Claude Code, Codex, Cursor, Windsurf, Copilot, Cline) adopting, authoring, or migrating projects with **StarfallCSS**. It provides the complete grammar, token vocabulary, WCAG contrast invariants, and self-verification commands needed for zero-shot accuracy.

---

## 1. Core Mental Model & Invariants

1. **Single HTML5 Attribute (`data-sf`):** Every styled element uses one attribute (`data-sf="..."`) instead of utility class soup. Visual pipes (`|`) separate concerns for readability and are ignored by the selector engine:
   ```html
   <button data-sf="ui-btn primary lg | w:full @md:(w:auto px:8) | hover:(lift ring:accent)">
     Deploy Release
   </button>
   ```
2. **Twig Inheritance for CSS (`.sf.css`):** Reusable components live in `.sf.css` files using `@template`, `extends`, named `@block` overrides, `@parent;`, `@slot`, `@variant`, `@state`, `@vars`, and `|` pipe filters.
3. **Deterministic 8-Tier `@layer` Cascade (No `tailwind-merge`):** Compiled CSS always declares:
   ```css
   @layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;
   ```
   Inline utilities (`pad:8`) always override template/variant defaults (`pad:4`), state/responsive modifiers (`hover:...`, `@md:...`) override utilities, and `!` tokens (`!pad:0`) route to `sf.overrides` without CSS `!important` wars.
4. **Zero Extra Dependencies:** Never install `clsx`, `classnames`, `class-variance-authority` (`cva`), or `tailwind-merge`. Use `sf()` and `sf.create()` from `starfallcss/helper`.
5. **Default `0.0 KB` Static Build Mode:** Vite, PostCSS, and CLI compile `.sf.css` and scanned markup into standard static CSS (`@layer`, `@scope`, `clamp()`, `color-mix(in oklab, ...)`). Only import `starfallcss/runtime` (`~2 KB`) for zero-build CDN HTML or arbitrary database/CMS utility strings unknown at build time.

---

## 2. Project Bootstrap Playbook (By Stack)

### A. Vite (React, Vue, Svelte, Solid, Preact, Lit, Vanilla TS/JS)

1. Install and scaffold starter templates:
   ```bash
   npm install starfallcss
   npx starfall init
   ```
2. Add the zero-config plugin to `vite.config.ts`:
   ```ts
   import { defineConfig } from 'vite';
   import { starfallVite } from 'starfallcss/vite';

   export default defineConfig({
     // Auto-discovers *.sf / *.sf.css, scans project markup, and emits starfall-env.d.ts:
     plugins: [starfallVite({ dts: 'src/starfall-env.d.ts' })],
   });
   ```
3. Import compiled styles once in the application entry (`src/main.tsx` or `src/main.ts`):
   ```ts
   import 'starfall.css';
   ```
   *(Alternatively, import a specific `.sf.css` file directly: `import './starfall.sf.css';`. For TypeScript projects importing `.sf.css`, `.sf`, `?raw`, `?inline`, or `starfall.css`, add `"types": ["starfallcss/client"]` to `tsconfig.json` or `/// <reference types="starfallcss/client" />` in a `.d.ts` file.)*

### B. Next.js / Astro / Remix / PostCSS

1. Add `starfallPostcss()` to `postcss.config.mjs`:
   ```js
   import { starfallPostcss } from 'starfallcss/postcss';

   export default {
     plugins: [starfallPostcss()],
   };
   ```
2. Place `@starfall;` inside your root stylesheet (`app/globals.css`).

### C. Server-First Stacks (Symfony / Twig / Stimulus / Turbo, Laravel Blade, Rails, Go/HTMX, Django)

Compile via CLI in build/watch scripts (for Symfony AssetMapper, output directly into `assets/styles/starfall.css`; for Webpack Encore use `starfallPostcss()`, and for `pentatrion/vite-bundle` use `starfallVite()`):
```bash
npx starfall init
npx starfall build -t assets/styles/app.sf.css -c templates -c src -c assets -o assets/styles/starfall.css
```
- **Twig & PHP Scanning:** `.twig` and `.php` files are scanned automatically (ignoring `vendor/` and `var/`), including Twig `{{ ... }}`, shorthand ternaries (`{{ active ? 'primary' }}`), `{% if ... %}` blocks, `{# ... #}` comments, Symfony UX Twig Component hashes (`attributes.defaults({ 'data-sf': 'ui-card' })`), Twig `form_widget(..., { attr: { 'data-sf': 'ui-input' } })`, and PHP FormBuilder arrays (`['attr' => ['data-sf' => 'ui-input | w:full']]`).
- **Stimulus & Turbo:** `data-sf` never collides with `data-controller`, `data-action`, or `data-*-target`. Call `sf.toggle()`, `sf.set()`, or `sf.dialog()` inside Stimulus controllers (cleaning up handles in `disconnect()`). `sf.toast()` marks toast stacks with `data-turbo-temporary`, and `sf.dialog()` / `sf.tooltip()` automatically dismiss open overlays on `turbo:before-cache`.

### D. Zero-Build Single-File or Multi-File HTML / Prototypes

```html
<!-- Self-contained IIFE script: supports data-ui, data-primary, data-accent, data-theme, data-src, and <link rel="starfall"> -->
<script
  src="https://unpkg.com/starfallcss"
  data-ui
  data-primary="#10b981"
  data-theme="dark"
></script>
```

---

## 3. Complete `.sf.css` Grammar & Directives

```css
// 1. Built-in starter kit & relative local file imports
@import "starfall:ui";
@import "./tokens.sf.css";

// 2. Theme tokens (1-line seed auto-derives WCAG AA Light & Dark brand + on-brand tokens)
@theme {
  $color.primary: #10b981;
  $radius.xl: 1.25rem;
}

@theme dark {
  // Optional dark-only token overrides
  $color.accent: #38bdf8;
}

// 3. Parameterized rule macro
@macro soft-ring(hue: $color.primary) {
  box-shadow: 0 0 0 2px ($hue | alpha(40%));
}

// 4. Horizontal trait template
@template focusable {
  &:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: 2px;
  }
}

// 5. Base template with parameters, reactive @vars, @blocks, @slots, @variants, and @states
@template panel(pad: 6, radius: 2xl) {
  @use focusable;

  @vars {
    $tint: $color.primary;
    $mx; // bare reactive var declaration (indexed in .d.ts without emitting an empty initial rule)
  }

  @block layout {
    @apply col gap:4;
    padding: $space(pad);

    // Unified responsive & container blocks inside templates:
    @md {
      @apply hstack between;
    }
    @cq-md {
      @apply gap:6;
    }
  }

  @block surface {
    background: $color.surface;
    border: 1px solid $tint | alpha(36%);
    border-radius: $radius(radius);
    box-shadow: $tint | elevation(md);

    @dark {
      background: $color.surface | alpha(88%);
    }
  }

  // Donut-scoped child slots (@scope prevents leaking into nested components):
  // - Standard HTML tags (header, footer, th, td, summary) match `<header>` AND `data-sf="@header"`
  // - Custom slot names (item, label, chevron) match `data-sf="@item"`
  @slot header {
    @apply hstack between pb:3 border-b;
  }

  @slot label {
    @apply text:sm semibold truncate;
    // Complex @slots can expose their own named @blocks for surgical multi-tier overrides:
    @block typography {
      font-family: $font.sans;
    }
  }

  @slot chevron {
    @apply mono text:xs transition;
  }

  // Scoped variant (matches `data-sf="panel compact"`); can restyle inner @slots!
  @variant compact {
    padding: $space.3;

    @slot label {
      @apply text:xs;
    }
  }

  // Zero-JS CSS compound variant (matches when BOTH `outline` AND `compact` are present)
  @variant outline + compact {
    background: transparent;
    border-color: $color.primary;
  }

  // Grouped variants (matches `data-sf="panel subtle"` or `data-sf="panel tone:subtle"`)
  @variant tone {
    subtle {
      background: $color.surface-2;
    }
  }

  // Optional zero-JS default variant(s): spliced into sf.templates/sf.slots so explicit sf.variants override cleanly
  @default tone:subtle;

  // Auto-mapped interactive/ARIA/Headless-UI states; can also restyle inner @slots!
  @state open {
    border-color: $color.accent | alpha(50%);

    @slot chevron {
      transform: rotate(180deg);
    }
  }

  @state hover {
    @include soft-ring($tint);
  }
}

// 6. Twig-style inheritance: override one @block, keep everything else (also supports comma traits: `extends panel, focusable`)
@template glass-panel extends panel {
  @block surface {
    @parent; // keeps parent surface declarations, then overrides/appends below
    background: $color.surface | alpha(72%);
    backdrop-filter: blur(16px);
  }
}
```

### Supported `@state` Names

| `@state` Name | Compiled CSS Selector Match |
| --- | --- |
| `hover` / `active` / `focus` / `focus-within` | `:hover`, `:active`, `:focus-visible`, `:focus-within` |
| `disabled` | `:is(:disabled, [aria-disabled="true"], [data-disabled])` |
| `busy` / `loading` | `[aria-busy="true"]` (and `[data-loading="true"]` for `loading`) |
| `open` | `:is([open], :popover-open, [aria-expanded="true"], [data-state="open"], [data-open="true"])` |
| `closed` | `:is([aria-expanded="false"], [data-state="closed"])` |
| `selected` | `:is([aria-selected="true"], [data-selected="true"], [data-state="active"])` |
| `pressed` | `:is([aria-pressed="true"], [data-pressed="true"])` (WAI-ARIA toggle buttons) |
| `checked` | `:is(:checked, [aria-checked="true"], [data-state="checked"])` |
| `current` | `:is([aria-current="page"], [aria-current="true"], [data-active="true"])` |
| `invalid` | `:is(:invalid, [aria-invalid="true"], [data-invalid])` |
| `has-checked` / `has-focus` / `has-invalid` / `has-open` | Relational `:has(...)` parent matching when a child input/disclosure is checked, focused, invalid, or open |
| `first` / `last` / `odd` / `even` / `empty` / `placeholder` | `:first-child`, `:last-child`, `:nth-child(odd/even)`, `:empty`, `::placeholder` |
| `not-*` (e.g. `not-disabled`, `not-last`, `not-open`) | Negates any state above via `:not(...)` (works inline as `not-last:border-b` and in `.sf.css` `@state not-disabled`) |

### Supported Pipe Filters (`|`) in `.sf.css` Declarations

| Expression | Output / Behavior |
| --- | --- |
| `$color.primary \| alpha(16%)` | `color-mix(in oklab, var(--sf-color-primary) 16%, transparent)` |
| `$color.primary \| lighten(15%)` | `color-mix(in oklab, var(--sf-color-primary), white 15%)` |
| `$color.primary \| darken(15%)` | `color-mix(in oklab, var(--sf-color-primary), black 15%)` |
| `$color.primary \| mix($color.accent, 40%)` | `color-mix(in oklab, var(--sf-color-primary), var(--sf-color-accent) 40%)` |
| `$space.4 \| scale(1.5)` / `div(2)` / `add(4px)` / `sub(2px)` | `calc(...)` arithmetic on spacing/sizing/duration tokens |
| `$w \| add(1.5rem) \| clamp(16rem, 42vw)` / `min(100%)` / `max(12rem)` | Bounded layout geometry without nested `clamp(min, calc(...), max)` parentheses |
| `210px \| fluid(270px) \| autofit` (`autofill`) | `repeat(auto-fit, minmax(min(100%, clamp(...)), 1fr))` intrinsic responsive grid tracks |
| `160ms \| scale($speed) \| ease(spring) \| delay(20ms) \| for(transform, opacity)` | Multi-property CSS `transition` choreography (`spring`, `snappy`, `bounce`, `out`, `in-out`, `linear`) |
| `12px \| fluid(20px) \| blur \| saturate(165%) \| contrast(104%)` | Chainable optical `filter` / `backdrop-filter` pipeline (`blur`, `saturate`, `contrast`, `brightness`) |
| `$brand.cta \| fallback(#6366f1)` | `var(--sf-brand-cta, #6366f1)` |
| `$text.base \| fluid($text.3xl)` | Viewport-interpolated `clamp(min, calc(... + ...vw), max)` (default `360px` to `1280px`) |
| `$color.primary \| elevation(sm\|md\|lg\|xl) \| bevel(white, 10%)` | Multi-layer oklab `box-shadow` with optional specular top bevel and `ring(color, pct)` |
| `$color.accent \| glow(24px, 40%)` | Oklab ambient `box-shadow` (`0 0 24px -4px ...`) |
| `$color.accent \| drop-shadow(12px, 40%)` | Oklab `drop-shadow(...)` for CSS `filter:` |
| `$space.0 \| important` | Appends `!important` when integrating over third-party styles |

> **The 3-Pipe Readability Rule:** Keep individual pipe expressions to 2-4 stages. When building richer pipelines, bind intermediate values in `@vars` (e.g. `@vars { $track: 210px | fluid(270px); }` -> `grid-template-columns: $track | autofit;`) so declarations never degenerate into dense one-liners.

---

## 4. WCAG 2.1 AA Contrast Rules for Agents (Mandatory)

A single hex color cannot mathematically satisfy `>= 4.5:1` contrast both as foreground accent text on a dark `#0d1426` card AND as a solid button fill behind light `#eef2ff` ink. StarfallCSS solves this with paired semantic tokens:

1. **Foreground text, links, outlines, and translucent tint badges:** Use `color.primary` (`text:primary`, `border:primary/40`, `bg:primary/15`).
2. **Solid CTA buttons and solid badges:** Always use `color.brand` + `color.on-brand` (`bg:brand text:on-brand`, or `ui-btn primary`). Never pair `bg:primary` with `text:white` in dark mode.
3. **Body copy hierarchy:** Use `text:fg` (primary text), `text:muted` (secondary copy), and `text:subtle` (captions/metadata). All three are pre-audited to `>= 4.5:1` against `bg`, `surface`, and `surface-2` in both Light and Dark themes.
4. **Shadow-DOM subtrees:** If mounting isolated Shadow-DOM previews, set `data-theme="dark"` or `data-theme="light"` on the Shadow Host element and sync it when the document theme changes.

---

## 5. Canonical Inline `data-sf` Utility Reference

All tokens below work inside `data-sf="..."`, `sf(...)`, and `.sf.css` `@apply ...;`:

- **Flex & Stack:** `row`, `inline-row`, `col` (`stack`, `vstack`), `hstack` (row + vertical center), `wrap`, `nowrap`, `center` (`items:center`), `start`, `end`, `stretch`, `middle` (center both axes), `place-center`, `between`, `around`, `evenly`, `justify:end`, `self:auto|start|end|center|stretch|baseline`, `grow` (`flex-1`), `shrink:0`.
- **Grid & Container Queries:** `grid`, `subgrid` (`grid-template-rows: subgrid`), `cols:1..12`, `rows:1..12`, `order:first|last|1..12`, `cols:auto-fit`, `auto-grid` (`min(100%, 220px)` mobile-safe), `auto-grid:240px`, `span:2`, `span:full`, `row-span:3`, `container` (enables `@cq-xs:` `240px`, `@cq-sm:` `340px`, `@cq-md:` `480px`, `@cq-lg:` `640px`, `@cq-xl:` `800px`).
- **Spacing, Logical Properties & Fluid Spacing:** `pad:4` (`p:4`), `px:4`, `py:2.5`, `pt:4`, `pr:4`, `pb:4`, `pl:4`, `ps:4` (`padding-inline-start`), `pe:4` (`padding-inline-end`), `pbs:4`, `pbe:4`, `m:0`, `mx:auto`, `my:4`, `mt:2`, `-mt:2` (`mt:-2`), `mb:2`, `ms:4` (`margin-inline-start`), `me:4` (`margin-inline-end`), `mbs:2`, `mbe:2`, `gap:4`, `gap-x:4`, `gap-y:2`, `space-y:4`, `space-x:4`, `fluid-pad:4:8`, `fluid-px:4:12`, `fluid-py:8:20`, `fluid-gap:3:6`.
- **Sizing & Shapes:** `w:full`, `w:fit`, `w:1/2`, `w:64`, `w:dvw|svw|lvw`, `max-w:xs..7xl`, `max-w:prose`, `h:full`, `min-h:screen`, `min-h:dvh|svh|lvh`, `size:10` (`square:10`), `circle` / `circle:10` (`width` + `height` + `9999px` radius), `aspect:square`, `aspect:video`, `cover` (`object-fit: cover` + `100%`), `contain` (`fit:contain`).
- **Surfaces, Borders & Dividers:** `bg:bg`, `bg:surface`, `bg:surface-2`, `bg:surface-3`, `bg:brand`, `bg:primary/15`, CSS system colors (`canvas`, `canvas-text`, `button-face`, `button-text`, `button-border`, `highlight`, `highlight-text`, `link-text`, `gray-text`, `field`, `field-text`), `bg-gradient:brand|aurora`, 2-token oklab inline gradients (`from:primary/20`, `via:secondary/15`, `to:accent/10`, `gradient:to-r|to-br|radial`), `border`, `border:2` (`2px`), `border:2:primary/50`, `border-t`, `border-b`, `border-l`, `border-r`, `border-s` (`border-inline-start`), `border-e` (`border-inline-end`), `border-bs`, `border-be`, `border-inline`, `border-block`, `border-x`, `border-y`, `border-l:3:accent`, `border-s:3:accent`, `border:0`, `border:primary/40`, `divide-y`, `divide-x`, `rounded` (`lg`), `radius:none|xs|sm|md|lg|xl|2xl|3xl|full`, `radius-t:*`, `radius-b:*`, `radius-l:*`, `radius-r:*`, `radius-s:*` (`rounded-s:*`), `radius-e:*` (`rounded-e:*`), `pill`, `glass`, `ring`, `ring:4` (`4px`), `ring:3:accent/40`, `ring:0`, `ring:accent`, `shadow:xs|sm|md|lg|xl|2xl`, `glow`, `glow:accent`.
- **Typography:** `text:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl`, `fluid-text:lg:4xl`, `text:fg|muted|subtle|primary|accent|success|warning|danger|on-brand`, `text:start`, `text:end`, `bold`, `semibold`, `medium`, `font:extrabold`, `mono`, `sans`, `tabular-nums`, `balance` (`text-wrap: balance`), `pretty` (`text-wrap: pretty`), `leading:tight|snug|normal|relaxed`, `tracking:tighter|tight|wide|wider`, `align:left|center|right|start|end`, `uppercase`, `italic`, `no-underline`, `truncate`, `truncate:2` (`line-clamp:2`), `nowrap-text`, `gradient-text`, `gradient-text:brand`, `sr-only`.
- **Positioning & Interaction:** `relative`, `absolute`, `fixed`, `sticky`, `isolate` (`isolation: isolate`), `inset:0`, `inset-inline:0`, `inset-block:0`, `start:0` (`inset-inline-start`), `end:0` (`inset-inline-end`), `top:0`, `right:0`, `bottom:0`, `left:0`, `z:10..50`, `overflow:hidden|auto`, `overflow-x:auto`, `overflow-y:auto`, `scrollbar:none|thin`, `outline:none`, `outline:2:primary`, `outline-offset:2`, `accent:primary`, `caret:primary`, `resize:none|y|x`, `pointer` (`cursor:pointer`), `pointer:none`, `no-select`, `opacity:80`, `backdrop:md`.
- **Motion, Contrast, RTL/LTR, Print & Relational Choreography:** `transition`, `lift`, `press`, `animate:rise|fade|pop|float|pulse|spin|shimmer`, `delay:150`, `duration:200`, `stagger` (`65ms`), `stagger:75ms` (pure-CSS `:nth-child(2..12)` entrance delays on direct children), `collapse-rows` (`0fr`), `expand-rows` (`1fr`), `@motion-safe:...` (`motion-safe:...`), `@motion-reduce:...` (`motion-reduce:...`), `@forced-colors:...` (`forced-colors:...`), `@contrast-more:...` (`contrast-more:...`), `@rtl:...` (`rtl:...`), `@ltr:...` (`ltr:...`), `@print:...`, `not-*` negated states (`not-disabled:`, `not-last:`), `group` + `group-hover:...` / `group-open:...`, `peer` + `peer-invalid:...` / `peer-checked:...` / `peer-focus:...`.
- **Grouped Modifiers:** Bundle any breakpoint (`@sm:`, `@md:`, `@lg:`, `@xl:`, `@2xl:`), container (`@cq-md:`), theme (`@dark:`, `@light:`), state (`hover:`, `focus:`, `active:`, `disabled:`, `busy:`, `open:`, `closed:`, `selected:`, `pressed:`, `checked:`, `invalid:`), or top-layer override (`!`) prefix without repetition:
  ```html
  <div data-sf="ui-card | @md:(hstack between pad:8) hover:(lift border:primary/60 shadow:lg)">
  ```

---

## 5B. Controlled Escape Hatches & Layer-Safety Ladder

When a design requires an arbitrary value or raw CSS selector not covered by built-in tokens, climb this **5-rung ladder in order** so you never break the deterministic 8-tier `@layer` cascade:

| Rung | Mechanism | Example | Emitted `@layer` Tier | When to Use |
| --- | --- | --- | --- | --- |
| **1** | **Reactive `$var:value`** | `data-sf="panel \| $tint:#10b981"` | `sf.utilities` | Runtime/CMS colors, coordinates, or percentages consumed by `@vars` (`0 KB` extra CSS rules; 120fps `sf.set()` fast path). |
| **2** | **Parameterized template call** | `data-sf="ui-card(pad: 10, radius: 3xl)"` | `sf.templates` | One-off template parameter tweaks that must remain overrideable by inline utilities and responsive states. |
| **3** | **Cascade tier promotion (`!`)** | `data-sf="!pad:0 !radius:none"` | `sf.overrides` | Beating a `hover:` or `@md:` rule in `sf.states` cleanly without CSS `!important`. |
| **4** | **Arbitrary value (`key:[val]`) or property (`[prop:val]`)** | `data-sf="w:[calc(100%_-_2rem)] [mask-image:linear-gradient(black,transparent)]"` | `sf.utilities` (`sf.states` with `@md:`/`hover:`, `sf.overrides` with `!`) | Exact one-off CSS geometry, grid tracks (`cols:[220px_1fr_auto]`), `$token` math (`top:[calc($space.16_+_4px)]`), or uncommon CSS properties. |
| **5** | **Layer-safe raw CSS (`@layer sf.<tier>`)** | `@layer sf.reset { ... }` or `@layer sf.utilities { ... }` in `.sf.css` | Explicit `sf.<tier>` | Baseline element resets, custom pseudo-elements, or third-party child selectors that must stay inside the `@layer` graph. |

### Escape-Hatch Syntax & Layer Rules

1. **Underscores, Literal `\_`, and `$token` Expansion in `[...]`:**
   Inside both `key:[val]` and `[prop:val]`, unescaped `_` compiles to a space, escaped `\_` compiles to a literal underscore, and `$token` expands to `var(--sf-...)`:
   ```html
   <div
     data-sf="grid cols:[240px_minmax(0,1fr)] @lg:w:[calc(100%_-_3rem)] [border-color:$color.primary] [font-family:var(--brand\_display)] ![padding-inline:18px]"
   >
   ```
2. **Never Write Unlayered Reset/Utility Selectors in `.sf.css`:**
   In native CSS Cascade Layers, **any unlayered rule beats every `@layer` rule**—including `sf.utilities`, `sf.states`, and `sf.overrides` (`!`). Always wrap custom `.sf.css` rules in an explicit `@layer sf.<tier>` block (where `$token`s, `|` pipe filters, `@apply`, `@include`, `@dark`, and `@md` all compile normally):
   ```css
   @layer sf.reset {
     [data-sf*="grid"] > * {
       min-width: 0;
     }
   }

   @layer sf.utilities {
     .chart-tooltip {
       @apply px:3 py:2 radius:lg text:xs;
       background: $color.surface | alpha(88%);
       border: 1px solid $color.primary | alpha(35%);
     }
   }
   ```
   Reserve unlayered top-level CSS or the `$val | important` pipe filter strictly for overriding external third-party stylesheets outside your control.

---

## 6. Built-In `@import "starfall:ui";` Primitives

Always check `starfall:ui` before writing custom base components from scratch. Every template below can be used directly or extended via `@template my-card extends ui-card { @block surface { @parent; ... } }`:

| Template | Variants | `@slot` Targets | Notes |
| --- | --- | --- | --- |
| `ui-btn` | `primary`, `accent`, `ghost`, `outline`, `danger`, `xs`, `sm`, `lg`, `icon` | None | Built-in `hover`, `active`, `disabled`, and `aria-busy="true"` states |
| `ui-card(pad, radius)` | `glass`, `interactive` | `header`, `footer` | Exposes `layout`, `surface`, and `motion` blocks |
| `ui-spotlight` | Inherits `ui-card` | `header`, `footer` | Cursor-tracking oklab beam via `@vars { $mx; $my; }` + `sf.pointer(el)` |
| `ui-badge` | `primary`, `accent`, `success`, `warning`, `danger` | None | `nowrap-text shrink:0` pill chip |
| `ui-input` | None | None | Focus ring + automatic `aria-invalid="true"` danger state |
| `ui-select` | Inherits `ui-input` | None | Styled native `<select>` with custom chevron |
| `ui-textarea` | Inherits `ui-input` | None | Styled resizable `<textarea>` |
| `ui-checkbox` | None | None | Pure-CSS accessible checkbox with animated checkmark |
| `ui-table` | `striped`, `compact` | `th`, `td`, `tbody tr:hover td` | Donut-scoped table styling on `<table data-sf="ui-table">` (`0` bytes when unused) |
| `ui-progress` | `sm`, `lg`, `success`, `warning`, `danger` | `bar` | Reactive `@vars { $value: 50%; }` progress bar (`data-sf="ui-progress | $value:78%"`) |
| `ui-accordion` | None | `summary` / `trigger`, `chevron`, `panel` | Works on native `<details data-sf="ui-accordion">` with `0` JS, or `aria-expanded` |
| `ui-tabs` | None | `list`, `tab`, `panel` | Auto-highlights `@tab` when `aria-selected="true"` or `data-state="active"` |
| `ui-alert` | `success`, `warning`, `danger` | `icon`, `title`, `body` | Semantic status callout with tinted `@icon` |
| `ui-avatar` | `sm`, `lg`, `ring` | None | Circular monogram or avatar frame |
| `ui-switch` | None | None | Pure-CSS accessible toggle switch (`<input type="checkbox" role="switch" data-sf="ui-switch">`) |
| `ui-popover` | None | None | Native HTML5 `[popover]` card with smooth `@starting-style` entrance (`0` JS) |
| `ui-dialog` | `sm`, `lg`, `xl`, `full`, `drawer`, `sheet`, `glass`, `danger` | `header`, `body`, `footer` | Native `<dialog>` modal/drawer/sheet with scrollable `@body`, frosted `::backdrop`, `@state busy`, and `@starting-style` motion |
| `ui-toast-stack` | `top-right`, `top-center`, `bottom-center`, `bottom-left` | None | Fixed viewport toast stack container (default `bottom-right`; auto-extracted by `sf.toast()`) |
| `ui-toast` | `glass`, `primary`, `success`, `warning`, `danger` | `icon`, `title`, `body`, `action`, `close` | Stacked notification card with `@starting-style` entrance and smooth close transition |
| `ui-tooltip` | `bottom`, `left`, `right`, `tip-accent`, `rich` | None | Zero-JS hover/focus tooltip (`data-tooltip="..."`) plus programmatic `[data-tooltip-open="true"]` via `sf.tooltip()` |
| `ui-prose` | None | `h1..h4`, `p`, `ul`, `ol`, `a`, `blockquote`, `code` | Styles rendered Markdown/CMS content from one parent attribute |
| `ui-skeleton` | None | None | Animated `sf-shimmer` loading placeholder |
| `ui-kbd` | None | None | Keyboard shortcut keycap |

---

## 7. Ergonomic JS/TS Helpers (`starfallcss/helper`)

Import `sf`, `sfTemplate`, or `sfSlot` from `starfallcss/helper` (ships dual ESM `"import"` and CommonJS `"require"` entries, tree-shaken down to used symbols with zero runtime dependencies; works in ESM, `"module": "Bundler"`, `"module": "Node20"`, and CommonJS `"module": "Node16"` TypeScript projects):

```tsx
import { sf, type SfVariantProps } from 'starfallcss/helper';

// 1. Type-safe component recipe (replaces cva + clsx + tailwind-merge; accepts arrays, booleans, strings, or object maps)
export const buttonRecipe = sf.create('ui-btn', {
  variants: {
    tone: ['primary', 'accent', 'ghost', 'danger'],
    size: ['sm', 'lg'],
    pill: true,
    elevated: 'shadow:lg hover:lift',
  },
  defaults: { tone: 'primary', size: 'sm' },
  compound: [{ when: { tone: 'danger', pill: true }, apply: 'ring:danger' }],
});

export type ButtonProps = SfVariantProps<typeof buttonRecipe> & { fullWidth?: boolean };

export function Button({ tone, size, pill, fullWidth }: ButtonProps) {
  return (
    <button
      data-sf={buttonRecipe({ tone, size, pill }, { 'w:full': fullWidth }, 'hover:(lift)')}
    >
      Save
    </button>
  );
}

// 2. Conditional joins & reactive variable formatting
const attr = sf('ui-card | pad:6', { interactive: isClickable }, sf.vars({ tint: '#22d3ee' }));

// 3. Vanilla DOM / Web Components / HTMX in-place updates (120fps custom-property fast path)
sf.set(el, { featured: true, $mx: '180px' });
sf.toggle(el, 'collapsed');
const ui = sf.state(el, { glass: true, $pct: '75%' }); // mutating ui.glass updates DOM!

// 4. Live WCAG AA brand derivation & nested theme switching (with .reset())
const brand = sf.brand('#34d399', '#38bdf8', { mode: 'dark' }); // auto-derives accessible primary, accent, brand, on-brand
const theme = sf.theme({ color: { primary: '#10b981', accent: '#38bdf8' } }, { mode: 'dark' });

// 5. One-line physics, scroll, View Transitions, and stagger choreography
const pointer = sf.pointer(cardEl, { tilt: 14 });
const scroll = sf.scroll(progressBarEl, { mode: 'page', bindWidth: true });
const spring = sf.spring(el, { $rx: 0 }, { stiffness: 180, damping: 16, units: { $rx: 'deg' } });
await sf.morph(() => renderNextView());
sf.stagger('.bento-item', 'animate:rise', { stepMs: 65 });

// 6. One-line modals, pause-on-hover toasts, and event-driven tooltips (auto-extracted by build!)
const modal = sf.dialog(dialogEl);
const choice = await modal.open(); // resolves with dialog.returnValue
sf.toast({ title: 'Saved', tone: 'success', action: { label: 'Undo', onClick: undo } });
await sf.toast.promise(save(), { loading: 'Saving...', success: 'Saved!', error: 'Failed' });
sf.tooltip(copyBtn, 'Copied!', { duration: 1600, accent: true });
```

### Migrating Existing Tailwind Markup Programmatically or via CLI

When converting an existing Tailwind codebase, run `npx starfall migrate src --write` (dry-run without `--write`) or call `convertTailwindMarkup`, `fromTailwind`, and `tailwindToTemplate` from `starfallcss`:

```ts
import { convertTailwindMarkup, fromTailwind, tailwindToTemplate } from 'starfallcss';

// 1. Convert an entire HTML / JSX / Vue / Svelte / Twig file while keeping custom class hooks:
const fileRes = convertTailwindMarkup(
  `<button className="js-save inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white">Save</button>`
);
// fileRes.code -> `<button className="js-save" data-sf="inline-row center gap:2 | px:4 py:2 radius:lg bg:brand text:on-brand">Save</button>`

// 2. Or convert single class strings / generate @template blocks:
const inline = fromTailwind('flex items-center justify-between p-6 rounded-2xl bg-slate-900');
const tpl = tailwindToTemplate('header-bar', 'flex items-center justify-between px-6 py-4 border-b');
```

---

## 7B. Non-Trivial Composition Reference Blueprints

Use these three canonical patterns when architecting complex multi-part widgets, nested slot hierarchies, and theme-aware motion.

### Pattern 1: Multi-Part Compound Component + Slot-Level `@block` Inheritance + Typed JSX Recipe

When a component has 5+ sub-parts (command palettes, data grids, inspector shells), expose **slot-level `@block`s** (`@block spacing`, `@block typography`) inside complex `@slot`s so subclasses can surgically customize one concern without rewriting sibling rules, and pair it with `sf.create()` in JSX/TSX:

```css
/* command-palette.sf.css */
@template command-palette {
  @vars {
    $row-motion: 150ms | ease(out);
  }

  @block frame {
    @apply col overflow:hidden radius:2xl;
    border: 1px solid $color.border-strong;
    box-shadow: $color.primary | elevation(lg, 24%);
  }

  @block surface {
    background: $color.surface;
    color: $color.fg;
  }

  @slot search-bar {
    @apply hstack gap:2.5 px:4 py:3 border-b;
    background: $color.surface-2 | alpha(60%);
  }

  @slot input {
    @apply grow bg:transparent border:0 outline:none text:sm;
    color: $color.fg;
  }

  @slot group-label {
    @apply px:4 pt:2.5 pb:1 text:xs font:bold uppercase tracking:wider;
    color: $color.subtle;
  }

  @slot item {
    @apply hstack between gap:3 w:full radius:lg pointer select:none;
    background: transparent;
    transition: $row-motion | for(background-color, color);

    @block spacing {
      @apply px:3 py:2;
    }

    @block typography {
      font-size: $text.sm;
      color: $color.fg;
    }

    &:hover,
    &[aria-selected="true"] {
      background: $color.primary | alpha(14%);
    }
  }

  @slot shortcut {
    @apply inline-row middle px:1.5 py:0.5 radius:xs mono text:xs shrink:0;
    background: $color.surface-3;
    color: $color.muted;
  }

  // Parent variant restyles multiple inner @slots simultaneously:
  @variant dense {
    @slot search-bar { @apply px:3 py:2; }
    @slot item { @apply py:1.5 px:2.5 text:xs; }
  }

  @state busy {
    opacity: 0.65;
    pointer-events: none;
  }
}

// Subclass overrides ONLY surface glass + @slot item typography, inheriting all 5 slots & @block spacing!
@template telemetry-palette extends command-palette {
  @block surface {
    @parent;
    background: $color.surface | alpha(82%);
    backdrop-filter: 14px | fluid(20px) | blur | saturate(160%);
  }

  @slot item {
    @block typography {
      font-family: $font.mono;
      font-size: $text.xs;
      font-variant-numeric: tabular-nums;
    }
  }
}
```

```tsx
// CommandPalette.tsx
import type { ReactNode } from 'react';
import { sf, type SfVariantProps } from 'starfallcss/helper';

const paletteRecipe = sf.create('telemetry-palette', {
  variants: {
    dense: true,
  },
});

export type CommandPaletteProps = SfVariantProps<typeof paletteRecipe> & {
  busy?: boolean;
  sf?: string;
  children: ReactNode;
};

export function CommandPalette({ dense, busy, sf: overrides, children }: CommandPaletteProps) {
  return (
    <div role="listbox" aria-busy={busy || undefined} data-sf={paletteRecipe({ dense }, overrides)}>
      {children}
    </div>
  );
}

export function CommandItem({
  label,
  hotkey,
  selected,
  sf: overrides,
}: {
  label: string;
  hotkey?: string;
  selected?: boolean;
  sf?: string;
}) {
  return (
    <button type="button" role="option" aria-selected={selected} data-sf={sf('@item', overrides)}>
      <span data-sf="truncate">{label}</span>
      {hotkey && <kbd data-sf="@shortcut">{hotkey}</kbd>}
    </button>
  );
}
```

### Pattern 2: Nested Slots, Cross-Component Boundaries & Recursive Donut `@scope`

Keep two structural rules in mind whenever slots nest in the DOM:

1. **DOM-nested slots are declared as flat sibling `@slot`s in `.sf.css`:** Never write `@slot header { @slot actions { ... } }` (rejected with `SF_NESTED_SLOT`). Declare `@slot header` and `@slot actions` side-by-side inside `@template`, then nest the HTML elements freely.
2. **Same-template recursion vs. cross-component children:**
   - `@slot` compiles to `@scope ([data-sf~="tree-node"]) to ([data-sf~="tree-node"])` inside `@layer sf.slots`. Recursive instances of the **same** template (such as nested `tree-node` folders or threaded comments) stop outer slot rules automatically at the inner `tree-node` boundary.
   - Because `@layer sf.slots` sits *above* `@layer sf.templates`, avoid overly broad bare HTML tag slots (like `@slot span` or `@slot button`) on outer container shells—use explicit named `@slot` roles (`@slot row`, `@slot actions`, `@slot meta` matched via `data-sf="@row"`) so embedded child components (`status-chip`, `ui-btn`) keep their `@template` base styles untouched:

```css
@template tree-node {
  @apply col;

  // Flat sibling @slots in .sf.css, even though @badge and @chevron sit inside @row in HTML:
  @slot row {
    @apply hstack between gap:2 px:2.5 py:1.5 radius:lg text:sm pointer;
    color: $color.fg;
    &:hover {
      background: $color.surface-2;
    }
  }

  @slot chevron {
    @apply mono text:xs transition;
    color: $color.muted;
  }

  @slot children {
    @apply col gap:0.5 pl:4 ml:2.5;
    border-left: 1px solid $color.border;
  }

  // Only rotates THIS tree-node's @chevron; donut @scope halts before nested child tree-nodes!
  @state open {
    @slot chevron {
      transform: rotate(90deg);
      color: $color.primary;
    }
  }
}

@template status-chip {
  @apply inline-row center px:2 py:0.5 pill text:xs font:semibold;
  background: $color.success | alpha(15%);
  color: $color.success;
}
```

```html
<!-- Outer node is open (@chevron rotated 90deg); inner recursive node stays closed (@chevron 0deg) -->
<div data-sf="tree-node" aria-expanded="true">
  <div data-sf="@row">
    <span data-sf="hstack gap:2">
      <span data-sf="@chevron">&gt;</span>
      <span>edge-cluster-us</span>
    </span>
    <!-- Independent child @template inside @row: unaffected by parent @slots -->
    <span data-sf="status-chip">Healthy</span>
  </div>

  <div data-sf="@children">
    <div data-sf="tree-node" aria-expanded="false">
      <div data-sf="@row">
        <span data-sf="hstack gap:2">
          <span data-sf="@chevron">&gt;</span>
          <span>worker-01</span>
        </span>
      </div>
    </div>
  </div>
</div>
```

### Pattern 3: Theme-Aware & Reduced-Motion-Safe Choreography

Light and Dark surfaces require different optical treatments during motion: Light Mode relies on crisp border contrast and soft cast shadows, while Dark Mode benefits from translucent `oklab` ambient glow and top-edge specular bevels. Combine `@vars` (following the 3-Pipe Rule), `@dark`, `@starting`, and `@motion-reduce` in one template:

```css
@template interactive-callout {
  // 3-Pipe Rule: bind named choreography & spotlight tokens in @vars
  @vars {
    $mx: 50%;
    $my: 50%;
    $enter-motion: 220ms | ease(spring);
    $hover-motion: 180ms | ease(out);
  }

  @block layout {
    @apply relative col gap:3 p:5 radius:2xl overflow:hidden;
  }

  @block surface {
    background:
      radial-gradient(240px circle at $mx $my, ($color.primary | alpha(9%)), transparent 72%),
      $color.surface;
    border: 1px solid $color.border-strong;
    box-shadow: $shadow.sm;

    // Dark theme boosts spotlight luminosity and adds a subtle specular top bevel
    @dark {
      background:
        radial-gradient(260px circle at $mx $my, ($color.accent | alpha(18%)), transparent 72%),
        ($color.surface | alpha(86%));
      border-color: $color.primary | alpha(34%);
      box-shadow: $color.primary | elevation(md, 22%) | bevel(white, 8%);
    }
  }

  @block motion {
    opacity: 1;
    transform: translateY(0) scale(1);
    transition: $hover-motion | for(transform, border-color, box-shadow, opacity);

    @starting {
      opacity: 0;
      transform: translateY(8px) scale(0.98);
      transition: $enter-motion | for(transform, opacity);
    }

    // Mandatory accessibility guard: instant state changes when prefers-reduced-motion is active
    @motion-reduce {
      transition: none;
      transform: none;
    }
  }

  @state hover {
    transform: translateY(-2px);
    border-color: $color.primary | alpha(55%);
    box-shadow: $shadow.lg;

    @dark {
      border-color: $color.accent | alpha(60%);
      box-shadow: $color.accent | elevation(lg, 30%) | bevel(white, 12%);
    }

    @motion-reduce {
      transform: none;
    }
  }
}
```

---

## 8. Mobile, Tablet & iOS Safari Engineering Rules

When building responsive apps or demo pages with StarfallCSS, apply these rules by default to prevent horizontal scroll, tablet card bleeds, and iOS Safari glitches:

1. **Prevent CSS Grid Track Blowouts (Inside `@layer sf.reset`):** CSS Grid items default to `min-width: auto`, allowing long `<code>` strings or scrollable tab bars to push a grid column wider than `390px`. Always guard grid children inside `@layer sf.reset` so inline utilities like `min-w:64` can still override them cleanly:
   ```css
   @layer sf.reset {
     html, body {
       overflow-x: clip;
       overscroll-behavior-x: none;
       scroll-padding-top: 72px;
     }
     [data-sf*="grid"] > * { min-width: 0; }
   }
   ```
   Give custom card/panel templates `min-width: 0; max-width: 100%;` and wrap flex header rows (`row wrap between center gap:2`) on code windows and cards.
2. **Make Badges Shrinkable Inside Narrow Headers:** `ui-badge` ships with `nowrap-text shrink:0`. When placing a badge next to a heading inside a card, use `row wrap @sm:nowrap between center gap:2 min-w:0` on the header row and add `!shrink:1 min-w:0 max-w:full truncate` on the badge (and keep dynamic badge labels uniform in length so cycling states never shifts card height).
3. **Avoid 3-Column Button Cards at `@md` (`768px`):** On iPad Portrait (`768px`), `@md:cols:3` narrows each card to ~`210px`, causing action buttons and controls to bleed past card borders. Use `cols:1 @lg:cols:3` (or `cols:1 @md:cols:2 @lg:cols:3`) for control-heavy cards.
4. **Compact Mobile Top Navigation (`< 640px`):** Hide decorative version pills (`hidden @sm:inline-row`) and desktop shortcut keycaps (`hidden @sm:inline-block`) below `@sm`, and use `px:3 @md:px:6` on the header container so primary actions fit inside `360px` to `390px` phones without clipping.
5. **iOS Safari Fixed Headers & Full-Viewport Canvases:**
   - Prefer `fixed top:0 left:0 right:0` + `transform: translateZ(0)` (paired with matching `padding-top` on the main shell and `scroll-padding-top` on `html`) over `sticky top:0` so the top bar stays locked during iOS rubber-band overscroll.
   - Use `height: 100vh; height: 100lvh;` on full-viewport fixed backgrounds/canvases and ignore same-width vertical-only `resize` events (`< 160px` delta) so collapsing the iOS address bar never clears or flickers `<canvas>` buffers.
6. **Touch-Friendly Springs (`sf.pointer()`):** Never put `touch-action: none` on large hero cards (it traps vertical page scrolling on iOS). `sf.pointer()` automatically listens to `pointerdown` and ignores synthetic touch `pointerleave`, so tapping anywhere on mobile smoothly launches the spring aurora without fighting scroll.

---

## 9. Symfony, Hotwire, Stimulus & Server-Rendered Framework Integration

StarfallCSS is designed to work cleanly alongside server-rendered HTML, hypermedia, and progressive-enhancement stacks (Symfony, Laravel, Rails, HTMX) because all compiled styling is standard native CSS targeting a single `data-sf` attribute with zero client-side framework lock-in.

### A. Symfony Asset Pipelines

`starfall build`, `starfall check`, `starfall format`, `starfall refactor`, `--watch`, and the LSP automatically skip `vendor/` (including ImportMap `assets/vendor/`), `var/`, `storage/`, `tmp/`, `log/`, and published output trees (`public/assets/`, `public/build/`, `public/bundles/`), so scanning from the project root never crawls Composer dependencies, compiled Twig cache files, or fingerprinted published assets.

- **Symfony AssetMapper (`assets/` -> `public/assets/`, Zero Node Bundler in Browser):**
  Scaffold the recommended layout (`starfall.config.json`, `styles/app.sf.css`, and `templates/_starfall.html.twig` merge macros) in one command:
  ```bash
  npx starfall init --symfony
  # Or run manually:
  npx starfall build styles/app.sf.css --scan templates,assets,src -o assets/styles/starfall.built.css
  # During local dev (skips unchanged writes and updates atomically so AssetMapper never sees truncated CSS):
  npx starfall build styles/app.sf.css --scan templates,assets,src -o assets/styles/starfall.built.css --watch
  ```
  Then import `./styles/starfall.built.css` in `assets/app.js` (or link it with `asset('styles/starfall.built.css')` in `base.html.twig`). If a `.sf.css` file is placed inside `assets/` while `config/packages/asset_mapper.yaml` lacks an `excluded_patterns` entry for `.sf.css`, `starfall check` and `starfall build` emit `SF_SYMFONY_ASSETMAPPER_EXPOSED_TEMPLATE` before `bin/console asset-map:compile` can fail.
  - **If you prefer keeping `.sf.css` files inside `assets/`:** exclude raw templates and maps in `config/packages/asset_mapper.yaml` so Symfony's `CssAssetCompiler` does not try to resolve `@import "starfall:ui";` or publish raw source files into `public/assets/`:
    ```yaml
    framework:
      asset_mapper:
        paths:
          - assets/
        excluded_patterns:
          - '*/**/*.sf.css'
          - '*/**/*.sf'
          - '*/**/*.css.map'
    ```
  - **Source maps & ImportMap:** Under AssetMapper, use `--source-map=inline` in dev and omit `--source-map` in prod (`CssAssetCompiler` rewrites `url()` and `@import`, not `sourceMappingURL`). Both `starfallcss/helper` and `starfallcss/runtime` are zero-dependency browser ESM (`php bin/console importmap:require starfallcss/helper`).
- **Pentatrion Vite Bundle (`symfony/ux` + Vite):**
  Register `starfallVite()` in `vite.config.ts` and scan `templates/`, `assets/`, and `src/`:
  ```ts
  import { starfallVite } from 'starfallcss/vite';
  export default defineConfig({
    plugins: [symfonyPlugin(), starfallVite({ scanDirs: ['templates', 'assets', 'src'] })],
  });
  ```
  Import `import 'starfall.css';` once in `assets/app.js`.
- **Webpack Encore:**
  Enable `Encore.enablePostCssLoader()` in `webpack.config.js`, set `"content": ["templates", "assets", "src"]` in `starfall.config.json`, and add `starfallPostcss()` to `postcss.config.js`.

### B. Twig Templates & Symfony UX Twig Components

The static extractor, `starfall check`, `starfall migrate`, `starfall explain --at`, `starfall refactor rename`, and the LSP handle Twig syntax directly:

- `{% if ... %} ... {% elseif ... %} ... {% else %} ... {% endif %}` control tags, `{# ... #}` comments, and Symfony attribute helpers (`attributes.render('data-sf')`, `|join(' ')`, `|split(',')`) inside `data-sf="..."` are handled cleanly without false-positive token warnings, while `|default('...')`, `|merge([...])`, and `{{ ... }}` ternary branches are extracted.
- Same-file `{% set var = ... %}` bindings and Twig hash lookup maps (`{% set tone = { draft: 'ghost', live: 'success' }[status] ?? 'ghost' %}`) are statically resolved for both tree-shaking and `starfall check`.
- Use the scaffolded `_starfall.html.twig` macros (`sf.attrs(attributes, 'ui-card | pad:6', { elevated: featured })` or `sf.merge(...)`) in Symfony UX Twig Components so caller `data-sf` attributes merge cleanly instead of overwriting component defaults via `attributes.defaults(...)`.
- `class="{{ html_classes('card', { active: isActive }) }}"` keys are recognized by `lint.unusedCssSelectors`, `starfall migrate` converts static Tailwind tokens inside Twig `class="..."` / keyed `'class'` hashes while preserving `{{ ... }}` / `{% ... %}` expressions, and LSP completion/hover/go-to-definition work inside `data-sf`, `data-sf-slot`, `'data-sf-slot'`, and `sf.attrs(...)`.
- Colon-namespaced UX Twig Component tags (`<twig:Button>`, `<twig:Alert:Banner>`, `<live:SearchBox>`) are recognized by host-tag accessibility checks.

```twig
{% import '_starfall.html.twig' as sf %}
{% set badgeTone = { draft: 'ghost', published: 'success', archived: 'danger' }[status] ?? 'ghost' %}

{# Safe Twig Component merging: preserves caller data-sf overrides alongside defaults #}
<article {{ sf.attrs(attributes, 'ui-card | pad:6', { elevated: featured }) }}>
  <span data-sf="ui-badge {{ badgeTone }}">{{ status }}</span>
  <twig:Button
    data-sf="ui-btn {% if user.role == 'admin' %}primary{% else %}ghost{% endif %} {{ isCompact ? 'sm' : 'lg' }} | hover:lift"
  >
    Save Changes
  </twig:Button>
</article>

{# Never interpolate dynamic token prefixes like bg:{{ tone }}; use static branches, lookup maps, or $var:value #}
<div data-sf="ui-card | $accent:{{ tenant.brandHex }}">...</div>
```

### C. Stimulus Controllers

Stimulus (`data-controller`, `data-action`, `data-*-target`, `data-*-value`) and StarfallCSS (`data-sf`, `data-sf-state`) occupy completely disjoint attribute namespaces.

- **Prefer state attributes over rewriting `data-sf` strings:** toggle `aria-expanded`, `data-sf-state="open"`, or use `sf.state(el, 'active', isActive)` so server-rendered `data-sf` recipes stay untouched.
- **Always clean up interactive handles in `disconnect()`:** `sf.pointer()`, `sf.scroll()`, `sf.spring()`, and `sf.tooltip()` return cleanup handles so Turbo navigations never leak listeners or animation loops:

```js
import { Controller } from '@hotwired/stimulus';
import { sf } from 'starfallcss/helper';

export default class extends Controller {
  connect() {
    this.pointer = sf.pointer(this.element, { stiffness: 120, damping: 18 });
  }

  toggle(event) {
    const next = this.element.getAttribute('aria-expanded') !== 'true';
    this.element.setAttribute('aria-expanded', String(next));
    sf.state(this.element, 'open', next);
  }

  disconnect() {
    this.pointer?.destroy();
  }
}
```

### D. Hotwire Turbo (Turbo Drive, Frames & Streams)

- **Static CSS needs zero re-initialization:** Because compiled StarfallCSS is native CSS, Turbo Drive page swaps, Turbo Frame lazy loads, and Turbo Stream inserts/morphs style immediately with `0 KB` JS overhead.
- **Runtime mode survives `<body>` swaps:** If you load `starfallcss/runtime`, `initStarfallRuntime()` attaches its `MutationObserver` to `document.documentElement` (not `document.body`), automatically synthesizing utilities and inline `$var:value` custom properties on newly swapped trees.
- **Cache-safe toasts:** `sf.toast()` automatically tags its toast stack container with `data-turbo-temporary`, preventing active notifications from being frozen into Turbo Drive's snapshot cache on navigation.
- **Theme persistence:** Keep `data-theme="dark"` (or `sf.theme('dark')`) on `<html>`, which persists across Turbo Drive `<body>` replacements.

### E. Symfony UX Live Components (Morphdom)

- Morphdom diffs `data-sf` attributes cleanly without breaking StarfallCSS `@layer` cascade order.
- Pair UX Live Component loading hooks directly with StarfallCSS state modifiers for zero-JS pending states:
  ```twig
  <button
    data-action="live#action"
    data-live-action-param="save"
    data-loading="addAttribute(aria-busy) addAttribute(disabled)"
    data-sf="ui-btn primary | busy:opacity:60 disabled:opacity:50"
  >
    Save Profile
  </button>
  ```

### F. Adjacent Server-Rendered & Hypermedia Stacks

| Stack | Scanner & Integration Notes |
| --- | --- |
| **Laravel Blade + Livewire + Alpine.js** | `.php` files are scanned automatically; Blade `@if(...) ... @elseif(...) ... @else ... @endif` and `@unless(...) ... @endunless` inside `data-sf="..."` are stripped cleanly; Alpine `x-bind:data-sf="..."` and `:data-sf="..."` are statically scanned; `vendor/` and `storage/` are auto-ignored. |
| **Ruby on Rails (ERB + Hotwire)** | `.erb` (`<%= ... %>`) is scanned natively; `vendor/`, `tmp/`, and `log/` are auto-ignored; Turbo Drive, Frames, Streams, and `data-turbo-temporary` toasts work identically to Symfony Hotwire. |
| **HTMX** | `hx-*` attributes never collide with `data-sf`; swapped HTML fragments inherit compiled `@layer` styles immediately (and `starfallcss/runtime` auto-processes swapped nodes if runtime mode is enabled). |

### G. ESLint, Prettier, Stylelint & Starfall Formatter

- **HTML, JSX/TSX, Vue, Svelte, Astro, JS/TS:** ESLint and Prettier work out of the box with zero custom plugins (`data-sf` is a standard HTML5 `data-*` attribute, and `sf()` / `sf.create()` are typed TypeScript functions). Multiline formatting inside `data-sf` attributes or template literals is handled cleanly by StarfallCSS's whitespace tokenizer.
- **`.sf.css` / `.sf` template files:** Because `.sf.css` ends in `.css`, Prettier's CSS parser, Stylelint, and `@eslint/css` will try to parse `.sf.css` as standard CSS and reject StarfallCSS extensions (`//` comments, `@template foo(pad: 6) extends bar`, pipe filters like `$color.primary | alpha(20%)`, `@parent;`).
  - Keep `*.sf.css`, `*.sf`, and generated `starfall-env.d.ts` in `.prettierignore`, `.stylelintignore` / `stylelint.config.mjs`, and ESLint `ignores`.
  - Format `.sf.css` / `.sf` files with Starfall's built-in **Starfall Formatter** (`npx starfall format`, `npx starfall format --check` in CI, `npx starfall format --diff`, or `formatStarfall()` from `starfallcss`). It enforces 2-space indentation, K&R same-line braces, blank-line separation between blocks, clean ` | ` pipe spacing, lowercase hex colors, and comment preservation, and re-parses every file to verify AST and comment equivalence before writing. Use `// starfall-format-ignore` (next line/block) or `// starfall-format-ignore-start` ... `// starfall-format-ignore-end` to opt out specific lines.
  - Lint `.sf.css` templates and `data-sf` markup with `npx starfall check --strict`.

---

## 9B. Production Design-System Features (Composition, CSP Scales, Accessibility, Runtime Bridges & Coexistence)

### A. Nested `@use` Composition

`@use <template>;` (and parameterized `@use <template>(args);`) works both at the root of a `@template` and inside nested selectors (`& .child`), `@slot`, `@variant`, `@state`, `@block`, `@macro`, and conditional blocks. Declarations expand in place in source order, circular references emit `SF_CIRCULAR_INHERITANCE`, unknown targets emit `SF_UNKNOWN_TEMPLATE`, and `starfall check` / tree-shaking treat nested `@use` targets as used:

```css
@template surface-panel {
  background: $color.surface;
  border: 1px solid $color.border;
  border-radius: $radius.lg;
}

@template inspector-shell {
  & .drawer-pane {
    @use surface-panel;
    padding-inline: $space.4;
  }
}
```

### B. Strict-CSP Scales: Parameterized `@macro`s and Bounded `@for` / `@each` Loops

Under strict Content Security Policy (`style-src 'nonce-...'` without `'unsafe-inline'`), replace JS inline `style="..."` calculations with statically bounded compile-time loops (`<= 128` iterations, validated by `SF_INVALID_LOOP`) and required `$`-prefixed macro parameters (validated by `SF_INVALID_MACRO_ARGS`):

```css
@macro depth-step($step, $px) {
  & [data-depth="#{$step}"] {
    padding-inline-start: #{$px};
  }
}

@template tree-panel {
  // Inclusive range `0..8` (or `from 0 to 8`, `from 0 through 8`, exclusive `until`, optional `step N`)
  @for $i from 0 to 8 {
    & [data-depth="#{$i}"] {
      padding-inline-start: calc(8px + #{$i} * 12px);
    }
  }

  @each $tone in primary, accent, danger {
    & [data-tone="#{$tone}"] {
      border-inline-start: 3px solid $color($tone);
    }
  }
}
```

### C. Accessibility Modifiers: `@motion-reduce`, `autoMotionReduce`, `@rtl` / `@ltr`, `@forced-colors`, and `@contrast-more`

1. **Reduced Motion:** Author explicit `@motion-reduce { ... }` overrides inside any `@template`, `@macro`, `@slot`, `@variant`, `@state`, or nested rule. Enable `autoMotionReduce: true` in `starfall.config.json` (or `--auto-motion-reduce`) to automatically emit `@media (prefers-reduced-motion: reduce)` (`transition: none; animation: none;`) for every rule declaring `transition` or `animation` that does not already have an explicit `@motion-reduce` block.
2. **Bidirectional (RTL / LTR):** Use logical properties (`padding-inline-start`, `margin-inline-end`, `inset-inline-start`, `border-inline-start`, `text-align: start`) and logical utilities (`ps:`, `pe:`, `ms:`, `me:`, `start:`, `end:`, `border-s`, `border-e`, `text:start`, `text:end`, `rounded-s:`, `rounded-e:`). Scope directional overrides with `@rtl { ... }` and `@ltr { ... }` (configured via `rtlSelector: "both" | "dir-pseudo" | "attr"`). Enable `lint.preferLogicalProperties: true` to catch accidental physical `left` / `right` leaks with exact `file:line:col` diagnostics.
3. **High Contrast & Forced Colors:** Author `@forced-colors { ... }` (`@media (forced-colors: active)`) and `@contrast-more { ... }` (`@media (prefers-contrast: more)`) blocks directly inside templates and macros, pairing them with CSS system-color tokens (`$sys.canvas`, `$sys.canvas-text`, `$sys.button-face`, `$sys.button-text`, `$sys.button-border`, `$sys.highlight`, `$sys.highlight-text`, `$sys.link-text`, `$sys.gray-text`, `$sys.field`, `$sys.field-text`) so focus rings, active tabs, and borderless buttons stay visible when OS high-contrast mode strips background fills:
   ```css
   @template action-btn {
     border: 1px solid transparent;
     background: $color.brand;
     color: $color.on-brand;

     @forced-colors {
       border-color: $sys.button-border;
       background: $sys.button-face;
       color: $sys.button-text;

       &:focus-visible {
         outline: 2px solid $sys.highlight;
       }
     }

     @contrast-more {
       border-color: $color.fg;
     }
   }
   ```

### D. Single-Source Runtime Token Bridge Mode (`@theme bridge` / `includeDefaultDarkTheme: false`)

When bridging runtime CSS custom properties (`var(--vscode-*)`, Fluent UI, Material tokens, or a multi-palette engine), declare each semantic token once without duplicating `@theme dark`:

```css
@theme bridge {
  $color.bg: var(--vscode-editor-background);
  $color.surface: var(--vscode-sideBar-background);
  $color.fg: var(--vscode-editor-foreground);
  $color.primary: var(--vscode-button-background);
}
```

Alternatively, add `@theme dark: inherit;` in your token module or set `"includeDefaultDarkTheme": false` in `starfall.config.json` (or `--no-default-dark-theme`) to suppress built-in dark overrides globally.

### E. Coexisting with Unlayered Third-Party Stylesheets (Monaco Editor, CodeMirror, Leaflet, Codicons)

Unlayered third-party CSS always beats `@layer sf.*` in the CSS cascade. Use these two complementary defenses:

1. **Layer Vendor CSS Below Starfall (`prependLayers` / `layers`):** Set `"prependLayers": ["vendor"]` in `starfall.config.json` (or `--prepend-layers vendor`) so the preamble emits `@layer vendor, sf.reset, sf.tokens, ...;` and import vendor stylesheets via `@import url("./vendor.css") layer(vendor);`.
2. **Isolate Unlayered Icon Classes (`forbidClassesOnDataSf`):** Never place an unlayered third-party class (like VS Code's `.codicon`) on the same element as `data-sf="..."`. Instead, wrap the icon inside a child `<span>`:
   ```html
   <!-- Good: button keeps @layer sf.templates padding/display; inner span receives unlayered .codicon -->
   <button data-sf="xl-btn"><span class="codicon codicon-close" aria-hidden="true"></span></button>
   ```
   Enforce this in CI via `starfall.config.json`:
   ```json
   {
     "prependLayers": ["vendor"],
     "lint": {
       "forbidClassesOnDataSf": ["codicon"],
       "forbidVarPrefixes": { "prefixes": ["--vscode-"], "allowFiles": ["**/tokens.sf.css"] },
       "noImportant": true,
       "noRawColors": { "enabled": true, "allowFiles": ["**/tokens.sf.css", "**/canvas.sf.css"] },
       "maxFileLines": 1000,
       "preferLogicalProperties": { "enabled": true, "allowFiles": ["**/code-editor.sf.css"] }
     }
   }
   ```
3. **Host Widget Mounts (Monaco, CodeMirror, Leaflet):** Keep Starfall layout styling on the outer wrapper (`<div data-sf="relative grow overflow:hidden">`) and mount the third-party widget into a clean inner container (`<div class="monaco-host"></div>`) without `data-sf` attributes on widget-owned DOM nodes.

### F. Container Child & Slot Contracts (`@contains`, `@slot required`, and `starfall schema`)

Declare companion child templates and required slots directly inside container `@template` blocks so `starfall schema --json` emits structured parent-to-child `hierarchy` / `children` contracts and `starfall check --strict` validates missing required structural slots (`SF_MISSING_REQUIRED_SLOT`) and unknown `@contains` targets (`SF_UNKNOWN_CONTAINS`):

```css
@template xl-panel {
  @contains required xl-panel-bar, xl-panel-list;
}

@template xl-panel-list {
  @contains xl-panel-empty, @row;

  @slot required header {
    @apply hstack between px:3 py:2 border-b;
  }

  @slot row {
    @apply hstack gap:2 px:3 py:1.5 pointer;
  }

  @slot empty {
    @apply col center pad:6 text:muted;
  }
}
```

Enable `"validateSlotContracts": { "enabled": true, "warnUnstyledSiblings": true }` in `starfall.config.json` (or `--warn-unstyled-siblings`) to also flag raw unstyled sibling elements inside slotted containers (`SF_UNSTYLED_SLOT_SIBLING`).

### G. Dead CSS Class Detection (`noDeadClasses` / `--check-dead-classes`)

After retiring legacy stylesheets, enable `noDeadClasses` in `starfall.config.json` (or pass `--check-dead-classes`) so `starfall check --strict` flags static `class="..."`, `className="..."`, `.className = "..."`, and `.classList.add("...")` literals on elements without `data-sf` that have no matching CSS rule (`SF_DEAD_CLASS`), suggesting the closest Starfall `@template` or `@slot`:

```json
{
  "lint": {
    "noDeadClasses": {
      "enabled": true,
      "externalCss": ["src/monaco-bridge.css"],
      "ignorePrefixes": ["codicon*", "monaco-*"],
      "ignoreClasses": ["js-hook"],
      "ignoreDomQueryHooks": true
    }
  }
}
```

### H. Production Optimization, Strict Type Generation & Editor LSP

- **Minify, Per-Entry Splitting & Source Maps:** Run `npx starfall build --minify --sourcemap --tree-shake`, or configure `"entries"` in `starfall.config.json` (or `--entry picker=src/picker.html:dist/picker.css`) so each webview/route emits only reachable `@theme` tokens, `@template`s, and `@macro`s with deterministic cross-platform LF output and optional `.css.map` Source Map v3 files.
- **Strict TypeScript Declarations (`starfall types`):** Run `npx starfall types --out src/starfall-types.d.ts` (or `npx starfall schema --ts`) to emit deterministic, zero-`any` `SfTemplateName`, `SfVariantMap`, `SfVariantFor<T>`, `SfSlotMap`, `SfSlotFor<T>`, `SfStateMap`, `SfStateFor<T>`, `SfTokenName`, `SfTemplateUsage<T>`, and typed `sf` helper signatures. Verify freshness in CI with `npx starfall types --out src/starfall-types.d.ts --check`.
- **Language Server (LSP):** Run `npx starfall lsp` for JSON-RPC 2.0 editor tooling (live diagnostics, autocomplete, hover, go-to-definition, and `starfall format` formatting for `.sf.css` and `data-sf`). VS Code extension support is maintained externally in [OpenCSS-VSCode](https://github.com/WilliamSmithEdward/OpenCSS-VSCode).

### I. Active DRY Auditor, Cascade Shadowing & Flexbox Layout-Safety Lint Pack

1. **Active DRY Auditor (`starfall audit --duplicates` / `lint.noDuplicates`):** Detects hand-written rules that duplicate an existing `@macro` body (`SF_MACRO_MATCH`, suggesting `@include <macro>;`, with safe `--fix` rewriting) and groups repeated declaration blocks across `.sf.css` modules sharing `>= 3` identical declarations (`SF_DUPLICATE_BLOCK`, configurable via `--min-declarations <n>` or `lint.noDuplicates.minDeclarations`). Emit machine-readable groups with `npx starfall audit --duplicates --json`, or enforce inline via `npx starfall check --check-duplicates`.
2. **Cascade & Modifier-Shadowing Diagnostics (`lint.cascadeShadowing` / `--check-cascade-shadowing`):** Flags same-layer modifier rules (for example `.depgraph-node-focused rect` before `.depgraph-node rect`, or `.depgraph-dimmed` before `.depgraph-edge`) whose properties are shadowed by a later equal-or-higher-specificity base rule, as well as `@layer sf.utilities` rules unconditionally overriding `@template` `@state` or `@variant` properties (`SF_CASCADE_SHADOW`), naming both rule locations and shadowed properties.
3. **Flexbox & Truncation Layout-Safety Lint Pack (`lint.layoutSafety` / `--layout-safety`):** Opt-in rule pack with three toggleable checks:
   - `noZeroBasisInAutoFlexColumn` (`SF_FLEX_ZERO_BASIS_COLLAPSE`): warns when a child `@slot` or descendant of an auto-height flex column (`display: flex; flex-direction: column; max-height: ...;` without explicit `height`) uses `flex: 1` or `flex: 1 1 0` (suggesting `flex: 1 1 auto; min-height: 0;`).
   - `requireMinHeightOnFlexScroll` (`SF_FLEX_SCROLL_MIN_HEIGHT`): warns when a flex-growing scroll container (`overflow-y: auto` / `overflow: auto` with `flex-grow > 0`) omits `min-height: 0`.
   - `requireMinWidthOnEllipsis` (`SF_ELLIPSIS_MIN_WIDTH`): warns when a rule declares `text-overflow: ellipsis` without `min-width: 0` (unless it includes a truncation `@macro`).

```json
{
  "lint": {
    "noDuplicates": { "enabled": true, "minDeclarations": 3 },
    "cascadeShadowing": { "enabled": true },
    "layoutSafety": {
      "noZeroBasisInAutoFlexColumn": true,
      "requireMinHeightOnFlexScroll": true,
      "requireMinWidthOnEllipsis": true
    }
  }
}
```

### J. Precision Source Maps, DRY Intelligence, Agent Workflows & Production Tooling

1. **Per-Declaration Precision Source Maps (`--sourcemap` / `--sourcemap=inline`):**
   - `starfall build --sourcemap` (and `--minify --sourcemap`) emits Source Map v3 mappings with per-declaration line and column accuracy across `extends`, `@parent`, `@include`, `@use`, `@apply`, `@theme` tokens, `@keyframes`, raw CSS, and first-usage markup utility locations, plus Source Map v3 `names`, boundary reset segments, and embedded `sourcesContent` (`--no-sourcemap-content` to omit).
   - Pass `--sourcemap=inline` (or `"sourceMap": "inline"` in `starfall.config.json`) to append an inline base64 `sourceMappingURL` data URI directly into the compiled CSS for webviews, iframes, and bundled strings.

2. **DRY & Abstraction Intelligence (`starfall audit` & `starfall find`):**
   - **Markup-side DRY:** `npx starfall audit --markup-duplicates [--min-tokens 4] [--min-occurrences 3] [--extract-name my-card] --json` detects repeated multi-token `data-sf` utility chains across HTML/JSX/TSX/Vue/Svelte/Twig/Blade/ERB and generates `@template` extraction snippets.
   - **Fuzzy & parameterized DRY:** `npx starfall audit --fuzzy [--limit 10] --json` clusters direct (unexpanded) declarations sharing a subset of declarations or differing by 1 to 2 parameterizable properties, prunes subsumed sub-clusters, and suggests parameterized `@macro` definitions.
   - **Reverse abstraction search:** `npx starfall find "display: flex; gap: 8px; align-items: center;" --json` (or Starfall utilities like `npx starfall find "hstack gap:2 middle"`) ranks existing `@template`, `@macro`, `@variant`, and `@slot` abstractions by declaration overlap before authoring new CSS.
   - **Auto-tokenization reverse lookup:** `npx starfall audit --tokens [--fix] --json` matches hardcoded colors (hex, `rgb()`/`rgba()`, `hsl()`/`hsla()`, `oklch()`, and `oklab()`, by exact match or perceptual OKLab delta, including alpha -> `$color.* | alpha(N%)`), spacing lengths, border radii, and font sizes back to `@theme` `$tokens`, safely rewriting exact literals with `--fix`.
   - **Markup DRY aliases:** `starfall audit --markup-duplicates` accepts both `--extract <name>` and `--extract-name <name>`.

3. **Agent-Native Refactoring, Impact, Computed Inspector & Compact Context:**
   - **Atomic cross-file rename:** `npx starfall refactor rename <template|variant|slot|macro|token> <oldName> <newName> [--write] [--json]` renames symbols atomically across `.sf.css` definitions, `extends`/`@use`/`@include`, `$token` references, and HTML/JSX/TSX/TS `data-sf` / `sf()` / `dataset.sf` usages (dry-run unified diff by default).
   - **Blast-radius & impact graph:** `npx starfall impact <symbol> --json` traces direct and transitive `extends`, `@use`, `@include`, and `$token` consumers plus every `file:line:col` markup reference and refactoring health hints.
   - **Computed-style inspector:** `npx starfall explain "<data-sf>" --computed --json` or `npx starfall explain --at src/Card.tsx:42 --computed --json` resolves the winning CSS property value across every `@layer sf.*` tier, parent `@slot` context, and Light/Dark `@theme` values.
   - **Token-budgeted agent context:** `npx starfall context [--files src/Card.tsx] [--compact] [--stdlib] [--json]` emits a compact Markdown/DSL summary of active lint rules, `@theme` tokens, `@macro` signatures, and project or file-scoped `@template` contracts at a fraction of the token budget of raw `starfall schema --json`.

4. **First-Class Ergonomics, Safety & Runtime Bridges:**
   - **Container Queries & Nested `@slot` Rules:** Author `@cq(sidebar < 420px) { ... }` or `@container sidebar (inline-size >= $container.md) { ... }` in `.sf.css` (including nested `@slot <name> { ... }` blocks inside `@cq(...)`, `@md`..`@2xl`, and `@media`), set named containers with `container:sidebar` / `container:sidebar/size`, and apply responsive container modifiers inline with `@sidebar/sm:...` or `cq-sm:...`.
   - **Semantic Z-Index Layering:** Use built-in `$z.base` (0), `$z.raised` (10), `$z.sticky` (20), `$z.dropdown` (30), `$z.overlay` (40), `$z.modal` (50), `$z.popover` (60), `$z.toast` (70), and `$z.tooltip` (80) tokens (plus `z:modal` utilities). Enforce with `lint.noRawZIndex: true` (`SF_NO_RAW_Z_INDEX`) and inspect the full stacking hierarchy with `npx starfall audit --z-index --json`.
   - **Nested `@macro` States & `@use` in `@layer`:** `@macro` blocks support nested `&:hover`, `&::before`, and `@state` sub-rules that expand cleanly at every `@include` site, and `@use` works inside `@layer sf.* { ... }` rules.
   - **Imperative `data-sf` Scanning, Typed `starfallcss/helper` & `safelist`:** The scanner extracts static tokens from `el.dataset.sf = "..."`, `el.setAttribute('data-sf', ...)`, `data-sf-slot="..."`, `sf(...)`, `sf.template(...)`, `sf.slot(...)`, and `sfSlot<T>(...)` (skipping JS/TS ternary condition literals and balanced `<...>` generic type arguments). `starfall types`, `starfall build` (with `types` configured), and bundler plugins (`starfallVite`, `starfallEsbuild`, `starfallPostcss` with `dts`) all emit identical strict `.d.ts` declarations augmenting both `starfallcss/helper` (`SfHelperRegistry`, opt-out via `augmentHelper: false` / `--no-augment-helper`) and global JSX `HTMLAttributes` (opt-out via `augmentJsx: false` / `--no-augment-jsx`) so `sf.template`, `sf.slot`, `sfSlot`, `sf.set`, `sf.state`, and JSX `data-sf` attributes type-check cleanly with zero boilerplate. Pin dynamically constructed template/keyframe/slot/utility names under `--tree-shake` (which prunes unused inherited `@variant`s, unused named `@slot`s, and parent-only `extends` selectors) using `"safelist": ["badge-*"]` (or per-entry `entries[].safelist`), and enable `lint.warnDynamicSf: true` (`SF_DYNAMIC_SF_UNTRACKED`) to flag non-static expressions.
   - **Alpha & Color Pipe Hygiene:** Enable `lint.preferAlphaPipe: true` or `lint.preferColorPipe: true` (`--prefer-color-pipe`) to flag verbose `color-mix(in srgb|oklab|oklch, ...)` expressions for `alpha()`, `darken()`, `lighten()`, and `mix()` (`SF_PREFER_ALPHA_PIPE` / `SF_PREFER_COLOR_PIPE`) and safely auto-rewrite them with `npx starfall check --fix` (pass `preferAlphaPipe: { enabled: true, alphaOnly: true }` to check only `transparent` pairs).

5. **Production Build, I18n, Motion, CSP, Migration & CI Workflows:**
   - **Zero-Drift CI Build Check & esbuild Plugin:** Run `npx starfall build --check` in CI to assert committed CSS, `.map`, and `.d.ts` artifacts match a fresh build. Use `starfallEsbuild()` from `starfallcss/esbuild` (supports `.css` output and `?raw` / `?inline` CSS string imports for webviews and Shadow DOM with zero external dependencies).
   - **First-Class `@keyframes`, `@property`, `[hidden]` Reset & Opt-In Focus Reset:** `@keyframes` and `@property` parse as first-class AST nodes, evaluate `$token` references and `|` pipe expressions inside keyframes (guarded by `SF_UNEXPANDED_SYNTAX`), participate in `--tree-shake`, and emit `SF_UNKNOWN_KEYFRAME` / `SF_UNUSED_KEYFRAME` diagnostics. `includeHiddenReset` defaults to `includeReset` and emits `[hidden] { display: none !important; }` independently when explicitly set `true` even with `includeReset: false`. Opt into zero-specificity focus outline normalization via `includeFocusReset: true` (CLI `--focus-reset`), which also marks `$color.focus` (or fallback `$color.primary`) as consumed under `unusedTokens`.
   - **Multi-Script `@lang(...)` & Line-Height Guards:** Scope script-specific typography with `@lang(ur)` or `@lang(hi, mr, ar)` inside templates/macros (`:lang(ur)` and `:where(:lang(hi), :lang(mr), :lang(ar))`), and opt into built-in `:lang(...)` tall-script line-height rules with `includeScriptLineHeight: true` (`--script-line-height`).
   - **Multi-Theme, Opacity-Aware & Declarative WCAG Contrast Auditing:** `starfall contrast --theme` and `starfall check --strict` resolve `var(--sf-...)` aliases, `var(--host-token, #fallback)` host bridge fallbacks (annotating `(via var() fallback)` in diagnostics), `color-mix(...)`, `@include` macros inside `@variant`s, foreground `| alpha(...)` / `rgba()` / `oklch(... / alpha)` compositing, and element + enclosing parent `opacity < 1` (exempting `@state disabled`; also enforceable via `lint.noContainerOpacity` -> `SF_CONTAINER_OPACITY`). Exempt non-text decorative rules with `@contrast-ignore;` / `@contrast-role non-text;` or `contrastIgnoreSelectors` in `starfall.config.json`. Load external JSON/JS/CJS/MJS palette sets via `contrastThemesFile` or `contrastThemes: "./palettes.json"`, classify light vs. dark palettes by background luminance (handling names like `"Monokai"` and `"Dracula"`), inherit enclosing `@template` backgrounds into child `@slot`s, annotate surface context with `@contrast-bg $color.surface-2;`, and audit explicit `contrastPairs` across every theme.
   - **Granular Inline Style, Layout Safety & Logical Property Enforcement:** `lint.noInlineStyles` supports `mode: 'all'` (strict CSP default), `mode: 'physical-only'`, and `mode: 'static-values'` (ignoring empty-string resets `""` by default via `ignoreEmptyResets: true`), plus `allowProperties`, `forbidPhysicalProperties`, and `forbidStaticColors`. `lint.layoutSafety` adds `requireFlexShrinkOnClippedColumnItem` (`SF_FLEX_CLIP_SHRINK`) for `overflow: hidden` children inside scrolling flex columns. `lint.preferLogicalProperties` supports `{ enabled: true, includeUtilities: true }` (`--prefer-logical-utilities`) to also audit `@layer sf.utilities` and raw CSS, with safe auto-rewriting via `npx starfall check --fix`.
   - **Unused CSS Selector & Token Auditing:** Enable `lint.unusedCssSelectors: true` (or run `npx starfall audit --unused-selectors`) to flag orphaned `.class` and `#id` rules in `@layer sf.utilities`, raw CSS, and nested `& .class` / `& #id` template descendants (`SF_UNUSED_CSS_SELECTOR`; configurable via `includeTemplateDescendants`), recognizing ternary/array `.className` assignments, multi-token dynamic prefixes/suffixes, and factory object ID fields (`id`, `*Id`, `idPropertyNames`). `unusedTokens` treats tokens consumed by enabled `sf.reset` / `includeFocusReset` rules (`font.sans`, `color.fg`, `color.bg`, `color.border-strong`, `color.focus`) as used. Run `npx starfall audit --tokens --exact-only --token-categories space,radius,text` (honoring `lint.noRawColors.allowFiles` and `audit.tokens`) to gate raw design literals with category-specific codes (`SF_NO_RAW_COLOR`, `SF_RAW_SPACE_TOKEN`, `SF_RAW_RADIUS_TOKEN`, `SF_RAW_TEXT_TOKEN`).
   - **Config Schema, Vanilla CSS Codemod, SARIF & Headless Browser Probe:** Reference `"$schema": "./node_modules/starfallcss/starfall.config.schema.json"` in `starfall.config.json`; convert legacy CSS via `npx starfall migrate --css legacy.css --write`; emit GitHub Code Scanning SARIF v2.1.0 via `--sarif` on `starfall check` / `starfall audit`; and run zero-dependency headless Chrome/Edge overflow and surface checks with `npx starfall verify --themes light,dark --dirs ltr,rtl --json` (automatically injecting configured `contrastThemes` / `contrastThemesFile` host custom properties on `:root`).

6. **Modern Native CSS Primitives, Bundle Budgets & Compile-Time Architecture (`@interface` & `@abstract template`):**
   - **Named Multi-Theme & Density Blocks:** Declare arbitrary named themes (`@theme sepia { ... }`, `@theme high-contrast { ... }`, emitting `[data-theme="<name>"], :host([data-theme="<name>"]), .theme-<name>`) and density scales (`@theme density:compact { ... }`, emitting `[data-density="compact"], :host([data-density="compact"]), .density-compact`). Every named theme is automatically audited by `starfall contrast --theme` (including `oklch()` / `oklab()` / `hsl()` tokens) and surfaced under `themeTokens.custom` in `starfall schema --json`.
   - **CSS Anchor Positioning:** Position popovers, menus, and tooltips without JS math using `anchor-name:menu`, `anchor:menu` (`position-anchor`), `anchor-area:bottom-start` (`position-area`), `anchor-try:flip-both` (`position-try-fallbacks`), and `anchor-visible:anchors-visible` (`position-visibility`).
   - **Scroll-Driven Animations:** Bind compositor-thread scroll progress and reveal timelines via `scroll-timeline:page/y`, `view-timeline:card`, `anim-timeline:scroll` / `anim-timeline:view` / `anim-timeline:page`, and `anim-range:entry` / `anim-range:cover` (automatically reset to `animation-timeline: auto` when `autoMotionReduce` is enabled).
   - **Discrete & Intrinsic Size Transitions:** Pair `@starting` with `allow-discrete` (`transition-behavior: allow-discrete`) for pure-CSS `<dialog>` exit animations, and `interpolate-size` (`interpolate-size: allow-keywords`) or `includeInterpolateSize: true` (`--interpolate-size`) for smooth `0 -> auto` `<details>` and accordion height transitions.
   - **CSS Bundle Size, Layer Ratio & Ratchet Budgets:** Enforce uncompressed KB, gzip KB, selector count, rule count, and `@layer sf.utilities` share/size ratchets via `"budget": { "maxKb": 60, "maxGzipKb": 12, "maxSelectors": 800, "maxUtilityPct": 35, "maxUtilityKb": 25 }` (or per-entry `entries[].budget`) in `starfall.config.json`, CLI `--max-utility-pct` / `--max-utility-kb`, or `starfall audit --budget --json` (supports multi-entry `budgetEntries` reports matching `starfall build`; `layerSummary` reports `templateAndSlotPct`, `utilityPct`, and `templateToUtilityRatio`; violations emit `SF_BUDGET_EXCEEDED`).
   - **Zero-Emission `@interface` Contracts & `@abstract template` Base Classes:**
     - Define structural component contracts with `@interface <name> [extends ParentIface]` declaring required `@slot`, optional `@slot <name>?`, `@variant`, `@state`, `@block`, `@require focus-visible;`, `@require <property>: <value>;`, `@require <property>: <value> on @slot <name>;` (e.g. `@require min-height: 0 on @slot body;`), and `@require <property> on @slot <name>;`. Implement them via `@template <name> [extends Base] implements I1, I2` (validated by `SF_UNKNOWN_INTERFACE`, `SF_MISSING_INTERFACE_MEMBER`, `SF_INVALID_INTERFACE_BODY`, and `SF_CIRCULAR_INTERFACE`).
     - Define reusable abstract base templates with `@abstract template <name>` (or `@template abstract <name>`) containing concrete virtual defaults alongside pure abstract hooks (`@abstract @block <name>;`, `@abstract @slot <name>;`, `@abstract @variant <name>;`, `@abstract @state <name>;`). Abstract templates emit zero CSS directly, cannot be instantiated in `data-sf` (`SF_ABSTRACT_TEMPLATE_USAGE`), defer `@interface` fulfillment to concrete subclasses, and require concrete subclasses to implement every abstract hook (`SF_MISSING_ABSTRACT_MEMBER`).
     - `starfall types` excludes abstract templates from concrete `SfTemplateName` and emits `SfAbstractTemplateName`, `SfSubclasses<A>`, `SfInterfaceName`, `SfImplements<I>`, `SfInterfaceSlots<I>`, and `SfInterfaceStates<I>`. `starfall refactor rename interface`, `starfall impact <iface>`, `starfall context`, `starfall schema`, `starfall format`, and `starfall lsp` all support interfaces and abstract templates natively:
     ```css
     @interface list-item {
       @slot label;
       @slot meta?;
       @state selected;
       @require focus-visible;
       @require min-width: 0 on @slot label;
     }

     @abstract template base-row implements list-item {
       @block layout {
         @apply hstack between gap:2 px:3 py:1.5;
       }
       @abstract @block surface;
       @slot label {
         min-width: 0;
         @apply truncate text:sm;
       }
       @state focus {
         outline: 1px solid $color.primary;
       }
       @abstract @state selected;
     }

     @template file-row extends base-row {
       @block surface {
         background: $color.surface;
         color: $color.fg;
       }
       @state selected {
         background: $color.primary | alpha(16%);
       }
     }
     ```

---

## 10. Mandatory Agent Verification Loop & Anti-Patterns

### Verification Loop

Before editing templates or markup in an existing repository, inspect the project's templates, inherited variants, slots, params, macros, and theme tokens in one call:

```bash
npx starfall context                       # compact token-budgeted summary of lint rules, tokens, macros & templates
npx starfall context --files src/Card.tsx  # file-scoped compact context for the files you are editing
npx starfall find "hstack gap:2 middle"    # check if an existing @template or @macro already implements a style
npx starfall impact ui-card --json         # inspect transitive extends/@use/@include & markup blast radius
npx starfall schema --json                 # full JSON schema (templates, variants, slots, params, macros & theme tokens)
npx starfall schema billing-card --json    # inspect one template's resolved schema + compiled CSS
npx starfall schema --stdlib --json        # include built-in starfall:ui stdlib templates
npx starfall schema --capabilities --json  # list all built-in layers, breakpoints, states, pipes & utility keys
```

Before completing any task that modifies `.sf.css` templates or `data-sf` markup, run:

```bash
npx starfall check --json            # structured JSON diagnostics (file, line, column, ruleId, severity, suggestion)
npx starfall check --strict --json   # also fail on conflicts, WCAG contrast, and configured starfall.config.json lint rules
npx starfall check --sarif           # emit SARIF v2.1.0 JSON for GitHub Code Scanning
npx starfall check --fix --json      # auto-repair static data-sf typos, preferAlphaPipe rewrites, and unused @theme tokens
npx starfall audit --duplicates --fuzzy --markup-duplicates --tokens --z-index --budget --json
npx starfall build --check --max-gzip-kb 15 # CI-check artifact freshness and enforce gzip CSS size budget
npx starfall types --out src/starfall-types.d.ts --check # verify strict .d.ts types are up to date
npx starfall format --check --json   # verify canonical .sf.css / .sf formatting (AST & comment safety checked)
npx starfall format                  # format all project .sf.css / .sf files in place (--diff for unified diff)
npx starfall explain "ui-btn primary | px:8 hover:lift" --computed --json # inspect @layer tiers & winning properties
npx starfall explain --at src/Card.tsx:42 --computed --json               # inspect resolved styles & parent @slots at file:line
npx starfall refactor rename template old-card new-card --write           # atomic cross-file rename
npx starfall contrast --theme --json             # audit resolved Light, Dark & contrastThemes pairs for WCAG 2.1 AA
npx starfall contrast "#6366f1" "#0d1426" --json # verify WCAG 2.1 AA contrast & get an accessible fg suggestion
npx starfall contrast --brand "#10b981" --json   # preview derived Light/Dark primary, brand & on-brand tokens
npx starfall migrate src --json                  # machine-readable Tailwind migration dry-run with unmapped classes
npx starfall migrate --css legacy.css --write    # convert vanilla CSS into starter .sf.css tokens, macros & templates
npx starfall verify --themes light,dark --dirs ltr,rtl --json # headless Chrome/Edge overflow & surface check
npx tsc --noEmit
```

- `npx starfall check` (and `--json` / `--sarif`) compiles all `.sf.css` templates and validates static `data-sf="..."`, interpolated strings, JSX `data-sf={...}`, `el.dataset.sf`, `setAttribute("data-sf", ...)`, `sf(...)`, `sfSlot(...)`, and `sf.create(...)` recipes across `.html`, `.jsx`, `.tsx`, `.ts`, `.js`, `.vue`, `.svelte`, `.astro`, `.php`, `.erb`, and `.twig` files with exact `file` and `line` metadata (plus same-scope property `conflicts` in `--json`). Every CLI command supports `--json` before or after positional arguments.
- Structured diagnostic codes include `SF_UNKNOWN_UTILITY`, `SF_MISMATCHED_VARIANT`, `SF_UNKNOWN_PARAM`, `SF_UNKNOWN_SLOT`, `SF_CONTRAST_FAILURE`, `SF_VARIANT_MASKS_STATE`, `SF_GRADIENT_BG_TRANSITION`, `SF_TEMPLATE_CONTRAST`, `SF_UNEXPANDED_SYNTAX`, `SF_SUBCLASS_BLOCK_SHADOW`, `SF_DROPPED_STATE_HOOK`, `SF_INHERITED_VARIANT_CLOBBER`, `SF_SLOT_HTML_TAG_COLLISION`, `SF_INTERACTIVE_A11Y`, `SF_UNKNOWN_TEMPLATE`, `SF_UNKNOWN_TOKEN`, `SF_UNKNOWN_PIPE`, `SF_INVALID_PIPE_ARG`, `SF_INVALID_MACRO_ARGS`, `SF_INVALID_LOOP`, `SF_UNKNOWN_STATE`, `SF_UNKNOWN_DEFAULT`, `SF_UNKNOWN_CONTAINS`, `SF_MISSING_REQUIRED_SLOT`, `SF_UNSTYLED_SLOT_SIBLING`, `SF_SUSPICIOUS_BLOCK`, `SF_SUSPICIOUS_SLOT`, `SF_ORPHAN_PARENT`, `SF_NESTED_SLOT`, `SF_UNKNOWN_LAYER`, `SF_FORBIDDEN_VAR_PREFIX`, `SF_NO_IMPORTANT`, `SF_NO_RAW_COLOR`, `SF_RAW_SPACE_TOKEN`, `SF_RAW_TEXT_TOKEN`, `SF_RAW_RADIUS_TOKEN`, `SF_NO_RAW_Z_INDEX`, `SF_PREFER_ALPHA_PIPE`, `SF_PREFER_COLOR_PIPE`, `SF_NO_INLINE_STYLE`, `SF_CONTAINER_OPACITY`, `SF_DYNAMIC_SF_UNTRACKED`, `SF_UNKNOWN_KEYFRAME`, `SF_UNUSED_KEYFRAME`, `SF_UNUSED_CSS_SELECTOR`, `SF_UNKNOWN_INTERFACE`, `SF_MISSING_INTERFACE_MEMBER`, `SF_INVALID_INTERFACE_BODY`, `SF_CIRCULAR_INTERFACE`, `SF_ABSTRACT_TEMPLATE_USAGE`, `SF_MISSING_ABSTRACT_MEMBER`, `SF_ABSTRACT_IN_CONCRETE_TEMPLATE`, `SF_BUDGET_EXCEEDED`, `SF_MAX_FILE_LINES`, `SF_PREFER_LOGICAL_PROPERTY`, `SF_FORBIDDEN_CLASS_ON_DATA_SF`, `SF_DEAD_CLASS`, `SF_MACRO_MATCH`, `SF_DUPLICATE_BLOCK`, `SF_CASCADE_SHADOW`, `SF_FLEX_ZERO_BASIS_COLLAPSE`, `SF_FLEX_SCROLL_MIN_HEIGHT`, `SF_ELLIPSIS_MIN_WIDTH`, `SF_FLEX_CLIP_SHRINK`, `SF_UNUSED_TOKEN`, `SF_UNUSED_TEMPLATE`, and `SF_UNUSED_MACRO`.

### Anti-Patterns to Avoid

| Do NOT Do This | Do This Instead | Why |
| --- | --- | --- |
| Dynamic string prefixing: ``data-sf={`bg:${tone}`}`` | Static branches `{ 'bg:primary': isPrimary }`, `sf.create()`, or `@vars { $tint }` + `$tint:${hex}` | Build-time static scanning requires complete utility token names, while `$var:value` updates CSS custom properties dynamically at `0 KB` CSS cost. |
| Unlayered raw CSS rules in `.sf.css` | `@layer sf.reset { ... }` or `@layer sf.utilities { ... }` (or inline `w:[calc(100%_-_2rem)]` / `[prop:val]`) | Unlayered CSS beats *every* `@layer` tier (including `sf.utilities` and `sf.overrides`), breaking inline override guarantees. |
| Nesting `@slot` inside `@slot` in `.sf.css` | Flat sibling `@slot` blocks inside `@template` | DOM slots can nest arbitrarily in HTML, while `.sf.css` declares all `@slot` targets as siblings on the owning `@template`. |
| Adding `data-sf-slot="item"` alongside `data-sf="..."` | Single attribute: `data-sf="@item \| bold"` | `@slot item` automatically matches `[data-sf~="@item"]` while preserving full `@layer` inline overrides. |
| Putting light text on `bg:primary` (`bg:primary text:white`) | `bg:brand text:on-brand` or `ui-btn primary` | `color.primary` is tuned for foreground contrast on dark cards; `color.brand` + `color.on-brand` guarantees `>= 4.5:1` solid fill contrast in both Light and Dark themes. |
| Duplicating templates to tweak one card's padding | `<div data-sf="my-card \| pad:8">` or `@template child extends my-card` | `@layer sf.utilities` (`pad:8`) always overrides `@layer sf.templates` (`pad:6`) deterministically. |
| Writing JS `height` observers for accordions | `<details data-sf="ui-accordion">` or `collapse-rows open:expand-rows` | Native HTML5 / CSS Grid `0fr -> 1fr` + `@state open` runs at `0 KB` JS. |
| Uneven multi-row card grids or bare `1px` curved borders | `[grid-auto-rows:1fr]` + `h:full` on cards; `background-clip: padding-box` + inset hairline `box-shadow` for large `radius:2xl` cards | Equalizes multi-line title card heights across rows and eliminates WebKit/Safari diagonal corner stair-stepping. |
| Fading accordion text in while flex/height is still resizing | Fade outgoing text swiftly (`<= 120ms`) and delay incoming text until container layout settles (`>= 80%` duration, instant under `@motion-reduce`) | Eliminates awkward mid-transition text reflow and line re-wrapping. |
| Naming custom box slots `@slot label` / `@slot button` | `@slot @label` (attribute-only) or a domain name like `@slot disc-label` | Bare HTML tag slot names match unrelated native `<label>` / `<button>` controls inside the donut `@scope` (`SF_SLOT_HTML_TAG_COLLISION`). |
| Inheriting `ui-btn` size variants when customizing `border-radius` | Set `--sf-btn-radius: <value>;` in `@block layout` (or `@vars`) | `ui-btn` and its `xs` / `sm` / `lg` / `icon` variants read `var(--sf-btn-radius, ...)`, avoiding `SF_INHERITED_VARIANT_CLOBBER` and duplicated size variant blocks. |

---

## 11. Copy-Paste Drop-In Block for Downstream `AGENTS.md` / `CLAUDE.md`

When installing StarfallCSS into an application repository, append the block below to that repository's `AGENTS.md` or `CLAUDE.md`:

```markdown
## Styling Rules (StarfallCSS)

- Style all UI via the single `data-sf` attribute (`data-sf="template variant | utilities | states"`). Do not use Tailwind `className` soup, `clsx`, `cva`, or `tailwind-merge`.
- Reuse and extend `@import "starfall:ui";` primitives (`ui-btn`, `ui-card`, `ui-spotlight`, `ui-badge`, `ui-input`, `ui-select`, `ui-textarea`, `ui-checkbox`, `ui-switch`, `ui-table`, `ui-progress`, `ui-accordion`, `ui-tabs`, `ui-alert`, `ui-avatar`, `ui-popover`, `ui-dialog`, `ui-toast-stack`, `ui-toast`, `ui-tooltip`, `ui-prose`, `ui-skeleton`, `ui-kbd`) in `.sf.css` files using Twig-style `extends`, `@block` (`@parent;`), sibling `@slot`s (`data-sf="@slotName"`), `@variant`, and `@state`.
- Group repeated modifiers cleanly (`@md:(hstack between pad:6)`, `hover:(lift border:primary/50)`), and use 2-token oklab inline gradients (`from:primary/20 to:accent/10`) when needed.
- For one-off arbitrary values or raw CSS escape hatches, preserve the `@layer` model: use `$var:val`, `!token` (`sf.overrides`), `key:[val]` (`w:[calc(100%_-_2rem)]`), `[prop:val]` (`_` -> space, `\_` -> `_`, `$token` -> `var(--sf-...)`), or `@layer sf.reset` / `@layer sf.utilities` blocks in `.sf.css` (never unlayered raw CSS except for third-party overrides).
- Use `sf()`, `sf.create()`, `sf.brand(primaryHex, accentHex?)`, `sf.dialog()`, `sf.toast()`, and `sf.tooltip()` from `starfallcss/helper` for conditional props, typed component recipes, WCAG AA live brand switching, and overlays (use `tip-accent` on `ui-tooltip` to avoid colliding with `ui-btn accent`).
- In Symfony / Hotwire / Stimulus / Blade / Rails / HTMX apps: keep `data-sf` tokens static or inside explicit Twig `{% if %}` / `{{ ... }}` or Blade `@if(...)` branches (never `bg:{{ color }}`; use `$var:{{ hex }}`), toggle `data-sf-state` or `aria-*` attributes from Stimulus/Live Components, and call `.destroy()` on `sf.pointer()`/`sf.scroll()`/`sf.spring()` handles inside Stimulus `disconnect()`.
- Keep `.sf.css` / `.sf` files (and generated `starfall-env.d.ts`) out of CSS formatters/linters (`.prettierignore`, Stylelint `ignoreFiles`, ESLint `ignores`); format templates with `npx starfall format` (`npx starfall format --check` in CI) and lint with `npx starfall check --strict`.
- Maintain WCAG 2.1 AA contrast: use `bg:brand text:on-brand` (or `ui-btn primary`) for solid fills, and `text:primary` / `bg:primary/15` for foreground accents and translucent chips. Pair motion with `@motion-reduce` fallbacks.
- Keep mobile and iOS Safari overflow-free: guard grid children with `min-w:0` inside `@layer sf.reset`, use `overflow-x: clip` + `overscroll-behavior-x: none`, prefer `cols:1 @lg:cols:3` for button-heavy cards, add `!shrink:1 min-w:0 max-w:full truncate` on long card-header badges, use `fixed top:0` (with shell `padding-top`) over `sticky` for top bars, and use `100lvh` on full-viewport fixed canvases.
- Always run `npx starfall schema --json` to discover project templates/variants/slots/tokens before authoring, and run `npx starfall check --strict --json` after editing `.sf.css` or `data-sf` attributes to catch token, variant, parameter, slot, `@block`, `$token`, pipe, conflict, or WCAG `@theme` contrast issues before finishing.
```

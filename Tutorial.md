# StarfallCSS Walkthrough Tutorial: Zero to Master

Welcome to **StarfallCSS** ("Twig for CSS").

By the end of this 10-chapter walkthrough (about 12 minutes), you will go from styling your first HTML element with zero CSS files to architecting reusable, multi-part, reactive, mobile-hardened, type-checked design systems across any framework.

> **Prefer learning interactively?** Try every chapter live in your browser in the **[Interactive Starfall Studio & Tutorial](https://williamsmithedward.github.io/StarfallCSS/#tutorial)**.

---

## Chapters at a Glance

1. [Chapter 1: Your First 60 Seconds (One Attribute, Zero Setup)](#chapter-1-your-first-60-seconds-one-attribute-zero-setup)
2. [Chapter 2: Reusable `@template`s & Why Inline Overrides Always Win](#chapter-2-reusable-templates--why-inline-overrides-always-win)
3. [Chapter 3: Twig-Style Inheritance (`extends`, `@block`, `@parent;`, and `@use`)](#chapter-3-twig-style-inheritance-extends-block-parent-and-use)
4. [Chapter 4: Scoped `@variant`s, `@default`, Grouped Modifiers, and Zero-JS `@state`s](#chapter-4-scoped-variants-default-grouped-modifiers-and-zero-js-states)
5. [Chapter 5: Multi-Part Compound Components with Donut-Scoped `@slot`s](#chapter-5-multi-part-compound-components-with-donut-scoped-slots)
6. [Chapter 6: 1-Line WCAG `@theme` & Expressive Pipe Filters (`|`)](#chapter-6-1-line-wcag-theme--expressive-pipe-filters-)
7. [Chapter 7: Reactive `@vars`, Typed `sf.create()` Recipes, and 120fps Spring Motion](#chapter-7-reactive-vars-typed-sfcreate-recipes-and-120fps-spring-motion)
8. [Chapter 8: Modals, Toasts & Tooltips (`ui-dialog`, `ui-toast`, `ui-tooltip`)](#chapter-8-modals-toasts--tooltips-ui-dialog-ui-toast-ui-tooltip)
9. [Chapter 9: Scaling in Production (Multi-File `@import`, `.d.ts` Types, CLI & Tailwind Migration)](#chapter-9-scaling-in-production-multi-file-import-dts-types-cli--tailwind-migration)
10. [Chapter 10: Mobile, Tablet & iOS Safari Polish](#chapter-10-mobile-tablet--ios-safari-polish)

---

## Chapter 1: Your First 60 Seconds (One Attribute, Zero Setup)

### The Core Idea

In StarfallCSS, **every element is styled through a single standard HTML5 attribute: `data-sf`**.

You do not need 25 flat utility classes, `clsx`, or `tailwind-merge`. Inside `data-sf`, you can use optional `|` visual pipe dividers to separate **what the element is** from **how it is tweaked here**:

```text
data-sf="[template & variants] | [layout & spacing tweaks] | [states & breakpoints]"
```

*(Note: `|` inside `data-sf="..."` is purely a visual divider for human readability. Use it whenever it helps you scan an attribute at a glance.)*

### Try It Immediately (Zero Build Tools Needed)

Create an `index.html` file anywhere on your computer and open it in a browser:

```html
<!doctype html>
<html lang="en">
<head>
  <!-- Loads StarfallCSS + the built-in starfall:ui kit + an accessible emerald dark theme -->
  <script
    src="https://unpkg.com/starfallcss"
    data-ui
    data-primary="#10b981"
    data-theme="dark"
  ></script>
</head>
<body data-sf="min-h:screen middle p:6 bg:bg text:fg">
  <article data-sf="ui-card glass | max-w:md hover:(lift border:primary/55)">
    <header>
      <span data-sf="ui-badge primary">Step 1</span>
      <span data-sf="mono text:xs text:muted">0 CSS files</span>
    </header>

    <h1 data-sf="m:0 text:2xl bold balance">One attribute does it all.</h1>
    <p data-sf="m:0 text:sm text:muted leading:relaxed">
      Readable tokens, built-in accessible UI primitives, and grouped hover modifiers.
    </p>

    <button data-sf="ui-btn primary | w:full">Launch Project</button>
  </article>
</body>
</html>
```

### Or Use Zero-Config Build Mode (`0.0 KB` Client JS)

In a Vite, React, Vue, Svelte, or Astro project, install `starfallcss`:

```bash
npm install starfallcss
```

Add `starfallVite()` to `vite.config.ts`:

```ts
import { defineConfig } from 'vite';
import { starfallVite } from 'starfallcss/vite';

export default defineConfig({
  plugins: [starfallVite({ dts: true })],
});
```

Then add `import 'starfall.css';` once in your app entry (`main.ts` or `App.tsx`). Starfall auto-discovers every `*.sf.css` file, scans your markup at build time, emits pure static CSS (`0.0 KB` browser compiler JS), and writes `starfall-env.d.ts` for IDE autocomplete.

*(Using Next.js or Webpack? Add `starfallPostcss({ dts: true })` from `starfallcss/postcss` and place `@import "starfall.css";` in your `globals.css`.)*

### Everyday Human-First Shorthands

You do not even need a `.sf.css` file to lay out pages fast:

- **Stacks & Alignment:** `row`, `col`, `hstack` (row + vertically centered), `middle` (centered on both axes), `between` (`justify-content: space-between`), `gap:4`.
- **Responsive Auto-Grid:** `auto-grid` or `auto-grid:240px` (replaces `display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr))` in one word).
- **Spacing & Fluid Spacing:** `pad:6` (or `p:6`), `px:4`, `py:2.5`, `-mt:2`, `fluid-py:8:20`, `fluid-px:4:12`.
- **Surfaces & Typography:** `bg:surface`, `bg:primary/15` (15% oklab opacity!), `border-l:3:accent`, `radius:2xl`, `radius-l:none`, `pill`, `glass`, `text:lg`, `fluid-text:xl:4xl`, `bold`, `mono`, `balance`, `truncate:2`.

---

## Chapter 2: Reusable `@template`s & Why Inline Overrides Always Win

Writing utilities inline is great for one-off layout boxes. Once a pattern repeats twice, promote it into a `.sf.css` `@template`.

### Creating Your First `@template`

Create `styles.sf.css`:

```css
@import "starfall:ui";

@template info-card(pad: 6, radius: 2xl) {
  @block layout {
    @apply col gap:4;
    padding: $space(pad);
  }

  @block surface {
    background: $color.surface;
    border: 1px solid $color.border;
    border-radius: $radius(radius);
    box-shadow: $shadow.sm;
  }
}
```

Now use it anywhere in HTML, JSX, Vue, Svelte, or Twig:

```html
<!-- 1. Default parameters (pad: 6, radius: 2xl) -->
<article data-sf="info-card">Default Card</article>

<!-- 2. Parameterized inline call -->
<article data-sf="info-card(pad: 8, radius: 3xl)">Spacious Card</article>

<!-- 3. Inline utility tweak -->
<article data-sf="info-card | pad:10 border:primary/50">Custom Tweaked Card</article>
```

### Why `pad:10` Guaranteed-Wins Over `info-card` (No `tailwind-merge` Needed)

In traditional CSS or Tailwind, if `.info-card` appears *after* `.p-10` in your stylesheet, `.p-10` silently loses unless you run a JavaScript class-merger or slap `!important` onto it.

StarfallCSS compiles every rule into **8 deterministic native CSS Cascade Layers** (`@layer`):

```css
@layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;
```

Look at that order from lowest to highest priority:

1. `sf.reset` (baseline box-sizing & floating pill scrollbars)
2. `sf.tokens` (`@theme` Light & Dark CSS custom properties)
3. `sf.templates` (`@template` base rules & `@default` variants)
4. `sf.slots` (donut-scoped `@slot` child rules)
5. `sf.variants` (`@variant` rules & variant/state-scoped `@slot` overrides)
6. `sf.utilities` (inline utilities like `pad:10` or `bg:primary/15`)
7. `sf.states` (responsive & interactive modifiers like `@md:pad:12` or `hover:lift`)
8. `sf.overrides` (explicit `!` prefix tokens like `!pad:0` or `!radius:none`)

Because `sf.utilities` sits above `sf.templates` and `sf.variants`, an inline tweak like `pad:10` **always wins** in pure browser CSS. And if you ever need a utility to beat a `hover:` state rule in `sf.states`, prefix it with `!` (`!pad:0`), which routes it cleanly to `sf.overrides` without polluting your page with CSS `!important`.

### Controlled Escape Hatches (Arbitrary Values & Layer-Safe Raw CSS)

Need an exact one-off geometry or custom CSS rule without breaking the 8-tier `@layer` model?

1. **Arbitrary utility values (`key:[val]`) & arbitrary declarations (`[prop:val]`):**
   Unescaped `_` becomes a space, `\_` keeps a literal underscore, and `$token` expands to `var(--sf-...)`:
   ```html
   <div data-sf="grid cols:[240px_1fr] @md:w:[calc(100%_-_2rem)] [border-color:$color.primary] [mask-image:linear-gradient(black_80%,transparent)]">
   ```
2. **Layer-safe raw CSS in `.sf.css` (`@layer sf.<tier> { ... }`):**
   Unlayered CSS beats every `@layer` in the browser cascade. Wrap custom baseline or helper rules in `@layer sf.reset` or `@layer sf.utilities` so `$token`s, `|` pipes, and `@apply` work while keeping inline `data-sf` overrides victorious:
   ```css
   @layer sf.utilities {
     .chart-tooltip {
       @apply px:3 py:2 radius:lg text:xs;
       border: 1px solid $color.primary | alpha(35%);
     }
   }
   ```

---

## Chapter 3: Twig-Style Inheritance (`extends`, `@block`, `@parent;`, and `@use`)

Here is where StarfallCSS gets its "Twig for CSS" superpower.

Suppose you want a frosted-glass `frost-card` and a minimal `flat-card` that share `info-card`'s spacing, flex layout, and children, while changing **only** the visual surface.

### Selective `@block` Overrides & `@parent;`

```css
// 1. Augment the parent block with @parent;
@template frost-card extends info-card {
  @block surface {
    @parent; // keeps info-card's border, border-radius, and shadow!
    background: $color.primary | alpha(12%);
    backdrop-filter: blur(16px);
    border-color: $color.primary | alpha(48%);
  }
}

// 2. Omit @parent; to replace ONLY @block surface from scratch
@template flat-card extends info-card {
  @block surface {
    background: transparent;
    border: 1px dashed $color.border-strong;
    border-radius: $radius.xl;
  }
}
```

- **`@block layout` was never touched:** Both `frost-card` and `flat-card` inherit `info-card`'s exact flex column layout and `$space(pad)` parameter automatically.
- **`@parent;` works everywhere:** You can use `@parent;` inside `@block`, `@variant`, `@state`, and `@slot` overrides to keep inherited declarations and layer new ones on top.

### Horizontal Trait Composition (`@use` or Multi-Parent `extends`)

Need a small capability (like a focus ring or press animation) shared across unrelated buttons, inputs, and cards? Define a trait template and mix it in with `@use` (or comma-separated `extends`):

```css
@template focus-ring {
  &:focus-visible {
    outline: 2px solid $color.primary;
    outline-offset: 2px;
  }
}

@template pressable {
  transition: transform 140ms $ease.out;
  &:active {
    transform: scale(0.98);
  }
}

@template icon-action extends focus-ring, pressable {
  @apply inline-row middle circle:10 bg:surface-2 border pointer;
}
```

### Compile-Time `@interface` Contracts & `@abstract template` Base Classes

As your component library grows, you can pair `extends` with two zero-CSS compile-time constructs:

1. **`@interface` + `implements`** defines pure structural contracts (required/optional `@slot`s, `@variant`s, `@state`s, `@block`s, `@require focus-visible`, and `@require min-width: 0 on @slot <name>`) without emitting CSS.
2. **`@abstract template`** shares concrete virtual defaults alongside required pure `@abstract` hooks (`@abstract @block`, `@abstract @slot`, `@abstract @variant`, `@abstract @state`). Abstract templates emit zero CSS of their own and cannot be applied directly in `data-sf`.

```css
@interface list-row {
  @slot label;
  @slot meta?;
  @state selected;
  @require focus-visible;
  @require min-width: 0 on @slot label;
}

@abstract template base-row implements list-row {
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

`starfall check --strict` verifies every concrete subclass implements all inherited abstract hooks and interface members, and `starfall types` emits `SfInterfaceName`, `SfImplements<I>`, `SfAbstractTemplateName`, and `SfSubclasses<A>` while keeping abstract bases out of concrete `SfTemplateName`.

---

## Chapter 4: Scoped `@variant`s, `@default`, Grouped Modifiers, and Zero-JS `@state`s

### Scoped, Grouped, Compound, and `@default` Variants

Variants defined inside a `@template` are **scoped to that template** (`[data-sf~="pill-tag"][data-sf~="success"]`), so naming a variant `sm` or `primary` on two different templates never collides:

```css
@template pill-tag {
  @apply inline-row center gap:1.5 pill font:semibold nowrap-text;
  border: 1px solid transparent;

  // Grouped variants: match either `pill-tag success` OR explicit `pill-tag tone:success`
  @variant tone {
    neutral {
      background: $color.surface-2;
      color: $color.muted;
    }
    primary {
      background: $color.primary | alpha(15%);
      color: $color.primary;
    }
    success {
      background: $color.success | alpha(15%);
      color: $color.success;
    }
  }

  // Comma-grouped OR variants
  @variant sm, compact {
    @apply px:2.5 py:0.5 text:xs;
  }

  @variant lg {
    @apply px:4 py:1.5 text:sm;
  }

  // Zero-JS compound variant: applies ONLY when BOTH `outline` AND `primary` are present!
  @variant outline + primary {
    background: transparent;
    border-color: $color.primary;
  }

  // Zero-JS default variants: applied in sf.templates so explicit sf.variants override cleanly!
  @default tone:neutral, sm;
}
```

Now look how clean your HTML becomes:

```html
<span data-sf="pill-tag">Draft (uses @default neutral + sm)</span>
<span data-sf="pill-tag success lg">Production</span>
<span data-sf="pill-tag outline primary">Outlined Primary</span>
```

### Grouped Inline Modifiers (`hover:(...)` & `@md:(...)`)

Never repeat `hover:` or `@md:` five times in a row. Wrap multiple tokens in parentheses (both in HTML `data-sf` and inside `.sf.css` `@apply`):

```html
<div data-sf="ui-card | @md:(hstack between pad:8) hover:(lift border:primary/60 shadow:lg) not-disabled:active:press">
  Grouped responsive, hover, and negated-state modifiers!
</div>
```

### Zero-JS HTML5, ARIA, & Relational `:has()` / `peer-*` States

StarfallCSS maps semantic state names automatically to native HTML5, ARIA, and Headless-UI / Radix attributes:

- **`busy:` / `@state busy`:** `[aria-busy="true"]`
- **`disabled:` / `@state disabled`:** `:disabled`, `[aria-disabled="true"]`, `[data-disabled]`
- **`open:` / `@state open`:** `[open]` (`<details>` / `<dialog>`), `:popover-open`, `[aria-expanded="true"]`, `[data-state="open"]`, `[data-open="true"]`
- **`checked:` / `@state checked`:** `:checked`, `[aria-checked="true"]`, `[data-state="checked"]`
- **`pressed:` / `@state pressed`:** `[aria-pressed="true"]`, `[data-pressed="true"]`
- **`selected:` / `@state selected`:** `[aria-selected="true"]`, `[data-selected="true"]`, `[data-state="active"]`
- **`invalid:` / `@state invalid`:** `:invalid`, `[aria-invalid="true"]`, `[data-invalid]`
- **`not-*:` / `@state not-*`:** Negates any state above (`not-last:border-b`, `not-disabled:hover:lift`)
- **Relational Triads (`group-*`, `peer-*`, `has-*`):**
  - Parent -> Child: `data-sf="group"` on parent, `group-hover:x:4px` or `group-open:rotate:180` on child.
  - Sibling -> Sibling: `data-sf="peer"` on `<input>`, `hidden peer-invalid:block` on the error `<p>` below it.
  - Child -> Parent (`:has()`): `has-checked:(border:primary bg:primary/12)` on a `<label>` wrapping a radio/checkbox!

Plus, `@import "starfall:ui";` ships zero-JS native HTML5 interactive components ready to drop in:
- `<details data-sf="ui-accordion">`
- `<div id="tip" popover data-sf="ui-popover">` + `<button popovertarget="tip">`
- `<dialog data-sf="ui-dialog">`
- `<input type="checkbox" role="switch" data-sf="ui-switch">`

---

## Chapter 5: Multi-Part Compound Components with Donut-Scoped `@slot`s

Real applications have multi-part components: sidebars with brand headers, nav items, icons, labels, and unread badges; tables with headers and cells; dialogs with headers, bodies, and footers.

In StarfallCSS, you style child parts using `@slot` inside the parent `@template`:

```css
@template nav-sidebar {
  @apply col justify:between p:3 bg:surface border-r transition;
  width: 228px;

  // 1. Semantic HTML tag slot: matches <header> or data-sf="@header"
  @slot header {
    @apply hstack between px:2.5 py:2 pb:3 border-b;
  }

  // 2. Named single-attribute slots: match data-sf="@item", data-sf="@label", data-sf="@count"
  @slot item {
    @apply hstack gap:2.5 w:full px:2.5 py:2 radius:lg text:xs semibold pointer transition;
    color: $color.muted;

    &:hover {
      background: $color.surface-2;
      color: $color.fg;
    }
  }

  @slot label {
    @apply grow align:left truncate;
  }

  @slot count {
    @apply px:2 py:0.5 pill mono text:xs bg:primary/15 text:primary;
  }

  // 3. Parent variant restyles inner @slots automatically!
  @variant collapsed {
    width: 68px;

    @slot item {
      @apply justify:center px:0;
    }
    @slot label {
      @apply hidden;
    }
    @slot count {
      @apply hidden;
    }
  }
}
```

Look at the HTML:

```html
<aside data-sf="nav-sidebar collapsed">
  <header>
    <strong>SF</strong>
  </header>

  <nav data-sf="col gap:1">
    <!-- Single attribute on children too: @slot role + optional inline tweaks! -->
    <button data-sf="@item | text:primary">
      <span>01</span>
      <span data-sf="@label">Deployments</span>
      <span data-sf="@count">12</span>
    </button>
  </nav>
</aside>
```

### Why "Donut `@scope`" Matters

StarfallCSS compiles `@slot` rules into native W3C CSS `@scope`:

```css
@scope ([data-sf~="nav-sidebar"]) to ([data-sf~="nav-sidebar"]) {
  [data-sf~="@item"], [data-sf-slot="item"] { ... }
}
```

1. **Zero Nesting Leaks:** If one component is nested inside another instance of itself (like recursive tree folders or comment threads), `@slot` stops at the inner component boundary ("donut scope"). *(Note: even when slots nest in HTML, declare all `@slot` blocks as flat siblings inside `@template`, and prefer named `@slot` roles like `data-sf="@row"` over bare HTML tag slots on outer shells.)*
2. **Inline Overrides Still Win:** `@slot` rules live in `@layer sf.slots` (and variant/state slot rules live in `@layer sf.variants`), so writing `data-sf="@item | bg:accent/15 bold"` on one child still wins cleanly via `sf.utilities`!

### Scaling Multi-Slot Components Across a Codebase (Slot-Level `@block`s)

When a structured component grows to 7 or 8 `@slot`s (such as a `data-grid` with `@toolbar`, `@search`, `@kpi-strip`, `@head`, `@row`, `@cell`, and `@footer`), you can place named `@block`s **inside** complex `@slot`s so subclasses can customize one aspect (like cell typography or cell density) without rewriting the slot or losing sibling rules:

```css
@template data-grid {
  @block frame { @apply col radius:xl border overflow:hidden; }
  @slot toolbar { @apply hstack between px:4 py:3 border-b; }

  @slot cell {
    border-bottom: 1px solid $color.border | alpha(55%);
    @block spacing { @apply px:4 py:3; }
    @block typography { font-size: $text.sm; color: $color.fg; }
  }
}

// Generation 2: inherits all slots & @block spacing, overrides ONLY @slot cell -> @block typography
@template telemetry-ledger extends data-grid {
  @slot cell {
    @block typography {
      font-family: $font.mono;
      font-variant-numeric: tabular-nums;
    }
  }
}

// Generation 3: keeps Gen 2's tabular mono typography and tightens @block spacing!
@template incident-triage-grid extends telemetry-ledger {
  @slot cell {
    @block spacing { @apply px:3 py:1.5; }
  }
}
```

---

## Chapter 6: 1-Line WCAG `@theme` & Expressive Pipe Filters (`|`)

### 1-Line Accessible Brand Theming

Drop a single seed hex color into `@theme`:

```css
@theme {
  $color.primary: #10b981;
}
```

StarfallCSS automatically derives **WCAG 2.1 AA compliant** Light Mode and Dark Mode palettes from that one color:
- **`color.primary`** (`text:primary`, `border:primary/40`, `bg:primary/15`): Tuned for crisp `>= 4.5:1` contrast as foreground text, icons, and translucent tints on light and dark cards.
- **`color.brand` + `color.on-brand`** (`bg:brand text:on-brand`, `ui-btn primary`): Tuned for crisp `>= 4.5:1` contrast as solid button and badge fills behind light ink.

*(Rule of thumb for contrast: use `bg:brand text:on-brand` for solid filled buttons, and `text:primary` / `bg:primary/15` for foreground accents and soft badges.)*

You can also customize Light and Dark tokens explicitly:

```css
@theme {
  $color.primary: #3f34c2;
  $radius.2xl: 1.5rem;
}

@theme dark {
  $color.primary: #8f98fb;
  $color.accent: #2ad6ee;
}
```

### Transforming Tokens with Twig-Style Pipe Filters (`|`)

Inside `.sf.css` declarations, pipe any `$token` (or `@macro` parameter) left-to-right through native CSS filters:

```css
@template aurora-panel {
  // 1. Oklab alpha, lighten, darken, and 2-color mix (reacts live to CSS variables!)
  background: $color.primary | alpha(12%);
  border: 1px solid $color.primary | mix($color.accent, 40%) | alpha(45%);

  // 2. Multi-layer tinted oklab elevation & ambient glow
  box-shadow: $color.primary | elevation(lg);

  // 3. Zero-breakpoint fluid clamp() typography & spacing (interpolates 360px -> 1280px)
  padding: $space.5 | fluid($space.10);

  @slot h2 {
    font-size: $text.xl | fluid($text.4xl);
  }
}
```

All built-in pipe filters:
- **Color (`oklab`):** `alpha(20%)` (`opacity`), `lighten(12%)` (`tint`), `darken(12%)` (`shade`), `mix($color.accent, 40%)`
- **Motion Choreography:** `ease(spring|snappy|bounce|out|in-out|linear)`, `delay(25ms)`, `for(transform, opacity, border-color)` (`props`)
- **Intrinsic Grids & Bounded Geometry:** `fluid($maxToken, 360px, 1280px)`, `autofit(1fr)`, `autofill(1fr)`, `clamp(16rem, 42vw)`, `min(100%)`, `max(12rem)`, `scale(1.5)` (`mul`), `div(2)`, `add(4px)` (`plus`), `sub(2px)` (`minus`)
- **Optical Surfaces & Specular Depth:** `blur`, `saturate(165%)`, `contrast(104%)`, `brightness(105%)`, `elevation(sm|md|lg|xl)`, `bevel(white, 10%)`, `ring($color.primary, 24%)`, `glow(28px, 38%)`, `drop-shadow(12px, 38%)`, `fallback(#6366f1)`, `important`

### Non-Color Pipe Chains & The 3-Pipe Readability Rule

Pipe filters shine on **non-color** CSS properties that otherwise require deeply nested parentheses (`repeat(auto-fit, minmax(min(100%, clamp(...))))`) or duplicated `transition` tuples:

```css
@template telemetry-shell {
  // The 3-Pipe Rule: keep pipelines to 2-3 readable stages by naming intermediate steps in @vars!
  @vars {
    $card-min: 200px | fluid(260px);
    $spring-fast: 160ms | ease(spring);
  }

  display: grid;
  grid-template-columns: $card-min | autofit;
  width: 22rem | scale(1.15) | add(1.5rem) | clamp(16rem, 42vw);
  backdrop-filter: 12px | fluid(20px) | blur | saturate(165%);
  box-shadow: $color.primary | elevation(lg, 28%) | bevel(white, 10%);
  transition: $spring-fast | delay(20ms) | for(transform, opacity, border-color);
}
```

Whenever a chain would grow past 3 or 4 filters, promote the intermediate value into `@vars` (as shown with `$card-min` and `$spring-fast` above) or a `@macro` so every declaration stays linear and scannable at a glance.

---

## Chapter 7: Reactive `@vars`, Typed `sf.create()` Recipes, and 120fps Spring Motion

Everything in Chapters 1 through 6 compiles to **100% static CSS (`0.0 KB` JS)**. When you build interactive UI in React, Vue, Svelte, or vanilla TS/JS, import the tiny (`~1 KB`, zero-dependency) helper from `starfallcss/helper`.

### 1. Reactive `@vars` (Static CSS Custom Properties Driven from HTML or JS)

Declare local reactive variables inside a template with `@vars`:

```css
@template progress-meter {
  @vars {
    $pct: 0%;
    $tint: $color.primary;
  }

  @apply w:full h:3 pill overflow:hidden bg:surface-3;

  @slot fill {
    height: 100%;
    width: $pct;
    background: linear-gradient(90deg, $tint, ($tint | lighten(18%)));
    transition: width 220ms $ease.out;
  }
}
```

Pass `$vars` directly inside `data-sf`:

```html
<div data-sf="progress-meter | $pct:78% $tint:#10b981">
  <div data-sf="@fill"></div>
</div>
```

### 2. Zero-Ternary `sf()` & Type-Safe `sf.create()` Component Recipes

`sf()` joins strings, arrays, conditional flags, dynamic `key:value` pairs, and grouped modifier arrays cleanly (and Starfall's static build extractor automatically extracts every literal, ternary branch, and modifier array at build time!):

```tsx
import { sf, type SfVariantProps } from 'starfallcss/helper';

// 1. Clean conditional & responsive JSX attributes (all branches extracted statically!)
export function MetricCard({ compact, active }: { compact?: boolean; active?: boolean }) {
  return (
    <div
      data-sf={sf('ui-card', {
        glass: active,
        pad: compact ? 4 : 8,
        hover: ['lift', 'border:primary/60'],
        '@md': ['hstack', 'between'],
      })}
    />
  );
}

// 2. Type-safe component variant factory (zero-stutter arrays, booleans, strings, or object maps!)
const button = sf.create('ui-btn', {
  variants: {
    tone: ['primary', 'outline', 'danger'],
    size: ['sm', 'lg'],
    pill: true,
    elevated: 'shadow:lg hover:lift',
  },
  defaults: { tone: 'primary', size: 'sm' },
  compound: [{ when: { tone: 'danger', pill: true }, apply: 'ring:danger' }],
});

type ButtonProps = SfVariantProps<typeof button>;

export function ActionButton({ tone, size, pill, wide }: ButtonProps & { wide?: boolean }) {
  // Caller overrides passed as extra arguments always win via native @layer!
  return <button data-sf={button({ tone, size, pill }, { 'w:full': wide })}>Deploy</button>;
}
```

### 3. One-Line Live Themes, Springs, Pointer Tracking & View Transitions

- **`sf.brand(primaryHex, accentHex?, options?)` & `sf.theme(tokens, options)`:** Pass 1 or 2 seed hex colors (`const b = sf.brand('#34d399', '#38bdf8');`) to auto-derive WCAG 2.1 AA compliant Light/Dark `primary`, `accent`, `brand`, and `on-brand` tokens live (or set exact nested tokens via `sf.theme()`), restoring anytime with `.reset()`.
- **`sf.set(el, updates)` & `sf.toggle(el, token)`:** Mutate flags, grouped modifiers, and `$vars` on `data-sf` in place (fast-pathing `$vars` onto inline CSS custom properties at 120fps).
- **`sf.state(el, initial)`:** Returns a reactive JS Proxy (`ui.loading = true; ui.$pct = '90%';` updates the DOM automatically).
- **`sf.pointer(el, { tilt: 15 })`:** 1-line Hooke's-law spring-physics cursor spotlight (`$mx`, `$my`) and 3D tilt (`$rx`, `$ry`) controller (pairs out of the box with `data-sf="ui-spotlight"`!).
- **`sf.spring(el, { $y: 0 }, { stiffness: 190, damping: 18, units: { $y: 'px' } })`:** Velocity-preserving physics controller (`spring.to({ $y: -12 })`).
- **`sf.scroll(el, { mode: 'page', bindWidth: true })`:** Passive `rAF`-throttled scroll progress binder.
- **`sf.morph(el, updates)` & `sf.stagger('.card', 'animate:rise', { stepMs: 60 })`:** W3C View Transitions wrapper and staggered entrance choreography.

---

## Chapter 8: Modals, Toasts & Tooltips (`ui-dialog`, `ui-toast`, `ui-tooltip`)

Modern browsers give you top-layer modals (`<dialog>`) and light-dismiss popovers (`popover`) natively. `@import "starfall:ui";` pairs those with single-attribute styling and optional 1-line helpers in `starfallcss/helper` (`sf.dialog()`, `sf.toast()`, `sf.tooltip()`).

### 1. Full Modal Ergonomics (`ui-dialog` + `sf.dialog()`)

`ui-dialog` supports scrollable `@body` with pinned `<header>` and `<footer>`, blurred `::backdrop`, `@starting` transitions, sizes (`sm`, `lg`, `xl`, `full`), slide-over presentations (`drawer`, `sheet`), and surface/tone variants (`glass`, `danger`):

```html
<dialog id="deployModal" data-sf="ui-dialog lg glass">
  <header>
    <strong data-sf="text:base bold">Confirm Deployment</strong>
    <form method="dialog"><button data-sf="ui-btn ghost xs">ESC</button></form>
  </header>
  <div data-sf="@body">
    <p data-sf="m:0">Ship this build to all 38 edge regions?</p>
  </div>
  <footer>
    <form method="dialog" data-sf="row gap:2">
      <button data-sf="ui-btn ghost sm">Cancel</button>
      <button data-sf="ui-btn primary sm" value="confirmed">Deploy</button>
    </form>
  </footer>
</dialog>
```

Wire Promise-based open/close, backdrop-click dismissal, static lock (`setLocked(true)`), and async `aria-busy` guards in one line:

```ts
import { sf } from 'starfallcss/helper';

const modal = sf.dialog(deployModal);
const result = await modal.open(); // resolves with dialog.returnValue ('confirmed', 'backdrop', etc.)
```

### 2. Full Toast Ergonomics (`ui-toast` + `sf.toast()`)

Emit stacked, pause-on-hover notifications with semantic tones (`primary`, `success`, `warning`, `danger`), frosted `glass`, inline `Undo` actions, and async `sf.toast.promise(...)`:

```ts
sf.toast({
  title: 'Archived 3 Stale Rules',
  body: 'Hover to pause auto-dismiss.',
  tone: 'primary',
  action: { label: 'Undo', onClick: () => restoreRules() },
});

await sf.toast.promise(deployToEdge(), {
  loading: 'Propagating edge CSS...',
  success: 'Live across 38 regions!',
  error: 'Deployment failed',
});
```

### 3. Full Tooltip Ergonomics (Hover/Focus `ui-tooltip` + Event Popup `sf.tooltip()`)

Use `data-tooltip="..."` with `data-sf="ui-tooltip"` (plus optional `bottom`, `left`, `right`, `tip-accent`, `rich` variants) for zero-JS hover and keyboard `:focus-visible` tooltips:

```html
<button data-tooltip="Copy snippet" data-sf="ui-btn sm | ui-tooltip bottom tip-accent">
  Copy
</button>
```

Trigger temporary event-driven tooltip popups (click confirmations, validation alerts, shortcut feedback) from any event in one line:

```ts
copyBtn.addEventListener('click', () => {
  sf.tooltip(copyBtn, 'Copied to clipboard!', { duration: 1800, accent: true });
});
```

---

## Chapter 9: Scaling in Production (Multi-File `@import`, `.d.ts` Types, CLI & Tailwind Migration)

### 1. Splitting `.sf.css` Across Multiple Files

Organize larger design systems cleanly into partials using standard `@import`:

```css
/* styles/app.sf.css */
@import "starfall:ui";
@import "./tokens";
@import "./components/sidebar.sf.css";
```

- **Vite / PostCSS / CLI:** Local relative `@import`s resolve and hot-reload automatically.
- **Zero-Build Browser HTML:** Load external files via `<link rel="starfall" href="./styles/app.sf.css" />` or `runtime.load('./styles/app.sf.css')` (nested `@import`s are fetched automatically).
- **Automatic Tree-Shaking:** Unused `starfall:ui` templates compile to `0 bytes` whenever your project markup is scanned.

### 2. Multi-Framework TypeScript `.d.ts` IDE Autocomplete

Enable `dts: true` in `starfallVite({ dts: true })`, `starfallEsbuild({ dts: true })`, or `starfallPostcss({ dts: true })`, pass `--types src/starfall-env.d.ts` to `npx starfall build`, or run `npx starfall types --out src/starfall-env.d.ts`. All of them emit identical strict TypeScript definitions (`SfTemplateName`, `SfVariantMap`, `SfSlotMap`, `SfStateMap`, `SfSuggestedAttribute`, and `SfHelperRegistry`) that augment `React.HTMLAttributes`, global `JSX.HTMLAttributes` (Preact, SolidJS, Astro, Qwik), `svelteHTML.HTMLProps`, and `starfallcss/helper` (`sf.template`, `sf.slot`, `sfSlot`, `sf.set`, `sf.state`). For `.sf.css`, `.sf`, `?raw`, `?inline`, and `starfall.css` module imports in TypeScript, add `"types": ["starfallcss/client"]` to `tsconfig.json` (or `/// <reference types="starfallcss/client" />`).

### 3. CLI Scaffolding, Watch Rebuilds, Auto-Fixing Typos, & Tailwind Migration

```bash
# 1. Create a zero-boilerplate starfall.sf.css starter file
npx starfall init

# 2. Compile (or live-watch!) all discovered *.sf.css + markup tokens -> starfall.css (+ optional .d.ts / --json)
npx starfall build --types src/starfall-env.d.ts
npx starfall build --watch
npx starfall build --json

# 3. Lint (or auto-repair!) templates, JSX/sf()/sf.create() calls & data-sf attributes (supports --json / --strict)
npx starfall check
npx starfall check --strict --json
npx starfall check --fix --json

# 4. Inspect project templates, one template + CSS, or built-in compiler capabilities
npx starfall schema --json
npx starfall schema ui-card --json
npx starfall schema --stdlib --json
npx starfall schema --capabilities --json

# 5. Inspect @layer tiers, same-scope property conflicts & compiled CSS for any data-sf string
npx starfall explain "ui-btn outline | px:8 hover:(lift ring:accent)" --css
npx starfall explain "ui-btn outline | px:8 hover:(lift ring:accent)" --json

# 6. Migrate Tailwind markup to data-sf, or refactor a Tailwind class string into a @template
npx starfall migrate src --json   # machine-readable dry run preview (includes unmapped classes)
npx starfall migrate src --write  # rewrite files in place (preserves custom class hooks!)
npx starfall migrate --template promo-card "flex flex-col gap-4 p-6 rounded-2xl" --json

# 7. Audit @theme WCAG 2.1 AA contrast, check any color pair, or preview 1-line brand seed derivation
npx starfall contrast --theme --json
npx starfall contrast "#6366f1" "#0d1426" --json
npx starfall contrast --brand "#10b981" --json
```

You can also run migrations, inspections, or typo repairs programmatically from `starfallcss`:
- `fromTailwind(classString)` -> converts a class string into a pipe-grouped `data-sf` attribute.
- `convertTailwindMarkup(htmlOrJsx)` -> migrates an entire HTML/JSX/Vue/Twig file string while keeping custom non-Tailwind classes intact.
- `tailwindToTemplate('my-card', classString)` -> refactors utility soup into a clean `@template` with `@block layout`, `@block surface`, `@block typography`, and `@block interactions`.
- `explainStarfall(attrString, sfSource)` -> returns per-token `@layer` classification and typo suggestions.
- `fixStarfallAttribute(attrString, sfSource)` -> auto-repairs unambiguous typo tokens (including inside grouped `hover:(...)` modifiers).

---

## Chapter 10: Mobile, Tablet & iOS Safari Polish

Desktop layouts often look great until you open them on a `390px` iPhone or `768px` iPad Portrait. StarfallCSS makes mobile hardening concise and predictable:

### 1. Zero Horizontal Scroll & Grid Blowout Guards

CSS Grid items default to `min-width: auto`, so a single long `<code>` snippet or horizontally scrollable tab strip can push a grid column past `390px` on iPhone Safari. Guard your root document inside `@layer sf.reset` (so inline `min-w:*` utilities can still override when needed):

```css
@layer sf.reset {
  html, body {
    overflow-x: clip;
    overscroll-behavior-x: none;
    scroll-padding-top: 72px;
  }

  [data-sf*="grid"] > * {
    min-width: 0;
  }
}

@template app-panel extends ui-card {
  min-width: 0;
  max-width: 100%;
}
```

### 2. Shrinkable Badges, Tablet Grids & Compact Mobile Headers

- **Badges inside card headers:** `ui-badge` uses `nowrap-text shrink:0` by default. Add `!shrink:1 min-w:0 max-w:full truncate` on badges placed next to titles so they never crowd or overflow the right card border.
- **iPad (`768px`) card grids:** Prefer `cols:1 @lg:cols:3` (or `cols:1 @md:cols:2 @lg:cols:3`) instead of `@md:cols:3` when cards contain button groups or form controls.
- **Compact mobile top bars:** Hide non-essential badges (`hidden @sm:inline-row`) and shortcut keycaps (`hidden @sm:inline-block`) below `640px`.

```html
<!-- Fixed iOS-safe header (never slides down on top rubber-band overscroll) -->
<header data-sf="fixed top:0 left:0 right:0 z:50 bg:surface/85 border-b">
  <div data-sf="row nowrap between center gap:2 px:3 @md:px:6 py:3">
    <a href="#" data-sf="row center gap:2 bold no-underline text:fg shrink:0">
      <span>Starfall</span>
      <span data-sf="ui-badge primary | hidden @sm:inline-row">v1.2</span>
    </a>
    <button type="button" data-sf="ui-btn xs ghost">
      <span>Search</span>
      <kbd data-sf="ui-kbd | hidden @sm:inline-block">Ctrl K</kbd>
    </button>
  </div>
</header>
```

### 3. iOS Safari Canvas & Touch-Tap Springs

- **Fixed full-viewport backgrounds/canvases:** Use `height: 100vh; height: 100lvh;` and ignore same-width vertical-only `resize` ticks (`< 160px`) so collapsing the iOS Safari toolbar during scroll never clears or flickers your canvas.
- **Touch-friendly `sf.pointer()`:** Never set `touch-action: none` on large interactive hero cards (it blocks vertical scrolling). `sf.pointer(card)` binds `pointerdown` and ignores synthetic touch `pointerleave`, so tapping anywhere on iOS smoothly glides the spring aurora without fighting page scroll.

---

## Mastery Quick-Reference Recap

| Goal | StarfallCSS Syntax |
| --- | --- |
| Start with built-in UI kit | `@import "starfall:ui";` (`ui-card`, `ui-btn`, `ui-badge`, `ui-input`, `ui-select`, `ui-textarea`, `ui-checkbox`, `ui-switch`, `ui-table`, `ui-progress`, `ui-accordion`, `ui-tabs`, `ui-alert`, `ui-dialog`, `ui-popover`) |
| 1-line accessible brand palette | `@theme { $color.primary: #10b981; }` (or live in JS: `sf.brand('#10b981', '#38bdf8')`) |
| 2-token oklab inline gradients | `data-sf="from:primary/20 to:accent/10"` (optional `via:secondary/15`, `gradient:to-r`, `gradient:radial`) |
| Define & parameterize template | `@template card(pad: 6) { @block layout { padding: $space(pad); } }` -> `data-sf="card(8)"` |
| Extend & keep parent block rules | `@template frost extends card { @block surface { @parent; ... } }` |
| Variants, compound & defaults | `@variant primary { ... }`, `@variant outline + primary { ... }`, `@default primary;` |
| Donut-scoped child slot | `@slot item { ... }` -> `<button data-sf="@item \| bold">` |
| Pipe filters (`oklab` & `clamp`) | `$color.primary \| alpha(15%)`, `$color.primary \| elevation(lg)`, `$text.base \| fluid($text.3xl)` |
| Grouped & relational modifiers | `@md:(hstack between pad:8) hover:(lift ring:accent) has-checked:border:primary not-last:border-b` |
| Guaranteed top-layer override | `!pad:0 !radius:none` (routes to `@layer sf.overrides` without `!important`) |
| Typed JS/TS component recipe | `const btn = sf.create('ui-btn', { variants, defaults, compound });` |

You now know the entire StarfallCSS mental model from end to end. Open the **[Live Starfall Studio Playground](https://williamsmithedward.github.io/StarfallCSS/#playground)** or run `npx starfall init` in your project and start building!

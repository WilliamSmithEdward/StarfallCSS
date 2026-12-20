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
   *(Alternatively, import a specific `.sf.css` file directly: `import './starfall.sf.css';`.)*

### B. Next.js / Astro / Remix / PostCSS

1. Add `starfallPostcss()` to `postcss.config.mjs`:
   ```js
   import { starfallPostcss } from 'starfallcss/postcss';

   export default {
     plugins: [starfallPostcss()],
   };
   ```
2. Place `@starfall;` inside your root stylesheet (`app/globals.css`).

### C. Server-First Stacks (Symfony Twig, Laravel Blade, Rails, Go/HTMX, Django)

Compile via CLI in build/watch scripts:
```bash
npx starfall init
npx starfall build --out public/starfall.css --types starfall-env.d.ts
```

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
- **Spacing & Fluid Spacing:** `pad:4` (`p:4`), `px:4`, `py:2.5`, `pt:4`, `pr:4`, `pb:4`, `pl:4`, `m:0`, `mx:auto`, `my:4`, `mt:2`, `-mt:2` (`mt:-2`), `mb:2`, `gap:4`, `gap-x:4`, `gap-y:2`, `space-y:4`, `space-x:4`, `fluid-pad:4:8`, `fluid-px:4:12`, `fluid-py:8:20`, `fluid-gap:3:6`.
- **Sizing & Shapes:** `w:full`, `w:fit`, `w:1/2`, `w:64`, `max-w:xs..7xl`, `max-w:prose`, `h:full`, `min-h:screen`, `size:10` (`square:10`), `circle` / `circle:10` (`width` + `height` + `9999px` radius), `aspect:square`, `aspect:video`, `cover` (`object-fit: cover` + `100%`), `contain` (`fit:contain`).
- **Surfaces, Borders & Dividers:** `bg:bg`, `bg:surface`, `bg:surface-2`, `bg:surface-3`, `bg:brand`, `bg:primary/15`, `bg-gradient:brand|aurora`, 2-token oklab inline gradients (`from:primary/20`, `via:secondary/15`, `to:accent/10`, `gradient:to-r|to-br|radial`), `border`, `border:2` (`2px`), `border:2:primary/50`, `border-t`, `border-b`, `border-l`, `border-r`, `border-x`, `border-y`, `border-l:3:accent`, `border:0`, `border:primary/40`, `divide-y`, `divide-x`, `rounded` (`lg`), `radius:none|xs|sm|md|lg|xl|2xl|3xl|full`, `radius-t:*`, `radius-b:*`, `radius-l:*`, `radius-r:*`, `pill`, `glass`, `ring`, `ring:4` (`4px`), `ring:3:accent/40`, `ring:0`, `ring:accent`, `shadow:xs|sm|md|lg|xl|2xl`, `glow`, `glow:accent`.
- **Typography:** `text:xs|sm|base|lg|xl|2xl|3xl|4xl|5xl|6xl`, `fluid-text:lg:4xl`, `text:fg|muted|subtle|primary|accent|success|warning|danger|on-brand`, `bold`, `semibold`, `medium`, `font:extrabold`, `mono`, `sans`, `tabular-nums`, `balance` (`text-wrap: balance`), `pretty` (`text-wrap: pretty`), `leading:tight|snug|normal|relaxed`, `tracking:tighter|tight|wide|wider`, `align:left|center|right`, `uppercase`, `italic`, `no-underline`, `truncate`, `truncate:2` (`line-clamp:2`), `nowrap-text`, `gradient-text`, `gradient-text:brand`, `sr-only`.
- **Positioning & Interaction:** `relative`, `absolute`, `fixed`, `sticky`, `isolate` (`isolation: isolate`), `inset:0`, `top:0`, `right:0`, `bottom:0`, `left:0`, `z:10..50`, `overflow:hidden|auto`, `overflow-x:auto`, `overflow-y:auto`, `scrollbar:none|thin`, `outline:none`, `outline:2:primary`, `outline-offset:2`, `accent:primary`, `caret:primary`, `resize:none|y|x`, `pointer` (`cursor:pointer`), `pointer:none`, `no-select`, `opacity:80`, `backdrop:md`.
- **Motion, Print & Relational Choreography:** `transition`, `lift`, `press`, `animate:rise|fade|pop|float|pulse|spin|shimmer`, `delay:150`, `duration:200`, `stagger` (`65ms`), `stagger:75ms` (pure-CSS `:nth-child(2..12)` entrance delays on direct children), `collapse-rows` (`0fr`), `expand-rows` (`1fr`), `@motion-safe:...`, `@motion-reduce:...`, `@print:...`, `not-*` negated states (`not-disabled:`, `not-last:`), `group` + `group-hover:...` / `group-open:...`, `peer` + `peer-invalid:...` / `peer-checked:...` / `peer-focus:...`.
- **Grouped Modifiers:** Bundle any breakpoint (`@sm:`, `@md:`, `@lg:`, `@xl:`, `@2xl:`), container (`@cq-md:`), theme (`@dark:`, `@light:`), state (`hover:`, `focus:`, `active:`, `disabled:`, `busy:`, `open:`, `closed:`, `selected:`, `checked:`, `invalid:`), or top-layer override (`!`) prefix without repetition:
  ```html
  <div data-sf="ui-card | @md:(hstack between pad:8) hover:(lift border:primary/60 shadow:lg)">
  ```
- **Inline Escape Hatches:**
  - Top-layer override: `!pad:0`, `!radius:none` (emits into `@layer sf.overrides`).
  - Parameterized template call: `data-sf="panel(pad: 8, radius: 3xl)"`.
  - Inline reactive CSS variable: `data-sf="panel | $tint:#10b981"` (sets `--sf-tint: #10b981`).
  - Arbitrary CSS declaration (underscores become spaces): `data-sf="grid [grid-template-columns:220px_1fr]"`.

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

Import `sf` from `starfallcss/helper` (`~1 KB`, tree-shaken, zero runtime dependencies):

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

## 8. Mobile, Tablet & iOS Safari Engineering Rules

When building responsive apps or demo pages with StarfallCSS, apply these rules by default to prevent horizontal scroll, tablet card bleeds, and iOS Safari glitches:

1. **Prevent CSS Grid Track Blowouts:** CSS Grid items default to `min-width: auto`, allowing long `<code>` strings or scrollable tab bars to push a grid column wider than `390px`. Always guard grid children and card/code containers:
   ```css
   html, body {
     overflow-x: clip;
     overscroll-behavior-x: none;
     scroll-padding-top: 72px;
   }
   [data-sf*="grid"] > * { min-width: 0; }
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

## 9. Mandatory Agent Verification Loop & Anti-Patterns

### Verification Loop

Before completing any task that modifies `.sf.css` templates or `data-sf` markup, run:

```bash
npx starfall check
npx starfall check --fix # optional: auto-repair unambiguous data-sf typos in place
npx starfall explain "ui-btn primary | px:8 hover:lift" # optional token & @layer debugger
npx tsc --noEmit
```

- `npx starfall check` compiles all `.sf.css` templates and validates static `data-sf="..."` attributes across `.html`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.astro`, and `.twig` files with exact `file:line` numbers, exiting non-zero with Levenshtein `"Did you mean ...?"` diagnostics if any template, variant, `@slot`, or utility token is misspelled (`--fix` repairs unambiguous typos automatically).

### Anti-Patterns to Avoid

| Do NOT Do This | Do This Instead | Why |
| --- | --- | --- |
| Dynamic string prefixing: ``data-sf={`bg:${tone}`}`` | Static branches `{ 'bg:primary': isPrimary }`, `sf.create()`, or `@vars { $tint }` + `$tint:${hex}` | Build-time static scanning requires complete utility token names, while `$var:value` updates CSS custom properties dynamically at `0 KB` CSS cost. |
| Adding `data-sf-slot="item"` alongside `data-sf="..."` | Single attribute: `data-sf="@item \| bold"` | `@slot item` automatically matches `[data-sf~="@item"]` while preserving full `@layer` inline overrides. |
| Putting light text on `bg:primary` (`bg:primary text:white`) | `bg:brand text:on-brand` or `ui-btn primary` | `color.primary` is tuned for foreground contrast on dark cards; `color.brand` + `color.on-brand` guarantees `>= 4.5:1` solid fill contrast in both Light and Dark themes. |
| Duplicating templates to tweak one card's padding | `<div data-sf="my-card \| pad:8">` or `@template child extends my-card` | `@layer sf.utilities` (`pad:8`) always overrides `@layer sf.templates` (`pad:6`) deterministically. |
| Writing JS `height` observers for accordions | `<details data-sf="ui-accordion">` or `collapse-rows open:expand-rows` | Native HTML5 / CSS Grid `0fr -> 1fr` + `@state open` runs at `0 KB` JS. |

---

## 10. Copy-Paste Drop-In Block for Downstream `AGENTS.md` / `CLAUDE.md`

When installing StarfallCSS into an application repository, append the block below to that repository's `AGENTS.md` or `CLAUDE.md`:

```markdown
## Styling Rules (StarfallCSS)

- Style all UI via the single `data-sf` attribute (`data-sf="template variant | utilities | states"`). Do not use Tailwind `className` soup, `clsx`, `cva`, or `tailwind-merge`.
- Reuse and extend `@import "starfall:ui";` primitives (`ui-btn`, `ui-card`, `ui-spotlight`, `ui-badge`, `ui-input`, `ui-select`, `ui-textarea`, `ui-checkbox`, `ui-switch`, `ui-table`, `ui-progress`, `ui-accordion`, `ui-tabs`, `ui-alert`, `ui-avatar`, `ui-popover`, `ui-dialog`, `ui-toast-stack`, `ui-toast`, `ui-tooltip`, `ui-prose`, `ui-skeleton`, `ui-kbd`) in `.sf.css` files using Twig-style `extends`, `@block` (`@parent;`), `@slot` (`data-sf="@slotName"`), `@variant`, and `@state`.
- Group repeated modifiers cleanly (`@md:(hstack between pad:6)`, `hover:(lift border:primary/50)`), and use 2-token oklab inline gradients (`from:primary/20 to:accent/10`) when needed.
- Use `sf()`, `sf.create()`, `sf.brand(primaryHex, accentHex?)`, `sf.dialog()`, `sf.toast()`, and `sf.tooltip()` from `starfallcss/helper` for conditional props, typed component recipes, WCAG AA live brand switching, and overlays (use `tip-accent` on `ui-tooltip` to avoid colliding with `ui-btn accent`).
- Maintain WCAG 2.1 AA contrast: use `bg:brand text:on-brand` (or `ui-btn primary`) for solid fills, and `text:primary` / `bg:primary/15` for foreground accents and translucent chips.
- Keep mobile and iOS Safari overflow-free: guard grid children with `min-w:0`, use `overflow-x: clip` + `overscroll-behavior-x: none`, prefer `cols:1 @lg:cols:3` for button-heavy cards, add `!shrink:1 min-w:0 max-w:full truncate` on long card-header badges, use `fixed top:0` (with shell `padding-top`) over `sticky` for top bars, and use `100lvh` on full-viewport fixed canvases.
- Always run `npx starfall check` after editing `.sf.css` or `data-sf` attributes to catch typos before finishing.
```

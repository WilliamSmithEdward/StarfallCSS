# StarfallCSS

**Twig-inspired declarative CSS in one standards-compliant HTML attribute.**

StarfallCSS brings Twig's best ideas (template inheritance via `extends`, named `@block` overrides, `@parent`, parameterized `@macro` rules, and `|` pipe filters) to modern native CSS (`@layer`, `@scope`, CSS Custom Properties, and `color-mix(in oklab, ...)`).

Every element gets styled through a single `data-sf` attribute that is 100% valid HTML5, works identically across React, Vue, Svelte, Angular, Astro, HTMX, Web Components, Twig, and Blade, and resolves inline overrides deterministically in pure CSS without `tailwind-merge` or `!important`.

---

## Why StarfallCSS?

- **One attribute, zero class soup:** Group `[template + variants] | [layout tweaks] | [states & breakpoints]` cleanly inside `data-sf`:
  ```html
  <button data-sf="btn primary lg | w:full @md:w:auto | hover:lift" aria-busy="false">
    Deploy Release
  </button>
  ```
- **Twig-style template inheritance:** Override just `@block surface` in a child template (or call `@parent;` to augment it) without risking breaking `@block layout` or focus accessibility.
- **Dynamic pipe filters (`|`):** Write `$color.primary | alpha(15%)` or `$color.primary | lighten(12%)`. Filters compile to native `color-mix(in oklab, ...)`, so they react live to CSS custom properties and dark mode.
- **Guaranteed overrides via native `@layer`:** Starfall emits rules into explicit Cascade Layers:
  ```css
  @layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;
  ```
  An inline utility like `pad:8` always overrides a template's `pad:4` in pure CSS.
- **Donut-scoped `@slot` children:** Style semantic child elements (`<header>`, `<footer>`, `<th>`, `<td>`) from a single parent attribute using native `@scope` without bleeding into nested components.
- **Dual-mode delivery:**
  - **0 KB Static Build Mode:** Vite plugin, PostCSS plugin, and standalone CLI (`starfall build`) emit pure `.css`.
  - **~2 KB Browser Micro-Runtime:** Optional drop-in `<script>` for zero-build HTML/CDN prototypes or 120fps arbitrary runtime values.
- **Zero-friction dynamic reactivity:**
  - **Built-in `@import "starfall:ui";` Starter Kit:** Get extendable `ui-card`, `ui-spotlight`, `ui-btn`, `ui-badge`, `ui-input`, `ui-prose`, `ui-kbd`, and `ui-skeleton` templates out of the box and override any `@block` with Twig inheritance.
  - **One-line `sf.pointer()`, `sf.scroll()`, `sf.morph()`, `sf.spring()`, & `sf.state()`:** Wire 3D tilt & cursor aurora (`sf.pointer(el, { tilt: 15 })`), viewport scroll progress (`sf.scroll(el)`), W3C View Transitions (`sf.morph(...)`), Hooke spring physics, and reactive JS Proxies directly to `data-sf`.
  - **Instant Tailwind Converter (`fromTailwind` / `tailwindToTemplate`):** Migrate existing Tailwind `class="..."` strings into readable piped `data-sf` attributes or structured `@template` blocks programmatically.
  - **Headless-UI & ARIA auto-states:** `open:`, `closed:`, `checked:`, and `current:` match native HTML5, ARIA, and Radix/Headless-UI `data-state="..."` attributes automatically.
  - **Reactive `@vars` & `@dark` blocks:** Declare `@vars { $mx: 50%; $hue: $color.primary; }` and `@dark { ... }` inside templates, pipe variables through filters (`$hue | alpha(20%)`), and update them live at 120fps via `sf.set()`.
  - **Inline parameterized calls & telepathic aliases:** Invoke `data-sf="card(pad: 8, radius: 2xl)"` and use natural one-word aliases (`bold`, `mono`, `pointer`, `skeleton`, `line-clamp:2`, `gradient-text`, `glow`, `group-hover:`, `container` + `@cq-md:`).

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
    <h3 data-sf="m:0 text:xl font:bold">Pro Plan</h3>
    <span data-sf="px:3 py:1 pill text:xs bg:accent/15 text:accent">Popular</span>
  </header>
  <p data-sf="m:0 text:sm text:muted">
    Portable across every framework and server template engine.
  </p>
</article>
```

### 3. Ergonomic `sf()`, `sf.vars()`, `sf.set()`, and `sf.toggle()` Helpers

```tsx
import { sf } from 'starfallcss/helper';

export function MeterCard({ isPinned, percent, hue }: { isPinned: boolean; percent: number; hue: string }) {
  return (
    <div data-sf={sf('glass-card | pad:6', { featured: isPinned }, sf.vars({ hue }))}>
      <div data-sf="w:full h:2 pill bg:surface-2 overflow:hidden">
        <div data-sf={sf('h:full pill bg:primary transition', { w: `${percent}%` })} />
      </div>
    </div>
  );
}

// Vanilla JS / HTMX / Web Components 120fps in-place updates:
cardEl.addEventListener('pointermove', (e) => {
  sf.set(cardEl, { $mx: `${e.offsetX}px`, $my: `${e.offsetY}px` });
});
sf.toggle(cardEl, 'featured');
```

---

## Integrations

### Vite Plugin

```ts
import { defineConfig } from 'vite';
import { starfallVite } from 'starfallcss/vite';

export default defineConfig({
  plugins: [
    starfallVite({
      templates: ['src/styles/app.sf.css'],
      scanDirs: ['src'],
    }),
  ],
});
```

### Standalone CLI

```bash
npx starfall build --templates src/styles/app.sf.css --content src --out dist/starfall.css
```

### Programmatic Compiler API

```ts
import { compileStarfall } from 'starfallcss';

const result = compileStarfall(sfTemplateSource, {
  content: [htmlSource],
  attribute: 'data-sf', // configurable (e.g. 'sf')
});

console.log(result.css);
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

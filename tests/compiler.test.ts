import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { fromTailwind, tailwindToTemplate } from '../src/core/converter.js';
import { extractTokensFromContent } from '../src/core/extractor.js';

describe('Starfall Compiler & Inheritance Engine', () => {
  it('emits deterministic @layer ordering and resolves multi-level block inheritance with @parent', () => {
    const source = `
      @template card(pad: 6) {
        @block layout {
          @apply col gap:4;
          padding: $space(pad);
        }
        @block surface {
          background: $color.surface;
          border: 1px solid $color.border;
          border-radius: $radius.xl;
        }
      }

      @template glass-card extends card {
        @block surface {
          @parent;
          background: $color.surface | alpha(60%);
          backdrop-filter: blur(16px);
        }
      }

      @template compact-glass(pad: 3) extends glass-card {}
    `;

    const markup = `<div data-sf="compact-glass | pad:8 @md:pad:10 !radius:full"></div>`;
    const result = compileStarfall(source, { content: [markup] });

    expect(result.diagnostics).toHaveLength(0);
    expect(result.css).toContain(
      '@layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;'
    );

    // glass-card keeps parent's border & border-radius via @parent, plus adds backdrop-filter
    expect(result.layers.templates).toContain('[data-sf~="glass-card"]');
    expect(result.layers.templates).toContain('border-radius: var(--sf-radius-xl);');
    expect(result.layers.templates).toContain('backdrop-filter: blur(16px);');

    // compact-glass overrides parameter default pad: 3 without rewriting @block layout
    const compactIdx = result.layers.templates.indexOf('[data-sf~="compact-glass"]');
    expect(compactIdx).toBeGreaterThan(-1);
    const compactSlice = result.layers.templates.slice(compactIdx);
    expect(compactSlice).toContain('padding: var(--sf-space-3);');

    // Inline tokens route to utilities, states, and overrides layers respectively
    expect(result.layers.utilities).toContain('[data-sf~="pad:8"]');
    expect(result.layers.states).toContain('[data-sf~="@md:pad:10"]');
    expect(result.layers.overrides).toContain('[data-sf~="!radius:full"]');
  });

  it('compiles reactive @vars, inline parameterized template calls, animations, container queries, and group-hover', () => {
    const source = `
      @template spotlight(pad: 5) {
        @vars {
          $mx: 50%;
          $my: 50%;
          $hue: $color.primary;
        }
        padding: $space(pad);
        background: radial-gradient(240px circle at $mx $my, ($hue | alpha(20%)), transparent);
      }
    `;

    const markup = `
      <div data-sf="spotlight(pad: 10) container group | animate:rise delay:150">
        <div data-sf="col @cq-md:row group-hover:x:4px gradient-text">Title</div>
      </div>
    `;

    const result = compileStarfall(source, { content: [markup] });
    expect(result.diagnostics).toHaveLength(0);
    expect(result.layers.templates).toContain('--sf-mx: 50%;');
    expect(result.layers.templates).toContain('--sf-hue: var(--sf-color-primary);');
    // Inline parameterized call with human whitespace uses substring selector and pad: 10
    expect(result.layers.templates).toContain('[data-sf*="spotlight(pad: 10)"]');
    expect(result.layers.templates).toContain('padding: var(--sf-space-10);');
    // Container query & group-hover
    expect(result.layers.utilities).toContain('container-type: inline-size;');
    expect(result.layers.states).toContain('@container (min-width: 480px)');
    expect(result.layers.states).toContain(':where([data-sf~="group"]:hover) [data-sf~="group-hover:x:4px"]');
    // Tree-shaken keyframe emitted only for sf-rise (not sf-spin)
    expect(result.css).toContain('@keyframes sf-rise');
    expect(result.css).not.toContain('@keyframes sf-spin');
  });

  it('provides helpful "Did you mean?" suggestions for typos in @apply and extends', () => {
    const result = compileStarfall(`
      @template base-card { @apply pad:4; }
      @template child-card extends base-crd {
        @apply padd:6;
      }
    `);

    expect(result.diagnostics.some((d) => d.message.includes('Did you mean "base-card"?'))).toBe(
      true
    );
    expect(result.diagnostics.some((d) => d.message.includes('Did you mean "pad:4"?'))).toBe(
      true
    );
  });

  it('supports @import "starfall:ui", @dark/@container blocks, telepathic shorthands, and safe Shadow-DOM :host inheritance', () => {
    const result = compileStarfall(
      `
      @import "starfall:ui";

      @template custom-card extends ui-card {
        @block surface {
          @parent;
          border-color: $color.accent | alpha(45%);
        }
        @dark {
          box-shadow: $shadow.lg;
        }
        @container md {
          flex-direction: row;
        }
      }
      `,
      {
        content: [
          `<div data-sf="custom-card | bold mono pointer round:xl backdrop:md middle"></div>`,
        ],
      }
    );

    expect(result.diagnostics).toHaveLength(0);
    expect(result.templates).toContain('ui-card');
    expect(result.templates).toContain('ui-prose');
    expect(result.templates).toContain('custom-card');
    expect(result.layers.templates).toContain(':where([data-theme="dark"], :host([data-theme="dark"]), .dark) [data-sf~="custom-card"]');
    expect(result.layers.templates).toContain('@container (min-width: 480px)');
    // ui-btn preserves inline-flex when combining @apply inline-row middle
    const uiBtnIdx = result.layers.templates.indexOf('[data-sf~="ui-btn"]');
    const uiBtnBlock = result.layers.templates.slice(uiBtnIdx, uiBtnIdx + 220);
    expect(uiBtnBlock).toContain('display: inline-flex;');
    expect(uiBtnBlock).not.toContain('display: flex;');
    // Standalone middle emits :where([data-sf~="middle"]) { display: flex; }
    expect(result.layers.utilities).toContain(':where([data-sf~="middle"])');
    // Unconditional :host is NOT on the light-theme token block so Shadow Hosts inherit dark mode cleanly
    expect(result.layers.tokens).toContain(':root, [data-theme="light"], :host([data-theme="light"]), .light');
  });

  it('converts Tailwind utility strings into pipe-grouped attributes and Twig @template blocks that compile cleanly', () => {
    const tw =
      'flex items-center justify-between gap-4 px-6 py-4 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700 text-sm font-semibold hover:-translate-y-1 md:grid-cols-3 data-[state=open]:border-indigo-500 line-clamp-2';

    const conv = fromTailwind(tw);
    expect(conv.attribute).toContain('|');
    expect(conv.layout).toContain('row');
    expect(conv.layout).toContain('between');
    expect(conv.surface).toContain('glass');
    expect(conv.typography).toContain('line-clamp:2');
    expect(conv.states).toContain('hover:lift');
    expect(conv.states).toContain('@md:cols:3');
    expect(conv.states).toContain('open:border:primary');
    expect(conv.outputCount).toBeLessThan(conv.inputCount);

    const refactored = tailwindToTemplate('saas-header', tw);
    expect(refactored.templateCss).toContain('@template saas-header');
    expect(refactored.templateCss).toContain('@block layout');
    expect(refactored.templateCss).toContain('@block surface');

    const compiled = compileStarfall(refactored.templateCss);
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).toContain('[data-sf~="saas-header"]');
    expect(compiled.layers.templates).toContain('[data-state="open"]');
    expect(compiled.layers.templates).toContain('-webkit-line-clamp: 2;');
  });

  it('compiles donut-scoped @slot rules and scoped variants', () => {
    const source = `
      @template panel {
        @apply col gap:4 pad:6;

        @slot header {
          @apply row between center;
        }
        @slot actions {
          @apply row gap:2;
        }

        @variant tone {
          primary {
            border-color: $color.primary;
          }
        }
      }
    `;

    const result = compileStarfall(source);
    expect(result.layers.slots).toContain(
      '@scope ([data-sf~="panel"]) to ([data-sf~="panel"])'
    );
    expect(result.layers.slots).toContain('header, [data-sf-slot="header"]');
    expect(result.layers.slots).toContain('[data-sf-slot="actions"]');
    expect(result.layers.variants).toContain(
      '[data-sf~="panel"]:is([data-sf~="primary"], [data-sf~="tone:primary"])'
    );
  });

  it('supports custom attribute names like sf="..."', () => {
    const result = compileStarfall(
      `@template pill { @apply px:3 py:1 radius:full; }`,
      {
        attribute: 'sf',
        content: [`<span sf="pill | bg:primary/20">New</span>`],
      }
    );

    expect(result.layers.templates).toContain('[sf~="pill"]');
    expect(result.layers.utilities).toContain('[sf~="bg:primary/20"]');
  });

  it('extracts tokens from HTML, JSX template literals, Vue bindings, and sf() helper calls', () => {
    const sampleTsx = `
      export function Card({ active, count }) {
        return (
          <section data-sf={\`card | pad:6 \${active ? 'ring:primary' : 'opacity:80'}\`}>
            <div data-sf={sf('grid gap:4', { elevated: active, 'bg:surface-2': true })} />
            <div :data-sf="sf('row gap:3', { highlighted: active })" />
            <span data-sf="text:sm font:semibold | hover:text:primary">Title</span>
          </section>
        );
      }
      modal.setAttribute('data-sf', 'fixed inset:0 backdrop:md');
      const tplHtml = \`<button data-sf="row \${isActive ? 'bg:primary/18 border:primary/45' : 'bg:transparent'}">Go</button>\`;
    `;

    const tokens = extractTokensFromContent(sampleTsx);
    expect(tokens.has('card')).toBe(true);
    expect(tokens.has('pad:6')).toBe(true);
    expect(tokens.has('ring:primary')).toBe(true);
    expect(tokens.has('opacity:80')).toBe(true);
    expect(tokens.has('grid')).toBe(true);
    expect(tokens.has('gap:4')).toBe(true);
    expect(tokens.has('elevated')).toBe(true);
    expect(tokens.has('bg:surface-2')).toBe(true);
    expect(tokens.has('hover:text:primary')).toBe(true);
    expect(tokens.has('row')).toBe(true);
    expect(tokens.has('gap:3')).toBe(true);
    expect(tokens.has('highlighted')).toBe(true);
    expect(tokens.has('fixed')).toBe(true);
    expect(tokens.has('inset:0')).toBe(true);
    expect(tokens.has('backdrop:md')).toBe(true);
    expect(tokens.has('bg:primary/18')).toBe(true);
    expect(tokens.has('border:primary/45')).toBe(true);
    expect(tokens.has('bg:transparent')).toBe(true);
    expect(tokens.has("gap:3',")).toBe(false);
    expect(tokens.has('|')).toBe(false);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PLAYGROUND_PRESETS } from '../demo/app/presets.js';
import { TUTORIAL_CHAPTERS } from '../demo/app/tutorial.js';
import { compileStarfall } from '../src/core/compiler.js';
import { convertTailwindMarkup, fromTailwind, tailwindToTemplate } from '../src/core/converter.js';
import { extractCheckableSpans, extractTokensFromContent } from '../src/core/extractor.js';
import {
  auditThemeContrastFromAst,
  compileStarfallAst,
  generateTypesFromAst,
  parseStarfall,
} from '../src/index.js';
import {
  analyzeStarfallAttribute,
  auditInlineAttributeContrast,
  auditThemeContrast,
  evaluateContrastPair,
  explainStarfall,
  findAttributeConflicts,
  fixStarfallAttribute,
  generateStarfallTypes,
  inspectStarfallCapabilities,
  inspectStarfallSchema,
  inspectStarfallTemplate,
  validateStarfallAttribute,
} from '../src/core/typegen.js';
import { runCli } from '../src/integrations/cli.js';
import { collectProjectFiles, loadStarfallTemplates } from '../src/integrations/fs-scan.js';
import { starfallPostcss, type MinimalPostcssAtRule } from '../src/integrations/postcss.js';
import { starfallVite } from '../src/integrations/vite.js';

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
    expect(result.layers.states).toContain(
      ':where([data-sf~="group"]:hover) [data-sf~="group-hover:x:4px"]'
    );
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
    expect(result.diagnostics.some((d) => d.message.includes('Did you mean "pad:6"?'))).toBe(true);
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
          `<div data-sf="custom-card | bold mono pointer round:xl backdrop:md middle"><button data-sf="ui-btn">Go</button></div>`,
        ],
      }
    );

    expect(result.diagnostics).toHaveLength(0);
    expect(result.templates).toContain('ui-card');
    expect(result.templates).toContain('ui-prose');
    expect(result.templates).toContain('custom-card');
    expect(result.layers.templates).toContain(
      ':where([data-theme="dark"], :host([data-theme="dark"]), .dark) [data-sf~="custom-card"]'
    );
    expect(result.layers.templates).toContain('@container (min-width: 480px)');
    // ui-btn preserves inline-flex when combining @apply inline-row middle
    const uiBtnIdx = result.layers.templates.indexOf('[data-sf~="ui-btn"]');
    const uiBtnBlock = result.layers.templates.slice(uiBtnIdx, uiBtnIdx + 220);
    expect(uiBtnBlock).toContain('display: inline-flex;');
    expect(uiBtnBlock).not.toContain('display: flex;');
    // Standalone middle emits :where([data-sf~="middle"]) { display: flex; }
    expect(result.layers.utilities).toContain(':where([data-sf~="middle"])');
    // Unconditional :host is NOT on the light-theme token block so Shadow Hosts inherit dark mode cleanly
    expect(result.layers.tokens).toContain(
      ':root, [data-theme="light"], :host([data-theme="light"]), .light'
    );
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

  it('compiles multi-part compound components with single-attribute @slot tokens, variant-scoped slots, state-scoped slots, and .d.ts typegen', () => {
    const compoundSource = `
      @template app-sidebar {
        @block layout {
          @apply col gap:2 p:3;
          width: 240px;
        }
        @block surface {
          background: $color.surface;
          border: 1px solid $color.border;
        }

        @slot item {
          @apply row center gap:3 px:3 py:2 radius:lg;
        }
        @slot label {
          @apply truncate;
        }

        @variant collapsed {
          width: 68px;

          @slot item {
            @apply justify:center px:0;
          }
          @slot label {
            @apply hidden;
          }
        }
      }

      @template glass-sidebar extends app-sidebar {
        @block surface {
          @parent;
          backdrop-filter: blur(16px);
        }
      }

      @template disclosure {
        @slot chevron {
          transition: transform 160ms ease;
        }
        @state open {
          @slot chevron {
            transform: rotate(180deg);
          }
        }
      }
    `;

    const markup = `
      <aside data-sf="glass-sidebar collapsed">
        <button data-sf="@item | bold"><span data-sf="@label">Overview</span></button>
      </aside>
    `;

    const compiled = compileStarfall(compoundSource, { content: [markup] });
    expect(compiled.diagnostics).toHaveLength(0);

    // Single-attribute @item and @label slot selectors inside @layer sf.slots
    expect(compiled.layers.slots).toContain('[data-sf~="@item"]');
    expect(compiled.layers.slots).toContain('[data-sf~="@label"]');

    // Variant-scoped @scope rule inside @layer sf.variants inherited onto glass-sidebar!
    expect(compiled.layers.variants).toContain(
      '@scope ([data-sf~="glass-sidebar"][data-sf~="collapsed"]) to ([data-sf~="glass-sidebar"])'
    );
    // State-scoped @scope rule for disclosure open state rotating @chevron
    expect(compiled.layers.variants).toContain('transform: rotate(180deg);');
    // Inline override `bold` on `@item` compiles into sf.utilities cleanly
    expect(compiled.layers.utilities).toContain('[data-sf~="bold"]');

    // TypeScript .d.ts Typegen includes inherited blocks, variants, and @slot tokens
    const typegen = generateStarfallTypes(compoundSource);
    expect(typegen.dts).toContain("'glass-sidebar'");
    expect(typegen.dts).toContain("'glass-sidebar collapsed'");
    expect(typegen.dts).toContain("'@item'");
    expect(typegen.dts).toContain("'@label'");
    expect(typegen.dts).toContain("'@chevron'");
    expect(typegen.dts).toContain('namespace React');

    const glassEntry = typegen.schema.find((s) => s.name === 'glass-sidebar');
    expect(glassEntry?.blocks).toEqual(['layout', 'surface']);
    expect(glassEntry?.variants).toContain('collapsed');
    expect(glassEntry?.slots).toEqual(['@item', '@label']);

    // Validate attribute typo checker across templates, variants, @slots, and utilities
    expect(validateStarfallAttribute('glass-sidebar collapsed | bold', typegen)).toHaveLength(0);
    const typos = validateStarfallAttribute('glas-sidebar colapsed @itm shado:lg', typegen);
    expect(typos).toHaveLength(4);
    expect(typos[0].message).toContain('Did you mean "glass-sidebar"?');
    expect(typos[1].message).toContain('Did you mean "collapsed"?');
    expect(typos[2].message).toContain('Did you mean "@item"?');
    expect(typos[3].message).toContain('Did you mean "shadow:lg"?');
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
    expect(result.layers.slots).toContain('@scope ([data-sf~="panel"]) to ([data-sf~="panel"])');
    expect(result.layers.slots).toContain('header, [data-sf~="@header"], [data-sf-slot="header"]');
    expect(result.layers.slots).toContain('[data-sf~="@actions"], [data-sf-slot="actions"]');
    expect(result.layers.variants).toContain(
      '[data-sf~="panel"]:is([data-sf~="primary"], [data-sf~="tone:primary"])'
    );
  });

  it('supports custom attribute names like sf="..."', () => {
    const result = compileStarfall(`@template pill { @apply px:3 py:1 radius:full; }`, {
      attribute: 'sf',
      content: [`<span sf="pill | bg:primary/20">New</span>`],
    });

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

  it('supports unified @md and @cq-md nested blocks and zero-config CLI init, build, and check', () => {
    const responsiveTpl = compileStarfall(`
      @template shell {
        @apply col gap:3;
        @md {
          @apply hstack between pad:8;
        }
        @cq-md {
          @apply cols:2;
        }
      }
    `);
    expect(responsiveTpl.diagnostics).toHaveLength(0);
    expect(responsiveTpl.layers.templates).toContain('@media (min-width: 768px)');
    expect(responsiveTpl.layers.templates).toContain('@container (min-width: 480px)');

    // Zero-config CLI workflow in a temporary project directory
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-cli-'));
    try {
      expect(runCli(['init'], tmpDir)).toBe(0);
      expect(fs.existsSync(path.join(tmpDir, 'starfall.sf.css'))).toBe(true);

      // Write clean HTML using starter template + relative @import
      fs.writeFileSync(
        path.join(tmpDir, 'extra.sf.css'),
        '@template chip { @apply inline-row px:2 py:1 pill; }',
        'utf8'
      );
      fs.appendFileSync(path.join(tmpDir, 'starfall.sf.css'), '\n@import "./extra.sf.css";\n');
      fs.writeFileSync(
        path.join(tmpDir, 'index.html'),
        '<div data-sf="hero-card | pad:6"><span data-sf="chip">OK</span></div>',
        'utf8'
      );

      expect(runCli(['check'], tmpDir)).toBe(0);
      expect(runCli(['build', '--types', 'starfall-env.d.ts'], tmpDir)).toBe(0);
      expect(fs.existsSync(path.join(tmpDir, 'starfall.css'))).toBe(true);
      expect(fs.readFileSync(path.join(tmpDir, 'starfall-env.d.ts'), 'utf8')).toContain("'chip'");

      // Introduce typos (including inside grouped hover:(...) modifiers) and confirm `starfall check` catches & `--fix` repairs them!
      fs.writeFileSync(
        path.join(tmpDir, 'index.html'),
        '<div data-sf="hero-crd | padd:6 hover:(lfit bg:primry/20)">Typo</div>',
        'utf8'
      );
      expect(runCli(['check'], tmpDir)).toBe(1);
      expect(runCli(['check', '--fix'], tmpDir)).toBe(0);
      expect(fs.readFileSync(path.join(tmpDir, 'index.html'), 'utf8')).toBe(
        '<div data-sf="hero-card | pad:6 hover:(lift bg:primary/20)">Typo</div>'
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports bare @vars declarations, multi-trait extends, comma-grouped @variants, and grouped Tailwind conversion', () => {
    const src = `
      @template focusable { &:focus-visible { outline: 2px solid $color.primary; } }
      @template base { @block layout { @apply row; } }
      @template action extends base, focusable {
        @vars {
          $mx;
          $my;
        }
        @variant sm, compact {
          @apply px:2 py:1 text:xs;
        }
      }
    `;
    const compiled = compileStarfall(src);
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).not.toContain('--sf-mx: ;');
    expect(compiled.layers.templates).toContain('outline: 2px solid var(--sf-color-primary);');
    expect(compiled.layers.variants).toContain('[data-sf~="action"][data-sf~="sm"]');
    expect(compiled.layers.variants).toContain('[data-sf~="action"][data-sf~="compact"]');

    const types = generateStarfallTypes(src);
    expect(types.dts).toContain("'$mx'");
    expect(types.dts).toContain("'$my'");

    // fromTailwind collapses 2+ shared state/breakpoint prefixes into grouped modifiers
    const conv = fromTailwind(
      'flex space-y-4 divide-y disabled:opacity-50 disabled:pointer-events-none md:px-6 md:py-4'
    );
    expect(conv.layout).toContain('space-y:4');
    expect(conv.surface).toContain('divide-y');
    expect(conv.states).toContain('disabled:(opacity:50 pointer:none)');
    expect(conv.states).toContain('@md:(px:6 py:4)');
  });

  it('imports templates across separate files via @import maps, source arrays, and pseudo/attribute @slots', () => {
    const tokensFile = `@theme { $color.primary: #10b981; } @template base-item { @apply row center gap:2; }`;
    const navFile = `
      @import "./tokens";
      @template nav-menu {
        @slot nav-item:hover {
          background: $color.surface-2;
        }
        @slot tab[aria-selected="true"] {
          color: $color.primary;
        }
      }
      @template child-item extends base-item {
        @apply px:3 py:2;
      }
    `;

    const result = compileStarfall(navFile, {
      imports: { 'tokens.sf.css': tokensFile },
    });
    expect(result.diagnostics).toHaveLength(0);
    expect(result.templates).toContain('base-item');
    expect(result.templates).toContain('child-item');
    expect(result.layers.slots).toContain('[data-sf~="@nav-item"]:hover');
    expect(result.layers.slots).toContain('[data-sf~="@tab"][aria-selected="true"]');

    // Also supports passing an array of separate template file contents directly
    const arrayResult = compileStarfall([
      tokensFile,
      '@template pill-item extends base-item { @apply pill; }',
    ]);
    expect(arrayResult.diagnostics).toHaveLength(0);
    expect(arrayResult.templates).toContain('pill-item');

    // explainStarfall classifies every token into its exact @layer tier
    const explained = explainStarfall(
      'child-item | pad:4 hover:lift !radius:none unknown-tok',
      result.templates.length ? [tokensFile, navFile] : ''
    );
    expect(explained.map((e) => e.layer)).toEqual([
      'sf.templates',
      'sf.utilities',
      'sf.states',
      'sf.overrides',
      'unknown',
    ]);
    expect(explained[0].detail).toContain('extends base-item');
  });

  it('tree-shakes unused starfall:ui templates when content is scanned and supports @state inheritance overrides', () => {
    const appSf = `
      @import "starfall:ui";
      @template my-btn extends ui-btn {
        @state hover {
          background: $color.surface-2;
        }
      }
    `;
    const pruned = compileStarfall(appSf, {
      content: [`<button data-sf="my-btn primary">Save</button>`],
    });
    expect(pruned.diagnostics).toHaveLength(0);
    // my-btn is emitted with its overridden hover state (replacing ui-btn's translateY(-1px))
    expect(pruned.layers.templates).toContain('[data-sf~="my-btn"]');
    expect(pruned.layers.templates).not.toContain('translateY(-1px)');
    // Unused stdlib templates (like ui-dialog, ui-prose, ui-accordion) are tree-shaken from CSS!
    expect(pruned.layers.templates).not.toContain('[data-sf~="ui-dialog"]');
    expect(pruned.layers.templates).not.toContain('[data-sf~="ui-prose"]');

    // When content is omitted (full library CSS build), all starfall:ui templates are emitted
    const unpruned = compileStarfall('@import "starfall:ui";');
    expect(unpruned.layers.templates).toContain('[data-sf~="ui-dialog"]');
  });

  it('migrates full HTML and JSX markup via convertTailwindMarkup and starfall migrate while preserving custom class hooks', () => {
    const jsx = `<div className="my-widget flex items-center justify-between p-5 rounded-2xl bg-slate-900"><section className="flex flex-col gap-2"><button className="px-4 py-2 rounded-lg bg-indigo-600 text-white disabled:opacity-50 disabled:pointer-events-none">Save</button></section></div>`;
    const migrated = convertTailwindMarkup(jsx);
    expect(migrated.convertedAttributes).toBe(3);
    expect(migrated.code).toContain(
      'className="my-widget" data-sf="row center between | pad:5 radius:2xl bg:surface"'
    );
    expect(migrated.code).toContain('<section data-sf="col gap:2">');
    expect(migrated.code).toContain(
      'data-sf="px:4 py:2 radius:lg bg:brand text:on-brand | disabled:(opacity:50 pointer:none)"'
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-migrate-'));
    try {
      const sampleFile = path.join(tmpDir, 'Card.tsx');
      fs.writeFileSync(sampleFile, jsx, 'utf8');
      expect(runCli(['migrate', '--write'], tmpDir)).toBe(0);
      const saved = fs.readFileSync(sampleFile, 'utf8');
      expect(saved).toContain('data-sf="row center between');
      expect(saved).toContain('className="my-widget"');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('expands multi-selector @slot pseudo/combinator suffixes accurately and compiles zero-JS @variant a + b compound variants', () => {
    const sfSource = `
      @template nav-card {
        @slot item {
          @apply hover:bg:primary/15 lift divide-y;
          &:focus-visible {
            outline: 2px solid $color.primary;
          }
        }

        @variant outline + primary {
          border-color: $color.primary;
          background: transparent;
          @slot item {
            color: $color.primary;
          }
        }
      }
    `;

    const result = compileStarfall(sfSource);
    expect(result.diagnostics).toHaveLength(0);
    // Every branch of the expanded @slot selector receives :hover, > :where(* + *), and :focus-visible
    expect(result.layers.slots).toContain('[data-sf~="@item"]:hover, [data-sf-slot="item"]:hover');
    expect(result.layers.slots).toContain(
      '[data-sf~="@item"] > :where(* + *), [data-sf-slot="item"] > :where(* + *)'
    );
    expect(result.layers.slots).toContain(
      '[data-sf~="@item"]:focus-visible, [data-sf-slot="item"]:focus-visible'
    );
    // Compound variant compiles to chained attribute selectors and donut-scoped slots
    expect(result.layers.variants).toContain(
      '[data-sf~="nav-card"][data-sf~="outline"][data-sf~="primary"]'
    );
    expect(result.layers.variants).toContain(
      '@scope ([data-sf~="nav-card"][data-sf~="outline"][data-sf~="primary"]) to ([data-sf~="nav-card"])'
    );

    const typegen = generateStarfallTypes(sfSource);
    expect(typegen.dts).toContain("'nav-card outline primary'");
    expect(validateStarfallAttribute('nav-card outline primary', typegen)).toHaveLength(0);
  });

  it('extracts Twig {{ ... }}, Svelte { ... }, and ERB <% ... %> interpolations and compiles PostCSS @import "starfall.css" with dts + HMR dependencies', () => {
    const twigAndErb = `
      <article data-sf="glass-card {{ plan.featured ? 'featured' : 'bg:primary/15' }} | pad:7">
        <span data-sf="badge {active ? 'ring:accent' : 'opacity:60'}">Svelte</span>
        <div data-sf="row <%= compact ? 'gap:2' : 'gap:6' %>">ERB</div>
      </article>
    `;
    const tokens = extractTokensFromContent(twigAndErb);
    expect(tokens).toEqual(
      new Set([
        'glass-card',
        'featured',
        'bg:primary/15',
        'pad:7',
        'badge',
        'ring:accent',
        'opacity:60',
        'row',
        'gap:2',
        'gap:6',
      ])
    );

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-postcss-'));
    try {
      const tplFile = path.join(tmpDir, 'theme.sf.css');
      const twigFile = path.join(tmpDir, 'card.html.twig');
      fs.writeFileSync(
        tplFile,
        `@template glass-card { @apply pad:4 radius:xl; @variant featured { border-color: $color.accent; } }`,
        'utf8'
      );
      fs.writeFileSync(twigFile, twigAndErb, 'utf8');

      let replacedCss = '';
      const messages: Array<Record<string, unknown>> = [];
      const mockImportRule: MinimalPostcssAtRule = {
        params: '"starfall.css"',
        replaceWith(css) {
          replacedCss = css;
        },
      };
      const plugin = starfallPostcss({ rootDir: tmpDir, dts: 'starfall-env.d.ts' });
      plugin.Once(
        {
          source: { input: { file: path.join(tmpDir, 'globals.css') } },
          toString: () => '@import "starfall.css";',
          walkAtRules(name, cb) {
            if (name === 'import') cb(mockImportRule);
          },
        },
        { result: { messages } }
      );

      expect(replacedCss).toContain('[data-sf~="glass-card"]');
      expect(replacedCss).toContain('[data-sf~="bg:primary/15"]');
      expect(replacedCss).toContain('[data-sf~="gap:6"]');
      expect(fs.existsSync(path.join(tmpDir, 'starfall-env.d.ts'))).toBe(true);
      expect(messages.some((m) => m.type === 'dependency' && m.file === tplFile)).toBe(true);
      expect(messages.some((m) => m.type === 'dir-dependency')).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('compiles starfall:ui ui-table, ui-progress, ui-btn outline, and ui-badge danger while tree-shaking unused primitives', () => {
    const compiled = compileStarfall('@import "starfall:ui";', {
      content: [
        `<table data-sf="ui-table striped compact"><thead><tr><th>Node</th></tr></thead><tbody><tr><td>us-east</td></tr></tbody></table>
         <div data-sf="ui-progress success | $value:84%"><div data-sf="@bar"></div></div>
         <button data-sf="ui-btn outline">Cancel</button>
         <span data-sf="ui-badge danger">Alert</span>`,
      ],
    });

    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.emittedTemplates).toEqual(['ui-btn', 'ui-badge', 'ui-table', 'ui-progress']);
    expect(compiled.layers.variants).toContain('[data-sf~="ui-btn"][data-sf~="outline"]');
    expect(compiled.layers.variants).toContain('[data-sf~="ui-badge"][data-sf~="danger"]');
    expect(compiled.layers.slots).toContain(
      '@scope ([data-sf~="ui-table"]) to ([data-sf~="ui-table"])'
    );
    expect(compiled.layers.slots).toContain('width: var(--sf-value);');

    const explained = explainStarfall(
      'ui-btn outlne | bg:primry/20 @md:colls:4',
      '@import "starfall:ui";'
    );
    expect(explained.filter((e) => e.layer === 'unknown').map((e) => e.suggestion)).toEqual([
      'outline',
      'bg:primary/20',
      '@md:cols:4',
    ]);
  });

  it('compiles zero-JS @default template variants into sf.templates/sf.slots and maps outline-none / accent-* in fromTailwind', () => {
    const sfSrc = `
      @template status-pill {
        @apply inline-row center pill;

        @variant tone {
          neutral {
            background: $color.surface-2;
            @slot dot {
              background: $color.muted;
            }
          }
          success {
            background: $color.success;
            @slot dot {
              background: $color.on-brand;
            }
          }
        }

        @variant size {
          sm { @apply px:2 py:0.5 text:xs; }
          lg { @apply px:4 py:1.5 text:sm; }
        }

        @default tone:neutral, size:sm;
      }

      @template ok-pill extends status-pill {
        @default tone:success;
      }
    `;

    const res = compileStarfall(sfSrc);
    expect(res.diagnostics).toHaveLength(0);
    // status-pill receives neutral + sm in sf.templates, and neutral's @slot dot in sf.slots
    expect(res.layers.templates).toContain('background: var(--sf-color-surface-2);');
    expect(res.layers.templates).toContain('padding-inline: var(--sf-space-2);');
    expect(res.layers.slots).toContain('background: var(--sf-color-muted);');
    // ok-pill overrides tone default to success while inheriting size:sm default!
    expect(res.layers.templates).toContain('[data-sf~="ok-pill"]');
    expect(res.layers.templates).toContain('background: var(--sf-color-success);');

    const twInput = fromTailwind(
      'w-full bg-transparent outline-none resize-none accent-indigo-500'
    );
    expect(twInput.attribute).toBe('w:full bg:transparent outline:none resize:none accent:primary');
  });

  it('supports surgical slot-level @block inheritance and @parent splicing across 3-tier production component hierarchies', () => {
    const sfSrc = `
      @template data-grid {
        @block frame {
          border: 1px solid $color.border;
          border-radius: $radius.xl;
        }

        @slot toolbar {
          @apply row between center;
          @block density {
            padding: 12px 16px;
          }
          @block chrome {
            border-bottom: 1px solid $color.border;
          }
        }

        @slot cell {
          text-align: left;
          @block spacing {
            padding: 12px 16px;
          }
          @block typography {
            font-size: $text.sm;
            color: $color.fg;
          }
        }
      }

      // Generation 2: overrides only @block typography inside @slot cell (preserving base text-align + @block spacing + @slot toolbar)
      @template telemetry-ledger extends data-grid {
        @slot cell {
          @block typography {
            font-family: $font.mono;
            font-variant-numeric: tabular-nums;
          }
        }
      }

      // Generation 3: extends @block spacing via @parent inside @slot cell while keeping Generation 2's tabular mono typography!
      @template incident-triage-grid extends telemetry-ledger {
        @block frame {
          @parent;
          border-color: $color.danger;
        }
        @slot cell {
          @block spacing {
            @parent;
            padding-block: 6px;
          }
        }
      }
    `;

    const res = compileStarfall(sfSrc);
    expect(res.diagnostics).toHaveLength(0);

    // Extract the donut @scope block for incident-triage-grid
    const scopeStart = res.layers.slots.indexOf(
      '@scope ([data-sf~="incident-triage-grid"]) to ([data-sf~="incident-triage-grid"])'
    );
    expect(scopeStart).toBeGreaterThanOrEqual(0);
    const triageSlots = res.layers.slots.slice(scopeStart);

    // Inherits @slot toolbar untouched from generation 1
    expect(triageSlots).toContain('border-bottom: 1px solid var(--sf-color-border);');
    // Preserves base declaration (`text-align: left`), splices @parent in @block spacing, and preserves generation 2 @block typography!
    expect(triageSlots).toContain('text-align: left;');
    expect(triageSlots).toContain('padding: 12px 16px;');
    expect(triageSlots).toContain('padding-block: 6px;');
    expect(triageSlots).toContain('font-family: var(--sf-font-mono);');
    expect(triageSlots).toContain('font-variant-numeric: tabular-nums;');
    expect(triageSlots).not.toContain('font-size: var(--sf-text-sm);');

    // Typegen indexes slot-level @blocks and emits React, JSX (Preact/Solid/Astro), and svelteHTML augmentations
    const tg = generateStarfallTypes(sfSrc);
    expect(tg.dts).toContain("'@cell.spacing'");
    expect(tg.dts).toContain("'@cell.typography'");
    expect(tg.dts).toContain('declare namespace JSX');
    expect(tg.dts).toContain('declare namespace svelteHTML');

    const fixed = fixStarfallAttribute('telemetry-ledgr | @md:colls:3 hover:(lfit padd:4)', tg);
    expect(fixed.fixed).toBe('telemetry-ledger | @md:cols:3 hover:(lift pad:4)');
    expect(fixed.replacements).toHaveLength(4);
    expect(fixed.unresolved).toHaveLength(0);
  });

  it('guards against circular @include macro recursion without overflowing the stack', () => {
    const sfSrc = `
      @macro a {
        color: red;
        @include b;
      }
      @macro b {
        @include a;
      }
      @template loop-box {
        @include a;
      }
    `;
    const res = compileStarfall(sfSrc);
    expect(res.layers.templates).toContain('color: red;');
    expect(
      res.diagnostics.some((d) => d.message.includes('Circular @macro inclusion detected'))
    ).toBe(true);
  });

  it('respects custom attribute names inside conditional @apply rules in @template', () => {
    const sfSrc = `
      @template row-action {
        @apply group-hover:x:4px;
      }
    `;
    const res = compileStarfall(sfSrc, { attribute: 'sf' });
    expect(res.layers.templates).toContain(':where([sf~="group"]:hover) [sf~="row-action"]');
    expect(res.layers.templates).not.toContain('data-sf');
  });

  it('lazily resolves parameterized starfall:ui template calls during content tree-shaking', () => {
    const res = compileStarfall('@import "starfall:ui";', {
      content: ['<div data-sf="ui-card(pad: 8)"></div>'],
    });
    expect(res.layers.templates).toContain('[data-sf*="ui-card(pad: 8)"]');
    expect(res.layers.templates).not.toContain('[data-sf~="ui-card"] {');
  });

  it('compiles ui-dialog (drawer/sheet/danger/glass), ui-toast, and ui-tooltip with slots and variants', () => {
    const res = compileStarfall('@import "starfall:ui";', {
      content: [
        `<dialog data-sf="ui-dialog lg drawer glass danger"><header>Title</header><div data-sf="@body">Body</div><footer>Actions</footer></dialog>`,
        `<div data-sf="ui-toast-stack top-right"><div data-sf="ui-toast success glass"><span data-sf="@icon">OK</span><strong data-sf="@title">Done</strong></div></div>`,
        `<button data-tooltip="Saved!" data-sf="ui-tooltip bottom tip-accent">Save</button>`,
      ],
    });
    expect(res.diagnostics).toHaveLength(0);
    expect(res.layers.templates).toContain('[data-sf~="ui-dialog"]::backdrop');
    expect(res.layers.templates).toContain('@starting-style');
    expect(res.layers.variants).toContain('[data-sf~="ui-dialog"][data-sf~="drawer"]');
    expect(res.layers.variants).toContain('[data-sf~="ui-dialog"][data-sf~="danger"]');
    expect(res.layers.variants).toContain('[data-sf~="ui-toast"][data-sf~="success"]');
    expect(res.layers.templates).toContain('content: attr(data-tooltip);');
    expect(res.layers.variants).toContain('[data-sf~="ui-tooltip"][data-sf~="bottom"]');
    expect(res.layers.slots).toContain(
      '@scope ([data-sf~="ui-dialog"]) to ([data-sf~="ui-dialog"])'
    );
  });

  it('tracks transitively imported template partials in loadStarfallTemplates and reports exact line numbers in starfall check', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-cli-lines-'));
    try {
      const partialPath = path.join(tmpDir, 'buttons.sf.css');
      const mainPath = path.join(tmpDir, 'app.sf.css');
      const htmlPath = path.join(tmpDir, 'index.html');

      fs.writeFileSync(partialPath, '@template action-btn { padding: 8px; }\n', 'utf8');
      fs.writeFileSync(mainPath, '@import "./buttons.sf.css";\n', 'utf8');
      fs.writeFileSync(
        htmlPath,
        '<div\n  id="hero"\n  data-sf="action-btn padd:4"\n></div>\n',
        'utf8'
      );

      const loaded = loadStarfallTemplates(tmpDir, ['app.sf.css']);
      expect(loaded.files).toEqual([path.resolve(mainPath), path.resolve(partialPath)]);

      const warnings: string[] = [];
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation((msg: unknown) => {
        warnings.push(String(msg));
      });
      try {
        const code = runCli(['check', '-t', 'app.sf.css', '-c', 'index.html'], tmpDir);
        expect(code).toBe(1);
      } finally {
        warnSpy.mockRestore();
      }
      expect(warnings.some((w) => w.includes('[index.html:3:') && w.includes('padd:4'))).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('hoists external CSS @import rules to the very top before @layer declarations', () => {
    const res = compileStarfall(`
      @import "https://fonts.googleapis.com/css2?family=Inter";
      @template hero { padding: 12px; }
      body { margin: 0; }
    `);
    const importIdx = res.css.indexOf('@import "https://fonts.googleapis.com/css2?family=Inter";');
    const layerIdx = res.css.indexOf('@layer sf.reset');
    const bodyIdx = res.css.indexOf('body {');
    expect(importIdx).toBe(0);
    expect(layerIdx).toBeGreaterThan(importIdx);
    expect(bodyIdx).toBeGreaterThan(layerIdx);
  });

  it('emits structured diagnostic codes and suggestions for suspicious @block overrides, orphaned @parent, nested @slot, $token typos, @state/@default/@use typos, and unknown @layer', () => {
    const res = compileStarfall(
      `
      @import "starfall:ui";

      @layer sf.utilties {
        .broken { color: red; }
      }

      @template bad-card extends ui-card {
        @use ui-focs;

        @block surfaces {
          background: $color.primry;
          padding: $space(padd);
        }

        @block ghost-block {
          @parent;
          color: $color.fg;
        }

        @slot header {
          @slot actions {
            @apply row gap:2;
          }
        }

        @variant tone {
          subtle { background: $color.surface-2; }
        }

        @default tone:subtl;

        @state hvoer {
          opacity: 0.9;
        }
      }
      `,
      { file: 'components/cards.sf.css' }
    );

    const codes = res.diagnostics.map((d) => d.code);
    expect(codes).toContain('SF_UNKNOWN_LAYER');
    expect(codes).toContain('SF_UNKNOWN_TEMPLATE');
    expect(codes).toContain('SF_SUSPICIOUS_BLOCK');
    expect(codes).toContain('SF_ORPHAN_PARENT');
    expect(codes).toContain('SF_NESTED_SLOT');
    expect(codes).toContain('SF_UNKNOWN_TOKEN');
    expect(codes).toContain('SF_UNKNOWN_DEFAULT');
    expect(codes).toContain('SF_UNKNOWN_STATE');

    const layerDiag = res.diagnostics.find((d) => d.code === 'SF_UNKNOWN_LAYER');
    expect(layerDiag?.suggestion).toBe('sf.utilities');
    expect(layerDiag?.file).toBe('components/cards.sf.css');
    expect(layerDiag?.line).toBe(4);

    const blockDiag = res.diagnostics.find((d) => d.code === 'SF_SUSPICIOUS_BLOCK');
    expect(blockDiag?.token).toBe('surfaces');
    expect(blockDiag?.suggestion).toBe('surface');

    const useDiag = res.diagnostics.find((d) => d.code === 'SF_UNKNOWN_TEMPLATE');
    expect(useDiag?.suggestion).toBe('ui-focus');

    const tokenDiags = res.diagnostics.filter((d) => d.code === 'SF_UNKNOWN_TOKEN');
    expect(
      tokenDiags.some((d) => d.token === '$color.primry' && d.suggestion === '$color.primary')
    ).toBe(true);
    expect(
      tokenDiags.some((d) => d.token === '$space(padd)' && d.suggestion === '$space(pad)')
    ).toBe(true);

    const defDiag = res.diagnostics.find((d) => d.code === 'SF_UNKNOWN_DEFAULT');
    expect(defDiag?.suggestion).toBe('tone:subtle');

    const stateDiag = res.diagnostics.find((d) => d.code === 'SF_UNKNOWN_STATE');
    expect(stateDiag?.suggestion).toBe('hover');

    // Intentionally dynamic token piped into fallback() emits 0 warnings
    const cleanFallback = compileStarfall(`
      @template ext-cta {
        background: $external.cta | fallback(#6366f1);
      }
    `);
    expect(cleanFallback.diagnostics).toHaveLength(0);
    expect(cleanFallback.layers.templates).toContain(
      'background: var(--sf-external-cta, #6366f1);'
    );
  });

  it('compiles layer-safe @layer sf.<tier> / @raw(<tier>) escape-hatch blocks with full $token, pipe, and @apply evaluation', () => {
    const res = compileStarfall(
      `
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

      @raw(overrides) {
        .force-flush {
          padding: $space.0;
        }
      }
      `,
      {
        content: [
          '<div data-sf="grid cols:[240px_1fr] [border-color:$color.primary] [font-family:var(--brand\\_sans)]"></div>',
        ],
      }
    );

    expect(res.diagnostics).toHaveLength(0);
    expect(res.layers.reset).toContain('[data-sf*="grid"] > * {\n  min-width: 0;\n}');
    expect(res.layers.utilities).toContain('.chart-tooltip {');
    expect(res.layers.utilities).toContain(
      'border: 1px solid color-mix(in oklab, var(--sf-color-primary) 35%, transparent);'
    );
    expect(res.layers.utilities).toContain('grid-template-columns: 240px 1fr;');
    expect(res.layers.utilities).toContain('border-color: var(--sf-color-primary);');
    expect(res.layers.utilities).toContain('font-family: var(--brand_sans);');
    expect(res.layers.overrides).toContain('.force-flush {\n  padding: var(--sf-space-0);\n}');
  });

  it('supports CLI --json output, JSX/sf()/sf.create() validation without prop false-positives, and Vite/PostCSS diagnostic surfacing', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-agent-json-'));
    try {
      const partialPath = path.join(tmpDir, 'tokens.sf.css');
      const mainSfPath = path.join(tmpDir, 'app.sf.css');
      const tsxPath = path.join(tmpDir, 'Button.tsx');

      fs.writeFileSync(
        partialPath,
        '@import "starfall:ui";\n@template bad-ext extends ui-card {\n  @block surfaces {\n    color: $color.fg;\n  }\n}\n',
        'utf8'
      );
      fs.writeFileSync(mainSfPath, '@import "./tokens.sf.css";\n', 'utf8');
      fs.writeFileSync(
        tsxPath,
        [
          "import { sf } from 'starfallcss/helper';",
          "const recipe = sf.create('ui-btn', {",
          "  variants: { tone: ['primary', 'outlne'], size: ['sm', 'lg'] },",
          "  defaults: { tone: 'primary', size: 'sm' },",
          "  compound: [{ when: { tone: 'primary' }, apply: 'rng:accent' }],",
          '});',
          'export function Action({ tone, size, wide }: { tone?: "primary"; size?: "sm"; wide?: boolean }) {',
          "  sf.toast({ title: 'Saved Build Prose Ignored', tone: 'success' });",
          '  return (',
          "    <div data-sf={sf('ui-card', { padd: 4, hover: ['lfit'] })}>",
          '      <button data-sf={recipe({ tone, size }, "hver:lift")}>{tone}</button>',
          '    </div>',
          '  );',
          '}',
        ].join('\n'),
        'utf8'
      );

      const logs: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((msg: unknown) => {
        logs.push(String(msg));
      });
      try {
        const exitCode = runCli(['check', '--json'], tmpDir);
        expect(exitCode).toBe(1);
      } finally {
        logSpy.mockRestore();
      }

      expect(logs).toHaveLength(1);
      const parsed = JSON.parse(logs[0]) as {
        ok: boolean;
        diagnostics: Array<{
          code?: string;
          file?: string;
          line?: number;
          token?: string;
          suggestion?: string;
        }>;
      };
      expect(parsed.ok).toBe(false);

      // Imported partial reports exact file (`tokens.sf.css`) and line (`3`) for `@block surfaces`
      expect(
        parsed.diagnostics.some(
          (d) =>
            d.code === 'SF_SUSPICIOUS_BLOCK' &&
            d.file === 'tokens.sf.css' &&
            d.line === 3 &&
            d.suggestion === 'surface'
        )
      ).toBe(true);

      // JSX sf.create() and sf() typos caught with suggestions, while prop keys (tone, size) & sf.toast prose are NOT flagged!
      const tsxTokens = parsed.diagnostics
        .filter((d) => d.file === 'Button.tsx')
        .map((d) => d.token);
      expect(tsxTokens).toEqual(['outlne', 'rng:accent', 'padd:4', 'hover:lfit', 'hver:lift']);

      // starfall explain --json outputs machine-readable token tiers
      logs.length = 0;
      const explainSpy = vi.spyOn(console, 'log').mockImplementation((msg: unknown) => {
        logs.push(String(msg));
      });
      try {
        expect(runCli(['explain', 'ui-btn primary | px:8', '--json'], tmpDir)).toBe(0);
      } finally {
        explainSpy.mockRestore();
      }
      const explainedJson = JSON.parse(logs[0]) as {
        ok: boolean;
        tokens: Array<{ token: string; layer: string }>;
      };
      expect(explainedJson.ok).toBe(true);
      expect(explainedJson.tokens.map((t) => t.layer)).toEqual([
        'sf.templates',
        'sf.variants',
        'sf.utilities',
      ]);

      // Vite and PostCSS integrations surface diagnostics instead of dropping them
      const viteWarnings: string[] = [];
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation((msg: unknown) => {
        viteWarnings.push(String(msg));
      });
      try {
        const vitePlugin = starfallVite();
        vitePlugin.configResolved?.({ root: tmpDir });
        const resolvedId = vitePlugin.resolveId?.('starfall.css');
        expect(resolvedId).toBeTruthy();
        vitePlugin.load?.(resolvedId!);
      } finally {
        warnSpy.mockRestore();
      }
      expect(
        viteWarnings.some((w) => w.includes('tokens.sf.css:3') && w.includes('surfaces'))
      ).toBe(true);

      const postcssMessages: Array<Record<string, unknown>> = [];
      const mockRule: MinimalPostcssAtRule = {
        params: '"starfall.css"',
        replaceWith() {},
      };
      starfallPostcss({ rootDir: tmpDir }).Once(
        {
          toString: () => '@import "starfall.css";',
          walkAtRules(name, cb) {
            if (name === 'import') cb(mockRule);
          },
        },
        { result: { messages: postcssMessages } }
      );
      expect(
        postcssMessages.some(
          (m) => m.type === 'warning' && String(m.text).includes('tokens.sf.css:3')
        )
      ).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('compiles all three non-trivial composition blueprints (multi-part slot blocks, recursive donut @scope trees, and theme-aware reduced-motion choreography) cleanly', () => {
    const blueprintsSf = `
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
        @slot item {
          @apply hstack between gap:3 w:full radius:lg pointer select:none;
          transition: $row-motion | for(background-color, color);
          @block spacing { @apply px:3 py:2; }
          @block typography { font-size: $text.sm; color: $color.fg; }
        }
        @slot shortcut {
          @apply inline-row middle px:1.5 py:0.5 radius:xs mono text:xs shrink:0;
          background: $color.surface-3;
          color: $color.muted;
        }
        @variant dense {
          @slot search-bar { @apply px:3 py:2; }
          @slot item { @apply py:1.5 px:2.5 text:xs; }
        }
      }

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

      @template tree-node {
        @apply col;
        @slot row { @apply hstack between gap:2 px:2.5 py:1.5 radius:lg text:sm pointer; }
        @slot chevron { @apply mono text:xs transition; color: $color.muted; }
        @slot children { @apply col gap:0.5 pl:4 ml:2.5; border-left: 1px solid $color.border; }
        @state open {
          @slot chevron {
            transform: rotate(90deg);
            color: $color.primary;
          }
        }
      }

      @template interactive-callout {
        @vars {
          $mx: 50%;
          $my: 50%;
          $enter-motion: 220ms | ease(spring);
          $hover-motion: 180ms | ease(out);
        }
        @block layout { @apply relative col gap:3 p:5 radius:2xl overflow:hidden; }
        @block surface {
          background: radial-gradient(240px circle at $mx $my, ($color.primary | alpha(9%)), transparent 72%), $color.surface;
          border: 1px solid $color.border-strong;
          box-shadow: $shadow.sm;
          @dark {
            background: radial-gradient(260px circle at $mx $my, ($color.accent | alpha(18%)), transparent 72%), ($color.surface | alpha(86%));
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
          @motion-reduce {
            transition: none;
            transform: none;
          }
        }
      }
    `;

    const res = compileStarfall(blueprintsSf);
    expect(res.diagnostics).toHaveLength(0);
    expect(res.layers.slots).toContain(
      '@scope ([data-sf~="tree-node"]) to ([data-sf~="tree-node"])'
    );
    expect(res.layers.templates).toContain('@media (prefers-reduced-motion: reduce)');
    expect(res.layers.templates).toContain('@starting-style');

    // Dogfood check on the repository's own demo stylesheet, showcase gallery, and all 10 standalone sub-apps
    expect(
      runCli(
        [
          'check',
          '--strict',
          '-t',
          'demo/styles/starfall-site.sf.css',
          '-c',
          'demo/index.html',
          '-c',
          'demo/app/showcase-gallery.ts',
        ],
        process.cwd()
      )
    ).toBe(0);

    for (const appSlug of [
      'kissa',
      'verdant',
      'monolith',
      'solarium',
      'orbital',
      'chrono',
      'synth',
      'press',
      'nocturne',
      'glacier',
    ]) {
      const sfPath = `demo/apps/${appSlug}/${appSlug}.sf.css`;
      expect(
        runCli(['check', '--strict', '-t', sfPath, '-c', `demo/apps/${appSlug}`], process.cwd())
      ).toBe(0);

      const appSf = fs.readFileSync(path.resolve(process.cwd(), sfPath), 'utf8');
      const appCompiled = compileStarfall(appSf);
      expect(appCompiled.diagnostics).toHaveLength(0);
      expect(auditThemeContrast(appSf).ok).toBe(true);
    }
  });

  it('validates context-aware variant ownership (SF_MISMATCHED_VARIANT) and template parameter names (SF_UNKNOWN_PARAM)', () => {
    const sf = `
      @import "starfall:ui";

      @template metric-card(pad: 6, accent: primary) extends ui-card {
        @block layout {
          padding: $space(pad);
        }
        @variant highlighted {
          border-color: $color.primary;
        }
      }
    `;

    const typegen = generateStarfallTypes(sf);

    // `danger` exists on `ui-btn`/`ui-badge`, NOT on `ui-card`
    const mismatched = validateStarfallAttribute('ui-card danger', typegen);
    expect(mismatched).toHaveLength(1);
    expect(mismatched[0].code).toBe('SF_MISMATCHED_VARIANT');
    expect(mismatched[0].token).toBe('danger');
    expect(mismatched[0].message).toContain('glass');

    // Close typo on active template variant suggests from the active template's variants
    const variantTypo = explainStarfall('metric-card highlightd', typegen);
    const typoItem = variantTypo.find((t) => t.token === 'highlightd');
    expect(typoItem?.layer).toBe('unknown');
    expect(typoItem?.suggestion).toBe('highlighted');

    // Multi-template element accepts variants owned by ANY active template on the element
    expect(
      validateStarfallAttribute('ui-btn sm | ui-tooltip bottom tip-accent', typegen)
    ).toHaveLength(0);

    // Valid named parameter call passes with 0 warnings
    expect(
      validateStarfallAttribute('metric-card(pad: 8, accent: accent) highlighted', typegen)
    ).toHaveLength(0);

    // Unknown named parameter reports SF_UNKNOWN_PARAM with a full-token suggestion
    const badParam = validateStarfallAttribute('metric-card(padd: 8)', typegen);
    expect(badParam).toHaveLength(1);
    expect(badParam[0].code).toBe('SF_UNKNOWN_PARAM');
    expect(badParam[0].suggestion).toBe('metric-card(pad: 8)');

    // Unknown @slot token reports SF_UNKNOWN_SLOT with a tight @slot suggestion
    const badSlot = validateStarfallAttribute('@hedaer', typegen);
    expect(badSlot).toHaveLength(1);
    expect(badSlot[0].code).toBe('SF_UNKNOWN_SLOT');
    expect(badSlot[0].suggestion).toBe('@header');
  });

  it('exports inspectStarfallSchema, supports `starfall schema [--json] [--stdlib]`, and reports `replacements` in `check --fix --json`', () => {
    const sf = `
      @import "starfall:ui";
      @theme {
        $color.brand-custom: #10b981;
      }
      @macro soft-glow(hue: $color.primary) {
        box-shadow: $hue | glow(20px, 35%);
      }
      @template billing-card(pad: 6) extends ui-card {
        @vars { $tint: $color.primary; }
        @variant featured { border-color: $tint; }
        @slot badge { @apply text:xs bold; }
      }
    `;

    const projectOnly = inspectStarfallSchema(sf);
    expect(projectOnly.templates.map((t) => t.name)).toEqual(['billing-card']);
    expect(projectOnly.templates[0].extends).toBe('ui-card');
    expect(projectOnly.templates[0].variants).toContain('featured');
    expect(projectOnly.templates[0].variants).toContain('glass');
    expect(projectOnly.templates[0].slots).toContain('@badge');
    expect(projectOnly.templates[0].params).toEqual(['pad', 'radius']);
    expect(projectOnly.macros).toEqual([
      { name: 'soft-glow', params: [{ name: 'hue', defaultValue: '$color.primary' }] },
    ]);
    expect(projectOnly.themeTokens.default['color.brand-custom']).toBe('#10b981');
    expect(projectOnly.layers).toHaveLength(8);

    const withStdlib = inspectStarfallSchema(sf, { includeStdlib: true });
    expect(withStdlib.templates.some((t) => t.name === 'ui-btn' && t.isStdlib === true)).toBe(true);
    expect(withStdlib.templates.some((t) => t.name === 'billing-card' && !t.isStdlib)).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-schema-cli-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'app.sf.css'), sf, 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'index.html'),
        '<div data-sf="billing-card | padd:4">Hello</div>\n',
        'utf8'
      );

      const logOutput: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((msg: unknown) => {
        logOutput.push(String(msg));
      });
      try {
        expect(runCli(['schema', '--json'], tmpDir)).toBe(0);
        const schemaJson = JSON.parse(logOutput.pop()!) as {
          templates: Array<{ name: string }>;
          macros: Array<{ name: string; params: Array<{ name: string; defaultValue: string }> }>;
        };
        expect(schemaJson.templates.map((t) => t.name)).toEqual(['billing-card']);
        expect(schemaJson.macros).toEqual([
          { name: 'soft-glow', params: [{ name: 'hue', defaultValue: '$color.primary' }] },
        ]);

        expect(runCli(['schema', '--stdlib', '--json'], tmpDir)).toBe(0);
        const fullSchemaJson = JSON.parse(logOutput.pop()!) as {
          templates: Array<{ name: string; isStdlib?: boolean }>;
        };
        expect(fullSchemaJson.templates.some((t) => t.name === 'ui-card' && t.isStdlib)).toBe(true);

        expect(runCli(['check', '--fix', '--json'], tmpDir)).toBe(0);
        const fixJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          fixedCount: number;
          fixedFiles: number;
          replacements: Array<{ file: string; line: number; from: string; to: string }>;
        };
        expect(fixJson.ok).toBe(true);
        expect(fixJson.fixedCount).toBe(1);
        expect(fixJson.fixedFiles).toBe(1);
        expect(fixJson.replacements).toEqual([
          { file: 'index.html', line: 1, from: 'padd:4', to: 'pad:4' },
        ]);

        // Single-template deep inspection (programmatic & CLI)
        const inspected = inspectStarfallTemplate('billing-card', sf);
        expect(inspected.found).toBe(true);
        expect(inspected.template?.name).toBe('billing-card');
        expect(inspected.css).toContain('[data-sf~="billing-card"]');
        expect(inspected.css).not.toContain('[data-sf~="ui-btn"]');

        const missingInspect = inspectStarfallTemplate('billing-crd', sf);
        expect(missingInspect.found).toBe(false);
        expect(missingInspect.suggestion).toBe('billing-card');

        expect(runCli(['schema', 'billing-card', '--json'], tmpDir)).toBe(0);
        const singleSchemaJson = JSON.parse(logOutput.pop()!) as {
          found: boolean;
          template?: { name: string };
          css?: string;
        };
        expect(singleSchemaJson.found).toBe(true);
        expect(singleSchemaJson.template?.name).toBe('billing-card');
        expect(singleSchemaJson.css).toContain('[data-sf~="billing-card"]');

        expect(runCli(['schema', 'billing-crd', '--json'], tmpDir)).toBe(1);
        const missingSchemaJson = JSON.parse(logOutput.pop()!) as {
          found: boolean;
          suggestion?: string;
        };
        expect(missingSchemaJson.found).toBe(false);
        expect(missingSchemaJson.suggestion).toBe('billing-card');

        // Machine-readable Tailwind migration report (`starfall migrate --json`)
        fs.writeFileSync(
          path.join(tmpDir, 'Legacy.tsx'),
          '<div className="js-hook flex items-center gap-4 p-6">Hi</div>\n',
          'utf8'
        );
        expect(runCli(['migrate', '--json'], tmpDir)).toBe(0);
        const migrateJson = JSON.parse(logOutput.pop()!) as {
          dryRun: boolean;
          touchedFiles: number;
          convertedAttributes: number;
          files: Array<{ file: string; unmapped: string[] }>;
        };
        expect(migrateJson.dryRun).toBe(true);
        expect(migrateJson.touchedFiles).toBe(1);
        expect(migrateJson.convertedAttributes).toBe(1);
        expect(migrateJson.files[0].file).toBe('Legacy.tsx');
        expect(migrateJson.files[0].unmapped).toEqual(['js-hook']);

        // Attribute conflict detection & isolated CSS preview in analyzeStarfallAttribute & `starfall explain --json`
        const analysis = analyzeStarfallAttribute(
          'billing-card featured | pad:4 pad:8 @md:pad:10',
          sf
        );
        expect(analysis.ok).toBe(true);
        expect(analysis.conflicts).toEqual([
          {
            property: 'padding',
            scope: 'sf.utilities',
            tokens: ['pad:4', 'pad:8'],
            winner: 'pad:8',
          },
        ]);
        expect(analysis.css).toContain('[data-sf~="billing-card"]');
        expect(analysis.css).toContain('[data-sf~="pad:8"]');
        expect(analysis.css).not.toContain('[data-sf~="ui-btn"]');

        expect(runCli(['explain', 'billing-card | pad:4 pad:8', '--json'], tmpDir)).toBe(0);
        const explainAnalysisJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          conflicts: Array<{ property: string; tokens: string[]; winner: string }>;
          css: string;
        };
        expect(explainAnalysisJson.ok).toBe(true);
        expect(explainAnalysisJson.conflicts).toHaveLength(1);
        expect(explainAnalysisJson.conflicts[0].property).toBe('padding');
        expect(explainAnalysisJson.conflicts[0].winner).toBe('pad:8');
        expect(explainAnalysisJson.css).toContain('[data-sf~="billing-card"]');

        // `starfall check --json` validates `.ts` `sf()` / `sf.create()` calls and reports static attribute `conflicts`
        fs.writeFileSync(
          path.join(tmpDir, 'recipes.ts'),
          `import { sf } from 'starfallcss/helper';\nexport const badBtn = sf('billing-card | padd:4');\n`,
          'utf8'
        );
        fs.writeFileSync(
          path.join(tmpDir, 'conflict.html'),
          '<div data-sf="billing-card | pad:4 pad:8">Hi</div>\n',
          'utf8'
        );
        expect(runCli(['check', '--json'], tmpDir)).toBe(1);
        const checkTsJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          conflicts: Array<{ file: string; line: number; property: string; winner: string }>;
          diagnostics: Array<{ file?: string; line?: number; token?: string; suggestion?: string }>;
        };
        expect(checkTsJson.ok).toBe(false);
        expect(
          checkTsJson.diagnostics.some(
            (d) =>
              d.file === 'recipes.ts' &&
              d.line === 2 &&
              d.token === 'padd:4' &&
              d.suggestion === 'pad:4'
          )
        ).toBe(true);
        expect(
          checkTsJson.conflicts.some(
            (c) =>
              c.file === 'conflict.html' &&
              c.line === 1 &&
              c.property === 'padding' &&
              c.winner === 'pad:8'
          )
        ).toBe(true);

        // `starfall build --json` returns machine-readable build metadata
        expect(runCli(['build', '--out', 'out.css', '--json'], tmpDir)).toBe(0);
        const buildJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          out: string;
          emittedTemplates: string[];
          matchedUtilities: string[];
        };
        expect(buildJson.ok).toBe(true);
        expect(buildJson.out).toBe('out.css');
        expect(buildJson.emittedTemplates).toContain('billing-card');
        expect(buildJson.matchedUtilities).toContain('pad:8');

        // Built-in compiler capabilities manifest (programmatic & CLI)
        const caps = inspectStarfallCapabilities();
        expect(caps.layers).toHaveLength(8);
        expect(caps.pipes).toContain('elevation');
        expect(caps.states).toContain('has-checked');
        expect(caps.utilityKeys).toContain('pad');

        expect(runCli(['schema', '--capabilities', '--json'], tmpDir)).toBe(0);
        const capsJson = JSON.parse(logOutput.pop()!) as {
          pipes: string[];
          states: string[];
          utilityKeys: string[];
        };
        expect(capsJson.pipes).toContain('fluid');
        expect(capsJson.states).toContain('open');
        expect(capsJson.utilityKeys).toContain('cols');

        // CLI Tailwind-to-@template refactoring (`starfall migrate --template <name> "<classes>" --json`)
        expect(
          runCli(
            [
              'migrate',
              '--template',
              'promo-card',
              'flex flex-col gap-4 p-6 rounded-2xl hover:-translate-y-1',
              '--json',
            ],
            tmpDir
          )
        ).toBe(0);
        const tplMigrateJson = JSON.parse(logOutput.pop()!) as {
          name: string;
          templateCss: string;
          usageHtml: string;
          unmapped: string[];
        };
        expect(tplMigrateJson.name).toBe('promo-card');
        expect(tplMigrateJson.templateCss).toContain('@template promo-card');
        expect(tplMigrateJson.templateCss).toContain('@block layout');
        expect(tplMigrateJson.usageHtml).toContain('data-sf="promo-card"');
        expect(tplMigrateJson.unmapped).toEqual([]);

        // `explain --json` includes one-shot `fixed` attribute when unambiguous typos exist
        expect(runCli(['explain', 'billing-card | padd:4', '--json'], tmpDir)).toBe(1);
        const explainFixedJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          fixed?: string;
        };
        expect(explainFixedJson.ok).toBe(false);
        expect(explainFixedJson.fixed).toBe('billing-card | pad:4');

        // `check --strict --json` fails on same-scope property conflicts even when diagnostics === 0
        fs.writeFileSync(
          path.join(tmpDir, 'recipes.ts'),
          `import { sf } from 'starfallcss/helper';\nexport const goodBtn = sf('billing-card | pad:4');\n`,
          'utf8'
        );
        expect(runCli(['check', '--json'], tmpDir)).toBe(0);
        logOutput.pop();
        expect(runCli(['check', '--strict', '--json'], tmpDir)).toBe(1);
        const strictJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          diagnostics: unknown[];
          conflicts: Array<{ property: string }>;
        };
        expect(strictJson.ok).toBe(false);
        expect(strictJson.diagnostics).toHaveLength(0);
        expect(strictJson.conflicts).toHaveLength(1);

        // `starfall contrast` WCAG checker & brand seed token derivation
        expect(runCli(['contrast', '#6366f1', '#0d1426', '--json'], tmpDir)).toBe(1);
        const failContrastJson = JSON.parse(logOutput.pop()!) as {
          ratio: number;
          aaNormal: boolean;
          suggestedFg?: string;
        };
        expect(failContrastJson.aaNormal).toBe(false);
        expect(failContrastJson.suggestedFg).toMatch(/^#[0-9a-f]{6}$/i);

        expect(runCli(['contrast', '#eef2ff', '#0d1426', '--json'], tmpDir)).toBe(0);
        const passContrastJson = JSON.parse(logOutput.pop()!) as {
          ratio: number;
          aaNormal: boolean;
        };
        expect(passContrastJson.aaNormal).toBe(true);
        expect(passContrastJson.ratio).toBeGreaterThan(10);

        expect(runCli(['contrast', '--brand', '#10b981', '--json'], tmpDir)).toBe(0);
        const brandJson = JSON.parse(logOutput.pop()!) as {
          seed: string;
          light: { primary: string; brand: string; onBrand: string };
          dark: { primary: string; brand: string; onBrand: string };
        };
        expect(brandJson.seed).toBe('#10b981');
        expect(brandJson.light.onBrand).toBe('#f8fafc');
        expect(brandJson.dark.primary).toMatch(/^#[0-9a-f]{6}$/i);

        // `starfall contrast --theme --json` audits resolved Light & Dark @theme palettes
        const defaultAudit = auditThemeContrast(sf);
        expect(defaultAudit.ok).toBe(true);
        expect(defaultAudit.checks).toHaveLength(12);

        expect(runCli(['contrast', '--theme', '--json'], tmpDir)).toBe(0);
        const themePassJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          checks: Array<{ mode: string; pair: string; aaNormal: boolean }>;
        };
        expect(themePassJson.ok).toBe(true);
        expect(themePassJson.checks).toHaveLength(12);

        fs.writeFileSync(
          path.join(tmpDir, 'bad-theme.sf.css'),
          `@theme dark { $color.muted: #222b44; }\n`,
          'utf8'
        );
        expect(runCli(['contrast', '--theme', '-t', 'bad-theme.sf.css', '--json'], tmpDir)).toBe(1);
        const themeFailJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          checks: Array<{ mode: string; pair: string; aaNormal: boolean; suggestedFg?: string }>;
        };
        expect(themeFailJson.ok).toBe(false);
        const failedCheck = themeFailJson.checks.find(
          (c) => c.mode === 'dark' && c.pair === 'muted on surface'
        );
        expect(failedCheck?.aaNormal).toBe(false);
        expect(failedCheck?.suggestedFg).toMatch(/^#[0-9a-f]{6}$/i);

        // `check --strict --json` surfaces WCAG @theme failures as structured SF_CONTRAST_FAILURE diagnostics
        expect(runCli(['check', '--strict', '-t', 'bad-theme.sf.css', '--json'], tmpDir)).toBe(1);
        const strictContrastJson = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          diagnostics: Array<{ code?: string; token?: string; suggestion?: string }>;
        };
        expect(strictContrastJson.ok).toBe(false);
        expect(
          strictContrastJson.diagnostics.some(
            (d) =>
              d.code === 'SF_CONTRAST_FAILURE' &&
              d.token === '[dark] muted on surface' &&
              Boolean(d.suggestion)
          )
        ).toBe(true);
      } finally {
        logSpy.mockRestore();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles Object.prototype keys safely across parser, compiler, typegen, and skips .d.ts HMR loops', () => {
    const trickySource = `
      @template orphan extends toString {
        color: red;
      }

      @template card(toString: 8, __proto__: bad) {
        @include valueOf;
        @media toString {
          color: red;
        }
        @container constructor {
          color: blue;
        }
        @block toString {
          @parent;
          color: green;
        }
        @slot header {
          @block toString {
            @parent;
            color: purple;
          }
        }
      }
    `;

    const compiled = compileStarfall(trickySource, {
      tokens: ['card', 'toString(8)', 'card(toString: 10)'],
    });
    expect(compiled.css).not.toContain('[native code]');
    expect(compiled.css).toContain('color: green;');
    expect(compiled.css).toContain('color: purple;');
    expect(
      compiled.diagnostics.some((d) => d.code === 'SF_UNKNOWN_TEMPLATE' && d.token === 'toString')
    ).toBe(true);
    expect(
      compiled.diagnostics.some((d) => d.code === 'SF_UNKNOWN_MACRO' && d.token === 'valueOf')
    ).toBe(true);

    const typegen = generateStarfallTypes(trickySource);
    expect(typegen.schema.some((t) => t.name === 'card')).toBe(true);

    const inspected = inspectStarfallTemplate('card', trickySource);
    expect(inspected.found).toBe(true);
    expect(inspected.css).toContain('color: green;');

    const analyzed = analyzeStarfallAttribute('card pad:4 pad:8', trickySource);
    expect(analyzed.ok).toBe(true);
    expect(analyzed.conflicts).toHaveLength(1);
    expect(analyzed.css).toContain('color: green;');

    // Vite HMR must ignore generated .d.ts files so typegen writes never trigger redundant rebuilds
    const plugin = starfallVite();
    const invalidated: unknown[] = [];
    const hmrResult = plugin.handleHotUpdate?.({
      file: '/project/src/starfall-env.d.ts',
      modules: [],
      server: {
        moduleGraph: {
          getModuleById: () => ({ id: 'virtual:starfall.css' }),
          invalidateModule: (mod) => invalidated.push(mod),
        },
        ws: { send: () => {} },
      },
    });
    expect(hmrResult).toBeUndefined();
    expect(invalidated).toHaveLength(0);

    // Stacked @media + @container queries must preserve BOTH wrappers instead of dropping @media
    const stackedCq = compileStarfall('', {
      includeReset: false,
      includeTheme: false,
      tokens: ['@md:@cq-sm:cols:2', '@print:@cq-md:hidden'],
    });
    expect(stackedCq.css).toContain('@media (min-width: 768px)');
    expect(stackedCq.css).toContain('@container (min-width: 340px)');
    expect(stackedCq.css).toContain('@media print');
    expect(stackedCq.css).toContain('@container (min-width: 480px)');
  });

  it('fixes CLI flag ordering & negative tokens, parameter-key boundaries, grouped modifier prefix auto-fixes, and virtual-import dts', () => {
    // 1. SF_UNKNOWN_PARAM suggestion replaces only actual parameter keys, never earlier values containing the typo substring
    const paramSrc = `
      @template panel(bg: surface, tone: primary) {
        background: $color(bg);
        color: $color(tone);
      }
    `;
    const explainedParam = explainStarfall('panel(bg: tone, ton: accent)', paramSrc);
    expect(explainedParam).toHaveLength(1);
    expect(explainedParam[0].code).toBe('SF_UNKNOWN_PARAM');
    expect(explainedParam[0].suggestion).toBe('panel(bg: tone, tone: accent)');

    // 2. fixStarfallAttribute repairs typos in grouped modifier prefixes without leaking sibling tokens
    const fixedGroup = fixStarfallAttribute('hver:(lift ring:accent) @md:(hver:(pad:4))');
    expect(fixedGroup.fixed).toBe('hover:(lift ring:accent) @md:(hover:(pad:4))');
    expect(fixedGroup.unresolved).toEqual([]);
    expect(fixedGroup.replacements.length).toBeGreaterThanOrEqual(1);

    // 3. onlyTemplates filters parameterized template calls as well as bare template rules
    const filteredCompiled = compileStarfall(
      '@template a(p: 4) { padding: $space(p); } @template b(p: 6) { padding: $space(p); }',
      { onlyTemplates: ['a'], tokens: ['a(8)', 'b(10)'], includeReset: false, includeTheme: false }
    );
    expect(filteredCompiled.layers.templates).toContain('a(8)');
    expect(filteredCompiled.layers.templates).not.toContain('b(10)');

    // 4. CLI flags work before positional args, negative-prefix tokens are preserved, and Vite dts sees virtual imports
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-pass3-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'app.sf.css'),
        `@import "./virt.sf.css";\n@template hero-card { @apply p:6 radius:xl; }\n`,
        'utf8'
      );

      const logOutput: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((msg?: unknown) => {
        logOutput.push(String(msg ?? ''));
      });
      try {
        expect(runCli(['explain', '--json', 'hero-card | pad:4'], tmpDir)).toBe(0);
        const explainBefore = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          tokens: Array<{ token: string }>;
        };
        expect(explainBefore.ok).toBe(true);
        expect(explainBefore.tokens.map((t) => t.token)).toEqual(['hero-card', 'pad:4']);

        expect(runCli(['explain', '-mt:2 pad:4', '--json'], tmpDir)).toBe(0);
        const explainNeg = JSON.parse(logOutput.pop()!) as {
          ok: boolean;
          tokens: Array<{ token: string }>;
        };
        expect(explainNeg.ok).toBe(true);
        expect(explainNeg.tokens.map((t) => t.token)).toEqual(['-mt:2', 'pad:4']);

        expect(runCli(['schema', '--json', 'hero-card'], tmpDir)).toBe(0);
        const schemaBefore = JSON.parse(logOutput.pop()!) as {
          found: boolean;
          template?: { name: string };
        };
        expect(schemaBefore.found).toBe(true);
        expect(schemaBefore.template?.name).toBe('hero-card');

        expect(
          runCli(['migrate', '--template', 'offset-chip', '-mt-4 px-2', '--json'], tmpDir)
        ).toBe(0);
        const migrateNeg = JSON.parse(logOutput.pop()!) as { templateCss: string };
        expect(migrateNeg.templateCss).toContain('-mt:4');
        expect(migrateNeg.templateCss).toContain('px:2');
      } finally {
        logSpy.mockRestore();
      }

      const vitePlugin = starfallVite({
        dts: 'starfall-virt.d.ts',
        imports: {
          './virt.sf.css': '@template virt-badge { padding: 4px; }',
        },
      });
      vitePlugin.configResolved?.({ root: tmpDir });
      const resolvedId = vitePlugin.resolveId?.('virtual:starfall.css');
      const css = resolvedId ? vitePlugin.load?.(resolvedId) : '';
      expect(css).toContain('[data-sf~="virt-badge"]');
      const dtsText = fs.readFileSync(path.join(tmpDir, 'starfall-virt.d.ts'), 'utf8');
      expect(dtsText).toContain("'virt-badge'");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    // 5. WCAG contrast suggestion uses exact WCAG pole luminance (never suggests AA-failing #ffffff on mid-gray #7c7c7c)
    const midGrayCheck = evaluateContrastPair('#9ca3af', '#7c7c7c');
    expect(midGrayCheck?.aaNormal).toBe(false);
    expect(midGrayCheck?.suggestedFg).toBeTruthy();
    const verifiedFix = evaluateContrastPair(midGrayCheck!.suggestedFg!, '#7c7c7c');
    expect(verifiedFix?.aaNormal).toBe(true);

    // 6. starfall:ui uses explicit transition properties (never transition: all) and focus-visible rings on interactive slots
    const stdlibCheck = compileStarfall('@import "starfall:ui";', {
      content: [
        '<button data-sf="ui-btn">Go</button>',
        '<details data-sf="ui-accordion"><summary>Q</summary></details>',
        '<div data-sf="ui-tabs"><button data-sf="@tab">A</button></div>',
      ],
    });
    expect(stdlibCheck.css).not.toContain('transition: all');
    expect(stdlibCheck.layers.slots).toContain('summary:focus-visible');
    expect(stdlibCheck.layers.slots).toContain('[data-sf~="@tab"]:focus-visible');
  });

  it('supports tab/newline whitespace after directives, skips member .sf/.sf.create calls, and exports single-parse AST helpers', () => {
    // 1. Multi-line and tab-separated Starfall directives + multi-line parameter defaults
    const whitespaceSource = [
      '@theme\tdark {',
      '  $color.brand-tab: #38bdf8;',
      '}',
      '@macro\tfocus-accent(ring: 2px solid',
      '  $color.primary) {',
      '  outline: $ring;',
      '}',
      '@template\ttab-card(bg: linear-gradient(',
      '  180deg, #111827, #0f172a)) {',
      '  @default\tprimary;',
      '  @block\tsurface {',
      '    @apply\n      col gap:4;',
      '    background: $bg;',
      '  }',
      '  @variant\tprimary {',
      '    @include\tfocus-accent;',
      '  }',
      '  @state\thover {',
      '    opacity: 0.95;',
      '  }',
      '  @slot\theader {',
      '    @block\tinner {',
      '      @apply\trow between;',
      '    }',
      '  }',
      '}',
      '@layer\tsf.overrides {',
      '  .tab-override { opacity: 1; }',
      '}',
      '@raw\tutilities {',
      '  .tab-raw { display: block; }',
      '}',
    ].join('\n');

    const ast = parseStarfall(whitespaceSource);
    expect(ast.diagnostics).toHaveLength(0);
    expect(ast.templates['tab-card']).toBeDefined();
    expect(ast.templates['tab-card'].defaults).toEqual(['primary']);
    expect(ast.templates['tab-card'].params[0].defaultValue).toContain('linear-gradient');

    const compiled = compileStarfallAst(ast);
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).toContain('display: flex');
    expect(compiled.layers.templates).toContain('linear-gradient');
    expect(compiled.layers.templates).toContain(':hover');
    expect(compiled.layers.variants).toMatch(/outline:\s*2px solid\s+var\(--sf-color-primary\)/);
    expect(compiled.layers.slots).toContain('justify-content: space-between');
    expect(compiled.layers.overrides).toContain('.tab-override');
    expect(compiled.layers.utilities).toContain('.tab-raw');

    const types = generateTypesFromAst(ast, { augmentJsx: false });
    expect(types.schema.some((entry) => entry.name === 'tab-card')).toBe(true);

    const contrast = auditThemeContrastFromAst(ast);
    expect(contrast.checks.length).toBeGreaterThan(0);

    // Malformed `@raw(utilities) extra` emits SF_UNKNOWN_LAYER cleanly without mis-slicing
    const badRaw = parseStarfall('@raw(utilities) extra { .x { color: red; } }');
    expect(badRaw.diagnostics).toHaveLength(1);
    expect(badRaw.diagnostics[0].code).toBe('SF_UNKNOWN_LAYER');
    expect(badRaw.diagnostics[0].token).toBe('(utilities) extra');

    // 2. Member calls `other.sf(...)` and `other.sf.create(...)` are ignored, while standalone calls extract
    const jsSample = `
      other.sf('not-a-starfall-token');
      other.sf.create('not-a-recipe', { variants: { bad: 'not-a-variant' } });
      const real = sf('tab-card primary');
      const btn = sf.create('tab-card', { variants: { primary: 'primary' } });
    `;
    const extractedTokens = extractTokensFromContent(jsSample);
    expect(extractedTokens.has('not-a-starfall-token')).toBe(false);
    expect(extractedTokens.has('not-a-recipe')).toBe(false);
    expect(extractedTokens.has('tab-card')).toBe(true);
    expect(extractedTokens.has('primary')).toBe(true);

    const checkSpans = extractCheckableSpans(jsSample);
    expect(checkSpans.every((s) => !s.attrValue.includes('not-a-starfall-token'))).toBe(true);
    expect(checkSpans.every((s) => !s.attrValue.includes('not-a-recipe'))).toBe(true);
    expect(checkSpans.some((s) => s.attrValue.includes('tab-card'))).toBe(true);

    // 3. SF_VARIANT_MASKS_STATE catches @variant overriding a paired color/background @state
    const maskedState = compileStarfall(`
      @template toggle-btn {
        background: $color.surface;
        color: $color.fg;
        @variant flat {
          background: transparent;
        }
        @state pressed {
          background: $color.fg;
          color: $color.bg;
        }
      }
    `);
    expect(maskedState.diagnostics.some((d) => d.code === 'SF_VARIANT_MASKS_STATE')).toBe(true);

    const fixedState = compileStarfall(`
      @template toggle-btn {
        background: $color.surface;
        color: $color.fg;
        @variant flat {
          background: transparent;
          &[aria-pressed="true"] {
            background: $color.fg;
            color: $color.bg;
          }
        }
        @state pressed {
          background: $color.fg;
          color: $color.bg;
        }
      }
    `);
    expect(fixedState.diagnostics).toHaveLength(0);

    // 4. SF_GRADIENT_BG_TRANSITION catches gradient-shorthand -> solid-shorthand hover rollover flashes
    const flickeryGradient = compileStarfall(`
      @template flash-btn {
        @variant primary {
          background: linear-gradient(135deg, #1b633c, #114328);
          color: #f7fcf8;
          &:hover {
            background: #24794b;
          }
        }
      }
    `);
    expect(flickeryGradient.diagnostics.some((d) => d.code === 'SF_GRADIENT_BG_TRANSITION')).toBe(
      true
    );

    const smoothGradient = compileStarfall(`
      @template flash-btn {
        @variant primary {
          background-color: #1b633c;
          background-image: linear-gradient(135deg, rgba(255, 255, 255, 0.12), rgba(0, 0, 0, 0.16));
          color: #f7fcf8;
          &:hover {
            background-color: #24794b;
          }
        }
      }
    `);
    expect(smoothGradient.diagnostics).toHaveLength(0);

    // 5. SF_TEMPLATE_CONTRAST catches literal low-contrast pairs, low-scrim translucent pills, and bright gradient stops
    const badTranslucentPill = compileStarfall(`
      @template glass-pill {
        background: rgba(255, 255, 255, 0.14);
        color: #fffaf2;
      }
    `);
    expect(badTranslucentPill.diagnostics.some((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toBe(
      true
    );

    const badGradientHero = compileStarfall(`
      @template bright-hero {
        color: #fffaf2;
        background: linear-gradient(155deg, #0b3c5d 0%, #bae6fd 100%);
      }
    `);
    expect(badGradientHero.diagnostics.some((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toBe(true);

    const goodScrimAndHero = compileStarfall(`
      @template glass-pill {
        background-color: rgba(8, 25, 44, 0.72);
        color: #fffaf2;
      }
      @template deep-hero {
        color: #fffaf2;
        background: linear-gradient(155deg, #092c47 0%, #175c7a 100%);
      }
    `);
    expect(goodScrimAndHero.diagnostics).toHaveLength(0);

    // 6. Tokenized piped contrast in SF_TEMPLATE_CONTRAST + inline bg/text contrast audit
    const badTokenTint = compileStarfall(`
      @theme {
        $color.warning: #8a4f08;
        $color.surface: #f9fbfc;
        $color.bg: #eef3f5;
      }
      @template warn-btn {
        background-color: $color.warning | alpha(28%);
        color: $color.warning;
      }
    `);
    expect(badTokenTint.diagnostics.some((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toBe(true);

    const fixedTokenTint = compileStarfall(`
      @theme {
        $color.warning: #8a4f08;
        $color.surface: #f9fbfc;
        $color.bg: #eef3f5;
      }
      @theme dark {
        $color.warning: #fbbf24;
        $color.surface: #0b121a;
        $color.bg: #05090d;
      }
      @template warn-btn {
        background-color: $color.warning | alpha(22%);
        color: $color.warning | darken(14%);
        @dark {
          color: $color.warning;
        }
      }
    `);
    expect(fixedTokenTint.diagnostics).toHaveLength(0);

    const badInlineContrast = auditInlineAttributeContrast('bg:primary text:white', {
      light: { 'color.primary': '#3f34c2', 'color.surface': '#fafcff' },
      dark: { 'color.primary': '#8f98fb', 'color.surface': '#0d1426' },
    });
    expect(badInlineContrast.some((d) => d.code === 'SF_CONTRAST_FAILURE')).toBe(true);

    // 7. SF_INHERITED_VARIANT_CLOBBER warns when child @block sets border-radius clobbered by inherited ui-btn size variants
    const clobberedRadius = compileStarfall(`
      @import "starfall:ui";
      @template square-btn extends ui-btn {
        @block layout {
          @parent;
          border-radius: 0;
        }
      }
    `);
    expect(clobberedRadius.diagnostics.some((d) => d.code === 'SF_INHERITED_VARIANT_CLOBBER')).toBe(
      true
    );

    // 8. SF_SLOT_HTML_TAG_COLLISION catches bare @slot label with box/surface styling vs attribute-only @slot @label
    const collidingSlot = compileStarfall(`
      @template record-deck {
        @slot label {
          width: 36%;
          background: #9b3416;
          border-radius: 9999px;
        }
      }
    `);
    expect(collidingSlot.diagnostics.some((d) => d.code === 'SF_SLOT_HTML_TAG_COLLISION')).toBe(
      true
    );

    const safeAttrSlot = compileStarfall(`
      @template record-deck {
        @slot @label {
          width: 36%;
          background: #9b3416;
          border-radius: 9999px;
        }
      }
    `);
    expect(safeAttrSlot.diagnostics).toHaveLength(0);

    // 9. SF_INTERACTIVE_A11Y in starfall check --strict catches <button> missing pointer and static <div> using hover-lift card
    const a11yDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-a11y-'));
    try {
      fs.writeFileSync(
        path.join(a11yDir, 'app.sf.css'),
        `
        @template lift-card {
          background: $color.surface;
          @state hover {
            transform: translateY(-4px);
          }
        }
        `,
        'utf8'
      );
      fs.writeFileSync(
        path.join(a11yDir, 'index.html'),
        `
        <button data-sf="px:3 py:2 bg:surface text:fg">No Pointer</button>
        <div data-sf="lift-card">Static Non-Clickable Lift</div>
        `,
        'utf8'
      );
      const chunks: string[] = [];
      const origLog = console.log;
      console.log = (msg: unknown) => chunks.push(String(msg));
      let exitCode = 0;
      try {
        exitCode = runCli(['check', '--strict', '--json'], a11yDir);
      } finally {
        console.log = origLog;
      }
      expect(exitCode).toBe(1);
      const report = JSON.parse(chunks.join('\n')) as { diagnostics: Array<{ code?: string }> };
      expect(report.diagnostics.filter((d) => d.code === 'SF_INTERACTIVE_A11Y')).toHaveLength(2);
    } finally {
      fs.rmSync(a11yDir, { recursive: true, force: true });
    }

    // 10. Compound shorthand + single refinement (e.g. `text:sm leading:relaxed`) is intentional (0 conflicts)
    // and deterministically emits the shorthand before the refinement regardless of HTML scan order
    expect(findAttributeConflicts('text:sm leading:relaxed')).toHaveLength(0);
    expect(findAttributeConflicts('leading:tight leading:relaxed')).toHaveLength(1);
    const orderedCss = compileStarfall('', {
      content: ['<p data-sf="leading:relaxed text:sm">Hello</p>'],
    });
    expect(orderedCss.layers.utilities.indexOf('text:sm')).toBeLessThan(
      orderedCss.layers.utilities.indexOf('leading:relaxed')
    );
  });

  it('emits display: flex for @apply middle when no display is set while preserving inline-flex', () => {
    const out = compileStarfall(`
      @template deck {
        @slot vinyl {
          @apply absolute inset:0 circle middle;
        }
        @slot chip {
          @apply inline-row middle gap:1;
        }
      }
    `);
    expect(out.layers.slots).toContain(
      'display: flex;\n    align-items: center;\n    justify-content: center;'
    );
    const chipBlock = out.layers.slots.slice(out.layers.slots.indexOf('@chip'));
    expect(chipBlock).toContain('display: inline-flex;');
    expect(chipBlock).not.toContain('display: flex;');
  });

  it('skips non-text pseudo-elements like ::backdrop during template contrast checks', () => {
    const out = compileStarfall(`
      @template modal-shell {
        background: $color.surface;
        color: $color.fg;

        &::backdrop {
          background: rgb(2 6 23 / 0.72);
        }
      }
    `);
    expect(out.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toEqual([]);
  });

  it('ignores HTML comments during extractCheckableSpans while preserving offsets and linear performance', () => {
    const html = `<div>\n  <!--\n    Multiline example: data-sf="@slotName | not-a-real-token"\n  -->\n  <button data-sf="btn primary">OK</button>\n</div>`;
    const spans = extractCheckableSpans(html, 'data-sf');
    expect(spans).toHaveLength(1);
    expect(spans[0].attrValue).toBe('btn primary');
    expect(html.slice(spans[0].offset).trimStart().startsWith('data-sf="btn primary"')).toBe(true);

    // Pathological repeated unclosed HTML comments must stay O(n) and never backtrack
    const pathological = `${'\t<!--'.repeat(5000)}\n<div data-sf="row gap:2"></div>`;
    const start = performance.now();
    const pathSpans = extractCheckableSpans(pathological, 'data-sf');
    expect(performance.now() - start).toBeLessThan(200);
    expect(pathSpans).toHaveLength(1);
    expect(pathSpans[0].attrValue).toBe('row gap:2');
  });

  it('validates all embedded Playground presets and Tutorial chapters with zero diagnostics and WCAG contrast compliance', () => {
    const failures: string[] = [];

    const auditSpecimen = (kind: string, id: string, sfSource: string, htmlSource: string) => {
      const compiled = compileStarfall(sfSource, { content: [htmlSource] });
      for (const d of compiled.diagnostics) {
        failures.push(`[${kind}:${id}] ${d.code}: ${d.message}`);
      }
      if (sfSource.includes('@theme')) {
        const contrast = auditThemeContrast(sfSource);
        if (!contrast.ok) {
          failures.push(`[${kind}:${id}] theme contrast failed`);
        }
      }
      const types = generateStarfallTypes(sfSource);
      for (const span of extractCheckableSpans(htmlSource, 'data-sf')) {
        for (const w of validateStarfallAttribute(span.attrValue, types)) {
          failures.push(`[${kind}:${id} html] ${w.message}`);
        }
      }
    };

    for (const preset of PLAYGROUND_PRESETS) {
      auditSpecimen('preset', preset.id, preset.sfSource, preset.htmlSource);
    }
    for (const chapter of TUTORIAL_CHAPTERS) {
      auditSpecimen('tutorial', chapter.id, chapter.sfSource, chapter.htmlSource);
    }

    expect(failures).toEqual([]);
  });

  it('extracts and validates Symfony Twig control tags, comments, and colon-namespaced <twig:Component> tags cleanly', () => {
    const twig = `
      {#
        Commented-out template should never trigger warnings:
        <div data-sf="totally-broken-token | bogus:123"></div>
      #}
      <twig:Button
        data-sf="ui-btn {% if user.role == 'admin' %}primary{% else %}ghost{% endif %} {{ isCompact ? 'sm' : 'lg' }} {# inline 'ignored' #} | hover:lift"
      >
        Save
      </twig:Button>
      <twig:Alert:Banner data-sf="ui-alert success | pad:4">Heads up</twig:Alert:Banner>
    `;

    const extracted = extractTokensFromContent(twig, 'data-sf');
    expect(extracted.has('ui-btn')).toBe(true);
    expect(extracted.has('primary')).toBe(true);
    expect(extracted.has('ghost')).toBe(true);
    expect(extracted.has('sm')).toBe(true);
    expect(extracted.has('lg')).toBe(true);
    expect(extracted.has('hover:lift')).toBe(true);
    expect(extracted.has('ui-alert')).toBe(true);
    expect(extracted.has('success')).toBe(true);
    expect(extracted.has('admin')).toBe(false);
    expect(extracted.has('ignored')).toBe(false);
    expect(extracted.has('{%')).toBe(false);

    const spans = extractCheckableSpans(twig, 'data-sf');
    expect(spans).toHaveLength(2);
    expect(spans[1].hostTag).toBe('twig:alert:banner');

    const types = generateStarfallTypes('@import "starfall:ui";');
    const warnings = spans.flatMap((span) => validateStarfallAttribute(span.attrValue, types));
    expect(warnings).toEqual([]);
  });

  it('extracts and validates Laravel Blade directives and Alpine x-bind:data-sf cleanly', () => {
    const blade = `
      <button
        data-sf="ui-btn @if($active) primary @elseif($muted) ghost @else outline @endif @unless($locked) hover:lift @endunless | px:4"
      >
        Action
      </button>
      <div x-bind:data-sf="open ? 'bg:primary pad:4' : 'bg:surface pad:2'">Panel</div>
    `;

    const extracted = extractTokensFromContent(blade, 'data-sf');
    expect(extracted.has('ui-btn')).toBe(true);
    expect(extracted.has('primary')).toBe(true);
    expect(extracted.has('ghost')).toBe(true);
    expect(extracted.has('outline')).toBe(true);
    expect(extracted.has('hover:lift')).toBe(true);
    expect(extracted.has('px:4')).toBe(true);
    expect(extracted.has('bg:primary')).toBe(true);
    expect(extracted.has('bg:surface')).toBe(true);
    expect(extracted.has('@if($active)')).toBe(false);
    expect(extracted.has('@endif')).toBe(false);

    const spans = extractCheckableSpans(blade, 'data-sf');
    expect(spans).toHaveLength(2);
    const types = generateStarfallTypes('@import "starfall:ui";');
    const warnings = spans.flatMap((span) => validateStarfallAttribute(span.attrValue, types));
    expect(warnings).toEqual([]);
  });

  it('skips Composer, Symfony, Laravel, and Rails vendor/cache directories in collectProjectFiles', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-symfony-scan-'));
    try {
      const files = [
        'templates/base.html.twig',
        'assets/controllers/modal_controller.js',
        'vendor/symfony/twig-bridge/Resources/views/form.html.twig',
        'var/cache/dev/twig/cached.php',
        'storage/framework/views/compiled.php',
        'tmp/cache/partial.erb',
        'log/dev.html',
      ];
      for (const rel of files) {
        const abs = path.join(root, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, '<div data-sf="pad:4"></div>', 'utf8');
      }

      const collected = collectProjectFiles([root], (f) => /\.(twig|php|js|erb|html)$/.test(f))
        .map((f) => path.relative(root, f).replace(/\\/g, '/'))
        .sort();

      expect(collected).toEqual([
        'assets/controllers/modal_controller.js',
        'templates/base.html.twig',
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

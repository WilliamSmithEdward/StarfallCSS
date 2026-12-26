import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PLAYGROUND_PRESETS } from '../demo/app/presets.js';
import { TUTORIAL_CHAPTERS } from '../demo/app/tutorial.js';
import { compileStarfall } from '../src/core/compiler.js';
import { extractCheckableSpans, extractTokensFromContent } from '../src/core/extractor.js';
import {
  analyzeStarfallAttribute,
  auditInlineAttributeContrast,
  auditThemeContrast,
  evaluateContrastPair,
  explainStarfall,
  findAttributeConflicts,
  fixStarfallAttribute,
  generateStarfallTypes,
  inspectStarfallTemplate,
  validateStarfallAttribute,
} from '../src/core/typegen.js';
import {
  auditThemeContrastFromAst,
  compileStarfallAst,
  generateTypesFromAst,
  parseStarfall,
} from '../src/index.js';
import { runCli } from '../src/integrations/cli.js';
import { collectProjectFiles } from '../src/integrations/fs-scan.js';
import { starfallVite } from '../src/integrations/vite.js';

describe('Starfall Compiler: Safety, Framework Scanning & Presets', () => {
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

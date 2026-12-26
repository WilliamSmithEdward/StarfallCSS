import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import {
  analyzeStarfallAttribute,
  auditThemeContrast,
  explainStarfall,
  generateStarfallTypes,
  inspectStarfallCapabilities,
  inspectStarfallSchema,
  inspectStarfallTemplate,
  validateStarfallAttribute,
} from '../src/core/typegen.js';
import { runCli } from '../src/integrations/cli.js';
import { loadStarfallTemplates } from '../src/integrations/fs-scan.js';
import { starfallPostcss, type MinimalPostcssAtRule } from '../src/integrations/postcss.js';
import { starfallVite } from '../src/integrations/vite.js';

describe('Starfall Compiler: Macros, Diagnostics, Blueprints & Schema', () => {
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
});

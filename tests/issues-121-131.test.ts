import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  analyzeCssBudget,
  analyzeSymbolImpact,
  auditThemeContrast,
  classifyThemePaletteMode,
  compileStarfall,
  findMatchingAbstractions,
  formatStarfall,
  generateCompactAgentContext,
  generateStrictStarfallTypes,
  inspectStarfallSchema,
  lintContainerOpacity,
  lintNoInlineStyles,
  lintStarfallSource,
  lintUnusedCssSelectors,
  parseStarfall,
  planRenameSymbol,
  rewriteColorMixToPipe,
  rewritePhysicalToLogicalProperties,
  validateStarfallAttribute,
  generateStarfallTypes,
} from '../src/index.js';
import { runCli } from '../src/integrations/cli.js';
import { getContrastThemesFilePath, resolveContrastThemes } from '../src/integrations/config.js';
import { starfallEsbuild } from '../src/integrations/esbuild.js';
import { starfallPostcss } from '../src/integrations/postcss.js';
import { createStarfallLspServer } from '../src/lsp/server.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Issue #121: includeHiddenReset works independently of includeReset', () => {
  it('emits [hidden] reset when includeReset is false and includeHiddenReset is true', () => {
    const res = compileStarfall('', {
      includeReset: false,
      includeHiddenReset: true,
      includeTheme: false,
    });
    expect(res.layers.reset).toContain('[hidden]');
    expect(res.layers.reset).toContain('display: none !important;');
    expect(res.layers.reset).not.toContain('box-sizing: border-box');
    expect(res.css).toContain('@layer sf.reset');
  });

  it('defaults includeHiddenReset to false when includeReset is false and omitted', () => {
    const res = compileStarfall('', {
      includeReset: false,
      includeTheme: false,
    });
    expect(res.layers.reset).toBe('');
  });

  it('defaults includeHiddenReset to true when includeReset is true', () => {
    const res = compileStarfall('', {
      includeReset: true,
      includeTheme: false,
    });
    expect(res.layers.reset).toContain('[hidden]');
    expect(res.layers.reset).toContain('display: none !important;');
    expect(res.layers.reset).toContain('box-sizing: border-box');
  });
});

describe('Issue #122: contrastThemes dedup, dark/light separation, all-themes reporting & nested forwarding', () => {
  it('reports every failing theme once without duplicating or stopping after the first theme', () => {
    const sfCss = `
      @theme bridge {
        $color.fg: var(--host-fg, #111111);
        $color.bg: var(--host-bg, #ffffff);
      }

      @template badge {
        color: $color.fg;
        background: $color.bg;
      }
    `;

    const res = compileStarfall(sfCss, {
      includeDefaultDarkTheme: false,
      contrastThemes: {
        'Theme A Dark': { '--host-fg': '#333333', '--host-bg': '#222222' },
        'Theme B Dark': { '--host-fg': '#444444', '--host-bg': '#262626' },
        'Theme C Light': { '--host-fg': '#dddddd', '--host-bg': '#eeeeee' },
      },
    });

    const themeDiags = res.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST');
    const themeA = themeDiags.filter((d) => d.message.includes('Theme A Dark'));
    const themeB = themeDiags.filter((d) => d.message.includes('Theme B Dark'));
    const themeC = themeDiags.filter((d) => d.message.includes('Theme C Light'));
    expect(themeA).toHaveLength(1);
    expect(themeB).toHaveLength(1);
    expect(themeC).toHaveLength(1);
  });

  it('does not cross-mix @dark overrides into light contrastThemes or vice versa', () => {
    const sfCss = `
      @theme bridge {
        $color.fg: var(--host-fg, #111111);
        $color.bg: var(--host-bg, #ffffff);
      }

      @template adaptive-badge {
        color: #111111;
        background: $color.bg;

        @dark {
          color: #f8fafc;
        }
      }
    `;

    const res = compileStarfall(sfCss, {
      includeDefaultDarkTheme: false,
      contrastThemes: {
        'VS Dark+': { '--host-fg': '#f8fafc', '--host-bg': '#1e1e1e' },
        'VS Light+': { '--host-fg': '#111111', '--host-bg': '#ffffff' },
      },
    });

    expect(res.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toHaveLength(0);
  });

  it('forwards contrastThemes to explicit [data-theme="dark"] / [data-theme="light"] nested rules', () => {
    const sfCss = `
      @theme bridge {
        $color.bg: var(--host-bg, #ffffff);
      }

      @template explicit-dark-rule {
        color: #111111;
        background: $color.bg;

        [data-theme="dark"] & {
          color: #2c2c2c;
        }
      }
    `;

    const res = compileStarfall(sfCss, {
      includeDefaultDarkTheme: false,
      contrastThemes: {
        'Custom Dark': { '--host-bg': '#1e1e1e' },
      },
    });

    const diags = res.diagnostics.filter(
      (d) => d.code === 'SF_TEMPLATE_CONTRAST' && d.message.includes('Custom Dark')
    );
    expect(diags.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Issue #123: preferColorPipe / preferAlphaPipe for alpha(), darken(), lighten(), and mix()', () => {
  it('detects darken, lighten, mix, and alpha color-mix() patterns across color spaces and operand orders', () => {
    const source = `
      @template palette-card {
        background: color-mix(in srgb, $color.primary 20%, transparent);
        border-color: color-mix(in oklab, $color.primary 85%, black);
        color: color-mix(in oklch, white 15%, var(--sf-color-accent));
        outline-color: color-mix(in srgb, $color.error 10%, $color.surface-2);
        text-decoration-color: color-mix(in oklab, $color.primary, $color.danger 40%);
      }
    `;

    const diags = lintStarfallSource(source, 'palette.sf.css', { preferColorPipe: true });
    expect(diags).toHaveLength(5);
    expect(diags[0].code).toBe('SF_PREFER_ALPHA_PIPE');
    expect(diags[0].suggestion).toBe('$color.primary | alpha(20%)');
    expect(diags[1].code).toBe('SF_PREFER_COLOR_PIPE');
    expect(diags[1].suggestion).toBe('$color.primary | darken(15%)');
    expect(diags[2].code).toBe('SF_PREFER_COLOR_PIPE');
    expect(diags[2].suggestion).toBe('$color.accent | lighten(15%)');
    expect(diags[3].code).toBe('SF_PREFER_COLOR_PIPE');
    expect(diags[3].suggestion).toBe('$color.surface-2 | mix($color.error, 10%)');
    expect(diags[4].code).toBe('SF_PREFER_COLOR_PIPE');
    expect(diags[4].suggestion).toBe('$color.primary | mix($color.danger, 40%)');

    // alphaOnly restricts reporting strictly to transparent alpha pairs
    const alphaOnlyDiags = lintStarfallSource(source, 'palette.sf.css', {
      preferAlphaPipe: { enabled: true, alphaOnly: true },
    });
    expect(alphaOnlyDiags).toHaveLength(1);
    expect(alphaOnlyDiags[0].code).toBe('SF_PREFER_ALPHA_PIPE');
  });

  it('safely rewrites color-mix() and parenthesizes inside compound CSS functions', () => {
    const source = `
      @template btn {
        background: color-mix(in srgb, $color.primary 80%, black);
        border: 1px solid color-mix(in oklab, $color.border 50%, transparent);
        background-image: linear-gradient(90deg, color-mix(in srgb, $color.primary 20%, transparent), color-mix(in srgb, $color.accent, white 10%));
      }
    `;
    const rewritten = rewriteColorMixToPipe(source);
    expect(rewritten.replacedCount).toBe(4);
    expect(rewritten.output).toContain('background: $color.primary | darken(20%);');
    expect(rewritten.output).toContain('border: 1px solid $color.border | alpha(50%);');
    expect(rewritten.output).toContain('($color.primary | alpha(20%))');
    expect(rewritten.output).toContain('($color.accent | lighten(10%))');

    // Rewritten template must compile cleanly with zero diagnostics
    const compiled = compileStarfall(rewritten.output);
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.css).toContain('color-mix(in oklab');
  });
});

describe('Issue #124: preferLogicalProperties includeUtilities/--fix and granular noInlineStyles', () => {
  it('scans @layer sf.utilities and raw CSS when includeUtilities is true and supports safe rewriting', () => {
    const source = `
      @template card {
        margin-left: 8px;
        @rtl {
          margin-right: 4px;
        }
      }

      @layer sf.utilities {
        .legacy-note {
          padding-right: 12px;
          text-align: left;
          @apply pl:4 border-l;
        }
      }
    `;

    const defaultDiags = lintStarfallSource(source, 'app.sf.css', {
      preferLogicalProperties: true,
    });
    expect(defaultDiags).toHaveLength(1);
    expect(defaultDiags[0].token).toBe('margin-left');

    const withUtilsDiags = lintStarfallSource(source, 'app.sf.css', {
      preferLogicalProperties: { enabled: true, includeUtilities: true },
    });
    expect(withUtilsDiags.length).toBe(5);

    const fixed = rewritePhysicalToLogicalProperties(source, { includeUtilities: true });
    expect(fixed.replacedCount).toBe(5);
    expect(fixed.output).toContain('margin-inline-start: 8px;');
    expect(fixed.output).toContain('margin-right: 4px;'); // preserved inside @rtl
    expect(fixed.output).toContain('padding-inline-end: 12px;');
    expect(fixed.output).toContain('text-align: start;');
    expect(fixed.output).toContain('@apply ps:4 border-s;');
    expect(
      lintStarfallSource(fixed.output, 'app.sf.css', {
        preferLogicalProperties: { enabled: true, includeUtilities: true },
      })
    ).toHaveLength(0);
  });

  it('supports physical-only, static-values, allowProperties, and forbidStaticColors on noInlineStyles', () => {
    const code = `
      el.style.width = width + 'px';
      el.style.left = '12px';
      el.style.setProperty('--bar-pct', pct + '%');
      el.style.backgroundColor = '#ff0000';
      const html = '<div style="margin-right: 8px; height: 24px"></div>';
    `;

    const physicalOnly = lintNoInlineStyles(code, 'view.ts', {
      mode: 'physical-only',
    });
    expect(physicalOnly.map((d) => d.token).sort()).toEqual(['.style.left =', 'margin-right: 8px']);

    const staticValues = lintNoInlineStyles(code, 'view.ts', {
      mode: 'static-values',
      allowProperties: ['width', '--*', 'height'],
      forbidPhysicalProperties: true,
      forbidStaticColors: true,
    });
    // width and --bar-pct are dynamic/allowed, height is allowed; left, backgroundColor, margin-right are flagged
    expect(staticValues.length).toBe(3);
    expect(staticValues.some((d) => d.message.includes('#ff0000'))).toBe(true);
    expect(staticValues.some((d) => d.message.includes('inset-inline-start'))).toBe(true);
  });
});

describe('Issue #125: unusedCssSelectors detector', () => {
  it('flags orphaned .class and #id rules in @layer sf.utilities and raw CSS while respecting refs, prefixes, and safelist', () => {
    const tplFiles = [
      {
        file: 'styles.sf.css',
        content: `
          @template card {
            padding: 8px;
          }

          @layer sf.utilities {
            .used-btn { color: red; }
            .orphan-box { padding: 4px; }
            .badge-primary { font-weight: bold; }
            .codicon-close { opacity: 0.8; }
            .safelisted-hook { display: block; }
          }

          #used-root { min-height: 100vh; }
          #dead-banner { display: none; }
        `,
      },
    ];
    const markup = ['<div id="used-root" class="used-btn"></div>', 'const cls = `badge-${tone}`;'];

    const diags = lintUnusedCssSelectors(
      tplFiles,
      markup,
      {
        enabled: true,
        ignorePrefixes: ['codicon-'],
        ignoreSelectors: ['.safelisted-*'],
      },
      {}
    );

    expect(diags.map((d) => d.token)).toEqual(['.orphan-box', '#dead-banner']);
    expect(diags.every((d) => d.code === 'SF_UNUSED_CSS_SELECTOR')).toBe(true);
  });
});

describe('Issue #126: opt-in includeFocusReset', () => {
  it('emits zero-specificity :focus / :focus-visible outline rules in sf.reset independent of includeReset', () => {
    const offRes = compileStarfall('', { includeReset: true, includeTheme: false });
    expect(offRes.layers.reset).not.toContain(':focus-visible');

    const onRes = compileStarfall('', {
      includeReset: false,
      includeFocusReset: true,
      includeTheme: false,
    });
    expect(onRes.layers.reset).toContain(
      ':where(button, input, select, textarea, a, summary, [tabindex]):focus'
    );
    expect(onRes.layers.reset).toContain(':focus-visible');
    expect(onRes.layers.reset).toContain('var(--sf-color-focus, var(--sf-color-primary))');
  });
});

describe('Issue #127 & #131: compile-time @interface contracts and @abstract template', () => {
  const contractSource = `
    @interface focusable-item {
      @require focus-visible;
    }

    @interface list-row extends focusable-item {
      @slot label;
      @slot meta?;
      @state selected;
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
  `;

  it('validates interface contracts, emits zero CSS for interfaces & abstract templates, and compiles concrete subclasses', () => {
    const res = compileStarfall(contractSource, { includeReset: false, includeTheme: false });
    expect(res.diagnostics).toHaveLength(0);
    expect(res.emittedTemplates).toContain('file-row');
    expect(res.emittedTemplates).not.toContain('base-row');
    expect(res.css).not.toContain('base-row');
    expect(res.css).not.toContain('list-row');
    expect(res.css).toContain('[data-sf~="file-row"]');
  });

  it('reports missing interface members, missing abstract hooks, abstract hooks in concrete templates, and direct abstract markup usage', () => {
    const broken = `
      @interface card-contract {
        @slot title;
        @variant compact;
        @require focus-visible;
        @require min-width: 0 on @slot title;
      }

      @abstract template base-card {
        @abstract @block surface;
      }

      @template broken-card extends base-card implements card-contract {
        @slot title {
          color: $color.fg;
        }
      }

      @template bad-concrete {
        @abstract @slot forbidden;
      }
    `;

    const res = compileStarfall(broken, {
      includeReset: false,
      includeTheme: false,
      content: ['<div data-sf="base-card"></div>'],
    });

    const codes = res.diagnostics.map((d) => d.code);
    expect(codes).toContain('SF_MISSING_ABSTRACT_MEMBER');
    expect(codes).toContain('SF_MISSING_INTERFACE_MEMBER');
    expect(codes).toContain('SF_ABSTRACT_IN_CONCRETE_TEMPLATE');
    expect(codes).toContain('SF_ABSTRACT_TEMPLATE_USAGE');

    // validateStarfallAttribute also catches direct abstract template usage
    const typegen = generateStarfallTypes(broken);
    const attrDiags = validateStarfallAttribute('base-card', typegen);
    expect(attrDiags.some((d) => d.code === 'SF_ABSTRACT_TEMPLATE_USAGE')).toBe(true);
  });

  it('emits interface and abstract subclass types, schema, impact graph, rename plan, context, and safe formatting', () => {
    const ast = parseStarfall(contractSource);
    const strictTypes = generateStrictStarfallTypes(ast);
    expect(strictTypes.templates).toEqual(['file-row']);
    expect(strictTypes.abstractTemplates).toEqual(['base-row']);
    expect(strictTypes.interfaces).toEqual(['focusable-item', 'list-row']);
    expect(strictTypes.dts).toContain("export type SfTemplateName = 'file-row';");
    expect(strictTypes.dts).toContain("export type SfAbstractTemplateName = 'base-row';");
    expect(strictTypes.dts).toContain('export type SfSubclasses<A extends SfAbstractTemplateName>');
    expect(strictTypes.dts).toContain(
      "export type SfInterfaceName = 'focusable-item' | 'list-row';"
    );
    expect(strictTypes.dts).toContain('export type SfImplements<I extends SfInterfaceName>');

    const schema = inspectStarfallSchema(contractSource);
    expect(schema.abstractTemplates).toEqual(['base-row']);
    expect(schema.interfaces?.find((i) => i.name === 'list-row')?.implementors).toEqual([
      'file-row',
    ]);

    const impact = analyzeSymbolImpact(ast, 'list-row', [
      { file: 'App.tsx', content: '<div data-sf="file-row"></div>' },
    ]);
    expect(impact.found).toBe(true);
    expect(impact.kind).toBe('interface');
    expect(impact.transitiveTemplates).toContain('file-row');
    expect(impact.markupReferences).toHaveLength(1);

    const renamePlan = planRenameSymbol({
      kind: 'interface',
      oldName: 'list-row',
      newName: 'selectable-row',
      templateFiles: [{ file: 'rows.sf.css', content: contractSource }],
      markupFiles: [],
    });
    expect(renamePlan.totalReplacements).toBe(2);
    expect(renamePlan.files[0].after).toContain('@interface selectable-row extends focusable-item');
    expect(renamePlan.files[0].after).toContain('implements selectable-row');

    const ctx = generateCompactAgentContext(ast);
    expect(ctx.markdown).toContain('## @interface Contracts');
    expect(ctx.markdown).toContain('`base-row` (abstract');

    // Reverse find recommends extending abstract templates instead of direct data-sf usage
    const found = findMatchingAbstractions(ast, 'display: flex; align-items: center; gap: 0.5rem;');
    const absMatch = found.matches.find((m) => m.name === 'base-row');
    if (absMatch) {
      expect(absMatch.reuseSuggestion).toContain('extends base-row');
    }

    // Formatter round-trip safety check preserves @interface and @abstract template
    const formatted = formatStarfall(contractSource, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatted.output).toContain('@interface list-row extends focusable-item {');
    expect(formatted.output).toContain('@abstract template base-row implements list-row {');
    expect(formatted.output).toContain('@abstract @block surface;');
  });

  it('supports multi-level abstract chaining (A -> B -> C), grouped variant fulfillment, and sf() instantiation guard', () => {
    const chainSource = `
      @abstract template base-pane {
        @block layout {
          @apply col;
        }
        @abstract @block surface;
        @abstract @slot body;
        @abstract @variant tone;
      }

      @abstract template surface-pane extends base-pane {
        @block surface {
          background: $color.surface;
        }
      }

      @template bookmarks-pane extends surface-pane {
        @slot body {
          @apply col overflow-y:auto;
        }
        @variant tone {
          primary {
            border-color: $color.primary;
          }
        }
      }

      @template incomplete-pane extends surface-pane {
        @slot body {
          @apply col;
        }
      }
    `;

    const res = compileStarfall(chainSource, {
      includeReset: false,
      includeTheme: false,
      content: ['const attr = sf("surface-pane");'],
    });
    expect(res.emittedTemplates).toEqual(['bookmarks-pane', 'incomplete-pane']);
    expect(
      res.diagnostics.some((d) => d.code === 'SF_MISSING_ABSTRACT_MEMBER' && d.token === 'tone')
    ).toBe(true);
    expect(
      res.diagnostics.some((d) => d.code === 'SF_MISSING_ABSTRACT_MEMBER' && d.token === 'surface')
    ).toBe(false);
    expect(
      res.diagnostics.some(
        (d) => d.code === 'SF_ABSTRACT_TEMPLATE_USAGE' && d.token === 'surface-pane'
      )
    ).toBe(true);

    const strictTypes = generateStrictStarfallTypes(parseStarfall(chainSource));
    expect(strictTypes.abstractTemplates).toEqual(['base-pane', 'surface-pane']);
    expect(strictTypes.dts).toContain("'base-pane': 'bookmarks-pane' | 'incomplete-pane';");
  });
});

describe('Issue #128: foreground alpha & container opacity contrast + noContainerOpacity', () => {
  it('factors foreground | alpha(...) and parent opacity < 1 into static contrast checks while exempting @state disabled and ignoreSelectors', () => {
    const sfCss = `
      @theme {
        $color.fg: #111111;
        $color.bg: #ffffff;
      }

      @template dimmed-card {
        color: $color.fg | alpha(35%);
        background: $color.bg;
      }

      @template opacity-parent {
        background: $color.bg;
        opacity: 0.4;

        @slot caption {
          color: $color.fg;
        }
      }

      @template decorative-overlay {
        opacity: 0.5;
      }

      @template disabled-btn {
        color: $color.fg;
        background: $color.bg;

        @state disabled {
          opacity: 0.35;
        }
      }
    `;

    const res = compileStarfall(sfCss, { includeReset: false });
    const contrastDiags = res.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST');
    expect(contrastDiags.some((d) => d.message.includes('dimmed-card'))).toBe(true);
    expect(contrastDiags.some((d) => d.message.includes('caption'))).toBe(true);
    expect(contrastDiags.some((d) => d.message.includes('disabled-btn'))).toBe(false);

    const ast = parseStarfall(sfCss);
    const opDiags = lintContainerOpacity(ast, {
      enabled: true,
      ignoreSelectors: ['decorative-*'],
    });
    expect(opDiags.map((d) => d.code)).toEqual(['SF_CONTAINER_OPACITY']);
    expect(opDiags[0].message).toContain('opacity-parent');
  });
});

describe('Issue #129: external contrastThemes, luminance classification, @contrast-bg & contrastPairs', () => {
  it('classifies palettes like Monokai and Dracula by luminance and loads JSON/CJS external files', () => {
    const dir = makeTempDir('sf-themes-');
    const jsonPath = path.join(dir, 'themes.json');
    fs.writeFileSync(
      jsonPath,
      JSON.stringify({
        Monokai: { '--host-bg': '#272822', '--host-fg': '#f8f8f2', '--host-muted': '#555550' },
        'Solarized Dawn': {
          '--host-bg': '#fdf6e3',
          '--host-fg': '#1f2937',
          '--host-muted': '#55606e',
        },
      }),
      'utf8'
    );

    const loaded = resolveContrastThemes({ contrastThemesFile: 'themes.json' }, dir);
    expect(loaded).toBeDefined();
    expect(classifyThemePaletteMode('Monokai', { light: {}, dark: {} }, loaded!.Monokai)).toBe(
      'dark'
    );
    expect(
      classifyThemePaletteMode('Solarized Dawn', { light: {}, dark: {} }, loaded!['Solarized Dawn'])
    ).toBe('light');

    const sfCss = `
      @theme bridge {
        $color.bg: var(--host-bg, #ffffff);
        $color.fg: var(--host-fg, #111111);
        $color.muted: var(--host-muted, #475569);
      }

      @template panel {
        @contrast-bg $color.bg;
        color: $color.muted;
      }
    `;

    const res = compileStarfall(sfCss, {
      includeDefaultDarkTheme: false,
      contrastThemes: loaded,
      contrastPairs: [{ fg: '$color.muted', bg: '$color.bg', label: 'muted on bg' }],
    });

    const monokaiFailures = res.diagnostics.filter(
      (d) => d.code === 'SF_TEMPLATE_CONTRAST' && d.message.includes('Monokai')
    );
    expect(monokaiFailures.length).toBeGreaterThanOrEqual(2);
    expect(res.css).not.toContain('@contrast-bg');

    const audit = auditThemeContrast(sfCss, {
      includeDefaultDarkTheme: false,
      contrastThemes: loaded,
      contrastPairs: [{ fg: '$color.muted', bg: '$color.bg', label: 'muted on bg' }],
    });
    expect(audit.ok).toBe(false);
    expect(audit.checks.some((c) => c.mode === 'Monokai' && !c.aaNormal)).toBe(true);
  });

  it('checks @contrast-bg and nested opacity inside @layer sf.utilities and registers contrastThemesFile as a watched dependency', () => {
    const dir = makeTempDir('sf-layered-contrast-');
    const themesPath = path.join(dir, 'palettes.json');
    fs.writeFileSync(
      themesPath,
      JSON.stringify({
        Monokai: {
          '--host-bg': '#272822',
          '--host-fg': '#f8f8f2',
          '--host-muted': '#555550',
        },
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'starfall.config.json'),
      JSON.stringify({ contrastThemesFile: 'palettes.json', includeDefaultDarkTheme: false }),
      'utf8'
    );
    const sfFile = path.join(dir, 'styles.sf.css');
    const sfSource = `
      @theme bridge {
        $color.bg: var(--host-bg, #ffffff);
        $color.fg: var(--host-fg, #111111);
        $color.muted: var(--host-muted, #475569);
      }

      @layer sf.utilities {
        .diff-deleted {
          @contrast-bg $color.bg;
          color: $color.muted;
        }
        .panel-tab {
          background: $color.bg;
          opacity: 0.35;
          .tab-badge {
            color: $color.fg;
          }
        }
      }
    `;
    fs.writeFileSync(sfFile, sfSource, 'utf8');

    const loaded = resolveContrastThemes({ contrastThemesFile: 'palettes.json' }, dir);
    expect(getContrastThemesFilePath({ contrastThemesFile: 'palettes.json' }, dir)).toBe(
      themesPath
    );

    const compiled = compileStarfall(sfSource, {
      includeDefaultDarkTheme: false,
      contrastThemes: loaded,
    });
    expect(compiled.css).not.toContain('@contrast-bg');
    expect(
      compiled.diagnostics.some(
        (d) =>
          d.code === 'SF_TEMPLATE_CONTRAST' &&
          d.message.includes('.diff-deleted') &&
          d.message.includes('Monokai')
      )
    ).toBe(true);
    expect(
      compiled.diagnostics.some(
        (d) =>
          d.code === 'SF_TEMPLATE_CONTRAST' &&
          d.message.includes('.tab-badge') &&
          d.message.includes('Monokai')
      )
    ).toBe(true);

    // esbuild plugin watches contrastThemesFile
    const esPlugin = starfallEsbuild({ root: dir });
    let onLoadCb:
      | ((args: {
          path: string;
          namespace: string;
          pluginData?: unknown;
        }) => { watchFiles?: string[] } | null | undefined)
      | undefined;
    esPlugin.setup({
      onResolve() {},
      onLoad(_opts, cb) {
        onLoadCb = cb;
      },
    });
    const loadRes = onLoadCb?.({
      path: 'starfall.css',
      namespace: 'starfall-css',
      pluginData: { isVirtual: true },
    });
    expect(loadRes?.watchFiles).toContain(themesPath);

    // PostCSS plugin registers contrastThemesFile as dependency
    const postcssPlugin = starfallPostcss({ rootDir: dir });
    const messages: Array<Record<string, unknown>> = [];
    postcssPlugin.Once(
      {
        toString: () => '',
        walkAtRules(name, cb) {
          if (name === 'starfall') cb({ replaceWith() {} });
        },
      },
      { result: { messages } }
    );
    expect(messages.some((m) => m.type === 'dependency' && m.file === themesPath)).toBe(true);
  });
});

describe('Issue #130: layer percentage shares, template-to-utility ratio & utility budget ratchets', () => {
  it('computes per-layer pct, layerSummary, and enforces maxUtilityPct / maxUtilityKb', () => {
    const sfCss = `
      @template card { padding: 8px; }
      @layer sf.utilities {
        .big-legacy-1 { padding: 12px; margin: 12px; border: 1px solid red; background: white; }
        .big-legacy-2 { padding: 14px; margin: 14px; border: 1px solid blue; background: black; }
      }
    `;
    const compiled = compileStarfall(sfCss, { includeReset: false, includeTheme: false });
    const report = analyzeCssBudget(compiled.css, {
      limits: { maxUtilityPct: 25, maxUtilityKb: 0.05 },
    });

    expect(report.ok).toBe(false);
    expect(report.layerBreakdown['sf.utilities'].pct).toBeGreaterThan(25);
    expect(report.layerSummary.utilityPct).toBeGreaterThan(25);
    expect(report.layerSummary.templateToUtilityRatio).not.toBeNull();
    expect(report.violations.map((v) => v.metric)).toEqual(['maxUtilityPct', 'maxUtilityKb']);
  });
});

describe('CLI & LSP end-to-end integration for #121 through #131', () => {
  it('runs CLI check --fix, audit --unused-selectors --budget, build --focus-reset, and LSP hover/definition for @interface', () => {
    const dir = makeTempDir('sf-cli-121-131-');
    fs.writeFileSync(
      path.join(dir, 'app.sf.css'),
      `
@interface row-contract {
  @slot label;
  @state selected;
}

@abstract template base-row implements row-contract {
  @abstract @block surface;
  @slot label {
    color: $color.fg;
  }
}

@template item-row extends base-row {
  @block surface {
    background: color-mix(in srgb, $color.brand 85%, black);
    color: $color.on-brand;
    margin-left: 8px;
  }
  @state selected {
    background: $color.surface-2;
    color: $color.fg;
  }
}

@layer sf.utilities {
  .unused-legacy-cls {
    padding-right: 10px;
  }
}
`.trimStart(),
      'utf8'
    );
    fs.writeFileSync(path.join(dir, 'index.html'), '<div data-sf="item-row"></div>', 'utf8');

    // 1. build --focus-reset
    const outCss = path.join(dir, 'out.css');
    const buildExit = runCli(['build', '--focus-reset', '--out', 'out.css'], dir);
    expect(buildExit).toBe(0);
    expect(fs.readFileSync(outCss, 'utf8')).toContain(':focus-visible');

    // 2. check --prefer-color-pipe --prefer-logical-utilities --fix
    const fixExit = runCli(
      ['check', '--prefer-color-pipe', '--prefer-logical-utilities', '--fix', '--json'],
      dir
    );
    expect(fixExit).toBe(0);
    const updatedSf = fs.readFileSync(path.join(dir, 'app.sf.css'), 'utf8');
    expect(updatedSf).toContain('$color.brand | darken(15%)');
    expect(updatedSf).toContain('margin-inline-start: 8px;');
    expect(updatedSf).toContain('padding-inline-end: 10px;');

    // 3. audit --unused-selectors catches .unused-legacy-cls
    const auditExit = runCli(['audit', '--unused-selectors', '--json'], dir);
    expect(auditExit).toBe(1);

    // 4. LSP hover & definition on @interface row-contract
    const lsp = createStarfallLspServer(dir);
    const uri = `file:///${path.join(dir, 'app.sf.css').replace(/\\/g, '/')}`;
    lsp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    lsp.handleMessage({
      jsonrpc: '2.0',
      method: 'textDocument/didOpen',
      params: { textDocument: { uri, languageId: 'css', version: 1, text: updatedSf } },
    });
    const implLine = updatedSf.split('\n').findIndex((l) => l.includes('implements row-contract'));
    const implChar = updatedSf.split('\n')[implLine].indexOf('row-contract') + 2;

    const hoverRes = lsp.handleMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'textDocument/hover',
      params: { textDocument: { uri }, position: { line: implLine, character: implChar } },
    });
    expect(JSON.stringify(hoverRes?.result)).toContain('@interface row-contract');

    const defRes = lsp.handleMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'textDocument/definition',
      params: { textDocument: { uri }, position: { line: implLine, character: implChar } },
    });
    expect((defRes?.result as { range: { start: { line: number } } })?.range.start.line).toBe(0);
  });
});

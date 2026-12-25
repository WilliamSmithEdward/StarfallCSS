import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeSymbolImpact,
  computeResolvedStyles,
  extractElementContextAtLine,
  generateCompactAgentContext,
  planRenameSymbol,
} from '../src/core/agent-tools.js';
import { analyzeCssBudget } from '../src/core/budget.js';
import { compileStarfall, compileStarfallAst } from '../src/core/compiler.js';
import { migrateVanillaCssToStarfall } from '../src/core/css-migrate.js';
import {
  applyTokenizationFixes,
  auditFuzzyDuplicates,
  auditMarkupDuplicates,
  auditTokenization,
  auditZIndexStacking,
  findMatchingAbstractions,
} from '../src/core/dry-engine.js';
import {
  extractDynamicSfWarnings,
  extractTokensFromContent,
  extractUtilityFirstLocations,
} from '../src/core/extractor.js';
import { formatStarfall } from '../src/core/formatter.js';
import {
  findUnusedStarfallSymbols,
  lintNoInlineStyles,
  lintStarfallSource,
  rewriteColorMixAlphaToPipe,
} from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { formatDiagnosticsAsSarif } from '../src/core/sarif.js';
import { decodeSourceMapV3, type SourceMapV3 } from '../src/core/sourcemap.js';
import { auditThemeContrast, inspectStarfallSchema } from '../src/core/typegen.js';
import { runCli } from '../src/integrations/cli.js';
import { starfallEsbuild } from '../src/integrations/esbuild.js';
import {
  buildVerifyFixtureHtml,
  detectLocalBrowserPath,
  parseVerifyProbeDom,
} from '../src/integrations/verify.js';

function captureConsoleLog<T>(fn: () => T): { result: T; stdout: string } {
  const chunks: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origErr = console.error;
  console.log = (...args: unknown[]) => {
    chunks.push(args.map(String).join(' '));
  };
  console.warn = () => {};
  console.error = () => {};
  try {
    const result = fn();
    return { result, stdout: chunks.join('\n') };
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origErr;
  }
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/* ============================================================================
 * Issue #114: Precision Per-Declaration Source Maps
 * ============================================================================ */

describe('Issue #114: Precision CSS Source Map v3 accuracy', () => {
  it('emits per-declaration line/column mappings, names, sourcesContent, boundary resets, and utility locations', () => {
    const tokensSrc = [
      '@theme {',
      '  $color.brand-ink: #1e293b;',
      '}',
      '@keyframes pulse-ring {',
      '  from { opacity: 0.4; }',
      '  to { opacity: 1; }',
      '}',
    ].join('\n');

    const baseSrc = [
      '@macro focus-ring {',
      '  outline: 2px solid $color.primary;',
      '}',
      '@template base-box {',
      '  @block surface {',
      '    background: $color.surface;',
      '    border-radius: $radius.lg;',
      '  }',
      '}',
    ].join('\n');

    const childSrc = [
      '@template hero-box extends base-box {',
      '  @block surface {',
      '    @parent;',
      '    color: $color.brand-ink;',
      '    @include focus-ring;',
      '  }',
      '}',
    ].join('\n');

    const combined = [
      `@starfall-source "tokens.sf.css" 1;\n${tokensSrc}`,
      `@starfall-source "base.sf.css" 1;\n${baseSrc}`,
      `@starfall-source "child.sf.css" 1;\n${childSrc}`,
    ].join('\n\n');

    const html = '<div data-sf="hero-box | pad:6">Hello</div>';
    const utilLocs = extractUtilityFirstLocations([{ file: 'src/index.html', content: html }]);

    const compiled = compileStarfall(combined, {
      content: [html],
      sourceMap: true,
      sourceMapFile: 'out.css',
      utilityLocations: utilLocs,
    });

    expect(compiled.map).toBeTruthy();
    const mapJson = JSON.parse(compiled.map!) as SourceMapV3;
    expect(mapJson.version).toBe(3);
    expect(mapJson.sources).toContain('tokens.sf.css');
    expect(mapJson.sources).toContain('base.sf.css');
    expect(mapJson.sources).toContain('child.sf.css');
    expect(mapJson.sources).toContain('src/index.html');
    expect(mapJson.sourcesContent?.length).toBe(mapJson.sources.length);
    expect(mapJson.names.length).toBeGreaterThan(0);

    const decoded = decodeSourceMapV3(compiled.map!);
    const cssLines = compiled.css.split('\n');

    // Declaration from parent (`background:`) maps back to `base.sf.css` line 6 (1-based)
    const bgLineNum =
      cssLines.findIndex(
        (l) => l.includes('background: var(--sf-color-surface)') && l.startsWith('  ')
      ) + 1;
    expect(bgLineNum).toBeGreaterThan(0);
    const bgSeg = decoded.find((s) => s.generatedLine === bgLineNum && s.source === 'base.sf.css');
    expect(bgSeg).toBeDefined();
    expect(bgSeg?.sourceLine).toBe(6);

    // Declaration from child (`color:`) maps to `child.sf.css` line 4 (1-based)
    const colorLineNum =
      cssLines.findIndex((l) => l.includes('color: var(--sf-color-brand-ink)')) + 1;
    expect(colorLineNum).toBeGreaterThan(0);
    const colorSeg = decoded.find(
      (s) => s.generatedLine === colorLineNum && s.source === 'child.sf.css'
    );
    expect(colorSeg).toBeDefined();
    expect(colorSeg?.sourceLine).toBe(4);

    // Declaration from `@include focus-ring` maps to `base.sf.css` line 2 (1-based)
    const outlineLineNum = cssLines.findIndex((l) => l.includes('outline: 2px solid')) + 1;
    expect(outlineLineNum).toBeGreaterThan(0);
    const outlineSeg = decoded.find(
      (s) => s.generatedLine === outlineLineNum && s.source === 'base.sf.css'
    );
    expect(outlineSeg).toBeDefined();
    expect(outlineSeg?.sourceLine).toBe(2);

    // Utility rule maps to first markup usage in `src/index.html` line 1 (1-based)
    const utilSeg = decoded.find((s) => s.source === 'src/index.html');
    expect(utilSeg).toBeDefined();
    expect(utilSeg?.sourceLine).toBe(1);

    // Boundary reset segments (1-field VLQ segments, e.g. `A` or `E`) exist in `mappings`
    const hasResetSegment = mapJson.mappings
      .split(';')
      .some((line) => line.split(',').some((seg) => seg.length === 1));
    expect(hasResetSegment).toBe(true);

    // Minify-aware mappings preserve multiple mapped segments on minified lines
    const minified = compileStarfall(combined, {
      content: [html],
      minify: true,
      sourceMap: true,
      sourceMapIncludeContent: false,
      sourceMapFile: 'out.min.css',
    });
    const minMap = JSON.parse(minified.map!) as SourceMapV3;
    expect(minMap.sourcesContent).toBeUndefined();
    const minDecoded = decodeSourceMapV3(minified.map!);
    expect(minDecoded.some((s) => s.source === 'child.sf.css')).toBe(true);
    expect(minDecoded.some((s) => s.source === 'base.sf.css')).toBe(true);
  });

  it('supports inline source maps via sourceMap: "inline" and CLI --sourcemap=inline', () => {
    const dir = makeTempDir('sf-114-inline-');
    try {
      fs.writeFileSync(
        path.join(dir, 'styles.sf.css'),
        '@template chip { padding: $space.2; color: $color.fg; }\n',
        'utf8'
      );
      fs.writeFileSync(path.join(dir, 'index.html'), '<span data-sf="chip">Hi</span>\n', 'utf8');

      const { result: code } = captureConsoleLog(() =>
        runCli(['build', '--sourcemap=inline', '-o', 'dist/out.css'], dir)
      );
      expect(code).toBe(0);
      const outCss = fs.readFileSync(path.join(dir, 'dist/out.css'), 'utf8');
      expect(outCss).toContain('/*# sourceMappingURL=data:application/json;charset=utf-8;base64,');
      expect(fs.existsSync(path.join(dir, 'dist/out.css.map'))).toBe(false);

      const b64 = outCss
        .split('sourceMappingURL=data:application/json;charset=utf-8;base64,')[1]
        .split(' */')[0];
      const decodedMap = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as SourceMapV3;
      expect(decodedMap.version).toBe(3);
      expect(decodedMap.sources.length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* ============================================================================
 * Issue #115: Markup DRY, Fuzzy Clustering, Reverse Search & Auto-Tokenization
 * ============================================================================ */

describe('Issue #115: DRY & Abstraction Intelligence', () => {
  it('audits repeated markup utility chains via auditMarkupDuplicates and CLI --markup-duplicates', () => {
    const html = [
      '<div data-sf="hstack between middle gap:3 px:4 py:2">One</div>',
      '<div data-sf="py:2 px:4 gap:3 middle between hstack">Two</div>',
      '<div data-sf="hstack middle between px:4 py:2 gap:3">Three</div>',
    ].join('\n');

    const res = auditMarkupDuplicates([{ file: 'page.html', content: html }], {
      minTokens: 4,
      minOccurrences: 3,
      extractNamePrefix: 'row-bar',
    });
    expect(res.groups.length).toBe(1);
    expect(res.groups[0].occurrences.length).toBe(3);
    expect(res.groups[0].suggestedTemplateName).toBe('row-bar');
    expect(res.groups[0].suggestedTemplateCss).toContain('@template row-bar');
  });

  it('finds fuzzy subset and parameterized DRY clusters via auditFuzzyDuplicates', () => {
    const src = `@starfall-source "ui.sf.css" 1;
@template alert-info {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-color: #38bdf8;
}
@template alert-warn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-color: #f59e0b;
}
`;
    const ast = parseStarfall(src);
    const fuzzy = auditFuzzyDuplicates(ast, { minDeclarations: 3 });
    expect(fuzzy.clusters.length).toBe(1);
    expect(fuzzy.clusters[0].kind).toBe('parameterized');
    expect(fuzzy.clusters[0].varyingProperties.map((v) => v.property)).toEqual(['border-color']);
    expect(fuzzy.clusters[0].suggestion).toContain('@macro');
    expect(fuzzy.clusters[0].suggestion).toContain('$border-color');
  });

  it('ranks existing abstractions with findMatchingAbstractions and CLI starfall find', () => {
    const dir = makeTempDir('sf-115-find-');
    try {
      fs.writeFileSync(
        path.join(dir, 'design.sf.css'),
        `
@macro center-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
@template pill-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 9999px;
}
`,
        'utf8'
      );
      const { result: code, stdout } = captureConsoleLog(() =>
        runCli(['find', 'display: flex; align-items: center; gap: 8px;', '--json'], dir)
      );
      expect(code).toBe(0);
      const parsed = JSON.parse(stdout) as ReturnType<typeof findMatchingAbstractions>;
      expect(parsed.matches.length).toBeGreaterThan(0);
      expect(parsed.matches[0].name).toBe('center-row');
      expect(parsed.matches[0].reuseSuggestion).toContain('@include center-row');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reverse-matches hardcoded colors, spacing, radii, and text to @theme tokens and auto-fixes exact literals', () => {
    const dir = makeTempDir('sf-115-tokens-');
    try {
      const sfPath = path.join(dir, 'styles.sf.css');
      const initial = `@theme {
  $color.brand: #6366f1;
  $space.4: 16px;
  $radius.md: 8px;
}

@template card {
  color: #6366f1;
  background: rgba(99, 102, 241, 0.2);
  padding: 16px;
  border-radius: 8px;
}
`;
      fs.writeFileSync(sfPath, initial, 'utf8');

      const ast = parseStarfall(initial);
      const audit = auditTokenization(ast, [{ file: 'styles.sf.css', content: initial }]);
      expect(audit.findings.some((f) => f.rawValue === '#6366f1' && f.exact)).toBe(true);
      expect(
        audit.findings.some(
          (f) => f.rawValue.startsWith('rgba(') && f.suggestedToken.includes('| alpha(20%)')
        )
      ).toBe(true);
      expect(audit.findings.some((f) => f.suggestedToken === '$space.4' && f.exact)).toBe(true);
      expect(audit.findings.some((f) => f.suggestedToken === '$radius.md' && f.exact)).toBe(true);

      const applied = applyTokenizationFixes(initial, audit.findings);
      expect(applied.replacedCount).toBeGreaterThanOrEqual(3);
      expect(applied.output).toContain('color: $color.brand;');
      expect(applied.output).toContain('padding: $space.4;');
      expect(applied.output).toContain('border-radius: $radius.md;');

      // CLI `--tokens --fix`
      const { result: fixCode } = captureConsoleLog(() =>
        runCli(['audit', '--tokens', '--fix', '--json'], dir)
      );
      expect(fixCode).toBe(0);
      const updatedDisk = fs.readFileSync(sfPath, 'utf8');
      expect(updatedDisk).toContain('color: $color.brand;');
      expect(updatedDisk).toContain('padding: $space.4;');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* ============================================================================
 * Issue #116: Refactor Rename, Impact Graph, Computed Explain & Agent Context
 * ============================================================================ */

describe('Issue #116: Agent Refactoring, Impact, Computed Inspector & Compact Context', () => {
  it('atomically renames templates, variants, slots, macros, and tokens across .sf.css and markup', () => {
    const dir = makeTempDir('sf-116-rename-');
    try {
      fs.writeFileSync(
        path.join(dir, 'ui.sf.css'),
        `@template old-card {
  padding: $space.4;
  @variant featured {
    border-color: $color.primary;
  }
  @slot header {
    font-weight: 700;
  }
}

@template sub-card extends old-card {
  color: $color.fg;
}
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(dir, 'App.tsx'),
        `export function App() {
  return (
    <section data-sf="old-card featured | pad:6">
      <div data-sf="@header">Title</div>
    </section>
  );
}
`,
        'utf8'
      );

      // Dry run first does not touch disk
      const { result: dryCode, stdout: dryOut } = captureConsoleLog(() =>
        runCli(['refactor', 'rename', 'template', 'old-card', 'surface-card', '--json'], dir)
      );
      expect(dryCode).toBe(0);
      const dryJson = JSON.parse(dryOut) as { dryRun: boolean; changedFiles: number };
      expect(dryJson.dryRun).toBe(true);
      expect(dryJson.changedFiles).toBe(2);
      expect(fs.readFileSync(path.join(dir, 'App.tsx'), 'utf8')).toContain('old-card');

      // Apply with --write
      const { result: writeCode } = captureConsoleLog(() =>
        runCli(['refactor', 'rename', 'template', 'old-card', 'surface-card', '--write'], dir)
      );
      expect(writeCode).toBe(0);
      expect(fs.readFileSync(path.join(dir, 'ui.sf.css'), 'utf8')).toContain(
        '@template surface-card'
      );
      expect(fs.readFileSync(path.join(dir, 'ui.sf.css'), 'utf8')).toContain(
        'extends surface-card'
      );
      expect(fs.readFileSync(path.join(dir, 'App.tsx'), 'utf8')).toContain('surface-card featured');

      // Verify post-rename `starfall check` passes cleanly
      const { result: checkCode } = captureConsoleLog(() => runCli(['check'], dir));
      expect(checkCode).toBe(0);

      // Direct API check for token rename
      const tokenPlan = planRenameSymbol({
        kind: 'token',
        oldName: '$color.brand',
        newName: '$color.accent-main',
        templateFiles: [
          {
            file: 't.sf.css',
            content: '@theme { $color.brand: #123456; }\n@template a { color: $color.brand; }',
          },
        ],
        markupFiles: [],
      });
      expect(tokenPlan.totalReplacements).toBe(2);
      expect(tokenPlan.files[0].after).toContain('$color.accent-main');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('computes transitive impact graphs via analyzeSymbolImpact and CLI starfall impact', () => {
    const src = `@starfall-source "ui.sf.css" 1;
@template base-panel {
  @block surface { background: $color.surface; }
}
@template mid-panel extends base-panel {
  @block surface { @parent; border: 1px solid $color.border; }
}
@template leaf-panel extends mid-panel {
  padding: $space.4;
}
`;
    const ast = parseStarfall(src);
    const impact = analyzeSymbolImpact(ast, 'base-panel', [
      { file: 'View.tsx', content: '<div data-sf="leaf-panel">Hi</div>' },
    ]);
    expect(impact.found).toBe(true);
    expect(impact.kind).toBe('template');
    expect(impact.directConsumers.map((c) => c.name)).toContain('mid-panel');
    expect(impact.transitiveTemplates).toContain('leaf-panel');
    expect(impact.markupReferences.length).toBe(1);
    expect(impact.markupReferences[0].matchedSymbol).toBe('leaf-panel');
  });

  it('resolves winning computed styles across @layers, parent @slots, and --at file:line', () => {
    const dir = makeTempDir('sf-116-explain-');
    try {
      fs.writeFileSync(
        path.join(dir, 'ui.sf.css'),
        `@template panel {
  padding: $space.4;
  @slot title {
    color: $color.muted;
    font-size: 14px;
  }
}
`,
        'utf8'
      );
      const htmlPath = path.join(dir, 'page.html');
      fs.writeFileSync(
        htmlPath,
        [
          '<section data-sf="panel">',
          '  <h2 data-sf="@title | text:primary">Heading</h2>',
          '</section>',
        ].join('\n'),
        'utf8'
      );

      const ctx = extractElementContextAtLine(fs.readFileSync(htmlPath, 'utf8'), 2, 'data-sf');
      expect(ctx?.parentTemplates).toContain('panel');

      const ast = parseStarfall(fs.readFileSync(path.join(dir, 'ui.sf.css'), 'utf8'));
      const computed = computeResolvedStyles(ctx!.attrValue, ast, {
        parentTemplates: ctx!.parentTemplates,
        tagName: ctx!.tagName,
      });
      const colorProp = computed.properties.find((p) => p.property === 'color');
      expect(colorProp?.layer).toBe('utilities');
      expect(colorProp?.overridden.some((o) => o.layer === 'slots')).toBe(true);

      const { result: cliCode, stdout } = captureConsoleLog(() =>
        runCli(['explain', '--at', 'page.html:2', '--computed', '--json'], dir)
      );
      expect(cliCode).toBe(0);
      const parsed = JSON.parse(stdout) as {
        location: { file: string; line: number };
        computed: ReturnType<typeof computeResolvedStyles>;
      };
      expect(parsed.location.line).toBe(2);
      expect(parsed.computed.parentTemplates).toContain('panel');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('emits compact token-budgeted agent context via generateCompactAgentContext and starfall context', () => {
    const dir = makeTempDir('sf-116-ctx-');
    try {
      fs.writeFileSync(
        path.join(dir, 'design.sf.css'),
        `@theme { $color.brand: #6366f1; }
@macro focus-ring($width: 2px) { outline: $width solid $color.brand; }
@template card-a { @variant lg { padding: $space.8; } @slot head { font-weight: 700; } }
@template card-b { padding: $space.2; }
`,
        'utf8'
      );
      fs.writeFileSync(path.join(dir, 'CardA.tsx'), '<div data-sf="card-a lg">A</div>\n', 'utf8');

      const { result: code, stdout } = captureConsoleLog(() =>
        runCli(['context', '--files', 'CardA.tsx', '--json'], dir)
      );
      expect(code).toBe(0);
      const ctx = JSON.parse(stdout) as ReturnType<typeof generateCompactAgentContext>;
      expect(ctx.markdown).toContain('card-a');
      expect(ctx.markdown).not.toContain('card-b');
      expect(ctx.markdown).toContain('focus-ring');
      expect(ctx.estimatedCharsSavedVsSchema).toBeGreaterThan(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* ============================================================================
 * Issue #117: @cq/@container, $z.*, Nested @macro/@use, Imperative & Alpha Pipe
 * ============================================================================ */

describe('Issue #117: First-class ergonomics, safety & runtime bridges', () => {
  it('compiles @cq / @container named & comparison queries and container:* utilities', () => {
    const sfCss = `@template side-nav {
  @cq(sidebar < 420px) {
    gap: $space.2;
  }
  @container sidebar (inline-size >= $container.md) {
    padding: $space.6;
  }
}
`;
    const html =
      '<aside data-sf="container:sidebar side-nav | @sidebar/sm:pad:4 cq-sm:gap:3"></aside>';
    const compiled = compileStarfall(sfCss, { content: [html] });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain('@container sidebar (width < 420px)');
    expect(compiled.css).toContain('@container sidebar (inline-size >= 480px)');
    expect(compiled.css).toContain('container-name: sidebar;');
    expect(compiled.css).toContain('container-type: inline-size;');
    expect(compiled.css).toContain('@container sidebar (min-width: 340px)');
    expect(compiled.css).toContain('@container (min-width: 340px)');
  });

  it('provides semantic $z.* scale, z:* utility, lint.noRawZIndex, and auditZIndexStacking', () => {
    const sfCss = `@starfall-source "layers.sf.css" 1;
@template modal-backdrop {
  z-index: $z.overlay;
}
@template rogue-tooltip {
  z-index: 9999;
}
`;
    const compiled = compileStarfall(sfCss, {
      content: ['<div data-sf="modal-backdrop | z:modal"></div>'],
    });
    expect(compiled.css).toContain('--sf-z-modal: 50;');
    expect(compiled.css).toContain('z-index: var(--sf-z-overlay);');
    expect(compiled.css).toContain('z-index: var(--sf-z-modal);');

    const lintDiags = lintStarfallSource(sfCss, 'layers.sf.css', { noRawZIndex: true });
    expect(lintDiags.some((d) => d.code === 'SF_NO_RAW_Z_INDEX')).toBe(true);

    const zAudit = auditZIndexStacking(parseStarfall(sfCss));
    expect(zAudit.tokenCount).toBe(1);
    expect(zAudit.rawCount).toBe(1);
    expect(zAudit.entries[0].resolvedValue).toBe(40);
    expect(zAudit.entries[1].resolvedValue).toBe(9999);
  });

  it('expands nested &:hover/@state in @macro and supports @use inside @layer sf.*', () => {
    const sfCss = `@macro hover-elevate {
  transition: transform 150ms ease;
  &:hover {
    transform: translateY(-2px);
  }
  @state active {
    transform: scale(0.98);
  }
}

@template surface-trait {
  background: $color.surface;
  border-radius: $radius.md;
}

@template action-card {
  @include hover-elevate;
}

@layer sf.utilities {
  .custom-box {
    @use surface-trait;
    padding: 8px;
  }
}
`;
    const compiled = compileStarfall(sfCss, {
      content: ['<div data-sf="action-card">Go</div>'],
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain(':hover');
    expect(compiled.css).toContain('translateY(-2px)');
    expect(compiled.css).toContain('scale(0.98)');
    expect(compiled.css).toContain('.custom-box');
    expect(compiled.css).toContain('background: var(--sf-color-surface)');
  });

  it('scans imperative dataset.sf / setAttribute / sfSlot, preserves safelist, and warns on dynamic data-sf', () => {
    const js = `
el.dataset.sf = 'card-alpha | pad:4';
btn.setAttribute('data-sf', 'card-beta | text:primary');
const s = sfSlot('card-alpha', '@header');
other.dataset.sf = dynamicExpr;
`;
    const tokens = extractTokensFromContent(js);
    expect(tokens).toContain('card-alpha');
    expect(tokens).toContain('card-beta');
    expect(tokens).toContain('@header');
    expect(tokens).toContain('pad:4');

    const dynWarnings = extractDynamicSfWarnings(js, 'app.ts');
    expect(dynWarnings.some((d) => d.code === 'SF_DYNAMIC_SF_UNTRACKED')).toBe(true);

    const sfCss = `
@template badge-info { color: $color.primary; }
@template badge-warn { color: $color.accent; }
@template unused-box { color: $color.muted; }
`;
    const compiled = compileStarfall(sfCss, {
      content: ['<div></div>'],
      treeShakeTemplates: true,
      safelist: ['badge-*'],
    });
    expect(compiled.emittedTemplates).toContain('badge-info');
    expect(compiled.emittedTemplates).toContain('badge-warn');
    expect(compiled.emittedTemplates).not.toContain('unused-box');
  });

  it('flags verbose color-mix(..., transparent) with preferAlphaPipe and rewrites via --fix', () => {
    const src = `@template chip {
  background: color-mix(in oklab, var(--sf-color-primary) 20%, transparent);
  border-color: color-mix(in srgb, $color.accent 35%, transparent);
}
`;
    const diags = lintStarfallSource(src, 'chip.sf.css', { preferAlphaPipe: true });
    expect(diags.filter((d) => d.code === 'SF_PREFER_ALPHA_PIPE').length).toBe(2);

    const rewritten = rewriteColorMixAlphaToPipe(src);
    expect(rewritten.replacedCount).toBe(2);
    expect(rewritten.output).toContain('$color.primary | alpha(20%)');
    expect(rewritten.output).toContain('$color.accent | alpha(35%)');

    // `noRawColors` emits alpha pipe hint for translucent rgba literals
    const rgbaDiags = lintStarfallSource(
      '@template t { background: rgba(99, 102, 241, 0.25); }',
      't.sf.css',
      { noRawColors: true }
    );
    expect(rgbaDiags.length).toBe(1);
    expect(rgbaDiags[0].message).toContain('| alpha(');
  });
});

/* ============================================================================
 * Issue #118: build --check, esbuild, @keyframes/@property, @lang, Contrast, CSP,
 * Config Schema, Vanilla CSS Codemod, SARIF & Headless Verify
 * ============================================================================ */

describe('Issue #118: Production Build, Motion, I18n, CSP, Migration, SARIF & Verify', () => {
  it('verifies artifact freshness with starfall build --check', () => {
    const dir = makeTempDir('sf-118-check-');
    try {
      fs.writeFileSync(
        path.join(dir, 'app.sf.css'),
        '@template box { padding: $space.4; }\n',
        'utf8'
      );
      fs.writeFileSync(path.join(dir, 'index.html'), '<div data-sf="box"></div>\n', 'utf8');

      // Missing output -> --check fails
      const { result: missingCode } = captureConsoleLog(() =>
        runCli(['build', '--check', '-o', 'dist/app.css'], dir)
      );
      expect(missingCode).toBe(1);

      // Build -> --check passes
      const { result: buildCode } = captureConsoleLog(() =>
        runCli(['build', '-o', 'dist/app.css'], dir)
      );
      expect(buildCode).toBe(0);

      const { result: freshCode } = captureConsoleLog(() =>
        runCli(['build', '--check', '-o', 'dist/app.css'], dir)
      );
      expect(freshCode).toBe(0);

      // Mutate output -> --check fails
      fs.appendFileSync(path.join(dir, 'dist/app.css'), '\n/* stale */\n', 'utf8');
      const { result: staleCode } = captureConsoleLog(() =>
        runCli(['build', '--check', '-o', 'dist/app.css'], dir)
      );
      expect(staleCode).toBe(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('compiles .sf.css in CSS and ?raw/?inline modes via zero-dependency starfallEsbuild plugin', async () => {
    const dir = makeTempDir('sf-118-esbuild-');
    try {
      const sfPath = path.join(dir, 'styles.sf.css');
      fs.writeFileSync(sfPath, '@template pill { border-radius: 9999px; }\n', 'utf8');
      fs.writeFileSync(path.join(dir, 'view.html'), '<span data-sf="pill | pad:2">Ok</span>\n');

      type OnLoadCb = (args: {
        path: string;
        namespace: string;
        pluginData?: Record<string, unknown>;
      }) => { contents: string; loader?: string; watchFiles?: string[] } | null | undefined;
      type OnResolveCb = (args: {
        path: string;
        importer: string;
        resolveDir: string;
      }) =>
        | { path: string; namespace?: string; pluginData?: Record<string, unknown> }
        | null
        | undefined;

      let onResolveFn: OnResolveCb | undefined;
      let onLoadFn: OnLoadCb | undefined;

      const plugin = starfallEsbuild({ root: dir });
      plugin.setup({
        onResolve(_opts, cb) {
          onResolveFn = cb as OnResolveCb;
        },
        onLoad(_opts, cb) {
          onLoadFn = cb as OnLoadCb;
        },
      });

      const resolvedCss = onResolveFn!({ path: './styles.sf.css', importer: '', resolveDir: dir });
      expect(resolvedCss?.namespace).toBe('starfall-css');
      const loadedCss = onLoadFn!({
        path: resolvedCss!.path,
        namespace: resolvedCss!.namespace!,
        pluginData: resolvedCss!.pluginData,
      });
      expect(loadedCss?.loader).toBe('css');
      expect(loadedCss?.contents).toContain('border-radius: 9999px');
      expect(loadedCss?.watchFiles?.length).toBeGreaterThan(0);

      const resolvedRaw = onResolveFn!({
        path: './styles.sf.css?raw',
        importer: '',
        resolveDir: dir,
      });
      const loadedRaw = onLoadFn!({
        path: resolvedRaw!.path,
        namespace: resolvedRaw!.namespace!,
        pluginData: resolvedRaw!.pluginData,
      });
      expect(loadedRaw?.loader).toBe('text');
      expect(loadedRaw?.contents).toContain('border-radius: 9999px');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('parses, tree-shakes, validates, and formats @keyframes/@property and emits [hidden] reset', () => {
    const sfCss = `@property --sf-progress {
  syntax: '<percentage>';
  inherits: false;
  initial-value: 0%;
}

@keyframes fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes orphan-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@template toast-box {
  animation: fade-in 200ms ease, ghost-missing 100ms linear;
}
`;
    const ast = parseStarfall(sfCss);
    expect(ast.keyframes?.some((k) => k.name === 'fade-in')).toBe(true);
    expect(ast.keyframes?.some((k) => k.name === 'orphan-spin')).toBe(true);
    expect(ast.properties?.some((p) => p.name === '--sf-progress')).toBe(true);

    // Formatter preserves @keyframes & @property AST safety
    const formatted = formatStarfall(sfCss, { verifySafety: true });
    expect(formatted.verified).toBe(true);

    const compiled = compileStarfallAst(ast, {
      content: ['<div data-sf="toast-box"></div>'],
      treeShakeTemplates: true,
    });
    expect(compiled.css).toContain('@property --sf-progress');
    expect(compiled.css).toContain('@keyframes fade-in');
    expect(compiled.css).not.toContain('@keyframes orphan-spin');
    expect(compiled.css).toContain('[hidden]');
    expect(compiled.diagnostics.some((d) => d.code === 'SF_UNKNOWN_KEYFRAME')).toBe(true);

    // Opt out of `[hidden]` reset
    const noHidden = compileStarfallAst(ast, {
      content: ['<div data-sf="toast-box"></div>'],
      includeHiddenReset: false,
    });
    expect(noHidden.css).not.toContain('[hidden]');

    // Unused keyframe check
    const unused = findUnusedStarfallSymbols(
      ast,
      [{ file: 'anim.sf.css', content: sfCss }],
      ['<div data-sf="toast-box"></div>']
    );
    expect(unused.unusedKeyframes.map((k) => k.name)).toContain('orphan-spin');
    expect(unused.unusedKeyframes.map((k) => k.name)).not.toContain('fade-in');
  });

  it('compiles script-aware @lang(...) blocks and optional multi-script line-height reset', () => {
    const sfCss = `@template prose-block {
  line-height: 1.5;
  @lang(ur) {
    line-height: 2.1;
  }
  @lang(hi, mr, ar) {
    line-height: 1.85;
  }
}
`;
    const compiled = compileStarfall(sfCss, {
      content: ['<p data-sf="prose-block">Text</p>'],
      includeScriptLineHeight: true,
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain('[data-sf~="prose-block"]:lang(ur)');
    expect(compiled.css).toContain(
      '[data-sf~="prose-block"]:where(:lang(hi), :lang(mr), :lang(ar))'
    );
    expect(compiled.css).toContain(':lang(ur) {\n    line-height: 1.78;\n  }');
    expect(compiled.css).toContain(
      ':where(:lang(hi), :lang(mr), :lang(bn), :lang(te), :lang(ar), :lang(arz))'
    );
  });

  it('audits bridged var(--host-*, #fallback), color-mix(...), and contrastThemes matrices', () => {
    const sfCss = `@theme bridge {
  $color.bg: var(--vscode-editor-background, #1e1e1e);
  $color.surface: var(--vscode-sideBar-background, #252526);
  $color.surface-2: color-mix(in srgb, $color.surface 90%, #ffffff);
  $color.fg: var(--vscode-editor-foreground, #e5e7eb);
  $color.muted: var(--vscode-descriptionForeground, #9ca3af);
  $color.brand: #4f46e5;
  $color.on-brand: #ffffff;
  $color.primary: #93c5fd;
  $color.accent: #67e8f9;
}
`;
    const fallbackAudit = auditThemeContrast(sfCss, { includeDefaultDarkTheme: false });
    expect(fallbackAudit.ok).toBe(true);
    expect(fallbackAudit.checks.length).toBeGreaterThan(0);

    // Custom contrastThemes matrix detects a low-contrast host theme
    const failingHost = auditThemeContrast(sfCss, {
      includeDefaultDarkTheme: false,
      contrastThemes: {
        'broken-hc': {
          '--vscode-editor-background': '#222222',
          '--vscode-sideBar-background': '#222222',
          '--vscode-editor-foreground': '#333333',
          '--vscode-descriptionForeground': '#333333',
        },
      },
    });
    expect(failingHost.ok).toBe(false);
    expect(failingHost.checks.some((c) => c.mode === 'broken-hc' && !c.aaNormal)).toBe(true);
  });

  it('flags inline styles and imperative .style mutations under lint.noInlineStyles', () => {
    const tsx = `
export function Bad() {
  const onClick = (el: HTMLElement) => {
    el.style.color = 'red';
    el.setAttribute('style', 'padding: 8px');
  };
  return (
    <div style={{ padding: 8 }}>
      <span style="color: blue">Hi</span>
    </div>
  );
}
`;
    const diags = lintNoInlineStyles(tsx, 'Bad.tsx', true);
    expect(diags.length).toBe(4);
    expect(diags.every((d) => d.code === 'SF_NO_INLINE_STYLE')).toBe(true);
  });

  it('ships valid starfall.config.schema.json, vanilla CSS codemod, SARIF v2.1.0, and verify helpers', () => {
    // 1. Schema JSON validity
    const schemaPath = path.resolve(process.cwd(), 'starfall.config.schema.json');
    const schemaObj = JSON.parse(fs.readFileSync(schemaPath, 'utf8')) as {
      $schema: string;
      properties: Record<string, unknown>;
    };
    expect(schemaObj.$schema).toContain('json-schema.org');
    expect(schemaObj.properties.safelist).toBeDefined();
    expect(schemaObj.properties.contrastThemes).toBeDefined();

    // 2. Vanilla CSS -> .sf.css codemod
    const legacyCss = `
.card {
  background: #1e293b;
  color: #f8fafc;
  padding: 16px;
  border-radius: 12px;
}
.card:hover {
  background: #1e293b;
}
.panel {
  background: #1e293b;
  color: #f8fafc;
  padding: 16px;
  border-radius: 12px;
}
`;
    const migrated = migrateVanillaCssToStarfall(legacyCss);
    expect(Object.keys(migrated.extractedTokens).length).toBeGreaterThan(0);
    expect(migrated.extractedTemplates).toContain('card');
    expect(migrated.sfCss).toContain('@theme');
    expect(migrated.sfCss).toContain('@template card');

    // 3. SARIF v2.1.0 output
    const sarif = formatDiagnosticsAsSarif([
      {
        level: 'warning',
        code: 'SF_NO_RAW_Z_INDEX',
        file: 'ui.sf.css',
        line: 5,
        column: 3,
        message: 'Raw z-index',
      },
    ]);
    expect(sarif.version).toBe('2.1.0');
    expect(sarif.runs[0].tool.driver.rules[0].id).toBe('SF_NO_RAW_Z_INDEX');
    expect(sarif.runs[0].results[0].locations?.[0].physicalLocation.region?.startLine).toBe(5);

    // 4. Headless verify HTML fixture + probe parser
    const htmlFixture = buildVerifyFixtureHtml(
      'body { background: #fff; }',
      [
        {
          name: 'demo-card',
          params: [],
          variants: [],
          blocks: [],
          slots: ['@header'],
          vars: [],
          isStdlib: false,
        },
      ],
      { theme: 'light', dir: 'rtl' }
    );
    expect(htmlFixture).toContain('dir="rtl"');
    expect(htmlFixture).toContain('data-sf-probe-template="demo-card"');

    const parsedProbe = parseVerifyProbeDom(
      '<pre id="sf-verify-probe-json">{&quot;horizontalOverflowPx&quot;:0,&quot;bodyBackground&quot;:&quot;rgb(255, 255, 255)&quot;,&quot;transparentSurface&quot;:false,&quot;zeroSizeTemplates&quot;:[],&quot;checkedTemplates&quot;:1}</pre>'
    );
    expect(parsedProbe?.horizontalOverflowPx).toBe(0);
    expect(parsedProbe?.transparentSurface).toBe(false);
    expect(
      typeof detectLocalBrowserPath('/nonexistent/browser/path') === 'string' ||
        detectLocalBrowserPath('/nonexistent/browser/path') === null
    ).toBe(true);
  });
});

/* ============================================================================
 * Next-Wave Framework Scope & Polish: Multi-Theme/Density, Anchor Positioning,
 * Scroll-Driven Animations, Discrete/Intrinsic Transitions, Budgets & OKLCH
 * ============================================================================ */

describe('Polish & Modern Native CSS Primitives + Budgets', () => {
  it('supports named multi-theme and density blocks with automatic WCAG contrast auditing and schema output', () => {
    const sfCss = `@theme sepia {
  $color.bg: #f5efe0;
  $color.surface: #fbf6ea;
  $color.surface-2: #efe6d1;
  $color.fg: #2c2219;
  $color.muted: #5c4b37;
  $color.primary: #6b3f19;
  $color.brand: #6b3f19;
  $color.on-brand: #ffffff;
  $color.accent: #0f5c5c;
}

@theme low-contrast-custom {
  $color.bg: #eeeeee;
  $color.surface: #eeeeee;
  $color.fg: #cccccc;
}

@theme density:compact {
  $space.4: 0.75rem;
  $space.6: 1rem;
}

@template card {
  padding: $space.4;
  background: $color.surface;
  color: $color.fg;
}
`;
    const compiled = compileStarfall(sfCss, { content: ['<div data-sf="card">Hi</div>'] });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain(
      '[data-theme="sepia"], :host([data-theme="sepia"]), .theme-sepia'
    );
    expect(compiled.css).toContain(
      '[data-density="compact"], :host([data-density="compact"]), .density-compact'
    );
    expect(compiled.css).toContain('--sf-space-4: 0.75rem;');

    const schema = inspectStarfallSchema(sfCss);
    expect(schema.themeTokens.custom?.sepia?.['color.bg']).toBe('#f5efe0');
    expect(schema.themeTokens.custom?.['density:compact']?.['space.4']).toBe('0.75rem');

    const formatted = formatStarfall(sfCss, { verifySafety: true });
    expect(formatted.verified).toBe(true);

    const contrast = auditThemeContrast(sfCss);
    const sepiaChecks = contrast.checks.filter((c) => c.mode === 'sepia');
    expect(sepiaChecks.length).toBeGreaterThan(0);
    expect(sepiaChecks.every((c) => c.aaNormal)).toBe(true);
    expect(contrast.checks.some((c) => c.mode === 'low-contrast-custom' && !c.aaNormal)).toBe(true);
    expect(contrast.checks.some((c) => c.mode === 'density:compact')).toBe(false);
  });

  it('compiles CSS Anchor Positioning, Scroll-Driven Animations, and Discrete/Intrinsic Size Transitions', () => {
    const sfCss = `@keyframes reveal-up {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
}

@template scroll-card {
  animation: reveal-up linear both;
  animation-timeline: view();
  animation-range: entry 0% cover 40%;
}
`;
    const html = `
      <button data-sf="anchor-name:menu-trigger">Open</button>
      <div data-sf="anchor:menu-trigger anchor-area:bottom-start anchor-try:flip-both anchor-visible:anchors-visible allow-discrete interpolate-size">Menu</div>
      <section data-sf="scroll-timeline:page/y view-timeline:reveal/inline">
        <article data-sf="scroll-card | anim-timeline:view anim-range:entry anim-range:[entry_0%_cover_50%]"></article>
      </section>
    `;
    const compiled = compileStarfall(sfCss, {
      content: [html],
      autoMotionReduce: true,
      includeInterpolateSize: true,
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain('anchor-name: --menu-trigger;');
    expect(compiled.css).toContain('position-anchor: --menu-trigger;');
    expect(compiled.css).toContain('position-area: bottom span-inline-end;');
    expect(compiled.css).toContain('position-try-fallbacks: flip-block, flip-inline;');
    expect(compiled.css).toContain('position-visibility: anchors-visible;');
    expect(compiled.css).toContain('transition-behavior: allow-discrete;');
    expect(compiled.css).toContain('interpolate-size: allow-keywords;');
    expect(compiled.css).toContain('scroll-timeline-name: --page;');
    expect(compiled.css).toContain('scroll-timeline-axis: y;');
    expect(compiled.css).toContain('view-timeline-name: --reveal;');
    expect(compiled.css).toContain('view-timeline-axis: inline;');
    expect(compiled.css).toContain('animation-timeline: view();');
    expect(compiled.css).toContain('animation-range: entry;');
    expect(compiled.css).toContain('animation-range: entry 0% cover 50%;');
    expect(compiled.css).toContain('animation-timeline: auto;');
  });

  it('reverse-matches oklch() and oklab() literals and accepts --extract-name and --compact CLI aliases', () => {
    const dir = makeTempDir('sf-polish-');
    try {
      // `#6366f1` in OKLCH is approx `oklch(0.585 0.233 277.1)`
      const sfSource = `@theme {
  $color.brand: #6366f1;
}

@template badge {
  color: oklch(0.585 0.233 277.1);
  background: oklch(0.585 0.233 277.1 / 25%);
}
`;
      fs.writeFileSync(path.join(dir, 'styles.sf.css'), sfSource, 'utf8');
      fs.writeFileSync(
        path.join(dir, 'page.html'),
        [
          '<div data-sf="hstack between middle gap:3 px:4">1</div>',
          '<div data-sf="hstack between middle gap:3 px:4">2</div>',
          '<div data-sf="hstack between middle gap:3 px:4">3</div>',
        ].join('\n'),
        'utf8'
      );

      const ast = parseStarfall(sfSource);
      const tokenAudit = auditTokenization(ast, [{ file: 'styles.sf.css', content: sfSource }]);
      expect(tokenAudit.findings.some((f) => f.rawValue.startsWith('oklch('))).toBe(true);
      expect(
        tokenAudit.findings.some((f) => f.suggestedToken.includes('$color.brand | alpha(25%)'))
      ).toBe(true);

      // Contrast auditing also understands oklch() tokens directly
      const oklchContrast = auditThemeContrast(`@theme {
  $color.bg: oklch(0.98 0.01 250);
  $color.surface: oklch(0.99 0.005 250);
  $color.surface-2: oklch(0.95 0.01 250);
  $color.fg: oklch(0.2 0.02 250);
  $color.muted: oklch(0.4 0.02 250);
  $color.brand: oklch(0.45 0.2 265);
  $color.on-brand: oklch(0.99 0 0);
  $color.primary: oklch(0.45 0.2 265);
  $color.accent: oklch(0.45 0.12 200);
}`);
      expect(oklchContrast.ok).toBe(true);

      // CLI `--extract-name` alias on markup duplicates
      const { result: dupCode, stdout: dupOut } = captureConsoleLog(() =>
        runCli(['audit', '--markup-duplicates', '--extract-name', 'toolbar-row', '--json'], dir)
      );
      expect(dupCode).toBe(1);
      const dupJson = JSON.parse(dupOut) as {
        markupDuplicates: Array<{ suggestedTemplateName: string }>;
      };
      expect(dupJson.markupDuplicates[0].suggestedTemplateName).toBe('toolbar-row');

      // CLI `--compact` alias on `starfall context`
      const { result: ctxCode, stdout: ctxOut } = captureConsoleLog(() =>
        runCli(['context', '--compact', '--json'], dir)
      );
      expect(ctxCode).toBe(0);
      expect(JSON.parse(ctxOut).markdown).toContain('badge');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces CSS bundle size and selector complexity budgets via analyzeCssBudget, audit --budget, and build --max-gzip-kb', () => {
    const sampleCss = `@layer sf.reset { *, *::before { box-sizing: border-box; } }
@layer sf.templates { [data-sf~="card"], [data-sf~="panel"] { padding: 1rem; color: #111; } }`;
    const budget = analyzeCssBudget(sampleCss, {
      gzipBytes: 120,
      limits: { maxKb: 10, maxGzipKb: 5, maxSelectors: 10, maxRules: 5 },
    });
    expect(budget.ok).toBe(true);
    expect(budget.ruleCount).toBe(2);
    expect(budget.selectorCount).toBe(4);
    expect(budget.declarationCount).toBe(3);
    expect(budget.layerBreakdown['sf.templates']?.rules).toBe(1);

    const exceeded = analyzeCssBudget(sampleCss, {
      gzipBytes: 2048,
      limits: { maxGzipKb: 1, maxSelectors: 2 },
      file: 'out.css',
    });
    expect(exceeded.ok).toBe(false);
    expect(exceeded.diagnostics.every((d) => d.code === 'SF_BUDGET_EXCEEDED')).toBe(true);
    expect(exceeded.violations.length).toBe(2);

    const dir = makeTempDir('sf-budget-cli-');
    try {
      fs.writeFileSync(
        path.join(dir, 'app.sf.css'),
        '@template box { padding: $space.4; color: $color.fg; }\n',
        'utf8'
      );
      fs.writeFileSync(path.join(dir, 'index.html'), '<div data-sf="box | pad:4">Hi</div>\n');

      // `starfall audit --budget` passes with generous cap and fails with tiny cap
      const { result: passCode, stdout: passOut } = captureConsoleLog(() =>
        runCli(['audit', '--budget', '--max-gzip-kb', '50', '--json'], dir)
      );
      expect(passCode).toBe(0);
      const passJson = JSON.parse(passOut) as { ok: boolean; budget: { gzipKb: number } };
      expect(passJson.ok).toBe(true);
      expect(passJson.budget.gzipKb).toBeGreaterThan(0);

      const { result: failCode, stdout: failOut } = captureConsoleLog(() =>
        runCli(['audit', '--budget', '--max-gzip-kb', '0.1', '--json'], dir)
      );
      expect(failCode).toBe(1);
      const failJson = JSON.parse(failOut) as {
        ok: boolean;
        diagnostics: Array<{ code: string }>;
      };
      expect(failJson.ok).toBe(false);
      expect(failJson.diagnostics.some((d) => d.code === 'SF_BUDGET_EXCEEDED')).toBe(true);

      // `starfall build --max-gzip-kb` fails when exceeded
      const { result: buildFail } = captureConsoleLog(() =>
        runCli(['build', '--max-gzip-kb', '0.1', '-o', 'dist/app.css'], dir)
      );
      expect(buildFail).toBe(1);

      // Schema exposes `budget` and `includeInterpolateSize`
      const schemaObj = JSON.parse(
        fs.readFileSync(path.resolve(process.cwd(), 'starfall.config.schema.json'), 'utf8')
      ) as { properties: Record<string, unknown> };
      expect(schemaObj.properties.budget).toBeDefined();
      expect(schemaObj.properties.includeInterpolateSize).toBeDefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

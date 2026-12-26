import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { formatStarfall } from '../src/core/formatter.js';
import {
  findUnusedStarfallSymbols,
  lintMarkupForbiddenClasses,
  lintStarfallSource,
  removeUnusedThemeTokens,
} from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { decodeSourceMapV3 } from '../src/core/sourcemap.js';
import {
  generateStrictStarfallTypes,
  inspectStarfallCapabilities,
  inspectStarfallSchema,
} from '../src/core/typegen.js';
import { runCli } from '../src/integrations/cli.js';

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

describe('Issue #96: Nested @use inside selectors, slots, variants, states, and macros', () => {
  it('expands @use in place inside nested selectors, @slot, @variant, and @state with deterministic cascade order', () => {
    const sf = `
@template xlide-surface {
  background: $color.surface;
  border: 1px solid $color.border;
  padding: 8px;
}

@template xlide-panel(pad: 4) {
  padding: $space(pad);
}

@template workbench {
  & .pane {
    @use xlide-surface;
    padding: 16px;
  }

  & .custom-pane {
    @use xlide-panel(pad: 6);
  }

  @slot header {
    @use xlide-surface;
  }

  @variant elevated {
    @use xlide-surface;
    box-shadow: $shadow.lg;
  }

  @state hover {
    @use xlide-surface;
  }
}
`;
    const compiled = compileStarfall(sf);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain('[data-sf~="workbench"] .pane {');
    // Declarations from @use appear BEFORE the overriding `padding: 16px;` in the same rule
    const paneIdx = compiled.css.indexOf('[data-sf~="workbench"] .pane {');
    const paneEnd = compiled.css.indexOf('}', paneIdx);
    const paneBlock = compiled.css.slice(paneIdx, paneEnd);
    expect(paneBlock.indexOf('padding: 8px;')).toBeGreaterThan(-1);
    expect(paneBlock.indexOf('padding: 16px;')).toBeGreaterThan(paneBlock.indexOf('padding: 8px;'));

    expect(compiled.css).toContain('[data-sf~="workbench"] .custom-pane');
    expect(compiled.css).toContain('var(--sf-space-6)');
    expect(compiled.css).toContain('@scope ([data-sf~="workbench"]) to ([data-sf~="workbench"])');

    // Formatter preserves nested @use idempotently and passes AST safety verification
    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatStarfall(formatted.output, { verifySafety: true }).changed).toBe(false);
  });

  it('recognizes nested @use targets as used in unused-template checks and reports circular/unknown errors', () => {
    const validSrc = `
@template shared-surface {
  background: $color.surface;
}
@template editor-pane {
  & .inner {
    @use shared-surface;
  }
}
`;
    const ast = parseStarfall(validSrc);
    const unused = findUnusedStarfallSymbols(
      ast,
      [{ file: 'editor.sf.css', content: validSrc }],
      ['<div data-sf="editor-pane"></div>']
    );
    expect(unused.unusedTemplates.map((t) => t.name)).toEqual([]);

    // Unknown nested @use emits SF_UNKNOWN_TEMPLATE error
    const unknownRes = compileStarfall(`
@template panel {
  & .child {
    @use missing-surface;
  }
}
`);
    expect(
      unknownRes.diagnostics.some((d) => d.code === 'SF_UNKNOWN_TEMPLATE' && d.level === 'error')
    ).toBe(true);

    // Circular nested @use emits SF_CIRCULAR_INHERITANCE error
    const circularRes = compileStarfall(`
@template a {
  & .child {
    @use b;
  }
}
@template b {
  & .child {
    @use a;
  }
}
`);
    expect(
      circularRes.diagnostics.some(
        (d) => d.code === 'SF_CIRCULAR_INHERITANCE' && d.level === 'error'
      )
    ).toBe(true);
  });
});

describe('Issue #97: First-class @motion-reduce modifier and autoMotionReduce', () => {
  it('compiles and formats @motion-reduce cleanly inside @template, @macro, and nested rules', () => {
    const sf = `
@macro smooth-fade {
  transition: opacity 200ms ease;

  @motion-reduce {
    transition: none;
  }
}

@template modal {
  transition: transform 240ms var(--sf-ease-out);

  @motion-reduce {
    transition: none;
    transform: none;
  }

  & .backdrop {
    @include smooth-fade;
  }
}
`;
    const compiled = compileStarfall(sf);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.css).toContain('@media (prefers-reduced-motion: reduce)');

    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatStarfall(formatted.output, { verifySafety: true }).changed).toBe(false);

    const caps = inspectStarfallCapabilities();
    expect(caps.atModifiers).toContain('@motion-reduce');
    const schema = inspectStarfallSchema(sf);
    expect(schema.modifiers).toContain('@motion-reduce');
  });

  it('auto-generates prefers-reduced-motion rules when autoMotionReduce is true without duplicating manual blocks', () => {
    const sf = `
@template auto-card {
  transition: transform 200ms ease;
}

@template manual-card {
  transition: opacity 200ms ease;

  @motion-reduce {
    transition: opacity 1ms linear;
  }
}
`;
    const compiled = compileStarfall(sf, {
      autoMotionReduce: true,
      content: ['<div data-sf="auto-card manual-card animate:rise"></div>'],
    });
    expect(compiled.diagnostics).toEqual([]);

    // auto-card gets auto-generated transition: none; animation: none;
    expect(compiled.css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\[data-sf~="auto-card"\]\s*\{\s*transition: none;\s*animation: none;\s*\}\s*\}/
    );

    // manual-card keeps ONLY its explicit @motion-reduce rule (no duplicate auto rule)
    const manualMatches = compiled.css.match(/\[data-sf~="manual-card"\]/g) ?? [];
    expect(manualMatches.length).toBe(2); // base rule + explicit @motion-reduce rule only
    expect(compiled.css).toContain('transition: opacity 1ms linear;');

    // Inline utility `animate:rise` also gets reduced-motion protection
    expect(compiled.layers.utilities).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

describe('Issue #98: Parameterized @macro arguments and bounded @for / @each loops', () => {
  it('expands parameterized @macro calls and bounded @for / @each loops deterministically at compile time', () => {
    const sf = `
@macro xlide-depth($step, $px) {
  & [data-depth="#{$step}"] {
    padding-inline-start: #{$px};
  }
}

@template pq-tree {
  @for $i from 0 to 8 {
    & .q-item[data-depth="#{$i}"] {
      padding-inline-start: calc(8px + #{$i} * 12px);
    }
  }

  @include xlide-depth(9, 116px);

  @each $tone in primary, accent, danger {
    & [data-tone="#{$tone}"] {
      border-inline-start: 3px solid $color($tone);
    }
  }
}
`;
    const compiled = compileStarfall(sf);
    expect(compiled.diagnostics).toEqual([]);

    // All 9 depth rules (0..8) generated cleanly
    for (let i = 0; i <= 8; i++) {
      expect(compiled.css).toContain(`[data-sf~="pq-tree"] .q-item[data-depth="${i}"]`);
      expect(compiled.css).toContain(`padding-inline-start: calc(8px + ${i} * 12px);`);
    }
    // Parameterized @macro expanded cleanly
    expect(compiled.css).toContain('[data-sf~="pq-tree"] [data-depth="9"]');
    expect(compiled.css).toContain('padding-inline-start: 116px;');
    // @each loop expanded cleanly
    expect(compiled.css).toContain('[data-sf~="pq-tree"] [data-tone="primary"]');
    expect(compiled.css).toContain('var(--sf-color-accent)');
    expect(compiled.css).toContain('var(--sf-color-danger)');

    // Formatter preserves @for, @each, and #{...} interpolation safely and idempotently
    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatStarfall(formatted.output, { verifySafety: true }).changed).toBe(false);
  });

  it('rejects out-of-bound loops and mismatched @macro arguments with structured diagnostics', () => {
    const runaway = compileStarfall(`
@template bad-loop {
  @for $i from 0 to 500 {
    & [data-i="#{$i}"] {
      opacity: 1;
    }
  }
}
`);
    expect(
      runaway.diagnostics.some((d) => d.code === 'SF_INVALID_LOOP' && d.level === 'error')
    ).toBe(true);

    const badMacroCall = compileStarfall(`
@macro depth($step, $px) {
  & [data-depth="#{$step}"] {
    padding-inline-start: #{$px};
  }
}

@template panel {
  @include depth(2);
  @include depth(1, 12px, extra);
}
`);
    const macroErrors = badMacroCall.diagnostics.filter((d) => d.code === 'SF_INVALID_MACRO_ARGS');
    expect(macroErrors.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Issue #99: Configurable strict lint rules (starfall.config.json, file:line:col, --fix)', () => {
  it('enforces forbidVarPrefixes, noImportant, noRawColors, and maxFileLines with exact file:line:col and allowFiles', () => {
    const sample = `@theme {
  $color.brand: #2563eb;
}

@template bad-panel {
  background: var(--vscode-editor-background);
  color: #ff0000 !important;
  border-color: rgba(10, 20, 30, 0.5);
}
`;
    const diags = lintStarfallSource(sample, 'src/panel.sf.css', {
      forbidVarPrefixes: { prefixes: ['--vscode-'], allowFiles: ['**/tokens.sf.css'] },
      noImportant: true,
      noRawColors: { enabled: true, allowFiles: ['**/canvas.sf.css'] },
      maxFileLines: 5,
    });

    expect(
      diags.some((d) => d.code === 'SF_FORBIDDEN_VAR_PREFIX' && d.line === 6 && (d.column ?? 0) > 1)
    ).toBe(true);
    expect(
      diags.some((d) => d.code === 'SF_NO_IMPORTANT' && d.line === 7 && (d.column ?? 0) > 1)
    ).toBe(true);
    // Raw colors inside @theme (line 2) are allowed; raw colors on lines 7 and 8 are flagged
    const rawColorDiags = diags.filter((d) => d.code === 'SF_NO_RAW_COLOR');
    expect(rawColorDiags.map((d) => d.line)).toEqual([7, 8]);
    expect(diags.some((d) => d.code === 'SF_MAX_FILE_LINES')).toBe(true);

    // Allowlisted file skips rules cleanly
    const allowedDiags = lintStarfallSource(sample, 'src/starfall/tokens.sf.css', {
      forbidVarPrefixes: { prefixes: ['--vscode-'], allowFiles: ['**/tokens.sf.css'] },
      noRawColors: { enabled: true, allowFiles: ['**/tokens.sf.css'] },
    });
    expect(allowedDiags).toEqual([]);
  });

  it('loads starfall.config.json in CLI check --strict --json and removes unused @theme tokens with --fix', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-lint-99-'));
    try {
      const tokensPath = path.join(tmp, 'tokens.sf.css');
      fs.writeFileSync(
        tokensPath,
        `@theme {
  $color.used: #3f34c2;
  $color.stale: #999999;
}

@template box {
  color: $color.used;
  background: var(--vscode-panel-bg);
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div data-sf="box">Hello</div>', 'utf8');
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          lint: {
            forbidVarPrefixes: ['--vscode-'],
            unusedTokens: true,
          },
        }),
        'utf8'
      );

      const { result: exit1, stdout: out1 } = captureConsoleLog(() =>
        runCli(['check', '--strict', '--json'], tmp)
      );
      expect(exit1).toBe(1);
      const parsed1 = JSON.parse(out1);
      expect(parsed1.ok).toBe(false);
      expect(
        parsed1.diagnostics.some((d: { ruleId: string }) => d.ruleId === 'SF_FORBIDDEN_VAR_PREFIX')
      ).toBe(true);
      expect(
        parsed1.diagnostics.some((d: { ruleId: string }) => d.ruleId === 'SF_UNUSED_TOKEN')
      ).toBe(true);

      // Verify removeUnusedThemeTokens & --fix removes $color.stale while preserving $color.used
      const directFix = removeUnusedThemeTokens(
        fs.readFileSync(tokensPath, 'utf8'),
        new Set(['color.stale'])
      );
      expect(directFix.removed).toEqual(['color.stale']);
      expect(directFix.output).not.toContain('$color.stale');
      expect(directFix.output).toContain('$color.used');

      const { stdout: out2 } = captureConsoleLog(() => runCli(['check', '--fix', '--json'], tmp));
      const parsed2 = JSON.parse(out2);
      expect(
        parsed2.removedUnusedTokens.some((r: { token: string }) => r.token === '$color.stale')
      ).toBe(true);
      expect(fs.readFileSync(tokensPath, 'utf8')).not.toContain('$color.stale');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Issue #101: --minify, per-entry bundle splitting, and optional source maps', () => {
  it('minifies CSS deterministically and generates accurate Source Map v3 mappings', () => {
    const sf = `
// Header comment
@template primary-btn {
  padding: calc(8px + 4px);
  color: $color.on-brand;
  background: $color.brand;
}

@template secondary-card {
  padding: $space.6;
}
`;
    const pretty = compileStarfall(sf, {
      file: 'src/components.sf.css',
      sourceMap: true,
      sourceMapFile: 'out.css',
    });
    const min1 = compileStarfall(sf, {
      file: 'src/components.sf.css',
      minify: true,
      sourceMap: true,
      sourceMapFile: 'out.min.css',
    });
    const min2 = compileStarfall(sf, {
      file: 'src/components.sf.css',
      minify: true,
    });

    expect(min1.css).toBe(min2.css);
    expect(min1.css).not.toContain('\r\n');
    expect(min1.css.length).toBeLessThan(pretty.css.length);
    expect(min1.css).toContain('calc(8px + 4px)');

    // Source Map v3 accurately maps compiled rules back to src/components.sf.css lines 3 and 9
    expect(pretty.map).toBeTruthy();
    const decodedPretty = decodeSourceMapV3(pretty.map!);
    expect(
      decodedPretty.some((m) => m.source === 'src/components.sf.css' && m.sourceLine === 3)
    ).toBe(true);
    expect(
      decodedPretty.some((m) => m.source === 'src/components.sf.css' && m.sourceLine === 9)
    ).toBe(true);

    const decodedMin = decodeSourceMapV3(min1.map!);
    expect(decodedMin.some((m) => m.source === 'src/components.sf.css' && m.sourceLine === 3)).toBe(
      true
    );
  });

  it('supports per-entry bundle splitting with reachable template and token tree-shaking', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-split-101-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'styles.sf.css'),
        `@theme {
  $color.picker-ink: #111827;
  $color.canvas-grid: #cbd5e1;
}

@template shared-surface {
  background: $color.surface;
}

@template lang-picker {
  & .row {
    @use shared-surface;
    color: $color.picker-ink;
  }
}

@template form-designer-canvas {
  background: $color.canvas-grid;
  min-height: 600px;
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'picker.html'), '<div data-sf="lang-picker"></div>', 'utf8');
      fs.writeFileSync(
        path.join(tmp, 'designer.html'),
        '<div data-sf="form-designer-canvas"></div>',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          minify: true,
          sourceMap: true,
          entries: [
            { name: 'picker', content: ['picker.html'], out: 'dist/picker.css' },
            { name: 'designer', content: ['designer.html'], out: 'dist/designer.css' },
          ],
        }),
        'utf8'
      );

      const { result: code } = captureConsoleLog(() => runCli(['build', '--json'], tmp));
      expect(code).toBe(0);

      const pickerCss = fs.readFileSync(path.join(tmp, 'dist/picker.css'), 'utf8');
      const designerCss = fs.readFileSync(path.join(tmp, 'dist/designer.css'), 'utf8');

      // Picker bundle keeps lang-picker + nested @use dependency shared-surface + picker-ink token, drops form-designer-canvas & canvas-grid token
      expect(pickerCss).toContain('lang-picker');
      expect(pickerCss).toContain('--sf-color-picker-ink');
      expect(pickerCss).not.toContain('form-designer-canvas');
      expect(pickerCss).not.toContain('--sf-color-canvas-grid');
      expect(pickerCss).toContain('/*# sourceMappingURL=picker.css.map */');
      expect(fs.existsSync(path.join(tmp, 'dist/picker.css.map'))).toBe(true);

      // Designer bundle keeps form-designer-canvas + canvas-grid token, drops lang-picker
      expect(designerCss).toContain('form-designer-canvas');
      expect(designerCss).toContain('--sf-color-canvas-grid');
      expect(designerCss).not.toContain('lang-picker');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Issue #102: Single-source runtime token bridge mode (@theme bridge / includeDefaultDarkTheme)', () => {
  it('keeps @theme bridge and @theme all runtime var(--vscode-*) tokens active in dark mode without duplication', () => {
    const sf = `
@theme bridge {
  $color.bg: var(--vscode-editor-background);
  $color.fg: var(--vscode-editor-foreground);
  $color.primary: var(--vscode-button-background);
}
`;
    const compiled = compileStarfall(sf);
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.layers.tokens).toContain('--sf-color-bg: var(--vscode-editor-background);');
    expect(compiled.layers.tokens).toContain('--sf-color-fg: var(--vscode-editor-foreground);');
    expect(compiled.layers.tokens).toContain(
      '--sf-color-primary: var(--vscode-button-background);'
    );

    // Built-in dark defaults must NOT clobber the bridged tokens inside [data-theme="dark"]
    const darkIdx = compiled.layers.tokens.indexOf('[data-theme="dark"]');
    if (darkIdx !== -1) {
      const darkSlice = compiled.layers.tokens.slice(darkIdx);
      expect(darkSlice).not.toContain('--sf-color-bg:');
      expect(darkSlice).not.toContain('--sf-color-fg:');
      expect(darkSlice).not.toContain('--sf-color-primary:');
    }

    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    const schema = inspectStarfallSchema(sf);
    expect(schema.themeTokens.bridge['color.bg']).toBe('var(--vscode-editor-background)');
  });

  it('supports @theme dark: inherit; and includeDefaultDarkTheme: false while keeping defaults backwards-compatible', () => {
    const inheritSf = `
@theme dark: inherit;

@theme {
  $color.bg: var(--xl-bg);
}
`;
    const compiledInherit = compileStarfall(inheritSf);
    expect(compiledInherit.diagnostics).toEqual([]);
    expect(compiledInherit.layers.tokens).toContain('--sf-color-bg: var(--xl-bg);');
    expect(compiledInherit.layers.tokens).not.toContain('[data-theme="dark"]');
    expect(compiledInherit.layers.tokens).not.toContain('prefers-color-scheme: dark');

    const formatted = formatStarfall(inheritSf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatted.output).toContain('@theme dark: inherit;');

    const optCompiled = compileStarfall('@theme { $color.bg: var(--xl-bg); }', {
      includeDefaultDarkTheme: false,
    });
    expect(optCompiled.layers.tokens).not.toContain('[data-theme="dark"]');

    // Backwards-compatible default still emits dark theme tokens
    const defaultCompiled = compileStarfall('@theme { $color.primary: #6366f1; }');
    expect(defaultCompiled.layers.tokens).toContain('[data-theme="dark"]');
  });
});

describe('Issue #103: First-class @rtl / @ltr modifiers, logical utilities, and preferLogicalProperties lint', () => {
  it('compiles @rtl / @ltr across selector modes and resolves logical-property utilities', () => {
    const sf = `
@template nav-item {
  @apply ps:4 pe:2 border-s rounded-s:lg text:start;

  @rtl {
    transform: scaleX(-1);
  }

  @ltr {
    letter-spacing: 0.02em;
  }
}
`;
    const compiledBoth = compileStarfall(sf, {
      content: ['<div data-sf="nav-item ms:2 me:auto start:0 end:4 rtl:pe:6"></div>'],
    });
    expect(compiledBoth.diagnostics).toEqual([]);
    expect(compiledBoth.css).toContain('padding-inline-start: var(--sf-space-4);');
    expect(compiledBoth.css).toContain('padding-inline-end: var(--sf-space-2);');
    expect(compiledBoth.css).toContain('border-inline-start: 1px solid var(--sf-color-border);');
    expect(compiledBoth.css).toContain('border-start-start-radius: var(--sf-radius-lg);');
    expect(compiledBoth.css).toContain('text-align: start;');
    expect(compiledBoth.css).toContain(
      '[data-sf~="nav-item"]:dir(rtl), [dir="rtl"] [data-sf~="nav-item"]'
    );
    expect(compiledBoth.css).toContain('margin-inline-start: var(--sf-space-2);');
    expect(compiledBoth.css).toContain('margin-inline-end: auto;');
    expect(compiledBoth.css).toContain('inset-inline-start: 0px;');
    expect(compiledBoth.css).toContain('inset-inline-end: var(--sf-space-4);');
    expect(compiledBoth.css).toContain(':dir(rtl)');

    const compiledDirOnly = compileStarfall(sf, { rtlSelector: 'dir-pseudo' });
    expect(compiledDirOnly.css).toContain('[data-sf~="nav-item"]:dir(rtl) {');
    expect(compiledDirOnly.css).not.toContain('[dir="rtl"]');

    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(inspectStarfallCapabilities().utilityKeys).toContain('ps');
    expect(inspectStarfallCapabilities().utilityKeys).toContain('border-s');
  });

  it('flags physical directional properties with exact file:line:col when preferLogicalProperties is enabled', () => {
    const sf = `@template sidebar {
  margin-left: 8px;
  padding-right: 12px;
  text-align: left;

  @rtl {
    left: 0;
  }
}
`;
    const diags = lintStarfallSource(sf, 'sidebar.sf.css', { preferLogicalProperties: true });
    expect(diags.map((d) => d.token)).toEqual(['margin-left', 'padding-right', 'text-align: left']);
    expect(diags[0].line).toBe(2);
    expect(diags[0].column).toBe(3);
    expect(diags[0].suggestion).toBe('margin-inline-start');
  });
});

describe('Issue #104: First-class @forced-colors, @contrast-more, and system color tokens', () => {
  it('compiles and formats @forced-colors and @contrast-more inside templates/macros with $sys.* tokens', () => {
    const sf = `
@macro hc-focus {
  @forced-colors {
    outline: 2px solid $sys.highlight;
  }
}

@template tab-btn {
  border: 1px solid transparent;

  @forced-colors {
    border-color: $sys.button-border;
    background: $sys.button-face;
    color: $sys.button-text;
  }

  @contrast-more {
    border-color: $color.fg;
  }

  &:focus-visible {
    @include hc-focus;
  }
}
`;
    const compiled = compileStarfall(sf, {
      content: [
        '<button data-sf="tab-btn forced-colors:border:highlight contrast-more:border:fg"></button>',
      ],
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.layers.templates).toContain('@media (forced-colors: active)');
    expect(compiled.layers.templates).toContain('border-color: ButtonBorder;');
    expect(compiled.layers.templates).toContain('background: ButtonFace;');
    expect(compiled.layers.templates).toContain('color: ButtonText;');
    expect(compiled.layers.templates).toContain('outline: 2px solid Highlight;');
    expect(compiled.layers.templates).toContain('@media (prefers-contrast: more)');
    expect(compiled.layers.states).toContain('@media (forced-colors: active)');

    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);

    const schema = inspectStarfallSchema(sf);
    expect(schema.modifiers).toContain('@forced-colors');
    expect(schema.modifiers).toContain('@contrast-more');
    expect(schema.systemColors['sys.highlight']).toBe('Highlight');
  });
});

describe('Issue #105: Third-party unlayered CSS coexistence (configurable @layer preamble and class collision lint)', () => {
  it('prepends custom @layer names ahead of sf.reset while keeping default backwards-compatible', () => {
    const defaultOut = compileStarfall('@template a { color: red; }');
    expect(defaultOut.css).toContain(
      '@layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;'
    );

    const prepended = compileStarfall('@template a { color: red; }', {
      prependLayers: ['vendor', 'monaco'],
    });
    expect(prepended.css).toContain(
      '@layer vendor, monaco, sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;'
    );

    const customOrder = compileStarfall('@template a { color: red; }', {
      layers: ['vendor', 'sf.reset'],
    });
    expect(customOrder.css.startsWith('@layer vendor, sf.reset, sf.tokens,')).toBe(true);
  });

  it('flags configured unlayered third-party classes placed directly on data-sf elements with exact file:line:col', () => {
    const html = `<div>
  <button data-sf="xl-btn" class="codicon codicon-close"></button>
  <button data-sf="xl-btn"><span class="codicon codicon-close"></span></button>
</div>`;
    const diags = lintMarkupForbiddenClasses(html, 'toolbar.html', 'data-sf', ['codicon']);
    expect(diags).toHaveLength(1);
    expect(diags[0].code).toBe('SF_FORBIDDEN_CLASS_ON_DATA_SF');
    expect(diags[0].line).toBe(2);
    expect(diags[0].column).toBeGreaterThan(20);
  });
});

describe('Issue #106: Strict TypeScript declaration generation (starfall types)', () => {
  it('generates deterministic, zero-any .d.ts declarations and validates freshness with --check', () => {
    const sf = `
@theme {
  $color.accent: #06b6d4;
  $color.brand: #4f46e5;
}

@template xl-card {
  @slot footer { padding: 8px; }
  @slot header { padding: 8px; }
  @variant compact { padding: 4px; }
}

@template xl-btn {
  @variant primary { background: $color.brand; }
  @variant ghost { background: transparent; }
  @state disabled { opacity: 0.5; }
}
`;
    const res1 = generateStrictStarfallTypes(sf);
    const res2 = generateStrictStarfallTypes(sf);
    expect(res1.dts).toBe(res2.dts);
    expect(res1.dts).not.toMatch(/\bany\b/);
    expect(res1.dts).toContain("export type SfTemplateName = 'xl-btn' | 'xl-card';");
    expect(res1.dts).toContain('export interface SfVariantMap');
    expect(res1.dts).toContain(
      'export type SfVariantFor<T extends SfTemplateName> = SfVariantMap[T];'
    );
    expect(res1.dts).toContain('export interface SfSlotMap');
    expect(res1.dts).toContain('export type SfSlotFor<T extends SfTemplateName> = SfSlotMap[T];');
    expect(res1.dts).toContain('export type SfTokenName =');

    // Verify real TypeScript compiler catches typos in template, variant, and slot names immediately!
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-types-106-'));
    try {
      fs.writeFileSync(path.join(tmp, 'styles.sf.css'), sf, 'utf8');
      const dtsPath = path.join(tmp, 'starfall-types.d.ts');

      // --check fails when file does not yet exist
      expect(
        captureConsoleLog(() => runCli(['types', '--out', 'starfall-types.d.ts', '--check'], tmp))
          .result
      ).toBe(1);

      // Generate file
      expect(
        captureConsoleLog(() => runCli(['types', '--out', 'starfall-types.d.ts'], tmp)).result
      ).toBe(0);

      // --check passes when up to date
      expect(
        captureConsoleLog(() => runCli(['types', '--out', 'starfall-types.d.ts', '--check'], tmp))
          .result
      ).toBe(0);

      // Modify file -> --check fails as stale
      fs.appendFileSync(dtsPath, '// stale\n', 'utf8');
      expect(
        captureConsoleLog(() => runCli(['types', '--out', 'starfall-types.d.ts', '--check'], tmp))
          .result
      ).toBe(1);

      // Regenerate clean file & run real TypeScript typecheck on valid vs invalid consumer code
      captureConsoleLog(() => runCli(['types', '--out', 'starfall-types.d.ts'], tmp));
      const validFile = path.join(tmp, 'valid.ts');
      const invalidFile = path.join(tmp, 'invalid.ts');
      fs.writeFileSync(
        validFile,
        `import { sf, sfSlot, type SfTemplateName } from './starfall-types';
const t: SfTemplateName = 'xl-btn';
export const ok1 = sf(t, ['primary', 'ghost']);
export const ok2 = sfSlot('xl-card', '@header');
`,
        'utf8'
      );
      fs.writeFileSync(
        invalidFile,
        `import { sf, sfSlot } from './starfall-types';
export const badTpl = sf('xl-bnt');
export const badVar = sf('xl-btn', ['nonexistent']);
export const badSlot = sfSlot('xl-card', '@missing');
`,
        'utf8'
      );

      const prog = ts.createProgram([validFile, invalidFile], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
        lib: ['lib.es5.d.ts'],
      });
      const validDiags = ts.getPreEmitDiagnostics(prog, prog.getSourceFile(validFile));
      expect(validDiags).toEqual([]);

      const invalidDiags = ts.getPreEmitDiagnostics(prog, prog.getSourceFile(invalidFile));
      expect(invalidDiags.length).toBeGreaterThanOrEqual(3);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15_000);
});

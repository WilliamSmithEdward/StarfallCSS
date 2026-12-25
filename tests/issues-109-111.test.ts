import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyMacroMatchFixes,
  auditStarfallDuplicates,
  computeSelectorSpecificity,
  lintCascadeShadowing,
  lintLayoutSafety,
} from '../src/core/auditor.js';
import { compileStarfall } from '../src/core/compiler.js';
import {
  collectDefinedCssClasses,
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintStarfallSource,
} from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { generateStrictStarfallTypes } from '../src/core/typegen.js';
import { runCli } from '../src/integrations/cli.js';
import {
  createStarfallLspServer,
  type JsonRpcNotification,
  type LspDiagnostic,
} from '../src/lsp/server.js';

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

describe('Issue #109: Active DRY auditor (macro matches & duplicate declaration blocks)', () => {
  it('detects hand-written copies of existing @macro definitions and groups 3+-property duplicates', () => {
    const src = `@starfall-source "a.sf.css" 1;
@macro close-btn-rules {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

@layer sf.utilities {
  .modal-close-a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    color: red;
  }

  .metric-badge-a {
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    padding: 2px 6px;
  }
}

@starfall-source "b.sf.css" 1;
@layer sf.utilities {
  .metric-badge-b {
    padding: 2px 6px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .tiny-pair-a {
    color: blue;
    font-weight: 600;
  }

  .tiny-pair-b {
    color: blue;
    font-weight: 600;
  }
}
`;
    const ast = parseStarfall(src);
    const audit = auditStarfallDuplicates(ast, { minDeclarations: 3 });

    expect(audit.macroMatches).toHaveLength(1);
    expect(audit.macroMatches[0].macroName).toBe('close-btn-rules');
    expect(audit.macroMatches[0].selector).toBe('.modal-close-a');
    expect(audit.macroMatches[0].exactMatch).toBe(false);
    expect(audit.macroMatches[0].suggestion).toBe('@include close-btn-rules;');

    // Metric badges (3 declarations) are grouped; tiny-pair (2 declarations) is below threshold 3
    expect(audit.duplicateBlocks).toHaveLength(1);
    expect(audit.duplicateBlocks[0].declarations).toHaveLength(3);
    expect(audit.duplicateBlocks[0].occurrences.map((o) => o.selector)).toEqual([
      '.metric-badge-a',
      '.metric-badge-b',
    ]);

    expect(audit.diagnostics.some((d) => d.code === 'SF_MACRO_MATCH')).toBe(true);
    expect(audit.diagnostics.some((d) => d.code === 'SF_DUPLICATE_BLOCK')).toBe(true);

    // Lowering minDeclarations to 2 includes tiny-pair-a/b as well
    const strictAudit = auditStarfallDuplicates(ast, { minDeclarations: 2 });
    expect(strictAudit.duplicateBlocks.length).toBeGreaterThanOrEqual(2);
  });

  it('replaces matched declarations safely with @include via applyMacroMatchFixes and CLI starfall audit --duplicates --fix', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-109-'));
    try {
      const sfPath = path.join(tmp, 'styles.sf.css');
      fs.writeFileSync(
        sfPath,
        `@macro trunc-rules {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@layer sf.utilities {
  .pill-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }
}
`,
        'utf8'
      );

      // 1. JSON audit reports the macro match before fixing
      const before = captureConsoleLog(() => runCli(['audit', '--duplicates', '--json'], tmp));
      expect(before.result).toBe(1);
      const beforeJson = JSON.parse(before.stdout) as {
        ok: boolean;
        macroMatches: Array<{ macroName: string; suggestion: string }>;
      };
      expect(beforeJson.ok).toBe(false);
      expect(beforeJson.macroMatches).toHaveLength(1);
      expect(beforeJson.macroMatches[0].macroName).toBe('trunc-rules');

      // 2. --fix rewrites matched declarations into @include trunc-rules; while keeping font-size: 12px
      const after = captureConsoleLog(() =>
        runCli(['audit', '--duplicates', '--fix', '--json'], tmp)
      );
      expect(after.result).toBe(0);
      const afterJson = JSON.parse(after.stdout) as {
        ok: boolean;
        fixedCount: number;
        fixedFiles: number;
        macroMatches: unknown[];
      };
      expect(afterJson.ok).toBe(true);
      expect(afterJson.fixedCount).toBe(1);
      expect(afterJson.fixedFiles).toBe(1);
      expect(afterJson.macroMatches).toHaveLength(0);

      const updated = fs.readFileSync(sfPath, 'utf8');
      expect(updated).toContain('@include trunc-rules;');
      expect(updated).toContain('font-size: 12px;');
      expect(updated).not.toContain('    text-overflow: ellipsis;');

      // Also verify direct helper returns unchanged when no matches are passed
      const noop = applyMacroMatchFixes(updated, []);
      expect(noop.replacedCount).toBe(0);
      expect(noop.output).toBe(updated);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Issue #110: Cascade and modifier-shadowing diagnostics', () => {
  it('computes CSS specificity accurately including :where(), :is(), IDs, classes, and elements', () => {
    expect(computeSelectorSpecificity('.depgraph-node rect')).toEqual([0, 1, 1]);
    expect(computeSelectorSpecificity('.depgraph-node-focused rect')).toEqual([0, 1, 1]);
    expect(computeSelectorSpecificity('#main .card:hover::before')).toEqual([1, 2, 1]);
    expect(computeSelectorSpecificity(':where(.reset) button')).toEqual([0, 0, 1]);
    expect(computeSelectorSpecificity(':is(#hero, .card) span')).toEqual([1, 0, 1]);
  });

  it('catches same-layer modifier shadowing without false positives on safe ordering or unrelated components', () => {
    const buggy = parseStarfall(`@starfall-source "depgraph.sf.css" 1;
@layer sf.utilities {
  .depgraph-dimmed {
    opacity: 0.16;
  }

  .depgraph-node-focused rect {
    stroke: var(--sf-color-accent);
    stroke-width: 2.5;
  }

  .depgraph-edge {
    opacity: 0.7;
  }

  .depgraph-node rect {
    fill: var(--sf-color-surface-2);
    stroke: var(--sf-color-border);
    stroke-width: 1.25;
  }

  .xl-btn-active {
    background: blue;
  }

  .xl-panel {
    background: gray;
  }
}
`);
    const diags = lintCascadeShadowing(buggy, true);
    expect(diags).toHaveLength(2);
    expect(diags.every((d) => d.code === 'SF_CASCADE_SHADOW')).toBe(true);

    const dimmedDiag = diags.find((d) => d.token === '.depgraph-dimmed');
    expect(dimmedDiag).toBeTruthy();
    expect(dimmedDiag?.message).toContain('.depgraph-edge');
    expect(dimmedDiag?.message).toContain('"opacity"');
    expect(dimmedDiag?.message).toContain('depgraph.sf.css:');

    const focusedDiag = diags.find((d) => d.token === '.depgraph-node-focused rect');
    expect(focusedDiag).toBeTruthy();
    expect(focusedDiag?.message).toContain('.depgraph-node rect');
    expect(focusedDiag?.message).toContain('"stroke"');
    expect(focusedDiag?.message).toContain('"stroke-width"');

    // Unrelated components `.xl-btn-active` and `.xl-panel` must NOT trigger a false positive
    expect(diags.some((d) => d.token === '.xl-btn-active')).toBe(false);

    // Reordering modifiers AFTER base rules resolves both warnings cleanly
    const fixed = parseStarfall(`@starfall-source "depgraph.sf.css" 1;
@layer sf.utilities {
  .depgraph-edge {
    opacity: 0.7;
  }

  .depgraph-node rect {
    stroke: var(--sf-color-border);
    stroke-width: 1.25;
  }

  .depgraph-dimmed {
    opacity: 0.16;
  }

  .depgraph-node-focused rect {
    stroke: var(--sf-color-accent);
    stroke-width: 2.5;
  }
}
`);
    expect(lintCascadeShadowing(fixed, true)).toHaveLength(0);
  });

  it('catches cross-block @layer sf.utilities rules unconditionally overriding @template @state/@variant', () => {
    const ast = parseStarfall(`@starfall-source "buttons.sf.css" 1;
@template xl-btn {
  background: transparent;

  @variant primary {
    background: $color.brand;
  }

  @state hover {
    opacity: 0.9;
  }
}

@layer sf.utilities {
  [data-sf~="xl-btn"] {
    background: gray;
    opacity: 1;
  }
}
`);
    const diags = lintCascadeShadowing(ast, true);
    expect(diags.length).toBeGreaterThanOrEqual(2);
    expect(diags.every((d) => d.code === 'SF_CASCADE_SHADOW')).toBe(true);
    expect(
      diags.some(
        (d) => d.message.includes('@variant primary') && d.message.includes('"background"')
      )
    ).toBe(true);
    expect(
      diags.some((d) => d.message.includes('@state hover') && d.message.includes('"opacity"'))
    ).toBe(true);
  });

  it('integrates with starfall check --check-cascade-shadowing --json', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-110-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'graph.sf.css'),
        `@layer sf.utilities {
  .graph-node-selected rect {
    stroke: blue;
  }
  .graph-node rect {
    stroke: gray;
  }
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div></div>', 'utf8');

      const res = captureConsoleLog(() =>
        runCli(['check', '--check-cascade-shadowing', '--json'], tmp)
      );
      expect(res.result).toBe(1);
      const parsed = JSON.parse(res.stdout) as {
        diagnostics: Array<{ code: string }>;
      };
      expect(parsed.diagnostics.some((d) => d.code === 'SF_CASCADE_SHADOW')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Issue #111: Flexbox layout-footgun lint pack (layoutSafety)', () => {
  it('flags zero flex-basis collapse inside auto-height flex columns, missing min-height: 0 on scroll, and missing min-width: 0 on ellipsis', () => {
    const ast = parseStarfall(`@starfall-source "modals.sf.css" 1;
@macro xl-truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

@template picker-modal {
  display: flex;
  flex-direction: column;
  max-height: 420px;

  @slot list {
    flex: 1 1 0;
    overflow-y: auto;
  }

  @slot safe-list {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }
}

@layer sf.utilities {
  .toolbar-tray-picker {
    display: flex;
    flex-direction: column;
    max-height: 420px;
  }

  .toolbar-tray-picker-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .bad-ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .good-ellipsis-direct {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .good-ellipsis-macro {
    @include xl-truncate;
  }
}
`);

    const diags = lintLayoutSafety(ast, true);
    const zeroBasis = diags.filter((d) => d.code === 'SF_FLEX_ZERO_BASIS_COLLAPSE');
    const scrollMinH = diags.filter((d) => d.code === 'SF_FLEX_SCROLL_MIN_HEIGHT');
    const ellipsisMinW = diags.filter((d) => d.code === 'SF_ELLIPSIS_MIN_WIDTH');

    // Both @slot list and .toolbar-tray-picker-list use zero flex-basis inside auto-height flex columns
    expect(zeroBasis).toHaveLength(2);
    expect(zeroBasis.some((d) => d.token?.includes('@slot list'))).toBe(true);
    expect(zeroBasis.some((d) => d.token === '.toolbar-tray-picker-list')).toBe(true);
    expect(zeroBasis.every((d) => d.suggestion === 'flex: 1 1 auto; min-height: 0;')).toBe(true);

    // Only @slot list lacks min-height: 0; @slot safe-list and .toolbar-tray-picker-list set min-height: 0
    expect(scrollMinH).toHaveLength(1);
    expect(scrollMinH[0].token).toContain('@slot list');

    // Only .bad-ellipsis lacks min-width: 0; direct min-width: 0 and @include xl-truncate pass
    expect(ellipsisMinW).toHaveLength(1);
    expect(ellipsisMinW[0].token).toBe('.bad-ellipsis');

    // Respects individual rule toggles
    const onlyEllipsis = lintLayoutSafety(ast, {
      noZeroBasisInAutoFlexColumn: false,
      requireMinHeightOnFlexScroll: false,
      requireMinWidthOnEllipsis: true,
    });
    expect(onlyEllipsis).toHaveLength(1);
    expect(onlyEllipsis[0].code).toBe('SF_ELLIPSIS_MIN_WIDTH');
  });

  it('integrates with starfall check --layout-safety --json', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-111-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'panel.sf.css'),
        `@template popover-box {
  display: flex;
  flex-direction: column;
  max-height: 360px;

  @slot items {
    flex: 1;
    overflow-y: auto;
  }
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div data-sf="popover-box"></div>', 'utf8');

      const res = captureConsoleLog(() => runCli(['check', '--layout-safety', '--json'], tmp));
      expect(res.result).toBe(1);
      const parsed = JSON.parse(res.stdout) as { diagnostics: Array<{ code: string }> };
      expect(parsed.diagnostics.some((d) => d.code === 'SF_FLEX_ZERO_BASIS_COLLAPSE')).toBe(true);
      expect(parsed.diagnostics.some((d) => d.code === 'SF_FLEX_SCROLL_MIN_HEIGHT')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Remaining-scope polish (#96-#108) and LSP auditor integration', () => {
  it('supports unified @use <macro>, nested @use state emission, top-level @for, and logical divide-inline/space-inline', () => {
    const res = compileStarfall(
      `@macro soft-ring {
  outline: 1px solid $color.border;
}

@template btn-core {
  padding: 4px 8px;
  @state hover {
    opacity: 0.85;
  }
}

@template wrapper {
  & .inner-btn {
    @use btn-core;
    @use soft-ring;
  }
}

@for $i from 0 to 2 {
  [data-indent="#{$i}"] {
    padding-inline-start: calc(#{$i} * 8px);
  }
}
`,
      { content: ['<div data-sf="wrapper | divide-inline space-inline:4"></div>'] }
    );

    expect(res.diagnostics).toHaveLength(0);
    expect(res.css).toContain('outline: 1px solid var(--sf-color-border)');
    expect(res.css).toContain('.inner-btn:hover');
    expect(res.css).toContain('[data-indent="2"]');
    expect(res.css).toContain('border-inline-start: 1px solid');
    expect(res.css).toContain('margin-inline-start:');
  });

  it('checks oklch/oklab/hwb colors, logical @apply/float/clear, imperative JS forbidden classes, comment-masked dead classes, and SfTemplateUsage', () => {
    const sourceDiags = lintStarfallSource(
      `@template card {
  color: oklch(0.7 0.15 240);
  float: left;
  @apply pl:4 text:right;
}
`,
      'card.sf.css',
      { noRawColors: true, preferLogicalProperties: true }
    );
    expect(
      sourceDiags.some((d) => d.code === 'SF_NO_RAW_COLOR' && d.token?.startsWith('oklch('))
    ).toBe(true);
    expect(
      sourceDiags.some((d) => d.code === 'SF_PREFER_LOGICAL_PROPERTY' && d.token === 'float: left')
    ).toBe(true);
    expect(
      sourceDiags.some((d) => d.code === 'SF_PREFER_LOGICAL_PROPERTY' && d.token === 'pl:4')
    ).toBe(true);
    expect(
      sourceDiags.some((d) => d.code === 'SF_PREFER_LOGICAL_PROPERTY' && d.token === 'text:right')
    ).toBe(true);

    const jsSrc = `
const btn = document.createElement('button');
btn.dataset.sf = 'xl-btn';
btn.classList.add('codicon', 'codicon-close');
// btn.className = "ignored-comment-class";
const row = document.createElement('div');
row.classList.toggle('dead-toggle-class', true);
`;
    const forbidDiags = lintMarkupForbiddenClasses(jsSrc, 'app.ts', 'data-sf', ['codicon']);
    expect(forbidDiags.some((d) => d.code === 'SF_FORBIDDEN_CLASS_ON_DATA_SF')).toBe(true);

    const deadDiags = lintDeadClasses(
      jsSrc,
      'app.ts',
      'data-sf',
      collectDefinedCssClasses([]),
      new Set(),
      { templates: ['xl-btn'], slots: [] },
      { enabled: true, ignorePrefixes: ['codicon*'] }
    );
    expect(deadDiags.some((d) => d.token === 'dead-toggle-class')).toBe(true);
    expect(deadDiags.some((d) => d.token === 'ignored-comment-class')).toBe(false);

    const strictTypes = generateStrictStarfallTypes(`
@template xl-btn {
  @variant primary { color: white; }
}
`);
    expect(strictTypes.dts).toContain(
      'export type SfTemplateUsage<T extends SfTemplateName = SfTemplateName>'
    );
  });

  it('surfaces #109/#110/#111 diagnostics in LSP and refreshes open HTML buffers when .sf.css changes', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-lsp-audit-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          lint: {
            noDuplicates: true,
            cascadeShadowing: true,
            layoutSafety: true,
          },
        }),
        'utf8'
      );
      const sfPath = path.join(tmp, 'app.sf.css');
      const sfText = `@template panel {
  display: flex;
  flex-direction: column;
  max-height: 300px;

  @slot required body {
    flex: 1;
    overflow-y: auto;
  }
}

@layer sf.utilities {
  .item-active {
    color: blue;
  }
  .item {
    color: gray;
  }
}
`;
      const htmlPath = path.join(tmp, 'view.html');
      const htmlText = `<div data-sf="panel"><div data-sf="@body">ok</div></div>`;
      fs.writeFileSync(sfPath, sfText, 'utf8');
      fs.writeFileSync(htmlPath, htmlText, 'utf8');

      const sfUri = pathToFileURL(sfPath).href;
      const htmlUri = pathToFileURL(htmlPath).href;
      const notifications: JsonRpcNotification[] = [];
      const server = createStarfallLspServer(tmp, {
        onNotification: (n) => notifications.push(n),
      });

      server.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
          textDocument: { uri: sfUri, languageId: 'starfall-css', version: 1, text: sfText },
        },
      });
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: { textDocument: { uri: htmlUri, languageId: 'html', version: 1, text: htmlText } },
      });

      const sfDiags = server.computeDiagnostics(sfUri);
      expect(sfDiags.some((d) => d.code === 'SF_CASCADE_SHADOW')).toBe(true);
      expect(sfDiags.some((d) => d.code === 'SF_FLEX_ZERO_BASIS_COLLAPSE')).toBe(true);
      expect(sfDiags.some((d) => d.code === 'SF_FLEX_SCROLL_MIN_HEIGHT')).toBe(true);

      // Go-to-definition for `@slot required body` works
      const defRes = server.handleMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'textDocument/definition',
        params: { textDocument: { uri: htmlUri }, position: { line: 0, character: 38 } },
      });
      expect((defRes?.result as { uri?: string } | null)?.uri).toBe(sfUri);

      // Editing `.sf.css` to remove `@template panel` refreshes diagnostics on the open HTML buffer
      notifications.length = 0;
      server.handleMessage({
        jsonrpc: '2.0',
        method: 'textDocument/didChange',
        params: {
          textDocument: { uri: sfUri, version: 2 },
          contentChanges: [{ text: '@template other { padding: 4px; }\n' }],
        },
      });
      const refreshedHtml = notifications.find(
        (n) =>
          n.method === 'textDocument/publishDiagnostics' &&
          (n.params as { uri: string }).uri === htmlUri
      );
      expect(refreshedHtml).toBeTruthy();
      const refreshedDiags = (refreshedHtml!.params as { diagnostics: LspDiagnostic[] })
        .diagnostics;
      expect(refreshedDiags.some((d) => d.message.includes('panel'))).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

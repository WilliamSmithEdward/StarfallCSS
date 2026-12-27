import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build as viteBuild } from 'vite';
import { describe, expect, it } from 'vitest';
import { lintLayoutSafety } from '../src/core/auditor.js';
import { extractDynamicSfWarnings, extractTokensFromContent } from '../src/core/extractor.js';
import { lintUnusedCssSelectors } from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { sf, sfSlot, sfTemplate } from '../src/helper/sf.js';

describe('Issue #159: 1.8.1 follow-ups', () => {
  it('scans Prettier-wrapped multi-line .className and .dataset.sf assignments', () => {
    const sfCss = `
@layer sf.utilities {
  .pq-icon-btn { display: inline-flex; }
  .pq-inspector-toggle { padding: 4px; }
  .codicon { font-size: 14px; }
  .codicon-layout-sidebar-right { opacity: 1; }
  .hotkeys-row { display: flex; }
  .customized { font-weight: 600; }
  .recording { outline: 1px solid red; }
  .row-on { color: green; }
  .row-off { color: gray; }
  .cond-only-literal { color: purple; }
  .chained-base { display: block; }
  .chained-extra { padding: 2px; }
  .crlf-cls { margin: 0; }
  .truly-unused-cls { color: pink; }
}
`;
    const tsFile = [
      'inspectorToggleEl.className =',
      '  "pq-icon-btn pq-inspector-toggle codicon codicon-layout-sidebar-right";',
      '',
      'row.className =',
      '  "hotkeys-row" +',
      '  (isCustom ? " customized" : "") +',
      '  (isRecording ? " recording" : "");',
      '',
      'toggle.className =',
      '  mode === "cond-only-literal"',
      '    ? "row-on"',
      '    : "row-off";',
      '',
      'chained.className =',
      '  ["chained-base", showExtra && "chained-extra"]',
      '    .filter(Boolean)',
      '    .join(" ");',
      '',
      'el.className = // wrapped after inline comment\r\n  "crlf-cls";',
    ].join('\n');

    const diags = lintUnusedCssSelectors([{ file: 'app.sf.css', content: sfCss }], [tsFile], true);
    const unusedTokens = diags.map((d) => d.token);

    expect(unusedTokens).toContain('.truly-unused-cls');
    expect(unusedTokens).toContain('.cond-only-literal');
    expect(unusedTokens).not.toContain('.pq-icon-btn');
    expect(unusedTokens).not.toContain('.pq-inspector-toggle');
    expect(unusedTokens).not.toContain('.codicon');
    expect(unusedTokens).not.toContain('.codicon-layout-sidebar-right');
    expect(unusedTokens).not.toContain('.hotkeys-row');
    expect(unusedTokens).not.toContain('.customized');
    expect(unusedTokens).not.toContain('.recording');
    expect(unusedTokens).not.toContain('.row-on');
    expect(unusedTokens).not.toContain('.row-off');
    expect(unusedTokens).not.toContain('.chained-base');
    expect(unusedTokens).not.toContain('.chained-extra');
    expect(unusedTokens).not.toContain('.crlf-cls');

    // Multi-line .dataset.sf = extraction and dynamic warning checks
    const multiDatasetSrc = [
      'btn.dataset.sf =',
      '  "xl-btn primary" +',
      '  (compact ? " sm" : "");',
      'arrBtn.dataset.sf =',
      '  ["xl-btn", active ? "active" : ""]',
      '    .filter(Boolean)',
      '    .join(" ");',
    ].join('\n');

    const tokens = extractTokensFromContent(multiDatasetSrc);
    expect(tokens.has('xl-btn')).toBe(true);
    expect(tokens.has('primary')).toBe(true);
    expect(tokens.has('sm')).toBe(true);
    expect(tokens.has('active')).toBe(true);

    const dynWarnings = extractDynamicSfWarnings(multiDatasetSrc, 'view.ts');
    expect(dynWarnings).toHaveLength(0);
  });

  it('does not flag horizontal flex-row grandchildren in SF_FLEX_CLIP_SHRINK while keeping real flex-column catches', () => {
    const safeSrc = `
@layer sf.utilities {
  .settings-list {
    display: flex;
    flex-direction: column;
    max-height: 140px;
    overflow-y: auto;
  }
  .settings-list-item {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
  }
  .settings-list-value {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .settings-list-item > .settings-list-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .settings-list > .settings-list-item > .settings-list-meta {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .settings-list + .settings-list-sibling {
    overflow: hidden;
  }
}
`;
    const safeDiags = lintLayoutSafety(parseStarfall(safeSrc), true);
    expect(safeDiags.filter((d) => d.code === 'SF_FLEX_CLIP_SHRINK')).toHaveLength(0);
    expect(safeDiags.filter((d) => d.code === 'SF_FLEX_ZERO_BASIS_COLLAPSE')).toHaveLength(0);

    // Nested AST rule inside a horizontal flex-row wrapper inside a scrolling flex column
    const nestedRowSrc = `
@layer sf.utilities {
  .nested-list {
    display: flex;
    flex-direction: column;
    overflow-y: auto;

    & > .nested-row {
      flex: 0 0 auto;
      display: flex;

      & > .nested-cell {
        flex: 1 1 auto;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }
  }
}
`;
    const nestedDiags = lintLayoutSafety(parseStarfall(nestedRowSrc), true);
    expect(nestedDiags.filter((d) => d.code === 'SF_FLEX_CLIP_SHRINK')).toHaveLength(0);

    // Real flex-column issues must still be flagged
    const buggySrc = `
@layer sf.utilities {
  .settings-panel {
    display: flex;
    flex-direction: column;
    max-height: 200px;
    overflow-y: auto;
  }
  .settings-panel-header {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
  }
  .settings-panel-section {
    overflow: hidden;
  }
  .settings-panel > .settings-panel-direct {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
  }
  .unprotected-list {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  .unprotected-list-item {
    display: flex;
    overflow: hidden;
  }
  .modal-card {
    display: flex;
    flex-direction: column;
    max-height: 420px;
  }
  .modal-card-header {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
  }
  .modal-card-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
}
`;
    const buggyDiags = lintLayoutSafety(parseStarfall(buggySrc), true);
    const clipTokens = buggyDiags
      .filter((d) => d.code === 'SF_FLEX_CLIP_SHRINK')
      .map((d) => d.token);
    expect(clipTokens).toContain('.settings-panel-section');
    expect(clipTokens).toContain('.settings-panel > .settings-panel-direct');
    expect(clipTokens).toContain('.unprotected-list-item');

    const zeroBasisTokens = buggyDiags
      .filter((d) => d.code === 'SF_FLEX_ZERO_BASIS_COLLAPSE')
      .map((d) => d.token);
    expect(zeroBasisTokens).toContain('.modal-card-body');
  });

  it('declares sideEffects and tree-shakes starfallcss/helper down to sfTemplate and sfSlot', async () => {
    const pkgPath = path.resolve(import.meta.dirname, '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      sideEffects?: boolean | string[];
    };
    expect(pkg.sideEffects).toBeDefined();
    if (Array.isArray(pkg.sideEffects)) {
      expect(pkg.sideEffects.some((entry) => entry.includes('helper'))).toBe(false);
    } else {
      expect(pkg.sideEffects).toBe(false);
    }

    // Sanity check runtime helper behavior remains intact
    expect(sfTemplate('ui-btn', 'primary', false, undefined, null)).toBe('ui-btn primary');
    expect(sfSlot('ui-btn', '@icon')).toBe('@icon');
    expect(sf('ui-btn', { primary: true })).toBe('ui-btn primary');
    expect(sf.template('ui-btn', 'sm')).toBe('ui-btn sm');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-treeshake-'));
    try {
      const helperEntry = path.resolve(import.meta.dirname, '..', 'src', 'helper', 'sf.ts');
      const consumerEntry = path.join(tmpDir, 'consumer.ts');
      fs.writeFileSync(
        consumerEntry,
        `import { sfTemplate, sfSlot } from ${JSON.stringify(helperEntry)};
export const btn = sfTemplate('ui-btn', 'primary');
export const icon = sfSlot('ui-btn', '@icon');
`,
        'utf8'
      );

      const built = await viteBuild({
        root: tmpDir,
        logLevel: 'silent',
        configFile: false,
        build: {
          write: false,
          minify: true,
          lib: {
            entry: consumerEntry,
            formats: ['es'],
            fileName: () => 'bundle.js',
          },
        },
      });

      const outputs = Array.isArray(built) ? built : [built];
      const first = outputs[0];
      if (!('output' in first)) {
        throw new Error('Expected RollupOutput from viteBuild');
      }
      const chunk = first.output.find((item) => item.type === 'chunk');
      expect(chunk).toBeDefined();
      const code = chunk && chunk.type === 'chunk' ? chunk.code : '';

      // Unused motion/overlay/color/dom helpers must be completely tree-shaken away
      expect(code.length).toBeLessThan(600);
      expect(code).not.toContain('data-sf-toast-stack');
      expect(code).not.toContain('requestAnimationFrame');
      expect(code).not.toContain('showModal');
      expect(code).not.toContain('wcagContrastRatio');
      expect(code).not.toContain('aria-expanded');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

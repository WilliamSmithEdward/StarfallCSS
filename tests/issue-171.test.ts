import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { findUnusedStarfallSymbols, lintUnusedCssSelectors } from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { runCli } from '../src/integrations/cli.js';

describe('Issue #171: safelist parent seeding for tpl:* patterns and object-literal className scanning', () => {
  it('#171.1: safelist "tpl:*" and "tpl:variant"/"tpl:@slot" patterns seed the base template under parent-only extends pruning', () => {
    const sfSrc = `
@abstract template xl-base-chip {
  display: inline-flex;
}

@template xl-badge extends xl-base-chip {
  padding: 2px 8px;
  @slot icon {
    width: 12px;
  }
  @variant error {
    color: #dc2626;
  }
  @variant warn {
    color: #d97706;
  }
  @variant tone:info {
    color: #2563eb;
  }
}

@template xl-tag-pill extends xl-badge {
  border-radius: 9999px;
}

@template xl-unused {
  padding: 4px;
}
`;
    const markup = [`<span data-sf="xl-tag-pill">Tag</span>`];

    // Baseline without safelist: parent-only `xl-badge` is pruned, `xl-tag-pill` inherits declarations
    const baseline = compileStarfall(sfSrc, {
      content: markup,
      treeShakeTemplates: true,
    });
    expect(baseline.emittedTemplates).toContain('xl-tag-pill');
    expect(baseline.emittedTemplates).not.toContain('xl-badge');
    expect(baseline.css).not.toContain('[data-sf~="xl-badge"]');

    // `safelist: ["xl-badge:*"]` seeds `xl-badge` base + its variants and slots without leaking unrelated templates
    const withWildcard = compileStarfall(sfSrc, {
      content: markup,
      treeShakeTemplates: true,
      safelist: ['xl-badge:*'],
    });
    expect(withWildcard.emittedTemplates).toContain('xl-badge');
    expect(withWildcard.emittedTemplates).toContain('xl-tag-pill');
    expect(withWildcard.emittedTemplates).not.toContain('xl-unused');
    expect(withWildcard.emittedTemplates).not.toContain('xl-base-chip');
    expect(withWildcard.css).toContain('[data-sf~="xl-badge"]');
    expect(withWildcard.css).toContain('[data-sf~="xl-badge"][data-sf~="error"]');
    expect(withWildcard.css).toContain('[data-sf~="xl-badge"][data-sf~="warn"]');
    expect(withWildcard.css).toContain('[data-sf~="@icon"]');

    // Specific variant `safelist: ["xl-badge:error"]` seeds `xl-badge` + `error` while pruning `warn`
    const withSingleVariant = compileStarfall(sfSrc, {
      content: markup,
      treeShakeTemplates: true,
      safelist: ['xl-badge:error'],
    });
    expect(withSingleVariant.emittedTemplates).toContain('xl-badge');
    expect(withSingleVariant.css).toContain('[data-sf~="xl-badge"]');
    expect(withSingleVariant.css).toContain('[data-sf~="xl-badge"][data-sf~="error"]');
    expect(withSingleVariant.css).not.toContain('[data-sf~="xl-badge"][data-sf~="warn"]');

    // Grouped variant `safelist: ["xl-badge:tone:info"]` and slot `safelist: ["xl-badge:@icon"]` both seed `xl-badge`
    const withGroupedAndSlot = compileStarfall(sfSrc, {
      content: markup,
      treeShakeTemplates: true,
      safelist: ['xl-badge:tone:info', 'xl-badge:@icon'],
    });
    expect(withGroupedAndSlot.emittedTemplates).toContain('xl-badge');
    expect(withGroupedAndSlot.css).toContain('info');
    expect(withGroupedAndSlot.css).toContain('[data-sf~="@icon"]');
    expect(withGroupedAndSlot.css).not.toContain('[data-sf~="xl-badge"][data-sf~="error"]');

    // Bare wildcard prefix `safelist: ["*:primary"]` must NOT un-treeshake unrelated templates
    const withBarePrefix = compileStarfall(sfSrc, {
      content: markup,
      treeShakeTemplates: true,
      safelist: ['*:primary'],
    });
    expect(withBarePrefix.emittedTemplates).not.toContain('xl-badge');
    expect(withBarePrefix.emittedTemplates).not.toContain('xl-unused');

    // `safelist: ["ui-btn:*"]` also seeds stdlib templates under default `treeShakeStdlib`
    const stdlibCompiled = compileStarfall(`@import "starfall:ui";`, {
      content: [`<div>Hello</div>`],
      treeShakeStdlib: true,
      safelist: ['ui-btn:*'],
    });
    expect(stdlibCompiled.emittedTemplates).toContain('ui-btn');
    expect(stdlibCompiled.css).toContain('[data-sf~="ui-btn"][data-sf~="primary"]');

    // `findUnusedStarfallSymbols` respects `safelist: ["xl-badge:*"]` so `--unused-templates` stays clean
    const ast = parseStarfall(sfSrc);
    const unused = findUnusedStarfallSymbols(
      ast,
      [{ file: 'app.sf.css', content: sfSrc }],
      markup,
      'data-sf',
      { safelist: ['xl-badge:*'] }
    );
    expect(unused.unusedTemplates.map((u) => u.name)).not.toContain('xl-badge');
    expect(unused.unusedTemplates.map((u) => u.name)).toContain('xl-unused');
  });

  it('#171.2: lint.unusedCssSelectors recognizes object-literal className, *ClassName, class, and classPropertyNames', () => {
    const sfCss = `
@layer sf.utilities {
  .changes-line-added { background: #14532d; }
  .changes-line-removed { background: #7f1d1d; }
  .changes-inline-added { text-decoration: underline; }
  .changes-glyph-added { border-left: 2px solid #22c55e; }
  .changes-gutter-added { opacity: 0.9; }
  .changes-multi-a { font-weight: 600; }
  .changes-multi-b { font-style: italic; }
  .changes-dyn-added { color: #86efac; }
  .changes-static-tail { letter-spacing: 0.02em; }
  .quoted-prop-cls { padding: 2px; }
  .php-array-cls { margin: 2px; }
  .custom-prop-cls { border-radius: 4px; }
  .ternary-false-positive { color: #f87171; }
  .truly-unused-cls { color: #9ca3af; }
}
`;

    const tsSource = `
const decorations = [
  {
    range: { startLineNumber: 1, endLineNumber: 1 },
    options: {
      // Monaco line & inline decoration descriptors
      className: "changes-line-added",
      inlineClassName: "changes-inline-added",
      glyphMarginClassName: "changes-glyph-added",
      linesDecorationsClassName: "changes-gutter-added",
    },
  },
  {
    options: {
      className: isRemoved
        ? "changes-line-removed"
        : "changes-multi-a changes-multi-b",
      marginClassName: \`changes-dyn-\${kind} changes-static-tail\`,
      "className": "quoted-prop-cls",
      badgeStyle: "custom-prop-cls",
    },
  },
];

// Ternary using a variable named \`className\` must NOT treat the fallback branch as an object-literal class
const nonClass = flag ? className : "ternary-false-positive";
`;

    const phpSource = `<?php\n$attrs = ['class' => 'php-array-cls'];\n`;

    const diags = lintUnusedCssSelectors(
      [{ file: 'diff.sf.css', content: sfCss }],
      [tsSource, phpSource],
      { enabled: true, classPropertyNames: ['badgeStyle'] }
    );
    const flagged = diags.map((d) => d.token);

    expect(flagged).not.toContain('.changes-line-added');
    expect(flagged).not.toContain('.changes-line-removed');
    expect(flagged).not.toContain('.changes-inline-added');
    expect(flagged).not.toContain('.changes-glyph-added');
    expect(flagged).not.toContain('.changes-gutter-added');
    expect(flagged).not.toContain('.changes-multi-a');
    expect(flagged).not.toContain('.changes-multi-b');
    expect(flagged).not.toContain('.changes-dyn-added');
    expect(flagged).not.toContain('.changes-static-tail');
    expect(flagged).not.toContain('.quoted-prop-cls');
    expect(flagged).not.toContain('.php-array-cls');
    expect(flagged).not.toContain('.custom-prop-cls');

    // Ternary fallback and genuinely unused selector must still be reported
    expect(flagged).toContain('.ternary-false-positive');
    expect(flagged).toContain('.truly-unused-cls');
  });

  it('integrates #171 fixes end-to-end via starfall build and starfall check CLI', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-issue-171-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['app.sf.css'],
            content: ['src'],
            out: 'out.css',
            treeShakeTemplates: true,
            safelist: ['xl-badge:*'],
            lint: {
              unusedCssSelectors: true,
              unusedTemplates: true,
            },
          },
          null,
          2
        ),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'app.sf.css'),
        `@template xl-badge {
  padding: 2px 6px;
  @variant error { color: #b91c1c; }
}
@template xl-tag-pill extends xl-badge {
  border-radius: 9999px;
}
@layer sf.utilities {
  .changes-line-added { background: #14532d; }
}
`,
        'utf8'
      );
      fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'src', 'diff.ts'),
        `export const html = '<span data-sf="xl-tag-pill">Tag</span>';
export const dec = { options: { className: "changes-line-added" } };
`,
        'utf8'
      );

      const origLog = console.log;
      const origWarn = console.warn;
      const origErr = console.error;
      const logs: string[] = [];
      console.log = (...a: unknown[]) => logs.push(a.map(String).join(' '));
      console.warn = () => {};
      console.error = () => {};
      try {
        expect(runCli(['build'], tmp)).toBe(0);
        const css = fs.readFileSync(path.join(tmp, 'out.css'), 'utf8');
        expect(css).toContain('[data-sf~="xl-badge"]');
        expect(css).toContain('[data-sf~="xl-badge"][data-sf~="error"]');

        logs.length = 0;
        expect(runCli(['check', '--json'], tmp)).toBe(0);
        const parsed = JSON.parse(logs.join('\n')) as { ok: boolean; diagnostics: unknown[] };
        expect(parsed.ok).toBe(true);
        expect(parsed.diagnostics).toEqual([]);
      } finally {
        console.log = origLog;
        console.warn = origWarn;
        console.error = origErr;
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

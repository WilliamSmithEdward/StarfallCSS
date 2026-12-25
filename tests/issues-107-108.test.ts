import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { formatStarfall } from '../src/core/formatter.js';
import {
  collectDefinedCssClasses,
  collectDomQueryClasses,
  lintDeadClasses,
  lintTemplateSlotContracts,
} from '../src/core/linter.js';
import { inspectStarfallSchema } from '../src/core/typegen.js';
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

describe('Issue #107: Detect dead/unmatched CSS class literals in starfall check --strict', () => {
  it('collects defined CSS classes accurately without false positives from @layer names or decimals', () => {
    const compiled = compileStarfall(`
@template xl-panel {
  opacity: 0.5;
  & .defined-child {
    padding: 0.75rem;
  }
}
@layer sf.utilities {
  .bridge-host, .pane-sep {
    display: flex;
  }
}
`);
    const defined = collectDefinedCssClasses([compiled.css, '.monaco-bridge { color: red; }']);
    expect(defined.has('defined-child')).toBe(true);
    expect(defined.has('bridge-host')).toBe(true);
    expect(defined.has('pane-sep')).toBe(true);
    expect(defined.has('monaco-bridge')).toBe(true);
    expect(defined.has('templates')).toBe(false);
    expect(defined.has('utilities')).toBe(false);
    expect(defined.has('5')).toBe(false);
  });

  it('flags unmatched class literals in HTML/TS/JSX while ignoring data-sf elements, prefixes, external CSS, and DOM hooks', () => {
    const tsSource = `
const empty = document.createElement('div');
empty.className = "bookmarks-empty";

const modalInput = document.createElement('input');
modalInput.classList.add("modal-input", "codicon-search", "monaco-editor", "js-hook-row");

const styled = document.createElement('button');
styled.className = "styled-local-marker";
styled.dataset.sf = "xl-btn";

const queried = document.querySelector('.js-hook-row');
const html = \`
  <div class="defined-child">ok</div>
  <div class="bridge-only">ok from external</div>
  <div class="changes-action">dead</div>
  <div data-sf="xl-panel" class="also-ok-with-data-sf">ok</div>
\`;
`;
    const defined = collectDefinedCssClasses([
      '.defined-child { padding: 4px; }',
      '.bridge-only { display: block; }',
    ]);
    const domHooks = collectDomQueryClasses([tsSource]);
    expect(domHooks.has('js-hook-row')).toBe(true);

    const diags = lintDeadClasses(
      tsSource,
      'src/bookmarks.ts',
      'data-sf',
      defined,
      domHooks,
      { templates: ['xl-panel-empty', 'xl-input', 'xl-btn'], slots: ['@empty', '@row'] },
      {
        enabled: true,
        ignorePrefixes: ['codicon*', 'monaco-*'],
        ignoreDomQueryHooks: true,
      }
    );

    const flaggedTokens = diags.map((d) => d.token);
    expect(flaggedTokens).toContain('bookmarks-empty');
    expect(flaggedTokens).toContain('modal-input');
    expect(flaggedTokens).toContain('changes-action');
    expect(flaggedTokens).not.toContain('codicon-search');
    expect(flaggedTokens).not.toContain('monaco-editor');
    expect(flaggedTokens).not.toContain('js-hook-row');
    expect(flaggedTokens).not.toContain('styled-local-marker');
    expect(flaggedTokens).not.toContain('defined-child');
    expect(flaggedTokens).not.toContain('bridge-only');
    expect(flaggedTokens).not.toContain('also-ok-with-data-sf');

    // Suggestions match closest Starfall template or slot
    const emptyDiag = diags.find((d) => d.token === 'bookmarks-empty');
    expect(emptyDiag?.code).toBe('SF_DEAD_CLASS');
    expect(emptyDiag?.suggestion).toBe('xl-panel-empty');
    expect(emptyDiag?.line).toBe(3);

    const inputDiag = diags.find((d) => d.token === 'modal-input');
    expect(inputDiag?.suggestion).toBe('xl-input');
  });

  it('integrates noDeadClasses and externalCss in starfall check --strict --json', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-dead-107-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'styles.sf.css'),
        `@template xl-panel-empty {
  padding: $space.4;
}
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'bridge.css'),
        `.external-bridge-class { display: block; }\n`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'view.ts'),
        `const a = document.createElement('div');
a.className = "external-bridge-class";
const b = document.createElement('div');
b.className = "orphan-empty";
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          lint: {
            noDeadClasses: {
              enabled: true,
              externalCss: ['bridge.css'],
            },
          },
        }),
        'utf8'
      );

      const { result, stdout } = captureConsoleLog(() =>
        runCli(['check', '--strict', '--json'], tmp)
      );
      expect(result).toBe(1);
      const parsed = JSON.parse(stdout);
      const deadDiags = parsed.diagnostics.filter(
        (d: { ruleId: string }) => d.ruleId === 'SF_DEAD_CLASS'
      );
      expect(deadDiags).toHaveLength(1);
      expect(deadDiags[0].token).toBe('orphan-empty');
      expect(deadDiags[0].suggestion).toBe('xl-panel-empty');
      expect(deadDiags[0].line).toBe(4);
      expect(deadDiags[0].column).toBeGreaterThan(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('Issue #108: Container child and slot contracts in @template and starfall schema', () => {
  it('parses, formats, inherits, and surfaces @contains and @slot required hierarchy in starfall schema --json', () => {
    const sf = `
@template xl-panel-bar {
  padding: $space.2;
}

@template xl-panel-empty {
  padding: $space.6;
}

@template xl-panel-list {
  @contains xl-panel-empty, @row, @empty;

  @slot required header {
    padding: $space.2;
  }

  @slot row {
    padding: $space.2;
  }

  @slot empty {
    color: $color.muted;
  }
}

@template xl-panel {
  @contains required xl-panel-bar, xl-panel-list;
  display: flex;
}

@template xl-sub-panel extends xl-panel {
  padding: $space.4;
}
`;
    const compiled = compileStarfall(sf);
    expect(compiled.diagnostics).toEqual([]);

    const formatted = formatStarfall(sf, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatStarfall(formatted.output, { verifySafety: true }).changed).toBe(false);

    const schema = inspectStarfallSchema(sf);
    const panelEntry = schema.templates.find((t) => t.name === 'xl-panel')!;
    expect(panelEntry.contains).toEqual(['xl-panel-bar', 'xl-panel-list']);
    expect(panelEntry.children).toEqual([
      { target: 'xl-panel-bar', kind: 'template', required: true },
      {
        target: 'xl-panel-list',
        kind: 'template',
        required: true,
        children: ['xl-panel-empty', '@row', '@empty', '@header'],
      },
    ]);

    // Child hierarchy map is exposed directly at schema.hierarchy
    expect(schema.hierarchy['xl-panel']).toBeDefined();
    expect(schema.hierarchy['xl-panel-list']).toBeDefined();
    const listEntry = schema.templates.find((t) => t.name === 'xl-panel-list')!;
    expect(listEntry.requiredSlots).toEqual(['@header']);

    // Inheritance preserves @contains contracts
    const subEntry = schema.templates.find((t) => t.name === 'xl-sub-panel')!;
    expect(subEntry.contains).toEqual(['xl-panel-bar', 'xl-panel-list']);

    // Unknown @contains target emits SF_UNKNOWN_CONTAINS diagnostic
    const badContains = compileStarfall(`
@template bad-box {
  @contains missing-child, @missing-slot;
}
`);
    const unknownContains = badContains.diagnostics.filter((d) => d.code === 'SF_UNKNOWN_CONTAINS');
    expect(unknownContains).toHaveLength(2);
  });

  it('validates missing required @slot / @contains children and optional unstyled siblings in starfall check --strict', () => {
    const sf = `
@template xl-panel-bar {
  padding: $space.2;
}

@template xl-panel {
  @contains required xl-panel-bar;
  @slot required header {
    padding: $space.2;
  }
  @slot body {
    padding: $space.4;
  }
}
`;
    const schema = inspectStarfallSchema(sf).templates;

    // Missing both required `@header` and required `xl-panel-bar`
    const missingHtml = `<section data-sf="xl-panel">
  <div data-sf="@body">Content only</div>
  <div>Unstyled raw sibling</div>
</section>`;

    const missingDiags = lintTemplateSlotContracts(missingHtml, 'panel.html', 'data-sf', schema, {
      enabled: true,
      warnUnstyledSiblings: true,
    });
    expect(
      missingDiags.some((d) => d.code === 'SF_MISSING_REQUIRED_SLOT' && d.token === '@header')
    ).toBe(true);
    expect(
      missingDiags.some((d) => d.code === 'SF_MISSING_REQUIRED_SLOT' && d.token === 'xl-panel-bar')
    ).toBe(true);
    expect(missingDiags.some((d) => d.code === 'SF_UNSTYLED_SLOT_SIBLING' && d.line === 3)).toBe(
      true
    );

    // Complete panel passes with 0 diagnostics
    const validHtml = `<section data-sf="xl-panel">
  <div data-sf="xl-panel-bar">Toolbar</div>
  <header data-sf="@header">Title</header>
  <div data-sf="@body">Content</div>
</section>`;
    expect(
      lintTemplateSlotContracts(validHtml, 'valid.html', 'data-sf', schema, {
        enabled: true,
        warnUnstyledSiblings: true,
      })
    ).toEqual([]);

    // Dynamic JSX wrapper `{children}` does not emit false positives
    const wrapperJsx = `<section data-sf="xl-panel">{children}</section>`;
    expect(lintTemplateSlotContracts(wrapperJsx, 'Panel.tsx', 'data-sf', schema)).toEqual([]);

    // End-to-end CLI check catches missing required slot automatically
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-slots-108-'));
    try {
      fs.writeFileSync(path.join(tmp, 'panel.sf.css'), sf, 'utf8');
      fs.writeFileSync(path.join(tmp, 'bad.html'), missingHtml, 'utf8');
      const { result, stdout } = captureConsoleLog(() =>
        runCli(['check', '--strict', '--json'], tmp)
      );
      expect(result).toBe(1);
      const parsed = JSON.parse(stdout);
      expect(
        parsed.diagnostics.some(
          (d: { ruleId: string; token: string }) =>
            d.ruleId === 'SF_MISSING_REQUIRED_SLOT' && d.token === '@header'
        )
      ).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

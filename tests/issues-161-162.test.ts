import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { auditFuzzyDuplicates, auditZIndexStacking } from '../src/core/dry-engine.js';
import {
  findUnusedStarfallSymbols,
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintUnusedCssSelectors,
} from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { generateStrictStarfallTypes } from '../src/core/typegen.js';
import { runCli } from '../src/integrations/cli.js';
import { starfallPostcss } from '../src/integrations/postcss.js';
import { getStarfallPackageVersion } from '../src/integrations/version.js';
import {
  buildVerifyFixtureHtml,
  detectLocalBrowserPath,
  runHeadlessVerifyProbe,
} from '../src/integrations/verify.js';
import { starfallVite } from '../src/integrations/vite.js';
import { StarfallLspServer } from '../src/lsp/server.js';

function captureConsole<T>(fn: () => T): { result: T; out: string; err: string } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  const origLog = console.log;
  const origWarn = console.warn;
  const origError = console.error;
  console.log = (...args: unknown[]) => outLines.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
  try {
    const result = fn();
    return { result, out: outLines.join('\n'), err: errLines.join('\n') };
  } finally {
    console.log = origLog;
    console.warn = origWarn;
    console.error = origError;
  }
}

describe('Issue #161: 1.8.2 follow-ups', () => {
  it('#161.1: prunes unused inherited @slots and parent-only ui-* selectors under treeShakeTemplates / treeShakeStdlib', () => {
    const sfSrc = `
@import "starfall:ui";

@template xlide-toast extends ui-toast {
  padding: 6px 10px;
}
`;

    // 1. Plain-text toast using none of ui-toast's 5 slots
    const pruned = compileStarfall(sfSrc, {
      treeShakeTemplates: true,
      treeShakeStdlib: true,
      autoMotionReduce: true,
      content: ['<div data-sf="xlide-toast">Saved</div>'],
    });
    expect(pruned.layers.templates).toContain('[data-sf~="xlide-toast"]');
    expect(pruned.layers.templates).not.toContain('[data-sf~="ui-toast"]');
    expect(pruned.layers.slots).not.toContain('ui-toast');
    expect(pruned.layers.slots).not.toContain('@icon');
    expect(pruned.layers.slots).not.toContain('@title');
    expect(pruned.layers.slots).not.toContain('@body');
    expect(pruned.layers.slots).not.toContain('@action');
    expect(pruned.layers.slots).not.toContain('@close');
    expect(pruned.layers.slots.trim()).toBe('');

    // 2. Only used slots (@title via data-sf and @close via data-sf-slot) are emitted
    const partial = compileStarfall(sfSrc, {
      treeShakeTemplates: true,
      content: [
        '<div data-sf="xlide-toast"><span data-sf="@title">Hi</span><button data-sf-slot="close">x</button></div>',
      ],
    });
    expect(partial.layers.slots).toContain('[data-sf~="@title"]');
    expect(partial.layers.slots).toContain('[data-sf-slot="close"]');
    expect(partial.layers.slots).not.toContain('@icon');
    expect(partial.layers.slots).not.toContain('@body');
    expect(partial.layers.slots).not.toContain('@action');
    expect(partial.layers.templates).not.toContain('[data-sf~="ui-toast"]');

    // 3. Safelisted parent & slots are preserved
    const safelisted = compileStarfall(sfSrc, {
      treeShakeTemplates: true,
      safelist: ['ui-toast', '@icon'],
      content: ['<div data-sf="xlide-toast">Saved</div>'],
    });
    expect(safelisted.layers.templates).toContain('[data-sf~="ui-toast"]');
    expect(safelisted.layers.slots).toContain('[data-sf~="@icon"]');
    expect(safelisted.layers.slots).not.toContain('@close');

    // 4. sf.toast(...) JS helper calls keep ui-toast and its runtime slots intact
    const withToastHelper = compileStarfall(sfSrc, {
      treeShakeTemplates: true,
      content: [`import { sf } from 'starfallcss/helper'; sf.toast('Saved');`],
    });
    expect(withToastHelper.layers.templates).toContain('[data-sf~="ui-toast"]');
    expect(withToastHelper.layers.slots).toContain('[data-sf~="@title"]');
    expect(withToastHelper.layers.slots).toContain('[data-sf~="@close"]');

    // 5. treeShakeStdlib alone (without treeShakeTemplates) prunes unused stdlib-inherited slots
    // while keeping user-defined slots intact
    const userSlotSrc = `
@import "starfall:ui";
@template custom-toast extends ui-toast {
  @slot custom-badge { font-weight: 700; }
}
`;
    const stdlibOnly = compileStarfall(userSlotSrc, {
      treeShakeStdlib: true,
      content: ['<div data-sf="custom-toast">Saved</div>'],
    });
    expect(stdlibOnly.layers.slots).toContain('[data-sf~="@custom-badge"]');
    expect(stdlibOnly.layers.slots).not.toContain('@icon');
    expect(stdlibOnly.layers.slots).not.toContain('@close');
  });

  it('#161.2: scans nested & .class and & #id selectors inside @template and @abstract template blocks', () => {
    const sfSrc = `
@abstract template base-panel {
  display: flex;
  & .abstractOrphan { color: red; }
  & .liveBaseChild { color: green; }
}

@template vba-tests extends base-panel {
  padding: 8px;

  @block layout {
    & .filterActions { display: flex; }
    & > .liveItem { gap: 4px; }
    & #deadPanelId { padding: 4px; }
    & #livePanelId { padding: 4px; }
    & .codicon-ignored { opacity: 0.8; }
    & .tone-ok { color: green; }
    &:hover { opacity: 1; }
  }
}
`;
    const markup = [
      '<div data-sf="vba-tests"><div class="liveBaseChild liveItem" id="livePanelId"></div></div>',
      'const cls = `tone-${status}`;',
    ];

    const diags = lintUnusedCssSelectors([{ file: 'vbaTests.sf.css', content: sfSrc }], markup, {
      enabled: true,
      ignorePrefixes: ['codicon-'],
    });
    const tokens = diags.map((d) => d.token);
    expect(tokens).toContain('.abstractOrphan');
    expect(tokens).toContain('.filterActions');
    expect(tokens).toContain('#deadPanelId');
    expect(tokens).not.toContain('.liveBaseChild');
    expect(tokens).not.toContain('.liveItem');
    expect(tokens).not.toContain('#livePanelId');
    expect(tokens).not.toContain('.codicon-ignored');
    expect(tokens).not.toContain('.tone-ok');

    // Opt-out via includeTemplateDescendants: false
    const optedOut = lintUnusedCssSelectors([{ file: 'vbaTests.sf.css', content: sfSrc }], markup, {
      enabled: true,
      includeTemplateDescendants: false,
    });
    expect(optedOut).toHaveLength(0);
  });

  it('#161.3: aligns ui-focus and sf.reset with $color.focus and marks sf.reset tokens used in unusedTokens', () => {
    const bridgeSrc = `
@import "starfall:ui";

@theme bridge {
  $font.sans: var(--vscode-font-family, sans-serif);
  $color.fg: var(--vscode-foreground, #cccccc);
  $color.bg: var(--vscode-editor-background, #1e1e1e);
  $color.border-strong: var(--vscode-panel-border, #444444);
  $color.focus: var(--vscode-focusBorder, #007fd4);
  $color.orphan: #ff00ff;
}

@template my-btn extends ui-btn {
  padding: 6px 12px;
}
`;
    const compiled = compileStarfall(bridgeSrc, {
      includeDefaultDarkTheme: false,
      content: ['<button data-sf="my-btn">Go</button>'],
    });
    expect(compiled.layers.templates).toContain(
      'outline: 2px solid var(--sf-color-focus, var(--sf-color-primary));'
    );
    expect(compiled.layers.reset).toContain('var(--sf-color-focus, var(--sf-color-primary))');
    expect(compiled.layers.tokens).toContain('--sf-color-focus:');

    const ast = parseStarfall(bridgeSrc);
    const report = findUnusedStarfallSymbols(
      ast,
      [{ file: 'tokens.sf.css', content: bridgeSrc }],
      ['<button data-sf="my-btn">Go</button>'],
      'data-sf',
      { includeReset: true }
    );
    const unusedNames = report.unusedTokens.map((t) => t.name);
    expect(unusedNames).not.toContain('font.sans');
    expect(unusedNames).not.toContain('color.fg');
    expect(unusedNames).not.toContain('color.bg');
    expect(unusedNames).not.toContain('color.border-strong');
    expect(unusedNames).not.toContain('color.focus');
    expect(unusedNames).toContain('color.orphan');

    // End-to-end CLI check with default includeReset: true recognizes sf.reset-consumed bridge tokens
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-161-reset-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          templates: ['app.sf.css'],
          content: ['index.html'],
          includeDefaultDarkTheme: false,
          lint: { unusedTokens: true },
        }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'app.sf.css'),
        `@theme bridge {
  $font.sans: var(--vscode-font-family, sans-serif);
  $color.border-strong: var(--vscode-panel-border, #444444);
  $color.focus: var(--vscode-focusBorder, #007fd4);
}
@template panel { padding: 8px; }
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div data-sf="panel"></div>', 'utf8');
      const { result, out } = captureConsole(() => runCli(['check', '--strict', '--json'], tmp));
      expect(result).toBe(0);
      const parsed = JSON.parse(out) as { ok: boolean; diagnostics: Array<{ code?: string }> };
      expect(parsed.ok).toBe(true);
      expect(parsed.diagnostics.some((d) => d.code === 'SF_UNUSED_TOKEN')).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#161.4: injects configured contrastThemes host variables in starfall verify', () => {
    const sfSrc = `
@theme bridge {
  $color.bg: var(--vscode-editor-background, #1e1e1e);
  $color.fg: var(--vscode-editor-foreground, #d4d4d4);
}
@template editor-box {
  background: $color.bg;
  color: $color.fg;
  padding: 12px;
}
`;
    const compiled = compileStarfall(sfSrc, { includeDefaultDarkTheme: false });
    const contrastThemes = {
      'Dark+': {
        '--vscode-editor-background': '#1e1e1e',
        '--vscode-editor-foreground': '#d4d4d4',
      },
      'Light+': {
        '--vscode-editor-background': '#ffffff',
        '--vscode-editor-foreground': '#1f1f1f',
      },
    };
    const templates = [
      {
        name: 'editor-box',
        blocks: [],
        variants: [],
        slots: [],
        vars: [],
        params: [],
      },
    ];

    const lightHtml = buildVerifyFixtureHtml(compiled.css, templates, {
      theme: 'Light+',
      dir: 'ltr',
      hostThemeVars: contrastThemes['Light+'],
    });
    expect(lightHtml).toContain('data-theme="light"');
    expect(lightHtml).toContain('data-sf-host-theme="Light+"');
    expect(lightHtml).toContain('--vscode-editor-background: #ffffff;');

    const darkHtml = buildVerifyFixtureHtml(compiled.css, templates, {
      theme: 'Dark+',
      dir: 'ltr',
      hostThemeVars: contrastThemes['Dark+'],
    });
    expect(darkHtml).toContain('data-theme="dark"');
    expect(darkHtml).toContain('--vscode-editor-background: #1e1e1e;');

    // When a local Chromium/Edge binary is installed (outside headless-restricted CI containers),
    // verify distinct computed backgrounds live
    if (!process.env.CI && detectLocalBrowserPath()) {
      const probe = runHeadlessVerifyProbe(compiled.css, templates, {
        contrastThemes,
        dirs: ['ltr'],
        viewports: [{ name: 'desktop', width: 800, height: 600 }],
      });
      expect(probe.ok).toBe(true);
      const darkScenario = probe.scenarios.find((s) => s.theme === 'Dark+');
      const lightScenario = probe.scenarios.find((s) => s.theme === 'Light+');
      expect(darkScenario?.bodyBackground).toBe('rgb(30, 30, 30)');
      expect(lightScenario?.bodyBackground).toBe('rgb(255, 255, 255)');
    }
  }, 30_000);

  it('#161.5: skips JS string concatenation inside class="..." in lintDeadClasses and exposes dual CJS helper exports', () => {
    const jsMarkup = [
      `const mkSpan = (cls, text) => '<span class="' + cls + '">' + mkEsc(text) + '</span>';`,
      `const badge = '<span class="' +`,
      `  badgeClass +`,
      `  '">ok</span>';`,
      `const dbl = "<span class='" + otherCls + "'>ok</span>";`,
      `const realDead = '<span class="truly-dead-class">oops</span>';`,
    ].join('\n');

    const diags = lintDeadClasses(
      jsMarkup,
      'render.ts',
      'data-sf',
      new Set(['known-cls']),
      new Set(),
      { templates: ['ui-badge'], slots: [] },
      true
    );
    const deadTokens = diags.map((d) => d.token);
    expect(deadTokens).toContain('truly-dead-class');
    expect(deadTokens).not.toContain('cls');
    expect(deadTokens).not.toContain('badgeClass');
    expect(deadTokens).not.toContain('otherCls');

    // Verify package.json exports["./helper"] provides dual ESM import + CJS require entries
    const repoRoot = path.resolve(import.meta.dirname, '..');
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      exports: Record<string, Record<string, { types?: string; default?: string }>>;
    };
    const helperExp = pkg.exports['./helper'];
    expect(helperExp.import?.types).toBe('./dist-lib/helper/sf.d.ts');
    expect(helperExp.import?.default).toBe('./dist-lib/helper/sf.js');
    expect(helperExp.require?.types).toBe('./dist-lib/helper/cjs/sf.d.ts');
    expect(helperExp.require?.default).toBe('./dist-lib/helper/cjs/sf.js');

    // When dist-lib/helper/cjs has been built, verify both Node CJS require() and TS Node16 CJS typecheck
    const cjsSfPath = path.join(repoRoot, 'dist-lib', 'helper', 'cjs', 'sf.js');
    if (fs.existsSync(cjsSfPath)) {
      const req = createRequire(import.meta.url);
      const cjsMod = req(cjsSfPath) as {
        sf: ((...args: unknown[]) => string) & { template: (...args: string[]) => string };
        sfTemplate: (...args: string[]) => string;
        sfSlot: (...args: string[]) => string;
      };
      expect(cjsMod.sfTemplate('ui-btn', 'primary')).toBe('ui-btn primary');
      expect(cjsMod.sfSlot('ui-btn', '@icon')).toBe('@icon');
      expect(cjsMod.sf('ui-btn', { primary: true })).toBe('ui-btn primary');

      // Verify a CommonJS TypeScript project with module: Node16 compiles with 0 TS1479 errors
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-node16-cjs-'));
      try {
        const nmStarfall = path.join(tmp, 'node_modules', 'starfallcss');
        fs.mkdirSync(path.dirname(nmStarfall), { recursive: true });
        fs.symlinkSync(repoRoot, nmStarfall, 'junction');
        fs.writeFileSync(
          path.join(tmp, 'package.json'),
          JSON.stringify({ name: 'cjs-consumer', type: 'commonjs' }),
          'utf8'
        );
        const entryFile = path.join(tmp, 'index.ts');
        fs.writeFileSync(
          entryFile,
          `import { sf, sfTemplate, sfSlot } from 'starfallcss/helper';\nexport const a: string = sfTemplate('btn', 'primary') + sfSlot('btn', '@icon') + sf('btn');\n`,
          'utf8'
        );
        const program = ts.createProgram([entryFile], {
          module: ts.ModuleKind.Node16,
          moduleResolution: ts.ModuleResolutionKind.Node16,
          target: ts.ScriptTarget.ES2022,
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        });
        const tsDiags = ts.getPreEmitDiagnostics(program);
        expect(
          tsDiags.map((d) => `${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
        ).toEqual([]);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    }
  });
});

describe('Issue #162: 1.8.2 audit and CLI follow-ups', () => {
  it('#162.1: audit --z-index excludes CSS keywords like z-index: auto from rawCount', () => {
    const sfSrc = `
@theme {
  $z.modal: 50;
}
@template xl-pq-shell {
  @slot pq-head {
    position: static;
    z-index: auto;
  }
  @slot pq-reset {
    z-index: inherit;
  }
  @slot pq-dialog {
    z-index: $z.modal;
  }
}
`;
    const ast = parseStarfall(sfSrc);
    const res = auditZIndexStacking(ast);
    expect(res.rawCount).toBe(0);
    expect(res.tokenCount).toBe(1);
    expect(res.keywordCount).toBe(2);
    expect(res.diagnostics).toHaveLength(0);

    // End-to-end CLI audit --z-index --json returns exit code 0
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-162-z-'));
    try {
      fs.writeFileSync(path.join(tmp, 'shell.sf.css'), sfSrc, 'utf8');
      const { result, out } = captureConsole(() => runCli(['audit', '--z-index', '--json'], tmp));
      expect(result).toBe(0);
      const parsed = JSON.parse(out) as {
        ok: boolean;
        zIndex: { rawCount: number; tokenCount: number; keywordCount: number };
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.zIndex.rawCount).toBe(0);
      expect(parsed.zIndex.tokenCount).toBe(1);
      expect(parsed.zIndex.keywordCount).toBe(2);

      // Raw numeric z-index still fails with rawCount: 1
      fs.writeFileSync(
        path.join(tmp, 'bad.sf.css'),
        `@template bad-layer { z-index: 999; }\n`,
        'utf8'
      );
      const badRun = captureConsole(() => runCli(['audit', '--z-index', '--json'], tmp));
      expect(badRun.result).toBe(1);
      const badJson = JSON.parse(badRun.out) as {
        ok: boolean;
        zIndex: { rawCount: number };
      };
      expect(badJson.ok).toBe(false);
      expect(badJson.zIndex.rawCount).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#162.2: handles --version / -v, rejects unknown flags without building, and aligns starfall build types with starfall types --check', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..');
    const pkgVersion = (
      JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
        version: string;
      }
    ).version;

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-162-cli-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          templates: ['app.sf.css'],
          content: ['index.html'],
          out: 'dist/app.css',
          types: 'src/starfall/types.d.ts',
        }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'app.sf.css'),
        `@interface SurfaceContract {
  @slot header;
}
@template app-card implements SurfaceContract {
  padding: 12px;
  @slot header { font-weight: 600; }
  @variant compact { padding: 6px; }
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div data-sf="app-card"></div>', 'utf8');

      // 1. --version and -v print package version, exit 0, and write nothing to disk
      const verLong = captureConsole(() => runCli(['--version'], tmp));
      expect(verLong.result).toBe(0);
      expect(verLong.out.trim()).toBe(pkgVersion);
      expect(fs.existsSync(path.join(tmp, 'starfall.css'))).toBe(false);
      expect(fs.existsSync(path.join(tmp, 'dist/app.css'))).toBe(false);

      const verShort = captureConsole(() => runCli(['-v'], tmp));
      expect(verShort.result).toBe(0);
      expect(verShort.out.trim()).toBe(pkgVersion);
      expect(fs.existsSync(path.join(tmp, 'dist/app.css'))).toBe(false);

      // 2. Unknown flags fail with exit code 1 and write nothing to disk
      const bogusTop = captureConsole(() => runCli(['--not-a-real-flag'], tmp));
      expect(bogusTop.result).toBe(1);
      expect(bogusTop.err).toContain('--not-a-real-flag');
      expect(fs.existsSync(path.join(tmp, 'dist/app.css'))).toBe(false);

      const bogusBuild = captureConsole(() => runCli(['build', '--bogus-opt'], tmp));
      expect(bogusBuild.result).toBe(1);
      expect(bogusBuild.err).toContain('--bogus-opt');
      expect(fs.existsSync(path.join(tmp, 'dist/app.css'))).toBe(false);

      // 3. starfall build writes strict TypeScript declarations identical to starfall types --check
      const built = captureConsole(() => runCli(['build', '--json'], tmp));
      expect(built.result).toBe(0);
      const dts = fs.readFileSync(path.join(tmp, 'src/starfall/types.d.ts'), 'utf8');
      expect(dts).toContain("export type SfTemplateName = 'app-card';");
      expect(dts).toContain("export type SfInterfaceName = 'SurfaceContract';");
      expect(dts).toContain("declare module 'starfallcss/helper'");

      const typesCheck = captureConsole(() => runCli(['types', '--check', '--json'], tmp));
      expect(typesCheck.result).toBe(0);
      const typesJson = JSON.parse(typesCheck.out) as { ok: boolean; stale: boolean };
      expect(typesJson.ok).toBe(true);
      expect(typesJson.stale).toBe(false);

      const buildCheck = captureConsole(() => runCli(['build', '--check', '--json'], tmp));
      expect(buildCheck.result).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#162.3: audit --fuzzy ignores declarations inherited via @include / @use macros', () => {
    const drySrc = `
@macro xl-truncate-rules() {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@template row-title {
  @include xl-truncate-rules();
  font-weight: 600;
}

@template row-subtitle {
  @include xl-truncate-rules();
  opacity: 0.75;
}

@template row-meta {
  @include xl-truncate-rules();
  font-size: 12px;
}

@template row-badge {
  @include xl-truncate-rules();
  letter-spacing: 0.02em;
}
`;
    const dryResult = auditFuzzyDuplicates(parseStarfall(drySrc), { minDeclarations: 3 });
    expect(dryResult.clusters).toHaveLength(0);

    // Genuine un-extracted duplicate declarations are still reported
    const dupSrc = `
@template raw-a {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
@template raw-b {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
`;
    const dupResult = auditFuzzyDuplicates(parseStarfall(dupSrc), { minDeclarations: 3 });
    expect(dupResult.clusters.length).toBeGreaterThan(0);
    expect(dupResult.clusters[0].sharedDeclarations.map((d) => d.property)).toContain(
      'text-overflow'
    );
  });

  it('adjacent parity: bundler dts strict types, stdlib variant pruning, CLI unknown flags, markup linter concat/multi-line, and dynamic version sync', () => {
    // 1. Bundler plugins (Vite + PostCSS) emit strict types matching `starfall types --check`
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-adj-'));
    try {
      const sfPath = path.join(tmp, 'app.sf.css');
      fs.writeFileSync(
        sfPath,
        `@interface PanelContract { @slot body; }
@template adj-panel implements PanelContract {
  padding: 8px;
  @slot body { display: block; }
  @variant dense { padding: 4px; }
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div data-sf="adj-panel"></div>', 'utf8');
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          templates: ['app.sf.css'],
          content: ['index.html'],
          types: 'starfall-env.d.ts',
        }),
        'utf8'
      );

      const vitePlugin = starfallVite({ dts: 'starfall-env.d.ts' });
      vitePlugin.configResolved?.({ root: tmp });
      const resolvedId = vitePlugin.resolveId?.('./app.sf.css', path.join(tmp, 'main.ts'));
      expect(resolvedId).toBeTruthy();
      vitePlugin.load?.(resolvedId!);
      vitePlugin.buildEnd?.();

      const viteDts = fs.readFileSync(path.join(tmp, 'starfall-env.d.ts'), 'utf8');
      expect(viteDts).toContain("export type SfTemplateName = 'adj-panel';");
      expect(viteDts).toContain("export type SfInterfaceName = 'PanelContract';");
      expect(viteDts).toContain("declare module 'starfallcss/helper'");

      // Matches `starfall types --check` byte-for-byte
      const typesCheckAfterVite = captureConsole(() => runCli(['types', '--check', '--json'], tmp));
      expect(typesCheckAfterVite.result).toBe(0);

      // PostCSS plugin also emits identical strict types
      const postcssPlugin = starfallPostcss({ rootDir: tmp, dts: 'postcss-types.d.ts' });
      postcssPlugin.Once(
        {
          source: { input: { file: path.join(tmp, 'app.css') } },
          toString: () => '@import "starfall.css";',
          walkAtRules(name, cb) {
            if (name === 'import') {
              cb({ params: '"starfall.css"', replaceWith() {} });
            }
          },
        },
        { result: { messages: [] } }
      );
      expect(fs.readFileSync(path.join(tmp, 'postcss-types.d.ts'), 'utf8')).toBe(viteDts);

      // 2. CLI unknown flags rejected across check, audit, types, verify, and init
      for (const badArgs of [
        ['check', '--bogus-check'],
        ['audit', '--zindex'],
        ['types', '--chekc'],
        ['verify', '--bogus-verify'],
        ['init', '--bogus-init'],
      ]) {
        const res = captureConsole(() => runCli(badArgs, tmp));
        expect(res.result).toBe(1);
        expect(res.err).toContain('Unknown option(s)');
      }

      // 3. Dynamic package version syncs CLI SARIF and LSP initialize serverInfo.version
      const pkgVer = getStarfallPackageVersion();
      const sarifCheck = captureConsole(() => runCli(['check', '--sarif'], tmp));
      const sarifJson = JSON.parse(sarifCheck.out) as {
        runs: Array<{ tool: { driver: { version: string } } }>;
      };
      expect(sarifJson.runs[0].tool.driver.version).toBe(pkgVer);

      const lsp = new StarfallLspServer(tmp);
      const initResp = lsp.handleMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {},
      });
      expect((initResp?.result as { serverInfo?: { version?: string } })?.serverInfo?.version).toBe(
        pkgVer
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    // 4. treeShakeStdlib alone prunes unused stdlib-inherited @variants while preserving user @variants
    const btnSrc = `
@import "starfall:ui";
@template adj-btn extends ui-btn {
  @variant custom-tone { font-weight: 800; }
}
`;
    const stdlibShaken = compileStarfall(btnSrc, {
      treeShakeStdlib: true,
      content: ['<button data-sf="adj-btn primary">Save</button>'],
    });
    expect(stdlibShaken.layers.variants).toContain('[data-sf~="adj-btn"][data-sf~="primary"]');
    expect(stdlibShaken.layers.variants).toContain('[data-sf~="adj-btn"][data-sf~="custom-tone"]');
    expect(stdlibShaken.layers.variants).not.toContain('[data-sf~="danger"]');
    expect(stdlibShaken.layers.variants).not.toContain('[data-sf~="ghost"]');
    expect(stdlibShaken.layers.variants).not.toContain('[data-sf~="icon"]');

    // 5. Markup linter parity: lintMarkupForbiddenClasses skips JS concat; lintDeadClasses scans multi-line .className =
    const concatTag = `const html = '<span data-sf="adj-btn" class="' + codiconCls + '">Hi</span>';`;
    expect(lintMarkupForbiddenClasses(concatTag, 'ui.ts', 'data-sf', ['codicon*'])).toHaveLength(0);

    const multiDeadJs = [
      'el.className =',
      '  "multi-dead-a" +',
      '  (flag ? " multi-dead-b" : " known-cls");',
      'dyn.className = "prefix-" + variant;',
    ].join('\n');
    const multiDead = lintDeadClasses(
      multiDeadJs,
      'ui.ts',
      'data-sf',
      new Set(['known-cls']),
      new Set(),
      { templates: [], slots: [] },
      true
    );
    const deadTokens = multiDead.map((d) => d.token);
    expect(deadTokens).toContain('multi-dead-a');
    expect(deadTokens).toContain('multi-dead-b');
    expect(deadTokens).not.toContain('known-cls');
    expect(deadTokens).not.toContain('prefix-');
  });

  it('supports multi-entry audit --budget, fuzzy subsumption + --limit, remaining CLI unknown-flag checks, and strict JSX augmentation', () => {
    // 1. Multi-entry `starfall audit --budget` parity with `starfall build`
    const budgetTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-multi-budget-'));
    try {
      fs.writeFileSync(
        path.join(budgetTmp, 'styles.sf.css'),
        `
@template hero-panel {
  display: flex;
  padding: 16px;
  color: $color.fg;
}
@template extra-badge {
  padding: 4px 8px;
  border-radius: 9999px;
}
@template settings-form {
  display: grid;
  gap: 12px;
  padding: 20px;
}
`,
        'utf8'
      );
      fs.writeFileSync(path.join(budgetTmp, 'panel.html'), '<div data-sf="hero-panel">A</div>\n');
      fs.writeFileSync(
        path.join(budgetTmp, 'settings.html'),
        '<form data-sf="settings-form">B</form>\n'
      );
      fs.writeFileSync(
        path.join(budgetTmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            includeReset: false,
            includeTheme: false,
            entries: [
              {
                name: 'panel',
                content: ['panel.html'],
                out: 'dist/panel.css',
                safelist: ['extra-badge'],
                budget: { maxGzipKb: 20 },
              },
              {
                name: 'settings',
                content: ['settings.html'],
                out: 'dist/settings.css',
                budget: { maxGzipKb: 20 },
              },
            ],
          },
          null,
          2
        ),
        'utf8'
      );

      const passRun = captureConsole(() => runCli(['audit', '--budget', '--json'], budgetTmp));
      expect(passRun.result).toBe(0);
      const passJson = JSON.parse(passRun.out) as {
        ok: boolean;
        budgetEntries: Array<{
          name?: string;
          out: string;
          budget: { ok: boolean; ruleCount: number };
        }>;
      };
      expect(passJson.ok).toBe(true);
      expect(passJson.budgetEntries).toHaveLength(2);
      expect(passJson.budgetEntries[0].name).toBe('panel');
      expect(passJson.budgetEntries[0].out).toBe('dist/panel.css');
      // Safelisted `extra-badge` + `hero-panel` -> 2 rules vs 1 rule in settings
      expect(passJson.budgetEntries[0].budget.ruleCount).toBe(2);
      expect(passJson.budgetEntries[1].budget.ruleCount).toBe(1);

      // Tighten only the second entry's budget so entry 1 passes and entry 2 fails
      fs.writeFileSync(
        path.join(budgetTmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            includeReset: false,
            includeTheme: false,
            entries: [
              {
                name: 'panel',
                content: ['panel.html'],
                out: 'dist/panel.css',
                budget: { maxGzipKb: 20 },
              },
              {
                name: 'settings',
                content: ['settings.html'],
                out: 'dist/settings.css',
                budget: { maxRules: 0 },
              },
            ],
          },
          null,
          2
        ),
        'utf8'
      );

      const failRun = captureConsole(() => runCli(['audit', '--budget', '--json'], budgetTmp));
      expect(failRun.result).toBe(1);
      const failJson = JSON.parse(failRun.out) as {
        ok: boolean;
        budgetEntries: Array<{ out: string; budget: { ok: boolean } }>;
        diagnostics: Array<{ code: string; file?: string }>;
      };
      expect(failJson.ok).toBe(false);
      expect(failJson.budgetEntries[0].budget.ok).toBe(true);
      expect(failJson.budgetEntries[1].budget.ok).toBe(false);
      expect(
        failJson.diagnostics.some(
          (d) => d.code === 'SF_BUDGET_EXCEEDED' && d.file === 'dist/settings.css'
        )
      ).toBe(true);
    } finally {
      fs.rmSync(budgetTmp, { recursive: true, force: true });
    }

    // 2. Fuzzy duplicate subsumed-cluster pruning + `--limit`
    const fuzzyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-fuzzy-dedup-'));
    try {
      const fuzzySrc = `
@template row-a {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  color: #111111;
}
@template row-b {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  color: #222222;
}
@template row-c {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 4px;
}
@template row-d {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px;
}
@template tag-x {
  border-radius: 6px;
  font-weight: 600;
  letter-spacing: 0.02em;
  background: #101010;
}
@template tag-y {
  border-radius: 6px;
  font-weight: 600;
  letter-spacing: 0.02em;
  background: #202020;
}
`;
      const fuzzyAst = parseStarfall(fuzzySrc);
      const deduped = auditFuzzyDuplicates(fuzzyAst, { minDeclarations: 3 });
      // The 2-rule `[row-a, row-b]` cluster (+1 extra prop `padding`) is subsumed by the 4-rule cluster
      expect(deduped.clusters).toHaveLength(2);
      expect(deduped.clusters[0].rules).toHaveLength(4);
      expect(deduped.clusters[0].suggestion).toContain('@macro shared-pattern-1');
      expect(deduped.clusters[1].rules).toHaveLength(2);
      expect(deduped.clusters[1].suggestion).toContain('@macro shared-pattern-2');

      const limitedApi = auditFuzzyDuplicates(fuzzyAst, { minDeclarations: 3, limit: 1 });
      expect(limitedApi.clusters).toHaveLength(1);
      expect(limitedApi.clusters[0].rules).toHaveLength(4);

      fs.writeFileSync(path.join(fuzzyTmp, 'styles.sf.css'), fuzzySrc, 'utf8');
      const limitedCli = captureConsole(() =>
        runCli(['audit', '--fuzzy', '--limit', '1', '--json'], fuzzyTmp)
      );
      expect(limitedCli.result).toBe(1);
      const limitedJson = JSON.parse(limitedCli.out) as { fuzzyClusters: unknown[] };
      expect(limitedJson.fuzzyClusters).toHaveLength(1);
    } finally {
      fs.rmSync(fuzzyTmp, { recursive: true, force: true });
    }

    // 3. Unknown CLI flag rejection on schema, context, impact, refactor, format, and migrate
    const flagTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-flags-2-'));
    try {
      fs.writeFileSync(path.join(flagTmp, 'styles.sf.css'), '@template box { padding: 8px; }\n');
      fs.writeFileSync(path.join(flagTmp, 'legacy.css'), '.box { padding: 8px; }\n');
      for (const argv of [
        ['schema', '--bogus-flag'],
        ['context', '--bogus-flag'],
        ['impact', 'box', '--bogus-flag'],
        ['refactor', 'rename', 'template', 'box', 'card', '--bogus-flag'],
        ['format', '--bogus-flag'],
        ['migrate', '--bogus-flag'],
        ['migrate', '--css', 'legacy.css', '--bogus-flag'],
        ['migrate', '--template', 'card', '--bogus-flag', 'p-4'],
      ]) {
        const res = captureConsole(() => runCli(argv, flagTmp));
        expect(res.result).toBe(1);
        expect(res.err).toContain('Unknown option(s)');
      }

      // Negative Tailwind utility classes in `migrate --template` must still work
      const negTw = captureConsole(() =>
        runCli(['migrate', '--template', 'offset-box', '-mt-4 p-4', '--json'], flagTmp)
      );
      expect(negTw.result).toBe(0);
      const negJson = JSON.parse(negTw.out) as { name: string; templateCss: string };
      expect(negJson.name).toBe('offset-box');
      expect(negJson.templateCss).toContain('@template offset-box');
    } finally {
      fs.rmSync(flagTmp, { recursive: true, force: true });
    }

    // 4. Strict `.d.ts` global JSX `HTMLAttributes` augmentation + bundler/CLI parity
    const jsxSrc = `
@template card {
  @variant featured { border-color: $color.brand; }
  @slot @title { font-weight: 700; }
}
`;
    const withJsx = generateStrictStarfallTypes(jsxSrc);
    expect(withJsx.dts).not.toMatch(/\bany\b/);
    expect(withJsx.dts).toContain('export type SfSuggestedAttribute =');
    expect(withJsx.dts).toContain('declare global {');
    expect(withJsx.dts).toContain("'data-sf'?: SfSuggestedAttribute;");

    const withoutJsx = generateStrictStarfallTypes(jsxSrc, { augmentJsx: false });
    expect(withoutJsx.dts).not.toContain('declare global {');

    const customAttr = generateStrictStarfallTypes(jsxSrc, { attribute: 'sf' });
    expect(customAttr.dts).toContain("'sf'?: SfSuggestedAttribute;");

    const jsxTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-strict-jsx-'));
    try {
      fs.writeFileSync(path.join(jsxTmp, 'styles.sf.css'), jsxSrc, 'utf8');
      fs.writeFileSync(path.join(jsxTmp, 'index.html'), '<div sf="card featured"></div>\n');

      // Vite plugin, `starfall build`, and `starfall types --check` must agree on custom attribute
      const vitePlugin = starfallVite({ dts: 'vite.d.ts', attribute: 'sf' });
      vitePlugin.configResolved?.({ root: jsxTmp });
      vitePlugin.load?.('\0virtual:starfall.css');
      vitePlugin.buildEnd?.();

      const buildRes = captureConsole(() =>
        runCli(['build', '--attr', 'sf', '--types', 'build.d.ts', '-o', 'out.css'], jsxTmp)
      );
      expect(buildRes.result).toBe(0);
      expect(fs.readFileSync(path.join(jsxTmp, 'vite.d.ts'), 'utf8')).toBe(
        fs.readFileSync(path.join(jsxTmp, 'build.d.ts'), 'utf8')
      );

      const typesCheck = captureConsole(() =>
        runCli(['types', '--attr', 'sf', '--out', 'vite.d.ts', '--check'], jsxTmp)
      );
      expect(typesCheck.result).toBe(0);

      // TypeScript compiler verifies `declare global` React/JSX HTMLAttributes merges cleanly
      const consumerPath = path.join(jsxTmp, 'consumer.ts');
      fs.writeFileSync(
        consumerPath,
        `import type { SfSuggestedAttribute } from './vite';
const attrs: React.HTMLAttributes<HTMLDivElement> = { sf: 'card featured' };
const slotAttr: SfSuggestedAttribute = '@title';
const svelteProps: svelteHTML.HTMLProps = { sf: slotAttr };
export { attrs, svelteProps };
`,
        'utf8'
      );
      const prog = ts.createProgram([path.join(jsxTmp, 'vite.d.ts'), consumerPath], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        paths: {
          'starfallcss/helper': [path.resolve(process.cwd(), 'src/helper/sf.ts')],
        },
        types: [],
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      });
      expect(ts.getPreEmitDiagnostics(prog, prog.getSourceFile(consumerPath))).toEqual([]);
    } finally {
      fs.rmSync(jsxTmp, { recursive: true, force: true });
    }
  });

  it('prevents --theme flag collision in contrast, enforces augmentJsx/schema/help parity, and validates Node16 exports', () => {
    const repoRoot = path.resolve(import.meta.dirname, '..');

    // 1. `--theme` collision regression & unknown-flag checks on `contrast` and `explain`
    const cliTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-contrast-flags-'));
    try {
      fs.writeFileSync(
        path.join(cliTmp, 'custom.sf.css'),
        `@theme {
  $color.bg: #ffffff;
  $color.fg: #111111;
  $color.primary: #1d4ed8;
  $color.brand: #1d4ed8;
  $color.on-brand: #ffffff;
}
@template box { color: $color.fg; background: $color.bg; }
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(cliTmp, 'palettes.json'),
        JSON.stringify({
          'Custom Dark': {
            '--host-bg': '#111111',
            '--host-fg': '#f8fafc',
          },
        }),
        'utf8'
      );

      // `contrast --theme -t custom.sf.css --json` must NOT swallow `-t` as a theme name
      const contrastWithT = captureConsole(() =>
        runCli(['contrast', '--theme', '-t', 'custom.sf.css', '--json'], cliTmp)
      );
      expect(contrastWithT.result).toBe(0);
      const contrastJson = JSON.parse(contrastWithT.out) as { ok: boolean; checks: unknown[] };
      expect(contrastJson.ok).toBe(true);
      expect(contrastJson.checks.length).toBeGreaterThan(0);

      // Trailing `--theme` with no following arg must NOT trigger unknownFlags
      const contrastTrailing = captureConsole(() =>
        runCli(['contrast', '-t', 'custom.sf.css', '--theme'], cliTmp)
      );
      expect(contrastTrailing.result).toBe(0);
      expect(contrastTrailing.err).not.toContain('Unknown option(s)');

      // `contrast --theme --contrast-themes palettes.json` works cleanly
      const contrastWithPalettes = captureConsole(() =>
        runCli(
          [
            'contrast',
            '--theme',
            '-t',
            'custom.sf.css',
            '--contrast-themes',
            'palettes.json',
            '--json',
          ],
          cliTmp
        )
      );
      expect(contrastWithPalettes.result).toBe(0);

      // Unknown flags on `contrast` (all 3 modes) and `explain` are rejected
      for (const argv of [
        ['contrast', '--theme', '--bogus-flag'],
        ['contrast', '--brand', '#38bdf8', '--bogus-flag'],
        ['contrast', '#ffffff', '#000000', '--bogus-flag'],
        ['explain', 'box', '--bogus-flag'],
      ]) {
        const res = captureConsole(() => runCli(argv, cliTmp));
        expect(res.result).toBe(1);
        expect(res.err).toContain('Unknown option(s)');
      }
    } finally {
      fs.rmSync(cliTmp, { recursive: true, force: true });
    }

    // 2. `augmentJsx` config & `--no-augment-jsx` parity across CLI and Vite + schema cleanliness + entry contrastIgnoreSelectors
    const schemaJson = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'starfall.config.schema.json'), 'utf8')
    ) as {
      properties: Record<string, unknown>;
      properties_unused?: never;
    };
    expect(schemaJson.properties.augmentJsx).toBeDefined();
    const entriesSchema = schemaJson.properties.entries as {
      items: { properties: Record<string, unknown> };
    };
    expect(entriesSchema.items.properties.audit).toBeUndefined();
    expect(entriesSchema.items.properties.contrastIgnoreSelectors).toBeDefined();

    const augTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-augment-jsx-'));
    try {
      fs.writeFileSync(
        path.join(augTmp, 'styles.sf.css'),
        `@template dec-dot { color: #999999; background: #aaaaaa; }
@template pill { padding: 4px 8px; }
`,
        'utf8'
      );
      fs.writeFileSync(
        path.join(augTmp, 'index.html'),
        '<span data-sf="dec-dot"></span><span data-sf="pill">Hi</span>\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(augTmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            content: ['index.html'],
            augmentJsx: false,
            entries: [
              {
                name: 'main',
                content: ['index.html'],
                out: 'dist/main.css',
                types: 'dist/entry.d.ts',
                contrastIgnoreSelectors: ['dec-dot'],
              },
            ],
          },
          null,
          2
        ),
        'utf8'
      );

      const vitePlugin = starfallVite({ dts: 'dist/vite.d.ts' });
      vitePlugin.configResolved?.({ root: augTmp });
      vitePlugin.load?.('\0virtual:starfall.css');
      vitePlugin.buildEnd?.();

      const buildRes = captureConsole(() => runCli(['build', '--json'], augTmp));
      expect(buildRes.result).toBe(0);
      const viteDts = fs.readFileSync(path.join(augTmp, 'dist/vite.d.ts'), 'utf8');
      const entryDts = fs.readFileSync(path.join(augTmp, 'dist/entry.d.ts'), 'utf8');
      expect(viteDts).not.toContain('declare global {');
      expect(viteDts).toBe(entryDts);

      const typesCheck = captureConsole(() =>
        runCli(['types', '--out', 'dist/vite.d.ts', '--check'], augTmp)
      );
      expect(typesCheck.result).toBe(0);

      // Explicit `--no-augment-jsx` flag works even without config
      const flagOnlyTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-no-jsx-flag-'));
      try {
        fs.writeFileSync(path.join(flagOnlyTmp, 'a.sf.css'), '@template chip { padding: 4px; }\n');
        const typesOut = captureConsole(() =>
          runCli(['types', '--no-augment-jsx', '--out', 'chip.d.ts'], flagOnlyTmp)
        );
        expect(typesOut.result).toBe(0);
        expect(fs.readFileSync(path.join(flagOnlyTmp, 'chip.d.ts'), 'utf8')).not.toContain(
          'declare global {'
        );
      } finally {
        fs.rmSync(flagOnlyTmp, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(augTmp, { recursive: true, force: true });
    }

    // 3. `--help` documents newly added flags
    const helpRes = captureConsole(() => runCli(['--help'], repoRoot));
    expect(helpRes.result).toBe(0);
    expect(helpRes.out).toContain('--limit <n>');
    expect(helpRes.out).toContain('--no-augment-jsx');
    expect(helpRes.out).toContain('--contrast-themes <path>');
    expect(helpRes.out).toContain('--theme, --themes <list>');
    expect(helpRes.out).toContain('--dir, --dirs <list>');

    // 4. Real TypeScript Node16 package-exports check (`starfallcss/client` + CJS `starfallcss/helper` augmentation)
    const exportsTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-pkg-exports-'));
    try {
      const nmStarfall = path.join(exportsTmp, 'node_modules', 'starfallcss');
      fs.mkdirSync(path.dirname(nmStarfall), { recursive: true });
      fs.symlinkSync(repoRoot, nmStarfall, 'junction');
      fs.writeFileSync(
        path.join(exportsTmp, 'package.json'),
        JSON.stringify({ name: 'pkg-exports-consumer', type: 'commonjs' }),
        'utf8'
      );

      // `starfallcss/client` ambient `.sf.css` & `?raw` imports resolve via `package.json` `exports["./client"]`
      const clientConsumer = path.join(exportsTmp, 'client-check.ts');
      fs.writeFileSync(
        clientConsumer,
        `/// <reference types="starfallcss/client" />
import './styles.sf.css';
import rawCss from './styles.sf.css?raw';
export const cssLength: number = rawCss.length;
`,
        'utf8'
      );
      const clientProg = ts.createProgram([clientConsumer], {
        module: ts.ModuleKind.Node16,
        moduleResolution: ts.ModuleResolutionKind.Node16,
        target: ts.ScriptTarget.ES2022,
        strict: true,
        noEmit: true,
        skipLibCheck: true,
      });
      expect(
        ts
          .getPreEmitDiagnostics(clientProg, clientProg.getSourceFile(clientConsumer))
          .map((d) => `${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
      ).toEqual([]);

      // When `dist-lib/helper/cjs` is built, verify CJS Node16 `starfallcss/helper` merges with `starfall types`
      const cjsDtsPath = path.join(repoRoot, 'dist-lib', 'helper', 'cjs', 'sf.d.ts');
      if (fs.existsSync(cjsDtsPath)) {
        const gen = generateStrictStarfallTypes(`
@template pkg-btn {
  @variant primary { background: $color.brand; }
  @slot @icon { display: inline-flex; }
}
`);
        const dtsFile = path.join(exportsTmp, 'starfall-types.d.ts');
        const okFile = path.join(exportsTmp, 'ok.ts');
        const badFile = path.join(exportsTmp, 'bad.ts');
        fs.writeFileSync(dtsFile, gen.dts, 'utf8');
        fs.writeFileSync(
          okFile,
          `import { sf, sfSlot } from 'starfallcss/helper';
export const a: string = sf.template('pkg-btn', 'primary');
export const b: string = sfSlot<'pkg-btn'>('@icon');
`,
          'utf8'
        );
        fs.writeFileSync(
          badFile,
          `import { sf } from 'starfallcss/helper';
export const nope: string = sf.template('typo-btn');
`,
          'utf8'
        );
        const cjsProg = ts.createProgram([dtsFile, okFile, badFile], {
          module: ts.ModuleKind.Node16,
          moduleResolution: ts.ModuleResolutionKind.Node16,
          target: ts.ScriptTarget.ES2022,
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        });
        expect(
          ts
            .getPreEmitDiagnostics(cjsProg, cjsProg.getSourceFile(okFile))
            .map((d) => `${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
        ).toEqual([]);
        expect(
          ts.getPreEmitDiagnostics(cjsProg, cjsProg.getSourceFile(badFile)).length
        ).toBeGreaterThanOrEqual(1);
      }
    } finally {
      fs.rmSync(exportsTmp, { recursive: true, force: true });
    }
  });
});

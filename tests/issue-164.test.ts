import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { lintUnusedCssSelectors } from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import { runCli } from '../src/integrations/cli.js';
import { parseFlags } from '../src/integrations/cli/flags.js';
import { writeStrictStarfallTypesIfChanged } from '../src/integrations/fs-scan.js';
import {
  detectLocalBrowserPath,
  getBrowserCandidatesForPlatform,
  runHeadlessVerifyProbe,
} from '../src/integrations/verify.js';

function captureConsole<T>(fn: () => T): { result: T; out: string; err: string } {
  const outLines: string[] = [];
  const errLines: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  const origWarn = console.warn;
  console.log = (...args: unknown[]) => outLines.push(args.map(String).join(' '));
  console.error = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => errLines.push(args.map(String).join(' '));
  try {
    const result = fn();
    return { result, out: outLines.join('\n'), err: errLines.join('\n') };
  } finally {
    console.log = origLog;
    console.error = origErr;
    console.warn = origWarn;
  }
}

describe('Issue #164: 1.8.3 adoption follow-ups', () => {
  it('#164.1: prioritizes native Chrome/Edge ahead of Snap Chromium on Linux and exposes verify --timeout and config', () => {
    const linuxCandidates = getBrowserCandidatesForPlatform('linux', {});
    const chromeStableIdx = linuxCandidates.indexOf('/usr/bin/google-chrome-stable');
    const chromeIdx = linuxCandidates.indexOf('/usr/bin/google-chrome');
    const chromiumIdx = linuxCandidates.indexOf('/usr/bin/chromium');
    const chromiumBrowserIdx = linuxCandidates.indexOf('/usr/bin/chromium-browser');
    expect(chromeStableIdx).toBeGreaterThanOrEqual(0);
    expect(chromeIdx).toBeGreaterThanOrEqual(0);
    expect(chromiumIdx).toBeGreaterThan(chromeStableIdx);
    expect(chromiumIdx).toBeGreaterThan(chromeIdx);
    expect(chromiumBrowserIdx).toBeGreaterThan(chromeStableIdx);

    // Schema exposes `verify.timeoutMs` and `verify.browser`
    const repoRoot = path.resolve(import.meta.dirname, '..');
    const schema = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'starfall.config.schema.json'), 'utf8')
    ) as { properties: Record<string, unknown> };
    const verifySchema = schema.properties.verify as {
      properties: Record<string, unknown>;
    };
    expect(verifySchema.properties.timeoutMs).toBeDefined();
    expect(verifySchema.properties.browser).toBeDefined();

    // CLI `--help` documents `--timeout <ms>`
    const helpRes = captureConsole(() => runCli(['--help'], repoRoot));
    expect(helpRes.result).toBe(0);
    expect(helpRes.out).toContain('--timeout <ms>');

    // Passing `--timeout` to `starfall verify` parses cleanly with zero unknown flags
    const parsedTimeout = parseFlags(['--timeout', '25000', '--theme', 'dark'], repoRoot);
    expect(parsedTimeout.timeoutMs).toBe(25000);
    expect(parsedTimeout.themesFilter).toEqual(['dark']);
    expect(parsedTimeout.unknownFlags).toEqual([]);
  });

  it('#164.1 (live): reuses one browser profile directory cleanly across multi-theme scenarios', () => {
    const browser = detectLocalBrowserPath();
    if (!browser || process.env.CI) return;
    const compiled = compileStarfall(
      `
@theme bridge {
  $color.bg: var(--host-bg, #ffffff);
  $color.fg: var(--host-fg, #111111);
}
@template probe-box {
  padding: 8px;
  color: $color.fg;
  background: $color.bg;
}
`,
      { includeDefaultDarkTheme: false }
    );
    const probe = runHeadlessVerifyProbe(
      compiled.css,
      [{ name: 'probe-box', blocks: [], variants: [], slots: [], vars: [], params: [] }],
      {
        contrastThemes: {
          'Dark+': { '--host-bg': '#1e1e1e', '--host-fg': '#d4d4d4' },
          'Light+': { '--host-bg': '#ffffff', '--host-fg': '#1f2328' },
        },
        dirs: ['ltr'],
        viewports: [{ name: 'desktop', width: 800, height: 600 }],
        timeoutMs: 30000,
      }
    );
    expect(probe.ok).toBe(true);
    expect(probe.scenarios).toHaveLength(2);
    expect(probe.scenarios[0].bodyBackground).toBe('rgb(30, 30, 30)');
    expect(probe.scenarios[1].bodyBackground).toBe('rgb(255, 255, 255)');
  }, 30_000);

  it('#164.2: lint.unusedCssSelectors retains static classes preceding template-literal interpolations while preserving dynamic prefixes', () => {
    const sfCss = `
@template ctl-group {
  display: flex;
  & .ctl { padding: 4px; }
  & .shape { border-radius: 4px; }
  & .selectButtonLabel { font-weight: 500; }
  & .ltrPath { direction: ltr; }
  & .radio { border-radius: 9999px; }
  & .on { opacity: 1; }
  & .doubleQuoteLabel { letter-spacing: 0.01em; }
  & .dqBranch { color: #38bdf8; }
  & .panelAfter { padding: 8px; }
  & .activeBefore { font-weight: 700; }
  & .dead-nested-cls { color: red; }
}
@layer sf.utilities {
  .member-tone-method { color: #38bdf8; }
  .icon_save { width: 16px; }
  .diff-inline-del { background: #fecaca; }
  .member-tone- { color: magenta; }
  .icon_ { color: magenta; }
  .dead-utility-cls { color: red; }
}
`;
    const tsFile = `
const sel = isSelected ? ' selected' : '';
const a = \`<div class="ctl shape\${sel}"></div>\`;
const b = \`<span class="selectButtonLabel\${isPath ? ' ltrPath' : ''}"></span>\`;
const c = \`<span class="radio\${on ? ' on' : ''}"></span>\`;
const d = \`<span class="doubleQuoteLabel\${flag ? " dqBranch" : ""}"></span>\`;
const e = \`<div class="\${isActive ? 'activeBefore ' : ''}panelAfter"></div>\`;
icon.className = \`codicon member-tone-\${tone} icon_\${kind}\`;
row.className = \`\${prefix}-inline-del\`;
`;
    const diags = lintUnusedCssSelectors([{ file: 'ui.sf.css', content: sfCss }], [tsFile], {
      enabled: true,
      includeTemplateDescendants: true,
    });
    const flagged = diags.map((d) => d.token);
    expect(flagged).toContain('.dead-nested-cls');
    expect(flagged).toContain('.dead-utility-cls');
    // Partial prefix selectors ending with `-` or `_` are NOT static classes
    expect(flagged).toContain('.member-tone-');
    expect(flagged).toContain('.icon_');
    // Static classes preceding (and following) template interpolations ARE retained
    expect(flagged).not.toContain('.ctl');
    expect(flagged).not.toContain('.shape');
    expect(flagged).not.toContain('.selectButtonLabel');
    expect(flagged).not.toContain('.ltrPath');
    expect(flagged).not.toContain('.radio');
    expect(flagged).not.toContain('.on');
    expect(flagged).not.toContain('.doubleQuoteLabel');
    expect(flagged).not.toContain('.dqBranch');
    expect(flagged).not.toContain('.panelAfter');
    expect(flagged).not.toContain('.activeBefore');
    expect(flagged).not.toContain('.member-tone-method');
    expect(flagged).not.toContain('.icon_save');
    expect(flagged).not.toContain('.diff-inline-del');
  });

  it('#164.3: starfall types --check, starfall build --check, and writeStrictStarfallTypesIfChanged normalize CRLF vs LF', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-164-crlf-'));
    try {
      const sfSource = '@template crlf-card { padding: 12px; color: $color.fg; }\n';
      fs.writeFileSync(path.join(tmp, 'styles.sf.css'), sfSource, 'utf8');
      fs.writeFileSync(path.join(tmp, 'index.html'), '<div data-sf="crlf-card">Hi</div>\n');
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            content: ['index.html'],
            out: 'dist/app.css',
            types: 'src/starfall-types.d.ts',
            sourceMap: true,
          },
          null,
          2
        ),
        'utf8'
      );

      // Build artifacts (emitted as LF)
      expect(captureConsole(() => runCli(['build'], tmp)).result).toBe(0);

      // Convert generated CSS, source map, and .d.ts to CRLF (simulating Windows git core.autocrlf=true checkout)
      for (const rel of ['dist/app.css', 'dist/app.css.map', 'src/starfall-types.d.ts']) {
        const abs = path.join(tmp, rel);
        const lf = fs.readFileSync(abs, 'utf8');
        fs.writeFileSync(abs, lf.replace(/\n/g, '\r\n'), 'utf8');
      }

      // Both `starfall types --check` and `starfall build --check` must pass with CRLF on disk
      const typesCheck = captureConsole(() => runCli(['types', '--check', '--json'], tmp));
      expect(typesCheck.result).toBe(0);
      expect((JSON.parse(typesCheck.out) as { ok: boolean }).ok).toBe(true);

      const buildCheck = captureConsole(() => runCli(['build', '--check', '--json'], tmp));
      expect(buildCheck.result).toBe(0);
      expect((JSON.parse(buildCheck.out) as { ok: boolean }).ok).toBe(true);

      // `writeStrictStarfallTypesIfChanged` must not rewrite CRLF file when normalized content matches
      const dtsPath = path.join(tmp, 'src/starfall-types.d.ts');
      writeStrictStarfallTypesIfChanged(tmp, 'src/starfall-types.d.ts', parseStarfall(sfSource));
      expect(fs.readFileSync(dtsPath, 'utf8')).toContain('\r\n');

      // Real semantic drift still fails both `--check` commands
      fs.writeFileSync(
        path.join(tmp, 'styles.sf.css'),
        `${sfSource}@template added-pill { padding: 4px; }\n`,
        'utf8'
      );
      expect(captureConsole(() => runCli(['types', '--check'], tmp)).result).toBe(1);
      expect(captureConsole(() => runCli(['build', '--check'], tmp)).result).toBe(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#164.4: starfall audit --budget audits root config.out alongside config.entries without duplicating entries', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-164-budget-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'styles.sf.css'),
        `
@template panel-card { padding: 12px; color: $color.fg; }
@template settings-card { padding: 16px; color: $color.fg; }
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'panel.html'), '<div data-sf="panel-card">P</div>\n');
      fs.writeFileSync(path.join(tmp, 'settings.html'), '<div data-sf="settings-card">S</div>\n');
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            content: ['panel.html', 'settings.html'],
            out: 'dist/master.css',
            includeReset: false,
            includeTheme: false,
            budget: { maxRules: 5 },
            entries: [
              {
                name: 'panel',
                content: ['panel.html'],
                out: 'dist/panel.css',
                budget: { maxRules: 2 },
              },
              {
                name: 'settings',
                content: ['settings.html'],
                out: 'dist/settings.css',
                budget: { maxRules: 2 },
              },
            ],
          },
          null,
          2
        ),
        'utf8'
      );

      // Both root `budget` (2 rules) AND `budgetEntries` (1 rule each) are audited and pass
      const passRes = captureConsole(() => runCli(['audit', '--budget', '--json'], tmp));
      expect(passRes.result).toBe(0);
      const passJson = JSON.parse(passRes.out) as {
        ok: boolean;
        budget?: { ok: boolean; ruleCount: number };
        budgetEntries?: Array<{ out: string; budget: { ok: boolean; ruleCount: number } }>;
      };
      expect(passJson.ok).toBe(true);
      expect(passJson.budget?.ok).toBe(true);
      expect(passJson.budget?.ruleCount).toBe(2);
      expect(passJson.budgetEntries).toHaveLength(2);
      expect(passJson.budgetEntries?.[0].budget.ruleCount).toBe(1);
      expect(passJson.budgetEntries?.[1].budget.ruleCount).toBe(1);

      // Tightening root `budget.maxRules` to 1 fails ONLY root master bundle (2 > 1) while split entries pass
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            content: ['panel.html', 'settings.html'],
            out: 'dist/master.css',
            includeReset: false,
            includeTheme: false,
            budget: { maxRules: 1 },
            entries: [
              {
                name: 'panel',
                content: ['panel.html'],
                out: 'dist/panel.css',
                budget: { maxRules: 2 },
              },
              {
                name: 'settings',
                content: ['settings.html'],
                out: 'dist/settings.css',
                budget: { maxRules: 2 },
              },
            ],
          },
          null,
          2
        ),
        'utf8'
      );

      const failRes = captureConsole(() => runCli(['audit', '--budget', '--json'], tmp));
      expect(failRes.result).toBe(1);
      const failJson = JSON.parse(failRes.out) as {
        ok: boolean;
        budget?: { ok: boolean };
        budgetEntries?: Array<{ budget: { ok: boolean } }>;
        diagnostics: Array<{ code: string; file?: string }>;
      };
      expect(failJson.ok).toBe(false);
      expect(failJson.budget?.ok).toBe(false);
      expect(failJson.budgetEntries?.every((e) => e.budget.ok)).toBe(true);
      expect(
        failJson.diagnostics.some(
          (d) => d.code === 'SF_BUDGET_EXCEEDED' && d.file === 'dist/master.css'
        )
      ).toBe(true);

      // When `config.out` is already listed inside `config.entries`, do not audit it twice
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify(
          {
            templates: ['styles.sf.css'],
            content: ['panel.html'],
            out: 'dist/panel.css',
            includeReset: false,
            includeTheme: false,
            budget: { maxRules: 5 },
            entries: [
              {
                name: 'panel',
                content: ['panel.html'],
                out: 'dist/panel.css',
                budget: { maxRules: 2 },
              },
            ],
          },
          null,
          2
        ),
        'utf8'
      );

      const dedupRes = captureConsole(() => runCli(['audit', '--budget', '--json'], tmp));
      expect(dedupRes.result).toBe(0);
      const dedupJson = JSON.parse(dedupRes.out) as {
        budget?: unknown;
        budgetEntries?: unknown[];
      };
      expect(dedupJson.budget).toBeUndefined();
      expect(dedupJson.budgetEntries).toHaveLength(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

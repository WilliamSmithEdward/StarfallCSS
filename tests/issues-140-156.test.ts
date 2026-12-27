import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { lintLayoutSafety } from '../src/core/auditor.js';
import { compileStarfall, detectUnexpandedSyntaxInCss } from '../src/core/compiler.js';
import { auditTokenization } from '../src/core/dry-engine.js';
import {
  extractCheckableSpans,
  extractDynamicSfWarnings,
  extractTokensFromContent,
} from '../src/core/extractor.js';
import { formatStarfall } from '../src/core/formatter.js';
import {
  findUnusedStarfallSymbols,
  lintNoInlineStyles,
  lintUnusedCssSelectors,
} from '../src/core/linter.js';
import { parseStarfall } from '../src/core/parser.js';
import {
  generateStrictStarfallTypes,
  inspectStarfallSchema,
  validateStarfallAttribute,
  generateStarfallTypes,
} from '../src/core/typegen.js';
import { sf, sfSlot } from '../src/helper/sf.js';
import { runCli } from '../src/integrations/cli.js';
import { starfallVite } from '../src/integrations/vite.js';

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

describe('Issues #140 through #156', () => {
  it('#140: treats $color.focus (and fallback $color.primary) as consumed when includeFocusReset is enabled', () => {
    const sfWithFocus = `
@theme bridge {
  $color.focus: var(--vscode-focusBorder, #007fd4);
  $color.orphan: #ff00ff;
}
@template panel {
  padding: 8px;
}
`;
    const astWithFocus = parseStarfall(sfWithFocus);
    const withoutReset = findUnusedStarfallSymbols(
      astWithFocus,
      [{ file: 'tokens.sf.css', content: sfWithFocus }],
      ['<div data-sf="panel"></div>'],
      'data-sf'
    );
    expect(withoutReset.unusedTokens.map((t) => t.name)).toContain('color.focus');

    const withReset = findUnusedStarfallSymbols(
      astWithFocus,
      [{ file: 'tokens.sf.css', content: sfWithFocus }],
      ['<div data-sf="panel"></div>'],
      'data-sf',
      { includeFocusReset: true }
    );
    expect(withReset.unusedTokens.map((t) => t.name)).not.toContain('color.focus');
    expect(withReset.unusedTokens.map((t) => t.name)).toContain('color.orphan');

    // When $color.focus is omitted, $color.primary supplies the focus reset fallback
    const sfPrimaryFallback = `
@theme bridge {
  $color.primary: var(--vscode-focusBorder, #007fd4);
}
@template panel { padding: 8px; }
`;
    const astPrimary = parseStarfall(sfPrimaryFallback);
    const primaryRes = findUnusedStarfallSymbols(
      astPrimary,
      [{ file: 'tokens.sf.css', content: sfPrimaryFallback }],
      ['<div data-sf="panel"></div>'],
      'data-sf',
      { includeFocusReset: true }
    );
    expect(primaryRes.unusedTokens.map((t) => t.name)).not.toContain('color.primary');

    // End-to-end CLI check --strict honors includeFocusReset: true with unusedTokens: true
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-140-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          templates: ['app.sf.css'],
          content: ['index.html'],
          includeFocusReset: true,
          lint: { unusedTokens: true },
        }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'app.sf.css'),
        `@theme bridge {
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

  it('#141: warns on overflow: hidden inside scrolling flex-column when flex-shrink: 0 is omitted', () => {
    const src = `
@template my-scroll-card {
  @block layout {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }

  @slot bad-head {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  @slot safe-head {
    flex: 0 0 auto;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
  }

  @slot safe-shrink {
    flex-shrink: 0;
    overflow: hidden;
  }
}

@layer sf.utilities {
  .theme-controls {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  .theme-controls-head {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    min-width: 0;
  }
}
`;
    const ast = parseStarfall(src);
    const diags = lintLayoutSafety(ast, true);
    const clipDiags = diags.filter((d) => d.code === 'SF_FLEX_CLIP_SHRINK');
    expect(clipDiags).toHaveLength(2);
    expect(clipDiags.some((d) => d.token?.includes('@slot bad-head'))).toBe(true);
    expect(clipDiags.some((d) => d.token === '.theme-controls-head')).toBe(true);
    expect(clipDiags.every((d) => d.suggestion === 'flex: 0 0 auto;')).toBe(true);

    // Toggle off independently
    const disabled = lintLayoutSafety(ast, {
      requireFlexShrinkOnClippedColumnItem: false,
      noZeroBasisInAutoFlexColumn: false,
      requireMinHeightOnFlexScroll: false,
      requireMinWidthOnEllipsis: false,
    });
    expect(disabled).toHaveLength(0);
  });

  it('#143: ignores empty-string style resets in noInlineStyles static-values mode while still flagging static values and CSP mode', () => {
    const tsCode = `
el.style.width = "";
el.style.height = '';
el.style.transform = \`\`;
el.style.setProperty("cursor", "");
el.style.width = \`\${px}px\`;
el.style.display = "none";
el.style.fontWeight = "bold";
`;
    const staticMode = lintNoInlineStyles(tsCode, 'resize.ts', {
      enabled: true,
      mode: 'static-values',
    });
    expect(staticMode.map((d) => d.token)).toEqual(['.style.display =', '.style.fontWeight =']);

    // Opting out with ignoreEmptyResets: false flags empty resets again
    const strictResets = lintNoInlineStyles(tsCode, 'resize.ts', {
      enabled: true,
      mode: 'static-values',
      ignoreEmptyResets: false,
    });
    expect(strictResets.length).toBeGreaterThanOrEqual(6);

    // Strict CSP mode ('all') continues flagging empty resets
    const cspMode = lintNoInlineStyles('el.style.width = "";', 'resize.ts', {
      enabled: true,
      mode: 'all',
    });
    expect(cspMode).toHaveLength(1);
    expect(cspMode[0].code).toBe('SF_NO_INLINE_STYLE');
  });

  it('#144: evaluates $tokens/pipes in @keyframes, guards leaked syntax, supports @slot inside @cq/@media, and merges multi-entry Vite dts', () => {
    // 1. @keyframes token & pipe evaluation
    const kfSrc = `
@keyframes pulse-ring {
  0% {
    box-shadow: 0 0 0 1px ($color.primary | alpha(55%));
  }
  70% {
    box-shadow: 0 0 0 8px ($color.primary | alpha(0%));
  }
  100% {
    box-shadow: 0 0 0 1px $color.primary;
  }
}
@template pulse-btn {
  animation: pulse-ring 1.8s ease-out infinite;
}
`;
    const kfOut = compileStarfall(kfSrc);
    expect(kfOut.diagnostics.filter((d) => d.code === 'SF_UNEXPANDED_SYNTAX')).toHaveLength(0);
    expect(kfOut.css).toContain('color-mix(in oklab, var(--sf-color-primary) 55%, transparent)');
    expect(kfOut.css).toContain('0 0 0 1px var(--sf-color-primary)');
    expect(kfOut.css).not.toContain('$color.primary');

    // 2. Post-emit SF_UNEXPANDED_SYNTAX guard catches leaked syntax, ignores valid $var selectors and strings
    const okBoxOut = compileStarfall(
      `
@template ok-box {
  content: "$100";
  background-image: url("data:image/svg+xml,<svg>a|b</svg>");
}
`,
      {
        content: ['<div data-sf="ok-box $x:12px"></div>'],
      }
    );
    expect(okBoxOut.diagnostics.filter((d) => d.code === 'SF_UNEXPANDED_SYNTAX')).toHaveLength(0);

    const leakedDiags: import('../src/core/types.js').StarfallDiagnostic[] = [];
    detectUnexpandedSyntaxInCss(
      `[data-sf~="$var:1"] { content: "$100"; background-image: url("a|b"); }
.broken-kf { box-shadow: 0 0 0 1px ($color.primary | alpha(55%)); border-color: var(--x) | darken(10%); }`,
      leakedDiags,
      'broken.sf.css'
    );
    expect(
      leakedDiags.filter((d) => d.code === 'SF_UNEXPANDED_SYNTAX').length
    ).toBeGreaterThanOrEqual(2);
    expect(leakedDiags.some((d) => d.token === '$color.primary')).toBe(true);
    expect(leakedDiags.some((d) => d.token === '| darken')).toBe(true);
    expect(leakedDiags.some((d) => d.token === '$100')).toBe(false);
    expect(leakedDiags.some((d) => d.token === '$var')).toBe(false);

    // 3. @slot inside @cq(...) and @md / @media compiles to donut @scope in sf.slots after base slots
    const cqSlotOut = compileStarfall(`
@template suite-spread {
  container: suite / inline-size;

  @slot vista {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  @cq(suite < 520px) {
    padding: 8px;

    @slot vista {
      grid-template-columns: 1fr;
    }
  }

  @md {
    @slot vista {
      gap: 24px;
    }
  }
}
`);
    expect(cqSlotOut.diagnostics).toHaveLength(0);
    expect(cqSlotOut.css).not.toContain('@slot vista');
    expect(cqSlotOut.layers.templates).toContain('@container suite (width < 520px)');
    expect(cqSlotOut.layers.slots).toContain('@container suite (width < 520px)');
    expect(cqSlotOut.layers.slots).toContain('@media (min-width: 768px)');
    expect(cqSlotOut.layers.slots).toContain(
      '@scope ([data-sf~="suite-spread"]) to ([data-sf~="suite-spread"])'
    );
    // Responsive @slot rule must appear AFTER base @slot rule inside @layer sf.slots
    const baseIdx = cqSlotOut.layers.slots.indexOf('grid-template-columns: 1fr 1fr;');
    const cqIdx = cqSlotOut.layers.slots.indexOf('@container suite (width < 520px)');
    expect(baseIdx).toBeGreaterThanOrEqual(0);
    expect(cqIdx).toBeGreaterThan(baseIdx);

    // Invalid @slot outside @template emits SF_NESTED_SLOT instead of broken CSS
    const invalidSlot = compileStarfall(`
@layer sf.utilities {
  @media (min-width: 768px) {
    @slot orphan { color: red; }
  }
}
`);
    expect(invalidSlot.diagnostics.some((d) => d.code === 'SF_NESTED_SLOT')).toBe(true);
    expect(invalidSlot.css).not.toContain('@slot orphan');

    // 4. Multi-entry Vite plugin preserves templates from all loaded .sf.css modules in dts
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-vite-144-'));
    try {
      const mainSf = path.join(tmp, 'main.sf.css');
      const subSf = path.join(tmp, 'sub.sf.css');
      fs.writeFileSync(mainSf, '@template main-hero { padding: 16px; }\n', 'utf8');
      fs.writeFileSync(subSf, '@template sub-card { padding: 12px; }\n', 'utf8');
      const plugin = starfallVite({ dts: 'starfall-env.d.ts' });
      plugin.configResolved?.({ root: tmp });
      const mainId = plugin.resolveId?.('./main.sf.css', path.join(tmp, 'index.ts'));
      const subId = plugin.resolveId?.('./sub.sf.css', path.join(tmp, 'sub.ts'));
      expect(mainId).toBeTruthy();
      expect(subId).toBeTruthy();
      plugin.load?.(mainId!);
      plugin.load?.(subId!);
      plugin.buildEnd?.();

      const dtsText = fs.readFileSync(path.join(tmp, 'starfall-env.d.ts'), 'utf8');
      expect(dtsText).toContain("'main-hero'");
      expect(dtsText).toContain("'sub-card'");

      // Optional dtsScope filters which entries contribute to dts
      const scopedPlugin = starfallVite({ dts: 'scoped-env.d.ts', dtsScope: ['main.sf.css'] });
      scopedPlugin.configResolved?.({ root: tmp });
      scopedPlugin.load?.(mainId!);
      scopedPlugin.load?.(subId!);
      scopedPlugin.buildEnd?.();
      const scopedDts = fs.readFileSync(path.join(tmp, 'scoped-env.d.ts'), 'utf8');
      expect(scopedDts).toContain("'main-hero'");
      expect(scopedDts).not.toContain("'sub-card'");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#145: reports subclass block shadowing, dropped @state hooks, and var() fallback contrast notes', () => {
    // 1. Subclass root property shadowed by inherited parent @block
    const shadowed = compileStarfall(`
@import "starfall:ui";
@template showcase-cta extends ui-btn {
  background: $color.primary;
  color: $color.on-brand;
}
`);
    const shadowDiags = shadowed.diagnostics.filter((d) => d.code === 'SF_SUBCLASS_BLOCK_SHADOW');
    expect(shadowDiags.length).toBeGreaterThanOrEqual(2);
    expect(
      shadowDiags.some((d) => d.token === 'background' && d.suggestion === '@block surface')
    ).toBe(true);

    const fixedBlock = compileStarfall(`
@import "starfall:ui";
@template showcase-cta extends ui-btn {
  @block surface {
    @parent;
    background: $color.brand;
    color: $color.on-brand;
  }
}
`);
    expect(
      fixedBlock.diagnostics.filter((d) => d.code === 'SF_SUBCLASS_BLOCK_SHADOW')
    ).toHaveLength(0);

    // 2. Dropped @state hook (including @motion-reduce guard) when @parent; is omitted
    const droppedState = compileStarfall(`
@template base-btn {
  @state hover {
    animation: pulse 1.2s ease infinite;
    @motion-reduce {
      animation: none;
    }
  }
}
@template child-cta extends base-btn {
  @state hover {
    border-color: $color.primary;
  }
}
`);
    const stateDiags = droppedState.diagnostics.filter((d) => d.code === 'SF_DROPPED_STATE_HOOK');
    expect(stateDiags).toHaveLength(1);
    expect(stateDiags[0].message).toContain('@motion-reduce');
    expect(stateDiags[0].message).toContain('animation');
    expect(stateDiags[0].suggestion).toBe('@parent;');

    const preservedState = compileStarfall(`
@template base-btn {
  @state hover {
    animation: pulse 1.2s ease infinite;
    @motion-reduce {
      animation: none;
    }
  }
}
@template child-cta extends base-btn {
  @state hover {
    @parent;
    border-color: $color.primary;
  }
}
`);
    expect(
      preservedState.diagnostics.filter((d) => d.code === 'SF_DROPPED_STATE_HOOK')
    ).toHaveLength(0);

    // 3. var() fallback resolution note in SF_TEMPLATE_CONTRAST
    const varFallbackContrast = compileStarfall(`
@template cta-var {
  background: var(--sf-slide-accent, #3f34c2);
  color: #0b1224;
}
`);
    const contrastDiags = varFallbackContrast.diagnostics.filter(
      (d) => d.code === 'SF_TEMPLATE_CONTRAST'
    );
    expect(contrastDiags.length).toBeGreaterThanOrEqual(1);
    expect(contrastDiags[0].message).toContain('(via var() fallback)');
  });

  it('#146: skips JS/TS ternary conditions, normalizes vendor-prefix order, and exposes ui-btn --sf-btn-radius hook', () => {
    // 1. JS/TS ternary condition literals skipped while consequent & alternate are extracted/validated
    const jsMarkup = `
const html = \`<span data-sf="badge \${cmd.group === 'Copy Syntax' ? 'accent' : cmd.group === 'Live Sub-Apps' ? 'primary' : 'neutral'}"></span>\`;
btn.setAttribute('data-sf', next === 'on' ? 'btn xs accent' : 'btn xs ghost');
el.dataset.sf = 'btn ' + (mode === 'dark' ? 'primary' : 'ghost');
const cls = sf('btn', state === 'copied' && 'accent');
`;
    const tokens = extractTokensFromContent(jsMarkup);
    expect(tokens.has('badge')).toBe(true);
    expect(tokens.has('accent')).toBe(true);
    expect(tokens.has('primary')).toBe(true);
    expect(tokens.has('neutral')).toBe(true);
    expect(tokens.has('ghost')).toBe(true);
    expect(tokens.has('Copy')).toBe(false);
    expect(tokens.has('Syntax')).toBe(false);
    expect(tokens.has('Live')).toBe(false);
    expect(tokens.has('Sub-Apps')).toBe(false);
    expect(tokens.has('on')).toBe(false);
    expect(tokens.has('dark')).toBe(false);
    expect(tokens.has('copied')).toBe(false);

    const spans = extractCheckableSpans(jsMarkup);
    const typegen = generateStarfallTypes(`
@template badge {
  @variant accent { color: $color.accent; }
  @variant primary { color: $color.primary; }
  @variant neutral { color: $color.muted; }
}
@template btn {
  @variant xs { padding: 2px; }
  @variant accent { color: $color.accent; }
  @variant primary { color: $color.primary; }
  @variant ghost { background: transparent; }
}
`);
    for (const sp of spans) {
      const diags = validateStarfallAttribute(sp.attrValue, typegen);
      expect(diags).toHaveLength(0);
    }

    // 2. Vendor-prefixed properties ordered immediately before standard counterparts (formatter + compiler)
    const reversedVendor = `@template glass-chip {
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  background-clip: text;
  -webkit-background-clip: text;
}
`;
    const formatted = formatStarfall(reversedVendor, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatted.output.indexOf('-webkit-backdrop-filter')).toBeLessThan(
      formatted.output.indexOf('backdrop-filter: blur(14px);')
    );
    expect(formatted.output.indexOf('-webkit-background-clip')).toBeLessThan(
      formatted.output.indexOf('background-clip: text;')
    );
    // Formatting is idempotent
    expect(formatStarfall(formatted.output, { verifySafety: true }).changed).toBe(false);

    const compiledVendor = compileStarfall(reversedVendor);
    expect(compiledVendor.css.indexOf('-webkit-backdrop-filter')).toBeLessThan(
      compiledVendor.css.indexOf('backdrop-filter: blur(14px);')
    );
    expect(compiledVendor.css.indexOf('-webkit-background-clip')).toBeLessThan(
      compiledVendor.css.indexOf('background-clip: text;')
    );

    // 3. ui-btn radius hook (--sf-btn-radius) customizes all sizes with zero clobber warnings
    const hookedBtn = compileStarfall(`
@import "starfall:ui";
@template sharp-btn extends ui-btn {
  @block layout {
    @parent;
    --sf-btn-radius: 2px;
  }
}
`);
    expect(
      hookedBtn.diagnostics.filter((d) => d.code === 'SF_INHERITED_VARIANT_CLOBBER')
    ).toHaveLength(0);
    expect(hookedBtn.css).toContain('--sf-btn-radius: 2px;');
    expect(hookedBtn.css).toContain('border-radius: var(--sf-btn-radius, var(--sf-radius-md));');
  });

  it('#147: inherits enclosing @variant color (including @include macros) for nested pseudo-rules in SF_TEMPLATE_CONTRAST', () => {
    const src = `
@theme bridge {
  $color.brand: var(--vscode-button-background, #007acc);
  $color.brand-hover: var(--vscode-button-hoverBackground, #0062a3);
  $color.on-brand: var(--vscode-button-foreground, #ffffff);
  $color.secondary: var(--vscode-button-secondaryBackground, #e0e0e0);
  $color.on-secondary: var(--vscode-button-secondaryForeground, #1b1b1f);
  $color.button-border: var(--vscode-contrastBorder, transparent);
}

@macro xl-btn-primary-rules() {
  border-color: $color.button-border;
  background: $color.brand;
  color: $color.on-brand;
}

@template xl-btn {
  @block surface {
    background: $color.secondary;
    color: $color.on-secondary;
  }

  @variant primary {
    @include xl-btn-primary-rules();

    &:hover:not(:disabled) {
      background: $color.brand-hover;
      color: $color.on-brand;
    }

    &:active:not(:disabled) {
      background: $color.brand-hover | darken(12%);
    }
  }
}
`;
    const res = compileStarfall(src, {
      includeDefaultDarkTheme: false,
      contrastThemes: {
        'Light+': {
          '--vscode-editor-background': '#ffffff',
          '--vscode-button-background': '#007acc',
          '--vscode-button-hoverBackground': '#0062a3',
          '--vscode-button-foreground': '#ffffff',
          '--vscode-button-secondaryBackground': '#e5e5e5',
          '--vscode-button-secondaryForeground': '#1b1b1f',
        },
      },
    });
    expect(res.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toHaveLength(0);
  });

  it('#148: unusedCssSelectors tracks ternary/array className, multi-token dynamic prefixes/suffixes, and factory ID objects', () => {
    const sfFile = `
@layer sf.utilities {
  .outline-twisty { display: inline-flex; }
  .outline-twisty-empty { opacity: 0; }
  .modal-button { padding: 6px; }
  .member-tone-method { color: #38bdf8; }
  .tests-passed { color: #16a34a; }
  .diff-inline-del { background: #fecaca; }
  #settings-backdrop { position: fixed; }
  #settings-card { max-width: 480px; }
  #custom-root { display: grid; }
  .truly-dead-selector { color: red; }
}
`;
    const tsFile = `
el.className = isEmpty ? "outline-twisty outline-twisty-empty" : "outline-twisty";
btn.className = [extra, "modal-button", variant].filter(Boolean).join(" ");
icon.className = \`codicon codicon-symbol member-tone-\${tone}\`;
badge.className = \`tests-glyph tests-\${outcome}\`;
appendInlineSegments(el, segs, \`\${prefix}-inline-del\`);
openModal({ backdropId: "settings-backdrop", cardId: "settings-card", rootTarget: "custom-root" });
`;
    const diags = lintUnusedCssSelectors(
      [{ file: 'workbench.sf.css', content: sfFile }],
      [tsFile],
      { enabled: true, idPropertyNames: ['rootTarget'] }
    );
    expect(diags.map((d) => d.token)).toEqual(['.truly-dead-selector']);
  });

  it('#149: warnDynamicSf and extractor recognize TypeScript generic type arguments on sf/sfSlot/sf.template/sf.slot', () => {
    const tsCode = `
el.dataset.sf = sfSlot<"xl-panel-bar">("@action");
btn.dataset.sf = sf<"xl-btn">("xl-btn", "primary");
row.dataset.sf = sf.template<"xl-row">("xl-row", "selected");
icon.dataset.sf = sf.slot<"xl-panel-bar">("@icon");
badge.setAttribute('data-sf', sfSlot<Pick<Map, 'a'>>("@badge"));
bad.dataset.sf = dynamicHelper(kind);
`;
    const warnings = extractDynamicSfWarnings(tsCode, 'panel.ts');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].token).toContain('dynamicHelper');

    const extracted = extractTokensFromContent(tsCode);
    expect(extracted.has('@action')).toBe(true);
    expect(extracted.has('xl-btn')).toBe(true);
    expect(extracted.has('primary')).toBe(true);
    expect(extracted.has('xl-row')).toBe(true);
    expect(extracted.has('@icon')).toBe(true);
    expect(extracted.has('@badge')).toBe(true);
  });

  it('#150: connects generated starfall types to starfallcss/helper via module augmentation and runtime sf.template/sf.slot/sfSlot', () => {
    // Runtime checks
    expect(sf.template('xl-btn', 'primary', false, 'sm', undefined)).toBe('xl-btn primary sm');
    expect(sf.slot('xl-panel-bar', '@action')).toBe('@action');
    expect(sf.slot<'xl-panel-bar'>('@action')).toBe('@action');
    expect(sfSlot('xl-panel-bar', '@action')).toBe('@action');
    expect(sfSlot<'xl-panel-bar'>('@action')).toBe('@action');

    const attrs = new Map<string, string>();
    const fakeEl = {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      removeAttribute: (k: string) => void attrs.delete(k),
    } as unknown as Element;
    expect(sf.set(fakeEl, 'xl-btn', 'primary')).toBe('xl-btn primary');
    expect(attrs.get('data-sf')).toBe('xl-btn primary');
    sf.state(fakeEl, 'xl-btn', 'busy', true);
    expect(attrs.get('aria-busy')).toBe('true');
    sf.state(fakeEl, 'xl-btn', 'busy', false);
    expect(attrs.has('aria-busy')).toBe(false);

    // Module augmentation generation + opt-out flag
    const sfSrc = `
@template xl-btn {
  @variant primary { background: $color.brand; }
  @variant ghost { background: transparent; }
  @state busy { cursor: progress; }
}
@template xl-panel-bar {
  @slot @action { display: flex; }
}
`;
    const withAugment = generateStrictStarfallTypes(sfSrc);
    expect(withAugment.dts).toContain("declare module 'starfallcss/helper'");
    expect(withAugment.dts).toContain('interface SfHelperRegistry');

    const withoutAugment = generateStrictStarfallTypes(sfSrc, { augmentHelper: false });
    expect(withoutAugment.dts).not.toContain("declare module 'starfallcss/helper'");

    // Real TypeScript compiler check verifying augmented starfallcss/helper catches typos!
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-150-'));
    try {
      const helperSrcPath = path.resolve(process.cwd(), 'src/helper/sf.ts');
      const typesPath = path.join(tmp, 'starfall-types.d.ts');
      const okFile = path.join(tmp, 'ok.ts');
      const errFile = path.join(tmp, 'err.ts');
      fs.writeFileSync(typesPath, withAugment.dts, 'utf8');
      fs.writeFileSync(
        okFile,
        `import { sf, sfSlot } from 'starfallcss/helper';
import './starfall-types';
declare const el: Element;
export const a = sf.template('xl-btn', 'primary', 'ghost');
export const b = sf.slot('xl-panel-bar', '@action');
export const c = sf.slot<'xl-panel-bar'>('@action');
export const d = sfSlot<'xl-panel-bar'>('@action');
export const e = sf.set(el, 'xl-btn', 'primary');
sf.state(el, 'xl-btn', 'busy', true);
`,
        'utf8'
      );
      fs.writeFileSync(
        errFile,
        `import { sf, sfSlot } from 'starfallcss/helper';
import './starfall-types';
declare const el: Element;
export const bad1 = sf.template('xl-bnt');
export const bad2 = sf.template('xl-btn', 'nonexistent');
export const bad3 = sf.slot('xl-panel-bar', '@missing');
export const bad4 = sfSlot<'xl-panel-bar'>('@wrong');
sf.state(el, 'xl-btn', 'unknown-state');
`,
        'utf8'
      );

      const prog = ts.createProgram([typesPath, okFile, errFile], {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        paths: {
          'starfallcss/helper': [helperSrcPath],
        },
        types: [],
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
      });
      const okDiags = ts.getPreEmitDiagnostics(prog, prog.getSourceFile(okFile));
      expect(okDiags).toEqual([]);

      const errDiags = ts.getPreEmitDiagnostics(prog, prog.getSourceFile(errFile));
      expect(errDiags.length).toBeGreaterThanOrEqual(5);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }, 15_000);

  it('#151: unusedTokens scans @macro default parameter token references for used macros', () => {
    const sfSrc = `
@theme bridge {
  $color.dropdown-border: var(--vscode-dropdown-border, #3c3c3c);
  $color.dead-macro-token: #123456;
}

@macro my-select($border: $color.dropdown-border) {
  border: 1px solid $border;
}

@macro unused-mac($bg: $color.dead-macro-token) {
  background: $bg;
}

@template my-page {
  & select {
    @include my-select;
  }
}
`;
    const ast = parseStarfall(sfSrc);
    const report = findUnusedStarfallSymbols(
      ast,
      [{ file: 'select.sf.css', content: sfSrc }],
      ['<div data-sf="my-page"></div>']
    );
    expect(report.unusedTokens.map((t) => t.name)).not.toContain('color.dropdown-border');
    expect(report.unusedTokens.map((t) => t.name)).toContain('color.dead-macro-token');
  });

  it('#152: starfall build multi-entry mode forwards entry.safelist and emits/--checks top-level config.types', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-152-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          templates: ['styles.sf.css'],
          types: 'src/starfall-env.d.ts',
          entries: [
            {
              name: 'editor',
              out: 'dist/editor.css',
              content: ['editor.html'],
              treeShakeTemplates: true,
              safelist: ['xlideSpin', 'pinned-badge'],
            },
          ],
        }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmp, 'styles.sf.css'),
        `@keyframes xlideSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@template editor-shell { display: grid; }
@template pinned-badge { padding: 4px; }
@template unused-panel { padding: 12px; }
`,
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'editor.html'), '<div data-sf="editor-shell"></div>', 'utf8');

      // --check fails before build because both editor.css and src/starfall-env.d.ts are missing
      const checkBefore = captureConsole(() => runCli(['build', '--check', '--json'], tmp));
      expect(checkBefore.result).toBe(1);
      const beforeJson = JSON.parse(checkBefore.out) as { staleFiles: string[] };
      expect(beforeJson.staleFiles).toContain('dist/editor.css');
      expect(beforeJson.staleFiles).toContain('src/starfall-env.d.ts');

      // Build writes both entry CSS (with safelist respected) and top-level types
      const built = captureConsole(() => runCli(['build', '--json'], tmp));
      expect(built.result).toBe(0);
      const entryCss = fs.readFileSync(path.join(tmp, 'dist/editor.css'), 'utf8');
      expect(entryCss).toContain('@keyframes xlideSpin');
      expect(entryCss).toContain('[data-sf~="pinned-badge"]');
      expect(entryCss).not.toContain('[data-sf~="unused-panel"]');

      const topDts = fs.readFileSync(path.join(tmp, 'src/starfall-env.d.ts'), 'utf8');
      expect(topDts).toContain("'editor-shell'");
      expect(topDts).toContain("'pinned-badge'");

      // --check passes once artifacts and top-level types match disk
      const checkAfter = captureConsole(() => runCli(['build', '--check', '--json'], tmp));
      expect(checkAfter.result).toBe(0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#153: audit --tokens honors noRawColors.allowFiles, supports --exact-only and --token-categories, and emits category-accurate codes', () => {
    const sfMain = `
@theme {
  $color.brand: #6366f1;
  $space.4: 16px;
  $radius.md: 8px;
  $text.sm: 14px;
}
@template card {
  color: #6366f0;
  padding: 16px;
  border-radius: 8px;
  font-size: 14px;
}
`;
    const sfCanvas = `
@template win32-canvas {
  background: #6366f1;
  padding: 16px;
}
`;
    const ast = parseStarfall([sfMain, sfCanvas]);

    // API exactOnly + categories
    const exactOnly = auditTokenization(ast, [{ file: 'main.sf.css', content: sfMain }], {
      exactOnly: true,
    });
    expect(exactOnly.approximateCount).toBe(0);
    expect(exactOnly.findings.map((f) => f.category).sort()).toEqual(['radius', 'space', 'text']);

    const spaceOnly = auditTokenization(ast, [{ file: 'main.sf.css', content: sfMain }], {
      categories: ['space'],
    });
    expect(spaceOnly.findings).toHaveLength(1);
    expect(spaceOnly.findings[0].category).toBe('space');

    // CLI honors lint.noRawColors.allowFiles, --exact-only, --token-categories, and category-specific diagnostic codes
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-153-'));
    try {
      fs.writeFileSync(
        path.join(tmp, 'starfall.config.json'),
        JSON.stringify({
          templates: ['main.sf.css', 'canvas.sf.css'],
          lint: {
            noRawColors: { enabled: true, allowFiles: ['canvas.sf.css'] },
          },
        }),
        'utf8'
      );
      fs.writeFileSync(path.join(tmp, 'main.sf.css'), sfMain, 'utf8');
      fs.writeFileSync(path.join(tmp, 'canvas.sf.css'), sfCanvas, 'utf8');

      const { result, out } = captureConsole(() =>
        runCli(
          [
            'audit',
            '--tokens',
            '--exact-only',
            '--token-categories',
            'space,radius,text',
            '--json',
          ],
          tmp
        )
      );
      expect(result).toBe(1);
      const parsed = JSON.parse(out) as {
        diagnostics: Array<{ code?: string; file?: string }>;
      };
      expect(parsed.diagnostics.every((d) => d.file === 'main.sf.css')).toBe(true);
      expect(parsed.diagnostics.map((d) => d.code).sort()).toEqual([
        'SF_RAW_RADIUS_TOKEN',
        'SF_RAW_SPACE_TOKEN',
        'SF_RAW_TEXT_TOKEN',
      ]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('#154: supports @require min-height: 0 and general property checks in @interface contracts', () => {
    const sfSrc = `
@interface xlide-dialog-contract {
  @slot header;
  @slot body;
  @require min-height: 0 on @slot body;
  @require overflow-y on @slot body;
  @require display: grid;
}

@template good-dialog implements xlide-dialog-contract {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  @slot header { padding: 8px; }
  @slot body {
    min-height: 0;
    overflow-y: auto;
  }
}

@template bad-dialog implements xlide-dialog-contract {
  display: flex;
  @slot header { padding: 8px; }
  @slot body {
    padding: 12px;
  }
}
`;
    const compiled = compileStarfall(sfSrc);
    expect(compiled.diagnostics.filter((d) => d.code === 'SF_INVALID_INTERFACE_BODY')).toHaveLength(
      0
    );
    const missing = compiled.diagnostics.filter((d) => d.code === 'SF_MISSING_INTERFACE_MEMBER');
    expect(missing.filter((d) => d.message.includes('good-dialog'))).toHaveLength(0);
    expect(missing.filter((d) => d.message.includes('bad-dialog'))).toHaveLength(3);
    expect(missing.some((d) => d.message.includes('"min-height: 0" on @slot "body"'))).toBe(true);
    expect(missing.some((d) => d.message.includes('"overflow-y" on @slot "body"'))).toBe(true);
    expect(missing.some((d) => d.message.includes('"display: grid"'))).toBe(true);

    const schema = inspectStarfallSchema(sfSrc);
    const iface = schema.interfaces?.find((i) => i.name === 'xlide-dialog-contract');
    expect(iface?.requires).toEqual([
      'min-height: 0 on @slot body',
      'overflow-y on @slot body',
      'display: grid',
    ]);
  });

  it('#155: supports @contrast-ignore / @contrast-role non-text and contrastIgnoreSelectors without emitting dummy CSS', () => {
    const sfSrc = `
@theme bridge {
  $color.editor-fg: var(--vscode-editor-foreground, #cccccc);
  $color.sync-border: var(--vscode-panel-border, #6b7280);
}

@template sync-page {
  color: $color.editor-fg;
  background: #1e1e1e;

  & .splitter {
    @contrast-ignore;
    cursor: col-resize;
    background: $color.sync-border | alpha(45%);
  }

  & .qual-bar {
    @contrast-role non-text;
    height: 3px;
    background: $color.sync-border | alpha(45%);
  }

  & .status-dot {
    width: 11px;
    height: 11px;
    background: $color.sync-border | alpha(45%);
  }
}
`;
    const formatted = formatStarfall(sfSrc, { verifySafety: true });
    expect(formatted.verified).toBe(true);
    expect(formatted.output).toContain('@contrast-ignore;');
    expect(formatted.output).toContain('@contrast-role non-text;');

    const contrastThemes = {
      'Dark+': {
        '--vscode-editor-background': '#1e1e1e',
        '--vscode-editor-foreground': '#cccccc',
        '--vscode-panel-border': '#6b7280',
      },
    };

    // Without contrastIgnoreSelectors, only .status-dot triggers contrast warnings; .splitter & .qual-bar are exempted
    const partial = compileStarfall(sfSrc, {
      includeDefaultDarkTheme: false,
      contrastThemes,
    });
    const partialContrast = partial.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST');
    expect(partialContrast.length).toBeGreaterThanOrEqual(1);
    expect(partialContrast.every((d) => d.message.includes('.status-dot'))).toBe(true);
    expect(partial.css).not.toContain('contrast-ignore');
    expect(partial.css).not.toContain('contrast-role');

    // With contrastIgnoreSelectors: ['.status-dot'], all three pass cleanly
    const clean = compileStarfall(sfSrc, {
      includeDefaultDarkTheme: false,
      contrastThemes,
      contrastIgnoreSelectors: ['.status-dot'],
    });
    expect(clean.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toHaveLength(0);
  });

  it('#156: tree-shakes unused inherited stdlib variants and passes WCAG AA for ui-btn across Dark+, Light+, and High Contrast bridge themes', () => {
    const sfSrc = `
@import "starfall:ui";

@theme bridge {
  $color.bg: var(--vscode-editor-background, #ffffff);
  $color.surface: var(--vscode-editor-background, #ffffff);
  $color.surface-2: var(--vscode-sideBar-background, #f3f3f3);
  $color.fg: var(--vscode-editor-foreground, #333333);
  $color.muted: var(--vscode-descriptionForeground, #595959);
  $color.border: var(--vscode-panel-border, #d4d4d4);
  $color.border-strong: var(--vscode-contrastBorder, #bdbdbd);
  $color.primary: var(--vscode-button-background, #0066b8);
  $color.brand: var(--vscode-button-background, #0066b8);
  $color.on-brand: var(--vscode-button-foreground, #ffffff);
  $color.danger: var(--vscode-errorForeground, #d32f2f);
}

@template xlide-btn extends ui-btn {
  @block layout {
    @parent;
    --sf-btn-radius: 2px;
  }
}
`;
    const contrastThemes = {
      'Dark+': {
        '--vscode-editor-background': '#1e1e1e',
        '--vscode-sideBar-background': '#252526',
        '--vscode-editor-foreground': '#cccccc',
        '--vscode-descriptionForeground': '#9e9e9e',
        '--vscode-panel-border': '#3c3c3c',
        '--vscode-contrastBorder': '#5a5a5a',
        '--vscode-button-background': '#0e639c',
        '--vscode-button-foreground': '#ffffff',
        '--vscode-errorForeground': '#f14c4c',
      },
      'Light+': {
        '--vscode-editor-background': '#ffffff',
        '--vscode-sideBar-background': '#f3f3f3',
        '--vscode-editor-foreground': '#333333',
        '--vscode-descriptionForeground': '#595959',
        '--vscode-panel-border': '#e5e5e5',
        '--vscode-contrastBorder': '#c8c8c8',
        '--vscode-button-background': '#0066b8',
        '--vscode-button-foreground': '#ffffff',
        '--vscode-errorForeground': '#e51400',
      },
      'High Contrast Dark': {
        '--vscode-editor-background': '#000000',
        '--vscode-sideBar-background': '#000000',
        '--vscode-editor-foreground': '#ffffff',
        '--vscode-descriptionForeground': '#e0e0e0',
        '--vscode-panel-border': '#6fc3df',
        '--vscode-contrastBorder': '#6fc3df',
        '--vscode-button-background': '#005fb8',
        '--vscode-button-foreground': '#ffffff',
        '--vscode-errorForeground': '#f48771',
      },
    };

    const compiled = compileStarfall(sfSrc, {
      includeDefaultDarkTheme: false,
      treeShakeTemplates: true,
      treeShakeStdlib: true,
      contrastThemes,
      content: ['<button data-sf="xlide-btn primary">Save</button>'],
    });

    // 1. Only used variant (`primary`) is emitted; unused inherited variants are pruned
    expect(compiled.layers.variants).toContain('[data-sf~="xlide-btn"][data-sf~="primary"]');
    expect(compiled.layers.variants).not.toContain('[data-sf~="danger"]');
    expect(compiled.layers.variants).not.toContain('[data-sf~="ghost"]');
    expect(compiled.layers.variants).not.toContain('[data-sf~="xs"]');
    expect(compiled.layers.variants).not.toContain('[data-sf~="lg"]');
    expect(compiled.layers.variants).not.toContain('[data-sf~="icon"]');

    // 2. Zero WCAG AA contrast failures across Dark+, Light+, and High Contrast Dark
    expect(compiled.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toHaveLength(0);

    // 3. When danger variant IS used, it derives cleanly from semantic tokens without fixed #f8e8ea hex
    const withDanger = compileStarfall(sfSrc, {
      includeDefaultDarkTheme: false,
      treeShakeTemplates: true,
      contrastThemes,
      content: ['<button data-sf="xlide-btn danger">Delete</button>'],
    });
    expect(withDanger.layers.variants).toContain('[data-sf~="xlide-btn"][data-sf~="danger"]');
    expect(withDanger.layers.variants).not.toContain('#f8e8ea');
    expect(withDanger.diagnostics.filter((d) => d.code === 'SF_TEMPLATE_CONTRAST')).toHaveLength(0);
  });
});

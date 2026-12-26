import { describe, expect, it } from 'vitest';
import { compileStarfall, computeResolvedStyles, parseStarfall } from '../src/index.js';

describe('Issue #132: @include inline source-order expansion', () => {
  it('emits @include macro declarations inline before subsequent caller overrides (including longhands over shorthands)', () => {
    const src = `
@macro input-base {
  background: var(--sf-color-input-bg);
  border: 1px solid var(--sf-color-input-border);
  border-radius: var(--sf-radius-sm);
  font: inherit;
}

@template editor-page {
  & .code-area {
    @include input-base;
    border-color: var(--sf-color-border);
    border-radius: var(--sf-radius-xs);
    font-family: var(--sf-font-mono);
    font-size: 13px;
  }
}
`;
    const result = compileStarfall(src, { includeReset: false, autoMotionReduce: false });
    const css = result.layers.templates;

    // Must emit a single merged rule block rather than a trailing duplicate rule
    const ruleMatches = css.match(/\[data-sf~="editor-page"\] \.code-area\s*\{/g) ?? [];
    expect(ruleMatches).toHaveLength(1);

    const idxBg = css.indexOf('background: var(--sf-color-input-bg);');
    const idxBorder = css.indexOf('border: 1px solid var(--sf-color-input-border);');
    const idxRadiusSm = css.indexOf('border-radius: var(--sf-radius-sm);');
    const idxFontInherit = css.indexOf('font: inherit;');
    const idxBorderColor = css.indexOf('border-color: var(--sf-color-border);');
    const idxRadiusXs = css.indexOf('border-radius: var(--sf-radius-xs);');
    const idxFontMono = css.indexOf('font-family: var(--sf-font-mono);');
    const idxFontSize = css.indexOf('font-size: 13px;');

    expect(idxBg).toBeGreaterThan(-1);
    expect(idxBorder).toBeGreaterThan(idxBg);
    expect(idxRadiusSm).toBeGreaterThan(idxBorder);
    expect(idxFontInherit).toBeGreaterThan(idxRadiusSm);
    expect(idxBorderColor).toBeGreaterThan(idxFontInherit);
    expect(idxRadiusXs).toBeGreaterThan(idxBorderColor);
    expect(idxFontMono).toBeGreaterThan(idxRadiusXs);
    expect(idxFontSize).toBeGreaterThan(idxFontMono);
  });

  it('allows @include macro declarations to override declarations written before @include', () => {
    const src = `
@macro panel-theme {
  background: #111827;
  color: #f9fafb;
}

@template card {
  & .inner {
    background: #ffffff;
    color: #000000;
    @include panel-theme;
    padding: 12px;
  }
}
`;
    const result = compileStarfall(src, { includeReset: false, autoMotionReduce: false });
    const css = result.layers.templates;

    const ruleMatches = css.match(/\[data-sf~="card"\] \.inner\s*\{/g) ?? [];
    expect(ruleMatches).toHaveLength(1);

    const idxWhite = css.indexOf('background: #ffffff;');
    const idxBlack = css.indexOf('color: #000000;');
    const idxDarkBg = css.indexOf('background: #111827;');
    const idxLightFg = css.indexOf('color: #f9fafb;');
    const idxPad = css.indexOf('padding: 12px;');

    expect(idxWhite).toBeGreaterThan(-1);
    expect(idxBlack).toBeGreaterThan(idxWhite);
    expect(idxDarkBg).toBeGreaterThan(idxBlack);
    expect(idxLightFg).toBeGreaterThan(idxDarkBg);
    expect(idxPad).toBeGreaterThan(idxLightFg);
  });

  it('keeps nested rules, @rtl, and @media inside @macro emitting cleanly in source order', () => {
    const src = `
@macro interactive-field {
  border: 1px solid #cbd5e1;
  padding-inline-start: 10px;
  &:hover {
    border-color: #64748b;
  }
  @rtl {
    text-align: right;
  }
  @media (max-width: 640px) {
    font-size: 16px;
  }
}

@template form-box {
  & .field {
    @include interactive-field;
    border-color: #2563eb;
    &:hover {
      border-color: #1d4ed8;
    }
    @media (max-width: 640px) {
      font-size: 14px;
    }
  }
}
`;
    const result = compileStarfall(src, {
      includeReset: false,
      autoMotionReduce: false,
      rtlSelector: 'dir-pseudo',
    });
    const css = result.layers.templates;

    // Flat base rule is merged with caller override after macro border shorthand
    const baseRuleMatches = css.match(/\[data-sf~="form-box"\] \.field\s*\{/g) ?? [];
    // One base rule + two inside @media blocks
    expect(baseRuleMatches).toHaveLength(3);
    expect(css.indexOf('border: 1px solid #cbd5e1;')).toBeLessThan(
      css.indexOf('border-color: #2563eb;')
    );

    // Nested &:hover from macro emits before caller &:hover override
    const idxMacroHover = css.indexOf('border-color: #64748b;');
    const idxCallerHover = css.indexOf('border-color: #1d4ed8;');
    expect(idxMacroHover).toBeGreaterThan(-1);
    expect(idxCallerHover).toBeGreaterThan(idxMacroHover);

    // @rtl block from macro emits cleanly
    expect(css).toContain('[data-sf~="form-box"] .field:dir(rtl)');
    expect(css).toContain('text-align: right;');

    // @media block from macro emits before caller @media override
    const idxMacroMedia = css.indexOf('font-size: 16px;');
    const idxCallerMedia = css.indexOf('font-size: 14px;');
    expect(idxMacroMedia).toBeGreaterThan(-1);
    expect(idxCallerMedia).toBeGreaterThan(idxMacroMedia);
  });

  it('preserves exact source order across multiple, repeated parameterized, and nested @include calls', () => {
    const src = `
@macro reset-font {
  font: inherit;
}

@macro input-chrome {
  @include reset-font;
  border: 1px solid #d1d5db;
  border-radius: 6px;
}

@macro pad-side($side, $val) {
  padding-#{$side}: $val;
}

@macro accent-border {
  border-color: #3b82f6;
}

@template toolbar {
  & .search {
    @include input-chrome;
    @include pad-side(left, 8px);
    @include pad-side(right, 12px);
    @include accent-border;
    border-radius: 3px;
    font-family: monospace;
  }
}
`;
    const result = compileStarfall(src, { includeReset: false, autoMotionReduce: false });
    const css = result.layers.templates;

    const ruleMatches = css.match(/\[data-sf~="toolbar"\] \.search\s*\{/g) ?? [];
    expect(ruleMatches).toHaveLength(1);

    const orderedSnippets = [
      'font: inherit;',
      'border: 1px solid #d1d5db;',
      'border-radius: 6px;',
      'padding-left: 8px;',
      'padding-right: 12px;',
      'border-color: #3b82f6;',
      'border-radius: 3px;',
      'font-family: monospace;',
    ];

    let prev = -1;
    for (const snippet of orderedSnippets) {
      const idx = css.indexOf(snippet);
      expect(idx, `expected "${snippet}" after index ${prev}`).toBeGreaterThan(prev);
      prev = idx;
    }
  });

  it('expands @include inline in source order inside @slot, @variant, @state, and @layer blocks', () => {
    const src = `
@macro base-pill {
  border-radius: 999px;
  font: inherit;
}

@template chip {
  @include base-pill;
  font-weight: 600;

  @slot label {
    @include base-pill;
    font-size: 12px;
  }

  @variant compact {
    @include base-pill;
    border-radius: 4px;
  }

  @state active {
    @include base-pill;
    font-weight: 700;
  }
}

@layer sf.utilities {
  .custom-chip {
    @include base-pill;
    border-radius: 2px;
  }
}
`;
    const result = compileStarfall(src, { includeReset: false, autoMotionReduce: false });

    expect(result.layers.templates.indexOf('font: inherit;')).toBeLessThan(
      result.layers.templates.indexOf('font-weight: 600;')
    );
    expect(result.layers.slots.indexOf('font: inherit;')).toBeLessThan(
      result.layers.slots.indexOf('font-size: 12px;')
    );
    expect(result.layers.variants.indexOf('border-radius: 999px;')).toBeLessThan(
      result.layers.variants.indexOf('border-radius: 4px;')
    );
    expect(result.layers.templates.indexOf('font-weight: 700;')).toBeGreaterThan(
      result.layers.templates.lastIndexOf('font: inherit;')
    );
    expect(result.layers.utilities).toContain('.custom-chip');
    expect(result.layers.utilities.indexOf('border-radius: 999px;')).toBeLessThan(
      result.layers.utilities.indexOf('border-radius: 2px;')
    );
  });

  it('resolves @include overrides and diamond macro reuse accurately in computeResolvedStyles', () => {
    const src = `
@macro shared-font {
  font-size: 14px;
}

@macro m-a {
  @include shared-font;
  color: #111111;
}

@macro m-b {
  @include shared-font;
  border-radius: 8px;
}

@template box {
  @include m-a;
  @include m-b;
  border-radius: 4px;
}
`;
    const ast = parseStarfall(src, { file: 'box.sf.css' });
    const computed = computeResolvedStyles('box', ast);
    const byProp = new Map(computed.properties.map((p) => [p.property, p.value]));

    expect(byProp.get('font-size')).toBe('14px');
    expect(byProp.get('color')).toBe('#111111');
    expect(byProp.get('border-radius')).toBe('4px');
  });
});

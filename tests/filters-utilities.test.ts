import { describe, expect, it } from 'vitest';
import { evaluateValueExpression } from '../src/core/filters.js';
import { resolveUtilityToken } from '../src/core/utilities.js';

describe('Twig-Style Pipe Filters', () => {
  it('evaluates alpha, lighten, darken, mix, scale, and fallback filters', () => {
    expect(evaluateValueExpression('$color.primary | alpha(20%)')).toBe(
      'color-mix(in oklab, var(--sf-color-primary) 20%, transparent)'
    );
    expect(evaluateValueExpression('$color.primary | lighten(12%)')).toBe(
      'color-mix(in oklab, var(--sf-color-primary), white 12%)'
    );
    expect(evaluateValueExpression('$color.primary | darken(8%)')).toBe(
      'color-mix(in oklab, var(--sf-color-primary), black 8%)'
    );
    expect(evaluateValueExpression('$color.primary | mix($color.accent, 40%)')).toBe(
      'color-mix(in oklab, var(--sf-color-primary), var(--sf-color-accent) 40%)'
    );
    expect(evaluateValueExpression('$space.4 | scale(1.5)')).toBe(
      'calc(var(--sf-space-4) * 1.5)'
    );
    expect(evaluateValueExpression('$custom.brand | fallback(#6366f1)')).toBe(
      'var(--sf-custom-brand, #6366f1)'
    );
  });

  it('chains multiple pipe filters left-to-right', () => {
    expect(evaluateValueExpression('$color.primary | lighten(10%) | alpha(25%)')).toBe(
      'color-mix(in oklab, color-mix(in oklab, var(--sf-color-primary), white 10%) 25%, transparent)'
    );
  });

  it('handles compound CSS shorthand prefixes and parenthesized pipe groups', () => {
    expect(evaluateValueExpression('1px solid $color.primary | alpha(30%)')).toBe(
      '1px solid color-mix(in oklab, var(--sf-color-primary) 30%, transparent)'
    );
    expect(
      evaluateValueExpression('0 0 $size ($color | alpha(35%))', {
        size: '24px',
        color: '$color.accent',
      })
    ).toBe('0 0 24px color-mix(in oklab, var(--sf-color-accent) 35%, transparent)');
  });

  it('resolves dynamic lookup functions like $space(pad) and $radius(r)', () => {
    expect(evaluateValueExpression('$space(pad)', { pad: '6' })).toBe('var(--sf-space-6)');
    expect(evaluateValueExpression('$space(pad)', { pad: '28px' })).toBe('28px');
    expect(evaluateValueExpression('$radius(r)', { r: 'xl' })).toBe('var(--sf-radius-xl)');
  });
});

describe('Inline Utility Resolver', () => {
  it('resolves natural layout, spacing, color/opacity, and typography tokens', () => {
    expect(resolveUtilityToken('middle')?.declarations).toEqual([
      ['align-items', 'center'],
      ['justify-content', 'center'],
    ]);
    expect(resolveUtilityToken('pad:6')?.declarations).toEqual([
      ['padding', 'var(--sf-space-6)'],
    ]);
    expect(resolveUtilityToken('p-4')?.declarations).toEqual([
      ['padding', 'var(--sf-space-4)'],
    ]);
    expect(resolveUtilityToken('bg:primary/15')?.declarations).toEqual([
      ['background', 'color-mix(in oklab, var(--sf-color-primary) 15%, transparent)'],
    ]);
    expect(resolveUtilityToken('w:1/2')?.declarations).toEqual([['width', '50%']]);
    expect(resolveUtilityToken('text:xl')?.declarations).toEqual([
      ['font-size', 'var(--sf-text-xl)'],
      ['line-height', '1.75rem'],
    ]);
    expect(resolveUtilityToken('text:muted')?.declarations).toEqual([
      ['color', 'var(--sf-color-muted)'],
    ]);
  });

  it('routes modifiers to states and overrides cascade layers accurately', () => {
    const base = resolveUtilityToken('pad:6');
    expect(base?.layer).toBe('utilities');

    const hoverUtil = resolveUtilityToken('hover:bg:primary');
    expect(hoverUtil?.layer).toBe('states');
    expect(hoverUtil?.pseudoSuffix).toBe(':hover');

    const mediaUtil = resolveUtilityToken('@md:cols:3');
    expect(mediaUtil?.layer).toBe('states');
    expect(mediaUtil?.mediaQuery).toBe('(min-width: 768px)');

    const busyUtil = resolveUtilityToken('busy:opacity:50');
    expect(busyUtil?.layer).toBe('states');
    expect(busyUtil?.pseudoSuffix).toBe('[aria-busy="true"]');
    expect(busyUtil?.declarations).toEqual([['opacity', '0.5']]);

    const overrideUtil = resolveUtilityToken('!pad:0');
    expect(overrideUtil?.layer).toBe('overrides');
    expect(overrideUtil?.declarations).toEqual([['padding', '0px']]);
  });

  it('supports inline CSS custom properties and arbitrary property brackets', () => {
    expect(resolveUtilityToken('--progress:73%')?.declarations).toEqual([
      ['--progress', '73%'],
    ]);
    expect(resolveUtilityToken('$hue:240')?.declarations).toEqual([
      ['--sf-hue', '240'],
    ]);
    expect(resolveUtilityToken('[grid-template-columns:1fr_2fr]')?.declarations).toEqual([
      ['grid-template-columns', '1fr 2fr'],
    ]);
  });
});

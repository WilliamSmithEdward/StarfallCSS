import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { fromTailwind } from '../src/core/converter.js';
import { expandGroupedTokens, isGroupedModifierToken } from '../src/core/extractor.js';
import { evaluateValueExpression } from '../src/core/filters.js';
import { levenshtein, suggestClosest } from '../src/core/theme.js';
import { resolveUtilityToken, suggestUtilityFix } from '../src/core/utilities.js';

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

  it('evaluates fluid() clamp slopes, elevation(), glow(), and important pipe filters', () => {
    expect(evaluateValueExpression('1rem | fluid(2.5rem)')).toBe(
      'clamp(1rem, 0.413rem + 2.609vw, 2.5rem)'
    );
    expect(evaluateValueExpression('$text.lg | fluid($text.4xl)')).toBe(
      'clamp(var(--sf-text-lg), 0.685rem + 1.957vw, var(--sf-text-4xl))'
    );
    expect(evaluateValueExpression('$color.primary | glow(32px, 40%)')).toBe(
      '0 0 32px -4px color-mix(in oklab, var(--sf-color-primary) 40%, transparent)'
    );
    expect(evaluateValueExpression('$color.primary | elevation(lg)')).toContain(
      '0 18px 40px -10px color-mix(in oklab, var(--sf-color-primary) 32%'
    );
    expect(evaluateValueExpression('flex | important')).toBe('flex !important');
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

  it('supports inline CSS custom properties, fluid utilities, and ignores @slot role tokens', () => {
    expect(resolveUtilityToken('--progress:73%')?.declarations).toEqual([
      ['--progress', '73%'],
    ]);
    expect(resolveUtilityToken('$hue:240')?.declarations).toEqual([
      ['--sf-hue', '240'],
    ]);
    expect(resolveUtilityToken('[grid-template-columns:1fr_2fr]')?.declarations).toEqual([
      ['grid-template-columns', '1fr 2fr'],
    ]);
    expect(resolveUtilityToken('fluid-text:lg:4xl')?.declarations[0][1]).toBe(
      'clamp(var(--sf-text-lg), 0.685rem + 1.957vw, var(--sf-text-4xl))'
    );
    expect(resolveUtilityToken('@item')).toBeNull();
    expect(resolveUtilityToken('@chevron')).toBeNull();
  });

  it('compiles grouped modifiers, human-first shorthands (auto-grid, stagger, divide-y, circle, hstack), and starfall:ui compound templates', () => {
    const sfCss = `
      @import "starfall:ui";

      @template bento-grid {
        @apply auto-grid:200px fluid-gap:3:6 stagger:75ms hover:(border:primary/60 shadow:lg);
      }
    `;
    const html = `
      <div data-sf="bento-grid | @md:(pad:8 radius:2xl) hover:(lift ring:accent)">
        <details data-sf="ui-accordion" open>
          <summary data-sf="@trigger">Title <span data-sf="@chevron">v</span></summary>
          <div data-sf="@panel | truncate:2">Accordion body</div>
        </details>
        <div data-sf="ui-alert success"><span data-sf="@icon">ok</span><p data-sf="@body">Live</p></div>
        <div data-sf="col divide-y"><span data-sf="hstack gap:2"><i data-sf="ui-avatar sm">A</i>Row 1</span><span>Row 2</span></div>
      </div>
    `;

    const compiled = compileStarfall(sfCss, { content: [html] });
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).toContain('repeat(auto-fit, minmax(min(100%, 200px), 1fr))');
    expect(compiled.layers.templates).toContain('--sf-stagger: 75ms;');
    expect(compiled.layers.templates).toContain('> :nth-child(2)');
    expect(compiled.layers.templates).toContain('[data-sf~="ui-accordion"]');
    expect(compiled.layers.slots).toContain('summary, [data-sf~="@summary"]');
    expect(compiled.layers.variants).toContain('[data-sf~="ui-alert"]');
    expect(compiled.layers.states).toContain('[data-sf*="@md:(pad:8 radius:2xl)"]');
    expect(compiled.layers.states).toContain('[data-sf*="hover:(lift ring:accent)"]:hover');
    expect(compiled.layers.utilities).toContain('> :where(* + *)');
    expect(compiled.layers.utilities).toContain('-webkit-line-clamp: 2;');
  });

  it('supports drop-shadow pipe filter, pipe-filter typo diagnostics, space-y, border:2, and ring:4', () => {
    expect(evaluateValueExpression('$color.accent | drop-shadow(10px, 40%)')).toBe(
      'drop-shadow(0 0 10px color-mix(in oklab, var(--sf-color-accent) 40%, transparent))'
    );

    const typoResult = compileStarfall(`
      @template bad-pipe {
        background: $color.primary | alpa(20%);
      }
    `);
    expect(typoResult.diagnostics).toHaveLength(1);
    expect(typoResult.diagnostics[0].message).toContain('Did you mean "alpha"?');

    expect(resolveUtilityToken('border:2')?.declarations).toEqual([
      ['border', '2px solid var(--sf-color-border)'],
    ]);
    expect(resolveUtilityToken('ring:4')?.declarations).toEqual([
      ['box-shadow', '0 0 0 4px var(--sf-color-primary)'],
    ]);
    expect(resolveUtilityToken('ring:0')?.declarations).toEqual([['box-shadow', 'none']]);
    expect(resolveUtilityToken('space-y:4')?.extraSelectorRules?.[0]).toEqual({
      suffix: ' > :where(* + *)',
      declarations: [['margin-top', 'var(--sf-space-4)']],
    });
  });

  it('compiles relational :has() modifiers, @starting-style blocks, and zero-JS HTML5 ui-popover, ui-dialog, and ui-switch primitives', () => {
    const compiled = compileStarfall(
      `
        @import "starfall:ui";
        @template choice-card {
          @state has-checked {
            border-color: $color.primary;
          }
        }
      `,
      {
        content: [
          `<label data-sf="choice-card | has-checked:(bg:primary/12 ring:primary)">
             <input type="checkbox" data-sf="ui-switch" />
           </label>
           <div popover data-sf="ui-popover">Tip</div>
           <dialog data-sf="ui-dialog"><div data-sf="@body">Modal</div></dialog>`,
        ],
      }
    );

    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).toContain('[data-sf~="ui-popover"]');
    expect(compiled.layers.templates).toContain('[data-sf~="ui-dialog"]');
    expect(compiled.layers.templates).toContain('[data-sf~="ui-switch"]');
    expect(compiled.layers.templates).toContain('@starting-style');
    expect(compiled.layers.templates).toContain(':has(:is(:checked');
    expect(compiled.layers.states).toContain('[data-sf*="has-checked:(bg:primary/12 ring:primary)"]:has(');
  });

  it('compiles peer-* sibling modifiers, group-open:, @print/@motion-safe media guards, balance/pretty, cover, and subgrid', () => {
    const compiled = compileStarfall('', {
      content: [
        `<div data-sf="group">
           <input data-sf="peer" />
           <p data-sf="hidden peer-invalid:(block animate:fade) group-open:rotate:180 @print:hidden @motion-safe:lift balance tabular-nums subgrid row-span:3 cover">Error</p>
         </div>`,
      ],
    });

    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.states).toContain(':where([data-sf~="peer"]:is(:invalid');
    expect(compiled.layers.states).toContain('~ [data-sf*="peer-invalid:(block animate:fade)"]');
    expect(compiled.layers.states).toContain(':where([data-sf~="group"]:is([open]');
    expect(compiled.layers.states).toContain('@media print');
    expect(compiled.layers.states).toContain('@media (prefers-reduced-motion: no-preference)');
    expect(compiled.layers.utilities).toContain('text-wrap: balance;');
    expect(compiled.layers.utilities).toContain('font-variant-numeric: tabular-nums;');
    expect(compiled.layers.utilities).toContain('grid-template-rows: subgrid;');
    expect(compiled.layers.utilities).toContain('object-fit: cover;');
  });

  it('resolves not-* negated states, directional width:color borders, attached radii, rows/order, leading-minus negatives, and @cq-md:lift', () => {
    const compiled = compileStarfall(
      `
        @template action-item {
          @state not-disabled {
            cursor: pointer;
          }
        }
      `,
      {
        content: [
          `<div data-sf="action-item | border-l:3:accent radius-l:none not-last:border-b not-disabled:hover:lift @cq-md:lift group-hover:lift -mt:2 rows:3 order:first ring:3:accent/40">Row</div>`,
        ],
      }
    );

    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.layers.templates).toContain(
      '[data-sf~="action-item"]:not(:is(:disabled, [aria-disabled="true"], [data-disabled]))'
    );
    expect(compiled.layers.utilities).toContain('border-left: 3px solid var(--sf-color-accent);');
    expect(compiled.layers.utilities).toContain('border-top-left-radius: var(--sf-radius-none);');
    expect(compiled.layers.utilities).toContain('border-bottom-left-radius: var(--sf-radius-none);');
    expect(compiled.layers.utilities).toContain('margin-top: calc(var(--sf-space-2) * -1);');
    expect(compiled.layers.utilities).toContain('grid-template-rows: repeat(3, minmax(0, 1fr));');
    expect(compiled.layers.utilities).toContain('order: -9999;');
    expect(compiled.layers.utilities).toContain(
      'box-shadow: 0 0 0 3px color-mix(in oklab, var(--sf-color-accent) 40%, transparent);'
    );
    expect(compiled.layers.states).toContain('[data-sf~="not-last:border-b"]:not(:last-child)');
    expect(compiled.layers.states).toContain(
      '[data-sf~="not-disabled:hover:lift"]:not(:is(:disabled, [aria-disabled="true"], [data-disabled])):hover'
    );
    expect(compiled.layers.states).toContain('@container (min-width: 480px)');
    expect(compiled.layers.states).toContain(':where([data-sf~="group"]:hover) [data-sf~="group-hover:lift"]');
  });

  it('preserves modifier prefixes, numeric args, and /alpha suffixes in suggestUtilityFix and supports fluid-px / fluid-py', () => {
    expect(suggestUtilityFix('hver:lift')).toBe('hover:lift');
    expect(suggestUtilityFix('@md:colls:4')).toBe('@md:cols:4');
    expect(suggestUtilityFix('padd:8')).toBe('pad:8');
    expect(suggestUtilityFix('raduis:2xl')).toBe('radius:2xl');
    expect(suggestUtilityFix('bg:primry/20')).toBe('bg:primary/20');
    expect(suggestUtilityFix('animate:flaot')).toBe('animate:float');

    expect(resolveUtilityToken('fluid-px:4:12')?.declarations[0][0]).toBe('padding-inline');
    expect(resolveUtilityToken('fluid-px:4:12')?.declarations[0][1]).toContain('clamp(');
    expect(resolveUtilityToken('fluid-py:8:20')?.declarations[0][0]).toBe('padding-block');

    expect(resolveUtilityToken('outline:none')?.declarations).toEqual([['outline', 'none']]);
    expect(resolveUtilityToken('outline:2:primary')?.declarations).toEqual([
      ['outline', '2px solid var(--sf-color-primary)'],
    ]);
    expect(resolveUtilityToken('accent:primary')?.declarations).toEqual([
      ['accent-color', 'var(--sf-color-primary)'],
    ]);
    expect(resolveUtilityToken('caret:accent')?.declarations).toEqual([
      ['caret-color', 'var(--sf-color-accent)'],
    ]);
    expect(resolveUtilityToken('resize:y')?.declarations).toEqual([['resize', 'vertical']]);
    expect(resolveUtilityToken('isolate')?.declarations).toEqual([['isolation', 'isolate']]);
  });

  it('evaluates non-color multi-filter chains for motion choreography, intrinsic autofit grids, bounded geometry, optical filters, and specular bevels', () => {
    // 1. Motion choreography chain: duration -> scale -> spring curve -> delay -> multi-property transition expansion
    const motion = evaluateValueExpression(
      '160ms | scale($speed) | ease(spring) | delay(25ms) | for(transform, opacity, border-color)',
      { speed: '1.25' }
    );
    expect(motion).toBe(
      'transform calc(160ms * 1.25) cubic-bezier(0.22, 1, 0.36, 1) 25ms, opacity calc(160ms * 1.25) cubic-bezier(0.22, 1, 0.36, 1) 25ms, border-color calc(160ms * 1.25) cubic-bezier(0.22, 1, 0.36, 1) 25ms'
    );

    // 2. Intrinsic responsive CSS Grid track pipeline with mobile min(100%, ...) guard
    const tracks = evaluateValueExpression('220px | fluid(280px) | autofit');
    expect(tracks).toBe(
      'repeat(auto-fit, minmax(min(100%, clamp(220px, 12.283rem + 6.522vw, 280px)), 1fr))'
    );

    // 3. Bounded layout math (`div`, `add`, `min`, `max`, `clamp`)
    expect(
      evaluateValueExpression('$panel | scale(1.15) | add(1.5rem) | clamp(16rem, 42vw)', {
        panel: '20rem',
      })
    ).toBe('clamp(16rem, calc(calc(20rem * 1.15) + 1.5rem), 42vw)');
    expect(evaluateValueExpression('24rem | div(3) | max(6rem) | min(100%)')).toBe(
      'min(max(calc(24rem / 3), 6rem), 100%)'
    );

    // 4. Optical backdrop-filter chain
    const glass = evaluateValueExpression(
      '12px | fluid(20px) | blur | saturate(165%) | contrast(104%)'
    );
    expect(glass).toBe(
      'blur(clamp(12px, 0.554rem + 0.87vw, 20px)) saturate(165%) contrast(104%)'
    );

    // 5. Composite specular depth (`elevation` + `bevel` + `ring`)
    const shadow = evaluateValueExpression(
      '$color.primary | elevation(md, 28%) | bevel(white, 10%) | ring($color.primary, 22%)'
    );
    expect(shadow).toContain('inset 0 1px 0 0 color-mix(in oklab, white 10%, transparent)');
    expect(shadow).toContain('0 0 0 1px color-mix(in oklab, var(--sf-color-primary) 22%, transparent)');

    // 6. Accessibility, table, list, whitespace, break, and appearance utilities + Tailwind parity
    expect(resolveUtilityToken('focus:not-sr-only')?.pseudoSuffix).toBe(':focus-visible');
    expect(resolveUtilityToken('border-collapse')?.declarations).toEqual([
      ['border-collapse', 'collapse'],
    ]);
    expect(resolveUtilityToken('table-fixed')?.declarations).toEqual([
      ['table-layout', 'fixed'],
    ]);
    expect(resolveUtilityToken('list-none')?.declarations).toEqual([
      ['list-style-type', 'none'],
    ]);
    expect(resolveUtilityToken('appearance:none')?.declarations).toContainEqual([
      'appearance',
      'none',
    ]);
    expect(resolveUtilityToken('whitespace:nowrap')?.declarations).toEqual([
      ['white-space', 'nowrap'],
    ]);
    expect(resolveUtilityToken('break-words')?.declarations).toEqual([
      ['overflow-wrap', 'break-word'],
    ]);

    const tw = fromTailwind(
      'sr-only focus:not-sr-only border-collapse table-fixed list-none appearance-none break-words whitespace-pre-line'
    );
    expect(tw.unmapped).toEqual([]);
    expect(tw.attribute).toContain('border-collapse');
    expect(tw.attribute).toContain('table-fixed');
    expect(tw.attribute).toContain('focus:not-sr-only');
    expect(tw.attribute).toContain('appearance:none');

    // 7. 2-token order-independent oklab inline gradients, place-center, Tailwind gradient migration, and starfall:ui form kit
    const grad = compileStarfall('@import "starfall:ui";', {
      content: [
        `<div data-sf="place-center from:primary/20 via:secondary/15 to:accent/10">
           <select data-sf="ui-select"><option>Edge</option></select>
           <textarea data-sf="ui-textarea"></textarea>
           <input type="checkbox" data-sf="ui-checkbox" />
           <button data-sf="ui-btn icon xs">+</button>
         </div>`,
      ],
    });
    expect(grad.diagnostics).toHaveLength(0);
    expect(grad.layers.utilities).toContain('place-items: center;');
    expect(grad.layers.utilities).toContain('linear-gradient(in oklab var(--sf-grad-dir, 135deg)');
    expect(grad.layers.utilities).toContain('--sf-grad-stops:');
    expect(grad.layers.templates).toContain('[data-sf~="ui-select"]');
    expect(grad.layers.templates).toContain('[data-sf~="ui-textarea"]');
    expect(grad.layers.templates).toContain('[data-sf~="ui-checkbox"]');
    expect(grad.layers.variants).toContain('[data-sf~="ui-btn"][data-sf~="icon"]');

    const twGrad = fromTailwind(
      'place-items-center bg-gradient-to-r from-indigo-500/20 via-purple-500/15 to-cyan-400/10'
    );
    expect(twGrad.unmapped).toEqual([]);
    expect(twGrad.attribute).toBe(
      'place-center | gradient:to-r from:primary/20 via:secondary/15 to:accent/10'
    );

    // 8. Entrance animations use `backwards` fill-mode so completed entrance animations never freeze hover:lift transforms
    const entranceAndHover = compileStarfall('', {
      content: ['<button data-sf="animate:pop animate:rise hover:lift">Launch</button>'],
    });
    expect(entranceAndHover.layers.utilities).toContain('sf-pop 380ms var(--sf-ease-spring) backwards');
    expect(entranceAndHover.layers.utilities).toContain('sf-rise 520ms var(--sf-ease-out) backwards');
    expect(entranceAndHover.layers.states).toContain(':where([data-sf~="hover:lift"])');
    expect(entranceAndHover.layers.states).toContain('[data-sf~="hover:lift"]:hover');

    // 9. Strict value pools catch & suggest fixes on shadow/glow/overflow/align/pointer/select without false-positive prefix matches
    expect(suggestUtilityFix('shadow:lgg')).toBe('shadow:lg');
    expect(suggestUtilityFix('glow:primry')).toBe('glow:primary');
    expect(suggestUtilityFix('overflow:hiddden')).toBe('overflow:hidden');
    expect(suggestUtilityFix('align:centr')).toBe('align:center');
    expect(suggestUtilityFix('pointer:non')).toBe('pointer:none');
    expect(suggestUtilityFix('select:non')).toBe('select:none');
    // Unrelated suffix with matching prefix must NOT false-positive match at distance 0
    expect(suggestUtilityFix('text:zzzzz')).toBeNull();

    // 10. Strict radius validation, modern CSS colors / hex validation, and Tailwind arbitrary bracket unwrapping
    expect(resolveUtilityToken('radius:2xll')).toBeNull();
    expect(suggestUtilityFix('radius:2xll')).toBe('radius:2xl');
    expect(resolveUtilityToken('radius:14px')?.declarations).toEqual([['border-radius', '14px']]);
    expect(resolveUtilityToken('bg:#zzzzzz')).toBeNull();
    expect(resolveUtilityToken('bg:oklab(0.7_0.1_-0.1)')).not.toBeNull();
    expect(resolveUtilityToken('bg:rgba(0,0,0,0.5)')).not.toBeNull();

    const twArbitrary = fromTailwind(
      'rounded-[14px] backdrop-blur-[12px] opacity-[0.85] duration-[350ms] shadow-2xs first:mt-0 peer-checked:text-cyan-400 print:hidden'
    );
    expect(twArbitrary.unmapped).toEqual([]);
    expect(twArbitrary.attribute).toContain('radius:14px');
    expect(twArbitrary.attribute).toContain('backdrop:12px');
    expect(twArbitrary.attribute).toContain('opacity:0.85');
    expect(twArbitrary.attribute).toContain('duration:350ms');
    expect(twArbitrary.attribute).toContain('shadow:xs');
    expect(twArbitrary.attribute).toContain('first:mt:0');
    expect(twArbitrary.attribute).toContain('peer-checked:text:accent');
    expect(twArbitrary.attribute).toContain('@print:hidden');
  });

  it('guards against mutual parameter recursion and preserves parenthesized pipes inside CSS strings', () => {
    const diagnostics: string[] = [];
    const cyclic = evaluateValueExpression('$a', { a: '$b', b: '$a' }, (m) => diagnostics.push(m));
    expect(cyclic).toBe('var(--sf-a)');

    const selfPipe = evaluateValueExpression(
      '$a',
      { a: '$a | alpha(50%)' },
      (m) => diagnostics.push(m)
    );
    expect(selfPipe).toBe('color-mix(in oklab, var(--sf-a) 50%, transparent)');

    const quotedContent = evaluateValueExpression(
      '"($color.primary | notafilter)"',
      {},
      (m) => diagnostics.push(m)
    );
    expect(quotedContent).toBe('"($color.primary | notafilter)"');
    expect(diagnostics).toHaveLength(0);
  });

  it('converts post-prefix ! important modifiers and negative margins/positions/z-index in fromTailwind', () => {
    const res = fromTailwind('md:!p-8 hover:!bg-red-500 -mt-2 -mx-4 -top-2 -z-10');
    expect(res.unmapped).toEqual([]);
    expect(res.attribute).toContain('!@md:pad:8');
    expect(res.attribute).toContain('!hover:bg:danger');
    expect(res.attribute).toContain('-mt:2');
    expect(res.attribute).toContain('-mx:4');
    expect(res.attribute).toContain('-top:2');
    expect(res.attribute).toContain('-z:10');
  });

  it('combines stacked @media queries with `and` and strictly validates z-index values', () => {
    const stacked = resolveUtilityToken('@md:@motion-safe:animate:rise');
    expect(stacked?.mediaQuery).toBe('(min-width: 768px) and (prefers-reduced-motion: no-preference)');

    const printLg = resolveUtilityToken('@print:@lg:hidden');
    expect(printLg?.mediaQuery).toBe('print and (min-width: 1024px)');

    expect(resolveUtilityToken('z:auto')?.declarations).toEqual([['z-index', 'auto']]);
    expect(resolveUtilityToken('z:-10')?.declarations).toEqual([['z-index', '-10']]);
    expect(resolveUtilityToken('z:hello')).toBeNull();
  });

  it('preserves CSS Color 4 slash syntax inside functional colors and strictly validates utility values', () => {
    expect(resolveUtilityToken('bg:rgb(0_0_0/0.5)')?.declarations).toEqual([
      ['background', 'rgb(0 0 0/0.5)'],
    ]);
    expect(resolveUtilityToken('bg:oklch(0.7_0.15_240/0.4)')?.declarations).toEqual([
      ['background', 'oklch(0.7 0.15 240/0.4)'],
    ]);
    expect(resolveUtilityToken('bg:primary/abc')).toBeNull();

    expect(resolveUtilityToken('leading:relxd')).toBeNull();
    expect(suggestUtilityFix('leading:relxd')).toBe('leading:relaxed');
    expect(resolveUtilityToken('tracking:widr')).toBeNull();
    expect(suggestUtilityFix('tracking:widr')).toBe('tracking:wide');
    expect(resolveUtilityToken('opacity:abc')).toBeNull();
    expect(resolveUtilityToken('scale:abc')).toBeNull();
    expect(resolveUtilityToken('blur:bogus')).toBeNull();
    expect(resolveUtilityToken('duration:abc')).toBeNull();
    expect(resolveUtilityToken('line-clamp:abc')).toBeNull();
    expect(resolveUtilityToken('isolation:bogus')).toBeNull();
  });

  it('guards auto-grid against mobile overflow and strictly validates flex/grid alignment utilities', () => {
    expect(resolveUtilityToken('auto-grid')?.declarations).toContainEqual([
      'grid-template-columns',
      'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
    ]);
    expect(resolveUtilityToken('auto-grid:260px')?.declarations).toContainEqual([
      'grid-template-columns',
      'repeat(auto-fit, minmax(min(100%, 260px), 1fr))',
    ]);

    expect(resolveUtilityToken('justify:betwen')).toBeNull();
    expect(suggestUtilityFix('justify:betwen')).toBe('justify:between');
    expect(resolveUtilityToken('items:centr')).toBeNull();
    expect(suggestUtilityFix('items:centr')).toBe('items:center');
    expect(resolveUtilityToken('fit:covr')).toBeNull();
    expect(suggestUtilityFix('fit:covr')).toBe('fit:cover');
    expect(resolveUtilityToken('order:abc')).toBeNull();
    expect(resolveUtilityToken('span:abc')).toBeNull();
    expect(resolveUtilityToken('grow:abc')).toBeNull();
    expect(resolveUtilityToken('self:auto')?.declarations).toEqual([['align-self', 'auto']]);
    expect(resolveUtilityToken('self:baseline')?.declarations).toEqual([['align-self', 'baseline']]);
  });

<<<<<<< Updated upstream
  it('supports first-class arbitrary escape hatches (key:[val] and [prop:val]) with $token and \\_ expansion across layers while rejecting invalid bare values', () => {
    expect(resolveUtilityToken('w:[calc(100%_-_2rem)]')?.declarations).toEqual([
      ['width', 'calc(100% - 2rem)'],
    ]);
    expect(resolveUtilityToken('cols:[220px_1fr_auto]')?.declarations).toEqual([
      ['grid-template-columns', '220px 1fr auto'],
    ]);
    expect(resolveUtilityToken('top:[calc($space.16_+_4px)]')?.declarations).toEqual([
      ['top', 'calc(var(--sf-space-16) + 4px)'],
    ]);
    expect(resolveUtilityToken('bg:[$color.primary]')?.declarations).toEqual([
      ['background', 'var(--sf-color-primary)'],
    ]);
    expect(resolveUtilityToken('[border-color:$color.primary]')?.declarations).toEqual([
      ['border-color', 'var(--sf-color-primary)'],
    ]);
    expect(resolveUtilityToken('[font-family:var(--brand\\_display)]')?.declarations).toEqual([
      ['font-family', 'var(--brand_display)'],
    ]);

    const mdArb = resolveUtilityToken('@md:w:[320px]');
    expect(mdArb?.layer).toBe('states');
    expect(mdArb?.declarations).toEqual([['width', '320px']]);

    const overrideArb = resolveUtilityToken('!pad:[18px]');
    expect(overrideArb?.layer).toBe('overrides');
    expect(overrideArb?.declarations).toEqual([['padding', '18px']]);

    // Unbracketed typos and malformed escape hatches are rejected cleanly
    expect(resolveUtilityToken('pad:lg')).toBeNull();
    expect(resolveUtilityToken('gap:small')).toBeNull();
    expect(resolveUtilityToken('w:medium')).toBeNull();
    expect(resolveUtilityToken('cols:thre')).toBeNull();
    expect(resolveUtilityToken('rotate:fast')).toBeNull();
    expect(resolveUtilityToken('border-w:thick')).toBeNull();
    expect(resolveUtilityToken('outline-offset:wide')).toBeNull();
    expect(resolveUtilityToken('aspect:wide')).toBeNull();
    expect(resolveUtilityToken('[prop:]')).toBeNull();
    expect(resolveUtilityToken('[:12px]')).toBeNull();
    expect(resolveUtilityToken('[color:var(--bad\\escape)]')).toBeNull();
    expect(resolveUtilityToken('constructor:[12px]')).toBeNull();

    expect(suggestUtilityFix('cols:auto-fti')).toBe('cols:auto-fit');
    expect(suggestUtilityFix('max-w:proes')).toBe('max-w:prose');
  });

  it('validates pipe filter arguments with structured ValueDiagnostic codes and prototype safety', () => {
    const captured: Array<{ code?: string; token?: string; suggestion?: string; message: string }> = [];
    evaluateValueExpression('$color.primary | elevation(huge)', {}, (message, detail) => {
      captured.push({ message, ...detail });
    });
    expect(captured).toHaveLength(1);
    expect(captured[0].code).toBe('SF_INVALID_PIPE_ARG');
    expect(captured[0].token).toBe('huge');

    captured.length = 0;
    evaluateValueExpression('160ms | ease(sprng) | for()', {}, (message, detail) => {
      captured.push({ message, ...detail });
    });
    expect(captured).toHaveLength(2);
    expect(captured[0].code).toBe('SF_INVALID_PIPE_ARG');
    expect(captured[0].suggestion).toBe('spring');
    expect(captured[1].code).toBe('SF_INVALID_PIPE_ARG');
    expect(captured[1].token).toBe('for');

    captured.length = 0;
    evaluateValueExpression('$color.primary | ease(constructor) | elevation(toString)', {}, (message, detail) => {
      captured.push({ message, ...detail });
    });
    expect(captured).toHaveLength(2);
    expect(captured[0].code).toBe('SF_INVALID_PIPE_ARG');
    expect(captured[1].code).toBe('SF_INVALID_PIPE_ARG');

    // Regression: empty parenthesized pipe expressions like `(|)` must not throw
    expect(evaluateValueExpression('(|)')).toBe('');
    expect(evaluateValueExpression('((|))')).toBe('()');

    // Regression: optimized Levenshtein prefix/suffix stripping & symmetry + utility cache consistency
    expect(levenshtein('color.primary', 'color.primry')).toBe(1);
    expect(levenshtein('color.primry', 'color.primary')).toBe(1);
    expect(levenshtein('abcdef', 'abef')).toBe(2);
    expect(levenshtein('ab', 'abxyz')).toBe(3);
    expect(suggestClosest('padd', ['pad', 'padding', 'panel'])).toBe('pad');
    expect(resolveUtilityToken('pad:4')?.declarations).toEqual([['padding', 'var(--sf-space-4)']]);
    expect(resolveUtilityToken('pad:4')?.declarations).toEqual([['padding', 'var(--sf-space-4)']]);
    expect(resolveUtilityToken('$mx:10px')?.declarations).toEqual([['--sf-mx', '10px']]);
    expect(resolveUtilityToken('$mx:20px')?.declarations).toEqual([['--sf-mx', '20px']]);
  });

  it('safely ignores Object.prototype keys across utilities, filters, and nested sticky token evaluation', () => {
    const protoTokens = [
      'text:toString',
      'text:constructor',
      'text:valueOf',
      'font:toString',
      'leading:constructor',
      'tracking:valueOf',
      'blur:toString',
      'backdrop:toString',
      'gradient:toString',
      'gradient:valueOf',
      'animate:toString',
      'fluid-text:toString:lg',
      'fluid-text:sm:constructor',
      'max-w:toString',
    ];
    for (const tok of protoTokens) {
      expect(resolveUtilityToken(tok)).toBeNull();
    }

    // parseLengthToRem must not crash on Object.prototype keys via var(--sf-toString)
    expect(evaluateValueExpression('var(--sf-toString) | fluid(2rem)')).toBe(
      'clamp(var(--sf-toString), 2.5vw, 2rem)'
    );

    // Sticky regex replacement handles recursive parameter expansion cleanly
    expect(
      evaluateValueExpression('$a $b $a', {
        a: '$color.primary',
        b: '$space(pad)',
        pad: '4',
      })
    ).toBe('var(--sf-color-primary) var(--sf-space-4) var(--sf-color-primary)');

    // Bracketed radius sides & compound borders preserve exact declarations after DRY refactor
    expect(resolveUtilityToken('radius-t:[8px]')?.declarations).toEqual([
      ['border-top-left-radius', '8px'],
      ['border-top-right-radius', '8px'],
    ]);
    expect(resolveUtilityToken('border-l:3:accent')?.declarations).toEqual([
      ['border-left', '3px solid var(--sf-color-accent)'],
    ]);
  });

  it('preserves nested commas & balanced parens in grouped modifiers, resolves 3xl blur / dvh / var underscores, and keeps multi-atom Tailwind brackets', () => {
    expect(expandGroupedTokens('hover:(bg:rgba(0,0,0,0.5) lift)')).toEqual([
      'hover:bg:rgba(0,0,0,0.5)',
      'hover:lift',
    ]);
    expect(expandGroupedTokens('@md:(w:[clamp(1rem,2vw,3rem)], pad:6)')).toEqual([
      '@md:w:[clamp(1rem,2vw,3rem)]',
      '@md:pad:6',
    ]);
    expect(isGroupedModifierToken('hover:(lift)focus:(ring)')).toBe(false);
    expect(expandGroupedTokens('hover:(lift)focus:(ring)')).toEqual(['hover:(lift)focus:(ring)']);

    expect(resolveUtilityToken('blur:3xl')?.declarations).toEqual([['filter', 'blur(64px)']]);
    expect(resolveUtilityToken('backdrop:3xl')?.declarations).toEqual([
      ['backdrop-filter', 'blur(64px)'],
      ['-webkit-backdrop-filter', 'blur(64px)'],
    ]);
    expect(resolveUtilityToken('min-h:dvh')?.declarations).toEqual([['min-height', '100dvh']]);
    expect(resolveUtilityToken('h:svh')?.declarations).toEqual([['height', '100svh']]);
    expect(resolveUtilityToken('bg:var(--my_brand_color)')?.declarations).toEqual([
      ['background', 'var(--my_brand_color)'],
    ]);
    expect(
      resolveUtilityToken('bg:color-mix(in_oklab,$color.primary_40%,transparent)')?.declarations
    ).toEqual([
      ['background', 'color-mix(in oklab,var(--sf-color-primary) 40%,transparent)'],
    ]);

    const tw = fromTailwind('p-[12px_20px] rounded-[12px_4px] min-h-dvh backdrop-blur-3xl');
    expect(tw.unmapped).toEqual([]);
    expect(tw.attribute).toContain('pad:[12px_20px]');
    expect(tw.attribute).toContain('radius:[12px_4px]');
    expect(tw.attribute).toContain('min-h:dvh');
    expect(tw.attribute).toContain('backdrop:3xl');
    expect(resolveUtilityToken('pad:[12px_20px]')?.declarations).toEqual([
      ['padding', '12px 20px'],
    ]);
    expect(resolveUtilityToken('radius:[12px_4px]')?.declarations).toEqual([
      ['border-radius', '12px 4px'],
    ]);

    // Empty trailing percentage argument in mix() emits SF_INVALID_PIPE_ARG and falls back to 50% (never 0%)
    const mixDiags: Array<{ code: string }> = [];
    const mixedEmpty = evaluateValueExpression(
      '$color.primary | mix($color.accent, )',
      {},
      (_msg, detail) => {
        if (detail) mixDiags.push(detail);
      }
    );
    expect(mixDiags.some((d) => d.code === 'SF_INVALID_PIPE_ARG')).toBe(true);
    expect(mixedEmpty).toBe('color-mix(in oklab, var(--sf-color-primary), var(--sf-color-accent) 50%)');

    // Pass 4: valid @media print ordering, WAI-ARIA pressed state, clip-path sr-only, strict ident/$token validation, and converter fixes
    expect(resolveUtilityToken('@md:@print:hidden')?.mediaQuery).toBe('print and (min-width: 768px)');
    expect(resolveUtilityToken('pressed:bg:primary')?.pseudoSuffix).toBe(
      ':is([aria-pressed="true"], [data-pressed="true"])'
    );
    expect(resolveUtilityToken('not-pressed:opacity:70')?.pseudoSuffix).toBe(
      ':not(:is([aria-pressed="true"], [data-pressed="true"]))'
    );
    expect(resolveUtilityToken('view-transition:hero-card')?.declarations).toEqual([
      ['view-transition-name', 'hero-card'],
    ]);
    expect(resolveUtilityToken('view-transition:123')).toBeNull();
    expect(resolveUtilityToken('view-transition:a:b')).toBeNull();
    expect(resolveUtilityToken('opacity:$')).toBeNull();
    expect(resolveUtilityToken('shadow:$')).toBeNull();
    expect(resolveUtilityToken('scale:$')).toBeNull();
    expect(resolveUtilityToken('sr-only')?.declarations).toContainEqual(['clip-path', 'inset(50%)']);
    expect(resolveUtilityToken('not-sr-only')?.declarations).toContainEqual(['clip-path', 'none']);

    const twBang = fromTailwind('!text-lg !text-white min-h-lvh w-dvw aria-pressed:bg-indigo-500');
    expect(twBang.unmapped).toEqual([]);
    expect(twBang.attribute).toContain('!text:lg');
    expect(twBang.attribute).toContain('!text:on-brand');
    expect(twBang.attribute).not.toContain('!text:(');
    expect(twBang.attribute).toContain('min-h:lvh');
    expect(twBang.attribute).toContain('w:dvw');
    expect(twBang.attribute).toContain('pressed:bg:primary');

    // Pass 5: empty trailing percent in elevation() and empty spread in glow() fall back safely
    const elevDiags: Array<{ code: string }> = [];
    const elevEmpty = evaluateValueExpression(
      '$color.primary | elevation(lg, )',
      {},
      (_msg, detail) => {
        if (detail) elevDiags.push(detail);
      }
    );
    expect(elevDiags.some((d) => d.code === 'SF_INVALID_PIPE_ARG')).toBe(true);
    expect(elevEmpty).toContain('var(--sf-color-primary) 32%');
    expect(evaluateValueExpression('$color.accent | glow(, 40%)')).toBe(
      '0 0 28px -4px color-mix(in oklab, var(--sf-color-accent) 40%, transparent)'
    );
  });
=======
  it('composes independent translate/rotate/scale transforms and resolves fraction/full positioning offsets', () => {
    expect(resolveUtilityToken('top:1/2')?.declarations).toEqual([['top', '50%']]);
    expect(resolveUtilityToken('left:1/2')?.declarations).toEqual([['left', '50%']]);
    expect(resolveUtilityToken('top:full')?.declarations).toEqual([['top', '100%']]);
    expect(resolveUtilityToken('-left:full')?.declarations).toEqual([['left', '-100%']]);
    expect(resolveUtilityToken('inset-x:0')?.declarations).toEqual([
      ['left', '0px'],
      ['right', '0px'],
    ]);
    expect(resolveUtilityToken('inset-y:1/2')?.declarations).toEqual([
      ['top', '50%'],
      ['bottom', '50%'],
    ]);

    expect(resolveUtilityToken('-translate-x:1/2')?.declarations).toEqual([
      ['--sf-tx', '-50%'],
      ['translate', 'var(--sf-tx, 0) var(--sf-ty, 0)'],
    ]);
    expect(resolveUtilityToken('-translate-y:1/2')?.declarations).toEqual([
      ['--sf-ty', '-50%'],
      ['translate', 'var(--sf-tx, 0) var(--sf-ty, 0)'],
    ]);
    expect(resolveUtilityToken('rotate:45')?.declarations).toEqual([['rotate', '45deg']]);
    expect(resolveUtilityToken('rotate:$needle')?.declarations).toEqual([
      ['rotate', 'var(--sf-needle)'],
    ]);
    expect(resolveUtilityToken('scale:105')?.declarations).toEqual([['scale', '1.05']]);
    expect(resolveUtilityToken('active:press')?.declarations).toEqual([['scale', '0.98']]);
    expect(resolveUtilityToken('press')?.extraActiveDeclarations).toEqual([['scale', '0.97']]);
    expect(resolveUtilityToken('origin:bottom')?.declarations).toEqual([
      ['transform-origin', 'bottom'],
    ]);
    expect(resolveUtilityToken('origin:top-left')?.declarations).toEqual([
      ['transform-origin', 'top left'],
    ]);
    expect(resolveUtilityToken('origin:50%_100%')?.declarations).toEqual([
      ['transform-origin', '50% 100%'],
    ]);
  });
>>>>>>> Stashed changes
});

import { describe, expect, it } from 'vitest';
import { sf } from '../src/helper/sf.js';
import { initStarfallRuntime } from '../src/runtime/index.js';

describe('sf() Framework Helper & Headless Runtime Fallback', () => {
  it('joins strings, arrays, boolean flags, and dynamic key:value bindings while skipping falsy values', () => {
    const attr = sf(
      'btn primary',
      false && 'hidden',
      null,
      undefined,
      ['lg', 'hover:lift'],
      {
        elevated: true,
        disabled: false,
        w: '73%',
        cols: 3,
      }
    );

    expect(attr).toBe('btn primary lg hover:lift elevated w:73% cols:3');
  });

  it('operates safely in SSR / Node environments without a DOM', () => {
    const runtime = initStarfallRuntime({
      templates: `@template tag { @apply px:2 py:1 radius:md; }`,
    });
    expect(runtime.getCss()).toContain('[data-sf~="tag"]');
    runtime.destroy();
  });
});

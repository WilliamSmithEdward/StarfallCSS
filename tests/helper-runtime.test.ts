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

  it('formats reactive variables via sf.vars() and mutates DOM attributes cleanly with sf.set() and sf.toggle()', () => {
    expect(sf.vars({ mx: '120px', $hue: '#22d3ee', empty: '' })).toBe(
      '$mx:120px $hue:#22d3ee'
    );

    // Lightweight mock Element for Node test environment
    const store = new Map<string, string>([['data-sf', 'card | pad:6']]);
    const mockEl = {
      getAttribute: (k: string) => store.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        store.set(k, v);
      },
    } as unknown as Element;

    sf.set(mockEl, { featured: true, $mx: '180px', pad: 8 });
    expect(store.get('data-sf')).toBe('card | pad:8 featured $mx:180px');

    sf.set(mockEl, { featured: false, $mx: '240px' });
    expect(store.get('data-sf')).toBe('card | pad:8 $mx:240px');

    const active1 = sf.toggle(mockEl, 'ring:accent');
    expect(active1).toBe(true);
    expect(store.get('data-sf')).toContain('ring:accent');

    const active2 = sf.toggle(mockEl, 'ring:accent');
    expect(active2).toBe(false);
    expect(store.get('data-sf')).not.toContain('ring:accent');
  });

  it('operates safely in SSR / Node environments without a DOM', () => {
    const runtime = initStarfallRuntime({
      templates: `@template tag { @apply px:2 py:1 radius:md; }`,
    });
    expect(runtime.getCss()).toContain('[data-sf~="tag"]');
    runtime.destroy();
  });
});

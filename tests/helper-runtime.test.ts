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

  it('drives reactive Proxy state via sf.state() and Hooke spring physics via sf.spring()', () => {
    const store = new Map<string, string>([['data-sf', 'ui-card']]);
    const mockEl = {
      getAttribute: (k: string) => store.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        store.set(k, v);
      },
    } as unknown as Element;

    const ui = sf.state(mockEl, { glass: true, interactive: false, $pct: '25%' });
    expect(store.get('data-sf')).toBe('ui-card glass $pct:25%');

    ui.interactive = true;
    ui.$pct = '80%';
    expect(store.get('data-sf')).toBe('ui-card glass $pct:80% interactive');

    ui.glass = false;
    expect(store.get('data-sf')).toBe('ui-card $pct:80% interactive');

    // Spring physics simulation
    const springStore = new Map<string, string>([['data-sf', 'holo-pass']]);
    const springEl = {
      getAttribute: (k: string) => springStore.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        springStore.set(k, v);
      },
    } as unknown as Element;

    const spring = sf.spring(
      springEl,
      { $rx: 0 },
      { stiffness: 220, damping: 22, units: { $rx: 'deg' } }
    );
    expect(springStore.get('data-sf')).toBe('holo-pass $rx:0deg');

    // Manually set a target and step physics frames
    // (In Node without rAF, .to() snaps, so test .step() after partial snap/velocity check or verify .to() SSR fallback)
    spring.to({ $rx: 12 });
    expect(springStore.get('data-sf')).toBe('holo-pass $rx:12deg');
    spring.destroy();
  });

  it('operates safely in SSR / Node environments without a DOM', () => {
    const runtime = initStarfallRuntime({
      templates: `@template tag { @apply px:2 py:1 radius:md; }`,
    });
    expect(runtime.getCss()).toContain('[data-sf~="tag"]');
    runtime.destroy();
  });
});

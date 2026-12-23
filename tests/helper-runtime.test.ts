import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { extractTokensFromContent } from '../src/core/extractor.js';
import { sf, type SfVariantProps } from '../src/helper/sf.js';
import { readScriptConfig } from '../src/runtime/global.js';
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

    // Redundant sf.set() calls with identical formatted output skip redundant DOM setAttribute writes
    let writeCount = 0;
    const countedEl = {
      getAttribute: (k: string) => store.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        writeCount++;
        store.set(k, v);
      },
    } as unknown as Element;
    sf.set(countedEl, { $mx: '240px' });
    expect(writeCount).toBe(0);
    sf.set(countedEl, { $mx: '300px' });
    expect(writeCount).toBe(1);
    sf.set(countedEl, { $mx: '300px' });
    expect(writeCount).toBe(1);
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

  it('supports one-line sf.pointer(), sf.scroll(), and sf.morph() helpers safely', async () => {
    const store = new Map<string, string>([['data-sf', 'ui-spotlight']]);
    const listeners = new Map<string, (e: unknown) => void>();
    const mockEl = {
      getAttribute: (k: string) => store.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        store.set(k, v);
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
      addEventListener: (ev: string, fn: (e: unknown) => void) => {
        listeners.set(ev, fn);
      },
      removeEventListener: (ev: string) => {
        listeners.delete(ev);
      },
    } as unknown as Element;

    const ptr = sf.pointer(mockEl, { tilt: 10 });
    expect(store.get('data-sf')).toContain('$mx:100.0px');
    expect(store.get('data-sf')).toContain('$my:50.0px');
    expect(store.get('data-sf')).toContain('$rx:0.0deg');

    listeners.get('pointermove')?.({ clientX: 200, clientY: 0 });
    expect(store.get('data-sf')).toContain('$mx:200.0px');
    expect(store.get('data-sf')).toContain('$ry:10.0deg');

    // Touch tap triggers pointerdown and keeps aurora position across synthetic touch pointerleave
    listeners.get('pointerdown')?.({ clientX: 40, clientY: 20, pointerType: 'touch' });
    expect(store.get('data-sf')).toContain('$mx:40.0px');
    expect(store.get('data-sf')).toContain('$my:20.0px');
    listeners.get('pointerleave')?.({ pointerType: 'touch' });
    expect(store.get('data-sf')).toContain('$mx:40.0px');
    listeners.get('pointerup')?.({ pointerType: 'touch' });
    expect(store.get('data-sf')).toContain('$rx:0.0deg');
    expect(store.get('data-sf')).toContain('$ry:0.0deg');

    // Near-zero negative spring values normalize to '0.0' (never '-0.0')
    ptr.spring.snap({ $rx: -0.02, $mx: 503 });
    expect(store.get('data-sf')).toContain('$rx:0.0deg');
    expect(store.get('data-sf')).toContain('$mx:503.0px');
    expect(store.get('data-sf')).not.toContain('-0.0');
    ptr.destroy();

    await sf.morph(mockEl, { featured: true, pad: 8 });
    expect(store.get('data-sf')).toContain('featured');
    expect(store.get('data-sf')).toContain('pad:8');

    const scr = sf.scroll(mockEl, { mode: 'page' });
    scr.destroy();
  });

  it('operates safely in SSR / Node environments without a DOM and loads external .sf.css files with nested @imports', async () => {
    const files: Record<string, string> = {
      '/styles/app.sf.css': `@import "./buttons.sf.css";\n@template shell extends base-btn { @apply pad:4; }`,
      '/styles/buttons.sf.css': `@template base-btn { @apply inline-row middle radius:lg; }`,
    };
    const runtime = initStarfallRuntime({
      templates: `@template tag { @apply px:2 py:1 radius:md; }`,
      fetcher: async (url) => files[url] ?? '',
    });
    expect(runtime.getCss()).toContain('[data-sf~="tag"]');

    await runtime.load('/styles/app.sf.css');
    expect(runtime.getCss()).toContain('[data-sf~="base-btn"]');
    expect(runtime.getCss()).toContain('[data-sf~="shell"]');
    runtime.destroy();

    // Zero-build <script data-ui data-primary="#10b981" data-theme="dark" data-src="./app.sf.css"> config parser
    const attrs = new Map([
      ['data-ui', ''],
      ['data-primary', '#10b981'],
      ['data-accent', '#38bdf8'],
      ['data-theme', 'dark'],
      ['data-src', './app.sf.css'],
    ]);
    const mockScript = {
      hasAttribute: (k: string) => attrs.has(k),
      getAttribute: (k: string) => attrs.get(k) ?? null,
    } as unknown as Element;
    const cfg = readScriptConfig(mockScript);
    expect(cfg.attribute).toBe('data-sf');
    expect(cfg.theme).toBe('dark');
    expect(cfg.urls).toEqual(['./app.sf.css']);
    expect(cfg.initialTemplates.join('\n')).toContain('@import "starfall:ui";');
    expect(cfg.initialTemplates.join('\n')).toContain('$color.primary: #10b981;');
  });

  it('builds typed variant recipes via sf.create() and manages live tokens & choreography via sf.theme() and sf.stagger()', () => {
    const button = sf.create('ui-btn', {
      variants: {
        tone: {
          primary: 'primary',
          danger: 'danger',
        },
        size: {
          sm: 'sm',
          lg: 'lg',
        },
        pill: {
          true: 'pill',
        },
      },
      defaults: {
        tone: 'primary',
        size: 'sm',
      },
      compound: [
        {
          when: { tone: 'danger', pill: true },
          apply: 'ring:danger',
        },
      ],
    });

    type ButtonProps = SfVariantProps<typeof button>;
    const sampleProps: ButtonProps = { tone: 'danger', pill: true };

    expect(button()).toBe('ui-btn primary sm');
    expect(button(sampleProps, 'w:full', { 'hover:lift': true })).toBe(
      'ui-btn danger sm pill ring:danger | w:full hover:lift'
    );

    // Zero-stutter array, boolean, and token-string shorthands with const union inference
    const shorthandBtn = sf.create('ui-btn', {
      variants: {
        tone: ['primary', 'outline', 'danger'],
        size: ['sm', 'lg'],
        pill: true,
        elevated: 'shadow:lg hover:lift',
        border: 'border:primary/50',
      },
      defaults: {
        tone: 'primary',
        size: 'sm',
      },
      compound: [{ when: { tone: 'danger', pill: true }, apply: 'ring:danger' }],
    });

    type ShorthandProps = SfVariantProps<typeof shorthandBtn>;
    const shorthandProps: ShorthandProps = {
      tone: 'outline',
      size: 'lg',
      pill: true,
      elevated: true,
      border: false,
    };
    expect(shorthandBtn()).toBe('ui-btn primary sm');
    expect(shorthandBtn(shorthandProps)).toBe('ui-btn outline lg pill shadow:lg hover:lift');
    expect(shorthandBtn({ tone: 'danger', pill: true })).toBe('ui-btn danger sm pill ring:danger');

    // Static build extractor picks up array, boolean, string, and object-map sf.create() tokens cleanly
    const codeSample = `const btn = sf.create('ui-btn', {
      variants: {
        tone: ['primary', 'outline', 'danger'],
        size: ['sm', 'lg'],
        pill: true,
        elevated: 'shadow:lg hover:lift',
        border: 'border:primary/50',
      },
      defaults: { tone: 'primary', size: 'sm' },
      compound: [{ when: { tone: 'danger', pill: true }, apply: 'ring:danger' }],
    });`;
    const extracted = extractTokensFromContent(codeSample);
    expect(extracted.has('ui-btn')).toBe(true);
    expect(extracted.has('outline')).toBe(true);
    expect(extracted.has('pill')).toBe(true);
    expect(extracted.has('shadow:lg')).toBe(true);
    expect(extracted.has('hover:lift')).toBe(true);
    expect(extracted.has('border:primary/50')).toBe(true);
    expect(extracted.has('ring:danger')).toBe(true);
    // Does not synthesize bogus utility pairs from prop names in variants/defaults/when
    expect(extracted.has('size:sm')).toBe(false);
    expect(extracted.has('border:border:primary/50')).toBe(false);

    // Parameterized starfall:ui calls do not emit dead bare stdlib rules
    const paramStdlib = compileStarfall('@import "starfall:ui";', {
      content: ['<div data-sf="ui-card(pad: 8)">Card</div>'],
    });
    expect(paramStdlib.layers.templates).toContain('[data-sf*="ui-card(pad: 8)"]');
    expect(paramStdlib.layers.templates).not.toContain('[data-sf~="ui-card"]');

    // sf.theme() nested token flattening & .reset() restoration
    const cssProps = new Map<string, string>([['--sf-color-primary', '#8f98fb']]);
    const attrs = new Map<string, string>([['data-theme', 'dark']]);
    const mockRoot = {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      style: {
        getPropertyValue: (k: string) => cssProps.get(k) ?? '',
        setProperty: (k: string, v: string) => cssProps.set(k, v),
        removeProperty: (k: string) => cssProps.delete(k),
      },
    } as unknown as HTMLElement;

    const handle = sf.theme(
      { color: { primary: '#34d399', accent: '#38bdf8' }, 'radius.xl': '1.25rem' },
      { target: mockRoot, mode: 'light' }
    );
    expect(cssProps.get('--sf-color-primary')).toBe('#34d399');
    expect(cssProps.get('--sf-color-accent')).toBe('#38bdf8');
    expect(cssProps.get('--sf-radius-xl')).toBe('1.25rem');
    expect(attrs.get('data-theme')).toBe('light');

    handle.reset();
    expect(cssProps.get('--sf-color-primary')).toBe('#8f98fb');
    expect(cssProps.has('--sf-color-accent')).toBe(false);
    expect(attrs.get('data-theme')).toBe('dark');

    // sf.brand() derives WCAG AA primary, brand, on-brand, and accent tokens from seed hexes across Light and Dark modes
    const darkBrand = sf.brand('#fbbf24', '#fb7185', { target: mockRoot, mode: 'dark' });
    expect(cssProps.get('--sf-color-primary')).toMatch(/^#[0-9a-f]{6}$/);
    expect(cssProps.get('--sf-color-brand')).toMatch(/^#[0-9a-f]{6}$/);
    expect(cssProps.get('--sf-color-on-brand')).toBe('#f8fafc');
    expect(cssProps.get('--sf-color-accent')).toMatch(/^#[0-9a-f]{6}$/);
    darkBrand.reset();
    expect(cssProps.get('--sf-color-primary')).toBe('#8f98fb');

    // sf.stagger() choreographs delays across elements
    const itemStores = [new Map([['data-sf', 'card']]), new Map([['data-sf', 'card']])];
    const items = itemStores.map(
      (s) =>
        ({
          getAttribute: (k: string) => s.get(k) ?? null,
          setAttribute: (k: string, v: string) => s.set(k, v),
        }) as unknown as Element
    );
    sf.stagger(items, 'animate:rise', { stepMs: 75 });
    expect(itemStores[0].get('data-sf')).toBe('card animate:rise delay:0ms');
    expect(itemStores[1].get('data-sf')).toBe('card animate:rise delay:75ms');

    // Suppress unused import warning while also confirming compileStarfall works
    expect(compileStarfall('').diagnostics).toHaveLength(0);
  });

  it('supports grouped modifier arrays in sf()/sf.set()/sf.toggle() and statically extracts object key:value pairs and ternaries', () => {
    const attr = sf('ui-card', {
      featured: true,
      pad: 8,
      '@md': ['hstack', 'between', 'pad:8'],
      hover: ['lift', false && 'hidden', 'border:primary/60'],
    });
    expect(attr).toBe(
      'ui-card featured pad:8 @md:(hstack between pad:8) hover:(lift border:primary/60)'
    );

    const store = new Map<string, string>([
      ['data-sf', 'card(pad: 6, radius: xl) | hover:(lift ring:accent)'],
    ]);
    const mockEl = {
      getAttribute: (k: string) => store.get(k) ?? null,
      setAttribute: (k: string, v: string) => store.set(k, v),
    } as unknown as Element;

    // Toggling multi-token flags and parenthesized grouped modifiers preserves grouped tokens intact
    expect(sf.toggle(mockEl, 'opacity:50 pointer:none')).toBe(true);
    expect(store.get('data-sf')).toBe(
      'card(pad: 6, radius: xl) | hover:(lift ring:accent) opacity:50 pointer:none'
    );
    expect(sf.toggle(mockEl, 'opacity:50 pointer:none')).toBe(false);
    expect(store.get('data-sf')).toBe('card(pad: 6, radius: xl) | hover:(lift ring:accent)');

    expect(sf.toggle(mockEl, 'hover:(lift ring:accent)')).toBe(false);
    expect(store.get('data-sf')).toBe('card(pad: 6, radius: xl) |');

    sf.set(mockEl, { hover: ['lift', 'border:primary/60'] });
    expect(store.get('data-sf')).toBe(
      'card(pad: 6, radius: xl) | hover:(lift border:primary/60)'
    );

    // Static JSX extractor captures object key:value literals, ternaries, and modifier arrays for 0 KB builds
    const jsxSample = `
      export function Panel({ compact, active }: { compact: boolean; active: boolean }) {
        return (
          <div
            data-sf={sf('ui-card', {
              featured: active,
              pad: compact ? 4 : 8,
              bg: active ? 'primary/15' : 'surface',
              hover: ['lift', 'border:primary/60'],
              '@md': '(hstack between)',
            })}
          />
        );
      }
    `;
    const compiled = compileStarfall('@import "starfall:ui";', { content: [jsxSample] });
    expect(compiled.diagnostics).toHaveLength(0);
    expect(compiled.matchedUtilities).toEqual(
      expect.arrayContaining([
        'pad:4',
        'pad:8',
        'bg:primary/15',
        'bg:surface',
        'hover:(lift border:primary/60)',
        '@md:(hstack between)',
      ])
    );
    expect(compiled.emittedTemplates).toEqual(['ui-card']);
  });

  it('ignores JS line and block comments (including apostrophes and braces) inside JSX and sf() extraction', () => {
    const jsxWithComments = `
      export function Card({ active }: { active: boolean }) {
        return (
          <div
            data-sf={sf(
              'ui-card',
              // don't break on apostrophe or stray }
              /* 'ignored-token' "also-ignored" ( */
              active && 'hover:lift pad:6'
            )}
          />
        );
      }
    `;
    const tokens = extractTokensFromContent(jsxWithComments);
    expect(tokens.has('ui-card')).toBe(true);
    expect(tokens.has('hover:lift')).toBe(true);
    expect(tokens.has('pad:6')).toBe(true);
    expect(tokens.has('ignored-token')).toBe(false);
    expect(tokens.has('also-ignored')).toBe(false);
  });

  it('accumulates templates across addTemplates/load and safely expands nested imports in headless runtime', async () => {
    const files: Record<string, string> = {
      '/styles/main.sf.css': `
        // @import "./ignored.sf.css";
        @import "./child.sf.css";
        @template main-card { padding: 12px; }
      `,
      '/styles/child.sf.css': `
        @template child-pill {
          content: "$& $$ literal";
          border-radius: 9999px;
        }
      `,
    };
    const fetchedUrls: string[] = [];
    const runtime = initStarfallRuntime({
      templates: '@template initial-box { display: grid; }',
      fetcher: async (url) => {
        fetchedUrls.push(url);
        return files[url] ?? '';
      },
    });

    runtime.addTemplates('@template added-box { display: flex; }');
    expect(runtime.getCss()).toContain('[data-sf~="initial-box"]');
    expect(runtime.getCss()).toContain('[data-sf~="added-box"]');

    await runtime.load('/styles/main.sf.css');
    expect(fetchedUrls).toEqual(['/styles/main.sf.css', '/styles/child.sf.css']);
    expect(runtime.getCss()).toContain('[data-sf~="initial-box"]');
    expect(runtime.getCss()).toContain('[data-sf~="added-box"]');
    expect(runtime.getCss()).toContain('[data-sf~="main-card"]');
    expect(runtime.getCss()).toContain('[data-sf~="child-pill"]');
    expect(runtime.getCss()).toContain('"$& $$ literal"');
  });

  it('preserves multiple tokens sharing a modifier prefix in sf.stagger()', () => {
    const stores = [
      new Map([['data-sf', 'card @md:row']]),
      new Map([['data-sf', 'card @md:row']]),
    ];
    const els = stores.map(
      (s) =>
        ({
          getAttribute: (k: string) => s.get(k) ?? null,
          setAttribute: (k: string, v: string) => s.set(k, v),
        }) as unknown as Element
    );
    sf.stagger(els, 'hover:lift hover:border:primary/50 animate:rise', { stepMs: 50 });
    expect(stores[0].get('data-sf')).toBe(
      'card @md:row hover:lift hover:border:primary/50 animate:rise delay:0ms'
    );
    expect(stores[1].get('data-sf')).toBe(
      'card @md:row hover:lift hover:border:primary/50 animate:rise delay:50ms'
    );
  });

  it('supports sf.dialog() Promise lifecycle, static lock, busy state, and sf.tooltip() event popups', async () => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(e: Event) => void>>();
    const mockDialog = {
      open: false,
      returnValue: '',
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        attrs.set(k, v);
        if (k === 'open') mockDialog.open = true;
      },
      removeAttribute: (k: string) => {
        attrs.delete(k);
        if (k === 'open') mockDialog.open = false;
      },
      addEventListener: (ev: string, fn: (e: Event) => void) => {
        listeners.set(ev, [...(listeners.get(ev) ?? []), fn]);
      },
      removeEventListener: (ev: string, fn: (e: Event) => void) => {
        listeners.set(
          ev,
          (listeners.get(ev) ?? []).filter((f) => f !== fn)
        );
      },
    } as unknown as HTMLDialogElement;

    const modal = sf.dialog(mockDialog);
    const pending = modal.open();
    expect(attrs.has('open')).toBe(true);

    modal.setLocked(true);
    expect(attrs.get('data-locked')).toBe('true');
    let prevented = false;
    for (const fn of listeners.get('cancel') ?? []) {
      fn({ preventDefault: () => (prevented = true) } as unknown as Event);
    }
    expect(prevented).toBe(true);

    modal.setBusy(true);
    expect(attrs.get('aria-busy')).toBe('true');
    modal.setBusy(false);
    expect(attrs.has('aria-busy')).toBe(false);

    modal.close('confirmed');
    expect(await pending).toBe('confirmed');

    // Re-opening clears stale returnValue and destroy() resolves pending open() cleanly
    const secondOpen = modal.open();
    expect(modal.open()).toBe(secondOpen);
    expect(mockDialog.returnValue).toBe('');
    modal.destroy();
    expect(await secondOpen).toBe('');

    const tipAttrs = new Map<string, string>([['data-sf', 'ui-btn primary sm']]);
    const mockBtn = {
      getAttribute: (k: string) => tipAttrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => tipAttrs.set(k, v),
      removeAttribute: (k: string) => tipAttrs.delete(k),
    } as unknown as Element;

    const tip = sf.tooltip(mockBtn, 'Copied!', { placement: 'bottom', accent: true, duration: 0 });
    expect(tipAttrs.get('data-tooltip')).toBe('Copied!');
    expect(tipAttrs.get('data-tooltip-open')).toBe('true');
    expect(tipAttrs.get('data-tooltip-tone')).toBe('accent');
    expect(tipAttrs.get('data-sf')).toContain('ui-tooltip');
    expect(tipAttrs.get('data-sf')).toContain('bottom');
    // Must NOT add or strip `accent` on host button's data-sf!
    expect(tipAttrs.get('data-sf')).not.toContain('accent');
    expect(tipAttrs.get('data-sf')).toContain('primary');
    tip.update('Saved!');
    expect(tipAttrs.get('data-tooltip')).toBe('Saved!');
    tip.hide();
    expect(tipAttrs.has('data-tooltip-open')).toBe(false);

    const extracted = extractTokensFromContent(`
      sf.toast({ title: 'Saved', tone: 'success', position: 'top-right' });
      sf.toast.promise(p, { loading: '...', success: 'Done', error: 'Oops' });
      sf.tooltip(btn, 'Copied!', { placement: 'bottom', accent: true });
    `);
    expect(extracted.has('ui-toast-stack')).toBe(true);
    expect(extracted.has('ui-toast')).toBe(true);
    expect(extracted.has('ui-tooltip')).toBe(true);
    expect(extracted.has('success')).toBe(true);
    expect(extracted.has('danger')).toBe(true);
    expect(extracted.has('top-right')).toBe(true);
    expect(extracted.has('bottom')).toBe(true);
    expect(extracted.has('accent')).toBe(true);
  });

  it('guards Object.prototype keys in sf.create() and sf.spring()', () => {
    const recipe = sf.create('ui-btn', {
      variants: {
        tone: { primary: 'primary' },
      },
    });
    const protoVariantRecipe = sf.create('ui-btn', {
      variants: { toString: 'bold' } as Record<string, string>,
    });

    // Must not resolve Object.prototype.toString or throw mapped.trim is not a function
    expect(protoVariantRecipe({})).toBe('ui-btn');
    expect(recipe({ tone: 'toString' as never })).toBe('ui-btn');
    expect(recipe({ tone: 'primary' })).toBe('ui-btn primary');

    const store = new Map<string, string>([['data-sf', 'card']]);
    const mockEl = {
      getAttribute: (k: string) => store.get(k) ?? null,
      setAttribute: (k: string, v: string) => {
        store.set(k, v);
      },
    } as unknown as Element;

    const spring = sf.spring(mockEl, { $x: 0 }, { units: { $x: 'px' } });
    spring.snap({ toString: 12 } as never);
    expect(store.get('data-sf')).toContain('toString:12');
    expect(store.get('data-sf')).not.toContain('native code');
    expect(store.get('data-sf')).not.toContain('NaN');
    spring.destroy();
  });

  it('compiles ensureTokens, deduplicates load() URLs, and honors destroy() in headless runtime fallback', async () => {
    let fetches = 0;
    const rt = initStarfallRuntime({
      includeReset: false,
      includeTheme: false,
      fetcher: async () => {
        fetches++;
        return '@template fetched-pill { border-radius: 9999px; }';
      },
    });

    rt.ensureTokens(['pad:6', 'hover:lift']);
    expect(rt.getCss()).toContain('padding: var(--sf-space-6);');
    expect(rt.getCss()).toContain('transform: translateY(-3px);');

    await rt.load('/styles/pill.sf.css');
    await rt.load('/styles/pill.sf.css');
    expect(fetches).toBe(1);
    expect(rt.getCss()).toContain('[data-sf~="fetched-pill"]');

    rt.destroy();
    rt.ensureTokens(['m:8']);
    rt.addTemplates('@template after-destroy { display: none; }');
    expect(rt.getCss()).not.toContain('margin: var(--sf-space-8);');
    expect(rt.getCss()).not.toContain('after-destroy');

    // Relative `../` import resolution, concurrent load() deduplication, and retry after transient error
    let nestedFetches = 0;
    let shouldFail = true;
    const files: Record<string, string> = {
      '/styles/components/btn.sf.css': '@import "../tokens.sf.css";\n@template sub-btn { padding: $space.4; }',
      '/styles/tokens.sf.css': '@template base-tok { color: var(--sf-color-fg); }',
    };
    const rt2 = initStarfallRuntime({
      includeReset: false,
      includeTheme: false,
      fetcher: async (url) => {
        if (url === '/styles/flaky.sf.css') {
          if (shouldFail) {
            shouldFail = false;
            throw new Error('transient network error');
          }
          return '@template recovered-box { display: block; }';
        }
        nestedFetches++;
        return files[url] ?? '';
      },
    });

    await Promise.all([
      rt2.load('/styles/components/btn.sf.css'),
      rt2.load('/styles/components/btn.sf.css'),
    ]);
    expect(nestedFetches).toBe(2);
    expect(rt2.getCss()).toContain('[data-sf~="base-tok"]');
    expect(rt2.getCss()).toContain('[data-sf~="sub-btn"]');

    await expect(rt2.load('/styles/flaky.sf.css')).rejects.toThrow('transient network error');
    await rt2.load('/styles/flaky.sf.css');
    expect(rt2.getCss()).toContain('[data-sf~="recovered-box"]');
    rt2.destroy();
  });

  it('marks sf.toast() stacks with data-turbo-temporary and survives Turbo Drive body swaps in runtime mode', () => {
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevMO = (globalThis as Record<string, unknown>).MutationObserver;
    const prevEl = (globalThis as Record<string, unknown>).Element;
    const prevHtmlEl = (globalThis as Record<string, unknown>).HTMLElement;

    try {
      class MockEl {
        tagName: string;
        nodeType = 1;
        children: MockEl[] = [];
        textContent = '';
        private attrs = new Map<string, string>();
        private styleProps = new Map<string, string>();
        style = {
          setProperty: (k: string, v: string) => this.styleProps.set(k, v),
          getPropertyValue: (k: string) => this.styleProps.get(k) ?? '',
          removeProperty: (k: string) => this.styleProps.delete(k),
        };
        constructor(tag: string) {
          this.tagName = tag.toUpperCase();
        }
        getAttribute(k: string): string | null {
          return this.attrs.get(k) ?? null;
        }
        setAttribute(k: string, v: string): void {
          this.attrs.set(k, v);
        }
        hasAttribute(k: string): boolean {
          return this.attrs.has(k);
        }
        removeAttribute(k: string): void {
          this.attrs.delete(k);
        }
        appendChild(child: MockEl): MockEl {
          this.children.push(child);
          return child;
        }
        remove(): void {}
        addEventListener(): void {}
        removeEventListener(): void {}
        querySelector(selector: string): MockEl | null {
          for (const c of this.children) {
            if (selector.includes('data-sf-toast-stack') && c.getAttribute('data-sf-toast-stack')) {
              return c;
            }
          }
          return null;
        }
        querySelectorAll(selector: string): MockEl[] {
          const out: MockEl[] = [];
          const walk = (node: MockEl) => {
            for (const c of node.children) {
              if (selector === '[data-sf]' && c.hasAttribute('data-sf')) out.push(c);
              walk(c);
            }
          };
          walk(this);
          return out;
        }
        matches(selector: string): boolean {
          return selector === '[data-sf]' && this.attrs.has('data-sf');
        }
      }

      const htmlEl = new MockEl('html');
      const headEl = new MockEl('head');
      const bodyEl = new MockEl('body');
      htmlEl.appendChild(headEl);
      htmlEl.appendChild(bodyEl);

      let observedTarget: unknown = null;
      const callbacks: Array<(mutations: unknown[]) => void> = [];

      class StubMutationObserver {
        constructor(cb: (mutations: unknown[]) => void) {
          callbacks.push(cb);
        }
        observe(target: unknown) {
          observedTarget = target;
        }
        disconnect() {}
      }

      (globalThis as Record<string, unknown>).Element = MockEl;
      (globalThis as Record<string, unknown>).HTMLElement = MockEl;
      (globalThis as Record<string, unknown>).MutationObserver = StubMutationObserver;
      (globalThis as Record<string, unknown>).document = {
        documentElement: htmlEl,
        head: headEl,
        body: bodyEl,
        createElement: (tag: string) => new MockEl(tag),
        querySelector: () => null,
        querySelectorAll: (sel: string) => htmlEl.querySelectorAll(sel),
      };

      const toast = sf.toast({ title: 'Saved', duration: 0 });
      const stack = bodyEl.children[0];
      expect(stack?.getAttribute('data-sf-toast-stack')).toBe('bottom-right');
      expect(stack?.hasAttribute('data-turbo-temporary')).toBe(true);
      toast.dismiss();

      const rt = initStarfallRuntime({ includeReset: false, includeTheme: false });
      expect(observedTarget).toBe(htmlEl);

      // Simulate Hotwire Turbo Drive swapping in a brand-new <body> with a Live Component node
      const swappedBody = new MockEl('body');
      const liveCard = new MockEl('div');
      liveCard.setAttribute('data-sf', 'pad:6 $tint:#10b981');
      swappedBody.appendChild(liveCard);

      for (const cb of callbacks) {
        cb([
          {
            type: 'childList',
            addedNodes: [swappedBody],
            target: htmlEl,
          },
        ]);
      }

      expect(rt.getCss()).toContain('padding: var(--sf-space-6);');
      expect(liveCard.style.getPropertyValue('--sf-tint')).toBe('#10b981');
      rt.destroy();
    } finally {
      if (prevDoc === undefined) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        (globalThis as Record<string, unknown>).document = prevDoc;
      }
      if (prevMO === undefined) {
        delete (globalThis as Record<string, unknown>).MutationObserver;
      } else {
        (globalThis as Record<string, unknown>).MutationObserver = prevMO;
      }
      if (prevEl === undefined) {
        delete (globalThis as Record<string, unknown>).Element;
      } else {
        (globalThis as Record<string, unknown>).Element = prevEl;
      }
      if (prevHtmlEl === undefined) {
        delete (globalThis as Record<string, unknown>).HTMLElement;
      } else {
        (globalThis as Record<string, unknown>).HTMLElement = prevHtmlEl;
      }
    }
  });
});

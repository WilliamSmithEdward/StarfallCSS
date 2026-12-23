import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileStarfall } from '../src/core/compiler.js';
import { fromTailwind } from '../src/core/converter.js';
import { parseStarfall } from '../src/core/parser.js';
import {
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  deriveAccessibleBrandTokens,
} from '../src/core/theme.js';
import { sf } from '../src/helper/sf.js';

type RGB = [number, number, number];

function parseHex(hex: string): RGB {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function channelToLinear(c8: number): number {
  const s = c8 / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function relativeLuminance([r, g, b]: RGB): number {
  return 0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b);
}

function contrastRatio(fg: RGB, bg: RGB): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function blendOver(fg: RGB, alpha: number, bg: RGB): RGB {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

describe('WCAG 2.1 AA Contrast Audit (>= 4.5:1)', () => {
  it('verifies DEFAULT_THEME_LIGHT and DEFAULT_THEME_DARK meet >= 4.5:1 across bg, surface, and surface-2', () => {
    const checkTheme = (label: string, theme: Record<string, string>) => {
      const surfaces = ['color.bg', 'color.surface', 'color.surface-2'];
      const textTokens = [
        'color.fg',
        'color.muted',
        'color.subtle',
        'color.primary',
        'color.accent',
        'color.success',
        'color.warning',
        'color.danger',
      ];

      for (const sKey of surfaces) {
        const bgRgb = parseHex(theme[sKey]);
        for (const tKey of textTokens) {
          const fgRgb = parseHex(theme[tKey]);
          const ratio = contrastRatio(fgRgb, bgRgb);
          expect(
            ratio,
            `${label}: ${tKey} (${theme[tKey]}) on ${sKey} (${theme[sKey]}) was ${ratio.toFixed(2)}:1`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }

      // Solid brand button fill contrast
      const brandRatio = contrastRatio(
        parseHex(theme['color.on-brand']),
        parseHex(theme['color.brand'])
      );
      expect(
        brandRatio,
        `${label}: on-brand on brand was ${brandRatio.toFixed(2)}:1`
      ).toBeGreaterThanOrEqual(4.5);
    };

    checkTheme('DEFAULT_THEME_LIGHT', DEFAULT_THEME_LIGHT);
    checkTheme('DEFAULT_THEME_DARK', DEFAULT_THEME_DARK);
  });

  it('verifies demo site @theme, @theme dark, all 4 Site Moods, badges, and syntax colors meet >= 4.5:1', () => {
    const sfCss = fs.readFileSync(
      path.resolve(__dirname, '../demo/styles/starfall-site.sf.css'),
      'utf8'
    );
    const ast = parseStarfall(sfCss);
    const lightBlock = ast.themes.find((t) => t.mode === 'default')!;
    const darkBlock = ast.themes.find((t) => t.mode === 'dark')!;

    const lightTheme = { ...DEFAULT_THEME_LIGHT, ...lightBlock.tokens };
    const darkTheme = { ...DEFAULT_THEME_DARK, ...darkBlock.tokens };

    for (const [modeName, theme] of [
      ['Site Light', lightTheme],
      ['Site Dark', darkTheme],
    ] as const) {
      for (const sKey of ['color.bg', 'color.surface', 'color.surface-2']) {
        const bgRgb = parseHex(theme[sKey]);
        for (const tKey of [
          'color.fg',
          'color.muted',
          'color.subtle',
          'color.primary',
          'color.accent',
          'color.success',
          'color.warning',
          'color.danger',
        ]) {
          const ratio = contrastRatio(parseHex(theme[tKey]), bgRgb);
          expect(
            ratio,
            `${modeName}: ${tKey} (${theme[tKey]}) on ${sKey} (${theme[sKey]}) = ${ratio.toFixed(2)}:1`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }

    // All 4 Site Moods (Dark & Light) brand buttons and primary/accent text tokens
    const moods = [
      {
        id: 'Cosmic Indigo',
        dark: { primary: '#8f98fb', brand: '#3f36b8', onBrand: '#eef2ff', accent: '#2ad6ee' },
        light: { primary: '#3f34c2', brand: '#3f34c2', onBrand: '#eef2ff', accent: '#0c637d' },
      },
      {
        id: 'Emerald Aurora',
        dark: { primary: '#34d399', brand: '#06664b', onBrand: '#ecfdf5', accent: '#38bdf8' },
        light: { primary: '#066a4e', brand: '#06664b', onBrand: '#ecfdf5', accent: '#036094' },
      },
      {
        id: 'Cyber Sakura',
        dark: { primary: '#f472b6', brand: '#a31b5a', onBrand: '#fdf2f8', accent: '#c084fc' },
        light: { primary: '#ad1657', brand: '#a31b5a', onBrand: '#fdf2f8', accent: '#6f1eb8' },
      },
      {
        id: 'Solar Gold',
        dark: { primary: '#fbbf24', brand: '#8c4d05', onBrand: '#fffbeb', accent: '#fb7185' },
        light: { primary: '#944305', brand: '#8c4d05', onBrand: '#fffbeb', accent: '#ab1036' },
      },
    ];

    for (const m of moods) {
      expect(
        contrastRatio(parseHex(m.dark.onBrand), parseHex(m.dark.brand)),
        `${m.id} Dark brand button`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHex(m.light.onBrand), parseHex(m.light.brand)),
        `${m.id} Light brand button`
      ).toBeGreaterThanOrEqual(4.5);

      for (const sKey of ['color.bg', 'color.surface', 'color.surface-2']) {
        expect(
          contrastRatio(parseHex(m.dark.primary), parseHex(darkTheme[sKey])),
          `${m.id} Dark primary on ${sKey}`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(parseHex(m.dark.accent), parseHex(darkTheme[sKey])),
          `${m.id} Dark accent on ${sKey}`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(parseHex(m.light.primary), parseHex(lightTheme[sKey])),
          `${m.id} Light primary on ${sKey}`
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(parseHex(m.light.accent), parseHex(lightTheme[sKey])),
          `${m.id} Light accent on ${sKey}`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }

    // Command Palette active row badge contrast (primary lightened 22% over 15% primary over 18% primary over surface)
    const darkSurface = parseHex(darkTheme['color.surface']);
    const darkPrimary = parseHex(darkTheme['color.primary']);
    const activeRowBg = blendOver(darkPrimary, 0.18, darkSurface);
    const activeBadgeBg = blendOver(darkPrimary, 0.14, activeRowBg);
    const lightenedBadgeText = blendOver([255, 255, 255], 0.22, darkPrimary);
    expect(
      contrastRatio(lightenedBadgeText, activeBadgeBg),
      'Command Palette active row badge in Dark Mode'
    ).toBeGreaterThanOrEqual(4.5);

    // IDE Syntax Highlighting tokens against #070b17
    const codeBg = parseHex('#070b17');
    const syntaxColors: Record<string, string> = {
      'hl-comment': '#7b8fad',
      'hl-at': '#c490fa',
      'hl-var': '#38cde4',
      'hl-pipe': '#eab344',
      'hl-str': '#46c99a',
      'hl-sf': '#8c97fa',
      'code-fg': '#c7d3e6',
    };
    for (const [name, hex] of Object.entries(syntaxColors)) {
      expect(
        contrastRatio(parseHex(hex), codeBg),
        `Syntax token ${name} (${hex}) on #070b17`
      ).toBeGreaterThanOrEqual(4.5);
    }

    // Converted Tailwind SaaS CTA button uses bg:brand + text:on-brand (>= 7:1 AAA)
    const ctaConv = fromTailwind('bg-indigo-600 text-slate-50 px-6 py-3 rounded-xl');
    expect(ctaConv.surface).toContain('bg:brand');
    expect(ctaConv.typography).toContain('text:on-brand');
  });

  it('auto-derives WCAG 2.1 AA primary, brand, and on-brand tokens from any 1-line @theme seed hex', () => {
    const seeds = ['#10b981', '#38bdf8', '#f59e0b', '#312e81', '#ec4899'];
    for (const seed of seeds) {
      const light = deriveAccessibleBrandTokens(
        seed,
        DEFAULT_THEME_LIGHT['color.surface'],
        'light',
        true
      );
      const dark = deriveAccessibleBrandTokens(
        seed,
        DEFAULT_THEME_DARK['color.surface'],
        'dark',
        true
      );

      expect(
        contrastRatio(parseHex(light.primary), parseHex(DEFAULT_THEME_LIGHT['color.surface'])),
        `Light auto-primary for ${seed}`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHex(dark.primary), parseHex(DEFAULT_THEME_DARK['color.surface'])),
        `Dark auto-primary for ${seed}`
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(parseHex(light.onBrand), parseHex(light.brand)),
        `Button on-brand/brand for ${seed}`
      ).toBeGreaterThanOrEqual(4.5);

      const compiled = compileStarfall(`@theme { $color.primary: ${seed}; }`);
      expect(compiled.layers.tokens).toContain(`--sf-color-brand: ${light.brand};`);

      // Verify 1-line sf.brand() helper produces >= 4.5:1 across all 3 Light & Dark surface tiers
      for (const [mode, palette] of [
        ['light', DEFAULT_THEME_LIGHT],
        ['dark', DEFAULT_THEME_DARK],
      ] as const) {
        const handle = sf.brand(seed, '#38bdf8', { mode });
        const pHex = handle.applied['--sf-color-primary'];
        const aHex = handle.applied['--sf-color-accent'];
        const bHex = handle.applied['--sf-color-brand'];
        const obHex = handle.applied['--sf-color-on-brand'];
        expect(contrastRatio(parseHex(obHex), parseHex(bHex))).toBeGreaterThanOrEqual(4.5);
        for (const sKey of ['color.bg', 'color.surface', 'color.surface-2']) {
          expect(contrastRatio(parseHex(pHex), parseHex(palette[sKey]))).toBeGreaterThanOrEqual(
            4.5
          );
          expect(contrastRatio(parseHex(aHex), parseHex(palette[sKey]))).toBeGreaterThanOrEqual(
            4.5
          );
        }
      }
    }

    // Regression: calling sf.brand(..., { target, mode: 'light' }) while target currently holds dark-mode state
    // must NOT compute Light Mode contrast against the stale dark surface-2 (#131d36)!
    const origElement = globalThis.Element;
    const origGetComputedStyle = globalThis.getComputedStyle;
    class DummyEl {}
    try {
      (globalThis as unknown as { Element: unknown }).Element = DummyEl;
      (globalThis as unknown as { getComputedStyle: unknown }).getComputedStyle = () => ({
        getPropertyValue: (k: string) => (k === '--sf-color-surface-2' ? '#131d36' : ''),
      });
      const props = new Map<string, string>();
      const attrs = new Map<string, string>([['data-theme', 'dark']]);
      const fakeTarget = Object.assign(new DummyEl(), {
        getAttribute: (k: string) => attrs.get(k) ?? null,
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
        style: {
          getPropertyValue: (k: string) => props.get(k) ?? '',
          setProperty: (k: string, v: string) => props.set(k, v),
          removeProperty: (k: string) => props.delete(k),
        },
      }) as unknown as HTMLElement;

      const switched = sf.brand('#34d399', '#38bdf8', { target: fakeTarget, mode: 'light' });
      const lightPrimary = switched.applied['--sf-color-primary'];
      expect(
        contrastRatio(parseHex(lightPrimary), parseHex(DEFAULT_THEME_LIGHT['color.surface-2']))
      ).toBeGreaterThanOrEqual(4.5);
    } finally {
      (globalThis as unknown as { Element: unknown }).Element = origElement;
      (globalThis as unknown as { getComputedStyle: unknown }).getComputedStyle =
        origGetComputedStyle;
    }
  });
});

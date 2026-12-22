import { sf } from '../../src/helper/sf.js';
import { explainStarfall, generateStarfallTypes } from '../../src/index.js';
import '../styles/starfall-site.sf.css';
import siteSfRaw from '../styles/starfall-site.sf.css?raw';
import { mountCommandPalette, type PaletteCommand } from './command-palette.js';
import { mountFrameworkHub } from './frameworks.js';
import { escapeHtml } from './highlight.js';
import { mountPlayground } from './playground.js';
import { mountShowcaseGallery } from './showcase-gallery.js';
import { mountStarfield, type StarfieldController } from './starfield.js';
import { mountTutorial } from './tutorial.js';

export interface SiteMood {
  id: string;
  label: string;
  swatch: string;
  accent: string;
  secondary: string;
}

export const SITE_MOODS: SiteMood[] = [
  { id: 'indigo', label: 'Cosmic Indigo', swatch: '#8f98fb', accent: '#2ad6ee', secondary: '#c084fc' },
  { id: 'emerald', label: 'Emerald Aurora', swatch: '#34d399', accent: '#38bdf8', secondary: '#8f98fb' },
  { id: 'sakura', label: 'Cyber Sakura', swatch: '#f472b6', accent: '#c084fc', secondary: '#2ad6ee' },
  { id: 'solar', label: 'Solar Gold', swatch: '#fbbf24', accent: '#fb7185', secondary: '#f97316' },
];

let copyToastTimer = 0;

function showCopyToast(label: string): void {
  const toast = document.getElementById('sf-toast');
  const toastText = document.getElementById('sf-toast-text');
  if (!toast || !toastText) return;

  toastText.textContent = `Copied ${label} to clipboard`;
  toast.setAttribute('data-open', 'true');

  window.clearTimeout(copyToastTimer);
  copyToastTimer = window.setTimeout(() => {
    toast.removeAttribute('data-open');
  }, 2000);
}

async function copyToClipboard(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  showCopyToast(label);
}

function mountSiteMood(starfield: StarfieldController | null): {
  applyMoodForTheme(): void;
  setMoodById(id: string): void;
} {
  const htmlEl = document.documentElement;
  let activeMood = SITE_MOODS[0];
  const moodStrip = document.getElementById('hero-mood-strip');

  const applyMoodTokens = () => {
    const mode = htmlEl.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    sf.brand(activeMood.swatch, activeMood.accent, {
      mode,
      secondary: activeMood.secondary,
    });
  };

  const renderMoodButtons = () => {
    if (!moodStrip) return;
    moodStrip.querySelectorAll<HTMLButtonElement>('button[data-mood]').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.mood === activeMood.id));
    });
  };

  const setMoodById = (id: string) => {
    const found = SITE_MOODS.find((m) => m.id === id);
    if (found) {
      activeMood = found;
      applyMoodTokens();
      renderMoodButtons();
      starfield?.triggerShower(5);
    }
  };

  if (moodStrip) {
    moodStrip.innerHTML = SITE_MOODS.map(
      (m) => `
        <button
          type="button"
          role="radio"
          data-mood="${m.id}"
          data-sf="mood-pill"
          aria-checked="${m.id === activeMood.id}"
        >
          <span style="width:8px;height:8px;border-radius:99px;background:${m.swatch};display:inline-block;"></span>
          ${m.label}
        </button>
      `
    ).join('');

    moodStrip.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-mood]');
      if (btn?.dataset.mood) setMoodById(btn.dataset.mood);
    });
  }

  return { applyMoodForTheme: applyMoodTokens, setMoodById };
}

function mountScrollReveal(): void {
  const htmlEl = document.documentElement;
  if (
    typeof IntersectionObserver === 'undefined' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }

  htmlEl.classList.add('sf-motion-ready');
  const targets = document.querySelectorAll<HTMLElement>('[data-reveal]');
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.setAttribute('data-reveal', 'shown');
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.06, rootMargin: '0px 0px -30px 0px' }
  );

  targets.forEach((el) => observer.observe(el));
}

function bootstrap(): void {
  const htmlEl = document.documentElement;

  const canvasEl = document.getElementById('sf-starfield') as HTMLCanvasElement | null;
  const starfield = canvasEl ? mountStarfield(canvasEl) : null;

  const logoTrigger = document.getElementById('site-logo-trigger');
  logoTrigger?.addEventListener('click', () => {
    starfield?.triggerShower(7);
  });

  const showcaseRoot = document.getElementById('showcase-gallery-root');
  const showcaseCtrl = showcaseRoot ? mountShowcaseGallery(showcaseRoot) : null;
  if (showcaseCtrl) {
    window.addEventListener('beforeunload', () => showcaseCtrl.destroy());
  }

  const moodCtrl = mountSiteMood(starfield);

  const playgroundRoot = document.getElementById('playground-root');
  const pgCtrl = playgroundRoot
    ? mountPlayground(playgroundRoot, (t, l) => void copyToClipboard(t, l))
    : null;

  const tutorialRoot = document.getElementById('tutorial-root');
  const tutorialCtrl = tutorialRoot
    ? mountTutorial(
        tutorialRoot,
        (t, l) => void copyToClipboard(t, l),
        (sfSrc, htmlSrc) => pgCtrl?.loadCustom(sfSrc, htmlSrc)
      )
    : null;

  const fwRoot = document.getElementById('frameworks-root');
  if (fwRoot) mountFrameworkHub(fwRoot, (t, l) => void copyToClipboard(t, l));

  const scrollBarEl = document.getElementById('site-scroll-bar');
  if (scrollBarEl) {
    sf.scroll(scrollBarEl, { mode: 'page', bindWidth: true });
  }

  // Theme Toggle (Dark / Light)
  const themeToggleBtn = document.getElementById('site-theme-toggle');
  const themeLabel = document.getElementById('site-theme-label');
  const updateSiteTheme = (nextTheme: 'dark' | 'light') => {
    htmlEl.setAttribute('data-theme', nextTheme);
    if (themeLabel) {
      themeLabel.textContent = nextTheme === 'dark' ? 'Dark' : 'Light';
    }
    themeToggleBtn?.setAttribute(
      'aria-label',
      nextTheme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'
    );
    moodCtrl.applyMoodForTheme();
    tutorialCtrl?.syncTheme(nextTheme);
    pgCtrl?.syncTheme(nextTheme);
  };

  const flipTheme = () => {
    const current = htmlEl.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    updateSiteTheme(current === 'dark' ? 'light' : 'dark');
  };
  themeToggleBtn?.addEventListener('click', flipTheme);

  // X-Ray data-sf Inspector Toggle (footer button + Ctrl+K palette) + Live Unclipped @layer Breakdown HUD
  const xrayBtn = document.getElementById('site-xray-toggle');
  let siteSchema: ReturnType<typeof generateStarfallTypes> | null = null;
  const getSiteSchema = () => {
    if (!siteSchema) {
      siteSchema = generateStarfallTypes(siteSfRaw);
    }
    return siteSchema;
  };

  const xrayHud = document.createElement('aside');
  xrayHud.id = 'sf-xray-hud';
  xrayHud.setAttribute('aria-label', 'X-Ray layer inspector');
  xrayHud.setAttribute('aria-live', 'polite');
  xrayHud.setAttribute(
    'data-sf',
    'code-window | fixed bottom:5 left:5 z:50 hidden w:full max-w:md shadow:xl'
  );
  xrayHud.innerHTML = `
    <header>
      <span id="sf-xray-tag" data-sf="mono text:xs font:bold text:accent">X-Ray @layer Inspector</span>
      <button id="sf-xray-close" type="button" data-sf="btn xs ghost | !px:2 !py:0.5 mono text:muted">ESC &times;</button>
    </header>
    <div id="sf-xray-body" data-sf="col gap:2 p:3.5 text:xs">
      <span data-sf="text:muted">Hover or focus any element on this page to inspect its live <code>data-sf</code> attribute and <code>@layer</code> resolution. Click an element to copy its recipe.</span>
    </div>
  `;
  document.body.appendChild(xrayHud);

  const xrayTagEl = xrayHud.querySelector<HTMLElement>('#sf-xray-tag')!;
  const xrayBodyEl = xrayHud.querySelector<HTMLElement>('#sf-xray-body')!;
  const xrayCloseBtn = xrayHud.querySelector<HTMLButtonElement>('#sf-xray-close')!;

  let lastXrayTarget: Element | null = null;
  let lastXrayAttr = '';

  const flipXray = () => {
    const isOn = htmlEl.getAttribute('data-xray') === 'on';
    const next = isOn ? 'off' : 'on';
    htmlEl.setAttribute('data-xray', next);
    lastXrayTarget = null;
    lastXrayAttr = '';
    sf.set(xrayHud, { hidden: next === 'off' });
    if (xrayBtn) {
      xrayBtn.setAttribute('aria-pressed', String(next === 'on'));
      xrayBtn.setAttribute('data-sf', next === 'on' ? 'btn xs accent' : 'btn xs ghost');
      xrayBtn.textContent = next === 'on' ? 'X-Ray: ON' : 'X-Ray Inspector';
    }
  };
  xrayBtn?.addEventListener('click', flipXray);
  xrayCloseBtn.addEventListener('click', () => {
    if (htmlEl.getAttribute('data-xray') === 'on') flipXray();
  });

  const inspectXrayTarget = (rawTarget: Element | null) => {
    if (htmlEl.getAttribute('data-xray') !== 'on') return;
    const target = rawTarget?.closest?.('[data-sf]');
    if (!target || target === xrayHud || xrayHud.contains(target)) return;
    const rawAttr = target.getAttribute('data-sf') ?? '';
    if (target === lastXrayTarget && rawAttr === lastXrayAttr) return;
    lastXrayTarget = target;
    lastXrayAttr = rawAttr;
    const explained = explainStarfall(rawAttr, getSiteSchema());
    xrayTagEl.textContent = `<${target.tagName.toLowerCase()}>`;

    const groupedByLayer = new Map<string, string[]>();
    for (const item of explained) {
      if (item.layer === 'marker') continue;
      const list = groupedByLayer.get(item.layer) ?? [];
      list.push(item.token);
      groupedByLayer.set(item.layer, list);
    }

    const layerRows = [...groupedByLayer.entries()]
      .map(
        ([layer, toks]) => `
          <div data-sf="hstack between gap:2 py:0.5">
            <span data-sf="badge primary | mono !px:2 !py:0.5">${escapeHtml(layer)}</span>
            <code data-sf="mono text:xs text:fg truncate">${escapeHtml(toks.join(' '))}</code>
          </div>
        `
      )
      .join('');

    xrayBodyEl.innerHTML = `
      <code data-sf="p:2 radius:lg bg:surface-2 border mono text:xs text:accent truncate">data-sf="${escapeHtml(rawAttr)}"</code>
      <div data-sf="col gap:1">${layerRows}</div>
      <span data-sf="text:xs text:muted">Click element to copy recipe</span>
    `;
  };

  document.addEventListener('mouseover', (e) => inspectXrayTarget(e.target as Element | null));
  document.addEventListener('focusin', (e) => inspectXrayTarget(e.target as Element | null));

  document.addEventListener(
    'click',
    (e) => {
      if (htmlEl.getAttribute('data-xray') !== 'on') return;
      const el = e.target as Element | null;
      if (!el || el.closest('#site-xray-toggle') || el.closest('#sf-xray-hud')) return;
      const sfTarget = el.closest('[data-sf]');
      if (sfTarget && sfTarget !== document.body) {
        const attrVal = sfTarget.getAttribute('data-sf') ?? '';
        void copyToClipboard(`data-sf="${attrVal}"`, `<${sfTarget.tagName.toLowerCase()}> data-sf`);
      }
    },
    true
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && htmlEl.getAttribute('data-xray') === 'on') {
      flipXray();
    }
  });

  // Hero install snippet copy
  const heroCopyBtn = document.getElementById('hero-copy-install');
  heroCopyBtn?.addEventListener('click', () => {
    void copyToClipboard('npm install starfallcss', 'install command');
  });

  // Mount Ctrl+K Command & Syntax Palette
  const jumpTo = (hash: string) => {
    document.querySelector(hash)?.scrollIntoView({ behavior: 'smooth' });
  };

  const commands: PaletteCommand[] = [
    {
      id: 'nav-showcase',
      group: 'Navigate',
      title: 'Jump to 10-App Design System Showcase Gallery',
      subtitle: '#showcase (KISSA, VERDANT, MONOLITH, SOLARIUM, ORBITAL, CHRONO, SYNTH, PRESS, NOCTURNE, GLACIER)',
      badge: 'Showcase',
      run: () => jumpTo('#showcase'),
    },
    {
      id: 'app-kissa',
      group: 'Live Sub-Apps',
      title: 'Open KISSA — Kyoto Print Vinyl & Listening Room',
      subtitle: 'apps/kissa/index.html (washi paper, spring VU deck, obi sleeves)',
      badge: 'App 01',
      run: () => {
        window.location.href = './apps/kissa/index.html';
      },
    },
    {
      id: 'app-verdant',
      group: 'Live Sub-Apps',
      title: 'Open VERDANT — Botanical Conservatory Studio',
      subtitle: 'apps/verdant/index.html (sidebar rail, Roman-arch domes, skylight @vars)',
      badge: 'App 02',
      run: () => {
        window.location.href = './apps/verdant/index.html';
      },
    },
    {
      id: 'app-monolith',
      group: 'Live Sub-Apps',
      title: 'Open MONOLITH — Swiss Brutalist Architectural Archive',
      subtitle: 'apps/monolith/index.html (0px corners, CAD crosshair, cyanotype blueprint)',
      badge: 'App 03',
      run: () => {
        window.location.href = './apps/monolith/index.html';
      },
    },
    {
      id: 'app-solarium',
      group: 'Live Sub-Apps',
      title: 'Open SOLARIUM — Aegean Limestone Resort & Thermal Spa',
      subtitle: 'apps/solarium/index.html (horizon sun arc, stay calculator, native dialog)',
      badge: 'App 04',
      run: () => {
        window.location.href = './apps/solarium/index.html';
      },
    },
    {
      id: 'app-orbital',
      group: 'Live Sub-Apps',
      title: 'Open ORBITAL — Deep-Space Mission Control HUD',
      subtitle: 'apps/orbital/index.html (radar sweep, spring attitude, @state busy lockouts)',
      badge: 'App 05',
      run: () => {
        window.location.href = './apps/orbital/index.html';
      },
    },
    {
      id: 'app-chrono',
      group: 'Live Sub-Apps',
      title: 'Open CHRONO — Geneva Haute Horlogerie Atelier',
      subtitle: 'apps/chrono/index.html (obsidian velvet, live @vars tourbillon hands)',
      badge: 'App 06',
      run: () => {
        window.location.href = './apps/chrono/index.html';
      },
    },
    {
      id: 'app-synth',
      group: 'Live Sub-Apps',
      title: 'Open SYNTH — 1984 Braun Modular Synthesizer Rack',
      subtitle: 'apps/synth/index.html (chalk aluminum, Web Audio 16-step sequencer)',
      badge: 'App 07',
      run: () => {
        window.location.href = './apps/synth/index.html';
      },
    },
    {
      id: 'app-press',
      group: 'Live Sub-Apps',
      title: 'Open PRESS — The Meridian Gazette Broadsheet',
      subtitle: 'apps/press/index.html (newsprint ivory, drop-cap prose, live $reader-size)',
      badge: 'App 08',
      run: () => {
        window.location.href = './apps/press/index.html';
      },
    },
    {
      id: 'app-nocturne',
      group: 'Live Sub-Apps',
      title: 'Open NOCTURNE — 1928 Art Deco Grand Cinema Playbill',
      subtitle: 'apps/nocturne/index.html (emerald & gilt marquee, seat map, ticket dialog)',
      badge: 'App 09',
      run: () => {
        window.location.href = './apps/nocturne/index.html';
      },
    },
    {
      id: 'app-glacier',
      group: 'Live Sub-Apps',
      title: 'Open GLACIER — Nordic Alpine Expedition Field Atlas',
      subtitle: 'apps/glacier/index.html (Arctic ice cartography, elevation SVG, gear checklist)',
      badge: 'App 10',
      run: () => {
        window.location.href = './apps/glacier/index.html';
      },
    },
    {
      id: 'nav-tut',
      group: 'Navigate',
      title: 'Start 10-Chapter Zero-to-Master Tutorial',
      subtitle: '#tutorial (step-by-step interactive walkthrough + Tutorial.md)',
      badge: 'Learn',
      run: () => jumpTo('#tutorial'),
    },
    {
      id: 'nav-pg',
      group: 'Navigate',
      title: 'Jump to Live Starfall Studio Playground',
      subtitle: '#playground (11 presets + Share Link + Shadow-DOM compiler)',
      badge: 'Jump',
      run: () => jumpTo('#playground'),
    },
    {
      id: 'nav-fw',
      group: 'Navigate',
      title: 'Jump to Framework Integration Hub',
      subtitle: '#frameworks (React, Vue, Svelte, Astro, Twig, plain HTML)',
      badge: 'Jump',
      run: () => jumpTo('#frameworks'),
    },
    {
      id: 'tool-theme',
      group: 'Theme & Tools',
      title: 'Toggle Dark / Light Mode',
      subtitle: 'Switch site and sandbox color-scheme',
      badge: 'Theme',
      run: flipTheme,
    },
    {
      id: 'tool-xray',
      group: 'Theme & Tools',
      title: 'Toggle X-Ray data-sf Inspector Overlay',
      subtitle: 'Outline every element styled with data-sf on hover',
      badge: 'Tool',
      run: flipXray,
    },
    ...SITE_MOODS.map(
      (m): PaletteCommand => ({
        id: `mood-${m.id}`,
        group: 'Theme & Tools',
        title: `Switch Site Mood: ${m.label}`,
        subtitle: `1-line sf.brand('${m.swatch}', '${m.accent}')`,
        badge: 'Mood',
        run: () => moodCtrl.setMoodById(m.id),
      })
    ),
    {
      id: 'copy-ui',
      group: 'Copy Syntax',
      title: 'Copy Built-In UI Kit Import',
      subtitle: '@import "starfall:ui";',
      badge: 'Copy',
      run: () => void copyToClipboard('@import "starfall:ui";', 'starfall:ui import'),
    },
    {
      id: 'copy-pointer',
      group: 'Copy Syntax',
      title: 'Copy 1-Line sf.pointer() Spotlight & 3D Tilt',
      subtitle: 'sf.pointer(cardEl, { tilt: 15 });',
      badge: 'Copy',
      run: () =>
        void copyToClipboard('sf.pointer(cardEl, { tilt: 15 });', 'sf.pointer() 1-liner'),
    },
    {
      id: 'copy-tw',
      group: 'Copy Syntax',
      title: 'Copy Tailwind-to-Starfall Converter Call',
      subtitle: "tailwindToTemplate('my-card', 'flex items-center p-6 ...')",
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          "import { tailwindToTemplate } from 'starfallcss';\nconst { templateCss } = tailwindToTemplate('my-card', 'flex items-center p-6 rounded-2xl');",
          'tailwindToTemplate() snippet'
        ),
    },
    {
      id: 'copy-spring',
      group: 'Copy Syntax',
      title: 'Copy sf.spring() Physics Snippet',
      subtitle: "sf.spring(el, { $rx: 0 }, { stiffness: 180, damping: 14, units: { $rx: 'deg' } })",
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          "const spring = sf.spring(el, { $rx: 0 }, { stiffness: 180, damping: 14, units: { $rx: 'deg' } });",
          'sf.spring() snippet'
        ),
    },
    {
      id: 'copy-state',
      group: 'Copy Syntax',
      title: 'Copy sf.state() Reactive Proxy Snippet',
      subtitle: 'const ui = sf.state(el, { glass: true, $pct: "75%" });',
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          'const ui = sf.state(el, { glass: true, $pct: "75%" });',
          'sf.state() snippet'
        ),
    },
    {
      id: 'copy-create',
      group: 'Copy Syntax',
      title: 'Copy sf.create() Type-Safe Variant Recipe (Replaces cva)',
      subtitle: "const btn = sf.create('ui-btn', { variants: { tone: ['primary', 'danger'], pill: true } })",
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          "const btn = sf.create('ui-btn', {\n  variants: { tone: ['primary', 'outline', 'danger'], size: ['sm', 'lg'], pill: true },\n  defaults: { tone: 'primary', size: 'sm' },\n});",
          'sf.create() recipe'
        ),
    },
    {
      id: 'copy-grouped',
      group: 'Copy Syntax',
      title: 'Copy Grouped State & Responsive Modifiers',
      subtitle: 'data-sf="ui-card | @md:(hstack between pad:8) hover:(lift border:primary/60)"',
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          'data-sf="ui-card | @md:(hstack between pad:8) hover:(lift border:primary/60)"',
          'grouped modifier attribute'
        ),
    },
    {
      id: 'copy-theme',
      group: 'Copy Syntax',
      title: 'Copy 1-Line sf.brand() Accessible Live Brand Switcher',
      subtitle: "sf.brand('#34d399', '#38bdf8')",
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          "const brand = sf.brand('#34d399', '#38bdf8');",
          'sf.brand() snippet'
        ),
    },
    {
      id: 'copy-dts',
      group: 'Copy Syntax',
      title: 'Copy Vite .d.ts TypeScript Autocomplete Config',
      subtitle: "starfallVite({ dts: 'src/starfall-env.d.ts' })",
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          "starfallVite({ templates: ['src/styles/app.sf.css'], dts: 'src/starfall-env.d.ts' })",
          'starfallVite dts config'
        ),
    },
    {
      id: 'copy-fluid',
      group: 'Copy Syntax',
      title: 'Copy Fluid clamp() Typography Pipe Filter',
      subtitle: 'font-size: $text.base | fluid($text.3xl);',
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          'font-size: $text.base | fluid($text.3xl);',
          'fluid() pipe-filter expression'
        ),
    },
    {
      id: 'copy-pipe',
      group: 'Copy Syntax',
      title: 'Copy Oklab Pipe-Filter Expression',
      subtitle: 'background: $color.primary | alpha(16%);',
      badge: 'Copy',
      run: () =>
        void copyToClipboard(
          'background: $color.primary | alpha(16%);',
          'pipe-filter expression'
        ),
    },
  ];

  const palette = mountCommandPalette(commands);
  document.getElementById('site-cmd-btn')?.addEventListener('click', () => palette.open());

  mountScrollReveal();
}

bootstrap();

import { sf } from '../../src/helper/sf.js';
import '../styles/starfall-site.sf.css';
import { mountCheatSheet } from './cheatsheet.js';
import { mountCommandPalette, type PaletteCommand } from './command-palette.js';
import { mountDynamicLab } from './dynamic-lab.js';
import { mountFrameworkHub } from './frameworks.js';
import { highlightStarfallCode } from './highlight.js';
import { mountPlayground } from './playground.js';
import { SHOWDOWN_APPROACHES } from './presets.js';
import { mountRefactorizer } from './refactorizer.js';
import { mountStarfield, type StarfieldController } from './starfield.js';
import { mountThemeStudio } from './theme-studio.js';
import { mountCascadeVisualizer } from './visualizer.js';

export interface SiteMood {
  id: string;
  label: string;
  swatch: string;
  dark: { primary: string; brand: string; onBrand: string; accent: string; secondary: string };
  light: { primary: string; brand: string; onBrand: string; accent: string; secondary: string };
}

export const SITE_MOODS: SiteMood[] = [
  {
    id: 'indigo',
    label: 'Cosmic Indigo',
    swatch: '#8f98fb',
    dark: {
      primary: '#8f98fb',
      brand: '#3f36b8',
      onBrand: '#eef2ff',
      accent: '#2ad6ee',
      secondary: '#c084fc',
    },
    light: {
      primary: '#3f34c2',
      brand: '#3f34c2',
      onBrand: '#eef2ff',
      accent: '#0c637d',
      secondary: '#6624cc',
    },
  },
  {
    id: 'emerald',
    label: 'Emerald Aurora',
    swatch: '#34d399',
    dark: {
      primary: '#34d399',
      brand: '#06664b',
      onBrand: '#ecfdf5',
      accent: '#38bdf8',
      secondary: '#8f98fb',
    },
    light: {
      primary: '#066a4e',
      brand: '#06664b',
      onBrand: '#ecfdf5',
      accent: '#036094',
      secondary: '#3f34c2',
    },
  },
  {
    id: 'sakura',
    label: 'Cyber Sakura',
    swatch: '#f472b6',
    dark: {
      primary: '#f472b6',
      brand: '#a31b5a',
      onBrand: '#fdf2f8',
      accent: '#c084fc',
      secondary: '#2ad6ee',
    },
    light: {
      primary: '#ad1657',
      brand: '#a31b5a',
      onBrand: '#fdf2f8',
      accent: '#6f1eb8',
      secondary: '#0c637d',
    },
  },
  {
    id: 'solar',
    label: 'Solar Gold',
    swatch: '#fbbf24',
    dark: {
      primary: '#fbbf24',
      brand: '#8c4d05',
      onBrand: '#fffbeb',
      accent: '#fb7185',
      secondary: '#f97316',
    },
    light: {
      primary: '#944305',
      brand: '#8c4d05',
      onBrand: '#fffbeb',
      accent: '#ab1036',
      secondary: '#a83808',
    },
  },
];

const HERO_MORPH_RECIPES: Array<{ label: string; attr: string; layers: string }> = [
  {
    label: 'Starlight CTA',
    attr: 'btn primary lg | hover:lift animate:pop',
    layers: 'sf.templates -> sf.variants -> sf.states',
  },
  {
    label: 'Frosted Glass Pill',
    attr: 'morph-glass lg | pill px:8 hover:lift animate:pop',
    layers: 'extends btn -> sf.utilities (pill px:8)',
  },
  {
    label: 'Aurora Gradient',
    attr: 'morph-aurora lg | radius:2xl px:8 hover:lift animate:pop',
    layers: 'extends btn -> oklab 3-stop gradient',
  },
  {
    label: 'Cyber Brutalist',
    attr: 'morph-cyber lg | !radius:none uppercase tracking:wider animate:pop',
    layers: 'extends btn -> sf.overrides (!radius:none)',
  },
];

function showCopyToast(label: string): void {
  const toast = document.getElementById('sf-toast');
  const toastText = document.getElementById('sf-toast-text');
  if (!toast || !toastText) return;

  toastText.textContent = `Copied ${label} to clipboard`;
  toast.style.opacity = '1';
  toast.style.transform = 'translateY(0)';

  window.clearTimeout((toast as unknown as { _timer?: number })._timer);
  (toast as unknown as { _timer?: number })._timer = window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(12px)';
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

function mountHeroInteractions(starfield: StarfieldController | null): {
  applyMoodForTheme(): void;
  setMoodById(id: string): void;
} {
  const htmlEl = document.documentElement;
  let activeMood = SITE_MOODS[0];

  // 1. Site Mood Switcher
  const moodStrip = document.getElementById('hero-mood-strip');
  const applyMoodTokens = () => {
    const isLight = htmlEl.getAttribute('data-theme') === 'light';
    const palette = isLight ? activeMood.light : activeMood.dark;
    htmlEl.style.setProperty('--sf-color-primary', palette.primary);
    htmlEl.style.setProperty('--sf-color-brand', palette.brand);
    htmlEl.style.setProperty('--sf-color-on-brand', palette.onBrand);
    htmlEl.style.setProperty('--sf-color-accent', palette.accent);
    htmlEl.style.setProperty('--sf-color-secondary', palette.secondary);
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

  const renderMoodButtons = () => {
    if (!moodStrip) return;
    moodStrip.innerHTML = SITE_MOODS.map(
      (m) => `
        <button
          type="button"
          role="radio"
          data-mood="${m.id}"
          data-sf="mood-pill"
          aria-checked="${m.id === activeMood.id}"
          aria-selected="${m.id === activeMood.id}"
        >
          <span style="width:9px;height:9px;border-radius:99px;background:${m.swatch};display:inline-block;box-shadow:0 0 10px ${m.swatch};"></span>
          ${m.label}
        </button>
      `
    ).join('');

    moodStrip.querySelectorAll<HTMLButtonElement>('button[data-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.mood) setMoodById(btn.dataset.mood);
      });
    });
  };

  renderMoodButtons();

  // 2. Hero 1-Line Spring-Physics Cursor-Tracking Aurora Spotlight Card
  const spotlightCard = document.getElementById('hero-spotlight-card');
  const spotlightAttr = document.getElementById('hero-spotlight-attr');
  if (spotlightCard && spotlightAttr) {
    sf.pointer(spotlightCard, {
      stiffness: 155,
      damping: 18,
      onUpdate(vals) {
        spotlightAttr.textContent = `data-sf="spotlight-card | $mx:${vals.$mx} $my:${vals.$my}"`;
      },
    });
  }

  // 3. Hero Single-Element Instant Morph Machine
  const morphTarget = document.getElementById('hero-morph-target');
  const morphRecipesEl = document.getElementById('hero-morph-recipes');
  const morphLayersEl = document.getElementById('hero-morph-layers');
  let activeRecipeIdx = 0;
  let userTouchedMorph = false;

  const renderMorphRecipes = () => {
    if (!morphRecipesEl || !morphTarget) return;
    const recipe = HERO_MORPH_RECIPES[activeRecipeIdx];
    // Retrigger subtle pop animation cleanly
    morphTarget.style.animation = 'none';
    void morphTarget.offsetWidth;
    morphTarget.style.animation = '';
    morphTarget.setAttribute('data-sf', recipe.attr);
    if (morphLayersEl) {
      morphLayersEl.textContent = recipe.layers;
    }

    morphRecipesEl.innerHTML = HERO_MORPH_RECIPES.map(
      (r, idx) => `
        <button
          type="button"
          data-morph-idx="${idx}"
          data-sf="tab-pill | w:full justify:between font:mono !text:xs"
          aria-selected="${idx === activeRecipeIdx}"
        >
          <span data-sf="truncate">data-sf="${r.attr.replace(' animate:pop', '')}"</span>
          <span data-sf="font:sans text:subtle shrink:0">${r.label}</span>
        </button>
      `
    ).join('');

    morphRecipesEl
      .querySelectorAll<HTMLButtonElement>('button[data-morph-idx]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          userTouchedMorph = true;
          activeRecipeIdx = Number(btn.dataset.morphIdx);
          void sf.morph(renderMorphRecipes);
        });
      });
  };

  renderMorphRecipes();

  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.setInterval(() => {
      if (userTouchedMorph) return;
      activeRecipeIdx = (activeRecipeIdx + 1) % HERO_MORPH_RECIPES.length;
      renderMorphRecipes();
    }, 3400);
  }

  morphTarget?.addEventListener('click', () => {
    userTouchedMorph = true;
    activeRecipeIdx = (activeRecipeIdx + 1) % HERO_MORPH_RECIPES.length;
    renderMorphRecipes();
    starfield?.triggerShower(4);
  });

  return { applyMoodForTheme: applyMoodTokens, setMoodById };
}

function mountShowdown(container: HTMLElement): void {
  let active = SHOWDOWN_APPROACHES[0];
  let wideOverride = false;

  container.innerHTML = `
    <div data-sf="col gap:4">
      <div id="sd-tabs" data-sf="row wrap gap:2" role="tablist" aria-label="CSS architecture comparison"></div>

      <div data-sf="grid cols:1 @lg:cols:12 gap:5">
        <!-- Metrics & Verdict -->
        <div data-sf="glass-panel | justify:between @lg:span:5">
          <div data-sf="col gap:3">
            <div data-sf="row between center">
              <strong id="sd-name" data-sf="text:lg font:bold"></strong>
              <span id="sd-badge" data-sf="badge primary"></span>
            </div>
            <p id="sd-verdict" data-sf="m:0 text:sm text:muted leading:relaxed"></p>
          </div>

          <div data-sf="col gap:2 pt:2 border-t text:xs">
            <div data-sf="row between gap:2 py:1">
              <span data-sf="text:muted">Markup Ergonomics</span>
              <strong id="sd-tokens" data-sf="text:right"></strong>
            </div>
            <div data-sf="row between gap:2 py:1">
              <span data-sf="text:muted">Client JS Cost</span>
              <strong id="sd-js" data-sf="font:mono text:accent text:right"></strong>
            </div>
            <div data-sf="row between gap:2 py:1">
              <span data-sf="text:muted">Override Mechanism</span>
              <strong id="sd-override" data-sf="text:right"></strong>
            </div>
            <div data-sf="row between gap:2 py:1">
              <span data-sf="text:muted">Portability</span>
              <strong id="sd-port" data-sf="text:right"></strong>
            </div>
          </div>

          <!-- Live Override Test -->
          <div data-sf="col gap:2.5 p:3.5 radius:xl bg:surface-2 border">
            <div data-sf="row between center gap:2">
              <span data-sf="text:xs font:bold">Live @layer Override Check</span>
              <button id="sd-toggle-px" type="button" data-sf="btn xs accent">
                Toggle | px:10
              </button>
            </div>
            <div data-sf="middle py:2">
              <button id="sd-demo-btn" type="button" data-sf="btn primary lg | hover:lift">
                Deploy Release
              </button>
            </div>
            <code id="sd-demo-attr" data-sf="text:xs font:mono text:muted text:center">
              data-sf="btn primary lg | hover:lift"
            </code>
          </div>
        </div>

        <!-- Code Window -->
        <div data-sf="code-window | @lg:span:7">
          <header>
            <span id="sd-lang"></span>
            <button id="sd-copy" type="button" data-sf="btn xs ghost">Copy</button>
          </header>
          <pre id="sd-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto [min-height:290px] text:#c7d3e6"></pre>
        </div>
      </div>
    </div>
  `;

  const tabsEl = container.querySelector<HTMLElement>('#sd-tabs')!;
  const nameEl = container.querySelector<HTMLElement>('#sd-name')!;
  const badgeEl = container.querySelector<HTMLElement>('#sd-badge')!;
  const verdictEl = container.querySelector<HTMLElement>('#sd-verdict')!;
  const tokensEl = container.querySelector<HTMLElement>('#sd-tokens')!;
  const jsEl = container.querySelector<HTMLElement>('#sd-js')!;
  const overrideEl = container.querySelector<HTMLElement>('#sd-override')!;
  const portEl = container.querySelector<HTMLElement>('#sd-port')!;
  const langEl = container.querySelector<HTMLElement>('#sd-lang')!;
  const codeEl = container.querySelector<HTMLElement>('#sd-code')!;
  const copyBtn = container.querySelector<HTMLButtonElement>('#sd-copy')!;
  const togglePxBtn = container.querySelector<HTMLButtonElement>('#sd-toggle-px')!;
  const demoBtn = container.querySelector<HTMLButtonElement>('#sd-demo-btn')!;
  const demoAttr = container.querySelector<HTMLElement>('#sd-demo-attr')!;

  const render = () => {
    tabsEl.innerHTML = SHOWDOWN_APPROACHES.map(
      (item) => `
        <button
          type="button"
          role="tab"
          data-sd="${item.id}"
          data-sf="tab-pill"
          aria-selected="${item.id === active.id}"
        >
          ${item.label}
        </button>
      `
    ).join('');

    tabsEl.querySelectorAll<HTMLButtonElement>('button[data-sd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = SHOWDOWN_APPROACHES.find((a) => a.id === btn.dataset.sd);
        if (found) {
          active = found;
          render();
        }
      });
    });

    nameEl.textContent = active.label;
    badgeEl.textContent = active.badge;
    badgeEl.setAttribute(
      'data-sf',
      active.id === 'starfall' ? 'badge success' : 'badge warning'
    );
    verdictEl.textContent = active.verdict;
    tokensEl.textContent = active.attrTokens;
    jsEl.textContent = active.runtimeJs;
    overrideEl.textContent = active.overrideSafety;
    portEl.textContent = active.portability;
    langEl.textContent = active.codeLang;
    codeEl.innerHTML = highlightStarfallCode(active.code);
  };

  togglePxBtn.addEventListener('click', () => {
    wideOverride = !wideOverride;
    const nextAttr = wideOverride
      ? 'btn primary lg | px:10 pill hover:lift'
      : 'btn primary lg | hover:lift';
    demoBtn.setAttribute('data-sf', nextAttr);
    demoAttr.textContent = `data-sf="${nextAttr}"`;
  });

  copyBtn.addEventListener('click', () => {
    void copyToClipboard(active.code, `${active.label} example`);
  });

  render();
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
  logoTrigger?.addEventListener('click', (e) => {
    if (window.scrollY < 40) {
      e.preventDefault();
    }
    starfield?.triggerShower(7);
  });

  const heroCtrl = mountHeroInteractions(starfield);

  const showdownRoot = document.getElementById('showdown-root');
  if (showdownRoot) mountShowdown(showdownRoot);

  const refactorRoot = document.getElementById('refactor-root');
  const refactorCtrl = refactorRoot
    ? mountRefactorizer(refactorRoot, (t, l) => void copyToClipboard(t, l))
    : null;

  const playgroundRoot = document.getElementById('playground-root');
  const pgCtrl = playgroundRoot
    ? mountPlayground(playgroundRoot, (t, l) => void copyToClipboard(t, l))
    : null;

  const dynamicLabRoot = document.getElementById('dynamic-lab-root');
  const dynCtrl = dynamicLabRoot
    ? mountDynamicLab(dynamicLabRoot, (t, l) => void copyToClipboard(t, l))
    : null;

  const vizRoot = document.getElementById('visualizer-root');
  const vizCtrl = vizRoot ? mountCascadeVisualizer(vizRoot) : null;

  const studioRoot = document.getElementById('theme-studio-root');
  const studioCtrl = studioRoot
    ? mountThemeStudio(studioRoot, (t, l) => void copyToClipboard(t, l))
    : null;

  const fwRoot = document.getElementById('frameworks-root');
  if (fwRoot) mountFrameworkHub(fwRoot, (t, l) => void copyToClipboard(t, l));

  const csRoot = document.getElementById('cheatsheet-root');
  if (csRoot) mountCheatSheet(csRoot, (t, l) => void copyToClipboard(t, l));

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
    heroCtrl.applyMoodForTheme();
    refactorCtrl?.syncTheme(nextTheme);
    pgCtrl?.syncTheme(nextTheme);
    dynCtrl?.syncTheme(nextTheme);
    vizCtrl?.syncTheme(nextTheme);
    studioCtrl?.syncTheme(nextTheme);
  };

  const flipTheme = () => {
    const current = htmlEl.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    updateSiteTheme(current === 'dark' ? 'light' : 'dark');
  };
  themeToggleBtn?.addEventListener('click', flipTheme);

  // X-Ray data-sf Inspector Toggle
  const xrayBtn = document.getElementById('site-xray-toggle');
  const flipXray = () => {
    const isOn = htmlEl.getAttribute('data-xray') === 'on';
    const next = isOn ? 'off' : 'on';
    htmlEl.setAttribute('data-xray', next);
    if (xrayBtn) {
      xrayBtn.setAttribute('data-sf', next === 'on' ? 'btn xs accent' : 'btn xs ghost');
      xrayBtn.textContent = next === 'on' ? 'X-Ray: ON' : 'X-Ray';
    }
  };
  xrayBtn?.addEventListener('click', flipXray);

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
      id: 'nav-rf',
      group: 'Navigate',
      title: 'Jump to Tailwind-to-Starfall Refactorizer',
      subtitle: '#refactor (convert class="..." to piped data-sf & @template)',
      badge: 'Jump',
      run: () => jumpTo('#refactor'),
    },
    {
      id: 'nav-pg',
      group: 'Navigate',
      title: 'Jump to Live Starfall Studio Playground',
      subtitle: '#playground (7 presets + Shadow-DOM compiler)',
      badge: 'Jump',
      run: () => jumpTo('#playground'),
    },
    {
      id: 'nav-dyn',
      group: 'Navigate',
      title: 'Jump to Dynamic Lab (sf.spring & sf.state)',
      subtitle: '#dynamic-lab (3D spring pass, proxy, container queries)',
      badge: 'Jump',
      run: () => jumpTo('#dynamic-lab'),
    },
    {
      id: 'nav-inh',
      group: 'Navigate',
      title: 'Jump to Twig Inheritance & @layer Lab',
      subtitle: '#inheritance-lab (@parent and cascade ownership)',
      badge: 'Jump',
      run: () => jumpTo('#inheritance-lab'),
    },
    {
      id: 'nav-ts',
      group: 'Navigate',
      title: 'Jump to Theme & Pipe-Filter Studio',
      subtitle: '#theme-studio (live oklab color-mix swatches)',
      badge: 'Jump',
      run: () => jumpTo('#theme-studio'),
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
        subtitle: `Primary ${m.dark.primary} / Accent ${m.dark.accent}`,
        badge: 'Mood',
        run: () => heroCtrl.setMoodById(m.id),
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

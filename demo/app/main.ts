import { sf } from '../../src/helper/sf.js';
import { explainStarfall, generateStarfallTypes } from '../../src/index.js';
import '../styles/starfall-site.sf.css';
import siteSfRaw from '../styles/starfall-site.sf.css?raw';
import { mountCheatSheet } from './cheatsheet.js';
import { mountCommandPalette, type PaletteCommand } from './command-palette.js';
import { mountCompoundLab } from './compound-lab.js';
import { mountDynamicLab } from './dynamic-lab.js';
import { mountFrameworkHub } from './frameworks.js';
import { escapeHtml, highlightStarfallCode } from './highlight.js';
import { mountPlayground } from './playground.js';
import { SHOWDOWN_APPROACHES } from './presets.js';
import { mountRefactorizer } from './refactorizer.js';
import { mountShowcaseGallery } from './showcase-gallery.js';
import { mountStarfield, type StarfieldController } from './starfield.js';
import { mountThemeStudio } from './theme-studio.js';
import { mountTutorial } from './tutorial.js';
import { mountCascadeVisualizer } from './visualizer.js';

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

const HERO_MORPH_RECIPES: Array<{ label: string; attr: string; layers: string }> = [
  {
    label: 'Starlight CTA',
    attr: sf('btn primary lg | hover:lift animate:pop'),
    layers: 'sf.templates -> sf.variants',
  },
  {
    label: 'Frosted Glass Pill',
    attr: sf('morph-glass lg | pill px:8 hover:lift animate:pop'),
    layers: 'extends btn -> sf.utilities',
  },
  {
    label: 'Aurora Gradient',
    attr: sf('morph-aurora lg | radius:2xl px:8 hover:lift animate:pop'),
    layers: 'extends btn -> oklab gradient',
  },
  {
    label: 'Cyber Brutalist',
    attr: sf('morph-cyber lg | !radius:none uppercase tracking:wider hover:lift animate:pop'),
    layers: 'extends btn -> sf.overrides',
  },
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

function mountHeroInteractions(starfield: StarfieldController | null): {
  applyMoodForTheme(): void;
  setMoodById(id: string): void;
} {
  const htmlEl = document.documentElement;
  let activeMood = SITE_MOODS[0];

  // 1. Site Mood Switcher (1-line WCAG 2.1 AA live derivation via sf.brand!)
  const moodStrip = document.getElementById('hero-mood-strip');
  const applyMoodTokens = () => {
    const mode = htmlEl.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    sf.brand(activeMood.swatch, activeMood.accent, {
      mode,
      secondary: activeMood.secondary,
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
          <span style="width:9px;height:9px;border-radius:99px;background:${m.swatch};display:inline-block;box-shadow:0 0 10px ${m.swatch};"></span>
          ${m.label}
        </button>
      `
    ).join('');

    moodStrip.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-mood]');
      if (btn?.dataset.mood) setMoodById(btn.dataset.mood);
    });
  }

  const renderMoodButtons = () => {
    if (!moodStrip) return;
    moodStrip.querySelectorAll<HTMLButtonElement>('button[data-mood]').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.mood === activeMood.id));
    });
  };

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
  const morphPanel = document.getElementById('hero-morph-panel');
  const morphTarget = document.getElementById('hero-morph-target');
  const morphRecipesEl = document.getElementById('hero-morph-recipes');
  const morphLayersEl = document.getElementById('hero-morph-layers');
  let activeRecipeIdx = 0;
  let userTouchedMorph = false;

  if (morphRecipesEl) {
    morphRecipesEl.innerHTML = HERO_MORPH_RECIPES.map(
      (r, idx) => `
        <button
          type="button"
          data-morph-idx="${idx}"
          data-sf="tab-pill | w:full justify:between font:mono !text:xs"
          aria-pressed="${idx === activeRecipeIdx}"
        >
          <span data-sf="truncate">data-sf="${r.attr.replace(' animate:pop', '')}"</span>
          <span data-sf="font:sans text:subtle shrink:0">${r.label}</span>
        </button>
      `
    ).join('');

    morphRecipesEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
        'button[data-morph-idx]'
      );
      if (!btn) return;
      userTouchedMorph = true;
      activeRecipeIdx = Number(btn.dataset.morphIdx);
      void sf.morph(renderMorphRecipes);
    });
  }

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

    morphRecipesEl
      .querySelectorAll<HTMLButtonElement>('button[data-morph-idx]')
      .forEach((btn) => {
        btn.setAttribute('aria-pressed', String(Number(btn.dataset.morphIdx) === activeRecipeIdx));
      });
  };

  renderMorphRecipes();

  let morphInView = true;
  if (morphPanel && typeof IntersectionObserver !== 'undefined') {
    const morphObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          morphInView = entry.isIntersecting;
        }
      },
      { threshold: 0.05 }
    );
    morphObserver.observe(morphPanel);
  }

  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.setInterval(() => {
      if (document.hidden || !morphInView || userTouchedMorph || morphPanel?.matches(':hover')) {
        return;
      }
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

          <div data-sf="col gap:2.5 p:3.5 radius:xl bg:surface-2 border">
            <div data-sf="row between center gap:2">
              <span data-sf="text:xs font:bold">Live @layer Precedence Demo</span>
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

        <div data-sf="code-window | @lg:span:7">
          <header>
            <span id="sd-lang"></span>
            <button id="sd-copy" type="button" data-sf="btn xs ghost">Copy</button>
          </header>
          <pre id="sd-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto min-h:290px text:#c7d3e6"></pre>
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

  tabsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-sd]');
    if (!btn) return;
    const found = SHOWDOWN_APPROACHES.find((a) => a.id === btn.dataset.sd);
    if (found) {
      active = found;
      render();
    }
  });

  const render = () => {
    tabsEl.querySelectorAll<HTMLButtonElement>('button[data-sd]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.sd === active.id));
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
  logoTrigger?.addEventListener('click', () => {
    starfield?.triggerShower(7);
  });

  const showcaseRoot = document.getElementById('showcase-gallery-root');
  const showcaseCtrl = showcaseRoot ? mountShowcaseGallery(showcaseRoot) : null;
  if (showcaseCtrl) {
    window.addEventListener('beforeunload', () => showcaseCtrl.destroy());
  }

  const heroCtrl = mountHeroInteractions(starfield);

  const showdownRoot = document.getElementById('showdown-root');
  if (showdownRoot) mountShowdown(showdownRoot);

  const playgroundRoot = document.getElementById('playground-root');
  const pgCtrl = playgroundRoot
    ? mountPlayground(playgroundRoot, (t, l) => void copyToClipboard(t, l))
    : null;

  const refactorRoot = document.getElementById('refactor-root');
  const refactorCtrl = refactorRoot
    ? mountRefactorizer(
        refactorRoot,
        (t, l) => void copyToClipboard(t, l),
        (sfSrc, htmlSrc) => pgCtrl?.loadCustom(sfSrc, htmlSrc)
      )
    : null;

  const tutorialRoot = document.getElementById('tutorial-root');
  const tutorialCtrl = tutorialRoot
    ? mountTutorial(
        tutorialRoot,
        (t, l) => void copyToClipboard(t, l),
        (sfSrc, htmlSrc) => pgCtrl?.loadCustom(sfSrc, htmlSrc)
      )
    : null;

  const compoundRoot = document.getElementById('compound-lab-root');
  const compoundCtrl = compoundRoot
    ? mountCompoundLab(
        compoundRoot,
        (t, l) => void copyToClipboard(t, l),
        (sfSrc, htmlSrc) => pgCtrl?.loadCustom(sfSrc, htmlSrc)
      )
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
    themeToggleBtn?.setAttribute(
      'aria-label',
      nextTheme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'
    );
    heroCtrl.applyMoodForTheme();
    refactorCtrl?.syncTheme(nextTheme);
    tutorialCtrl?.syncTheme(nextTheme);
    pgCtrl?.syncTheme(nextTheme);
    compoundCtrl?.syncTheme(nextTheme);
    dynCtrl?.syncTheme(nextTheme);
    vizCtrl?.syncTheme(nextTheme);
    studioCtrl?.syncTheme(nextTheme);
  };

  const flipTheme = () => {
    const current = htmlEl.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    updateSiteTheme(current === 'dark' ? 'light' : 'dark');
  };
  themeToggleBtn?.addEventListener('click', flipTheme);

  // X-Ray data-sf Inspector Toggle + Live Unclipped @layer Breakdown HUD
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
      <span id="sf-xray-tag" data-sf="mono text:xs font:bold text:#38d9f0">X-Ray @layer Inspector</span>
      <button id="sf-xray-close" type="button" data-sf="btn xs ghost | !px:2 !py:0.5 mono text:#cbd5e1">ESC &times;</button>
    </header>
    <div id="sf-xray-body" data-sf="col gap:2 p:3.5 text:xs">
      <span data-sf="text:#93a5c2">Hover or focus any element on this page to inspect its live <code>data-sf</code> attribute and <code>@layer</code> resolution. Click an element to copy its recipe.</span>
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
      xrayBtn.textContent = next === 'on' ? 'X-Ray: ON' : 'X-Ray';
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
            <code data-sf="mono text:xs text:#d5dfef truncate">${escapeHtml(toks.join(' '))}</code>
          </div>
        `
      )
      .join('');

    xrayBodyEl.innerHTML = `
      <code data-sf="p:2 radius:lg bg:#050812 border border:#1c2844 mono text:xs text:#38d9f0 truncate">data-sf="${escapeHtml(rawAttr)}"</code>
      <div data-sf="col gap:1">${layerRows}</div>
      <span data-sf="text:xs text:#93a5c2">Click element to copy recipe</span>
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
      title: 'Open Live Theme Showcase Gallery',
      subtitle: '#showcase (looping accordion hero of themed StarfallCSS sub-apps)',
      badge: 'New',
      run: () => jumpTo('#showcase'),
    },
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
      subtitle: '#playground (11 presets + Share Link + Shadow-DOM compiler)',
      badge: 'Jump',
      run: () => jumpTo('#playground'),
    },
    {
      id: 'nav-cl',
      group: 'Navigate',
      title: 'Jump to Compound @slot & Typegen .d.ts Lab',
      subtitle: '#compound-lab (single-attribute @slots, variant slots, IDE autocomplete)',
      badge: 'Jump',
      run: () => jumpTo('#compound-lab'),
    },
    {
      id: 'nav-arch',
      group: 'Navigate',
      title: 'Jump to Adoption Ladder & 0 KB vs. 2 KB Boundary',
      subtitle: '#architecture (progressive learning curve & static CSS boundary)',
      badge: 'Jump',
      run: () => jumpTo('#architecture'),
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
        subtitle: `1-line sf.brand('${m.swatch}', '${m.accent}')`,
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

import { initStarfallRuntime } from '../../src/runtime/index.js';

interface PalettePreset {
  name: string;
  primary: string;
  accent: string;
}

const PALETTES: PalettePreset[] = [
  { name: 'Nebula Indigo', primary: '#818cf8', accent: '#22d3ee' },
  { name: 'Emerald Aurora', primary: '#10b981', accent: '#38bdf8' },
  { name: 'Solar Amber', primary: '#f59e0b', accent: '#fb7185' },
  { name: 'Rose Supernova', primary: '#f43f5e', accent: '#a855f7' },
];

const RADIUS_SCALES: Record<string, string> = {
  sharp: '0.25rem',
  balanced: '0.75rem',
  rounded: '1.25rem',
  pill: '2rem',
};

const STUDIO_TEMPLATES = `
@template studio-card {
  @apply col gap:3.5 p:5 transition;
  background: $color.surface;
  border: 1px solid $color.border;
  border-radius: var(--studio-radius, 1rem);

  @slot header {
    @apply row between center pb:2.5;
    border-bottom: 1px solid $color.border;
  }

  @slot footer {
    @apply row between center pt:2.5;
    border-top: 1px solid $color.border;
  }
}

@template studio-btn {
  @apply inline-row middle gap:2 px:4 py:2 text:sm font:semibold transition select:none;
  cursor: pointer;
  border-radius: calc(var(--studio-radius, 0.75rem) * 0.75);
  background: $color.primary | darken(42%);
  color: #eef2ff;
  border: 1px solid $color.primary | alpha(55%);

  @state hover {
    background: $color.primary | darken(34%);
    transform: translateY(-1px);
  }

  @state busy {
    opacity: 0.72;
    cursor: progress;
  }

  @variant soft {
    background: $color.primary | alpha(15%);
    color: $color.primary | darken(38%);
    border-color: $color.primary | alpha(38%);

    @dark {
      color: $color.primary | lighten(14%);
    }
  }
}

@template studio-pill-primary {
  @apply px:2.5 py:0.5 pill text:xs font:semibold;
  background: $color.primary | alpha(15%);
  color: $color.primary | darken(38%);

  @dark {
    color: $color.primary | lighten(14%);
  }
}

@template studio-accent-code {
  @apply text:xs font:mono font:semibold;
  color: $color.accent | darken(38%);

  @dark {
    color: $color.accent | lighten(10%);
  }
}

@template studio-input {
  @apply w:full px:3.5 py:2 text:sm transition;
  border-radius: calc(var(--studio-radius, 0.75rem) * 0.65);
  background: $color.surface-2;
  color: $color.fg;
  border: 1px solid $color.border-strong;

  @state invalid {
    border-color: $color.danger;
    background: $color.danger | alpha(10%);
  }
}

@template swatch-chip {
  @apply col between p:2.5 text:xs font:mono border;
  border-radius: calc(var(--studio-radius, 0.75rem) * 0.75);
  min-height: 76px;

  @slot span {
    padding: 2px 6px;
    border-radius: 5px;
    width: fit-content;
    background: rgb(6 10 22 / 0.62);
    color: #dce4f2;
    backdrop-filter: blur(4px);
  }
}

@template sw-base {
  background: $color.primary;
}
@template sw-alpha15 {
  background: $color.primary | alpha(15%);
  border-color: $color.primary | alpha(35%);
}
@template sw-alpha35 {
  background: $color.primary | alpha(35%);
  border-color: $color.primary | alpha(55%);
}
@template sw-lighten {
  background: $color.primary | lighten(20%);
}
@template sw-darken {
  background: $color.primary | darken(24%);
}
@template sw-mix {
  background: $color.primary | mix($color.accent, 50%);
}
`;

export function mountThemeStudio(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let primary = PALETTES[0].primary;
  let accent = PALETTES[0].accent;
  let radiusKey = 'rounded';
  let progressPct = 72;
  let isInvalid = false;
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  container.innerHTML = `
    <div data-sf="col gap:5">
      <!-- Top Studio Controls Bar -->
      <div data-sf="glass-panel | gap:4">
        <div data-sf="row wrap between center gap:4">
          <div data-sf="row wrap center gap:2" id="ts-palettes"></div>
          <button id="ts-copy-theme" type="button" data-sf="btn sm accent">
            Copy @theme Block
          </button>
        </div>

        <div data-sf="grid cols:1 @md:cols:3 gap:4 pt:1">
          <label data-sf="row between center p:3 radius:xl bg:surface-2 border">
            <span data-sf="text:xs font:semibold">$color.primary</span>
            <div data-sf="row center gap:2">
              <code id="ts-primary-hex" data-sf="text:xs font:mono text:muted">${primary}</code>
              <input id="ts-primary-picker" type="color" value="${primary}" />
            </div>
          </label>

          <label data-sf="row between center p:3 radius:xl bg:surface-2 border">
            <span data-sf="text:xs font:semibold">$color.accent</span>
            <div data-sf="row center gap:2">
              <code id="ts-accent-hex" data-sf="text:xs font:mono text:muted">${accent}</code>
              <input id="ts-accent-picker" type="color" value="${accent}" />
            </div>
          </label>

          <div data-sf="row between center p:3 radius:xl bg:surface-2 border">
            <span data-sf="text:xs font:semibold">Corner Scale</span>
            <div data-sf="row gap:1" id="ts-radii">
              <button type="button" data-r="sharp" data-sf="tab-pill | !px:2 !py:1" aria-selected="false">Sharp</button>
              <button type="button" data-r="balanced" data-sf="tab-pill | !px:2 !py:1" aria-selected="false">Mid</button>
              <button type="button" data-r="rounded" data-sf="tab-pill | !px:2 !py:1" aria-selected="true">Round</button>
              <button type="button" data-r="pill" data-sf="tab-pill | !px:2 !py:1" aria-selected="false">Pill</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Isolated Live Shadow-DOM Bento Showcase driven by Browser Micro-Runtime -->
      <div id="ts-shadow-host" data-sf="w:full radius:2xl overflow:hidden border"></div>
    </div>
  `;

  const palettesEl = container.querySelector<HTMLElement>('#ts-palettes')!;
  const primaryPicker = container.querySelector<HTMLInputElement>('#ts-primary-picker')!;
  const accentPicker = container.querySelector<HTMLInputElement>('#ts-accent-picker')!;
  const primaryHex = container.querySelector<HTMLElement>('#ts-primary-hex')!;
  const accentHex = container.querySelector<HTMLElement>('#ts-accent-hex')!;
  const radiiEl = container.querySelector<HTMLElement>('#ts-radii')!;
  const copyBtn = container.querySelector<HTMLButtonElement>('#ts-copy-theme')!;
  const shadowHost = container.querySelector<HTMLElement>('#ts-shadow-host')!;

  const shadow = shadowHost.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <div id="ts-root" data-theme="${mode}" data-sf="col gap:5 p:5 bg:bg text:fg">
      <!-- Live Twig Pipe-Filter Swatches -->
      <div data-sf="col gap:2.5">
        <div data-sf="row between center">
          <span data-sf="text:xs font:bold uppercase tracking:wider text:muted">
            Live Twig Pipe-Filter Evaluation (native oklab color-mix)
          </span>
        </div>
        <div data-sf="grid cols:2 @sm:cols:3 @lg:cols:6 gap:3">
          <div data-sf="swatch-chip sw-base">
            <span>$color.primary</span>
            <span>Base</span>
          </div>
          <div data-sf="swatch-chip sw-alpha15">
            <span>| alpha(15%)</span>
            <span>Surface tint</span>
          </div>
          <div data-sf="swatch-chip sw-alpha35">
            <span>| alpha(35%)</span>
            <span>Border glow</span>
          </div>
          <div data-sf="swatch-chip sw-lighten">
            <span>| lighten(20%)</span>
            <span>Highlight</span>
          </div>
          <div data-sf="swatch-chip sw-darken">
            <span>| darken(24%)</span>
            <span>Deep shade</span>
          </div>
          <div data-sf="swatch-chip sw-mix">
            <span>| mix($accent)</span>
            <span>50% blend</span>
          </div>
        </div>
      </div>

      <!-- Interactive Bento Cards -->
      <div data-sf="grid cols:1 @md:cols:3 gap:4">
        <!-- Card 1: Zero-JS ARIA Busy State -->
        <div data-sf="studio-card">
          <header>
            <span data-sf="text:sm font:bold">Zero-JS ARIA States</span>
            <span data-sf="studio-pill-primary">aria-busy</span>
          </header>
          <p data-sf="m:0 text:xs text:muted leading:relaxed">
            Click below to toggle native <code>aria-busy="true"</code>. No class concatenation needed.
          </p>
          <div data-sf="row gap:2 mt:auto">
            <button id="ts-busy-btn" type="button" data-sf="studio-btn">
              Publish Theme
            </button>
            <button type="button" data-sf="studio-btn soft">
              Preview
            </button>
          </div>
        </div>

        <!-- Card 2: Single-Attribute Live Dynamic Value -->
        <div data-sf="studio-card">
          <header>
            <span data-sf="text:sm font:bold">Single-Attribute Reactivity</span>
            <code id="ts-pct-badge" data-sf="studio-accent-code">w:72%</code>
          </header>
          <p data-sf="m:0 text:xs text:muted leading:relaxed">
            Drag the slider: the micro-runtime compiles dynamic <code>w:\${pct}%</code> inside <code>data-sf</code> on the fly!
          </p>
          <div data-sf="w:full h:3 pill bg:surface-2 overflow:hidden">
            <div id="ts-bar" data-sf="h:full pill bg:primary transition w:72%"></div>
          </div>
          <input id="ts-slider" class="sf-range" type="range" min="5" max="100" value="72" />
        </div>

        <!-- Card 3: ARIA Invalid Form State & @slot Footer -->
        <div data-sf="studio-card">
          <header>
            <span data-sf="text:sm font:bold">Semantic @slot & Validation</span>
          </header>
          <input
            id="ts-email-input"
            type="text"
            value="hello@starfall.dev"
            data-sf="studio-input"
            aria-invalid="false"
            aria-label="Demo email input"
          />
          <footer>
            <span id="ts-valid-msg" data-sf="text:xs text:muted">aria-invalid="false"</span>
            <button id="ts-toggle-invalid" type="button" data-sf="studio-btn soft | !px:3 !py:1 !text:xs">
              Toggle Invalid
            </button>
          </footer>
        </div>
      </div>
    </div>
  `;

  // Boot our real browser micro-runtime inside the ShadowRoot!
  const runtime = initStarfallRuntime({
    root: shadow,
    templates: STUDIO_TEMPLATES,
  });

  const tsRoot = shadow.querySelector<HTMLElement>('#ts-root')!;
  const busyBtn = shadow.querySelector<HTMLButtonElement>('#ts-busy-btn')!;
  const slider = shadow.querySelector<HTMLInputElement>('#ts-slider')!;
  const bar = shadow.querySelector<HTMLElement>('#ts-bar')!;
  const pctBadge = shadow.querySelector<HTMLElement>('#ts-pct-badge')!;
  const emailInput = shadow.querySelector<HTMLInputElement>('#ts-email-input')!;
  const validMsg = shadow.querySelector<HTMLElement>('#ts-valid-msg')!;
  const toggleInvalidBtn = shadow.querySelector<HTMLButtonElement>('#ts-toggle-invalid')!;

  const syncCustomVars = () => {
    shadowHost.setAttribute('data-theme', mode);
    tsRoot.setAttribute('data-theme', mode);
    tsRoot.style.setProperty('--sf-color-primary', primary);
    tsRoot.style.setProperty('--sf-color-accent', accent);
    tsRoot.style.setProperty('--studio-radius', RADIUS_SCALES[radiusKey] ?? '1rem');
    primaryHex.textContent = primary;
    accentHex.textContent = accent;
    primaryPicker.value = primary;
    accentPicker.value = accent;
  };

  palettesEl.innerHTML = PALETTES.map(
    (p, i) => `
      <button
        type="button"
        data-p-idx="${i}"
        data-sf="btn xs"
      >
        <span style="width:10px;height:10px;border-radius:99px;background:${p.primary};display:inline-block;"></span>
        ${p.name}
      </button>
    `
  ).join('');

  palettesEl.querySelectorAll<HTMLButtonElement>('button[data-p-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = PALETTES[Number(btn.dataset.pIdx)];
      if (p) {
        primary = p.primary;
        accent = p.accent;
        syncCustomVars();
      }
    });
  });

  primaryPicker.addEventListener('input', () => {
    primary = primaryPicker.value;
    syncCustomVars();
  });

  accentPicker.addEventListener('input', () => {
    accent = accentPicker.value;
    syncCustomVars();
  });

  radiiEl.querySelectorAll<HTMLButtonElement>('button[data-r]').forEach((btn) => {
    btn.addEventListener('click', () => {
      radiusKey = btn.dataset.r ?? 'rounded';
      radiiEl.querySelectorAll<HTMLButtonElement>('button[data-r]').forEach((b) => {
        b.setAttribute('aria-selected', String(b === btn));
      });
      syncCustomVars();
    });
  });

  busyBtn.addEventListener('click', () => {
    if (busyBtn.getAttribute('aria-busy') === 'true') return;
    busyBtn.setAttribute('aria-busy', 'true');
    busyBtn.textContent = 'Publishing...';
    setTimeout(() => {
      busyBtn.setAttribute('aria-busy', 'false');
      busyBtn.textContent = 'Published!';
      setTimeout(() => {
        busyBtn.textContent = 'Publish Theme';
      }, 1100);
    }, 1000);
  });

  slider.addEventListener('input', () => {
    progressPct = Number(slider.value);
    const widthToken = `w:${progressPct}%`;
    pctBadge.textContent = widthToken;
    bar.setAttribute('data-sf', `h:full pill bg:primary transition ${widthToken}`);
    runtime.ensureTokens([widthToken]);
  });

  toggleInvalidBtn.addEventListener('click', () => {
    isInvalid = !isInvalid;
    emailInput.setAttribute('aria-invalid', String(isInvalid));
    validMsg.textContent = `aria-invalid="${isInvalid}"`;
  });

  copyBtn.addEventListener('click', () => {
    const snippet = `@theme {\n  $color.primary: ${primary};\n  $color.accent: ${accent};\n  $radius.xl: ${RADIUS_SCALES[radiusKey]};\n}`;
    onCopy(snippet, '@theme snippet');
  });

  syncCustomVars();

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      syncCustomVars();
    },
  };
}

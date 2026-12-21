import { evaluateValueExpression } from '../../src/core/filters.js';
import { sf } from '../../src/helper/sf.js';
import { initStarfallRuntime } from '../../src/runtime/index.js';
import { escapeHtml, highlightStarfallCode } from './highlight.js';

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
@import "starfall:ui";

@template studio-card extends ui-card {
  @block layout {
    @apply col gap:3.5 p:5;
  }
  @block surface {
    @parent;
    border-radius: var(--studio-radius, 1rem);
  }
}

@template studio-btn extends ui-btn {
  @block surface {
    background: $color.primary | darken(42%);
    color: #eef2ff;
    border: 1px solid $color.primary | alpha(55%);
  }
  border-radius: calc(var(--studio-radius, 0.75rem) * 0.75);

  @state hover {
    background: $color.primary | darken(34%);
    transform: translateY(-1px);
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

@template studio-input extends ui-input {
  border-radius: calc(var(--studio-radius, 0.75rem) * 0.65);
}

@template swatch-chip {
  @apply col between p:2.5 text:xs font:mono border;
  border-radius: calc(var(--studio-radius, 0.75rem) * 0.75);
  min-height: 76px;

  @slot span {
    padding: 2px 6px;
    border-radius: 5px;
    width: fit-content;
    background: rgb(6 10 22 / 0.74);
    color: #dce4f2;
    backdrop-filter: blur(4px);
  }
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
  let motionSpeed = 1.25;
  let minTrackPx = 210;
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  container.innerHTML = `
    <div data-sf="col gap:5">
      <div data-sf="glass-panel | gap:4">
        <div data-sf="row wrap between center gap:4">
          <div data-sf="row wrap center gap:2" id="ts-palettes"></div>
          <button id="ts-copy-theme" type="button" data-sf="btn sm accent">
            Copy @theme Block
          </button>
        </div>

        <div data-sf="grid cols:1 @lg:cols:3 gap:4 pt:1">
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

          <div data-sf="row wrap between center gap:2 p:3 radius:xl bg:surface-2 border">
            <span data-sf="text:xs font:semibold">Corner Scale</span>
            <div data-sf="row wrap gap:1" id="ts-radii" role="group" aria-label="Corner radius scale">
              <button type="button" data-r="sharp" data-sf="tab-pill | !px:2 !py:1" aria-pressed="false">Sharp</button>
              <button type="button" data-r="balanced" data-sf="tab-pill | !px:2 !py:1" aria-pressed="false">Mid</button>
              <button type="button" data-r="rounded" data-sf="tab-pill | !px:2 !py:1" aria-pressed="true">Round</button>
              <button type="button" data-r="pill" data-sf="tab-pill | !px:2 !py:1" aria-pressed="false">Pill</button>
            </div>
          </div>
        </div>
      </div>

      <div id="ts-shadow-host" data-sf="w:full radius:2xl overflow:hidden border"></div>

      <div data-sf="glass-panel | gap:4">
        <div data-sf="row wrap between center gap:3">
          <div data-sf="col gap:0.5">
            <span data-sf="text:xs font:bold uppercase tracking:wider text:accent">
              Beyond Color: Non-Color Pipe Pipelines
            </span>
            <h3 data-sf="m:0 text:base @md:text:lg font:extrabold">
              Motion Choreography, Intrinsic Grids, Bounded Math &amp; The 3-Pipe Rule
            </h3>
          </div>
          <span data-sf="badge primary | mono">0.0 KB Build-Time Evaluation</span>
        </div>

        <div data-sf="grid cols:1 @md:cols:2 gap:3">
          <label data-sf="row between center gap:3 p:3 radius:xl bg:surface-2 border">
            <div data-sf="row center gap:2">
              <span data-sf="text:xs font:semibold">$speed multiplier</span>
              <code id="ts-nc-speed-val" data-sf="mono text:xs text:accent">1.25x</code>
            </div>
            <input
              id="ts-nc-speed"
              type="range"
              min="0.6"
              max="2.0"
              step="0.05"
              value="1.25"
              data-sf="w:36 accent:primary pointer"
            />
          </label>

          <label data-sf="row between center gap:3 p:3 radius:xl bg:surface-2 border">
            <div data-sf="row center gap:2">
              <span data-sf="text:xs font:semibold">$track min width</span>
              <code id="ts-nc-track-val" data-sf="mono text:xs text:primary">210px</code>
            </div>
            <input
              id="ts-nc-track"
              type="range"
              min="150"
              max="280"
              step="10"
              value="210"
              data-sf="w:36 accent:primary pointer"
            />
          </label>
        </div>

        <div id="ts-nc-grid" data-sf="grid cols:1 @lg:cols:2 gap:3.5"></div>

        <div data-sf="grid cols:1 @lg:cols:2 gap:3.5 p:3.5 radius:xl bg:bg/65 border">
          <div data-sf="col gap:1.5">
            <div data-sf="row center gap:2">
              <span data-sf="badge warning | mono">Avoid 6+ Pipe One-Liners</span>
              <span data-sf="text:xs text:muted">Harder to scan when over-chained</span>
            </div>
            <pre data-sf="m:0 p:2.5 radius:lg bg:#050812 border border:#1c2844 mono text:xs text:#cbd5e1 overflow-x:auto"><code>${highlightStarfallCode('// Too dense on one line:\ngrid-template-columns: $base | scale(1.1) | add(12px) | fluid(280px) | autofit;')}</code></pre>
          </div>

          <div data-sf="col gap:1.5">
            <div data-sf="row center gap:2">
              <span data-sf="badge success | mono">The 3-Pipe Rule: Promote to @vars</span>
              <span data-sf="text:xs text:muted">Linear 2-to-3 stage pipelines</span>
            </div>
            <pre data-sf="m:0 p:2.5 radius:lg bg:#050812 border border:#1c2844 mono text:xs text:#cbd5e1 overflow-x:auto"><code>${highlightStarfallCode('@vars {\n  $card-min: 210px | fluid(270px);\n}\ngrid-template-columns: $card-min | autofit;')}</code></pre>
          </div>
        </div>
      </div>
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
  const ncSpeedInput = container.querySelector<HTMLInputElement>('#ts-nc-speed')!;
  const ncTrackInput = container.querySelector<HTMLInputElement>('#ts-nc-track')!;
  const ncSpeedVal = container.querySelector<HTMLElement>('#ts-nc-speed-val')!;
  const ncTrackVal = container.querySelector<HTMLElement>('#ts-nc-track-val')!;
  const ncGrid = container.querySelector<HTMLElement>('#ts-nc-grid')!;

  const shadow = shadowHost.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <div id="ts-root" data-theme="${mode}" data-sf="col gap:5 p:5 bg:bg text:fg">
      <div data-sf="col gap:2.5">
        <div data-sf="row between center">
          <span data-sf="text:xs font:bold uppercase tracking:wider text:muted">
            Live Twig Pipe-Filter Evaluation (native oklab color-mix)
          </span>
        </div>
        <div data-sf="grid cols:2 @sm:cols:3 @lg:cols:6 gap:3">
          <div data-sf="swatch-chip | bg:primary">
            <span>$color.primary</span>
            <span>Base</span>
          </div>
          <div data-sf="swatch-chip | bg:primary/15 border:primary/35">
            <span>| alpha(15%)</span>
            <span>Surface tint</span>
          </div>
          <div data-sf="swatch-chip | bg:primary/35 border:primary/55">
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

      <div data-sf="grid cols:1 @lg:cols:3 gap:4">
        <div data-sf="studio-card">
          <header>
            <span data-sf="text:sm font:bold">Zero-JS ARIA States</span>
            <span data-sf="studio-pill-primary">aria-busy</span>
          </header>
          <p data-sf="m:0 text:xs text:muted leading:relaxed">
            Click below to toggle native <code>aria-busy="true"</code>. No class concatenation needed.
          </p>
          <div data-sf="row wrap gap:2 mt:auto">
            <button id="ts-busy-btn" type="button" data-sf="studio-btn">
              Publish Theme
            </button>
            <button type="button" data-sf="studio-btn soft">
              Preview
            </button>
          </div>
        </div>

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
          <input id="ts-slider" data-sf="accent:primary pointer" type="range" min="5" max="100" value="72" />
        </div>

        <div data-sf="studio-card">
          <header>
            <span data-sf="text:sm font:bold">Semantic @slot &amp; Validation</span>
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

  initStarfallRuntime({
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
    sf.brand(primary, accent, { target: tsRoot, mode });
    tsRoot.style.setProperty('--studio-radius', RADIUS_SCALES[radiusKey] ?? '1rem');
    primaryHex.textContent = primary;
    accentHex.textContent = accent;
    primaryPicker.value = primary;
    accentPicker.value = accent;
  };

  const renderNonColorPipes = () => {
    const speedStr = motionSpeed.toFixed(2).replace(/\.?0+$/, '');
    const trackStr = `${minTrackPx}px`;
    const maxTrackStr = `${minTrackPx + 60}px`;
    ncSpeedVal.textContent = `${speedStr}x`;
    ncTrackVal.textContent = trackStr;

    const scope = { speed: speedStr, track: trackStr };
    const pipelines = [
      {
        domain: '1. Motion Choreography (transition)',
        prop: 'transition',
        expr: `160ms | scale($speed) | ease(spring) | delay(20ms) | for(transform, opacity)`,
      },
      {
        domain: '2. Intrinsic Responsive Grid (autofit)',
        prop: 'grid-template-columns',
        expr: `${trackStr} | fluid(${maxTrackStr}) | autofit`,
      },
      {
        domain: '3. Bounded Layout Math (clamp)',
        prop: 'width',
        expr: `$track | scale(1.25) | add(1.5rem) | clamp(15rem, 42vw)`,
      },
      {
        domain: '4. Optical Glass & Specular Bevel',
        prop: 'backdrop-filter',
        expr: `12px | fluid(20px) | blur | saturate(165%) | contrast(104%)`,
      },
    ];

    ncGrid.innerHTML = pipelines
      .map((item) => {
        const compiledCss = `${item.prop}: ${evaluateValueExpression(item.expr, scope)};`;
        const sourceLine = `${item.prop}: ${item.expr};`;
        return `
          <button
            type="button"
            data-copy-pipe="${escapeHtml(sourceLine)}"
            data-sf="col gap:2 p:3.5 radius:xl bg:surface-2/80 border hover:border:primary/55 pointer transition align:left"
            title="Click to copy Starfall pipe expression"
          >
            <div data-sf="row between center gap:2 w:full">
              <span data-sf="text:xs font:bold text:fg">${escapeHtml(item.domain)}</span>
              <span data-sf="mono text:xs text:accent">Copy</span>
            </div>
            <code data-sf="mono text:xs text:primary break-all">${escapeHtml(sourceLine)}</code>
            <div data-sf="p:2 radius:lg bg:#050812 border border:#1c2844 mono text:xs text:#93a5c2 break-all w:full">
              -&gt; ${escapeHtml(compiledCss)}
            </div>
          </button>
        `;
      })
      .join('');
  };

  ncGrid.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-copy-pipe]');
    if (!btn) return;
    const line = btn.getAttribute('data-copy-pipe') ?? '';
    onCopy(line, 'non-color pipe expression');
  });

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
        b.setAttribute('aria-pressed', String(b === btn));
      });
      syncCustomVars();
    });
  });

  let busyResetTimer = 0;
  busyBtn.addEventListener('click', () => {
    if (busyBtn.getAttribute('aria-busy') === 'true') return;
    if (busyResetTimer) {
      window.clearTimeout(busyResetTimer);
      busyResetTimer = 0;
    }
    busyBtn.setAttribute('aria-busy', 'true');
    busyBtn.textContent = 'Publishing...';
    window.setTimeout(() => {
      busyBtn.setAttribute('aria-busy', 'false');
      busyBtn.textContent = 'Published!';
      busyResetTimer = window.setTimeout(() => {
        busyResetTimer = 0;
        if (busyBtn.getAttribute('aria-busy') !== 'true') {
          busyBtn.textContent = 'Publish Theme';
        }
      }, 1100);
    }, 1000);
  });

  slider.addEventListener('input', () => {
    progressPct = Number(slider.value);
    const widthToken = `w:${progressPct}%`;
    pctBadge.textContent = widthToken;
    bar.setAttribute('data-sf', `h:full pill bg:primary transition ${widthToken}`);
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

  let ncRafId = 0;
  const scheduleNonColorPipes = () => {
    if (ncRafId) return;
    ncRafId = window.requestAnimationFrame(() => {
      ncRafId = 0;
      renderNonColorPipes();
    });
  };

  ncSpeedInput.addEventListener('input', () => {
    motionSpeed = Number(ncSpeedInput.value);
    scheduleNonColorPipes();
  });

  ncTrackInput.addEventListener('input', () => {
    minTrackPx = Number(ncTrackInput.value);
    scheduleNonColorPipes();
  });

  syncCustomVars();
  renderNonColorPipes();

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      syncCustomVars();
    },
  };
}

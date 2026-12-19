import { sf } from '../../src/helper/sf.js';
import { initStarfallRuntime } from '../../src/runtime/index.js';
import { highlightStarfallCode } from './highlight.js';

const DYNAMIC_LAB_TEMPLATES = `
@template holo-pass {
  @vars {
    $rx: 0deg;
    $ry: 0deg;
    $gx: 50%;
    $gy: 50%;
  }

  @apply relative col between p:6 radius:2xl overflow:hidden select:none;
  min-height: 230px;
  background:
    radial-gradient(240px circle at $gx $gy, ($color.accent | alpha(30%)), transparent 70%),
    linear-gradient(135deg, ($color.surface-2 | alpha(92%)), ($color.surface | alpha(96%)));
  border: 1px solid $color.primary | alpha(48%);
  box-shadow:
    0 20px 45px -15px rgb(0 0 0 / 0.5),
    0 0 32px -6px ($color.primary | alpha(35%));
  transform: perspective(900px) rotateX($rx) rotateY($ry);
  transition: transform 90ms ease-out, border-color 180ms ease;
}

@template reactive-tile {
  @vars {
    $hue: $color.primary;
  }
  @apply col gap:2.5 p:5 radius:xl border transition;
  background: $color.surface;
  border-color: $color.border;

  @variant featured {
    background: $hue | alpha(14%);
    border-color: $hue | alpha(55%);
  }

  @variant glowing {
    box-shadow: 0 0 32px -4px ($hue | alpha(48%));
  }
}

@template cq-card {
  @apply col gap:4 p:5 radius:2xl bg:surface border;
}
`;

export function mountDynamicLab(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  const builderFlags: Record<string, boolean> = {
    featured: true,
    glowing: true,
    glass: false,
    pill: false,
    'animate:float': false,
  };
  let builderPad = 6;
  let builderHue = '#22d3ee';
  let cqWidth = 520;

  container.innerHTML = `
    <div data-sf="grid cols:1 @lg:cols:12 gap:5">
      <!-- Station 1: 120fps 3D Holographic Tilt Pass (@vars + sf.set) -->
      <div data-sf="glass-panel | gap:4 @lg:span:5">
        <div data-sf="row between center">
          <div data-sf="col gap:0.5">
            <span data-sf="text:xs font:bold uppercase tracking:wider text:accent">
              1. 120fps Reactive @vars + sf.set()
            </span>
            <h3 data-sf="m:0 text:lg font:bold">3D Holographic Developer Pass</h3>
          </div>
          <span data-sf="badge accent">Move Cursor</span>
        </div>

        <p data-sf="m:0 text:xs text:muted leading:relaxed">
          Move your pointer across the pass. <code>sf.set()</code> updates <code>$rx</code>, <code>$ry</code>, <code>$gx</code>, and <code>$gy</code> in-place on <code>data-sf</code> at 120fps with zero stylesheet bloat.
        </p>

        <div id="dl-holo-host" data-sf="w:full radius:2xl overflow:hidden"></div>

        <div data-sf="col gap:1.5 p:3 radius:xl bg:surface-2 border">
          <span data-sf="text:xs font:semibold text:muted">Live Single HTML Attribute:</span>
          <code id="dl-holo-attr" data-sf="font:mono text:xs text:accent truncate">
            data-sf="holo-pass | $rx:0deg $ry:0deg $gx:50% $gy:50%"
          </code>
        </div>

        <div data-sf="code-window">
          <header>
            <span>6-line pointer handler</span>
            <button id="dl-copy-holo" type="button" data-sf="btn xs ghost">Copy</button>
          </header>
          <pre id="dl-holo-code" data-sf="m:0 p:3.5 font:mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
        </div>
      </div>

      <!-- Right Column: Station 2 (Live sf() Builder) + Station 3 (Container Query Resizer) -->
      <div data-sf="col gap:5 @lg:span:7">
        <!-- Station 2: Interactive sf() Expression Builder -->
        <div data-sf="glass-panel | gap:4">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs font:bold uppercase tracking:wider text:primary">
                2. Zero-Ternary Reactivity
              </span>
              <h3 data-sf="m:0 text:lg font:bold">Interactive sf() &amp; sf.vars() Playground</h3>
            </div>
            <button id="dl-copy-sf" type="button" data-sf="btn xs accent">Copy sf() Call</button>
          </div>

          <div data-sf="row wrap gap:2" id="dl-flag-chips"></div>

          <div data-sf="grid cols:1 @sm:cols:2 gap:3">
            <label data-sf="row between center px:3 py:2 radius:xl bg:surface-2 border">
              <span data-sf="text:xs font:semibold">Dynamic pad: <code id="dl-pad-val" data-sf="font:mono text:primary">6</code></span>
              <input id="dl-pad-slider" class="sf-range" type="range" min="3" max="10" value="6" />
            </label>

            <label data-sf="row between center px:3 py:2 radius:xl bg:surface-2 border">
              <span data-sf="text:xs font:semibold">Reactive $hue</span>
              <div data-sf="row center gap:2">
                <code id="dl-hue-val" data-sf="text:xs font:mono text:accent">#22d3ee</code>
                <input id="dl-hue-picker" type="color" value="#22d3ee" />
              </div>
            </label>
          </div>

          <div id="dl-builder-host" data-sf="w:full radius:xl overflow:hidden border"></div>

          <div data-sf="code-window">
            <header>
              <span>Live JS Expression &amp; Resulting HTML Attribute</span>
            </header>
            <pre id="dl-builder-code" data-sf="m:0 p:3.5 font:mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
          </div>
        </div>

        <!-- Station 3: Component-Level Container Query Resizer -->
        <div data-sf="glass-panel | gap:3.5">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs font:bold uppercase tracking:wider text:accent">
                3. Modern CSS Container Queries in One Word
              </span>
              <h3 data-sf="m:0 text:lg font:bold">Parent Width Resizer (<code>container</code> + <code>@cq-md:row</code>)</h3>
            </div>
            <code id="dl-cq-readout" data-sf="badge primary | font:mono">520px (@cq-md active)</code>
          </div>

          <div data-sf="row center gap:3">
            <span data-sf="text:xs text:muted">260px</span>
            <input id="dl-cq-slider" class="sf-range" data-sf="grow" type="range" min="260" max="620" value="520" aria-label="Container width slider" />
            <span data-sf="text:xs text:muted">620px</span>
          </div>

          <div data-sf="middle p:3 radius:xl bg:bg/60 border overflow-x:auto">
            <div id="dl-cq-host" data-sf="w:full transition"></div>
          </div>
        </div>
      </div>
    </div>
  `;

  // 1. Setup Holographic Pass ShadowRoot
  const holoHost = container.querySelector<HTMLElement>('#dl-holo-host')!;
  const holoAttrEl = container.querySelector<HTMLElement>('#dl-holo-attr')!;
  const holoCodeEl = container.querySelector<HTMLElement>('#dl-holo-code')!;
  const copyHoloBtn = container.querySelector<HTMLButtonElement>('#dl-copy-holo')!;

  const holoSnippet = `pass.addEventListener('pointermove', (e) => {
  const r = pass.getBoundingClientRect();
  const rx = (((e.clientY - r.top) / r.height - 0.5) * -16).toFixed(1) + 'deg';
  const ry = (((e.clientX - r.left) / r.width - 0.5) * 16).toFixed(1) + 'deg';
  sf.set(pass, { $rx: rx, $ry: ry, $gx: \`\${e.offsetX}px\`, $gy: \`\${e.offsetY}px\` });
});`;
  holoCodeEl.innerHTML = highlightStarfallCode(holoSnippet);
  copyHoloBtn.addEventListener('click', () => onCopy(holoSnippet, '3D Holo Pass handler'));

  const holoShadow = holoHost.attachShadow({ mode: 'open' });
  holoShadow.innerHTML = `
    <div id="holo-wrap" data-theme="${mode}" data-sf="p:3 bg:bg">
      <div id="holo-card" data-sf="holo-pass">
        <div data-sf="row between center">
          <span data-sf="px:2.5 py:1 pill text:xs font:bold bg:primary/20 text:primary">
            STARFALL // ALL-ACCESS
          </span>
          <span data-sf="font:mono text:xs text:muted">2026 EDITION</span>
        </div>

        <div data-sf="col gap:1 my:3">
          <strong data-sf="text:2xl font:extrabold tracking:tight">Christmas Morning DX</strong>
          <span data-sf="text:xs text:muted">Zero specificity wars. 120fps reactive @vars.</span>
        </div>

        <div data-sf="row between center pt:3 border-t text:xs font:mono text:accent">
          <span>@layer sf.templates</span>
          <span>OKLAB // HOLO</span>
        </div>
      </div>
    </div>
  `;
  initStarfallRuntime({ root: holoShadow, templates: DYNAMIC_LAB_TEMPLATES });

  const holoWrap = holoShadow.querySelector<HTMLElement>('#holo-wrap')!;
  const holoCard = holoShadow.querySelector<HTMLElement>('#holo-card')!;

  holoCard.addEventListener('pointermove', (e: PointerEvent) => {
    const rect = holoCard.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    const rx = `${((ny - 0.5) * -15).toFixed(1)}deg`;
    const ry = `${((nx - 0.5) * 15).toFixed(1)}deg`;
    const gx = `${Math.round(e.clientX - rect.left)}px`;
    const gy = `${Math.round(e.clientY - rect.top)}px`;

    const nextAttr = sf.set(holoCard, { $rx: rx, $ry: ry, $gx: gx, $gy: gy });
    holoAttrEl.textContent = `data-sf="${nextAttr}"`;
  });

  holoCard.addEventListener('pointerleave', () => {
    const nextAttr = sf.set(holoCard, {
      $rx: '0deg',
      $ry: '0deg',
      $gx: '50%',
      $gy: '50%',
    });
    holoAttrEl.textContent = `data-sf="${nextAttr}"`;
  });

  // 2. Setup Interactive sf() Expression Builder
  const chipsEl = container.querySelector<HTMLElement>('#dl-flag-chips')!;
  const padSlider = container.querySelector<HTMLInputElement>('#dl-pad-slider')!;
  const padValEl = container.querySelector<HTMLElement>('#dl-pad-val')!;
  const huePicker = container.querySelector<HTMLInputElement>('#dl-hue-picker')!;
  const hueValEl = container.querySelector<HTMLElement>('#dl-hue-val')!;
  const builderHost = container.querySelector<HTMLElement>('#dl-builder-host')!;
  const builderCodeEl = container.querySelector<HTMLElement>('#dl-builder-code')!;
  const copySfBtn = container.querySelector<HTMLButtonElement>('#dl-copy-sf')!;

  const builderShadow = builderHost.attachShadow({ mode: 'open' });
  builderShadow.innerHTML = `
    <div id="b-wrap" data-theme="${mode}" data-sf="p:4 bg:bg">
      <div id="b-tile" data-sf="reactive-tile">
        <div data-sf="row between center">
          <strong data-sf="text:base font:bold">Live Reactive Component</strong>
          <span data-sf="px:2.5 py:0.5 pill text:xs font:mono bg:surface-2">sf()</span>
        </div>
        <p data-sf="m:0 text:xs text:muted leading:relaxed">
          Toggle flags or adjust sliders above: one expression generates the clean single attribute and updates every oklab pipe filter live.
        </p>
      </div>
    </div>
  `;
  const builderRuntime = initStarfallRuntime({
    root: builderShadow,
    templates: DYNAMIC_LAB_TEMPLATES,
  });
  const bWrap = builderShadow.querySelector<HTMLElement>('#b-wrap')!;
  const bTile = builderShadow.querySelector<HTMLElement>('#b-tile')!;
  let latestSfSnippet = '';

  const renderBuilder = () => {
    chipsEl.innerHTML = Object.entries(builderFlags)
      .map(
        ([flag, on]) => `
        <button
          type="button"
          data-flag="${flag}"
          data-sf="tab-pill"
          aria-selected="${on}"
        >
          ${on ? '✓' : '+'} ${flag}
        </button>
      `
      )
      .join('');

    chipsEl.querySelectorAll<HTMLButtonElement>('button[data-flag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = btn.dataset.flag!;
        builderFlags[f] = !builderFlags[f];
        renderBuilder();
      });
    });

    const computedAttr = sf(
      'reactive-tile',
      builderFlags,
      { pad: builderPad },
      sf.vars({ hue: builderHue })
    );
    bTile.setAttribute('data-sf', computedAttr);
    bTile.style.setProperty('--sf-hue', builderHue);
    builderRuntime.ensureTokens([computedAttr]);

    padValEl.textContent = String(builderPad);
    hueValEl.textContent = builderHue;

    const flagsFormatted = Object.entries(builderFlags)
      .map(([k, v]) => `  ${/[^a-zA-Z0-9_$]/.test(k) ? `'${k}'` : k}: ${v}`)
      .join(',\n');

    latestSfSnippet = `const attr = sf('reactive-tile', {\n${flagsFormatted},\n  pad: ${builderPad},\n}, sf.vars({ hue: '${builderHue}' }));\n\n// Output -> data-sf="${computedAttr}"`;
    builderCodeEl.innerHTML = highlightStarfallCode(latestSfSnippet);
  };

  padSlider.addEventListener('input', () => {
    builderPad = Number(padSlider.value);
    renderBuilder();
  });
  huePicker.addEventListener('input', () => {
    builderHue = huePicker.value;
    renderBuilder();
  });
  copySfBtn.addEventListener('click', () => onCopy(latestSfSnippet, 'sf() reactive expression'));

  // 3. Setup Container Query Resizer
  const cqSlider = container.querySelector<HTMLInputElement>('#dl-cq-slider')!;
  const cqReadout = container.querySelector<HTMLElement>('#dl-cq-readout')!;
  const cqHost = container.querySelector<HTMLElement>('#dl-cq-host')!;
  const cqShadow = cqHost.attachShadow({ mode: 'open' });
  cqShadow.innerHTML = `
    <div id="cq-wrap" data-theme="${mode}" data-sf="container w:full">
      <div data-sf="cq-card | col @cq-md:row @cq-md:between @cq-md:center">
        <div data-sf="row center gap:3">
          <div data-sf="size:11 pill middle bg:primary/20 text:primary font:extrabold">
            SF
          </div>
          <div data-sf="col gap:0.5">
            <strong data-sf="text:sm font:bold">Container-Aware Widget</strong>
            <span data-sf="text:xs text:muted">Uses <code>@cq-md:row</code> instead of viewport media queries</span>
          </div>
        </div>
        <button type="button" data-sf="px:4 py:2 radius:lg bg:primary/20 text:primary border border:primary/45 text:xs font:semibold">
          Inspect Slot
        </button>
      </div>
    </div>
  `;
  initStarfallRuntime({ root: cqShadow, templates: DYNAMIC_LAB_TEMPLATES });
  const cqWrap = cqShadow.querySelector<HTMLElement>('#cq-wrap')!;

  const syncCqWidth = () => {
    cqHost.style.maxWidth = `${cqWidth}px`;
    const isWide = cqWidth >= 480;
    cqReadout.textContent = `${cqWidth}px (${isWide ? '@cq-md: row layout' : 'stacked col layout'})`;
    cqReadout.setAttribute('data-sf', isWide ? 'badge success | font:mono' : 'badge accent | font:mono');
  };

  cqSlider.addEventListener('input', () => {
    cqWidth = Number(cqSlider.value);
    syncCqWidth();
  });

  renderBuilder();
  syncCqWidth();

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      holoHost.setAttribute('data-theme', nextMode);
      holoWrap.setAttribute('data-theme', nextMode);
      builderHost.setAttribute('data-theme', nextMode);
      bWrap.setAttribute('data-theme', nextMode);
      cqHost.setAttribute('data-theme', nextMode);
      cqWrap.setAttribute('data-theme', nextMode);
    },
  };
}

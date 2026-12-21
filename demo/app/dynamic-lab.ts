import { sf } from '../../src/helper/sf.js';
import { initStarfallRuntime } from '../../src/runtime/index.js';
import { highlightStarfallCode } from './highlight.js';

const DYNAMIC_LAB_TEMPLATES = `
@import "starfall:ui";

@template holo-pass {
  @vars {
    $rx: 0deg;
    $ry: 0deg;
    $mx: 50%;
    $my: 50%;
  }

  @apply relative col between p:6 radius:2xl overflow:hidden select:none;
  min-height: 225px;
  background:
    radial-gradient(240px circle at $mx $my, ($color.accent | alpha(28%)), transparent 70%),
    linear-gradient(135deg, ($color.surface-2 | alpha(94%)), ($color.surface | alpha(97%)));
  border: 1px solid $color.primary | alpha(48%);
  box-shadow:
    0 18px 42px -14px rgb(0 0 0 / 0.45),
    0 0 30px -6px ($color.primary | alpha(30%));
  transform: perspective(900px) rotateX($rx) rotateY($ry);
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
    box-shadow: 0 0 30px -4px ($hue | alpha(42%));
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
  let bouncySpring = true;

  container.innerHTML = `
    <div data-sf="grid cols:1 @lg:cols:12 gap:5">
      <div data-sf="col gap:5 @lg:span:5">
        <div data-sf="glass-panel | gap:4">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs bold uppercase tracking:wider text:accent">
                1. Built-In Physics: sf.spring() + @vars
              </span>
              <h3 data-sf="m:0 text:lg bold">3D Spring-Physics Developer Pass</h3>
            </div>
            <button id="dl-spring-mode" type="button" data-sf="btn xs accent" title="Toggle spring damping">
              Feel: Bouncy Spring
            </button>
          </div>

          <p data-sf="m:0 text:xs text:muted leading:relaxed">
            Flick your cursor across and off the card: <code>sf.spring()</code> integrates real velocity-preserving Hooke's-law physics straight into <code>data-sf</code> with zero external libraries.
          </p>

          <div id="dl-holo-host" data-theme="${mode}" data-sf="w:full radius:2xl"></div>

          <div data-sf="col gap:1.5 p:3 radius:xl bg:surface-2 border">
            <span data-sf="text:xs semibold text:muted">Live Spring-Driven HTML Attribute:</span>
            <code id="dl-holo-attr" data-sf="mono text:xs text:accent truncate tabular-nums">
              data-sf="holo-pass $rx:0.0deg $ry:0.0deg $mx:160.0px $my:110.0px"
            </code>
          </div>

          <div data-sf="code-window">
            <header>
              <span>1-line sf.pointer() setup</span>
              <button id="dl-copy-holo" type="button" data-sf="btn xs ghost">Copy</button>
            </header>
            <pre id="dl-holo-code" data-sf="m:0 p:3.5 mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
          </div>
        </div>

        <div data-sf="glass-panel | gap:3.5">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs bold uppercase tracking:wider text:primary">
                2. Vanilla JS Reactive Proxy: sf.state()
              </span>
              <h3 data-sf="m:0 text:base bold">Mutate JS Property -&gt; Morph UI &amp; Skeleton</h3>
            </div>
            <button id="dl-fetch-btn" type="button" data-sf="btn xs primary">
              Simulate Fetch
            </button>
          </div>

          <div id="dl-state-card" data-sf="col gap:2.5 p:4 radius:xl bg:surface-2 border transition">
            <div id="dl-state-content" data-sf="row between center">
              <div data-sf="col gap:0.5">
                <strong id="dl-state-title" data-sf="text:sm bold">Edge Region: us-east-1</strong>
                <span id="dl-state-sub" data-sf="text:xs text:muted mono">p99 latency: 9.4 ms</span>
              </div>
              <span data-sf="badge success">Synced</span>
            </div>
            <div id="dl-state-skel" data-sf="hidden col gap:2">
              <div data-sf="skeleton h:4 w:2/3 radius:sm"></div>
              <div data-sf="skeleton h:3 w:1/2 radius:sm"></div>
            </div>
          </div>

          <code id="dl-state-readout" data-sf="mono text:xs text:muted">
            const ui = sf.state(card, { 'ring:accent': false });
          </code>
        </div>

        <div data-sf="glass-panel | gap:3.5">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs bold uppercase tracking:wider text:accent">
                5. Typed Recipes: sf.create() + SfVariantProps
              </span>
              <h3 data-sf="m:0 text:base bold">Replaces cva, clsx &amp; tailwind-merge</h3>
            </div>
            <button id="dl-copy-recipe" type="button" data-sf="btn xs ghost">Copy Recipe</button>
          </div>

          <div id="dl-recipe-controls" data-sf="row wrap gap:1.5"></div>

          <div data-sf="middle p:4 radius:xl bg:bg/60 border min-h:20">
            <button id="dl-recipe-btn" type="button">Deploy Production</button>
          </div>

          <div data-sf="code-window">
            <header>
              <span>Live sf.create() Call</span>
              <span data-sf="mono text:xs text:accent">0 deps</span>
            </header>
            <pre id="dl-recipe-code" data-sf="m:0 p:3 mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
          </div>
        </div>
      </div>

      <div data-sf="col gap:5 @lg:span:7">
        <div data-sf="glass-panel | gap:4">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs bold uppercase tracking:wider text:primary">
                3. Zero-Ternary Reactivity
              </span>
              <h3 data-sf="m:0 text:lg bold">Interactive sf() &amp; sf.vars() Playground</h3>
            </div>
            <button id="dl-copy-sf" type="button" data-sf="btn xs accent">Copy sf() Call</button>
          </div>

          <div data-sf="row wrap gap:2" id="dl-flag-chips"></div>

          <div data-sf="grid cols:1 @sm:cols:2 gap:3">
            <label data-sf="row between center px:3 py:2 radius:xl bg:surface-2 border">
              <span data-sf="text:xs semibold">Dynamic pad: <code id="dl-pad-val" data-sf="mono text:primary">6</code></span>
              <input id="dl-pad-slider" data-sf="accent:primary pointer" type="range" min="3" max="10" value="6" />
            </label>

            <label data-sf="row between center px:3 py:2 radius:xl bg:surface-2 border">
              <span data-sf="text:xs semibold">Reactive $hue</span>
              <div data-sf="row center gap:2">
                <code id="dl-hue-val" data-sf="text:xs mono text:accent">#22d3ee</code>
                <input id="dl-hue-picker" type="color" value="#22d3ee" />
              </div>
            </label>
          </div>

          <div id="dl-builder-host" data-theme="${mode}" data-sf="w:full radius:xl"></div>

          <div data-sf="code-window">
            <header>
              <span>Live JS Expression &amp; Resulting HTML Attribute</span>
            </header>
            <pre id="dl-builder-code" data-sf="m:0 p:3.5 mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
          </div>
        </div>

        <div data-sf="glass-panel | gap:3.5">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs bold uppercase tracking:wider text:accent">
                4. Modern CSS Container Queries in One Word
              </span>
              <h3 data-sf="m:0 text:lg bold">Parent Width Resizer (<code>container</code> + <code>@cq-md:row</code>)</h3>
            </div>
            <code id="dl-cq-readout" data-sf="badge primary | mono">520px (@cq-md active)</code>
          </div>

          <div data-sf="row center gap:3">
            <span data-sf="text:xs text:muted">260px</span>
            <input id="dl-cq-slider" data-sf="grow accent:primary pointer" type="range" min="260" max="620" value="520" aria-label="Container width slider" />
            <span data-sf="text:xs text:muted">620px</span>
          </div>

          <div data-sf="middle p:3.5 radius:xl bg:surface-2/50 border overflow-x:auto">
            <div id="dl-cq-host" data-theme="${mode}" data-sf="w:full radius:2xl overflow:hidden transition"></div>
          </div>
        </div>

        <div data-sf="glass-panel | gap:3.5">
          <div data-sf="row wrap between center gap:2">
            <div data-sf="col gap:0.5">
              <span data-sf="text:xs bold uppercase tracking:wider text:primary">
                6. Full Overlays: ui-dialog, ui-toast &amp; ui-tooltip
              </span>
              <h3 data-sf="m:0 text:base bold">Modals, Drawers, Sheets, Toasts &amp; Event Tooltips</h3>
            </div>
            <button id="dl-copy-modal" type="button" data-sf="btn xs ghost">Copy Modal HTML</button>
          </div>

          <div id="dl-modal-controls" data-sf="row wrap gap:1.5"></div>

          <div data-sf="row wrap between center gap:3 p:3.5 radius:xl bg:surface-2/70 border">
            <code id="dl-modal-attr" data-sf="mono text:xs text:accent">data-sf="ui-dialog lg glass"</code>
            <button id="dl-open-modal" type="button" data-sf="btn sm primary | hover:lift">
              Launch Live Modal
            </button>
          </div>

          <!-- Toast Ergonomics Bar -->
          <div data-sf="col gap:2 pt:2 border-t">
            <div data-sf="row wrap between center gap:2">
              <span data-sf="text:xs font:bold text:muted">Live Toasts (<code>sf.toast()</code> + pause-on-hover + <code>sf.toast.promise()</code>)</span>
            </div>
            <div data-sf="row wrap gap:1.5">
              <button id="dl-toast-success" type="button" data-sf="btn xs accent">Success Toast</button>
              <button id="dl-toast-action" type="button" data-sf="btn xs primary">Undo Action Toast</button>
              <button id="dl-toast-promise" type="button" data-sf="btn xs ghost | border border:border-strong">Async Promise Toast</button>
              <button id="dl-toast-danger" type="button" data-sf="btn xs danger">Danger Toast</button>
            </div>
          </div>

          <!-- Tooltip Ergonomics Bar -->
          <div data-sf="col gap:2 pt:2 border-t">
            <span data-sf="text:xs font:bold text:muted">Tooltips (Hover/Focus <code>ui-tooltip</code> + Click Popup <code>sf.tooltip()</code>)</span>
            <div data-sf="row wrap center gap:2">
              <button type="button" data-tooltip="Pure CSS top tooltip (0 KB JS)" data-sf="ui-btn xs | ui-tooltip">
                Hover: Top
              </button>
              <button type="button" data-tooltip="Bottom placement variant" data-sf="ui-btn xs | ui-tooltip bottom">
                Hover: Bottom
              </button>
              <button type="button" data-tooltip="Right placement + accent fill" data-sf="ui-btn xs | ui-tooltip right tip-accent">
                Hover: Right
              </button>
              <button id="dl-tip-event" type="button" data-sf="ui-btn primary xs | ui-tooltip tip-accent">
                Click: Event Popup
              </button>
            </div>
          </div>

          <dialog id="dl-live-dialog" data-sf="ui-dialog lg glass" aria-labelledby="dl-modal-title">
            <header>
              <div data-sf="row center gap:2">
                <span id="dl-modal-badge" data-sf="ui-badge primary">ui-dialog</span>
                <strong id="dl-modal-title" data-sf="text:sm font:bold text:fg">Deploy Edge Release</strong>
              </div>
              <button id="dl-modal-x" type="button" data-sf="ui-btn ghost xs" aria-label="Close modal">
                ESC
              </button>
            </header>
            <div data-sf="@body">
              <p data-sf="m:0 leading:relaxed">
                Native HTML <code>&lt;dialog&gt;</code> controlled by <code>sf.dialog()</code> with
                <code id="dl-modal-body-attr" data-sf="mono text:xs text:accent">data-sf="ui-dialog lg glass"</code>.
                Supports scrollable <code>@body</code>, pinned header/footer, static lock, and async <code>aria-busy</code>.
              </p>
              <div id="dl-modal-danger-box" data-sf="hidden col gap:2 p:3 radius:xl bg:danger/10 border border:danger/35">
                <label for="dl-modal-confirm-input" data-sf="text:xs font:semibold text:fg">
                  Destructive guard: type <code data-sf="mono text:danger">DELETE</code> to unlock confirm
                </label>
                <input id="dl-modal-confirm-input" type="text" placeholder="Type DELETE..." data-sf="ui-input" autocomplete="off" />
              </div>
              <div data-sf="row wrap gap:2 pt:1">
                <span data-sf="ui-badge success">ESC / Backdrop Close</span>
                <span data-sf="ui-badge accent">Scrollable @body</span>
                <span data-sf="ui-badge">Async busy state</span>
              </div>
            </div>
            <footer>
              <button id="dl-modal-cancel" type="button" data-sf="ui-btn ghost sm">Cancel</button>
              <button id="dl-modal-confirm" type="button" data-sf="ui-btn primary sm">Confirm &amp; Run Async</button>
            </footer>
          </dialog>
        </div>
      </div>
    </div>
  `;

  // 1. Setup Holographic Pass ShadowRoot with sf.spring()
  const holoHost = container.querySelector<HTMLElement>('#dl-holo-host')!;
  const holoAttrEl = container.querySelector<HTMLElement>('#dl-holo-attr')!;
  const holoCodeEl = container.querySelector<HTMLElement>('#dl-holo-code')!;
  const copyHoloBtn = container.querySelector<HTMLButtonElement>('#dl-copy-holo')!;
  const springModeBtn = container.querySelector<HTMLButtonElement>('#dl-spring-mode')!;

  const holoSnippet = `// One line wires pointermove, pointerleave, 3D tilt math, and Hooke spring physics!
const tracker = sf.pointer(pass, {
  tilt: 17,
  stiffness: 175,
  damping: 9,
});`;
  holoCodeEl.innerHTML = highlightStarfallCode(holoSnippet);
  copyHoloBtn.addEventListener('click', () => onCopy(holoSnippet, 'sf.pointer() 3D Holo Pass'));

  const holoShadow = holoHost.attachShadow({ mode: 'open' });
  holoShadow.innerHTML = `
    <div id="holo-wrap" data-theme="${mode}" data-sf="p:2.5">
      <div id="holo-card" data-sf="holo-pass">
        <div data-sf="row between center">
          <span data-sf="px:2.5 py:1 pill text:xs bold bg:primary/20 text:primary">
            STARFALL // SPRING ENGINE
          </span>
          <span data-sf="mono text:xs text:muted">v1.2 PHYSICS</span>
        </div>

        <div data-sf="col gap:1 my:3">
          <strong data-sf="text:2xl font:extrabold tracking:tight">Reactive Surface Engine</strong>
          <span data-sf="text:xs text:muted">Flick pointer off card to watch real spring oscillation.</span>
        </div>

        <div data-sf="row between center pt:3 border-t text:xs mono text:accent">
          <span>sf.spring()</span>
          <span>0 KB DEPS</span>
        </div>
      </div>
    </div>
  `;
  initStarfallRuntime({ root: holoShadow, templates: DYNAMIC_LAB_TEMPLATES });

  const holoWrap = holoShadow.querySelector<HTMLElement>('#holo-wrap')!;
  const holoCard = holoShadow.querySelector<HTMLElement>('#holo-card')!;

  const holoPointer = sf.pointer(holoCard, {
    tilt: 17,
    stiffness: 175,
    damping: 9,
    onUpdate(_vals, nextAttr) {
      holoAttrEl.textContent = `data-sf="${nextAttr}"`;
    },
  });

  springModeBtn.addEventListener('click', () => {
    bouncySpring = !bouncySpring;
    holoPointer.setConfig(
      bouncySpring
        ? { stiffness: 175, damping: 9 }
        : { stiffness: 250, damping: 24 }
    );
    springModeBtn.textContent = bouncySpring ? 'Feel: Bouncy Spring' : 'Feel: Crisp Damped';
  });

  // 4. Setup Reactive sf.state() Proxy + Skeleton Shimmer station
  const fetchBtn = container.querySelector<HTMLButtonElement>('#dl-fetch-btn')!;
  const stateCard = container.querySelector<HTMLElement>('#dl-state-card')!;
  const stateContent = container.querySelector<HTMLElement>('#dl-state-content')!;
  const stateSkel = container.querySelector<HTMLElement>('#dl-state-skel')!;
  const stateTitle = container.querySelector<HTMLElement>('#dl-state-title')!;
  const stateSub = container.querySelector<HTMLElement>('#dl-state-sub')!;
  const stateReadout = container.querySelector<HTMLElement>('#dl-state-readout')!;

  const regions = [
    { name: 'Edge Region: eu-central-1', latency: '12.1 ms' },
    { name: 'Edge Region: ap-northeast-1', latency: '18.7 ms' },
    { name: 'Edge Region: us-west-2', latency: '7.8 ms' },
    { name: 'Edge Region: us-east-1', latency: '9.4 ms' },
  ];
  let regionIdx = 0;

  const cardUi = sf.state(stateCard, {
    'ring:accent': false,
    'opacity:80': false,
  });

  fetchBtn.addEventListener('click', () => {
    if (fetchBtn.getAttribute('aria-busy') === 'true') return;
    fetchBtn.setAttribute('aria-busy', 'true');
    fetchBtn.textContent = 'Fetching...';

    // Mutate plain JS Proxy properties -> updates data-sf automatically!
    cardUi['ring:accent'] = true;
    cardUi['opacity:80'] = true;
    stateContent.setAttribute('data-sf', 'hidden');
    stateSkel.setAttribute('data-sf', 'col gap:2');
    stateReadout.textContent = "ui['ring:accent'] = true; // skeleton shimmer active";

    window.setTimeout(() => {
      const next = regions[regionIdx % regions.length];
      regionIdx++;
      stateTitle.textContent = next.name;
      stateSub.textContent = `p99 latency: ${next.latency}`;

      cardUi['ring:accent'] = false;
      cardUi['opacity:80'] = false;
      stateSkel.setAttribute('data-sf', 'hidden');
      stateContent.setAttribute('data-sf', 'row between center animate:pop');
      fetchBtn.setAttribute('aria-busy', 'false');
      fetchBtn.textContent = 'Simulate Fetch';
      stateReadout.textContent = "ui['ring:accent'] = false; // animate:pop complete";
    }, 780);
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
    <div id="b-wrap" data-theme="${mode}" data-sf="p:3">
      <div id="b-tile" data-sf="reactive-tile">
        <div data-sf="row between center">
          <strong data-sf="text:base bold">Live Reactive Component</strong>
          <span data-sf="px:2.5 py:0.5 pill text:xs mono bg:surface-2">sf()</span>
        </div>
        <p data-sf="m:0 text:xs text:muted leading:relaxed">
          Toggle flags or adjust sliders above: one expression generates the clean single attribute and updates every oklab pipe filter live.
        </p>
      </div>
    </div>
  `;
  initStarfallRuntime({
    root: builderShadow,
    templates: DYNAMIC_LAB_TEMPLATES,
  });
  const bWrap = builderShadow.querySelector<HTMLElement>('#b-wrap')!;
  const bTile = builderShadow.querySelector<HTMLElement>('#b-tile')!;
  let latestSfSnippet = '';

  chipsEl.innerHTML = Object.entries(builderFlags)
    .map(
      ([flag, on]) => `
      <button
        type="button"
        data-flag="${flag}"
        data-sf="tab-pill"
        aria-pressed="${on}"
      >
        ${on ? '✓' : '+'} ${flag}
      </button>
    `
    )
    .join('');

  const syncFlagChips = () => {
    chipsEl.querySelectorAll<HTMLButtonElement>('button[data-flag]').forEach((btn) => {
      const f = btn.dataset.flag!;
      const on = builderFlags[f];
      btn.setAttribute('aria-pressed', String(on));
      btn.textContent = `${on ? '✓' : '+'} ${f}`;
    });
  };

  const renderBuilder = () => {
    const computedAttr = sf(
      'reactive-tile',
      builderFlags,
      { pad: builderPad },
      sf.vars({ hue: builderHue })
    );
    bTile.setAttribute('data-sf', computedAttr);

    padValEl.textContent = String(builderPad);
    hueValEl.textContent = builderHue;

    const flagsFormatted = Object.entries(builderFlags)
      .map(([k, v]) => `  ${/[^a-zA-Z0-9_$]/.test(k) ? `'${k}'` : k}: ${v}`)
      .join(',\n');

    latestSfSnippet = `const attr = sf('reactive-tile', {\n${flagsFormatted},\n  pad: ${builderPad},\n}, sf.vars({ hue: '${builderHue}' }));\n\n// Output -> data-sf="${computedAttr}"`;
    builderCodeEl.innerHTML = highlightStarfallCode(latestSfSnippet);
  };

  chipsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-flag]');
    if (!btn) return;
    const f = btn.dataset.flag!;
    builderFlags[f] = !builderFlags[f];
    syncFlagChips();
    renderBuilder();
  });

  let builderRafId = 0;
  const scheduleBuilderRender = () => {
    if (builderRafId) return;
    builderRafId = window.requestAnimationFrame(() => {
      builderRafId = 0;
      renderBuilder();
    });
  };

  padSlider.addEventListener('input', () => {
    builderPad = Number(padSlider.value);
    scheduleBuilderRender();
  });
  huePicker.addEventListener('input', () => {
    builderHue = huePicker.value;
    scheduleBuilderRender();
  });
  copySfBtn.addEventListener('click', () => onCopy(latestSfSnippet, 'sf() reactive expression'));

  // 3. Setup Container Query Resizer (clean rounded card, centered SF avatar!)
  const cqSlider = container.querySelector<HTMLInputElement>('#dl-cq-slider')!;
  const cqReadout = container.querySelector<HTMLElement>('#dl-cq-readout')!;
  const cqHost = container.querySelector<HTMLElement>('#dl-cq-host')!;
  const cqShadow = cqHost.attachShadow({ mode: 'open' });
  cqShadow.innerHTML = `
    <div id="cq-wrap" data-theme="${mode}" data-sf="container w:full">
      <div data-sf="cq-card | col @cq-md:(row between center)">
        <div data-sf="row center gap:3">
          <div data-sf="size:11 shrink:0 pill middle bg:primary/20 text:primary font:extrabold">
            SF
          </div>
          <div data-sf="col gap:0.5">
            <strong data-sf="text:sm bold">Container-Aware Widget</strong>
            <span data-sf="text:xs text:muted">Uses grouped <code>@cq-md:(row between center)</code></span>
          </div>
        </div>
        <button id="dl-cq-inspect" type="button" data-sf="px:4 py:2 radius:lg bg:primary/20 text:primary border border:primary/45 text:xs semibold shrink:0 pointer transition hover:bg:primary/30">
          Copy @cq-md: Recipe
        </button>
      </div>
    </div>
  `;
  initStarfallRuntime({ root: cqShadow, templates: DYNAMIC_LAB_TEMPLATES });
  const cqWrap = cqShadow.querySelector<HTMLElement>('#cq-wrap')!;
  cqShadow.querySelector<HTMLButtonElement>('#dl-cq-inspect')?.addEventListener('click', () => {
    onCopy('cq-card | col @cq-md:(row between center)', '@cq-md: container query recipe');
  });

  const syncCqWidth = () => {
    cqHost.style.maxWidth = `${cqWidth}px`;
    const isWide = cqWidth >= 480;
    cqReadout.textContent = `${cqWidth}px (${isWide ? '@cq-md: row layout' : 'stacked col layout'})`;
    cqReadout.setAttribute('data-sf', isWide ? 'badge success | mono' : 'badge accent | mono');
  };

  cqSlider.addEventListener('input', () => {
    cqWidth = Number(cqSlider.value);
    syncCqWidth();
  });

  renderBuilder();
  syncCqWidth();

  // 5. Setup Interactive sf.create() Variant Recipe Builder
  const recipeControlsEl = container.querySelector<HTMLElement>('#dl-recipe-controls')!;
  const recipeBtnEl = container.querySelector<HTMLButtonElement>('#dl-recipe-btn')!;
  const recipeCodeEl = container.querySelector<HTMLElement>('#dl-recipe-code')!;
  const copyRecipeBtn = container.querySelector<HTMLButtonElement>('#dl-copy-recipe')!;

  const buttonRecipe = sf.create('btn', {
    variants: {
      tone: ['primary', 'accent', 'danger'],
      size: ['sm', 'lg'],
      pill: true,
    },
    defaults: {
      tone: 'primary',
      size: 'sm',
    },
  });

  let rTone: 'primary' | 'accent' | 'danger' = 'primary';
  let rSize: 'sm' | 'lg' = 'lg';
  let rPill = true;
  let rGroupedHover = true;

  const buildRecipeSnippet = () => {
    const over = rGroupedHover ? ", 'hover:(lift ring:accent)'" : '';
    return `const cta = sf.create('btn', {
  variants: { tone: ['primary', 'accent', 'danger'], size: ['sm', 'lg'], pill: true },
  defaults: { tone: 'primary', size: 'sm' },
});

cta({ tone: '${rTone}', size: '${rSize}', pill: ${rPill} }${over})
// -> "${buttonRecipe({ tone: rTone, size: rSize, pill: rPill }, rGroupedHover && 'hover:(lift ring:accent)')}"`;
  };

  const recipeTones: Array<'primary' | 'accent' | 'danger'> = ['primary', 'accent', 'danger'];
  recipeControlsEl.innerHTML = [
    ...recipeTones.map(
      (t) =>
        `<button type="button" data-rtone="${t}" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${rTone === t}">tone:${t}</button>`
    ),
    `<button type="button" id="dl-rsize" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${rSize === 'lg'}">size:${rSize}</button>`,
    `<button type="button" id="dl-rpill" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${rPill}">pill:${rPill}</button>`,
    `<button type="button" id="dl-rgroup" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${rGroupedHover}">hover:(...)</button>`,
  ].join('');

  const recipeSizeBtn = recipeControlsEl.querySelector<HTMLButtonElement>('#dl-rsize')!;
  const recipePillBtn = recipeControlsEl.querySelector<HTMLButtonElement>('#dl-rpill')!;
  const recipeGroupBtn = recipeControlsEl.querySelector<HTMLButtonElement>('#dl-rgroup')!;

  const renderRecipeStation = () => {
    const nextAttr = buttonRecipe(
      { tone: rTone, size: rSize, pill: rPill },
      sf(rGroupedHover && 'hover:(lift ring:accent)')
    );
    recipeBtnEl.setAttribute('data-sf', nextAttr);
    recipeCodeEl.innerHTML = highlightStarfallCode(buildRecipeSnippet());

    recipeControlsEl.querySelectorAll<HTMLButtonElement>('button[data-rtone]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.rtone === rTone));
    });
    recipeSizeBtn.setAttribute('aria-pressed', String(rSize === 'lg'));
    recipeSizeBtn.textContent = `size:${rSize}`;
    recipePillBtn.setAttribute('aria-pressed', String(rPill));
    recipePillBtn.textContent = `pill:${rPill}`;
    recipeGroupBtn.setAttribute('aria-pressed', String(rGroupedHover));
  };

  recipeControlsEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button');
    if (!target) return;
    if (target.dataset.rtone) {
      rTone = target.dataset.rtone as typeof rTone;
    } else if (target.id === 'dl-rsize') {
      rSize = rSize === 'lg' ? 'sm' : 'lg';
    } else if (target.id === 'dl-rpill') {
      rPill = !rPill;
    } else if (target.id === 'dl-rgroup') {
      rGroupedHover = !rGroupedHover;
    } else {
      return;
    }
    renderRecipeStation();
  });

  copyRecipeBtn.addEventListener('click', () => {
    onCopy(buildRecipeSnippet(), 'sf.create() recipe');
  });

  renderRecipeStation();

  // 6. Setup Interactive Native <dialog> Modal + Toast + Tooltip Station
  const modalControlsEl = container.querySelector<HTMLElement>('#dl-modal-controls')!;
  const modalAttrEl = container.querySelector<HTMLElement>('#dl-modal-attr')!;
  const modalBodyAttrEl = container.querySelector<HTMLElement>('#dl-modal-body-attr')!;
  const modalBadgeEl = container.querySelector<HTMLElement>('#dl-modal-badge')!;
  const modalDangerBox = container.querySelector<HTMLElement>('#dl-modal-danger-box')!;
  const modalConfirmInput = container.querySelector<HTMLInputElement>('#dl-modal-confirm-input')!;
  const openModalBtn = container.querySelector<HTMLButtonElement>('#dl-open-modal')!;
  const copyModalBtn = container.querySelector<HTMLButtonElement>('#dl-copy-modal')!;
  const liveDialog = container.querySelector<HTMLDialogElement>('#dl-live-dialog')!;
  const modalXBtn = container.querySelector<HTMLButtonElement>('#dl-modal-x')!;
  const modalCancelBtn = container.querySelector<HTMLButtonElement>('#dl-modal-cancel')!;
  const modalConfirmBtn = container.querySelector<HTMLButtonElement>('#dl-modal-confirm')!;

  const toastSuccessBtn = container.querySelector<HTMLButtonElement>('#dl-toast-success')!;
  const toastActionBtn = container.querySelector<HTMLButtonElement>('#dl-toast-action')!;
  const toastPromiseBtn = container.querySelector<HTMLButtonElement>('#dl-toast-promise')!;
  const toastDangerBtn = container.querySelector<HTMLButtonElement>('#dl-toast-danger')!;
  const tipEventBtn = container.querySelector<HTMLButtonElement>('#dl-tip-event')!;

  type ModalVariant = 'sm' | 'lg' | 'drawer' | 'sheet' | 'full';
  const modalVariants: ModalVariant[] = ['sm', 'lg', 'drawer', 'sheet', 'full'];
  let mVariant: ModalVariant = 'lg';
  let mGlass = true;
  let mDanger = false;
  let mLocked = false;

  modalControlsEl.innerHTML = [
    ...modalVariants.map(
      (v) =>
        `<button type="button" data-mvar="${v}" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${mVariant === v}">${v}</button>`
    ),
    `<button type="button" id="dl-mglass" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${mGlass}">glass</button>`,
    `<button type="button" id="dl-mdanger" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${mDanger}">danger</button>`,
    `<button type="button" id="dl-mlock" data-sf="tab-pill | !px:2.5 !py:1 mono" aria-pressed="${mLocked}">static-lock</button>`,
  ].join('');

  const modalGlassBtn = modalControlsEl.querySelector<HTMLButtonElement>('#dl-mglass')!;
  const modalDangerBtn = modalControlsEl.querySelector<HTMLButtonElement>('#dl-mdanger')!;
  const modalLockBtn = modalControlsEl.querySelector<HTMLButtonElement>('#dl-mlock')!;

  const dialogCtrl = sf.dialog(liveDialog, {
    backdropClose: true,
    onClose(returnVal) {
      if (returnVal === 'confirmed') {
        sf.toast({
          title: mDanger ? 'Cluster Deleted' : 'Edge Release Shipped',
          body: 'Modal resolved with returnValue="confirmed".',
          tone: mDanger ? 'danger' : 'success',
        });
      }
    },
  });

  const currentModalAttr = () =>
    sf('ui-dialog', mVariant, mGlass && 'glass', mDanger && 'danger');

  const syncConfirmGuard = () => {
    const blocked = mDanger && modalConfirmInput.value.trim() !== 'DELETE';
    modalConfirmBtn.disabled = blocked;
  };

  const syncModalStation = () => {
    const nextAttr = currentModalAttr();
    liveDialog.setAttribute('data-sf', nextAttr);
    modalAttrEl.textContent = `data-sf="${nextAttr}"`;
    modalBodyAttrEl.textContent = `data-sf="${nextAttr}"`;
    modalBadgeEl.setAttribute('data-sf', mDanger ? 'ui-badge danger' : 'ui-badge primary');
    modalConfirmBtn.setAttribute('data-sf', mDanger ? 'ui-btn danger sm' : 'ui-btn primary sm');
    sf.set(modalDangerBox, { hidden: !mDanger });
    dialogCtrl.setLocked(mLocked);
    syncConfirmGuard();

    modalControlsEl.querySelectorAll<HTMLButtonElement>('button[data-mvar]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.mvar === mVariant));
    });
    modalGlassBtn.setAttribute('aria-pressed', String(mGlass));
    modalDangerBtn.setAttribute('aria-pressed', String(mDanger));
    modalLockBtn.setAttribute('aria-pressed', String(mLocked));
  };

  modalControlsEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button');
    if (!target) return;
    if (target.dataset.mvar) {
      mVariant = target.dataset.mvar as ModalVariant;
    } else if (target.id === 'dl-mglass') {
      mGlass = !mGlass;
    } else if (target.id === 'dl-mdanger') {
      mDanger = !mDanger;
    } else if (target.id === 'dl-mlock') {
      mLocked = !mLocked;
    } else {
      return;
    }
    syncModalStation();
  });

  modalConfirmInput.addEventListener('input', syncConfirmGuard);

  openModalBtn.addEventListener('click', () => {
    modalConfirmInput.value = '';
    modalConfirmBtn.textContent = mDanger ? 'Delete Permanently' : 'Confirm & Run Async';
    syncModalStation();
    void dialogCtrl.open();
  });

  modalXBtn.addEventListener('click', () => dialogCtrl.close('cancel'));
  modalCancelBtn.addEventListener('click', () => dialogCtrl.close('cancel'));
  modalConfirmBtn.addEventListener('click', () => {
    if (modalConfirmBtn.getAttribute('aria-busy') === 'true') return;
    dialogCtrl.setBusy(true);
    modalConfirmBtn.setAttribute('aria-busy', 'true');
    modalConfirmBtn.textContent = 'Running...';
    modalCancelBtn.disabled = true;
    modalXBtn.disabled = true;

    window.setTimeout(() => {
      dialogCtrl.setBusy(false);
      modalConfirmBtn.removeAttribute('aria-busy');
      modalCancelBtn.disabled = false;
      modalXBtn.disabled = false;
      dialogCtrl.close('confirmed');
    }, 650);
  });

  // Live Toast triggers (references ui-toast-stack & ui-toast tones for static tree-shaking)
  toastSuccessBtn.addEventListener('click', () => {
    sf.toast({
      title: 'Compiled in 14ms',
      body: 'Zero warnings across 15 scanned templates. Hover to pause timer.',
      tone: 'success',
      glass: true,
    });
  });

  toastActionBtn.addEventListener('click', () => {
    sf.toast({
      title: 'Archived 3 Stale Rules',
      body: 'Click Undo to restore before auto-dismiss.',
      tone: 'primary',
      action: {
        label: 'Undo',
        onClick: () => sf.toast({ title: 'Restored 3 rules', tone: 'success', duration: 2400 }),
      },
    });
  });

  toastPromiseBtn.addEventListener('click', () => {
    const fakeDeploy = new Promise<string>((resolve) =>
      window.setTimeout(() => resolve('38 regions'), 950)
    );
    void sf.toast.promise(fakeDeploy, {
      loading: { title: 'Propagating edge CSS...', body: 'Uploading compiled @layer bundle' },
      success: (regions) => ({ title: 'Live across ' + regions, body: 'All edge nodes synced.' }),
      error: 'Propagation failed',
    });
  });

  toastDangerBtn.addEventListener('click', () => {
    sf.toast({
      title: 'Rate Limit Warning',
      body: 'Token bucket reached 92% on us-east-1.',
      tone: 'danger',
    });
  });

  let tipClickCount = 0;
  tipEventBtn.addEventListener('click', () => {
    tipClickCount++;
    sf.tooltip(tipEventBtn, `Triggered via event #${tipClickCount}!`, {
      duration: 1800,
      accent: true,
    });
  });

  copyModalBtn.addEventListener('click', () => {
    const attr = currentModalAttr();
    const snippet = `<dialog id="myModal" data-sf="${attr}">
  <header>
    <strong data-sf="text:sm bold">Deploy Edge Release</strong>
    <form method="dialog"><button data-sf="ui-btn ghost xs">ESC</button></form>
  </header>
  <div data-sf="@body">
    <p data-sf="m:0">Scrollable body with pinned header and footer.</p>
  </div>
  <footer>
    <form method="dialog" data-sf="row gap:2">
      <button data-sf="ui-btn ghost sm">Cancel</button>
      <button data-sf="ui-btn primary sm">Confirm</button>
    </form>
  </footer>
</dialog>

// 1-line Promise controller (backdrop dismiss, static lock, async busy):
// const modal = sf.dialog(myModal);
// const result = await modal.open();`;
    onCopy(snippet, 'ui-dialog + sf.dialog() snippet');
  });

  syncModalStation();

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

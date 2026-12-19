import '../styles/starfall-site.sf.css';
import { mountCheatSheet } from './cheatsheet.js';
import { mountFrameworkHub } from './frameworks.js';
import { mountPlayground } from './playground.js';
import { SHOWDOWN_APPROACHES } from './presets.js';
import { mountThemeStudio } from './theme-studio.js';
import { mountCascadeVisualizer } from './visualizer.js';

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
          <pre id="sd-code" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto [min-height:290px] text:#e2e8f0"></pre>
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
    codeEl.textContent = active.code;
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

function bootstrap(): void {
  const htmlEl = document.documentElement;

  // Mount all interactive sections
  const showdownRoot = document.getElementById('showdown-root');
  if (showdownRoot) mountShowdown(showdownRoot);

  const playgroundRoot = document.getElementById('playground-root');
  const pgCtrl = playgroundRoot
    ? mountPlayground(playgroundRoot, (t, l) => void copyToClipboard(t, l))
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

  // Theme Toggle (Dark / Light)
  const themeToggleBtn = document.getElementById('site-theme-toggle');
  const themeLabel = document.getElementById('site-theme-label');
  const updateSiteTheme = (nextTheme: 'dark' | 'light') => {
    htmlEl.setAttribute('data-theme', nextTheme);
    if (themeLabel) {
      themeLabel.textContent = nextTheme === 'dark' ? 'Dark' : 'Light';
    }
    pgCtrl?.syncTheme(nextTheme);
    vizCtrl?.syncTheme(nextTheme);
    studioCtrl?.syncTheme(nextTheme);
  };

  themeToggleBtn?.addEventListener('click', () => {
    const current = htmlEl.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    updateSiteTheme(current === 'dark' ? 'light' : 'dark');
  });

  // X-Ray data-sf Inspector Toggle
  const xrayBtn = document.getElementById('site-xray-toggle');
  xrayBtn?.addEventListener('click', () => {
    const isOn = htmlEl.getAttribute('data-xray') === 'on';
    const next = isOn ? 'off' : 'on';
    htmlEl.setAttribute('data-xray', next);
    xrayBtn.setAttribute('data-sf', next === 'on' ? 'btn sm accent' : 'btn sm ghost');
    xrayBtn.textContent = next === 'on' ? 'X-Ray: ON (Hover UI)' : 'X-Ray data-sf';
  });

  // Hero install snippet copy
  const heroCopyBtn = document.getElementById('hero-copy-install');
  heroCopyBtn?.addEventListener('click', () => {
    void copyToClipboard('npm install starfallcss', 'install command');
  });
}

bootstrap();

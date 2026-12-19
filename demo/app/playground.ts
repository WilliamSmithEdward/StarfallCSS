import { compileStarfall, type CompiledLayers } from '../../src/index.js';
import { highlightStarfallCode } from './highlight.js';
import { PLAYGROUND_PRESETS } from './presets.js';

type LayerFilter = 'all' | keyof CompiledLayers;

export function mountPlayground(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let activePreset = PLAYGROUND_PRESETS[0];
  let activeLayer: LayerFilter = 'all';
  let previewTheme: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  let previewWidth = '100%';

  container.innerHTML = `
    <div data-sf="col gap:5">
      <!-- Preset Selector Strip -->
      <div data-sf="row wrap between center gap:3">
        <div id="pg-presets" data-sf="row wrap gap:2" role="tablist" aria-label="Playground starter presets"></div>
        <div data-sf="row center gap:2">
          <button id="pg-reset" type="button" data-sf="btn sm ghost">Reset Preset</button>
        </div>
      </div>

      <!-- Main Studio Grid: Left Editors + Right Preview & CSS Output -->
      <div data-sf="grid cols:1 @lg:cols:2 gap:5">
        <!-- Left Column: .sf.css + HTML Editors -->
        <div data-sf="col gap:4">
          <div data-sf="code-window">
            <header>
              <div data-sf="row center gap:2">
                <span data-sf="size:2.5 pill bg:primary"></span>
                <span>styles.sf.css</span>
              </div>
              <span id="pg-tpl-count" data-sf="text:xs text:subtle">0 templates</span>
            </header>
            <textarea
              id="pg-sf-editor"
              data-sf="code-editor"
              spellcheck="false"
              aria-label="Starfall template editor"
            ></textarea>
            <div
              id="pg-diag-banner"
              data-sf="hidden px:4 py:2 text:xs mono border-t bg:warning/12 text:warning"
            ></div>
          </div>

          <div data-sf="code-window">
            <header>
              <div data-sf="row center gap:2">
                <span data-sf="size:2.5 pill bg:accent"></span>
                <span>component.html (single data-sf attribute)</span>
              </div>
              <span id="pg-util-count" data-sf="text:xs text:subtle">0 inline utilities</span>
            </header>
            <textarea
              id="pg-html-editor"
              data-sf="code-editor | [min-height:210px]"
              spellcheck="false"
              aria-label="HTML markup editor"
            ></textarea>
          </div>
        </div>

        <!-- Right Column: Isolated Live Preview + Compiled @layer CSS Inspector -->
        <div data-sf="col gap:4">
          <div data-sf="glass-panel | !p:0 overflow:hidden">
            <div data-sf="row wrap between center gap:2 px:4 py:2.5 border-b bg:surface-2/60">
              <div data-sf="row center gap:2 shrink:0">
                <span data-sf="size:2 pill bg:success shrink:0"></span>
                <span data-sf="text:xs font:semibold nowrap-text">Live Shadow-DOM Sandbox</span>
              </div>
              <div data-sf="row center gap:1.5 shrink:0">
                <div data-sf="row center gap:0.5 p:0.5 radius:lg bg:surface-3/65 border">
                  <button type="button" data-width="100%" class="pg-width-btn" data-sf="tab-pill | !px:2.5 !py:1 !radius:md" aria-selected="true">Full</button>
                  <button type="button" data-width="460px" class="pg-width-btn" data-sf="tab-pill | !px:2.5 !py:1 !radius:md" aria-selected="false">Tablet</button>
                  <button type="button" data-width="340px" class="pg-width-btn" data-sf="tab-pill | !px:2.5 !py:1 !radius:md" aria-selected="false">Mobile</button>
                </div>
                <button id="pg-theme-btn" type="button" data-sf="btn xs ghost" title="Toggle sandbox light/dark">
                  Sandbox: Dark
                </button>
              </div>
            </div>

            <div data-sf="middle p:4 min-h:64 bg:bg/60 overflow-x:auto">
              <div id="pg-preview-frame" data-sf="w:full transition [min-height:240px] radius:xl overflow:hidden border"></div>
            </div>
          </div>

          <!-- Compiled @layer CSS Output Inspector (Clean two-tier header + single-row layer filter bar!) -->
          <div data-sf="code-window" data-theme="dark">
            <header>
              <div data-sf="row center gap:2">
                <span data-sf="size:2.5 pill bg:secondary shrink:0"></span>
                <span data-sf="nowrap-text">compiled-output.css</span>
              </div>
              <div data-sf="row center gap:2.5 shrink:0">
                <span id="pg-diag-badge" data-sf="badge success | !py:0.5 !px:2.5">0 warnings</span>
                <span id="pg-byte-size" data-sf="text:xs text:subtle nowrap-text">0 B</span>
                <button id="pg-copy-css" type="button" data-sf="btn xs accent">Copy CSS</button>
              </div>
            </header>
            <div
              id="pg-layer-tabs"
              role="tablist"
              aria-label="Filter compiled cascade layers"
              data-sf="row nowrap center gap:1 px:3 py:2 border-b overflow-x:auto scrollbar:none bg:#090f1f"
            >
              <span data-sf="text:xs mono text:subtle pr:1 nowrap-text">@layer:</span>
              <button type="button" data-layer="all" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="true">All</button>
              <button type="button" data-layer="templates" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">templates</button>
              <button type="button" data-layer="slots" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">slots</button>
              <button type="button" data-layer="variants" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">variants</button>
              <button type="button" data-layer="utilities" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">utilities</button>
              <button type="button" data-layer="states" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">states</button>
              <button type="button" data-layer="overrides" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">overrides</button>
            </div>
            <pre id="pg-css-output" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto [max-height:240px] text:#cbd5e1"></pre>
          </div>
        </div>
      </div>
    </div>
  `;

  const presetsEl = container.querySelector<HTMLElement>('#pg-presets')!;
  const sfEditor = container.querySelector<HTMLTextAreaElement>('#pg-sf-editor')!;
  const htmlEditor = container.querySelector<HTMLTextAreaElement>('#pg-html-editor')!;
  const previewHost = container.querySelector<HTMLElement>('#pg-preview-frame')!;
  const cssOutputEl = container.querySelector<HTMLElement>('#pg-css-output')!;
  const tplCountEl = container.querySelector<HTMLElement>('#pg-tpl-count')!;
  const utilCountEl = container.querySelector<HTMLElement>('#pg-util-count')!;
  const byteSizeEl = container.querySelector<HTMLElement>('#pg-byte-size')!;
  const diagBadgeEl = container.querySelector<HTMLElement>('#pg-diag-badge')!;
  const diagBannerEl = container.querySelector<HTMLElement>('#pg-diag-banner')!;
  const themeBtn = container.querySelector<HTMLButtonElement>('#pg-theme-btn')!;
  const resetBtn = container.querySelector<HTMLButtonElement>('#pg-reset')!;
  const copyCssBtn = container.querySelector<HTMLButtonElement>('#pg-copy-css')!;
  const layerTabsEl = container.querySelector<HTMLElement>('#pg-layer-tabs')!;

  const shadow = previewHost.attachShadow({ mode: 'open' });
  let latestCss = '';
  let latestDisplayedCss = '';

  const enableTabKey = (textarea: HTMLTextAreaElement) => {
    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        textarea.value = `${textarea.value.slice(0, start)}  ${textarea.value.slice(end)}`;
        textarea.selectionStart = textarea.selectionEnd = start + 2;
        compileAndRender();
      }
    });
  };

  enableTabKey(sfEditor);
  enableTabKey(htmlEditor);

  const renderPresetButtons = () => {
    presetsEl.innerHTML = PLAYGROUND_PRESETS.map(
      (p) => `
        <button
          type="button"
          role="tab"
          data-preset-id="${p.id}"
          data-sf="tab-pill"
          aria-selected="${p.id === activePreset.id}"
          title="${p.tagline}"
        >
          ${p.title}
        </button>
      `
    ).join('');

    presetsEl.querySelectorAll<HTMLButtonElement>('button[data-preset-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = PLAYGROUND_PRESETS.find((p) => p.id === btn.dataset.presetId);
        if (found) {
          activePreset = found;
          sfEditor.value = found.sfSource;
          htmlEditor.value = found.htmlSource;
          renderPresetButtons();
          compileAndRender();
        }
      });
    });
  };

  const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  const compileAndRender = () => {
    const result = compileStarfall(sfEditor.value, {
      content: [htmlEditor.value],
    });
    latestCss = result.css;

    // Update Shadow DOM Sandbox
    previewHost.setAttribute('data-theme', previewTheme);
    previewHost.style.maxWidth = previewWidth;
    shadow.innerHTML = `
      <style>
        ${result.css}
        .sandbox-surface {
          min-height: 240px;
          background: var(--sf-color-bg);
          color: var(--sf-color-fg);
          font-family: var(--sf-font-sans);
          padding: 0.5rem;
          transition: background 160ms ease, color 160ms ease;
        }
      </style>
      <div class="sandbox-surface" data-theme="${previewTheme}">
        ${htmlEditor.value}
      </div>
    `;

    // Metrics
    tplCountEl.textContent = `${result.templates.length} template${result.templates.length === 1 ? '' : 's'}`;
    utilCountEl.textContent = `${result.matchedUtilities.length} inline token${result.matchedUtilities.length === 1 ? '' : 's'}`;

    const displayedCss =
      activeLayer === 'all'
        ? result.css
        : result.layers[activeLayer]?.trim()
          ? `@layer sf.${activeLayer} {\n${result.layers[activeLayer]}\n}`
          : `/* @layer sf.${activeLayer} is empty for this snippet */`;

    latestDisplayedCss = displayedCss;
    cssOutputEl.innerHTML = highlightStarfallCode(displayedCss);
    byteSizeEl.textContent = formatBytes(new TextEncoder().encode(displayedCss).length);

    if (result.diagnostics.length === 0) {
      diagBadgeEl.setAttribute('data-sf', 'badge success | !py:0.5 !px:2.5');
      diagBadgeEl.textContent = '0 warnings';
      diagBannerEl.setAttribute('data-sf', 'hidden');
      diagBannerEl.textContent = '';
    } else {
      diagBadgeEl.setAttribute('data-sf', 'badge warning | !py:0.5 !px:2.5');
      diagBadgeEl.textContent = `${result.diagnostics.length} hint${result.diagnostics.length > 1 ? 's' : ''}`;
      const msg = result.diagnostics.map((d) => d.message).join(' | ');
      diagBadgeEl.title = msg;
      diagBannerEl.setAttribute(
        'data-sf',
        'px:4 py:2 text:xs mono border-t bg:warning/14 text:warning'
      );
      diagBannerEl.textContent = msg;
    }
  };

  sfEditor.value = activePreset.sfSource;
  htmlEditor.value = activePreset.htmlSource;
  themeBtn.textContent = `Sandbox: ${previewTheme === 'dark' ? 'Dark' : 'Light'}`;

  sfEditor.addEventListener('input', compileAndRender);
  htmlEditor.addEventListener('input', compileAndRender);

  resetBtn.addEventListener('click', () => {
    sfEditor.value = activePreset.sfSource;
    htmlEditor.value = activePreset.htmlSource;
    compileAndRender();
  });

  themeBtn.addEventListener('click', () => {
    previewTheme = previewTheme === 'dark' ? 'light' : 'dark';
    themeBtn.textContent = `Sandbox: ${previewTheme === 'dark' ? 'Dark' : 'Light'}`;
    compileAndRender();
  });

  container.querySelectorAll<HTMLButtonElement>('.pg-width-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      previewWidth = btn.dataset.width ?? '100%';
      container.querySelectorAll<HTMLButtonElement>('.pg-width-btn').forEach((b) => {
        b.setAttribute('aria-selected', String(b === btn));
      });
      compileAndRender();
    });
  });

  layerTabsEl.querySelectorAll<HTMLButtonElement>('button[data-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLayer = (btn.dataset.layer as LayerFilter) ?? 'all';
      layerTabsEl.querySelectorAll<HTMLButtonElement>('button[data-layer]').forEach((b) => {
        b.setAttribute('aria-selected', String(b === btn));
      });
      compileAndRender();
    });
  });

  copyCssBtn.addEventListener('click', () => {
    const textToCopy = latestDisplayedCss || latestCss;
    onCopy(textToCopy, 'Compiled Starfall CSS');
  });

  renderPresetButtons();
  compileAndRender();

  return {
    syncTheme(mode) {
      previewTheme = mode;
      themeBtn.textContent = `Sandbox: ${previewTheme === 'dark' ? 'Dark' : 'Light'}`;
      compileAndRender();
    },
  };
}

import {
  compileStarfallAst,
  explainStarfall,
  fixStarfallAttribute,
  generateTypesFromAst,
  parseStarfall,
  type CompiledLayers,
  type CompileResult,
  type StarfallAST,
} from '../../src/index.js';
import { escapeHtml, highlightStarfallCode } from './highlight.js';
import { PLAYGROUND_PRESETS } from './presets.js';

type LayerFilter = 'all' | keyof CompiledLayers;

const MAX_PLAYGROUND_HASH_LENGTH = 65536;
const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder();
const PLAYGROUND_ATTR_RE = /(?:^|\s)data-sf\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function encodePlaygroundHash(sf: string, html: string): string {
  const bytes = UTF8_ENCODER.encode(JSON.stringify({ sf, html }));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodePlaygroundHash(hash: string): { sf: string; html: string } | null {
  if (!hash.startsWith('#pg=') || hash.length > MAX_PLAYGROUND_HASH_LENGTH) return null;
  try {
    const b64 = hash.slice(4).replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(UTF8_DECODER.decode(bytes)) as { sf?: unknown; html?: unknown };
    if (typeof parsed.sf === 'string' && typeof parsed.html === 'string') {
      return { sf: parsed.sf, html: parsed.html };
    }
  } catch {
    return null;
  }
  return null;
}

export function mountPlayground(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): {
  syncTheme(mode: 'dark' | 'light'): void;
  loadCustom(sfSource: string, htmlSource: string): void;
} {
  let activePreset = PLAYGROUND_PRESETS[0];
  let activeLayer: LayerFilter = 'all';
  let previewTheme: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  let previewWidth = '100%';

  container.innerHTML = `
    <div data-sf="col gap:5">
      <!-- Preset Selector Strip -->
      <div data-sf="row wrap between center gap:3 min-w:0">
        <div id="pg-presets" data-sf="row nowrap @sm:wrap gap:2 overflow-x:auto max-w:full w:full @lg:w:auto scrollbar:none py:0.5 min-w:0" role="tablist" aria-label="Playground starter presets"></div>
        <div data-sf="row wrap center gap:2">
          <button id="pg-share-url" type="button" data-sf="btn sm primary" title="Encode current .sf.css + HTML into a zero-backend shareable URL">
            Share Link
          </button>
          <button id="pg-copy-html" type="button" data-sf="btn sm accent" title="Copy a self-contained zero-build .html file with compiled CSS + markup">
            Copy Standalone HTML
          </button>
          <button id="pg-reset" type="button" data-sf="btn sm ghost">Reset Preset</button>
        </div>
      </div>

      <!-- Main Studio Grid: Left Editors + Right Preview & CSS Output -->
      <div data-sf="grid cols:1 @lg:cols:2 gap:5">
        <!-- Left Column: .sf.css + HTML Editors -->
        <div data-sf="col gap:4 min-w:0">
          <div data-sf="code-window" data-theme="dark">
            <header>
              <div data-sf="row center gap:2">
                <span data-sf="size:2.5 pill bg:primary"></span>
                <span>styles.sf.css</span>
              </div>
              <span id="pg-tpl-count" data-sf="text:xs text:subtle">0 templates</span>
            </header>
            <textarea
              id="pg-sf-editor"
              data-sf="code-editor | min-h:380px"
              spellcheck="false"
              aria-label="Starfall template editor"
            ></textarea>
            <div
              id="pg-diag-banner"
              data-sf="hidden"
            ></div>
          </div>

          <div data-sf="code-window" data-theme="dark">
            <header>
              <div data-sf="row center gap:2">
                <span data-sf="size:2.5 pill bg:accent"></span>
                <span>component.html (single data-sf attribute)</span>
              </div>
              <span id="pg-util-count" data-sf="text:xs text:subtle">0 inline utilities</span>
            </header>
            <textarea
              id="pg-html-editor"
              data-sf="code-editor | min-h:360px"
              spellcheck="false"
              aria-label="HTML markup editor"
            ></textarea>
            <div
              id="pg-html-diag-banner"
              data-sf="hidden"
            ></div>
          </div>
        </div>

        <!-- Right Column: Isolated Live Preview + Compiled @layer CSS Inspector -->
        <div data-sf="col gap:4 min-w:0">
          <div data-sf="glass-panel | !p:0 overflow:hidden">
            <div data-sf="row wrap between center gap:2 px:4 py:2.5 border-b bg:surface-2/60">
              <div data-sf="row center gap:2 shrink:0">
                <span data-sf="size:2 pill bg:success shrink:0"></span>
                <span data-sf="text:xs font:semibold nowrap-text">Live Shadow-DOM Sandbox</span>
              </div>
              <div data-sf="row center gap:1.5 shrink:0">
                <div data-sf="row center gap:0.5 p:0.5 radius:lg bg:surface-3/65 border" role="group" aria-label="Preview viewport width">
                  <button type="button" data-width="100%" class="pg-width-btn" data-sf="tab-pill | !px:2.5 !py:1 !radius:md" aria-pressed="true">Full</button>
                  <button type="button" data-width="460px" class="pg-width-btn" data-sf="tab-pill | !px:2.5 !py:1 !radius:md" aria-pressed="false">Tablet</button>
                  <button type="button" data-width="340px" class="pg-width-btn" data-sf="tab-pill | !px:2.5 !py:1 !radius:md" aria-pressed="false">Mobile</button>
                </div>
                <button id="pg-theme-btn" type="button" data-sf="btn xs ghost" title="Toggle sandbox light/dark">
                  Sandbox: Dark
                </button>
              </div>
            </div>

            <div data-sf="middle p:5 min-h:380px bg:bg/60 overflow-x:auto">
              <div id="pg-preview-frame" data-sf="w:full transition min-h:340px radius:xl overflow:hidden border"></div>
            </div>
          </div>

          <!-- Compiled @layer CSS Output Inspector (Clean two-tier header + single-row layer filter bar!) -->
          <div data-sf="code-window" data-theme="dark">
            <header>
              <div data-sf="row center gap:2">
                <span data-sf="size:2.5 pill bg:secondary shrink:0"></span>
                <span data-sf="nowrap-text">compiled-output.css</span>
              </div>
              <div data-sf="row wrap center gap:2">
                <span id="pg-diag-badge" data-sf="badge success | !py:0.5 !px:2.5">0 warnings</span>
                <span id="pg-byte-size" data-sf="text:xs text:subtle nowrap-text">0 B</span>
                <button id="pg-copy-css" type="button" data-sf="btn xs accent">Copy CSS</button>
              </div>
            </header>
            <div
              id="pg-layer-tabs"
              role="tablist"
              aria-label="Filter compiled cascade layers"
              data-sf="row nowrap center gap:1 px:3 py:2 border-b overflow-x:auto scrollbar:none bg:#090f1f min-w:0 max-w:full"
            >
              <span data-sf="text:xs mono text:subtle pr:1 nowrap-text">@layer:</span>
              <button type="button" role="tab" data-layer="all" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="true">All</button>
              <button type="button" role="tab" data-layer="templates" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">templates</button>
              <button type="button" role="tab" data-layer="slots" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">slots</button>
              <button type="button" role="tab" data-layer="variants" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">variants</button>
              <button type="button" role="tab" data-layer="utilities" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">utilities</button>
              <button type="button" role="tab" data-layer="states" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">states</button>
              <button type="button" role="tab" data-layer="overrides" data-sf="tab-pill | !px:2.5 !py:1 !radius:md mono" aria-selected="false">overrides</button>
            </div>
            <pre id="pg-css-output" data-sf="m:0 p:4 font:mono text:xs leading:relaxed overflow:auto min-h:340px max-h:460px text:#cbd5e1"></pre>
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
  const htmlDiagBannerEl = container.querySelector<HTMLElement>('#pg-html-diag-banner')!;
  const themeBtn = container.querySelector<HTMLButtonElement>('#pg-theme-btn')!;
  const shareUrlBtn = container.querySelector<HTMLButtonElement>('#pg-share-url')!;
  const copyHtmlBtn = container.querySelector<HTMLButtonElement>('#pg-copy-html')!;
  const resetBtn = container.querySelector<HTMLButtonElement>('#pg-reset')!;
  const copyCssBtn = container.querySelector<HTMLButtonElement>('#pg-copy-css')!;
  const layerTabsEl = container.querySelector<HTMLElement>('#pg-layer-tabs')!;

  const shadow = previewHost.attachShadow({ mode: 'open' });
  let latestAst: StarfallAST | null = null;
  let latestResult: CompileResult | null = null;
  let latestCss = '';
  let latestDisplayedCss = '';
  let compileRafId = 0;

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

  const renderPresetButtons = () => {
    presetsEl.querySelectorAll<HTMLButtonElement>('button[data-preset-id]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.presetId === activePreset.id));
    });
  };

  presetsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-preset-id]'
    );
    if (!btn) return;
    const found = PLAYGROUND_PRESETS.find((p) => p.id === btn.dataset.presetId);
    if (found) {
      activePreset = found;
      sfEditor.value = found.sfSource;
      htmlEditor.value = found.htmlSource;
      renderPresetButtons();
      btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      compileAndRender();
    }
  });

  const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  };

  const renderCssOutput = () => {
    if (!latestResult) return;
    const displayedCss =
      activeLayer === 'all'
        ? latestResult.css
        : latestResult.layers[activeLayer]?.trim()
          ? `@layer sf.${activeLayer} {\n${latestResult.layers[activeLayer]}\n}`
          : `/* @layer sf.${activeLayer} is empty for this snippet */`;

    latestDisplayedCss = displayedCss;
    cssOutputEl.innerHTML = highlightStarfallCode(displayedCss);
    byteSizeEl.textContent = formatBytes(UTF8_ENCODER.encode(displayedCss).length);
  };

  const compileAndRender = () => {
    if (compileRafId && typeof window !== 'undefined') {
      window.cancelAnimationFrame(compileRafId);
      compileRafId = 0;
    }
    // Parse once per keystroke and reuse the AST for both compilation and attribute validation
    const ast = parseStarfall(sfEditor.value);
    latestAst = ast;
    const result = compileStarfallAst(ast, {
      content: [htmlEditor.value],
    });
    latestResult = result;
    latestCss = result.css;

    // Update Shadow DOM Sandbox
    previewHost.setAttribute('data-theme', previewTheme);
    previewHost.style.maxWidth = previewWidth;
    shadow.innerHTML = `
      <style>
        ${result.css}
        .sandbox-surface {
          min-height: 340px;
          display: flex;
          flex-direction: column;
          justify-content: center;
          background: var(--sf-color-bg);
          color: var(--sf-color-fg);
          font-family: var(--sf-font-sans);
          padding: 1rem;
          transition: background 160ms ease, color 160ms ease;
        }
      </style>
      <div class="sandbox-surface" data-theme="${previewTheme}">
        ${htmlEditor.value}
      </div>
    `;

    // Metrics
    const activeTplCount = result.emittedTemplates.length;
    tplCountEl.textContent = `${activeTplCount} template${activeTplCount === 1 ? '' : 's'}`;
    utilCountEl.textContent = `${result.matchedUtilities.length} inline token${result.matchedUtilities.length === 1 ? '' : 's'}`;

    renderCssOutput();

    // Validate static HTML data-sf="..." attributes for unknown tokens & "Did you mean?" autofixes
    const typegen = generateTypesFromAst(ast, { augmentJsx: false });
    const htmlIssues: Array<{ bad: string; fix?: string; message: string }> = [];
    const seenBad = new Set<string>();
    PLAYGROUND_ATTR_RE.lastIndex = 0;
    const htmlNoComments = htmlEditor.value.replace(/<!--[\s\S]*?-->/g, '');
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = PLAYGROUND_ATTR_RE.exec(htmlNoComments)) !== null) {
      const rawVal = attrMatch[1] ?? attrMatch[2] ?? '';
      for (const item of explainStarfall(rawVal, typegen)) {
        if (item.layer === 'unknown' && !seenBad.has(item.token)) {
          seenBad.add(item.token);
          htmlIssues.push({
            bad: item.token,
            fix: item.suggestion,
            message: item.detail,
          });
        }
      }
    }

    // Use structured token + suggestion metadata directly from compiler diagnostics
    const sfIssues = result.diagnostics.map((d) => {
      const canInlineFix = Boolean(
        d.token && d.suggestion && d.code !== 'SF_NESTED_SLOT' && !d.suggestion.includes(' ')
      );
      return {
        bad: canInlineFix ? d.token : undefined,
        fix: canInlineFix ? d.suggestion : undefined,
        message: d.message,
      };
    });

    const renderIssueBanner = (
      bannerEl: HTMLElement,
      issues: Array<{ bad?: string; fix?: string; message: string }>,
      targetEditor: HTMLTextAreaElement
    ) => {
      if (issues.length === 0) {
        bannerEl.setAttribute('data-sf', 'hidden');
        bannerEl.innerHTML = '';
        return;
      }
      bannerEl.setAttribute(
        'data-sf',
        'col gap:1.5 px:4 py:2.5 text:xs mono border-t bg:#fbbf24/14 text:#fbbf24'
      );
      bannerEl.innerHTML = issues
        .map(
          (iss, idx) => `
            <div data-sf="row wrap between center gap:2">
              <span>${escapeHtml(iss.message)}</span>
              ${
                iss.bad && iss.fix
                  ? `<button type="button" data-fix-idx="${idx}" data-sf="btn xs primary | mono !py:0.5 !px:2.5">Fix -&gt; ${escapeHtml(iss.fix)}</button>`
                  : ''
              }
            </div>
          `
        )
        .join('');

      bannerEl.querySelectorAll<HTMLButtonElement>('button[data-fix-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const iss = issues[Number(btn.dataset.fixIdx)];
          if (iss?.bad && iss.fix) {
            if (targetEditor === htmlEditor) {
              targetEditor.value = targetEditor.value.replace(
                /((?:^|\s)data-sf\s*=\s*)(?:"([^"]*)"|'([^']*)')/g,
                (_m, prefix: string, dq?: string, sq?: string) => {
                  const q = dq !== undefined ? '"' : "'";
                  const repaired = fixStarfallAttribute(dq ?? sq ?? '', typegen);
                  return `${prefix}${q}${repaired.fixed}${q}`;
                }
              );
            } else {
              const escapedBad = iss.bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              targetEditor.value = targetEditor.value.replace(
                new RegExp(`(^|[\\s"'(])${escapedBad}(?=[\\s"');]|$)`, 'g'),
                (_m, p1: string) => `${p1}${iss.fix}`
              );
            }
            compileAndRender();
          }
        });
      });
    };

    renderIssueBanner(diagBannerEl, sfIssues, sfEditor);
    renderIssueBanner(htmlDiagBannerEl, htmlIssues, htmlEditor);

    const totalIssues = sfIssues.length + htmlIssues.length;
    if (totalIssues === 0) {
      diagBadgeEl.setAttribute('data-sf', 'badge success | !py:0.5 !px:2.5');
      diagBadgeEl.textContent = '0 warnings';
      diagBadgeEl.title = '';
    } else {
      diagBadgeEl.setAttribute('data-sf', 'badge warning | !py:0.5 !px:2.5');
      diagBadgeEl.textContent = `${totalIssues} hint${totalIssues > 1 ? 's' : ''}`;
      diagBadgeEl.title = [...sfIssues, ...htmlIssues].map((i) => i.message).join(' | ');
    }
  };

  const sharedPayload =
    typeof window !== 'undefined' ? decodePlaygroundHash(window.location.hash) : null;

  sfEditor.value = sharedPayload ? sharedPayload.sf : activePreset.sfSource;
  htmlEditor.value = sharedPayload ? sharedPayload.html : activePreset.htmlSource;
  themeBtn.textContent = `Sandbox: ${previewTheme === 'dark' ? 'Dark' : 'Light'}`;

  if (sharedPayload && typeof window !== 'undefined') {
    window.requestAnimationFrame(() => {
      container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const scheduleCompileAndRender = () => {
    if (typeof window === 'undefined') {
      compileAndRender();
      return;
    }
    if (compileRafId) return;
    compileRafId = window.requestAnimationFrame(() => {
      compileRafId = 0;
      compileAndRender();
    });
  };

  sfEditor.addEventListener('input', scheduleCompileAndRender);
  htmlEditor.addEventListener('input', scheduleCompileAndRender);

  resetBtn.addEventListener('click', () => {
    sfEditor.value = activePreset.sfSource;
    htmlEditor.value = activePreset.htmlSource;
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#pg=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    compileAndRender();
  });

  shareUrlBtn.addEventListener('click', () => {
    const encoded = encodePlaygroundHash(sfEditor.value, htmlEditor.value);
    const baseUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}${window.location.search}`
        : '';
    const shareUrl = `${baseUrl}#pg=${encoded}`;
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#pg=${encoded}`);
    }
    onCopy(shareUrl, 'Shareable Playground URL');
  });

  const applyPreviewTheme = () => {
    themeBtn.textContent = `Sandbox: ${previewTheme === 'dark' ? 'Dark' : 'Light'}`;
    previewHost.setAttribute('data-theme', previewTheme);
    shadow.querySelector('.sandbox-surface')?.setAttribute('data-theme', previewTheme);
  };

  themeBtn.addEventListener('click', () => {
    previewTheme = previewTheme === 'dark' ? 'light' : 'dark';
    applyPreviewTheme();
  });

  container.querySelectorAll<HTMLButtonElement>('.pg-width-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      previewWidth = btn.dataset.width ?? '100%';
      container.querySelectorAll<HTMLButtonElement>('.pg-width-btn').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      previewHost.style.maxWidth = previewWidth;
    });
  });

  layerTabsEl.querySelectorAll<HTMLButtonElement>('button[data-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLayer = (btn.dataset.layer as LayerFilter) ?? 'all';
      layerTabsEl.querySelectorAll<HTMLButtonElement>('button[data-layer]').forEach((b) => {
        b.setAttribute('aria-selected', String(b === btn));
      });
      renderCssOutput();
    });
  });

  copyCssBtn.addEventListener('click', () => {
    const textToCopy = latestDisplayedCss || latestCss;
    onCopy(textToCopy, 'Compiled Starfall CSS');
  });

  copyHtmlBtn.addEventListener('click', () => {
    const bodyTag = '<body data-sf="min-h:screen bg:bg text:fg font:sans middle p:6">';
    const ast = latestAst ?? parseStarfall(sfEditor.value);
    const standaloneCss = compileStarfallAst(ast, {
      content: [bodyTag, htmlEditor.value],
    }).css;
    const standalone = [
      '<!doctype html>',
      `<html lang="en" data-theme="${previewTheme}">`,
      '<head>',
      '  <meta charset="UTF-8" />',
      '  <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      `  <title>StarfallCSS - ${activePreset.title}</title>`,
      '  <style>',
      standaloneCss,
      '  </style>',
      '</head>',
      bodyTag,
      htmlEditor.value,
      '</body>',
      '</html>',
    ].join('\n');
    onCopy(standalone, 'Standalone HTML file');
  });

  renderPresetButtons();
  compileAndRender();

  return {
    syncTheme(mode) {
      previewTheme = mode;
      applyPreviewTheme();
    },
    loadCustom(sfSource: string, htmlSource: string) {
      sfEditor.value = sfSource;
      htmlEditor.value = htmlSource;
      compileAndRender();
      container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
  };
}

import { compileStarfall, tailwindToTemplate } from '../../src/index.js';
import { highlightStarfallCode } from './highlight.js';

interface RefactorSample {
  id: string;
  label: string;
  templateName: string;
  tailwind: string;
  previewInnerHtml: string;
}

const SAMPLES: RefactorSample[] = [
  {
    id: 'glass-toast',
    label: 'Glass Notification Card',
    templateName: 'toast-card',
    tailwind:
      'flex items-center justify-between gap-4 p-5 rounded-2xl bg-slate-900/80 backdrop-blur-md border border-slate-700 shadow-md transition-all hover:-translate-y-1 data-[state=open]:border-cyan-400',
    previewInnerHtml: `
      <div style="display:flex; flex-direction:column; gap:2px;">
        <strong style="font-size:0.9rem;">Deployment Succeeded</strong>
        <span style="font-size:0.78rem; color:var(--sf-color-muted);">Edge bundle propagated to 38 regions in 140ms.</span>
      </div>
      <span style="font-size:0.72rem; font-family:var(--sf-font-mono); padding:3px 9px; border-radius:999px; background:color-mix(in oklab, var(--sf-color-success) 16%, transparent); color:var(--sf-color-success);">Live</span>
    `,
  },
  {
    id: 'cta-button',
    label: '20-Class SaaS Button',
    templateName: 'primary-cta',
    tailwind:
      'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 text-slate-50 text-sm font-semibold shadow-lg cursor-pointer select-none transition-all hover:-translate-y-0.5 focus-visible:ring-2 disabled:opacity-50 disabled:pointer-events-none',
    previewInnerHtml: `<span>Launch Production Cluster</span>`,
  },
  {
    id: 'metric-bento',
    label: 'Responsive Stat Tile',
    templateName: 'stat-tile',
    tailwind:
      'flex flex-col gap-2 p-5 md:p-7 rounded-2xl bg-slate-900 border border-slate-800 transition-colors hover:border-indigo-500',
    previewInnerHtml: `
      <span style="font-size:0.72rem; font-weight:700; letter-spacing:0.06em; text-transform:uppercase; color:var(--sf-color-muted);">Global Cache Hit Ratio</span>
      <strong style="font-size:1.85rem; font-weight:800; color:var(--sf-color-primary);">99.94%</strong>
      <span style="font-size:0.75rem; color:var(--sf-color-muted);">Zero runtime class-merging required.</span>
    `,
  },
];

export function mountRefactorizer(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let activeSample = SAMPLES[0];
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  container.innerHTML = `
    <div data-sf="col gap:4">
      <div data-sf="row wrap between center gap:3">
        <div id="rf-samples" data-sf="row wrap gap:2" role="tablist" aria-label="Tailwind conversion presets"></div>
        <span id="rf-meter" data-sf="badge success | mono"></span>
      </div>

      <div data-sf="grid cols:1 @lg:cols:12 gap:5">
        <!-- Left: Pasteable Tailwind Input + Live Rendered Component Preview -->
        <div data-sf="col gap:4 @lg:span:5">
          <div data-sf="code-window">
            <header>
              <span>Paste Any Tailwind class="..." String</span>
              <span id="rf-in-count" data-sf="text:xs text:subtle">0 classes</span>
            </header>
            <textarea
              id="rf-input"
              data-sf="code-editor | [min-height:145px]"
              spellcheck="false"
              aria-label="Tailwind utility input"
            ></textarea>
          </div>

          <div data-sf="glass-panel | gap:3">
            <div data-sf="row wrap between center gap:2">
              <span data-sf="text:xs bold uppercase tracking:wider text:muted">
                Live Compiled Starfall Preview
              </span>
              <code id="rf-usage-tag" data-sf="mono text:xs text:accent"></code>
            </div>
            <div id="rf-preview-host" data-theme="${mode}" data-sf="w:full radius:xl overflow:hidden"></div>
          </div>
        </div>

        <!-- Right: Generated Piped data-sf Attribute + Auto-Architected Twig @template Blocks -->
        <div data-sf="col gap:4 @lg:span:7">
          <div data-sf="code-window">
            <header>
              <span>1. Instant Pipe-Grouped Single Attribute</span>
              <button id="rf-copy-attr" type="button" data-sf="btn xs accent">Copy data-sf</button>
            </header>
            <pre id="rf-attr-out" data-sf="m:0 p:4 mono text:xs leading:relaxed overflow:auto text:#c7d3e6"></pre>
          </div>

          <div data-sf="code-window">
            <header>
              <span>2. Auto-Structured Twig @template (.sf.css)</span>
              <button id="rf-copy-tpl" type="button" data-sf="btn xs primary">Copy @template</button>
            </header>
            <pre id="rf-tpl-out" data-sf="m:0 p:4 mono text:xs leading:relaxed overflow:auto [min-height:195px] text:#c7d3e6"></pre>
          </div>
        </div>
      </div>
    </div>
  `;

  const samplesEl = container.querySelector<HTMLElement>('#rf-samples')!;
  const meterEl = container.querySelector<HTMLElement>('#rf-meter')!;
  const inCountEl = container.querySelector<HTMLElement>('#rf-in-count')!;
  const inputEl = container.querySelector<HTMLTextAreaElement>('#rf-input')!;
  const usageTagEl = container.querySelector<HTMLElement>('#rf-usage-tag')!;
  const previewHost = container.querySelector<HTMLElement>('#rf-preview-host')!;
  const attrOutEl = container.querySelector<HTMLElement>('#rf-attr-out')!;
  const tplOutEl = container.querySelector<HTMLElement>('#rf-tpl-out')!;
  const copyAttrBtn = container.querySelector<HTMLButtonElement>('#rf-copy-attr')!;
  const copyTplBtn = container.querySelector<HTMLButtonElement>('#rf-copy-tpl')!;

  const shadow = previewHost.attachShadow({ mode: 'open' });
  let latestAttrCode = '';
  let latestTplCode = '';

  const renderSamples = () => {
    samplesEl.innerHTML = SAMPLES.map(
      (s) => `
        <button
          type="button"
          role="tab"
          data-sample="${s.id}"
          data-sf="tab-pill"
          aria-selected="${s.id === activeSample.id}"
        >
          ${s.label}
        </button>
      `
    ).join('');

    samplesEl.querySelectorAll<HTMLButtonElement>('button[data-sample]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = SAMPLES.find((s) => s.id === btn.dataset.sample);
        if (found) {
          activeSample = found;
          inputEl.value = found.tailwind;
          renderSamples();
          convertAndRender();
        }
      });
    });
  };

  const convertAndRender = () => {
    const res = tailwindToTemplate(activeSample.templateName, inputEl.value);
    const { conversion, templateCss } = res;

    inCountEl.textContent = `${conversion.inputCount} classes`;
    const reductionPct =
      conversion.inputCount > 0
        ? Math.max(
            0,
            Math.round(((conversion.inputCount - 1) / conversion.inputCount) * 100)
          )
        : 0;
    meterEl.textContent = `${conversion.inputCount} classes -> ${conversion.outputCount} piped tokens (or 1 template, -${reductionPct}% markup noise)`;

    latestAttrCode = `<div data-sf="${conversion.attribute}">`;
    latestTplCode = templateCss;

    attrOutEl.innerHTML = highlightStarfallCode(latestAttrCode);
    tplOutEl.innerHTML = highlightStarfallCode(latestTplCode);
    usageTagEl.textContent = `data-sf="${activeSample.templateName}"`;

    const isBtn = activeSample.id === 'cta-button';
    const tag = isBtn ? 'button' : 'div';
    const previewMarkup = `<${tag} data-sf="${activeSample.templateName}" data-state="open">${activeSample.previewInnerHtml}</${tag}>`;
    const compiled = compileStarfall(templateCss, { content: [previewMarkup] });

    previewHost.setAttribute('data-theme', mode);
    shadow.innerHTML = `
      <style>${compiled.css}</style>
      <div data-theme="${mode}" style="padding: 1rem; background: var(--sf-color-bg); border-radius: 0.75rem;">
        ${previewMarkup}
      </div>
    `;
  };

  inputEl.value = activeSample.tailwind;
  inputEl.addEventListener('input', convertAndRender);

  copyAttrBtn.addEventListener('click', () => onCopy(latestAttrCode, 'converted data-sf attribute'));
  copyTplBtn.addEventListener('click', () => onCopy(latestTplCode, 'converted @template block'));

  renderSamples();
  convertAndRender();

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      convertAndRender();
    },
  };
}

import {
  compileStarfall,
  convertTailwindMarkup,
  tailwindToTemplate,
} from '../../src/index.js';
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
      <div data-sf="col gap:0.5">
        <strong data-sf="text:sm bold">Deployment Succeeded</strong>
        <span data-sf="text:xs text:muted">Edge bundle propagated to 38 regions in 140ms.</span>
      </div>
      <span data-sf="px:2.5 py:0.5 pill mono text:xs bg:success/16 text:success">Live</span>
    `,
  },
  {
    id: 'cta-button',
    label: '20-Class Action Button',
    templateName: 'primary-cta',
    tailwind:
      'inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 text-slate-50 text-sm font-semibold shadow-lg cursor-pointer select-none transition-all hover:-translate-y-0.5 focus-visible:ring-2 disabled:opacity-50 disabled:pointer-events-none',
    previewInnerHtml: `<span>Launch Production Cluster</span>`,
  },
  {
    id: 'full-jsx-card',
    label: 'Full Multi-Element JSX Card',
    templateName: 'cluster-card',
    tailwind: `<article className="flex flex-col gap-3 p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-md">
  <div className="flex items-center justify-between gap-2">
    <span className="text-xs font-bold uppercase tracking-wider text-cyan-400">Edge Telemetry</span>
    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-semibold">99.98% SLA</span>
  </div>
  <h3 className="m-0 text-lg font-bold text-balance">Multi-Element JSX Migration</h3>
  <p className="m-0 text-xs text-slate-400 leading-relaxed">Paste entire HTML or React JSX snippets to convert every class &amp; className into clean piped data-sf attributes.</p>
</article>`,
    previewInnerHtml: '',
  },
];

export function mountRefactorizer(
  container: HTMLElement,
  onCopy: (text: string, label: string) => void,
  onOpenInPlayground?: (sfSource: string, htmlSource: string) => void
): { syncTheme(mode: 'dark' | 'light'): void } {
  let activeSample = SAMPLES[0];
  let mode: 'dark' | 'light' =
    document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

  container.innerHTML = `
    <div data-sf="col gap:4">
      <div data-sf="row wrap between center gap:3">
        <div id="rf-samples" data-sf="row wrap gap:2" role="tablist" aria-label="Tailwind conversion presets"></div>
        <div data-sf="row wrap center gap:2">
          <span id="rf-meter" data-sf="badge success | mono"></span>
          <button id="rf-open-pg" type="button" data-sf="btn xs primary" title="Send converted output straight into the Live Playground below">
            Open in Playground -&gt;
          </button>
        </div>
      </div>

      <div data-sf="grid cols:1 @lg:cols:12 gap:5">
        <!-- Left: Pasteable Tailwind Class String OR Full HTML/JSX Markup + Live Preview -->
        <div data-sf="col gap:4 @lg:span:5">
          <div data-sf="code-window">
            <header>
              <span>Paste Tailwind Classes OR Full HTML / JSX</span>
              <span id="rf-in-count" data-sf="text:xs text:subtle">0 classes</span>
            </header>
            <textarea
              id="rf-input"
              data-sf="code-editor | min-h:220px"
              spellcheck="false"
              aria-label="Tailwind utility or HTML/JSX input"
            ></textarea>
          </div>

          <div data-sf="glass-panel | gap:3">
            <div data-sf="row wrap between center gap:2">
              <span data-sf="text:xs bold uppercase tracking:wider text:muted">
                Live Compiled Starfall Preview
              </span>
              <code id="rf-usage-tag" data-sf="mono text:xs text:accent"></code>
            </div>
            <div id="rf-preview-host" data-theme="${mode}" data-sf="w:full"></div>
          </div>
        </div>

        <!-- Right: Generated Piped data-sf Attribute / Markup + Auto-Architected Twig @template Blocks -->
        <div data-sf="col gap:4 @lg:span:7">
          <div data-sf="code-window">
            <header>
              <span id="rf-out1-title">1. Instant Pipe-Grouped Single Attribute</span>
              <button id="rf-copy-attr" type="button" data-sf="btn xs accent">Copy data-sf</button>
            </header>
            <pre id="rf-attr-out" data-sf="m:0 p:4 mono text:xs leading:relaxed overflow:auto min-h:200px max-h:320px text:#c7d3e6"></pre>
          </div>

          <div data-sf="code-window">
            <header>
              <span id="rf-out2-title">2. Auto-Structured Twig @template (.sf.css)</span>
              <button id="rf-copy-tpl" type="button" data-sf="btn xs primary">Copy @template</button>
            </header>
            <pre id="rf-tpl-out" data-sf="m:0 p:4 mono text:xs leading:relaxed overflow:auto min-h:260px max-h:380px text:#c7d3e6"></pre>
          </div>
        </div>
      </div>
    </div>
  `;

  const samplesEl = container.querySelector<HTMLElement>('#rf-samples')!;
  const meterEl = container.querySelector<HTMLElement>('#rf-meter')!;
  const openPgBtn = container.querySelector<HTMLButtonElement>('#rf-open-pg')!;
  const inCountEl = container.querySelector<HTMLElement>('#rf-in-count')!;
  const inputEl = container.querySelector<HTMLTextAreaElement>('#rf-input')!;
  const usageTagEl = container.querySelector<HTMLElement>('#rf-usage-tag')!;
  const previewHost = container.querySelector<HTMLElement>('#rf-preview-host')!;
  const out1TitleEl = container.querySelector<HTMLElement>('#rf-out1-title')!;
  const out2TitleEl = container.querySelector<HTMLElement>('#rf-out2-title')!;
  const attrOutEl = container.querySelector<HTMLElement>('#rf-attr-out')!;
  const tplOutEl = container.querySelector<HTMLElement>('#rf-tpl-out')!;
  const copyAttrBtn = container.querySelector<HTMLButtonElement>('#rf-copy-attr')!;
  const copyTplBtn = container.querySelector<HTMLButtonElement>('#rf-copy-tpl')!;

  const shadow = previewHost.attachShadow({ mode: 'open' });
  let latestAttrCode = '';
  let latestTplCode = '';
  let latestPgHtml = '';

  const syncSampleSelection = () => {
    samplesEl.querySelectorAll<HTMLButtonElement>('button[data-sample]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.sample === activeSample.id));
    });
  };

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

  samplesEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-sample]');
    if (!btn) return;
    const found = SAMPLES.find((s) => s.id === btn.dataset.sample);
    if (found) {
      activeSample = found;
      inputEl.value = found.tailwind;
      syncSampleSelection();
      convertAndRender();
    }
  });

  const convertAndRender = () => {
    const rawText = inputEl.value.trim();
    const isFullMarkup = rawText.startsWith('<') && /\b(?:class|className)\s*=/.test(rawText);

    if (isFullMarkup) {
      const migrated = convertTailwindMarkup(rawText);
      const firstClassMatch = rawText.match(/\b(?:className|class)\s*=\s*(?:"([^"]*)"|'([^']*)')/);
      const rootTw = firstClassMatch?.[1] ?? firstClassMatch?.[2] ?? '';
      const rootTpl = tailwindToTemplate(activeSample.templateName, rootTw);

      inCountEl.textContent = `${migrated.convertedAttributes} elements (${migrated.classesBefore} classes)`;
      meterEl.textContent = `${migrated.classesBefore} Tailwind classes -> ${migrated.tokensAfter} piped tokens (${migrated.convertedAttributes} tags)`;
      out1TitleEl.textContent = '1. Converted Multi-Element Starfall Markup';
      out2TitleEl.textContent = `2. Root @template ${activeSample.templateName} + CLI Command`;

      latestAttrCode = migrated.code;
      latestTplCode = `// Batch-convert entire folders with: npx starfall migrate src --write\n${rootTpl.templateCss}`;
      latestPgHtml = `<div data-sf="p:4">\n${migrated.code}\n</div>`;

      attrOutEl.innerHTML = highlightStarfallCode(latestAttrCode);
      tplOutEl.innerHTML = highlightStarfallCode(latestTplCode);
      usageTagEl.textContent = 'convertTailwindMarkup()';

      const stageHtml = `<div class="rf-stage" data-theme="${mode}" data-sf="p:5 bg:bg radius:xl border">${migrated.code}</div>`;
      const compiled = compileStarfall('', { content: [stageHtml] });
      previewHost.setAttribute('data-theme', mode);
      shadow.innerHTML = `<style>${compiled.css}</style>${stageHtml}`;
      return;
    }

    out1TitleEl.textContent = '1. Instant Pipe-Grouped Single Attribute';
    out2TitleEl.textContent = '2. Auto-Structured Twig @template (.sf.css)';

    const res = tailwindToTemplate(activeSample.templateName, rawText);
    const { conversion, templateCss } = res;

    inCountEl.textContent = `${conversion.inputCount} classes`;
    const reductionPct =
      conversion.inputCount > 0
        ? Math.max(0, Math.round(((conversion.inputCount - 1) / conversion.inputCount) * 100))
        : 0;
    meterEl.textContent = `${conversion.inputCount} classes -> ${conversion.outputCount} piped tokens (or 1 template, -${reductionPct}% markup noise)`;

    latestAttrCode = `<div data-sf="${conversion.attribute}">`;
    latestTplCode = templateCss;

    const isBtn = activeSample.id === 'cta-button';
    const tag = isBtn ? 'button' : 'div';
    const previewMarkup = `<${tag} data-sf="${activeSample.templateName}" data-state="open">${activeSample.previewInnerHtml || '<span>Converted Starfall Element</span>'}</${tag}>`;
    latestPgHtml = `<div data-sf="p:4">\n  ${previewMarkup}\n</div>`;

    attrOutEl.innerHTML = highlightStarfallCode(latestAttrCode);
    tplOutEl.innerHTML = highlightStarfallCode(latestTplCode);
    usageTagEl.textContent = `data-sf="${activeSample.templateName}"`;

    const stageHtml = `<div class="rf-stage" data-theme="${mode}" data-sf="p:5 bg:bg radius:xl border">${previewMarkup}</div>`;
    const compiled = compileStarfall(templateCss, { content: [stageHtml] });
    previewHost.setAttribute('data-theme', mode);
    shadow.innerHTML = `<style>${compiled.css}</style>${stageHtml}`;
  };

  let convertRafId = 0;
  const scheduleConvert = () => {
    if (convertRafId) return;
    convertRafId = window.requestAnimationFrame(() => {
      convertRafId = 0;
      convertAndRender();
    });
  };

  inputEl.value = activeSample.tailwind;
  inputEl.addEventListener('input', scheduleConvert);

  copyAttrBtn.addEventListener('click', () =>
    onCopy(latestAttrCode, 'converted data-sf output')
  );
  copyTplBtn.addEventListener('click', () =>
    onCopy(latestTplCode, 'converted @template block')
  );
  openPgBtn.addEventListener('click', () => {
    onOpenInPlayground?.(latestTplCode, latestPgHtml);
  });

  convertAndRender();

  return {
    syncTheme(nextMode) {
      mode = nextMode;
      previewHost.setAttribute('data-theme', nextMode);
      shadow.querySelector('.rf-stage')?.setAttribute('data-theme', nextMode);
    },
  };
}

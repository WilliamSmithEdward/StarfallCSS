import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './press.sf.css';
import pressSfRaw from './press.sf.css?raw';

interface DispatchArticle {
  id: string;
  section: 'Front Page' | 'Science' | 'Culture' | 'Design';
  kicker: string;
  title: string;
  deck: string;
  byline: string;
  readTime: string;
  quote: string;
  plateCaption: string;
  plateSvg: string;
  paragraphs: string[];
}

const ARTICLES: DispatchArticle[] = [
  {
    id: 'cascade-layers',
    section: 'Front Page',
    kicker: 'FRONT PAGE · ARCHITECTURE DESK',
    title: 'Native Cascade Layers Quietly End a Decade of Specificity Wars',
    deck: 'How deterministic eight-tier CSS architecture replaced runtime class mergers across modern frontend newsrooms.',
    byline: 'BY CLARA VANCE · LONDON BUREAU',
    readTime: '4 MIN READ',
    quote:
      '“When the browser itself guarantees override precedence, style sheets shrink back to human-scale prose.”',
    plateCaption:
      'Fig. I — Ascending eight-tier cascade strata etched in architectural cross-section.',
    plateSvg: `
      <svg viewBox="0 0 560 154" width="100%" height="154" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="138" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <g stroke="var(--sf-color-border)" stroke-width="0.8">
          <line x1="24" y1="36" x2="536" y2="36"/><line x1="24" y1="62" x2="536" y2="62"/>
          <line x1="24" y1="88" x2="536" y2="88"/><line x1="24" y1="114" x2="536" y2="114"/>
        </g>
        <rect x="38" y="102" width="110" height="24" fill="var(--sf-color-surface)" stroke="var(--sf-color-border-strong)" stroke-width="1.2"/>
        <text x="93" y="118" text-anchor="middle" fill="var(--sf-color-fg)" font-family="JetBrains Mono, monospace" font-size="9">sf.templates</text>
        <rect x="164" y="80" width="110" height="24" fill="var(--sf-color-surface)" stroke="var(--sf-color-border-strong)" stroke-width="1.2"/>
        <text x="219" y="96" text-anchor="middle" fill="var(--sf-color-fg)" font-family="JetBrains Mono, monospace" font-size="9">sf.variants</text>
        <rect x="290" y="56" width="110" height="24" fill="var(--sf-color-surface)" stroke="var(--sf-color-accent)" stroke-width="1.4"/>
        <text x="345" y="72" text-anchor="middle" fill="var(--sf-color-accent)" font-family="JetBrains Mono, monospace" font-size="9" font-weight="600">sf.utilities</text>
        <rect x="416" y="30" width="110" height="24" fill="color-mix(in oklab, var(--sf-color-primary) 16%, var(--sf-color-surface))" stroke="var(--sf-color-primary)" stroke-width="1.6"/>
        <text x="471" y="46" text-anchor="middle" fill="var(--sf-color-primary)" font-family="JetBrains Mono, monospace" font-size="9" font-weight="700">sf.overrides</text>
        <path d="M148 114 L164 92 M274 92 L290 68 M400 68 L416 42" stroke="var(--sf-color-primary)" stroke-width="1.2" stroke-dasharray="3 3"/>
      </svg>
    `,
    paragraphs: [
      'Across engineering teams building high-density editorial interfaces, a quiet shift has unfolded over the past eighteen months. Rather than shipping client-side JavaScript utilities solely to reconcile conflicting utility class strings, architects are returning to native CSS @layer tiers compiled cleanly at build time.',
      'By declaring templates, donut-scoped slots, variants, utilities, and overrides in strict ascending order, a single HTML attribute carries complete visual intent. Editors can tweak padding or typography inline without ever resorting to !important or breaking inherited accessibility rings.',
      'This broadsheet itself demonstrates the principle: one stylesheet defines newsprint ivory, archival microfilm dark mode, double-rule mastheads, two-column print typesetting, and reactive reader scale while leaving zero runtime CSS dependencies in the bundle.',
    ],
  },
  {
    id: 'oklab-ink',
    section: 'Science',
    kicker: 'SCIENCE · COLOR PERCEPTION',
    title: 'Why Oklab Color Mixing Changed Digital Print Fidelity',
    deck: 'Perceptually uniform luminance keeps warm newsprint inks and dark archival editions readable without washed-out grays.',
    byline: 'BY DR. KENJI SATO · TOKYO',
    readTime: '3 MIN READ',
    quote:
      '“In sRGB, mixing crimson with ivory slides through muddy browns; in oklab, the ink stays true to paper.”',
    plateCaption:
      'Fig. II — Perceptual luminance gamut curves comparing sRGB collapse against oklab stability.',
    plateSvg: `
      <svg viewBox="0 0 560 154" width="100%" height="154" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="138" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <circle cx="176" cy="78" r="54" stroke="var(--sf-color-border-strong)" stroke-width="1" stroke-dasharray="3 3"/>
        <circle cx="176" cy="78" r="34" stroke="var(--sf-color-primary)" stroke-width="1.5"/>
        <circle cx="176" cy="78" r="14" fill="color-mix(in oklab, var(--sf-color-primary) 24%, transparent)" stroke="var(--sf-color-primary)" stroke-width="1.2"/>
        <path d="M268 118 Q350 28 524 44" stroke="var(--sf-color-primary)" stroke-width="2.2"/>
        <path d="M268 118 Q350 96 524 44" stroke="var(--sf-color-accent)" stroke-width="1.4" stroke-dasharray="4 4"/>
        <text x="410" y="34" fill="var(--sf-color-primary)" font-family="JetBrains Mono, monospace" font-size="9" font-weight="700">OKLAB PERCEPTUAL ARC</text>
        <text x="410" y="102" fill="var(--sf-color-muted)" font-family="JetBrains Mono, monospace" font-size="8.5">LEGACY sRGB MIDTONE DIP</text>
      </svg>
    `,
    paragraphs: [
      'Traditional RGB interpolation treats color channels mathematically rather than perceptually, causing desaturated midtones whenever translucent overlays or hover tints are computed in software. Oklab resolves this by modeling human lightness and chroma uniformly.',
      'Modern pipe filters compile directly to native CSS color-mix(in oklab, ...), ensuring every border hairline, translucent badge, and hover state adapts dynamically across light and dark themes while holding WCAG AA contrast.',
    ],
  },
  {
    id: 'donut-scope',
    section: 'Culture',
    kicker: 'CULTURE · TYPOGRAPHY & CRAFT',
    title: 'The Return of Composable Editorial Grids on the Open Web',
    deck: 'Donut-scoped @scope slots let complex literary layouts nest cards inside columns without style leakage.',
    byline: 'BY MARGOT DELACROIX · GENEVA',
    readTime: '3 MIN READ',
    quote:
      '“Great newspaper design relies on restraint: crisp hairlines, generous measure, and clear typographic hierarchy.”',
    plateCaption:
      'Fig. III — Donut-scoped containment ring shielding nested editorial embeds from outer styles.',
    plateSvg: `
      <svg viewBox="0 0 560 154" width="100%" height="154" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="138" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <rect x="44" y="24" width="472" height="106" stroke="var(--sf-color-border-strong)" stroke-width="1.3"/>
        <rect x="96" y="42" width="368" height="70" fill="color-mix(in oklab, var(--sf-color-accent) 10%, transparent)" stroke="var(--sf-color-accent)" stroke-width="1.3" stroke-dasharray="4 3"/>
        <rect x="170" y="58" width="220" height="38" fill="var(--sf-color-surface)" stroke="var(--sf-color-primary)" stroke-width="1.5"/>
        <text x="280" y="81" text-anchor="middle" fill="var(--sf-color-primary)" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="700">ISOLATED NESTED @SLOT</text>
      </svg>
    `,
    paragraphs: [
      'For years, web publications struggled to balance expressive magazine art direction with maintainable component libraries. Global descendant selectors bled unpredictably into nested embeds, while atomic utility lists obscured editorial structure.',
      'Scoped component slots restore the clarity of physical type trays: a masthead owns its double rules, a lead column owns its drop cap, and nested callout boxes stay completely isolated from outer prose rules.',
    ],
  },
  {
    id: 'type-trays',
    section: 'Design',
    kicker: 'DESIGN · LETTERPRESS SYSTEMS',
    title: 'What Nineteenth-Century Specimen Books Teach Component Authors',
    deck: 'Block inheritance and @parent; echo the modular brass rules and wood-type matrices of historic print houses.',
    byline: 'BY HENRIK LINDQVIST · ZURICH',
    readTime: '4 MIN READ',
    quote:
      '“Compositors never re-cast an entire alphabet just to change the ink weight of a single headline.”',
    plateCaption:
      'Fig. IV — Modular brass-rule type tray dividing layout, surface, and state blocks cleanly.',
    plateSvg: `
      <svg viewBox="0 0 560 154" width="100%" height="154" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="138" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <rect x="34" y="28" width="148" height="98" stroke="var(--sf-color-border-strong)" stroke-width="1.2"/>
        <rect x="206" y="28" width="148" height="98" stroke="var(--sf-color-primary)" stroke-width="1.5"/>
        <rect x="378" y="28" width="148" height="98" stroke="var(--sf-color-accent)" stroke-width="1.3"/>
        <text x="108" y="81" text-anchor="middle" fill="var(--sf-color-fg)" font-family="Playfair Display, serif" font-size="16" font-weight="700">@block layout</text>
        <text x="280" y="81" text-anchor="middle" fill="var(--sf-color-primary)" font-family="Playfair Display, serif" font-size="16" font-weight="700">@block surface</text>
        <text x="452" y="81" text-anchor="middle" fill="var(--sf-color-accent)" font-family="Playfair Display, serif" font-size="16" font-weight="700">@state hover</text>
      </svg>
    `,
    paragraphs: [
      'Master printers of the late nineteenth century organized their composing rooms around strict modularity. Leading strips, brass hairlines, and display matrices snapped together predictably so a single evening edition could be re-plated in minutes.',
      'Twig-style CSS inheritance brings that exact discipline to digital interfaces: extend a base specimen once, keep its accessible focus geometry via @parent;, and swap only the ink surface you intend to refine.',
    ],
  },
];

const SECTIONS: Array<'ALL' | DispatchArticle['section']> = [
  'ALL',
  'Front Page',
  'Science',
  'Culture',
  'Design',
];
const TYPE_SIZES = [
  { id: 'compact', label: 'A-', size: '0.95rem' },
  { id: 'standard', label: 'A', size: '1.04rem' },
  { id: 'large', label: 'A+', size: '1.16rem' },
] as const;

function bootstrapPress(): void {
  const sectionsEl = document.getElementById('pr-sections')!;
  const sizesEl = document.getElementById('pr-sizes')!;
  const colToggleBtn = document.getElementById('pr-col-toggle') as HTMLButtonElement;
  const clipCountEl = document.getElementById('pr-clip-count')!;
  const clippedStampEl = document.getElementById('pr-clipped-stamp')!;
  const clipBtn = document.getElementById('pr-clip-btn') as HTMLButtonElement;
  const clipListEl = document.getElementById('pr-clip-list')!;
  const plateSvgEl = document.getElementById('pr-plate-svg')!;
  const plateCaptionEl = document.getElementById('pr-plate-caption')!;
  const kickerEl = document.getElementById('pr-kicker')!;
  const titleEl = document.getElementById('pr-title')!;
  const deckEl = document.getElementById('pr-deck')!;
  const bylineEl = document.getElementById('pr-byline')!;
  const readTimeEl = document.getElementById('pr-readtime')!;
  const bodyWrapEl = document.getElementById('pr-body-wrap')!;
  const quoteEl = document.getElementById('pr-quote')!;
  const dispatchListEl = document.getElementById('pr-dispatch-list')!;

  mountSubAppChrome({
    rawCss: pressSfRaw,
    themeBtn: document.getElementById('pr-theme-btn') as HTMLButtonElement,
    lightLabel: 'Newsprint',
    darkLabel: 'Microfilm',
    xrayBtn: document.getElementById('pr-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'pr-btn xs ghost',
    xrayActiveAttr: 'pr-btn xs crimson',
    sourceDialog: document.getElementById('pr-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('pr-view-source') as HTMLButtonElement | null,
      document.getElementById('pr-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('pr-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('pr-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('pr-source-stats')!,
    sourceCodeEl: document.getElementById('pr-source-code')!,
  });

  let activeSection: 'ALL' | DispatchArticle['section'] = 'ALL';
  let activeArticleId = ARTICLES[0].id;
  let activeSizeId: (typeof TYPE_SIZES)[number]['id'] = 'standard';
  let isTwoCol = true;
  const clippedIds = new Set<string>();

  const renderAll = (): void => {
    const visible =
      activeSection === 'ALL' ? ARTICLES : ARTICLES.filter((a) => a.section === activeSection);
    const current = visible.find((a) => a.id === activeArticleId) ?? visible[0] ?? ARTICLES[0];
    activeArticleId = current.id;

    sectionsEl.innerHTML = SECTIONS.map(
      (sec) => `
        <button type="button" data-sec="${sec}" data-sf="pr-btn xs ghost" aria-pressed="${sec === activeSection}">
          ${escapeHtml(sec)}
        </button>
      `
    ).join('');

    sizesEl.innerHTML = TYPE_SIZES.map(
      (sz) => `
        <button type="button" data-size="${sz.id}" data-sf="pr-btn xs ghost" aria-pressed="${sz.id === activeSizeId}">
          ${sz.label}
        </button>
      `
    ).join('');

    colToggleBtn.setAttribute('aria-pressed', String(isTwoCol));
    colToggleBtn.textContent = isTwoCol ? '2-Col Print' : '1-Col Folio';

    const sizeSpec = TYPE_SIZES.find((s) => s.id === activeSizeId) ?? TYPE_SIZES[1];
    sf.set(bodyWrapEl, {
      columns: isTwoCol,
      '$reader-size': sizeSpec.size,
    });

    const isClipped = clippedIds.has(current.id);
    clipCountEl.textContent = `FOLIO CLIPPINGS: ${clippedIds.size}`;
    clipBtn.setAttribute('aria-pressed', String(isClipped));
    clipBtn.textContent = isClipped ? 'Clipped ✓' : 'Clip to Folio';
    sf.set(clippedStampEl, { hidden: !isClipped });

    kickerEl.textContent = current.kicker;
    titleEl.textContent = current.title;
    deckEl.textContent = current.deck;
    bylineEl.textContent = current.byline;
    readTimeEl.textContent = current.readTime;
    quoteEl.textContent = current.quote;
    plateSvgEl.innerHTML = current.plateSvg;
    plateCaptionEl.textContent = current.plateCaption;

    bodyWrapEl.innerHTML = current.paragraphs
      .map(
        (p, idx) => `<p data-sf="${idx === 0 ? 'dropcap-lead | m:0' : 'm:0'}">${escapeHtml(p)}</p>`
      )
      .join('');

    dispatchListEl.innerHTML = visible
      .map(
        (a) => `
          <button type="button" data-art="${a.id}" data-sf="dispatch-item" aria-pressed="${a.id === current.id}">
            <div data-sf="row between center w:full text:xs mono uppercase">
              <span data-sf="text:primary font:bold">${escapeHtml(a.section)} &middot; ${escapeHtml(a.readTime)}</span>
              ${clippedIds.has(a.id) ? '<span data-sf="text:accent font:bold">CLIPPED</span>' : ''}
            </div>
            <strong data-sf="pr-headline | text:lg font:bold text:fg leading:snug">${escapeHtml(a.title)}</strong>
            <span data-sf="text:xs text:muted leading:relaxed">${escapeHtml(a.deck)}</span>
          </button>
        `
      )
      .join('');

    if (clippedIds.size === 0) {
      clipListEl.innerHTML =
        'No dispatches clipped yet. Click &ldquo;Clip to Folio&rdquo; on any article to stamp and bookmark it.';
    } else {
      clipListEl.innerHTML = [...clippedIds]
        .map((id) => ARTICLES.find((a) => a.id === id))
        .filter((a): a is DispatchArticle => Boolean(a))
        .map(
          (a) => `
            <button type="button" data-clip-jump="${a.id}" data-sf="row between center gap:2 p:2 bg:surface-2 border text:xs align:left pointer text:fg">
              <span data-sf="pr-headline | font:bold truncate">${escapeHtml(a.title)}</span>
              <span data-sf="mono text:primary shrink:0">READ &rarr;</span>
            </button>
          `
        )
        .join('');
    }
  };

  sectionsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-sec]');
    if (!btn?.dataset.sec) return;
    activeSection = btn.dataset.sec as 'ALL' | DispatchArticle['section'];
    renderAll();
  });

  sizesEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-size]');
    if (!btn?.dataset.size) return;
    activeSizeId = btn.dataset.size as (typeof TYPE_SIZES)[number]['id'];
    renderAll();
  });

  colToggleBtn.addEventListener('click', () => {
    isTwoCol = !isTwoCol;
    renderAll();
  });

  clipBtn.addEventListener('click', () => {
    if (clippedIds.has(activeArticleId)) clippedIds.delete(activeArticleId);
    else clippedIds.add(activeArticleId);
    renderAll();
  });

  clipListEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-clip-jump]'
    );
    if (!btn?.dataset.clipJump) return;
    activeSection = 'ALL';
    activeArticleId = btn.dataset.clipJump;
    renderAll();
  });

  dispatchListEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-art]');
    if (!btn?.dataset.art) return;
    activeArticleId = btn.dataset.art;
    renderAll();
  });

  renderAll();
}

bootstrapPress();

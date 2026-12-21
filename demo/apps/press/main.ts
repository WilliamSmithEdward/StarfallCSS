import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './press.sf.css';
import pressSfRaw from './press.sf.css?raw';

interface DispatchArticle {
  id: string;
  section: 'Front Page' | 'Science' | 'Culture';
  kicker: string;
  title: string;
  deck: string;
  byline: string;
  readTime: string;
  quote: string;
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
    quote: '“When the browser itself guarantees override precedence, style sheets shrink back to human-scale prose.”',
    paragraphs: [
      'Across engineering teams building high-density editorial interfaces, a quiet shift has unfolded over the past eighteen months. Rather than shipping client-side JavaScript utilities solely to reconcile conflicting utility class strings, architects are returning to native CSS @layer tiers compiled cleanly at build time.',
      'By declaring templates, donut-scoped slots, variants, utilities, and overrides in strict ascending order, a single HTML attribute carries complete visual intent. Editors can tweak padding or typography inline without ever resorting to !important or breaking inherited accessibility rings.',
      'This broadsheet itself demonstrates the principle: one stylesheet defines newsprint ivory, archival microfilm dark mode, double-rule mastheads, and reactive reader scale — leaving zero runtime CSS dependencies in the bundle.',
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
    quote: '“In sRGB, mixing crimson with ivory slides through muddy browns; in oklab, the ink stays true to paper.”',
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
    quote: '“Great newspaper design relies on restraint: crisp hairlines, generous measure, and clear typographic hierarchy.”',
    paragraphs: [
      'For years, web publications struggled to balance expressive magazine art direction with maintainable component libraries. Global descendant selectors bled unpredictably into nested embeds, while atomic utility lists obscured editorial structure.',
      'Scoped component slots restore the clarity of physical type trays: a masthead owns its double rules, a lead column owns its drop cap, and nested callout boxes stay completely isolated from outer prose rules.',
    ],
  },
];

const SECTIONS: Array<'ALL' | DispatchArticle['section']> = ['ALL', 'Front Page', 'Science', 'Culture'];
const TYPE_SIZES = [
  { id: 'compact', label: 'A-', size: '0.94rem' },
  { id: 'standard', label: 'A', size: '1.05rem' },
  { id: 'large', label: 'A+', size: '1.18rem' },
] as const;

function bootstrapPress(): void {
  const sectionsEl = document.getElementById('pr-sections')!;
  const sizesEl = document.getElementById('pr-sizes')!;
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

    const sizeSpec = TYPE_SIZES.find((s) => s.id === activeSizeId) ?? TYPE_SIZES[1];
    sf.set(bodyWrapEl, { '$reader-size': sizeSpec.size });

    kickerEl.textContent = current.kicker;
    titleEl.textContent = current.title;
    deckEl.textContent = current.deck;
    bylineEl.textContent = current.byline;
    readTimeEl.textContent = current.readTime;
    quoteEl.textContent = current.quote;

    bodyWrapEl.innerHTML = current.paragraphs
      .map(
        (p, idx) =>
          `<p data-sf="${idx === 0 ? 'dropcap-lead | m:0' : 'm:0'}">${escapeHtml(p)}</p>`
      )
      .join('');

    dispatchListEl.innerHTML = visible
      .map(
        (a) => `
          <button type="button" data-art="${a.id}" data-sf="dispatch-item" aria-pressed="${a.id === current.id}">
            <span data-sf="text:xs mono uppercase text:primary font:bold">${escapeHtml(a.section)} &middot; ${escapeHtml(a.readTime)}</span>
            <strong data-sf="pr-headline | text:lg font:bold text:fg leading:snug">${escapeHtml(a.title)}</strong>
            <span data-sf="text:xs text:muted leading:relaxed">${escapeHtml(a.deck)}</span>
          </button>
        `
      )
      .join('');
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

  dispatchListEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-art]');
    if (!btn?.dataset.art) return;
    activeArticleId = btn.dataset.art;
    renderAll();
  });

  renderAll();
}

bootstrapPress();

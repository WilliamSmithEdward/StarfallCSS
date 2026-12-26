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
    id: 'mindanao-trench',
    section: 'Front Page',
    kicker: 'FRONT PAGE · MARITIME DESK',
    title: 'Bathysphere Crew Charts Unmapped Trench Ridge Off Mindanao',
    deck: 'Acoustic soundings taken four thousand fathoms below the Philippine Sea reveal a basalt shelf untouched by earlier hydrographic charts.',
    byline: 'BY CLARA VANCE · LONDON BUREAU',
    readTime: '4 MIN READ',
    quote:
      '“At four thousand fathoms the compass steadies and the ocean floor rises like cathedral stone.”',
    plateCaption:
      'Fig. I. Cross-section bathymetric sounding along the 126th meridian east, depth in fathoms.',
    plateSvg: `
      <svg viewBox="0 0 560 156" width="100%" height="156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="140" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <path d="M22 36 Q70 30 118 36 T214 36 T310 36 T406 36 T538 36" stroke="var(--sf-color-accent)" stroke-width="1.3"/>
        <g stroke="var(--sf-color-border)" stroke-width="0.75" stroke-dasharray="3 4">
          <line x1="22" y1="62" x2="538" y2="62"/><line x1="22" y1="88" x2="538" y2="88"/><line x1="22" y1="114" x2="538" y2="114"/>
        </g>
        <path d="M22 72 L116 84 L182 134 L254 138 L314 96 L386 128 L468 106 L538 82 L538 148 L22 148 Z" fill="color-mix(in oklab, var(--sf-color-fg) 8%, transparent)" stroke="var(--sf-color-border-strong)" stroke-width="1.4"/>
        <line x1="314" y1="36" x2="314" y2="96" stroke="var(--sf-color-primary)" stroke-width="1.2" stroke-dasharray="2 3"/>
        <circle cx="314" cy="96" r="4.5" fill="var(--sf-color-primary)"/>
        <circle cx="314" cy="36" r="3" fill="var(--sf-color-fg)"/>
        <text x="324" y="54" fill="var(--sf-color-primary)" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="700">BASALT RIDGE · 3,840 FATHOMS</text>
        <text x="32" y="142" fill="var(--sf-color-muted)" font-family="JetBrains Mono, monospace" font-size="8">126°E MERIDIAN PROFILE</text>
      </svg>
    `,
    paragraphs: [
      'Aboard the survey vessel Pelorus, three hydrographers have completed the first continuous acoustic traverse along the southern lip of the Mindanao trench. Operating through squalls that kept merchant steamers well north of the channel, the crew logged more than four hundred sonar echoes across seventy nautical miles.',
      'Halfway across the abyssal plain, the returning ping broke sharply upward, tracing a serrated basalt ridge nearly twelve hundred feet higher than any Admiralty sheet had recorded. Samples brought up by weighted dredge show glazed volcanic pillow rock free of continental silt.',
      'Charts corrected from the expedition will reach harbor masters in Manila and Singapore next month, revising submarine cable routes planned for the autumn monsoon window.',
    ],
  },
  {
    id: 'zodiacal-arc',
    section: 'Science',
    kicker: 'SCIENCE · ALPINE OBSERVATORY',
    title: 'High-Altitude Observatory Logs Rare Winter Zodiacal Arc',
    deck: 'Dry stratospheric air above the Jungfraujoch ridge permitted nine consecutive hours of silver-halide plate exposures.',
    byline: 'BY DR. KENJI SATO · GENEVA',
    readTime: '3 MIN READ',
    quote:
      '“When frost clears the valley haze below eleven thousand feet, interplanetary dust reveals its faintest geometry.”',
    plateCaption:
      'Fig. II. Ecliptic inclination and zenithal arc plotted at 04:20 CET from Sphinx Terrace.',
    plateSvg: `
      <svg viewBox="0 0 560 156" width="100%" height="156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="140" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <path d="M54 134 A226 168 0 0 1 506 134" stroke="var(--sf-color-border-strong)" stroke-width="1" stroke-dasharray="4 4"/>
        <path d="M94 134 Q280 18 466 134" stroke="var(--sf-color-primary)" stroke-width="1.8"/>
        <path d="M126 134 Q280 54 434 134" stroke="var(--sf-color-accent)" stroke-width="1.2" stroke-dasharray="3 3"/>
        <line x1="280" y1="20" x2="280" y2="134" stroke="var(--sf-color-border)" stroke-width="0.9"/>
        <circle cx="280" cy="76" r="4" fill="var(--sf-color-primary)"/>
        <circle cx="196" cy="92" r="2.2" fill="var(--sf-color-fg)"/>
        <circle cx="364" cy="86" r="2.2" fill="var(--sf-color-fg)"/>
        <text x="292" y="72" fill="var(--sf-color-primary)" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="700">ECLIPTIC ZENITH 23.4°</text>
        <text x="32" y="142" fill="var(--sf-color-muted)" font-family="JetBrains Mono, monospace" font-size="8">SPHINX TERRACE · 3,571 M</text>
      </svg>
    `,
    paragraphs: [
      'Astronomers stationed at the Sphinx terrace logged an unusually sharp column of winter zodiacal light rising forty degrees above the eastern horizon before astronomical dawn. Barometric high pressure over the Bernese Oberland held humidity below twelve percent throughout the night.',
      'Comparing the new glass plates against archives from 1911 suggests the faint dust band shifts subtly in brightness following prolonged solar minima, giving European observatories a clean baseline ahead of the spring equinox.',
    ],
  },
  {
    id: 'kyoto-joinery',
    section: 'Culture',
    kicker: 'CULTURE · ARCHITECTURE & CRAFT',
    title: 'Kyoto Joiners Complete Twenty-Year Cedar Reconstruction Without Nails',
    deck: 'Interlocking hinoki scarf joints cut strictly by hand chisel allow the temple roof beams to flex safely through seismic tremors.',
    byline: 'BY MARGOT DELACROIX · KYOTO',
    readTime: '3 MIN READ',
    quote:
      '“Iron corrodes inside living timber; cedar wedged to cedar settles tighter with every passing decade.”',
    plateCaption: 'Fig. III. Kanawa-tsugi interlocking scarf joint with central oak draw-pin.',
    plateSvg: `
      <svg viewBox="0 0 560 156" width="100%" height="156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="140" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <path d="M56 54 H252 V76 H308 V54 H504 V102 H308 V80 H252 V102 H56 Z" fill="color-mix(in oklab, var(--sf-color-fg) 6%, transparent)" stroke="var(--sf-color-border-strong)" stroke-width="1.5"/>
        <rect x="272" y="40" width="16" height="76" fill="color-mix(in oklab, var(--sf-color-primary) 22%, var(--sf-color-surface))" stroke="var(--sf-color-primary)" stroke-width="1.4"/>
        <line x1="252" y1="78" x2="308" y2="78" stroke="var(--sf-color-accent)" stroke-width="1.2" stroke-dasharray="3 2"/>
        <text x="280" y="30" text-anchor="middle" fill="var(--sf-color-primary)" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="700">OAK DRAW-PIN</text>
        <text x="56" y="132" fill="var(--sf-color-muted)" font-family="JetBrains Mono, monospace" font-size="8">KANAWA-TSUGI BEAM SCARF · SCALE 1:10</text>
      </svg>
    `,
    paragraphs: [
      'After two decades of seasoning mountain cypress in open-sided sheds north of Kyoto, master temple carpenters have lowered the final ridge beam into place using hemp rigging and hand-planed cedar wedges. Not a single steel bolt enters the structural frame.',
      'Each scarf joint was pared with curved chisels until the mating faces drew snug under a single oak locking pin, ensuring any single beam can be unpinned and renewed a century hence without dismantling the pavilion.',
    ],
  },
  {
    id: 'basel-foundry',
    section: 'Design',
    kicker: 'DESIGN · LETTERPRESS CRAFT',
    title: 'Inside the Basel Foundry Still Cutting Steel Display Punches by Hand',
    deck: 'In a quiet Rhine courtyard, three engravers preserve nineteenth-century roman matrices cast for small-run literary editions.',
    byline: 'BY HENRIK LINDQVIST · BASEL',
    readTime: '4 MIN READ',
    quote:
      '“Optical balance happens at six-point steel scale, long before ink ever meets dampened cotton rag.”',
    plateCaption:
      'Fig. IV. Steel counterpunch geometry and brass matrix gauge from the Kleinbasel workshop.',
    plateSvg: `
      <svg viewBox="0 0 560 156" width="100%" height="156" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="8" y="8" width="544" height="140" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <rect x="44" y="28" width="136" height="100" stroke="var(--sf-color-border-strong)" stroke-width="1.2"/>
        <text x="112" y="96" text-anchor="middle" fill="var(--sf-color-fg)" font-family="Playfair Display, serif" font-size="56" font-weight="700">R</text>
        <line x1="44" y1="54" x2="516" y2="54" stroke="var(--sf-color-border)" stroke-width="0.9" stroke-dasharray="3 3"/>
        <line x1="44" y1="96" x2="516" y2="96" stroke="var(--sf-color-primary)" stroke-width="1" stroke-dasharray="3 3"/>
        <rect x="218" y="38" width="298" height="80" stroke="var(--sf-color-border-strong)" stroke-width="1.1"/>
        <text x="367" y="74" text-anchor="middle" fill="var(--sf-color-fg)" font-family="Playfair Display, serif" font-size="22" font-style="italic">Meridian Roman 18 pt</text>
        <text x="367" y="100" text-anchor="middle" fill="var(--sf-color-muted)" font-family="JetBrains Mono, monospace" font-size="8.5">COUNTER DEPTH 1.42 MM · LEAD-ANTIMONY</text>
      </svg>
    `,
    paragraphs: [
      'Behind tall timber shutters off Rheingasse, punchcutters still temper bars of annealed tool steel over charcoal braziers before striking each letterform into soft copper matrices. Every serif bracket is inspected under a brass loupe against smoke proofs.',
      'Publishers in Zurich, Milan, and Edinburgh commission fresh castings each winter for poetry chapbooks and architectural monographs whose readers prize the crisp bite of lead impression on rag paper.',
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
    sourceOpenButtons: [document.getElementById('pr-view-source') as HTMLButtonElement | null],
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
        'No dispatches clipped yet. Use &ldquo;Clip to Folio&rdquo; on any dispatch to keep it here.';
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

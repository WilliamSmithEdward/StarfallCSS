import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './monolith.sf.css';
import monolithSfRaw from './monolith.sf.css?raw';

interface Landmark {
  code: string;
  name: string;
  architect: string;
  city: string;
  decade: '1960s' | '1970s' | '1990s';
  year: number;
  height: string;
  stories: string;
  material: string;
  system: string;
  status: string;
  coords: string;
  summary: string;
  svg: string;
}

const LANDMARKS: Landmark[] = [
  {
    code: '01',
    name: 'Trellick Tower',
    architect: 'Ernő Goldfinger',
    city: 'London, UK',
    decade: '1970s',
    year: 1972,
    height: '98 M',
    stories: '31',
    material: 'Board-Formed Concrete',
    system: 'Detached Service Core',
    status: 'Grade II* Listed',
    coords: '51.5236°N, 0.2055°W',
    summary:
      'Iconic 31-story residential slab paired with a freestanding concrete elevator & boiler tower connected by skybridges every third floor.',
    svg: `<svg viewBox="0 0 360 220" width="100%" height="220" fill="none" stroke="currentColor" stroke-width="2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="64" y="24" width="144" height="176"/>
      <rect x="234" y="16" width="44" height="184"/>
      <rect x="266" y="34" width="28" height="24" fill="var(--sf-color-primary)" stroke="currentColor"/>
      <line x1="208" y1="64" x2="234" y2="64"/><line x1="208" y1="106" x2="234" y2="106"/><line x1="208" y1="148" x2="234" y2="148"/>
      <line x1="64" y1="54" x2="208" y2="54" stroke-width="1"/><line x1="64" y1="84" x2="208" y2="84" stroke-width="1"/>
      <line x1="64" y1="114" x2="208" y2="114" stroke-width="1"/><line x1="64" y1="144" x2="208" y2="144" stroke-width="1"/>
      <line x1="64" y1="174" x2="208" y2="174" stroke-width="1"/>
      <line x1="28" y1="200" x2="332" y2="200" stroke-width="2.5"/>
    </svg>`,
  },
  {
    code: '02',
    name: 'Habitat 67',
    architect: 'Moshe Safdie',
    city: 'Montréal, CA',
    decade: '1960s',
    year: 1967,
    height: '38 M',
    stories: '12',
    material: 'Precast Concrete Modules',
    system: 'Cantilevered Stack',
    status: 'Heritage Monument',
    coords: '45.5000°N, 73.5436°W',
    summary:
      '354 identical prefabricated concrete housing boxes cantilevered into stepped garden terraces overlooking the Saint Lawrence River.',
    svg: `<svg viewBox="0 0 360 220" width="100%" height="220" fill="none" stroke="currentColor" stroke-width="2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="52" y="152" width="76" height="48"/><rect x="128" y="152" width="76" height="48"/><rect x="204" y="152" width="84" height="48"/>
      <rect x="82" y="104" width="76" height="48"/><rect x="174" y="104" width="84" height="48"/>
      <rect x="116" y="56" width="80" height="48" fill="var(--sf-color-primary)" fill-opacity="0.24"/>
      <rect x="166" y="24" width="60" height="32"/>
      <line x1="28" y1="200" x2="332" y2="200" stroke-width="2.5"/>
    </svg>`,
  },
  {
    code: '03',
    name: 'Salk Institute',
    architect: 'Louis Kahn',
    city: 'La Jolla, US',
    decade: '1960s',
    year: 1965,
    height: '22 M',
    stories: '06',
    material: 'Pozzolanic Concrete & Teak',
    system: 'Symmetrical Mirror Axis',
    status: 'Active Research Campus',
    coords: '32.8872°N, 117.2464°W',
    summary:
      'Two mirrored laboratory wings flanking a stark travertine plaza bisected by a narrow linear water channel aiming directly at the Pacific horizon.',
    svg: `<svg viewBox="0 0 360 220" width="100%" height="220" fill="none" stroke="currentColor" stroke-width="2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <polygon points="36,42 146,74 146,184 36,200"/><polygon points="324,42 214,74 214,184 324,200"/>
      <line x1="180" y1="84" x2="180" y2="200" stroke="var(--sf-color-primary)" stroke-width="3"/>
      <line x1="146" y1="112" x2="36" y2="100" stroke-width="1"/><line x1="214" y1="112" x2="324" y2="100" stroke-width="1"/>
      <line x1="146" y1="148" x2="36" y2="150" stroke-width="1"/><line x1="214" y1="148" x2="324" y2="150" stroke-width="1"/>
      <line x1="28" y1="200" x2="332" y2="200" stroke-width="2.5"/>
    </svg>`,
  },
  {
    code: '04',
    name: 'Nakagin Capsule',
    architect: 'Kisho Kurokawa',
    city: 'Tokyo, JP',
    decade: '1970s',
    year: 1972,
    height: '54 M',
    stories: '13',
    material: 'Steel-Clad Modules',
    system: 'Metabolist Bolt-On Pods',
    status: 'Archival Monograph',
    coords: '35.6656°N, 139.7634°E',
    summary:
      '140 replaceable living capsules with circular porthole windows bolted to two central concrete shafts — the manifesto of Japanese Metabolism.',
    svg: `<svg viewBox="0 0 360 220" width="100%" height="220" fill="none" stroke="currentColor" stroke-width="2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="116" y="28" width="54" height="42"/><circle cx="143" cy="49" r="10"/>
      <rect x="178" y="42" width="54" height="42"/><circle cx="205" cy="63" r="10"/>
      <rect x="108" y="76" width="54" height="42" fill="var(--sf-color-primary)" fill-opacity="0.22"/><circle cx="135" cy="97" r="10"/>
      <rect x="172" y="90" width="54" height="42"/><circle cx="199" cy="111" r="10"/>
      <rect x="118" y="124" width="54" height="42"/><circle cx="145" cy="145" r="10"/>
      <rect x="178" y="138" width="54" height="42"/><circle cx="205" cy="159" r="10"/>
      <line x1="28" y1="200" x2="332" y2="200" stroke-width="2.5"/>
    </svg>`,
  },
  {
    code: '05',
    name: 'Barbican Estate',
    architect: 'Chamberlin, Powell & Bon',
    city: 'London, UK',
    decade: '1970s',
    year: 1976,
    height: '123 M',
    stories: '42',
    material: 'Bush-Hammered Concrete',
    system: 'Elevated Podium City',
    status: 'Grade II Listed',
    coords: '51.5202°N, 0.0938°W',
    summary:
      'Self-contained pedestrian highwalk citadel featuring monumental bush-hammered concrete barrel vaults, water courts, and three triangular towers.',
    svg: `<svg viewBox="0 0 360 220" width="100%" height="220" fill="none" stroke="currentColor" stroke-width="2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="46" y="128" width="268" height="72"/>
      <path d="M74 200 V158 A24 24 0 0 1 122 158 V200"/>
      <path d="M156 200 V158 A24 24 0 0 1 204 158 V200"/>
      <path d="M238 200 V158 A24 24 0 0 1 286 158 V200"/>
      <rect x="148" y="22" width="64" height="106"/>
      <rect x="166" y="42" width="28" height="24" fill="var(--sf-color-primary)" stroke="currentColor"/>
      <line x1="28" y1="200" x2="332" y2="200" stroke-width="2.5"/>
    </svg>`,
  },
  {
    code: '06',
    name: 'Kunsthaus Bregenz',
    architect: 'Peter Zumthor',
    city: 'Bregenz, AT',
    decade: '1990s',
    year: 1997,
    height: '30 M',
    stories: '04',
    material: 'Etched Glass & Concrete',
    system: 'Shingled Light Cube',
    status: 'Active Museum',
    coords: '47.5048°N, 9.7478°E',
    summary:
      'Monolithic cube clad in 712 overlapping acid-etched glass shingles diffusing Lake Constance daylight onto poured-in-place structural concrete slabs.',
    svg: `<svg viewBox="0 0 360 220" width="100%" height="220" fill="none" stroke="currentColor" stroke-width="2" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="96" y="34" width="168" height="166"/>
      <line x1="96" y1="68" x2="264" y2="68" stroke-width="1"/>
      <line x1="96" y1="102" x2="264" y2="102" stroke-width="1"/>
      <line x1="96" y1="136" x2="264" y2="136" stroke-width="1"/>
      <line x1="96" y1="170" x2="264" y2="170" stroke-width="1"/>
      <line x1="152" y1="34" x2="152" y2="200" stroke-width="1"/>
      <line x1="208" y1="34" x2="208" y2="200" stroke-width="1"/>
      <rect x="152" y="102" width="56" height="34" fill="var(--sf-color-primary)" fill-opacity="0.28"/>
      <line x1="28" y1="200" x2="332" y2="200" stroke-width="2.5"/>
    </svg>`,
  },
];

const DECADES: Array<'ALL' | Landmark['decade']> = ['ALL', '1960s', '1970s', '1990s'];

function bootstrapMonolith(): void {
  const heroNumEl = document.getElementById('mn-hero-num')!;
  const totalCountEl = document.getElementById('mn-total-count')!;
  const heroCoordsEl = document.getElementById('mn-hero-coords')!;
  const heroMatEl = document.getElementById('mn-hero-mat')!;
  const plateIdEl = document.getElementById('mn-plate-id')!;
  const stageEl = document.getElementById('mn-stage')!;
  const svgWrapEl = document.getElementById('mn-svg-wrap')!;
  const decadeTagEl = document.getElementById('mn-decade-tag')!;
  const yearEl = document.getElementById('mn-year')!;
  const titleEl = document.getElementById('mn-title')!;
  const architectEl = document.getElementById('mn-architect')!;
  const summaryEl = document.getElementById('mn-summary')!;
  const heightEl = document.getElementById('mn-height')!;
  const storiesEl = document.getElementById('mn-stories')!;
  const systemEl = document.getElementById('mn-system')!;
  const statusEl = document.getElementById('mn-status')!;
  const gridBtn = document.getElementById('mn-toggle-grid') as HTMLButtonElement;
  const sectionBtn = document.getElementById('mn-toggle-section') as HTMLButtonElement;
  const cyanoBtn = document.getElementById('mn-toggle-cyano') as HTMLButtonElement;
  const cadCoordsEl = document.getElementById('mn-cad-coords')!;
  const filtersEl = document.getElementById('mn-filters')!;
  const tableBodyEl = document.getElementById('mn-table-body')!;

  mountSubAppChrome({
    rawCss: monolithSfRaw,
    themeBtn: document.getElementById('mn-theme-btn') as HTMLButtonElement,
    lightLabel: 'ALABASTER',
    darkLabel: 'BLUEPRINT',
    xrayBtn: document.getElementById('mn-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'mono-btn xs flat',
    xrayActiveAttr: 'mono-btn xs signal',
    sourceDialog: document.getElementById('mn-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('mn-view-source') as HTMLButtonElement | null,
      document.getElementById('mn-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('mn-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('mn-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('mn-source-stats')!,
    sourceCodeEl: document.getElementById('mn-source-code')!,
  });

  let activeCode = LANDMARKS[0].code;
  let activeDecade: 'ALL' | Landmark['decade'] = 'ALL';
  let showGrid = true;
  let showSection = false;
  let showCyano = false;

  const renderPlate = (): void => {
    const item = LANDMARKS.find((l) => l.code === activeCode) ?? LANDMARKS[0];
    heroNumEl.textContent = item.code;
    heroCoordsEl.textContent = item.coords;
    heroMatEl.textContent = item.material.toUpperCase();
    plateIdEl.textContent = `PLATE ${item.code} // ${item.name.toUpperCase()}`;
    svgWrapEl.innerHTML = item.svg;
    decadeTagEl.textContent = `${item.decade.toUpperCase()} MONOGRAPH`;
    yearEl.textContent = String(item.year);
    titleEl.textContent = item.name;
    architectEl.textContent = `${item.architect} · ${item.city}`;
    summaryEl.textContent = item.summary;
    heightEl.textContent = item.height;
    storiesEl.textContent = item.stories;
    systemEl.textContent = item.system.toUpperCase();
    statusEl.textContent = item.status.toUpperCase();
  };

  const renderFilters = (): void => {
    filtersEl.innerHTML = DECADES.map(
      (d) => `
        <button
          type="button"
          data-decade="${d}"
          data-sf="mono-btn xs flat"
          aria-pressed="${d === activeDecade}"
        >
          ${d}
        </button>
      `
    ).join('');
  };

  const renderTable = (): void => {
    const list =
      activeDecade === 'ALL' ? LANDMARKS : LANDMARKS.filter((l) => l.decade === activeDecade);
    totalCountEl.textContent = String(list.length).padStart(2, '0');

    tableBodyEl.innerHTML = list
      .map(
        (l) => `
          <button
            type="button"
            data-code="${l.code}"
            data-sf="archive-row"
            aria-pressed="${l.code === activeCode}"
          >
            <span data-sf="mono text:xs font:bold @md:span:1">${l.code}</span>
            <span data-sf="mono-display | font:bold uppercase text:base @md:span:3">${escapeHtml(l.name)}</span>
            <span data-sf="text:xs mono @md:span:3">${escapeHtml(l.architect)}</span>
            <span data-sf="text:xs mono @md:span:2">${escapeHtml(l.city)}</span>
            <span data-sf="text:xs mono @md:span:2">${escapeHtml(l.material)}</span>
            <span data-sf="text:xs mono font:bold tabular-nums @md:span:1 @md:align:right">${l.year}</span>
          </button>
        `
      )
      .join('');
  };

  const stepPlate = (delta: number): void => {
    const idx = LANDMARKS.findIndex((l) => l.code === activeCode);
    const nextIdx = (((idx + delta) % LANDMARKS.length) + LANDMARKS.length) % LANDMARKS.length;
    activeCode = LANDMARKS[nextIdx].code;
    renderPlate();
    renderTable();
  };

  document.getElementById('mn-prev-plate')?.addEventListener('click', () => stepPlate(-1));
  document.getElementById('mn-next-plate')?.addEventListener('click', () => stepPlate(1));

  gridBtn.addEventListener('click', () => {
    showGrid = !showGrid;
    gridBtn.setAttribute('aria-pressed', String(showGrid));
    gridBtn.textContent = showGrid ? 'GRID: ON' : 'GRID: OFF';
    sf.set(stageEl, { 'show-grid': showGrid });
  });

  sectionBtn.addEventListener('click', () => {
    showSection = !showSection;
    sectionBtn.setAttribute('aria-pressed', String(showSection));
    sectionBtn.textContent = showSection ? 'SECTION: ON' : 'SECTION CUT';
    sf.set(stageEl, { 'show-section': showSection });
  });

  cyanoBtn.addEventListener('click', () => {
    showCyano = !showCyano;
    cyanoBtn.setAttribute('aria-pressed', String(showCyano));
    cyanoBtn.textContent = showCyano ? 'CYANOTYPE: ON' : 'CYANOTYPE';
    sf.set(stageEl, { cyanotype: showCyano });
  });

  // 120fps CAD drafting crosshair synced to pointer position inside elevation stage
  let cadRaf = 0;
  let pendingX = 0;
  let pendingY = 0;
  stageEl.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const rect = stageEl.getBoundingClientRect();
    pendingX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    pendingY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    if (cadRaf) return;
    cadRaf = window.requestAnimationFrame(() => {
      cadRaf = 0;
      stageEl.style.setProperty('--sf-cx', `${pendingX.toFixed(1)}px`);
      stageEl.style.setProperty('--sf-cy', `${pendingY.toFixed(1)}px`);
      const mmX = String(Math.round(pendingX * 14)).padStart(4, '0');
      const mmY = String(Math.round(pendingY * 14)).padStart(4, '0');
      cadCoordsEl.textContent = `X ${mmX} MM · Y ${mmY} MM`;
    });
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
    if (e.key === 'ArrowRight') stepPlate(1);
    else if (e.key === 'ArrowLeft') stepPlate(-1);
  });

  window.addEventListener('beforeunload', () => {
    if (cadRaf) window.cancelAnimationFrame(cadRaf);
  });

  filtersEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-decade]');
    if (!btn?.dataset.decade) return;
    activeDecade = btn.dataset.decade as 'ALL' | Landmark['decade'];
    renderFilters();
    renderTable();
  });

  tableBodyEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-code]');
    if (!btn?.dataset.code) return;
    activeCode = btn.dataset.code;
    renderPlate();
    renderTable();
  });

  renderFilters();
  renderPlate();
  renderTable();
}

bootstrapMonolith();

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

function draftingFrame(
  elevationLabel: string,
  scaleLabel: string,
  axes: Array<[number, string]>
): string {
  const axisSvg = axes
    .map(
      ([x, label]) => `
      <line x1="${x}" y1="30" x2="${x}" y2="256" stroke="currentColor" stroke-opacity="0.22" stroke-width="0.75" stroke-dasharray="4 4"/>
      <circle cx="${x}" cy="20" r="8" fill="none" stroke="currentColor" stroke-opacity="0.65" stroke-width="1"/>
      <text x="${x}" y="23" text-anchor="middle" stroke="none" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600" fill="currentColor" fill-opacity="0.88">${label}</text>`
    )
    .join('');

  return `
    <defs>
      <pattern id="mn-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" stroke-opacity="0.22" stroke-width="1"/>
      </pattern>
    </defs>
    ${axisSvg}
    <line x1="34" y1="256" x2="526" y2="256" stroke="currentColor" stroke-width="2"/>
    <line x1="52" y1="44" x2="52" y2="256" stroke="currentColor" stroke-opacity="0.45" stroke-width="0.9"/>
    <line x1="46" y1="44" x2="58" y2="44" stroke="currentColor" stroke-width="1.2"/>
    <line x1="46" y1="256" x2="58" y2="256" stroke="currentColor" stroke-width="1.2"/>
    <text x="44" y="47" text-anchor="end" stroke="none" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600" fill="currentColor" fill-opacity="0.82">${elevationLabel}</text>
    <text x="44" y="259" text-anchor="end" stroke="none" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600" fill="currentColor" fill-opacity="0.82">0.0M</text>
    <g transform="translate(34, 272)">
      <rect x="0" y="0" width="24" height="4" fill="currentColor" stroke="none"/>
      <rect x="24" y="0" width="24" height="4" fill="none" stroke="currentColor" stroke-width="1"/>
      <rect x="48" y="0" width="24" height="4" fill="currentColor" stroke="none"/>
      <text x="82" y="5" stroke="none" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600" fill="currentColor" fill-opacity="0.72">${scaleLabel}</text>
    </g>
  `;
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
      '31-story residential slab paired with a freestanding elevator and boiler tower linked by skybridges every third floor.',
    svg: `<svg viewBox="0 0 560 288" width="100%" height="288" fill="none" stroke="currentColor" stroke-width="1.6" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${draftingFrame('+98.0M', 'SCALE 1:500 · SOUTH ELEVATION', [
        [118, 'A'],
        [298, 'B'],
        [366, 'C'],
        [426, 'D'],
      ])}
      <rect x="118" y="54" width="180" height="202" fill="url(#mn-hatch)" stroke="currentColor" stroke-width="1.8"/>
      <rect x="334" y="42" width="52" height="214" stroke="currentColor" stroke-width="1.8"/>
      <rect x="386" y="56" width="44" height="34" fill="var(--sf-color-primary)" fill-opacity="0.88" stroke="currentColor" stroke-width="1.8"/>
      <line x1="360" y1="22" x2="360" y2="42" stroke="var(--sf-color-primary)" stroke-width="2"/>
      <rect x="298" y="88" width="36" height="12"/><rect x="298" y="132" width="36" height="12"/><rect x="298" y="176" width="36" height="12"/><rect x="298" y="220" width="36" height="12"/>
      <path d="M118 76 H298 M118 98 H298 M118 120 H298 M118 142 H298 M118 164 H298 M118 186 H298 M118 208 H298 M118 230 H298" stroke-width="0.9"/>
      <path d="M154 54 V256 M190 54 V256 M226 54 V256 M262 54 V256" stroke-opacity="0.42" stroke-width="0.85"/>
      <path d="M352 42 V256 M368 42 V256" stroke-opacity="0.45" stroke-width="0.9"/>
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
      '354 prefabricated concrete housing boxes cantilevered into stepped garden terraces overlooking the Saint Lawrence.',
    svg: `<svg viewBox="0 0 560 288" width="100%" height="288" fill="none" stroke="currentColor" stroke-width="1.6" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${draftingFrame('+38.0M', 'SCALE 1:400 · CLUSTER SECTION', [
        [110, 'A'],
        [230, 'B'],
        [350, 'C'],
        [456, 'D'],
      ])}
      <rect x="86" y="206" width="96" height="50" fill="url(#mn-hatch)"/><rect x="182" y="206" width="96" height="50"/><rect x="278" y="206" width="96" height="50" fill="url(#mn-hatch)"/><rect x="374" y="206" width="92" height="50"/>
      <rect x="122" y="156" width="96" height="50"/><rect x="242" y="156" width="96" height="50" fill="url(#mn-hatch)"/><rect x="350" y="156" width="92" height="50"/>
      <rect x="166" y="106" width="98" height="50" fill="var(--sf-color-primary)" fill-opacity="0.26"/><rect x="282" y="106" width="102" height="50"/>
      <rect x="218" y="56" width="108" height="50" fill="url(#mn-hatch)"/><rect x="256" y="42" width="44" height="14"/>
      <path d="M104 222 H164 M200 222 H260 M296 222 H356 M140 172 H200 M260 172 H320 M184 122 H244 M300 122 H364" stroke-width="1" stroke-opacity="0.65"/>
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
    status: 'Research Campus',
    coords: '32.8872°N, 117.2464°W',
    summary:
      'Mirrored laboratory wings flanking a travertine plaza bisected by a linear water channel aligned with the Pacific.',
    svg: `<svg viewBox="0 0 560 288" width="100%" height="288" fill="none" stroke="currentColor" stroke-width="1.6" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${draftingFrame('+22.0M', 'PERSPECTIVE AXIS · WEST PLAZA', [
        [88, 'N'],
        [280, 'CL'],
        [472, 'S'],
      ])}
      <polygon points="88,60 236,104 236,232 88,256" fill="url(#mn-hatch)"/>
      <polygon points="472,60 324,104 324,232 472,256" fill="url(#mn-hatch)"/>
      <line x1="280" y1="126" x2="280" y2="256" stroke="var(--sf-color-primary)" stroke-width="3.2"/>
      <line x1="236" y1="146" x2="88" y2="128" stroke-width="1"/><line x1="324" y1="146" x2="472" y2="128" stroke-width="1"/>
      <line x1="236" y1="188" x2="88" y2="192" stroke-width="1"/><line x1="324" y1="188" x2="472" y2="192" stroke-width="1"/>
      <path d="M138 75 V248 M188 90 V240 M422 75 V248 M372 90 V240" stroke-width="1" stroke-opacity="0.6"/>
      <line x1="236" y1="126" x2="324" y2="126" stroke-dasharray="3 3" stroke-opacity="0.5"/>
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
      '140 replaceable living capsules with circular porthole windows bolted to two central concrete service shafts.',
    svg: `<svg viewBox="0 0 560 288" width="100%" height="288" fill="none" stroke="currentColor" stroke-width="1.6" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${draftingFrame('+54.0M', 'SCALE 1:300 · TOWER A & B', [
        [196, 'A'],
        [280, 'B'],
        [364, 'C'],
      ])}
      <rect x="248" y="42" width="64" height="214" fill="url(#mn-hatch)" stroke-opacity="0.5"/>
      <rect x="176" y="48" width="76" height="44"/><circle cx="214" cy="70" r="11"/>
      <rect x="296" y="64" width="76" height="44"/><circle cx="334" cy="86" r="11"/>
      <rect x="166" y="100" width="76" height="44" fill="var(--sf-color-primary)" fill-opacity="0.28"/><circle cx="204" cy="122" r="11"/>
      <rect x="290" y="116" width="76" height="44"/><circle cx="328" cy="138" r="11"/>
      <rect x="182" y="152" width="76" height="44"/><circle cx="220" cy="174" r="11"/>
      <rect x="302" y="168" width="76" height="44"/><circle cx="340" cy="190" r="11"/>
      <rect x="172" y="204" width="84" height="52"/><rect x="296" y="216" width="84" height="40"/>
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
      'Elevated pedestrian highwalk citadel with bush-hammered concrete barrel vaults, water courts, and three triangular towers.',
    svg: `<svg viewBox="0 0 560 288" width="100%" height="288" fill="none" stroke="currentColor" stroke-width="1.6" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${draftingFrame('+123.0M', 'SCALE 1:600 · PODIUM & TOWER', [
        [118, 'A'],
        [280, 'B'],
        [442, 'C'],
      ])}
      <rect x="92" y="168" width="376" height="88" fill="url(#mn-hatch)"/>
      <path d="M126 256 V206 A30 30 0 0 1 186 206 V256" fill="var(--sf-color-surface)"/>
      <path d="M250 256 V206 A30 30 0 0 1 310 206 V256" fill="var(--sf-color-surface)"/>
      <path d="M374 256 V206 A30 30 0 0 1 434 206 V256" fill="var(--sf-color-surface)"/>
      <rect x="234" y="42" width="92" height="126"/>
      <path d="M258 42 V168 M280 42 V168 M302 42 V168" stroke-width="0.9" stroke-opacity="0.5"/>
      <path d="M234 74 H326 M234 106 H326 M234 138 H326" stroke-width="0.9" stroke-opacity="0.5"/>
      <rect x="258" y="74" width="44" height="32" fill="var(--sf-color-primary)" fill-opacity="0.82"/>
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
      'Monolithic cube clad in 712 overlapping acid-etched glass shingles diffusing Lake Constance daylight onto poured concrete slabs.',
    svg: `<svg viewBox="0 0 560 288" width="100%" height="288" fill="none" stroke="currentColor" stroke-width="1.6" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${draftingFrame('+30.0M', 'SCALE 1:250 · SHINGLED FACADE', [
        [168, 'A'],
        [280, 'B'],
        [392, 'C'],
      ])}
      <rect x="168" y="48" width="224" height="208"/>
      <path d="M168 78 H392 M168 108 H392 M168 138 H392 M168 168 H392 M168 198 H392 M168 228 H392" stroke-width="0.95"/>
      <path d="M212 48 V256 M258 48 V256 M302 48 V256 M348 48 V256" stroke-width="0.9" stroke-opacity="0.55"/>
      <rect x="258" y="138" width="44" height="30" fill="var(--sf-color-primary)" fill-opacity="0.32"/>
      <rect x="192" y="168" width="176" height="88" fill="url(#mn-hatch)" stroke-opacity="0.35"/>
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
    darkLabel: 'GRAPHITE',
    xrayBtn: document.getElementById('mn-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'mono-btn xs flat',
    xrayActiveAttr: 'mono-btn xs signal',
    sourceDialog: document.getElementById('mn-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [document.getElementById('mn-view-source') as HTMLButtonElement | null],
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

  window.addEventListener('pagehide', () => {
    if (cadRaf) {
      window.cancelAnimationFrame(cadRaf);
      cadRaf = 0;
    }
  });

  filtersEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-decade]');
    if (!btn?.dataset.decade) return;
    activeDecade = (btn.dataset.decade as 'ALL' | Landmark['decade']) ?? 'ALL';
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

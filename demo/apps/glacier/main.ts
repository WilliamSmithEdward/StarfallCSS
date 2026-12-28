import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './glacier.sf.css';
import glacierSfRaw from './glacier.sf.css?raw';

interface RouteWaypoint {
  id: string;
  label: string;
  altM: number;
  grade: string;
  x: number;
  y: number;
  note: string;
}

interface AlpineRoute {
  id: string;
  label: string;
  sector: string;
  name: string;
  summitM: number;
  distKm: string;
  baseTempC: number;
  avalanche: string;
  avalancheTone: 'success' | 'warning' | 'danger';
  profilePath: string;
  waypoints: RouteWaypoint[];
  weatherWindow: Array<{ time: string; light: string; gust: string }>;
}

const WIND_DIRS = [
  { label: 'N', deg: 0 },
  { label: 'NE', deg: 45 },
  { label: 'E', deg: 90 },
  { label: 'SE', deg: 135 },
  { label: 'S', deg: 180 },
  { label: 'SW', deg: 225 },
  { label: 'W', deg: 270 },
  { label: 'NW', deg: 315 },
] as const;

const ROUTES: AlpineRoute[] = [
  {
    id: 'svolvaer',
    label: 'Lofoten Ridge',
    sector: 'SECTOR 01 · LOFOTEN ARCHIPELAGO',
    name: 'Svolvær North Couloir',
    summitM: 1146,
    distKm: '11.4 KM',
    baseTempC: -4,
    avalanche: 'AVALANCHE: MODERATE (2/5)',
    avalancheTone: 'warning',
    profilePath: 'M12 152 L76 132 L144 96 L212 104 L286 38 L354 78 L428 118 L488 152',
    waypoints: [
      {
        id: 'base',
        label: '01 Fjord Trailhead',
        altM: 180,
        grade: '12%',
        x: 76,
        y: 132,
        note: 'Sheltered birch approach above Svolvær harbor; dry granite snowpack.',
      },
      {
        id: 'col',
        label: '02 Granite Saddle',
        altM: 690,
        grade: '26%',
        x: 144,
        y: 96,
        note: 'Exposed wind lip facing Vestfjorden; crampons recommended past 650m.',
      },
      {
        id: 'summit',
        label: '03 North Cairn',
        altM: 1146,
        grade: '34%',
        x: 286,
        y: 38,
        note: 'Panoramic 360° Norwegian Sea ridge; strong crosswind gusts along crest.',
      },
    ],
    weatherWindow: [
      { time: '06:00', light: 'BLUE HOUR', gust: '22 KM/H' },
      { time: '12:00', light: 'LOW SUN 14°', gust: '32 KM/H' },
      { time: '18:00', light: 'DUSK', gust: '38 KM/H' },
      { time: '00:00', light: 'AURORA KP4', gust: '26 KM/H' },
    ],
  },
  {
    id: 'lyngen',
    label: 'Lyngen Alps',
    sector: 'SECTOR 02 · TROMS FJORD',
    name: 'Jiehkkevárri Glacier Traverse',
    summitM: 1834,
    distKm: '19.8 KM',
    baseTempC: -8,
    avalanche: 'AVALANCHE: CONSIDERABLE (3/5)',
    avalancheTone: 'danger',
    profilePath: 'M12 152 L92 126 L168 72 L244 26 L326 62 L404 94 L488 152',
    waypoints: [
      {
        id: 'base',
        label: '01 Blåvatnet Moraine',
        altM: 340,
        grade: '15%',
        x: 92,
        y: 126,
        note: 'Glacial moraine staging; rope up prior to lower crevasse field.',
      },
      {
        id: 'col',
        label: '02 Icefall Col',
        altM: 1210,
        grade: '31%',
        x: 168,
        y: 72,
        note: 'Steep blue-ice serac corridor; verify 457 kHz beacon group check.',
      },
      {
        id: 'summit',
        label: '03 Summit Ice Dome',
        altM: 1834,
        grade: '38%',
        x: 244,
        y: 26,
        note: 'Highest point in Troms; corniced east face drops straight to Lyngenfjord.',
      },
    ],
    weatherWindow: [
      { time: '06:00', light: 'TWILIGHT', gust: '28 KM/H' },
      { time: '12:00', light: 'CLEAR 11°', gust: '41 KM/H' },
      { time: '18:00', light: 'ALPENGLOW', gust: '46 KM/H' },
      { time: '00:00', light: 'STARFIELD', gust: '34 KM/H' },
    ],
  },
  {
    id: 'svalbard',
    label: 'Svalbard Pass',
    sector: 'SECTOR 03 · 78°N SPITSBERGEN',
    name: 'Nordenskiöld Ice Cap',
    summitM: 1050,
    distKm: '14.2 KM',
    baseTempC: -13,
    avalanche: 'AVALANCHE: LOW (1/5)',
    avalancheTone: 'success',
    profilePath: 'M12 152 L88 116 L176 86 L264 68 L348 54 L424 98 L488 152',
    waypoints: [
      {
        id: 'base',
        label: '01 Adventdalen Base',
        altM: 120,
        grade: '8%',
        x: 88,
        y: 116,
        note: 'Firm polar snowdrift; pulk sledge glides cleanly across valley floor.',
      },
      {
        id: 'col',
        label: '02 Plateau Marker',
        altM: 640,
        grade: '18%',
        x: 264,
        y: 68,
        note: 'High-Arctic whiteout risk; navigate by magnetic compass bearing.',
      },
      {
        id: 'summit',
        label: '03 Observatory Crest',
        altM: 1050,
        grade: '22%',
        x: 348,
        y: 54,
        note: '78°N polar horizon overlooking Isfjorden pack ice.',
      },
    ],
    weatherWindow: [
      { time: '06:00', light: 'POLAR DUSK', gust: '19 KM/H' },
      { time: '12:00', light: 'CIVIL ARC', gust: '24 KM/H' },
      { time: '18:00', light: 'TWILIGHT', gust: '29 KM/H' },
      { time: '00:00', light: 'AURORA KP6', gust: '21 KM/H' },
    ],
  },
];

const GEAR_KIT = [
  { id: 'beacon', name: '457 kHz Avalanche Transceiver', kg: 0.4, packed: true },
  { id: 'crampons', name: '12-Point Steel Crampons', kg: 1.1, packed: true },
  { id: 'shell', name: '3-Layer Hardshell + Down Belay', kg: 1.8, packed: true },
  { id: 'rope', name: '40m Dry Glacier Rope & Ice Screws', kg: 3.6, packed: true },
  { id: 'stove', name: 'Titanium Snow-Melt Stove + Fuel', kg: 1.4, packed: false },
];

function bootstrapGlacier(): void {
  const peaksEl = document.getElementById('gl-peaks')!;
  const sectorEl = document.getElementById('gl-sector')!;
  const peakNameEl = document.getElementById('gl-peak-name')!;
  const avalancheEl = document.getElementById('gl-avalanche')!;
  const profileSvgEl = document.getElementById('gl-profile-svg')!;
  const waypointsEl = document.getElementById('gl-waypoints')!;
  const wpNoteEl = document.getElementById('gl-wp-note')!;
  const wpGradeEl = document.getElementById('gl-wp-grade')!;
  const weatherStripEl = document.getElementById('gl-weather-strip')!;
  const compassEl = document.getElementById('gl-compass')!;
  const windDirsEl = document.getElementById('gl-wind-dirs')!;
  const beaconWarnEl = document.getElementById('gl-beacon-warn')!;
  const summitEl = document.getElementById('gl-summit')!;
  const distEl = document.getElementById('gl-dist')!;
  const chillEl = document.getElementById('gl-chill')!;
  const packKgEl = document.getElementById('gl-pack-kg')!;
  const windSlider = document.getElementById('gl-wind-slider') as HTMLInputElement;
  const windValEl = document.getElementById('gl-wind-val')!;
  const gearListEl = document.getElementById('gl-gear-list')!;

  const compassSpring = sf.spring(
    compassEl,
    { '$wind-deg': 315 },
    { stiffness: 120, damping: 14, units: { '$wind-deg': 'deg' } }
  );

  mountSubAppChrome({
    rawCss: glacierSfRaw,
    themeBtn: document.getElementById('gl-theme-btn') as HTMLButtonElement,
    lightLabel: 'Glacial Day',
    darkLabel: 'Polar Night',
    xrayBtn: document.getElementById('gl-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'gl-btn xs ghost',
    xrayActiveAttr: 'gl-btn xs beacon',
    sourceDialog: document.getElementById('gl-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [document.getElementById('gl-view-source') as HTMLButtonElement | null],
    sourceCloseBtn: document.getElementById('gl-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('gl-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('gl-source-stats')!,
    sourceCodeEl: document.getElementById('gl-source-code')!,
  });

  let activeRouteId = ROUTES[0].id;
  let activeWpIdx = 2;
  let activeWindDir: (typeof WIND_DIRS)[number]['label'] = 'NW';
  const packedSet = new Set<string>(GEAR_KIT.filter((g) => g.packed).map((g) => g.id));

  const renderWindDirs = () => {
    windDirsEl.innerHTML = WIND_DIRS.map(
      (d) => `
        <button type="button" data-dir="${d.label}" data-sf="gl-btn xs ghost | !px:1.5 !py:1 mono" aria-pressed="${d.label === activeWindDir}">
          ${d.label}
        </button>
      `
    ).join('');
  };

  const syncTelemetry = () => {
    const route = ROUTES.find((r) => r.id === activeRouteId) ?? ROUTES[0];
    const wp = route.waypoints[activeWpIdx] ?? route.waypoints[2];
    const windKmh = Number(windSlider.value);
    const lapseDrop = (wp.altM / 100) * 0.65;
    const chill = Math.round(route.baseTempC - lapseDrop - windKmh * 0.22);

    windValEl.textContent = `${windKmh} KM/H (${activeWindDir})`;
    summitEl.textContent = `${wp.altM.toLocaleString()} M`;
    chillEl.textContent = `${chill}°C`;
    wpNoteEl.textContent = wp.note;
    wpGradeEl.textContent = `GRADE ${wp.grade}`;

    let totalKg = 2.5;
    for (const item of GEAR_KIT) {
      if (packedSet.has(item.id)) totalKg += item.kg;
    }
    packKgEl.textContent = `${totalKg.toFixed(1)} KG`;
    sf.set(beaconWarnEl, { hidden: packedSet.has('beacon') });
  };

  const renderRoute = () => {
    const route = ROUTES.find((r) => r.id === activeRouteId) ?? ROUTES[0];
    const wp = route.waypoints[activeWpIdx] ?? route.waypoints[2];
    sectorEl.textContent = route.sector;
    peakNameEl.textContent = route.name;
    distEl.textContent = route.distKm;
    avalancheEl.textContent = route.avalanche;
    avalancheEl.setAttribute('data-sf', `gl-stamp ${route.avalancheTone}`);

    peaksEl.innerHTML = ROUTES.map(
      (r) => `
        <button type="button" data-route="${r.id}" data-sf="gl-btn xs ghost" aria-pressed="${r.id === activeRouteId}">
          ${escapeHtml(r.label)}
        </button>
      `
    ).join('');

    const wpMarkers = route.waypoints
      .map((pt, idx) => {
        const isSelected = idx === activeWpIdx;
        return `
          <g>
            ${isSelected ? `<line x1="${pt.x}" y1="${pt.y}" x2="${pt.x}" y2="164" stroke="var(--sf-color-accent)" stroke-dasharray="3 3" stroke-width="1.2"/>` : ''}
            <circle cx="${pt.x}" cy="${pt.y}" r="${isSelected ? '6.5' : '4'}" fill="${isSelected ? 'var(--sf-color-accent)' : 'var(--sf-color-primary)'}" stroke="var(--sf-color-surface)" stroke-width="1.5"/>
            ${isSelected ? `<circle cx="${pt.x}" cy="${pt.y}" r="13" stroke="var(--sf-color-accent)" stroke-opacity="0.45" stroke-width="1.4"/>` : ''}
            <text x="${pt.x}" y="${isSelected ? pt.y - 18 : pt.y - 11}" text-anchor="middle" fill="${isSelected ? 'var(--sf-color-fg)' : 'var(--sf-color-muted)'}" font-family="JetBrains Mono, monospace" font-size="${isSelected ? '10' : '8.5'}" font-weight="${isSelected ? '700' : '500'}">${pt.altM}M</text>
          </g>
        `;
      })
      .join('');

    profileSvgEl.innerHTML = `
      <svg viewBox="0 0 520 194" width="100%" height="194" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="glAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--sf-color-primary)" stop-opacity="0.26"/>
            <stop offset="100%" stop-color="var(--sf-color-primary)" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <path d="M26 144 C112 122 184 98 272 78 C356 60 422 92 504 128" stroke="var(--sf-color-border-strong)" stroke-width="0.75" stroke-opacity="0.45"/>
        <path d="M26 118 C120 92 198 64 282 48 C362 34 434 72 504 106" stroke="var(--sf-color-border-strong)" stroke-width="0.75" stroke-opacity="0.38"/>
        <ellipse cx="286" cy="52" rx="76" ry="24" stroke="var(--sf-color-border-strong)" stroke-width="0.7" stroke-opacity="0.35" stroke-dasharray="2 3"/>
        <ellipse cx="286" cy="52" rx="44" ry="14" stroke="var(--sf-color-primary)" stroke-width="0.8" stroke-opacity="0.4"/>
        <line x1="26" y1="44" x2="504" y2="44" stroke="var(--sf-color-border)" stroke-dasharray="3 6"/>
        <line x1="26" y1="98" x2="504" y2="98" stroke="var(--sf-color-border)" stroke-dasharray="3 6"/>
        <line x1="26" y1="152" x2="504" y2="152" stroke="var(--sf-color-border-strong)" stroke-width="1"/>
        <text x="22" y="47" text-anchor="end" fill="var(--sf-color-subtle)" font-family="JetBrains Mono, monospace" font-size="7.5">1200</text>
        <text x="22" y="101" text-anchor="end" fill="var(--sf-color-subtle)" font-family="JetBrains Mono, monospace" font-size="7.5">600</text>
        <text x="22" y="155" text-anchor="end" fill="var(--sf-color-subtle)" font-family="JetBrains Mono, monospace" font-size="7.5">0M</text>
        <g transform="translate(14, 0)">
          <path d="${route.profilePath} L488 152 L12 152 Z" fill="url(#glAreaGrad)"/>
          <path d="${route.profilePath}" stroke="var(--sf-color-primary)" stroke-width="2.2" stroke-linejoin="round"/>
          ${wpMarkers}
        </g>
        <text x="504" y="180" text-anchor="end" fill="var(--sf-color-subtle)" font-family="JetBrains Mono, monospace" font-size="7.5">CONTOUR INTERVAL 100M · UTM 33W</text>
      </svg>
    `;

    waypointsEl.innerHTML = route.waypoints
      .map(
        (pt, idx) => `
          <button type="button" data-wp-idx="${idx}" data-sf="waypoint-chip" aria-pressed="${idx === activeWpIdx}">
            <span data-sf="row between center w:full">
              <strong data-sf="text:fg">${escapeHtml(pt.label)}</strong>
              <span data-sf="text:primary">${pt.altM}m</span>
            </span>
            <span data-sf="text:subtle">Grade ${pt.grade}</span>
          </button>
        `
      )
      .join('');

    weatherStripEl.innerHTML = route.weatherWindow
      .map(
        (slot) => `
          <div data-sf="col gap:0.5 p:2.5 bg:surface-2/60 border-r border-b">
            <span data-sf="text:primary font:bold">${slot.time}</span>
            <span data-sf="text:fg">${slot.light}</span>
            <span data-sf="text:subtle">GUST ${slot.gust}</span>
          </div>
        `
      )
      .join('');

    void wp;
    syncTelemetry();
  };

  const renderGear = () => {
    gearListEl.innerHTML = GEAR_KIT.map(
      (item) => `
        <label data-sf="gear-check">
          <span data-sf="row center gap:2.5">
            <input type="checkbox" data-gear="${item.id}" data-sf="ui-checkbox" ${packedSet.has(item.id) ? 'checked' : ''} />
            <span data-sf="text:xs font:medium text:fg">${escapeHtml(item.name)}</span>
          </span>
          <span data-sf="text:xs mono text:subtle tabular-nums">${item.kg.toFixed(1)} kg</span>
        </label>
      `
    ).join('');
  };

  peaksEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-route]');
    if (!btn?.dataset.route) return;
    activeRouteId = btn.dataset.route;
    activeWpIdx = 2;
    renderRoute();
  });

  waypointsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-wp-idx]');
    if (!btn?.dataset.wpIdx) return;
    activeWpIdx = Number(btn.dataset.wpIdx);
    renderRoute();
  });

  windDirsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-dir]');
    const found = WIND_DIRS.find((d) => d.label === btn?.dataset.dir);
    if (!found) return;
    activeWindDir = found.label;
    compassSpring.to({ '$wind-deg': found.deg });
    renderWindDirs();
    syncTelemetry();
  });

  gearListEl.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement | null;
    if (!input?.dataset.gear) return;
    if (input.checked) packedSet.add(input.dataset.gear);
    else packedSet.delete(input.dataset.gear);
    syncTelemetry();
  });

  windSlider.addEventListener('input', syncTelemetry);
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) compassSpring.destroy();
  });

  renderWindDirs();
  renderGear();
  renderRoute();
}

bootstrapGlacier();

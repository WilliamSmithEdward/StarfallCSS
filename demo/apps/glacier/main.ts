import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './glacier.sf.css';
import glacierSfRaw from './glacier.sf.css?raw';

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
  peakX: number;
  peakY: number;
}

const ROUTES: AlpineRoute[] = [
  {
    id: 'svolvaer',
    label: 'Lofoten Ridge',
    sector: 'SECTOR 01 · LOFOTEN ARCHIPELAGO',
    name: 'Svolvær North Couloir',
    summitM: 1146,
    distKm: '11.4 KM',
    baseTempC: -6,
    avalanche: 'AVALANCHE: MODERATE (2/5)',
    avalancheTone: 'warning',
    profilePath: 'M12 152 L76 132 L144 96 L212 104 L286 38 L354 78 L428 118 L488 152',
    peakX: 286,
    peakY: 38,
  },
  {
    id: 'lyngen',
    label: 'Lyngen Alps',
    sector: 'SECTOR 02 · TROMS FJORD',
    name: 'Jiehkkevárri Glacier Traverse',
    summitM: 1834,
    distKm: '19.8 KM',
    baseTempC: -11,
    avalanche: 'AVALANCHE: CONSIDERABLE (3/5)',
    avalancheTone: 'danger',
    profilePath: 'M12 152 L92 126 L168 72 L244 26 L326 62 L404 94 L488 152',
    peakX: 244,
    peakY: 26,
  },
  {
    id: 'svalbard',
    label: 'Svalbard Pass',
    sector: 'SECTOR 03 · 78°N SPITSBERGEN',
    name: 'Nordenskiöld Ice Cap',
    summitM: 1050,
    distKm: '14.2 KM',
    baseTempC: -15,
    avalanche: 'AVALANCHE: LOW (1/5)',
    avalancheTone: 'success',
    profilePath: 'M12 152 L88 116 L176 86 L264 68 L348 54 L424 98 L488 152',
    peakX: 348,
    peakY: 54,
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
  const summitEl = document.getElementById('gl-summit')!;
  const distEl = document.getElementById('gl-dist')!;
  const chillEl = document.getElementById('gl-chill')!;
  const packKgEl = document.getElementById('gl-pack-kg')!;
  const windSlider = document.getElementById('gl-wind-slider') as HTMLInputElement;
  const windValEl = document.getElementById('gl-wind-val')!;
  const gearListEl = document.getElementById('gl-gear-list')!;

  mountSubAppChrome({
    rawCss: glacierSfRaw,
    themeBtn: document.getElementById('gl-theme-btn') as HTMLButtonElement,
    lightLabel: 'Glacial Day',
    darkLabel: 'Polar Night',
    xrayBtn: document.getElementById('gl-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'gl-btn xs ghost',
    xrayActiveAttr: 'gl-btn xs beacon',
    sourceDialog: document.getElementById('gl-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('gl-view-source') as HTMLButtonElement | null,
      document.getElementById('gl-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('gl-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('gl-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('gl-source-stats')!,
    sourceCodeEl: document.getElementById('gl-source-code')!,
  });

  let activeRouteId = ROUTES[0].id;
  const packedSet = new Set<string>(GEAR_KIT.filter((g) => g.packed).map((g) => g.id));

  const syncTelemetry = () => {
    const route = ROUTES.find((r) => r.id === activeRouteId) ?? ROUTES[0];
    const windKmh = Number(windSlider.value);
    const chill = Math.round(route.baseTempC - windKmh * 0.24);
    windValEl.textContent = `${windKmh} KM/H`;
    chillEl.textContent = `${chill}°C`;

    let totalKg = 2.5; // Base pack + poles
    for (const item of GEAR_KIT) {
      if (packedSet.has(item.id)) totalKg += item.kg;
    }
    packKgEl.textContent = `${totalKg.toFixed(1)} KG`;
  };

  const renderRoute = () => {
    const route = ROUTES.find((r) => r.id === activeRouteId) ?? ROUTES[0];
    sectorEl.textContent = route.sector;
    peakNameEl.textContent = route.name;
    summitEl.textContent = `${route.summitM.toLocaleString()} M`;
    distEl.textContent = route.distKm;
    avalancheEl.textContent = route.avalanche;
    avalancheEl.setAttribute('data-sf', `ui-badge ${route.avalancheTone} | mono`);

    peaksEl.innerHTML = ROUTES.map(
      (r) => `
        <button type="button" data-route="${r.id}" data-sf="gl-btn xs ghost" aria-pressed="${r.id === activeRouteId}">
          ${escapeHtml(r.label)}
        </button>
      `
    ).join('');

    profileSvgEl.innerHTML = `
      <svg viewBox="0 0 500 170" width="100%" height="170" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="glAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--sf-color-primary)" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="var(--sf-color-primary)" stop-opacity="0.03"/>
          </linearGradient>
        </defs>
        <line x1="12" y1="52" x2="488" y2="52" stroke="var(--sf-color-border)" stroke-dasharray="4 6"/>
        <line x1="12" y1="102" x2="488" y2="102" stroke="var(--sf-color-border)" stroke-dasharray="4 6"/>
        <path d="${route.profilePath} L488 164 L12 164 Z" fill="url(#glAreaGrad)"/>
        <path d="${route.profilePath}" stroke="var(--sf-color-primary)" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="${route.peakX}" cy="${route.peakY}" r="6" fill="var(--sf-color-accent)"/>
        <circle cx="${route.peakX}" cy="${route.peakY}" r="12" stroke="var(--sf-color-accent)" stroke-opacity="0.45" stroke-width="1.5"/>
        <text x="${route.peakX}" y="${route.peakY - 12}" text-anchor="middle" fill="var(--sf-color-fg)" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600">${route.summitM}M</text>
      </svg>
    `;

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
    renderRoute();
  });

  gearListEl.addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement | null;
    if (!input?.dataset.gear) return;
    if (input.checked) packedSet.add(input.dataset.gear);
    else packedSet.delete(input.dataset.gear);
    syncTelemetry();
  });

  windSlider.addEventListener('input', syncTelemetry);

  renderGear();
  renderRoute();
}

bootstrapGlacier();

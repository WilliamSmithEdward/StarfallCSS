import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './verdant.sf.css';
import verdantSfRaw from './verdant.sf.css?raw';

interface BiomeZone {
  id: string;
  wing: string;
  name: string;
  desc: string;
  temp: string;
  humidity: number;
  vpd: string;
  baseLux: number;
  tint: string;
}

interface Specimen {
  id: string;
  zoneId: string;
  latin: string;
  common: string;
  origin: string;
  moisture: number;
  lightNeed: string;
  leafColor: string;
  potColor: string;
}

const ZONES: BiomeZone[] = [
  {
    id: 'cloud-forest',
    wing: 'WING A · CLOUD FOREST',
    name: 'Cloud Forest Dome',
    desc: 'Filtered morning sun, cool mountain vapor, and epiphytic ferns suspended beneath arched glass ribs.',
    temp: '21.4°C',
    humidity: 84,
    vpd: '0.46 kPa',
    baseLux: 6400,
    tint: '#1b633c',
  },
  {
    id: 'orchidarium',
    wing: 'WING B · ALPINE ORCHIDARIUM',
    name: 'Mist Orchid Pavilion',
    desc: 'High-elevation slipper orchids and cloud-moss boulders cooled by slow evaporative cedar screens.',
    temp: '18.2°C',
    humidity: 78,
    vpd: '0.52 kPa',
    baseLux: 5200,
    tint: '#2a5d66',
  },
  {
    id: 'terracotta',
    wing: 'WING C · SUNLIT TERRARIUM',
    name: 'Terracotta Arid Court',
    desc: 'Warm clay vessels, sun-loving caudex figs, and bright south-facing glass panes with dry afternoon breeze.',
    temp: '25.8°C',
    humidity: 46,
    vpd: '1.68 kPa',
    baseLux: 11200,
    tint: '#9e4b22',
  },
  {
    id: 'fern-grotto',
    wing: 'WING D · SHADE GROTTO',
    name: 'Fern & Moss Grotto',
    desc: 'Dappled forest-floor light, staghorn fronds mounted on cork bark, and constant gentle rainwater runoff.',
    temp: '19.6°C',
    humidity: 88,
    vpd: '0.32 kPa',
    baseLux: 3100,
    tint: '#2c6a4a',
  },
];

const SPECIMENS: Specimen[] = [
  {
    id: 'monstera',
    zoneId: 'cloud-forest',
    latin: 'Monstera deliciosa albo',
    common: 'Variegated Swiss Cheese',
    origin: 'Oaxaca, Mexico',
    moisture: 68,
    lightNeed: 'Bright Indirect',
    leafColor: '#236b43',
    potColor: '#b35c2e',
  },
  {
    id: 'nepenthes',
    zoneId: 'cloud-forest',
    latin: 'Nepenthes truncata',
    common: 'Highland Pitcher Plant',
    origin: 'Mindanao',
    moisture: 44,
    lightNeed: 'Filtered Canopy',
    leafColor: '#2e7d50',
    potColor: '#8d5332',
  },
  {
    id: 'orchid',
    zoneId: 'orchidarium',
    latin: 'Paphiopedilum maudiae',
    common: 'Mottled Slipper Orchid',
    origin: 'Borneo Cloud Ridge',
    moisture: 76,
    lightNeed: 'Soft Morning East',
    leafColor: '#2d6a6b',
    potColor: '#7a5a42',
  },
  {
    id: 'calathea',
    zoneId: 'fern-grotto',
    latin: 'Goeppertia orbifolia',
    common: 'Silver Stripe Prayer Plant',
    origin: 'Bolivia',
    moisture: 52,
    lightNeed: 'Dappled Shade',
    leafColor: '#377a58',
    potColor: '#9e4b22',
  },
  {
    id: 'staghorn',
    zoneId: 'fern-grotto',
    latin: 'Platycerium bifurcatum',
    common: 'Mounted Staghorn Fern',
    origin: 'New South Wales',
    moisture: 38,
    lightNeed: 'Open North Light',
    leafColor: '#3b7352',
    potColor: '#694e38',
  },
  {
    id: 'ficus',
    zoneId: 'terracotta',
    latin: 'Ficus umbellata',
    common: 'Umbrella Heart Fig',
    origin: 'West Africa',
    moisture: 61,
    lightNeed: 'Direct South Sun',
    leafColor: '#487a42',
    potColor: '#b85c2d',
  },
];

const CARE_TASKS = [
  { id: 'rain', label: 'Refill rainwater cistern to 80 L', time: '07:30', done: true },
  { id: 'bark', label: 'Mist cork-mounted staghorn shields', time: '09:00', done: false },
  { id: 'vent', label: 'Crack ridge louvers above 24°C', time: '11:30', done: false },
  { id: 'log', label: 'Inspect Nepenthes pitcher fluid level', time: '15:00', done: false },
];

function specimenSvg(leaf: string, pot: string): string {
  return `
    <svg viewBox="0 0 180 160" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M90 112 C90 74 114 44 138 34 C132 72 114 98 90 112 Z" fill="${leaf}" fill-opacity="0.88"/>
      <path d="M90 112 C90 76 64 48 40 42 C48 76 66 100 90 112 Z" fill="${leaf}" fill-opacity="0.72"/>
      <path d="M90 112 C90 66 86 34 92 18 C104 46 104 82 90 112 Z" fill="${leaf}"/>
      <path d="M62 110 H118 L110 146 H70 Z" fill="${pot}"/>
      <rect x="57" y="104" width="66" height="10" rx="5" fill="${pot}"/>
    </svg>
  `;
}

function bootstrapVerdant(): void {
  const zoneListEl = document.getElementById('vd-zone-list')!;
  const atriumEl = document.getElementById('vd-atrium')!;
  const zoneBadgeEl = document.getElementById('vd-zone-badge')!;
  const zoneTitleEl = document.getElementById('vd-zone-title')!;
  const zoneDescEl = document.getElementById('vd-zone-desc')!;
  const mistStatusEl = document.getElementById('vd-mist-status')!;
  const tempEl = document.getElementById('vd-temp')!;
  const humidityEl = document.getElementById('vd-humidity')!;
  const vpdEl = document.getElementById('vd-vpd')!;
  const luxEl = document.getElementById('vd-lux')!;
  const mistBtn = document.getElementById('vd-mist-toggle') as HTMLButtonElement;
  const sunSlider = document.getElementById('vd-sun-slider') as HTMLInputElement;
  const sunValEl = document.getElementById('vd-sun-val')!;
  const specimenGridEl = document.getElementById('vd-specimen-grid')!;
  const filterWingBtn = document.getElementById('vd-filter-wing') as HTMLButtonElement;
  const waterAllBtn = document.getElementById('vd-water-all') as HTMLButtonElement;
  const careListEl = document.getElementById('vd-care-list')!;

  mountSubAppChrome({
    rawCss: verdantSfRaw,
    themeBtn: document.getElementById('vd-theme-btn') as HTMLButtonElement,
    lightLabel: 'Dew Day',
    darkLabel: 'Night Dome',
    xrayBtn: document.getElementById('vd-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'vd-btn xs ghost',
    xrayActiveAttr: 'vd-btn xs clay',
    sourceDialog: document.getElementById('vd-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('vd-view-source') as HTMLButtonElement | null,
      document.getElementById('vd-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('vd-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('vd-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('vd-source-stats')!,
    sourceCodeEl: document.getElementById('vd-source-code')!,
  });

  let activeZoneId = ZONES[0].id;
  let filterToActiveWing = false;
  let isMisting = false;

  const syncAtrium = (): void => {
    const zone = ZONES.find((z) => z.id === activeZoneId) ?? ZONES[0];
    const sunPct = Number(sunSlider.value);
    const liveHumidity = Math.min(98, zone.humidity + (isMisting ? 8 : 0));
    const liveLux = Math.round((zone.baseLux * sunPct) / 72);

    zoneBadgeEl.textContent = zone.wing;
    zoneTitleEl.textContent = zone.name;
    zoneDescEl.textContent = zone.desc;
    tempEl.textContent = zone.temp;
    humidityEl.textContent = `${liveHumidity}%`;
    vpdEl.textContent = zone.vpd;
    luxEl.textContent = `${liveLux.toLocaleString()} lx`;
    sunValEl.textContent = `${sunPct}%`;
    mistStatusEl.textContent = isMisting ? 'MIST NOZZLES: ACTIVE' : 'MIST NOZZLES: STANDBY';
    mistBtn.textContent = isMisting ? 'Stop Mist Cycle' : 'Start Mist Cycle';
    mistBtn.setAttribute('aria-pressed', String(isMisting));

    sf.set(atriumEl, {
      misting: isMisting,
      $sunlight: (sunPct / 100).toFixed(2),
      '$biome-tint': zone.tint,
    });
  };

  const renderZones = (): void => {
    zoneListEl.innerHTML = ZONES.map(
      (z) => `
        <button
          type="button"
          data-zone-id="${z.id}"
          data-sf="biome-nav-item"
          aria-pressed="${z.id === activeZoneId}"
        >
          <span>${escapeHtml(z.name)}</span>
          <span data-sf="text:xs mono opacity:75">${z.humidity}%</span>
        </button>
      `
    ).join('');
  };

  const renderSpecimens = (): void => {
    const visible = filterToActiveWing
      ? SPECIMENS.filter((s) => s.zoneId === activeZoneId)
      : [...SPECIMENS].sort((a, b) =>
          a.zoneId === activeZoneId ? -1 : b.zoneId === activeZoneId ? 1 : 0
        );

    specimenGridEl.innerHTML = visible.map((s) => {
      const low = s.moisture < 55;
      const inWing = s.zoneId === activeZoneId;
      return `
        <article
          data-specimen-id="${s.id}"
          data-sf="specimen-arch ${inWing ? 'active-wing' : ''}"
          title="Click to hydrate ${escapeHtml(s.common)}"
        >
          <div data-sf="@dome-art">${specimenSvg(s.leafColor, s.potColor)}</div>

          <div data-sf="col gap:1 text:center">
            <span data-sf="text:xs mono ${inWing ? 'text:primary font:bold' : 'text:accent'}">
              ${inWing ? 'IN THIS WING · ' : ''}${escapeHtml(s.origin)}
            </span>
            <h3 data-sf="vd-serif | m:0 text:xl leading:tight">${escapeHtml(s.common)}</h3>
            <span data-sf="text:xs italic text:muted">${escapeHtml(s.latin)}</span>
          </div>

          <div data-sf="col gap:2">
            <div data-sf="row between text:xs mono">
              <span data-sf="text:muted">Substrate Moisture</span>
              <span data-sf="${low ? 'text:accent font:bold' : 'text:primary font:semibold'} tabular-nums">${s.moisture}%</span>
            </div>
            <div data-sf="ui-progress sm ${low ? 'warning' : 'success'}" style="--sf-value:${s.moisture}%">
              <div data-sf="@bar"></div>
            </div>
            <div data-sf="row between center gap:2 pt:1">
              <span data-sf="text:xs text:subtle">${escapeHtml(s.lightNeed)}</span>
              <button
                type="button"
                data-water-id="${s.id}"
                data-sf="vd-btn xs ${low ? 'primary' : 'ghost'}"
              >
                ${low ? 'Water Now' : 'Mist +10%'}
              </button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  };

  const renderCareTasks = (): void => {
    careListEl.innerHTML = CARE_TASKS.map(
      (t) => `
        <label data-sf="care-task">
          <span data-sf="row center gap:3">
            <input type="checkbox" data-sf="ui-checkbox" ${t.done ? 'checked' : ''} />
            <span data-sf="text:sm font:medium text:fg">${escapeHtml(t.label)}</span>
          </span>
          <span data-sf="text:xs mono text:subtle tabular-nums">${t.time}</span>
        </label>
      `
    ).join('');
  };

  zoneListEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-zone-id]');
    if (!btn?.dataset.zoneId) return;
    activeZoneId = btn.dataset.zoneId;
    renderZones();
    syncAtrium();
    renderSpecimens();
  });

  filterWingBtn.addEventListener('click', () => {
    filterToActiveWing = !filterToActiveWing;
    filterWingBtn.setAttribute('aria-pressed', String(filterToActiveWing));
    filterWingBtn.setAttribute(
      'data-sf',
      filterToActiveWing ? 'vd-btn xs primary' : 'vd-btn xs ghost'
    );
    filterWingBtn.textContent = filterToActiveWing ? 'Showing Active Wing' : 'Filter to Active Wing';
    renderSpecimens();
  });

  mistBtn.addEventListener('click', () => {
    isMisting = !isMisting;
    syncAtrium();
  });

  sunSlider.addEventListener('input', syncAtrium);

  specimenGridEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-water-id], [data-specimen-id]'
    );
    const id = target?.dataset.waterId ?? target?.dataset.specimenId;
    if (!id) return;
    const specimen = SPECIMENS.find((s) => s.id === id);
    if (!specimen) return;
    specimen.moisture = specimen.moisture < 55 ? 92 : Math.min(100, specimen.moisture + 10);
    renderSpecimens();
  });

  waterAllBtn.addEventListener('click', () => {
    for (const s of SPECIMENS) {
      if (s.moisture < 65) s.moisture = 90;
    }
    renderSpecimens();
  });

  renderZones();
  renderSpecimens();
  renderCareTasks();
  syncAtrium();
}

bootstrapVerdant();

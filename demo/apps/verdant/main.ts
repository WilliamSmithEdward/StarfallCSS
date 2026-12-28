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
  plateNo: string;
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
    desc: 'Filtered morning sun, cool mountain vapor, and epiphytic ferns beneath arched glass ribs.',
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
    desc: 'High-elevation slipper orchids cooled by slow evaporative cedar screens.',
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
    desc: 'Clay vessels, caudex figs, and bright south-facing panes with dry afternoon breeze.',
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
    desc: 'Dappled forest-floor light, bark-mounted staghorns, and constant rainwater mist.',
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
    plateNo: 'TAB. I',
    zoneId: 'cloud-forest',
    latin: 'Monstera deliciosa albo',
    common: 'Variegated Monstera',
    origin: 'Oaxaca, 1,400m',
    moisture: 68,
    lightNeed: 'Bright Indirect',
    leafColor: '#236b43',
    potColor: '#9e4b22',
  },
  {
    id: 'nepenthes',
    plateNo: 'TAB. II',
    zoneId: 'cloud-forest',
    latin: 'Nepenthes truncata',
    common: 'Highland Pitcher',
    origin: 'Mindanao, 1,100m',
    moisture: 44,
    lightNeed: 'Filtered Canopy',
    leafColor: '#2a6f47',
    potColor: '#8f4728',
  },
  {
    id: 'orchid',
    plateNo: 'TAB. III',
    zoneId: 'orchidarium',
    latin: 'Paphiopedilum maudiae',
    common: 'Mottled Slipper Orchid',
    origin: 'Borneo Cloud Ridge',
    moisture: 76,
    lightNeed: 'Morning East',
    leafColor: '#285f60',
    potColor: '#7a523b',
  },
  {
    id: 'calathea',
    plateNo: 'TAB. IV',
    zoneId: 'fern-grotto',
    latin: 'Goeppertia orbifolia',
    common: 'Silver Prayer Plant',
    origin: 'Santa Cruz, Bolivia',
    moisture: 52,
    lightNeed: 'Dappled Shade',
    leafColor: '#316e4f',
    potColor: '#964c28',
  },
  {
    id: 'staghorn',
    plateNo: 'TAB. V',
    zoneId: 'fern-grotto',
    latin: 'Platycerium bifurcatum',
    common: 'Staghorn Fern',
    origin: 'New South Wales',
    moisture: 38,
    lightNeed: 'North Skylight',
    leafColor: '#356a4b',
    potColor: '#6b4d37',
  },
  {
    id: 'ficus',
    plateNo: 'TAB. VI',
    zoneId: 'terracotta',
    latin: 'Ficus umbellata',
    common: 'Umbrella Heart Fig',
    origin: 'West Africa',
    moisture: 61,
    lightNeed: 'South Glass',
    leafColor: '#3e6d3a',
    potColor: '#a65127',
  },
];

const CARE_TASKS = [
  { id: 'rain', label: 'Refill rainwater cistern to 80 L', time: '07:30', done: true },
  { id: 'bark', label: 'Mist cork-mounted staghorn shields', time: '09:00', done: false },
  { id: 'vent', label: 'Crack ridge louvers above 24°C', time: '11:30', done: false },
  { id: 'log', label: 'Inspect Nepenthes pitcher fluid level', time: '15:00', done: false },
];

// 19th-century copperplate herbarium line-engraving botanical illustrations
function specimenSvg(s: Specimen): string {
  const frame = `
    <path d="M16 184 V84 C16 40 50 14 100 14 C150 14 184 40 184 84 V184 Z" fill="none" stroke="currentColor" stroke-opacity="0.16" stroke-width="1"/>
    <text x="26" y="176" font-family="JetBrains Mono, monospace" font-size="7.5" fill="currentColor" fill-opacity="0.52" letter-spacing="1.2">${s.plateNo}</text>
    <text x="174" y="176" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="7" fill="currentColor" fill-opacity="0.44">1:4</text>
    <line x1="26" y1="164" x2="174" y2="164" stroke="currentColor" stroke-opacity="0.14" stroke-width="0.75"/>
  `;
  const roots = `
    <path d="M100 142 C96 150 88 156 80 160 M100 142 C104 150 112 156 122 159 M100 142 C100 151 98 157 95 162 M100 142 C102 151 106 158 109 162" stroke="${s.potColor}" stroke-opacity="0.55" stroke-width="1" stroke-linecap="round"/>
    <path d="M88 148 C83 151 77 152 72 155 M112 148 C117 150 124 152 129 154" stroke="${s.potColor}" stroke-opacity="0.4" stroke-width="0.8" stroke-linecap="round"/>
  `;

  if (s.id === 'monstera') {
    return `<svg viewBox="0 0 200 192" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${frame}${roots}
      <path d="M100 142 C100 116 98 92 96 68 M100 132 C110 112 124 94 138 78 M100 134 C86 116 70 100 54 88" stroke="${s.leafColor}" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M138 78 C154 64 166 78 160 98 C154 116 132 124 112 114 C118 104 128 96 122 92 C116 88 128 80 138 78 Z" fill="${s.leafColor}" fill-opacity="0.14" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M118 112 C132 100 144 90 156 80 M130 102 L152 100 M138 94 L156 90 M126 108 L142 112" stroke="${s.leafColor}" stroke-width="0.85" stroke-linecap="round"/>
      <path d="M96 68 C78 36 114 26 126 52 C134 70 118 96 96 96 C74 96 62 72 72 52 C80 36 90 46 96 68 Z" fill="${s.leafColor}" fill-opacity="0.18" stroke="${s.leafColor}" stroke-width="1.4"/>
      <path d="M96 94 V40 M96 80 L76 72 M96 68 L74 58 M96 56 L82 48 M96 80 L118 72 M96 68 L120 58 M96 56 L112 46" stroke="${s.leafColor}" stroke-width="0.9" stroke-linecap="round"/>
      <ellipse cx="83" cy="64" rx="4.5" ry="2.2" transform="rotate(-20 83 64)" fill="var(--sf-color-surface-2)" stroke="${s.leafColor}" stroke-width="0.9"/>
      <ellipse cx="111" cy="63" rx="4.5" ry="2.2" transform="rotate(20 111 63)" fill="var(--sf-color-surface-2)" stroke="${s.leafColor}" stroke-width="0.9"/>
      <path d="M54 88 C38 80 34 98 44 114 C54 128 76 126 86 114 C78 104 68 96 54 88 Z" fill="${s.leafColor}" fill-opacity="0.12" stroke="${s.leafColor}" stroke-width="1.3"/>
      <path d="M84 113 C70 104 58 96 44 90 M68 104 L52 112 M60 98 L44 102" stroke="${s.leafColor}" stroke-width="0.8" stroke-linecap="round"/>
    </svg>`;
  }
  if (s.id === 'nepenthes') {
    return `<svg viewBox="0 0 200 192" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${frame}${roots}
      <path d="M100 142 C98 106 96 76 100 36" stroke="${s.leafColor}" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M100 102 C82 72 64 58 46 66 C60 88 78 102 100 102 Z" fill="${s.leafColor}" fill-opacity="0.15" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M100 94 C118 66 138 56 154 66 C140 86 120 98 100 94 Z" fill="${s.leafColor}" fill-opacity="0.15" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M46 66 C34 74 36 96 46 106" stroke="${s.leafColor}" stroke-width="1.15" stroke-linecap="round"/>
      <path d="M46 106 C38 112 36 136 46 144 C56 150 66 138 62 118 C60 108 54 104 46 106 Z" fill="${s.potColor}" fill-opacity="0.18" stroke="${s.potColor}" stroke-width="1.4"/>
      <ellipse cx="53" cy="108" rx="9" ry="3.2" fill="var(--sf-color-surface-2)" stroke="${s.potColor}" stroke-width="1.3"/>
      <path d="M47 104 C50 96 60 96 62 103" stroke="${s.potColor}" stroke-width="1.1"/>
      <path d="M48 114 V142 M54 114 V144 M44 124 H60 M45 134 H59" stroke="${s.potColor}" stroke-opacity="0.45" stroke-width="0.7"/>
      <path d="M154 66 C166 76 164 98 152 108" stroke="${s.leafColor}" stroke-width="1.15" stroke-linecap="round"/>
      <path d="M152 108 C160 116 160 138 150 144 C140 150 132 138 136 118 C138 110 144 106 152 108 Z" fill="${s.potColor}" fill-opacity="0.16" stroke="${s.potColor}" stroke-width="1.4"/>
      <ellipse cx="145" cy="110" rx="8.5" ry="3" fill="var(--sf-color-surface-2)" stroke="${s.potColor}" stroke-width="1.3"/>
      <path d="M100 36 C88 52 88 76 100 94 C112 76 112 52 100 36 Z" fill="${s.leafColor}" fill-opacity="0.16" stroke="${s.leafColor}" stroke-width="1.3"/>
      <path d="M100 38 V92" stroke="${s.leafColor}" stroke-width="0.9"/>
    </svg>`;
  }
  if (s.id === 'orchid') {
    return `<svg viewBox="0 0 200 192" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${frame}${roots}
      <path d="M100 142 L100 72" stroke="${s.leafColor}" stroke-width="1.7" stroke-linecap="round"/>
      <path d="M100 140 C78 120 52 114 38 124 C56 138 78 144 100 140 Z" fill="${s.leafColor}" fill-opacity="0.16" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M100 140 C122 120 148 114 162 124 C144 138 122 144 100 140 Z" fill="${s.leafColor}" fill-opacity="0.16" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M100 74 C76 58 78 28 100 26 C122 28 124 58 100 74 Z" fill="${s.leafColor}" fill-opacity="0.1" stroke="${s.leafColor}" stroke-width="1.4"/>
      <path d="M100 28 V72 M93 32 C90 48 92 60 98 72 M107 32 C110 48 108 60 102 72 M86 40 C86 54 90 64 96 72 M114 40 C114 54 110 64 104 72" stroke="${s.leafColor}" stroke-opacity="0.55" stroke-width="0.8"/>
      <path d="M96 74 C76 68 52 72 44 82 C62 88 80 86 96 78 Z" fill="${s.leafColor}" fill-opacity="0.18" stroke="${s.leafColor}" stroke-width="1.3"/>
      <path d="M104 74 C124 68 148 72 156 82 C138 88 120 86 104 78 Z" fill="${s.leafColor}" fill-opacity="0.18" stroke="${s.leafColor}" stroke-width="1.3"/>
      <path d="M88 78 C86 108 114 108 112 78 C106 82 94 82 88 78 Z" fill="${s.potColor}" fill-opacity="0.2" stroke="${s.potColor}" stroke-width="1.4"/>
      <path d="M94 84 V101 M100 84 V103 M106 84 V101" stroke="${s.potColor}" stroke-opacity="0.45" stroke-width="0.75"/>
    </svg>`;
  }
  if (s.id === 'calathea') {
    return `<svg viewBox="0 0 200 192" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${frame}${roots}
      <path d="M100 142 C96 118 82 104 68 92 M100 142 C104 118 118 104 132 92 M100 142 V78" stroke="${s.leafColor}" stroke-width="1.6" stroke-linecap="round"/>
      <ellipse cx="66" cy="84" rx="28" ry="22" transform="rotate(-18 66 84)" fill="${s.leafColor}" fill-opacity="0.14" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M44 76 Q66 72 86 88 M44 86 Q64 82 82 94 M52 68 Q68 66 84 78" stroke="${s.leafColor}" stroke-opacity="0.6" stroke-width="0.85"/>
      <ellipse cx="134" cy="84" rx="28" ry="22" transform="rotate(18 134 84)" fill="${s.leafColor}" fill-opacity="0.14" stroke="${s.leafColor}" stroke-width="1.35"/>
      <path d="M156 76 Q134 72 114 88 M156 86 Q136 82 118 94 M148 68 Q132 66 116 78" stroke="${s.leafColor}" stroke-opacity="0.6" stroke-width="0.85"/>
      <ellipse cx="100" cy="54" rx="28" ry="24" fill="${s.leafColor}" fill-opacity="0.18" stroke="${s.leafColor}" stroke-width="1.45"/>
      <path d="M100 32 V76 M76 48 Q100 42 124 48 M74 58 Q100 52 126 58 M80 68 Q100 62 120 68" stroke="${s.leafColor}" stroke-opacity="0.65" stroke-width="0.9"/>
    </svg>`;
  }
  if (s.id === 'staghorn') {
    return `<svg viewBox="0 0 200 192" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      ${frame}
      <rect x="74" y="64" width="52" height="82" rx="4" fill="${s.potColor}" fill-opacity="0.14" stroke="${s.potColor}" stroke-width="1.3" stroke-dasharray="4 2"/>
      <path d="M84 74 V136 M94 70 V140 M106 72 V138 M116 76 V134" stroke="${s.potColor}" stroke-opacity="0.32" stroke-width="0.8"/>
      <circle cx="100" cy="104" r="22" fill="${s.leafColor}" fill-opacity="0.16" stroke="${s.leafColor}" stroke-width="1.4"/>
      <path d="M90 100 C70 86 50 62 38 40 C52 48 62 60 72 70 C62 64 48 64 38 72 C56 82 72 94 86 106" fill="${s.leafColor}" fill-opacity="0.16" stroke="${s.leafColor}" stroke-width="1.35" stroke-linejoin="round"/>
      <path d="M110 100 C130 86 150 62 162 40 C148 48 138 60 128 70 C138 64 152 64 162 72 C144 82 128 94 114 106" fill="${s.leafColor}" fill-opacity="0.16" stroke="${s.leafColor}" stroke-width="1.35" stroke-linejoin="round"/>
      <path d="M94 116 C86 132 74 146 62 154 M106 116 C114 132 126 146 138 154 M100 120 V156" stroke="${s.leafColor}" stroke-width="1.4" stroke-linecap="round"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 200 192" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    ${frame}${roots}
    <path d="M100 142 C100 112 99 84 100 56" stroke="${s.potColor}" stroke-width="2" stroke-linecap="round"/>
    <path d="M100 88 C74 62 42 70 46 96 C50 118 82 118 100 98 Z" fill="${s.leafColor}" fill-opacity="0.15" stroke="${s.leafColor}" stroke-width="1.35"/>
    <path d="M100 94 L54 88 M86 92 L74 78 M74 90 L64 104" stroke="${s.leafColor}" stroke-width="0.85"/>
    <path d="M100 88 C126 62 158 70 154 96 C150 118 118 118 100 98 Z" fill="${s.leafColor}" fill-opacity="0.15" stroke="${s.leafColor}" stroke-width="1.35"/>
    <path d="M100 94 L146 88 M114 92 L126 78 M126 90 L136 104" stroke="${s.leafColor}" stroke-width="0.85"/>
    <path d="M100 72 C76 42 86 24 100 32 C114 24 124 42 100 72 Z" fill="${s.leafColor}" fill-opacity="0.2" stroke="${s.leafColor}" stroke-width="1.4"/>
    <path d="M100 34 V70 M100 50 L88 42 M100 50 L112 42 M100 60 L90 54 M100 60 L110 54" stroke="${s.leafColor}" stroke-width="0.85"/>
  </svg>`;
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
  const healthBadgeEl = document.getElementById('vd-health-badge')!;
  const filterWingBtn = document.getElementById('vd-filter-wing') as HTMLButtonElement;
  const waterAllBtn = document.getElementById('vd-water-all') as HTMLButtonElement;
  const careListEl = document.getElementById('vd-care-list')!;

  const atriumPointer = sf.pointer(atriumEl, { stiffness: 120, damping: 20 });
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) atriumPointer.destroy();
  });

  mountSubAppChrome({
    rawCss: verdantSfRaw,
    themeBtn: document.getElementById('vd-theme-btn') as HTMLButtonElement,
    lightLabel: 'Dew Day',
    darkLabel: 'Night Dome',
    xrayBtn: document.getElementById('vd-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'vd-btn xs ghost',
    xrayActiveAttr: 'vd-btn xs clay',
    sourceDialog: document.getElementById('vd-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [document.getElementById('vd-view-source') as HTMLButtonElement | null],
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
    mistStatusEl.textContent = isMisting ? 'NOZZLES: ACTIVE' : 'NOZZLES: STANDBY';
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
    const avgMoisture = Math.round(
      SPECIMENS.reduce((sum, item) => sum + item.moisture, 0) / SPECIMENS.length
    );
    healthBadgeEl.textContent = `${avgMoisture}% AVG`;

    const visible = filterToActiveWing
      ? SPECIMENS.filter((s) => s.zoneId === activeZoneId)
      : [...SPECIMENS].sort((a, b) =>
          a.zoneId === activeZoneId ? -1 : b.zoneId === activeZoneId ? 1 : 0
        );

    specimenGridEl.innerHTML = visible
      .map((s) => {
        const low = s.moisture < 55;
        const inWing = s.zoneId === activeZoneId;
        return `
        <article
          data-specimen-id="${s.id}"
          data-sf="specimen-arch ${inWing ? 'active-wing' : ''}"
          title="Click to hydrate ${escapeHtml(s.common)}"
        >
          <div data-sf="@dome-art">${specimenSvg(s)}</div>

          <div data-sf="col gap:0.5 text:center">
            <span data-sf="text:xs mono ${inWing ? 'text:primary font:bold' : 'text:subtle'}">
              ${escapeHtml(s.origin)}
            </span>
            <h3 data-sf="vd-serif | m:0 text:xl leading:tight">${escapeHtml(s.common)}</h3>
            <span data-sf="text:xs italic text:muted">${escapeHtml(s.latin)}</span>
          </div>

          <div data-sf="col gap:2">
            <div data-sf="row between text:xs mono">
              <span data-sf="text:muted">Moisture</span>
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
      })
      .join('');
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
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-zone-id]'
    );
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
    filterWingBtn.textContent = filterToActiveWing ? 'Showing Active Wing' : 'Active Wing Only';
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

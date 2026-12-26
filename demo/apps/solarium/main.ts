import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './solarium.sf.css';
import solariumSfRaw from './solarium.sf.css?raw';

interface SuiteOption {
  id: string;
  name: string;
  aspect: string;
  area: string;
  baseNightly: number;
  desc: string;
  amenities: string[];
  vistaBg: string;
}

interface SpaRitual {
  id: string;
  name: string;
  duration: string;
  price: number;
  desc: string;
}

const SEASONS = [
  { id: 'spring', label: 'May Blossom', mult: 0.9 },
  { id: 'summer', label: 'High Aegean', mult: 1.15 },
  { id: 'autumn', label: 'Golden Sept', mult: 1.0 },
] as const;

const SUITES: SuiteOption[] = [
  {
    id: 'oia-cliff',
    name: 'Villa Oia Cliffside',
    aspect: 'CALDERA SUNSET VIEW',
    area: '92 m² · Heated Plunge Pool',
    baseNightly: 480,
    desc: 'Vaulted limestone chamber opening directly onto a private infinity basin over the caldera.',
    amenities: ['Heated Plunge Pool', 'Outdoor Rain Shower', 'Limestone Terrace'],
    vistaBg: 'linear-gradient(155deg, #0b4a73 0%, #247ca6 58%, #e8be82 100%)',
  },
  {
    id: 'olive-pavilion',
    name: 'Olive Grove Pavilion',
    aspect: 'GARDEN & SEA HORIZON',
    area: '74 m² · Shaded Pergola',
    baseNightly: 360,
    desc: 'Dry-stone courtyard framed by silver olive trees with a shaded cedar pergola and linen daybed.',
    amenities: ['Cedar Pergola', 'Linen Daybed', 'Wild Herb Court'],
    vistaBg: 'linear-gradient(155deg, #215158 0%, #4e8073 58%, #e5cca0 100%)',
  },
  {
    id: 'terracotta-loft',
    name: 'Terracotta Sea Terrace',
    aspect: 'EASTERN DAWN PANORAMA',
    area: '110 m² · Two-Level Suite',
    baseNightly: 540,
    desc: 'Double-height plaster loggia with carved marble soaking tub and unobstructed dawn horizon.',
    amenities: ['Private Loggia', 'Carved Marble Tub', 'Wine Alcove'],
    vistaBg: 'linear-gradient(155deg, #8c3f24 0%, #ba6f44 54%, #184e70 100%)',
  },
];

const RITUALS: SpaRitual[] = [
  {
    id: 'hammam',
    name: 'Sunset Hammam Steam',
    duration: '75 MIN',
    price: 140,
    desc: 'Heated marble vapour chamber with wild Aegean rosemary and eucalyptus.',
  },
  {
    id: 'olive-massage',
    name: 'Wild Fig & Olive Oil Massage',
    duration: '90 MIN',
    price: 185,
    desc: 'Restorative bodywork with cold-pressed Cycladic olive oil and warm basalt stones.',
  },
  {
    id: 'sail',
    name: 'Private Catamaran Sail',
    duration: 'HALF DAY',
    price: 320,
    desc: 'Secluded volcanic coves with chilled Assyrtiko and coastal mezze.',
  },
  {
    id: 'thermal',
    name: 'Saltwater Cave Plunge',
    duration: '60 MIN',
    price: 95,
    desc: 'Candlelit mineral bath carved directly into coastal pumice stone.',
  },
];

const SKY_MOODS = [
  { id: 'morning', label: 'Morning', x: '10%', y: '58%' },
  { id: 'noon', label: 'High Sun', x: '86%', y: '42%' },
  { id: 'golden', label: 'Golden Hour', x: '86%', y: '74%' },
  { id: 'dusk', label: 'Aegean Dusk', x: '88%', y: '84%' },
] as const;

// Architectural Cycladic limestone & Mediterranean light studies
function suiteArchSvg(id: string): string {
  if (id === 'olive-pavilion') {
    return `<svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="242" cy="54" r="24" fill="#fef3c7" fill-opacity="0.72"/>
      <rect x="0" y="156" width="320" height="84" fill="#173b47" fill-opacity="0.45"/>
      <path d="M0 176 Q80 168 160 176 T320 176" stroke="#fffaf2" stroke-opacity="0.34" stroke-width="1.4"/>
      <path d="M0 198 Q80 190 160 198 T320 198" stroke="#fffaf2" stroke-opacity="0.22" stroke-width="1.1"/>
      <path d="M0 0 H320 V38 H266 V164 H244 V38 H76 V164 H54 V38 H0 Z" fill="#f7efe2" fill-opacity="0.92"/>
      <path d="M76 38 H244 V48 H76 Z" fill="#d8c8b0" fill-opacity="0.72"/>
      <path d="M104 38 V58 M136 38 V58 M168 38 V58 M200 38 V58 M232 38 V58" stroke="#f7efe2" stroke-opacity="0.75" stroke-width="3"/>
      <polygon points="76,164 244,164 282,240 38,240" fill="#efe4d3" fill-opacity="0.9"/>
      <polygon points="76,164 136,164 96,240 38,240" fill="#102a43" fill-opacity="0.16"/>
      <path d="M214 164 C216 146 226 138 232 138 C238 138 242 150 240 164 Z" fill="#a84722" fill-opacity="0.78"/>
    </svg>`;
  }
  if (id === 'terracotta-loft') {
    return `<svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="160" cy="72" r="28" fill="#fed7aa" fill-opacity="0.78"/>
      <rect x="0" y="150" width="320" height="90" fill="#133d5c" fill-opacity="0.52"/>
      <path d="M0 168 Q80 162 160 168 T320 168" stroke="#fff7ed" stroke-opacity="0.4" stroke-width="1.3"/>
      <path d="M0 0 H320 V240 H282 V110 C282 72 254 48 220 48 C186 48 168 72 168 110 V240 H152 V110 C152 72 134 48 100 48 C66 48 38 72 38 110 V240 H0 Z" fill="#f5e9d9" fill-opacity="0.93"/>
      <path d="M38 186 H152 V240 H38 Z M168 186 H282 V240 H168 Z" fill="#e5d3bc" fill-opacity="0.92"/>
      <polygon points="38,186 92,186 64,240 38,240" fill="#5c2820" fill-opacity="0.18"/>
      <polygon points="168,186 222,186 194,240 168,240" fill="#5c2820" fill-opacity="0.18"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="212" cy="68" r="26" fill="#fde68a" fill-opacity="0.82"/>
    <rect x="0" y="148" width="320" height="92" fill="#0c4a6e" fill-opacity="0.54"/>
    <path d="M0 164 Q80 156 160 164 T320 164" stroke="#fffaf2" stroke-opacity="0.46" stroke-width="1.4"/>
    <path d="M0 182 Q80 174 160 182 T320 182" stroke="#fffaf2" stroke-opacity="0.26" stroke-width="1.1"/>
    <path d="M0 0 H320 V240 H252 V112 C252 60 212 24 160 24 C108 24 68 60 68 112 V240 H0 Z" fill="#faf3e7" fill-opacity="0.94"/>
    <path d="M68 112 C68 60 108 24 160 24 C212 24 252 60 252 112" stroke="#d5c6b0" stroke-width="2"/>
    <rect x="68" y="192" width="184" height="48" fill="#177099" fill-opacity="0.72"/>
    <line x1="68" y1="192" x2="252" y2="192" stroke="#faf3e7" stroke-width="3"/>
    <polygon points="68,192 142,192 104,240 68,240" fill="#092a44" fill-opacity="0.22"/>
  </svg>`;
}

function bootstrapSolarium(): void {
  const horizonEl = document.getElementById('sol-horizon')!;
  const skyControlsEl = document.getElementById('sol-sky-controls')!;
  const nightsDecBtn = document.getElementById('sol-nights-dec') as HTMLButtonElement;
  const nightsIncBtn = document.getElementById('sol-nights-inc') as HTMLButtonElement;
  const guestsDecBtn = document.getElementById('sol-guests-dec') as HTMLButtonElement;
  const guestsIncBtn = document.getElementById('sol-guests-inc') as HTMLButtonElement;
  const nightsValEl = document.getElementById('sol-nights-val')!;
  const guestsValEl = document.getElementById('sol-guests-val')!;
  const seasonGroupEl = document.getElementById('sol-season-group')!;
  const barTotalEl = document.getElementById('sol-bar-total')!;
  const stayCaptionEl = document.getElementById('sol-stay-caption')!;
  const suitesListEl = document.getElementById('sol-suites-list')!;
  const ritualsGridEl = document.getElementById('sol-rituals-grid')!;
  const folioSuiteEl = document.getElementById('sol-folio-suite')!;
  const folioLinesEl = document.getElementById('sol-folio-lines')!;
  const folioTotalEl = document.getElementById('sol-folio-total')!;
  const reserveDialog = document.getElementById('sol-reserve-dialog') as HTMLDialogElement;
  const resSummaryEl = document.getElementById('sol-res-summary')!;

  mountSubAppChrome({
    rawCss: solariumSfRaw,
    themeBtn: document.getElementById('sol-theme-btn') as HTMLButtonElement,
    lightLabel: 'Aegean Sun',
    darkLabel: 'Twilight',
    xrayBtn: document.getElementById('sol-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'horizon-pill',
    xrayActiveAttr: 'horizon-pill lit',
    sourceDialog: document.getElementById('sol-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [document.getElementById('sol-view-source') as HTMLButtonElement | null],
    sourceCloseBtn: document.getElementById('sol-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('sol-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('sol-source-stats')!,
    sourceCodeEl: document.getElementById('sol-source-code')!,
  });

  let nights = 3;
  let guests = 2;
  let skyMood: (typeof SKY_MOODS)[number]['id'] = 'noon';
  let seasonId: (typeof SEASONS)[number]['id'] = 'autumn';
  let activeSuiteId = SUITES[0].id;
  const selectedRituals = new Set<string>(['hammam']);

  const renderSkyMood = (): void => {
    const active = SKY_MOODS.find((m) => m.id === skyMood) ?? SKY_MOODS[1];
    sf.set(horizonEl, {
      morning: skyMood === 'morning',
      golden: skyMood === 'golden',
      dusk: skyMood === 'dusk',
      '$sun-x': active.x,
      '$sun-y': active.y,
    });
    skyControlsEl.innerHTML = SKY_MOODS.map(
      (m) => `
        <button
          type="button"
          data-sky="${m.id}"
          data-sf="horizon-pill ${m.id === skyMood ? 'lit' : ''}"
          aria-pressed="${m.id === skyMood}"
        >
          ${escapeHtml(m.label)}
        </button>
      `
    ).join('');
  };

  skyControlsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-sky]');
    if (!btn?.dataset.sky) return;
    skyMood = btn.dataset.sky as (typeof SKY_MOODS)[number]['id'];
    renderSkyMood();
  });

  const calcNightly = (base: number): number => {
    const mult = SEASONS.find((s) => s.id === seasonId)?.mult ?? 1;
    const guestExtra = Math.max(0, guests - 2) * 55;
    return Math.round(base * mult) + guestExtra;
  };

  const renderAll = (): void => {
    nightsValEl.textContent = String(nights);
    guestsValEl.textContent = String(guests);
    nightsDecBtn.disabled = nights <= 1;
    nightsIncBtn.disabled = nights >= 10;
    guestsDecBtn.disabled = guests <= 1;
    guestsIncBtn.disabled = guests >= 4;
    stayCaptionEl.textContent = `${nights} night${nights === 1 ? '' : 's'} · ${guests} guest${guests === 1 ? '' : 's'}`;

    seasonGroupEl.innerHTML = SEASONS.map(
      (s) => `
        <button type="button" data-season="${s.id}" data-sf="sol-btn xs ghost" aria-pressed="${s.id === seasonId}">
          ${escapeHtml(s.label)}
        </button>
      `
    ).join('');

    suitesListEl.innerHTML = SUITES.map((suite) => {
      const nightly = calcNightly(suite.baseNightly);
      const selected = suite.id === activeSuiteId;
      return `
        <article data-suite-id="${suite.id}" data-sf="suite-spread" data-pressed="${selected}">
          <div data-sf="@vista" style="background:${suite.vistaBg}">
            ${suiteArchSvg(suite.id)}
          </div>
          <div data-sf="col between gap:4 p:6 @md:span:7">
            <div data-sf="col gap:2">
              <div data-sf="row wrap between center gap:2">
                <span data-sf="text:xs uppercase tracking:wider text:accent">${escapeHtml(suite.aspect)}</span>
                <span data-sf="text:xs text:subtle">${escapeHtml(suite.area)}</span>
              </div>
              <h3 data-sf="sol-serif | m:0 text:3xl leading:tight">${escapeHtml(suite.name)}</h3>
              <p data-sf="m:0 text:sm text:muted leading:relaxed">${escapeHtml(suite.desc)}</p>
              <span data-sf="text:xs text:subtle pt:1">
                ${suite.amenities.map((a) => escapeHtml(a)).join(' &middot; ')}
              </span>
            </div>

            <div data-sf="row wrap between center gap:3 pt:3 border-t">
              <div data-sf="col">
                <strong data-sf="sol-serif | text:2xl text:primary tabular-nums">&euro;${nightly.toLocaleString()} <span data-sf="font:sans text:xs font:normal text:muted">/ night</span></strong>
                <span data-sf="text:xs text:subtle tabular-nums">&euro;${(nightly * nights).toLocaleString()} for ${nights} nights</span>
              </div>
              <button
                type="button"
                data-select-suite="${suite.id}"
                data-sf="sol-btn sm ${selected ? 'azure' : 'terracotta'}"
              >
                ${selected ? 'Selected' : 'Choose Suite'}
              </button>
            </div>
          </div>
        </article>
      `;
    }).join('');

    ritualsGridEl.innerHTML = RITUALS.map((r) => {
      const picked = selectedRituals.has(r.id);
      return `
        <button type="button" data-ritual-id="${r.id}" data-sf="ritual-tile" aria-pressed="${picked}">
          <div data-sf="row between center w:full">
            <span data-sf="text:xs mono text:accent">${r.duration}</span>
            <strong data-sf="sol-serif | text:xl text:fg tabular-nums">&euro;${r.price}</strong>
          </div>
          <span data-sf="sol-serif | text:2xl font:semibold text:fg">${escapeHtml(r.name)}</span>
          <span data-sf="text:xs text:muted leading:relaxed">${escapeHtml(r.desc)}</span>
        </button>
      `;
    }).join('');

    const activeSuite = SUITES.find((s) => s.id === activeSuiteId) ?? SUITES[0];
    const suiteTotal = calcNightly(activeSuite.baseNightly) * nights;
    let ritualsTotal = 0;
    const rows: string[] = [
      `<div data-sf="row between"><span data-sf="text:muted">${escapeHtml(activeSuite.name)} (${nights}n)</span><strong data-sf="tabular-nums">&euro;${suiteTotal.toLocaleString()}</strong></div>`,
    ];
    for (const r of RITUALS) {
      if (selectedRituals.has(r.id)) {
        ritualsTotal += r.price;
        rows.push(
          `<div data-sf="row between"><span data-sf="text:muted">${escapeHtml(r.name)}</span><strong data-sf="tabular-nums">&euro;${r.price}</strong></div>`
        );
      }
    }
    const grandTotal = suiteTotal + ritualsTotal;
    folioSuiteEl.textContent = activeSuite.name;
    folioLinesEl.innerHTML = rows.join('');
    folioTotalEl.textContent = `€${grandTotal.toLocaleString()}`;
    barTotalEl.textContent = `€${grandTotal.toLocaleString()}`;
  };

  document.getElementById('sol-nights-dec')?.addEventListener('click', () => {
    nights = Math.max(1, nights - 1);
    renderAll();
  });
  document.getElementById('sol-nights-inc')?.addEventListener('click', () => {
    nights = Math.min(10, nights + 1);
    renderAll();
  });
  document.getElementById('sol-guests-dec')?.addEventListener('click', () => {
    guests = Math.max(1, guests - 1);
    renderAll();
  });
  document.getElementById('sol-guests-inc')?.addEventListener('click', () => {
    guests = Math.min(4, guests + 1);
    renderAll();
  });

  seasonGroupEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-season]');
    if (!btn?.dataset.season) return;
    seasonId = btn.dataset.season as (typeof SEASONS)[number]['id'];
    renderAll();
  });

  suitesListEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-select-suite], [data-suite-id]'
    );
    const id = target?.dataset.selectSuite ?? target?.dataset.suiteId;
    if (!id) return;
    activeSuiteId = id;
    renderAll();
  });

  ritualsGridEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-ritual-id]'
    );
    if (!btn?.dataset.ritualId) return;
    if (selectedRituals.has(btn.dataset.ritualId)) selectedRituals.delete(btn.dataset.ritualId);
    else selectedRituals.add(btn.dataset.ritualId);
    renderAll();
  });

  const openConfirm = (): void => {
    const suite = SUITES.find((s) => s.id === activeSuiteId) ?? SUITES[0];
    const seasonLabel = SEASONS.find((s) => s.id === seasonId)?.label ?? 'Golden Sept';
    resSummaryEl.textContent = `${suite.name} reserved for ${nights} night${nights === 1 ? '' : 's'} (${guests} guest${guests === 1 ? '' : 's'}, ${seasonLabel}) with ${selectedRituals.size} spa ritual${selectedRituals.size === 1 ? '' : 's'}. Folio total: ${folioTotalEl.textContent}.`;
    if (!reserveDialog.open) reserveDialog.showModal();
  };

  document.getElementById('sol-open-reserve')?.addEventListener('click', openConfirm);
  document.getElementById('sol-confirm-btn')?.addEventListener('click', openConfirm);
  document.getElementById('sol-res-close')?.addEventListener('click', () => reserveDialog.close());
  document.getElementById('sol-res-ok')?.addEventListener('click', () => reserveDialog.close());
  reserveDialog.addEventListener('click', (e) => {
    if (e.target === reserveDialog) reserveDialog.close();
  });

  renderSkyMood();
  renderAll();
}

bootstrapSolarium();

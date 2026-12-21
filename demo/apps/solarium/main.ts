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
  sunColor: string;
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
    desc: 'Vaulted whitewashed limestone chamber opening directly onto a private infinity basin hovering above deep Aegean blue.',
    amenities: ['Private Plunge Pool', 'Outdoor Rain Shower', 'Limestone Sun Deck'],
    vistaBg: 'linear-gradient(155deg, #0d5c8a 0%, #2a8cb8 56%, #f0c284 100%)',
    sunColor: '#fde68a',
  },
  {
    id: 'olive-pavilion',
    name: 'Olive Grove Pavilion',
    aspect: 'GARDEN & SEA HORIZON',
    area: '74 m² · Shaded Pergola',
    baseNightly: 360,
    desc: 'Framed by century-old silver olive trees and dry-stone garden walls with a breezy linen daybed and terracotta hearth.',
    amenities: ['Cedar Pergola', 'Linen Daybed', 'Wild Herb Courtyard'],
    vistaBg: 'linear-gradient(155deg, #275e66 0%, #5e8f80 56%, #e8cfa0 100%)',
    sunColor: '#fef3c7',
  },
  {
    id: 'terracotta-loft',
    name: 'Terracotta Sea Terrace',
    aspect: 'EASTERN DAWN PANORAMA',
    area: '110 m² · Two-Level Suite',
    baseNightly: 540,
    desc: 'Double-height plaster loft crowned by a private dining loggia and hand-thrown clay amphorae bathed in morning light.',
    amenities: ['Panoramic Loggia', 'Soaking Marble Tub', 'Private Wine Cellar'],
    vistaBg: 'linear-gradient(155deg, #9c4a2b 0%, #c97b4c 52%, #1d5c82 100%)',
    sunColor: '#fed7aa',
  },
];

const RITUALS: SpaRitual[] = [
  {
    id: 'hammam',
    name: 'Sunset Hammam Steam',
    duration: '75 MIN',
    price: 140,
    desc: 'Warm marble vapour chamber infused with crushed Aegean rosemary and eucalyptus.',
  },
  {
    id: 'olive-massage',
    name: 'Wild Fig & Olive Oil Massage',
    duration: '90 MIN',
    price: 185,
    desc: 'Slow restorative bodywork using cold-pressed Cycladic olive oil and warm basalt stones.',
  },
  {
    id: 'sail',
    name: 'Private Catamaran Sail',
    duration: 'HALF DAY',
    price: 320,
    desc: 'Drop anchor in secluded volcanic coves with chilled Assyrtiko wine and mezze.',
  },
  {
    id: 'thermal',
    name: 'Saltwater Cave Plunge',
    duration: '60 MIN',
    price: 95,
    desc: 'Candlelit mineral immersion carved directly into coastal pumice stone.',
  },
];

const SKY_MOODS = [
  { id: 'morning', label: 'Morning', x: '22%', y: '24%' },
  { id: 'noon', label: 'High Sun', x: '68%', y: '18%' },
  { id: 'golden', label: 'Golden Hour', x: '78%', y: '62%' },
  { id: 'dusk', label: 'Aegean Dusk', x: '86%', y: '80%' },
] as const;

function suiteArchSvg(id: string, sunColor: string): string {
  if (id === 'olive-pavilion') {
    return `<svg viewBox="0 0 200 180" width="168" height="150" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="138" cy="48" r="20" fill="${sunColor}" fill-opacity="0.88"/>
      <path d="M22 64 H178 M36 64 V166 M164 64 V166 M68 64 V86 M100 64 V86 M132 64 V86" stroke="rgba(255,250,240,0.72)" stroke-width="2"/>
      <path d="M62 164 C62 126 84 102 104 94 C98 128 84 150 62 164 Z" fill="rgba(255,250,240,0.34)" stroke="rgba(255,250,240,0.8)" stroke-width="1.5"/>
      <path d="M18 156 Q60 146 100 156 T182 156" stroke="rgba(255,250,240,0.7)" stroke-width="1.6"/>
    </svg>`;
  }
  if (id === 'terracotta-loft') {
    return `<svg viewBox="0 0 200 180" width="168" height="150" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="100" cy="48" r="22" fill="${sunColor}" fill-opacity="0.86"/>
      <path d="M24 166 V96 C24 68 46 50 70 50 C94 50 100 68 100 96 V166" stroke="rgba(255,250,240,0.78)" stroke-width="2"/>
      <path d="M100 166 V96 C100 68 106 50 130 50 C154 50 176 68 176 96 V166" stroke="rgba(255,250,240,0.78)" stroke-width="2"/>
      <path d="M18 144 Q60 134 100 144 T182 144" stroke="rgba(255,250,240,0.8)" stroke-width="1.6"/>
    </svg>`;
  }
  return `
    <svg viewBox="0 0 200 180" width="168" height="150" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="132" cy="54" r="24" fill="${sunColor}" fill-opacity="0.86"/>
      <path d="M26 168 V88 C26 48 58 20 100 20 C142 20 174 48 174 88 V168 Z" stroke="rgba(255,250,240,0.68)" stroke-width="2"/>
      <path d="M18 134 Q60 122 100 134 T182 134" stroke="rgba(255,250,240,0.85)" stroke-width="1.8"/>
      <path d="M18 152 Q60 140 100 152 T182 152" stroke="rgba(255,250,240,0.52)" stroke-width="1.4"/>
    </svg>
  `;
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
    sourceOpenButtons: [
      document.getElementById('sol-view-source') as HTMLButtonElement | null,
      document.getElementById('sol-callout-source') as HTMLButtonElement | null,
    ],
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
    stayCaptionEl.textContent = `Showing totals for ${nights} night${nights === 1 ? '' : 's'} · ${guests} guest${guests === 1 ? '' : 's'}`;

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
            ${suiteArchSvg(suite.id, suite.sunColor)}
          </div>
          <div data-sf="col between gap:4 p:6 @md:span:7">
            <div data-sf="col gap:2">
              <div data-sf="row wrap between center gap:2">
                <span data-sf="text:xs uppercase tracking:wider text:accent">${escapeHtml(suite.aspect)}</span>
                <span data-sf="text:xs text:subtle">${escapeHtml(suite.area)}</span>
              </div>
              <h3 data-sf="sol-serif | m:0 text:3xl leading:tight">${escapeHtml(suite.name)}</h3>
              <p data-sf="m:0 text:sm text:muted leading:relaxed">${escapeHtml(suite.desc)}</p>
              <div data-sf="row wrap gap:1.5 pt:1">
                ${suite.amenities
                  .map(
                    (a) =>
                      `<span data-sf="px:2.5 py:1 pill text:xs bg:surface-2 text:muted">${escapeHtml(a)}</span>`
                  )
                  .join('')}
              </div>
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
                ${selected ? 'Selected Suite' : 'Choose Suite'}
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
    renderSkyMood();
  renderAll();
  });
  document.getElementById('sol-nights-inc')?.addEventListener('click', () => {
    nights = Math.min(10, nights + 1);
    renderSkyMood();
  renderAll();
  });
  document.getElementById('sol-guests-dec')?.addEventListener('click', () => {
    guests = Math.max(1, guests - 1);
    renderSkyMood();
  renderAll();
  });
  document.getElementById('sol-guests-inc')?.addEventListener('click', () => {
    guests = Math.min(4, guests + 1);
    renderSkyMood();
  renderAll();
  });

  seasonGroupEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-season]');
    if (!btn?.dataset.season) return;
    seasonId = btn.dataset.season as (typeof SEASONS)[number]['id'];
    renderSkyMood();
  renderAll();
  });

  suitesListEl.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-select-suite], [data-suite-id]'
    );
    const id = target?.dataset.selectSuite ?? target?.dataset.suiteId;
    if (!id) return;
    activeSuiteId = id;
    renderSkyMood();
  renderAll();
  });

  ritualsGridEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-ritual-id]');
    if (!btn?.dataset.ritualId) return;
    if (selectedRituals.has(btn.dataset.ritualId)) selectedRituals.delete(btn.dataset.ritualId);
    else selectedRituals.add(btn.dataset.ritualId);
    renderSkyMood();
  renderAll();
  });

  const openConfirm = (): void => {
    const suite = SUITES.find((s) => s.id === activeSuiteId) ?? SUITES[0];
    const seasonLabel = SEASONS.find((s) => s.id === seasonId)?.label ?? 'Golden Sept';
    resSummaryEl.textContent = `${suite.name} reserved for ${nights} night${nights === 1 ? '' : 's'} (${guests} guest${guests === 1 ? '' : 's'}, ${seasonLabel}) with ${selectedRituals.size} spa ritual${selectedRituals.size === 1 ? '' : 's'} — Folio Total ${folioTotalEl.textContent}.`;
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

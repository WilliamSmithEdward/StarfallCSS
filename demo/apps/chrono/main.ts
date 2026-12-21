import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './chrono.sf.css';
import chronoSfRaw from './chrono.sf.css?raw';

interface CaliberSpec {
  id: string;
  code: string;
  name: string;
  complication: string;
  jewels: string;
  diameter: string;
  price: string;
  freqHz: number;
  desc: string;
}

const METALS = [
  { id: 'gold', label: '18K Gold', ring: '#d8b36a', readout: '18K CHAMPAGNE GOLD' },
  { id: 'rose', label: '5N Rose', ring: '#d89b78', readout: '18K 5N ROSE GOLD' },
  { id: 'platinum', label: 'PT 950', ring: '#cfd6df', readout: 'PLATINUM 950' },
] as const;

const CALIBERS: CaliberSpec[] = [
  {
    id: 'tourbillon',
    code: 'CAL. 09-T',
    name: 'Tourbillon Souverain',
    complication: '60s Flying Cage',
    jewels: '39 RUBIES',
    diameter: '39.5 MM',
    price: 'CHF 48,500',
    freqHz: 4,
    desc: 'Free-sprung titanium balance cage compensating positional gravity drift.',
  },
  {
    id: 'moonphase',
    code: 'CAL. 14-L',
    name: 'Quantième Lunaire',
    complication: '122-Yr Moonphase',
    jewels: '33 RUBIES',
    diameter: '38.0 MM',
    price: 'CHF 34,200',
    freqHz: 3,
    desc: 'Astronomical aventurine moon disc accurate to one day every 122 years.',
  },
  {
    id: 'rattrapante',
    code: 'CAL. 21-R',
    name: 'Chronographe Rattrapante',
    complication: 'Split-Seconds',
    jewels: '44 RUBIES',
    diameter: '40.5 MM',
    price: 'CHF 62,000',
    freqHz: 5,
    desc: 'Dual column-wheel monopusher split-seconds chronograph beating at 36,000 vph.',
  },
  {
    id: 'gmt',
    code: 'CAL. 07-G',
    name: 'Heure Universelle',
    complication: '24-Zone Worldtimer',
    jewels: '31 RUBIES',
    diameter: '39.0 MM',
    price: 'CHF 29,800',
    freqHz: 4,
    desc: 'Simultaneous 24-city meridian ring with instantaneous jumping local hour.',
  },
];

function bootstrapChrono(): void {
  const vitrineEl = document.getElementById('chr-vitrine')!;
  const liveTimeEl = document.getElementById('chr-live-time')!;
  const caseReadoutEl = document.getElementById('chr-case-readout')!;
  const vphReadoutEl = document.getElementById('chr-vph-readout')!;
  const refNameEl = document.getElementById('chr-ref-name')!;
  const powerValEl = document.getElementById('chr-power-val')!;
  const powerBarEl = document.getElementById('chr-power-bar')!;
  const jewelsEl = document.getElementById('chr-jewels')!;
  const diamEl = document.getElementById('chr-diam')!;
  const priceEl = document.getElementById('chr-price')!;
  const metalGroupEl = document.getElementById('chr-metal-group')!;
  const calibersEl = document.getElementById('chr-calibers')!;
  const runBtn = document.getElementById('chr-toggle-run') as HTMLButtonElement;
  const windBtn = document.getElementById('chr-wind-btn') as HTMLButtonElement;

  mountSubAppChrome({
    rawCss: chronoSfRaw,
    themeBtn: document.getElementById('chr-theme-btn') as HTMLButtonElement,
    lightLabel: 'Ivory Dial',
    darkLabel: 'Obsidian',
    xrayBtn: document.getElementById('chr-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'chr-btn xs ghost',
    xrayActiveAttr: 'chr-btn xs blued',
    sourceDialog: document.getElementById('chr-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('chr-view-source') as HTMLButtonElement | null,
      document.getElementById('chr-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('chr-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('chr-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('chr-source-stats')!,
    sourceCodeEl: document.getElementById('chr-source-code')!,
  });

  let activeMetalId: (typeof METALS)[number]['id'] = 'gold';
  let activeCaliberId = CALIBERS[0].id;
  let powerHours = 64;
  let isRunning = true;
  let simSeconds = 10 * 3600 + 10 * 60 + 8;

  const syncAll = (): void => {
    const metal = METALS.find((m) => m.id === activeMetalId) ?? METALS[0];
    const cal = CALIBERS.find((c) => c.id === activeCaliberId) ?? CALIBERS[0];

    refNameEl.textContent = cal.name;
    jewelsEl.textContent = cal.jewels;
    diamEl.textContent = cal.diameter;
    priceEl.textContent = cal.price;
    caseReadoutEl.textContent = metal.readout;
    vphReadoutEl.textContent = `${cal.freqHz} HZ · ${isRunning ? 'RUNNING' : 'HACKED'}`;
    powerValEl.textContent = `${powerHours} / 72 HRS`;
    powerBarEl.style.setProperty('--sf-value', `${Math.round((powerHours / 72) * 100)}%`);
    runBtn.textContent = isRunning ? 'Pause Escapement' : 'Resume Escapement';
    runBtn.setAttribute('aria-pressed', String(isRunning));

    sf.set(vitrineEl, {
      paused: !isRunning,
      '$case-ring': metal.ring,
    });

    metalGroupEl.innerHTML = METALS.map(
      (m) => `
        <button type="button" data-metal="${m.id}" data-sf="chr-btn xs ghost" aria-pressed="${m.id === activeMetalId}">
          ${escapeHtml(m.label)}
        </button>
      `
    ).join('');

    calibersEl.innerHTML = CALIBERS.map(
      (c) => `
        <button type="button" data-caliber="${c.id}" data-sf="caliber-card" aria-pressed="${c.id === activeCaliberId}">
          <div data-sf="row between center w:full text:xs mono">
            <span data-sf="text:primary font:semibold">${escapeHtml(c.code)}</span>
            <span data-sf="text:subtle">${c.freqHz} HZ</span>
          </div>
          <strong data-sf="chr-serif | text:2xl font:semibold text:fg leading:tight">${escapeHtml(c.name)}</strong>
          <span data-sf="text:xs mono text:accent">${escapeHtml(c.complication)}</span>
          <span data-sf="text:xs text:muted leading:relaxed">${escapeHtml(c.desc)}</span>
        </button>
      `
    ).join('');
  };

  metalGroupEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-metal]');
    if (!btn?.dataset.metal) return;
    activeMetalId = btn.dataset.metal as (typeof METALS)[number]['id'];
    syncAll();
  });

  calibersEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-caliber]');
    if (!btn?.dataset.caliber) return;
    activeCaliberId = btn.dataset.caliber;
    syncAll();
  });

  runBtn.addEventListener('click', () => {
    isRunning = !isRunning;
    syncAll();
  });

  windBtn.addEventListener('click', () => {
    powerHours = Math.min(72, powerHours + 18);
    if (!isRunning) isRunning = true;
    syncAll();
  });

  // Smooth mechanical sweeping seconds hand driven via @vars
  let rafId = 0;
  let lastTs = 0;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const paintHands = () => {
    const secs = simSeconds % 60;
    const mins = (simSeconds / 60) % 60;
    const hrs = (simSeconds / 3600) % 12;
    vitrineEl.style.setProperty('--sf-sec-deg', `${(secs * 6).toFixed(2)}deg`);
    vitrineEl.style.setProperty('--sf-min-deg', `${(mins * 6).toFixed(2)}deg`);
    vitrineEl.style.setProperty('--sf-hr-deg', `${(hrs * 30).toFixed(2)}deg`);
    const hh = String(Math.floor(simSeconds / 3600) % 24).padStart(2, '0');
    const mm = String(Math.floor((simSeconds % 3600) / 60)).padStart(2, '0');
    const ss = String(Math.floor(secs)).padStart(2, '0');
    const ds = Math.floor((secs % 1) * 10);
    liveTimeEl.textContent = `${hh}:${mm}:${ss}.${ds}`;
  };

  const tick = (ts: number) => {
    if (lastTs && isRunning) {
      const dt = Math.min(0.2, (ts - lastTs) / 1000);
      simSeconds += dt;
      paintHands();
    }
    lastTs = ts;
    rafId = window.requestAnimationFrame(tick);
  };

  syncAll();
  paintHands();
  if (!reducedMotion) {
    rafId = window.requestAnimationFrame(tick);
  }
  window.addEventListener('beforeunload', () => {
    if (rafId) window.cancelAnimationFrame(rafId);
  });
}

bootstrapChrono();

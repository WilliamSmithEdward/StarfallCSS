import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './chrono.sf.css';
import chronoSfRaw from './chrono.sf.css?raw';

interface CaliberSpec {
  id: 'tourbillon' | 'moonphase' | 'rattrapante' | 'gmt';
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

const GMT_CITIES = [
  { name: 'GENEVA', offset: 1, deg: 0 },
  { name: 'LONDON', offset: 0, deg: -60 },
  { name: 'NEW YORK', offset: -5, deg: -120 },
  { name: 'TOKYO', offset: 9, deg: 120 },
  { name: 'DUBAI', offset: 4, deg: 60 },
  { name: 'SYDNEY', offset: 10, deg: 180 },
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

function buildMinuteTrackSvg(): string {
  const ticks: string[] = [];
  for (let i = 0; i < 60; i++) {
    const rad = ((i * 6 - 90) * Math.PI) / 180;
    const isQuarter = i % 15 === 0;
    const isHour = i % 5 === 0;
    const rOuter = 110;
    const rInner = isQuarter ? 95 : isHour ? 99 : 105;
    const x1 = (120 + Math.cos(rad) * rOuter).toFixed(1);
    const y1 = (120 + Math.sin(rad) * rOuter).toFixed(1);
    const x2 = (120 + Math.cos(rad) * rInner).toFixed(1);
    const y2 = (120 + Math.sin(rad) * rInner).toFixed(1);
    const stroke = isQuarter
      ? 'rgba(248,230,186,0.92)'
      : isHour
        ? 'rgba(226,190,116,0.78)'
        : 'rgba(226,190,116,0.28)';
    ticks.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${isQuarter ? '2.2' : isHour ? '1.5' : '0.8'}" />`
    );
  }
  return ticks.join('');
}

const MINUTE_TRACK = buildMinuteTrackSvg();

function buildDialSvg(
  cal: CaliberSpec,
  lunarDay: number,
  activeCityIdx: number,
  splitSeconds: number
): string {
  let complicationSvg: string;

  if (cal.id === 'tourbillon') {
    complicationSvg = `
      <circle cx="120" cy="176" r="30" fill="#090807" stroke="rgba(226,190,116,0.72)" stroke-width="1.6" />
      <circle cx="120" cy="176" r="24" stroke="rgba(226,190,116,0.28)" stroke-width="1" stroke-dasharray="2 3" />
      <line x1="88" y1="176" x2="152" y2="176" stroke="#6ea8fe" stroke-width="2" stroke-opacity="0.72" />
      <circle cx="94" cy="176" r="2.2" fill="#f8e6ba" />
      <circle cx="146" cy="176" r="2.2" fill="#f8e6ba" />
    `;
  } else if (cal.id === 'moonphase') {
    const moonDeg = ((lunarDay / 29.5) * 360).toFixed(1);
    complicationSvg = `
      <defs>
        <clipPath id="chrMoonClip">
          <path d="M84 188 A36 36 0 0 1 156 188 A24 24 0 0 0 120 182 A24 24 0 0 0 84 188 Z" />
        </clipPath>
      </defs>
      <path d="M84 188 A36 36 0 0 1 156 188 A24 24 0 0 0 120 182 A24 24 0 0 0 84 188 Z" fill="#0d1b38" stroke="rgba(226,190,116,0.72)" stroke-width="1.4" />
      <g clip-path="url(#chrMoonClip)">
        <g transform="rotate(${moonDeg} 120 192)">
          <circle cx="120" cy="166" r="11" fill="#f8d886" />
          <circle cx="120" cy="218" r="11" fill="#f8d886" />
          <circle cx="101" cy="172" r="1.2" fill="#fff4d6" />
          <circle cx="139" cy="174" r="1" fill="#fff4d6" />
          <circle cx="108" cy="160" r="0.9" fill="#93c5fd" />
          <circle cx="134" cy="162" r="1.2" fill="#fff4d6" />
        </g>
      </g>
      <text x="120" y="203" text-anchor="middle" fill="#b8ad9b" font-family="JetBrains Mono, monospace" font-size="6.5" letter-spacing="1.2">AGE ${lunarDay.toFixed(1)}D</text>
    `;
  } else if (cal.id === 'rattrapante') {
    complicationSvg = `
      <circle cx="120" cy="120" r="102" stroke="rgba(251,113,133,0.45)" stroke-width="0.9" stroke-dasharray="1.5 3.5" />
      <text x="120" y="25" text-anchor="middle" fill="#fb7185" font-family="JetBrains Mono, monospace" font-size="6.2">TACHY 400</text>
      <circle cx="76" cy="120" r="24" fill="#100f0d" stroke="rgba(226,190,116,0.55)" stroke-width="1.1" />
      <text x="76" y="114" text-anchor="middle" fill="#b8ad9b" font-family="JetBrains Mono, monospace" font-size="6">30 MIN</text>
      <text x="76" y="128" text-anchor="middle" fill="#e2be74" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600">${Math.floor(
        splitSeconds / 60
      )
        .toString()
        .padStart(2, '0')}</text>
      <circle cx="164" cy="120" r="24" fill="#100f0d" stroke="rgba(226,190,116,0.55)" stroke-width="1.1" />
      <text x="164" y="114" text-anchor="middle" fill="#b8ad9b" font-family="JetBrains Mono, monospace" font-size="6">SPLIT</text>
      <text x="164" y="128" text-anchor="middle" fill="#fb7185" font-family="JetBrains Mono, monospace" font-size="8.5" font-weight="600">${(splitSeconds % 60).toFixed(1)}</text>
    `;
  } else {
    const city = GMT_CITIES[activeCityIdx] ?? GMT_CITIES[0];
    complicationSvg = `
      <circle cx="120" cy="120" r="88" stroke="rgba(125,180,255,0.42)" stroke-width="1" stroke-dasharray="2 3" />
      <path d="M120 48 A72 72 0 0 1 192 120" stroke="#f8d886" stroke-width="2" stroke-opacity="0.55" />
      <path d="M120 192 A72 72 0 0 1 48 120" stroke="#7db4ff" stroke-width="2" stroke-opacity="0.55" />
      <text x="120" y="176" text-anchor="middle" fill="#7db4ff" font-family="JetBrains Mono, monospace" font-size="7.5" letter-spacing="1.6">${city.name}</text>
      <text x="120" y="188" text-anchor="middle" fill="#e2be74" font-family="JetBrains Mono, monospace" font-size="7">UTC${city.offset >= 0 ? '+' : ''}${city.offset}</text>
    `;
  }

  return `
    <svg viewBox="0 0 240 240" width="100%" height="100%" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="120" cy="120" r="110" stroke="rgba(226,190,116,0.28)" stroke-width="1" />
      ${MINUTE_TRACK}
      <text x="120" y="60" text-anchor="middle" fill="#e2be74" font-family="Cormorant Garamond, serif" font-size="13.5" font-weight="600" letter-spacing="3">CHRONO</text>
      <text x="120" y="73" text-anchor="middle" fill="#b8ad9b" font-family="JetBrains Mono, monospace" font-size="6.8" letter-spacing="1.5">GENEVE · ${(cal.freqHz * 7200).toLocaleString()} VPH</text>
      ${complicationSvg}
    </svg>
  `;
}

function tourbillonCageSvg(): string {
  return `
    <svg viewBox="0 0 66 66" width="66" height="66" fill="none" xmlns="http://www.w3.org/2000/svg">
      <circle cx="33" cy="33" r="24" stroke="#e2be74" stroke-width="2" stroke-dasharray="3 2" />
      <circle cx="33" cy="33" r="17" stroke="rgba(248,230,186,0.55)" stroke-width="1" />
      <line x1="33" y1="9" x2="33" y2="57" stroke="#e2be74" stroke-width="1.3" />
      <line x1="12" y1="21" x2="54" y2="45" stroke="#e2be74" stroke-width="1.3" />
      <line x1="54" y1="21" x2="12" y2="45" stroke="#e2be74" stroke-width="1.3" />
      <circle cx="33" cy="33" r="5" fill="#be123c" stroke="#f8e6ba" stroke-width="1.3" />
    </svg>
  `;
}

function bootstrapChrono(): void {
  const vitrineEl = document.getElementById('chr-vitrine')!;
  const dialArtEl = document.getElementById('chr-dial-art')!;
  const balanceCageEl = document.getElementById('chr-balance-cage')!;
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
  const complicationPanelEl = document.getElementById('chr-complication-panel')!;
  const calibersEl = document.getElementById('chr-calibers')!;
  const runBtn = document.getElementById('chr-toggle-run') as HTMLButtonElement;
  const windBtn = document.getElementById('chr-wind-btn') as HTMLButtonElement;
  const flipBtn = document.getElementById('chr-flip-btn') as HTMLButtonElement;
  const crownBtn = document.getElementById('chr-crown-btn') as HTMLButtonElement;
  const pusherStartBtn = document.getElementById('chr-pusher-start') as HTMLButtonElement;
  const pusherResetBtn = document.getElementById('chr-pusher-reset') as HTMLButtonElement;

  mountSubAppChrome({
    rawCss: chronoSfRaw,
    themeBtn: document.getElementById('chr-theme-btn') as HTMLButtonElement,
    lightLabel: 'Ivory Dial',
    darkLabel: 'Obsidian',
    xrayBtn: document.getElementById('chr-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'chr-btn xs ghost',
    xrayActiveAttr: 'chr-btn xs blued',
    sourceDialog: document.getElementById('chr-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [document.getElementById('chr-view-source') as HTMLButtonElement | null],
    sourceCloseBtn: document.getElementById('chr-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('chr-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('chr-source-stats')!,
    sourceCodeEl: document.getElementById('chr-source-code')!,
  });

  let activeMetalId: (typeof METALS)[number]['id'] = 'gold';
  let activeCaliberId: CaliberSpec['id'] = 'tourbillon';
  let powerHours = 64;
  let isRunning = true;
  let showCaseback = false;
  let lunarDay = 11.4;
  let activeCityIdx = 0;
  let splitRunning = false;
  let splitSeconds = 12.4;
  let simSeconds = 10 * 3600 + 10 * 60 + 8;

  balanceCageEl.innerHTML = tourbillonCageSvg();

  const renderComplicationControls = (cal: CaliberSpec): void => {
    if (cal.id === 'tourbillon') {
      complicationPanelEl.innerHTML = `
        <div data-sf="row between center text:xs mono">
          <span data-sf="text:primary font:bold">FLYING TOURBILLON</span>
          <span data-sf="text:muted">4 HZ &middot; 28,800 VPH</span>
        </div>
        <p data-sf="m:0 text:xs text:muted leading:relaxed">
          Wind via the fluted crown, or turn to the sapphire caseback to inspect the C&ocirc;tes de Gen&egrave;ve rotor.
        </p>
      `;
    } else if (cal.id === 'moonphase') {
      complicationPanelEl.innerHTML = `
        <label data-sf="col gap:1.5 text:xs mono">
          <span data-sf="row between">
            <span data-sf="text:primary font:bold">LUNAR CYCLE SCRUBBER</span>
            <strong id="chr-lunar-val" data-sf="text:fg tabular-nums">DAY ${lunarDay.toFixed(1)} / 29.5</strong>
          </span>
          <input id="chr-lunar-slider" type="range" min="0" max="29.5" step="0.5" value="${lunarDay}" aria-label="Lunar phase day" />
        </label>
      `;
      complicationPanelEl
        .querySelector<HTMLInputElement>('#chr-lunar-slider')
        ?.addEventListener('input', (e) => {
          lunarDay = Number((e.target as HTMLInputElement).value);
          const valEl = complicationPanelEl.querySelector('#chr-lunar-val');
          if (valEl) valEl.textContent = `DAY ${lunarDay.toFixed(1)} / 29.5`;
          dialArtEl.innerHTML = buildDialSvg(cal, lunarDay, activeCityIdx, splitSeconds);
        });
    } else if (cal.id === 'rattrapante') {
      complicationPanelEl.innerHTML = `
        <div data-sf="row between center text:xs mono">
          <span data-sf="text:primary font:bold">SPLIT-SECONDS CHRONOGRAPH</span>
          <strong id="chr-split-readout" data-sf="text:accent tabular-nums">${splitSeconds.toFixed(1)}S</strong>
        </div>
        <div data-sf="row wrap gap:2">
          <button id="chr-split-toggle" type="button" data-sf="chr-btn xs gilt" aria-pressed="${splitRunning}">
            ${splitRunning ? 'Freeze Split' : 'Start Split'}
          </button>
          <button id="chr-split-reset" type="button" data-sf="chr-btn xs ghost">Reset Flyback</button>
        </div>
      `;
      complicationPanelEl.querySelector('#chr-split-toggle')?.addEventListener('click', () => {
        splitRunning = !splitRunning;
        renderComplicationControls(cal);
      });
      complicationPanelEl.querySelector('#chr-split-reset')?.addEventListener('click', () => {
        splitRunning = false;
        splitSeconds = 0;
        vitrineEl.style.setProperty('--sf-split-deg', '0deg');
        renderComplicationControls(cal);
        dialArtEl.innerHTML = buildDialSvg(cal, lunarDay, activeCityIdx, splitSeconds);
      });
    } else {
      complicationPanelEl.innerHTML = `
        <span data-sf="text:xs mono text:primary font:bold">WORLDTIMER HOME MERIDIAN</span>
        <div id="chr-city-group" data-sf="row wrap gap:1.5">
          ${GMT_CITIES.map(
            (city, idx) => `
              <button type="button" data-city-idx="${idx}" data-sf="chr-btn xs ghost" aria-pressed="${idx === activeCityIdx}">
                ${city.name}
              </button>
            `
          ).join('')}
        </div>
      `;
      complicationPanelEl.querySelector('#chr-city-group')?.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
          'button[data-city-idx]'
        );
        if (!btn?.dataset.cityIdx) return;
        const nextIdx = Number(btn.dataset.cityIdx);
        const deltaHours = GMT_CITIES[nextIdx].offset - GMT_CITIES[activeCityIdx].offset;
        activeCityIdx = nextIdx;
        simSeconds = (simSeconds + deltaHours * 3600 + 86400) % 86400;
        syncAll();
        paintHands();
      });
    }
  };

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
    flipBtn.setAttribute('aria-pressed', String(showCaseback));
    flipBtn.textContent = showCaseback ? 'Return to Dial' : 'Sapphire Caseback';

    balanceCageEl.style.display = cal.id === 'tourbillon' ? 'flex' : 'none';
    dialArtEl.innerHTML = buildDialSvg(cal, lunarDay, activeCityIdx, splitSeconds);
    renderComplicationControls(cal);

    sf.set(vitrineEl, {
      paused: !isRunning,
      caseback: showCaseback,
      'split-active': cal.id === 'rattrapante',
      '$case-ring': metal.ring,
      '$beat-dur': `${(1 / cal.freqHz).toFixed(2)}s`,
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

  const windMainspring = (): void => {
    powerHours = Math.min(72, powerHours + 18);
    if (!isRunning) isRunning = true;
    syncAll();
  };

  metalGroupEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-metal]');
    if (!btn?.dataset.metal) return;
    activeMetalId = btn.dataset.metal as (typeof METALS)[number]['id'];
    syncAll();
  });

  calibersEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-caliber]'
    );
    if (!btn?.dataset.caliber) return;
    activeCaliberId = btn.dataset.caliber as CaliberSpec['id'];
    if (activeCaliberId === 'rattrapante') splitRunning = true;
    showCaseback = false;
    syncAll();
    paintHands();
  });

  runBtn.addEventListener('click', () => {
    isRunning = !isRunning;
    syncAll();
  });
  windBtn.addEventListener('click', windMainspring);
  crownBtn.addEventListener('click', windMainspring);
  flipBtn.addEventListener('click', () => {
    showCaseback = !showCaseback;
    syncAll();
  });
  pusherStartBtn.addEventListener('click', () => {
    if (activeCaliberId !== 'rattrapante') {
      activeCaliberId = 'rattrapante';
      splitRunning = true;
    } else {
      splitRunning = !splitRunning;
    }
    showCaseback = false;
    syncAll();
  });
  pusherResetBtn.addEventListener('click', () => {
    splitRunning = false;
    splitSeconds = 0;
    vitrineEl.style.setProperty('--sf-split-deg', '0deg');
    syncAll();
  });

  let rafId = 0;
  let lastTs = 0;
  let lastSplitPaint = 0;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const paintHands = () => {
    const secs = simSeconds % 60;
    const mins = (simSeconds / 60) % 60;
    const hrs = (simSeconds / 3600) % 12;
    vitrineEl.style.setProperty('--sf-sec-deg', `${(secs * 6).toFixed(2)}deg`);
    vitrineEl.style.setProperty('--sf-min-deg', `${(mins * 6).toFixed(2)}deg`);
    vitrineEl.style.setProperty('--sf-hr-deg', `${(hrs * 30).toFixed(2)}deg`);
    vitrineEl.style.setProperty('--sf-split-deg', `${((splitSeconds % 60) * 6).toFixed(2)}deg`);
    const hh = String(Math.floor(simSeconds / 3600) % 24).padStart(2, '0');
    const mm = String(Math.floor((simSeconds % 3600) / 60)).padStart(2, '0');
    const ss = String(Math.floor(secs)).padStart(2, '0');
    const ds = Math.floor((secs % 1) * 10);
    liveTimeEl.textContent = `${hh}:${mm}:${ss}.${ds}`;
  };

  const tick = (ts: number) => {
    rafId = 0;
    if (document.hidden || reducedMotion) return;
    if (lastTs && isRunning) {
      const dt = Math.min(0.2, (ts - lastTs) / 1000);
      simSeconds += dt;
      if (activeCaliberId === 'rattrapante' && splitRunning) {
        splitSeconds += dt;
        if (ts - lastSplitPaint > 120) {
          lastSplitPaint = ts;
          const rEl = complicationPanelEl.querySelector('#chr-split-readout');
          if (rEl) rEl.textContent = `${splitSeconds.toFixed(1)}S`;
        }
      }
      paintHands();
    }
    lastTs = ts;
    rafId = window.requestAnimationFrame(tick);
  };

  const onVisibilityChange = () => {
    if (reducedMotion) return;
    if (document.hidden) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else if (!rafId) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  };

  syncAll();
  paintHands();
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (!reducedMotion && !document.hidden) {
    rafId = window.requestAnimationFrame(tick);
  }
  window.addEventListener('pagehide', (e) => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (!e.persisted) {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  });
  window.addEventListener('pageshow', () => {
    if (!reducedMotion && !document.hidden && !rafId) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  });
}

bootstrapChrono();

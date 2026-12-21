import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './orbital.sf.css';
import orbitalSfRaw from './orbital.sf.css?raw';

interface MissionProfile {
  id: string;
  label: string;
  apogee: string;
  perigee: string;
  dv: string;
  inc: string;
  rx: number;
  ry: number;
  angle: number;
  nodeX: number;
  nodeY: number;
}

const PROFILES: MissionProfile[] = [
  {
    id: 'leo',
    label: 'LEO Insertion',
    apogee: '418 KM',
    perigee: '402 KM',
    dv: '124 M/S',
    inc: '51.6°',
    rx: 76,
    ry: 72,
    angle: -12,
    nodeX: 208,
    nodeY: 82,
  },
  {
    id: 'tli',
    label: 'Lunar Transfer',
    apogee: '384,400 KM',
    perigee: '215 KM',
    dv: '3,140 M/S',
    inc: '28.5°',
    rx: 128,
    ry: 48,
    angle: -24,
    nodeX: 266,
    nodeY: 66,
  },
  {
    id: 'l2',
    label: 'Lagrange L2 Halo',
    apogee: '1.50M KM',
    perigee: '280,000 KM',
    dv: '940 M/S',
    inc: '14.2°',
    rx: 112,
    ry: 64,
    angle: 18,
    nodeX: 248,
    nodeY: 162,
  },
];

const SUBSYSTEMS = [
  { id: 'star-tracker', label: 'STAR TRACKER', online: true },
  { id: 's-band', label: 'S-BAND DOWNLINK', online: true },
  { id: 'cryo-loop', label: 'CRYO RADIATOR', online: true },
  { id: 'aux-apu', label: 'AUX APU STANDBY', online: false },
];

function radarSvg(p: MissionProfile): string {
  return `
    <svg viewBox="0 0 320 240" width="320" height="240" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="160" cy="120" r="96" stroke="var(--sf-color-border-strong)" stroke-width="1" stroke-dasharray="4 5"/>
      <circle cx="160" cy="120" r="56" stroke="var(--sf-color-border)" stroke-width="1"/>
      <line x1="40" y1="120" x2="280" y2="120" stroke="var(--sf-color-border)" stroke-width="1"/>
      <line x1="160" y1="16" x2="160" y2="224" stroke="var(--sf-color-border)" stroke-width="1"/>
      <ellipse cx="160" cy="120" rx="${p.rx}" ry="${p.ry}" transform="rotate(${p.angle} 160 120)" stroke="var(--sf-color-primary)" stroke-width="2"/>
      <circle cx="160" cy="120" r="18" fill="color-mix(in oklab, var(--sf-color-accent) 26%, transparent)" stroke="var(--sf-color-accent)" stroke-width="1.5"/>
      <g id="orb-craft-blip" transform="translate(${p.nodeX} ${p.nodeY})">
        <circle cx="0" cy="0" r="5.5" fill="var(--sf-color-secondary)"/>
        <circle cx="0" cy="0" r="12" stroke="var(--sf-color-secondary)" stroke-width="1" stroke-opacity="0.55"/>
      </g>
    </svg>
  `;
}

function bootstrapOrbital(): void {
  const metEl = document.getElementById('orb-met')!;
  const alertBadgeEl = document.getElementById('orb-alert-badge')!;
  const radarEl = document.getElementById('orb-radar')!;
  const reticleEl = document.getElementById('orb-reticle')!;
  const missionLabelEl = document.getElementById('orb-mission-label')!;
  const burnStatusEl = document.getElementById('orb-burn-status')!;
  const profilesEl = document.getElementById('orb-profiles')!;
  const apogeeEl = document.getElementById('orb-apogee')!;
  const perigeeEl = document.getElementById('orb-perigee')!;
  const dvEl = document.getElementById('orb-dv')!;
  const incEl = document.getElementById('orb-inc')!;
  const fuelPctEl = document.getElementById('orb-fuel-pct')!;
  const fuelBarEl = document.getElementById('orb-fuel-bar')!;
  const rcsPctEl = document.getElementById('orb-rcs-pct')!;
  const rcsBarEl = document.getElementById('orb-rcs-bar')!;
  const thermalValEl = document.getElementById('orb-thermal-val')!;
  const thermalBarEl = document.getElementById('orb-thermal-bar')!;
  const fireBtn = document.getElementById('orb-fire-btn') as HTMLButtonElement;
  const pitchInput = document.getElementById('orb-pitch') as HTMLInputElement;
  const pitchValEl = document.getElementById('orb-pitch-val')!;
  const rollInput = document.getElementById('orb-roll') as HTMLInputElement;
  const rollValEl = document.getElementById('orb-roll-val')!;
  const modeNominalBtn = document.getElementById('orb-mode-nominal') as HTMLButtonElement;
  const modeCautionBtn = document.getElementById('orb-mode-caution') as HTMLButtonElement;
  const modeAbortBtn = document.getElementById('orb-mode-abort') as HTMLButtonElement;
  const subsystemsEl = document.getElementById('orb-subsystems')!;
  const logEl = document.getElementById('orb-log')!;
  const velLiveEl = document.getElementById('orb-vel-live')!;
  const oscCanvas = document.getElementById('orb-oscilloscope') as HTMLCanvasElement | null;
  const oscCtx = oscCanvas?.getContext('2d') ?? null;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const gyroSpring = sf.spring(
    radarEl,
    { $pitch: 0, $roll: 0 },
    { stiffness: 130, damping: 16, units: { $pitch: 'deg', $roll: 'deg' } }
  );

  mountSubAppChrome({
    rawCss: orbitalSfRaw,
    themeBtn: document.getElementById('orb-theme-btn') as HTMLButtonElement,
    lightLabel: 'FLIGHT MANUAL',
    darkLabel: 'COCKPIT HUD',
    xrayBtn: document.getElementById('orb-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'hud-btn xs',
    xrayActiveAttr: 'hud-btn xs caution',
    sourceDialog: document.getElementById('orb-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('orb-view-source') as HTMLButtonElement | null,
      document.getElementById('orb-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('orb-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('orb-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('orb-source-stats')!,
    sourceCodeEl: document.getElementById('orb-source-code')!,
  });

  let activeProfileId = PROFILES[0].id;
  let alertMode: 'nominal' | 'caution' | 'abort' = 'nominal';
  let isBurning = false;
  let orbitPhase = 0.6;
  let fuel = 84;
  let rcs = 92;
  let thermalK = 318;
  let metSeconds = 4 * 3600 + 18 * 60 + 22;
  let burnTimer = 0;
  const logs: string[] = [
    '[04:18:10] STAR TRACKER LOCK VERIFIED',
    '[04:18:18] TELEMETRY FRAME SYNC 120HZ',
  ];

  const pushLog = (msg: string): void => {
    const h = String(Math.floor(metSeconds / 3600)).padStart(2, '0');
    const m = String(Math.floor((metSeconds % 3600) / 60)).padStart(2, '0');
    const s = String(metSeconds % 60).padStart(2, '0');
    logs.unshift(`[${h}:${m}:${s}] ${msg}`);
    if (logs.length > 10) logs.pop();
    logEl.innerHTML = logs
      .map((entry) => `<div data-sf="text:muted">${escapeHtml(entry)}</div>`)
      .join('');
  };

  const renderProfiles = (): void => {
    const p = PROFILES.find((item) => item.id === activeProfileId) ?? PROFILES[0];
    missionLabelEl.textContent = `TRAJECTORY // ${p.label.toUpperCase()}`;
    apogeeEl.textContent = p.apogee;
    perigeeEl.textContent = p.perigee;
    dvEl.textContent = p.dv;
    incEl.textContent = p.inc;
    reticleEl.innerHTML = radarSvg(p);

    profilesEl.innerHTML = PROFILES.map(
      (item) => `
        <button
          type="button"
          data-profile="${item.id}"
          data-sf="hud-btn xs"
          aria-pressed="${item.id === activeProfileId}"
        >
          ${escapeHtml(item.label)}
        </button>
      `
    ).join('');
  };

  const renderSubsystems = (): void => {
    subsystemsEl.innerHTML = SUBSYSTEMS.map(
      (sub) => `
        <button
          type="button"
          data-sub-id="${sub.id}"
          data-sf="hud-btn xs | row between w:full"
          aria-pressed="${sub.online}"
        >
          <span>${sub.label}</span>
          <span data-sf="${sub.online ? 'text:primary' : 'text:subtle'}">${sub.online ? 'ON' : 'STBY'}</span>
        </button>
      `
    ).join('');
  };

  const syncTelemetry = (): void => {
    fuelPctEl.textContent = `${fuel}%`;
    sf.set(fuelBarEl, { $value: `${fuel}%` });
    rcsPctEl.textContent = `${rcs}%`;
    sf.set(rcsBarEl, { $value: `${rcs}%` });
    thermalValEl.textContent = `${thermalK} K`;
    const thermalPct = Math.min(100, Math.round(((thermalK - 240) / 180) * 100));
    sf.set(thermalBarEl, { $value: `${thermalPct}%` });
  };

  const syncAttitude = (): void => {
    const pitch = Number(pitchInput.value);
    const roll = Number(rollInput.value);
    pitchValEl.textContent = `${pitch.toFixed(1)}°`;
    rollValEl.textContent = `${roll.toFixed(1)}°`;
    gyroSpring.to({ $pitch: pitch, $roll: roll });
  };

  const setAlertMode = (mode: 'nominal' | 'caution' | 'abort'): void => {
    alertMode = mode;
    modeNominalBtn.setAttribute('aria-pressed', String(mode === 'nominal'));
    modeCautionBtn.setAttribute('aria-pressed', String(mode === 'caution'));
    modeAbortBtn.setAttribute('aria-pressed', String(mode === 'abort'));
    if (mode === 'nominal') {
      alertBadgeEl.setAttribute('data-sf', 'ui-badge success | mono');
      alertBadgeEl.textContent = 'BUS: NOMINAL';
    } else if (mode === 'caution') {
      alertBadgeEl.setAttribute('data-sf', 'ui-badge warning | mono');
      alertBadgeEl.textContent = 'BUS: CAUTION';
    } else {
      alertBadgeEl.setAttribute('data-sf', 'ui-badge danger | mono');
      alertBadgeEl.textContent = 'BUS: ABORT DRILL';
    }
    pushLog(`FLIGHT BUS MODE -> ${mode.toUpperCase()}`);
  };

  profilesEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-profile]');
    if (!btn?.dataset.profile) return;
    activeProfileId = btn.dataset.profile;
    renderProfiles();
    pushLog(`SOLUTION LOADED: ${activeProfileId.toUpperCase()}`);
  });

  subsystemsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-sub-id]');
    if (!btn?.dataset.subId) return;
    const item = SUBSYSTEMS.find((s) => s.id === btn.dataset.subId);
    if (!item) return;
    item.online = !item.online;
    renderSubsystems();
    pushLog(`${item.label} -> ${item.online ? 'ONLINE' : 'STANDBY'}`);
  });

  fireBtn.addEventListener('click', () => {
    if (fireBtn.getAttribute('aria-busy') === 'true') return;
    isBurning = true;
    fireBtn.setAttribute('aria-busy', 'true');
    fireBtn.textContent = 'FIRING RCS THRUSTERS...';
    burnStatusEl.textContent = 'BURN IN PROGRESS';
    sf.set(radarEl, { burning: true });
    pushLog('RCS 2.0S MANEUVER BURN IGNITED');

    window.clearTimeout(burnTimer);
    burnTimer = window.setTimeout(() => {
      isBurning = false;
      fuel = Math.max(12, fuel - 4);
      rcs = Math.max(18, rcs - 6);
      thermalK = Math.min(410, thermalK + 18);
      syncTelemetry();
      fireBtn.setAttribute('aria-busy', 'false');
      fireBtn.textContent = 'EXECUTE 2S BURN';
      burnStatusEl.textContent = 'TRACKING';
      sf.set(radarEl, { burning: false });
      pushLog('BURN CUTOFF CONFIRMED · ATTITUDE STABLE');
    }, 2000);
  });

  document.getElementById('orb-refuel-btn')?.addEventListener('click', () => {
    fuel = 100;
    rcs = 100;
    thermalK = 294;
    syncTelemetry();
    pushLog('TANKS REFILLED · THERMAL SHIELD COOLED');
  });

  document.getElementById('orb-zero-trim')?.addEventListener('click', () => {
    pitchInput.value = '0';
    rollInput.value = '0';
    syncAttitude();
    pushLog('ATTITUDE GYRO RE-ZEROED (0.0° / 0.0°)');
  });

  pitchInput.addEventListener('input', syncAttitude);
  rollInput.addEventListener('input', syncAttitude);
  modeNominalBtn.addEventListener('click', () => setAlertMode('nominal'));
  modeCautionBtn.addEventListener('click', () => setAlertMode('caution'));
  modeAbortBtn.addEventListener('click', () => setAlertMode('abort'));

  const metTimer = window.setInterval(() => {
    if (document.hidden) return;
    metSeconds++;
    const h = String(Math.floor(metSeconds / 3600)).padStart(2, '0');
    const m = String(Math.floor((metSeconds % 3600) / 60)).padStart(2, '0');
    const s = String(metSeconds % 60).padStart(2, '0');
    metEl.textContent = `MET T+${h}:${m}:${s}`;
  }, 1000);

  // 120fps orbital spacecraft beacon + S-band carrier oscilloscope (pauses cleanly when hidden!)
  let telemetryRafId = 0;
  let lastFrameAt = 0;
  let lastVelUpdate = 0;

  const drawOscilloscope = (now: number): void => {
    if (!oscCtx || !oscCanvas) return;
    const w = oscCanvas.width;
    const h = oscCanvas.height;
    oscCtx.clearRect(0, 0, w, h);
    oscCtx.strokeStyle =
      isBurning || alertMode === 'caution'
        ? '#fbbf24'
        : alertMode === 'abort'
          ? '#f87171'
          : '#34d399';
    oscCtx.lineWidth = 1.6;
    oscCtx.beginPath();
    const amp = isBurning ? 15 : alertMode === 'abort' ? 13 : 8;
    const freq = isBurning ? 0.14 : 0.075;
    const t = now * (isBurning ? 0.014 : 0.006);
    for (let x = 0; x <= w; x += 4) {
      const y = h * 0.5 + Math.sin(x * freq + t) * amp * Math.cos(x * 0.025 - t * 0.4);
      if (x === 0) oscCtx.moveTo(x, y);
      else oscCtx.lineTo(x, y);
    }
    oscCtx.stroke();
  };

  const tickTelemetry = (now: number): void => {
    telemetryRafId = 0;
    if (document.hidden || reducedMotion) return;
    const dt = lastFrameAt > 0 ? Math.min(0.05, (now - lastFrameAt) / 1000) : 1 / 60;
    lastFrameAt = now;

    const p = PROFILES.find((item) => item.id === activeProfileId) ?? PROFILES[0];
    orbitPhase += dt * (isBurning ? 1.55 : 0.48);
    const rad = (p.angle * Math.PI) / 180;
    const lx = Math.cos(orbitPhase) * p.rx;
    const ly = Math.sin(orbitPhase) * p.ry;
    const bx = 160 + lx * Math.cos(rad) - ly * Math.sin(rad);
    const by = 120 + lx * Math.sin(rad) + ly * Math.cos(rad);
    const blip = reticleEl.querySelector('#orb-craft-blip');
    blip?.setAttribute('transform', `translate(${bx.toFixed(1)} ${by.toFixed(1)})`);

    if (now - lastVelUpdate >= 180) {
      lastVelUpdate = now;
      const baseVel = p.id === 'tli' ? 10.82 : p.id === 'l2' ? 1.48 : 7.66;
      const jitter = (isBurning ? 0.14 : 0.015) * Math.sin(now * 0.006);
      velLiveEl.textContent = `${(baseVel + jitter).toFixed(2)} KM/S`;
    }

    drawOscilloscope(now);
    telemetryRafId = window.requestAnimationFrame(tickTelemetry);
  };

  const onVisibilityChange = (): void => {
    if (reducedMotion) return;
    if (document.hidden) {
      if (telemetryRafId) {
        window.cancelAnimationFrame(telemetryRafId);
        telemetryRafId = 0;
      }
    } else if (!telemetryRafId) {
      lastFrameAt = 0;
      telemetryRafId = window.requestAnimationFrame(tickTelemetry);
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  drawOscilloscope(0);
  if (!reducedMotion && !document.hidden) {
    telemetryRafId = window.requestAnimationFrame(tickTelemetry);
  }

  window.addEventListener('beforeunload', () => {
    window.clearInterval(metTimer);
    window.clearTimeout(burnTimer);
    if (telemetryRafId) window.cancelAnimationFrame(telemetryRafId);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    gyroSpring.destroy();
  });

  renderProfiles();
  renderSubsystems();
  syncTelemetry();
  syncAttitude();
  logEl.innerHTML = logs
    .map((entry) => `<div data-sf="text:muted">${escapeHtml(entry)}</div>`)
    .join('');
}

bootstrapOrbital();

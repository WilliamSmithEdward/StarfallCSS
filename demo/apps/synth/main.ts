import { sf } from '../../../src/helper/sf.js';
import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './synth.sf.css';
import synthSfRaw from './synth.sf.css?raw';

const WAVES: Array<{ id: OscillatorType; label: string }> = [
  { id: 'sawtooth', label: 'SAW' },
  { id: 'square', label: 'SQR' },
  { id: 'triangle', label: 'TRI' },
  { id: 'sine', label: 'SIN' },
];

const SCALE_NOTES = [
  { name: 'C3', hz: 130.81 },
  { name: 'D3', hz: 146.83 },
  { name: 'E3', hz: 164.81 },
  { name: 'G3', hz: 196.0 },
  { name: 'A3', hz: 220.0 },
  { name: 'C4', hz: 261.63 },
  { name: 'D4', hz: 293.66 },
  { name: 'E4', hz: 329.63 },
  { name: 'G4', hz: 392.0 },
  { name: 'A4', hz: 440.0 },
  { name: 'C5', hz: 523.25 },
  { name: 'G3', hz: 196.0 },
  { name: 'E4', hz: 329.63 },
  { name: 'D4', hz: 293.66 },
  { name: 'A3', hz: 220.0 },
  { name: 'G4', hz: 392.0 },
];

function bootstrapSynth(): void {
  const waveGroupEl = document.getElementById('syn-wave-group')!;
  const waveReadoutEl = document.getElementById('syn-wave-readout')!;
  const bpmSlider = document.getElementById('syn-bpm-slider') as HTMLInputElement;
  const bpmValEl = document.getElementById('syn-bpm-val')!;
  const cutSlider = document.getElementById('syn-cut-slider') as HTMLInputElement;
  const cutValEl = document.getElementById('syn-cut-val')!;
  const filterReadoutEl = document.getElementById('syn-filter-readout')!;
  const resSlider = document.getElementById('syn-res-slider') as HTMLInputElement;
  const resValEl = document.getElementById('syn-res-val')!;
  const stepReadoutEl = document.getElementById('syn-step-readout')!;
  const seqGridEl = document.getElementById('syn-seq-grid')!;
  const playBtn = document.getElementById('syn-play-btn') as HTMLButtonElement;
  const randBtn = document.getElementById('syn-rand-btn') as HTMLButtonElement;
  const scopeCanvas = document.getElementById('syn-scope') as HTMLCanvasElement;
  const scopeCtx = scopeCanvas.getContext('2d');

  mountSubAppChrome({
    rawCss: synthSfRaw,
    themeBtn: document.getElementById('syn-theme-btn') as HTMLButtonElement,
    lightLabel: 'Chalk Alu',
    darkLabel: 'Carbon',
    xrayBtn: document.getElementById('syn-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'syn-btn xs ghost',
    xrayActiveAttr: 'syn-btn xs teal',
    sourceDialog: document.getElementById('syn-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('syn-view-source') as HTMLButtonElement | null,
      document.getElementById('syn-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('syn-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('syn-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('syn-source-stats')!,
    sourceCodeEl: document.getElementById('syn-source-code')!,
  });

  let activeWave: OscillatorType = 'sawtooth';
  let isPlaying = false;
  let currentStep = 0;
  let stepTimer = 0;
  let audioCtx: AudioContext | null = null;
  let pulseEnv = 0;

  const gates = [
    true, false, true, false,
    true, false, false, true,
    true, false, true, false,
    false, true, true, false,
  ];

  const triggerNote = (hz: number) => {
    pulseEnv = 1;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (Ctx) audioCtx = new Ctx();
      }
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') void audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const filter = audioCtx.createBiquadFilter();
      const gain = audioCtx.createGain();
      osc.type = activeWave;
      osc.frequency.setValueAtTime(hz, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Number(cutSlider.value), now);
      filter.Q.setValueAtTime(Number(resSlider.value), now);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.23);
    } catch {
      // Headless or audio-restricted browser environments safely skip sound output
    }
  };

  const renderWaves = () => {
    const label = WAVES.find((w) => w.id === activeWave)?.label ?? 'SAW';
    waveReadoutEl.textContent = label;
    waveGroupEl.innerHTML = WAVES.map(
      (w) => `
        <button type="button" data-wave="${w.id}" data-sf="syn-btn xs ghost" aria-pressed="${w.id === activeWave}">
          ${escapeHtml(w.label)}
        </button>
      `
    ).join('');
  };

  const renderGrid = () => {
    seqGridEl.innerHTML = gates
      .map(
        (on, idx) => `
          <button
            type="button"
            data-step="${idx}"
            data-sf="seq-pad ${isPlaying && idx === currentStep ? 'playhead' : ''}"
            aria-pressed="${on}"
          >
            <span data-sf="@led" aria-hidden="true"></span>
            <span data-sf="text:xs mono font:bold">${String(idx + 1).padStart(2, '0')}</span>
            <span data-sf="text:xs mono opacity:80">${SCALE_NOTES[idx].name}</span>
          </button>
        `
      )
      .join('');
  };

  const updatePlayheadVisual = () => {
    stepReadoutEl.textContent = `STEP ${String(currentStep + 1).padStart(2, '0')}`;
    seqGridEl.querySelectorAll<HTMLButtonElement>('button[data-step]').forEach((btn) => {
      const idx = Number(btn.dataset.step);
      sf.set(btn, { playhead: isPlaying && idx === currentStep });
    });
  };

  const restartClock = () => {
    window.clearInterval(stepTimer);
    if (!isPlaying) return;
    const bpm = Number(bpmSlider.value);
    const msPer16th = Math.round((60000 / bpm) / 4);
    stepTimer = window.setInterval(() => {
      currentStep = (currentStep + 1) % gates.length;
      updatePlayheadVisual();
      if (gates[currentStep]) triggerNote(SCALE_NOTES[currentStep].hz);
    }, msPer16th);
  };

  const syncControls = () => {
    bpmValEl.textContent = `${bpmSlider.value} BPM`;
    cutValEl.textContent = `${cutSlider.value} HZ`;
    filterReadoutEl.textContent = `${cutSlider.value} HZ`;
    resValEl.textContent = `${resSlider.value}.0 Q`;
    playBtn.textContent = isPlaying ? 'Stop Sequencer' : 'Start Sequencer';
    playBtn.setAttribute('aria-pressed', String(isPlaying));
  };

  waveGroupEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-wave]');
    if (!btn?.dataset.wave) return;
    activeWave = btn.dataset.wave as OscillatorType;
    renderWaves();
  });

  seqGridEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-step]');
    if (!btn?.dataset.step) return;
    const idx = Number(btn.dataset.step);
    gates[idx] = !gates[idx];
    btn.setAttribute('aria-pressed', String(gates[idx]));
    if (gates[idx]) triggerNote(SCALE_NOTES[idx].hz);
  });

  playBtn.addEventListener('click', () => {
    isPlaying = !isPlaying;
    syncControls();
    updatePlayheadVisual();
    if (isPlaying && gates[currentStep]) triggerNote(SCALE_NOTES[currentStep].hz);
    restartClock();
  });

  randBtn.addEventListener('click', () => {
    for (let i = 0; i < gates.length; i++) {
      gates[i] = i % 4 === 0 ? true : Math.random() > 0.55;
    }
    renderGrid();
  });

  bpmSlider.addEventListener('input', () => {
    syncControls();
    restartClock();
  });
  cutSlider.addEventListener('input', syncControls);
  resSlider.addEventListener('input', syncControls);

  // Live waveform monitor
  let rafId = 0;
  let phase = 0;
  const drawScope = () => {
    if (scopeCtx) {
      const w = scopeCanvas.width;
      const h = scopeCanvas.height;
      const mid = h / 2;
      scopeCtx.fillStyle = '#121417';
      scopeCtx.fillRect(0, 0, w, h);
      scopeCtx.strokeStyle = 'rgba(255,255,255,0.08)';
      scopeCtx.lineWidth = 1;
      scopeCtx.beginPath();
      scopeCtx.moveTo(0, mid);
      scopeCtx.lineTo(w, mid);
      scopeCtx.stroke();

      const cutoffRatio = Number(cutSlider.value) / 4200;
      const amp = (14 + pulseEnv * 24) * (0.45 + cutoffRatio * 0.55);
      pulseEnv = Math.max(0, pulseEnv * 0.91);
      phase += isPlaying ? 0.14 : 0.04;

      scopeCtx.strokeStyle = isPlaying ? '#ff7e42' : '#5cd3e8';
      scopeCtx.lineWidth = 2;
      scopeCtx.beginPath();
      for (let x = 0; x < w; x += 2) {
        const t = (x / w) * Math.PI * 6 + phase;
        let yNorm = Math.sin(t);
        if (activeWave === 'square') yNorm = Math.sign(Math.sin(t)) * 0.8;
        else if (activeWave === 'sawtooth') yNorm = ((t / Math.PI) % 2) - 1;
        else if (activeWave === 'triangle') yNorm = (2 / Math.PI) * Math.asin(Math.sin(t));
        const y = mid + yNorm * amp;
        if (x === 0) scopeCtx.moveTo(x, y);
        else scopeCtx.lineTo(x, y);
      }
      scopeCtx.stroke();
    }
    rafId = window.requestAnimationFrame(drawScope);
  };

  renderWaves();
  renderGrid();
  syncControls();
  rafId = window.requestAnimationFrame(drawScope);

  window.addEventListener('beforeunload', () => {
    window.clearInterval(stepTimer);
    if (rafId) window.cancelAnimationFrame(rafId);
    void audioCtx?.close();
  });
}

bootstrapSynth();

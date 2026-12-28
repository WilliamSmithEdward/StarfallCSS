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

const KEYBED_NOTES = [
  { name: 'C4', hz: 261.63, sharp: false, key: 'a' },
  { name: 'C#', hz: 277.18, sharp: true, key: 'w' },
  { name: 'D4', hz: 293.66, sharp: false, key: 's' },
  { name: 'D#', hz: 311.13, sharp: true, key: 'e' },
  { name: 'E4', hz: 329.63, sharp: false, key: 'd' },
  { name: 'F4', hz: 349.23, sharp: false, key: 'f' },
  { name: 'F#', hz: 369.99, sharp: true, key: 't' },
  { name: 'G4', hz: 392.0, sharp: false, key: 'g' },
  { name: 'G#', hz: 415.3, sharp: true, key: 'y' },
  { name: 'A4', hz: 440.0, sharp: false, key: 'h' },
  { name: 'A#', hz: 466.16, sharp: true, key: 'u' },
  { name: 'B4', hz: 493.88, sharp: false, key: 'j' },
  { name: 'C5', hz: 523.25, sharp: false, key: 'k' },
];

interface SynthPatch {
  id: string;
  label: string;
  wave: OscillatorType;
  bpm: number;
  cutoff: number;
  res: number;
  delay: number;
  gates: boolean[];
}

const PATCHES: SynthPatch[] = [
  {
    id: 'berlin',
    label: 'BERLIN ARP',
    wave: 'sawtooth',
    bpm: 118,
    cutoff: 1420,
    res: 5,
    delay: 35,
    gates: [
      true,
      false,
      true,
      false,
      true,
      false,
      false,
      true,
      true,
      false,
      true,
      false,
      false,
      true,
      true,
      false,
    ],
  },
  {
    id: 'detroit',
    label: 'DETROIT BASS',
    wave: 'square',
    bpm: 126,
    cutoff: 880,
    res: 9,
    delay: 24,
    gates: [
      true,
      false,
      false,
      true,
      false,
      false,
      true,
      false,
      true,
      false,
      false,
      false,
      true,
      false,
      true,
      false,
    ],
  },
  {
    id: 'ambient',
    label: 'TAPE AMBIENT',
    wave: 'triangle',
    bpm: 84,
    cutoff: 1180,
    res: 3,
    delay: 64,
    gates: [
      true,
      false,
      false,
      false,
      false,
      true,
      false,
      false,
      true,
      false,
      false,
      false,
      false,
      false,
      true,
      false,
    ],
  },
  {
    id: 'acid',
    label: 'ACID 303',
    wave: 'sawtooth',
    bpm: 136,
    cutoff: 1850,
    res: 14,
    delay: 42,
    gates: [
      true,
      true,
      false,
      true,
      false,
      true,
      true,
      false,
      true,
      false,
      true,
      true,
      false,
      true,
      false,
      true,
    ],
  },
];

function bootstrapSynth(): void {
  const presetsEl = document.getElementById('syn-presets')!;
  const patchReadoutEl = document.getElementById('syn-patch-readout')!;
  const waveGroupEl = document.getElementById('syn-wave-group')!;
  const waveReadoutEl = document.getElementById('syn-wave-readout')!;
  const bpmSlider = document.getElementById('syn-bpm-slider') as HTMLInputElement;
  const bpmValEl = document.getElementById('syn-bpm-val')!;
  const bpmKnobEl = document.getElementById('syn-bpm-knob')!;
  const cutSlider = document.getElementById('syn-cut-slider') as HTMLInputElement;
  const cutValEl = document.getElementById('syn-cut-val')!;
  const cutKnobEl = document.getElementById('syn-cut-knob')!;
  const filterReadoutEl = document.getElementById('syn-filter-readout')!;
  const resSlider = document.getElementById('syn-res-slider') as HTMLInputElement;
  const resValEl = document.getElementById('syn-res-val')!;
  const delaySlider = document.getElementById('syn-delay-slider') as HTMLInputElement;
  const delayValEl = document.getElementById('syn-delay-val')!;
  const stepReadoutEl = document.getElementById('syn-step-readout')!;
  const noteReadoutEl = document.getElementById('syn-note-readout')!;
  const seqGridEl = document.getElementById('syn-seq-grid')!;
  const keybedEl = document.getElementById('syn-keybed')!;
  const vuLedsEl = document.getElementById('syn-vu-leds')!;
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
    sourceOpenButtons: [document.getElementById('syn-view-source') as HTMLButtonElement | null],
    sourceCloseBtn: document.getElementById('syn-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('syn-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('syn-source-stats')!,
    sourceCodeEl: document.getElementById('syn-source-code')!,
  });

  let activePatchId = PATCHES[0].id;
  let activeWave: OscillatorType = PATCHES[0].wave;
  let isPlaying = false;
  let currentStep = 0;
  let stepTimer = 0;
  let audioCtx: AudioContext | null = null;
  let delayNode: DelayNode | null = null;
  let feedbackGain: GainNode | null = null;
  let pulseEnv = 0;
  let gates = [...PATCHES[0].gates];

  vuLedsEl.innerHTML = Array.from({ length: 10 }, (_, idx) => {
    const color = idx >= 8 ? '#ef4444' : idx >= 6 ? '#f59e0b' : '#22c55e';
    return `<span data-vu-idx="${idx}" style="border-radius:2px;background:${color};opacity:0.16;transition:opacity 75ms ease;"></span>`;
  }).join('');
  const vuSegments = Array.from(vuLedsEl.querySelectorAll<HTMLElement>('[data-vu-idx]'));

  const ensureAudioGraph = (): AudioContext | null => {
    try {
      if (!audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
        delayNode = audioCtx.createDelay(1.0);
        delayNode.delayTime.value = 0.24;
        feedbackGain = audioCtx.createGain();
        feedbackGain.gain.value = Number(delaySlider.value) / 100;
        delayNode.connect(feedbackGain);
        feedbackGain.connect(delayNode);
        delayNode.connect(audioCtx.destination);
      }
      if (audioCtx.state === 'suspended') void audioCtx.resume();
      if (feedbackGain) {
        feedbackGain.gain.setTargetAtTime(
          Number(delaySlider.value) / 100,
          audioCtx.currentTime,
          0.02
        );
      }
      return audioCtx;
    } catch {
      return null;
    }
  };

  const triggerNote = (hz: number, label?: string) => {
    pulseEnv = 1;
    if (label) noteReadoutEl.textContent = `${label} · ${hz.toFixed(1)} HZ`;
    const ctx = ensureAudioGraph();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = activeWave;
      osc.frequency.setValueAtTime(hz, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Number(cutSlider.value), now);
      filter.Q.setValueAtTime(Number(resSlider.value), now);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      if (delayNode && Number(delaySlider.value) > 0) {
        gain.connect(delayNode);
      }
      osc.start(now);
      osc.stop(now + 0.26);
    } catch {
      // Safely ignore restricted audio contexts
    }
  };

  const renderPresets = () => {
    presetsEl.innerHTML = PATCHES.map(
      (p) => `
        <button type="button" data-patch="${p.id}" data-sf="syn-btn xs ghost" aria-pressed="${p.id === activePatchId}">
          ${escapeHtml(p.label)}
        </button>
      `
    ).join('');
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

  const SHARP_POSITIONS: Record<string, string> = {
    'C#': '8.4%',
    'D#': '21.1%',
    'F#': '46.0%',
    'G#': '58.6%',
    'A#': '71.2%',
  };

  const renderKeybed = () => {
    const naturals = KEYBED_NOTES.map((n, idx) => ({ n, idx })).filter(({ n }) => !n.sharp);
    const sharps = KEYBED_NOTES.map((n, idx) => ({ n, idx })).filter(({ n }) => n.sharp);

    keybedEl.innerHTML = `
      <div data-sf="@naturals">
        ${naturals
          .map(
            ({ n, idx }) => `
            <button
              type="button"
              data-key-idx="${idx}"
              data-sf="piano-key"
              aria-label="Play note ${n.name}"
            >
              <span>${n.name}</span>
              <span data-sf="opacity:65">${n.key.toUpperCase()}</span>
            </button>
          `
          )
          .join('')}
      </div>
      <div data-sf="@sharps">
        ${sharps
          .map(
            ({ n, idx }) => `
            <button
              type="button"
              data-key-idx="${idx}"
              data-sf="piano-key sharp"
              style="left:${SHARP_POSITIONS[n.name] ?? '10%'}"
              aria-label="Play note ${n.name}"
            >
              <span>${n.name}</span>
              <span data-sf="opacity:65">${n.key.toUpperCase()}</span>
            </button>
          `
          )
          .join('')}
      </div>
    `;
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
    const msPer16th = Math.round(60000 / bpm / 4);
    stepTimer = window.setInterval(() => {
      if (document.hidden) return;
      currentStep = (currentStep + 1) % gates.length;
      updatePlayheadVisual();
      if (gates[currentStep])
        triggerNote(SCALE_NOTES[currentStep].hz, SCALE_NOTES[currentStep].name);
    }, msPer16th);
  };

  const syncControls = () => {
    const bpm = Number(bpmSlider.value);
    const cut = Number(cutSlider.value);
    const bpmDeg = -135 + ((bpm - 72) / (168 - 72)) * 270;
    const cutDeg = -135 + ((cut - 220) / (4200 - 220)) * 270;
    sf.set(bpmKnobEl, { '$knob-deg': `${bpmDeg.toFixed(1)}deg` });
    sf.set(cutKnobEl, { '$knob-deg': `${cutDeg.toFixed(1)}deg` });

    bpmValEl.textContent = `${bpm} BPM`;
    cutValEl.textContent = `${cut} HZ`;
    filterReadoutEl.textContent = `${cut} HZ`;
    resValEl.textContent = `${resSlider.value}.0 Q`;
    delayValEl.textContent = `${delaySlider.value}%`;
    if (feedbackGain && audioCtx) {
      feedbackGain.gain.setTargetAtTime(
        Number(delaySlider.value) / 100,
        audioCtx.currentTime,
        0.02
      );
    }
    playBtn.textContent = isPlaying ? 'Stop Sequencer' : 'Start Sequencer';
    playBtn.setAttribute('aria-pressed', String(isPlaying));
  };

  const loadPatch = (patch: SynthPatch) => {
    activePatchId = patch.id;
    activeWave = patch.wave;
    bpmSlider.value = String(patch.bpm);
    cutSlider.value = String(patch.cutoff);
    resSlider.value = String(patch.res);
    delaySlider.value = String(patch.delay);
    gates = [...patch.gates];
    patchReadoutEl.textContent = patch.label;
    renderPresets();
    renderWaves();
    renderGrid();
    syncControls();
    restartClock();
  };

  presetsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-patch]');
    const found = PATCHES.find((p) => p.id === btn?.dataset.patch);
    if (found) loadPatch(found);
  });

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
    if (gates[idx]) triggerNote(SCALE_NOTES[idx].hz, SCALE_NOTES[idx].name);
  });

  const fireKeybedIdx = (idx: number) => {
    const note = KEYBED_NOTES[idx];
    if (!note) return;
    triggerNote(note.hz, note.name);
    const btn = keybedEl.querySelector<HTMLButtonElement>(`button[data-key-idx="${idx}"]`);
    if (btn) {
      sf.set(btn, { lit: true });
      window.setTimeout(() => sf.set(btn, { lit: false }), 160);
    }
  };

  keybedEl.addEventListener('pointerdown', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      'button[data-key-idx]'
    );
    if (!btn?.dataset.keyIdx) return;
    fireKeybedIdx(Number(btn.dataset.keyIdx));
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const idx = KEYBED_NOTES.findIndex((n) => n.key === e.key.toLowerCase());
    if (idx !== -1) fireKeybedIdx(idx);
  };
  window.addEventListener('keydown', onKeyDown);

  playBtn.addEventListener('click', () => {
    isPlaying = !isPlaying;
    syncControls();
    updatePlayheadVisual();
    if (isPlaying && gates[currentStep])
      triggerNote(SCALE_NOTES[currentStep].hz, SCALE_NOTES[currentStep].name);
    restartClock();
  });

  randBtn.addEventListener('click', () => {
    for (let i = 0; i < gates.length; i++) {
      gates[i] = i % 4 === 0 ? true : Math.random() > 0.55;
    }
    patchReadoutEl.textContent = 'CUSTOM PATTERN';
    renderGrid();
  });

  bpmSlider.addEventListener('input', () => {
    syncControls();
    restartClock();
  });
  cutSlider.addEventListener('input', syncControls);
  resSlider.addEventListener('input', syncControls);
  delaySlider.addEventListener('input', syncControls);

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let rafId = 0;
  let phase = 0;

  const drawScope = () => {
    rafId = 0;
    if (document.hidden || reducedMotion) return;
    if (scopeCtx) {
      const w = scopeCanvas.width;
      const h = scopeCanvas.height;
      const mid = h / 2;
      scopeCtx.fillStyle = '#121417';
      scopeCtx.fillRect(0, 0, w, h);
      scopeCtx.strokeStyle = 'rgba(255,255,255,0.07)';
      scopeCtx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 40) {
        scopeCtx.beginPath();
        scopeCtx.moveTo(gx, 0);
        scopeCtx.lineTo(gx, h);
        scopeCtx.stroke();
      }
      scopeCtx.beginPath();
      scopeCtx.moveTo(0, mid);
      scopeCtx.lineTo(w, mid);
      scopeCtx.stroke();

      const cutoffRatio = Number(cutSlider.value) / 4200;
      const amp = (14 + pulseEnv * 26) * (0.45 + cutoffRatio * 0.55);
      const activeBars = Math.round(pulseEnv * 10);
      vuSegments.forEach((seg, idx) => {
        seg.style.opacity = idx < activeBars ? '1' : '0.16';
      });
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

  const onVisibilityChange = () => {
    if (reducedMotion) return;
    if (document.hidden) {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else if (!rafId) {
      rafId = window.requestAnimationFrame(drawScope);
    }
  };

  renderPresets();
  renderWaves();
  renderGrid();
  renderKeybed();
  syncControls();
  document.addEventListener('visibilitychange', onVisibilityChange);
  if (!reducedMotion && !document.hidden) {
    rafId = window.requestAnimationFrame(drawScope);
  }

  window.addEventListener('pagehide', (e) => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (!e.persisted) {
      window.clearInterval(stepTimer);
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void audioCtx?.close();
    }
  });
  window.addEventListener('pageshow', () => {
    if (!reducedMotion && !document.hidden && !rafId) {
      rafId = window.requestAnimationFrame(drawScope);
    }
  });
}

bootstrapSynth();

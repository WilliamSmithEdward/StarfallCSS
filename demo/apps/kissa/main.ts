import { sf } from '../../../src/helper/sf.js';
import { escapeHtml, highlightStarfallCode } from '../../app/highlight.js';
import './kissa.sf.css';
import kissaSfRaw from './kissa.sf.css?raw';

interface TrackItem {
  code: string;
  title: string;
  durationSec: number;
}

interface VinylRecord {
  id: string;
  catalog: string;
  title: string;
  artist: string;
  year: number;
  genre: 'Late Night Jazz' | 'Ambient Tape' | 'City Pop' | 'Acoustic';
  spec: string;
  sleeveColor: string;
  sleeveGradient: string;
  notes: string;
  pairingHint: string;
  tracks: TrackItem[];
}

interface BarPairing {
  id: string;
  name: string;
  price: number;
  note: string;
  tag: string;
}

const VINYL_CRATE: VinylRecord[] = [
  {
    id: 'shimokitazawa',
    catalog: 'KS-014',
    title: 'Midnight in Shimokitazawa',
    artist: 'Haruto Sato Quartet',
    year: 1978,
    genre: 'Late Night Jazz',
    spec: '1978 · 180g Japan Press',
    sleeveColor: '#c4532b',
    sleeveGradient: 'linear-gradient(145deg, #c4532b 0%, #6d2814 58%, #26120c 100%)',
    notes:
      'Recorded live to two-track quarter-inch tape after midnight; brushed cymbals, upright bass resonance, and warm Fender Rhodes chords built for rainy Tokyo avenues.',
    pairingHint: 'Pairs with Smoked Cedar Old Fashioned',
    tracks: [
      { code: 'A1', title: 'Rain on Chazawa-dori', durationSec: 278 },
      { code: 'A2', title: 'Velvet Tube Bias', durationSec: 244 },
      { code: 'A3', title: 'Last Express to Shinjuku', durationSec: 312 },
    ],
  },
  {
    id: 'kyoto-rain',
    catalog: 'KS-021',
    title: 'Kyoto Rain Sessions',
    artist: 'Aoi Takahashi',
    year: 1984,
    genre: 'Ambient Tape',
    spec: '1984 · First Obi Pressing',
    sleeveColor: '#3d705e',
    sleeveGradient: 'linear-gradient(145deg, #3d705e 0%, #1d3c32 58%, #0f1f1a 100%)',
    notes:
      'Felt-muted upright piano, cedar temple chimes, and gentle cassette saturation captured on a portable Nagra reel deck beside the Kamo River.',
    pairingHint: 'Pairs with Kyoto Matcha Float',
    tracks: [
      { code: 'A1', title: 'Moss & Stone Lanterns', durationSec: 262 },
      { code: 'A2', title: 'Paper Screen Dusk', durationSec: 295 },
      { code: 'A3', title: 'Slow Tea Steam', durationSec: 228 },
    ],
  },
  {
    id: 'pacific-drift',
    catalog: 'KS-009',
    title: "Pacific Drift '79",
    artist: 'Kenji & The Coastline',
    year: 1979,
    genre: 'City Pop',
    spec: '1979 · Half-Speed Master',
    sleeveColor: '#c78a2e',
    sleeveGradient: 'linear-gradient(145deg, #d99b38 0%, #8c4d19 55%, #341b0b 100%)',
    notes:
      'Sun-drenched electric piano, crisp slap-bass grooves, and brass stabs recorded overlooking Kamakura bay during late-summer twilight.',
    pairingHint: 'Pairs with Yuzu Espresso Tonic',
    tracks: [
      { code: 'A1', title: 'Kamakura Horizon', durationSec: 234 },
      { code: 'A2', title: 'Neon Pier Reflection', durationSec: 256 },
      { code: 'A3', title: 'Midnight Bayshore Drive', durationSec: 289 },
    ],
  },
  {
    id: 'amber-valve',
    catalog: 'KS-032',
    title: 'Amber Valve Study',
    artist: 'Mina Mori Trio',
    year: 1982,
    genre: 'Late Night Jazz',
    spec: '1982 · Direct-to-Disc LP',
    sleeveColor: '#a84732',
    sleeveGradient: 'linear-gradient(145deg, #b84a39 0%, #5e221b 58%, #210e0c 100%)',
    notes:
      'Intimate tenor saxophone ballads cut straight to lacquer through vintage 300B triode vacuum tubes with zero overdubs.',
    pairingHint: 'Pairs with Hojicha Cold Brew',
    tracks: [
      { code: 'A1', title: '300B Warmup', durationSec: 251 },
      { code: 'A2', title: 'Blue Smoke Nocturne', durationSec: 304 },
      { code: 'A3', title: 'After Hours Counter', durationSec: 218 },
    ],
  },
  {
    id: 'solstice-bossa',
    catalog: 'KS-018',
    title: 'Solstice Bossa',
    artist: 'Sora & Rafael',
    year: 1975,
    genre: 'Acoustic',
    spec: '1975 · Gatefold Reissue',
    sleeveColor: '#9c6b32',
    sleeveGradient: 'linear-gradient(145deg, #b8823f 0%, #6b4319 58%, #29190a 100%)',
    notes:
      'Nylon-string guitar harmonics, whispered flute lines, and airy woodblock percussion recorded in a sunlit wooden studio.',
    pairingHint: 'Pairs with Yuzu Espresso Tonic',
    tracks: [
      { code: 'A1', title: 'Cedar Veranda', durationSec: 215 },
      { code: 'A2', title: 'Afternoon Breeze', durationSec: 242 },
      { code: 'A3', title: 'Golden Hour Samba', durationSec: 266 },
    ],
  },
  {
    id: 'cedar-tape',
    catalog: 'KS-044',
    title: 'Cedar & Tape Loops',
    artist: 'Renji Kobayashi',
    year: 1988,
    genre: 'Ambient Tape',
    spec: '1988 · Limited 45 RPM Cut',
    sleeveColor: '#56647a',
    sleeveGradient: 'linear-gradient(145deg, #63738c 0%, #2d3748 58%, #141922 100%)',
    notes:
      'Warm analog synthesizer pads layered over rain-soaked field recordings and hypnotic quarter-inch delay trails.',
    pairingHint: 'Pairs with Hojicha Cold Brew',
    tracks: [
      { code: 'A1', title: 'Tape Splice 04', durationSec: 290 },
      { code: 'A2', title: 'Hokkaido Snowlight', durationSec: 318 },
      { code: 'A3', title: 'Quiet Needle Lift', durationSec: 204 },
    ],
  },
];

const BAR_PAIRINGS: BarPairing[] = [
  {
    id: 'hojicha',
    name: 'Hojicha Cold Brew',
    price: 7,
    tag: 'ROASTED TEA',
    note: '18-hour Kyoto roasted stem tea over hand-carved ice.',
  },
  {
    id: 'yuzu-tonic',
    name: 'Yuzu Espresso Tonic',
    price: 8,
    tag: 'BRIGHT CITRUS',
    note: 'Washed Ethiopian double shot layered over chilled yuzu peel.',
  },
  {
    id: 'cedar-of',
    name: 'Smoked Cedar Old Fashioned',
    price: 14,
    tag: 'NIGHTCAP',
    note: 'Japanese grain whisky, demerara, hinoki smoke, orange oil.',
  },
  {
    id: 'matcha-float',
    name: 'Kyoto Matcha Float',
    price: 9,
    tag: 'CEREMONIAL',
    note: 'Stone-milled Uji matcha whisked over toasted sesame cream.',
  },
];

const GENRES: Array<'All' | VinylRecord['genre']> = [
  'All',
  'Late Night Jazz',
  'Ambient Tape',
  'City Pop',
  'Acoustic',
];

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function bootstrapKissa(): void {
  const htmlEl = document.documentElement;
  const deckEl = document.getElementById('kissa-deck')!;
  const statusPillEl = document.getElementById('kissa-status-pill')!;
  const deckCatEl = document.getElementById('deck-cat-no')!;
  const rpm33Btn = document.getElementById('rpm-33') as HTMLButtonElement;
  const rpm45Btn = document.getElementById('rpm-45') as HTMLButtonElement;
  const prevBtn = document.getElementById('deck-prev') as HTMLButtonElement;
  const playBtn = document.getElementById('deck-play') as HTMLButtonElement;
  const nextBtn = document.getElementById('deck-next') as HTMLButtonElement;
  const warmthInput = document.getElementById('deck-warmth') as HTMLInputElement;
  const warmthValEl = document.getElementById('deck-warmth-val')!;

  const nowGenreEl = document.getElementById('now-genre')!;
  const nowSpecEl = document.getElementById('now-spec')!;
  const nowTitleEl = document.getElementById('now-title')!;
  const nowArtistEl = document.getElementById('now-artist')!;
  const nowNotesEl = document.getElementById('now-notes')!;
  const nowTrackLabelEl = document.getElementById('now-track-label')!;
  const nowTimeEl = document.getElementById('now-time')!;
  const nowProgressEl = document.getElementById('now-progress')!;
  const nowTracklistEl = document.getElementById('now-tracklist')!;
  const nowPairingHintEl = document.getElementById('now-pairing-hint')!;
  const nowQueueBtn = document.getElementById('now-queue-btn') as HTMLButtonElement;

  const filtersEl = document.getElementById('crate-filters')!;
  const crateGridEl = document.getElementById('crate-grid')!;
  const pairingsGridEl = document.getElementById('pairings-grid')!;
  const pairingTotalEl = document.getElementById('pairing-total')!;
  const queueListEl = document.getElementById('queue-list')!;
  const queueCountEl = document.getElementById('queue-count')!;

  const themeBtn = document.getElementById('kissa-theme-btn') as HTMLButtonElement;
  const xrayBtn = document.getElementById('kissa-xray-btn') as HTMLButtonElement;
  const viewSourceBtn = document.getElementById('kissa-view-source') as HTMLButtonElement;
  const calloutSourceBtn = document.getElementById('callout-view-source') as HTMLButtonElement;
  const sourceDialog = document.getElementById('kissa-source-dialog') as HTMLDialogElement;
  const sourceStatsEl = document.getElementById('kissa-source-stats')!;
  const sourceCodeEl = document.getElementById('kissa-source-code')!;
  const copySourceBtn = document.getElementById('kissa-copy-source') as HTMLButtonElement;
  const closeSourceBtn = document.getElementById('kissa-close-source') as HTMLButtonElement;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let activeIndex = 0;
  let activeTrackIdx = 0;
  let elapsedSec = 72;
  let isPlaying = true;
  let isRpm45 = false;
  let activeGenre: 'All' | VinylRecord['genre'] = 'All';
  const selectedPairings = new Set<string>(['cedar-of']);
  const queueIds: string[] = ['kyoto-rain', 'pacific-drift'];

  // Spring-physics analog VU needles powered directly by sf.spring() -> reactive @vars!
  const vuSpring = sf.spring(
    deckEl,
    { '$vu-l': -26, '$vu-r': -22 },
    { stiffness: 150, damping: 14, units: { '$vu-l': 'deg', '$vu-r': 'deg' } }
  );

  const syncDeckState = (): void => {
    const rec = VINYL_CRATE[activeIndex];
    sf.set(deckEl, {
      playing: isPlaying,
      'rpm-45': isRpm45,
      $sleeve: rec.sleeveColor,
      $warmth: (Number(warmthInput.value) / 100).toFixed(2),
    });

    playBtn.setAttribute('aria-pressed', String(isPlaying));
    playBtn.textContent = isPlaying ? 'Pause Platter' : 'Drop Needle';
    rpm33Btn.setAttribute('aria-pressed', String(!isRpm45));
    rpm45Btn.setAttribute('aria-pressed', String(isRpm45));
    statusPillEl.textContent = `${isRpm45 ? '45' : '33⅓'} RPM · ${isPlaying ? 'SPINNING' : 'CUED'}`;
    deckCatEl.textContent = rec.catalog;
  };

  const renderProgress = (): void => {
    const track = VINYL_CRATE[activeIndex].tracks[activeTrackIdx];
    const pct = Math.min(100, Math.round((elapsedSec / track.durationSec) * 100));
    nowTrackLabelEl.textContent = `${track.code} · ${track.title}`;
    nowTimeEl.textContent = `${formatDuration(elapsedSec)} / ${formatDuration(track.durationSec)}`;
    sf.set(nowProgressEl, { $value: `${pct}%` });
  };

  const renderNowSpinning = (): void => {
    const rec = VINYL_CRATE[activeIndex];
    nowGenreEl.textContent = rec.genre.toUpperCase();
    nowSpecEl.textContent = rec.spec;
    nowTitleEl.textContent = rec.title;
    nowArtistEl.textContent = rec.artist;
    nowNotesEl.textContent = rec.notes;
    nowPairingHintEl.textContent = rec.pairingHint;

    nowTracklistEl.innerHTML = rec.tracks
      .map(
        (t, idx) => `
          <button
            type="button"
            data-track-idx="${idx}"
            data-sf="track-row"
            aria-pressed="${idx === activeTrackIdx}"
          >
            <span data-sf="row center gap:2.5 min-w:0">
              <span data-sf="text:xs mono text:subtle shrink:0">${t.code}</span>
              <span data-sf="truncate font:medium">${escapeHtml(t.title)}</span>
            </span>
            <span data-sf="text:xs mono text:subtle tabular-nums shrink:0">${formatDuration(t.durationSec)}</span>
          </button>
        `
      )
      .join('');

    renderProgress();
    syncDeckState();
  };

  const renderFilters = (): void => {
    filtersEl.innerHTML = GENRES.map(
      (g) => `
        <button
          type="button"
          data-genre="${escapeHtml(g)}"
          data-sf="kissa-pill"
          aria-pressed="${g === activeGenre}"
        >
          ${escapeHtml(g)}
        </button>
      `
    ).join('');
  };

  const renderCrate = (): void => {
    const activeId = VINYL_CRATE[activeIndex].id;
    const filtered =
      activeGenre === 'All'
        ? VINYL_CRATE
        : VINYL_CRATE.filter((rec) => rec.genre === activeGenre);

    crateGridEl.innerHTML = filtered
      .map((rec) => {
        const isCurrent = rec.id === activeId;
        return `
          <article
            data-record-id="${rec.id}"
            data-sf="vinyl-card"
            data-pressed="${isCurrent}"
          >
            <div data-sf="@stage">
              <div data-sf="@sleeve" style="background:${rec.sleeveGradient}">
                <div data-sf="row between center">
                  <span data-sf="text:xs mono text:#fdf8f0">${rec.catalog}</span>
                  <span data-sf="text:xs mono text:#fdf8f0">${rec.year}</span>
                </div>
                <div data-sf="col gap:0.5">
                  <span data-sf="kissa-serif | text:sm font:semibold leading:tight text:#fdf8f0">${escapeHtml(rec.title)}</span>
                  <span data-sf="text:xs text:#f3eadc truncate">${escapeHtml(rec.artist)}</span>
                </div>
              </div>
              <div data-sf="@disc" aria-hidden="true"></div>
            </div>

            <div data-sf="col gap:1">
              <div data-sf="row between center gap:2">
                <span data-sf="text:xs mono text:accent">${escapeHtml(rec.genre)}</span>
                <span data-sf="text:xs mono text:subtle">${rec.catalog}</span>
              </div>
              <h3 data-sf="kissa-serif | m:0 text:xl leading:tight">${escapeHtml(rec.title)}</h3>
              <p data-sf="m:0 text:xs text:muted">${escapeHtml(rec.artist)} &middot; ${rec.year}</p>
            </div>

            <div data-sf="row between center gap:2 pt:1">
              <button
                type="button"
                data-spin-id="${rec.id}"
                data-sf="kissa-btn xs ${isCurrent ? 'primary' : 'ghost'}"
              >
                ${isCurrent ? 'Spinning Now' : 'Spin Record'}
              </button>
              <button
                type="button"
                data-enqueue-id="${rec.id}"
                data-sf="kissa-btn xs ghost | mono"
              >
                + Queue
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  };

  const renderPairings = (): void => {
    let total = 0;
    for (const p of BAR_PAIRINGS) {
      if (selectedPairings.has(p.id)) total += p.price;
    }
    pairingTotalEl.textContent = `TAB: $${total}`;

    pairingsGridEl.innerHTML = BAR_PAIRINGS.map((p) => {
      const active = selectedPairings.has(p.id);
      return `
        <button
          type="button"
          data-pairing-id="${p.id}"
          data-sf="pairing-card"
          aria-pressed="${active}"
        >
          <div data-sf="row between center gap:2 w:full">
            <span data-sf="text:xs mono text:accent">${escapeHtml(p.tag)}</span>
            <span data-sf="text:xs mono font:bold text:fg tabular-nums">$${p.price}</span>
          </div>
          <span data-sf="kissa-serif | text:lg font:semibold text:fg">${escapeHtml(p.name)}</span>
          <span data-sf="text:xs text:muted leading:relaxed">${escapeHtml(p.note)}</span>
        </button>
      `;
    }).join('');
  };

  const renderQueue = (): void => {
    queueCountEl.textContent = `${queueIds.length} queued`;
    if (queueIds.length === 0) {
      queueListEl.innerHTML = `
        <p data-sf="m:0 text:xs text:subtle italic">
          Queue is empty — click "+ Queue" on any record in the crate to stack your listening session.
        </p>
      `;
      return;
    }

    queueListEl.innerHTML = queueIds
      .map((id, pos) => {
        const rec = VINYL_CRATE.find((r) => r.id === id);
        if (!rec) return '';
        return `
          <div data-sf="row between center gap:2 px:3 py:2 radius:lg bg:surface-2 border">
            <div data-sf="row center gap:2.5 min-w:0">
              <span data-sf="text:xs mono text:subtle shrink:0">0${pos + 1}</span>
              <div data-sf="col min-w:0">
                <span data-sf="text:xs font:semibold truncate">${escapeHtml(rec.title)}</span>
                <span data-sf="text:xs text:muted truncate">${escapeHtml(rec.artist)}</span>
              </div>
            </div>
            <div data-sf="row center gap:1 shrink:0">
              <button type="button" data-queue-play="${pos}" data-sf="kissa-btn xs ghost">Play</button>
              <button type="button" data-queue-remove="${pos}" data-sf="kissa-btn xs ghost" aria-label="Remove ${escapeHtml(rec.title)} from queue">&times;</button>
            </div>
          </div>
        `;
      })
      .join('');
  };

  const selectRecordByIndex = (idx: number): void => {
    activeIndex = (idx + VINYL_CRATE.length) % VINYL_CRATE.length;
    activeTrackIdx = 0;
    elapsedSec = 0;
    isPlaying = true;
    renderNowSpinning();
    renderCrate();
  };

  // Transport events
  playBtn.addEventListener('click', () => {
    isPlaying = !isPlaying;
    if (!isPlaying) {
      vuSpring.set({ '$vu-l': -36, '$vu-r': -36 });
    }
    syncDeckState();
  });

  prevBtn.addEventListener('click', () => selectRecordByIndex(activeIndex - 1));
  nextBtn.addEventListener('click', () => {
    if (queueIds.length > 0) {
      const nextId = queueIds.shift()!;
      const nextIdx = VINYL_CRATE.findIndex((r) => r.id === nextId);
      renderQueue();
      if (nextIdx >= 0) {
        selectRecordByIndex(nextIdx);
        return;
      }
    }
    selectRecordByIndex(activeIndex + 1);
  });

  rpm33Btn.addEventListener('click', () => {
    isRpm45 = false;
    syncDeckState();
  });

  rpm45Btn.addEventListener('click', () => {
    isRpm45 = true;
    syncDeckState();
  });

  warmthInput.addEventListener('input', () => {
    warmthValEl.textContent = `${warmthInput.value}%`;
    sf.set(deckEl, { $warmth: (Number(warmthInput.value) / 100).toFixed(2) });
  });

  nowTracklistEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-track-idx]');
    if (!btn) return;
    activeTrackIdx = Number(btn.dataset.trackIdx) || 0;
    elapsedSec = 0;
    isPlaying = true;
    renderNowSpinning();
  });

  nowQueueBtn.addEventListener('click', () => {
    const current = VINYL_CRATE[activeIndex];
    queueIds.push(current.id);
    renderQueue();
  });

  filtersEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-genre]');
    if (!btn) return;
    activeGenre = (btn.dataset.genre as 'All' | VinylRecord['genre']) ?? 'All';
    renderFilters();
    renderCrate();
  });

  crateGridEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const enqueueBtn = target?.closest<HTMLButtonElement>('button[data-enqueue-id]');
    if (enqueueBtn?.dataset.enqueueId) {
      queueIds.push(enqueueBtn.dataset.enqueueId);
      renderQueue();
      return;
    }
    const spinTarget =
      target?.closest<HTMLElement>('[data-spin-id]') ??
      target?.closest<HTMLElement>('[data-record-id]');
    const id = spinTarget?.dataset.spinId ?? spinTarget?.dataset.recordId;
    if (!id) return;
    const idx = VINYL_CRATE.findIndex((r) => r.id === id);
    if (idx >= 0) selectRecordByIndex(idx);
  });

  pairingsGridEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-pairing-id]');
    if (!btn?.dataset.pairingId) return;
    if (selectedPairings.has(btn.dataset.pairingId)) {
      selectedPairings.delete(btn.dataset.pairingId);
    } else {
      selectedPairings.add(btn.dataset.pairingId);
    }
    renderPairings();
  });

  queueListEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    const playItem = target?.closest<HTMLButtonElement>('button[data-queue-play]');
    if (playItem?.dataset.queuePlay !== undefined) {
      const pos = Number(playItem.dataset.queuePlay);
      const [id] = queueIds.splice(pos, 1);
      renderQueue();
      const idx = VINYL_CRATE.findIndex((r) => r.id === id);
      if (idx >= 0) selectRecordByIndex(idx);
      return;
    }
    const removeItem = target?.closest<HTMLButtonElement>('button[data-queue-remove]');
    if (removeItem?.dataset.queueRemove !== undefined) {
      queueIds.splice(Number(removeItem.dataset.queueRemove), 1);
      renderQueue();
    }
  });

  // Theme & X-Ray toggles
  themeBtn.addEventListener('click', () => {
    const next = htmlEl.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    htmlEl.setAttribute('data-theme', next);
    themeBtn.textContent = next === 'dark' ? 'Night Room' : 'Washi Day';
    themeBtn.setAttribute(
      'aria-label',
      next === 'dark' ? 'Switch to Washi Day light mode' : 'Switch to Night Room dark mode'
    );
  });

  xrayBtn.addEventListener('click', () => {
    const next = htmlEl.getAttribute('data-xray') === 'on' ? 'off' : 'on';
    htmlEl.setAttribute('data-xray', next);
    xrayBtn.setAttribute('aria-pressed', String(next === 'on'));
    xrayBtn.setAttribute('data-sf', next === 'on' ? 'kissa-btn xs accent' : 'kissa-btn xs ghost');
    xrayBtn.textContent = next === 'on' ? 'X-Ray: ON' : 'X-Ray';
  });

  // Native <dialog> kissa.sf.css Source Inspector
  const lineCount = kissaSfRaw.trim().split('\n').length;
  const tplCount = (kissaSfRaw.match(/^@template\s+/gm) ?? []).length;
  const slotCount = (kissaSfRaw.match(/^\s*@slot\s+/gm) ?? []).length;
  sourceStatsEl.textContent = `${lineCount} lines · ${tplCount} @templates · ${slotCount} donut @slots · 0 utility class soup`;
  sourceCodeEl.innerHTML = highlightStarfallCode(kissaSfRaw);

  const openSourceDialog = () => {
    if (!sourceDialog.open) sourceDialog.showModal();
  };
  viewSourceBtn.addEventListener('click', openSourceDialog);
  calloutSourceBtn.addEventListener('click', openSourceDialog);
  closeSourceBtn.addEventListener('click', () => sourceDialog.close());
  sourceDialog.addEventListener('click', (e) => {
    if (e.target === sourceDialog) sourceDialog.close();
  });

  let copyTimer = 0;
  copySourceBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(kissaSfRaw);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    copySourceBtn.textContent = 'Copied!';
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copySourceBtn.textContent = 'Copy Source';
    }, 1800);
  });

  // Simulated playback clock & organic analog VU meter springs (paused cleanly when hidden)
  let lastVuBeat = 0;
  const tickPlayback = window.setInterval(() => {
    if (!isPlaying || document.hidden) return;
    const rec = VINYL_CRATE[activeIndex];
    const track = rec.tracks[activeTrackIdx];
    elapsedSec += isRpm45 ? 1.35 : 1;
    if (elapsedSec >= track.durationSec) {
      elapsedSec = 0;
      if (activeTrackIdx + 1 < rec.tracks.length) {
        activeTrackIdx++;
        renderNowSpinning();
      } else if (queueIds.length > 0) {
        const nextId = queueIds.shift()!;
        const nextIdx = VINYL_CRATE.findIndex((r) => r.id === nextId);
        renderQueue();
        selectRecordByIndex(nextIdx >= 0 ? nextIdx : activeIndex + 1);
      } else {
        selectRecordByIndex(activeIndex + 1);
      }
      return;
    }
    renderProgress();
  }, 1000);

  let vuRafId = 0;
  const tickVu = (now: number): void => {
    vuRafId = 0;
    if (reducedMotion || document.hidden) return;
    if (isPlaying && now - lastVuBeat >= 170) {
      lastVuBeat = now;
      const bias = Number(warmthInput.value) / 100;
      const groove = Math.sin(now * 0.0042) * 14 + Math.cos(now * 0.011) * 9;
      const leftDeg = Math.max(-34, Math.min(28, -8 + groove * bias + (Math.random() - 0.5) * 16));
      const rightDeg = Math.max(
        -34,
        Math.min(28, -6 + groove * bias * 0.92 + (Math.random() - 0.5) * 16)
      );
      vuSpring.set({ '$vu-l': leftDeg, '$vu-r': rightDeg });
    }
    vuRafId = window.requestAnimationFrame(tickVu);
  };

  const onVisibilityChange = (): void => {
    if (reducedMotion) return;
    if (document.hidden) {
      if (vuRafId) {
        window.cancelAnimationFrame(vuRafId);
        vuRafId = 0;
      }
    } else if (!vuRafId) {
      vuRafId = window.requestAnimationFrame(tickVu);
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  if (!reducedMotion && !document.hidden) {
    vuRafId = window.requestAnimationFrame(tickVu);
  }

  window.addEventListener('beforeunload', () => {
    window.clearInterval(tickPlayback);
    if (vuRafId) window.cancelAnimationFrame(vuRafId);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    vuSpring.destroy();
  });

  renderFilters();
  renderNowSpinning();
  renderCrate();
  renderPairings();
  renderQueue();
}

bootstrapKissa();

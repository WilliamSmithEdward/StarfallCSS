import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './nocturne.sf.css';
import nocturneSfRaw from './nocturne.sf.css?raw';

interface FilmFeature {
  id: 'metropolis' | 'casablanca' | 'jazz';
  title: string;
  short: string;
  time: string;
  format: string;
  meta: string;
  kicker: string;
  notes: string;
  posterSvg: string;
}

const FILMS: FilmFeature[] = [
  {
    id: 'metropolis',
    title: 'Metropolis (1927 · Live Score)',
    short: 'METROPOLIS',
    time: '20:30 · HALL I',
    format: '35MM NITRATE',
    meta: 'FRITZ LANG · 153 MIN · ORCHESTRA PIT LIVE',
    kicker: 'ACCOMPANIED BY 14-PIECE CHAMBER ENSEMBLE',
    notes:
      'Restored archival 35mm print projected at 24fps with live grand organ and brass fanfare in Hall I.',
    posterSvg: `
      <svg viewBox="0 0 92 112" width="92" height="112" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="2" y="2" width="88" height="108" fill="#091a16" stroke="#e8c36b" stroke-width="1.5"/>
        <rect x="6" y="6" width="80" height="100" stroke="rgba(232,195,107,0.4)" stroke-width="0.9"/>
        <path d="M46 16 L46 96 M20 96 L46 28 L72 96 M30 96 L46 52 L62 96" stroke="#e8c36b" stroke-width="1.3"/>
        <circle cx="46" cy="36" r="10" fill="rgba(94,226,192,0.22)" stroke="#5ee2c0" stroke-width="1.2"/>
        <text x="46" y="102" text-anchor="middle" fill="#e8c36b" font-family="Cinzel, serif" font-size="7" letter-spacing="1.2">1927</text>
      </svg>
    `,
  },
  {
    id: 'casablanca',
    title: 'Grand Hotel Midnight Gala',
    short: 'GRAND HOTEL',
    time: '22:15 · HALL II',
    format: '70MM RESTORED',
    meta: 'MIDNIGHT GALA · 112 MIN · BLACK TIE OPTIONAL',
    kicker: 'SILVER NITRATE REPERTORY RESTORATION',
    notes:
      'Double-projector carbon-arc presentation with velvet intermission promenade and cocktail service.',
    posterSvg: `
      <svg viewBox="0 0 92 112" width="92" height="112" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="2" y="2" width="88" height="108" fill="#180d14" stroke="#e8c36b" stroke-width="1.5"/>
        <path d="M16 94 V42 C16 24 30 14 46 14 C62 14 76 24 76 42 V94" stroke="#e8c36b" stroke-width="1.4"/>
        <path d="M26 94 V46 C26 32 35 24 46 24 C57 24 66 32 66 46 V94" stroke="#fb7185" stroke-width="1.1"/>
        <circle cx="46" cy="48" r="9" fill="rgba(232,195,107,0.28)" stroke="#e8c36b" stroke-width="1.2"/>
        <text x="46" y="102" text-anchor="middle" fill="#e8c36b" font-family="Cinzel, serif" font-size="7" letter-spacing="1.2">GALA</text>
      </svg>
    `,
  },
  {
    id: 'jazz',
    title: 'Harlem Nocturne Quartet',
    short: 'JAZZ QUARTET',
    time: '23:00 · SALON',
    format: 'LIVE STAGE',
    meta: 'LATE SET · 90 MIN · ACOUSTIC SALON',
    kicker: 'TENOR SAXOPHONE, UPRIGHT BASS & GRAND PIANO',
    notes: 'Candlelit late-night jazz residency staged beneath the gilded Art Deco acoustic dome.',
    posterSvg: `
      <svg viewBox="0 0 92 112" width="92" height="112" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="2" y="2" width="88" height="108" fill="#09191c" stroke="#e8c36b" stroke-width="1.5"/>
        <circle cx="46" cy="54" r="28" stroke="#e8c36b" stroke-width="1.3"/>
        <circle cx="46" cy="54" r="18" stroke="#5ee2c0" stroke-width="1.1" stroke-dasharray="3 3"/>
        <path d="M22 24 L46 54 L70 24 M22 84 L46 54 L70 84" stroke="rgba(232,195,107,0.5)" stroke-width="1"/>
        <circle cx="46" cy="54" r="5" fill="#e8c36b"/>
        <text x="46" y="102" text-anchor="middle" fill="#e8c36b" font-family="Cinzel, serif" font-size="7" letter-spacing="1.2">SALON</text>
      </svg>
    `,
  },
];

const SEAT_ROWS = ['A', 'B', 'C', 'D'];
const TAKEN_SEATS = new Set(['A2', 'A5', 'C3', 'C4']);

function bootstrapNocturne(): void {
  const bulbsTopEl = document.getElementById('noc-bulbs-top')!;
  const bulbsBottomEl = document.getElementById('noc-bulbs-bottom')!;
  const filmsEl = document.getElementById('noc-films')!;
  const filmMetaEl = document.getElementById('noc-film-meta')!;
  const filmTitleEl = document.getElementById('noc-film-title')!;
  const formatBadgeEl = document.getElementById('noc-format-badge')!;
  const posterSvgEl = document.getElementById('noc-poster-svg')!;
  const posterKickerEl = document.getElementById('noc-poster-kicker')!;
  const filmNotesEl = document.getElementById('noc-film-notes')!;
  const seatMapEl = document.getElementById('noc-seat-map')!;
  const stubFilmEl = document.getElementById('noc-stub-film')!;
  const stubTimeEl = document.getElementById('noc-stub-time')!;
  const stubSeatsEl = document.getElementById('noc-stub-seats')!;
  const stubTotalEl = document.getElementById('noc-stub-total')!;
  const champagneInput = document.getElementById('noc-champagne') as HTMLInputElement;
  const issueBtn = document.getElementById('noc-issue-btn') as HTMLButtonElement;
  const ticketDialog = document.getElementById('noc-ticket-dialog') as HTMLDialogElement;
  const ticketBodyEl = document.getElementById('noc-ticket-body')!;

  mountSubAppChrome({
    rawCss: nocturneSfRaw,
    themeBtn: document.getElementById('noc-theme-btn') as HTMLButtonElement,
    lightLabel: 'Gatsby Cream',
    darkLabel: 'Velvet Night',
    xrayBtn: document.getElementById('noc-xray-btn') as HTMLButtonElement,
    xrayIdleAttr: 'deco-btn xs ghost',
    xrayActiveAttr: 'deco-btn xs crimson',
    sourceDialog: document.getElementById('noc-source-dialog') as HTMLDialogElement,
    sourceOpenButtons: [
      document.getElementById('noc-view-source') as HTMLButtonElement | null,
      document.getElementById('noc-callout-source') as HTMLButtonElement | null,
    ],
    sourceCloseBtn: document.getElementById('noc-close-source') as HTMLButtonElement,
    sourceCopyBtn: document.getElementById('noc-copy-source') as HTMLButtonElement,
    sourceStatsEl: document.getElementById('noc-source-stats')!,
    sourceCodeEl: document.getElementById('noc-source-code')!,
  });

  const makeBulbRow = (offset: number) =>
    Array.from(
      { length: 14 },
      (_, idx) =>
        `<span data-sf="@bulb" style="animation-delay:${((idx + offset) % 4) * 280}ms;"></span>`
    ).join('');
  bulbsTopEl.innerHTML = makeBulbRow(0);
  bulbsBottomEl.innerHTML = makeBulbRow(2);

  let activeFilmId: FilmFeature['id'] = 'metropolis';
  const pickedSeats = new Set<string>(['B3', 'B4']);

  const calcTotal = () => {
    let sum = 0;
    for (const s of pickedSeats) {
      sum += s.startsWith('D') ? 32 : 24;
    }
    if (champagneInput.checked && pickedSeats.size > 0) sum += 18;
    return sum;
  };

  const renderSeatButton = (row: string, col: number): string => {
    const id = `${row}${col}`;
    const taken = TAKEN_SEATS.has(id);
    const picked = pickedSeats.has(id);
    const isLoge = row === 'D';
    return `
      <button
        type="button"
        data-seat="${id}"
        data-sf="${isLoge ? 'velvet-seat loge' : 'velvet-seat'}"
        aria-pressed="${picked}"
        ${taken ? 'disabled aria-label="Seat ' + id + ' unavailable"' : 'aria-label="Seat ' + id + (isLoge ? ' Gold Loge' : ' Orchestra') + '"'}
      >
        ${id}
      </button>
    `;
  };

  const renderAll = (): void => {
    const film = FILMS.find((f) => f.id === activeFilmId) ?? FILMS[0];
    filmMetaEl.textContent = film.meta;
    filmTitleEl.textContent = film.title;
    formatBadgeEl.textContent = film.format;
    posterSvgEl.innerHTML = film.posterSvg;
    posterKickerEl.textContent = film.kicker;
    filmNotesEl.textContent = film.notes;
    stubFilmEl.textContent = film.short;
    stubTimeEl.textContent = film.time;

    const sortedSeats = [...pickedSeats].sort();
    stubSeatsEl.textContent = sortedSeats.length > 0 ? sortedSeats.join(', ') : 'NONE';
    stubTotalEl.textContent = `$${calcTotal()}`;
    issueBtn.disabled = sortedSeats.length === 0;

    filmsEl.innerHTML = FILMS.map(
      (f) => `
        <button type="button" data-film="${f.id}" data-sf="deco-btn xs ghost" aria-pressed="${f.id === activeFilmId}">
          ${escapeHtml(f.short)}
        </button>
      `
    ).join('');

    seatMapEl.innerHTML = SEAT_ROWS.map((row) => {
      const isLogeRow = row === 'D';
      const rowTone = isLogeRow ? 'text:primary' : 'text:subtle';
      const leftWing = [1, 2, 3].map((c) => renderSeatButton(row, c)).join('');
      const rightWing = [4, 5, 6].map((c) => renderSeatButton(row, c)).join('');
      return `
        <div data-sf="row center gap:2 w:full">
          <span data-sf="w:5 text:xs mono font:bold ${rowTone}">${row}</span>
          <div data-sf="grid cols:3 gap:2 grow">${leftWing}</div>
          <span data-sf="w:5 text:center text:xs mono text:subtle" aria-hidden="true">${isLogeRow ? '★' : '·'}</span>
          <div data-sf="grid cols:3 gap:2 grow">${rightWing}</div>
        </div>
      `;
    }).join('');
  };

  filmsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-film]');
    if (!btn?.dataset.film) return;
    activeFilmId = btn.dataset.film as FilmFeature['id'];
    renderAll();
  });

  seatMapEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-seat]');
    if (!btn?.dataset.seat || btn.disabled) return;
    const id = btn.dataset.seat;
    if (pickedSeats.has(id)) pickedSeats.delete(id);
    else pickedSeats.add(id);
    renderAll();
  });

  champagneInput.addEventListener('change', renderAll);

  issueBtn.addEventListener('click', () => {
    const film = FILMS.find((f) => f.id === activeFilmId) ?? FILMS[0];
    const seats = [...pickedSeats].sort().join(', ');
    const extras = champagneInput.checked ? ' + Intermission Champagne Pair' : '';
    ticketBodyEl.innerHTML = `
      <div data-sf="row between center text:xs mono text:primary">
        <span>ADMIT ${pickedSeats.size} · NOCTURNE GRAND CINEMA</span>
        <span>STUB #1928-${String(pickedSeats.size * 107).padStart(4, '0')}</span>
      </div>
      <strong data-sf="deco-title | text:2xl text:fg">${escapeHtml(film.title)}</strong>
      <div data-sf="col gap:1.5 text:xs mono">
        <div data-sf="row between">
          <span data-sf="text:muted">SHOWTIME &amp; FORMAT</span>
          <span data-sf="text:fg">${escapeHtml(film.time)} · ${escapeHtml(film.format)}</span>
        </div>
        <div data-sf="row between">
          <span data-sf="text:muted">RESERVED SEATING</span>
          <strong data-sf="text:primary">${escapeHtml(seats)}${escapeHtml(extras)}</strong>
        </div>
      </div>
      <div data-sf="@tear-line">
        <span data-sf="text:subtle">RETAIN THIS PORTION FOR USHER</span>
        <strong data-sf="deco-title | text:xl text:primary">PAID $${calcTotal()}</strong>
      </div>
    `;
    if (!ticketDialog.open) ticketDialog.showModal();
  });

  document
    .getElementById('noc-ticket-close')
    ?.addEventListener('click', () => ticketDialog.close());
  document.getElementById('noc-ticket-ok')?.addEventListener('click', () => ticketDialog.close());
  ticketDialog.addEventListener('click', (e) => {
    if (e.target === ticketDialog) ticketDialog.close();
  });

  renderAll();
}

bootstrapNocturne();

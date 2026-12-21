import { escapeHtml } from '../../app/highlight.js';
import { mountSubAppChrome } from '../shared.js';
import './nocturne.sf.css';
import nocturneSfRaw from './nocturne.sf.css?raw';

const FILMS = [
  { id: 'metropolis', title: 'Metropolis (1927 · Live Score)', short: 'METROPOLIS', time: '20:30 · HALL I', format: '35MM NITRATE' },
  { id: 'casablanca', title: 'Grand Hotel Midnight Gala', short: 'GRAND HOTEL', time: '22:15 · HALL II', format: '70MM RESTORED' },
  { id: 'jazz', title: 'Harlem Nocturne Quartet', short: 'JAZZ QUARTET', time: '23:00 · SALON', format: 'LIVE STAGE' },
] as const;

const SEAT_ROWS = ['A', 'B', 'C', 'D'];
const TAKEN_SEATS = new Set(['A2', 'A5', 'C3', 'C4']);

function bootstrapNocturne(): void {
  const filmsEl = document.getElementById('noc-films')!;
  const filmTitleEl = document.getElementById('noc-film-title')!;
  const formatBadgeEl = document.getElementById('noc-format-badge')!;
  const seatMapEl = document.getElementById('noc-seat-map')!;
  const stubFilmEl = document.getElementById('noc-stub-film')!;
  const stubTimeEl = document.getElementById('noc-stub-time')!;
  const stubSeatsEl = document.getElementById('noc-stub-seats')!;
  const stubTotalEl = document.getElementById('noc-stub-total')!;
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

  let activeFilmId: (typeof FILMS)[number]['id'] = 'metropolis';
  const pickedSeats = new Set<string>(['B3', 'B4']);

  const calcTotal = () => {
    let sum = 0;
    for (const s of pickedSeats) {
      sum += s.startsWith('D') ? 32 : 24;
    }
    return sum;
  };

  const renderAll = (): void => {
    const film = FILMS.find((f) => f.id === activeFilmId) ?? FILMS[0];
    filmTitleEl.textContent = film.title;
    formatBadgeEl.textContent = film.format;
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

    const seatButtons: string[] = [];
    for (const row of SEAT_ROWS) {
      for (let col = 1; col <= 6; col++) {
        const id = `${row}${col}`;
        const taken = TAKEN_SEATS.has(id);
        const picked = pickedSeats.has(id);
        seatButtons.push(`
          <button
            type="button"
            data-seat="${id}"
            data-sf="velvet-seat"
            aria-pressed="${picked}"
            ${taken ? 'disabled aria-label="Seat ' + id + ' unavailable"' : 'aria-label="Seat ' + id + '"'}
          >
            ${id}
          </button>
        `);
      }
    }
    seatMapEl.innerHTML = seatButtons.join('');
  };

  filmsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-film]');
    if (!btn?.dataset.film) return;
    activeFilmId = btn.dataset.film as (typeof FILMS)[number]['id'];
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

  issueBtn.addEventListener('click', () => {
    const film = FILMS.find((f) => f.id === activeFilmId) ?? FILMS[0];
    const seats = [...pickedSeats].sort().join(', ');
    ticketBodyEl.textContent = `Admit ${pickedSeats.size} guest${pickedSeats.size === 1 ? '' : 's'} to ${film.title} (${film.time}, ${film.format}) — Seats ${seats} — Total Paid $${calcTotal()}.`;
    if (!ticketDialog.open) ticketDialog.showModal();
  });

  document.getElementById('noc-ticket-close')?.addEventListener('click', () => ticketDialog.close());
  document.getElementById('noc-ticket-ok')?.addEventListener('click', () => ticketDialog.close());
  ticketDialog.addEventListener('click', (e) => {
    if (e.target === ticketDialog) ticketDialog.close();
  });

  renderAll();
}

bootstrapNocturne();

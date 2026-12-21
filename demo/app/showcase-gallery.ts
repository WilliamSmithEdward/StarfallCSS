import { sf } from '../../src/helper/sf.js';
import { escapeHtml } from './highlight.js';

export interface ShowcaseSlideItem {
  id: string;
  indexLabel: string;
  name: string;
  category: string;
  headline: string;
  description: string;
  status: 'live' | 'soon';
  href?: string;
  ctaLabel: string;
  accent: string;
  glow: string;
  bg: string;
  backdropGradient: string;
  highlights: string[];
  artworkSvg: string;
}

const SLIDE_DURATION_MS = 5600;

export const SHOWCASE_SLIDES: ShowcaseSlideItem[] = [
  {
    id: 'kissa',
    indexLabel: '01',
    name: 'KISSA',
    category: 'Analog Vinyl & Hi-Fi Bar',
    headline: 'Warm walnut & washi listening room',
    description:
      'A tactile Japanese jazz kissa built from a single kissa.sf.css stylesheet: reactive @vars turntable deck, spring VU needles, donut-scoped vinyl sleeves, and instant Washi Day / Night Room switching.',
    status: 'live',
    href: './apps/kissa/index.html',
    ctaLabel: 'Launch KISSA App',
    accent: '#f08b57',
    glow: '#e5b25d',
    bg: '#140e0a',
    backdropGradient:
      'radial-gradient(ellipse 75% 80% at 84% 38%, rgba(240, 139, 87, 0.34), transparent 62%), radial-gradient(ellipse 55% 65% at 18% 84%, rgba(229, 178, 93, 0.22), transparent 66%), linear-gradient(135deg, #21150e 0%, #120c09 58%, #1d140f 100%)',
    highlights: ['1 .sf.css file', 'sf.spring() VU deck', 'Donut @slot crate', 'WCAG AA light/dark'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <rect x="14" y="14" width="212" height="212" rx="28" fill="#1b130e" stroke="rgba(229,178,93,0.34)" stroke-width="1.5"/>
        <circle cx="110" cy="124" r="76" fill="#0e0b09" stroke="rgba(240,139,87,0.35)" stroke-width="2"/>
        <circle cx="110" cy="124" r="62" stroke="rgba(255,244,228,0.12)" stroke-width="1"/>
        <circle cx="110" cy="124" r="49" stroke="rgba(255,244,228,0.1)" stroke-width="1"/>
        <circle cx="110" cy="124" r="37" stroke="rgba(255,244,228,0.1)" stroke-width="1"/>
        <circle cx="110" cy="124" r="26" fill="url(#kissaLabelGrad)" stroke="rgba(255,248,236,0.3)" stroke-width="1.2"/>
        <circle cx="110" cy="124" r="4.5" fill="#f3dec0"/>
        <circle cx="192" cy="54" r="16" fill="#2a1e16" stroke="#e5b25d" stroke-width="1.5"/>
        <path d="M192 54 L172 152 L156 168" stroke="#e5b25d" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <rect x="147" y="162" width="14" height="20" rx="3" transform="rotate(28 154 172)" fill="#2a1e16" stroke="#f08b57" stroke-width="1.2"/>
        <circle cx="38" cy="40" r="4.5" fill="#e5b25d"/>
        <defs>
          <radialGradient id="kissaLabelGrad" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stop-color="#f08b57"/>
            <stop offset="100%" stop-color="#8f3116"/>
          </radialGradient>
        </defs>
      </svg>
    `,
  },
  {
    id: 'verdant',
    indexLabel: '02',
    name: 'VERDANT',
    category: 'Botanical Conservatory & Telemetry',
    headline: 'Living glasshouse climate studio',
    description:
      'Sunlit moss surfaces, container-query plant care cards, fluid() editorial typography, and live humidity gauges powered by reactive @vars.',
    status: 'soon',
    ctaLabel: 'In Preparation',
    accent: '#4ade80',
    glow: '#a3e635',
    bg: '#0a1611',
    backdropGradient:
      'radial-gradient(ellipse 70% 75% at 80% 35%, rgba(74, 222, 128, 0.28), transparent 64%), radial-gradient(ellipse 50% 60% at 22% 85%, rgba(163, 230, 53, 0.16), transparent 66%), linear-gradient(135deg, #10241b 0%, #09130f 58%, #0e1e17 100%)',
    highlights: ['@cq-md cards', 'fluid() type', 'oklab botanical tints'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <path d="M44 214 V104 C44 58 78 24 120 24 C162 24 196 58 196 104 V214 Z" fill="rgba(16,38,28,0.8)" stroke="rgba(74,222,128,0.42)" stroke-width="1.5"/>
        <path d="M120 24 V214 M44 120 H196" stroke="rgba(74,222,128,0.18)" stroke-width="1"/>
        <path d="M120 184 C120 132 146 92 174 78 C166 126 146 160 120 184 Z" fill="rgba(74,222,128,0.28)" stroke="#4ade80" stroke-width="1.4"/>
        <path d="M120 184 C120 140 94 106 66 94 C76 138 96 164 120 184 Z" fill="rgba(163,230,53,0.22)" stroke="#a3e635" stroke-width="1.4"/>
      </svg>
    `,
  },
  {
    id: 'monolith',
    indexLabel: '03',
    name: 'MONOLITH',
    category: 'Swiss Architectural Archive',
    headline: 'Precision grid & brutalist index',
    description:
      'High-contrast editorial blueprints, zero-JS :has() filter matrices, tabular coordinates, and razor-sharp @layer sf.overrides geometry.',
    status: 'soon',
    ctaLabel: 'In Preparation',
    accent: '#fb7185',
    glow: '#f43f5e',
    bg: '#121215',
    backdropGradient:
      'radial-gradient(ellipse 65% 75% at 84% 28%, rgba(244, 63, 94, 0.28), transparent 62%), linear-gradient(135deg, #1b1b20 0%, #0f0f12 60%, #17171c 100%)',
    highlights: [':has() filter grid', 'tabular-nums', 'sf.overrides'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <rect x="24" y="24" width="192" height="192" stroke="rgba(255,255,255,0.2)" stroke-width="1.2"/>
        <line x1="24" y1="88" x2="216" y2="88" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
        <line x1="24" y1="152" x2="216" y2="152" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
        <line x1="88" y1="24" x2="88" y2="216" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
        <line x1="152" y1="24" x2="152" y2="216" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
        <rect x="88" y="88" width="64" height="64" fill="rgba(244,63,94,0.32)" stroke="#fb7185" stroke-width="1.5"/>
        <circle cx="152" cy="88" r="24" stroke="#f43f5e" stroke-width="1.5"/>
      </svg>
    `,
  },
  {
    id: 'solarium',
    indexLabel: '04',
    name: 'SOLARIUM',
    category: 'Mediterranean Boutique Resort',
    headline: 'Aegean limestone & sunset booking',
    description:
      'Sun-drenched hospitality suite cards, oklab mix() horizon gradients, and native <dialog> reservations with zero external UI libraries.',
    status: 'soon',
    ctaLabel: 'In Preparation',
    accent: '#38bdf8',
    glow: '#fbbf24',
    bg: '#0c1524',
    backdropGradient:
      'radial-gradient(ellipse 75% 75% at 80% 30%, rgba(56, 189, 248, 0.3), transparent 62%), radial-gradient(ellipse 55% 60% at 24% 85%, rgba(251, 191, 36, 0.2), transparent 65%), linear-gradient(135deg, #13233b 0%, #0b1322 58%, #101d33 100%)',
    highlights: ['oklab mix() sun', 'native ui-dialog', 'suite @templates'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <circle cx="154" cy="78" r="34" fill="rgba(251,191,36,0.28)" stroke="#fbbf24" stroke-width="1.5"/>
        <path d="M36 208 V118 C36 74 74 44 120 44 C166 44 204 74 204 118 V208" stroke="rgba(56,189,248,0.45)" stroke-width="1.5"/>
        <path d="M24 166 Q72 152 120 166 T216 166" stroke="#38bdf8" stroke-width="1.6"/>
        <path d="M24 188 Q72 174 120 188 T216 188" stroke="rgba(56,189,248,0.48)" stroke-width="1.3"/>
      </svg>
    `,
  },
  {
    id: 'orbital',
    indexLabel: '05',
    name: 'ORBITAL',
    category: 'Mission Control Avionics HUD',
    headline: '120fps telemetry & trajectory deck',
    description:
      'High-density avionics consoles using sf.pointer() HUD tilt, sf.state() reactive proxies, and @state busy hardware lockouts.',
    status: 'soon',
    ctaLabel: 'In Preparation',
    accent: '#22d3ee',
    glow: '#818cf8',
    bg: '#070f1a',
    backdropGradient:
      'radial-gradient(ellipse 72% 72% at 82% 40%, rgba(34, 211, 238, 0.28), transparent 62%), radial-gradient(ellipse 55% 60% at 20% 82%, rgba(129, 140, 248, 0.22), transparent 64%), linear-gradient(135deg, #0d1a2e 0%, #060b14 58%, #0a1426 100%)',
    highlights: ['sf.pointer() HUD', 'sf.state() proxy', '@state busy'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <circle cx="120" cy="120" r="84" stroke="rgba(34,211,238,0.26)" stroke-width="1.2" stroke-dasharray="4 6"/>
        <circle cx="120" cy="120" r="56" stroke="rgba(129,140,248,0.34)" stroke-width="1.2"/>
        <ellipse cx="120" cy="120" rx="92" ry="34" transform="rotate(-24 120 120)" stroke="#22d3ee" stroke-width="1.5"/>
        <circle cx="182" cy="86" r="6" fill="#22d3ee"/>
        <circle cx="120" cy="120" r="14" fill="rgba(129,140,248,0.28)" stroke="#818cf8" stroke-width="1.5"/>
      </svg>
    `,
  },
];

export interface ShowcaseGalleryController {
  destroy(): void;
}

export function mountShowcaseGallery(container: HTMLElement): ShowcaseGalleryController {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let activeIndex = 0;
  let isPaused = reducedMotion;
  let isPointerInside = false;
  let isFocusInside = false;
  let elapsedMs = 0;
  let lastTickAt = 0;
  let rafId = 0;

  container.innerHTML = `
    <div data-sf="col gap:4 w:full">
      <!-- Showcase Header & Transport Bar -->
      <div data-sf="row wrap between items:end gap:3">
        <div data-sf="col gap:1">
          <div data-sf="row wrap center gap:2">
            <span data-sf="badge primary | mono">LIVE SUB-APP SHOWCASE</span>
            <span data-sf="text:xs text:muted">Explore full themed apps styled cleanly with StarfallCSS</span>
          </div>
          <h2 data-sf="m:0 text:2xl @md:text:3xl font:extrabold tracking:tight">
            One attribute. Infinite design systems.
          </h2>
        </div>

        <div data-sf="row center gap:2">
          <span id="sc-counter" data-sf="px:2.5 py:1 radius:lg bg:surface/85 border text:xs mono text:muted tabular-nums">01 / 05</span>
          <button
            id="sc-prev"
            type="button"
            data-sf="btn xs | bg:surface/90 border:border-strong"
            aria-label="Previous theme slide"
          >
            &larr;
          </button>
          <button
            id="sc-toggle-play"
            type="button"
            data-sf="btn xs | bg:surface/90 border:border-strong mono"
            aria-pressed="${isPaused}"
            aria-label="${isPaused ? 'Resume slideshow auto-advance' : 'Pause slideshow auto-advance'}"
          >
            ${isPaused ? 'Play' : 'Pause'}
          </button>
          <button
            id="sc-next"
            type="button"
            data-sf="btn xs | bg:surface/90 border:border-strong"
            aria-label="Next theme slide"
          >
            &rarr;
          </button>
        </div>
      </div>

      <!-- High-FPS Looping Accordion Slideshow Track -->
      <div
        id="sc-track"
        data-sf="showcase-track"
        role="region"
        aria-roledescription="carousel"
        aria-label="StarfallCSS themed sub-application gallery"
      >
        ${SHOWCASE_SLIDES.map((slide, idx) => {
          const isLive = slide.status === 'live';
          const slideStyle = `--sf-slide-bg:${slide.bg};--sf-slide-accent:${slide.accent};--sf-slide-glow:${slide.glow};--sf-progress:0;`;
          return `
            <article
              data-slide-idx="${idx}"
              data-sf="showcase-slide ${idx === 0 ? 'active' : ''}"
              style="${slideStyle}"
              tabindex="0"
              aria-label="${escapeHtml(`${slide.indexLabel} ${slide.name} — ${slide.category}`)}"
            >
              <div data-sf="@backdrop" style="background:${slide.backdropGradient}" aria-hidden="true"></div>
              <div data-sf="@scrim" aria-hidden="true"></div>

              <!-- Collapsed Vertical Spine (Desktop) / Horizontal Ribbon (Mobile) -->
              <div data-sf="@spine" aria-hidden="true">
                <span data-sf="text:xs mono font:bold text:#cbd5e1">${slide.indexLabel}</span>
                <span data-sf="@spine-title">${escapeHtml(slide.name)}</span>
                <span
                  data-sf="circle shrink:0"
                  style="width:8px;height:8px;background:${isLive ? slide.accent : 'rgba(255,255,255,0.28)'};box-shadow:${isLive ? `0 0 10px ${slide.accent}` : 'none'};"
                ></span>
              </div>

              <!-- Bespoke Theme Preview Artwork -->
              <div data-sf="@preview-art">${slide.artworkSvg}</div>

              <!-- Expanded Foreground Stage (Fixed desktop inner min-width prevents text reflow!) -->
              <div data-sf="@stage">
                <div data-sf="row wrap between center gap:2">
                  <div data-sf="row center gap:2">
                    <span data-sf="text:xs mono font:bold text:#e2e8f0">${slide.indexLabel}</span>
                    <span
                      data-sf="px:2.5 py:0.5 pill text:xs mono font:semibold"
                      style="background:${isLive ? `${slide.accent}2e` : 'rgba(255,255,255,0.08)'};color:${isLive ? slide.accent : '#cbd5e1'};border:1px solid ${isLive ? `${slide.accent}7a` : 'rgba(255,255,255,0.16)'};"
                    >
                      ${isLive ? 'LIVE SUB-APP' : 'COMING SOON'}
                    </span>
                  </div>
                  <span data-sf="text:xs mono text:#cbd5e1 hidden @sm:inline">${escapeHtml(slide.category)}</span>
                </div>

                <div data-sf="col gap:2.5 max-w:lg">
                  <div data-sf="col gap:1">
                    <span data-sf="text:xs mono uppercase tracking:wider" style="color:${slide.accent}">${escapeHtml(slide.name)}</span>
                    <h3 data-sf="m:0 text:2xl @md:text:3xl font:extrabold tracking:tight leading:tight text:#f8fafc balance">
                      ${escapeHtml(slide.headline)}
                    </h3>
                  </div>
                  <p data-sf="m:0 text:xs @md:text:sm text:#cbd5e1 leading:relaxed">
                    ${escapeHtml(slide.description)}
                  </p>
                  <div data-sf="row wrap gap:1.5 pt:1">
                    ${slide.highlights
                      .map(
                        (tag) =>
                          `<span data-sf="px:2.5 py:0.5 radius:md text:xs mono text:#e2e8f0" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.14);">${escapeHtml(tag)}</span>`
                      )
                      .join('')}
                  </div>
                </div>

                <div data-sf="row wrap center gap:3 pt:1">
                  ${
                    isLive && slide.href
                      ? `<a
                          href="${slide.href}"
                          data-sf="btn sm | font:bold no-underline hover:lift"
                          style="background:${slide.accent};color:#160d08;border-color:${slide.accent};box-shadow:0 10px 26px -8px ${slide.accent}88;"
                        >${escapeHtml(slide.ctaLabel)} &rarr;</a>
                        <span data-sf="text:xs mono text:#cbd5e1">Standalone route &middot; Zero class soup</span>`
                      : `<span
                          data-sf="inline-row center gap:1.5 px:3.5 py:2 radius:lg text:xs mono font:semibold text:#cbd5e1"
                          style="background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.16);"
                        >${escapeHtml(slide.ctaLabel)}</span>`
                  }
                </div>
              </div>

              <!-- GPU-Composited Auto-Loop Progress Rail -->
              <div data-sf="@progress-track" aria-hidden="true">
                <div data-sf="@progress-bar"></div>
              </div>
            </article>
          `;
        }).join('')}
      </div>

      <!-- Compact Slide Scrubber Pills -->
      <div id="sc-dots" data-sf="row wrap middle gap:1.5" role="group" aria-label="Choose showcase theme">
        ${SHOWCASE_SLIDES.map(
          (slide, idx) => `
            <button
              type="button"
              data-sc-dot="${idx}"
              data-sf="tab-pill | mono bg:surface/70 border:border/70"
              aria-pressed="${idx === 0}"
            >
              <span>${slide.indexLabel}</span>
              <span>${escapeHtml(slide.name)}</span>
              ${slide.status === 'live' ? `<span data-sf="circle" style="width:6px;height:6px;background:${slide.accent};"></span>` : ''}
            </button>
          `
        ).join('')}
      </div>
    </div>
  `;

  const trackEl = container.querySelector<HTMLElement>('#sc-track')!;
  const counterEl = container.querySelector<HTMLElement>('#sc-counter')!;
  const prevBtn = container.querySelector<HTMLButtonElement>('#sc-prev')!;
  const nextBtn = container.querySelector<HTMLButtonElement>('#sc-next')!;
  const playBtn = container.querySelector<HTMLButtonElement>('#sc-toggle-play')!;
  const dotsEl = container.querySelector<HTMLElement>('#sc-dots')!;

  const slideEls = Array.from(trackEl.querySelectorAll<HTMLElement>('article[data-slide-idx]'));
  const dotEls = Array.from(dotsEl.querySelectorAll<HTMLButtonElement>('button[data-sc-dot]'));

  const setActiveSlide = (nextIdx: number): void => {
    const normalized = (nextIdx + SHOWCASE_SLIDES.length) % SHOWCASE_SLIDES.length;
    activeIndex = normalized;
    elapsedMs = 0;

    slideEls.forEach((el, idx) => {
      const active = idx === activeIndex;
      sf.set(el, { active });
      el.style.setProperty('--sf-progress', '0');
    });

    dotEls.forEach((btn, idx) => {
      btn.setAttribute('aria-pressed', String(idx === activeIndex));
    });

    counterEl.textContent = `${SHOWCASE_SLIDES[activeIndex].indexLabel} / 0${SHOWCASE_SLIDES.length}`;
  };

  const syncPlayButton = (): void => {
    playBtn.setAttribute('aria-pressed', String(isPaused));
    playBtn.textContent = isPaused ? 'Play' : 'Pause';
    playBtn.setAttribute(
      'aria-label',
      isPaused ? 'Resume slideshow auto-advance' : 'Pause slideshow auto-advance'
    );
  };

  const stepLoop = (now: number): void => {
    rafId = 0;
    if (document.hidden) return;
    const dt = lastTickAt > 0 ? Math.min(80, now - lastTickAt) : 0;
    lastTickAt = now;

    if (!isPaused && !isPointerInside && !isFocusInside) {
      elapsedMs += dt;
      const ratio = Math.min(1, elapsedMs / SLIDE_DURATION_MS);
      slideEls[activeIndex]?.style.setProperty('--sf-progress', ratio.toFixed(4));
      if (elapsedMs >= SLIDE_DURATION_MS) {
        setActiveSlide(activeIndex + 1);
      }
    }

    rafId = window.requestAnimationFrame(stepLoop);
  };

  const startLoop = (): void => {
    if (reducedMotion || rafId || document.hidden) return;
    lastTickAt = 0;
    rafId = window.requestAnimationFrame(stepLoop);
  };

  const stopLoop = (): void => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  // Click a collapsed slide to smoothly expand it
  trackEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('a, button')) return;
    const slideEl = target?.closest<HTMLElement>('article[data-slide-idx]');
    if (!slideEl) return;
    const idx = Number(slideEl.dataset.slideIdx);
    if (idx !== activeIndex) {
      setActiveSlide(idx);
    }
  });

  // Keyboard navigation across slides
  trackEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveSlide(activeIndex + 1);
      slideEls[activeIndex]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveSlide(activeIndex - 1);
      slideEls[activeIndex]?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') {
      const slideEl = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        'article[data-slide-idx]'
      );
      if (!slideEl || (e.target as HTMLElement).tagName === 'A') return;
      e.preventDefault();
      const idx = Number(slideEl.dataset.slideIdx);
      if (idx !== activeIndex) {
        setActiveSlide(idx);
      } else {
        const href = SHOWCASE_SLIDES[idx]?.href;
        if (href) window.location.href = href;
      }
    }
  });

  prevBtn.addEventListener('click', () => setActiveSlide(activeIndex - 1));
  nextBtn.addEventListener('click', () => setActiveSlide(activeIndex + 1));
  playBtn.addEventListener('click', () => {
    isPaused = !isPaused;
    syncPlayButton();
    if (!isPaused && !reducedMotion) startLoop();
  });

  dotsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-sc-dot]');
    if (!btn) return;
    setActiveSlide(Number(btn.dataset.scDot));
  });

  const onMouseEnter = () => {
    isPointerInside = true;
  };
  const onMouseLeave = () => {
    isPointerInside = false;
    lastTickAt = 0;
  };
  const onFocusIn = () => {
    isFocusInside = true;
  };
  const onFocusOut = () => {
    isFocusInside = container.contains(document.activeElement);
    lastTickAt = 0;
  };
  const onVisibilityChange = () => {
    if (document.hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  };

  trackEl.addEventListener('mouseenter', onMouseEnter);
  trackEl.addEventListener('mouseleave', onMouseLeave);
  container.addEventListener('focusin', onFocusIn);
  container.addEventListener('focusout', onFocusOut);
  document.addEventListener('visibilitychange', onVisibilityChange);

  startLoop();

  return {
    destroy() {
      stopLoop();
      trackEl.removeEventListener('mouseenter', onMouseEnter);
      trackEl.removeEventListener('mouseleave', onMouseLeave);
      container.removeEventListener('focusin', onFocusIn);
      container.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

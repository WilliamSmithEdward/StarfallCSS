import { sf } from '../../src/helper/sf.js';
import { escapeHtml } from './highlight.js';

export interface ShowcaseSlideItem {
  id: string;
  indexLabel: string;
  name: string;
  category: string;
  headline: string;
  description: string;
  href: string;
  ctaLabel: string;
  accent: string;
  glow: string;
  bg: string;
  backdropGradient: string;
  highlights: string[];
  artworkSvg: string;
}

const SLIDE_DURATION_MS = 7000;

export const SHOWCASE_SLIDES: ShowcaseSlideItem[] = [
  {
    id: 'kissa',
    indexLabel: '01',
    name: 'KISSA',
    category: 'Kyoto Print Vinyl & Hi-Fi Bar',
    headline: 'Daylight washi print & turntable deck',
    description:
      'A sunlit Kyoto jazz kissa styled like an archival print magazine: hairline ink rules, walnut turntable plinth, spring VU needles, and Japanese obi-strip record sleeves.',
    href: './apps/kissa/index.html',
    ctaLabel: 'Launch KISSA',
    accent: '#f08b57',
    glow: '#e5b25d',
    bg: '#140e0a',
    backdropGradient:
      'radial-gradient(ellipse 75% 80% at 84% 38%, rgba(240, 139, 87, 0.34), transparent 62%), radial-gradient(ellipse 55% 65% at 18% 84%, rgba(229, 178, 93, 0.22), transparent 66%), linear-gradient(135deg, #21150e 0%, #120c09 58%, #1d140f 100%)',
    highlights: ['Washi print light default', 'sf.spring() VU deck', 'Obi-strip @slots'],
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
    category: 'Botanical Conservatory & Greenhouse',
    headline: 'Organic sidebar rail & arched glass domes',
    description:
      'A sunlit botanical conservatory with a persistent left climate rail, Roman-arch specimen silhouettes, reactive skylight louvers, and zero-JS :has(:checked) care logs.',
    href: './apps/verdant/index.html',
    ctaLabel: 'Launch VERDANT',
    accent: '#4ade80',
    glow: '#a3e635',
    bg: '#0a1611',
    backdropGradient:
      'radial-gradient(ellipse 70% 75% at 80% 35%, rgba(74, 222, 128, 0.28), transparent 64%), radial-gradient(ellipse 50% 60% at 22% 85%, rgba(163, 230, 53, 0.16), transparent 66%), linear-gradient(135deg, #10241b 0%, #09130f 58%, #0e1e17 100%)',
    highlights: ['Left sidebar layout', 'Roman-arch frames', '@state has-checked'],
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
    category: 'Swiss Brutalist Architectural Archive',
    headline: '0px corners, stark rules & elevation plates',
    description:
      'Zero frosted glass, zero rounded cards: a full-bleed Swiss International architectural monograph with exposed 2px grid lines, hard offset shadows, and live blueprint cuts.',
    href: './apps/monolith/index.html',
    ctaLabel: 'Launch MONOLITH',
    accent: '#fb7185',
    glow: '#f43f5e',
    bg: '#121215',
    backdropGradient:
      'radial-gradient(ellipse 65% 75% at 84% 28%, rgba(244, 63, 94, 0.28), transparent 62%), linear-gradient(135deg, #1b1b20 0%, #0f0f12 60%, #17171c 100%)',
    highlights: ['0px brutalist grid', 'Blueprint @variants', 'Tabular Swiss index'],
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
    category: 'Aegean Limestone Resort & Thermal Spa',
    headline: 'Panoramic coastal sanctuary & live folio',
    description:
      'Sun-drenched Mediterranean hospitality with a full-bleed Aegean masthead, floating stay rate configurator, wide cliffside suite spreads, and native <dialog> booking.',
    href: './apps/solarium/index.html',
    ctaLabel: 'Launch SOLARIUM',
    accent: '#38bdf8',
    glow: '#fbbf24',
    bg: '#0c1524',
    backdropGradient:
      'radial-gradient(ellipse 75% 75% at 80% 30%, rgba(56, 189, 248, 0.3), transparent 62%), radial-gradient(ellipse 55% 60% at 24% 85%, rgba(251, 191, 36, 0.2), transparent 65%), linear-gradient(135deg, #13233b 0%, #0b1322 58%, #101d33 100%)',
    highlights: ['Panoramic hero', 'Live suite folio', 'Native ui-dialog'],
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
    category: 'Deep-Space Mission Control HUD',
    headline: 'Chamfered cockpit console & RCS telemetry',
    description:
      'A dense 3-column aerospace command deck featuring chamfered HUD brackets, a live sf.spring() artificial-horizon navball, AP/PE orbital radar with Time Warp, and armed @state busy thruster lockouts.',
    href: './apps/orbital/index.html',
    ctaLabel: 'Launch ORBITAL',
    accent: '#22d3ee',
    glow: '#34d399',
    bg: '#070f1a',
    backdropGradient:
      'radial-gradient(ellipse 72% 72% at 82% 40%, rgba(34, 211, 238, 0.28), transparent 62%), radial-gradient(ellipse 55% 60% at 20% 82%, rgba(52, 211, 153, 0.2), transparent 64%), linear-gradient(135deg, #0d1a2e 0%, #060b14 58%, #0a1426 100%)',
    highlights: ['Spring navball HUD', 'Time Warp & AP/PE radar', '@state busy ignition'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <circle cx="120" cy="120" r="84" stroke="rgba(34,211,238,0.26)" stroke-width="1.2" stroke-dasharray="4 6"/>
        <circle cx="120" cy="120" r="56" stroke="rgba(52,211,153,0.34)" stroke-width="1.2"/>
        <ellipse cx="120" cy="120" rx="92" ry="34" transform="rotate(-24 120 120)" stroke="#22d3ee" stroke-width="1.5"/>
        <circle cx="182" cy="86" r="6" fill="#34d399"/>
        <circle cx="120" cy="120" r="14" fill="rgba(52,211,153,0.24)" stroke="#34d399" stroke-width="1.5"/>
      </svg>
    `,
  },
  {
    id: 'chrono',
    indexLabel: '06',
    name: 'CHRONO',
    category: 'Geneva Haute Horlogerie',
    headline: 'Obsidian velvet & champagne tourbillon',
    description:
      'A Geneva watchmaker vitrine with faceted Dauphine hands, clickable fluted winding crown, 4 live mechanical dial complications (tourbillon, moonphase, split-seconds, worldtimer), and a 3D sapphire caseback flip.',
    href: './apps/chrono/index.html',
    ctaLabel: 'Launch CHRONO',
    accent: '#e2be74',
    glow: '#7db4ff',
    bg: '#0c0b09',
    backdropGradient:
      'radial-gradient(ellipse 72% 72% at 80% 35%, rgba(226, 190, 116, 0.28), transparent 62%), radial-gradient(ellipse 55% 60% at 22% 84%, rgba(125, 180, 255, 0.18), transparent 64%), linear-gradient(135deg, #1b1712 0%, #0a0908 58%, #15120e 100%)',
    highlights: ['4 live dial complications', '3D sapphire caseback', 'Clickable fluted crown'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <circle cx="120" cy="120" r="88" stroke="#e2be74" stroke-width="2" stroke-opacity="0.72"/>
        <circle cx="120" cy="120" r="74" stroke="rgba(226,190,116,0.28)" stroke-width="1" stroke-dasharray="2 8"/>
        <line x1="120" y1="120" x2="120" y2="56" stroke="#f8e6ba" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="120" y1="120" x2="164" y2="104" stroke="#e2be74" stroke-width="2.6" stroke-linecap="round"/>
        <line x1="120" y1="120" x2="152" y2="162" stroke="#7db4ff" stroke-width="1.4" stroke-linecap="round"/>
        <circle cx="120" cy="158" r="20" stroke="#e2be74" stroke-width="1.2" stroke-dasharray="3 4"/>
        <circle cx="120" cy="120" r="5" fill="#f8e6ba"/>
      </svg>
    `,
  },
  {
    id: 'synth',
    indexLabel: '07',
    name: 'SYNTH',
    category: '1984 Braun Modular Rack',
    headline: 'Chalk aluminum & 16-step hardware synth',
    description:
      'Dieter Rams chalk-aluminum rack with machined rotary knobs, Braun speaker grille, Web Audio VCO/VCF + tape echo, 4 factory patches, 16-step LED sequencer, and a playable 1-octave keybed.',
    href: './apps/synth/index.html',
    ctaLabel: 'Launch SYNTH',
    accent: '#ff7e42',
    glow: '#5cd3e8',
    bg: '#141619',
    backdropGradient:
      'radial-gradient(ellipse 72% 72% at 82% 36%, rgba(255, 126, 66, 0.3), transparent 62%), radial-gradient(ellipse 55% 60% at 22% 84%, rgba(92, 211, 232, 0.2), transparent 64%), linear-gradient(135deg, #212429 0%, #111214 58%, #1a1c20 100%)',
    highlights: ['Playable keybed + echo', 'Rotary @vars knobs', '16-step LED sequencer'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <rect x="24" y="34" width="192" height="172" rx="14" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.2)" stroke-width="1.5"/>
        <path d="M40 96 Q64 56 88 96 T136 96 T184 96 T200 96" stroke="#ff7e42" stroke-width="2.2" stroke-linecap="round"/>
        <rect x="40" y="138" width="28" height="44" rx="5" fill="rgba(255,126,66,0.34)" stroke="#ff7e42" stroke-width="1.4"/>
        <rect x="78" y="138" width="28" height="44" rx="5" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
        <rect x="116" y="138" width="28" height="44" rx="5" fill="rgba(92,211,232,0.26)" stroke="#5cd3e8" stroke-width="1.4"/>
        <rect x="154" y="138" width="28" height="44" rx="5" stroke="rgba(255,255,255,0.22)" stroke-width="1.2"/>
      </svg>
    `,
  },
  {
    id: 'press',
    indexLabel: '08',
    name: 'PRESS',
    category: 'Broadsheet Literary Gazette',
    headline: 'Double-rule newsprint & drop-cap press',
    description:
      'An authentic warm newsprint front page with flanking weather ear boxes, bespoke woodcut illustration plates, 2-column broadsheet typesetting, drop-caps, and archival ink-stamped folio clippings.',
    href: './apps/press/index.html',
    ctaLabel: 'Launch PRESS',
    accent: '#f87171',
    glow: '#e2d4be',
    bg: '#161412',
    backdropGradient:
      'radial-gradient(ellipse 70% 72% at 80% 34%, rgba(248, 113, 113, 0.24), transparent 62%), radial-gradient(ellipse 55% 60% at 22% 84%, rgba(226, 212, 190, 0.16), transparent 64%), linear-gradient(135deg, #211e1a 0%, #121110 58%, #1a1714 100%)',
    highlights: ['2-col broadsheet print', 'Woodcut engraving plates', 'Ink-stamped clippings'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <rect x="30" y="28" width="180" height="184" stroke="rgba(240,235,225,0.34)" stroke-width="1.5"/>
        <line x1="46" y1="54" x2="194" y2="54" stroke="#f87171" stroke-width="2.5"/>
        <line x1="46" y1="60" x2="194" y2="60" stroke="rgba(240,235,225,0.45)" stroke-width="1"/>
        <rect x="46" y="76" width="38" height="44" fill="rgba(248,113,113,0.28)" stroke="#f87171" stroke-width="1.2"/>
        <path d="M96 84 H192 M96 98 H192 M96 112 H178 M46 138 H192 M46 154 H192 M46 170 H164" stroke="rgba(240,235,225,0.48)" stroke-width="1.6"/>
      </svg>
    `,
  },
  {
    id: 'nocturne',
    indexLabel: '09',
    name: 'NOCTURNE',
    category: '1928 Art Deco Grand Cinema',
    headline: 'Emerald velvet & gilt auditorium box office',
    description:
      'Gatsby-era cinema marquee with illuminated chasing bulbs, Art Deco feature posters, center-aisle Orchestra & Gold Loge seating, champagne pairing, and embossed Admit-One ticket stubs.',
    href: './apps/nocturne/index.html',
    ctaLabel: 'Launch NOCTURNE',
    accent: '#e8c36b',
    glow: '#5ee2c0',
    bg: '#081512',
    backdropGradient:
      'radial-gradient(ellipse 72% 72% at 80% 34%, rgba(232, 195, 107, 0.28), transparent 62%), radial-gradient(ellipse 55% 60% at 22% 84%, rgba(94, 226, 192, 0.18), transparent 64%), linear-gradient(135deg, #102823 0%, #071311 58%, #0d201c 100%)',
    highlights: ['Illuminated Deco marquee', 'Gold Loge & center aisle', 'Embossed ticket stub'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <rect x="28" y="28" width="184" height="184" stroke="#e8c36b" stroke-width="1.8"/>
        <rect x="38" y="38" width="164" height="164" stroke="rgba(232,195,107,0.45)" stroke-width="1"/>
        <path d="M56 176 L120 56 L184 176" stroke="#e8c36b" stroke-width="1.6"/>
        <path d="M78 176 L120 96 L162 176" stroke="#5ee2c0" stroke-width="1.3"/>
        <circle cx="120" cy="146" r="14" fill="rgba(232,195,107,0.28)" stroke="#e8c36b" stroke-width="1.4"/>
      </svg>
    `,
  },
  {
    id: 'glacier',
    indexLabel: '10',
    name: 'GLACIER',
    category: 'Nordic Alpine Cartography',
    headline: 'Arctic ice contours & expedition telemetry',
    description:
      'Scandinavian field-atlas instrument featuring interactive route checkpoints along contour elevation profiles, a spring-physics wind-vector compass rose, polar weather windows, and beacon safety guards.',
    href: './apps/glacier/index.html',
    ctaLabel: 'Launch GLACIER',
    accent: '#67c3ff',
    glow: '#ff8566',
    bg: '#08131d',
    backdropGradient:
      'radial-gradient(ellipse 72% 72% at 80% 34%, rgba(103, 195, 255, 0.28), transparent 62%), radial-gradient(ellipse 55% 60% at 22% 84%, rgba(255, 133, 102, 0.22), transparent 64%), linear-gradient(135deg, #102538 0%, #07111a 58%, #0d1f2e 100%)',
    highlights: ['Interactive waypoints', 'Spring wind compass', 'Polar daylight window'],
    artworkSvg: `
      <svg viewBox="0 0 240 240" fill="none" xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">
        <path d="M24 182 L76 112 L114 134 L154 62 L216 182 Z" fill="rgba(103,195,255,0.16)" stroke="#67c3ff" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M132 104 L154 62 L176 104 L162 96 L154 106 L144 96 Z" fill="rgba(255,255,255,0.3)"/>
        <circle cx="154" cy="62" r="6" fill="#ff8566"/>
        <circle cx="154" cy="62" r="13" stroke="rgba(255,133,102,0.5)" stroke-width="1.4"/>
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
  let elapsedMs = 0;
  let lastTickAt = 0;
  let rafId = 0;

  container.innerHTML = `
    <div data-sf="col gap:4 w:full">
      <!-- Showcase Header & Transport Bar -->
      <div data-sf="row wrap between items:end gap:3">
        <div data-sf="col gap:1.5 max-w:2xl">
          <h2 data-sf="m:0 text:2xl @md:text:3xl font:extrabold tracking:tight">
            One attribute. Infinite design systems.
          </h2>
          <p data-sf="m:0 text:sm text:muted leading:relaxed">
            Ten radically different live sub-apps built cleanly with StarfallCSS.
          </p>
        </div>

        <div data-sf="row center gap:2">
          <span id="sc-counter" data-sf="px:2.5 py:1 radius:lg bg:surface/85 border text:xs mono text:muted tabular-nums">01 / 10</span>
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
                <span data-sf="text:xs mono font:bold" style="color:var(--sc-muted);">${slide.indexLabel}</span>
                <span data-sf="@spine-title">${escapeHtml(slide.name)}</span>
                <span
                  data-sf="circle shrink:0"
                  style="width:8px;height:8px;background:${slide.accent};box-shadow:0 0 10px ${slide.accent};"
                ></span>
              </div>

              <!-- Expanded Foreground Stage (Fixed desktop inner min-width prevents text reflow!) -->
              <div data-sf="@stage">
                <div data-sf="row wrap between center gap:2">
                  <div data-sf="row center gap:2">
                    <span data-sf="text:xs mono font:bold" style="color:var(--sc-fg);">${slide.indexLabel}</span>
                    <span
                      data-sf="px:2.5 py:0.5 pill text:xs mono font:semibold"
                      style="background:var(--sc-badge-bg);color:var(--sc-accent-ink);border:1px solid var(--sc-badge-border);"
                    >
                      LIVE SUB-APP
                    </span>
                  </div>
                  <span data-sf="text:xs mono hidden @sm:inline" style="color:var(--sc-muted);">${escapeHtml(slide.category)}</span>
                </div>

                <div data-sf="row between center gap:6 flex:1 min-w:0">
                  <div data-sf="col gap:2.5 flex:1 min-w:0">
                    <div data-sf="col gap:1">
                      <span data-sf="text:xs mono uppercase tracking:wider font:semibold" style="color:var(--sc-accent-ink);">${escapeHtml(slide.name)}</span>
                      <h3 data-sf="m:0 text:2xl @md:text:3xl font:extrabold tracking:tight leading:tight balance" style="color:var(--sc-fg);">
                        ${escapeHtml(slide.headline)}
                      </h3>
                    </div>
                    <p data-sf="m:0 text:xs @md:text:sm leading:relaxed" style="color:var(--sc-muted);">
                      ${escapeHtml(slide.description)}
                    </p>
                    <div data-sf="row wrap gap:1.5 pt:1">
                      ${slide.highlights
                        .map(
                          (tag) =>
                            `<span data-sf="px:2.5 py:0.5 radius:md text:xs mono" style="color:var(--sc-fg);background:var(--sc-chip-bg);border:1px solid var(--sc-chip-border);">${escapeHtml(tag)}</span>`
                        )
                        .join('')}
                    </div>
                  </div>

                  <!-- Bespoke Theme Preview Artwork (in flex flow on desktop so it can never overlap copy!) -->
                  <div data-sf="@preview-art">${slide.artworkSvg}</div>
                </div>

                <div data-sf="row wrap center gap:3 pt:1">
                  <a
                    href="${slide.href}"
                    data-sf="btn sm | font:bold no-underline hover:lift"
                    style="background:${slide.accent};color:#0a0c12;border-color:${slide.accent};box-shadow:0 10px 26px -8px ${slide.accent}88;"
                  >${escapeHtml(slide.ctaLabel)} &rarr;</a>
                  <span data-sf="text:xs mono" style="color:var(--sc-muted);">Standalone route &middot; 1 .sf.css file</span>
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
              <span data-sf="circle" style="width:6px;height:6px;background:${slide.accent};"></span>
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
    const total = SHOWCASE_SLIDES.length;
    activeIndex = ((nextIdx % total) + total) % total;
    elapsedMs = 0;
    lastTickAt = 0;

    slideEls.forEach((el, idx) => {
      const active = idx === activeIndex;
      sf.set(el, { active });
      el.style.setProperty('--sf-progress', '0');
    });

    dotEls.forEach((btn, idx) => {
      btn.setAttribute('aria-pressed', String(idx === activeIndex));
    });

    counterEl.textContent = `${SHOWCASE_SLIDES[activeIndex].indexLabel} / ${String(total).padStart(2, '0')}`;
  };

  const syncPlayButton = (): void => {
    playBtn.setAttribute('aria-pressed', String(isPaused));
    playBtn.textContent = isPaused ? 'Play' : 'Pause';
    playBtn.setAttribute(
      'aria-label',
      isPaused ? 'Resume slideshow auto-advance' : 'Pause slideshow auto-advance'
    );
  };

  const hasKeyboardFocus = (): boolean => {
    const activeEl = document.activeElement;
    if (!activeEl || !container.contains(activeEl)) return false;
    try {
      return activeEl.matches(':focus-visible');
    } catch {
      return false;
    }
  };

  const stepLoop = (now: number): void => {
    rafId = 0;
    if (document.hidden) return;
    const dt = lastTickAt > 0 ? Math.max(0, Math.min(80, now - lastTickAt)) : 0;
    lastTickAt = now;

    if (!isPaused && !isPointerInside && !hasKeyboardFocus()) {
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

  // Only pause hover on actual desktop mouse pointers (never stick on touch taps!)
  const onPointerEnter = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') isPointerInside = true;
  };
  const onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') {
      isPointerInside = false;
      lastTickAt = 0;
    }
  };
  const onVisibilityChange = () => {
    if (document.hidden) {
      isPointerInside = false;
      stopLoop();
    } else {
      isPointerInside = false;
      startLoop();
    }
  };
  const onPageHide = () => {
    isPointerInside = false;
    stopLoop();
  };
  const onPageShow = () => {
    isPointerInside = false;
    if (document.activeElement instanceof HTMLElement && container.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    lastTickAt = 0;
    stopLoop();
    if (!isPaused && !reducedMotion) {
      startLoop();
    }
  };

  trackEl.addEventListener('pointerenter', onPointerEnter);
  trackEl.addEventListener('pointerleave', onPointerLeave);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);

  startLoop();

  return {
    destroy() {
      stopLoop();
      trackEl.removeEventListener('pointerenter', onPointerEnter);
      trackEl.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    },
  };
}

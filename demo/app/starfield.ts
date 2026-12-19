interface Star {
  x: number;
  y: number;
  z: number;
  r: number;
  alpha: number;
  twinkleSpeed: number;
  phase: number;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  life: number;
  maxLife: number;
}

interface NebulaLobe {
  ox: number;
  oy: number;
  r: number;
  tone: 'primary' | 'accent' | 'secondary';
}

interface NebulaCloud {
  x: number;
  y: number;
  vx: number;
  vy: number;
  parallax: number;
  phase: number;
  lobes: NebulaLobe[];
}

interface DriftingPlanet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  tilt: number;
  parallax: number;
  hasRings: boolean;
  hasMoon: boolean;
  moonPhase: number;
  moonSpeed: number;
  tone: 'primary' | 'accent';
}

interface DistantGalaxy {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rx: number;
  ry: number;
  angle: number;
  spin: number;
}

export interface StarfieldController {
  triggerShower(count?: number): void;
  destroy(): void;
}

function hexToRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return fallback;
}

function rgba([r, g, b]: [number, number, number], a: number): string {
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
}

/**
 * Ambient deep-space Starfall canvas backdrop featuring:
 * - Volumetric drifting oklab-toned nebula clouds
 * - A distant slowly-drifting tilted spiral micro-galaxy
 * - 3D-occluded crescent ringed gas giant & moonlet exoplanet gliding across orbit
 * - Multi-depth parallax starfield & soft icy shooting stars
 */
export function mountStarfield(canvas: HTMLCanvasElement): StarfieldController {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { triggerShower() {}, destroy() {} };
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0;
  let height = 0;
  let stars: Star[] = [];
  let nebulas: NebulaCloud[] = [];
  let planets: DriftingPlanet[] = [];
  let galaxy: DistantGalaxy = {
    x: 240,
    y: 180,
    vx: 0.04,
    vy: 0.012,
    rx: 64,
    ry: 24,
    angle: -0.42,
    spin: 0,
  };
  const meteors: Meteor[] = [];
  let rafId = 0;
  let nextAutoMeteorAt = performance.now() + 1800;

  const initCosmicObjects = () => {
    const count = Math.min(115, Math.max(48, Math.floor((width * height) / 16500)));
    stars = Array.from({ length: count }, () => {
      const z = Math.random() * 0.75 + 0.25;
      return {
        x: Math.random() * width,
        y: Math.random() * (height * 1.15),
        z,
        r: (Math.random() * 1.25 + 0.4) * (0.65 + z * 0.45),
        alpha: Math.random() * 0.5 + 0.18,
        twinkleSpeed: Math.random() * 0.002 + 0.0007,
        phase: Math.random() * Math.PI * 2,
      };
    });

    nebulas = [
      {
        x: width * 0.18,
        y: height * 0.24,
        vx: 0.09,
        vy: 0.025,
        parallax: 0.045,
        phase: 0.4,
        lobes: [
          { ox: 0, oy: 0, r: 270, tone: 'primary' },
          { ox: 110, oy: -45, r: 220, tone: 'accent' },
          { ox: -95, oy: 55, r: 210, tone: 'secondary' },
        ],
      },
      {
        x: width * 0.82,
        y: height * 0.56,
        vx: -0.075,
        vy: 0.02,
        parallax: 0.06,
        phase: 2.1,
        lobes: [
          { ox: 0, oy: 0, r: 300, tone: 'secondary' },
          { ox: -120, oy: -35, r: 230, tone: 'primary' },
          { ox: 85, oy: 70, r: 200, tone: 'accent' },
        ],
      },
      {
        x: width * 0.48,
        y: height * 0.86,
        vx: 0.06,
        vy: -0.022,
        parallax: 0.035,
        phase: 4.2,
        lobes: [
          { ox: 0, oy: 0, r: 250, tone: 'accent' },
          { ox: 95, oy: 30, r: 210, tone: 'primary' },
        ],
      },
    ];

    planets = [
      // Ringed Gas Giant gliding serenely across upper-right to upper-left deep orbit
      {
        x: width * 0.84,
        y: Math.min(270, height * 0.28),
        vx: -0.14,
        vy: 0.022,
        r: Math.min(44, Math.max(30, width * 0.03)),
        tilt: -0.34,
        parallax: 0.12,
        hasRings: true,
        hasMoon: false,
        moonPhase: 0,
        moonSpeed: 0,
        tone: 'primary',
      },
      // Distant Crescent Exoplanet with tiny orbiting moonlet gliding left-to-right
      {
        x: width * 0.13,
        y: Math.min(620, height * 0.68),
        vx: 0.11,
        vy: -0.018,
        r: Math.min(23, Math.max(16, width * 0.016)),
        tilt: 0.26,
        parallax: 0.18,
        hasRings: false,
        hasMoon: true,
        moonPhase: 1.1,
        moonSpeed: 0.008,
        tone: 'accent',
      },
    ];

    galaxy = {
      x: width * 0.22,
      y: Math.min(185, height * 0.2),
      vx: 0.045,
      vy: 0.008,
      rx: 58,
      ry: 21,
      angle: -0.45,
      spin: 0,
    };
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const prevWidth = width;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (prevWidth === 0 || Math.abs(width - prevWidth) > 140) {
      initCosmicObjects();
    }
  };

  const spawnMeteor = (spreadTop = true) => {
    const startX = spreadTop
      ? Math.random() * width * 0.85 + width * 0.1
      : Math.random() * width * 0.7 + width * 0.15;
    const startY = Math.random() * (height * 0.38);
    const angle = (Math.PI / 180) * (205 + Math.random() * 18);
    const speed = 8.5 + Math.random() * 4.5;
    meteors.push({
      x: startX,
      y: startY,
      vx: Math.cos(angle) * speed,
      vy: -Math.sin(angle) * speed,
      len: 78 + Math.random() * 55,
      life: 0,
      maxLife: 44 + Math.floor(Math.random() * 22),
    });
  };

  const readPalette = () => {
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const computed = getComputedStyle(document.documentElement);
    const primaryHex = computed.getPropertyValue('--sf-color-primary').trim() || '#818cf8';
    const accentHex = computed.getPropertyValue('--sf-color-accent').trim() || '#22d3ee';
    const secondaryHex = computed.getPropertyValue('--sf-color-secondary').trim() || '#c084fc';
    const bgHex = computed.getPropertyValue('--sf-color-bg').trim() || (isDark ? '#060a16' : '#eef2fa');

    return {
      isDark,
      bgHex,
      primary: hexToRgb(primaryHex, [129, 140, 248]),
      accent: hexToRgb(accentHex, [34, 211, 238]),
      secondary: hexToRgb(secondaryHex, [192, 132, 252]),
    };
  };

  const wrapCoord = (val: number, max: number, margin: number): number => {
    if (val < -margin) return max + margin;
    if (val > max + margin) return -margin;
    return val;
  };

  const drawNebulas = (
    now: number,
    scrollY: number,
    palette: ReturnType<typeof readPalette>
  ) => {
    const baseAlpha = palette.isDark ? 0.055 : 0.03;
    for (const neb of nebulas) {
      if (!reducedMotion) {
        neb.x = wrapCoord(neb.x + neb.vx, width, 360);
        neb.y = wrapCoord(neb.y + neb.vy, height, 360);
      }
      const breathe = 0.88 + 0.12 * Math.sin(now * 0.00045 + neb.phase);
      const py = wrapCoord(neb.y - scrollY * neb.parallax, height, 360);

      for (const lobe of neb.lobes) {
        const rgb = palette[lobe.tone];
        const lx = neb.x + lobe.ox;
        const ly = py + lobe.oy;
        const lr = lobe.r * breathe;
        const grad = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr);
        grad.addColorStop(0, rgba(rgb, baseAlpha * breathe));
        grad.addColorStop(0.5, rgba(rgb, baseAlpha * 0.42 * breathe));
        grad.addColorStop(1, rgba(rgb, 0));

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const drawDistantGalaxy = (
    scrollY: number,
    palette: ReturnType<typeof readPalette>
  ) => {
    if (!reducedMotion) {
      galaxy.x = wrapCoord(galaxy.x + galaxy.vx, width, 120);
      galaxy.y = wrapCoord(galaxy.y + galaxy.vy, height, 120);
      galaxy.spin += 0.0012;
    }
    const gy = wrapCoord(galaxy.y - scrollY * 0.07, height, 120);
    const alphaScale = palette.isDark ? 1 : 0.45;

    ctx.save();
    ctx.translate(galaxy.x, gy);
    ctx.rotate(galaxy.angle);

    // Outer elliptical galactic dust disc
    const discGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, galaxy.rx);
    discGrad.addColorStop(0, rgba(palette.accent, 0.16 * alphaScale));
    discGrad.addColorStop(0.32, rgba(palette.primary, 0.09 * alphaScale));
    discGrad.addColorStop(0.7, rgba(palette.secondary, 0.04 * alphaScale));
    discGrad.addColorStop(1, rgba(palette.primary, 0));

    ctx.save();
    ctx.scale(1, galaxy.ry / galaxy.rx);
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(0, 0, galaxy.rx, 0, Math.PI * 2);
    ctx.fill();

    // Subtle twin logarithmic spiral arms
    for (let arm = 0; arm < 2; arm++) {
      ctx.beginPath();
      const armOffset = arm * Math.PI + galaxy.spin;
      for (let t = 0; t < 3.6; t += 0.18) {
        const rad = 4 + t * 13.5;
        const theta = t * 1.15 + armOffset;
        const sx = Math.cos(theta) * rad;
        const sy = Math.sin(theta) * rad;
        if (t === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = rgba(palette.accent, 0.075 * alphaScale);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  };

  const drawPlanet = (
    p: DriftingPlanet,
    scrollY: number,
    palette: ReturnType<typeof readPalette>
  ) => {
    if (!reducedMotion) {
      p.x = wrapCoord(p.x + p.vx, width, 160);
      p.y = wrapCoord(p.y + p.vy, height, 160);
      p.moonPhase += p.moonSpeed;
    }

    const py = wrapCoord(p.y - scrollY * p.parallax, height, 160);
    const mainRgb = palette[p.tone];
    const rimRgb = p.tone === 'primary' ? palette.accent : palette.primary;
    const vis = palette.isDark ? 1 : 0.52;

    const moonOrbitRx = p.r * 2.15;
    const moonOrbitRy = p.r * 0.58;
    const mx = Math.cos(p.moonPhase) * moonOrbitRx;
    const my = Math.sin(p.moonPhase) * moonOrbitRy;
    const moonBehind = Math.sin(p.moonPhase) < 0;

    ctx.save();
    ctx.translate(p.x, py);

    const drawRingHalf = (front: boolean) => {
      ctx.save();
      ctx.rotate(p.tilt);
      const startA = front ? 0 : Math.PI;
      const endA = front ? Math.PI : Math.PI * 2;

      // Outer faint dust ring
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r * 2.38, p.r * 0.54, 0, startA, endA);
      ctx.strokeStyle = rgba(mainRgb, (front ? 0.2 : 0.12) * vis);
      ctx.lineWidth = Math.max(2, p.r * 0.13);
      ctx.stroke();

      // Inner crisp icy ring
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r * 1.88, p.r * 0.42, 0, startA, endA);
      ctx.strokeStyle = rgba(rimRgb, (front ? 0.26 : 0.15) * vis);
      ctx.lineWidth = Math.max(1.2, p.r * 0.07);
      ctx.stroke();
      ctx.restore();
    };

    const drawMoonlet = () => {
      ctx.save();
      ctx.rotate(p.tilt);
      // Faint orbital trace
      ctx.beginPath();
      ctx.ellipse(0, 0, moonOrbitRx, moonOrbitRy, 0, 0, Math.PI * 2);
      ctx.strokeStyle = rgba(rimRgb, 0.06 * vis);
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(mx, my, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = rgba(rimRgb, 0.42 * vis);
      ctx.fill();
      ctx.restore();
    };

    // 1. Back half of rings or moonlet when behind the planet disc
    if (p.hasRings) drawRingHalf(false);
    if (p.hasMoon && moonBehind) drawMoonlet();

    // 2. Soft outer atmospheric halo
    const halo = ctx.createRadialGradient(-p.r * 0.35, -p.r * 0.35, p.r * 0.65, 0, 0, p.r * 1.45);
    halo.addColorStop(0, rgba(rimRgb, 0.14 * vis));
    halo.addColorStop(1, rgba(rimRgb, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, p.r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // 3. Dark planet sphere body (occludes stars & back ring cleanly!)
    ctx.beginPath();
    ctx.arc(0, 0, p.r, 0, Math.PI * 2);
    ctx.fillStyle = palette.bgHex;
    ctx.fill();

    // 4. Clipped crescent terminator lighting + subtle gas bands
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, p.r, 0, Math.PI * 2);
    ctx.clip();

    const litGrad = ctx.createRadialGradient(
      -p.r * 0.58,
      -p.r * 0.52,
      p.r * 0.08,
      -p.r * 0.18,
      -p.r * 0.18,
      p.r * 1.38
    );
    litGrad.addColorStop(0, rgba(rimRgb, 0.34 * vis));
    litGrad.addColorStop(0.45, rgba(mainRgb, 0.2 * vis));
    litGrad.addColorStop(0.82, rgba(mainRgb, 0.04 * vis));
    litGrad.addColorStop(1, rgba(mainRgb, 0));
    ctx.fillStyle = litGrad;
    ctx.fillRect(-p.r, -p.r, p.r * 2, p.r * 2);

    // Subtle atmospheric cloud bands on gas giant
    if (p.hasRings) {
      ctx.rotate(p.tilt * 0.5);
      ctx.fillStyle = rgba(rimRgb, 0.06 * vis);
      ctx.fillRect(-p.r, -p.r * 0.28, p.r * 2, p.r * 0.13);
      ctx.fillStyle = rgba(mainRgb, 0.05 * vis);
      ctx.fillRect(-p.r, p.r * 0.08, p.r * 2, p.r * 0.1);
    }
    ctx.restore();

    // Thin crescent limb highlight along upper-left sunward edge
    ctx.beginPath();
    ctx.arc(0, 0, p.r, Math.PI * 0.78, Math.PI * 1.68);
    ctx.strokeStyle = rgba(rimRgb, 0.38 * vis);
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // 5. Front half of rings or moonlet passing across the planet face
    if (p.hasRings) drawRingHalf(true);
    if (p.hasMoon && !moonBehind) drawMoonlet();

    ctx.restore();
  };

  const drawFrame = (now: number) => {
    ctx.clearRect(0, 0, width, height);
    const palette = readPalette();
    const scrollY = window.scrollY || 0;

    // Layer 1: Volumetric drifting nebulas
    drawNebulas(now, scrollY, palette);

    // Layer 2: Distant spiral micro-galaxy
    drawDistantGalaxy(scrollY, palette);

    // Layer 3: Multi-depth parallax starfield (soft silver-blue, zero harsh pure white)
    for (const s of stars) {
      const twinkle = reducedMotion
        ? 1
        : 0.64 + 0.36 * Math.sin(now * s.twinkleSpeed + s.phase);
      const a = s.alpha * twinkle * (palette.isDark ? 0.82 : 0.25);
      const sy = wrapCoord(s.y - scrollY * (0.04 + s.z * 0.07), height, 20);
      ctx.beginPath();
      ctx.arc(s.x, sy, s.r, 0, Math.PI * 2);
      ctx.fillStyle = palette.isDark
        ? `rgba(202, 216, 238, ${a})`
        : `rgba(79, 70, 229, ${a})`;
      ctx.fill();
    }

    // Layer 4: 3D-occluded crescent ringed gas giant & moonlet exoplanet
    for (const planet of planets) {
      drawPlanet(planet, scrollY, palette);
    }

    // Layer 5: Soft icy comets / shooting stars
    if (!reducedMotion) {
      if (now >= nextAutoMeteorAt && meteors.length < 3) {
        spawnMeteor(true);
        nextAutoMeteorAt = now + 2800 + Math.random() * 3600;
      }

      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx;
        m.y += m.vy;
        m.life++;

        const progress = m.life / m.maxLife;
        const opacity =
          progress < 0.2
            ? progress / 0.2
            : Math.max(0, 1 - (progress - 0.2) / 0.8);

        const norm = Math.hypot(m.vx, m.vy) || 1;
        const tailX = m.x - (m.vx / norm) * m.len;
        const tailY = m.y - (m.vy / norm) * m.len;

        const grad = ctx.createLinearGradient(m.x, m.y, tailX, tailY);
        grad.addColorStop(0, palette.isDark ? '#c8e7ff' : rgba(palette.primary, 0.9));
        grad.addColorStop(0.38, rgba(palette.accent, 0.85));
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.save();
        ctx.globalAlpha = opacity * (palette.isDark ? 0.76 : 0.42);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.65;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(m.x, m.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = palette.isDark ? '#d6ecff' : rgba(palette.primary, 0.95);
        ctx.fill();
        ctx.restore();

        if (m.life >= m.maxLife || m.x < -130 || m.y > height + 130) {
          meteors.splice(i, 1);
        }
      }

      if (!document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }
  };

  const onVisibilityChange = () => {
    if (!reducedMotion) {
      window.cancelAnimationFrame(rafId);
      if (!document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }
  };

  resize();
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibilityChange);
  rafId = window.requestAnimationFrame(drawFrame);

  return {
    triggerShower(count = 5) {
      if (reducedMotion) return;
      for (let i = 0; i < count; i++) {
        window.setTimeout(() => spawnMeteor(false), i * 135);
      }
    },
    destroy() {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

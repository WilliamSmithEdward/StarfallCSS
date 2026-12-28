import {
  buildCornerSphereTable,
  buildLunarSurfaceMap,
  buildSolarSurfaceMap,
  hexToRgb,
  rgba,
  TEX_W,
  TEX_W_MASK,
  type LunarSurfaceMap,
  type SolarSurfaceMap,
  type SpherePixelTable,
} from './starfield-textures.js';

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

interface DriftingPlanet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  tilt: number;
  parallax: number;
  moonPhase: number;
  moonSpeed: number;
  tone: 'primary' | 'accent';
}

export interface StarfieldController {
  triggerShower(count?: number): void;
  destroy(): void;
}

/**
 * Ambient 120fps deep-space Starfall canvas backdrop featuring:
 * - Multi-depth sub-pixel floating starfield with damped pointer parallax
 * - True 3D normal-mapped multi-crater Moon (Dark Mode) / living Solar Photosphere (Light Mode) in top-right corner
 * - Distant crescent exoplanet with its elliptical orbiting moonlet
 * - Soft icy shooting stars
 */
export function mountStarfield(canvas: HTMLCanvasElement): StarfieldController {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { triggerShower() {}, destroy() {} };
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lunarMap: LunarSurfaceMap | null = null;
  let solarMap: SolarSurfaceMap | null = null;
  const getLunarMap = (): LunarSurfaceMap => {
    if (!lunarMap) lunarMap = buildLunarSurfaceMap();
    return lunarMap;
  };
  const getSolarMap = (): SolarSurfaceMap => {
    if (!solarMap) solarMap = buildSolarSurfaceMap();
    return solarMap;
  };

  let width = 0;
  let height = 0;
  let lastDpr = 0;
  let hasDrawnFrame = false;
  let sphereRadius = 195;
  let sphereTable: SpherePixelTable | null = null;

  let stars: Star[] = [];
  let planets: DriftingPlanet[] = [];
  const meteors: Meteor[] = [];
  let rafId = 0;
  let lastFrameTime = 0;
  let nextAutoMeteorAt = performance.now() + 1800;

  let viewCamX = 0;
  let viewCamY = 0;
  let smoothScrollY = Math.max(0, window.scrollY || 0);
  let lastSphereShadeAt = -1;
  let lastShadedSolarMix = -1;
  let solarMix = document.documentElement.getAttribute('data-theme') === 'light' ? 1 : 0;

  const computePalette = () => {
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const computed = getComputedStyle(document.documentElement);
    const primaryHex = computed.getPropertyValue('--sf-color-primary').trim() || '#818cf8';
    const accentHex = computed.getPropertyValue('--sf-color-accent').trim() || '#22d3ee';
    const bgHex =
      computed.getPropertyValue('--sf-color-bg').trim() || (isDark ? '#060a16' : '#eef2fa');

    return {
      isDark,
      bgHex,
      primary: hexToRgb(primaryHex, [129, 140, 248]),
      accent: hexToRgb(accentHex, [34, 211, 238]),
    };
  };

  let cachedPalette = computePalette();
  let paletteDirty = false;

  const themeObserver = new MutationObserver(() => {
    paletteDirty = true;
    lastSphereShadeAt = -1;
    if (reducedMotion) {
      cachedPalette = computePalette();
      solarMix = cachedPalette.isDark ? 0 : 1;
      drawFrame(performance.now());
    }
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'style'],
  });

  const initCosmicObjects = () => {
    const count = Math.min(120, Math.max(52, Math.floor((width * height) / 15800)));
    stars = Array.from({ length: count }, () => {
      const z = Math.random() * 0.78 + 0.22;
      return {
        x: Math.random() * width,
        y: Math.random() * (height * 1.15),
        z,
        r: (Math.random() * 1.25 + 0.38) * (0.65 + z * 0.45),
        alpha: Math.random() * 0.5 + 0.18,
        twinkleSpeed: Math.random() * 0.002 + 0.0007,
        phase: Math.random() * Math.PI * 2,
      };
    });

    planets = [
      {
        x: width * 0.12,
        y: Math.min(640, height * 0.7),
        vx: 7.2,
        vy: -1.4,
        r: Math.min(23, Math.max(16, width * 0.016)),
        tilt: 0.26,
        parallax: 0.18,
        moonPhase: 1.1,
        moonSpeed: 0.52,
        tone: 'accent',
      },
    ];
  };

  let pendingResize = false;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Use Math.max with viewport dimensions so an unstyled/pre-CSS <canvas> (default 300x150)
    // can never lock the backing store to 300x150 and get stretched 5x once CSS loads,
    // while still honoring iOS Safari's larger 100lvh box when CSS is active.
    const nextWidth = Math.max(1, Math.round(canvas.clientWidth), window.innerWidth || 0);
    const nextHeight = Math.max(1, Math.round(canvas.clientHeight), window.innerHeight || 0);

    // Ignore iOS Safari toolbar collapse/expand height jitter during vertical scroll (unless DPR changed across displays)
    if (
      width > 0 &&
      dpr === lastDpr &&
      nextWidth === width &&
      Math.abs(nextHeight - height) < 160
    ) {
      return;
    }

    const prevWidth = width;
    lastDpr = dpr;
    width = nextWidth;
    height = nextHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const nextR = Math.round(Math.min(220, Math.max(136, Math.min(width, height) * 0.225)));
    if (!sphereTable || Math.abs(nextR - sphereRadius) >= 4) {
      sphereRadius = nextR;
      sphereTable = buildCornerSphereTable(sphereRadius);
      lastSphereShadeAt = -1;
    }

    if (prevWidth === 0 || Math.abs(width - prevWidth) > 140) {
      initCosmicObjects();
    }
  };

  const spawnMeteor = (spreadTop = true) => {
    const startX = spreadTop
      ? Math.random() * width * 0.78 + width * 0.08
      : Math.random() * width * 0.7 + width * 0.15;
    const startY = Math.random() * (height * 0.38);
    const angle = (Math.PI / 180) * (205 + Math.random() * 18);
    const speed = (8.5 + Math.random() * 4.5) * 60;
    meteors.push({
      x: startX,
      y: startY,
      vx: Math.cos(angle) * speed,
      vy: -Math.sin(angle) * speed,
      len: 78 + Math.random() * 55,
      life: 0,
      maxLife: (44 + Math.floor(Math.random() * 22)) / 60,
    });
  };

  const wrapCoord = (val: number, max: number, margin: number): number => {
    const span = max + margin * 2;
    if (span <= 0) return val;
    let shifted = (val + margin) % span;
    if (shifted < 0) shifted += span;
    return shifted - margin;
  };

  const shadeSphereToOffscreen = (
    tbl: SpherePixelTable,
    timeSec: number,
    palette: ReturnType<typeof computePalette>
  ) => {
    const {
      count,
      dstIdx,
      texRow,
      lonFloat,
      nx,
      ny,
      nz,
      tx,
      ty,
      tz,
      lunarTerm,
      lommelBias,
      solarLimb,
      edgeAlpha,
      pixels32,
    } = tbl;

    // Sub-texel floating shifts so 120fps planetary rotation never quantizes or steps
    const rotShiftA = reducedMotion ? 180 : 180 + timeSec * 6.5;
    const rotShiftB = reducedMotion ? 520 : 520 - timeSec * 3.8 + TEX_W * 64;

    // Directional grazing sunlight from lower-left-front so every crater rim casts crisp 3D relief
    const lx = -0.6;
    const ly = 0.44;
    const lz = 0.668;

    const pr = palette.primary[0];
    const pg = palette.primary[1];
    const pb = palette.primary[2];

    const isPureMoon = solarMix <= 0.005;
    const isPureSun = solarMix >= 0.995;

    const activeLunar = !isPureSun ? getLunarMap() : null;
    const activeSolar = !isPureMoon ? getSolarMap() : null;
    const lAlbedo = activeLunar?.albedo;
    const lGradU = activeLunar?.gradU;
    const lGradV = activeLunar?.gradV;
    const sHeat = activeSolar?.heat;
    const sSpot = activeSolar?.spotMask;

    for (let i = 0; i < count; i++) {
      const a = edgeAlpha[i];
      const row = texRow[i];
      const lonA = lonFloat[i] + rotShiftA;
      const lonAFloor = Math.floor(lonA);
      const fracA = lonA - lonAFloor;
      const idxA0 = row + (lonAFloor & TEX_W_MASK);
      const idxA1 = row + ((lonAFloor + 1) & TEX_W_MASK);

      let mr = 0;
      let mg = 0;
      let mb = 0;

      if (!isPureSun && lAlbedo && lGradU && lGradV) {
        const alb = lAlbedo[idxA0] + (lAlbedo[idxA1] - lAlbedo[idxA0]) * fracA;
        const gu = lGradU[idxA0] + (lGradU[idxA1] - lGradU[idxA0]) * fracA;
        const gv = lGradV[idxA0] + (lGradV[idxA1] - lGradV[idxA0]) * fracA;

        // Perturb 3D sphere normal along tangent & bitangent for authentic crater wall shadows & rim highlights
        let bx = nx[i] - gu * tx[i];
        let by = ny[i] - gu * ty[i] - gv * 0.92;
        let bz = nz[i] - gu * tz[i];
        const invLen = 1 / Math.sqrt(bx * bx + by * by + bz * bz);
        bx *= invLen;
        by *= invLen;
        bz *= invLen;

        const ndotl = bx * lx + by * ly + bz * lz;
        const craterLight = Math.max(0.05, ndotl * 0.88 + 0.24) * lunarTerm[i] + 0.075;
        // Lommel-Seeliger lunar phase scatter (brightens rugged limb slightly like real lunar regolith!)
        const lommel = craterLight / (craterLight + lommelBias[i]);
        const intensity = Math.min(1.12, lommel * 1.48 * alb);

        // Subtle cool-silver regolith harmonized faintly with active site primary mood
        mr = Math.min(255, (intensity * 218 + pr * 0.075) | 0);
        mg = Math.min(255, (intensity * 224 + pg * 0.075) | 0);
        mb = Math.min(255, (intensity * 240 + pb * 0.095 + 6) | 0);
      }

      if (isPureMoon) {
        pixels32[dstIdx[i]] = (a << 24) | (mb << 16) | (mg << 8) | mr;
        continue;
      }

      // Solar photosphere with dual counter-shearing convection layers + precomputed Eddington limb darkening
      const lonB = lonFloat[i] + rotShiftB;
      const lonBFloor = Math.floor(lonB);
      const fracB = lonB - lonBFloor;
      const idxB0 = row + (lonBFloor & TEX_W_MASK);
      const idxB1 = row + ((lonBFloor + 1) & TEX_W_MASK);
      const heatA = sHeat![idxA0] + (sHeat![idxA1] - sHeat![idxA0]) * fracA;
      const heatB = sHeat![idxB0] + (sHeat![idxB1] - sHeat![idxB0]) * fracB;
      const h = heatA * 0.68 + heatB * 0.32;
      const spot = sSpot![idxA0] + (sSpot![idxA1] - sSpot![idxA0]) * fracA;
      const limb = solarLimb[i];
      const e = Math.min(1.08, h * limb * spot);

      const sr = Math.min(255, (186 * limb + e * 76) | 0);
      const sg = Math.min(255, (76 * limb + e * 172) | 0);
      const sb = Math.min(255, (10 + e * e * 196) | 0);

      if (isPureSun) {
        pixels32[dstIdx[i]] = (a << 24) | (sb << 16) | (sg << 8) | sr;
      } else {
        const inv = 1 - solarMix;
        const br = (mr * inv + sr * solarMix) | 0;
        const bg = (mg * inv + sg * solarMix) | 0;
        const bb = (mb * inv + sb * solarMix) | 0;
        pixels32[dstIdx[i]] = (a << 24) | (bb << 16) | (bg << 8) | br;
      }
    }

    tbl.offCtx.putImageData(tbl.imgData, 0, 0);
  };

  const drawCornerCelestialBody = (
    now: number,
    scrollY: number,
    palette: ReturnType<typeof computePalette>
  ) => {
    if (!sphereTable) return;
    const r = sphereTable.radius;
    const cx = width + r * 0.06 + viewCamX * 0.35;
    const cy = r * 0.06 - scrollY * 0.075 + viewCamY * 0.35;

    if (cy + r * 1.65 < 0) return;

    const timeSec = now * 0.001;
    const moonAlpha = 1 - solarMix;
    const sunAlpha = solarMix;

    // 1. Concentric outer atmospheric / coronal glow behind the 3D sphere
    if (moonAlpha > 0.01) {
      const breath = reducedMotion ? 1 : 0.985 + 0.015 * Math.sin(timeSec * 0.9);
      const halo = ctx.createRadialGradient(cx, cy, r * 0.99, cx, cy, r * 1.32 * breath);
      halo.addColorStop(0, `rgba(206, 220, 255, ${0.14 * moonAlpha})`);
      halo.addColorStop(0.42, rgba(palette.primary, 0.055 * moonAlpha));
      halo.addColorStop(1, rgba(palette.primary, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.34, 0, Math.PI * 2);
      ctx.fill();
    }

    if (sunAlpha > 0.01) {
      const pulse = reducedMotion ? 1 : 0.975 + 0.025 * Math.sin(timeSec * 1.35);
      const corona = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, r * 1.62 * pulse);
      corona.addColorStop(0, `rgba(251, 191, 36, ${0.32 * sunAlpha})`);
      corona.addColorStop(0.35, `rgba(245, 158, 11, ${0.15 * sunAlpha})`);
      corona.addColorStop(0.7, `rgba(251, 146, 60, ${0.045 * sunAlpha})`);
      corona.addColorStop(1, 'rgba(251, 191, 36, 0)');
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.65, 0, Math.PI * 2);
      ctx.fill();

      if (!reducedMotion) {
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 6; i++) {
          const baseAng = Math.PI * 0.46 + i * 0.14 + Math.sin(timeSec * 0.45 + i * 1.7) * 0.025;
          const loopH = r * (0.048 + 0.022 * Math.sin(timeSec * 0.95 + i * 2.1));
          ctx.save();
          ctx.rotate(baseAng);
          ctx.beginPath();
          ctx.ellipse(r * 0.99, 0, loopH, r * 0.046, 0, -Math.PI * 0.5, Math.PI * 0.5);
          ctx.strokeStyle = `rgba(249, 115, 22, ${0.24 * sunAlpha})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // 2. Render exact 3D bump-mapped sphere buffer onto main canvas (throttle CPU putImageData to ~30fps while compositing at full 60/120fps)
    const isMorphing = Math.abs(solarMix - lastShadedSolarMix) > 0.002;
    if (lastSphereShadeAt < 0 || isMorphing || (!reducedMotion && now - lastSphereShadeAt >= 33)) {
      shadeSphereToOffscreen(sphereTable, timeSec, palette);
      lastSphereShadeAt = now;
      lastShadedSolarMix = solarMix;
    }
    ctx.drawImage(
      sphereTable.offscreen,
      cx - sphereTable.centerXInBuf,
      cy - sphereTable.centerYInBuf
    );

    // 3. Delicate Fresnel rim catchlight along the sunlit horizon
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, r - 0.4, Math.PI * 0.34, Math.PI * 1.14);
    ctx.strokeStyle =
      sunAlpha > 0.5
        ? `rgba(254, 243, 199, ${0.72 * sunAlpha})`
        : `rgba(228, 238, 255, ${0.42 * moonAlpha})`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  };

  const drawPlanet = (
    p: DriftingPlanet,
    dt: number,
    scrollY: number,
    palette: ReturnType<typeof computePalette>
  ) => {
    if (!reducedMotion) {
      p.x = wrapCoord(p.x + p.vx * dt, width, 120);
      p.y = wrapCoord(p.y + p.vy * dt, height, 120);
      p.moonPhase += p.moonSpeed * dt;
    }

    const px = p.x + viewCamX * (0.4 + p.parallax);
    const py = wrapCoord(p.y - scrollY * p.parallax + viewCamY * (0.4 + p.parallax), height, 120);
    const mainRgb = palette[p.tone];
    const rimRgb = p.tone === 'primary' ? palette.accent : palette.primary;
    const vis = palette.isDark ? 1 : 0.48;

    const moonOrbitRx = p.r * 2.15;
    const moonOrbitRy = p.r * 0.58;
    const mx = Math.cos(p.moonPhase) * moonOrbitRx;
    const my = Math.sin(p.moonPhase) * moonOrbitRy;
    const moonBehind = Math.sin(p.moonPhase) < 0;

    ctx.save();
    ctx.translate(px, py);

    const drawMoonlet = () => {
      ctx.save();
      ctx.rotate(p.tilt);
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

    if (moonBehind) drawMoonlet();

    const halo = ctx.createRadialGradient(-p.r * 0.35, -p.r * 0.35, p.r * 0.65, 0, 0, p.r * 1.45);
    halo.addColorStop(0, rgba(rimRgb, 0.14 * vis));
    halo.addColorStop(1, rgba(rimRgb, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, p.r * 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, p.r, 0, Math.PI * 2);
    ctx.fillStyle = palette.bgHex;
    ctx.fill();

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
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, p.r, Math.PI * 0.78, Math.PI * 1.68);
    ctx.strokeStyle = rgba(rimRgb, 0.38 * vis);
    ctx.lineWidth = 1.25;
    ctx.stroke();

    if (!moonBehind) drawMoonlet();

    ctx.restore();
  };

  const drawFrame = (now: number) => {
    hasDrawnFrame = true;
    if (pendingResize) {
      pendingResize = false;
      resize();
    }
    const dt = Math.min(0.05, lastFrameTime > 0 ? (now - lastFrameTime) / 1000 : 1 / 60);
    lastFrameTime = now;

    if (paletteDirty) {
      cachedPalette = computePalette();
      paletteDirty = false;
    }
    const palette = cachedPalette;
    const rawScrollY = Math.max(0, window.scrollY || 0);
    if (reducedMotion) {
      smoothScrollY = rawScrollY;
    } else {
      const scrollSmooth = 1 - Math.exp(-dt * 18);
      smoothScrollY += (rawScrollY - smoothScrollY) * scrollSmooth;
      if (Math.abs(rawScrollY - smoothScrollY) < 0.25) smoothScrollY = rawScrollY;
    }
    const scrollY = smoothScrollY;

    const timeSec = now * 0.001;
    const targetSolar = palette.isDark ? 0 : 1;
    if (reducedMotion) {
      solarMix = targetSolar;
      viewCamX = 0;
      viewCamY = 0;
    } else {
      // Gentle zero-G Lissajous camera float so space glides fluidly hands-off
      viewCamX = Math.sin(timeSec * 0.22) * 5.5 + Math.cos(timeSec * 0.13) * 3;
      viewCamY = Math.cos(timeSec * 0.18) * 4 + Math.sin(timeSec * 0.11) * 2.5;
      const morphSmooth = 1 - Math.exp(-dt * 6.5);
      solarMix += (targetSolar - solarMix) * morphSmooth;
      if (Math.abs(targetSolar - solarMix) < 0.002) solarMix = targetSolar;
    }

    ctx.clearRect(0, 0, width, height);

    // 1. Multi-depth sub-pixel floating starfield (silky 120fps parallax glide, zero per-star string allocation)
    ctx.fillStyle = palette.isDark ? '#cad8ee' : '#4f46e5';
    const baseStarAlpha = palette.isDark ? 0.84 : 0.24;
    for (const s of stars) {
      if (!reducedMotion) {
        const depthSpeed = 0.34 + s.z * 1.05;
        s.x = wrapCoord(s.x - 4.4 * depthSpeed * dt, width, 24);
        s.y = wrapCoord(s.y - 1.7 * depthSpeed * dt, height * 1.15, 24);
      }

      const twinkle = reducedMotion ? 1 : 0.64 + 0.36 * Math.sin(now * s.twinkleSpeed + s.phase);
      const sx = wrapCoord(s.x + viewCamX * s.z, width, 24);
      const sy = wrapCoord(s.y - scrollY * (0.04 + s.z * 0.08) + viewCamY * s.z, height, 24);

      ctx.globalAlpha = s.alpha * twinkle * baseStarAlpha;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 2. Distant crescent exoplanet with orbiting moonlet
    for (const planet of planets) {
      drawPlanet(planet, dt, scrollY, palette);
    }

    // 3. True 3D bump-mapped multi-crater Moon (Dark Mode) / Solar Photosphere (Light Mode)
    drawCornerCelestialBody(now, scrollY, palette);

    // 4. Soft icy shooting stars
    if (!reducedMotion) {
      if (now >= nextAutoMeteorAt && meteors.length < 3) {
        spawnMeteor(true);
        nextAutoMeteorAt = now + 2800 + Math.random() * 3600;
      }

      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.life += dt;

        const progress = m.life / m.maxLife;
        const opacity = progress < 0.2 ? progress / 0.2 : Math.max(0, 1 - (progress - 0.2) / 0.8);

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
    if (reducedMotion) {
      if (!document.hidden && !hasDrawnFrame) {
        drawFrame(performance.now());
      }
      return;
    }
    window.cancelAnimationFrame(rafId);
    if (!document.hidden) {
      lastFrameTime = 0;
      rafId = window.requestAnimationFrame(drawFrame);
    }
  };

  let resizeRafId = 0;
  const onResize = () => {
    if (reducedMotion) {
      if (resizeRafId) return;
      resizeRafId = window.requestAnimationFrame(() => {
        resizeRafId = 0;
        resize();
        drawFrame(performance.now());
      });
      return;
    }
    pendingResize = true;
  };

  const showerTimers = new Set<number>();

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;

  const onPageHide = () => {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const onPageShow = () => {
    if (reducedMotion || document.hidden) return;
    window.cancelAnimationFrame(rafId);
    lastFrameTime = 0;
    rafId = window.requestAnimationFrame(drawFrame);
  };

  resize();
  resizeObserver?.observe(canvas);
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  if (!document.hidden) {
    rafId = window.requestAnimationFrame(drawFrame);
  }

  return {
    triggerShower(count = 5) {
      if (reducedMotion) return;
      for (let i = 0; i < count; i++) {
        const id = window.setTimeout(() => {
          showerTimers.delete(id);
          spawnMeteor(false);
        }, i * 135);
        showerTimers.add(id);
      }
    },
    destroy() {
      window.cancelAnimationFrame(rafId);
      if (resizeRafId) window.cancelAnimationFrame(resizeRafId);
      for (const id of showerTimers) window.clearTimeout(id);
      showerTimers.clear();
      resizeObserver?.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    },
  };
}

export function hexToRgb(
  hex: string,
  fallback: [number, number, number]
): [number, number, number] {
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

export function rgba([r, g, b]: [number, number, number], a: number): string {
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function periodicNoise2D(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed: number
): number {
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const x0 = ((Math.floor(x) % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((Math.floor(y) % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function periodicFbm(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = baseFreqX;
  let fy = baseFreqY;

  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise2D(u * fx, v * fy, fx, fy, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

// Power-of-two equirectangular map dimensions for seam-free bitwise `& (TEX_W - 1)` wrapping
export const TEX_W = 1024;
export const TEX_W_MASK = TEX_W - 1;
export const TEX_H = 512;

export interface LunarSurfaceMap {
  albedo: Float32Array;
  gradU: Float32Array;
  gradV: Float32Array;
}

export interface SolarSurfaceMap {
  heat: Float32Array;
  spotMask: Float32Array;
}

/**
 * Builds a seamless 1024x512 3D Lunar Heightfield + Albedo + Normal-Gradient map featuring:
 * - Basaltic Lunar Maria basins and rugged highland regolith
 * - Multi-scale 3D craters (giant flat-floored walled basins with central peaks, medium terraced
 *   craters, overlapping rim craters, crisp small bowls, and fine micro-pockmarks)
 */
export function buildLunarSurfaceMap(): LunarSurfaceMap {
  const size = TEX_W * TEX_H;
  const heightField = new Float32Array(size);
  const albedo = new Float32Array(size);

  for (let y = 0; y < TEX_H; y++) {
    const v = y / TEX_H;
    for (let x = 0; x < TEX_W; x++) {
      const u = x / TEX_W;
      const macro = periodicFbm(u, v, 4, 2, 4, 11);
      const mid = periodicFbm(u, v, 12, 6, 3, 37);
      const fine = periodicFbm(u, v, 40, 20, 3, 89);

      // Smoothly delineate dark volcanic maria from brighter anorthositic highlands
      const mariaRaw = Math.max(0, Math.min(1, (macro * 0.7 + mid * 0.3 - 0.44) * 4.4));
      const highland = mariaRaw * mariaRaw * (3 - 2 * mariaRaw);

      const idx = y * TEX_W + x;
      // Highlands are rougher in elevation; maria floors are smoother basalt plains
      heightField[idx] =
        highland * 0.28 + (mid - 0.5) * (0.08 + highland * 0.14) + (fine - 0.5) * 0.055;
      albedo[idx] = 0.38 + highland * 0.44 + (fine - 0.5) * 0.11;
    }
  }

  // Deterministic PRNG for multi-scale crater placement across all longitudes & visible latitudes
  let rng = 918273;
  const rand = () => {
    rng = (Math.imul(rng, 48271) >>> 0) % 2147483647;
    return rng / 2147483647;
  };

  interface CraterSpec {
    cx: number;
    cy: number;
    r: number;
    depth: number;
    hasPeak: boolean;
    hasRays: boolean;
  }

  const craters: CraterSpec[] = [];

  // 1. Sleek subtle lunar craters (respecting "its fine as is" smooth selenite look, seam-free)
  for (let i = 0; i < 8; i++) {
    craters.push({
      cx: (i / 8 + rand() * 0.06) * TEX_W,
      cy: (0.24 + rand() * 0.58) * TEX_H,
      r: 24 + rand() * 14,
      depth: 0.45 + rand() * 0.16,
      hasPeak: i % 3 === 0,
      hasRays: i === 2,
    });
  }

  for (let i = 0; i < 24; i++) {
    craters.push({
      cx: rand() * TEX_W,
      cy: (0.18 + rand() * 0.68) * TEX_H,
      r: 10 + rand() * 10,
      depth: 0.34 + rand() * 0.14,
      hasPeak: false,
      hasRays: false,
    });
  }

  for (let i = 0; i < 48; i++) {
    craters.push({
      cx: rand() * TEX_W,
      cy: (0.14 + rand() * 0.74) * TEX_H,
      r: 4 + rand() * 5,
      depth: 0.22 + rand() * 0.1,
      hasPeak: false,
      hasRays: false,
    });
  }

  // Carve each crater into the 3D heightfield + ejecta albedo (accounting for spherical cos(lat) horizontal stretch)
  for (const c of craters) {
    const reach = c.hasRays ? c.r * 2.6 : c.r * 1.48;
    const minY = Math.max(2, Math.floor(c.cy - reach));
    const maxY = Math.min(TEX_H - 3, Math.ceil(c.cy + reach));

    for (let y = minY; y <= maxY; y++) {
      const lat = (y / TEX_H - 0.5) * Math.PI;
      const cosLat = Math.max(0.28, Math.cos(lat));
      const dy = y - c.cy;
      const reachX = Math.ceil(reach / cosLat);
      const baseCenter = Math.round(c.cx);

      for (let dxRaw = -reachX; dxRaw <= reachX; dxRaw++) {
        const x = (baseCenter + dxRaw + TEX_W * 4) & TEX_W_MASK;
        // Shortest wrapped horizontal distance scaled by cos(lat) so craters are circular on the 3D sphere!
        let rawDx = x - c.cx;
        if (rawDx > TEX_W * 0.5) rawDx -= TEX_W;
        if (rawDx < -TEX_W * 0.5) rawDx += TEX_W;
        const dx = rawDx * cosLat;

        const dist = Math.hypot(dx, dy);
        const d = dist / c.r;
        if (d >= (c.hasRays ? 2.6 : 1.48)) continue;

        const idx = y * TEX_W + x;

        if (d < 1.0) {
          // Physical crater bowl + steep inner wall + raised rim crest at d = 1
          const bowlRaw = d * d - 1.0;
          const bowl = c.hasPeak ? Math.max(-0.72, bowlRaw) : bowlRaw;
          const rimWall = Math.pow(d, 5) * 0.34;
          const peak = c.hasPeak ? 0.34 * Math.exp(-(d * d) / 0.032) : 0;
          heightField[idx] += c.depth * (bowl * 0.85 + rimWall + peak);

          // Slightly darker settled floor inside large basins, brighter freshly exposed inner rim wall
          if (d > 0.82) {
            albedo[idx] = Math.min(0.98, albedo[idx] + 0.09 * ((d - 0.82) / 0.18));
          } else if (c.r > 22 && d < 0.65) {
            albedo[idx] = Math.max(0.28, albedo[idx] - 0.045);
          }
        } else if (d < 1.48) {
          // Raised outer ejecta ramp decaying smoothly back to surrounding terrain
          const t = (d - 1.0) / 0.48;
          const ramp = 0.5 * (1 + Math.cos(Math.PI * t));
          heightField[idx] += c.depth * 0.34 * ramp * ramp;
          albedo[idx] = Math.min(0.98, albedo[idx] + 0.075 * ramp);
        }

        if (c.hasRays && d >= 0.95 && d < 2.6) {
          const ang = Math.atan2(dy, dx);
          const rayWave = Math.max(
            0,
            Math.sin(ang * 7 + c.cx) * 0.6 + Math.sin(ang * 13 - c.cy) * 0.4
          );
          const fade = 1 - (d - 0.95) / 1.65;
          albedo[idx] = Math.min(0.99, albedo[idx] + rayWave * fade * fade * 0.14);
        }
      }
    }
  }

  // Precompute surface normal gradients (dH/du, dH/dv) via central differences
  const gradU = new Float32Array(size);
  const gradV = new Float32Array(size);
  const bumpScale = 0.72;

  for (let y = 1; y < TEX_H - 1; y++) {
    const lat = (y / TEX_H - 0.5) * Math.PI;
    const invCos = 1 / Math.max(0.3, Math.cos(lat));
    const row = y * TEX_W;
    for (let x = 0; x < TEX_W; x++) {
      const xm = (x - 1 + TEX_W) & TEX_W_MASK;
      const xp = (x + 1) & TEX_W_MASK;
      gradU[row + x] = (heightField[row + xp] - heightField[row + xm]) * 0.5 * bumpScale * invCos;
      gradV[row + x] =
        (heightField[(y + 1) * TEX_W + x] - heightField[(y - 1) * TEX_W + x]) * 0.5 * bumpScale;
    }
  }

  return { albedo, gradU, gradV };
}

/**
 * Builds a seamless 1024x512 Solar Photosphere Convection Granulation + Sunspot map.
 */
export function buildSolarSurfaceMap(): SolarSurfaceMap {
  const size = TEX_W * TEX_H;
  const heat = new Float32Array(size);
  const spotMask = new Float32Array(size).fill(1);

  for (let y = 0; y < TEX_H; y++) {
    const v = y / TEX_H;
    for (let x = 0; x < TEX_W; x++) {
      const u = x / TEX_W;
      const plasma = periodicFbm(u, v, 8, 4, 4, 211);
      const filaments = periodicFbm(u, v, 24, 12, 3, 263);
      const granules = periodicFbm(u, v, 64, 32, 3, 307);
      const cell = Math.pow(1 - Math.abs(granules - 0.5) * 2, 1.35);
      heat[y * TEX_W + x] = Math.max(0, Math.min(1, plasma * 0.4 + filaments * 0.22 + cell * 0.46));
    }
  }

  const spots = [
    { cx: 210, cy: 310, r: 10.5 },
    { cx: 234, cy: 322, r: 5.8 },
    { cx: 560, cy: 276, r: 9.2 },
    { cx: 582, cy: 286, r: 5.0 },
    { cx: 830, cy: 336, r: 7.5 },
  ];

  for (const sp of spots) {
    const reach = Math.ceil(sp.r * 3.2);
    for (
      let y = Math.max(2, Math.floor(sp.cy - reach));
      y <= Math.min(TEX_H - 3, Math.ceil(sp.cy + reach));
      y++
    ) {
      for (let dx = -reach; dx <= reach; dx++) {
        const x = (Math.round(sp.cx) + dx + TEX_W * 2) & TEX_W_MASK;
        let rawDx = x - sp.cx;
        if (rawDx > TEX_W * 0.5) rawDx -= TEX_W;
        if (rawDx < -TEX_W * 0.5) rawDx += TEX_W;
        const d = Math.hypot(rawDx, y - sp.cy) / sp.r;
        const idx = y * TEX_W + x;
        if (d < 0.75) {
          spotMask[idx] = Math.min(spotMask[idx], 0.28 + 0.25 * (d / 0.75));
        } else if (d < 1.65) {
          const t = (d - 0.75) / 0.9;
          spotMask[idx] = Math.min(spotMask[idx], 0.53 + 0.47 * t);
        } else if (d < 2.8) {
          // Bright magnetic faculae halo around active sunspot group
          const f = 1 - Math.abs(d - 2.1) / 0.7;
          if (f > 0) heat[idx] = Math.min(1, heat[idx] + f * 0.16);
        }
      }
    }
  }

  return { heat, spotMask };
}

export interface SpherePixelTable {
  bufW: number;
  bufH: number;
  radius: number;
  centerXInBuf: number;
  centerYInBuf: number;
  count: number;
  dstIdx: Int32Array;
  texRow: Int32Array;
  lonFloat: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  nz: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  tz: Float32Array;
  lunarTerm: Float32Array;
  lommelBias: Float32Array;
  solarLimb: Float32Array;
  edgeAlpha: Uint8Array;
  offscreen: HTMLCanvasElement;
  offCtx: CanvasRenderingContext2D;
  imgData: ImageData;
  pixels32: Uint32Array;
}

/**
 * Precomputes exact 3D ray-sphere intersections, tangent vectors, and spherical `(u, v)` coordinates
 * for the visible corner quadrant of a sphere of `radius`, enabling true 3D bump-mapped crater
 * lighting at 120fps with zero seams and crisp 1px anti-aliased horizon edges.
 */
export function buildCornerSphereTable(radius: number): SpherePixelTable | null {
  // Center sits slightly past top-right `(cx = width + r * 0.10, cy = r * 0.04)`,
  // so within buffer `[0 .. bufW, 0 .. bufH]` we only need `[cx - r - 2 .. width + 24]`!
  const pad = 2;
  const bufW = Math.ceil(radius * 1.18) + pad * 2;
  const bufH = Math.ceil(radius * 1.18) + pad * 2;
  const centerXInBuf = bufW - pad - Math.round(radius * 0.06);
  const centerYInBuf = pad + Math.round(radius * 0.06);

  const offscreen = document.createElement('canvas');
  offscreen.width = bufW;
  offscreen.height = bufH;
  const offCtx = offscreen.getContext('2d');
  if (!offCtx) return null;

  const imgData = offCtx.createImageData(bufW, bufH);
  const pixels32 = new Uint32Array(imgData.data.buffer);

  // Axial tilt (-13 deg) for natural celestial inclination
  const tilt = -0.23;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  const maxPixels = bufW * bufH;
  const tmpDst = new Int32Array(maxPixels);
  const tmpRow = new Int32Array(maxPixels);
  const tmpLon = new Float32Array(maxPixels);
  const tmpNx = new Float32Array(maxPixels);
  const tmpNy = new Float32Array(maxPixels);
  const tmpNz = new Float32Array(maxPixels);
  const tmpTx = new Float32Array(maxPixels);
  const tmpTy = new Float32Array(maxPixels);
  const tmpTz = new Float32Array(maxPixels);
  const tmpLunarTerm = new Float32Array(maxPixels);
  const tmpLommelBias = new Float32Array(maxPixels);
  const tmpSolarLimb = new Float32Array(maxPixels);
  const tmpAlpha = new Uint8Array(maxPixels);

  // Directional grazing sunlight from lower-left-front so every crater rim casts crisp 3D relief
  const lx = -0.6;
  const ly = 0.44;
  const lz = 0.668;

  let count = 0;
  const invR = 1 / radius;

  for (let py = 0; py < bufH; py++) {
    const dy = py - centerYInBuf;
    for (let px = 0; px < bufW; px++) {
      const dx = px - centerXInBuf;
      const dist = Math.hypot(dx, dy);
      if (dist >= radius + 0.6) continue;

      const aa = Math.max(0, Math.min(1, radius + 0.5 - dist));
      const clampedDist = Math.min(dist, radius - 0.001);
      const scale = dist > 0.0001 ? clampedDist / dist : 0;

      const nx = dx * scale * invR;
      const ny = dy * scale * invR;
      const nz = Math.sqrt(Math.max(0.0001, 1 - nx * nx - ny * ny));

      // Rotate normal into tilted lunar/solar body frame to compute latitude & longitude
      const rx = nx * cosT - ny * sinT;
      const ry = nx * sinT + ny * cosT;
      const rz = nz;

      const lat01 = Math.asin(Math.max(-0.999, Math.min(0.999, ry))) / Math.PI + 0.5;
      const lon01 = Math.atan2(rx, rz) / (Math.PI * 2) + 0.5;

      // Unit east-longitude tangent vector in view space for 3D bump mapping
      const tLen = Math.hypot(rz, rx) || 1;
      const txBody = rz / tLen;
      const tzBody = -rx / tLen;
      const tx = txBody * cosT;
      const ty = -txBody * sinT;
      const tz = tzBody;

      tmpDst[count] = py * bufW + px;
      tmpRow[count] = Math.min(TEX_H - 1, Math.max(0, Math.floor(lat01 * TEX_H))) * TEX_W;
      tmpLon[count] = lon01 * TEX_W;
      tmpNx[count] = nx;
      tmpNy[count] = ny;
      tmpNz[count] = nz;
      tmpTx[count] = tx;
      tmpTy[count] = ty;
      tmpTz[count] = tz;
      const sphereDot = nx * lx + ny * ly + nz * lz;
      tmpLunarTerm[count] = Math.max(0, Math.min(1, (sphereDot + 0.22) * 1.15));
      tmpLommelBias[count] = nz * 0.55 + 0.18;
      tmpSolarLimb[count] = 0.36 + 0.64 * Math.pow(nz, 0.62);
      tmpAlpha[count] = Math.round(aa * 255);
      count++;
    }
  }

  return {
    bufW,
    bufH,
    radius,
    centerXInBuf,
    centerYInBuf,
    count,
    dstIdx: tmpDst.subarray(0, count),
    texRow: tmpRow.subarray(0, count),
    lonFloat: tmpLon.subarray(0, count),
    nx: tmpNx.subarray(0, count),
    ny: tmpNy.subarray(0, count),
    nz: tmpNz.subarray(0, count),
    tx: tmpTx.subarray(0, count),
    ty: tmpTy.subarray(0, count),
    tz: tmpTz.subarray(0, count),
    lunarTerm: tmpLunarTerm.subarray(0, count),
    lommelBias: tmpLommelBias.subarray(0, count),
    solarLimb: tmpSolarLimb.subarray(0, count),
    edgeAlpha: tmpAlpha.subarray(0, count),
    offscreen,
    offCtx,
    imgData,
    pixels32,
  };
}

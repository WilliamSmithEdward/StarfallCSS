interface Star {
  x: number;
  y: number;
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

export interface StarfieldController {
  triggerShower(count?: number): void;
  destroy(): void;
}

/**
 * Lightweight ambient Starfall canvas backdrop with gentle twinkling stars
 * and occasional shooting stars. Respects prefers-reduced-motion and adapts to light/dark themes.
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
  const meteors: Meteor[] = [];
  let rafId = 0;
  let nextAutoMeteorAt = performance.now() + 1400;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.min(110, Math.max(45, Math.floor((width * height) / 17000)));
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height * 0.92,
      r: Math.random() * 1.45 + 0.45,
      alpha: Math.random() * 0.55 + 0.2,
      twinkleSpeed: Math.random() * 0.0022 + 0.0008,
      phase: Math.random() * Math.PI * 2,
    }));
  };

  const spawnMeteor = (spreadTop = true) => {
    const startX = spreadTop
      ? Math.random() * width * 0.85 + width * 0.1
      : Math.random() * width * 0.7 + width * 0.15;
    const startY = Math.random() * (height * 0.35);
    const angle = (Math.PI / 180) * (205 + Math.random() * 18);
    const speed = 9 + Math.random() * 5;
    meteors.push({
      x: startX,
      y: startY,
      vx: Math.cos(angle) * speed,
      vy: -Math.sin(angle) * speed,
      len: 75 + Math.random() * 55,
      life: 0,
      maxLife: 42 + Math.floor(Math.random() * 22),
    });
  };

  const readAccentRgb = (): { isDark: boolean; primary: string; accent: string } => {
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const computed = getComputedStyle(document.documentElement);
    const primary = computed.getPropertyValue('--sf-color-primary').trim() || '#818cf8';
    const accent = computed.getPropertyValue('--sf-color-accent').trim() || '#22d3ee';
    return { isDark, primary, accent };
  };

  const drawFrame = (now: number) => {
    ctx.clearRect(0, 0, width, height);
    const { isDark, primary, accent } = readAccentRgb();

    // Draw twinkling starfield
    for (const s of stars) {
      const twinkle = reducedMotion
        ? 1
        : 0.62 + 0.38 * Math.sin(now * s.twinkleSpeed + s.phase);
      const a = s.alpha * twinkle * (isDark ? 0.9 : 0.28);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? `rgba(226, 232, 240, ${a})` : `rgba(79, 70, 229, ${a})`;
      ctx.fill();
    }

    if (!reducedMotion) {
      if (now >= nextAutoMeteorAt && meteors.length < 3) {
        spawnMeteor(true);
        nextAutoMeteorAt = now + 2600 + Math.random() * 3400;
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
        grad.addColorStop(0, isDark ? '#ffffff' : primary);
        grad.addColorStop(0.35, accent);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.save();
        ctx.globalAlpha = opacity * (isDark ? 0.85 : 0.45);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();

        // Glowing head
        ctx.beginPath();
        ctx.arc(m.x, m.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? '#ffffff' : primary;
        ctx.fill();
        ctx.restore();

        if (m.life >= m.maxLife || m.x < -120 || m.y > height + 120) {
          meteors.splice(i, 1);
        }
      }

      rafId = window.requestAnimationFrame(drawFrame);
    }
  };

  resize();
  window.addEventListener('resize', resize);
  rafId = window.requestAnimationFrame(drawFrame);

  return {
    triggerShower(count = 5) {
      if (reducedMotion) return;
      for (let i = 0; i < count; i++) {
        window.setTimeout(() => spawnMeteor(false), i * 130);
      }
    },
    destroy() {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    },
  };
}

import { sfSet, splitSfTokens, type SfDictionary } from './dom.js';

export interface SfSpringOptions {
  /** Hooke's law spring stiffness. Defaults to 190. */
  stiffness?: number;
  /** Velocity damping factor. Defaults to 20. */
  damping?: number;
  /** Settlement threshold. Defaults to 0.05. */
  precision?: number;
  /** Optional fixed decimal places (e.g. `1` formats `503` as `'503.0'` to prevent readout width jitter). */
  decimals?: number;
  /** Optional unit suffixes per key, e.g. `{ $rx: 'deg', $mx: 'px' }`. */
  units?: Record<string, string>;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
  /** Optional callback invoked after each spring frame updates the element. */
  onUpdate?: (formatted: Record<string, string>, attrValue: string) => void;
}

export interface SfSpringController<K extends string = string> {
  /** Animates smoothly toward new numeric target values using velocity-preserving spring physics. */
  to(targets: Partial<Record<K, number>>): void;
  /** Immediately snaps current position and target to the given values with zero velocity. */
  snap(values: Partial<Record<K, number>>): void;
  /** Updates stiffness or damping live on the fly. */
  setConfig(config: Pick<SfSpringOptions, 'stiffness' | 'damping'>): void;
  /** Advances the physics simulation manually by `dtSeconds` (useful in tests). */
  step(dtSeconds: number): boolean;
  /** Cancels any active animation frame loop. */
  destroy(): void;
}

export interface SfPointerOptions {
  /** Optional max 3D tilt angle in degrees (binds `$rx` and `$ry` when > 0). */
  tilt?: number;
  /** Spring stiffness. Defaults to 165. */
  stiffness?: number;
  /** Spring damping. Defaults to 18. */
  damping?: number;
  /** Fixed decimal places for formatted coordinates/angles. Defaults to 1 (tenths place). */
  decimals?: number;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
  /** Callback fired on each spring frame. */
  onUpdate?: (formatted: Record<string, string>, attrValue: string) => void;
}

export interface SfPointerController {
  spring: SfSpringController<string>;
  setConfig(config: Pick<SfSpringOptions, 'stiffness' | 'damping'>): void;
  destroy(): void;
}

export interface SfScrollOptions {
  /** Track whole-page scroll progress ('page') or element viewport traversal ('element'). Defaults to 'element'. */
  mode?: 'page' | 'element';
  /** Token/variable key written onto data-sf. Defaults to '$progress'. */
  varName?: string;
  /** Also sync `el.style.width` to `${pct}%` for zero-rule 120fps reading progress bars. */
  bindWidth?: boolean;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
  /** Callback fired when scroll progress updates (0..1). */
  onUpdate?: (progress: number, attrValue: string) => void;
}

export interface SfScrollController {
  refresh(): void;
  destroy(): void;
}

/**
 * Zero-dependency velocity-preserving Hooke's-law spring physics controller
 * that drives numeric `$vars` or tokens directly on an element's `data-sf` attribute.
 */
export function sfSpring<T extends Record<string, number>>(
  el: Element,
  initial: T,
  options: SfSpringOptions = {}
): SfSpringController<Extract<keyof T, string>> {
  type K = Extract<keyof T, string>;
  let stiffness = options.stiffness ?? 190;
  let damping = options.damping ?? 20;
  const precision = options.precision ?? 0.05;
  const decimals = options.decimals;
  const roundFactor = 10 ** (decimals ?? 1);
  const units = options.units ?? {};
  const attribute = options.attribute ?? 'data-sf';

  const keys = Object.keys(initial) as K[];
  const current: Record<string, number> = { ...initial };
  const target: Record<string, number> = { ...initial };
  const velocity: Record<string, number> = {};
  for (const k of keys) velocity[k] = 0;

  let rafId = 0;
  let running = false;
  let lastTime = 0;

  const commitToDom = () => {
    const formatted: Record<string, string> = {};
    for (const k of keys) {
      const rounded = Math.round(current[k] * roundFactor) / roundFactor;
      const safeNum = Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
      const numStr = decimals !== undefined ? safeNum.toFixed(decimals) : String(safeNum);
      const unit = Object.hasOwn(units, k) ? units[k] : '';
      formatted[k] = `${numStr}${unit}`;
    }
    const nextAttr = sfSet(el, formatted, attribute);
    options.onUpdate?.(formatted, nextAttr);
  };

  const step = (dtSeconds: number): boolean => {
    const dt = Math.min(0.032, Math.max(0.001, dtSeconds));
    let stillMoving = false;

    for (const k of keys) {
      const disp = target[k] - current[k];
      const force = stiffness * disp - damping * velocity[k];
      velocity[k] += force * dt;
      current[k] += velocity[k] * dt;

      if (Math.abs(velocity[k]) > precision || Math.abs(target[k] - current[k]) > precision) {
        stillMoving = true;
      } else {
        current[k] = target[k];
        velocity[k] = 0;
      }
    }

    commitToDom();
    return stillMoving;
  };

  const tick = (now: number) => {
    const dt = lastTime > 0 ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    const moving = step(dt);
    if (moving) {
      rafId = requestAnimationFrame(tick);
    } else {
      running = false;
      lastTime = 0;
    }
  };

  commitToDom();

  return {
    to(nextTargets) {
      for (const [k, v] of Object.entries(nextTargets)) {
        if (typeof v === 'number' && !Number.isNaN(v)) {
          if (!Object.hasOwn(current, k)) {
            keys.push(k as K);
            current[k] = v;
            velocity[k] = 0;
          }
          target[k] = v;
        }
      }

      if (typeof requestAnimationFrame === 'undefined') {
        for (const k of keys) {
          current[k] = target[k];
          velocity[k] = 0;
        }
        commitToDom();
        return;
      }

      if (!running) {
        running = true;
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
      }
    },
    snap(values) {
      for (const [k, v] of Object.entries(values)) {
        if (typeof v === 'number' && !Number.isNaN(v)) {
          if (!Object.hasOwn(current, k)) keys.push(k as K);
          current[k] = v;
          target[k] = v;
          velocity[k] = 0;
        }
      }
      if (running) {
        const allSettled = keys.every(
          (k) => Math.abs(velocity[k]) <= precision && Math.abs(target[k] - current[k]) <= precision
        );
        if (allSettled) {
          if (typeof cancelAnimationFrame !== 'undefined') {
            cancelAnimationFrame(rafId);
          }
          running = false;
          lastTime = 0;
        }
      }
      commitToDom();
    },
    setConfig(cfg) {
      if (cfg.stiffness !== undefined) stiffness = cfg.stiffness;
      if (cfg.damping !== undefined) damping = cfg.damping;
    },
    step,
    destroy() {
      if (running && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(rafId);
      }
      running = false;
    },
  };
}

/**
 * One-line spring-physics pointer & optional 3D tilt tracker.
 * Binds `$mx` (`px`), `$my` (`px`), and (when `tilt` > 0) `$rx` (`deg`) & `$ry` (`deg`) onto `data-sf`.
 */
export function sfPointer(el: Element, options: SfPointerOptions = {}): SfPointerController {
  const tilt = options.tilt ?? 0;
  const attribute = options.attribute ?? 'data-sf';
  const rectInit =
    typeof el.getBoundingClientRect === 'function'
      ? el.getBoundingClientRect()
      : { width: 320, height: 200 };
  const cx = Math.round((rectInit.width || 320) * 0.5);
  const cy = Math.round((rectInit.height || 200) * 0.5);

  const initial: Record<string, number> =
    tilt > 0 ? { $rx: 0, $ry: 0, $mx: cx, $my: cy } : { $mx: cx, $my: cy };
  const units: Record<string, string> =
    tilt > 0 ? { $rx: 'deg', $ry: 'deg', $mx: 'px', $my: 'px' } : { $mx: 'px', $my: 'px' };

  const spring = sfSpring(el, initial, {
    stiffness: options.stiffness ?? 165,
    damping: options.damping ?? 18,
    decimals: options.decimals ?? 1,
    units,
    attribute,
    onUpdate: options.onUpdate,
  });

  const onMove = (ev: Event) => {
    const e = ev as PointerEvent;
    const r = el.getBoundingClientRect();
    const lx = e.clientX - r.left;
    const ly = e.clientY - r.top;
    const next: Record<string, number> = {
      $mx: Math.round(lx),
      $my: Math.round(ly),
    };
    if (tilt > 0) {
      const nx = lx / Math.max(1, r.width);
      const ny = ly / Math.max(1, r.height);
      next.$rx = (ny - 0.5) * -2 * tilt;
      next.$ry = (nx - 0.5) * 2 * tilt;
    }
    spring.to(next);
  };

  const onLeave = (ev?: Event) => {
    if ((ev as PointerEvent | undefined)?.pointerType === 'touch') {
      return;
    }
    const r = el.getBoundingClientRect();
    const next: Record<string, number> = {
      $mx: Math.round(r.width * 0.5),
      $my: Math.round(r.height * 0.5),
    };
    if (tilt > 0) {
      next.$rx = 0;
      next.$ry = 0;
    }
    spring.to(next);
  };

  const onTouchRelease = (ev: Event) => {
    if (tilt <= 0 || (ev as PointerEvent).pointerType !== 'touch') return;
    spring.to({ $rx: 0, $ry: 0 });
  };

  if (typeof el.addEventListener === 'function') {
    el.addEventListener('pointerdown', onMove);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    if (tilt > 0) {
      el.addEventListener('pointerup', onTouchRelease);
      el.addEventListener('pointercancel', onTouchRelease);
    }
  }

  return {
    spring,
    setConfig: (cfg) => spring.setConfig(cfg),
    destroy() {
      if (typeof el.removeEventListener === 'function') {
        el.removeEventListener('pointerdown', onMove);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerleave', onLeave);
        if (tilt > 0) {
          el.removeEventListener('pointerup', onTouchRelease);
          el.removeEventListener('pointercancel', onTouchRelease);
        }
      }
      spring.destroy();
    },
  };
}

/**
 * One-line passive rAF-throttled scroll progress binder (`0%..100%`).
 */
export function sfScroll(el: Element, options: SfScrollOptions = {}): SfScrollController {
  const mode = options.mode ?? 'element';
  const varName = options.varName ?? '$progress';
  const attribute = options.attribute ?? 'data-sf';
  let rafId = 0;
  let scheduled = false;
  let lastPct = '';

  const computeAndApply = () => {
    scheduled = false;
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    let ratio = 0;
    if (mode === 'page') {
      const docEl = document.documentElement;
      const maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
      ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    } else if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      const total = window.innerHeight + r.height;
      ratio = Math.min(1, Math.max(0, (window.innerHeight - r.top) / Math.max(1, total)));
    }

    const pct = `${Math.round(ratio * 1000) / 10}%`;
    if (pct === lastPct) return;
    lastPct = pct;
    const nextAttr = sfSet(el, { [varName]: pct }, attribute);
    if (options.bindWidth && typeof HTMLElement !== 'undefined' && el instanceof HTMLElement) {
      el.style.width = pct;
    }
    options.onUpdate?.(ratio, nextAttr);
  };

  const onScroll = () => {
    if (!scheduled && typeof window !== 'undefined') {
      scheduled = true;
      rafId = window.requestAnimationFrame(computeAndApply);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    computeAndApply();
  }

  return {
    refresh: computeAndApply,
    destroy() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onScroll);
        if (scheduled) {
          window.cancelAnimationFrame(rafId);
          scheduled = false;
        }
      }
    },
  };
}

/**
 * Wraps a `data-sf` mutation or DOM layout callback inside the native W3C View Transitions API
 * (`document.startViewTransition`) with automatic reduced-motion and legacy browser fallback.
 */
export function sfMorph(
  elOrMutator: Element | (() => void),
  updates?: string | SfDictionary,
  attribute: string = 'data-sf'
): Promise<void> {
  const applyMutation = () => {
    if (typeof elOrMutator === 'function') {
      elOrMutator();
      return;
    }
    if (typeof updates === 'string') {
      elOrMutator.setAttribute(attribute, updates);
    } else if (updates && typeof updates === 'object') {
      sfSet(elOrMutator, updates, attribute);
    }
  };

  const docWithVT =
    typeof document !== 'undefined'
      ? (document as Document & {
          startViewTransition?: (cb: () => void) => { finished: Promise<void> };
        })
      : null;

  const reduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (docWithVT && typeof docWithVT.startViewTransition === 'function' && !reduced) {
    try {
      const vt = docWithVT.startViewTransition(applyMutation);
      return vt.finished.catch(() => {});
    } catch {
      applyMutation();
      return Promise.resolve();
    }
  }

  applyMutation();
  return Promise.resolve();
}

export interface SfStaggerOptions {
  /** Delay increment per element in milliseconds. Defaults to 60. */
  stepMs?: number;
  /** Starting delay in milliseconds. Defaults to 0. */
  initialMs?: number;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
}

/**
 * Choreographs a list of elements (or CSS selector) with staggered entrance tokens and delays.
 */
export function sfStagger(
  elementsOrSelector: string | Iterable<Element> | ArrayLike<Element>,
  tokens: string,
  options: SfStaggerOptions = {}
): Element[] {
  const stepMs = options.stepMs ?? 60;
  const initialMs = options.initialMs ?? 0;
  const attribute = options.attribute ?? 'data-sf';

  const list: Element[] =
    typeof elementsOrSelector === 'string'
      ? typeof document !== 'undefined'
        ? Array.from(document.querySelectorAll(elementsOrSelector))
        : []
      : Array.from(elementsOrSelector);

  const flagUpdates: SfDictionary = {};
  for (const tok of splitSfTokens(tokens)) {
    if (tok === '|') continue;
    const colon = tok.indexOf(':');
    const paren = tok.indexOf('(');
    if (
      (tok.startsWith('$') || tok.startsWith('--')) &&
      colon > 1 &&
      (paren === -1 || colon < paren)
    ) {
      flagUpdates[tok.slice(0, colon)] = tok.slice(colon + 1);
    } else {
      flagUpdates[tok] = true;
    }
  }

  list.forEach((el, idx) => {
    const delayMs = initialMs + idx * stepMs;
    sfSet(el, { ...flagUpdates, delay: `${delayMs}ms` }, attribute);
  });

  return list;
}

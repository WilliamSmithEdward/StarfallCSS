export type SfDictionary = Record<string, boolean | string | number | null | undefined>;
export type SfInput =
  | string
  | number
  | boolean
  | null
  | undefined
  | SfDictionary
  | SfInput[];

export interface SfSpringOptions {
  /** Hooke's law spring stiffness. Defaults to 190. */
  stiffness?: number;
  /** Velocity damping factor. Defaults to 20. */
  damping?: number;
  /** Settlement threshold. Defaults to 0.05. */
  precision?: number;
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

function formatSfPair(key: string, val: string | number): string {
  return `${key}:${String(val).trim().replace(/\s+/g, '_')}`;
}

function sfJoin(...inputs: SfInput[]): string {
  const out: string[] = [];

  const pushInput = (item: SfInput): void => {
    if (item === null || item === undefined || typeof item === 'boolean') {
      return;
    }

    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed);
      return;
    }

    if (typeof item === 'number') {
      if (!Number.isNaN(item)) out.push(String(item));
      return;
    }

    if (Array.isArray(item)) {
      for (const sub of item) {
        pushInput(sub);
      }
      return;
    }

    if (typeof item === 'object') {
      for (const [key, val] of Object.entries(item)) {
        if (val === null || val === undefined || val === false || val === '') {
          continue;
        }
        if (val === true) {
          out.push(key);
        } else {
          out.push(formatSfPair(key, val));
        }
      }
    }
  };

  for (const input of inputs) {
    pushInput(input);
  }

  return out.join(' ');
}

/**
 * Formats a dictionary of reactive template variables with leading `$` prefixes:
 * `sf.vars({ x: '180px', hue: '#22d3ee' })` -> `'$x:180px $hue:#22d3ee'`
 */
function sfVars(vars: Record<string, string | number | null | undefined>): string {
  const parts: string[] = [];
  for (const [rawKey, val] of Object.entries(vars)) {
    if (val === null || val === undefined || val === '') continue;
    const key = rawKey.startsWith('$') || rawKey.startsWith('--') ? rawKey : `$${rawKey}`;
    parts.push(formatSfPair(key, val));
  }
  return parts.join(' ');
}

function syncInlineCustomProperty(el: Element, key: string, value: string | null): void {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return;
  if (!key.startsWith('$') && !key.startsWith('--')) return;
  const cssVar = key.startsWith('--')
    ? key
    : `--sf-${key.slice(1).replace(/\./g, '-')}`;
  if (value === null) {
    el.style.removeProperty(cssVar);
  } else {
    el.style.setProperty(cssVar, value.replace(/_/g, ' '));
  }
}

/**
 * Updates boolean flags and dynamic `key:value` or `$var:value` tokens in-place
 * on an element's `data-sf` attribute without clobbering existing static tokens.
 * Also fast-paths `$var` updates onto CSS custom properties for 120fps animations.
 */
function sfSet(
  el: Element,
  updates: SfDictionary,
  attribute: string = 'data-sf'
): string {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = current
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const [key, val] of Object.entries(updates)) {
    if (typeof val === 'boolean' || val === null || val === undefined || val === '') {
      const idx = tokens.findIndex(
        (t) => t === key || t.startsWith(`${key}:`)
      );
      if (val === true) {
        if (idx === -1) tokens.push(key);
        else tokens[idx] = key;
      } else {
        if (idx !== -1) tokens.splice(idx, 1);
        syncInlineCustomProperty(el, key, null);
      }
    } else {
      const formatted = formatSfPair(key, val);
      const prefix = `${key}:`;
      const idx = tokens.findIndex((t) => t === key || t.startsWith(prefix));
      if (idx === -1) {
        tokens.push(formatted);
      } else {
        tokens[idx] = formatted;
      }
      syncInlineCustomProperty(el, key, String(val));
    }
  }

  const next = tokens.join(' ');
  el.setAttribute(attribute, next);
  return next;
}

/**
 * Toggles a single flag or variant token on an element's `data-sf` attribute,
 * returning `true` if the token is now present and `false` otherwise.
 */
function sfToggle(
  el: Element,
  token: string,
  force?: boolean,
  attribute: string = 'data-sf'
): boolean {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = current
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const exists = tokens.includes(token);
  const shouldHave = force !== undefined ? force : !exists;

  if (shouldHave && !exists) {
    tokens.push(token);
    el.setAttribute(attribute, tokens.join(' '));
  } else if (!shouldHave && exists) {
    const filtered = tokens.filter((t) => t !== token);
    el.setAttribute(attribute, filtered.join(' '));
  }

  return shouldHave;
}

export type WidenSfState<T> = {
  [K in keyof T]: T[K] extends boolean
    ? boolean
    : T[K] extends number
      ? number
      : T[K] extends string
        ? string
        : T[K];
};

/**
 * Creates a reactive JS Proxy bound to an element's `data-sf` attribute.
 * Mutating any property (`ui.loading = true`, `ui.$pct = '85%'`) updates the DOM automatically.
 */
function sfState<T extends SfDictionary>(
  el: Element,
  initial: T,
  attribute: string = 'data-sf'
): WidenSfState<T> {
  const store: SfDictionary = { ...initial };
  sfSet(el, store, attribute);

  return new Proxy(store as WidenSfState<T>, {
    set(target, prop, value) {
      if (typeof prop === 'string') {
        (target as SfDictionary)[prop] = value;
        sfSet(el, { [prop]: value }, attribute);
      }
      return true;
    },
    deleteProperty(target, prop) {
      if (typeof prop === 'string') {
        delete (target as SfDictionary)[prop];
        sfSet(el, { [prop]: null }, attribute);
      }
      return true;
    },
  });
}

/**
 * Zero-dependency velocity-preserving Hooke's-law spring physics controller
 * that drives numeric `$vars` or tokens directly on an element's `data-sf` attribute.
 */
function sfSpring<T extends Record<string, number>>(
  el: Element,
  initial: T,
  options: SfSpringOptions = {}
): SfSpringController<Extract<keyof T, string>> {
  type K = Extract<keyof T, string>;
  let stiffness = options.stiffness ?? 190;
  let damping = options.damping ?? 20;
  const precision = options.precision ?? 0.05;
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
      const rounded = Math.round(current[k] * 10) / 10;
      formatted[k] = `${rounded}${units[k] ?? ''}`;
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
          if (!(k in current)) {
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
          if (!(k in current)) keys.push(k as K);
          current[k] = v;
          target[k] = v;
          velocity[k] = 0;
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
function sfPointer(el: Element, options: SfPointerOptions = {}): SfPointerController {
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
    tilt > 0
      ? { $rx: 'deg', $ry: 'deg', $mx: 'px', $my: 'px' }
      : { $mx: 'px', $my: 'px' };

  const spring = sfSpring(el, initial, {
    stiffness: options.stiffness ?? 165,
    damping: options.damping ?? 18,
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

  const onLeave = () => {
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

  if (typeof el.addEventListener === 'function') {
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
  }

  return {
    spring,
    setConfig: (cfg) => spring.setConfig(cfg),
    destroy() {
      if (typeof el.removeEventListener === 'function') {
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerleave', onLeave);
      }
      spring.destroy();
    },
  };
}

/**
 * One-line passive rAF-throttled scroll progress binder (`0%..100%`).
 */
function sfScroll(el: Element, options: SfScrollOptions = {}): SfScrollController {
  const mode = options.mode ?? 'element';
  const varName = options.varName ?? '$progress';
  const attribute = options.attribute ?? 'data-sf';
  let rafId = 0;
  let scheduled = false;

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
        if (scheduled) window.cancelAnimationFrame(rafId);
      }
    },
  };
}

/**
 * Wraps a `data-sf` mutation or DOM layout callback inside the native W3C View Transitions API
 * (`document.startViewTransition`) with automatic reduced-motion and legacy browser fallback.
 */
function sfMorph(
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

export interface SfHelper {
  (...inputs: SfInput[]): string;
  vars: typeof sfVars;
  set: typeof sfSet;
  toggle: typeof sfToggle;
  state: typeof sfState;
  spring: typeof sfSpring;
  pointer: typeof sfPointer;
  scroll: typeof sfScroll;
  morph: typeof sfMorph;
}

export const sf: SfHelper = Object.assign(sfJoin, {
  vars: sfVars,
  set: sfSet,
  toggle: sfToggle,
  state: sfState,
  spring: sfSpring,
  pointer: sfPointer,
  scroll: sfScroll,
  morph: sfMorph,
});

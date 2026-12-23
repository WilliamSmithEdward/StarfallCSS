export type SfDictionaryValue =
  | boolean
  | string
  | number
  | ReadonlyArray<string | false | null | undefined>
  | null
  | undefined;
export type SfDictionary = Record<string, SfDictionaryValue>;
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

function splitSfTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(' || ch === '[') {
      depth++;
      current += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      current += ch;
      continue;
    }
    if (depth === 0 && /\s/.test(ch)) {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }

  const trailing = current.trim();
  if (trailing) tokens.push(trailing);
  return tokens;
}

function formatSfPair(
  key: string,
  val: string | number | ReadonlyArray<string | false | null | undefined>
): string | null {
  if (Array.isArray(val)) {
    const active = val
      .map((v) => (typeof v === 'string' ? v.trim() : ''))
      .filter(Boolean);
    return active.length > 0 ? `${key}:(${active.join(' ')})` : null;
  }
  const str = String(val).trim();
  if (!str) return null;
  if (str.startsWith('(') && str.endsWith(')')) {
    return `${key}:${str.replace(/\s+/g, ' ')}`;
  }
  return `${key}:${str.replace(/\s+/g, '_')}`;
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
          const formatted = formatSfPair(key, val);
          if (formatted) out.push(formatted);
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
    const pair = formatSfPair(key, val);
    if (pair) parts.push(pair);
  }
  return parts.join(' ');
}

function toSfCssVar(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.startsWith('--')) return trimmed;
  const clean = trimmed.replace(/^\$/, '');
  return `--sf-${clean.replace(/(\d)\.(\d)/g, '$1_$2').replace(/\./g, '-')}`;
}

function decodeInlineVarValue(value: string): string {
  if (!value.includes('_')) return value;
  let out = '';
  let preserveDepth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (
      preserveDepth === 0 &&
      (value.startsWith('url(', i) || value.startsWith('var(', i))
    ) {
      out += value.slice(i, i + 4);
      i += 3;
      preserveDepth = 1;
      continue;
    }
    if (preserveDepth > 0) {
      if (ch === '(') preserveDepth++;
      else if (ch === ')') preserveDepth--;
      out += ch;
      continue;
    }
    out += ch === '_' ? ' ' : ch;
  }
  return out;
}

function syncInlineCustomProperty(el: Element, key: string, value: string | null): void {
  if (typeof HTMLElement === 'undefined' || !(el instanceof HTMLElement)) return;
  if (!key.startsWith('$') && !key.startsWith('--')) return;
  const cssVar = toSfCssVar(key);
  if (value === null) {
    el.style.removeProperty(cssVar);
  } else {
    const cleanVal = decodeInlineVarValue(value);
    if (el.style.getPropertyValue(cssVar) !== cleanVal) {
      el.style.setProperty(cssVar, cleanVal);
    }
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
  const tokens = splitSfTokens(current);

  for (const [key, val] of Object.entries(updates)) {
    if (typeof val === 'boolean' || val === null || val === undefined || val === '') {
      const keyParts = splitSfTokens(key).filter((t) => t !== '|');
      if (keyParts.length > 1) {
        for (const part of keyParts) {
          const pIdx = tokens.indexOf(part);
          if (val === true) {
            if (pIdx === -1) tokens.push(part);
          } else if (pIdx !== -1) {
            tokens.splice(pIdx, 1);
          }
        }
        continue;
      }

      const singleKey = keyParts[0] ?? key;
      const idx = tokens.findIndex(
        (t) => t === singleKey || t.startsWith(`${singleKey}:`)
      );
      if (val === true) {
        if (idx === -1) tokens.push(singleKey);
        else tokens[idx] = singleKey;
      } else {
        if (idx !== -1) tokens.splice(idx, 1);
        syncInlineCustomProperty(el, singleKey, null);
      }
    } else {
      const formatted = formatSfPair(key, val);
      const prefix = `${key}:`;
      const idx = tokens.findIndex((t) => t === key || t.startsWith(prefix));
      if (!formatted) {
        if (idx !== -1) tokens.splice(idx, 1);
        syncInlineCustomProperty(el, key, null);
      } else {
        if (idx === -1) {
          tokens.push(formatted);
        } else {
          tokens[idx] = formatted;
        }
        if (!Array.isArray(val)) {
          syncInlineCustomProperty(el, key, String(val));
        }
      }
    }
  }

  const next = tokens.join(' ');
  if (next !== current) {
    el.setAttribute(attribute, next);
  }
  return next;
}

/**
 * Toggles a single flag, grouped modifier, or space-separated token list on an element's
 * `data-sf` attribute, returning `true` if active and `false` otherwise.
 */
function sfToggle(
  el: Element,
  token: string,
  force?: boolean,
  attribute: string = 'data-sf'
): boolean {
  const current = el.getAttribute(attribute) ?? '';
  const tokens = splitSfTokens(current);
  const targets = splitSfTokens(token).filter((t) => t !== '|');
  if (targets.length === 0) return false;

  const allExist = targets.every((t) => tokens.includes(t));
  const shouldHave = force !== undefined ? force : !allExist;

  if (shouldHave) {
    let changed = false;
    for (const t of targets) {
      if (!tokens.includes(t)) {
        tokens.push(t);
        changed = true;
      }
      if (t.startsWith('$') || t.startsWith('--')) {
        const colonIdx = t.indexOf(':');
        if (colonIdx > 1) syncInlineCustomProperty(el, t.slice(0, colonIdx), t.slice(colonIdx + 1));
      }
    }
    if (changed) el.setAttribute(attribute, tokens.join(' '));
  } else {
    for (const t of targets) {
      if (t.startsWith('$') || t.startsWith('--')) {
        const colonIdx = t.indexOf(':');
        syncInlineCustomProperty(el, colonIdx > 1 ? t.slice(0, colonIdx) : t, null);
      }
    }
    const filtered = tokens.filter((t) => !targets.includes(t));
    if (filtered.length !== tokens.length) {
      el.setAttribute(attribute, filtered.join(' '));
    }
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
function sfScroll(el: Element, options: SfScrollOptions = {}): SfScrollController {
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

export type SfVariantEntry = Record<string, string> | readonly string[] | boolean | string;

export type SfVariantMap = Record<string, SfVariantEntry>;

export type SfResolveVariantProp<E extends SfVariantEntry> = E extends readonly (infer Item extends string)[]
  ? Item
  : E extends boolean | string
    ? boolean
    : E extends Record<string, string>
      ? 'true' extends keyof E
        ? 'false' extends keyof E
          ? boolean | Extract<keyof E, string>
          : boolean | Exclude<Extract<keyof E, string>, 'true'>
        : Extract<keyof E, string>
      : never;

export type SfInferVariants<V extends SfVariantMap> = {
  [K in keyof V]?: SfResolveVariantProp<V[K]> | null | undefined;
};

export interface SfCompoundRule<V extends SfVariantMap> {
  when: Partial<SfInferVariants<V>>;
  apply: string;
}

export interface SfRecipeConfig<V extends SfVariantMap> {
  variants?: V;
  defaults?: Partial<SfInferVariants<V>>;
  compound?: Array<SfCompoundRule<V>>;
}

export interface SfRecipeFn<V extends SfVariantMap> {
  (props?: SfInferVariants<V>, ...overrides: SfInput[]): string;
  readonly base: string;
  readonly config: SfRecipeConfig<V>;
}

/** Extracts the strongly-typed variant props object from an `sf.create(...)` component recipe. */
export type SfVariantProps<R> = R extends SfRecipeFn<infer V> ? SfInferVariants<V> : never;

/**
 * Type-safe component variant recipe factory that replaces `cva` + `clsx` + `tailwind-merge`.
 * Supports concise array (`tone: ['primary', 'danger']`), boolean (`pill: true`), and
 * token-string (`elevated: 'shadow:lg hover:lift'`) shorthands alongside key-to-token object maps.
 * Caller overrides appended as extra arguments automatically win via Starfall's native `@layer` ladder.
 */
function sfCreate<const V extends SfVariantMap = Record<string, never>>(
  base: string,
  config: SfRecipeConfig<V> = {}
): SfRecipeFn<V> {
  const variants = (config.variants ?? {}) as V;
  const defaults = (config.defaults ?? {}) as Partial<SfInferVariants<V>>;
  const compound = config.compound ?? [];

  const fn = (props?: SfInferVariants<V>, ...overrides: SfInput[]): string => {
    const resolvedProps: Record<string, unknown> = Object.assign(
      Object.create(null) as Record<string, unknown>,
      defaults
    );
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v !== undefined && v !== null) {
          resolvedProps[k] = v;
        }
      }
    }

    const segments: string[] = [];
    if (base.trim()) segments.push(base.trim());

    for (const [variantKey, entry] of Object.entries(variants)) {
      const rawChoice = resolvedProps[variantKey];
      if (rawChoice === undefined || rawChoice === null) continue;

      if (Array.isArray(entry)) {
        const strChoice = String(rawChoice).trim();
        if (strChoice && entry.includes(strChoice)) {
          segments.push(strChoice);
        }
      } else if (typeof entry === 'boolean') {
        if (entry && rawChoice === true && variantKey.trim()) {
          segments.push(variantKey.trim());
        }
      } else if (typeof entry === 'string') {
        if (rawChoice === true && entry.trim()) {
          segments.push(entry.trim());
        }
      } else if (typeof entry === 'object' && entry !== null) {
        const choiceKey = String(rawChoice);
        const mapped = Object.hasOwn(entry, choiceKey)
          ? (entry as Record<string, string>)[choiceKey]
          : undefined;
        if (mapped && mapped.trim()) {
          segments.push(mapped.trim());
        }
      }
    }

    for (const rule of compound) {
      const matchesAll = Object.entries(rule.when).every(
        ([k, expected]) => resolvedProps[k] === expected
      );
      if (matchesAll && rule.apply.trim()) {
        segments.push(rule.apply.trim());
      }
    }

    const overrideStr = sfJoin(...overrides);
    if (overrideStr) {
      return segments.length > 0 ? `${segments.join(' ')} | ${overrideStr}` : overrideStr;
    }
    return segments.join(' ');
  };

  return Object.assign(fn, { base, config });
}

export interface SfThemeInput {
  [key: string]: string | number | SfThemeInput | null | undefined;
}

export interface SfThemeOptions {
  /** Element to apply CSS custom properties onto. Defaults to `document.documentElement`. */
  target?: HTMLElement;
  /** Optional `data-theme` mode ('dark' | 'light') to set on the target element. */
  mode?: 'dark' | 'light';
  /** Optional opt-in to auto-derive WCAG AA `color.brand` & `color.on-brand` from `color.primary`. Defaults to false (use `sf.brand()` for 1-line seed derivation). */
  autoBrand?: boolean;
}

export interface SfBrandOptions extends SfThemeOptions {
  /** Optional `$color.secondary` seed hex (auto-adjusted for foreground contrast when provided). */
  secondary?: string;
}

export interface SfThemeHandle {
  applied: Record<string, string>;
  reset(): void;
}

export type SfRgbTuple = [number, number, number];

export function parseHexRgb(hex: string): SfRgbTuple | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function rgbToHex([r, g, b]: SfRgbTuple): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function relativeLuminance([r, g, b]: SfRgbTuple): number {
  const chan = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

export function wcagContrastRatio(a: SfRgbTuple, b: SfRgbTuple): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export function ensureWcagContrast(
  fg: SfRgbTuple,
  bg: SfRgbTuple,
  minRatio: number,
  preferLighter: boolean
): string {
  if (wcagContrastRatio(fg, bg) >= minRatio) return rgbToHex(fg);
  const pole: SfRgbTuple = preferLighter ? [255, 255, 255] : [0, 0, 0];
  let lo = 0;
  let hi = 1;
  let best = pole;
  for (let step = 0; step < 14; step++) {
    const mid = (lo + hi) / 2;
    const candidate: SfRgbTuple = [
      fg[0] + (pole[0] - fg[0]) * mid,
      fg[1] + (pole[1] - fg[1]) * mid,
      fg[2] + (pole[2] - fg[2]) * mid,
    ];
    if (wcagContrastRatio(candidate, bg) >= minRatio) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return rgbToHex(best);
}

const DEFAULT_DARK_SURFACE_RGB: SfRgbTuple = [20, 30, 54];
const DEFAULT_LIGHT_SURFACE_RGB: SfRgbTuple = [233, 239, 250];

function defaultSurfaceRgb(mode: 'light' | 'dark'): SfRgbTuple {
  return mode === 'dark' ? DEFAULT_DARK_SURFACE_RGB : DEFAULT_LIGHT_SURFACE_RGB;
}

function adjustColorForSurface(color: string, surfRgb: SfRgbTuple, mode: 'light' | 'dark'): string {
  const rgb = parseHexRgb(color);
  return rgb ? ensureWcagContrast(rgb, surfRgb, 4.7, mode === 'dark') : color;
}

/**
 * Derives WCAG 2.1 AA-compliant foreground `primary`, solid button `brand`, and `onBrand` tokens
 * from a single brand seed color against either Light or Dark surfaces.
 */
export function deriveAccessibleBrandTokens(
  seedColor: string,
  surfaceHex: string,
  mode: 'light' | 'dark',
  adjustPrimaryForSurface: boolean = true
): { primary: string; brand: string; onBrand: string } {
  const seedRgb = parseHexRgb(seedColor);
  // Default fallback surfaces use surface-2 (brightest dark card / darkest light card) so >= 4.7:1 holds across bg, surface, and surface-2!
  const surfRgb = parseHexRgb(surfaceHex) ?? defaultSurfaceRgb(mode);

  if (!seedRgb) {
    return {
      primary: seedColor,
      brand: `color-mix(in oklab, ${seedColor}, black 28%)`,
      onBrand: '#f8fafc',
    };
  }

  const primary = adjustPrimaryForSurface
    ? ensureWcagContrast(seedRgb, surfRgb, 4.7, mode === 'dark')
    : rgbToHex(seedRgb);

  const lightInk: SfRgbTuple = [248, 250, 252];
  const brand = ensureWcagContrast(seedRgb, lightInk, 4.85, false);

  return {
    primary,
    brand,
    onBrand: rgbToHex(lightInk),
  };
}

function detectActiveThemeMode(
  target: HTMLElement | null,
  explicitMode?: 'dark' | 'light'
): 'dark' | 'light' {
  if (explicitMode) return explicitMode;
  const attr =
    target?.getAttribute('data-theme') ??
    target?.closest?.('[data-theme]')?.getAttribute('data-theme') ??
    (typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme')
      : null);
  if (attr === 'light') return 'light';
  if (attr === 'dark') return 'dark';
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

function readReferenceSurfaceHex(target: HTMLElement | null, mode: 'dark' | 'light'): string {
  const fallback = mode === 'dark' ? '#141e36' : '#e9effa';
  if (
    target &&
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    typeof getComputedStyle === 'function'
  ) {
    // Only trust target's live computed surface when target is ALREADY in `mode`
    // (prevents reading stale dark surface-2 before `data-theme="light"` is applied!)
    const domMode = detectActiveThemeMode(target);
    if (domMode === mode) {
      try {
        const s2 = getComputedStyle(target).getPropertyValue('--sf-color-surface-2').trim();
        const rgb = parseHexRgb(s2);
        if (rgb) {
          const lum = relativeLuminance(rgb);
          if ((mode === 'dark' && lum < 0.35) || (mode === 'light' && lum > 0.45)) {
            return s2;
          }
        }
      } catch {
        // Fallback to canonical default surface-2 reference
      }
    }
  }
  return fallback;
}

function flattenThemeTokens(
  obj: SfThemeInput,
  prefix: string = '',
  out: Record<string, string | null> = {}
): Record<string, string | null> {
  for (const [rawKey, val] of Object.entries(obj)) {
    const cleanKey = rawKey.replace(/^\$/, '');
    if (val && typeof val === 'object') {
      flattenThemeTokens(val, prefix ? `${prefix}.${cleanKey}` : cleanKey, out);
      continue;
    }
    const fullPath = prefix ? `${prefix}.${cleanKey}` : cleanKey;
    const cssVar = toSfCssVar(fullPath);
    out[cssVar] = val === null || val === undefined || val === '' ? null : String(val);
  }
  return out;
}

/**
 * Applies flat (`'color.primary'`) or nested (`{ color: { primary: '#34d399' } }`) Starfall design tokens
 * live onto `:root` (or any scoped DOM container), returning a one-call `.reset()` handle.
 */
function sfTheme(tokens: SfThemeInput, options: SfThemeOptions = {}): SfThemeHandle {
  const target =
    options.target ??
    (typeof document !== 'undefined' ? document.documentElement : null);
  const prevMode = target?.getAttribute('data-theme') ?? null;
  const flat = flattenThemeTokens(tokens);

  // Optional opt-in WCAG AA solid brand + foreground derivation when `autoBrand: true`
  if (
    options.autoBrand === true &&
    flat['--sf-color-primary'] &&
    parseHexRgb(flat['--sf-color-primary']) &&
    !('--sf-color-brand' in flat)
  ) {
    const activeMode = detectActiveThemeMode(target, options.mode);
    const refSurface = readReferenceSurfaceHex(target, activeMode);
    const derived = deriveAccessibleBrandTokens(
      flat['--sf-color-primary'],
      refSurface,
      activeMode,
      true
    );
    flat['--sf-color-primary'] = derived.primary;
    flat['--sf-color-brand'] = derived.brand;
    if (!('--sf-color-on-brand' in flat)) {
      flat['--sf-color-on-brand'] = derived.onBrand;
    }
  }

  const prevValues: Record<string, string> = {};
  const applied: Record<string, string> = {};

  if (target) {
    if (options.mode) {
      target.setAttribute('data-theme', options.mode);
    }
    for (const [cssVar, nextVal] of Object.entries(flat)) {
      prevValues[cssVar] = target.style.getPropertyValue(cssVar);
      if (nextVal === null) {
        target.style.removeProperty(cssVar);
      } else {
        target.style.setProperty(cssVar, nextVal);
        applied[cssVar] = nextVal;
      }
    }
  } else {
    for (const [cssVar, nextVal] of Object.entries(flat)) {
      if (nextVal !== null) applied[cssVar] = nextVal;
    }
  }

  return {
    applied,
    reset() {
      if (!target) return;
      if (options.mode) {
        if (prevMode === null) target.removeAttribute('data-theme');
        else target.setAttribute('data-theme', prevMode);
      }
      for (const [cssVar, oldVal] of Object.entries(prevValues)) {
        if (oldVal) target.style.setProperty(cssVar, oldVal);
        else target.style.removeProperty(cssVar);
      }
    },
  };
}

/**
 * One-line WCAG 2.1 AA live brand & accent palette applicator.
 * Pass 1 or 2 seed hex colors (`sf.brand('#34d399', '#38bdf8')`) and Starfall automatically derives
 * accessible foreground `primary`, `accent`, solid button `brand`, and `on-brand` tokens for the
 * active Light or Dark surface, returning a `.reset()` handle.
 */
function sfBrand(
  primaryHex: string,
  accentHex?: string | SfBrandOptions,
  maybeOptions?: SfBrandOptions
): SfThemeHandle {
  const accent = typeof accentHex === 'string' ? accentHex : undefined;
  const opts: SfBrandOptions =
    (typeof accentHex === 'object' && accentHex !== null ? accentHex : maybeOptions) ?? {};

  const target =
    opts.target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  const mode = detectActiveThemeMode(target, opts.mode);
  const refSurface = readReferenceSurfaceHex(target, mode);
  const surfRgb: SfRgbTuple = parseHexRgb(refSurface) ?? defaultSurfaceRgb(mode);

  const derived = deriveAccessibleBrandTokens(primaryHex, refSurface, mode, true);
  const colorPatch: Record<string, string> = {
    primary: derived.primary,
    brand: derived.brand,
    'on-brand': derived.onBrand,
  };

  if (accent) {
    colorPatch.accent = adjustColorForSurface(accent, surfRgb, mode);
  }

  if (opts.secondary) {
    colorPatch.secondary = adjustColorForSurface(opts.secondary, surfRgb, mode);
  }

  return sfTheme({ color: colorPatch }, { ...opts, autoBrand: false });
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
function sfStagger(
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

export interface SfDialogOptions {
  /** Close when clicking the blurred ::backdrop outside the dialog. Defaults to true. */
  backdropClose?: boolean;
  /** Lock modal against ESC and backdrop clicks (static backdrop mode). Defaults to false. */
  locked?: boolean;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
  /** Optional callback fired whenever the dialog closes with its returnValue. */
  onClose?: (returnValue: string) => void;
}

export interface SfDialogController {
  /** Opens the modal via showModal() and resolves with dialog.returnValue when closed. */
  open(): Promise<string>;
  /** Closes the modal with an optional returnValue. */
  close(returnValue?: string): void;
  /** Toggles aria-busy="true" and locks dismissal while an async action is in flight. */
  setBusy(busy: boolean): void;
  /** Toggles static backdrop mode (blocks ESC and backdrop clicks). */
  setLocked(locked: boolean): void;
  /** Removes all event listeners attached by sf.dialog(). */
  destroy(): void;
}

/**
 * One-line native HTML <dialog> modal controller with Promise-based open(),
 * blurred backdrop-click dismissal, static lock mode, and async busy guards.
 */
function sfDialog(
  el: HTMLDialogElement,
  options: SfDialogOptions = {}
): SfDialogController {
  const backdropClose = options.backdropClose ?? true;
  let locked = options.locked ?? false;
  let busy = false;
  let pendingPromise: Promise<string> | null = null;
  let pendingResolve: ((val: string) => void) | null = null;

  const isDismissBlocked = () => locked || busy;

  const onCancel = (e: Event) => {
    if (isDismissBlocked()) {
      e.preventDefault();
    }
  };

  const onClick = (e: Event) => {
    if (!backdropClose || isDismissBlocked()) return;
    if (e.target !== el) return;
    const me = e as MouseEvent;
    if (
      typeof el.getBoundingClientRect === 'function' &&
      typeof me.clientX === 'number' &&
      typeof me.clientY === 'number' &&
      (me.clientX !== 0 || me.clientY !== 0)
    ) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const inside =
          me.clientX >= r.left &&
          me.clientX <= r.right &&
          me.clientY >= r.top &&
          me.clientY <= r.bottom;
        if (inside) return;
      }
    }
    close('backdrop');
  };

  const onClose = () => {
    const val = el.returnValue ?? '';
    const resolve = pendingResolve;
    pendingResolve = null;
    pendingPromise = null;
    options.onClose?.(val);
    resolve?.(val);
  };

  const close = (returnValue?: string) => {
    if (typeof el.close === 'function') {
      el.close(returnValue);
    } else {
      if (returnValue !== undefined) {
        (el as unknown as { returnValue: string }).returnValue = returnValue;
      }
      el.removeAttribute('open');
      onClose();
    }
  };

  if (typeof el.addEventListener === 'function') {
    el.addEventListener('cancel', onCancel);
    el.addEventListener('click', onClick);
    el.addEventListener('close', onClose);
  }

  return {
    open() {
      if (pendingPromise) return pendingPromise;
      pendingPromise = new Promise<string>((resolve) => {
        pendingResolve = resolve;
        try {
          (el as unknown as { returnValue: string }).returnValue = '';
        } catch {
          // Ignore readonly mock returnValue
        }
        if (typeof el.showModal === 'function') {
          if (!el.open) el.showModal();
        } else {
          el.setAttribute('open', '');
        }
      });
      return pendingPromise;
    },
    close,
    setBusy(nextBusy: boolean) {
      busy = nextBusy;
      if (nextBusy) el.setAttribute('aria-busy', 'true');
      else el.removeAttribute('aria-busy');
    },
    setLocked(nextLocked: boolean) {
      locked = nextLocked;
      if (nextLocked) el.setAttribute('data-locked', 'true');
      else el.removeAttribute('data-locked');
    },
    destroy() {
      if (typeof el.removeEventListener === 'function') {
        el.removeEventListener('cancel', onCancel);
        el.removeEventListener('click', onClick);
        el.removeEventListener('close', onClose);
      }
      const resolve = pendingResolve;
      pendingResolve = null;
      pendingPromise = null;
      resolve?.('');
    },
  };
}

export type SfToastTone = 'default' | 'primary' | 'success' | 'warning' | 'danger';
export type SfToastPosition =
  | 'bottom-right'
  | 'top-right'
  | 'top-center'
  | 'bottom-center'
  | 'bottom-left';

export interface SfToastOptions {
  title?: string;
  body?: string;
  tone?: SfToastTone;
  position?: SfToastPosition;
  /** Auto-dismiss delay in ms. Defaults to 3800. Pass 0 for a sticky toast. */
  duration?: number;
  /** Apply frosted glass variant. Defaults to true. */
  glass?: boolean;
  /** Show dismiss button. Defaults to true. */
  dismissible?: boolean;
  /** Optional inline action button (e.g. Undo). */
  action?: { label: string; onClick: () => void };
  /** Max concurrent toasts in this stack. Defaults to 4. */
  maxVisible?: number;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
}

export interface SfToastHandle {
  el: HTMLElement | null;
  dismiss(): void;
  update(patch: Partial<SfToastOptions>): void;
}

export interface SfToastFn {
  (messageOrOptions: string | SfToastOptions): SfToastHandle;
  promise<T>(
    promise: Promise<T>,
    messages: {
      loading: string | SfToastOptions;
      success: string | ((val: T) => string | SfToastOptions);
      error: string | ((err: unknown) => string | SfToastOptions);
    },
    options?: Omit<SfToastOptions, 'title' | 'body' | 'tone'>
  ): Promise<T>;
}

const TOAST_TONE_GLYPH: Record<SfToastTone, string> = {
  default: 'i',
  primary: '*',
  success: 'OK',
  warning: '!',
  danger: 'X',
};

function getOrCreateToastStack(
  position: SfToastPosition,
  attribute: string
): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  const selector = `[data-sf-toast-stack="${position}"]`;
  const existing = document.body.querySelector<HTMLElement>(selector);
  if (existing) return existing;

  const stack = document.createElement('div');
  stack.setAttribute('data-sf-toast-stack', position);
  stack.setAttribute('data-turbo-temporary', '');
  stack.setAttribute('role', 'region');
  stack.setAttribute('aria-label', 'Notifications');
  stack.setAttribute('aria-live', 'polite');
  stack.setAttribute(
    attribute,
    sf('ui-toast-stack', position !== 'bottom-right' && position)
  );
  document.body.appendChild(stack);
  return stack;
}

const TOAST_CLEANUP_MAP = new WeakMap<Element, () => void>();

function sfToastCore(messageOrOptions: string | SfToastOptions): SfToastHandle {
  const opts: SfToastOptions =
    typeof messageOrOptions === 'string'
      ? { title: messageOrOptions }
      : { ...messageOrOptions };
  const attribute = opts.attribute ?? 'data-sf';
  const position: SfToastPosition = opts.position ?? 'bottom-right';
  const maxVisible = opts.maxVisible ?? 4;
  const stack = getOrCreateToastStack(position, attribute);

  if (!stack || typeof document === 'undefined') {
    return { el: null, dismiss() {}, update() {} };
  }

  const toastEl = document.createElement('div');
  toastEl.setAttribute('role', 'status');

  const iconEl = document.createElement('span');
  iconEl.setAttribute(attribute, '@icon');

  const copyCol = document.createElement('div');
  copyCol.setAttribute(attribute, 'col gap:0.5 grow');

  const titleEl = document.createElement('strong');
  titleEl.setAttribute(attribute, '@title');

  const bodyEl = document.createElement('p');
  bodyEl.setAttribute(attribute, '@body');

  copyCol.appendChild(titleEl);
  copyCol.appendChild(bodyEl);

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.setAttribute(attribute, '@action');

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.setAttribute(attribute, '@close');
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.textContent = 'x';

  toastEl.appendChild(iconEl);
  toastEl.appendChild(copyCol);
  toastEl.appendChild(actionBtn);
  toastEl.appendChild(closeBtn);

  let dismissed = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let remainingMs = opts.duration ?? 3800;
  let startedAt = 0;
  let currentAction: (() => void) | null = null;
  let isHovered = false;
  let isFocused = false;

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const cleanupNow = () => {
    dismissed = true;
    clearTimer();
    TOAST_CLEANUP_MAP.delete(toastEl);
    toastEl.remove();
    if (stack.children.length === 0) {
      stack.remove();
    }
  };

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimer();
    TOAST_CLEANUP_MAP.delete(toastEl);
    toastEl.setAttribute('data-closing', 'true');
    setTimeout(() => {
      toastEl.remove();
      if (stack.children.length === 0) {
        stack.remove();
      }
    }, 200);
  };

  const startTimer = (ms: number) => {
    clearTimer();
    remainingMs = ms;
    if (ms <= 0 || isHovered || isFocused) return;
    startedAt = Date.now();
    timerId = setTimeout(dismiss, ms);
  };

  const pauseTimer = () => {
    if (timerId === null) return;
    clearTimer();
    remainingMs = Math.max(250, remainingMs - (Date.now() - startedAt));
  };

  const resumeTimer = () => {
    if (!dismissed && !isHovered && !isFocused && remainingMs > 0) {
      startTimer(remainingMs);
    }
  };

  const applyOpts = (next: SfToastOptions) => {
    const tone: SfToastTone = next.tone ?? 'default';
    const glass = next.glass !== false;
    toastEl.setAttribute('role', tone === 'danger' ? 'alert' : 'status');
    toastEl.setAttribute(
      attribute,
      sf('ui-toast', tone !== 'default' && tone, glass && 'glass')
    );
    iconEl.textContent = Object.hasOwn(TOAST_TONE_GLYPH, tone)
      ? TOAST_TONE_GLYPH[tone]
      : TOAST_TONE_GLYPH.default;

    titleEl.textContent = next.title ?? '';
    titleEl.style.display = next.title ? '' : 'none';

    bodyEl.textContent = next.body ?? '';
    bodyEl.style.display = next.body ? '' : 'none';

    if (next.action) {
      actionBtn.textContent = next.action.label;
      actionBtn.style.display = '';
      currentAction = next.action.onClick;
    } else {
      actionBtn.style.display = 'none';
      currentAction = null;
    }

    closeBtn.style.display = next.dismissible === false ? 'none' : '';
  };

  actionBtn.addEventListener('click', () => {
    currentAction?.();
    dismiss();
  });
  closeBtn.addEventListener('click', dismiss);
  toastEl.addEventListener('mouseenter', () => {
    isHovered = true;
    pauseTimer();
  });
  toastEl.addEventListener('mouseleave', () => {
    isHovered = false;
    resumeTimer();
  });
  toastEl.addEventListener('focusin', () => {
    isFocused = true;
    pauseTimer();
  });
  toastEl.addEventListener('focusout', () => {
    isFocused = false;
    resumeTimer();
  });

  TOAST_CLEANUP_MAP.set(toastEl, cleanupNow);
  applyOpts(opts);
  stack.appendChild(toastEl);

  while (stack.children.length > maxVisible) {
    const oldest = stack.firstElementChild;
    if (!oldest) break;
    const evict = TOAST_CLEANUP_MAP.get(oldest);
    if (evict) evict();
    else oldest.remove();
  }

  startTimer(remainingMs);

  return {
    el: toastEl,
    dismiss,
    update(patch) {
      if (dismissed) return;
      Object.assign(opts, patch);
      applyOpts(opts);
      if (patch.duration !== undefined) {
        startTimer(patch.duration);
      }
    },
  };
}

const sfToast: SfToastFn = Object.assign(sfToastCore, {
  async promise<T>(
    promise: Promise<T>,
    messages: {
      loading: string | SfToastOptions;
      success: string | ((val: T) => string | SfToastOptions);
      error: string | ((err: unknown) => string | SfToastOptions);
    },
    options: Omit<SfToastOptions, 'title' | 'body' | 'tone'> = {}
  ): Promise<T> {
    const loadingOpts: SfToastOptions =
      typeof messages.loading === 'string'
        ? { title: messages.loading }
        : messages.loading;
    const handle = sfToastCore({
      ...options,
      ...loadingOpts,
      tone: 'primary',
      duration: 0,
    });
    const resolveOutcome = <V>(
      spec: string | ((val: V) => string | SfToastOptions),
      arg: V
    ): SfToastOptions => {
      const raw = typeof spec === 'function' ? spec(arg) : spec;
      return typeof raw === 'string' ? { title: raw, body: '' } : raw;
    };
    try {
      const value = await promise;
      handle.update({
        ...resolveOutcome(messages.success, value),
        tone: 'success',
        duration: options.duration ?? 3600,
      });
      return value;
    } catch (err) {
      handle.update({
        ...resolveOutcome(messages.error, err),
        tone: 'danger',
        duration: options.duration ?? 4500,
      });
      throw err;
    }
  },
});

export interface SfTooltipOptions {
  /** Auto-hide delay in ms. Defaults to 1800. Pass 0 to stay open until hide() is called. */
  duration?: number;
  /** Tooltip placement relative to the anchor element. Defaults to 'top'. */
  placement?: 'top' | 'bottom' | 'left' | 'right';
  /** Use brand accent fill. Defaults to false. */
  accent?: boolean;
  /** Allow multi-line wrapping up to 16rem. Defaults to false. */
  rich?: boolean;
  /** Target attribute name. Defaults to 'data-sf'. */
  attribute?: string;
}

export interface SfTooltipHandle {
  hide(): void;
  update(nextText: string): void;
}

const TOOLTIP_TIMERS = new WeakMap<Element, ReturnType<typeof setTimeout>>();

/**
 * One-line programmatic tooltip popup helper for event-driven feedback
 * (e.g. click "Copied!", validation alerts, or keyboard shortcut confirmation).
 */
function sfTooltip(
  el: Element,
  text: string,
  options: SfTooltipOptions = {}
): SfTooltipHandle {
  const attribute = options.attribute ?? 'data-sf';
  const placement = options.placement ?? 'top';
  const duration = options.duration ?? 1800;

  const prevTimer = TOOLTIP_TIMERS.get(el);
  if (prevTimer !== undefined) {
    clearTimeout(prevTimer);
    TOOLTIP_TIMERS.delete(el);
  }

  const sfUpdates: SfDictionary = {
    'ui-tooltip': true,
  };
  if (options.placement !== undefined) {
    sfUpdates.bottom = placement === 'bottom';
    sfUpdates.left = placement === 'left';
    sfUpdates.right = placement === 'right';
  }
  if (options.rich !== undefined) {
    sfUpdates.rich = Boolean(options.rich);
  }
  sfSet(el, sfUpdates, attribute);

  if (options.accent) {
    el.setAttribute('data-tooltip-tone', 'accent');
  } else if (options.accent === false) {
    el.removeAttribute('data-tooltip-tone');
  }
  el.setAttribute('data-tooltip', text);
  el.setAttribute('data-tooltip-open', 'true');

  const hide = () => {
    const active = TOOLTIP_TIMERS.get(el);
    if (active !== undefined) {
      clearTimeout(active);
      TOOLTIP_TIMERS.delete(el);
    }
    el.removeAttribute('data-tooltip-open');
  };

  if (duration > 0) {
    TOOLTIP_TIMERS.set(el, setTimeout(hide, duration));
  }

  return {
    hide,
    update(nextText: string) {
      el.setAttribute('data-tooltip', nextText);
    },
  };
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
  create: typeof sfCreate;
  theme: typeof sfTheme;
  brand: typeof sfBrand;
  stagger: typeof sfStagger;
  dialog: typeof sfDialog;
  toast: SfToastFn;
  tooltip: typeof sfTooltip;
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
  create: sfCreate,
  theme: sfTheme,
  brand: sfBrand,
  stagger: sfStagger,
  dialog: sfDialog,
  toast: sfToast,
  tooltip: sfTooltip,
});

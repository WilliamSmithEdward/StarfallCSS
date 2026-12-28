import { sfJoin, sfSet, type SfDictionary } from './dom.js';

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
export function sfDialog(el: HTMLDialogElement, options: SfDialogOptions = {}): SfDialogController {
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

  const onTurboBeforeCache = () => {
    if (el.open || el.hasAttribute('open')) {
      close('turbo-cache');
    }
  };

  if (typeof el.addEventListener === 'function') {
    el.addEventListener('cancel', onCancel);
    el.addEventListener('click', onClick);
    el.addEventListener('close', onClose);
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('turbo:before-cache', onTurboBeforeCache);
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
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('turbo:before-cache', onTurboBeforeCache);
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
  'bottom-right' | 'top-right' | 'top-center' | 'bottom-center' | 'bottom-left';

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

function getOrCreateToastStack(position: SfToastPosition, attribute: string): HTMLElement | null {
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
  stack.setAttribute(attribute, sfJoin('ui-toast-stack', position !== 'bottom-right' && position));
  document.body.appendChild(stack);
  return stack;
}

const TOAST_CLEANUP_MAP = /*#__PURE__*/ new WeakMap<Element, () => void>();

function sfToastCore(messageOrOptions: string | SfToastOptions): SfToastHandle {
  const opts: SfToastOptions =
    typeof messageOrOptions === 'string' ? { title: messageOrOptions } : { ...messageOrOptions };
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
      sfJoin('ui-toast', tone !== 'default' && tone, glass && 'glass')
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

export const sfToast: SfToastFn = /*#__PURE__*/ Object.assign(
  (messageOrOptions: string | SfToastOptions): SfToastHandle => sfToastCore(messageOrOptions),
  {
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
        typeof messages.loading === 'string' ? { title: messages.loading } : messages.loading;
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
  }
);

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

const TOOLTIP_TIMERS = /*#__PURE__*/ new WeakMap<Element, ReturnType<typeof setTimeout>>();
const TOOLTIP_CACHE_LISTENERS = /*#__PURE__*/ new WeakMap<Element, () => void>();

/**
 * One-line programmatic tooltip popup helper for event-driven feedback
 * (e.g. click "Copied!", validation alerts, or keyboard shortcut confirmation).
 */
export function sfTooltip(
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
  const prevCacheCleanup = TOOLTIP_CACHE_LISTENERS.get(el);
  if (prevCacheCleanup) {
    prevCacheCleanup();
    TOOLTIP_CACHE_LISTENERS.delete(el);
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
    const cacheCleanup = TOOLTIP_CACHE_LISTENERS.get(el);
    if (cacheCleanup) {
      cacheCleanup();
      TOOLTIP_CACHE_LISTENERS.delete(el);
    }
    el.removeAttribute('data-tooltip-open');
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onBeforeCache = () => hide();
    document.addEventListener('turbo:before-cache', onBeforeCache);
    TOOLTIP_CACHE_LISTENERS.set(el, () => {
      document.removeEventListener('turbo:before-cache', onBeforeCache);
    });
  }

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

import {
  deriveAccessibleBrandTokens,
  ensureWcagContrast,
  parseHexRgb,
  sfBrand,
  sfTheme,
  wcagContrastRatio,
  type SfBrandOptions,
  type SfRgbTuple,
  type SfThemeHandle,
  type SfThemeInput,
  type SfThemeOptions,
} from './color.js';
import {
  sfJoin,
  sfSet,
  sfState,
  sfToggle,
  sfVars,
  type SfDictionary,
  type SfDictionaryValue,
  type SfInput,
  type WidenSfState,
} from './dom.js';
import {
  sfMorph,
  sfPointer,
  sfScroll,
  sfSpring,
  sfStagger,
  type SfPointerController,
  type SfPointerOptions,
  type SfScrollController,
  type SfScrollOptions,
  type SfSpringController,
  type SfSpringOptions,
  type SfStaggerOptions,
} from './motion.js';
import {
  sfDialog,
  sfToast,
  sfTooltip,
  type SfDialogController,
  type SfDialogOptions,
  type SfToastFn,
  type SfToastHandle,
  type SfToastOptions,
  type SfToastPosition,
  type SfToastTone,
  type SfTooltipHandle,
  type SfTooltipOptions,
} from './overlays.js';

export { deriveAccessibleBrandTokens, ensureWcagContrast, parseHexRgb, wcagContrastRatio };
export type {
  SfBrandOptions,
  SfDialogController,
  SfDialogOptions,
  SfDictionary,
  SfDictionaryValue,
  SfInput,
  SfPointerController,
  SfPointerOptions,
  SfRgbTuple,
  SfScrollController,
  SfScrollOptions,
  SfSpringController,
  SfSpringOptions,
  SfStaggerOptions,
  SfThemeHandle,
  SfThemeInput,
  SfThemeOptions,
  SfToastFn,
  SfToastHandle,
  SfToastOptions,
  SfToastPosition,
  SfToastTone,
  SfTooltipHandle,
  SfTooltipOptions,
  WidenSfState,
};

export type SfVariantEntry = Record<string, string> | readonly string[] | boolean | string;

export type SfVariantMap = Record<string, SfVariantEntry>;

export type SfResolveVariantProp<E extends SfVariantEntry> = E extends readonly (infer Item extends
  string)[]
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

/**
 * Extensible project registry augmented automatically by `starfall types` (`#150`).
 * When a project includes the generated `starfall-types.d.ts`, `sf.template`, `sf.slot`,
 * `sfSlot`, `sf.set`, and `sf.state` automatically narrow to the project's declared
 * `@template`, `@variant`, `@slot`, and `@state` names with zero manual wrapper code.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SfHelperRegistry {}

export type SfRegisteredTemplateName = SfHelperRegistry extends {
  templates: infer T extends string;
}
  ? T
  : string;

export type SfRegisteredVariantFor<T extends string> = SfHelperRegistry extends {
  variants: infer V;
}
  ? T extends keyof V
    ? Extract<V[T], string>
    : never
  : string;

export type SfRegisteredSlotFor<T extends string> = SfHelperRegistry extends {
  slots: infer S;
}
  ? T extends keyof S
    ? Extract<S[T], string>
    : never
  : string;

export type SfRegisteredStateFor<T extends string> = SfHelperRegistry extends {
  states: infer S;
}
  ? T extends keyof S
    ? Extract<S[T], string>
    : never
  : string;

export type SfOptionalVariant<T extends string> =
  SfRegisteredVariantFor<T> | false | null | undefined;

/**
 * Type-safe template + variant builder (`sf.template('xl-btn', 'primary', compact && 'sm')`).
 * Compiles to a plain space-delimited `data-sf` token string.
 */
export function sfTemplate<T extends SfRegisteredTemplateName>(
  name: T,
  ...variants: SfOptionalVariant<T>[]
): string {
  const parts: string[] = [name];
  for (const v of variants) {
    if (typeof v === 'string' && v.trim()) {
      parts.push(v.trim());
    }
  }
  return parts.join(' ');
}

/**
 * Type-safe slot token helper supporting both `sf.slot('xl-panel-bar', '@action')`
 * and generic `sf.slot<'xl-panel-bar'>('@action')` / `sfSlot<'xl-panel-bar'>('@action')`.
 */
export function sfSlot<T extends SfRegisteredTemplateName>(
  slot: SfRegisteredSlotFor<T>
): SfRegisteredSlotFor<T>;
export function sfSlot<T extends SfRegisteredTemplateName>(
  owner: T,
  slot: SfRegisteredSlotFor<T>
): SfRegisteredSlotFor<T>;
export function sfSlot(ownerOrSlot: string, maybeSlot?: string): string {
  return maybeSlot !== undefined ? maybeSlot : ownerOrSlot;
}

function applyElementStateAttr(el: Element, state: string, active: boolean): void {
  const setOrRemove = (attr: string, val: string) => {
    if (active) el.setAttribute(attr, val);
    else el.removeAttribute(attr);
  };
  switch (state) {
    case 'disabled':
      setOrRemove('aria-disabled', 'true');
      setOrRemove('data-disabled', '');
      break;
    case 'busy':
    case 'loading':
      setOrRemove('aria-busy', 'true');
      break;
    case 'selected':
      setOrRemove('aria-selected', 'true');
      break;
    case 'pressed':
      setOrRemove('aria-pressed', 'true');
      break;
    case 'open':
      setOrRemove('aria-expanded', 'true');
      setOrRemove('data-state', 'open');
      break;
    case 'closed':
      setOrRemove('data-state', 'closed');
      if (active) el.setAttribute('aria-expanded', 'false');
      break;
    case 'checked':
      setOrRemove('aria-checked', 'true');
      setOrRemove('data-state', 'checked');
      break;
    case 'current':
      setOrRemove('aria-current', 'true');
      break;
    case 'invalid':
      setOrRemove('aria-invalid', 'true');
      break;
    default:
      setOrRemove('data-state', state);
      break;
  }
}

export interface SfSetFn {
  (el: Element, updates: SfDictionary, attribute?: string): string;
  <T extends SfRegisteredTemplateName>(
    el: Element,
    template: T,
    ...variants: SfOptionalVariant<T>[]
  ): string;
}

const sfSetOverloaded: SfSetFn = ((
  el: Element,
  updatesOrTemplate: SfDictionary | string,
  ...rest: unknown[]
): string => {
  if (typeof updatesOrTemplate === 'string') {
    const value = sfTemplate(
      updatesOrTemplate as SfRegisteredTemplateName,
      ...(rest as SfOptionalVariant<SfRegisteredTemplateName>[])
    );
    el.setAttribute('data-sf', value);
    return value;
  }
  const attr = typeof rest[0] === 'string' ? rest[0] : 'data-sf';
  return sfSet(el, updatesOrTemplate, attr);
}) as SfSetFn;

export interface SfStateFn {
  <T extends SfDictionary>(el: Element, initial: T, attribute?: string): WidenSfState<T>;
  <T extends SfRegisteredTemplateName>(
    el: Element,
    template: T,
    state: SfRegisteredStateFor<T>,
    active?: boolean
  ): void;
}

const sfStateOverloaded: SfStateFn = ((
  el: Element,
  initialOrTemplate: SfDictionary | string,
  stateOrAttr?: string,
  active: boolean = true
): unknown => {
  if (typeof initialOrTemplate === 'string') {
    if (stateOrAttr) {
      applyElementStateAttr(el, stateOrAttr, active);
    }
    return undefined;
  }
  return sfState(el, initialOrTemplate, stateOrAttr ?? 'data-sf');
}) as SfStateFn;

export interface SfHelper {
  (...inputs: SfInput[]): string;
  template: typeof sfTemplate;
  slot: typeof sfSlot;
  vars: typeof sfVars;
  set: SfSetFn;
  toggle: typeof sfToggle;
  state: SfStateFn;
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

export const sf: SfHelper = /*#__PURE__*/ Object.assign(
  (...inputs: SfInput[]): string => sfJoin(...inputs),
  {
    template: sfTemplate,
    slot: sfSlot,
    vars: sfVars,
    set: sfSetOverloaded,
    toggle: sfToggle,
    state: sfStateOverloaded,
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
  }
);

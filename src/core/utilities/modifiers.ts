import { DEFAULT_BREAKPOINTS, suggestClosest } from '../theme.js';
import { resolveCoreUtility } from './key-value.js';
import {
  ALLOWED_ALIGNS,
  ALLOWED_CURSORS,
  ALLOWED_OBJECT_FITS,
  ALLOWED_OVERFLOWS,
  ALLOWED_POINTERS,
  ALLOWED_SELECTS,
  ALLOWED_SHADOWS,
  ALLOWED_WHITESPACE,
  ANIMATE_MAP,
  BLUR_SIZES,
  CONTENT_MAP,
  DEFAULT_CONTAINERS,
  FONT_WEIGHTS,
  GRADIENT_DIR_MAP,
  GRADIENT_PRESETS,
  ITEMS_MAP,
  JUSTIFY_MAP,
  KNOWN_RADIUS_SCALES,
  KNOWN_UTILITY_EXAMPLES,
  KNOWN_UTILITY_KEYS,
  LEADING_MAP,
  MAX_WIDTHS,
  NAMED_COLORS,
  RESIZE_MAP,
  resolveStateSelector,
  SELF_MAP,
  STATE_PSEUDO_MAP,
  SYSTEM_COLOR_NAMES,
  TEXT_SIZES,
  TRACKING_MAP,
  type ResolvedUtility,
} from './tables.js';

const RESOLVED_UTILITY_CACHE = new Map<string, ResolvedUtility | null>();
const MAX_RESOLVED_UTILITY_CACHE_SIZE = 2048;
const AT_MEDIA_MODIFIERS = new Map<string, string>([
  ['print', 'print'],
  ['motion-safe', '(prefers-reduced-motion: no-preference)'],
  ['motion-reduce', '(prefers-reduced-motion: reduce)'],
  ['forced-colors', '(forced-colors: active)'],
  ['contrast-more', '(prefers-contrast: more)'],
  ['contrast-less', '(prefers-contrast: less)'],
]);

/**
 * Resolves a full `data-sf` inline token including stackable modifiers
 * (`@md:`, `@dark:`, `hover:`, `focus:`, `busy:`, `!`).
 */
export function resolveUtilityToken(rawToken: string): ResolvedUtility | null {
  const trimmed = rawToken.trim();
  const cacheable = trimmed.length > 0 && !trimmed.startsWith('$') && !trimmed.startsWith('--');
  if (cacheable && RESOLVED_UTILITY_CACHE.has(trimmed)) {
    return RESOLVED_UTILITY_CACHE.get(trimmed)!;
  }

  const resolved = resolveUtilityTokenUncached(trimmed);
  if (cacheable) {
    if (RESOLVED_UTILITY_CACHE.size >= MAX_RESOLVED_UTILITY_CACHE_SIZE) {
      RESOLVED_UTILITY_CACHE.clear();
    }
    RESOLVED_UTILITY_CACHE.set(trimmed, resolved);
  }
  return resolved;
}

function resolveUtilityTokenUncached(rawToken: string): ResolvedUtility | null {
  let token = rawToken;
  const allowsEscapedUnderscore =
    token.includes('[') && token.endsWith(']') && !token.replace(/\\_/g, '').includes('\\');
  if (
    !token ||
    token === '|' ||
    token === 'false' ||
    token === 'null' ||
    token === 'undefined' ||
    /['";{}<>`]/.test(token) ||
    (token.includes('\\') && !allowsEscapedUnderscore)
  ) {
    return null;
  }

  let isOverride = false;
  if (token.startsWith('!')) {
    isOverride = true;
    token = token.slice(1);
  }

  const pseudos: string[] = [];
  let mediaQuery: string | undefined;
  let containerQuery: string | undefined;
  let themeScope: 'dark' | 'light' | undefined;
  let dirScope: 'rtl' | 'ltr' | undefined;
  let groupState: string | undefined;
  let peerState: string | undefined;

  const appendQuery = (prev: string | undefined, next: string) => {
    if (!prev) return next;
    // CSS media types (e.g. `print`) must precede media feature expressions in `@media`
    if (!next.startsWith('(') && prev.startsWith('(')) return `${next} and ${prev}`;
    return `${prev} and ${next}`;
  };

  // Ignore single-attribute slot role tokens like `@item`, `@label`, `@chevron`
  if (/^@[a-zA-Z][a-zA-Z0-9_-]*$/.test(token)) {
    return null;
  }
  // Peel off modifier prefixes (`@md:`, `@cq-md:`, `@dark:`, `@print:`, `@motion-safe:`, `group-*:`, `peer-*:`, `not-*:`, `hover:`, etc.)
  let changed = true;
  while (changed) {
    changed = false;
    if (token.startsWith('group-')) {
      const gColon = token.indexOf(':');
      if (gColon > 6) {
        const gKey = token.slice('group-'.length, gColon);
        const gSel =
          gKey === 'hover'
            ? ':hover'
            : gKey === 'focus'
              ? ':focus-within'
              : resolveStateSelector(gKey);
        if (gSel) {
          groupState = gSel;
          token = token.slice(gColon + 1);
          changed = true;
          continue;
        }
      }
    }

    if (token.startsWith('peer-')) {
      const pColon = token.indexOf(':');
      if (pColon > 5) {
        const pKey = token.slice('peer-'.length, pColon);
        const pSel =
          pKey === 'placeholder-shown' ? ':placeholder-shown' : resolveStateSelector(pKey);
        if (pSel) {
          peerState = pSel;
          token = token.slice(pColon + 1);
          changed = true;
          continue;
        }
      }
    }

    if (token.startsWith('@')) {
      const colonIdx = token.indexOf(':');
      if (colonIdx > 1) {
        const mod = token.slice(1, colonIdx);
        if (mod === 'dark' || mod === 'light') {
          themeScope = mod;
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (mod === 'rtl' || mod === 'ltr') {
          dirScope = mod;
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        const staticMedia = AT_MEDIA_MODIFIERS.get(mod);
        if (staticMedia) {
          mediaQuery = appendQuery(mediaQuery, staticMedia);
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (Object.hasOwn(DEFAULT_BREAKPOINTS, mod)) {
          mediaQuery = appendQuery(mediaQuery, `(min-width: ${DEFAULT_BREAKPOINTS[mod]})`);
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        if (Object.hasOwn(DEFAULT_CONTAINERS, mod)) {
          containerQuery = appendQuery(containerQuery, `(min-width: ${DEFAULT_CONTAINERS[mod]})`);
          token = token.slice(colonIdx + 1);
          changed = true;
          continue;
        }
        // Named container modifier: `@sidebar/sm:...`, `@panel/md:...`, `@sidebar/<420px:...`, `@sidebar/>=600px:...`
        const slashIdx = mod.indexOf('/');
        if (slashIdx > 0 && slashIdx < mod.length - 1) {
          const cName = mod.slice(0, slashIdx);
          const cCond = mod.slice(slashIdx + 1);
          if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(cName)) {
            const thresholdKey = cCond.startsWith('cq-') ? cCond : `cq-${cCond}`;
            let resolvedCond: string | null = null;
            if (Object.hasOwn(DEFAULT_CONTAINERS, thresholdKey)) {
              resolvedCond = `(min-width: ${DEFAULT_CONTAINERS[thresholdKey]})`;
            } else {
              const cmpMatch = /^(<=|>=|<|>)(\d+(?:\.\d+)?(?:px|rem|em|ch|%))$/.exec(cCond);
              if (cmpMatch) {
                resolvedCond = `(width ${cmpMatch[1]} ${cmpMatch[2]})`;
              }
            }
            if (resolvedCond) {
              containerQuery = `${cName} ${resolvedCond}`;
              token = token.slice(colonIdx + 1);
              changed = true;
              continue;
            }
          }
        }
      }
    }

    const stateColon = token.indexOf(':');
    if (stateColon > 0) {
      const candidateState = token.slice(0, stateColon);
      if (Object.hasOwn(DEFAULT_CONTAINERS, candidateState)) {
        containerQuery = appendQuery(
          containerQuery,
          `(min-width: ${DEFAULT_CONTAINERS[candidateState]})`
        );
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
      if (candidateState === 'rtl' || candidateState === 'ltr') {
        dirScope = candidateState;
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
      const bareMedia = AT_MEDIA_MODIFIERS.get(candidateState);
      if (bareMedia) {
        mediaQuery = appendQuery(mediaQuery, bareMedia);
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
      const resolvedState = resolveStateSelector(candidateState);
      if (resolvedState) {
        pseudos.push(resolvedState);
        token = token.slice(stateColon + 1);
        changed = true;
        continue;
      }
    }
  }

  if (token.startsWith('!')) {
    isOverride = true;
    token = token.slice(1);
  }

  const hasConditional = Boolean(
    pseudos.length > 0 ||
    mediaQuery ||
    containerQuery ||
    themeScope ||
    dirScope ||
    groupState ||
    peerState
  );
  const layer: ResolvedUtility['layer'] = isOverride
    ? 'overrides'
    : hasConditional
      ? 'states'
      : 'utilities';

  // Standalone `lift` / `press` without explicit pseudo/group/peer state adds transition + :hover / :active
  const isStandaloneMotion = pseudos.length === 0 && !groupState && !peerState;
  const core =
    token === 'lift' && isStandaloneMotion
      ? {
          declarations: [
            [
              'transition',
              'transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out)',
            ] as [string, string],
          ],
          extraHoverDeclarations: [['transform', 'translateY(-3px)'] as [string, string]],
        }
      : token === 'press' && isStandaloneMotion
        ? {
            declarations: [
              ['transition', 'transform 120ms var(--sf-ease-out)'] as [string, string],
            ],
            extraActiveDeclarations: [['transform', 'scale(0.97)'] as [string, string]],
          }
        : resolveCoreUtility(token);

  if (!core) return null;

  return {
    rawToken,
    layer,
    declarations: core.declarations,
    pseudoSuffix: pseudos.length > 0 ? pseudos.join('') : undefined,
    extraHoverDeclarations: core.extraHoverDeclarations,
    extraActiveDeclarations: core.extraActiveDeclarations,
    extraSelectorRules: core.extraSelectorRules,
    mediaQuery,
    containerQuery,
    themeScope,
    dirScope,
    groupState,
    peerState,
    keyframeName: core.keyframeName,
  };
}

const KNOWN_MODIFIERS = [
  ...Object.keys(STATE_PSEUDO_MAP),
  ...Object.keys(DEFAULT_BREAKPOINTS).map((b) => `@${b}`),
  ...Object.keys(DEFAULT_CONTAINERS).map((c) => `@${c}`),
  '@dark',
  '@light',
  '@rtl',
  '@ltr',
  'rtl',
  'ltr',
  '@print',
  '@motion-safe',
  '@motion-reduce',
  'motion-safe',
  'motion-reduce',
  '@forced-colors',
  '@contrast-more',
  '@contrast-less',
  'forced-colors',
  'contrast-more',
  'contrast-less',
  'group-hover',
  'group-focus',
  'group-open',
  'peer-checked',
  'peer-invalid',
  'peer-focus',
];

const KNOWN_MODIFIER_SET = new Set(KNOWN_MODIFIERS);
const KNOWN_UTILITY_KEY_SET = new Set(KNOWN_UTILITY_KEYS);
const SINGLE_WORD_UTILITIES = KNOWN_UTILITY_EXAMPLES.filter((u) => !u.includes(':'));

const KNOWN_VALUE_POOLS: Record<string, string[]> = {
  cols: ['auto-fit', 'auto-fill', 'subgrid', 'none'],
  rows: ['subgrid', 'none'],
  order: ['first', 'last', 'none'],
  'max-w': Object.keys(MAX_WIDTHS),
  aspect: ['square', 'video', 'auto'],
  bg: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'transparent', 'current'],
  text: [
    ...NAMED_COLORS,
    ...SYSTEM_COLOR_NAMES,
    ...Object.keys(TEXT_SIZES),
    'left',
    'center',
    'right',
    'justify',
    'start',
    'end',
    'balance',
    'pretty',
  ],
  fg: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES],
  color: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES],
  border: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  'border-s': [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  'border-e': [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  ring: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  outline: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'none', '0'],
  accent: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'auto'],
  caret: [...NAMED_COLORS, ...SYSTEM_COLOR_NAMES, 'transparent'],
  resize: Object.keys(RESIZE_MAP),
  radius: [...KNOWN_RADIUS_SCALES],
  rounded: [...KNOWN_RADIUS_SCALES],
  'radius-s': [...KNOWN_RADIUS_SCALES],
  'radius-e': [...KNOWN_RADIUS_SCALES],
  'rounded-s': [...KNOWN_RADIUS_SCALES],
  'rounded-e': [...KNOWN_RADIUS_SCALES],
  shadow: ['none', ...ALLOWED_SHADOWS],
  glow: [...NAMED_COLORS],
  blur: Object.keys(BLUR_SIZES),
  backdrop: Object.keys(BLUR_SIZES),
  scrollbar: ['none', 'thin'],
  gradient: [...Object.keys(GRADIENT_PRESETS), 'radial', 'none', ...Object.keys(GRADIENT_DIR_MAP)],
  'bg-gradient': [
    ...Object.keys(GRADIENT_PRESETS),
    'radial',
    'none',
    ...Object.keys(GRADIENT_DIR_MAP),
  ],
  'gradient-text': ['brand', 'aurora'],
  align: [...ALLOWED_ALIGNS],
  overflow: [...ALLOWED_OVERFLOWS],
  'overflow-x': [...ALLOWED_OVERFLOWS],
  'overflow-y': [...ALLOWED_OVERFLOWS],
  pointer: [...ALLOWED_POINTERS],
  select: [...ALLOWED_SELECTS],
  cursor: [...ALLOWED_CURSORS],
  whitespace: [...ALLOWED_WHITESPACE],
  isolation: ['isolate', 'auto'],
  appearance: ['none', 'auto'],
  table: ['fixed', 'auto'],
  list: ['none', 'disc', 'decimal'],
  font: ['sans', 'mono', ...Object.keys(FONT_WEIGHTS)],
  animate: Object.keys(ANIMATE_MAP),
  leading: Object.keys(LEADING_MAP),
  tracking: Object.keys(TRACKING_MAP),
  items: Object.keys(ITEMS_MAP),
  justify: Object.keys(JUSTIFY_MAP),
  content: Object.keys(CONTENT_MAP),
  self: Object.keys(SELF_MAP),
  fit: [...ALLOWED_OBJECT_FITS],
  object: [...ALLOWED_OBJECT_FITS],
};

/**
 * Suggests a verified Starfall utility fix while preserving valid modifier prefixes,
 * numeric scale arguments, and inline `/alpha` suffixes (e.g. `hver:lift` -> `hover:lift`,
 * `@md:colls:4` -> `@md:cols:4`, `raduis:2xl` -> `radius:2xl`, `bg:primry/20` -> `bg:primary/20`).
 */
export function suggestUtilityFix(rawToken: string): string | null {
  let rem = rawToken.trim();
  if (!rem || resolveUtilityToken(rem)) return null;

  let prefixAcc = '';
  if (rem.startsWith('!')) {
    prefixAcc += '!';
    rem = rem.slice(1);
  }

  const isKnownModifier = (mod: string): boolean => {
    if (KNOWN_MODIFIER_SET.has(mod)) return true;
    if (mod.startsWith('not-') && resolveStateSelector(mod)) return true;
    if (mod.startsWith('group-') && resolveStateSelector(mod.slice(6))) return true;
    if (mod.startsWith('peer-') && resolveStateSelector(mod.slice(5))) return true;
    return false;
  };

  while (rem.includes(':')) {
    const colonIdx = rem.indexOf(':');
    const seg = rem.slice(0, colonIdx);
    const after = rem.slice(colonIdx + 1);
    if (isKnownModifier(seg)) {
      prefixAcc += `${seg}:`;
      rem = after;
      continue;
    }
    if (resolveUtilityToken(after)) {
      const fixedMod = suggestClosest(seg, KNOWN_MODIFIERS, 2);
      if (fixedMod) {
        const cand = `${prefixAcc}${fixedMod}:${after}`;
        if (resolveUtilityToken(cand)) return cand;
      }
    }
    break;
  }

  const colonIdx = rem.indexOf(':');
  if (colonIdx > 0) {
    const key = rem.slice(0, colonIdx);
    const val = rem.slice(colonIdx + 1);

    if (!KNOWN_UTILITY_KEY_SET.has(key)) {
      const fixedKey = suggestClosest(key, KNOWN_UTILITY_KEYS, 2);
      if (fixedKey) {
        const cand = `${prefixAcc}${fixedKey}:${val}`;
        if (resolveUtilityToken(cand)) return cand;
      }
    } else if (Object.hasOwn(KNOWN_VALUE_POOLS, key)) {
      const slashIdx = val.indexOf('/');
      const baseVal = slashIdx > 0 ? val.slice(0, slashIdx) : val;
      const alphaSuffix = slashIdx > 0 ? val.slice(slashIdx) : '';
      const fixedVal = suggestClosest(baseVal, KNOWN_VALUE_POOLS[key], 2);
      if (fixedVal) {
        const cand = `${prefixAcc}${key}:${fixedVal}${alphaSuffix}`;
        if (resolveUtilityToken(cand)) return cand;
      }
    }
  } else {
    const fixedWord = suggestClosest(rem, SINGLE_WORD_UTILITIES, 2);
    if (fixedWord) {
      const cand = `${prefixAcc}${fixedWord}`;
      if (resolveUtilityToken(cand)) return cand;
    }
  }

  return null;
}

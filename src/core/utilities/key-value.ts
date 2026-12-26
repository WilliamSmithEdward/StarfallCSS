import { decodeArbitraryCssValue } from '../filters.js';
import { tokenToCssVarName } from '../theme.js';
import { resolveLayoutKeyValue } from './kv-layout.js';
import { resolveVisualKeyValue } from './kv-visual.js';
import {
  BORDER_SIDE_PROPS,
  RADIUS_SIDE_PROPS,
  SIZE_UTILITY_PROPS,
  SPACE_UTILITY_PROPS,
  STAGGER_RULES,
  STATIC_SINGLE_WORD_UTILITIES,
  type CoreUtilityResult,
} from './tables.js';
import {
  isColorLikeValue,
  resolveBorderDeclarations,
  resolveRadiusValue,
  tryResolveSizeValue,
  tryResolveSpaceValue,
} from './values.js';

const NEGATIVE_CORE_UTILITY_RE =
  /^-(m|mx|my|mt|mr|mb|ml|ms|me|mbs|mbe|top|right|bottom|left|start|end|inset|inset-x|inset-y|inset-inline|inset-block|inset-s|inset-e|x|y|translate-x|translate-y|rotate|z)(?::|-)(.+)$/;
const HYPHEN_KEY_VALUE_RE =
  /^(p|pad|px|py|pt|pr|pb|pl|ps|pe|pbs|pbe|m|mx|my|mt|mr|mb|ml|ms|me|mbs|mbe|gap|w|h|radius|rounded|shadow|cols|span|z|opacity)-(.+)$/;

/**
 * Resolves a core (unprefixed) Starfall utility token into CSS declarations.
 * Returns null if the token is not a recognized utility (e.g. it is a template or variant name).
 */
export function resolveCoreUtility(rawCoreToken: string): CoreUtilityResult | null {
  // Normalize leading-minus negative tokens like `-mt:2`, `-mx-4`, `-top:2`, `-translate-y:2`, `-rotate:45`
  let coreToken = rawCoreToken;
  if (coreToken.startsWith('-') && !coreToken.startsWith('--')) {
    const negMatch = NEGATIVE_CORE_UTILITY_RE.exec(coreToken);
    if (negMatch && !negMatch[2].startsWith('-')) {
      coreToken = `${negMatch[1]}:-${negMatch[2]}`;
    }
  }

  // 1. Arbitrary CSS escape hatch: [grid-template-columns:1fr_2fr], [border-color:$color.primary], [color:var(--my\_ink)]
  if (coreToken.startsWith('[') && coreToken.endsWith(']')) {
    const inner = coreToken.slice(1, -1);
    const colonIdx = inner.indexOf(':');
    if (colonIdx > 0) {
      const prop = inner.slice(0, colonIdx).trim();
      const rawVal = inner.slice(colonIdx + 1).trim();
      if (rawVal.length > 0 && /^(?:--[a-zA-Z0-9_-]+|-?[a-zA-Z][a-zA-Z0-9-]*)$/.test(prop)) {
        return { declarations: [[prop, decodeArbitraryCssValue(rawVal)]] };
      }
    }
    return null;
  }

  // 2. Inline CSS custom property assignment: --progress:73% or $hue:240
  if (coreToken.startsWith('--')) {
    const colonIdx = coreToken.indexOf(':');
    if (colonIdx > 2) {
      const prop = coreToken.slice(0, colonIdx);
      const rawVal = coreToken.slice(colonIdx + 1);
      if (rawVal.length > 0 && /^--[a-zA-Z0-9_-]+$/.test(prop)) {
        return { declarations: [[prop, decodeArbitraryCssValue(rawVal)]] };
      }
    }
    return null;
  }
  if (coreToken.startsWith('$')) {
    const colonIdx = coreToken.indexOf(':');
    if (colonIdx > 1) {
      const key = coreToken.slice(1, colonIdx);
      const rawVal = coreToken.slice(colonIdx + 1);
      if (rawVal.length > 0 && /^[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(key)) {
        return { declarations: [[tokenToCssVarName(key), decodeArbitraryCssValue(rawVal)]] };
      }
    }
    return null;
  }

  // 3. O(1) static single-word utility lookup (zero per-call allocations)
  const staticHit = STATIC_SINGLE_WORD_UTILITIES.get(coreToken);
  if (staticHit) return staticHit;

  // 4. Key:Value utilities (also accept unambiguous hyphen form like pad-4, gap-3, rounded-lg)
  let key = '';
  let val = '';
  const colonIdx = coreToken.indexOf(':');
  if (colonIdx > 0) {
    key = coreToken.slice(0, colonIdx);
    val = coreToken.slice(colonIdx + 1);
  } else {
    const hyphenMatch = HYPHEN_KEY_VALUE_RE.exec(coreToken);
    if (hyphenMatch) {
      key = hyphenMatch[1];
      val = hyphenMatch[2];
    }
  }

  if (!key || !val) return null;

  // 4a. First-class bracketed arbitrary value on any utility key:
  // e.g. `w:[calc(100%_-_2rem)]`, `cols:[220px_1fr]`, `shadow:[0_12px_32px_rgb(0_0_0/0.3)]`, `bg:[$color.primary]`
  if (val.startsWith('[') && val.endsWith(']')) {
    const arb = decodeArbitraryCssValue(val.slice(1, -1).trim());
    return arb ? resolveBracketedUtilityKey(key, arb) : null;
  }

  // 4b. Table-driven spacing, sizing, border, and radius families
  const spaceSpec = SPACE_UTILITY_PROPS.get(key);
  if (spaceSpec) {
    const sp = tryResolveSpaceValue(val, spaceSpec.allowAuto);
    return sp ? { declarations: [[spaceSpec.prop, sp]] } : null;
  }
  const sizeSpec = SIZE_UTILITY_PROPS.get(key);
  if (sizeSpec) {
    const sz = tryResolveSizeValue(val, sizeSpec.axis);
    return sz ? { declarations: [[sizeSpec.prop, sz]] } : null;
  }
  const borderProps = BORDER_SIDE_PROPS.get(key);
  if (borderProps) {
    const decls = resolveBorderDeclarations(borderProps, val);
    return decls ? { declarations: decls } : null;
  }
  const radiusProps = RADIUS_SIDE_PROPS.get(key);
  if (radiusProps) {
    const r = resolveRadiusValue(val);
    return r ? { declarations: radiusProps.map((prop): [string, string] => [prop, r]) } : null;
  }

  return resolveKeyValueUtility(key, val);
}

export function resolveKeyValueUtility(key: string, val: string): CoreUtilityResult | null {
  return resolveLayoutKeyValue(key, val) ?? resolveVisualKeyValue(key, val);
}

export const BRACKET_SINGLE_PROP_MAP = new Map<string, string>([
  ['w', 'width'],
  ['h', 'height'],
  ['min-w', 'min-width'],
  ['max-w', 'max-width'],
  ['min-h', 'min-height'],
  ['max-h', 'max-height'],
  ['p', 'padding'],
  ['pad', 'padding'],
  ['px', 'padding-inline'],
  ['pad-x', 'padding-inline'],
  ['py', 'padding-block'],
  ['pad-y', 'padding-block'],
  ['pt', 'padding-top'],
  ['pad-t', 'padding-top'],
  ['pr', 'padding-right'],
  ['pad-r', 'padding-right'],
  ['pb', 'padding-bottom'],
  ['pad-b', 'padding-bottom'],
  ['pl', 'padding-left'],
  ['pad-l', 'padding-left'],
  ['ps', 'padding-inline-start'],
  ['pad-s', 'padding-inline-start'],
  ['pis', 'padding-inline-start'],
  ['pe', 'padding-inline-end'],
  ['pad-e', 'padding-inline-end'],
  ['pie', 'padding-inline-end'],
  ['pbs', 'padding-block-start'],
  ['pbe', 'padding-block-end'],
  ['m', 'margin'],
  ['mx', 'margin-inline'],
  ['my', 'margin-block'],
  ['mt', 'margin-top'],
  ['mr', 'margin-right'],
  ['mb', 'margin-bottom'],
  ['ml', 'margin-left'],
  ['ms', 'margin-inline-start'],
  ['mis', 'margin-inline-start'],
  ['me', 'margin-inline-end'],
  ['mie', 'margin-inline-end'],
  ['mbs', 'margin-block-start'],
  ['mbe', 'margin-block-end'],
  ['gap', 'gap'],
  ['gap-x', 'column-gap'],
  ['gap-y', 'row-gap'],
  ['cols', 'grid-template-columns'],
  ['rows', 'grid-template-rows'],
  ['span', 'grid-column'],
  ['row-span', 'grid-row'],
  ['order', 'order'],
  ['flex', 'flex'],
  ['grow', 'flex-grow'],
  ['shrink', 'flex-shrink'],
  ['aspect', 'aspect-ratio'],
  ['bg', 'background'],
  ['fg', 'color'],
  ['color', 'color'],
  ['border-w', 'border-width'],
  ['shadow', 'box-shadow'],
  ['leading', 'line-height'],
  ['tracking', 'letter-spacing'],
  ['opacity', 'opacity'],
  ['outline', 'outline'],
  ['outline-offset', 'outline-offset'],
  ['accent', 'accent-color'],
  ['caret', 'caret-color'],
  ['inset', 'inset'],
  ['inset-x', 'inset-inline'],
  ['inset-inline', 'inset-inline'],
  ['inset-y', 'inset-block'],
  ['inset-block', 'inset-block'],
  ['inset-s', 'inset-inline-start'],
  ['inset-e', 'inset-inline-end'],
  ['inset-bs', 'inset-block-start'],
  ['inset-be', 'inset-block-end'],
  ['start', 'inset-inline-start'],
  ['end', 'inset-inline-end'],
  ['top', 'top'],
  ['right', 'right'],
  ['bottom', 'bottom'],
  ['left', 'left'],
  ['z', 'z-index'],
]);

export function resolveBracketedUtilityKey(
  key: string,
  arb: string
): {
  declarations: Array<[string, string]>;
  extraSelectorRules?: Array<{ suffix: string; declarations: Array<[string, string]> }>;
} | null {
  const singleProp = BRACKET_SINGLE_PROP_MAP.get(key);
  if (singleProp) {
    return { declarations: [[singleProp, arb]] };
  }
  const radiusProps = RADIUS_SIDE_PROPS.get(key);
  if (radiusProps) {
    return { declarations: radiusProps.map((p): [string, string] => [p, arb]) };
  }

  switch (key) {
    case 'size':
    case 'square':
      return {
        declarations: [
          ['width', arb],
          ['height', arb],
        ],
      };
    case 'circle':
      return {
        declarations: [
          ['width', arb],
          ['height', arb],
          ['border-radius', '9999px'],
        ],
      };
    case 'auto-grid':
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-columns', `repeat(auto-fit, minmax(min(100%, ${arb}), 1fr))`],
        ],
      };
    case 'stagger':
      return { declarations: [['--sf-stagger', arb]], extraSelectorRules: STAGGER_RULES };
    case 'space-y':
      return {
        declarations: [],
        extraSelectorRules: [{ suffix: ' > :where(* + *)', declarations: [['margin-top', arb]] }],
      };
    case 'space-x':
      return {
        declarations: [],
        extraSelectorRules: [{ suffix: ' > :where(* + *)', declarations: [['margin-left', arb]] }],
      };
    case 'space-inline':
      return {
        declarations: [],
        extraSelectorRules: [
          { suffix: ' > :where(* + *)', declarations: [['margin-inline-start', arb]] },
        ],
      };
    case 'text':
      return { declarations: [[isColorLikeValue(arb) ? 'color' : 'font-size', arb]] };
    case 'font':
      return { declarations: [[/^\d+$/.test(arb) ? 'font-weight' : 'font-family', arb]] };
    case 'border':
    case 'border-t':
    case 'border-b':
    case 'border-l':
    case 'border-r':
    case 'border-s':
    case 'border-is':
    case 'border-e':
    case 'border-ie':
    case 'border-bs':
    case 'border-be':
    case 'border-inline':
    case 'border-block':
    case 'border-x':
    case 'border-y': {
      const props = BORDER_SIDE_PROPS.get(key) ?? ['border'];
      if (arb.includes(' ')) {
        return { declarations: props.map((p) => [p, arb]) };
      }
      const suffix = isColorLikeValue(arb) ? 'color' : 'width';
      return {
        declarations: props.map((p) => [`${p}-${suffix}`, arb]),
      };
    }
    case 'ring':
      return {
        declarations: [
          ['box-shadow', arb.includes(' ') ? arb : `0 0 0 ${arb} var(--sf-color-primary)`],
        ],
      };
    case 'blur':
      return { declarations: [['filter', `blur(${arb})`]] };
    case 'backdrop':
    case 'backdrop-blur':
      return {
        declarations: [
          ['backdrop-filter', `blur(${arb})`],
          ['-webkit-backdrop-filter', `blur(${arb})`],
        ],
      };
    case 'x':
    case 'translate-x':
      return { declarations: [['transform', `translateX(${arb})`]] };
    case 'y':
    case 'translate-y':
      return { declarations: [['transform', `translateY(${arb})`]] };
    case 'rotate':
      return { declarations: [['transform', `rotate(${arb})`]] };
    case 'scale':
      return { declarations: [['transform', `scale(${arb})`]] };
    case 'duration':
      return {
        declarations: [
          ['transition-duration', arb],
          ['animation-duration', arb],
        ],
      };
    case 'delay':
      return {
        declarations: [
          ['animation-delay', arb],
          ['transition-delay', arb],
        ],
      };
    case 'anchor-area':
    case 'position-area':
      return { declarations: [['position-area', arb]] };
    case 'anchor-try':
    case 'position-try':
      return { declarations: [['position-try-fallbacks', arb]] };
    case 'anim-timeline':
      return { declarations: [['animation-timeline', arb]] };
    case 'anim-range':
      return { declarations: [['animation-range', arb]] };
    default:
      return null;
  }
}

import { buildFluidClamp, decodeArbitraryCssValue } from '../filters.js';
import { SEMANTIC_Z_TOKENS, tokenToCssVar, tokenToCssVarName } from '../theme.js';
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
  BORDER_SIDE_PROPS,
  CONTENT_MAP,
  FLUID_SPACE_PROPS,
  FONT_WEIGHTS,
  GRADIENT_DIR_MAP,
  GRADIENT_PRESETS,
  ITEMS_MAP,
  JUSTIFY_MAP,
  LEADING_MAP,
  RADIUS_SIDE_PROPS,
  RESIZE_MAP,
  SELF_MAP,
  SIZE_UTILITY_PROPS,
  SPACE_UTILITY_PROPS,
  STAGGER_RULES,
  STATIC_SINGLE_WORD_UTILITIES,
  TEXT_SIZES,
  TRACKING_MAP,
  type CoreUtilityResult,
} from './tables.js';
import {
  isColorLikeValue,
  isCssMathOrVarFunction,
  isRawCssUnit,
  isValidFlexShorthand,
  isValidGridTrackList,
  isValidPlaceItems,
  parseWidthColorPair,
  resolveBlurValue,
  resolveBorderDeclarations,
  resolveColorValue,
  resolveRadiusValue,
  resolveTimeValue,
  TOKEN_REF_RE,
  tryResolveLengthOrNumberPx,
  tryResolveSizeValue,
  tryResolveSpaceValue,
} from './values.js';

const NEGATIVE_CORE_UTILITY_RE =
  /^-(m|mx|my|mt|mr|mb|ml|ms|me|mbs|mbe|top|right|bottom|left|start|end|inset|inset-x|inset-y|inset-inline|inset-block|inset-s|inset-e|x|y|translate-x|translate-y|rotate|z)(?::|-)(.+)$/;
const HYPHEN_KEY_VALUE_RE =
  /^(p|pad|px|py|pt|pr|pb|pl|ps|pe|pbs|pbe|m|mx|my|mt|mr|mb|ml|ms|me|mbs|mbe|gap|w|h|radius|rounded|shadow|cols|span|z|opacity)-(.+)$/;
const VIEW_TRANSITION_IDENT_RE = /^(?:none|-?[a-zA-Z_][a-zA-Z0-9_-]*)$/;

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
  switch (key) {
    // Grid & Flex
    case 'cols':
      if (val === 'auto-fit' || val === 'auto-fill') {
        return {
          declarations: [['grid-template-columns', `repeat(${val}, minmax(220px, 1fr))`]],
        };
      }
      if (val === 'none' || val === 'subgrid') {
        return { declarations: [['grid-template-columns', val]] };
      }
      if (/^\d+$/.test(val)) {
        return {
          declarations: [['grid-template-columns', `repeat(${val}, minmax(0, 1fr))`]],
        };
      }
      return isValidGridTrackList(val)
        ? { declarations: [['grid-template-columns', decodeArbitraryCssValue(val)]] }
        : null;
    case 'rows':
      if (val === 'none' || val === 'subgrid') {
        return { declarations: [['grid-template-rows', val]] };
      }
      if (/^\d+$/.test(val)) {
        return {
          declarations: [['grid-template-rows', `repeat(${val}, minmax(0, 1fr))`]],
        };
      }
      return isValidGridTrackList(val)
        ? { declarations: [['grid-template-rows', decodeArbitraryCssValue(val)]] }
        : null;
    case 'order':
      if (val === 'first') return { declarations: [['order', '-9999']] };
      if (val === 'last') return { declarations: [['order', '9999']] };
      if (val === 'none') return { declarations: [['order', '0']] };
      return /^-?\d+$/.test(val) ? { declarations: [['order', val]] } : null;
    case 'auto-grid': {
      const minW = tryResolveSizeValue(val, 'w');
      if (!minW) return null;
      return {
        declarations: [
          ['display', 'grid'],
          ['grid-template-columns', `repeat(auto-fit, minmax(min(100%, ${minW}), 1fr))`],
        ],
      };
    }
    case 'stagger': {
      let step: string | null = null;
      if (/^\d+$/.test(val)) step = `${val}ms`;
      else if (/^\d+(?:\.\d+)?(?:ms|s)$/.test(val)) step = val;
      else if (TOKEN_REF_RE.test(val)) step = tokenToCssVar(val);
      else if (isCssMathOrVarFunction(val)) step = decodeArbitraryCssValue(val);
      if (!step) return null;
      return {
        declarations: [['--sf-stagger', step]],
        extraSelectorRules: STAGGER_RULES,
      };
    }
    case 'span':
      if (val === 'full') return { declarations: [['grid-column', '1 / -1']] };
      return /^\d+$/.test(val)
        ? { declarations: [['grid-column', `span ${val} / span ${val}`]] }
        : null;
    case 'row-span':
      if (val === 'full') return { declarations: [['grid-row', '1 / -1']] };
      return /^\d+$/.test(val)
        ? { declarations: [['grid-row', `span ${val} / span ${val}`]] }
        : null;
    case 'fit':
    case 'object':
      return ALLOWED_OBJECT_FITS.has(val) ? { declarations: [['object-fit', val]] } : null;
    case 'space-y': {
      const sp = tryResolveSpaceValue(val, true);
      if (!sp) return null;
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['margin-top', sp]],
          },
        ],
      };
    }
    case 'space-x': {
      const sp = tryResolveSpaceValue(val, true);
      if (!sp) return null;
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['margin-left', sp]],
          },
        ],
      };
    }
    case 'space-inline': {
      const sp = tryResolveSpaceValue(val, true);
      if (!sp) return null;
      return {
        declarations: [],
        extraSelectorRules: [
          {
            suffix: ' > :where(* + *)',
            declarations: [['margin-inline-start', sp]],
          },
        ],
      };
    }
    case 'items':
      return Object.hasOwn(ITEMS_MAP, val)
        ? { declarations: [['align-items', ITEMS_MAP[val]]] }
        : null;
    case 'justify':
      return Object.hasOwn(JUSTIFY_MAP, val)
        ? { declarations: [['justify-content', JUSTIFY_MAP[val]]] }
        : null;
    case 'content':
      return Object.hasOwn(CONTENT_MAP, val)
        ? { declarations: [['align-content', CONTENT_MAP[val]]] }
        : null;
    case 'place-items':
      return isValidPlaceItems(val)
        ? { declarations: [['place-items', val.replace(/_/g, ' ')]] }
        : null;
    case 'self':
      return Object.hasOwn(SELF_MAP, val)
        ? { declarations: [['align-self', SELF_MAP[val]]] }
        : null;
    case 'flex':
      if (val === '1') return { declarations: [['flex', '1 1 0%']] };
      if (val === 'auto') return { declarations: [['flex', '1 1 auto']] };
      if (val === 'initial') return { declarations: [['flex', '0 1 auto']] };
      if (val === 'none') return { declarations: [['flex', 'none']] };
      return isValidFlexShorthand(val)
        ? { declarations: [['flex', decodeArbitraryCssValue(val)]] }
        : null;
    case 'grow':
      return /^\d+(?:\.\d+)?$/.test(val) ? { declarations: [['flex-grow', val]] } : null;
    case 'shrink':
      return /^\d+(?:\.\d+)?$/.test(val) ? { declarations: [['flex-shrink', val]] } : null;

    // Sizing shortcuts
    case 'size':
    case 'square': {
      const s = tryResolveSizeValue(val, 'w');
      return s
        ? {
            declarations: [
              ['width', s],
              ['height', s],
            ],
          }
        : null;
    }
    case 'circle': {
      const s = tryResolveSizeValue(val, 'w');
      if (!s) return null;
      return {
        declarations: [
          ['width', s],
          ['height', s],
          ['border-radius', '9999px'],
        ],
      };
    }
    case 'aspect': {
      if (val === 'square') return { declarations: [['aspect-ratio', '1 / 1']] };
      if (val === 'video') return { declarations: [['aspect-ratio', '16 / 9']] };
      if (val === 'auto') return { declarations: [['aspect-ratio', 'auto']] };
      const ratioMatch = val.match(/^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/);
      if (ratioMatch) {
        return {
          declarations: [
            ['aspect-ratio', ratioMatch[2] ? `${ratioMatch[1]} / ${ratioMatch[2]}` : ratioMatch[1]],
          ],
        };
      }
      if (TOKEN_REF_RE.test(val)) {
        return { declarations: [['aspect-ratio', tokenToCssVar(val)]] };
      }
      if (isCssMathOrVarFunction(val)) {
        return { declarations: [['aspect-ratio', decodeArbitraryCssValue(val)]] };
      }
      return null;
    }

    // Surfaces & Borders
    case 'bg': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['background', c]] } : null;
    }
    case 'fg':
    case 'color': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['color', c]] } : null;
    }
    case 'text': {
      if (
        val === 'left' ||
        val === 'center' ||
        val === 'right' ||
        val === 'justify' ||
        val === 'start' ||
        val === 'end'
      ) {
        return { declarations: [['text-align', val]] };
      }
      if (val === 'balance' || val === 'pretty' || val === 'nowrap') {
        return { declarations: [['text-wrap', val]] };
      }
      if (Object.hasOwn(TEXT_SIZES, val)) {
        const [fs, lh] = TEXT_SIZES[val];
        return {
          declarations: [
            ['font-size', fs],
            ['line-height', lh],
          ],
        };
      }
      const c = resolveColorValue(val);
      if (c) return { declarations: [['color', c]] };
      if (isRawCssUnit(val)) return { declarations: [['font-size', val]] };
      return null;
    }
    case 'border-w': {
      const bw = tryResolveLengthOrNumberPx(val);
      return bw ? { declarations: [['border-width', bw]] } : null;
    }
    case 'shadow': {
      if (val === 'none') return { declarations: [['box-shadow', 'none']] };
      if (TOKEN_REF_RE.test(val)) return { declarations: [['box-shadow', tokenToCssVar(val)]] };
      if (ALLOWED_SHADOWS.has(val)) {
        return { declarations: [['box-shadow', tokenToCssVar(`shadow.${val}`)]] };
      }
      return null;
    }
    case 'ring': {
      if (val === '0' || val === 'none') {
        return { declarations: [['box-shadow', 'none']] };
      }
      const pair = parseWidthColorPair(val);
      if (pair) return { declarations: [['box-shadow', `0 0 0 ${pair.width} ${pair.color}`]] };
      const w = tryResolveLengthOrNumberPx(val);
      if (w) return { declarations: [['box-shadow', `0 0 0 ${w} var(--sf-color-primary)`]] };
      const c = resolveColorValue(val);
      return c ? { declarations: [['box-shadow', `0 0 0 2px ${c}`]] } : null;
    }

    // Typography
    case 'font':
      if (val === 'sans' || val === 'mono') {
        return { declarations: [['font-family', tokenToCssVar(`font.${val}`)]] };
      }
      if (Object.hasOwn(FONT_WEIGHTS, val)) {
        return { declarations: [['font-weight', FONT_WEIGHTS[val]]] };
      }
      if (/^\d{3}$/.test(val)) {
        return { declarations: [['font-weight', val]] };
      }
      return null;
    case 'leading': {
      if (Object.hasOwn(LEADING_MAP, val))
        return { declarations: [['line-height', LEADING_MAP[val]]] };
      if (TOKEN_REF_RE.test(val)) return { declarations: [['line-height', tokenToCssVar(val)]] };
      if (/^\d+(?:\.\d+)?$/.test(val) || isRawCssUnit(val)) {
        return { declarations: [['line-height', val]] };
      }
      return null;
    }
    case 'tracking': {
      if (Object.hasOwn(TRACKING_MAP, val))
        return { declarations: [['letter-spacing', TRACKING_MAP[val]]] };
      if (TOKEN_REF_RE.test(val)) return { declarations: [['letter-spacing', tokenToCssVar(val)]] };
      if (isRawCssUnit(val)) return { declarations: [['letter-spacing', val]] };
      return null;
    }
    case 'align':
      return ALLOWED_ALIGNS.has(val) ? { declarations: [['text-align', val]] } : null;
    case 'line-clamp':
    case 'truncate':
      if (val === 'none') {
        return {
          declarations: [
            ['overflow', 'visible'],
            ['display', 'block'],
            ['-webkit-box-orient', 'horizontal'],
            ['-webkit-line-clamp', 'unset'],
          ],
        };
      }
      if (!/^\d+$/.test(val)) return null;
      return {
        declarations: [
          ['overflow', 'hidden'],
          ['display', '-webkit-box'],
          ['-webkit-box-orient', 'vertical'],
          ['-webkit-line-clamp', val],
        ],
      };

    // Effects, Positioning & Misc
    case 'opacity': {
      if (TOKEN_REF_RE.test(val)) return { declarations: [['opacity', tokenToCssVar(val)]] };
      if (!/^\d+(?:\.\d+)?%?$/.test(val)) return null;
      const num = Number(val.replace(/%$/, ''));
      const op = val.endsWith('%') || num > 1 ? String(num / 100) : val;
      return { declarations: [['opacity', op]] };
    }
    case 'blur': {
      const resolved = resolveBlurValue(val);
      return resolved ? { declarations: [['filter', `blur(${resolved})`]] } : null;
    }
    case 'backdrop-blur':
    case 'backdrop': {
      const resolved = resolveBlurValue(val);
      if (!resolved) return null;
      const b = `blur(${resolved})`;
      return {
        declarations: [
          ['backdrop-filter', b],
          ['-webkit-backdrop-filter', b],
        ],
      };
    }
    case 'view-transition':
      return VIEW_TRANSITION_IDENT_RE.test(val)
        ? { declarations: [['view-transition-name', val]] }
        : null;
    case 'scrollbar':
      if (val === 'none') {
        return { declarations: [['scrollbar-width', 'none']] };
      }
      if (val === 'thin') {
        return { declarations: [['scrollbar-width', 'thin']] };
      }
      return null;
    case 'scale': {
      if (TOKEN_REF_RE.test(val))
        return { declarations: [['transform', `scale(${tokenToCssVar(val)})`]] };
      if (!/^-?\d+(?:\.\d+)?%?$/.test(val)) return null;
      const num = Number(val.replace(/%$/, ''));
      const sc = val.endsWith('%') || Math.abs(num) > 4 ? String(num / 100) : val;
      return { declarations: [['transform', `scale(${sc})`]] };
    }
    case 'translate-y':
    case 'y': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['transform', `translateY(${sp})`]] } : null;
    }
    case 'translate-x':
    case 'x': {
      const sp = tryResolveSpaceValue(val, false);
      return sp ? { declarations: [['transform', `translateX(${sp})`]] } : null;
    }
    case 'rotate': {
      let deg: string | null = null;
      if (/^-?\d+(\.\d+)?$/.test(val)) deg = `${val}deg`;
      else if (/^-?\d+(\.\d+)?(?:deg|rad|grad|turn)$/.test(val)) deg = val;
      else if (TOKEN_REF_RE.test(val)) deg = tokenToCssVar(val);
      else if (isCssMathOrVarFunction(val)) deg = decodeArbitraryCssValue(val);
      return deg ? { declarations: [['transform', `rotate(${deg})`]] } : null;
    }
    case 'glow': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [['box-shadow', `0 0 28px -4px color-mix(in oklab, ${c} 48%, transparent)`]],
      };
    }
    case 'gradient-text': {
      if (val === 'brand' || val === 'aurora') {
        return {
          declarations: [
            [
              'background-image',
              'linear-gradient(135deg, var(--sf-color-primary) 0%, var(--sf-color-accent) 52%, var(--sf-color-secondary) 100%)',
            ],
            ['-webkit-background-clip', 'text'],
            ['background-clip', 'text'],
            ['color', 'transparent'],
            ['-webkit-text-fill-color', 'transparent'],
          ],
        };
      }
      return null;
    }
    case 'bg-gradient':
    case 'gradient': {
      if (Object.hasOwn(GRADIENT_PRESETS, val)) {
        return { declarations: [['background-image', GRADIENT_PRESETS[val]]] };
      }
      if (val === 'none') {
        return { declarations: [['background-image', 'none']] };
      }
      if (val === 'radial') {
        return {
          declarations: [
            [
              'background-image',
              'radial-gradient(in oklab circle at center, var(--sf-grad-stops, var(--sf-grad-from, var(--sf-color-primary)), var(--sf-grad-to, transparent)))',
            ],
          ],
        };
      }
      const dir = Object.hasOwn(GRADIENT_DIR_MAP, val)
        ? GRADIENT_DIR_MAP[val]
        : /^-?\d+(\.\d+)?deg$/.test(val)
          ? val
          : null;
      if (dir) {
        return {
          declarations: [
            ['--sf-grad-dir', dir],
            [
              'background-image',
              'linear-gradient(in oklab var(--sf-grad-dir, 135deg), var(--sf-grad-stops, var(--sf-grad-from, var(--sf-color-primary)), var(--sf-grad-to, transparent)))',
            ],
          ],
        };
      }
      return null;
    }
    case 'from': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [
          ['--sf-grad-from', c],
          [
            'background-image',
            'linear-gradient(in oklab var(--sf-grad-dir, 135deg), var(--sf-grad-stops, var(--sf-grad-from, transparent), var(--sf-grad-to, transparent)))',
          ],
        ],
      };
    }
    case 'via': {
      const c = resolveColorValue(val);
      if (!c) return null;
      return {
        declarations: [
          [
            '--sf-grad-stops',
            `var(--sf-grad-from, transparent), ${c}, var(--sf-grad-to, transparent)`,
          ],
        ],
      };
    }
    case 'to': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['--sf-grad-to', c]] } : null;
    }
    case 'animate': {
      if (Object.hasOwn(ANIMATE_MAP, val)) {
        return {
          declarations: [['animation', ANIMATE_MAP[val][0]]],
          keyframeName: ANIMATE_MAP[val][1],
        };
      }
      return null;
    }
    case 'delay': {
      const ms = resolveTimeValue(val);
      return ms
        ? {
            declarations: [
              ['animation-delay', ms],
              ['transition-delay', ms],
            ],
          }
        : null;
    }
    case 'duration': {
      const ms = resolveTimeValue(val);
      return ms
        ? {
            declarations: [
              ['transition-duration', ms],
              ['animation-duration', ms],
            ],
          }
        : null;
    }
    case 'fluid-text': {
      const parts = val.split(':');
      if (parts.length === 2) {
        const minExpr = Object.hasOwn(TEXT_SIZES, parts[0])
          ? TEXT_SIZES[parts[0]][0]
          : isRawCssUnit(parts[0])
            ? parts[0]
            : null;
        const maxExpr = Object.hasOwn(TEXT_SIZES, parts[1])
          ? TEXT_SIZES[parts[1]][0]
          : isRawCssUnit(parts[1])
            ? parts[1]
            : null;
        if (minExpr && maxExpr) {
          return {
            declarations: [['font-size', buildFluidClamp(minExpr, maxExpr)]],
          };
        }
      }
      return null;
    }
    case 'fluid-pad':
    case 'fluid-p':
    case 'fluid-px':
    case 'fluid-py':
    case 'fluid-gap':
    case 'fluid-m':
    case 'fluid-mt':
    case 'fluid-mb': {
      const parts = val.split(':');
      const cssProp = Object.hasOwn(FLUID_SPACE_PROPS, key) ? FLUID_SPACE_PROPS[key] : undefined;
      if (parts.length === 2 && cssProp) {
        const minExpr = tryResolveSpaceValue(parts[0], false);
        const maxExpr = tryResolveSpaceValue(parts[1], false);
        if (minExpr && maxExpr) {
          return {
            declarations: [[cssProp, buildFluidClamp(minExpr, maxExpr)]],
          };
        }
      }
      return null;
    }
    case 'cursor':
      return ALLOWED_CURSORS.has(val) ? { declarations: [['cursor', val]] } : null;
    case 'select':
      return ALLOWED_SELECTS.has(val) ? { declarations: [['user-select', val]] } : null;
    case 'pointer':
      return ALLOWED_POINTERS.has(val) ? { declarations: [['pointer-events', val]] } : null;
    case 'outline': {
      if (val === '0' || val === 'none') {
        return { declarations: [['outline', 'none']] };
      }
      const pair = parseWidthColorPair(val);
      if (pair) return { declarations: [['outline', `${pair.width} solid ${pair.color}`]] };
      if (/^\d+$/.test(val)) {
        return { declarations: [['outline', `${val}px solid var(--sf-color-primary)`]] };
      }
      const c = resolveColorValue(val);
      return c ? { declarations: [['outline', `2px solid ${c}`]] } : null;
    }
    case 'outline-offset': {
      const off = tryResolveLengthOrNumberPx(val);
      return off ? { declarations: [['outline-offset', off]] } : null;
    }
    case 'accent': {
      if (val === 'auto') return { declarations: [['accent-color', 'auto']] };
      const c = resolveColorValue(val);
      return c ? { declarations: [['accent-color', c]] } : null;
    }
    case 'caret': {
      const c = resolveColorValue(val);
      return c ? { declarations: [['caret-color', c]] } : null;
    }
    case 'resize':
      return Object.hasOwn(RESIZE_MAP, val)
        ? { declarations: [['resize', RESIZE_MAP[val]]] }
        : null;
    case 'isolation':
      return val === 'isolate' || val === 'auto' ? { declarations: [['isolation', val]] } : null;
    case 'whitespace':
    case 'white-space':
      return ALLOWED_WHITESPACE.has(val) ? { declarations: [['white-space', val]] } : null;
    case 'appearance':
      if (val === 'none' || val === 'auto') {
        return {
          declarations:
            val === 'none'
              ? [
                  ['appearance', 'none'],
                  ['-webkit-appearance', 'none'],
                ]
              : [['appearance', 'auto']],
        };
      }
      return null;
    case 'table':
      if (val === 'fixed' || val === 'auto') {
        return { declarations: [['table-layout', val]] };
      }
      return null;
    case 'list':
      if (val === 'none' || val === 'disc' || val === 'decimal') {
        return { declarations: [['list-style-type', val]] };
      }
      return null;
    case 'overflow':
    case 'overflow-x':
    case 'overflow-y':
      return ALLOWED_OVERFLOWS.has(val) ? { declarations: [[key, val]] } : null;
    case 'container': {
      if (val === 'size' || val === 'inline-size' || val === 'normal') {
        return { declarations: [['container-type', val]] };
      }
      const slashIdx = val.indexOf('/');
      if (slashIdx > 0) {
        const cName = val.slice(0, slashIdx).trim();
        const cType = val.slice(slashIdx + 1).trim();
        if (
          /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(cName) &&
          (cType === 'size' || cType === 'inline-size' || cType === 'normal')
        ) {
          return {
            declarations: [
              ['container-type', cType],
              ['container-name', cName],
            ],
          };
        }
        return null;
      }
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(val)) {
        return {
          declarations: [
            ['container-type', 'inline-size'],
            ['container-name', val],
          ],
        };
      }
      return null;
    }
    case 'z':
      if (Object.hasOwn(SEMANTIC_Z_TOKENS, `z.${val}`)) {
        return { declarations: [['z-index', tokenToCssVar(`z.${val}`)]] };
      }
      return /^(?:auto|-?\d+)$/.test(val) ? { declarations: [['z-index', val]] } : null;

    // CSS Anchor Positioning (`anchor-name:*`, `anchor:*`, `anchor-area:*`, `anchor-try:*`, `anchor-visible:*`)
    case 'anchor-name': {
      if (val === 'none') return { declarations: [['anchor-name', 'none']] };
      const clean = val.startsWith('--') ? val.slice(2) : val;
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) return null;
      return { declarations: [['anchor-name', `--${clean}`]] };
    }
    case 'anchor':
    case 'position-anchor': {
      if (val === 'auto' || val === 'none') return { declarations: [['position-anchor', val]] };
      const clean = val.startsWith('--') ? val.slice(2) : val;
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) return null;
      return { declarations: [['position-anchor', `--${clean}`]] };
    }
    case 'anchor-area':
    case 'position-area': {
      const ANCHOR_AREA_MAP: Record<string, string> = {
        top: 'top',
        bottom: 'bottom',
        left: 'left',
        right: 'right',
        center: 'center',
        'top-start': 'top span-inline-end',
        'top-end': 'top span-inline-start',
        'top-left': 'top left',
        'top-right': 'top right',
        'bottom-start': 'bottom span-inline-end',
        'bottom-end': 'bottom span-inline-start',
        'bottom-left': 'bottom left',
        'bottom-right': 'bottom right',
        'left-start': 'left span-block-end',
        'left-end': 'left span-block-start',
        'right-start': 'right span-block-end',
        'right-end': 'right span-block-start',
        'block-start': 'block-start',
        'block-end': 'block-end',
        'inline-start': 'inline-start',
        'inline-end': 'inline-end',
        'span-all': 'span-all',
      };
      if (Object.hasOwn(ANCHOR_AREA_MAP, val)) {
        return { declarations: [['position-area', ANCHOR_AREA_MAP[val]]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['position-area', arb]] } : null;
      }
      return null;
    }
    case 'anchor-try':
    case 'position-try': {
      const ANCHOR_TRY_MAP: Record<string, string> = {
        none: 'none',
        'flip-block': 'flip-block',
        'flip-inline': 'flip-inline',
        'flip-start': 'flip-start',
        'flip-both': 'flip-block, flip-inline',
        all: 'flip-block, flip-inline, flip-block flip-inline',
      };
      if (Object.hasOwn(ANCHOR_TRY_MAP, val)) {
        return { declarations: [['position-try-fallbacks', ANCHOR_TRY_MAP[val]]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['position-try-fallbacks', arb]] } : null;
      }
      return null;
    }
    case 'anchor-visible': {
      const ALLOWED_VIS = new Set(['always', 'anchors-valid', 'anchors-visible', 'no-overflow']);
      return ALLOWED_VIS.has(val) ? { declarations: [['position-visibility', val]] } : null;
    }

    // Scroll-Driven Animations (`scroll-timeline:*`, `view-timeline:*`, `anim-timeline:*`, `anim-range:*`)
    case 'scroll-timeline':
    case 'view-timeline': {
      const slashIdx = val.indexOf('/');
      const rawName = slashIdx > 0 ? val.slice(0, slashIdx) : val;
      const axis = slashIdx > 0 ? val.slice(slashIdx + 1) : 'block';
      const clean = rawName.startsWith('--') ? rawName.slice(2) : rawName;
      const ALLOWED_AXES = new Set(['block', 'inline', 'x', 'y']);
      if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean) || !ALLOWED_AXES.has(axis)) return null;
      return {
        declarations: [
          [`${key}-name`, `--${clean}`],
          [`${key}-axis`, axis],
        ],
      };
    }
    case 'anim-timeline': {
      const TIMELINE_MAP: Record<string, string> = {
        auto: 'auto',
        none: 'none',
        scroll: 'scroll()',
        'scroll-x': 'scroll(x)',
        'scroll-y': 'scroll(y)',
        'scroll-block': 'scroll(block)',
        'scroll-inline': 'scroll(inline)',
        'scroll-root': 'scroll(root)',
        view: 'view()',
        'view-x': 'view(x)',
        'view-y': 'view(y)',
        'view-block': 'view(block)',
        'view-inline': 'view(inline)',
      };
      if (Object.hasOwn(TIMELINE_MAP, val)) {
        return { declarations: [['animation-timeline', TIMELINE_MAP[val]]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['animation-timeline', arb]] } : null;
      }
      const clean = val.startsWith('--') ? val.slice(2) : val;
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean)) {
        return { declarations: [['animation-timeline', `--${clean}`]] };
      }
      return null;
    }
    case 'anim-range': {
      const ALLOWED_RANGES = new Set([
        'normal',
        'cover',
        'contain',
        'entry',
        'exit',
        'entry-crossing',
        'exit-crossing',
      ]);
      if (ALLOWED_RANGES.has(val)) {
        return { declarations: [['animation-range', val]] };
      }
      if (val.startsWith('[') && val.endsWith(']')) {
        const arb = decodeArbitraryCssValue(val.slice(1, -1));
        return arb ? { declarations: [['animation-range', arb]] } : null;
      }
      return null;
    }
    default:
      return null;
  }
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

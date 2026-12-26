import { decodeArbitraryCssValue } from '../filters.js';
import { SEMANTIC_Z_TOKENS, tokenToCssVar } from '../theme.js';
import {
  ALLOWED_OBJECT_FITS,
  ALLOWED_OVERFLOWS,
  CONTENT_MAP,
  ITEMS_MAP,
  JUSTIFY_MAP,
  SELF_MAP,
  STAGGER_RULES,
  type CoreUtilityResult,
} from './tables.js';
import {
  isCssMathOrVarFunction,
  isValidFlexShorthand,
  isValidGridTrackList,
  isValidPlaceItems,
  TOKEN_REF_RE,
  tryResolveSizeValue,
  tryResolveSpaceValue,
} from './values.js';

export function resolveLayoutKeyValue(key: string, val: string): CoreUtilityResult | null {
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
    default:
      return null;
  }
}

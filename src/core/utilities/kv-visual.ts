import { buildFluidClamp, decodeArbitraryCssValue } from '../filters.js';
import { tokenToCssVar } from '../theme.js';
import {
  ALLOWED_ALIGNS,
  ALLOWED_CURSORS,
  ALLOWED_POINTERS,
  ALLOWED_SELECTS,
  ALLOWED_SHADOWS,
  ALLOWED_WHITESPACE,
  ANIMATE_MAP,
  FLUID_SPACE_PROPS,
  FONT_WEIGHTS,
  GRADIENT_DIR_MAP,
  GRADIENT_PRESETS,
  LEADING_MAP,
  RESIZE_MAP,
  TEXT_SIZES,
  TRACKING_MAP,
  type CoreUtilityResult,
} from './tables.js';
import {
  isCssMathOrVarFunction,
  isRawCssUnit,
  parseWidthColorPair,
  resolveBlurValue,
  resolveColorValue,
  resolveTimeValue,
  TOKEN_REF_RE,
  tryResolveLengthOrNumberPx,
  tryResolveSpaceValue,
} from './values.js';

const VIEW_TRANSITION_IDENT_RE = /^(?:none|-?[a-zA-Z_][a-zA-Z0-9_-]*)$/;

export function resolveVisualKeyValue(key: string, val: string): CoreUtilityResult | null {
  switch (key) {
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

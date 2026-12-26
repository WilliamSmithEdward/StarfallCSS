import { suggestClosest, tokenToCssVarName } from '../theme.js';
import {
  buildFluidClamp,
  emitValueDiag,
  normalizePercent,
  type ParsedFilter,
  type ValueDiagnosticHandler,
} from './tokens.js';

export const KNOWN_PIPE_FILTERS = [
  'alpha',
  'opacity',
  'lighten',
  'tint',
  'darken',
  'shade',
  'mix',
  'scale',
  'mul',
  'div',
  'add',
  'plus',
  'sub',
  'minus',
  'min',
  'max',
  'clamp',
  'autofit',
  'autofill',
  'ease',
  'delay',
  'for',
  'props',
  'blur',
  'saturate',
  'contrast',
  'brightness',
  'bevel',
  'ring',
  'fallback',
  'default',
  'var',
  'fluid',
  'glow',
  'drop-shadow',
  'elevation',
  'important',
];

const NAMED_EASING_CURVES: Record<string, string> = {
  spring: 'cubic-bezier(0.22, 1, 0.36, 1)',
  snappy: 'cubic-bezier(0.16, 1, 0.3, 1)',
  bounce: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  out: 'var(--sf-ease-out)',
  'in-out': 'var(--sf-ease-in-out)',
  linear: 'linear',
};

const STANDARD_CSS_EASINGS = new Set([
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'step-start',
  'step-end',
]);

const ELEVATION_LEVELS = ['sm', 'md', 'lg', 'xl'] as const;

function isValidPercentArg(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    /^-?\d+(?:\.\d+)?%?$/.test(trimmed) || trimmed.startsWith('var(') || trimmed.startsWith('calc(')
  );
}

function validatePercentFilterArg(
  filterName: string,
  arg: string | undefined,
  onDiagnostic?: ValueDiagnosticHandler
): void {
  if (arg !== undefined && !isValidPercentArg(arg)) {
    emitValueDiag(onDiagnostic, {
      code: 'SF_INVALID_PIPE_ARG',
      token: arg,
      message: `Invalid percentage argument "${arg}" for ${filterName}(). Expected a percentage like "20%" or decimal "0.2".`,
    });
  }
}

function mixOklabPercent(
  filterName: string,
  firstColor: string,
  secondColor: string,
  rawPct: string | undefined,
  defaultPct: string,
  onDiagnostic: ValueDiagnosticHandler | undefined,
  percentOnFirst: boolean = false
): string {
  validatePercentFilterArg(filterName, rawPct, onDiagnostic);
  const pctSource = rawPct && rawPct.trim().length > 0 ? rawPct : defaultPct;
  const pct = normalizePercent(pctSource);
  return percentOnFirst
    ? `color-mix(in oklab, ${firstColor} ${pct}, ${secondColor})`
    : `color-mix(in oklab, ${firstColor}, ${secondColor} ${pct})`;
}

export const WHOLE_VALUE_FILTERS = new Set([
  'for',
  'props',
  'ease',
  'delay',
  'bevel',
  'ring',
  'important',
]);

export const OPTICAL_FILTERS = new Set(['blur', 'saturate', 'contrast', 'brightness']);

export function applyFilter(
  baseValue: string,
  filter: ParsedFilter,
  resolvedArgs: string[],
  onDiagnostic?: ValueDiagnosticHandler
): string {
  switch (filter.name) {
    case 'alpha':
    case 'opacity': {
      return mixOklabPercent(
        filter.name,
        baseValue,
        'transparent',
        resolvedArgs[0],
        '50%',
        onDiagnostic,
        true
      );
    }
    case 'lighten':
    case 'tint': {
      return mixOklabPercent(filter.name, baseValue, 'white', resolvedArgs[0], '10%', onDiagnostic);
    }
    case 'darken':
    case 'shade': {
      return mixOklabPercent(filter.name, baseValue, 'black', resolvedArgs[0], '10%', onDiagnostic);
    }
    case 'mix': {
      if (resolvedArgs.length === 0 || !resolvedArgs[0]) {
        emitValueDiag(onDiagnostic, {
          code: 'SF_INVALID_PIPE_ARG',
          token: 'mix',
          message: 'Pipe filter "mix()" requires a target color (e.g. "mix($color.accent, 40%)").',
        });
      }
      return mixOklabPercent(
        'mix',
        baseValue,
        resolvedArgs[0] ?? 'transparent',
        resolvedArgs[1],
        '50%',
        onDiagnostic
      );
    }
    case 'scale':
    case 'mul': {
      const factor = resolvedArgs[0] ?? '1';
      return `calc(${baseValue} * ${factor})`;
    }
    case 'div': {
      const divisor = resolvedArgs[0] ?? '1';
      return `calc(${baseValue} / ${divisor})`;
    }
    case 'add':
    case 'plus': {
      const delta = resolvedArgs[0] ?? '0px';
      return `calc(${baseValue} + ${delta})`;
    }
    case 'sub':
    case 'minus': {
      const delta = resolvedArgs[0] ?? '0px';
      return `calc(${baseValue} - ${delta})`;
    }
    case 'min': {
      const bound = resolvedArgs[0] ?? '100%';
      return `min(${baseValue}, ${bound})`;
    }
    case 'max': {
      const bound = resolvedArgs[0] ?? '0px';
      return `max(${baseValue}, ${bound})`;
    }
    case 'clamp': {
      const minBound = resolvedArgs[0] ?? '0px';
      const maxBound = resolvedArgs[1] ?? '100%';
      return `clamp(${minBound}, ${baseValue}, ${maxBound})`;
    }
    case 'autofit':
    case 'autofill': {
      const mode = filter.name === 'autofill' ? 'auto-fill' : 'auto-fit';
      const maxTrack = resolvedArgs[0] ?? '1fr';
      return `repeat(${mode}, minmax(min(100%, ${baseValue}), ${maxTrack}))`;
    }
    case 'ease': {
      const rawCurve = (resolvedArgs[0] ?? 'out').trim();
      const hasNamedCurve = Object.hasOwn(NAMED_EASING_CURVES, rawCurve);
      const isValidCurve =
        hasNamedCurve ||
        STANDARD_CSS_EASINGS.has(rawCurve) ||
        rawCurve.startsWith('cubic-bezier(') ||
        rawCurve.startsWith('steps(') ||
        rawCurve.startsWith('linear(') ||
        rawCurve.startsWith('var(');
      if (resolvedArgs.length > 0 && !isValidCurve) {
        const hint = suggestClosest(rawCurve, [
          ...Object.keys(NAMED_EASING_CURVES),
          ...STANDARD_CSS_EASINGS,
        ]);
        emitValueDiag(onDiagnostic, {
          code: 'SF_INVALID_PIPE_ARG',
          token: rawCurve,
          suggestion: hint ?? undefined,
          message: `Unknown ease() curve "${rawCurve}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
      const curve = hasNamedCurve ? NAMED_EASING_CURVES[rawCurve] : rawCurve;
      return `${baseValue} ${curve}`;
    }
    case 'delay': {
      const wait = (resolvedArgs[0] ?? '0ms').trim();
      return `${baseValue} ${wait}`;
    }
    case 'for':
    case 'props': {
      const targets = resolvedArgs.map((p) => p.trim()).filter(Boolean);
      if (targets.length === 0) {
        emitValueDiag(onDiagnostic, {
          code: 'SF_INVALID_PIPE_ARG',
          token: filter.name,
          message: `Pipe filter "${filter.name}()" requires at least one CSS property (e.g. "${filter.name}(transform, opacity)").`,
        });
      }
      const propList = targets.length > 0 ? targets : ['all'];
      return propList.map((prop) => `${prop} ${baseValue}`).join(', ');
    }
    case 'blur': {
      if (resolvedArgs.length === 0) {
        return `blur(${baseValue})`;
      }
      return `${baseValue} blur(${resolvedArgs[0]})`;
    }
    case 'saturate':
    case 'contrast':
    case 'brightness': {
      if (resolvedArgs.length === 0) {
        return `${filter.name}(${normalizePercent(baseValue)})`;
      }
      validatePercentFilterArg(filter.name, resolvedArgs[0], onDiagnostic);
      return `${baseValue} ${filter.name}(${normalizePercent(resolvedArgs[0])})`;
    }
    case 'bevel': {
      const mixed = mixOklabPercent(
        'bevel',
        resolvedArgs[0] ?? 'white',
        'transparent',
        resolvedArgs[1],
        '10%',
        onDiagnostic,
        true
      );
      return `${baseValue}, inset 0 1px 0 0 ${mixed}`;
    }
    case 'ring': {
      const mixed = mixOklabPercent(
        'ring',
        resolvedArgs[0] ?? 'currentColor',
        'transparent',
        resolvedArgs[1],
        '24%',
        onDiagnostic,
        true
      );
      const ringWidth = resolvedArgs[2] ?? '1px';
      return `${baseValue}, 0 0 0 ${ringWidth} ${mixed}`;
    }
    case 'fallback':
    case 'default': {
      const fb = resolvedArgs[0] ?? 'initial';
      const varMatch = baseValue.match(/^var\((--[a-zA-Z0-9_-]+)\)$/);
      if (varMatch) {
        return `var(${varMatch[1]}, ${fb})`;
      }
      return baseValue || fb;
    }
    case 'var': {
      return `var(${tokenToCssVarName(baseValue)})`;
    }
    case 'fluid': {
      const maxVal = resolvedArgs[0] ?? baseValue;
      const minVp = resolvedArgs[1] ?? '360px';
      const maxVp = resolvedArgs[2] ?? '1280px';
      return buildFluidClamp(baseValue, maxVal, minVp, maxVp);
    }
    case 'glow': {
      const spread = resolvedArgs[0]?.trim() || '28px';
      const mixed = mixOklabPercent(
        'glow',
        baseValue,
        'transparent',
        resolvedArgs[1],
        '38%',
        onDiagnostic,
        true
      );
      return `0 0 ${spread} -4px ${mixed}`;
    }
    case 'drop-shadow': {
      const spread = resolvedArgs[0]?.trim() || '12px';
      const mixed = mixOklabPercent(
        'drop-shadow',
        baseValue,
        'transparent',
        resolvedArgs[1],
        '38%',
        onDiagnostic,
        true
      );
      return `drop-shadow(0 0 ${spread} ${mixed})`;
    }
    case 'elevation': {
      const level = (resolvedArgs[0] ?? 'md').trim();
      const rawPct = resolvedArgs[1];
      validatePercentFilterArg('elevation', rawPct, onDiagnostic);
      const pct = normalizePercent(rawPct && rawPct.trim().length > 0 ? rawPct : '32%');
      switch (level) {
        case 'sm':
          return `0 4px 12px -2px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.22))`;
        case 'md':
          return `0 10px 24px -6px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.32)), 0 2px 6px -2px rgb(0 0 0 / 0.18)`;
        case 'lg':
          return `0 18px 40px -10px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.42)), 0 4px 12px -4px rgb(0 0 0 / 0.24)`;
        case 'xl':
          return `0 26px 56px -12px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.52)), 0 8px 20px -6px rgb(0 0 0 / 0.28)`;
        default: {
          if (resolvedArgs.length > 0 && !level.startsWith('var(')) {
            const hint = suggestClosest(level, ELEVATION_LEVELS);
            emitValueDiag(onDiagnostic, {
              code: 'SF_INVALID_PIPE_ARG',
              token: level,
              suggestion: hint ?? 'md',
              message: `Invalid elevation() level "${level}". Expected "sm", "md", "lg", or "xl".${hint ? ` Did you mean "${hint}"?` : ''}`,
            });
          }
          return `0 10px 24px -6px color-mix(in oklab, ${baseValue} ${pct}, rgb(0 0 0 / 0.32)), 0 2px 6px -2px rgb(0 0 0 / 0.18)`;
        }
      }
    }
    case 'important': {
      return baseValue.endsWith('!important') ? baseValue : `${baseValue} !important`;
    }
    default: {
      if (filter.name) {
        const hint = suggestClosest(filter.name, KNOWN_PIPE_FILTERS);
        emitValueDiag(onDiagnostic, {
          code: 'SF_UNKNOWN_PIPE',
          token: filter.name,
          suggestion: hint ?? undefined,
          message: `Unknown pipe filter "${filter.name}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
      return baseValue;
    }
  }
}

/**
 * Evaluates a Starfall CSS property value containing `$token` lookups,
 * parameter substitutions, parenthesized pipe groups `($color.primary | alpha(20%))`,
 * and top-level Twig-style pipe chains (`1px solid $color.primary | alpha(30%)`).
 */

import { parseHexRgb, wcagContrastRatio, type SfRgbTuple } from '../../helper/sf.js';
import { interpolateParams, splitTopLevel, type ParamScope } from '../filters.js';
import { parseNamedAssignment, type AstLocation } from '../parser.js';
import { isUnsafeKey, tokenToCssVarName } from '../theme.js';
import type { RuleStatement, StarfallAST, StarfallDiagnostic } from '../types.js';
import { resolveUtilityToken } from '../utilities.js';

export interface ParsedRgbaColor {
  rgb: SfRgbTuple;
  alpha: number;
  usedVarFallback?: boolean;
}

export function parseCssColorRgba(raw: string): ParsedRgbaColor | null {
  const s = raw.trim();
  if (!s) return null;

  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (/^[0-9a-f]{3}$/i.test(hex) || /^[0-9a-f]{6}$/i.test(hex)) {
      const rgb = parseHexRgb(s);
      return rgb ? { rgb, alpha: 1 } : null;
    }
    if (/^[0-9a-f]{4}$/i.test(hex)) {
      return {
        rgb: [
          parseInt(hex[0] + hex[0], 16),
          parseInt(hex[1] + hex[1], 16),
          parseInt(hex[2] + hex[2], 16),
        ],
        alpha: parseInt(hex[3] + hex[3], 16) / 255,
      };
    }
    if (/^[0-9a-f]{8}$/i.test(hex)) {
      return {
        rgb: [
          parseInt(hex.slice(0, 2), 16),
          parseInt(hex.slice(2, 4), 16),
          parseInt(hex.slice(4, 6), 16),
        ],
        alpha: parseInt(hex.slice(6, 8), 16) / 255,
      };
    }
    return null;
  }

  const lower = s.toLowerCase();

  const parseAlphaToken = (alphaRaw: string | undefined): number | null => {
    if (alphaRaw === undefined) return 1;
    if (alphaRaw.endsWith('%')) {
      const pct = Number(alphaRaw.slice(0, -1));
      return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct / 100 : null;
    }
    const aNum = Number(alphaRaw);
    return Number.isFinite(aNum) && aNum >= 0 && aNum <= 1 ? aNum : null;
  };

  const linearSrgbToByte = (c: number): number => {
    const clamped = Math.max(0, Math.min(1, c));
    const gamma =
      clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, gamma)) * 255);
  };

  const oklabToRgb = (L: number, a: number, b: number): SfRgbTuple => {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s3 = s_ * s_ * s_;
    const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s3;
    const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s3;
    const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s3;
    return [linearSrgbToByte(rLin), linearSrgbToByte(gLin), linearSrgbToByte(bLin)];
  };

  const parseAngleDeg = (rawAngle: string): number | null => {
    const t = rawAngle.trim().toLowerCase();
    if (t.endsWith('deg')) {
      const n = Number(t.slice(0, -3));
      return Number.isFinite(n) ? n : null;
    }
    if (t.endsWith('rad')) {
      const n = Number(t.slice(0, -3));
      return Number.isFinite(n) ? (n * 180) / Math.PI : null;
    }
    if (t.endsWith('turn')) {
      const n = Number(t.slice(0, -4));
      return Number.isFinite(n) ? n * 360 : null;
    }
    if (t.endsWith('grad')) {
      const n = Number(t.slice(0, -4));
      return Number.isFinite(n) ? n * 0.9 : null;
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };

  // Support CSS Color 4 `oklch(L C H [/ alpha])` and `oklab(L a b [/ alpha])`
  if ((lower.startsWith('oklch(') || lower.startsWith('oklab(')) && s.endsWith(')')) {
    const isOklch = lower.startsWith('oklch(');
    const inner = s.slice(6, -1).trim();
    if (!inner || inner.includes('var(') || inner.includes('$')) return null;
    const slashParts = inner.split('/');
    if (slashParts.length > 2) return null;
    const alpha = parseAlphaToken(slashParts[1]?.trim());
    if (alpha === null) return null;
    const comps = slashParts[0].trim().split(/\s+/).filter(Boolean);
    if (comps.length !== 3) return null;
    const L = comps[0].endsWith('%') ? Number(comps[0].slice(0, -1)) / 100 : Number(comps[0]);
    if (!Number.isFinite(L) || L < 0 || L > 1) return null;
    if (isOklch) {
      const C = comps[1].endsWith('%')
        ? (Number(comps[1].slice(0, -1)) / 100) * 0.4
        : Number(comps[1]);
      const H = parseAngleDeg(comps[2]);
      if (!Number.isFinite(C) || C < 0 || H === null) return null;
      const rad = (H * Math.PI) / 180;
      return { rgb: oklabToRgb(L, C * Math.cos(rad), C * Math.sin(rad)), alpha };
    }
    const a = comps[1].endsWith('%')
      ? (Number(comps[1].slice(0, -1)) / 100) * 0.4
      : Number(comps[1]);
    const b = comps[2].endsWith('%')
      ? (Number(comps[2].slice(0, -1)) / 100) * 0.4
      : Number(comps[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return { rgb: oklabToRgb(L, a, b), alpha };
  }

  // Support `hsl(...)` / `hsla(...)`
  if ((lower.startsWith('hsl(') || lower.startsWith('hsla(')) && s.endsWith(')')) {
    const isHsla = lower.startsWith('hsla(');
    const inner = s.slice(isHsla ? 5 : 4, -1).trim();
    if (!inner || inner.includes('var(') || inner.includes('$')) return null;
    let chPart = inner;
    let alphaRaw: string | undefined;
    if (inner.includes('/')) {
      const sp = inner.split('/');
      if (sp.length !== 2) return null;
      chPart = sp[0].trim();
      alphaRaw = sp[1].trim();
    }
    const toks = chPart.includes(',')
      ? chPart
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : chPart.split(/\s+/).filter(Boolean);
    if (!alphaRaw && toks.length === 4) alphaRaw = toks.pop();
    if (toks.length !== 3) return null;
    const hDeg = parseAngleDeg(toks[0]);
    const sPct = toks[1].endsWith('%') ? Number(toks[1].slice(0, -1)) : NaN;
    const lPct = toks[2].endsWith('%') ? Number(toks[2].slice(0, -1)) : NaN;
    const alpha = parseAlphaToken(alphaRaw);
    if (hDeg === null || !Number.isFinite(sPct) || !Number.isFinite(lPct) || alpha === null) {
      return null;
    }
    const h = ((hDeg % 360) + 360) % 360;
    const sat = Math.max(0, Math.min(1, sPct / 100));
    const lig = Math.max(0, Math.min(1, lPct / 100));
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lig - c / 2;
    let r1: number;
    let g1: number;
    let b1: number;
    if (h < 60) [r1, g1, b1] = [c, x, 0];
    else if (h < 120) [r1, g1, b1] = [x, c, 0];
    else if (h < 180) [r1, g1, b1] = [0, c, x];
    else if (h < 240) [r1, g1, b1] = [0, x, c];
    else if (h < 300) [r1, g1, b1] = [x, 0, c];
    else [r1, g1, b1] = [c, 0, x];
    return {
      rgb: [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)],
      alpha,
    };
  }

  const isRgba = lower.startsWith('rgba(');
  const isRgb = lower.startsWith('rgb(');
  if ((!isRgb && !isRgba) || !s.endsWith(')')) return null;

  const inner = s.slice(isRgba ? 5 : 4, -1).trim();
  if (!inner || inner.includes('var(') || inner.includes('$')) return null;

  let channelsPart = inner;
  let alphaRaw: string | undefined;
  if (inner.includes('/')) {
    const slashParts = inner.split('/');
    if (slashParts.length !== 2) return null;
    channelsPart = slashParts[0].trim();
    alphaRaw = slashParts[1].trim();
  }

  const channelTokens = channelsPart.includes(',')
    ? channelsPart
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    : channelsPart.split(/\s+/).filter(Boolean);

  if (!alphaRaw && channelTokens.length === 4) {
    alphaRaw = channelTokens.pop();
  }
  if (channelTokens.length !== 3) return null;

  const nums = channelTokens.map((t) => Number(t));
  if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return null;

  let alpha = 1;
  if (alphaRaw !== undefined) {
    if (alphaRaw.endsWith('%')) {
      const pct = Number(alphaRaw.slice(0, -1));
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
      alpha = pct / 100;
    } else {
      const aNum = Number(alphaRaw);
      if (!Number.isFinite(aNum) || aNum < 0 || aNum > 1) return null;
      alpha = aNum;
    }
  }

  return { rgb: [nums[0], nums[1], nums[2]], alpha };
}

export function compositeRgbOver(fg: SfRgbTuple, alpha: number, bg: SfRgbTuple): SfRgbTuple {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(fg[0] * a + bg[0] * (1 - a)),
    Math.round(fg[1] * a + bg[1] * (1 - a)),
    Math.round(fg[2] * a + bg[2] * (1 - a)),
  ];
}

export interface ExtractedBlockVisuals {
  fg?: string;
  bg?: string;
  opacity?: number;
  contrastBg?: string;
  contrastIgnore?: boolean;
}

export function parseOpacityValue(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1));
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : undefined;
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : undefined;
}

function buildMacroParamScopeForContrast(
  macroParams: ReadonlyArray<{ name: string; defaultValue: string }>,
  rawArgs: ReadonlyArray<string>,
  callerScope: ParamScope
): ParamScope {
  const scopeMap = new Map<string, string>();
  for (const p of macroParams) {
    if (isUnsafeKey(p.name)) continue;
    scopeMap.set(p.name, p.defaultValue ? interpolateParams(p.defaultValue, callerScope) : '');
  }
  let posIdx = 0;
  for (const rawArg of rawArgs) {
    const trimmed = rawArg.trim();
    if (!trimmed) continue;
    const named = parseNamedAssignment(trimmed);
    if (named && !isUnsafeKey(named.name)) {
      scopeMap.set(named.name, interpolateParams(named.value, callerScope));
    } else if (macroParams[posIdx] && !isUnsafeKey(macroParams[posIdx].name)) {
      scopeMap.set(macroParams[posIdx].name, interpolateParams(trimmed, callerScope));
      posIdx++;
    }
  }
  return Object.fromEntries(scopeMap);
}

export function extractTopLevelColorAndBg(
  statements: RuleStatement[],
  ast?: StarfallAST,
  visitedMacros: Set<string> = new Set(),
  paramScope: ParamScope = {}
): ExtractedBlockVisuals {
  let fg: string | undefined;
  let bg: string | undefined;
  let opacity: number | undefined;
  let contrastBg: string | undefined;
  let contrastIgnore = false;

  const mergeVisuals = (sub: ExtractedBlockVisuals) => {
    if (sub.fg !== undefined) fg = sub.fg;
    if (sub.bg !== undefined) bg = sub.bg;
    if (sub.opacity !== undefined) opacity = sub.opacity;
    if (sub.contrastBg !== undefined) contrastBg = sub.contrastBg;
    if (sub.contrastIgnore) contrastIgnore = true;
  };

  for (const stmt of statements) {
    if (stmt.kind === 'contrast-ignore') {
      contrastIgnore = true;
      continue;
    }
    if (stmt.kind === 'contrast-bg') {
      contrastBg = interpolateParams(stmt.value.trim(), paramScope);
      continue;
    }
    if (stmt.kind === 'include' && ast) {
      const macroName = interpolateParams(stmt.name, paramScope).trim();
      if (!visitedMacros.has(macroName) && Object.hasOwn(ast.macros, macroName)) {
        const macro = ast.macros[macroName];
        const nextScope = buildMacroParamScopeForContrast(macro.params, stmt.args, paramScope);
        visitedMacros.add(macroName);
        mergeVisuals(extractTopLevelColorAndBg(macro.statements, ast, visitedMacros, nextScope));
        visitedMacros.delete(macroName);
      }
      continue;
    }
    if (stmt.kind === 'use' && ast) {
      const targetName = interpolateParams(stmt.name, paramScope).trim();
      if (!visitedMacros.has(`use:${targetName}`)) {
        if (Object.hasOwn(ast.macros, targetName)) {
          const macro = ast.macros[targetName];
          const nextScope = buildMacroParamScopeForContrast(
            macro.params,
            stmt.args ?? [],
            paramScope
          );
          visitedMacros.add(`use:${targetName}`);
          mergeVisuals(extractTopLevelColorAndBg(macro.statements, ast, visitedMacros, nextScope));
          visitedMacros.delete(`use:${targetName}`);
        } else if (Object.hasOwn(ast.templates, targetName)) {
          const targetTpl = ast.templates[targetName];
          visitedMacros.add(`use:${targetName}`);
          mergeVisuals(
            extractTopLevelColorAndBg(targetTpl.baseStatements, ast, visitedMacros, paramScope)
          );
          for (const bName of targetTpl.blockOrder) {
            const blk = Object.hasOwn(targetTpl.blocks, bName)
              ? targetTpl.blocks[bName]
              : undefined;
            if (blk) {
              mergeVisuals(
                extractTopLevelColorAndBg(blk.statements, ast, visitedMacros, paramScope)
              );
            }
          }
          visitedMacros.delete(`use:${targetName}`);
        }
      }
      continue;
    }
    if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        const util = resolveUtilityToken(tok);
        if (!util || util.pseudoSuffix || util.mediaQuery || util.themeScope) continue;
        for (const [p, v] of util.declarations) {
          const lp = p.toLowerCase();
          if (lp === 'color') fg = v;
          else if (lp === 'background' || lp === 'background-color') bg = v;
          else if (lp === 'opacity') {
            const parsed = parseOpacityValue(v);
            if (parsed !== undefined) opacity = parsed;
          }
        }
      }
      continue;
    }
    if (stmt.kind !== 'declaration') continue;
    const prop = stmt.property.toLowerCase();
    const resolvedVal = interpolateParams(stmt.value.trim(), paramScope);
    if (prop === 'color') {
      fg = resolvedVal;
    } else if (prop === 'background-color') {
      bg = resolvedVal;
    } else if (prop === 'background') {
      bg = resolvedVal;
    } else if (prop === 'opacity') {
      const parsed = parseOpacityValue(resolvedVal);
      if (parsed !== undefined) opacity = parsed;
    }
  }
  return {
    fg,
    bg,
    opacity,
    contrastBg,
    ...(contrastIgnore ? { contrastIgnore: true } : {}),
  };
}

export function relativeLuminanceOfRgb(rgb: SfRgbTuple): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

/**
 * Classifies a custom or host contrast theme as `'dark'` or `'light'` using resolved background
 * luminance first (correctly identifying themes like Monokai, Dracula, Nord, or Solarized Dark
 * even when their name omits `"dark"`), falling back to explicit metadata or theme name.
 */
export function classifyThemePaletteMode(
  themeName: string,
  palettes: { light: Record<string, string>; dark: Record<string, string> },
  hostVars?: Record<string, string>
): 'light' | 'dark' {
  if (hostVars) {
    const explicitMode = (hostVars.__mode ?? hostVars['--sf-theme-mode'] ?? '').toLowerCase();
    if (explicitMode === 'dark' || explicitMode === 'light') {
      return explicitMode;
    }
    const probeKeys = [
      '--vscode-editor-background',
      '--vscode-sideBar-background',
      '--sf-color-bg',
      '--sf-color-surface',
      '--bg',
    ];
    for (const k of probeKeys) {
      if (Object.hasOwn(hostVars, k)) {
        const evalBg = evaluateTokenColorExpr(hostVars[k], palettes.light, hostVars);
        if (evalBg && evalBg.alpha >= 0.5) {
          return relativeLuminanceOfRgb(evalBg.rgb) < 0.25 ? 'dark' : 'light';
        }
      }
    }
    // Also probe generic host background/surface keys like `--host-bg`, `--app-background`, `--theme-surface`
    for (const [k, v] of Object.entries(hostVars)) {
      const kl = k.toLowerCase();
      if (
        (kl.endsWith('-bg') ||
          kl.endsWith('_bg') ||
          kl.endsWith('.bg') ||
          kl.includes('background') ||
          kl.endsWith('-surface') ||
          kl.endsWith('.surface')) &&
        !kl.includes('fg') &&
        !kl.includes('foreground') &&
        !kl.includes('text') &&
        !kl.includes('border') &&
        !kl.includes('button') &&
        !kl.includes('badge') &&
        !kl.includes('selection') &&
        !kl.includes('hover')
      ) {
        const evalBg = evaluateTokenColorExpr(v, palettes.light, hostVars);
        if (evalBg && evalBg.alpha >= 0.5) {
          return relativeLuminanceOfRgb(evalBg.rgb) < 0.25 ? 'dark' : 'light';
        }
      }
    }
  }
  const lower = themeName.toLowerCase();
  if (lower.includes('light')) return 'light';
  if (lower.includes('dark')) return 'dark';
  const evalBase = evaluateTokenColorExpr('$color.bg', palettes.light, hostVars);
  if (evalBase && evalBase.alpha >= 0.5) {
    return relativeLuminanceOfRgb(evalBase.rgb) < 0.25 ? 'dark' : 'light';
  }
  return 'light';
}

export function evaluateLiteralBlockContrast(
  fgRaw: string | undefined,
  bgRaw: string | undefined,
  ownerLabel: string,
  token: string,
  loc: AstLocation | undefined,
  diagnostics: StarfallDiagnostic[],
  effectiveOpacity: number = 1
): void {
  if (!fgRaw || !bgRaw) return;
  const fg = parseCssColorRgba(fgRaw);
  const clampedOpacity = Math.max(0, Math.min(1, effectiveOpacity));
  if (!fg || fg.alpha <= 0 || clampedOpacity <= 0) return;

  const effFgAlpha = Math.max(0, Math.min(1, fg.alpha * clampedOpacity));

  const layers = splitTopLevel(bgRaw, ',');
  const baseLayer = layers[layers.length - 1]?.trim() ?? '';
  if (!baseLayer) return;

  const directBg = parseCssColorRgba(baseLayer);
  if (directBg) {
    if (directBg.alpha >= 0.99) {
      const effectiveFg =
        effFgAlpha >= 0.99 ? fg.rgb : compositeRgbOver(fg.rgb, effFgAlpha, directBg.rgb);
      const ratio = Math.round(wcagContrastRatio(effectiveFg, directBg.rgb) * 100) / 100;
      if (ratio < 4.5) {
        const opNote = clampedOpacity < 1 ? ` at opacity ${clampedOpacity}` : '';
        diagnostics.push({
          level: 'warning',
          code: 'SF_TEMPLATE_CONTRAST',
          token,
          ...(loc ?? {}),
          message: `${ownerLabel} pairs literal color "${fgRaw}" on "${baseLayer}"${opNote} with ${ratio}:1 WCAG contrast (< 4.5:1 AA minimum).`,
        });
      }
      return;
    }

    if (directBg.alpha > 0) {
      const overWhite = compositeRgbOver(directBg.rgb, directBg.alpha, [255, 255, 255]);
      const overBlack = compositeRgbOver(directBg.rgb, directBg.alpha, [0, 0, 0]);
      const fgOverWhite =
        effFgAlpha >= 0.99 ? fg.rgb : compositeRgbOver(fg.rgb, effFgAlpha, overWhite);
      const fgOverBlack =
        effFgAlpha >= 0.99 ? fg.rgb : compositeRgbOver(fg.rgb, effFgAlpha, overBlack);
      const worst =
        Math.round(
          Math.min(
            wcagContrastRatio(fgOverWhite, overWhite),
            wcagContrastRatio(fgOverBlack, overBlack)
          ) * 100
        ) / 100;
      if (worst < 4.5) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_TEMPLATE_CONTRAST',
          token,
          ...(loc ?? {}),
          message: `${ownerLabel} pairs literal color "${fgRaw}" with low-scrim translucent background "${baseLayer}" (${worst}:1 worst-case WCAG contrast < 4.5:1 when light or dark artwork sits behind it). Use an opaque fill or a higher-opacity contrasting scrim (e.g. dark rgba(..., 0.72+) behind light text).`,
        });
      }
    }
    return;
  }

  const lowerBase = baseLayer.toLowerCase();
  if (lowerBase.startsWith('linear-gradient(') && baseLayer.endsWith(')')) {
    const inner = baseLayer.slice('linear-gradient('.length, -1).trim();
    const stops = splitTopLevel(inner, ',');
    for (const rawStop of stops) {
      const stop = rawStop.trim();
      if (!stop || stop.includes('color-mix(') || stop.includes('var(') || stop.includes('$')) {
        continue;
      }
      let colorToken = '';
      const lowerStop = stop.toLowerCase();
      if (lowerStop.startsWith('rgb(') || lowerStop.startsWith('rgba(')) {
        const closeIdx = stop.indexOf(')');
        if (closeIdx > 0) colorToken = stop.slice(0, closeIdx + 1);
      } else {
        colorToken = stop.split(/\s+/)[0] ?? '';
      }
      const parsedStop = parseCssColorRgba(colorToken);
      if (!parsedStop || parsedStop.alpha < 0.9) continue;
      const effectiveFg =
        effFgAlpha >= 0.99 ? fg.rgb : compositeRgbOver(fg.rgb, effFgAlpha, parsedStop.rgb);
      const ratio = Math.round(wcagContrastRatio(effectiveFg, parsedStop.rgb) * 100) / 100;
      if (ratio < 4.5) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_TEMPLATE_CONTRAST',
          token,
          ...(loc ?? {}),
          message: `${ownerLabel} pairs literal color "${fgRaw}" with linear-gradient stop "${colorToken}" (${ratio}:1 WCAG contrast < 4.5:1 AA minimum).`,
        });
        return;
      }
    }
  }
}

export function mixRgbChannels(a: SfRgbTuple, b: SfRgbTuple, weightB: number): SfRgbTuple {
  const w = Math.max(0, Math.min(1, weightB));
  return [
    Math.round(a[0] * (1 - w) + b[0] * w),
    Math.round(a[1] * (1 - w) + b[1] * w),
    Math.round(a[2] * (1 - w) + b[2] * w),
  ];
}

export function parsePercentFraction(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1));
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : null;
  }
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return n <= 1 ? n : n <= 100 ? n / 100 : null;
}

export function stripOuterParens(raw: string): string {
  let s = raw.trim();
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let balanced = true;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') {
        depth--;
        if (depth === 0 && i < s.length - 1) {
          balanced = false;
          break;
        }
      }
    }
    if (!balanced) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Evaluates a CSS `color-mix(in srgb|oklab, <c1> [<p1>%], <c2> [<p2>%])` expression recursively.
 */
export function evaluateCssColorMix(
  expr: string,
  resolveColor: (raw: string) => ParsedRgbaColor | null
): ParsedRgbaColor | null {
  const lower = expr.toLowerCase();
  if (!lower.startsWith('color-mix(') || !expr.endsWith(')')) return null;
  const inner = expr.slice('color-mix('.length, -1).trim();
  const args = splitTopLevel(inner, ',');
  if (args.length !== 3) return null;

  const parseMixArg = (rawArg: string): { color: ParsedRgbaColor; pct: number | null } | null => {
    const trimmed = rawArg.trim();
    if (!trimmed) return null;
    // Check trailing percentage like `var(--sf-color-accent) 16%` or `#fff 30%`
    const pctMatch = /^([\s\S]+?)\s+(\d+(?:\.\d+)?)%$/.exec(trimmed);
    if (pctMatch) {
      const color = resolveColor(pctMatch[1].trim());
      const pct = Number(pctMatch[2]) / 100;
      return color && Number.isFinite(pct) ? { color, pct: Math.max(0, Math.min(1, pct)) } : null;
    }
    const leadPctMatch = /^(\d+(?:\.\d+)?)%\s+([\s\S]+)$/.exec(trimmed);
    if (leadPctMatch) {
      const color = resolveColor(leadPctMatch[2].trim());
      const pct = Number(leadPctMatch[1]) / 100;
      return color && Number.isFinite(pct) ? { color, pct: Math.max(0, Math.min(1, pct)) } : null;
    }
    const color = resolveColor(trimmed);
    return color ? { color, pct: null } : null;
  };

  const a = parseMixArg(args[1]);
  const b = parseMixArg(args[2]);
  if (!a || !b) return null;

  let p1 = a.pct;
  let p2 = b.pct;
  if (p1 === null && p2 === null) {
    p1 = 0.5;
    p2 = 0.5;
  } else if (p1 !== null && p2 === null) {
    p2 = Math.max(0, 1 - p1);
  } else if (p1 === null && p2 !== null) {
    p1 = Math.max(0, 1 - p2);
  }
  const sum = (p1 ?? 0) + (p2 ?? 0);
  if (sum <= 0) return { rgb: [0, 0, 0], alpha: 0 };

  const alphaScale = sum < 1 ? sum : 1;
  const w1 = (p1 ?? 0) / sum;
  const w2 = (p2 ?? 0) / sum;

  const usedVarFallback = Boolean(a.color.usedVarFallback || b.color.usedVarFallback);
  const fbFlag = usedVarFallback ? { usedVarFallback: true } : {};

  // Mixing with `transparent` scales the non-transparent color's alpha cleanly
  if (b.color.alpha === 0 && a.color.alpha > 0) {
    return {
      rgb: a.color.rgb,
      alpha: Math.round(a.color.alpha * w1 * alphaScale * 1000) / 1000,
      ...fbFlag,
    };
  }
  if (a.color.alpha === 0 && b.color.alpha > 0) {
    return {
      rgb: b.color.rgb,
      alpha: Math.round(b.color.alpha * w2 * alphaScale * 1000) / 1000,
      ...fbFlag,
    };
  }

  const outAlpha = (a.color.alpha * w1 + b.color.alpha * w2) * alphaScale;
  if (outAlpha <= 0) return { rgb: [0, 0, 0], alpha: 0, ...fbFlag };
  const premul1 = a.color.alpha * w1;
  const premul2 = b.color.alpha * w2;
  const denom = premul1 + premul2 || 1;
  const rgb: SfRgbTuple = [
    Math.round((a.color.rgb[0] * premul1 + b.color.rgb[0] * premul2) / denom),
    Math.round((a.color.rgb[1] * premul1 + b.color.rgb[1] * premul2) / denom),
    Math.round((a.color.rgb[2] * premul1 + b.color.rgb[2] * premul2) / denom),
  ];
  return { rgb, alpha: Math.round(outAlpha * 1000) / 1000, ...fbFlag };
}

/**
 * Resolves a Starfall color expression (literal hex/rgb/rgba, `$color.*` tokens,
 * `var(--sf-...)`, bridged `var(--host-*, #fallback)`, `color-mix(in srgb|oklab, ...)`,
 * and `alpha()`/`lighten()`/`darken()`/`mix()` pipe filters) against a resolved `@theme`
 * palette and optional host CSS custom property map.
 */
export function evaluateTokenColorExpr(
  raw: string,
  palette: Record<string, string>,
  hostVars?: Record<string, string>,
  depth: number = 0
): ParsedRgbaColor | null {
  if (depth > 8) return null;
  const cleaned = stripOuterParens(raw);
  if (!cleaned) return null;

  const direct = parseCssColorRgba(cleaned);
  if (direct) return direct;

  const lower = cleaned.toLowerCase();
  if (lower === 'white') return { rgb: [255, 255, 255], alpha: 1 };
  if (lower === 'black') return { rgb: [0, 0, 0], alpha: 1 };
  if (lower === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };

  const resolveCssVarToPalette = (varName: string): string | undefined => {
    if (hostVars && Object.hasOwn(hostVars, varName)) {
      return hostVars[varName];
    }
    if (varName.startsWith('--sf-')) {
      for (const [k, v] of Object.entries(palette)) {
        if (tokenToCssVarName(k) === varName) return v;
      }
    }
    return undefined;
  };

  const resolveAtom = (expr: string): ParsedRgbaColor | null => {
    const t = stripOuterParens(expr);
    if (!t) return null;
    const lit = parseCssColorRgba(t);
    if (lit) return lit;
    const tl = t.toLowerCase();
    if (tl === 'white') return { rgb: [255, 255, 255], alpha: 1 };
    if (tl === 'black') return { rgb: [0, 0, 0], alpha: 1 };
    if (tl === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
    if (tl.startsWith('color-mix(') && t.endsWith(')')) {
      return evaluateCssColorMix(t, (sub) =>
        evaluateTokenColorExpr(sub, palette, hostVars, depth + 1)
      );
    }
    if (tl.startsWith('var(') && t.endsWith(')')) {
      const varInner = t.slice(4, -1).trim();
      const commaIdx = varInner.indexOf(',');
      const varName = (commaIdx >= 0 ? varInner.slice(0, commaIdx) : varInner).trim();
      const fallback = commaIdx >= 0 ? varInner.slice(commaIdx + 1).trim() : undefined;
      const mapped = resolveCssVarToPalette(varName);
      if (mapped) {
        const resolved = evaluateTokenColorExpr(mapped, palette, hostVars, depth + 1);
        if (resolved) return resolved;
      }
      if (fallback) {
        const fbResolved = evaluateTokenColorExpr(fallback, palette, hostVars, depth + 1);
        return fbResolved ? { ...fbResolved, usedVarFallback: true } : null;
      }
      return null;
    }
    if (t.startsWith('$')) {
      const key = t.slice(1).trim();
      const val = Object.hasOwn(palette, key) ? palette[key] : undefined;
      return val ? evaluateTokenColorExpr(val, palette, hostVars, depth + 1) : null;
    }
    return null;
  };

  if (lower.startsWith('color-mix(') && cleaned.endsWith(')')) {
    return resolveAtom(cleaned);
  }

  const stages = splitTopLevel(cleaned, '|');
  if (stages.length === 0) return null;

  let current = resolveAtom(stages[0]);
  if (!current) return null;

  for (let i = 1; i < stages.length; i++) {
    const stage = stages[i].trim();
    const openIdx = stage.indexOf('(');
    if (openIdx === -1 || !stage.endsWith(')')) return null;
    const fn = stage.slice(0, openIdx).trim().toLowerCase();
    const args = splitTopLevel(stage.slice(openIdx + 1, -1), ',');

    if (fn === 'alpha' && args.length === 1) {
      const frac = parsePercentFraction(args[0]);
      if (frac === null) return null;
      current = {
        rgb: current.rgb,
        alpha: frac,
        ...(current.usedVarFallback ? { usedVarFallback: true } : {}),
      };
    } else if (fn === 'lighten' && args.length === 1) {
      const frac = parsePercentFraction(args[0]);
      if (frac === null) return null;
      current = {
        rgb: mixRgbChannels(current.rgb, [255, 255, 255], frac),
        alpha: current.alpha,
        ...(current.usedVarFallback ? { usedVarFallback: true } : {}),
      };
    } else if (fn === 'darken' && args.length === 1) {
      const frac = parsePercentFraction(args[0]);
      if (frac === null) return null;
      current = {
        rgb: mixRgbChannels(current.rgb, [0, 0, 0], frac),
        alpha: current.alpha,
        ...(current.usedVarFallback ? { usedVarFallback: true } : {}),
      };
    } else if (fn === 'mix' && (args.length === 1 || args.length === 2)) {
      const other = resolveAtom(args[0]);
      const frac = args.length === 2 ? parsePercentFraction(args[1]) : 0.5;
      if (!other || frac === null) return null;
      current = {
        rgb: mixRgbChannels(current.rgb, other.rgb, frac),
        alpha: current.alpha,
        ...(current.usedVarFallback || other.usedVarFallback ? { usedVarFallback: true } : {}),
      };
    } else {
      return null;
    }
  }

  return current;
}

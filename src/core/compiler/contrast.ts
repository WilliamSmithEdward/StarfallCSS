import { wcagContrastRatio, type SfRgbTuple } from '../../helper/sf.js';
import { splitTopLevel } from '../filters.js';
import { getAstLocation, type AstLocation } from '../parser.js';
import type {
  LayeredCssBlock,
  RuleStatement,
  StarfallAST,
  StarfallDiagnostic,
  TemplateNode,
} from '../types.js';
import {
  classifyThemePaletteMode,
  compositeRgbOver,
  evaluateLiteralBlockContrast,
  evaluateTokenColorExpr,
  extractTopLevelColorAndBg,
  parseCssColorRgba,
  parseOpacityValue,
  relativeLuminanceOfRgb,
  type ExtractedBlockVisuals,
  type ParsedRgbaColor,
} from './color.js';
import { flattenSlotStatements, type ResolvedTemplate } from './graph.js';
import { matchSafelistPattern } from './selectors.js';

export {
  classifyThemePaletteMode,
  compositeRgbOver,
  evaluateLiteralBlockContrast,
  evaluateTokenColorExpr,
  extractTopLevelColorAndBg,
  parseCssColorRgba,
  parseOpacityValue,
  relativeLuminanceOfRgb,
};
export type { ExtractedBlockVisuals, ParsedRgbaColor };

export function evaluateTokenizedBlockContrast(
  fgRaw: string | undefined,
  bgRaw: string | undefined,
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  },
  modes: ReadonlyArray<'light' | 'dark'>,
  ownerLabel: string,
  token: string,
  loc: AstLocation | undefined,
  diagnostics: StarfallDiagnostic[],
  contrastThemes?: Record<string, Record<string, string>>,
  effectiveOpacity: number = 1,
  allowLiteral: boolean = false,
  threshold: number = 4.5
): void {
  if (!fgRaw || !bgRaw) return;
  const clampedOpacity = Math.max(0, Math.min(1, effectiveOpacity));
  const hasExpr =
    allowLiteral ||
    fgRaw.includes('$') ||
    bgRaw.includes('$') ||
    fgRaw.includes('var(') ||
    bgRaw.includes('var(') ||
    fgRaw.toLowerCase().includes('color-mix(') ||
    bgRaw.toLowerCase().includes('color-mix(');
  if (!hasExpr) return;

  const layers = splitTopLevel(bgRaw, ',');
  const baseLayer = layers[layers.length - 1]?.trim() ?? '';
  if (!baseLayer || baseLayer.toLowerCase().includes('gradient(')) return;

  const checkPairAgainst = (
    themeLabel: string,
    pal: Record<string, string>,
    hostVars: Record<string, string> | undefined,
    isDarkHint: boolean
  ): boolean => {
    const fg = evaluateTokenColorExpr(fgRaw, pal, hostVars);
    const bg = evaluateTokenColorExpr(baseLayer, pal, hostVars);
    if (!fg || !bg || fg.alpha <= 0 || bg.alpha <= 0) return false;

    const effFgAlpha = Math.max(0, Math.min(1, fg.alpha * clampedOpacity));
    if (effFgAlpha <= 0) return false;

    const contrastOver = (resolvedBgRgb: SfRgbTuple): number => {
      const effectiveFgRgb =
        effFgAlpha >= 0.99 ? fg.rgb : compositeRgbOver(fg.rgb, effFgAlpha, resolvedBgRgb);
      return wcagContrastRatio(effectiveFgRgb, resolvedBgRgb);
    };

    let ratio: number;
    if (bg.alpha >= 0.99) {
      ratio = Math.round(contrastOver(bg.rgb) * 100) / 100;
    } else {
      const surfaceEval = evaluateTokenColorExpr('$color.surface', pal, hostVars);
      const bgEval = evaluateTokenColorExpr('$color.bg', pal, hostVars);
      const surfaceRgb: SfRgbTuple =
        surfaceEval?.rgb ?? (isDarkHint ? [13, 20, 38] : [255, 255, 255]);
      const bgRgb: SfRgbTuple = bgEval?.rgb ?? surfaceRgb;
      const onSurface = compositeRgbOver(bg.rgb, bg.alpha, surfaceRgb);
      const onBg = compositeRgbOver(bg.rgb, bg.alpha, bgRgb);
      ratio = Math.round(Math.min(contrastOver(onSurface), contrastOver(onBg)) * 100) / 100;
    }

    if (ratio < threshold) {
      const opacityNote = clampedOpacity < 1 ? ` at opacity ${clampedOpacity}` : '';
      const fallbackNote = fg.usedVarFallback || bg.usedVarFallback ? ' (via var() fallback)' : '';
      diagnostics.push({
        level: 'warning',
        code: 'SF_TEMPLATE_CONTRAST',
        token,
        ...(loc ?? {}),
        message: `${ownerLabel} fails WCAG AA contrast in ${themeLabel} ("${fgRaw}" on "${baseLayer}"${opacityNote}${fallbackNote}: ${ratio}:1 < ${threshold}:1). Adjust token brightness (e.g. "| darken(12%)" in light mode with "@dark { color: ... }") or avoid dimming text with opacity.`,
      });
      return true;
    }
    return false;
  };

  const exprUsesExternalHostVar = (rawExpr: string, pal: Record<string, string>): boolean => {
    const checkRaw = (expr: string, depth: number): boolean => {
      if (depth > 4) return false;
      const extVarRe = /var\(\s*(--(?!sf-)[a-zA-Z0-9_-]+)/;
      if (extVarRe.test(expr)) return true;
      const tokRe = /\$([a-zA-Z_][a-zA-Z0-9_.-]*)/g;
      let tm: RegExpExecArray | null;
      while ((tm = tokRe.exec(expr)) !== null) {
        const k = tm[1].replace(/\.$/, '');
        const resolved = Object.hasOwn(pal, k) ? pal[k] : undefined;
        if (resolved && checkRaw(resolved, depth + 1)) return true;
      }
      return false;
    };
    return checkRaw(rawExpr, 0);
  };

  const classifiedHostThemes: Array<{
    name: string;
    hostVars: Record<string, string>;
    mode: 'light' | 'dark';
  }> = [];
  if (contrastThemes) {
    for (const [themeName, hostVars] of Object.entries(contrastThemes)) {
      classifiedHostThemes.push({
        name: themeName,
        hostVars,
        mode: classifyThemePaletteMode(themeName, palettes, hostVars),
      });
    }
  }

  for (const mode of modes) {
    const pal = palettes[mode];
    const hasHostCoverageForMode = classifiedHostThemes.some((t) => t.mode === mode);
    const usesHostBridge =
      hasHostCoverageForMode &&
      (exprUsesExternalHostVar(fgRaw, pal) || exprUsesExternalHostVar(baseLayer, pal));
    if (!usesHostBridge) {
      checkPairAgainst(`@theme ${mode}`, pal, undefined, mode === 'dark');
    }
  }

  for (const hostTheme of classifiedHostThemes) {
    if (!modes.includes(hostTheme.mode)) continue;
    const isDark = hostTheme.mode === 'dark';
    const pal = isDark ? palettes.dark : palettes.light;
    checkPairAgainst(`contrastTheme "${hostTheme.name}"`, pal, hostTheme.hostVars, isDark);
  }
}

export const NON_TEXT_PSEUDO_ELEMENT_RE = /::(?:backdrop|-webkit-scrollbar|scrollbar|marker)\b/i;

export function matchesContrastIgnoreSelectors(
  selectorOrName: string,
  ignorePatterns?: ReadonlyArray<string>
): boolean {
  if (!ignorePatterns || ignorePatterns.length === 0) return false;
  const trimmed = selectorOrName.trim();
  const cleanTokens = trimmed
    .split(/[\s,+>~]+/)
    .map((t) => t.replace(/^&/, '').trim())
    .filter(Boolean);
  for (const rawPat of ignorePatterns) {
    const pat = rawPat.trim();
    if (!pat) continue;
    if (matchSafelistPattern(trimmed, pat)) return true;
    for (const tok of cleanTokens) {
      if (matchSafelistPattern(tok, pat)) return true;
      if (tok.startsWith('.') && matchSafelistPattern(tok.slice(1), pat)) return true;
    }
    if (!pat.includes('*') && trimmed.includes(pat)) return true;
  }
  return false;
}

export function findScopedOverrides(
  stmts: RuleStatement[],
  ast?: StarfallAST
): {
  dark?: ExtractedBlockVisuals;
  light?: ExtractedBlockVisuals;
} {
  const out: { dark?: ExtractedBlockVisuals; light?: ExtractedBlockVisuals } = {};
  for (const s of stmts) {
    if (s.kind !== 'nested' || NON_TEXT_PSEUDO_ELEMENT_RE.test(s.selector)) continue;
    const trimmed = s.selector.trim();
    if (trimmed === '@dark' || s.selector.includes('[data-theme="dark"]')) {
      out.dark = extractTopLevelColorAndBg(s.statements, ast);
    } else if (trimmed === '@light' || s.selector.includes('[data-theme="light"]')) {
      out.light = extractTopLevelColorAndBg(s.statements, ast);
    }
  }
  return out;
}

export function detectTemplateContrastIssues(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  },
  diagnostics: StarfallDiagnostic[],
  contrastThemes?: Record<string, Record<string, string>>,
  ast?: StarfallAST,
  contrastIgnoreSelectors?: ReadonlyArray<string>
): void {
  if (tpl.isStdlib) return;
  if (matchesContrastIgnoreSelectors(tpl.name, contrastIgnoreSelectors)) return;
  const tplLoc = getAstLocation(tpl);
  const baseColors = extractTopLevelColorAndBg(resolved.statements, ast);
  const baseEffectiveBg = baseColors.bg ?? baseColors.contrastBg;
  const baseOpacity = baseColors.opacity ?? 1;

  const checkBlockPair = (
    fgRaw: string | undefined,
    bgRaw: string | undefined,
    scoped: { dark?: ExtractedBlockVisuals; light?: ExtractedBlockVisuals },
    ownerLabel: string,
    token: string,
    loc: AstLocation | undefined,
    effectiveOpacity: number = 1
  ): void => {
    evaluateLiteralBlockContrast(
      fgRaw,
      bgRaw,
      ownerLabel,
      token,
      loc,
      diagnostics,
      effectiveOpacity
    );
    const lightFg = scoped.light?.fg ?? fgRaw;
    const lightBg = scoped.light?.bg ?? scoped.light?.contrastBg ?? bgRaw;
    const lightOpacity = (scoped.light?.opacity ?? 1) * effectiveOpacity;
    const darkFg = scoped.dark?.fg ?? fgRaw;
    const darkBg = scoped.dark?.bg ?? scoped.dark?.contrastBg ?? bgRaw;
    const darkOpacity = (scoped.dark?.opacity ?? 1) * effectiveOpacity;
    evaluateTokenizedBlockContrast(
      lightFg,
      lightBg,
      palettes,
      ['light'],
      ownerLabel,
      token,
      loc,
      diagnostics,
      contrastThemes,
      lightOpacity
    );
    evaluateTokenizedBlockContrast(
      darkFg,
      darkBg,
      palettes,
      ['dark'],
      ownerLabel,
      token,
      loc,
      diagnostics,
      contrastThemes,
      darkOpacity
    );
  };

  const baseScoped = findScopedOverrides(resolved.statements, ast);
  if (!baseColors.contrastIgnore) {
    checkBlockPair(
      baseColors.fg,
      baseEffectiveBg,
      baseScoped,
      `Template "${tpl.name}"`,
      tpl.name,
      tplLoc,
      baseOpacity
    );
  }

  for (const stmt of resolved.statements) {
    if (stmt.kind !== 'nested' || NON_TEXT_PSEUDO_ELEMENT_RE.test(stmt.selector)) continue;
    const selTrim = stmt.selector.trim();
    if (selTrim === '@dark' || selTrim === '@light') continue;
    if (matchesContrastIgnoreSelectors(stmt.selector, contrastIgnoreSelectors)) continue;
    if (
      stmt.selector.includes('[data-theme="dark"]') ||
      stmt.selector.includes('[data-theme="light"]')
    ) {
      const mode: 'dark' | 'light' = stmt.selector.includes('[data-theme="dark"]')
        ? 'dark'
        : 'light';
      const nestedColors = extractTopLevelColorAndBg(stmt.statements, ast);
      if (nestedColors.contrastIgnore) continue;
      if (
        !nestedColors.fg &&
        !nestedColors.bg &&
        !nestedColors.contrastBg &&
        nestedColors.opacity === undefined
      ) {
        continue;
      }
      const effFg = nestedColors.fg ?? baseColors.fg;
      const effBg = nestedColors.bg ?? nestedColors.contrastBg ?? baseEffectiveBg;
      const effOp = (nestedColors.opacity ?? 1) * baseOpacity;
      evaluateLiteralBlockContrast(
        effFg,
        effBg,
        `Nested rule "${stmt.selector}" on "${tpl.name}"`,
        tpl.name,
        tplLoc,
        diagnostics,
        effOp
      );
      evaluateTokenizedBlockContrast(
        effFg,
        effBg,
        palettes,
        [mode],
        `Nested rule "${stmt.selector}" on "${tpl.name}"`,
        tpl.name,
        tplLoc,
        diagnostics,
        contrastThemes,
        effOp
      );
      continue;
    }
    const nestedColors = extractTopLevelColorAndBg(stmt.statements, ast);
    if (nestedColors.contrastIgnore) continue;
    if (
      !nestedColors.fg &&
      !nestedColors.bg &&
      !nestedColors.contrastBg &&
      nestedColors.opacity === undefined
    ) {
      continue;
    }
    checkBlockPair(
      nestedColors.fg ?? baseColors.fg,
      nestedColors.bg ?? nestedColors.contrastBg ?? baseEffectiveBg,
      baseScoped,
      `Nested rule "${stmt.selector}" on "${tpl.name}"`,
      tpl.name,
      tplLoc,
      baseOpacity * (nestedColors.opacity ?? 1)
    );
  }

  for (const st of resolved.states) {
    // WCAG 2.1 SC 1.4.3 exempts disabled user-interface components
    if (st.name === 'disabled') continue;
    const stColors = extractTopLevelColorAndBg(st.statements, ast);
    const stOp = stColors.opacity ?? 1;
    const effStBg = stColors.bg ?? stColors.contrastBg ?? baseEffectiveBg;
    if (
      !stColors.contrastIgnore &&
      (stColors.fg || stColors.bg || stColors.contrastBg || stColors.opacity !== undefined)
    ) {
      const stScoped = findScopedOverrides(st.statements, ast);
      checkBlockPair(
        stColors.fg ?? baseColors.fg,
        effStBg,
        {
          light: {
            fg: stScoped.light?.fg ?? baseScoped.light?.fg,
            bg: stScoped.light?.bg ?? stScoped.light?.contrastBg ?? baseScoped.light?.bg,
            opacity: stScoped.light?.opacity,
          },
          dark: {
            fg: stScoped.dark?.fg ?? baseScoped.dark?.fg,
            bg: stScoped.dark?.bg ?? stScoped.dark?.contrastBg ?? baseScoped.dark?.bg,
            opacity: stScoped.dark?.opacity,
          },
        },
        `State "@state ${st.name}" on "${tpl.name}"`,
        st.name,
        getAstLocation(st) ?? tplLoc,
        baseOpacity * stOp
      );
    }
    for (const slot of st.slots ?? []) {
      if (matchesContrastIgnoreSelectors(slot.target, contrastIgnoreSelectors)) continue;
      const slotStmts = flattenSlotStatements(slot);
      const slotColors = extractTopLevelColorAndBg(slotStmts, ast);
      if (slotColors.contrastIgnore) continue;
      if (!slotColors.fg && !slotColors.bg && !slotColors.contrastBg) continue;
      checkBlockPair(
        slotColors.fg,
        slotColors.bg ?? slotColors.contrastBg ?? effStBg,
        findScopedOverrides(slotStmts, ast),
        `Slot "@slot ${slot.target}" in "@state ${st.name}" on "${tpl.name}"`,
        slot.target,
        getAstLocation(st) ?? tplLoc,
        baseOpacity * stOp * (slotColors.opacity ?? 1)
      );
    }
  }

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  for (const variant of resolved.variants) {
    if (!ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    if (matchesContrastIgnoreSelectors(variant.name, contrastIgnoreSelectors)) continue;
    const varLoc = getAstLocation(variant) ?? tplLoc;
    const varColors = extractTopLevelColorAndBg(variant.statements, ast);
    const varScoped = findScopedOverrides(variant.statements, ast);
    const varOp = varColors.opacity ?? 1;
    const effectiveVarFg = varColors.fg ?? baseColors.fg;
    const effectiveVarBg = varColors.bg ?? varColors.contrastBg ?? baseEffectiveBg;
    if (
      !varColors.contrastIgnore &&
      (varColors.fg || varColors.bg || varColors.contrastBg || varColors.opacity !== undefined)
    ) {
      checkBlockPair(
        effectiveVarFg,
        effectiveVarBg,
        varScoped,
        `Variant "@variant ${variant.name}" on "${tpl.name}"`,
        variant.name,
        varLoc,
        baseOpacity * varOp
      );
    }
    for (const stmt of variant.statements) {
      if (stmt.kind !== 'nested' || NON_TEXT_PSEUDO_ELEMENT_RE.test(stmt.selector)) continue;
      const varSelTrim = stmt.selector.trim();
      if (varSelTrim === '@dark' || varSelTrim === '@light') continue;
      if (matchesContrastIgnoreSelectors(stmt.selector, contrastIgnoreSelectors)) continue;
      if (
        stmt.selector.includes('[data-theme="dark"]') ||
        stmt.selector.includes('[data-theme="light"]')
      ) {
        continue;
      }
      const nestedColors = extractTopLevelColorAndBg(stmt.statements, ast);
      if (nestedColors.contrastIgnore) continue;
      if (
        !nestedColors.fg &&
        !nestedColors.bg &&
        !nestedColors.contrastBg &&
        nestedColors.opacity === undefined
      ) {
        continue;
      }
      const nestedScoped = findScopedOverrides(stmt.statements, ast);
      checkBlockPair(
        nestedColors.fg ?? effectiveVarFg,
        nestedColors.bg ?? nestedColors.contrastBg ?? effectiveVarBg,
        {
          light: {
            fg: nestedScoped.light?.fg ?? (nestedColors.fg ? undefined : varScoped.light?.fg),
            bg: nestedScoped.light?.bg ?? (nestedColors.bg ? undefined : varScoped.light?.bg),
          },
          dark: {
            fg: nestedScoped.dark?.fg ?? (nestedColors.fg ? undefined : varScoped.dark?.fg),
            bg: nestedScoped.dark?.bg ?? (nestedColors.bg ? undefined : varScoped.dark?.bg),
          },
        },
        `Nested rule "${stmt.selector}" in "@variant ${variant.name}" on "${tpl.name}"`,
        variant.name,
        varLoc,
        baseOpacity * varOp * (nestedColors.opacity ?? 1)
      );
    }
    for (const slot of variant.slots ?? []) {
      if (matchesContrastIgnoreSelectors(slot.target, contrastIgnoreSelectors)) continue;
      const slotStmts = flattenSlotStatements(slot);
      const slotColors = extractTopLevelColorAndBg(slotStmts, ast);
      if (slotColors.contrastIgnore) continue;
      if (
        !slotColors.fg &&
        !slotColors.bg &&
        !slotColors.contrastBg &&
        slotColors.opacity === undefined
      ) {
        continue;
      }
      const slotScoped = findScopedOverrides(slotStmts, ast);
      checkBlockPair(
        slotColors.fg,
        slotColors.bg ?? slotColors.contrastBg ?? effectiveVarBg,
        {
          light: {
            fg: slotScoped.light?.fg,
            bg:
              slotScoped.light?.bg ??
              slotScoped.light?.contrastBg ??
              varScoped.light?.bg ??
              baseScoped.light?.bg,
          },
          dark: {
            fg: slotScoped.dark?.fg,
            bg:
              slotScoped.dark?.bg ??
              slotScoped.dark?.contrastBg ??
              varScoped.dark?.bg ??
              baseScoped.dark?.bg,
          },
        },
        `Slot "@slot ${slot.target}" in "@variant ${variant.name}" on "${tpl.name}"`,
        slot.target,
        varLoc,
        baseOpacity * varOp * (slotColors.opacity ?? 1)
      );
    }
  }

  for (const slot of tpl.slots) {
    if (matchesContrastIgnoreSelectors(slot.target, contrastIgnoreSelectors)) continue;
    const slotStmts = flattenSlotStatements(slot);
    const slotColors = extractTopLevelColorAndBg(slotStmts, ast);
    if (slotColors.contrastIgnore) continue;
    if (
      !slotColors.fg &&
      !slotColors.bg &&
      !slotColors.contrastBg &&
      slotColors.opacity === undefined
    ) {
      continue;
    }
    const slotScoped = findScopedOverrides(slotStmts, ast);
    checkBlockPair(
      slotColors.fg,
      slotColors.bg ?? slotColors.contrastBg ?? baseEffectiveBg,
      {
        light: {
          fg: slotScoped.light?.fg,
          bg: slotScoped.light?.bg ?? slotScoped.light?.contrastBg ?? baseScoped.light?.bg,
        },
        dark: {
          fg: slotScoped.dark?.fg,
          bg: slotScoped.dark?.bg ?? slotScoped.dark?.contrastBg ?? baseScoped.dark?.bg,
        },
      },
      `Slot "@slot ${slot.target}" on "${tpl.name}"`,
      slot.target,
      getAstLocation(slot) ?? tplLoc,
      baseOpacity * (slotColors.opacity ?? 1)
    );
  }
}

export function detectLayeredContrastIssues(
  layeredBlk: LayeredCssBlock,
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  },
  diagnostics: StarfallDiagnostic[],
  contrastThemes?: Record<string, Record<string, string>>,
  ast?: StarfallAST,
  contrastIgnoreSelectors?: ReadonlyArray<string>
): void {
  const blkLoc = getAstLocation(layeredBlk);

  const isSkippedSelector = (sel: string): boolean => {
    const lower = sel.toLowerCase();
    return (
      NON_TEXT_PSEUDO_ELEMENT_RE.test(sel) ||
      lower.includes(':disabled') ||
      lower.includes('[disabled]') ||
      lower.includes('[aria-disabled') ||
      lower.startsWith('@starting-style') ||
      matchesContrastIgnoreSelectors(sel, contrastIgnoreSelectors)
    );
  };

  const walkNested = (
    stmts: RuleStatement[],
    parentLabel: string,
    inheritedBg: string | undefined,
    inheritedOpacity: number
  ): void => {
    for (const stmt of stmts) {
      if (stmt.kind !== 'nested') continue;
      const sel = stmt.selector.trim();
      if (!sel || isSkippedSelector(sel)) continue;
      if (sel === '@dark' || sel === '@light') continue;

      const stmtLoc = getAstLocation(stmt) ?? blkLoc;
      const colors = extractTopLevelColorAndBg(stmt.statements, ast);
      const scoped = findScopedOverrides(stmt.statements, ast);
      const effectiveBg = colors.bg ?? colors.contrastBg ?? inheritedBg;
      const effectiveOpacity = inheritedOpacity * (colors.opacity ?? 1);
      const label = parentLabel
        ? `${parentLabel} > "${sel}"`
        : `Rule "${sel}" in @layer sf.${layeredBlk.layer}`;

      if (colors.contrastIgnore) {
        walkNested(stmt.statements, label, effectiveBg, effectiveOpacity);
        continue;
      }

      const isExplicitDark = sel.includes('[data-theme="dark"]');
      const isExplicitLight = sel.includes('[data-theme="light"]');
      if (isExplicitDark || isExplicitLight) {
        const mode: 'dark' | 'light' = isExplicitDark ? 'dark' : 'light';
        if (colors.fg && effectiveBg) {
          evaluateLiteralBlockContrast(
            colors.fg,
            effectiveBg,
            label,
            sel,
            stmtLoc,
            diagnostics,
            effectiveOpacity
          );
          evaluateTokenizedBlockContrast(
            colors.fg,
            effectiveBg,
            palettes,
            [mode],
            label,
            sel,
            stmtLoc,
            diagnostics,
            contrastThemes,
            effectiveOpacity
          );
        }
        continue;
      }

      if (colors.fg && effectiveBg) {
        evaluateLiteralBlockContrast(
          colors.fg,
          effectiveBg,
          label,
          sel,
          stmtLoc,
          diagnostics,
          effectiveOpacity
        );
        const lightFg = scoped.light?.fg ?? colors.fg;
        const lightBg = scoped.light?.bg ?? scoped.light?.contrastBg ?? effectiveBg;
        const lightOp = (scoped.light?.opacity ?? 1) * effectiveOpacity;
        const darkFg = scoped.dark?.fg ?? colors.fg;
        const darkBg = scoped.dark?.bg ?? scoped.dark?.contrastBg ?? effectiveBg;
        const darkOp = (scoped.dark?.opacity ?? 1) * effectiveOpacity;

        evaluateTokenizedBlockContrast(
          lightFg,
          lightBg,
          palettes,
          ['light'],
          label,
          sel,
          stmtLoc,
          diagnostics,
          contrastThemes,
          lightOp
        );
        evaluateTokenizedBlockContrast(
          darkFg,
          darkBg,
          palettes,
          ['dark'],
          label,
          sel,
          stmtLoc,
          diagnostics,
          contrastThemes,
          darkOp
        );
      }

      walkNested(stmt.statements, label, effectiveBg, effectiveOpacity);
    }
  };

  walkNested(layeredBlk.statements, '', undefined, 1);
}

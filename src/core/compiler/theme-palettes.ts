import { evaluateValueExpression } from '../filters.js';
import { minifyCss } from '../minify.js';
import { getAstLocation, getThemeTokenLocations, type AstLocation } from '../parser.js';
import {
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  deriveAccessibleBrandTokens,
  isUnsafeKey,
  SYSTEM_COLOR_TOKENS,
  tokenToCssVarName,
} from '../theme.js';
import type { CompileOptions, StarfallAST } from '../types.js';
import {
  buildRuleChunkFromDecls,
  wrapChunksInAtRule,
  type EmittedCssSegment,
  type EmittedDecl,
  type EmittedRuleChunk,
} from './selectors.js';

export const SURFACE_ONLY_TOKENS = new Set([
  'color.bg',
  'color.surface',
  'color.surface-2',
  'color.surface-3',
  'color.fg',
  'color.muted',
  'color.subtle',
  'color.border',
  'color.border-strong',
]);

export function applyThemeTokensToPalette(
  palette: Record<string, string>,
  incoming: Record<string, string>,
  mode: 'light' | 'dark',
  isUniversalBlock: boolean,
  isBridgeBlock: boolean = false
): void {
  for (const [k, v] of Object.entries(incoming)) {
    // Universal `@theme { ... }` surface colors apply to light mode without clobbering dark surfaces
    if (!isBridgeBlock && isUniversalBlock && mode === 'dark' && SURFACE_ONLY_TOKENS.has(k)) {
      continue;
    }
    palette[k] = v;
  }

  if (isBridgeBlock) return;

  const seed = incoming['color.primary'] ?? incoming['color.brand'];
  if (seed && seed.trim().startsWith('#')) {
    const hasPrimary = Object.hasOwn(incoming, 'color.primary');
    const derived = deriveAccessibleBrandTokens(
      seed,
      palette['color.surface-2'] ?? palette['color.surface'],
      mode,
      isUniversalBlock || !hasPrimary
    );
    if (!hasPrimary || isUniversalBlock) {
      palette['color.primary'] = derived.primary;
    }
    if (!Object.hasOwn(incoming, 'color.brand')) {
      palette['color.brand'] = derived.brand;
    }
    if (!Object.hasOwn(incoming, 'color.on-brand')) {
      palette['color.on-brand'] = derived.onBrand;
    }
  }
}

export interface ResolvedThemePalettesInternal {
  light: Record<string, string>;
  dark: Record<string, string>;
  custom: Record<string, Record<string, string>>;
  bridgedKeys: Set<string>;
  explicitDarkKeys: Set<string>;
  darkInherit: boolean;
}

export function isBuiltinThemeMode(mode: string): boolean {
  return (
    mode === 'default' ||
    mode === 'light' ||
    mode === 'dark' ||
    mode === 'bridge' ||
    mode === 'all' ||
    mode === 'dark-inherit'
  );
}

export function resolveThemePalettesInternal(
  ast: StarfallAST,
  options: Pick<CompileOptions, 'themeOverrides' | 'includeDefaultDarkTheme'> = {}
): ResolvedThemePalettesInternal {
  const darkInherit =
    options.includeDefaultDarkTheme === false || ast.themes.some((b) => b.mode === 'dark-inherit');
  const light: Record<string, string> = { ...DEFAULT_THEME_LIGHT };
  const dark: Record<string, string> = darkInherit ? {} : { ...DEFAULT_THEME_DARK };
  const customMap = new Map<string, Record<string, string>>();
  const bridgedKeys = new Set<string>();
  const explicitDarkKeys = new Set<string>();

  for (const block of ast.themes) {
    if (block.mode === 'dark-inherit') {
      continue;
    }
    if (!isBuiltinThemeMode(block.mode)) {
      if (!isUnsafeKey(block.mode)) {
        const existing = customMap.get(block.mode) ?? {};
        const nextMap = new Map<string, string>(Object.entries(existing));
        for (const [k, v] of Object.entries(block.tokens)) {
          if (!isUnsafeKey(k)) nextMap.set(k, v);
        }
        customMap.set(block.mode, Object.fromEntries(nextMap));
      }
      continue;
    }
    if (block.mode === 'bridge' || block.mode === 'all') {
      applyThemeTokensToPalette(light, block.tokens, 'light', false, true);
      applyThemeTokensToPalette(dark, block.tokens, 'dark', false, true);
      for (const k of Object.keys(block.tokens)) {
        bridgedKeys.add(k);
        explicitDarkKeys.delete(k);
      }
    } else if (block.mode === 'dark') {
      applyThemeTokensToPalette(dark, block.tokens, 'dark', false, false);
      for (const k of Object.keys(block.tokens)) {
        explicitDarkKeys.add(k);
        bridgedKeys.delete(k);
      }
    } else if (block.mode === 'light') {
      applyThemeTokensToPalette(light, block.tokens, 'light', false, false);
    } else {
      const definesExplicitSurface = Object.keys(block.tokens).some((k) =>
        SURFACE_ONLY_TOKENS.has(k)
      );
      applyThemeTokensToPalette(light, block.tokens, 'light', !definesExplicitSurface, false);
      if (!darkInherit && !definesExplicitSurface) {
        applyThemeTokensToPalette(dark, block.tokens, 'dark', true, false);
      }
    }
  }

  if (options.themeOverrides?.default) {
    applyThemeTokensToPalette(light, options.themeOverrides.default, 'light', false, false);
  }
  if (options.themeOverrides?.dark) {
    applyThemeTokensToPalette(dark, options.themeOverrides.dark, 'dark', false, false);
    for (const k of Object.keys(options.themeOverrides.dark)) {
      explicitDarkKeys.add(k);
      bridgedKeys.delete(k);
    }
  }

  return {
    light,
    dark,
    custom: Object.fromEntries(customMap),
    bridgedKeys,
    explicitDarkKeys,
    darkInherit,
  };
}

/**
 * Resolves the final Light, Dark, and named custom/density `@theme` token maps from a parsed
 * `StarfallAST` and optional runtime overrides, including WCAG AA brand-token derivation.
 */
export function resolveThemePalettes(
  ast: StarfallAST,
  options: Pick<CompileOptions, 'themeOverrides' | 'includeDefaultDarkTheme'> = {}
): {
  light: Record<string, string>;
  dark: Record<string, string>;
  custom?: Record<string, Record<string, string>>;
} {
  const { light, dark, custom, darkInherit } = resolveThemePalettesInternal(ast, options);
  const hasCustom = Object.keys(custom).length > 0;
  if (darkInherit) {
    return { light, dark: { ...light, ...dark }, ...(hasCustom ? { custom } : {}) };
  }
  return { light, dark, ...(hasCustom ? { custom } : {}) };
}

export function buildThemeTokensChunk(
  ast: StarfallAST,
  options: CompileOptions,
  allowedCssVars?: ReadonlySet<string>
): EmittedRuleChunk | null {
  const {
    light: lightTokens,
    dark: darkTokens,
    custom: customThemes,
    bridgedKeys,
    explicitDarkKeys,
    darkInherit,
  } = resolveThemePalettesInternal(ast, options);

  // Collect per-token source locations from user `@theme` blocks for source map v3 accuracy
  const lightTokenLocsMap = new Map<string, AstLocation>();
  const darkTokenLocsMap = new Map<string, AstLocation>();
  const customTokenLocsMap = new Map<string, Map<string, AstLocation>>();
  for (const themeBlk of ast.themes) {
    const blkTokenLocs = getThemeTokenLocations(themeBlk);
    if (!isBuiltinThemeMode(themeBlk.mode)) {
      let cMap = customTokenLocsMap.get(themeBlk.mode);
      if (!cMap) {
        cMap = new Map<string, AstLocation>();
        customTokenLocsMap.set(themeBlk.mode, cMap);
      }
      for (const [k, loc] of Object.entries(blkTokenLocs)) {
        if (!isUnsafeKey(k)) cMap.set(k, loc);
      }
      continue;
    }
    for (const [k, loc] of Object.entries(blkTokenLocs)) {
      if (isUnsafeKey(k)) continue;
      if (themeBlk.mode === 'dark') {
        darkTokenLocsMap.set(k, loc);
      } else if (themeBlk.mode === 'light') {
        lightTokenLocsMap.set(k, loc);
      } else {
        lightTokenLocsMap.set(k, loc);
        if (!darkTokenLocsMap.has(k)) darkTokenLocsMap.set(k, loc);
      }
    }
  }
  const lightTokenLocs: Record<string, AstLocation> = Object.fromEntries(lightTokenLocsMap);
  const darkTokenLocs: Record<string, AstLocation> = Object.fromEntries(darkTokenLocsMap);
  const themeFallbackLoc = ast.themes.length > 0 ? getAstLocation(ast.themes[0]) : undefined;

  const filterMap = (
    map: Record<string, string>,
    skipBridged: boolean = false
  ): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(map)) {
      if (skipBridged && bridgedKeys.has(k) && !explicitDarkKeys.has(k)) {
        continue;
      }
      if (allowedCssVars && !allowedCssVars.has(tokenToCssVarName(k))) {
        continue;
      }
      out.push([k, v]);
    }
    return out;
  };

  const lightEntries = filterMap(lightTokens, false);
  const darkEntries = filterMap(darkTokens, true);
  const customThemeNames = Object.keys(customThemes);

  if (
    allowedCssVars &&
    lightEntries.length === 0 &&
    darkEntries.length === 0 &&
    customThemeNames.length === 0
  ) {
    return null;
  }

  const buildVarDecls = (
    entries: Array<[string, string]>,
    locMap: Record<string, AstLocation>
  ): EmittedDecl[] =>
    entries.map(([k, v]) => {
      const varName = tokenToCssVarName(k);
      const evaluated = evaluateValueExpression(v, {});
      return {
        css: `${varName}: ${evaluated};`,
        loc: Object.hasOwn(locMap, k) ? locMap[k] : undefined,
        name: `$${k}`,
      };
    });

  const sections: EmittedRuleChunk[] = [];
  const lightDecls = buildVarDecls(lightEntries, lightTokenLocs);

  if (darkInherit && darkEntries.length === 0) {
    const lightSel = ':root, [data-theme="light"], :host([data-theme="light"]), .light';
    if (lightDecls.length > 0) {
      sections.push(buildRuleChunkFromDecls(lightSel, lightDecls, '', themeFallbackLoc));
    } else {
      sections.push({ css: `${lightSel} {\n}`, loc: themeFallbackLoc });
    }
  } else {
    const lightSel = ':root, [data-theme="light"], :host([data-theme="light"]), .light';
    sections.push(
      buildRuleChunkFromDecls(
        lightSel,
        [{ css: 'color-scheme: light;' }, ...lightDecls],
        '',
        themeFallbackLoc
      )
    );

    if (darkEntries.length > 0) {
      const darkDecls = buildVarDecls(darkEntries, darkTokenLocs);
      sections.push(
        buildRuleChunkFromDecls(
          '[data-theme="dark"], :host([data-theme="dark"]), .dark',
          [{ css: 'color-scheme: dark;' }, ...darkDecls],
          '',
          themeFallbackLoc
        )
      );
      const mediaInner = buildRuleChunkFromDecls(
        ':root:not([data-theme="light"]):not(.light)',
        [{ css: 'color-scheme: dark;' }, ...darkDecls],
        '  ',
        themeFallbackLoc
      );
      sections.push(
        wrapChunksInAtRule(
          '@media (prefers-color-scheme: dark)',
          [mediaInner],
          '',
          themeFallbackLoc
        )
      );
    }
  }

  // Emit named custom themes (`@theme sepia`, `@theme high-contrast`) and density scales (`@theme density:compact`)
  for (const modeName of customThemeNames) {
    const entries = filterMap(customThemes[modeName], false);
    if (entries.length === 0) continue;
    const cLocMap = customTokenLocsMap.get(modeName);
    const cLocs: Record<string, AstLocation> = cLocMap ? Object.fromEntries(cLocMap) : {};
    const cDecls = buildVarDecls(entries, cLocs);
    let sel: string;
    if (modeName.startsWith('density:')) {
      const densityName = modeName.slice('density:'.length);
      sel = `[data-density="${densityName}"], :host([data-density="${densityName}"]), .density-${densityName}`;
    } else {
      sel = `[data-theme="${modeName}"], :host([data-theme="${modeName}"]), .theme-${modeName}`;
    }
    sections.push(buildRuleChunkFromDecls(sel, cDecls, '', themeFallbackLoc));
  }

  const combinedCss = sections.map((s) => s.css).join('\n');
  const combinedSegments: EmittedCssSegment[] = [];
  sections.forEach((sec, idx) => {
    if (idx > 0) combinedSegments.push({ text: '\n', minText: '', boundary: true });
    if (sec.segments) {
      combinedSegments.push(...sec.segments);
    } else {
      combinedSegments.push({ text: sec.css, minText: minifyCss(sec.css), loc: sec.loc });
    }
  });

  return { css: combinedCss, loc: themeFallbackLoc, segments: combinedSegments };
}

export function collectBaseKnownTokens(
  ast: StarfallAST,
  options: CompileOptions,
  candidateTokens: ReadonlySet<string>
): Set<string> {
  const known = new Set<string>([
    ...Object.keys(DEFAULT_THEME_LIGHT),
    ...Object.keys(DEFAULT_THEME_DARK),
    ...Object.keys(SYSTEM_COLOR_TOKENS),
  ]);
  for (const themeBlk of ast.themes) {
    for (const k of Object.keys(themeBlk.tokens)) {
      known.add(k);
    }
  }
  for (const k of Object.keys(options.themeOverrides?.default ?? {})) {
    known.add(k);
  }
  for (const k of Object.keys(options.themeOverrides?.dark ?? {})) {
    known.add(k);
  }
  for (const tok of candidateTokens) {
    if (tok.startsWith('$')) {
      const colonIdx = tok.indexOf(':');
      if (colonIdx > 1) {
        known.add(tok.slice(1, colonIdx));
      }
    }
  }
  return known;
}

export const SF_VAR_REF_RE = /--sf-[a-zA-Z0-9_-]+/g;

export function collectReachableThemeVars(
  ast: StarfallAST,
  options: CompileOptions,
  cssPieces: string[],
  rawContent: string[]
): Set<string> {
  const usedVars = new Set<string>();
  const scanText = (text: string) => {
    SF_VAR_REF_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = SF_VAR_REF_RE.exec(text)) !== null) {
      usedVars.add(m[0]);
    }
  };

  for (const chunk of cssPieces) scanText(chunk);
  for (const markup of rawContent) scanText(markup);

  const { light, dark } = resolveThemePalettesInternal(ast, options);
  const varToValues = new Map<string, string[]>();
  const registerMap = (map: Record<string, string>) => {
    for (const [k, v] of Object.entries(map)) {
      const varName = tokenToCssVarName(k);
      const evaluated = evaluateValueExpression(v, {});
      const list = varToValues.get(varName) ?? [];
      list.push(evaluated);
      varToValues.set(varName, list);
    }
  };
  registerMap(light);
  registerMap(dark);

  const queue = [...usedVars];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const vals = varToValues.get(cur);
    if (!vals) continue;
    for (const v of vals) {
      SF_VAR_REF_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = SF_VAR_REF_RE.exec(v)) !== null) {
        if (!usedVars.has(m[0])) {
          usedVars.add(m[0]);
          queue.push(m[0]);
        }
      }
    }
  }

  return usedVars;
}

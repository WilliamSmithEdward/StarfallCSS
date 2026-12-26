import { ensureWcagContrast, parseHexRgb, wcagContrastRatio } from '../../helper/sf.js';
import {
  classifyThemePaletteMode,
  compileStarfallAst,
  evaluateTokenColorExpr,
  resolveThemePalettes,
} from '../compiler.js';
import { expandGroupedTokens, tokenizeAttributeValue } from '../extractor.js';
import { KNOWN_PIPE_FILTERS } from '../filters.js';
import { parseStarfall } from '../parser.js';
import {
  DEFAULT_BREAKPOINTS,
  isUnsafeKey,
  SEMANTIC_Z_TOKENS,
  suggestClosest,
  SYSTEM_COLOR_TOKENS,
} from '../theme.js';
import type {
  StarfallAST,
  StarfallContrastPair,
  StarfallDiagnostic,
  StarfallImportResolver,
  StarfallLayerTier,
} from '../types.js';
import {
  DEFAULT_CONTAINERS,
  KNOWN_UTILITY_EXAMPLES,
  KNOWN_UTILITY_KEYS,
  STATE_PSEUDO_MAP,
} from '../utilities.js';
import {
  generateTypesFromAst,
  resolveInterfaceEntries,
  type StarfallProjectSchema,
  type TemplateChildContract,
  type TemplateSchemaEntry,
} from './dts.js';

const STARFALL_AT_MODIFIERS = [
  '@dark',
  '@light',
  '@motion-reduce',
  '@motion-safe',
  '@rtl',
  '@ltr',
  '@forced-colors',
  '@contrast-more',
  '@contrast-less',
  '@cq',
  '@container',
  '@lang',
  '@print',
  '@starting-style',
];

/**
 * Returns a compact, machine-readable manifest of a StarfallCSS project's templates
 * (including inherited blocks, variants, slots, vars, and params), macros, and custom `@theme` tokens.
 */
export function inspectStarfallSchema(
  starfallSource: string | string[],
  options: { imports?: StarfallImportResolver; includeStdlib?: boolean } = {}
): StarfallProjectSchema {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  const typegen = generateTypesFromAst(ast, { augmentJsx: false });

  const themeTokens: StarfallProjectSchema['themeTokens'] = {
    default: {},
    dark: {},
    light: {},
    bridge: {},
  };
  const customThemesMap = new Map<string, Record<string, string>>();
  for (const block of ast.themes) {
    if (block.mode === 'dark-inherit') {
      themeTokens.darkInherit = true;
    } else if (block.mode === 'bridge' || block.mode === 'all') {
      Object.assign(themeTokens.bridge, block.tokens);
    } else if (block.mode === 'dark') {
      Object.assign(themeTokens.dark, block.tokens);
    } else if (block.mode === 'light') {
      Object.assign(themeTokens.light, block.tokens);
    } else if (block.mode === 'default') {
      Object.assign(themeTokens.default, block.tokens);
    } else if (!isUnsafeKey(block.mode)) {
      const merged = new Map<string, string>(Object.entries(customThemesMap.get(block.mode) ?? {}));
      for (const [k, v] of Object.entries(block.tokens)) {
        if (!isUnsafeKey(k)) merged.set(k, v);
      }
      customThemesMap.set(block.mode, Object.fromEntries(merged));
    }
  }
  if (customThemesMap.size > 0) {
    themeTokens.custom = Object.fromEntries(customThemesMap);
  }

  const templates = options.includeStdlib
    ? typegen.schema
    : typegen.schema.filter((entry) => !entry.isStdlib);
  const abstractTemplates = templates.filter((t) => t.isAbstract).map((t) => t.name);
  const interfaces = resolveInterfaceEntries(ast, templates);

  const hierarchy: Record<string, TemplateChildContract[]> = {};
  for (const tpl of templates) {
    if (tpl.children && tpl.children.length > 0) {
      hierarchy[tpl.name] = tpl.children;
    }
  }

  const macros = Object.values(ast.macros).map((m) => ({
    name: m.name,
    params: m.params.map((p) => ({ name: p.name, defaultValue: p.defaultValue })),
  }));

  const containers: Record<string, string> = { ...DEFAULT_CONTAINERS };
  for (const block of ast.themes) {
    for (const [k, v] of Object.entries(block.tokens)) {
      if (k.startsWith('container.')) {
        containers[k.slice('container.'.length)] = v;
      }
    }
  }
  const keyframes = (ast.keyframes ?? []).filter((k) => !k.isStdlib).map((k) => k.name);
  const properties = (ast.properties ?? []).map((p) => p.name);

  return {
    templates,
    ...(abstractTemplates.length > 0 ? { abstractTemplates } : {}),
    ...(interfaces.length > 0 ? { interfaces } : {}),
    macros,
    themeTokens,
    hierarchy,
    ...(keyframes.length > 0 ? { keyframes } : {}),
    ...(properties.length > 0 ? { properties } : {}),
    containers,
    layers: [
      'reset',
      'tokens',
      'templates',
      'slots',
      'variants',
      'utilities',
      'states',
      'overrides',
    ],
    modifiers: [...STARFALL_AT_MODIFIERS],
    systemColors: { ...SYSTEM_COLOR_TOKENS },
  };
}

export interface StarfallTemplateInspection {
  found: boolean;
  name: string;
  template?: TemplateSchemaEntry;
  css?: string;
  suggestion?: string;
}

/**
 * Inspects a single `@template` by name, returning its resolved schema (inherited blocks,
 * variants, slots, vars, params) and its compiled CSS rules without emitting unrelated templates.
 */
export function inspectStarfallTemplate(
  templateName: string,
  starfallSource: string | string[],
  options: { imports?: StarfallImportResolver; attribute?: string } = {}
): StarfallTemplateInspection {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  const typegen = generateTypesFromAst(ast, {
    attribute: options.attribute,
    augmentJsx: false,
  });
  const entry = typegen.schema.find((t) => t.name === templateName);
  if (!entry) {
    const suggestion =
      suggestClosest(
        templateName,
        typegen.schema.map((t) => t.name)
      ) ?? undefined;
    return { found: false, name: templateName, suggestion };
  }

  const compiled = compileStarfallAst(ast, {
    attribute: options.attribute,
    includeReset: false,
    includeTheme: false,
    onlyTemplates: [templateName],
  });

  return {
    found: true,
    name: templateName,
    template: entry,
    css: compiled.css,
  };
}

export interface StarfallCapabilities {
  layers: StarfallLayerTier[];
  breakpoints: Record<string, string>;
  containers: Record<string, string>;
  zIndexScale: Record<string, string>;
  states: string[];
  atModifiers: string[];
  directives: string[];
  systemColors: Record<string, string>;
  pipes: string[];
  utilityKeys: string[];
  standaloneUtilities: string[];
}

/**
 * Returns the complete built-in vocabulary of the installed StarfallCSS compiler
 * (cascade layers, breakpoints, container queries, z-index scale, states, pipe filters, and utilities).
 */
export function inspectStarfallCapabilities(): StarfallCapabilities {
  return {
    layers: [
      'reset',
      'tokens',
      'templates',
      'slots',
      'variants',
      'utilities',
      'states',
      'overrides',
    ],
    breakpoints: { ...DEFAULT_BREAKPOINTS },
    containers: { ...DEFAULT_CONTAINERS },
    zIndexScale: { ...SEMANTIC_Z_TOKENS },
    states: Object.keys(STATE_PSEUDO_MAP),
    atModifiers: [...STARFALL_AT_MODIFIERS],
    directives: [
      '@theme',
      '@theme <name>',
      '@theme density:<name>',
      '@theme bridge',
      '@theme all',
      '@theme dark: inherit',
      '@template',
      '@abstract template',
      '@abstract',
      '@interface',
      '@require',
      '@contrast-bg',
      '@macro',
      '@use',
      '@contains',
      '@include',
      '@block',
      '@slot',
      '@slot required',
      '@variant',
      '@state',
      '@apply',
      '@parent',
      '@default',
      '@vars',
      '@for',
      '@each',
      '@cq',
      '@container',
      '@lang',
      '@keyframes',
      '@property',
      '@layer',
    ],
    systemColors: { ...SYSTEM_COLOR_TOKENS },
    pipes: [...KNOWN_PIPE_FILTERS],
    utilityKeys: [...KNOWN_UTILITY_KEYS],
    standaloneUtilities: KNOWN_UTILITY_EXAMPLES.filter((u) => !u.includes(':')),
  };
}

export interface StarfallContrastPairResult {
  fg: string;
  bg: string;
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  suggestedFg?: string;
}

/**
 * Evaluates WCAG 2.1 contrast ratio between two hex colors and suggests an AA-compliant
 * foreground adjustment when `aaNormal` (`>= 4.5:1`) fails.
 */
export function evaluateContrastPair(fg: string, bg: string): StarfallContrastPairResult | null {
  const fgRgb = parseHexRgb(fg);
  const bgRgb = parseHexRgb(bg);
  if (!fgRgb || !bgRgb) return null;

  const ratio = Math.round(wcagContrastRatio(fgRgb, bgRgb) * 100) / 100;
  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3.0;
  const aaaNormal = ratio >= 7.0;
  const preferLighter =
    wcagContrastRatio([255, 255, 255], bgRgb) >= wcagContrastRatio([0, 0, 0], bgRgb);
  const suggestedFg = aaNormal ? undefined : ensureWcagContrast(fgRgb, bgRgb, 4.7, preferLighter);

  return { fg, bg, ratio, aaNormal, aaLarge, aaaNormal, ...(suggestedFg ? { suggestedFg } : {}) };
}

export interface StarfallThemeContrastCheck extends StarfallContrastPairResult {
  mode: string;
  pair: string;
}

export interface StarfallThemeContrastAudit {
  ok: boolean;
  checks: StarfallThemeContrastCheck[];
}

const THEME_AUDIT_PAIRS: Array<[string, string, string]> = [
  ['fg on bg', 'color.fg', 'color.bg'],
  ['fg on surface', 'color.fg', 'color.surface'],
  ['muted on surface', 'color.muted', 'color.surface'],
  ['primary on surface-2', 'color.primary', 'color.surface-2'],
  ['accent on surface-2', 'color.accent', 'color.surface-2'],
  ['on-brand on brand', 'color.on-brand', 'color.brand'],
];

function rgbTupleToHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

/**
 * Audits resolved Light & Dark `@theme` palettes (plus optional bridged host `contrastThemes`)
 * from a pre-parsed `StarfallAST` against WCAG 2.1 AA (`>= 4.5:1`) across core foreground/background
 * semantic pairs, resolving `var(--host-*, #fallback)`, `var(--sf-...)`, and `color-mix(...)`.
 */
export function auditThemeContrastFromAst(
  ast: StarfallAST,
  options: {
    includeDefaultDarkTheme?: boolean;
    contrastThemes?: Record<string, Record<string, string>>;
    contrastPairs?: StarfallContrastPair[];
  } = {}
): StarfallThemeContrastAudit {
  const palettes = resolveThemePalettes(ast, options);
  const checks: StarfallThemeContrastCheck[] = [];

  const compositeOver = (
    fg: [number, number, number],
    alpha: number,
    bg: [number, number, number]
  ): [number, number, number] => {
    const a = Math.max(0, Math.min(1, alpha));
    if (a >= 0.999) return fg;
    return [
      Math.round(fg[0] * a + bg[0] * (1 - a)),
      Math.round(fg[1] * a + bg[1] * (1 - a)),
      Math.round(fg[2] * a + bg[2] * (1 - a)),
    ];
  };

  const evaluatePairInPalette = (
    modeLabel: string,
    label: string,
    fgExpr: string,
    bgExpr: string,
    pal: Record<string, string>,
    hostVars?: Record<string, string>,
    minRatio: number = 4.5
  ) => {
    const direct = evaluateContrastPair(fgExpr, bgExpr);
    if (direct) {
      checks.push({
        mode: modeLabel,
        pair: label,
        ...direct,
        aaNormal: direct.ratio >= minRatio,
      });
      return;
    }
    const fgEval = evaluateTokenColorExpr(fgExpr, pal, hostVars);
    const bgEval = evaluateTokenColorExpr(bgExpr, pal, hostVars);
    if (!fgEval || !bgEval || fgEval.alpha <= 0 || bgEval.alpha <= 0) return;

    let effBg = bgEval.rgb;
    if (bgEval.alpha < 0.99) {
      const surfaceEval =
        evaluateTokenColorExpr('$color.bg', pal, hostVars) ??
        evaluateTokenColorExpr('$color.surface', pal, hostVars);
      const fallbackSurface: [number, number, number] = surfaceEval?.rgb ?? [255, 255, 255];
      effBg = compositeOver(bgEval.rgb, bgEval.alpha, fallbackSurface);
    }
    const effFg = compositeOver(fgEval.rgb, fgEval.alpha, effBg);
    const evaluated = evaluateContrastPair(rgbTupleToHex(effFg), rgbTupleToHex(effBg));
    if (evaluated) {
      checks.push({
        mode: modeLabel,
        pair: label,
        ...evaluated,
        aaNormal: evaluated.ratio >= minRatio,
      });
    }
  };

  const auditMode = (
    modeLabel: string,
    pal: Record<string, string>,
    hostVars?: Record<string, string>
  ) => {
    for (const [label, fgKey, bgKey] of THEME_AUDIT_PAIRS) {
      const fgRaw = pal[fgKey];
      const bgRaw = pal[bgKey];
      if (!fgRaw || !bgRaw) continue;
      evaluatePairInPalette(modeLabel, label, fgRaw, bgRaw, pal, hostVars, 4.5);
    }
    for (const pair of options.contrastPairs ?? []) {
      const label = pair.label ?? `${pair.fg} on ${pair.bg}`;
      evaluatePairInPalette(
        modeLabel,
        label,
        pair.fg,
        pair.bg,
        pal,
        hostVars,
        pair.threshold ?? 4.5
      );
    }
  };

  auditMode('light', palettes.light);
  auditMode('dark', palettes.dark);

  if (palettes.custom) {
    for (const [customName, customTokens] of Object.entries(palettes.custom)) {
      if (customName.startsWith('density:')) continue;
      const basePal =
        classifyThemePaletteMode(customName, palettes, customTokens) === 'dark'
          ? palettes.dark
          : palettes.light;
      auditMode(customName, { ...basePal, ...customTokens });
    }
  }

  if (options.contrastThemes) {
    for (const [themeName, hostVars] of Object.entries(options.contrastThemes)) {
      const mode = classifyThemePaletteMode(themeName, palettes, hostVars);
      auditMode(themeName, mode === 'dark' ? palettes.dark : palettes.light, hostVars);
    }
  }

  return {
    ok: checks.every((c) => c.aaNormal),
    checks,
  };
}

/**
 * Audits resolved Light & Dark `@theme` palettes (and optional host `contrastThemes` / `contrastPairs`)
 * against WCAG 2.1 AA (`>= 4.5:1`) across all core foreground/background semantic pairs.
 */
export function auditThemeContrast(
  starfallSource: string | string[] = '',
  options: {
    imports?: StarfallImportResolver;
    includeDefaultDarkTheme?: boolean;
    contrastThemes?: Record<string, Record<string, string>>;
    contrastPairs?: StarfallContrastPair[];
  } = {}
): StarfallThemeContrastAudit {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  return auditThemeContrastFromAst(ast, {
    includeDefaultDarkTheme: options.includeDefaultDarkTheme,
    contrastThemes: options.contrastThemes,
    contrastPairs: options.contrastPairs,
  });
}

/**
 * Audits inline `bg:<token> text:<token>` utility pairs within a single static `data-sf`
 * attribute against resolved Light & Dark `@theme` palettes (WCAG 2.1 AA `>= 4.5:1`).
 */
export function auditInlineAttributeContrast(
  attrValue: string,
  palettes: { light: Record<string, string>; dark: Record<string, string> },
  location?: { file?: string; line?: number; column?: number }
): StarfallDiagnostic[] {
  const expanded = tokenizeAttributeValue(attrValue).flatMap((t) => expandGroupedTokens(t));
  let bgRaw: string | undefined;
  let fgRaw: string | undefined;

  for (const tok of expanded) {
    if (
      tok.startsWith('hover:') ||
      tok.startsWith('focus:') ||
      tok.startsWith('active:') ||
      tok.startsWith('dark:') ||
      tok.startsWith('light:') ||
      tok.startsWith('@')
    ) {
      continue;
    }
    const clean = tok.startsWith('!') ? tok.slice(1) : tok;
    if (clean.startsWith('bg:')) {
      bgRaw = clean.slice(3);
    } else if (clean.startsWith('text:')) {
      fgRaw = clean.slice(5);
    }
  }

  if (!bgRaw || !fgRaw) return [];

  const parseUtilColor = (
    raw: string,
    pal: Record<string, string>
  ): { rgb: [number, number, number]; alpha: number } | null => {
    if (raw === 'transparent' || raw === 'current' || raw === 'inherit') return null;
    const slashIdx = raw.indexOf('/');
    const base = slashIdx > 0 ? raw.slice(0, slashIdx) : raw;
    const alphaStr = slashIdx > 0 ? raw.slice(slashIdx + 1) : undefined;
    const expr =
      base.startsWith('#') || base.startsWith('rgb')
        ? base
        : base === 'white' || base === 'black'
          ? base
          : `$color.${base}`;
    const fullExpr = alphaStr ? `${expr} | alpha(${alphaStr}%)` : expr;
    return evaluateTokenColorExpr(fullExpr, pal);
  };

  const diags: StarfallDiagnostic[] = [];
  for (const mode of ['light', 'dark'] as const) {
    const pal = palettes[mode];
    const fg = parseUtilColor(fgRaw, pal);
    const bg = parseUtilColor(bgRaw, pal);
    if (!fg || !bg || fg.alpha < 0.85 || bg.alpha <= 0) continue;

    let effBg = bg.rgb;
    if (bg.alpha < 0.99) {
      const surfaceRgb =
        parseHexRgb(pal['color.surface'] ?? '') ??
        (mode === 'dark' ? [13, 20, 38] : [255, 255, 255]);
      effBg = [
        Math.round(bg.rgb[0] * bg.alpha + surfaceRgb[0] * (1 - bg.alpha)),
        Math.round(bg.rgb[1] * bg.alpha + surfaceRgb[1] * (1 - bg.alpha)),
        Math.round(bg.rgb[2] * bg.alpha + surfaceRgb[2] * (1 - bg.alpha)),
      ];
    }

    const ratio = Math.round(wcagContrastRatio(fg.rgb, effBg) * 100) / 100;
    if (ratio < 4.5) {
      diags.push({
        level: 'warning',
        code: 'SF_CONTRAST_FAILURE',
        token: `bg:${bgRaw} text:${fgRaw}`,
        ...(location?.file ? { file: location.file } : {}),
        ...(location?.line !== undefined ? { line: location.line } : {}),
        ...(location?.column !== undefined ? { column: location.column } : {}),
        message: `Inline contrast failure in @theme ${mode} for "bg:${bgRaw} text:${fgRaw}" (${ratio}:1 < 4.5:1 WCAG AA). Use "bg:brand text:on-brand" for solid brand fills or pair with a contrasting text token.`,
      });
      break;
    }
  }
  return diags;
}

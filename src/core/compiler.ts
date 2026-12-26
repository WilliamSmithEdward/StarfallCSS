import { parseHexRgb, wcagContrastRatio, type SfRgbTuple } from '../helper/sf.js';
import {
  expandGroupedTokens,
  extractDynamicSfWarnings,
  extractTokensFromContent,
  isGroupedModifierToken,
} from './extractor.js';
import {
  evaluateValueExpression,
  interpolateParams,
  splitTopLevel,
  type ParamScope,
  type ValueDiagnostic,
} from './filters.js';
import { minifyCss } from './minify.js';
import {
  evaluateForLoopBounds,
  getAstLocation,
  getAstSourceContents,
  getRawCssLocations,
  getThemeTokenLocations,
  MAX_LOOP_ITERATIONS,
  parseNamedAssignment,
  parseStarfall,
  splitBlockItems,
  type AstLocation,
} from './parser.js';
import {
  buildSourceMapV3,
  encodeInlineSourceMapComment,
  type SourceMappingPoint,
} from './sourcemap.js';
import {
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  deriveAccessibleBrandTokens,
  isUnsafeKey,
  suggestClosest,
  SYSTEM_COLOR_TOKENS,
  tokenToCssVarName,
} from './theme.js';
import type {
  AbstractMemberDecl,
  CompiledLayers,
  CompileOptions,
  LayeredCssBlock,
  CompileResult,
  InterfaceMember,
  InterfaceRequirement,
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StarfallLayerTier,
  StateNode,
  TemplateNode,
  VariantNode,
} from './types.js';
import {
  DEFAULT_CONTAINERS,
  KEYFRAME_DEFINITIONS,
  KNOWN_UTILITY_EXAMPLES,
  resolveStateSelector,
  resolveUtilityToken,
  STATE_PSEUDO_MAP,
  suggestUtilityFix,
} from './utilities.js';

const STANDARD_HTML_TAGS = new Set([
  'a',
  'article',
  'aside',
  'blockquote',
  'button',
  'caption',
  'code',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'img',
  'input',
  'kbd',
  'label',
  'legend',
  'li',
  'main',
  'mark',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'select',
  'small',
  'span',
  'strong',
  'summary',
  'svg',
  'table',
  'tbody',
  'td',
  'textarea',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'ul',
]);

interface ResolvedTemplate {
  name: string;
  abstract?: boolean;
  implements: string[];
  blockNames: string[];
  pendingAbstractMembers: AbstractMemberDecl[];
  paramOrder: string[];
  params: ParamScope;
  vars: Record<string, string>;
  statements: RuleStatement[];
  variants: VariantNode[];
  defaults: string[];
  states: StateNode[];
  slots: SlotNode[];
}

function escapeCssString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function attrTokenSelector(attribute: string, token: string): string {
  if (/\s/.test(token)) {
    return `[${attribute}*="${escapeCssString(token)}"]`;
  }
  return `[${attribute}~="${escapeCssString(token)}"]`;
}

function appendSelectorSuffix(selectorList: string, suffix: string): string {
  if (!suffix) return selectorList;
  if (!selectorList.includes(',')) return `${selectorList}${suffix}`;
  return splitTopLevel(selectorList, ',')
    .filter(Boolean)
    .map((sel) => `${sel}${suffix}`)
    .join(', ');
}

function prefixSelectorBranches(selectorList: string, prefix: string): string {
  if (!prefix) return selectorList;
  if (!selectorList.includes(',')) return `${prefix}${selectorList}`;
  return splitTopLevel(selectorList, ',')
    .filter(Boolean)
    .map((sel) => `${prefix}${sel}`)
    .join(', ');
}

const VALID_NATIVE_PSEUDOS = new Set([
  'focus-visible',
  'visited',
  'link',
  'target',
  'indeterminate',
  'read-only',
  'read-write',
  'required',
  'optional',
  'valid',
  'in-range',
  'out-of-range',
  'autofill',
  'modal',
  'fullscreen',
  'popover-open',
]);

function combineNestedSelector(baseSelector: string, nestedSelector: string): string {
  if (!baseSelector.trim()) {
    return nestedSelector.replace(/&/g, '').trim() || ':root';
  }
  const baseBranches = baseSelector.includes(',')
    ? splitTopLevel(baseSelector, ',').filter(Boolean)
    : [baseSelector];
  const nestedBranches = nestedSelector.includes(',')
    ? splitTopLevel(nestedSelector, ',').filter(Boolean)
    : [nestedSelector];

  const combined: string[] = [];
  for (const nestedPart of nestedBranches) {
    for (const basePart of baseBranches) {
      combined.push(
        nestedPart.includes('&') ? nestedPart.replace(/&/g, basePart) : `${basePart} ${nestedPart}`
      );
    }
  }
  return combined.join(', ');
}

const RESET_CSS = [
  '*, *::before, *::after {',
  '  box-sizing: border-box;',
  '}',
  'html, :host, [data-theme] {',
  '  font-family: var(--sf-font-sans);',
  '  color: var(--sf-color-fg);',
  '}',
  'html {',
  '  background-color: var(--sf-color-bg);',
  '  -webkit-text-size-adjust: 100%;',
  '}',
  'body {',
  '  margin: 0;',
  '  line-height: 1.5;',
  '}',
  'button, input, select, textarea {',
  '  font: inherit;',
  '  color: inherit;',
  '}',
  'button {',
  '  background-color: transparent;',
  '  border: 0;',
  '}',
  '::-webkit-scrollbar {',
  '  width: 9px;',
  '  height: 9px;',
  '}',
  '::-webkit-scrollbar-track {',
  '  background: transparent;',
  '}',
  '::-webkit-scrollbar-thumb {',
  '  background: color-mix(in oklab, var(--sf-color-border-strong) 84%, transparent);',
  '  border-radius: 9999px;',
  '  border: 2px solid transparent;',
  '  background-clip: content-box;',
  '}',
  '::-webkit-scrollbar-thumb:hover {',
  '  background: color-mix(in oklab, var(--sf-color-primary) 52%, var(--sf-color-border-strong));',
  '  border: 2px solid transparent;',
  '  background-clip: content-box;',
  '}',
  '::-webkit-scrollbar-corner, ::-webkit-resizer {',
  '  background: transparent;',
  '}',
  '@supports not selector(::-webkit-scrollbar) {',
  '  * {',
  '    scrollbar-width: thin;',
  '    scrollbar-color: color-mix(in oklab, var(--sf-color-border-strong) 82%, transparent) transparent;',
  '  }',
  '}',
].join('\n');

const HIDDEN_RESET_CSS = '[hidden] {\n  display: none !important;\n}';

const FOCUS_RESET_CSS = [
  ':where(button, input, select, textarea, a, summary, [tabindex]):focus {',
  '  outline: none;',
  '}',
  ':where(button, input, select, textarea, a, summary, [tabindex]):focus-visible {',
  '  outline: 1px solid var(--sf-color-focus, var(--sf-color-primary));',
  '  outline-offset: -1px;',
  '}',
].join('\n');

const SCRIPT_LINE_HEIGHT_CSS = [
  ':lang(ur) {',
  '  line-height: 1.78;',
  '}',
  ':where(:lang(hi), :lang(mr), :lang(bn), :lang(te), :lang(ar), :lang(arz)) {',
  '  line-height: 1.6;',
  '}',
  ':lang(vi) {',
  '  line-height: 1.55;',
  '}',
].join('\n');

const INTERPOLATE_SIZE_RESET_CSS = ':root {\n  interpolate-size: allow-keywords;\n}';

const SURFACE_ONLY_TOKENS = new Set([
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

function applyDirScopeSelector(
  selector: string,
  dir: 'rtl' | 'ltr',
  mode: 'dir-pseudo' | 'attr' | 'both' = 'both'
): string {
  if (mode === 'dir-pseudo') {
    return appendSelectorSuffix(selector, `:dir(${dir})`);
  }
  if (mode === 'attr') {
    return combineNestedSelector(selector, `[dir="${dir}"] &, &[dir="${dir}"]`);
  }
  return combineNestedSelector(selector, `&:dir(${dir}), [dir="${dir}"] &`);
}

interface EmittedDecl {
  css: string;
  loc?: AstLocation;
  name?: string;
}

interface EmittedCssSegment {
  text: string;
  minText?: string;
  loc?: AstLocation;
  name?: string;
  boundary?: boolean;
}

interface EmittedRuleChunk {
  css: string;
  loc?: AstLocation;
  name?: string;
  segments?: EmittedCssSegment[];
}

function hasMotionDeclaration(decls: ReadonlyArray<string | EmittedDecl>): boolean {
  for (const raw of decls) {
    const decl = typeof raw === 'string' ? raw : raw.css;
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl
      .slice(colonIdx + 1)
      .replace(/;$/, '')
      .trim()
      .toLowerCase();
    if (
      (prop === 'transition' ||
        prop.startsWith('transition-') ||
        prop === 'animation' ||
        prop.startsWith('animation-')) &&
      val !== 'none' &&
      val !== '0s' &&
      val !== '0ms'
    ) {
      return true;
    }
  }
  return false;
}

function statementsHaveExplicitMotionReduce(statements: RuleStatement[]): boolean {
  return statements.some(
    (stmt) => stmt.kind === 'nested' && stmt.selector.includes('prefers-reduced-motion: reduce')
  );
}

function buildRuleChunkFromDecls(
  selector: string,
  decls: EmittedDecl[],
  indent: string,
  ownerLoc?: AstLocation,
  ownerName?: string
): EmittedRuleChunk {
  const body = decls.map((d) => `${indent}  ${d.css}`).join('\n');
  const css = `${indent}${selector} {\n${body}\n${indent}}`;
  const minSel = minifyCss(selector);
  const segments: EmittedCssSegment[] = [
    {
      text: `${indent}${selector} {\n`,
      minText: `${minSel}{`,
      loc: ownerLoc,
      name: ownerName,
    },
  ];
  decls.forEach((d, idx) => {
    const minDecl = minifyCss(d.css);
    const trimmedMin =
      idx === decls.length - 1 && minDecl.endsWith(';') ? minDecl.slice(0, -1) : minDecl;
    segments.push({
      text: `${indent}  ${d.css}\n`,
      minText: trimmedMin,
      loc: d.loc ?? ownerLoc,
      name: d.name,
    });
  });
  segments.push({
    text: `${indent}}`,
    minText: '}',
    boundary: true,
  });
  return { css, loc: ownerLoc, name: ownerName, segments };
}

function wrapChunksInAtRule(
  atHeader: string,
  inner: EmittedRuleChunk[],
  indent: string,
  loc?: AstLocation
): EmittedRuleChunk {
  const css = `${indent}${atHeader} {\n${inner.map((c) => c.css).join('\n')}\n${indent}}`;
  const segments: EmittedCssSegment[] = [
    {
      text: `${indent}${atHeader} {\n`,
      minText: `${minifyCss(atHeader)}{`,
      loc,
    },
  ];
  inner.forEach((chunk, idx) => {
    if (idx > 0) {
      segments.push({ text: '\n', minText: '', boundary: true });
    }
    if (chunk.segments && chunk.segments.length > 0) {
      segments.push(...chunk.segments);
    } else {
      segments.push({
        text: chunk.css,
        minText: minifyCss(chunk.css),
        loc: chunk.loc ?? loc,
        name: chunk.name,
      });
    }
  });
  segments.push({
    text: `\n${indent}}`,
    minText: '}',
    boundary: true,
  });
  return { css, loc, segments };
}

const CANONICAL_LAYER_NAMES = [
  'sf.reset',
  'sf.tokens',
  'sf.templates',
  'sf.slots',
  'sf.variants',
  'sf.utilities',
  'sf.states',
  'sf.overrides',
] as const;

const VALID_LAYER_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_.-]*$/;

function buildLayerOrderHeader(options: CompileOptions): string {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const pushValid = (name: string) => {
    const clean = name.trim();
    if (!clean || seen.has(clean) || !VALID_LAYER_IDENT_RE.test(clean)) return;
    seen.add(clean);
    ordered.push(clean);
  };

  if (options.layers && options.layers.length > 0) {
    for (const layerName of options.layers) pushValid(layerName);
    for (const canonical of CANONICAL_LAYER_NAMES) pushValid(canonical);
  } else if (options.prependLayers && options.prependLayers.length > 0) {
    for (const layerName of options.prependLayers) pushValid(layerName);
    for (const canonical of CANONICAL_LAYER_NAMES) pushValid(canonical);
  } else {
    for (const canonical of CANONICAL_LAYER_NAMES) pushValid(canonical);
  }

  return `@layer ${ordered.join(', ')};`;
}

function applyThemeTokensToPalette(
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

interface ResolvedThemePalettesInternal {
  light: Record<string, string>;
  dark: Record<string, string>;
  custom: Record<string, Record<string, string>>;
  bridgedKeys: Set<string>;
  explicitDarkKeys: Set<string>;
  darkInherit: boolean;
}

function isBuiltinThemeMode(mode: string): boolean {
  return (
    mode === 'default' ||
    mode === 'light' ||
    mode === 'dark' ||
    mode === 'bridge' ||
    mode === 'all' ||
    mode === 'dark-inherit'
  );
}

function resolveThemePalettesInternal(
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

function buildThemeTokensChunk(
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

function spliceParentStatements(
  childStatements: RuleStatement[],
  parentStatements: RuleStatement[]
): RuleStatement[] {
  const hasParent = childStatements.some((s) => s.kind === 'parent');
  if (!hasParent) {
    return [...childStatements];
  }

  const merged: RuleStatement[] = [];
  for (const stmt of childStatements) {
    if (stmt.kind === 'parent') {
      merged.push(...parentStatements);
    } else {
      merged.push(stmt);
    }
  }
  return merged;
}

function cloneSlotBlocks(
  order?: string[],
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  return mergeSlotBlocks(order, blocks, undefined, undefined);
}

function mergeSlotBlocks(
  prevOrder: string[] | undefined,
  prevBlocks: Record<string, { name: string; statements: RuleStatement[] }> | undefined,
  incOrder: string[] | undefined,
  incBlocks: Record<string, { name: string; statements: RuleStatement[] }> | undefined
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  const order: string[] = [];
  const map = new Map<string, { name: string; statements: RuleStatement[] }>();

  if (prevOrder && prevBlocks) {
    for (const bName of prevOrder) {
      if (!Object.hasOwn(prevBlocks, bName)) continue;
      const blk = prevBlocks[bName];
      order.push(bName);
      map.set(bName, {
        name: blk.name,
        statements: blk.statements.filter((s) => s.kind !== 'parent'),
      });
    }
  }

  if (incOrder && incBlocks) {
    for (const bName of incOrder) {
      if (!Object.hasOwn(incBlocks, bName)) continue;
      const incBlk = incBlocks[bName];
      const prevBlk = map.get(bName);
      if (!prevBlk) {
        order.push(bName);
        map.set(bName, {
          name: bName,
          statements: incBlk.statements.filter((s) => s.kind !== 'parent'),
        });
      } else {
        map.set(bName, {
          name: bName,
          statements: spliceParentStatements(incBlk.statements, prevBlk.statements),
        });
      }
    }
  }

  return order.length > 0 ? { blockOrder: order, blocks: Object.fromEntries(map) } : {};
}

function flattenSlotStatements(slot: SlotNode): RuleStatement[] {
  if (!slot.blockOrder || slot.blockOrder.length === 0 || !slot.blocks) {
    return slot.statements;
  }
  const out: RuleStatement[] = [...slot.statements];
  for (const bName of slot.blockOrder) {
    if (Object.hasOwn(slot.blocks, bName)) {
      out.push(...slot.blocks[bName].statements);
    }
  }
  return out;
}

function mergeSlotLists(existing: SlotNode[] = [], incoming: SlotNode[] = []): SlotNode[] {
  const merged = existing.map((s) => ({
    target: s.target,
    ...(s.required ? { required: true } : {}),
    statements: [...s.statements],
    ...cloneSlotBlocks(s.blockOrder, s.blocks),
  }));

  for (const sl of incoming) {
    const idx = merged.findIndex((ms) => ms.target === sl.target);
    if (idx >= 0) {
      const prev = merged[idx];
      const isRequired = Boolean(prev.required || sl.required);
      const incomingHasBlocks = Boolean(sl.blockOrder && sl.blockOrder.length > 0);
      const incomingHasParent = sl.statements.some((s) => s.kind === 'parent');

      // Surgical block-only slot override (`@slot cell { @block typography { ... } }`) preserves base slot statements & sibling blocks
      if (incomingHasBlocks && sl.statements.length === 0) {
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          statements: prev.statements,
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else if (incomingHasParent || incomingHasBlocks) {
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          statements: spliceParentStatements(sl.statements, prev.statements),
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else {
        // Full slot replacement without `@parent;` or `@block`s replaces previous slot body cleanly
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          statements: sl.statements.filter((s) => s.kind !== 'parent'),
        };
      }
    } else {
      merged.push({
        target: sl.target,
        ...(sl.required ? { required: true } : {}),
        statements: sl.statements.filter((s) => s.kind !== 'parent'),
        ...cloneSlotBlocks(sl.blockOrder, sl.blocks),
      });
    }
  }
  return merged;
}

function validateLeafOverrides(
  node: TemplateNode,
  resolvedBlocks: ReadonlyMap<string, RuleStatement[]>,
  slots: SlotNode[],
  variants: VariantNode[],
  states: StateNode[],
  diagnostics: StarfallDiagnostic[]
): void {
  const pushOrphanParent = (
    token: string,
    locNode: object,
    fallbackNode: object,
    candidates: string[],
    buildMessage: (hint: string | null) => string
  ) => {
    const hint = candidates.length > 0 ? suggestClosest(token, candidates) : null;
    diagnostics.push({
      level: 'warning',
      code: 'SF_ORPHAN_PARENT',
      token,
      suggestion: hint ?? undefined,
      ...(getAstLocation(locNode) ?? getAstLocation(fallbackNode) ?? {}),
      message: buildMessage(hint),
    });
  };

  const checkNearMiss = (
    name: string,
    pool: string[],
    maxDist: number,
    code: 'SF_SUSPICIOUS_BLOCK' | 'SF_SUSPICIOUS_SLOT',
    locNode: object,
    fallbackNode: object,
    buildMessage: (hint: string) => string
  ) => {
    if (pool.length === 0 || name.length < 4) return;
    const hint = suggestClosest(
      name,
      pool.filter((c) => c.length >= 4),
      maxDist
    );
    if (hint) {
      diagnostics.push({
        level: 'warning',
        code,
        token: name,
        suggestion: hint,
        ...(getAstLocation(locNode) ?? getAstLocation(fallbackNode) ?? {}),
        message: buildMessage(hint),
      });
    }
  };

  const orphanBaseParent = node.baseStatements.find((s) => s.kind === 'parent');
  if (orphanBaseParent) {
    pushOrphanParent(
      '@parent',
      orphanBaseParent,
      node,
      [],
      () =>
        `"@parent;" at the root of "@template ${node.name}" has no enclosing @block, @slot, @variant, or @state.`
    );
  }

  if (!node.extends) return;

  const ancestorBlockNames = [...resolvedBlocks.keys()];
  for (const bName of node.blockOrder) {
    const blk = Object.hasOwn(node.blocks, bName) ? node.blocks[bName] : undefined;
    if (!blk || resolvedBlocks.has(bName)) continue;
    if (blk.statements.some((s) => s.kind === 'parent')) {
      pushOrphanParent(
        bName,
        blk,
        node,
        ancestorBlockNames,
        (hint) =>
          `"@parent;" in "@block ${bName}" of template "${node.name}" has no matching parent @block.${hint ? ` Did you mean "@block ${hint}"?` : ''}`
      );
    } else {
      checkNearMiss(
        bName,
        ancestorBlockNames,
        2,
        'SF_SUSPICIOUS_BLOCK',
        blk,
        node,
        (hint) =>
          `Template "${node.name}" defines new "@block ${bName}", which does not match any block on "${node.extends}". Did you mean "@block ${hint}"?`
      );
    }
  }

  const ancestorSlotTargets = slots.map((s) => s.target);
  for (const sl of node.slots) {
    const prevSlot = slots.find((s) => s.target === sl.target);
    if (!prevSlot) {
      if (sl.statements.some((s) => s.kind === 'parent')) {
        pushOrphanParent(
          sl.target,
          sl,
          node,
          ancestorSlotTargets,
          (hint) =>
            `"@parent;" in "@slot ${sl.target}" of template "${node.name}" has no matching parent @slot.${hint ? ` Did you mean "@slot ${hint}"?` : ''}`
        );
      } else if (!STANDARD_HTML_TAGS.has(sl.target)) {
        checkNearMiss(
          sl.target,
          ancestorSlotTargets,
          1,
          'SF_SUSPICIOUS_SLOT',
          sl,
          node,
          (hint) =>
            `Template "${node.name}" defines new "@slot ${sl.target}", which is 1 edit away from inherited "@slot ${hint}". Did you mean "@slot ${hint}"?`
        );
      }
      continue;
    }

    const prevSlotBlocks = prevSlot.blockOrder ?? [];
    for (const sbName of sl.blockOrder ?? []) {
      const sb = sl.blocks && Object.hasOwn(sl.blocks, sbName) ? sl.blocks[sbName] : undefined;
      if (!sb || prevSlotBlocks.includes(sbName)) continue;
      if (sb.statements.some((s) => s.kind === 'parent')) {
        pushOrphanParent(
          sbName,
          sb,
          sl,
          prevSlotBlocks,
          (hint) =>
            `"@parent;" in "@slot ${sl.target} -> @block ${sbName}" of template "${node.name}" has no matching parent slot @block.${hint ? ` Did you mean "@block ${hint}"?` : ''}`
        );
      } else {
        checkNearMiss(
          sbName,
          prevSlotBlocks,
          2,
          'SF_SUSPICIOUS_BLOCK',
          sb,
          sl,
          (hint) =>
            `"@slot ${sl.target}" in template "${node.name}" defines new "@block ${sbName}" instead of overriding inherited "@block ${hint}". Did you mean "@block ${hint}"?`
        );
      }
    }
  }

  for (const v of node.variants) {
    if (!v.statements.some((s) => s.kind === 'parent')) continue;
    const exists = variants.some((ev) => ev.name === v.name && ev.group === v.group);
    if (!exists) {
      const vLabel = v.group ? `${v.group}:${v.name}` : v.name;
      const varPool = variants.flatMap((ev) =>
        ev.group ? [ev.name, `${ev.group}:${ev.name}`] : [ev.name]
      );
      pushOrphanParent(
        vLabel,
        v,
        node,
        varPool,
        (hint) =>
          `"@parent;" in "@variant ${vLabel}" of template "${node.name}" has no matching parent @variant.${hint ? ` Did you mean "${hint}"?` : ''}`
      );
    }
  }

  for (const st of node.states) {
    if (!st.statements.some((s) => s.kind === 'parent')) continue;
    const exists = states.some((es) => es.name === st.name);
    if (!exists) {
      pushOrphanParent(
        st.name,
        st,
        node,
        states.map((es) => es.name),
        (hint) =>
          `"@parent;" in "@state ${st.name}" of template "${node.name}" has no matching parent @state.${hint ? ` Did you mean "${hint}"?` : ''}`
      );
    }
  }
}

function findMatchingVariant(token: string, list: VariantNode[]): VariantNode | undefined {
  const colonIdx = token.indexOf(':');
  if (colonIdx > 0) {
    const g = token.slice(0, colonIdx).trim();
    const n = token.slice(colonIdx + 1).trim();
    return list.find((v) => v.group === g && v.name === n);
  }
  return list.find((v) => v.name === token);
}

function mergeTemplateDefaults(
  existing: string[],
  incomingDefs: string[] | undefined,
  variants: VariantNode[]
): string[] {
  if (!incomingDefs || incomingDefs.length === 0) return existing;
  const incomingGrouped = new Map<string, string>();
  const incomingUngrouped: string[] = [];

  for (const d of incomingDefs) {
    const matched = findMatchingVariant(d, variants);
    if (matched?.group) {
      incomingGrouped.set(matched.group, `${matched.group}:${matched.name}`);
    } else {
      incomingUngrouped.push(d);
    }
  }

  const keptFromPrev = existing.filter((prevDef) => {
    const prevMatched = findMatchingVariant(prevDef, variants);
    if (prevMatched?.group) {
      return !incomingGrouped.has(prevMatched.group);
    }
    return incomingUngrouped.length === 0;
  });

  return [...keptFromPrev, ...incomingGrouped.values(), ...incomingUngrouped];
}

function mergeVariantLists(target: VariantNode[], incomingVariants: VariantNode[]): void {
  for (const v of incomingVariants) {
    const existingIdx = target.findIndex((ev) => ev.name === v.name && ev.group === v.group);
    if (existingIdx >= 0) {
      const mergedSlots = mergeSlotLists(target[existingIdx].slots, v.slots);
      target[existingIdx] = {
        group: v.group,
        name: v.name,
        statements: spliceParentStatements(v.statements, target[existingIdx].statements),
        slots: mergedSlots.length > 0 ? mergedSlots : undefined,
      };
    } else {
      target.push(v);
    }
  }
}

function mergeStateLists(target: StateNode[], incomingStates: StateNode[]): void {
  for (const st of incomingStates) {
    const existingStateIdx = target.findIndex((es) => es.name === st.name);
    if (existingStateIdx >= 0) {
      const mergedSlots = mergeSlotLists(target[existingStateIdx].slots, st.slots);
      target[existingStateIdx] = {
        name: st.name,
        statements: spliceParentStatements(st.statements, target[existingStateIdx].statements),
        slots: mergedSlots.length > 0 ? mergedSlots : undefined,
      };
    } else {
      target.push(st);
    }
  }
}

function collectTemplateChain(
  node: TemplateNode,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[]
): TemplateNode[] {
  const chain: TemplateNode[] = [];
  let current: TemplateNode | undefined = node;
  const chainSeen = new Set<string>();

  while (current) {
    chain.unshift(current);
    chainSeen.add(current.name);
    if (current.extends) {
      if (chainSeen.has(current.extends)) {
        diagnostics.push({
          level: 'error',
          code: 'SF_CIRCULAR_INHERITANCE',
          token: current.extends,
          ...(getAstLocation(current) ?? {}),
          message: `Circular extends chain on "${current.name}" -> "${current.extends}".`,
        });
        break;
      }
      const parentNode: TemplateNode | undefined = Object.hasOwn(ast.templates, current.extends)
        ? ast.templates[current.extends]
        : undefined;
      if (!parentNode) {
        const hint = suggestClosest(current.extends, ast.templateOrder);
        diagnostics.push({
          level: 'error',
          code: 'SF_UNKNOWN_TEMPLATE',
          token: current.extends,
          suggestion: hint ?? undefined,
          ...(getAstLocation(current) ?? {}),
          message: `Template "${current.name}" extends unknown template "${current.extends}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        break;
      }
      current = parentNode;
    } else {
      current = undefined;
    }
  }
  return chain;
}

function resolveTemplateGraph(
  name: string,
  ast: StarfallAST,
  cache: Map<string, ResolvedTemplate>,
  visiting: Set<string>,
  diagnostics: StarfallDiagnostic[]
): ResolvedTemplate | null {
  if (cache.has(name)) {
    return cache.get(name)!;
  }

  const node = Object.hasOwn(ast.templates, name) ? ast.templates[name] : undefined;
  if (!node) {
    const hint = suggestClosest(name, ast.templateOrder);
    diagnostics.push({
      level: 'error',
      code: 'SF_UNKNOWN_TEMPLATE',
      token: name,
      suggestion: hint ?? undefined,
      message: `Referenced template "${name}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
    });
    return null;
  }

  if (visiting.has(name)) {
    diagnostics.push({
      level: 'error',
      code: 'SF_CIRCULAR_INHERITANCE',
      token: name,
      ...(getAstLocation(node) ?? {}),
      message: `Circular template inheritance detected involving "${name}".`,
    });
    return null;
  }

  visiting.add(name);

  const paramOrder: string[] = [];
  const params: ParamScope = {};
  const vars: Record<string, string> = {};
  const baseStatements: RuleStatement[] = [];
  const blockOrder: string[] = [];
  const resolvedBlocks = new Map<string, RuleStatement[]>();
  const variants: VariantNode[] = [];
  let defaults: string[] = [];
  const states: StateNode[] = [];
  let slots: SlotNode[] = [];

  const chain = collectTemplateChain(node, ast, diagnostics);

  for (const chainNode of chain) {
    // Merge horizontal @use traits before the node's own blocks so the node can override them
    for (const traitName of chainNode.uses) {
      const traitResolved = resolveTemplateGraph(traitName, ast, cache, visiting, diagnostics);
      if (traitResolved) {
        for (const pName of traitResolved.paramOrder) {
          if (!paramOrder.includes(pName)) paramOrder.push(pName);
        }
        Object.assign(params, traitResolved.params);
        Object.assign(vars, traitResolved.vars);
        baseStatements.push(...traitResolved.statements);
        mergeVariantLists(variants, traitResolved.variants);
        mergeStateLists(states, traitResolved.states);
        slots = mergeSlotLists(slots, traitResolved.slots);
        defaults = mergeTemplateDefaults(defaults, traitResolved.defaults, variants);
      }
    }

    // Validate leaf override targets (orphaned @parent; and near-miss @block / @slot names) against accumulated ancestors
    if (chainNode === node && !node.isStdlib) {
      validateLeafOverrides(node, resolvedBlocks, slots, variants, states, diagnostics);
    }

    for (const p of chainNode.params) {
      if (isUnsafeKey(p.name)) continue;
      if (!paramOrder.includes(p.name)) paramOrder.push(p.name);
      if (p.defaultValue !== '') {
        params[p.name] = p.defaultValue;
      } else if (!Object.hasOwn(params, p.name)) {
        params[p.name] = '';
      }
    }

    Object.assign(vars, chainNode.vars);
    baseStatements.push(...chainNode.baseStatements);

    for (const bName of chainNode.blockOrder) {
      if (!Object.hasOwn(chainNode.blocks, bName)) continue;
      const blk = chainNode.blocks[bName];
      const existingBlock = resolvedBlocks.get(bName);
      if (!existingBlock) {
        blockOrder.push(bName);
        resolvedBlocks.set(
          bName,
          blk.statements.filter((s) => s.kind !== 'parent')
        );
      } else {
        resolvedBlocks.set(bName, spliceParentStatements(blk.statements, existingBlock));
      }
    }

    mergeVariantLists(variants, chainNode.variants);
    mergeStateLists(states, chainNode.states);
    slots = mergeSlotLists(slots, chainNode.slots);
    defaults = mergeTemplateDefaults(defaults, chainNode.defaults, variants);
  }

  if (!node.isStdlib) {
    for (const defTok of node.defaults ?? []) {
      if (!findMatchingVariant(defTok, variants)) {
        const varPool = variants.flatMap((v) =>
          v.group ? [v.name, `${v.group}:${v.name}`] : [v.name]
        );
        const hint = suggestClosest(defTok, varPool);
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_DEFAULT',
          token: defTok,
          suggestion: hint ?? undefined,
          ...(getAstLocation(node) ?? {}),
          message: `Unknown @default variant "${defTok}" on template "${name}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
    }

    for (const st of node.states) {
      if (!resolveStateSelector(st.name) && !VALID_NATIVE_PSEUDOS.has(st.name)) {
        const hint = suggestClosest(st.name, Object.keys(STATE_PSEUDO_MAP));
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_STATE',
          token: st.name,
          suggestion: hint ?? undefined,
          ...(getAstLocation(st) ?? getAstLocation(node) ?? {}),
          message: `Unknown @state "${st.name}" on template "${name}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
    }

    if (node.contains && node.contains.length > 0) {
      const resolvedSlotTokens = new Set<string>();
      for (const sl of slots) {
        for (const part of sl.target.split(',')) {
          const lead = /^(@?[a-zA-Z][a-zA-Z0-9_-]*)/.exec(part.trim())?.[1];
          if (lead) {
            resolvedSlotTokens.add(lead.startsWith('@') ? lead : `@${lead}`);
          }
        }
      }
      for (const contract of node.contains) {
        if (contract.kind === 'slot') {
          if (!resolvedSlotTokens.has(contract.target)) {
            const hint = suggestClosest(contract.target, resolvedSlotTokens);
            diagnostics.push({
              level: 'warning',
              code: 'SF_UNKNOWN_CONTAINS',
              token: contract.target,
              suggestion: hint ?? undefined,
              ...(getAstLocation(node) ?? {}),
              message: `@contains slot "${contract.target}" on template "${name}" has no matching @slot declaration.${hint ? ` Did you mean "${hint}"?` : ''}`,
            });
          }
        } else if (!Object.hasOwn(ast.templates, contract.target)) {
          const hint = suggestClosest(contract.target, ast.templateOrder);
          diagnostics.push({
            level: 'warning',
            code: 'SF_UNKNOWN_CONTAINS',
            token: contract.target,
            suggestion: hint ?? undefined,
            ...(getAstLocation(node) ?? {}),
            message: `@contains template "${contract.target}" on template "${name}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
          });
        }
      }
    }
  }

  const orderedBlockStatements: RuleStatement[] = [];
  for (const bName of blockOrder) {
    orderedBlockStatements.push(...(resolvedBlocks.get(bName) ?? []));
  }

  const resolved: ResolvedTemplate = {
    name,
    ...(node.abstract ? { abstract: true } : {}),
    implements: collectChainImplements(chain),
    blockNames: [...blockOrder],
    pendingAbstractMembers: collectPendingAbstractMembers(
      chain,
      resolvedBlocks,
      slots,
      variants,
      states
    ),
    paramOrder,
    params,
    vars,
    statements: [...baseStatements, ...orderedBlockStatements],
    variants,
    defaults,
    states,
    slots,
  };

  if (!node.isStdlib) {
    validateTemplateContracts(node, resolved, ast, diagnostics);
  }

  visiting.delete(name);
  cache.set(name, resolved);
  return resolved;
}

function collectChainImplements(chain: TemplateNode[]): string[] {
  const seen = new Set<string>();
  for (const tpl of chain) {
    for (const iface of tpl.implements ?? []) {
      seen.add(iface);
    }
  }
  return [...seen];
}

function slotNameMatches(slots: ReadonlyArray<SlotNode>, targetName: string): boolean {
  const clean = targetName.replace(/^@/, '');
  for (const sl of slots) {
    for (const part of sl.target.split(',')) {
      const lead = /^(@?[a-zA-Z_][a-zA-Z0-9_-]*)/.exec(part.trim())?.[1];
      if (lead && lead.replace(/^@/, '') === clean) return true;
    }
  }
  return false;
}

function variantNameMatches(variants: ReadonlyArray<VariantNode>, targetName: string): boolean {
  for (const v of variants) {
    if (v.name === targetName) return true;
    if (v.group && (v.group === targetName || `${v.group}:${v.name}` === targetName)) return true;
  }
  return false;
}

function collectPendingAbstractMembers(
  chain: TemplateNode[],
  resolvedBlocks: ReadonlyMap<string, RuleStatement[]>,
  slots: ReadonlyArray<SlotNode>,
  variants: ReadonlyArray<VariantNode>,
  states: ReadonlyArray<StateNode>
): AbstractMemberDecl[] {
  const required = new Map<string, AbstractMemberDecl>();
  for (const tpl of chain) {
    for (const abs of tpl.abstractMembers ?? []) {
      required.set(`${abs.kind}:${abs.name}`, abs);
    }
  }
  const pending: AbstractMemberDecl[] = [];
  for (const abs of required.values()) {
    const fulfilled =
      (abs.kind === 'block' && resolvedBlocks.has(abs.name)) ||
      (abs.kind === 'slot' && slotNameMatches(slots, abs.name)) ||
      (abs.kind === 'variant' && variantNameMatches(variants, abs.name)) ||
      (abs.kind === 'state' && states.some((s) => s.name === abs.name));
    if (!fulfilled) {
      pending.push(abs);
    }
  }
  return pending;
}

function resolveInterfaceContracts(
  ifaceName: string,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[],
  ownerLoc: AstLocation | undefined,
  visiting: Set<string> = new Set()
): { members: InterfaceMember[]; requirements: InterfaceRequirement[] } | null {
  const ifaces = ast.interfaces ?? {};
  const node = Object.hasOwn(ifaces, ifaceName) ? ifaces[ifaceName] : undefined;
  if (!node) {
    const hint = suggestClosest(ifaceName, ast.interfaceOrder ?? []);
    diagnostics.push({
      level: 'error',
      code: 'SF_UNKNOWN_INTERFACE',
      token: ifaceName,
      suggestion: hint ?? undefined,
      ...(ownerLoc ?? {}),
      message: `Unknown @interface "${ifaceName}".${hint ? ` Did you mean "${hint}"?` : ''}`,
    });
    return null;
  }
  if (visiting.has(ifaceName)) {
    diagnostics.push({
      level: 'error',
      code: 'SF_CIRCULAR_INTERFACE',
      token: ifaceName,
      ...(getAstLocation(node) ?? ownerLoc ?? {}),
      message: `Circular @interface extends chain detected involving "${ifaceName}".`,
    });
    return null;
  }

  visiting.add(ifaceName);
  const memberMap = new Map<string, InterfaceMember>();
  const reqs: InterfaceRequirement[] = [];
  for (const parentName of node.extends ?? []) {
    const parentResolved = resolveInterfaceContracts(
      parentName,
      ast,
      diagnostics,
      getAstLocation(node) ?? ownerLoc,
      visiting
    );
    if (parentResolved) {
      for (const m of parentResolved.members) memberMap.set(`${m.kind}:${m.name}`, m);
      reqs.push(...parentResolved.requirements);
    }
  }
  for (const m of node.members) {
    memberMap.set(`${m.kind}:${m.name}`, m);
  }
  reqs.push(...node.requirements);
  visiting.delete(ifaceName);
  return { members: [...memberMap.values()], requirements: reqs };
}

function statementsHaveFocusVisible(
  statements: ReadonlyArray<RuleStatement>,
  ast: StarfallAST,
  visitedMacros: Set<string> = new Set()
): boolean {
  for (const stmt of statements) {
    if (stmt.kind === 'nested') {
      if (stmt.selector.includes(':focus-visible') || stmt.selector === '@state focus-visible') {
        return true;
      }
      if (statementsHaveFocusVisible(stmt.statements, ast, visitedMacros)) return true;
    } else if (stmt.kind === 'apply') {
      if (stmt.tokens.some((t) => t.includes('focus-visible:'))) return true;
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        if (statementsHaveFocusVisible(ast.macros[stmt.name].statements, ast, visitedMacros)) {
          return true;
        }
      }
    } else if (stmt.kind === 'for' || stmt.kind === 'each') {
      if (statementsHaveFocusVisible(stmt.statements, ast, visitedMacros)) return true;
    }
  }
  return false;
}

function statementsHaveMinWidthZero(
  statements: ReadonlyArray<RuleStatement>,
  ast: StarfallAST,
  visitedMacros: Set<string> = new Set()
): boolean {
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      if (
        stmt.property.trim().toLowerCase() === 'min-width' &&
        /^0(?:px|rem|em|%)?$/i.test(stmt.value.trim())
      ) {
        return true;
      }
    } else if (stmt.kind === 'apply') {
      if (stmt.tokens.some((t) => t === 'min-w:0' || t === 'min-w-0' || t === 'truncate')) {
        return true;
      }
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        if (statementsHaveMinWidthZero(ast.macros[stmt.name].statements, ast, visitedMacros)) {
          return true;
        }
      }
    }
  }
  return false;
}

function validateTemplateContracts(
  node: TemplateNode,
  resolved: ResolvedTemplate,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[]
): void {
  const tplLoc = getAstLocation(node);
  const blockSet = new Set(resolved.blockNames);

  // Always validate referenced `@interface` names (even on abstract templates)
  const resolvedInterfaces: Array<{
    name: string;
    members: InterfaceMember[];
    requirements: InterfaceRequirement[];
  }> = [];
  for (const ifaceName of resolved.implements) {
    const ifaceRes = resolveInterfaceContracts(ifaceName, ast, diagnostics, tplLoc);
    if (ifaceRes) {
      resolvedInterfaces.push({ name: ifaceName, ...ifaceRes });
    }
  }

  // Abstract templates may defer unfulfilled abstract members and interface requirements to concrete subclasses
  if (node.abstract) return;

  for (const abs of resolved.pendingAbstractMembers) {
    const prefix = abs.kind === 'slot' ? `@slot ${abs.name}` : `@${abs.kind} ${abs.name}`;
    diagnostics.push({
      level: 'error',
      code: 'SF_MISSING_ABSTRACT_MEMBER',
      token: abs.name,
      ...(tplLoc ?? {}),
      message: `Concrete template "${node.name}" must implement inherited @abstract member "${prefix}".`,
    });
  }

  for (const iface of resolvedInterfaces) {
    for (const member of iface.members) {
      if (member.optional) continue;
      const satisfied =
        (member.kind === 'block' && blockSet.has(member.name)) ||
        (member.kind === 'slot' && slotNameMatches(resolved.slots, member.name)) ||
        (member.kind === 'variant' && variantNameMatches(resolved.variants, member.name)) ||
        (member.kind === 'state' && resolved.states.some((s) => s.name === member.name));
      if (!satisfied) {
        diagnostics.push({
          level: 'error',
          code: 'SF_MISSING_INTERFACE_MEMBER',
          token: member.name,
          ...(tplLoc ?? {}),
          message: `Template "${node.name}" implements @interface "${iface.name}" but is missing required @${member.kind} "${member.name}".`,
        });
      }
    }

    for (const req of iface.requirements) {
      if (req.kind === 'focus-visible') {
        const hasFocus =
          resolved.states.some((s) => s.name === 'focus' || s.name === 'focus-visible') ||
          statementsHaveFocusVisible(resolved.statements, ast) ||
          resolved.slots.some((sl) => statementsHaveFocusVisible(flattenSlotStatements(sl), ast));
        if (!hasFocus) {
          diagnostics.push({
            level: 'error',
            code: 'SF_MISSING_INTERFACE_MEMBER',
            token: 'focus-visible',
            ...(tplLoc ?? {}),
            message: `Template "${node.name}" implements @interface "${iface.name}" which requires ":focus-visible" handling (add "@state focus", "@state focus-visible", or "&:focus-visible").`,
          });
        }
      } else if (req.kind === 'min-width-zero' && req.targetSlot) {
        const matchingSlot = resolved.slots.find((sl) => slotNameMatches([sl], req.targetSlot!));
        const hasMinW =
          matchingSlot && statementsHaveMinWidthZero(flattenSlotStatements(matchingSlot), ast);
        if (!hasMinW) {
          diagnostics.push({
            level: 'error',
            code: 'SF_MISSING_INTERFACE_MEMBER',
            token: req.targetSlot,
            ...(tplLoc ?? {}),
            message: `Template "${node.name}" implements @interface "${iface.name}" which requires "min-width: 0" on @slot "${req.targetSlot}".`,
          });
        }
      }
    }
  }
}

function bindMacroParams(
  macro: MacroNode,
  rawArgs: string[],
  callerScope: ParamScope,
  diagnostics: StarfallDiagnostic[],
  stmtLoc: AstLocation | undefined,
  knownTokens?: ReadonlySet<string>,
  onDiag?: (msg: string, detail?: ValueDiagnostic) => void
): ParamScope {
  const boundMap = new Map<string, string>();
  const explicitlyProvided = new Set<string>();
  const paramNames = macro.params.map((p) => p.name);

  for (const p of macro.params) {
    if (isUnsafeKey(p.name)) continue;
    boundMap.set(
      p.name,
      p.defaultValue
        ? evaluateValueExpression(p.defaultValue, callerScope, onDiag, new Set(), knownTokens)
        : ''
    );
  }

  let positionalIdx = 0;
  for (const rawArg of rawArgs) {
    const trimmedArg = rawArg.trim();
    if (!trimmedArg) continue;
    const named = parseNamedAssignment(trimmedArg);
    if (named) {
      if (isUnsafeKey(named.name)) continue;
      if (!paramNames.includes(named.name)) {
        const hint = suggestClosest(named.name, paramNames);
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_MACRO_ARGS',
          token: named.name,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Unknown parameter "$${named.name}" in @include ${macro.name}(...).${hint ? ` Did you mean "$${hint}"?` : ''}`,
        });
        continue;
      }
      const interpVal = interpolateParams(named.value, callerScope, onDiag, knownTokens);
      boundMap.set(
        named.name,
        evaluateValueExpression(interpVal, callerScope, onDiag, new Set(), knownTokens)
      );
      explicitlyProvided.add(named.name);
    } else if (macro.params[positionalIdx]) {
      const paramName = macro.params[positionalIdx].name;
      positionalIdx++;
      if (isUnsafeKey(paramName)) continue;
      const interpArg = interpolateParams(trimmedArg, callerScope, onDiag, knownTokens);
      boundMap.set(
        paramName,
        evaluateValueExpression(interpArg, callerScope, onDiag, new Set(), knownTokens)
      );
      explicitlyProvided.add(paramName);
    } else {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_MACRO_ARGS',
        token: macro.name,
        ...(stmtLoc ?? {}),
        message: `Too many arguments passed to @include ${macro.name}(...): expected at most ${macro.params.length}, got ${rawArgs.length}.`,
      });
      break;
    }
  }

  for (const p of macro.params) {
    if (p.defaultValue === '' && !explicitlyProvided.has(p.name)) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_MACRO_ARGS',
        token: p.name,
        ...(stmtLoc ?? {}),
        message: `Missing required parameter "$${p.name}" in @include ${macro.name}(...).`,
      });
    }
  }

  return Object.fromEntries(boundMap);
}

function makeValueDiagHandler(
  diagnostics: StarfallDiagnostic[],
  loc?: AstLocation
): (msg: string, detail?: ValueDiagnostic) => void {
  return (msg, detail) => {
    diagnostics.push({
      level: 'warning',
      code: detail?.code,
      token: detail?.token,
      suggestion: detail?.suggestion,
      ...(loc ?? {}),
      message: msg,
    });
  };
}

const CSS_ANIMATION_KEYWORDS = new Set([
  'none',
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
  'normal',
  'reverse',
  'alternate',
  'alternate-reverse',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
  'infinite',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'linear',
  'step-start',
  'step-end',
]);

function extractAnimationNamesFromValue(rawVal: string): string[] {
  const names: string[] = [];
  for (const part of splitTopLevel(rawVal, ',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    // Split on whitespace outside parentheses
    const tokens: string[] = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (depth === 0 && /\s/.test(ch)) {
        if (cur) tokens.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur) tokens.push(cur);

    for (const tok of tokens) {
      const lower = tok.toLowerCase();
      if (CSS_ANIMATION_KEYWORDS.has(lower)) continue;
      if (tok.includes('(') || tok.startsWith('$') || tok.startsWith('var(')) continue;
      if (/^-?\d+(?:\.\d+)?(?:ms|s)?$/i.test(tok)) continue;
      if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(tok)) {
        names.push(tok);
      }
    }
  }
  return names;
}

function resolveContainerThemeTokens(header: string, palette: Record<string, string>): string {
  if (!header.includes('$')) return header;
  return header.replace(/\$([a-zA-Z_][a-zA-Z0-9_.-]*)/g, (full, key: string) => {
    if (Object.hasOwn(palette, key)) return palette[key];
    const withPrefix = `container.${key}`;
    if (Object.hasOwn(palette, withPrefix)) return palette[withPrefix];
    const shortKey = key.startsWith('container.') ? key.slice('container.'.length) : key;
    const builtInKey = shortKey.startsWith('cq-') ? shortKey : `cq-${shortKey}`;
    if (Object.hasOwn(DEFAULT_CONTAINERS, builtInKey)) return DEFAULT_CONTAINERS[builtInKey];
    return full;
  });
}

interface StatementEmitOptions {
  ast: StarfallAST;
  diagnostics: StarfallDiagnostic[];
  usedKeyframes: Set<string>;
  referencedAnimationNames?: Map<string, AstLocation | undefined>;
  palettes?: { light: Record<string, string>; dark: Record<string, string> };
  resolvedCache: Map<string, ResolvedTemplate>;
  attribute: string;
  autoMotionReduce: boolean;
  rtlSelector: 'dir-pseudo' | 'attr' | 'both';
  activeMacros: Set<string>;
  activeTemplates: Set<string>;
  inMotionReduce: boolean;
  loopBudget: { remaining: number };
}

function expandStatementsInto(
  selector: string,
  statements: RuleStatement[],
  params: ParamScope,
  emitOpts: StatementEmitOptions,
  indent: string,
  decls: EmittedDecl[],
  subRules: EmittedRuleChunk[],
  knownTokens?: ReadonlySet<string>,
  hasExplicitMotionReduceRef: { value: boolean } = { value: false }
): void {
  const {
    ast,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames,
    palettes,
    resolvedCache,
    attribute,
    autoMotionReduce,
    rtlSelector,
    activeMacros,
    activeTemplates,
    inMotionReduce,
    loopBudget,
  } = emitOpts;

  if (statementsHaveExplicitMotionReduce(statements)) {
    hasExplicitMotionReduceRef.value = true;
  }

  for (const stmt of statements) {
    if (stmt.kind === 'parent' || stmt.kind === 'contrast-bg') continue;
    const stmtLoc = getAstLocation(stmt);
    const diagHandler = makeValueDiagHandler(diagnostics, stmtLoc);

    if (stmt.kind === 'declaration') {
      const prop = interpolateParams(stmt.property, params, diagHandler, knownTokens);
      const interpolatedVal = interpolateParams(stmt.value, params, diagHandler, knownTokens);
      const evaluated = evaluateValueExpression(
        interpolatedVal,
        params,
        diagHandler,
        new Set(),
        knownTokens
      );
      const lowerProp = prop.trim().toLowerCase();
      if (lowerProp === 'animation' || lowerProp === 'animation-name') {
        for (const animName of extractAnimationNamesFromValue(evaluated)) {
          usedKeyframes.add(animName);
          if (referencedAnimationNames && !referencedAnimationNames.has(animName)) {
            referencedAnimationNames.set(animName, stmtLoc);
          }
        }
      }
      decls.push({ css: `${prop}: ${evaluated};`, loc: stmtLoc, name: prop });
      continue;
    }

    if (stmt.kind === 'apply') {
      for (const rawTok of stmt.tokens) {
        const tok = interpolateParams(rawTok, params, diagHandler, knownTokens);
        if (tok === 'group' || tok === 'peer' || /^@[a-zA-Z][a-zA-Z0-9_-]*$/.test(tok)) continue;
        const util = resolveUtilityToken(tok);
        if (!util) {
          const hint = suggestUtilityFix(tok) ?? suggestClosest(tok, KNOWN_UTILITY_EXAMPLES);
          diagnostics.push({
            level: 'warning',
            code: 'SF_UNKNOWN_UTILITY',
            token: tok,
            suggestion: hint ?? undefined,
            ...(stmtLoc ?? {}),
            message: `Unknown utility token "${tok}" in @apply.${hint ? ` Did you mean "${hint}"?` : ''}`,
          });
          continue;
        }

        if (util.keyframeName) {
          usedKeyframes.add(util.keyframeName);
        }

        const effectiveSel = selector || ':root';
        if (
          !util.pseudoSuffix &&
          !util.mediaQuery &&
          !util.containerQuery &&
          !util.themeScope &&
          !util.dirScope &&
          !util.groupState &&
          !util.peerState
        ) {
          if (tok === 'middle' && !decls.some((d) => d.css.startsWith('display:'))) {
            decls.push({ css: 'display: flex;', loc: stmtLoc, name: tok });
          }
          for (const [p, v] of util.declarations) {
            // Preserve inline-flex / inline-grid when combining `@apply inline-row middle`
            if (
              p === 'display' &&
              v === 'flex' &&
              decls.some((d) => d.css.startsWith('display: inline-'))
            ) {
              continue;
            }
            decls.push({ css: `${p}: ${v};`, loc: stmtLoc, name: tok });
          }
          for (const extraCss of formatExtraUtilityRules(effectiveSel, util, indent)) {
            subRules.push({ css: extraCss, loc: stmtLoc, name: tok });
          }
        } else {
          const formatted = formatSingleResolvedUtility(
            attribute,
            effectiveSel,
            tok,
            util,
            indent,
            rtlSelector,
            autoMotionReduce && !inMotionReduce
          );
          if (formatted) subRules.push({ css: formatted, loc: stmtLoc, name: tok });
        }
      }
      continue;
    }

    if (stmt.kind === 'use') {
      const targetName = interpolateParams(stmt.name, params, diagHandler, knownTokens).trim();
      const targetNode = Object.hasOwn(ast.templates, targetName)
        ? ast.templates[targetName]
        : undefined;
      if (!targetNode) {
        // Unified @use fallback: allow `@use <macro>;` / `@use <macro>(args);` to expand a declared @macro
        const macroFallback = Object.hasOwn(ast.macros, targetName)
          ? ast.macros[targetName]
          : undefined;
        if (macroFallback) {
          if (activeMacros.has(targetName)) {
            diagnostics.push({
              level: 'error',
              code: 'SF_CIRCULAR_MACRO',
              token: targetName,
              ...(stmtLoc ?? {}),
              message: `Circular @use / @macro inclusion detected involving "${targetName}".`,
            });
            continue;
          }
          const macroScope = bindMacroParams(
            macroFallback,
            stmt.args ?? [],
            params,
            diagnostics,
            stmtLoc,
            knownTokens,
            diagHandler
          );
          const macroKnown = knownTokens
            ? new Set([...knownTokens, ...Object.keys(macroScope)])
            : undefined;
          activeMacros.add(targetName);
          expandStatementsInto(
            selector,
            macroFallback.statements,
            macroScope,
            emitOpts,
            indent,
            decls,
            subRules,
            macroKnown,
            hasExplicitMotionReduceRef
          );
          activeMacros.delete(targetName);
          continue;
        }
        const hint = suggestClosest(targetName, [...ast.templateOrder, ...Object.keys(ast.macros)]);
        diagnostics.push({
          level: 'error',
          code: 'SF_UNKNOWN_TEMPLATE',
          token: targetName,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Nested @use references unknown template "${targetName}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
      if (activeTemplates.has(targetName)) {
        diagnostics.push({
          level: 'error',
          code: 'SF_CIRCULAR_INHERITANCE',
          token: targetName,
          ...(stmtLoc ?? {}),
          message: `Circular @use reference detected involving template "${targetName}".`,
        });
        continue;
      }

      const resolvedTarget = resolveTemplateGraph(
        targetName,
        ast,
        resolvedCache,
        new Set(activeTemplates),
        diagnostics
      );
      if (!resolvedTarget) continue;

      let effectiveParams: ParamScope = resolvedTarget.params;
      let effectiveVars: Record<string, string> = resolvedTarget.vars;
      if (stmt.args && stmt.args.length > 0) {
        const interpArgs = stmt.args
          .map((a) => interpolateParams(a, params, diagHandler, knownTokens))
          .join(', ');
        const { paramOverrides, varOverrides } = parseTemplateCallOverrides(
          interpArgs,
          resolvedTarget
        );
        effectiveParams = { ...resolvedTarget.params, ...paramOverrides };
        effectiveVars = { ...resolvedTarget.vars, ...varOverrides };
      }

      const targetKnownTokens = knownTokens
        ? new Set([...knownTokens, ...Object.keys(effectiveVars), ...Object.keys(effectiveParams)])
        : undefined;

      for (const [vk, vv] of Object.entries(effectiveVars)) {
        if (vv.trim().length > 0) {
          decls.push({
            css: `${tokenToCssVarName(vk)}: ${evaluateValueExpression(
              vv,
              effectiveParams,
              diagHandler,
              new Set(),
              targetKnownTokens
            )};`,
            loc: stmtLoc,
            name: `$${vk}`,
          });
        }
      }

      const defaultVariantNodes = resolvedTarget.defaults
        .map((defTok) => findMatchingVariant(defTok, resolvedTarget.variants))
        .filter((v): v is VariantNode => Boolean(v));
      const targetStatements =
        defaultVariantNodes.length > 0
          ? [...resolvedTarget.statements, ...defaultVariantNodes.flatMap((v) => v.statements)]
          : resolvedTarget.statements;

      activeTemplates.add(targetName);
      expandStatementsInto(
        selector,
        targetStatements,
        effectiveParams,
        emitOpts,
        indent,
        decls,
        subRules,
        targetKnownTokens,
        hasExplicitMotionReduceRef
      );
      for (const st of resolvedTarget.states) {
        const stateSel = appendSelectorSuffix(
          selector || ':root',
          resolveStateSelector(st.name) ?? `:${st.name}`
        );
        subRules.push(
          ...emitStatementsForSelector(
            stateSel,
            st.statements,
            effectiveParams,
            emitOpts,
            indent,
            [],
            targetKnownTokens,
            stmtLoc
          )
        );
      }
      activeTemplates.delete(targetName);
      continue;
    }

    if (stmt.kind === 'include') {
      const macroName = interpolateParams(stmt.name, params, diagHandler, knownTokens).trim();
      const macro = Object.hasOwn(ast.macros, macroName) ? ast.macros[macroName] : undefined;
      if (!macro) {
        const hint = suggestClosest(macroName, Object.keys(ast.macros));
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_MACRO',
          token: macroName,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Included macro "${macroName}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
      if (activeMacros.has(macroName)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_CIRCULAR_MACRO',
          token: macroName,
          ...(stmtLoc ?? {}),
          message: `Circular @macro inclusion detected involving "${macroName}".`,
        });
        continue;
      }
      const macroScope = bindMacroParams(
        macro,
        stmt.args,
        params,
        diagnostics,
        stmtLoc,
        knownTokens,
        diagHandler
      );
      const macroKnownTokens = knownTokens
        ? new Set([...knownTokens, ...Object.keys(macroScope)])
        : undefined;
      activeMacros.add(macroName);
      if (statementsHaveExplicitMotionReduce(macro.statements)) {
        hasExplicitMotionReduceRef.value = true;
      }
      // Expand base declarations inline into caller's rule and nested `&:hover`/`@state` into `subRules` (#117)
      expandStatementsInto(
        selector,
        macro.statements,
        macroScope,
        emitOpts,
        indent,
        decls,
        subRules,
        macroKnownTokens,
        hasExplicitMotionReduceRef
      );
      activeMacros.delete(macroName);
      continue;
    }

    if (stmt.kind === 'for') {
      const resolveBound = (raw: string): string => {
        const interp = interpolateParams(raw, params, diagHandler, knownTokens).trim();
        if (interp.startsWith('$')) {
          const key = interp.slice(1);
          if (Object.hasOwn(params, key)) return params[key];
        }
        return interp;
      };
      const fromResolved = resolveBound(stmt.from);
      const toResolved = resolveBound(stmt.to);
      const stepResolved = stmt.step ? resolveBound(stmt.step) : undefined;
      const hadDynamicBound =
        stmt.from.includes('$') || stmt.to.includes('$') || Boolean(stmt.step?.includes('$'));

      const bounds = evaluateForLoopBounds(fromResolved, toResolved, stmt.inclusive, stepResolved);
      if ('error' in bounds) {
        // Avoid duplicating parse-time error for static literal bounds
        if (hadDynamicBound) {
          diagnostics.push({
            level: 'error',
            code: 'SF_INVALID_LOOP',
            token: `@for $${stmt.variable}`,
            ...(stmtLoc ?? {}),
            message: bounds.error,
          });
        }
        continue;
      }

      if (bounds.values.length > loopBudget.remaining) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_LOOP',
          token: `@for $${stmt.variable}`,
          ...(stmtLoc ?? {}),
          message: `Cumulative loop expansion exceeds safe compile-time limit.`,
        });
        continue;
      }

      for (const iterVal of bounds.values) {
        loopBudget.remaining--;
        const iterParams: ParamScope = { ...params, [stmt.variable]: String(iterVal) };
        const iterKnown = knownTokens ? new Set([...knownTokens, stmt.variable]) : undefined;
        expandStatementsInto(
          selector,
          stmt.statements,
          iterParams,
          emitOpts,
          indent,
          decls,
          subRules,
          iterKnown,
          hasExplicitMotionReduceRef
        );
      }
      continue;
    }

    if (stmt.kind === 'each') {
      if (stmt.values.length > MAX_LOOP_ITERATIONS) {
        continue;
      }
      if (stmt.values.length > loopBudget.remaining) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_LOOP',
          token: `@each $${stmt.variable}`,
          ...(stmtLoc ?? {}),
          message: `Cumulative loop expansion exceeds safe compile-time limit.`,
        });
        continue;
      }
      for (const rawItem of stmt.values) {
        loopBudget.remaining--;
        const resolvedItem = interpolateParams(rawItem, params, diagHandler, knownTokens);
        const iterParams: ParamScope = { ...params, [stmt.variable]: resolvedItem };
        const iterKnown = knownTokens ? new Set([...knownTokens, stmt.variable]) : undefined;
        expandStatementsInto(
          selector,
          stmt.statements,
          iterParams,
          emitOpts,
          indent,
          decls,
          subRules,
          iterKnown,
          hasExplicitMotionReduceRef
        );
      }
      continue;
    }

    if (stmt.kind === 'nested') {
      let nestedSel = interpolateParams(stmt.selector, params, diagHandler, knownTokens).trim();
      if (nestedSel.startsWith('@container') && palettes) {
        nestedSel = resolveContainerThemeTokens(nestedSel, palettes.light);
      }
      if (nestedSel.startsWith('@state ')) {
        const stateName = nestedSel.slice('@state '.length).trim();
        const stateSuffix = resolveStateSelector(stateName) ?? `:${stateName}`;
        const stateSel = appendSelectorSuffix(selector || ':root', stateSuffix);
        const inner = emitStatementsForSelector(
          stateSel,
          stmt.statements,
          params,
          emitOpts,
          indent,
          [],
          knownTokens,
          stmtLoc
        );
        subRules.push(...inner);
      } else if (nestedSel === '@rtl' || nestedSel === '@ltr') {
        const dir = nestedSel.slice(1) as 'rtl' | 'ltr';
        const dirSelector = applyDirScopeSelector(selector || ':root', dir, rtlSelector);
        const inner = emitStatementsForSelector(
          dirSelector,
          stmt.statements,
          params,
          emitOpts,
          indent,
          [],
          knownTokens,
          stmtLoc
        );
        subRules.push(...inner);
      } else if (
        nestedSel.startsWith('@media') ||
        nestedSel.startsWith('@supports') ||
        nestedSel.startsWith('@container') ||
        nestedSel.startsWith('@starting-style')
      ) {
        const childOpts: StatementEmitOptions = nestedSel.includes('prefers-reduced-motion: reduce')
          ? { ...emitOpts, inMotionReduce: true }
          : emitOpts;
        const inner = emitStatementsForSelector(
          selector,
          stmt.statements,
          params,
          childOpts,
          `${indent}  `,
          [],
          knownTokens,
          stmtLoc
        );
        if (inner.length > 0) {
          subRules.push(wrapChunksInAtRule(nestedSel, inner, indent, stmtLoc));
        }
      } else {
        const combinedSelector = combineNestedSelector(selector, nestedSel);
        const inner = emitStatementsForSelector(
          combinedSelector,
          stmt.statements,
          params,
          emitOpts,
          indent,
          [],
          knownTokens,
          stmtLoc
        );
        subRules.push(...inner);
      }
    }
  }
}

function emitStatementsForSelector(
  selector: string,
  statements: RuleStatement[],
  params: ParamScope,
  emitOpts: StatementEmitOptions,
  indent: string = '',
  initialDecls: EmittedDecl[] = [],
  knownTokens?: ReadonlySet<string>,
  ownerLoc?: AstLocation,
  ownerName?: string
): EmittedRuleChunk[] {
  const decls: EmittedDecl[] = [...initialDecls];
  const subRules: EmittedRuleChunk[] = [];
  const hasExplicitMotionReduceRef = { value: false };

  expandStatementsInto(
    selector,
    statements,
    params,
    emitOpts,
    indent,
    decls,
    subRules,
    knownTokens,
    hasExplicitMotionReduceRef
  );

  const output: EmittedRuleChunk[] = [];
  if (decls.length > 0) {
    const targetSel = selector || ':root';
    output.push(buildRuleChunkFromDecls(targetSel, decls, indent, ownerLoc, ownerName));

    if (
      emitOpts.autoMotionReduce &&
      !emitOpts.inMotionReduce &&
      !hasExplicitMotionReduceRef.value &&
      hasMotionDeclaration(decls)
    ) {
      const hasAnimTimeline = decls.some((d) =>
        d.css.trim().toLowerCase().startsWith('animation-timeline:')
      );
      const innerMotion = buildRuleChunkFromDecls(
        targetSel,
        [
          { css: 'transition: none;', loc: ownerLoc },
          { css: 'animation: none;', loc: ownerLoc },
          ...(hasAnimTimeline ? [{ css: 'animation-timeline: auto;', loc: ownerLoc }] : []),
        ],
        `${indent}  `,
        ownerLoc
      );
      output.push(
        wrapChunksInAtRule(
          '@media (prefers-reduced-motion: reduce)',
          [innerMotion],
          indent,
          ownerLoc
        )
      );
    }
  }
  output.push(...subRules);
  return output;
}

const SEMANTIC_SLOT_ATTR_TAGS = new Set([
  'header',
  'footer',
  'nav',
  'main',
  'aside',
  'figure',
  'caption',
]);

const PARAM_TEMPLATE_CALL_RE = /^([a-zA-Z_][a-zA-Z0-9_-]*)\(([\s\S]*)\)$/;

function parseTemplateCallOverrides(
  rawArgsStr: string,
  baseTpl: ResolvedTemplate
): { paramOverrides: Record<string, string>; varOverrides: Record<string, string> } {
  const rawArgs = splitTopLevel(rawArgsStr, ',').filter(Boolean);
  const paramMap = new Map<string, string>();
  const varMap = new Map<string, string>();

  rawArgs.forEach((arg, idx) => {
    const trimmedArg = arg.trim();
    const kv = trimmedArg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_.-]*)[ \t]*(?::|=)[ \t]*(\S[\s\S]*)$/);
    if (kv) {
      const key = kv[1].replace(/^\$/, '').trim();
      if (isUnsafeKey(key)) return;
      const val = kv[2].trim();
      const hasVar = Object.hasOwn(baseTpl.vars, key);
      if (hasVar && !Object.hasOwn(baseTpl.params, key)) {
        varMap.set(key, val);
      } else {
        paramMap.set(key, val);
        if (hasVar) varMap.set(key, val);
      }
    } else if (baseTpl.paramOrder[idx]) {
      const paramKey = baseTpl.paramOrder[idx];
      if (!isUnsafeKey(paramKey)) {
        paramMap.set(paramKey, trimmedArg);
      }
    }
  });

  return {
    paramOverrides: Object.fromEntries(paramMap),
    varOverrides: Object.fromEntries(varMap),
  };
}

function expandSlotSelector(rawTarget: string, attribute: string = 'data-sf'): string {
  const parts = rawTarget
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const part of parts) {
    // Parse leading `@slotName` or `tagOrSlotName` plus any trailing pseudo/attribute/combinator suffix
    // e.g. `nav-item:hover`, `tab[aria-selected="true"]`, `tr:hover td`, `summary::-webkit-details-marker`
    const leadMatch = part.match(/^(@?[a-zA-Z][a-zA-Z0-9_-]*)([\s\S]*)$/);
    if (!leadMatch) {
      expanded.push(part);
      continue;
    }

    const [, rawName, suffix] = leadMatch;
    if (rawName.startsWith('@')) {
      const cleanName = rawName.slice(1);
      expanded.push(`${attrTokenSelector(attribute, `@${cleanName}`)}${suffix}`);
      expanded.push(`[data-sf-slot="${cleanName}"]${suffix}`);
      continue;
    }

    if (STANDARD_HTML_TAGS.has(rawName)) {
      expanded.push(`${rawName}${suffix}`);
      expanded.push(`${attrTokenSelector(attribute, `@${rawName}`)}${suffix}`);
      if (SEMANTIC_SLOT_ATTR_TAGS.has(rawName)) {
        expanded.push(`[data-sf-slot="${rawName}"]${suffix}`);
      }
    } else {
      expanded.push(`${attrTokenSelector(attribute, `@${rawName}`)}${suffix}`);
      expanded.push(`[data-sf-slot="${rawName}"]${suffix}`);
    }
  }

  return expanded.join(', ');
}

function formatExtraUtilityRules(
  baseSel: string,
  util: Pick<
    ReturnType<typeof resolveUtilityToken> & object,
    'extraHoverDeclarations' | 'extraActiveDeclarations' | 'extraSelectorRules'
  >,
  indent: string
): string[] {
  const blocks: string[] = [];
  const pushRule = (suffix: string, declarations: Array<[string, string]>) => {
    const lines = declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${appendSelectorSuffix(baseSel, suffix)} {\n${lines}\n${indent}}`);
  };
  if (util.extraHoverDeclarations) pushRule(':hover', util.extraHoverDeclarations);
  if (util.extraActiveDeclarations) pushRule(':active', util.extraActiveDeclarations);
  if (util.extraSelectorRules) {
    for (const sub of util.extraSelectorRules) {
      pushRule(sub.suffix, sub.declarations);
    }
  }
  return blocks;
}

function formatSingleResolvedUtility(
  attribute: string,
  baseSel: string,
  rawToken: string,
  util: ReturnType<typeof resolveUtilityToken> & object,
  outerIndent: string = '',
  rtlSelector: 'dir-pseudo' | 'attr' | 'both' = 'both',
  autoMotionReduce: boolean = false
): string {
  const pseudoSel = util.pseudoSuffix ? appendSelectorSuffix(baseSel, util.pseudoSuffix) : baseSel;
  let fullSel =
    util.themeScope === 'dark'
      ? prefixSelectorBranches(pseudoSel, ':where([data-theme="dark"], .dark) ')
      : util.themeScope === 'light'
        ? prefixSelectorBranches(pseudoSel, ':where([data-theme="light"], .light) ')
        : pseudoSel;

  if (util.dirScope) {
    fullSel = applyDirScopeSelector(fullSel, util.dirScope, rtlSelector);
  }

  if (util.groupState) {
    fullSel = prefixSelectorBranches(fullSel, `:where([${attribute}~="group"]${util.groupState}) `);
  }
  if (util.peerState) {
    fullSel = prefixSelectorBranches(fullSel, `:where([${attribute}~="peer"]${util.peerState}) ~ `);
  }

  const wrappers: string[] = [];
  if (util.mediaQuery) wrappers.push(`@media ${util.mediaQuery}`);
  if (util.containerQuery) wrappers.push(`@container ${util.containerQuery}`);

  const indent = `${outerIndent}${'  '.repeat(wrappers.length)}`;
  const blocks: string[] = [];

  if (
    rawToken === 'middle' &&
    !util.pseudoSuffix &&
    !util.groupState &&
    !util.peerState &&
    !util.themeScope &&
    !util.dirScope
  ) {
    blocks.push(`${indent}:where(${baseSel}) {\n${indent}  display: flex;\n${indent}}`);
  }

  const isHoverMotion =
    (util.pseudoSuffix || util.groupState || util.peerState) &&
    (rawToken.endsWith(':lift') || rawToken.endsWith(':press'));

  if (isHoverMotion) {
    blocks.push(
      `${indent}:where(${baseSel}) {\n${indent}  transition: transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out);\n${indent}}`
    );
  }

  if (util.declarations.length > 0) {
    const lines = util.declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${fullSel} {\n${lines}\n${indent}}`);
  }

  blocks.push(...formatExtraUtilityRules(fullSel, util, indent));

  const declStrings = util.declarations.map(([p, v]) => `${p}: ${v};`);
  const alreadyMotionReduce = Boolean(util.mediaQuery?.includes('prefers-reduced-motion: reduce'));
  if (
    autoMotionReduce &&
    !alreadyMotionReduce &&
    (isHoverMotion || hasMotionDeclaration(declStrings))
  ) {
    const motionTarget = isHoverMotion ? baseSel : fullSel;
    blocks.push(
      [
        `${indent}@media (prefers-reduced-motion: reduce) {`,
        `${indent}  ${motionTarget} {`,
        `${indent}    transition: none;`,
        `${indent}    animation: none;`,
        `${indent}  }`,
        `${indent}}`,
      ].join('\n')
    );
  }

  let combined = blocks.join('\n');
  for (let i = wrappers.length - 1; i >= 0; i--) {
    const wrapIndent = `${outerIndent}${'  '.repeat(i)}`;
    combined = `${wrapIndent}${wrappers[i]} {\n${combined}\n${wrapIndent}}`;
  }
  return combined;
}

const UTILITY_SHORTHAND_PROPS = new Set([
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'padding',
  'margin',
  'inset',
  'overflow',
  'gap',
  'background',
  'outline',
]);

type EmittedUtilityRule = {
  layer: 'utilities' | 'states' | 'overrides';
  css: string;
  cascadeOrder: number;
  keyframeNames?: string[];
};

function computeUtilityCascadeOrder(
  util: NonNullable<ReturnType<typeof resolveUtilityToken>>
): number {
  const scopedOffset =
    util.mediaQuery || util.containerQuery || util.themeScope || util.dirScope ? 3 : 0;
  if (util.declarations.length > 1) return scopedOffset;
  if (util.declarations.length === 1 && UTILITY_SHORTHAND_PROPS.has(util.declarations[0][0])) {
    return scopedOffset + 1;
  }
  return scopedOffset + 2;
}

const UTILITY_RULE_CACHE = new Map<string, EmittedUtilityRule | null>();
const MAX_UTILITY_CACHE_SIZE = 2048;

function emitUtilityRuleUncached(
  attribute: string,
  rawToken: string,
  rtlSelector: 'dir-pseudo' | 'attr' | 'both' = 'both',
  autoMotionReduce: boolean = false
): EmittedUtilityRule | null {
  if (rawToken === 'group' || rawToken === 'peer') return null;

  // Support grouped modifier tokens directly in HTML attributes, e.g. `hover:(lift ring:accent)` or `@md:(row between pad:8)`
  if (isGroupedModifierToken(rawToken)) {
    const subTokens = expandGroupedTokens(rawToken);
    if (subTokens.length === 0) return null;

    const baseSel = attrTokenSelector(attribute, rawToken);
    const cssChunks: string[] = [];
    const keyframes: string[] = [];
    let layerRank = 0; // 0 = utilities, 1 = states, 2 = overrides
    let cascadeOrder = 2;

    for (const subTok of subTokens) {
      const subUtil = resolveUtilityToken(subTok);
      if (!subUtil) continue;
      cssChunks.push(
        formatSingleResolvedUtility(
          attribute,
          baseSel,
          subTok,
          subUtil,
          '',
          rtlSelector,
          autoMotionReduce
        )
      );
      if (subUtil.keyframeName && !keyframes.includes(subUtil.keyframeName)) {
        keyframes.push(subUtil.keyframeName);
      }
      if (subUtil.layer === 'overrides') layerRank = 2;
      else if (subUtil.layer === 'states' && layerRank < 1) layerRank = 1;
      const subOrder = computeUtilityCascadeOrder(subUtil);
      if (subOrder > cascadeOrder) cascadeOrder = subOrder;
    }

    if (cssChunks.length === 0) return null;
    const layer = layerRank === 2 ? 'overrides' : layerRank === 1 ? 'states' : 'utilities';
    return {
      layer,
      css: cssChunks.join('\n'),
      cascadeOrder,
      keyframeNames: keyframes.length > 0 ? keyframes : undefined,
    };
  }

  const util = resolveUtilityToken(rawToken);
  if (!util) return null;

  const baseSel = attrTokenSelector(attribute, rawToken);
  const css = formatSingleResolvedUtility(
    attribute,
    baseSel,
    rawToken,
    util,
    '',
    rtlSelector,
    autoMotionReduce
  );

  return {
    layer: util.layer,
    css,
    cascadeOrder: computeUtilityCascadeOrder(util),
    keyframeNames: util.keyframeName ? [util.keyframeName] : undefined,
  };
}

function emitUtilityRule(
  attribute: string,
  rawToken: string,
  rtlSelector: 'dir-pseudo' | 'attr' | 'both' = 'both',
  autoMotionReduce: boolean = false
): EmittedUtilityRule | null {
  const cacheable =
    attribute === 'data-sf' &&
    rtlSelector === 'both' &&
    !autoMotionReduce &&
    !rawToken.startsWith('$') &&
    !rawToken.startsWith('--');
  if (cacheable && UTILITY_RULE_CACHE.has(rawToken)) {
    return UTILITY_RULE_CACHE.get(rawToken)!;
  }
  const computed = emitUtilityRuleUncached(attribute, rawToken, rtlSelector, autoMotionReduce);
  if (cacheable) {
    if (UTILITY_RULE_CACHE.size >= MAX_UTILITY_CACHE_SIZE) {
      UTILITY_RULE_CACHE.clear();
    }
    UTILITY_RULE_CACHE.set(rawToken, computed);
  }
  return computed;
}

function evaluateRawCssBody(
  body: string,
  knownTokens: ReadonlySet<string>,
  diagnostics: StarfallDiagnostic[],
  indent: string = '  '
): string {
  const items = splitBlockItems(body, 1);
  const lines: string[] = [];
  for (const item of items) {
    if (item.type === 'statement') {
      const colonIdx = item.header.indexOf(':');
      if (colonIdx > 0 && (item.header.includes('$') || item.header.includes('|'))) {
        const prop = item.header.slice(0, colonIdx).trim();
        const rawVal = item.header.slice(colonIdx + 1).trim();
        const evaluated = evaluateValueExpression(
          rawVal,
          {},
          makeValueDiagHandler(diagnostics),
          new Set(),
          knownTokens
        );
        lines.push(`${indent}${prop}: ${evaluated};`);
      } else {
        lines.push(`${indent}${item.header};`);
      }
    } else {
      const inner = evaluateRawCssBody(item.body ?? '', knownTokens, diagnostics, `${indent}  `);
      lines.push(`${indent}${item.header} {\n${inner}\n${indent}}`);
    }
  }
  return lines.join('\n');
}

function evaluateRawCssChunk(
  chunk: string,
  knownTokens: ReadonlySet<string>,
  diagnostics: StarfallDiagnostic[]
): string {
  if (!chunk.includes('$') && !chunk.includes('|')) {
    return chunk;
  }
  const top = splitBlockItems(chunk, 1);
  if (top.length !== 1 || top[0].type !== 'block') {
    return chunk;
  }
  const inner = evaluateRawCssBody(top[0].body ?? '', knownTokens, diagnostics, '  ');
  return `${top[0].header} {\n${inner}\n}`;
}

function collectBaseKnownTokens(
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

function collectNestedUsesFromStatements(
  statements: RuleStatement[],
  ast: StarfallAST,
  outTemplates: Set<string>,
  visitedMacros: Set<string>
): void {
  for (const stmt of statements) {
    if (stmt.kind === 'use') {
      outTemplates.add(stmt.name);
    } else if (stmt.kind === 'nested' || stmt.kind === 'for' || stmt.kind === 'each') {
      collectNestedUsesFromStatements(stmt.statements, ast, outTemplates, visitedMacros);
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        collectNestedUsesFromStatements(
          ast.macros[stmt.name].statements,
          ast,
          outTemplates,
          visitedMacros
        );
      }
    }
  }
}

/**
 * Computes the transitive closure of reachable templates starting from `seedNames`
 * across `extends`, top-level `@use`, nested `@use` (inside nested rules, slots,
 * variants, states, blocks, loops, and macros).
 */
export function collectReachableTemplates(
  ast: StarfallAST,
  seedNames: Iterable<string>
): Set<string> {
  const reachable = new Set<string>();
  const queue: string[] = [];

  const enqueue = (name: string) => {
    if (!reachable.has(name) && Object.hasOwn(ast.templates, name)) {
      reachable.add(name);
      queue.push(name);
    }
  };

  for (const seed of seedNames) {
    enqueue(seed);
  }

  while (queue.length > 0) {
    const name = queue.shift()!;
    const tpl = ast.templates[name];
    if (!tpl) continue;

    if (tpl.extends) enqueue(tpl.extends);
    for (const u of tpl.uses) enqueue(u);

    const directNested = new Set<string>();
    const visitedMacros = new Set<string>();
    collectNestedUsesFromStatements(tpl.baseStatements, ast, directNested, visitedMacros);
    for (const bName of tpl.blockOrder) {
      const blk = Object.hasOwn(tpl.blocks, bName) ? tpl.blocks[bName] : undefined;
      if (blk) collectNestedUsesFromStatements(blk.statements, ast, directNested, visitedMacros);
    }
    for (const v of tpl.variants) {
      collectNestedUsesFromStatements(v.statements, ast, directNested, visitedMacros);
      for (const sl of v.slots ?? []) {
        collectNestedUsesFromStatements(
          flattenSlotStatements(sl),
          ast,
          directNested,
          visitedMacros
        );
      }
    }
    for (const st of tpl.states) {
      collectNestedUsesFromStatements(st.statements, ast, directNested, visitedMacros);
      for (const sl of st.slots ?? []) {
        collectNestedUsesFromStatements(
          flattenSlotStatements(sl),
          ast,
          directNested,
          visitedMacros
        );
      }
    }
    for (const sl of tpl.slots) {
      collectNestedUsesFromStatements(flattenSlotStatements(sl), ast, directNested, visitedMacros);
    }

    for (const dep of directNested) {
      enqueue(dep);
    }
  }

  return reachable;
}

const SF_VAR_REF_RE = /--sf-[a-zA-Z0-9_-]+/g;

function collectReachableThemeVars(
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

interface TemplateEmissionContext {
  ast: StarfallAST;
  attribute: string;
  baseKnownTokens: ReadonlySet<string>;
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  };
  resolvedCache: Map<string, ResolvedTemplate>;
  autoMotionReduce: boolean;
  rtlSelector: 'dir-pseudo' | 'attr' | 'both';
  diagnostics: StarfallDiagnostic[];
  usedKeyframes: Set<string>;
  referencedAnimationNames: Map<string, AstLocation | undefined>;
  contrastThemes?: Record<string, Record<string, string>>;
  templateChunks: EmittedRuleChunk[];
  slotChunks: EmittedRuleChunk[];
  variantChunks: EmittedRuleChunk[];
}

function collectTopLevelColorBgProps(statements: RuleStatement[]): {
  hasBg: boolean;
  hasColor: boolean;
} {
  let hasBg = false;
  let hasColor = false;
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      const prop = stmt.property.toLowerCase();
      if (prop === 'background' || prop === 'background-color') hasBg = true;
      else if (prop === 'color') hasColor = true;
    } else if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        const util = resolveUtilityToken(tok);
        if (
          !util ||
          util.pseudoSuffix ||
          util.mediaQuery ||
          util.containerQuery ||
          util.themeScope
        ) {
          continue;
        }
        for (const [p] of util.declarations) {
          if (p === 'background' || p === 'background-color') hasBg = true;
          else if (p === 'color') hasColor = true;
        }
      }
    }
  }
  return { hasBg, hasColor };
}

function variantHandlesState(variant: VariantNode, stateName: string): boolean {
  const resolvedSel = resolveStateSelector(stateName);
  const needles = [
    `:${stateName}`,
    `aria-${stateName}`,
    `data-${stateName}`,
    `data-state="${stateName}"`,
  ];
  if (resolvedSel) needles.push(resolvedSel);
  for (const stmt of variant.statements) {
    if (stmt.kind === 'nested' && needles.some((needle) => stmt.selector.includes(needle))) {
      return true;
    }
  }
  return false;
}

function detectVariantStateMasking(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib || tpl.variants.length === 0 || resolved.states.length === 0) return;

  const pairedContrastStates = resolved.states.filter((st) => {
    const props = collectTopLevelColorBgProps(st.statements);
    return props.hasBg && props.hasColor;
  });
  if (pairedContrastStates.length === 0) return;

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  for (const variant of resolved.variants) {
    if (!ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    const varProps = collectTopLevelColorBgProps(variant.statements);
    if (!varProps.hasBg && !varProps.hasColor) continue;

    for (const st of pairedContrastStates) {
      if (variantHandlesState(variant, st.name)) continue;
      const isSplit = varProps.hasBg !== varProps.hasColor;
      const overriddenProp = varProps.hasBg ? 'background' : 'color';
      const stateSelector = resolveStateSelector(st.name) ?? `:${st.name}`;
      const loc = getAstLocation(variant) ?? getAstLocation(tpl);
      diagnostics.push({
        level: 'warning',
        code: 'SF_VARIANT_MASKS_STATE',
        token: variant.name,
        ...(loc ?? {}),
        message: isSplit
          ? `Variant "@variant ${variant.name}" on "${tpl.name}" sets "${overriddenProp}" in @layer sf.variants without handling "@state ${st.name}" (emitted in @layer sf.templates), splitting its color/background contrast pair and risking unreadable text. Define "&${stateSelector} { ... }" inside "@variant ${variant.name}" or use "${st.name}:..." utilities in @layer sf.states.`
          : `Variant "@variant ${variant.name}" on "${tpl.name}" overrides background and color in @layer sf.variants without handling "@state ${st.name}" (emitted in @layer sf.templates). Define "&${stateSelector} { ... }" inside "@variant ${variant.name}" so the state remains visible.`,
      });
    }
  }
}

function isPureGradientShorthand(rawValue: string): boolean {
  const lower = rawValue.trim().toLowerCase();
  if (!lower.includes('gradient(')) return false;
  const layers = splitTopLevel(rawValue, ',');
  const lastLayer = layers[layers.length - 1]?.trim().toLowerCase() ?? '';
  return lastLayer.includes('gradient(');
}

function isSolidBgShorthand(rawValue: string): boolean {
  const lower = rawValue.trim().toLowerCase();
  if (
    !lower ||
    lower === 'none' ||
    lower === 'transparent' ||
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset'
  ) {
    return false;
  }
  return !lower.includes('gradient(') && !lower.includes('url(');
}

function inspectGradientToSolidHover(
  ownerLabel: string,
  token: string,
  baseStatements: RuleStatement[],
  stateEntries: Array<{ label: string; statements: RuleStatement[] }>,
  loc: AstLocation | undefined,
  diagnostics: StarfallDiagnostic[]
): void {
  let basePureGradient = false;
  for (const stmt of baseStatements) {
    if (stmt.kind !== 'declaration') continue;
    const prop = stmt.property.toLowerCase();
    if (prop === 'background') {
      basePureGradient = isPureGradientShorthand(stmt.value);
    } else if (prop === 'background-color') {
      const lower = stmt.value.trim().toLowerCase();
      if (lower && lower !== 'transparent' && lower !== 'initial') {
        basePureGradient = false;
      }
    }
  }
  if (!basePureGradient) return;

  for (const st of stateEntries) {
    for (const stmt of st.statements) {
      if (
        stmt.kind === 'declaration' &&
        stmt.property.toLowerCase() === 'background' &&
        isSolidBgShorthand(stmt.value)
      ) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_GRADIENT_BG_TRANSITION',
          token,
          ...(loc ?? {}),
          message: `${ownerLabel} sets a gradient via "background:" shorthand (resetting background-color to transparent), then switches to a solid "background:" value in "${st.label}". CSS drops the gradient immediately while transitioning background-color from transparent, causing a rollover flash. Use "background-color" (plus an optional translucent "background-image" sheen) in both states instead.`,
        });
        return;
      }
    }
  }
}

function detectGradientBackgroundTransition(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib) return;
  const tplLoc = getAstLocation(tpl);

  const baseStates: Array<{ label: string; statements: RuleStatement[] }> = resolved.states.map(
    (st) => ({ label: `@state ${st.name}`, statements: st.statements })
  );
  for (const stmt of resolved.statements) {
    if (stmt.kind === 'nested' && stmt.selector.includes('&')) {
      baseStates.push({ label: stmt.selector, statements: stmt.statements });
    }
  }
  inspectGradientToSolidHover(
    `Template "${tpl.name}"`,
    tpl.name,
    resolved.statements,
    baseStates,
    tplLoc,
    diagnostics
  );

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  for (const variant of resolved.variants) {
    if (!ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    const nestedStates = variant.statements
      .filter(
        (s): s is Extract<RuleStatement, { kind: 'nested' }> =>
          s.kind === 'nested' && s.selector.includes('&')
      )
      .map((s) => ({ label: s.selector, statements: s.statements }));
    if (nestedStates.length === 0) continue;
    inspectGradientToSolidHover(
      `Variant "@variant ${variant.name}" on "${tpl.name}"`,
      variant.name,
      variant.statements,
      nestedStates,
      getAstLocation(variant) ?? tplLoc,
      diagnostics
    );
  }
}

interface ParsedRgbaColor {
  rgb: SfRgbTuple;
  alpha: number;
}

function parseCssColorRgba(raw: string): ParsedRgbaColor | null {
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

function compositeRgbOver(fg: SfRgbTuple, alpha: number, bg: SfRgbTuple): SfRgbTuple {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(fg[0] * a + bg[0] * (1 - a)),
    Math.round(fg[1] * a + bg[1] * (1 - a)),
    Math.round(fg[2] * a + bg[2] * (1 - a)),
  ];
}

interface ExtractedBlockVisuals {
  fg?: string;
  bg?: string;
  opacity?: number;
  contrastBg?: string;
}

function parseOpacityValue(raw: string): number | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1));
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : undefined;
  }
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : undefined;
}

function extractTopLevelColorAndBg(statements: RuleStatement[]): ExtractedBlockVisuals {
  let fg: string | undefined;
  let bg: string | undefined;
  let opacity: number | undefined;
  let contrastBg: string | undefined;
  for (const stmt of statements) {
    if (stmt.kind === 'contrast-bg') {
      contrastBg = stmt.value.trim();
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
    if (prop === 'color') {
      fg = stmt.value.trim();
    } else if (prop === 'background-color') {
      bg = stmt.value.trim();
    } else if (prop === 'background') {
      bg = stmt.value.trim();
    } else if (prop === 'opacity') {
      const parsed = parseOpacityValue(stmt.value);
      if (parsed !== undefined) opacity = parsed;
    }
  }
  return { fg, bg, opacity, contrastBg };
}

function relativeLuminanceOfRgb(rgb: SfRgbTuple): number {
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

function evaluateLiteralBlockContrast(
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

function mixRgbChannels(a: SfRgbTuple, b: SfRgbTuple, weightB: number): SfRgbTuple {
  const w = Math.max(0, Math.min(1, weightB));
  return [
    Math.round(a[0] * (1 - w) + b[0] * w),
    Math.round(a[1] * (1 - w) + b[1] * w),
    Math.round(a[2] * (1 - w) + b[2] * w),
  ];
}

function parsePercentFraction(raw: string): number | null {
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

function stripOuterParens(raw: string): string {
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
function evaluateCssColorMix(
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

  // Mixing with `transparent` scales the non-transparent color's alpha cleanly
  if (b.color.alpha === 0 && a.color.alpha > 0) {
    return { rgb: a.color.rgb, alpha: Math.round(a.color.alpha * w1 * alphaScale * 1000) / 1000 };
  }
  if (a.color.alpha === 0 && b.color.alpha > 0) {
    return { rgb: b.color.rgb, alpha: Math.round(b.color.alpha * w2 * alphaScale * 1000) / 1000 };
  }

  const outAlpha = (a.color.alpha * w1 + b.color.alpha * w2) * alphaScale;
  if (outAlpha <= 0) return { rgb: [0, 0, 0], alpha: 0 };
  const premul1 = a.color.alpha * w1;
  const premul2 = b.color.alpha * w2;
  const denom = premul1 + premul2 || 1;
  const rgb: SfRgbTuple = [
    Math.round((a.color.rgb[0] * premul1 + b.color.rgb[0] * premul2) / denom),
    Math.round((a.color.rgb[1] * premul1 + b.color.rgb[1] * premul2) / denom),
    Math.round((a.color.rgb[2] * premul1 + b.color.rgb[2] * premul2) / denom),
  ];
  return { rgb, alpha: Math.round(outAlpha * 1000) / 1000 };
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
        return evaluateTokenColorExpr(fallback, palette, hostVars, depth + 1);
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
      current = { rgb: current.rgb, alpha: frac };
    } else if (fn === 'lighten' && args.length === 1) {
      const frac = parsePercentFraction(args[0]);
      if (frac === null) return null;
      current = { rgb: mixRgbChannels(current.rgb, [255, 255, 255], frac), alpha: current.alpha };
    } else if (fn === 'darken' && args.length === 1) {
      const frac = parsePercentFraction(args[0]);
      if (frac === null) return null;
      current = { rgb: mixRgbChannels(current.rgb, [0, 0, 0], frac), alpha: current.alpha };
    } else if (fn === 'mix' && (args.length === 1 || args.length === 2)) {
      const other = resolveAtom(args[0]);
      const frac = args.length === 2 ? parsePercentFraction(args[1]) : 0.5;
      if (!other || frac === null) return null;
      current = { rgb: mixRgbChannels(current.rgb, other.rgb, frac), alpha: current.alpha };
    } else {
      return null;
    }
  }

  return current;
}

function evaluateTokenizedBlockContrast(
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
      diagnostics.push({
        level: 'warning',
        code: 'SF_TEMPLATE_CONTRAST',
        token,
        ...(loc ?? {}),
        message: `${ownerLabel} fails WCAG AA contrast in ${themeLabel} ("${fgRaw}" on "${baseLayer}"${opacityNote}: ${ratio}:1 < ${threshold}:1). Adjust token brightness (e.g. "| darken(12%)" in light mode with "@dark { color: ... }") or avoid dimming text with opacity.`,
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

function statementSetsBorderRadius(stmt: RuleStatement): boolean {
  if (stmt.kind === 'declaration') {
    const p = stmt.property.toLowerCase();
    return p === 'border-radius' || (p.startsWith('border-') && p.endsWith('-radius'));
  }
  if (stmt.kind === 'apply') {
    for (const tok of stmt.tokens) {
      const util = resolveUtilityToken(tok);
      if (!util) continue;
      if (util.declarations.some(([p]) => p === 'border-radius')) return true;
    }
  }
  return false;
}

function detectInheritedVariantClobber(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib || !tpl.extends) return;

  const ownBlocksSetRadius =
    tpl.baseStatements.some(statementSetsBorderRadius) ||
    tpl.blockOrder.some((b) => tpl.blocks[b]?.statements.some(statementSetsBorderRadius));
  if (!ownBlocksSetRadius) return;

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  const clobbering: string[] = [];
  for (const variant of resolved.variants) {
    if (ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    if (variant.name === 'icon') continue;
    if (variant.statements.some(statementSetsBorderRadius)) {
      clobbering.push(variant.name);
    }
  }

  if (clobbering.length > 0) {
    diagnostics.push({
      level: 'warning',
      code: 'SF_INHERITED_VARIANT_CLOBBER',
      token: tpl.name,
      ...(getAstLocation(tpl) ?? {}),
      message: `Template "${tpl.name}" customizes "border-radius" in @layer sf.templates, but inherited parent variant(s) (${clobbering.join(', ')}) from "${tpl.extends}" override "border-radius" in higher-priority @layer sf.variants. Override those variants with "@parent; border-radius: ...;" to preserve your radius.`,
    });
  }
}

const FORM_COLLISION_SLOT_TAGS = new Set([
  'label',
  'button',
  'input',
  'select',
  'textarea',
  'form',
]);

const BOX_SLOT_PROPS = new Set([
  'background',
  'background-color',
  'background-image',
  'border',
  'border-radius',
  'width',
  'height',
  'position',
  'padding',
  'box-shadow',
]);

function slotHasBoxOrSurfaceStyling(slot: SlotNode): boolean {
  for (const stmt of flattenSlotStatements(slot)) {
    if (stmt.kind === 'declaration' && BOX_SLOT_PROPS.has(stmt.property.toLowerCase())) {
      return true;
    }
    if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        const util = resolveUtilityToken(tok);
        if (!util) continue;
        if (util.declarations.some(([p]) => BOX_SLOT_PROPS.has(p))) return true;
      }
    }
  }
  return false;
}

function detectSlotHtmlTagCollision(tpl: TemplateNode, diagnostics: StarfallDiagnostic[]): void {
  if (tpl.isStdlib || tpl.slots.length === 0) return;
  const tplLoc = getAstLocation(tpl);
  for (const slot of tpl.slots) {
    for (const part of slot.target.split(',')) {
      const trimmed = part.trim();
      const lead = /^(@?[a-zA-Z][a-zA-Z0-9_-]*)/.exec(trimmed);
      if (!lead) continue;
      const rawName = lead[1];
      if (rawName.startsWith('@')) continue;
      if (FORM_COLLISION_SLOT_TAGS.has(rawName) && slotHasBoxOrSurfaceStyling(slot)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_SLOT_HTML_TAG_COLLISION',
          token: rawName,
          suggestion: `@${rawName}`,
          ...(getAstLocation(slot) ?? tplLoc ?? {}),
          message: `Slot "@slot ${rawName}" on "${tpl.name}" matches bare HTML <${rawName}> elements as well as data-sf="@${rawName}", risking unintended styling on native <${rawName}> controls. Prefix with "@" ("@slot @${rawName}") or use a specific slot name.`,
        });
      }
    }
  }
}

const NON_TEXT_PSEUDO_ELEMENT_RE = /::(?:backdrop|-webkit-scrollbar|scrollbar|marker)\b/i;

function findScopedOverrides(stmts: RuleStatement[]): {
  dark?: ExtractedBlockVisuals;
  light?: ExtractedBlockVisuals;
} {
  const out: { dark?: ExtractedBlockVisuals; light?: ExtractedBlockVisuals } = {};
  for (const s of stmts) {
    if (s.kind !== 'nested' || NON_TEXT_PSEUDO_ELEMENT_RE.test(s.selector)) continue;
    const trimmed = s.selector.trim();
    if (trimmed === '@dark' || s.selector.includes('[data-theme="dark"]')) {
      out.dark = extractTopLevelColorAndBg(s.statements);
    } else if (trimmed === '@light' || s.selector.includes('[data-theme="light"]')) {
      out.light = extractTopLevelColorAndBg(s.statements);
    }
  }
  return out;
}

function detectTemplateContrastIssues(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  },
  diagnostics: StarfallDiagnostic[],
  contrastThemes?: Record<string, Record<string, string>>
): void {
  if (tpl.isStdlib) return;
  const tplLoc = getAstLocation(tpl);
  const baseColors = extractTopLevelColorAndBg(resolved.statements);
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

  const baseScoped = findScopedOverrides(resolved.statements);
  checkBlockPair(
    baseColors.fg,
    baseEffectiveBg,
    baseScoped,
    `Template "${tpl.name}"`,
    tpl.name,
    tplLoc,
    baseOpacity
  );

  for (const stmt of resolved.statements) {
    if (stmt.kind !== 'nested' || NON_TEXT_PSEUDO_ELEMENT_RE.test(stmt.selector)) continue;
    const selTrim = stmt.selector.trim();
    if (selTrim === '@dark' || selTrim === '@light') continue;
    if (
      stmt.selector.includes('[data-theme="dark"]') ||
      stmt.selector.includes('[data-theme="light"]')
    ) {
      const mode: 'dark' | 'light' = stmt.selector.includes('[data-theme="dark"]')
        ? 'dark'
        : 'light';
      const nestedColors = extractTopLevelColorAndBg(stmt.statements);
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
    const nestedColors = extractTopLevelColorAndBg(stmt.statements);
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
    const stColors = extractTopLevelColorAndBg(st.statements);
    const stOp = stColors.opacity ?? 1;
    const effStBg = stColors.bg ?? stColors.contrastBg ?? baseEffectiveBg;
    if (stColors.fg || stColors.bg || stColors.contrastBg || stColors.opacity !== undefined) {
      const stScoped = findScopedOverrides(st.statements);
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
      const slotStmts = flattenSlotStatements(slot);
      const slotColors = extractTopLevelColorAndBg(slotStmts);
      if (!slotColors.fg && !slotColors.bg && !slotColors.contrastBg) continue;
      checkBlockPair(
        slotColors.fg,
        slotColors.bg ?? slotColors.contrastBg ?? effStBg,
        findScopedOverrides(slotStmts),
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
    const varLoc = getAstLocation(variant) ?? tplLoc;
    const varColors = extractTopLevelColorAndBg(variant.statements);
    const varScoped = findScopedOverrides(variant.statements);
    const varOp = varColors.opacity ?? 1;
    const effectiveVarFg = varColors.fg ?? baseColors.fg;
    const effectiveVarBg = varColors.bg ?? varColors.contrastBg ?? baseEffectiveBg;
    if (varColors.fg || varColors.bg || varColors.contrastBg || varColors.opacity !== undefined) {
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
      if (
        stmt.selector.includes('[data-theme="dark"]') ||
        stmt.selector.includes('[data-theme="light"]')
      ) {
        continue;
      }
      const nestedColors = extractTopLevelColorAndBg(stmt.statements);
      if (
        !nestedColors.fg &&
        !nestedColors.bg &&
        !nestedColors.contrastBg &&
        nestedColors.opacity === undefined
      ) {
        continue;
      }
      const nestedScoped = findScopedOverrides(stmt.statements);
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
      const slotStmts = flattenSlotStatements(slot);
      const slotColors = extractTopLevelColorAndBg(slotStmts);
      if (
        !slotColors.fg &&
        !slotColors.bg &&
        !slotColors.contrastBg &&
        slotColors.opacity === undefined
      ) {
        continue;
      }
      const slotScoped = findScopedOverrides(slotStmts);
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
    const slotStmts = flattenSlotStatements(slot);
    const slotColors = extractTopLevelColorAndBg(slotStmts);
    if (
      !slotColors.fg &&
      !slotColors.bg &&
      !slotColors.contrastBg &&
      slotColors.opacity === undefined
    ) {
      continue;
    }
    const slotScoped = findScopedOverrides(slotStmts);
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

function detectLayeredContrastIssues(
  layeredBlk: LayeredCssBlock,
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  },
  diagnostics: StarfallDiagnostic[],
  contrastThemes?: Record<string, Record<string, string>>
): void {
  const blkLoc = getAstLocation(layeredBlk);

  const isSkippedSelector = (sel: string): boolean => {
    const lower = sel.toLowerCase();
    return (
      NON_TEXT_PSEUDO_ELEMENT_RE.test(sel) ||
      lower.includes(':disabled') ||
      lower.includes('[disabled]') ||
      lower.includes('[aria-disabled') ||
      lower.startsWith('@starting-style')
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
      const colors = extractTopLevelColorAndBg(stmt.statements);
      const scoped = findScopedOverrides(stmt.statements);
      const effectiveBg = colors.bg ?? colors.contrastBg ?? inheritedBg;
      const effectiveOpacity = inheritedOpacity * (colors.opacity ?? 1);
      const label = parentLabel
        ? `${parentLabel} > "${sel}"`
        : `Rule "${sel}" in @layer sf.${layeredBlk.layer}`;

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

function emitTemplateRules(
  ctx: TemplateEmissionContext,
  resolved: ResolvedTemplate,
  baseSelector: string,
  paramOverrides?: ParamScope,
  varOverrides?: Record<string, string>
): void {
  const {
    ast,
    attribute,
    baseKnownTokens,
    resolvedCache,
    autoMotionReduce,
    rtlSelector,
    diagnostics,
    usedKeyframes,
    templateChunks,
    slotChunks,
    variantChunks,
  } = ctx;

  const effectiveParams = paramOverrides
    ? { ...resolved.params, ...paramOverrides }
    : resolved.params;
  const effectiveVars = varOverrides ? { ...resolved.vars, ...varOverrides } : resolved.vars;

  const tplNode = Object.hasOwn(ast.templates, resolved.name)
    ? ast.templates[resolved.name]
    : undefined;
  if (tplNode && !paramOverrides && !varOverrides) {
    detectVariantStateMasking(tplNode, resolved, diagnostics);
    detectGradientBackgroundTransition(tplNode, resolved, diagnostics);
    detectInheritedVariantClobber(tplNode, resolved, diagnostics);
    detectSlotHtmlTagCollision(tplNode, diagnostics);
    detectTemplateContrastIssues(tplNode, resolved, ctx.palettes, diagnostics, ctx.contrastThemes);
  }
  const tplLoc = tplNode ? getAstLocation(tplNode) : undefined;
  const templateKnownTokens = new Set<string>([
    ...baseKnownTokens,
    ...Object.keys(effectiveVars),
    ...Object.keys(effectiveParams),
  ]);

  const makeEmitOpts = (): StatementEmitOptions => ({
    ast,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames: ctx.referencedAnimationNames,
    palettes: ctx.palettes,
    resolvedCache,
    attribute,
    autoMotionReduce,
    rtlSelector,
    activeMacros: new Set(),
    activeTemplates: new Set([resolved.name]),
    inMotionReduce: false,
    loopBudget: { remaining: MAX_LOOP_ITERATIONS * 8 },
  });

  const varDecls: EmittedDecl[] = Object.entries(effectiveVars)
    .filter(([, v]) => v.trim().length > 0)
    .map(([k, v]) => {
      const cssVar = tokenToCssVarName(k);
      return {
        css: `${cssVar}: ${evaluateValueExpression(
          v,
          effectiveParams,
          makeValueDiagHandler(diagnostics, tplLoc),
          new Set(),
          templateKnownTokens
        )};`,
        loc: tplLoc,
        name: `$${k}`,
      };
    });

  // Splice zero-JS `@default` variant rules into sf.templates / sf.slots so explicit `@variant` tokens in sf.variants override them cleanly
  const defaultVariantNodes = resolved.defaults
    .map((defTok) => findMatchingVariant(defTok, resolved.variants))
    .filter((v): v is VariantNode => Boolean(v));

  const effectiveStatements =
    defaultVariantNodes.length > 0
      ? [...resolved.statements, ...defaultVariantNodes.flatMap((v) => v.statements)]
      : resolved.statements;

  let effectiveSlots = resolved.slots;
  for (const dv of defaultVariantNodes) {
    if (dv.slots && dv.slots.length > 0) {
      effectiveSlots = mergeSlotLists(effectiveSlots, dv.slots);
    }
  }

  templateChunks.push(
    ...emitStatementsForSelector(
      baseSelector,
      effectiveStatements,
      effectiveParams,
      makeEmitOpts(),
      '',
      varDecls,
      templateKnownTokens,
      tplLoc,
      resolved.name
    )
  );

  const emitDonutScopedSlots = (
    scopeRootSelector: string,
    slots: SlotNode[] | undefined,
    ownerLoc?: AstLocation
  ): EmittedRuleChunk | null => {
    if (!slots || slots.length === 0) return null;
    const blocks: EmittedRuleChunk[] = [];
    for (const slot of slots) {
      const slotSel = expandSlotSelector(slot.target, attribute);
      const slotLoc = getAstLocation(slot) ?? ownerLoc;
      blocks.push(
        ...emitStatementsForSelector(
          slotSel,
          flattenSlotStatements(slot),
          effectiveParams,
          makeEmitOpts(),
          '  ',
          [],
          templateKnownTokens,
          slotLoc,
          `@slot ${slot.target}`
        )
      );
    }
    return blocks.length > 0
      ? wrapChunksInAtRule(
          `@scope (${scopeRootSelector}) to (${baseSelector})`,
          blocks,
          '',
          blocks[0].loc ?? ownerLoc
        )
      : null;
  };

  const buildVariantAtom = (part: string, group?: string): string => {
    const colonIdx = part.indexOf(':');
    if (colonIdx > 0) {
      const g = part.slice(0, colonIdx).trim();
      const n = part.slice(colonIdx + 1).trim();
      return `:is(${attrTokenSelector(attribute, n)}, ${attrTokenSelector(attribute, `${g}:${n}`)})`;
    }
    const vShort = attrTokenSelector(attribute, part);
    return group ? `:is(${vShort}, ${attrTokenSelector(attribute, `${group}:${part}`)})` : vShort;
  };

  for (const st of resolved.states) {
    const stateSelector = `${baseSelector}${resolveStateSelector(st.name) ?? `:${st.name}`}`;
    const stateLoc = getAstLocation(st) ?? tplLoc;
    templateChunks.push(
      ...emitStatementsForSelector(
        stateSelector,
        st.statements,
        effectiveParams,
        makeEmitOpts(),
        '',
        [],
        templateKnownTokens,
        stateLoc
      )
    );

    const scopedStateSlots = emitDonutScopedSlots(stateSelector, st.slots, stateLoc);
    if (scopedStateSlots) variantChunks.push(scopedStateSlots);
  }

  const scopedBaseSlots = emitDonutScopedSlots(baseSelector, effectiveSlots, tplLoc);
  if (scopedBaseSlots) slotChunks.push(scopedBaseSlots);

  for (const variant of resolved.variants) {
    const variantSuffix = variant.name.includes('+')
      ? variant.name
          .split('+')
          .map((p) => buildVariantAtom(p.trim()))
          .join('')
      : buildVariantAtom(variant.name, variant.group);
    const variantSelector = `${baseSelector}${variantSuffix}`;
    const varLoc = getAstLocation(variant) ?? tplLoc;

    variantChunks.push(
      ...emitStatementsForSelector(
        variantSelector,
        variant.statements,
        effectiveParams,
        makeEmitOpts(),
        '',
        [],
        templateKnownTokens,
        varLoc
      )
    );

    const scopedVariantSlots = emitDonutScopedSlots(variantSelector, variant.slots, varLoc);
    if (scopedVariantSlots) variantChunks.push(scopedVariantSlots);
  }
}

function advanceGenPos(text: string, state: { line: number; col: number }): void {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      state.line++;
      state.col = 0;
    } else {
      state.col++;
    }
  }
}

function matchSafelistPattern(name: string, pattern: string): boolean {
  if (pattern === name) return true;
  if (!pattern.includes('*')) return false;
  let ni = 0;
  let pi = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (ni < name.length) {
    if (pi < pattern.length && (pattern[pi] === '?' || pattern[pi] === name[ni])) {
      ni++;
      pi++;
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starIdx = pi;
      matchIdx = ni;
      pi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx++;
      ni = matchIdx;
    } else {
      return false;
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi++;
  return pi === pattern.length;
}

/**
 * Compiles a pre-parsed Starfall AST and optional markup content/tokens into `@layer`-structured CSS.
 */
export function compileStarfallAst(ast: StarfallAST, options: CompileOptions = {}): CompileResult {
  const attribute = options.attribute ?? 'data-sf';
  const includeReset = options.includeReset ?? true;
  const includeHiddenReset = options.includeHiddenReset ?? includeReset;
  const includeFocusReset = options.includeFocusReset ?? false;
  const includeScriptLineHeight = options.includeScriptLineHeight ?? false;
  const includeInterpolateSize = options.includeInterpolateSize ?? false;
  const includeTheme = options.includeTheme ?? true;
  const autoMotionReduce = options.autoMotionReduce ?? false;
  const rtlSelector = options.rtlSelector ?? 'both';
  const shouldMinify = options.minify ?? false;
  const shouldSourceMap = Boolean(options.sourceMap);
  const inlineSourceMap = options.sourceMap === 'inline';

  const diagnostics: StarfallDiagnostic[] = [...ast.diagnostics];

  // Gather candidate markup tokens
  const candidateTokens = new Set<string>();
  if (options.tokens) {
    for (const tok of options.tokens) {
      if (tok && tok !== '|') candidateTokens.add(tok.trim());
    }
  }
  if (options.content) {
    for (let idx = 0; idx < options.content.length; idx++) {
      const markup = options.content[idx];
      const extracted = extractTokensFromContent(markup, attribute);
      for (const tok of extracted) {
        candidateTokens.add(tok);
      }
      if (options.warnDynamicSf) {
        diagnostics.push(...extractDynamicSfWarnings(markup, `content[${idx}]`, attribute));
      }
    }
  }
  if (options.safelist) {
    for (const entry of options.safelist) {
      const trimmed = entry.trim();
      if (trimmed && !trimmed.includes('*')) {
        candidateTokens.add(trimmed);
      }
    }
  }

  const baseKnownTokens = collectBaseKnownTokens(ast, options, candidateTokens);

  // Resolve templates, variants, states, and donut-scoped slots
  const resolvedCache = new Map<string, ResolvedTemplate>();
  const usedKeyframes = new Set<string>();
  const referencedAnimationNames = new Map<string, AstLocation | undefined>();
  const palettes = resolveThemePalettes(ast, options);
  const templateChunks: EmittedRuleChunk[] = [];
  const slotChunks: EmittedRuleChunk[] = [];
  const variantChunks: EmittedRuleChunk[] = [];
  const emissionCtx: TemplateEmissionContext = {
    ast,
    attribute,
    baseKnownTokens,
    palettes,
    resolvedCache,
    autoMotionReduce,
    rtlSelector,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames,
    contrastThemes: options.contrastThemes,
    templateChunks,
    slotChunks,
    variantChunks,
  };

  const onlyTemplateSet = options.onlyTemplates ? new Set(options.onlyTemplates) : null;
  const hasContentTokens = Boolean(options.content || options.tokens);
  const hasStdlibFilter = hasContentTokens && options.treeShakeStdlib !== false;
  const shouldTreeShakeTemplates =
    Boolean(options.treeShakeTemplates) && hasContentTokens && !onlyTemplateSet;
  const safelistPatterns = (options.safelist ?? []).map((s) => s.trim()).filter(Boolean);
  const isSafelisted = (name: string): boolean =>
    safelistPatterns.some((pat) => matchSafelistPattern(name, pat));

  // Compute reachable template set when per-entry tree-shaking is enabled (or for nested @use into stdlib)
  let reachableTemplates: Set<string> | null = null;
  if (shouldTreeShakeTemplates) {
    const seeds = new Set<string>();
    for (const tok of candidateTokens) {
      if (Object.hasOwn(ast.templates, tok)) {
        seeds.add(tok);
      } else {
        const callMatch = PARAM_TEMPLATE_CALL_RE.exec(tok);
        if (callMatch && Object.hasOwn(ast.templates, callMatch[1])) {
          seeds.add(callMatch[1]);
        }
      }
    }
    if (safelistPatterns.length > 0) {
      for (const tplName of ast.templateOrder) {
        if (isSafelisted(tplName)) seeds.add(tplName);
      }
    }
    reachableTemplates = collectReachableTemplates(ast, seeds);
  } else if (hasStdlibFilter) {
    const userSeeds = new Set<string>();
    for (const tplName of ast.templateOrder) {
      const tpl = ast.templates[tplName];
      if ((tpl && !tpl.isStdlib) || candidateTokens.has(tplName) || isSafelisted(tplName)) {
        userSeeds.add(tplName);
      }
    }
    reachableTemplates = collectReachableTemplates(ast, userSeeds);
  }

  const emittedTemplateNames: string[] = [];
  for (const tplName of ast.templateOrder) {
    const tplNode = Object.hasOwn(ast.templates, tplName) ? ast.templates[tplName] : undefined;
    if (tplNode?.abstract) {
      // Validate abstract template's own inheritance & @interface references without emitting CSS rules
      resolveTemplateGraph(tplName, ast, resolvedCache, new Set(), diagnostics);
      continue;
    }
    if (onlyTemplateSet && !onlyTemplateSet.has(tplName)) {
      continue;
    }
    if (shouldTreeShakeTemplates && reachableTemplates && !reachableTemplates.has(tplName)) {
      continue;
    }
    if (
      !onlyTemplateSet &&
      !shouldTreeShakeTemplates &&
      hasStdlibFilter &&
      tplNode?.isStdlib &&
      !candidateTokens.has(tplName) &&
      !isSafelisted(tplName)
    ) {
      continue;
    }

    const resolved = resolveTemplateGraph(tplName, ast, resolvedCache, new Set(), diagnostics);
    if (!resolved) continue;

    emittedTemplateNames.push(tplName);
    emitTemplateRules(emissionCtx, resolved, attrTokenSelector(attribute, resolved.name));
  }

  // Flag direct instantiation of `@abstract template` names in scanned markup/tokens
  for (const tok of candidateTokens) {
    const baseName = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
    const maybeTpl = Object.hasOwn(ast.templates, baseName) ? ast.templates[baseName] : undefined;
    if (maybeTpl?.abstract) {
      const utilLoc =
        options.utilityLocations && Object.hasOwn(options.utilityLocations, tok)
          ? options.utilityLocations[tok]
          : undefined;
      diagnostics.push({
        level: 'error',
        code: 'SF_ABSTRACT_TEMPLATE_USAGE',
        token: baseName,
        ...(utilLoc ?? {}),
        message: `Cannot instantiate @abstract template "${baseName}" directly in ${attribute}. Extend it with a concrete @template instead.`,
      });
    }
  }

  // Evaluate optional declarative `contrastPairs` from config across all themes (#129)
  if (options.contrastPairs && options.contrastPairs.length > 0) {
    for (const pair of options.contrastPairs) {
      const label = pair.label ?? `${pair.fg} on ${pair.bg}`;
      evaluateTokenizedBlockContrast(
        pair.fg,
        pair.bg,
        palettes,
        ['light', 'dark'],
        `Declared contrastPair "${label}"`,
        label,
        undefined,
        diagnostics,
        options.contrastThemes,
        1,
        true,
        pair.threshold ?? 4.5
      );
    }
  }

  // Resolve inline utility, state, override, and parameterized template-call tokens (e.g. `card(pad:8)`)
  const utilityEntries: Array<{
    css: string;
    cascadeOrder: number;
    loc?: AstLocation;
    name?: string;
  }> = [];
  const stateChunks: EmittedRuleChunk[] = [];
  const overrideChunks: EmittedRuleChunk[] = [];
  const matchedUtilities: string[] = [];

  for (const tok of candidateTokens) {
    const callMatch = PARAM_TEMPLATE_CALL_RE.exec(tok);
    if (callMatch && Object.hasOwn(ast.templates, callMatch[1])) {
      if (ast.templates[callMatch[1]].abstract) {
        continue;
      }
      if (onlyTemplateSet && !onlyTemplateSet.has(callMatch[1])) {
        continue;
      }
      const baseTpl = resolveTemplateGraph(
        callMatch[1],
        ast,
        resolvedCache,
        new Set(),
        diagnostics
      );
      if (!baseTpl) continue;
      const { paramOverrides, varOverrides } = parseTemplateCallOverrides(callMatch[2], baseTpl);
      emitTemplateRules(
        emissionCtx,
        baseTpl,
        attrTokenSelector(attribute, tok),
        paramOverrides,
        varOverrides
      );
      continue;
    }

    const emitted = emitUtilityRule(attribute, tok, rtlSelector, autoMotionReduce);
    if (!emitted) continue;
    matchedUtilities.push(tok);
    for (const kf of emitted.keyframeNames ?? []) {
      usedKeyframes.add(kf);
    }
    const utilLoc =
      options.utilityLocations && Object.hasOwn(options.utilityLocations, tok)
        ? options.utilityLocations[tok]
        : undefined;
    if (emitted.layer === 'utilities') {
      utilityEntries.push({
        css: emitted.css,
        cascadeOrder: emitted.cascadeOrder,
        loc: utilLoc,
        name: tok,
      });
    } else if (emitted.layer === 'states') {
      stateChunks.push({ css: emitted.css, loc: utilLoc, name: tok });
    } else {
      overrideChunks.push({ css: emitted.css, loc: utilLoc, name: tok });
    }
  }

  utilityEntries.sort((a, b) => a.cascadeOrder - b.cascadeOrder);
  const utilityChunks: EmittedRuleChunk[] = utilityEntries.map((entry) => ({
    css: entry.css,
    loc: entry.loc,
    name: entry.name,
  }));

  // Emit explicit layer-safe raw CSS blocks (`@layer sf.<tier> { ... }` / `@raw(<tier>) { ... }`)
  const extraLayerChunks: Record<StarfallLayerTier, EmittedRuleChunk[]> = {
    reset: [],
    tokens: [],
    templates: [],
    slots: [],
    variants: [],
    utilities: [],
    states: [],
    overrides: [],
  };
  for (const layeredBlk of ast.layeredCss) {
    detectLayeredContrastIssues(layeredBlk, palettes, diagnostics, options.contrastThemes);
    const layeredLoc = getAstLocation(layeredBlk);
    const emittedLayered = emitStatementsForSelector(
      '',
      layeredBlk.statements,
      {},
      {
        ast,
        diagnostics,
        usedKeyframes,
        referencedAnimationNames,
        palettes,
        resolvedCache,
        attribute,
        autoMotionReduce,
        rtlSelector,
        activeMacros: new Set(),
        activeTemplates: new Set(),
        inMotionReduce: false,
        loopBudget: { remaining: MAX_LOOP_ITERATIONS * 8 },
      },
      '',
      [],
      baseKnownTokens,
      layeredLoc
    );
    extraLayerChunks[layeredBlk.layer].push(...emittedLayered);
  }

  // First-class `@property` and `@keyframes` compilation & tree-shaking (#118.2)
  const propertyChunks: EmittedRuleChunk[] = [];
  for (const propNode of ast.properties ?? []) {
    const propLoc = getAstLocation(propNode);
    const evaluatedBody = evaluateRawCssChunk(propNode.rawBody, baseKnownTokens, diagnostics);
    const bodyLines = evaluatedBody
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `  ${l}`)
      .join('\n');
    propertyChunks.push({
      css: `@property ${propNode.name} {\n${bodyLines}\n}`,
      loc: propLoc,
      name: propNode.name,
    });
  }

  const definedCustomKeyframes = new Set<string>();
  for (const kfNode of ast.keyframes ?? []) {
    definedCustomKeyframes.add(kfNode.name);
  }

  // Warn when an animation references an unknown keyframe name (when custom keyframes exist or typo matches a known keyframe)
  const allKnownKeyframes = [...Object.keys(KEYFRAME_DEFINITIONS), ...definedCustomKeyframes];
  for (const [animName, animLoc] of referencedAnimationNames) {
    if (Object.hasOwn(KEYFRAME_DEFINITIONS, animName) || definedCustomKeyframes.has(animName)) {
      continue;
    }
    const hint = suggestClosest(animName, allKnownKeyframes);
    if (hint || definedCustomKeyframes.size > 0) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_UNKNOWN_KEYFRAME',
        token: animName,
        suggestion: hint ?? undefined,
        ...(animLoc ?? {}),
        message: `Animation references unknown @keyframes "${animName}".${hint ? ` Did you mean "${hint}"?` : ''}`,
      });
    }
  }

  const keyframeChunks: EmittedRuleChunk[] = [];
  const emittedKeyframeNames = new Set<string>();
  for (const kf of usedKeyframes) {
    if (Object.hasOwn(KEYFRAME_DEFINITIONS, kf) && !definedCustomKeyframes.has(kf)) {
      keyframeChunks.push({ css: KEYFRAME_DEFINITIONS[kf], name: kf });
      emittedKeyframeNames.add(kf);
    }
  }
  for (const kfNode of ast.keyframes ?? []) {
    if (shouldTreeShakeTemplates && !usedKeyframes.has(kfNode.name) && !isSafelisted(kfNode.name)) {
      continue;
    }
    if (emittedKeyframeNames.has(kfNode.name)) continue;
    emittedKeyframeNames.add(kfNode.name);
    const kfLoc = getAstLocation(kfNode);
    const evalBody = evaluateRawCssChunk(kfNode.body, baseKnownTokens, diagnostics);
    keyframeChunks.push({
      css: `@keyframes ${kfNode.name} {\n${evalBody}\n}`,
      loc: kfLoc,
      name: `@keyframes ${kfNode.name}`,
    });
  }

  const rawCssLocs = getRawCssLocations(ast);
  const rawImports: EmittedRuleChunk[] = [];
  const trailingRawCss: EmittedRuleChunk[] = [];
  ast.rawCss.forEach((chunk, idx) => {
    const rawLoc = rawCssLocs[idx];
    if (/^\s*@import\b/i.test(chunk)) {
      rawImports.push({ css: chunk, loc: rawLoc });
    } else {
      trailingRawCss.push({
        css: evaluateRawCssChunk(chunk, baseKnownTokens, diagnostics),
        loc: rawLoc,
      });
    }
  });

  const resetChunks: EmittedRuleChunk[] = [
    ...(includeReset ? [{ css: RESET_CSS }] : []),
    ...(includeHiddenReset ? [{ css: HIDDEN_RESET_CSS }] : []),
    ...(includeFocusReset ? [{ css: FOCUS_RESET_CSS }] : []),
    ...(includeScriptLineHeight ? [{ css: SCRIPT_LINE_HEIGHT_CSS }] : []),
    ...(includeInterpolateSize ? [{ css: INTERPOLATE_SIZE_RESET_CSS }] : []),
    ...extraLayerChunks.reset,
  ];
  const allTemplateChunks = [...templateChunks, ...extraLayerChunks.templates];
  const allSlotChunks = [...slotChunks, ...extraLayerChunks.slots];
  const allVariantChunks = [...variantChunks, ...extraLayerChunks.variants];
  const allUtilityChunks = [...utilityChunks, ...extraLayerChunks.utilities];
  const allStateChunks = [...stateChunks, ...extraLayerChunks.states];
  const allOverrideChunks = [...overrideChunks, ...extraLayerChunks.overrides];

  // When tree-shaking templates, also emit only reachable @theme tokens
  let allowedThemeVars: Set<string> | undefined;
  if (shouldTreeShakeTemplates && includeTheme) {
    const nonTokenCssPieces: string[] = [
      ...resetChunks.map((c) => c.css),
      ...allTemplateChunks.map((c) => c.css),
      ...allSlotChunks.map((c) => c.css),
      ...allVariantChunks.map((c) => c.css),
      ...allUtilityChunks.map((c) => c.css),
      ...allStateChunks.map((c) => c.css),
      ...allOverrideChunks.map((c) => c.css),
      ...extraLayerChunks.tokens.map((c) => c.css),
      ...propertyChunks.map((c) => c.css),
      ...keyframeChunks.map((c) => c.css),
      ...trailingRawCss.map((c) => c.css),
    ];
    allowedThemeVars = collectReachableThemeVars(
      ast,
      options,
      nonTokenCssPieces,
      options.content ?? []
    );
  }

  const themeChunk = includeTheme ? buildThemeTokensChunk(ast, options, allowedThemeVars) : null;
  const tokenChunks: EmittedRuleChunk[] = [
    ...(themeChunk ? [themeChunk] : []),
    ...extraLayerChunks.tokens,
  ];

  const joinChunkText = (chunks: EmittedRuleChunk[]): string =>
    chunks
      .map((c) => c.css)
      .filter(Boolean)
      .join('\n\n');

  const layers: CompiledLayers = {
    reset: joinChunkText(resetChunks),
    tokens: joinChunkText(tokenChunks),
    templates: joinChunkText(allTemplateChunks),
    slots: joinChunkText(allSlotChunks),
    variants: joinChunkText(allVariantChunks),
    utilities: joinChunkText(allUtilityChunks),
    states: joinChunkText(allStateChunks),
    overrides: joinChunkText(allOverrideChunks),
  };

  const layerOrderHeader = buildLayerOrderHeader(options);

  if (options.onDiagnostic) {
    for (const d of diagnostics) {
      options.onDiagnostic(d);
    }
  }

  const mappingPoints: SourceMappingPoint[] = [];
  const genPos = { line: 0, col: 0 };
  const outputPieces: string[] = [];

  const normalizeMapSourceFile = (rawFile: string): string => {
    const norm = rawFile.replace(/\\/g, '/');
    if (!options.sourceMapBaseDir) return norm;
    let baseDir = options.sourceMapBaseDir.replace(/\\/g, '/');
    while (baseDir.endsWith('/')) {
      baseDir = baseDir.slice(0, -1);
    }
    const baseParts = baseDir.split('/');
    const fileParts = norm.split('/');
    let common = 0;
    while (
      common < baseParts.length &&
      common < fileParts.length &&
      baseParts[common].toLowerCase() === fileParts[common].toLowerCase()
    ) {
      common++;
    }
    if (common === 0) return norm;
    const up = new Array<string>(baseParts.length - common).fill('..');
    return [...up, ...fileParts.slice(common)].join('/') || norm;
  };

  const appendOutput = (text: string, loc?: AstLocation, name?: string, boundary?: boolean) => {
    if (!text) return;
    if (shouldSourceMap) {
      if (boundary) {
        mappingPoints.push({
          generatedLine: genPos.line,
          generatedColumn: genPos.col,
          unmapped: true,
        });
      } else if (loc && loc.line > 0) {
        mappingPoints.push({
          generatedLine: genPos.line,
          generatedColumn: genPos.col,
          sourceFile: normalizeMapSourceFile(loc.file ?? options.file ?? 'input.sf.css'),
          sourceLine: loc.line - 1,
          sourceColumn: Math.max(0, (loc.column ?? 1) - 1),
          ...(name ? { name } : {}),
        });
      }
    }
    outputPieces.push(text);
    if (shouldSourceMap) {
      advanceGenPos(text, genPos);
    }
  };

  const emitChunk = (chunk: EmittedRuleChunk, layerIndent: string = '') => {
    if (chunk.segments && chunk.segments.length > 0) {
      if (shouldMinify) {
        for (const seg of chunk.segments) {
          const piece = seg.minText ?? minifyCss(seg.text);
          if (!piece) continue;
          appendOutput(piece, seg.loc, seg.name, seg.boundary);
        }
        return;
      }

      for (const seg of chunk.segments) {
        const indented = layerIndent ? seg.text.replace(/^(?=.)/gm, layerIndent) : seg.text;
        if (shouldSourceMap && !seg.boundary && seg.loc && seg.loc.line > 0) {
          const leadWs = indented.length - indented.trimStart().length;
          if (leadWs > 0 && leadWs < indented.length) {
            appendOutput(indented.slice(0, leadWs));
            appendOutput(indented.slice(leadWs), seg.loc, seg.name, false);
            continue;
          }
        }
        appendOutput(indented, seg.loc, seg.name, seg.boundary);
      }
      return;
    }

    if (shouldMinify) {
      appendOutput(minifyCss(chunk.css), chunk.loc, chunk.name);
      return;
    }

    const indented = layerIndent ? chunk.css.trim().replace(/^(?=.)/gm, layerIndent) : chunk.css;
    if (shouldSourceMap && chunk.loc && chunk.loc.line > 0) {
      const leadWs = indented.length - indented.trimStart().length;
      if (leadWs > 0 && leadWs < indented.length) {
        appendOutput(indented.slice(0, leadWs));
        appendOutput(indented.slice(leadWs), chunk.loc, chunk.name);
        return;
      }
    }
    appendOutput(indented, chunk.loc, chunk.name);
  };

  let hasEmittedSection = false;
  const appendSectionSeparator = () => {
    if (!hasEmittedSection) {
      hasEmittedSection = true;
      return;
    }
    if (!shouldMinify) {
      appendOutput('\n\n');
    }
  };

  for (const imp of rawImports) {
    appendSectionSeparator();
    emitChunk(imp);
  }

  appendSectionSeparator();
  appendOutput(shouldMinify ? minifyCss(layerOrderHeader) : layerOrderHeader);

  const emitLayerSection = (layerName: string, chunks: EmittedRuleChunk[]) => {
    const nonEmpty = chunks.filter((c) => c.css.trim().length > 0);
    if (nonEmpty.length === 0) return;

    appendSectionSeparator();
    if (shouldMinify) {
      appendOutput(`@layer ${layerName}{`);
      for (const chunk of nonEmpty) {
        emitChunk(chunk);
      }
      appendOutput('}', undefined, undefined, true);
    } else {
      appendOutput(`@layer ${layerName} {\n`);
      nonEmpty.forEach((chunk, idx) => {
        if (idx > 0) appendOutput('\n\n');
        emitChunk(chunk, '  ');
      });
      appendOutput('\n}', undefined, undefined, true);
    }
  };

  emitLayerSection('sf.reset', resetChunks);
  emitLayerSection('sf.tokens', tokenChunks);
  emitLayerSection('sf.templates', allTemplateChunks);
  emitLayerSection('sf.slots', allSlotChunks);
  emitLayerSection('sf.variants', allVariantChunks);
  emitLayerSection('sf.utilities', allUtilityChunks);
  emitLayerSection('sf.states', allStateChunks);
  emitLayerSection('sf.overrides', allOverrideChunks);

  for (const propChunk of propertyChunks) {
    appendSectionSeparator();
    emitChunk(propChunk);
  }
  for (const kfChunk of keyframeChunks) {
    appendSectionSeparator();
    emitChunk(kfChunk);
  }
  for (const rawChunk of trailingRawCss) {
    appendSectionSeparator();
    emitChunk(rawChunk);
  }

  let map: string | undefined;
  if (shouldSourceMap) {
    const rawContents = { ...getAstSourceContents(ast), ...(options.sourceMapSources ?? {}) };
    const normalizedMap = new Map<string, string>();
    for (const [rawKey, content] of Object.entries(rawContents)) {
      const normKey = normalizeMapSourceFile(rawKey);
      if (!isUnsafeKey(normKey)) {
        normalizedMap.set(normKey, content);
      }
    }
    const normalizedContents: Record<string, string> = Object.fromEntries(normalizedMap);
    map = buildSourceMapV3(mappingPoints, {
      file: options.sourceMapFile,
      sourcesContent: normalizedContents,
      includeContent: options.sourceMapIncludeContent !== false,
    });
  }

  let finalCss = outputPieces.join('');
  if (inlineSourceMap && map) {
    finalCss = `${finalCss}\n${encodeInlineSourceMapComment(map)}\n`;
  }

  return {
    css: finalCss,
    ...(map !== undefined ? { map } : {}),
    layers,
    templates: [...ast.templateOrder],
    emittedTemplates: emittedTemplateNames,
    matchedUtilities,
    diagnostics,
  };
}

/**
 * Compiles Starfall `.sf` / `.sf.css` source code and optional markup content/tokens
 * into standard, `@layer`-structured CSS.
 */
export function compileStarfall(
  starfallSource: string | string[] = '',
  options: CompileOptions = {}
): CompileResult {
  const ast = parseStarfall(starfallSource, { imports: options.imports, file: options.file });
  return compileStarfallAst(ast, options);
}

export { emitUtilityRule };

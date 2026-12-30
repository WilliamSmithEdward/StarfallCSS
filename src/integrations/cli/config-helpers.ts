import { gzipSync } from 'node:zlib';
import { analyzeCssBudget, type StarfallBudgetLimits } from '../../core/budget.js';
import type { StarfallLintConfig } from '../../core/linter.js';
import type { CompileOptions } from '../../core/types.js';
import { resolveContrastThemes, type StarfallConfig, type StarfallEntryConfig } from '../config.js';

export interface ParsedCliFlags {
  templates: string[];
  content: string[];
  out: string;
  outSpecified: boolean;
  types: string;
  attribute: string;
  attributeSpecified: boolean;
  configPath: string;
  watch: boolean;
  symfony: boolean;
  fix: boolean;
  strict: boolean;
  check: boolean;
  ts: boolean;
  json: boolean;
  sarif: boolean;
  stdlib: boolean;
  css: boolean;
  computed: boolean;
  atLocation: string;
  capabilities: boolean;
  minify?: boolean;
  sourceMap?: boolean | 'inline';
  sourceMapIncludeContent?: boolean;
  includeHiddenReset?: boolean;
  includeFocusReset?: boolean;
  includeScriptLineHeight?: boolean;
  includeInterpolateSize?: boolean;
  treeShakeTemplates?: boolean;
  safelist: string[];
  autoMotionReduce?: boolean;
  includeDefaultDarkTheme?: boolean;
  rtlSelector?: 'dir-pseudo' | 'attr' | 'both';
  prependLayers: string[];
  entries: StarfallEntryConfig[];
  forbidVarPrefixes: string[];
  noImportant: boolean;
  noRawColors: boolean;
  noRawZIndex: boolean;
  preferAlphaPipe: boolean;
  preferColorPipe: boolean;
  noContainerOpacity: boolean;
  noInlineStyles: boolean;
  warnDynamicSf: boolean;
  maxFileLines?: number;
  preferLogicalProperties: boolean;
  preferLogicalUtilities: boolean;
  unusedCssSelectors: boolean;
  forbidClassesOnDataSf: string[];
  checkDeadClasses: boolean;
  externalCss: string[];
  ignoreClassPrefixes: string[];
  ignoreClasses: string[];
  validateSlotContracts: boolean;
  warnUnstyledSiblings: boolean;
  duplicates: boolean;
  fuzzy: boolean;
  markupDuplicates: boolean;
  tokensAudit: boolean;
  exactOnly: boolean;
  tokenCategories: Array<'color' | 'space' | 'radius' | 'text'>;
  augmentHelper?: boolean;
  augmentJsx?: boolean;
  zIndexAudit: boolean;
  budgetAudit: boolean;
  maxKb?: number;
  maxGzipKb?: number;
  maxSelectors?: number;
  maxRules?: number;
  maxUtilityPct?: number;
  maxUtilityKb?: number;
  minDeclarations?: number;
  minTokens?: number;
  minOccurrences?: number;
  extractName: string;
  limit?: number;
  write: boolean;
  filesFilter: string[];
  themesFilter: string[];
  dirsFilter: Array<'ltr' | 'rtl'>;
  browserPath: string;
  timeoutMs?: number;
  checkDuplicates: boolean;
  checkCascadeShadowing: boolean;
  layoutSafety: boolean;
  unused: boolean;
  unusedKeyframes: boolean;
  allowFiles: string[];
  contrastThemesFile?: string;
  unknownFlags: string[];
  positionals: string[];
  rootDir: string;
}

export function rejectUnknownOptionList(unknownFlags: readonly string[]): boolean {
  if (unknownFlags.length === 0) return false;
  console.error(`Unknown option(s): ${unknownFlags.join(', ')}. Run "starfall --help" for usage.`);
  return true;
}

export function rejectUnknownCliFlags(flags: ParsedCliFlags): boolean {
  return rejectUnknownOptionList(flags.unknownFlags);
}

export function mergeLintConfig(
  base: StarfallLintConfig | undefined,
  flags: ParsedCliFlags
): StarfallLintConfig {
  const merged: StarfallLintConfig = { ...(base ?? {}) };
  const allow = flags.allowFiles.length > 0 ? flags.allowFiles : undefined;

  if (flags.forbidVarPrefixes.length > 0) {
    const existing = merged.forbidVarPrefixes;
    const prevPrefixes = existing ? (Array.isArray(existing) ? existing : existing.prefixes) : [];
    const prevAllow = existing && !Array.isArray(existing) ? (existing.allowFiles ?? []) : [];
    merged.forbidVarPrefixes = {
      prefixes: [...new Set([...prevPrefixes, ...flags.forbidVarPrefixes])],
      allowFiles: [...prevAllow, ...(allow ?? [])],
    };
  }
  if (flags.noImportant) {
    merged.noImportant = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.noRawColors) {
    merged.noRawColors = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.noRawZIndex) {
    merged.noRawZIndex = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.preferAlphaPipe) {
    merged.preferAlphaPipe = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.preferColorPipe) {
    merged.preferColorPipe = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.noContainerOpacity) {
    merged.noContainerOpacity = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.noInlineStyles) {
    merged.noInlineStyles = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.warnDynamicSf) {
    merged.warnDynamicSf = allow ? { enabled: true, allowFiles: allow } : true;
  }
  if (flags.maxFileLines !== undefined) {
    merged.maxFileLines = allow
      ? { max: flags.maxFileLines, allowFiles: allow }
      : flags.maxFileLines;
  }
  if (flags.preferLogicalProperties || flags.preferLogicalUtilities) {
    const existing =
      typeof merged.preferLogicalProperties === 'object' && merged.preferLogicalProperties
        ? merged.preferLogicalProperties
        : {};
    merged.preferLogicalProperties = {
      ...existing,
      enabled: true,
      ...(flags.preferLogicalUtilities ? { includeUtilities: true } : {}),
      ...(allow ? { allowFiles: [...(existing.allowFiles ?? []), ...allow] } : {}),
    };
  }
  if (flags.unusedCssSelectors) {
    const existing =
      typeof merged.unusedCssSelectors === 'object' && merged.unusedCssSelectors
        ? merged.unusedCssSelectors
        : {};
    merged.unusedCssSelectors = {
      ...existing,
      enabled: true,
      ...(allow ? { allowFiles: [...(existing.allowFiles ?? []), ...allow] } : {}),
    };
  }
  if (flags.forbidClassesOnDataSf.length > 0) {
    const existing = merged.forbidClassesOnDataSf;
    const prevClasses = existing ? (Array.isArray(existing) ? existing : existing.classes) : [];
    const prevAllow = existing && !Array.isArray(existing) ? (existing.allowFiles ?? []) : [];
    merged.forbidClassesOnDataSf = {
      classes: [...new Set([...prevClasses, ...flags.forbidClassesOnDataSf])],
      allowFiles: [...prevAllow, ...(allow ?? [])],
    };
  }
  if (
    flags.checkDeadClasses ||
    flags.externalCss.length > 0 ||
    flags.ignoreClassPrefixes.length > 0 ||
    flags.ignoreClasses.length > 0
  ) {
    const existing =
      typeof merged.noDeadClasses === 'object' && merged.noDeadClasses ? merged.noDeadClasses : {};
    merged.noDeadClasses = {
      ...existing,
      enabled: true,
      externalCss: [...(existing.externalCss ?? []), ...flags.externalCss],
      ignorePrefixes: [...(existing.ignorePrefixes ?? []), ...flags.ignoreClassPrefixes],
      ignoreClasses: [...(existing.ignoreClasses ?? []), ...flags.ignoreClasses],
      allowFiles: [...(existing.allowFiles ?? []), ...(allow ?? [])],
    };
  }
  if (flags.validateSlotContracts || flags.warnUnstyledSiblings) {
    const existing =
      typeof merged.validateSlotContracts === 'object' && merged.validateSlotContracts
        ? merged.validateSlotContracts
        : {};
    merged.validateSlotContracts = {
      ...existing,
      enabled: true,
      warnUnstyledSiblings: flags.warnUnstyledSiblings || existing.warnUnstyledSiblings,
      allowFiles: [...(existing.allowFiles ?? []), ...(allow ?? [])],
    };
  }
  if (flags.checkDuplicates || flags.minDeclarations !== undefined) {
    const existing =
      typeof merged.noDuplicates === 'object' && merged.noDuplicates ? merged.noDuplicates : {};
    merged.noDuplicates = {
      ...existing,
      enabled: true,
      ...(flags.minDeclarations !== undefined ? { minDeclarations: flags.minDeclarations } : {}),
      allowFiles: [...(existing.allowFiles ?? []), ...(allow ?? [])],
    };
  }
  if (flags.checkCascadeShadowing) {
    const existing =
      typeof merged.cascadeShadowing === 'object' && merged.cascadeShadowing
        ? merged.cascadeShadowing
        : {};
    merged.cascadeShadowing = {
      ...existing,
      enabled: true,
      allowFiles: [...(existing.allowFiles ?? []), ...(allow ?? [])],
    };
  }
  if (flags.layoutSafety) {
    const existing =
      typeof merged.layoutSafety === 'object' && merged.layoutSafety ? merged.layoutSafety : {};
    merged.layoutSafety = {
      ...existing,
      enabled: true,
      allowFiles: [...(existing.allowFiles ?? []), ...(allow ?? [])],
    };
  }
  if (flags.unused) {
    merged.unusedTokens = merged.unusedTokens ?? true;
    merged.unusedTemplates = merged.unusedTemplates ?? true;
    merged.unusedMacros = merged.unusedMacros ?? true;
    merged.unusedKeyframes = merged.unusedKeyframes ?? true;
  }
  if (flags.unusedKeyframes) {
    merged.unusedKeyframes = allow ? { enabled: true, allowFiles: allow } : true;
  }

  return merged;
}

export function resolveCompileOptionsFromConfig(
  config: StarfallConfig,
  flags: ParsedCliFlags
): CompileOptions {
  const mergedSafelist = [...new Set([...(config.safelist ?? []), ...flags.safelist])];
  return {
    attribute: flags.attributeSpecified ? flags.attribute : (config.attribute ?? flags.attribute),
    includeReset: config.includeReset,
    includeHiddenReset: flags.includeHiddenReset ?? config.includeHiddenReset,
    includeFocusReset: flags.includeFocusReset ?? config.includeFocusReset,
    includeScriptLineHeight: flags.includeScriptLineHeight ?? config.includeScriptLineHeight,
    includeInterpolateSize: flags.includeInterpolateSize ?? config.includeInterpolateSize,
    includeTheme: config.includeTheme,
    includeDefaultDarkTheme: flags.includeDefaultDarkTheme ?? config.includeDefaultDarkTheme,
    autoMotionReduce: flags.autoMotionReduce ?? config.autoMotionReduce,
    rtlSelector: flags.rtlSelector ?? config.rtlSelector,
    prependLayers: flags.prependLayers.length > 0 ? flags.prependLayers : config.prependLayers,
    layers: config.layers,
    minify: flags.minify ?? config.minify,
    sourceMap: flags.sourceMap ?? config.sourceMap,
    sourceMapIncludeContent: flags.sourceMapIncludeContent ?? config.sourceMapIncludeContent,
    treeShakeStdlib: config.treeShakeStdlib,
    treeShakeTemplates: flags.treeShakeTemplates ?? config.treeShakeTemplates,
    safelist: mergedSafelist.length > 0 ? mergedSafelist : undefined,
    contrastThemes: resolveContrastThemes(
      flags.contrastThemesFile
        ? { ...config, contrastThemesFile: flags.contrastThemesFile }
        : config,
      flags.rootDir
    ),
    contrastPairs: config.contrastPairs,
    contrastIgnoreSelectors: config.contrastIgnoreSelectors,
  };
}

export function createLineColCounter(
  source: string
): (index: number) => { line: number; column: number } {
  let cursor = 0;
  let line = 1;
  let column = 1;
  return (index: number): { line: number; column: number } => {
    let start = index;
    while (start < source.length && /\s/.test(source[start])) {
      start++;
    }
    if (start < cursor) {
      cursor = 0;
      line = 1;
      column = 1;
    }
    while (cursor < start && cursor < source.length) {
      if (source.charCodeAt(cursor) === 10) {
        line++;
        column = 1;
      } else {
        column++;
      }
      cursor++;
    }
    return { line, column };
  };
}

export function resolveBudgetLimits(
  configBudget: StarfallBudgetLimits | undefined,
  flags: ParsedCliFlags,
  entryBudget?: StarfallBudgetLimits
): StarfallBudgetLimits | undefined {
  const merged: StarfallBudgetLimits = {
    ...(configBudget ?? {}),
    ...(entryBudget ?? {}),
    ...(flags.maxKb !== undefined ? { maxKb: flags.maxKb } : {}),
    ...(flags.maxGzipKb !== undefined ? { maxGzipKb: flags.maxGzipKb } : {}),
    ...(flags.maxSelectors !== undefined ? { maxSelectors: flags.maxSelectors } : {}),
    ...(flags.maxRules !== undefined ? { maxRules: flags.maxRules } : {}),
    ...(flags.maxUtilityPct !== undefined ? { maxUtilityPct: flags.maxUtilityPct } : {}),
    ...(flags.maxUtilityKb !== undefined ? { maxUtilityKb: flags.maxUtilityKb } : {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function measureCompiledBudget(
  css: string,
  limits: StarfallBudgetLimits | undefined,
  file: string
) {
  const gzipBytes = gzipSync(Buffer.from(css, 'utf8')).length;
  return analyzeCssBudget(css, { limits, gzipBytes, file });
}

import type { StarfallEntryConfig } from '../config.js';
import type { ParsedCliFlags } from './config-helpers.js';

export { STARTER_TEMPLATE, SYMFONY_TWIG_MACRO_TEMPLATE, printHelp } from './help.js';
export {
  createLineColCounter,
  measureCompiledBudget,
  mergeLintConfig,
  rejectUnknownCliFlags,
  rejectUnknownOptionList,
  resolveBudgetLimits,
  resolveCompileOptionsFromConfig,
  type ParsedCliFlags,
} from './config-helpers.js';

export function parseEntryFlagSpec(spec: string): StarfallEntryConfig | null {
  const eqIdx = spec.indexOf('=');
  const name = eqIdx > 0 ? spec.slice(0, eqIdx).trim() : undefined;
  const rest = eqIdx > 0 ? spec.slice(eqIdx + 1) : spec;
  // Split on the LAST `:` that is not a Windows drive letter (`C:\...`)
  let splitIdx = -1;
  for (let i = rest.length - 1; i >= 0; i--) {
    if (rest[i] === ':') {
      // Skip Windows drive letter like `C:\` or `f:/`
      if (i === 1 && /^[a-zA-Z]$/.test(rest[0])) continue;
      if (i > 1 && (rest[i - 2] === ':' || rest[i - 2] === ',') && /^[a-zA-Z]$/.test(rest[i - 1])) {
        continue;
      }
      splitIdx = i;
      break;
    }
  }
  if (splitIdx <= 0 || splitIdx >= rest.length - 1) return null;
  const contentPart = rest.slice(0, splitIdx).trim();
  const outPart = rest.slice(splitIdx + 1).trim();
  if (!contentPart || !outPart) return null;
  return {
    name,
    content: contentPart
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    out: outPart,
    treeShakeTemplates: true,
  };
}

export function parseFlags(args: string[], rootDir: string): ParsedCliFlags {
  const templates: string[] = [];
  const content: string[] = [];
  const positionals: string[] = [];
  const prependLayers: string[] = [];
  const entries: StarfallEntryConfig[] = [];
  const forbidVarPrefixes: string[] = [];
  const forbidClassesOnDataSf: string[] = [];
  const externalCss: string[] = [];
  const ignoreClassPrefixes: string[] = [];
  const ignoreClasses: string[] = [];
  const allowFiles: string[] = [];
  const unknownFlags: string[] = [];
  let contrastThemesFile: string | undefined;
  const safelist: string[] = [];
  const filesFilter: string[] = [];
  const themesFilter: string[] = [];
  const dirsFilter: Array<'ltr' | 'rtl'> = [];
  let out = 'starfall.css';
  let outSpecified = false;
  let types = '';
  let attribute = 'data-sf';
  let attributeSpecified = false;
  let configPath = '';
  let watch = false;
  let symfony = false;
  let fix = false;
  let strict = false;
  let check = false;
  let ts = false;
  let json = false;
  let sarif = false;
  let stdlib = false;
  let css = false;
  let computed = false;
  let atLocation = '';
  let capabilities = false;
  let minify: boolean | undefined;
  let sourceMap: boolean | 'inline' | undefined;
  let sourceMapIncludeContent: boolean | undefined;
  let includeHiddenReset: boolean | undefined;
  let includeFocusReset: boolean | undefined;
  let includeScriptLineHeight: boolean | undefined;
  let includeInterpolateSize: boolean | undefined;
  let treeShakeTemplates: boolean | undefined;
  let autoMotionReduce: boolean | undefined;
  let includeDefaultDarkTheme: boolean | undefined;
  let rtlSelector: 'dir-pseudo' | 'attr' | 'both' | undefined;
  let noImportant = false;
  let noRawColors = false;
  let noRawZIndex = false;
  let preferAlphaPipe = false;
  let preferColorPipe = false;
  let noContainerOpacity = false;
  let noInlineStyles = false;
  let warnDynamicSf = false;
  let maxFileLines: number | undefined;
  let preferLogicalProperties = false;
  let preferLogicalUtilities = false;
  let unusedCssSelectors = false;
  let checkDeadClasses = false;
  let validateSlotContracts = false;
  let warnUnstyledSiblings = false;
  let duplicates = false;
  let fuzzy = false;
  let markupDuplicates = false;
  let tokensAudit = false;
  let exactOnly = false;
  const tokenCategories: Array<'color' | 'space' | 'radius' | 'text'> = [];
  let augmentHelper: boolean | undefined;
  let augmentJsx: boolean | undefined;
  let zIndexAudit = false;
  let budgetAudit = false;
  let maxKb: number | undefined;
  let maxGzipKb: number | undefined;
  let maxSelectors: number | undefined;
  let maxRules: number | undefined;
  let maxUtilityPct: number | undefined;
  let maxUtilityKb: number | undefined;
  let minDeclarations: number | undefined;
  let minTokens: number | undefined;
  let minOccurrences: number | undefined;
  let extractName = '';
  let limit: number | undefined;
  let write = false;
  let browserPath = '';
  let timeoutMs: number | undefined;
  let checkDuplicates = false;
  let checkCascadeShadowing = false;
  let layoutSafety = false;
  let unused = false;
  let unusedKeyframes = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const next = args[i + 1];
    if (arg === '-t' || arg === '--templates') {
      if (next !== undefined) {
        templates.push(next);
        i++;
      }
    } else if (arg === '-c' || arg === '--content') {
      if (next !== undefined) {
        content.push(next);
        i++;
      }
    } else if (arg === '-o' || arg === '--out') {
      if (next !== undefined) {
        out = next;
        outSpecified = true;
        i++;
      }
    } else if (arg === '-d' || arg === '--types') {
      if (next !== undefined) {
        types = next;
        i++;
      }
    } else if (arg === '-a' || arg === '--attr') {
      if (next !== undefined) {
        attribute = next;
        attributeSpecified = true;
        i++;
      }
    } else if (arg === '--config') {
      if (next !== undefined) {
        configPath = next;
        i++;
      }
    } else if (arg === '-w' || arg === '--watch') {
      watch = true;
    } else if (arg === '--symfony' || arg === '--twig') {
      symfony = true;
    } else if (arg === '--fix') {
      fix = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--check') {
      check = true;
    } else if (arg === '--ts') {
      ts = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--sarif') {
      sarif = true;
    } else if (arg === '--stdlib') {
      stdlib = true;
    } else if (arg === '--css') {
      css = true;
    } else if (arg === '--computed') {
      computed = true;
    } else if (arg === '--at' && next !== undefined) {
      atLocation = next;
      i++;
    } else if (arg === '--capabilities') {
      capabilities = true;
    } else if (arg === '--minify') {
      minify = true;
    } else if (arg === '--sourcemap=inline' || arg === '--source-map=inline') {
      sourceMap = 'inline';
    } else if (arg === '--sourcemap' || arg === '--source-map') {
      sourceMap = true;
    } else if (arg === '--no-sourcemap-content') {
      sourceMapIncludeContent = false;
    } else if (arg === '--no-hidden-reset') {
      includeHiddenReset = false;
    } else if (arg === '--focus-reset') {
      includeFocusReset = true;
    } else if (arg === '--script-line-height') {
      includeScriptLineHeight = true;
    } else if (arg === '--interpolate-size') {
      includeInterpolateSize = true;
    } else if (arg === '--compact') {
      // Compact output is the default for `starfall context`; accept flag cleanly as alias.
    } else if (arg === '--tree-shake') {
      treeShakeTemplates = true;
    } else if (arg === '--safelist' && next !== undefined) {
      safelist.push(
        ...next
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      i++;
    } else if (arg === '--auto-motion-reduce') {
      autoMotionReduce = true;
    } else if (arg === '--no-default-dark-theme') {
      includeDefaultDarkTheme = false;
    } else if (arg === '--rtl-selector' && next !== undefined) {
      if (next === 'both' || next === 'dir-pseudo' || next === 'attr') {
        rtlSelector = next;
      }
      i++;
    } else if (arg === '--prepend-layers' && next !== undefined) {
      prependLayers.push(
        ...next
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      i++;
    } else if (arg === '--entry' && next !== undefined) {
      const parsedEntry = parseEntryFlagSpec(next);
      if (parsedEntry) entries.push(parsedEntry);
      i++;
    } else if (arg === '--forbid-var-prefix' && next !== undefined) {
      forbidVarPrefixes.push(next);
      i++;
    } else if (arg === '--no-important') {
      noImportant = true;
    } else if (arg === '--no-raw-colors') {
      noRawColors = true;
    } else if (arg === '--no-raw-z-index') {
      noRawZIndex = true;
    } else if (arg === '--prefer-alpha-pipe') {
      preferAlphaPipe = true;
    } else if (arg === '--prefer-color-pipe') {
      preferColorPipe = true;
    } else if (arg === '--no-container-opacity') {
      noContainerOpacity = true;
    } else if (arg === '--no-inline-styles') {
      noInlineStyles = true;
    } else if (arg === '--warn-dynamic-sf') {
      warnDynamicSf = true;
    } else if (arg === '--max-file-lines' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed > 0) maxFileLines = parsed;
      i++;
    } else if (arg === '--prefer-logical-properties') {
      preferLogicalProperties = true;
    } else if (arg === '--prefer-logical-utilities') {
      preferLogicalProperties = true;
      preferLogicalUtilities = true;
    } else if (arg === '--unused-css-selectors' || arg === '--unused-selectors') {
      unusedCssSelectors = true;
    } else if (arg === '--forbid-class-on-data-sf' && next !== undefined) {
      forbidClassesOnDataSf.push(next);
      i++;
    } else if (arg === '--check-dead-classes') {
      checkDeadClasses = true;
    } else if (arg === '--external-css' && next !== undefined) {
      externalCss.push(next);
      i++;
    } else if (arg === '--ignore-class-prefix' && next !== undefined) {
      ignoreClassPrefixes.push(next);
      i++;
    } else if (arg === '--ignore-class' && next !== undefined) {
      ignoreClasses.push(next);
      i++;
    } else if (arg === '--validate-slot-contracts') {
      validateSlotContracts = true;
    } else if (arg === '--warn-unstyled-siblings') {
      validateSlotContracts = true;
      warnUnstyledSiblings = true;
    } else if (arg === '--duplicates') {
      duplicates = true;
    } else if (arg === '--fuzzy') {
      fuzzy = true;
    } else if (arg === '--markup-duplicates') {
      markupDuplicates = true;
    } else if (arg === '--tokens') {
      tokensAudit = true;
    } else if (arg === '--exact-only') {
      exactOnly = true;
    } else if (arg === '--token-categories' && next !== undefined) {
      for (const rawCat of next.split(',').map((s) => s.trim().toLowerCase())) {
        if (rawCat === 'color' || rawCat === 'space' || rawCat === 'radius' || rawCat === 'text') {
          tokenCategories.push(rawCat);
        }
      }
      i++;
    } else if (arg === '--augment-helper') {
      augmentHelper = true;
    } else if (arg === '--no-augment-helper') {
      augmentHelper = false;
    } else if (arg === '--augment-jsx') {
      augmentJsx = true;
    } else if (arg === '--no-augment-jsx') {
      augmentJsx = false;
    } else if (arg === '--z-index') {
      zIndexAudit = true;
    } else if (arg === '--budget') {
      budgetAudit = true;
    } else if (arg === '--max-kb' && next !== undefined) {
      const parsed = Number.parseFloat(next);
      if (Number.isFinite(parsed) && parsed >= 0) maxKb = parsed;
      i++;
    } else if (arg === '--max-gzip-kb' && next !== undefined) {
      const parsed = Number.parseFloat(next);
      if (Number.isFinite(parsed) && parsed >= 0) maxGzipKb = parsed;
      i++;
    } else if (arg === '--max-selectors' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 1) maxSelectors = parsed;
      i++;
    } else if (arg === '--max-rules' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 1) maxRules = parsed;
      i++;
    } else if (arg === '--max-utility-pct' && next !== undefined) {
      const parsed = Number.parseFloat(next);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) maxUtilityPct = parsed;
      i++;
    } else if (arg === '--max-utility-kb' && next !== undefined) {
      const parsed = Number.parseFloat(next);
      if (Number.isFinite(parsed) && parsed >= 0) maxUtilityKb = parsed;
      i++;
    } else if (arg === '--min-declarations' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 2) minDeclarations = parsed;
      i++;
    } else if (arg === '--min-tokens' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 2) minTokens = parsed;
      i++;
    } else if (arg === '--min-occurrences' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 2) minOccurrences = parsed;
      i++;
    } else if ((arg === '--extract' || arg === '--extract-name') && next !== undefined) {
      extractName = next;
      i++;
    } else if (arg === '--limit' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 1) limit = parsed;
      i++;
    } else if (arg === '--write') {
      write = true;
    } else if (arg === '--files' && next !== undefined) {
      filesFilter.push(
        ...next
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      i++;
    } else if (arg === '--themes' && next !== undefined) {
      themesFilter.push(
        ...next
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      i++;
    } else if (arg === '--theme') {
      // Singular alias for `verify --theme <name>`, while staying safe as a boolean mode flag for `contrast --theme`
      if (next !== undefined && !next.startsWith('-')) {
        themesFilter.push(
          ...next
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        );
        i++;
      }
    } else if ((arg === '--dirs' || arg === '--dir') && next !== undefined) {
      for (const d of next.split(',').map((s) => s.trim())) {
        if (d === 'ltr' || d === 'rtl') dirsFilter.push(d);
      }
      i++;
    } else if (arg === '--browser' && next !== undefined) {
      browserPath = next;
      i++;
    } else if (arg === '--timeout' && next !== undefined) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed > 0) timeoutMs = parsed;
      i++;
    } else if (arg === '--check-duplicates') {
      checkDuplicates = true;
    } else if (arg === '--check-cascade-shadowing') {
      checkCascadeShadowing = true;
    } else if (arg === '--layout-safety') {
      layoutSafety = true;
    } else if (arg === '--unused-keyframes') {
      unusedKeyframes = true;
    } else if (arg === '--unused') {
      unused = true;
    } else if (arg === '--allow-file' && next !== undefined) {
      allowFiles.push(next);
      i++;
    } else if (arg === '--contrast-themes' && next !== undefined) {
      contrastThemesFile = next;
      i++;
    } else if (arg.startsWith('-') && arg.length > 1) {
      unknownFlags.push(arg);
      positionals.push(arg);
    } else {
      positionals.push(arg);
    }
  }

  return {
    templates,
    content,
    out,
    outSpecified,
    types,
    attribute,
    attributeSpecified,
    configPath,
    watch,
    symfony,
    fix,
    strict,
    check,
    ts,
    json,
    sarif,
    stdlib,
    css,
    computed,
    atLocation,
    capabilities,
    minify,
    sourceMap,
    sourceMapIncludeContent,
    includeHiddenReset,
    includeFocusReset,
    includeScriptLineHeight,
    includeInterpolateSize,
    treeShakeTemplates,
    safelist,
    autoMotionReduce,
    includeDefaultDarkTheme,
    rtlSelector,
    prependLayers,
    entries,
    forbidVarPrefixes,
    noImportant,
    noRawColors,
    noRawZIndex,
    preferAlphaPipe,
    preferColorPipe,
    noContainerOpacity,
    noInlineStyles,
    warnDynamicSf,
    maxFileLines,
    preferLogicalProperties,
    preferLogicalUtilities,
    unusedCssSelectors,
    forbidClassesOnDataSf,
    checkDeadClasses,
    externalCss,
    ignoreClassPrefixes,
    ignoreClasses,
    validateSlotContracts,
    warnUnstyledSiblings,
    duplicates,
    fuzzy,
    markupDuplicates,
    tokensAudit,
    exactOnly,
    tokenCategories,
    augmentHelper,
    augmentJsx,
    zIndexAudit,
    budgetAudit,
    maxKb,
    maxGzipKb,
    maxSelectors,
    maxRules,
    maxUtilityPct,
    maxUtilityKb,
    minDeclarations,
    minTokens,
    minOccurrences,
    extractName,
    limit,
    write,
    filesFilter,
    themesFilter,
    dirsFilter,
    browserPath,
    timeoutMs,
    checkDuplicates,
    checkCascadeShadowing,
    layoutSafety,
    unused,
    unusedKeyframes,
    allowFiles,
    contrastThemesFile,
    unknownFlags,
    positionals,
    rootDir,
  };
}

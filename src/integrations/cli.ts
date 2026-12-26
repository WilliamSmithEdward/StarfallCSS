#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  analyzeSymbolImpact,
  computeResolvedStyles,
  extractElementContextAtLine,
  generateCompactAgentContext,
  planRenameSymbol,
  type StarfallRefactorKind,
} from '../core/agent-tools.js';
import {
  applyMacroMatchFixes,
  auditStarfallDuplicates,
  lintCascadeShadowing,
  lintLayoutSafety,
} from '../core/auditor.js';
import { analyzeCssBudget, type StarfallBudgetLimits } from '../core/budget.js';
import { compileStarfallAst, resolveThemePalettes } from '../core/compiler.js';
import { convertTailwindMarkup, tailwindToTemplate } from '../core/converter.js';
import { migrateVanillaCssToStarfall } from '../core/css-migrate.js';
import {
  applyTokenizationFixes,
  auditFuzzyDuplicates,
  auditMarkupDuplicates,
  auditTokenization,
  auditZIndexStacking,
  findMatchingAbstractions,
} from '../core/dry-engine.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  extractDynamicSfWarnings,
  extractUtilityFirstLocations,
  tokenizeAttributeValue,
} from '../core/extractor.js';
import { formatStarfall, formatUnifiedDiff, StarfallFormatSafetyError } from '../core/formatter.js';
import {
  collectDefinedCssClasses,
  collectDomQueryClasses,
  findUnusedStarfallSymbols,
  lintContainerOpacity,
  lintDeadClasses,
  lintMarkupForbiddenClasses,
  lintNoInlineStyles,
  lintStarfallSource,
  lintTemplateSlotContracts,
  lintUnusedCssSelectors,
  removeUnusedThemeTokens,
  rewriteColorMixToPipe,
  rewritePhysicalToLogicalProperties,
  type StarfallLintConfig,
} from '../core/linter.js';
import { parseStarfall } from '../core/parser.js';
import { formatDiagnosticsAsSarif } from '../core/sarif.js';
import { DEFAULT_THEME_DARK, DEFAULT_THEME_LIGHT } from '../core/theme.js';
import type {
  CompileOptions,
  RuleStatement,
  StarfallAST,
  StarfallDiagnostic,
} from '../core/types.js';
import {
  analyzeStarfallAttribute,
  auditInlineAttributeContrast,
  auditThemeContrast,
  auditThemeContrastFromAst,
  evaluateContrastPair,
  findAttributeConflicts,
  fixStarfallAttribute,
  generateStrictStarfallTypes,
  generateTypesFromAst,
  inspectStarfallCapabilities,
  inspectStarfallSchema,
  inspectStarfallTemplate,
  validateStarfallAttribute,
  type StarfallAttributeConflict,
} from '../core/typegen.js';
import { deriveAccessibleBrandTokens, parseHexRgb } from '../helper/sf.js';
import { startStarfallLspServer } from '../lsp/server.js';
import {
  getContrastThemesFilePath,
  loadStarfallConfig,
  resolveContrastThemes,
  type StarfallConfig,
  type StarfallEntryConfig,
} from './config.js';
import { runHeadlessVerifyProbe } from './verify.js';
import {
  collectProjectFiles,
  formatDiagnostic,
  IGNORED_DIRS,
  isStarfallTemplateFile,
  loadScannedMarkup,
  loadStarfallTemplates,
  MARKUP_EXTENSIONS,
  normalizeDiagnosticFile,
  writeStarfallTypesIfChanged,
} from './fs-scan.js';

const STARTER_TEMPLATE = `// StarfallCSS Starter (Twig-inspired declarative CSS)
@import "starfall:ui";

@theme {
  // Set one brand seed color: Starfall auto-derives accessible Light/Dark button & accent tokens!
  $color.primary: #6366f1;
}

@template hero-card extends ui-card {
  @block surface {
    @parent;
    border-color: $color.primary | alpha(40%);
    box-shadow: $color.primary | elevation(md);
  }
}
`;

function printHelp(): void {
  console.log(
    [
      'StarfallCSS CLI',
      '',
      'Commands:',
      '  starfall init [file.sf.css]          Create a zero-boilerplate starter .sf.css file',
      '  starfall build [--watch] [--check] [--minify] [--sourcemap[=inline]] [--json] Compile (or CI-check) CSS',
      '  starfall check [--fix] [--strict] [--json] [--sarif] Validate templates, contrast, CSP & data-sf typos',
      '  starfall audit [--duplicates] [--fuzzy] [--markup-duplicates] [--tokens] [--z-index] [--unused-selectors] [--budget] [--fix] [--json] [--sarif] DRY, hygiene & budget audits',
      '  starfall find "<props or utilities>" [--limit <n>] [--stdlib] [--json] Reverse-search existing @template/@macro/@slot abstractions',
      '  starfall refactor rename <template|variant|slot|macro|token|interface> <old> <new> [--write] [--json] Atomic cross-file symbol rename',
      '  starfall impact <symbol> [--json]    Inspect transitive extends/@use/@include & markup blast radius',
      '  starfall context [--files <paths...>] [--compact] [--stdlib] [--json] Emit compact token-budgeted agent context summary',
      '  starfall types [--out <path>.d.ts] [--check] [--json] Generate or verify strict TypeScript declarations',
      '  starfall format [paths...] [--check] [--diff] [--json] Format (or check formatting of) .sf.css / .sf files',
      '  starfall explain "<data-sf>" [--computed] [--at <file>:<line>] [--json] [--css] Explain cascade tiers, computed styles & CSS',
      '  starfall schema [name] [--json] [--ts] [--stdlib] [--capabilities] Inspect templates, CSS, or compiler vocabulary',
      '  starfall migrate [path] [--css <file.css>] [--write] [--json] [--template <name> "<classes>"] Convert Tailwind or vanilla CSS',
      '  starfall contrast <fg> <bg> | --brand <hex> | --theme [--json] Check WCAG 2.1 contrast or audit @theme tokens',
      '  starfall verify [--themes <list>] [--dirs <list>] [--browser <path>] [--json] Headless browser layout/overflow probe',
      '  starfall lsp [--root <dir>]          Start the StarfallCSS Language Server over stdio (JSON-RPC 2.0)',
      '',
      'Options:',
      '  -t, --templates <path>   Path to .sf or .sf.css template file (auto-discovered when omitted)',
      '  -c, --content <path>     Directory or file to scan for markup tokens (default: .)',
      '  -o, --out <path>         Output CSS or .d.ts file path (default: starfall.css / starfall-types.d.ts)',
      '  -d, --types <path>       Optional output .d.ts file path for TypeScript autocomplete',
      '  -a, --attr <name>        HTML attribute name (default: data-sf)',
      '      --config <path>      Path to starfall.config.json (auto-discovered in cwd when omitted)',
      '  -w, --watch              Watch templates & markup files for instant rebuilds (starfall build)',
      '      --minify             Minify compiled CSS with deterministic cross-platform LF output',
      '      --sourcemap          Emit CSS Source Map v3 (<out>.map), or --sourcemap=inline for data URI',
      '      --no-sourcemap-content Omit sourcesContent embedding from Source Map v3',
      '      --tree-shake         Tree-shake unreachable templates, keyframes, and @theme tokens',
      '      --safelist <pattern> Pin matching template/keyframe/utility names under --tree-shake (repeatable)',
      '      --no-hidden-reset    Omit `[hidden] { display: none !important; }` from sf.reset',
      '      --focus-reset        Emit zero-specificity `:focus` / `:focus-visible` outline reset in sf.reset',
      '      --script-line-height Include built-in multi-script `:lang(...)` line-height guards in sf.reset',
      '      --interpolate-size   Emit `:root { interpolate-size: allow-keywords; }` in sf.reset',
      '      --budget             Report raw/gzip CSS size, @layer breakdown, layer ratios, and selector complexity (`starfall audit --budget`)',
      '      --max-kb <n>         Fail build or budget audit when raw CSS exceeds <n> KB',
      '      --max-gzip-kb <n>    Fail build or budget audit when gzipped CSS exceeds <n> KB',
      '      --max-selectors <n>  Fail build or budget audit when total CSS selectors exceed <n>',
      '      --max-rules <n>      Fail build or budget audit when total CSS rules exceed <n>',
      '      --max-utility-pct <n> Fail build or budget audit when @layer sf.utilities exceeds <n>% of total CSS bytes',
      '      --max-utility-kb <n> Fail build or budget audit when @layer sf.utilities exceeds <n> KB',
      '      --entry <spec>       Per-entry split build (`name=contentPath:outPath` or `contentPath:outPath`)',
      '      --auto-motion-reduce Auto-emit prefers-reduced-motion fallbacks for transitions/animations',
      '      --no-default-dark-theme Suppress built-in dark theme overrides (runtime CSS variable bridge)',
      '      --rtl-selector <mode> Selector mode for @rtl/@ltr: both, dir-pseudo, or attr',
      '      --prepend-layers <list> Comma-separated @layer names prepended ahead of sf.reset',
      '      --fix                Auto-repair markup typos and (with unusedTokens) unused @theme tokens',
      '      --strict             Fail `starfall check` on conflicts, WCAG contrast, and configured lint rules',
      '      --forbid-var-prefix <p> Disallow raw var(<prefix>*) outside allowlisted files (repeatable)',
      '      --no-important       Flag !important and | important declarations in .sf.css files',
      '      --no-raw-colors      Flag hardcoded hex/rgb/hsl colors outside @theme blocks',
      '      --max-file-lines <n> Flag .sf.css files exceeding <n> lines',
      '      --prefer-logical-properties Flag physical directional CSS properties in @template/@macro (auto-fixable with --fix)',
      '      --prefer-logical-utilities Also check physical properties in @layer sf.utilities and raw CSS',
      '      --unused-css-selectors Flag unused .class and #id selectors in @layer sf.utilities and raw CSS',
      '      --no-container-opacity Flag opacity < 1 on non-disabled template/container blocks',
      '      --forbid-class-on-data-sf <c> Flag unlayered class <c> placed on the same element as data-sf',
      '      --check-dead-classes Flag static CSS classes with no matching CSS rule on elements without data-sf',
      '      --external-css <path> External CSS file whose class selectors count as defined (repeatable)',
      '      --ignore-class-prefix <p> Class prefix to ignore in --check-dead-classes (repeatable)',
      '      --ignore-class <name> Class name or glob to ignore in --check-dead-classes (repeatable)',
      '      --validate-slot-contracts Validate required @slot / @contains contracts in markup',
      '      --warn-unstyled-siblings Warn on raw unstyled siblings inside slotted containers',
      '      --duplicates         Audit .sf.css files for @macro matches and duplicate declaration blocks (`starfall audit`)',
      '      --min-declarations <n> Minimum declarations per duplicate block group (default: 3)',
      '      --check-duplicates   Enable DRY macro-match and duplicate-block diagnostics in `starfall check`',
      '      --check-cascade-shadowing Detect same-layer modifier shadowing and cross-layer @template overrides',
      '      --layout-safety      Enable flexbox & truncation layout-safety lint pack (0px collapse, min-height/width: 0)',
      '      --no-raw-z-index     Flag raw numeric z-index declarations outside @theme blocks',
      '      --prefer-alpha-pipe  Flag verbose color-mix() expressions and rewrite to Starfall color pipes with --fix',
      '      --prefer-color-pipe  Flag verbose color-mix() for alpha(), darken(), lighten(), and mix() pipes',
      '      --no-inline-styles   Flag inline style="..." attributes and imperative .style.* mutations (strict CSP)',
      '      --warn-dynamic-sf    Warn when dynamic dataset.sf expressions cannot be statically tree-shaken',
      '      --fuzzy              Include partial/subset & parameterized DRY clusters (`starfall audit --fuzzy`)',
      '      --markup-duplicates  Detect repeated multi-token data-sf chains across markup (`starfall audit`)',
      '      --tokens             Reverse-match raw colors/spacing/radii/text to @theme $tokens (`starfall audit --tokens`)',
      '      --z-index            Audit resolved z-index stacking hierarchy across .sf.css modules (`starfall audit --z-index`)',
      '      --unused-selectors   Audit @layer sf.utilities and raw CSS for unused .class and #id selectors (`starfall audit`)',
      '      --sarif              Emit SARIF v2.1.0 JSON for GitHub Code Scanning (`starfall check` / `starfall audit`)',
      '      --computed           Show resolved winning CSS properties across all @layers (`starfall explain --computed`)',
      '      --at <file>:<line>   Resolve element data-sf and enclosing @slot context at file:line (`starfall explain`)',
      '      --unused             Report unused @theme tokens, @templates, @macros, and @keyframes',
      '      --allow-file <glob>  Allowlist file path/glob for CLI lint flags (repeatable)',
      '      --check              Check formatting (`starfall format`) or type freshness (`starfall types`)',
      '      --diff               Print unified diff of formatting changes without writing (`starfall format`)',
      '      --indent <n>         Spaces per indentation level for `starfall format` (default: 2)',
      '      --crlf               Emit CRLF line endings in `starfall format` (default: LF)',
      '      --ts                 Emit strict TypeScript declarations from `starfall schema --ts`',
      '      --json               Emit machine-readable JSON output',
      '      --stdlib             Include built-in starfall:ui stdlib templates in schema / types',
      '      --capabilities       Emit built-in layers, breakpoints, states, pipes & utility keys (`starfall schema`)',
      '      --template <name>    Refactor a Tailwind class string into a Twig-style `@template` (`starfall migrate`)',
      '      --css                Print compiled CSS output in `starfall explain`',
      '  -h, --help               Display this help message',
    ].join('\n')
  );
}

interface ParsedCliFlags {
  templates: string[];
  content: string[];
  out: string;
  outSpecified: boolean;
  types: string;
  attribute: string;
  attributeSpecified: boolean;
  configPath: string;
  watch: boolean;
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
  checkDuplicates: boolean;
  checkCascadeShadowing: boolean;
  layoutSafety: boolean;
  unused: boolean;
  unusedKeyframes: boolean;
  allowFiles: string[];
  positionals: string[];
  rootDir: string;
}

function parseEntryFlagSpec(spec: string): StarfallEntryConfig | null {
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

function parseFlags(args: string[], rootDir: string): ParsedCliFlags {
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
    } else if (arg === '--dirs' && next !== undefined) {
      for (const d of next.split(',').map((s) => s.trim())) {
        if (d === 'ltr' || d === 'rtl') dirsFilter.push(d);
      }
      i++;
    } else if (arg === '--browser' && next !== undefined) {
      browserPath = next;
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
    checkDuplicates,
    checkCascadeShadowing,
    layoutSafety,
    unused,
    unusedKeyframes,
    allowFiles,
    positionals,
    rootDir,
  };
}

function mergeLintConfig(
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

function resolveCompileOptionsFromConfig(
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
    contrastThemes: resolveContrastThemes(config, flags.rootDir),
    contrastPairs: config.contrastPairs,
  };
}

function createLineColCounter(source: string): (index: number) => { line: number; column: number } {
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

function runInitCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  const relTarget = flags.positionals[0] || 'starfall.sf.css';
  const absTarget = path.resolve(rootDir, relTarget);
  fs.mkdirSync(path.dirname(absTarget), { recursive: true });
  try {
    fs.writeFileSync(absTarget, STARTER_TEMPLATE, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      console.log(`Starter file already exists: ${relTarget}`);
      return 0;
    }
    throw err;
  }
  console.log(`Created ${relTarget} (run "npx starfall build" or add starfallVite() to compile).`);
  return 0;
}

function parseAtLocationFlag(raw: string): { file: string; line: number } | null {
  const trimmed = raw.trim();
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0 || lastColon === trimmed.length - 1) return null;
  const linePart = trimmed.slice(lastColon + 1);
  if (!/^\d+$/.test(linePart)) return null;
  const lineNum = Number.parseInt(linePart, 10);
  if (lineNum < 1) return null;
  return { file: trimmed.slice(0, lastColon), line: lineNum };
}

function runExplainCommand(flagArgs: string[], rootDir: string): number {
  const restFlags = parseFlags(flagArgs, rootDir);
  const { config } = loadStarfallConfig(rootDir, restFlags.configPath || undefined);
  const effectiveAttr = restFlags.attributeSpecified
    ? restFlags.attribute
    : (config.attribute ?? restFlags.attribute);
  const templatePaths = restFlags.templates.length > 0 ? restFlags.templates : config.templates;
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);

  let attrString = restFlags.positionals.join(' ');
  let parentTemplates: string[] = [];
  let tagName: string | undefined;
  let resolvedLocation: { file: string; line: number } | undefined;

  if (restFlags.atLocation) {
    const parsedAt = parseAtLocationFlag(restFlags.atLocation);
    if (!parsedAt) {
      console.error('Usage: starfall explain --at <file>:<line> [--computed] [--json]');
      return 1;
    }
    const absFile = path.resolve(rootDir, parsedAt.file);
    let fileContent: string;
    try {
      fileContent = fs.readFileSync(absFile, 'utf8');
    } catch {
      console.error(`File not found: ${parsedAt.file}`);
      return 1;
    }
    const knownTemplates = new Set(Object.keys(ast.templates));
    const ctx = extractElementContextAtLine(
      fileContent,
      parsedAt.line,
      effectiveAttr,
      knownTemplates
    );
    if (!ctx) {
      console.error(`No ${effectiveAttr} attribute found at ${parsedAt.file}:${parsedAt.line}.`);
      return 1;
    }
    attrString = ctx.attrValue;
    parentTemplates = ctx.parentTemplates;
    tagName = ctx.tagName;
    resolvedLocation = {
      file: path.relative(rootDir, absFile).replace(/\\/g, '/'),
      line: parsedAt.line,
    };
  }

  const analysis = analyzeStarfallAttribute(attrString, source, {
    attribute: effectiveAttr,
  });
  const includeComputed = restFlags.computed || Boolean(resolvedLocation);
  const computed = includeComputed
    ? computeResolvedStyles(attrString, ast, {
        parentTemplates,
        tagName,
        includeDefaultDarkTheme:
          restFlags.includeDefaultDarkTheme ?? config.includeDefaultDarkTheme,
      })
    : undefined;

  if (restFlags.json) {
    console.log(
      JSON.stringify(
        {
          ...analysis,
          ...(resolvedLocation ? { location: resolvedLocation, tagName } : {}),
          ...(computed ? { computed } : {}),
        },
        null,
        2
      )
    );
  } else {
    if (resolvedLocation) {
      const parentSummary =
        parentTemplates.length > 0 ? ` (parents: ${parentTemplates.join(' > ')})` : '';
      console.log(
        `Element at ${resolvedLocation.file}:${resolvedLocation.line}${tagName ? ` <${tagName}>` : ''}${parentSummary}: ${effectiveAttr}="${attrString}"`
      );
    }
    for (const item of analysis.tokens) {
      console.log(`[${item.layer}] ${item.token} -> ${item.detail}`);
    }
    for (const conflict of analysis.conflicts) {
      console.warn(
        `[conflict] ${conflict.property} (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner})`
      );
    }
    if (computed) {
      console.log(`\nComputed styles (${computed.properties.length} properties):`);
      for (const prop of computed.properties) {
        const themeNote =
          prop.lightValue || prop.darkValue
            ? ` [light: ${prop.lightValue ?? prop.value}${prop.darkValue && prop.darkValue !== prop.lightValue ? `, dark: ${prop.darkValue}` : ''}]`
            : '';
        const overrideNote =
          prop.overridden.length > 0
            ? ` (overrides ${prop.overridden.map((o) => `${o.value} @ sf.${o.layer}`).join(', ')})`
            : '';
        console.log(
          `  ${prop.property}: ${prop.value}${themeNote}  <- sf.${prop.layer} (${prop.source})${overrideNote}`
        );
      }
    }
    if (analysis.fixed) {
      console.log(`Suggested fix: ${analysis.fixed}`);
    }
    if (restFlags.css && analysis.css) {
      console.log(`\n${analysis.css}`);
    }
  }
  return analysis.ok ? 0 : 1;
}

function runTypesCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);
  const generated = generateStrictStarfallTypes(ast, { includeStdlib: flags.stdlib });

  const relOut = flags.outSpecified
    ? flags.out
    : flags.types || config.types || flags.positionals[0] || 'starfall-types.d.ts';
  const absOut = path.resolve(rootDir, relOut);

  if (flags.check) {
    let existing = '';
    let exists = true;
    try {
      existing = fs.readFileSync(absOut, 'utf8');
    } catch {
      exists = false;
    }
    const upToDate = exists && existing === generated.dts;
    if (flags.json) {
      console.log(
        JSON.stringify(
          {
            ok: upToDate,
            out: relOut,
            exists,
            stale: !upToDate,
            templates: generated.templates,
            tokens: generated.tokens,
          },
          null,
          2
        )
      );
    } else if (upToDate) {
      console.log(
        `Starfall types check passed: ${relOut} is up to date (${generated.templates.length} template(s), ${generated.tokens.length} token(s)).`
      );
    } else {
      console.error(
        exists
          ? `Starfall types check failed: ${relOut} is stale. Run "npx starfall types --out ${relOut}" to regenerate.`
          : `Starfall types check failed: ${relOut} does not exist. Run "npx starfall types --out ${relOut}" to generate.`
      );
    }
    return upToDate ? 0 : 1;
  }

  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  fs.writeFileSync(absOut, generated.dts, 'utf8');
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          out: relOut,
          templates: generated.templates,
          tokens: generated.tokens,
        },
        null,
        2
      )
    );
  } else {
    console.log(
      `Generated strict Starfall TypeScript types (${generated.templates.length} template(s), ${generated.tokens.length} token(s)) -> ${relOut}`
    );
  }
  return 0;
}

function runSchemaCommand(flagArgs: string[], rootDir: string): number {
  const schemaFlags = parseFlags(flagArgs, rootDir);
  const { config } = loadStarfallConfig(rootDir, schemaFlags.configPath || undefined);
  const templatePaths = schemaFlags.templates.length > 0 ? schemaFlags.templates : config.templates;
  const targetName = schemaFlags.positionals[0] ?? '';

  if (schemaFlags.ts) {
    const { source } = loadStarfallTemplates(rootDir, templatePaths);
    const generated = generateStrictStarfallTypes(source, { includeStdlib: schemaFlags.stdlib });
    if (schemaFlags.outSpecified) {
      const absOut = path.resolve(rootDir, schemaFlags.out);
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, generated.dts, 'utf8');
      if (schemaFlags.json) {
        console.log(
          JSON.stringify(
            {
              ok: true,
              out: schemaFlags.out,
              templates: generated.templates,
              tokens: generated.tokens,
            },
            null,
            2
          )
        );
      } else {
        console.log(`Generated strict Starfall TypeScript types -> ${schemaFlags.out}`);
      }
    } else {
      process.stdout.write(generated.dts);
    }
    return 0;
  }

  if (schemaFlags.capabilities && !targetName) {
    const caps = inspectStarfallCapabilities();
    if (schemaFlags.json) {
      console.log(JSON.stringify(caps, null, 2));
    } else {
      console.log(`Layers: ${caps.layers.join(' -> ')}`);
      console.log(
        `Breakpoints: ${Object.keys(caps.breakpoints)
          .map((b) => `@${b}`)
          .join(', ')}`
      );
      console.log(
        `Containers: ${Object.keys(caps.containers)
          .map((c) => `@${c}`)
          .join(', ')}`
      );
      console.log(`States (${caps.states.length}): ${caps.states.join(', ')}`);
      console.log(`At-modifiers (${caps.atModifiers.length}): ${caps.atModifiers.join(', ')}`);
      console.log(`Pipe filters (${caps.pipes.length}): ${caps.pipes.join(', ')}`);
      console.log(`Utility keys (${caps.utilityKeys.length}): ${caps.utilityKeys.join(', ')}`);
    }
    return 0;
  }

  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  if (targetName) {
    const inspected = inspectStarfallTemplate(targetName, source, {
      attribute: schemaFlags.attribute,
    });
    if (schemaFlags.json) {
      console.log(JSON.stringify(inspected, null, 2));
    } else if (!inspected.found) {
      console.error(
        `Unknown template "${targetName}".${inspected.suggestion ? ` Did you mean "${inspected.suggestion}"?` : ''}`
      );
    } else {
      const tpl = inspected.template!;
      console.log(`Template: ${tpl.name}${tpl.extends ? ` extends ${tpl.extends}` : ''}`);
      if (tpl.params.length > 0) console.log(`  params: ${tpl.params.join(', ')}`);
      if (tpl.variants.length > 0) console.log(`  variants: ${tpl.variants.join(', ')}`);
      if (tpl.blocks.length > 0) console.log(`  blocks: ${tpl.blocks.join(', ')}`);
      if (tpl.slots.length > 0) console.log(`  slots: ${tpl.slots.join(', ')}`);
      if (tpl.requiredSlots && tpl.requiredSlots.length > 0) {
        console.log(`  required slots: ${tpl.requiredSlots.join(', ')}`);
      }
      if (tpl.contains && tpl.contains.length > 0) {
        console.log(`  contains: ${tpl.contains.join(', ')}`);
      }
      if (tpl.vars.length > 0) console.log(`  vars: ${tpl.vars.join(', ')}`);
      if (inspected.css) console.log(`\n${inspected.css}`);
    }
    return inspected.found ? 0 : 1;
  }

  const schema = inspectStarfallSchema(source, { includeStdlib: schemaFlags.stdlib });
  if (schemaFlags.json) {
    console.log(JSON.stringify(schema, null, 2));
  } else {
    console.log(
      `Templates (${schema.templates.length}${schemaFlags.stdlib ? ', including starfall:ui' : ', project only; pass --stdlib for starfall:ui'}):`
    );
    for (const tpl of schema.templates) {
      const parts: string[] = [];
      if (tpl.abstract) parts.push('abstract');
      if (tpl.extends) parts.push(`extends ${tpl.extends}`);
      if (tpl.implements && tpl.implements.length > 0) {
        parts.push(`implements ${tpl.implements.join(', ')}`);
      }
      if (tpl.params.length > 0) parts.push(`params(${tpl.params.join(', ')})`);
      if (tpl.variants.length > 0) parts.push(`variants: ${tpl.variants.join(', ')}`);
      if (tpl.blocks.length > 0) parts.push(`blocks: ${tpl.blocks.join(', ')}`);
      if (tpl.slots.length > 0) parts.push(`slots: ${tpl.slots.join(', ')}`);
      if (tpl.contains && tpl.contains.length > 0) {
        parts.push(`contains: ${tpl.contains.join(', ')}`);
      }
      console.log(`  - ${tpl.name}${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
    if (schema.interfaces && schema.interfaces.length > 0) {
      console.log(`Interfaces (${schema.interfaces.length}):`);
      for (const iface of schema.interfaces) {
        const parts: string[] = [];
        if (iface.extends && iface.extends.length > 0) {
          parts.push(`extends ${iface.extends.join(', ')}`);
        }
        if (iface.slots.length > 0) parts.push(`slots: ${iface.slots.join(', ')}`);
        if (iface.variants.length > 0) parts.push(`variants: ${iface.variants.join(', ')}`);
        if (iface.states.length > 0) parts.push(`states: ${iface.states.join(', ')}`);
        if (iface.implementors.length > 0) {
          parts.push(`implementors: ${iface.implementors.join(', ')}`);
        }
        console.log(`  - ${iface.name}${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
      }
    }
    if (schema.macros.length > 0) {
      console.log(`Macros (${schema.macros.length}):`);
      for (const m of schema.macros) {
        const sig = m.params
          .map((p) => (p.defaultValue ? `${p.name}: ${p.defaultValue}` : p.name))
          .join(', ');
        console.log(`  - ${m.name}(${sig})`);
      }
    }
    const defaultTokens = Object.keys(schema.themeTokens.default).length;
    const lightTokens = Object.keys(schema.themeTokens.light).length;
    const darkTokens = Object.keys(schema.themeTokens.dark).length;
    console.log(`Theme tokens: ${defaultTokens} default, ${lightTokens} light, ${darkTokens} dark`);
    console.log(`Layers: ${schema.layers.join(' -> ')}`);
  }
  return 0;
}

function runMigrateCommand(flagArgs: string[], rootDir: string): number {
  const writeInPlace = flagArgs.includes('--write') || flagArgs.includes('-w');
  const jsonOutput = flagArgs.includes('--json');

  // Vanilla CSS -> Starfall `.sf.css` starter codemod (`starfall migrate --css <file.css>`, #118.7)
  const cssFlagIdx = flagArgs.indexOf('--css');
  if (cssFlagIdx !== -1) {
    const cssInput = flagArgs[cssFlagIdx + 1] ?? '';
    if (!cssInput || cssInput.startsWith('-')) {
      console.error(
        'Usage: starfall migrate --css <file.css> [--out <file.sf.css>] [--write] [--json]'
      );
      return 1;
    }
    const absCss = path.resolve(rootDir, cssInput);
    let rawCss: string;
    try {
      rawCss = fs.readFileSync(absCss, 'utf8');
    } catch {
      console.error(`CSS file not found: ${cssInput}`);
      return 1;
    }
    const migrated = migrateVanillaCssToStarfall(rawCss);

    const outFlagIdx = flagArgs.findIndex((a) => a === '-o' || a === '--out');
    const explicitOut = outFlagIdx !== -1 ? flagArgs[outFlagIdx + 1] : undefined;
    let writtenOut: string | undefined;
    if (explicitOut || writeInPlace) {
      const defaultOut = absCss.endsWith('.css')
        ? `${absCss.slice(0, -4)}.sf.css`
        : `${absCss}.sf.css`;
      const absOut = explicitOut ? path.resolve(rootDir, explicitOut) : defaultOut;
      fs.mkdirSync(path.dirname(absOut), { recursive: true });
      fs.writeFileSync(absOut, migrated.sfCss, 'utf8');
      writtenOut = path.relative(rootDir, absOut).replace(/\\/g, '/');
    }

    if (jsonOutput) {
      console.log(
        JSON.stringify(
          {
            input: path.relative(rootDir, absCss).replace(/\\/g, '/'),
            ...(writtenOut ? { out: writtenOut } : {}),
            ...migrated,
          },
          null,
          2
        )
      );
    } else if (writtenOut) {
      console.log(
        `Migrated ${cssInput} -> ${writtenOut} (${Object.keys(migrated.extractedTokens).length} token(s), ${migrated.extractedMacros.length} macro(s), ${migrated.extractedTemplates.length} template(s), ${migrated.layeredRulesCount} layered rule(s)).`
      );
    } else {
      process.stdout.write(migrated.sfCss);
    }
    return 0;
  }

  const tplFlagIdx = flagArgs.indexOf('--template');
  if (tplFlagIdx !== -1) {
    const tplName = flagArgs[tplFlagIdx + 1] ?? '';
    const rawClasses = flagArgs
      .filter(
        (a, idx) =>
          idx !== tplFlagIdx &&
          idx !== tplFlagIdx + 1 &&
          a !== '--write' &&
          a !== '-w' &&
          a !== '--json'
      )
      .join(' ')
      .trim();
    if (!tplName || !rawClasses) {
      console.error('Usage: starfall migrate --template <name> "<tailwind-classes>" [--json]');
      return 1;
    }
    const refactored = tailwindToTemplate(tplName, rawClasses);
    if (jsonOutput) {
      console.log(
        JSON.stringify(
          {
            name: tplName,
            templateCss: refactored.templateCss,
            usageHtml: refactored.usageHtml,
            unmapped: refactored.conversion.unmapped,
          },
          null,
          2
        )
      );
    } else {
      console.log(refactored.templateCss);
      console.log(`\n// Usage:\n// ${refactored.usageHtml}`);
    }
    return 0;
  }

  const targetArgs = flagArgs.filter((a) => !a.startsWith('-'));
  const scanned = loadScannedMarkup(rootDir, targetArgs.length > 0 ? targetArgs : undefined);
  let touchedFiles = 0;
  let totalAttrs = 0;
  let totalClassesBefore = 0;
  let totalTokensAfter = 0;
  const migratedFiles: Array<{
    file: string;
    convertedAttributes: number;
    classesBefore: number;
    tokensAfter: number;
    unmapped: string[];
  }> = [];

  for (const { filePath, content } of scanned) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.ts' || ext === '.js') continue;
    const migrated = convertTailwindMarkup(content);
    if (migrated.convertedAttributes > 0) {
      touchedFiles++;
      totalAttrs += migrated.convertedAttributes;
      totalClassesBefore += migrated.classesBefore;
      totalTokensAfter += migrated.tokensAfter;
      const relFile = path.relative(rootDir, filePath);
      migratedFiles.push({
        file: relFile,
        convertedAttributes: migrated.convertedAttributes,
        classesBefore: migrated.classesBefore,
        tokensAfter: migrated.tokensAfter,
        unmapped: migrated.unmapped,
      });
      if (writeInPlace) {
        fs.writeFileSync(filePath, migrated.code, 'utf8');
      }
      if (!jsonOutput) {
        console.log(
          `${writeInPlace ? 'Migrated' : 'Would migrate'} ${relFile} (${migrated.convertedAttributes} attribute(s): ${migrated.classesBefore} classes -> ${migrated.tokensAfter} tokens)`
        );
      }
    }
  }

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          dryRun: !writeInPlace,
          touchedFiles,
          convertedAttributes: totalAttrs,
          classesBefore: totalClassesBefore,
          tokensAfter: totalTokensAfter,
          files: migratedFiles,
        },
        null,
        2
      )
    );
    return 0;
  }

  if (touchedFiles === 0) {
    console.log('No Tailwind class/className attributes found to migrate.');
  } else if (!writeInPlace) {
    console.log(
      `Dry run complete (${totalAttrs} attribute(s) across ${touchedFiles} file(s)). Re-run with --write to save changes.`
    );
  }
  return 0;
}

function runCheckCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;
  const lintConfig = mergeLintConfig(config.lint, flags);
  const compileOpts = resolveCompileOptionsFromConfig(config, flags);

  const { files: templateFiles, source: templateSource } = loadStarfallTemplates(
    rootDir,
    templatePaths
  );
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
  const templateAst = parseStarfall(templateSource);
  const compiled = compileStarfallAst(templateAst, {
    ...compileOpts,
    attribute: effectiveAttr,
    content: scannedMarkup.map((m) => m.content),
  });
  const typegen = generateTypesFromAst(templateAst, {
    attribute: effectiveAttr,
    augmentJsx: false,
  });

  const silentHuman = flags.json || flags.sarif;
  const collectedDiagnostics: StarfallDiagnostic[] = [];
  const collectedConflicts: Array<StarfallAttributeConflict & { file: string; line: number }> = [];
  const appliedReplacements: Array<{ file: string; line: number; from: string; to: string }> = [];
  const removedUnusedTokens: Array<{ file: string; token: string }> = [];
  let fixedCount = 0;
  let fixedFiles = 0;

  for (const diag of compiled.diagnostics) {
    const normalized: StarfallDiagnostic = {
      ...diag,
      file: normalizeDiagnosticFile(diag.file, rootDir),
    };
    collectedDiagnostics.push(normalized);
    if (!silentHuman) {
      console.warn(formatDiagnostic(diag, rootDir, 'template'));
    }
  }

  // Run configurable `.sf.css` lint rules (forbidVarPrefixes, noImportant, noRawColors, noRawZIndex, preferAlphaPipe/preferColorPipe, maxFileLines, preferLogicalProperties)
  const preferColorPipeEnabled = Boolean(
    (lintConfig.preferColorPipe &&
      (lintConfig.preferColorPipe === true || lintConfig.preferColorPipe.enabled !== false)) ||
    (lintConfig.preferAlphaPipe &&
      (lintConfig.preferAlphaPipe === true || lintConfig.preferAlphaPipe.enabled !== false))
  );
  const preferColorPipeAlphaOnly =
    !(
      lintConfig.preferColorPipe &&
      (lintConfig.preferColorPipe === true || lintConfig.preferColorPipe.enabled !== false)
    ) &&
    typeof lintConfig.preferAlphaPipe === 'object' &&
    lintConfig.preferAlphaPipe !== null &&
    lintConfig.preferAlphaPipe.alphaOnly === true;
  const preferLogicalEnabled = Boolean(
    lintConfig.preferLogicalProperties &&
    (lintConfig.preferLogicalProperties === true ||
      lintConfig.preferLogicalProperties.enabled !== false)
  );
  const preferLogicalIncludeUtilities =
    typeof lintConfig.preferLogicalProperties === 'object' &&
    lintConfig.preferLogicalProperties !== null &&
    lintConfig.preferLogicalProperties.includeUtilities === true;

  const templateFileSources: Array<{ absPath: string; file: string; content: string }> = [];
  for (const absPath of templateFiles) {
    const relFile = path.relative(rootDir, absPath).replace(/\\/g, '/');
    let rawContent: string;
    try {
      rawContent = fs.readFileSync(absPath, 'utf8');
    } catch {
      continue;
    }
    let fileFixed = false;
    if (flags.fix && preferColorPipeEnabled) {
      const rewritten = rewriteColorMixToPipe(rawContent, { alphaOnly: preferColorPipeAlphaOnly });
      if (rewritten.replacedCount > 0) {
        rawContent = rewritten.output;
        fixedCount += rewritten.replacedCount;
        fileFixed = true;
      }
    }
    if (flags.fix && preferLogicalEnabled) {
      const rewrittenLogical = rewritePhysicalToLogicalProperties(rawContent, {
        includeUtilities: preferLogicalIncludeUtilities,
      });
      if (rewrittenLogical.replacedCount > 0) {
        rawContent = rewrittenLogical.output;
        fixedCount += rewrittenLogical.replacedCount;
        fileFixed = true;
      }
    }
    if (fileFixed) {
      fs.writeFileSync(absPath, rawContent, 'utf8');
      fixedFiles++;
    }
    templateFileSources.push({ absPath, file: relFile, content: rawContent });
    for (const lintDiag of lintStarfallSource(rawContent, relFile, lintConfig)) {
      collectedDiagnostics.push(lintDiag);
      if (!silentHuman) {
        console.warn(formatDiagnostic(lintDiag, rootDir));
      }
    }
  }

  // Optional container opacity lint rule (#128)
  if (
    lintConfig.noContainerOpacity &&
    (lintConfig.noContainerOpacity === true || lintConfig.noContainerOpacity.enabled !== false)
  ) {
    for (const d of lintContainerOpacity(templateAst, lintConfig.noContainerOpacity)) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  // Optional unused CSS selectors detector (#125)
  if (
    lintConfig.unusedCssSelectors &&
    (lintConfig.unusedCssSelectors === true || lintConfig.unusedCssSelectors.enabled !== false)
  ) {
    for (const d of lintUnusedCssSelectors(
      templateFileSources.map((f) => ({ file: f.file, content: f.content })),
      scannedMarkup.map((m) => m.content),
      lintConfig.unusedCssSelectors,
      { safelist: compileOpts.safelist }
    )) {
      collectedDiagnostics.push(d);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  // Optional AST-level audits: DRY duplicates (#109), cascade shadowing (#110), and flexbox layout safety (#111)
  if (
    lintConfig.noDuplicates &&
    (lintConfig.noDuplicates === true || lintConfig.noDuplicates.enabled !== false)
  ) {
    const dupOpts = typeof lintConfig.noDuplicates === 'object' ? lintConfig.noDuplicates : {};
    let dupAudit = auditStarfallDuplicates(templateAst, dupOpts);

    if (flags.fix && dupAudit.macroMatches.length > 0) {
      const byFile = new Map<string, typeof dupAudit.macroMatches>();
      for (const m of dupAudit.macroMatches) {
        if (!m.file) continue;
        const absFile = path.resolve(rootDir, m.file);
        const list = byFile.get(absFile) ?? [];
        list.push(m);
        byFile.set(absFile, list);
      }
      let anyMacroFixed = false;
      for (const [absFile, matches] of byFile) {
        try {
          const orig = fs.readFileSync(absFile, 'utf8');
          const res = applyMacroMatchFixes(orig, matches);
          if (res.replacedCount > 0) {
            fs.writeFileSync(absFile, res.output, 'utf8');
            fixedFiles++;
            fixedCount += res.replacedCount;
            anyMacroFixed = true;
          }
        } catch {
          // Skip unreadable file
        }
      }
      if (anyMacroFixed) {
        const reloaded = loadStarfallTemplates(rootDir, templatePaths);
        dupAudit = auditStarfallDuplicates(parseStarfall(reloaded.source), dupOpts);
      }
    }

    for (const d of dupAudit.diagnostics) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  if (
    lintConfig.cascadeShadowing &&
    (lintConfig.cascadeShadowing === true || lintConfig.cascadeShadowing.enabled !== false)
  ) {
    for (const d of lintCascadeShadowing(templateAst, lintConfig.cascadeShadowing)) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  if (
    lintConfig.layoutSafety &&
    (lintConfig.layoutSafety === true || lintConfig.layoutSafety.enabled !== false)
  ) {
    for (const d of lintLayoutSafety(templateAst, lintConfig.layoutSafety)) {
      const normalized: StarfallDiagnostic = {
        ...d,
        file: normalizeDiagnosticFile(d.file, rootDir),
      };
      collectedDiagnostics.push(normalized);
      if (!silentHuman) {
        console.warn(formatDiagnostic(d, rootDir));
      }
    }
  }

  const escapedAttr = effectiveAttr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const staticAttrRe = new RegExp(`((?:^|\\s)${escapedAttr}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'g');

  const palettes = flags.strict ? resolveThemePalettes(templateAst, compileOpts) : null;

  // Prepare dead-class lookup tables once when `noDeadClasses` is enabled
  let deadClassDefined: Set<string> | null = null;
  let deadClassDomHooks: Set<string> | null = null;
  let deadClassCandidates: { templates: string[]; slots: string[] } | null = null;
  if (
    lintConfig.noDeadClasses &&
    (lintConfig.noDeadClasses === true || lintConfig.noDeadClasses.enabled !== false)
  ) {
    const cssTexts: string[] = [compiled.css];
    const extPaths =
      typeof lintConfig.noDeadClasses === 'object'
        ? (lintConfig.noDeadClasses.externalCss ?? [])
        : [];
    for (const extPath of extPaths) {
      const absExt = path.resolve(rootDir, extPath);
      try {
        cssTexts.push(fs.readFileSync(absExt, 'utf8'));
      } catch {
        // Ignore unreadable external CSS path
      }
    }
    deadClassDefined = collectDefinedCssClasses(cssTexts);
    deadClassDomHooks = collectDomQueryClasses(scannedMarkup.map((m) => m.content));
    deadClassCandidates = {
      templates: typegen.schema.filter((s) => !s.isStdlib).map((s) => s.name),
      slots: [...new Set(typegen.schema.flatMap((s) => s.slots))],
    };
  }

  const templateHasHoverLift = (
    ast: StarfallAST,
    tplName: string,
    visited = new Set<string>()
  ): boolean => {
    if (visited.has(tplName) || !Object.hasOwn(ast.templates, tplName)) return false;
    visited.add(tplName);
    const tpl = ast.templates[tplName];
    for (const st of tpl.states) {
      if (st.name === 'hover') {
        for (const s of st.statements) {
          if (
            s.kind === 'declaration' &&
            s.property.toLowerCase() === 'transform' &&
            s.value.toLowerCase().includes('translatey')
          ) {
            return true;
          }
        }
      }
    }
    return tpl.extends ? templateHasHoverLift(ast, tpl.extends, visited) : false;
  };

  const stmtSetsPointer = (stmts: RuleStatement[]): boolean =>
    stmts.some(
      (s) =>
        (s.kind === 'declaration' &&
          s.property.toLowerCase() === 'cursor' &&
          s.value.trim().toLowerCase() === 'pointer') ||
        (s.kind === 'apply' && s.tokens.some((t) => t === 'pointer' || t === 'cursor:pointer'))
    );

  const templateHasPointer = (
    ast: StarfallAST,
    tplName: string,
    visited = new Set<string>()
  ): boolean => {
    if (visited.has(tplName) || !Object.hasOwn(ast.templates, tplName)) return false;
    visited.add(tplName);
    const tpl = ast.templates[tplName];
    if (stmtSetsPointer(tpl.baseStatements)) return true;
    for (const bName of tpl.blockOrder) {
      if (tpl.blocks[bName] && stmtSetsPointer(tpl.blocks[bName].statements)) return true;
    }
    for (const u of tpl.uses) {
      if (templateHasPointer(ast, u, visited)) return true;
    }
    return tpl.extends ? templateHasPointer(ast, tpl.extends, visited) : false;
  };

  for (const { filePath, content } of scannedMarkup) {
    const ext = path.extname(filePath).toLowerCase();
    const isScriptOnly = ext === '.ts' || ext === '.js';
    const relFile = path.relative(rootDir, filePath);
    let activeContent = content;

    if (flags.fix && !isScriptOnly) {
      let fileChanged = false;
      const getFixPos = createLineColCounter(activeContent);
      const updatedContent = activeContent.replace(
        staticAttrRe,
        (fullMatch, prefix: string, dqVal?: string, sqVal?: string, offset?: number) => {
          const quote = dqVal !== undefined ? '"' : "'";
          const rawAttr = dqVal ?? sqVal ?? '';
          if (rawAttr.includes('{') || rawAttr.includes('<%')) return fullMatch;

          const repaired = fixStarfallAttribute(rawAttr, typegen);
          if (repaired.replacements.length > 0) {
            fileChanged = true;
            fixedCount += repaired.replacements.length;
            const { line: ln } = getFixPos(typeof offset === 'number' ? offset : 0);
            for (const r of repaired.replacements) {
              appliedReplacements.push({ file: relFile, line: ln, from: r.from, to: r.to });
            }
            return `${prefix}${quote}${repaired.fixed}${quote}`;
          }
          return fullMatch;
        }
      );

      if (fileChanged) {
        fixedFiles++;
        activeContent = updatedContent;
        fs.writeFileSync(filePath, updatedContent, 'utf8');
      }
    }

    const seenFileLineToken = new Set<string>();
    const getSpanPos = createLineColCounter(activeContent);
    const spans = extractCheckableSpans(activeContent, effectiveAttr);
    for (const span of spans) {
      const { line: ln, column: col } = getSpanPos(span.offset);
      const attrDiags = validateStarfallAttribute(span.attrValue, typegen, {
        file: relFile,
        line: ln,
        column: col,
      });
      for (const d of attrDiags) {
        const dedupeKey = `${ln}:${d.token ?? d.message}`;
        if (seenFileLineToken.has(dedupeKey)) continue;
        seenFileLineToken.add(dedupeKey);
        collectedDiagnostics.push(d);
        if (!silentHuman) {
          console.warn(formatDiagnostic(d, rootDir));
        }
      }
      if (span.isStaticAttribute) {
        for (const conflict of findAttributeConflicts(span.attrValue)) {
          collectedConflicts.push({ file: relFile, line: ln, ...conflict });
          if (flags.strict && !silentHuman) {
            console.warn(
              `[${relFile}:${ln}:${col}] Conflict on ${conflict.property} (${conflict.scope}): ${conflict.tokens.join(', ')} (winner: ${conflict.winner})`
            );
          }
        }

        if (flags.strict && palettes) {
          for (const d of auditInlineAttributeContrast(span.attrValue, palettes, {
            file: relFile,
            line: ln,
            column: col,
          })) {
            collectedDiagnostics.push(d);
            if (!silentHuman) console.warn(formatDiagnostic(d, rootDir));
          }

          if (span.hostTag) {
            const expanded = tokenizeAttributeValue(span.attrValue).flatMap((t) =>
              expandGroupedTokens(t)
            );
            const usedTemplates = expanded
              .map((t) => t.split('(')[0])
              .filter((t) => Object.hasOwn(templateAst.templates, t));
            const hasPointerToken =
              expanded.some(
                (t) =>
                  t === 'pointer' ||
                  t === 'cursor:pointer' ||
                  t === 'cursor:not-allowed' ||
                  t === 'cursor:default'
              ) || usedTemplates.some((t) => templateHasPointer(templateAst, t));

            if (
              span.hostTag === 'button' &&
              !hasPointerToken &&
              !expanded.some((t) => t.startsWith('@'))
            ) {
              const diag: StarfallDiagnostic = {
                level: 'warning',
                code: 'SF_INTERACTIVE_A11Y',
                token: 'pointer',
                file: relFile,
                line: ln,
                column: col,
                suggestion: 'pointer',
                message: `<button> at ${relFile}:${ln}:${col} has no pointer cursor utility or button template. Add "pointer" or extend "ui-btn".`,
              };
              collectedDiagnostics.push(diag);
              if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
            }

            if ((span.hostTag === 'div' || span.hostTag === 'section') && !hasPointerToken) {
              const head = span.hostTagHead ?? '';
              const isInteractiveHost =
                /\brole\s*=\s*["']button["']/i.test(head) || /\btabindex\s*=/i.test(head);
              if (!isInteractiveHost) {
                const liftTpl = usedTemplates.find((t) => templateHasHoverLift(templateAst, t));
                if (liftTpl) {
                  const diag: StarfallDiagnostic = {
                    level: 'warning',
                    code: 'SF_INTERACTIVE_A11Y',
                    token: liftTpl,
                    file: relFile,
                    line: ln,
                    message: `Static <${span.hostTag}> uses hover-lift template "${liftTpl}" without being a link/button or declaring role="button"/tabindex. Use a non-lifting card template or convert to <a>/<button>.`,
                  };
                  collectedDiagnostics.push(diag);
                  if (!silentHuman) console.warn(`[${relFile}:${ln}] ${diag.message}`);
                }
              }
            }
          }
        }
      }
    }

    if (lintConfig.forbidClassesOnDataSf) {
      for (const clsDiag of lintMarkupForbiddenClasses(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr,
        lintConfig.forbidClassesOnDataSf
      )) {
        collectedDiagnostics.push(clsDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(clsDiag, rootDir));
        }
      }
    }

    if (deadClassDefined && deadClassDomHooks && deadClassCandidates && lintConfig.noDeadClasses) {
      for (const deadDiag of lintDeadClasses(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr,
        deadClassDefined,
        deadClassDomHooks,
        deadClassCandidates,
        lintConfig.noDeadClasses
      )) {
        collectedDiagnostics.push(deadDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(deadDiag, rootDir));
        }
      }
    }

    if (lintConfig.noInlineStyles) {
      for (const styleDiag of lintNoInlineStyles(
        activeContent,
        relFile.replace(/\\/g, '/'),
        lintConfig.noInlineStyles
      )) {
        collectedDiagnostics.push(styleDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(styleDiag, rootDir));
        }
      }
    }

    if (
      lintConfig.warnDynamicSf &&
      (lintConfig.warnDynamicSf === true || lintConfig.warnDynamicSf.enabled !== false)
    ) {
      for (const dynDiag of extractDynamicSfWarnings(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr
      )) {
        collectedDiagnostics.push(dynDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(dynDiag, rootDir));
        }
      }
    }

    if (!isScriptOnly) {
      for (const slotDiag of lintTemplateSlotContracts(
        activeContent,
        relFile.replace(/\\/g, '/'),
        effectiveAttr,
        typegen.schema,
        lintConfig.validateSlotContracts
      )) {
        collectedDiagnostics.push(slotDiag);
        if (!silentHuman) {
          console.warn(formatDiagnostic(slotDiag, rootDir));
        }
      }
    }
  }

  // Optional unused tokens / templates / macros / keyframes lint rules (plus safe `--fix` removal of unused @theme tokens)
  const checkUnusedTokens = Boolean(
    lintConfig.unusedTokens &&
    (lintConfig.unusedTokens === true || lintConfig.unusedTokens.enabled !== false)
  );
  const checkUnusedTemplates = Boolean(
    lintConfig.unusedTemplates &&
    (lintConfig.unusedTemplates === true || lintConfig.unusedTemplates.enabled !== false)
  );
  const checkUnusedMacros = Boolean(
    lintConfig.unusedMacros &&
    (lintConfig.unusedMacros === true || lintConfig.unusedMacros.enabled !== false)
  );
  const checkUnusedKeyframes = Boolean(
    lintConfig.unusedKeyframes &&
    (lintConfig.unusedKeyframes === true || lintConfig.unusedKeyframes.enabled !== false)
  );

  if (checkUnusedTokens || checkUnusedTemplates || checkUnusedMacros || checkUnusedKeyframes) {
    const unusedReport = findUnusedStarfallSymbols(
      templateAst,
      templateFileSources.map((f) => ({ file: f.file, content: f.content })),
      scannedMarkup.map((m) => m.content),
      effectiveAttr
    );

    if (checkUnusedTokens) {
      const removedNames = new Set<string>();
      if (flags.fix && unusedReport.unusedTokens.length > 0) {
        const targetNames = new Set(unusedReport.unusedTokens.map((t) => t.name));
        for (const srcEntry of templateFileSources) {
          const cleaned = removeUnusedThemeTokens(srcEntry.content, targetNames);
          if (cleaned.removed.length > 0) {
            fs.writeFileSync(srcEntry.absPath, cleaned.output, 'utf8');
            fixedFiles++;
            fixedCount += cleaned.removed.length;
            for (const tokName of cleaned.removed) {
              removedNames.add(tokName);
              removedUnusedTokens.push({ file: srcEntry.file, token: `$${tokName}` });
            }
          }
        }
      }

      for (const ut of unusedReport.unusedTokens) {
        if (removedNames.has(ut.name)) continue;
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_TOKEN',
          token: `$${ut.name}`,
          file: ut.file,
          line: ut.line,
          column: ut.column,
          message: `Unused @theme token "$${ut.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }

    if (checkUnusedTemplates) {
      for (const ut of unusedReport.unusedTemplates) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_TEMPLATE',
          token: ut.name,
          file: normalizeDiagnosticFile(ut.file, rootDir),
          line: ut.line,
          column: ut.column,
          message: `Unused @template "${ut.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }

    if (checkUnusedMacros) {
      for (const um of unusedReport.unusedMacros) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_MACRO',
          token: um.name,
          file: normalizeDiagnosticFile(um.file, rootDir),
          line: um.line,
          column: um.column,
          message: `Unused @macro "${um.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }

    if (checkUnusedKeyframes) {
      for (const uk of unusedReport.unusedKeyframes) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_UNUSED_KEYFRAME',
          token: uk.name,
          file: normalizeDiagnosticFile(uk.file, rootDir),
          line: uk.line,
          column: uk.column,
          message: `Unused @keyframes "${uk.name}".`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) console.warn(formatDiagnostic(diag, rootDir));
      }
    }
  }

  if (flags.strict) {
    const contrastAudit = auditThemeContrastFromAst(templateAst, {
      includeDefaultDarkTheme: compileOpts.includeDefaultDarkTheme,
      contrastThemes: compileOpts.contrastThemes,
      contrastPairs: compileOpts.contrastPairs,
    });
    for (const check of contrastAudit.checks) {
      if (!check.aaNormal) {
        const diag: StarfallDiagnostic = {
          level: 'warning',
          code: 'SF_CONTRAST_FAILURE',
          token: `[${check.mode}] ${check.pair}`,
          suggestion: check.suggestedFg,
          message: `WCAG AA contrast failure in @theme ${check.mode} for "${check.pair}" (${check.fg} on ${check.bg}: ${check.ratio}:1 < 4.5:1).${check.suggestedFg ? ` Suggested fg: ${check.suggestedFg}.` : ''}`,
        };
        collectedDiagnostics.push(diag);
        if (!silentHuman) {
          console.warn(`[theme:${check.mode}] ${diag.message}`);
        }
      }
    }
  }

  const issueCount = collectedDiagnostics.length;
  const failedStrict = flags.strict && collectedConflicts.length > 0;
  const ok = issueCount === 0 && !failedStrict;

  if (flags.sarif) {
    console.log(JSON.stringify(formatDiagnosticsAsSarif(collectedDiagnostics), null, 2));
    return ok ? 0 : 1;
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok,
          templateFiles: templateFiles.length,
          scannedFiles: scannedMarkup.length,
          fixedCount,
          fixedFiles,
          replacements: appliedReplacements,
          removedUnusedTokens,
          conflicts: collectedConflicts,
          diagnostics: collectedDiagnostics.map((d) => ({
            ...d,
            ruleId: d.code,
            severity: d.level,
          })),
        },
        null,
        2
      )
    );
    return ok ? 0 : 1;
  }

  if (flags.fix && fixedCount > 0) {
    console.log(`Auto-fixed ${fixedCount} issue(s) across ${fixedFiles} file(s).`);
  }

  if (ok) {
    console.log(
      `Starfall check passed: 0 warnings across ${templateFiles.length} template file(s) and ${scannedMarkup.length} scanned file(s).`
    );
    return 0;
  }
  return 1;
}

function formatExpectedCompiledCss(
  absOutPath: string,
  css: string,
  map: string | undefined,
  isInlineSourceMap: boolean = false
): { cssText: string; mapPath?: string; mapText?: string } {
  if (map && !isInlineSourceMap) {
    const mapPath = `${absOutPath}.map`;
    const mapBase = path.basename(mapPath);
    return {
      cssText: `${css}\n/*# sourceMappingURL=${mapBase} */\n`,
      mapPath,
      mapText: map,
    };
  }
  return { cssText: css };
}

function writeCompiledOutputWithOptionalSourceMap(
  absOutPath: string,
  css: string,
  map: string | undefined,
  isInlineSourceMap: boolean = false
): string | undefined {
  fs.mkdirSync(path.dirname(absOutPath), { recursive: true });
  const expected = formatExpectedCompiledCss(absOutPath, css, map, isInlineSourceMap);
  if (expected.mapPath && expected.mapText !== undefined) {
    fs.writeFileSync(expected.mapPath, expected.mapText, 'utf8');
  }
  fs.writeFileSync(absOutPath, expected.cssText, 'utf8');
  return expected.mapPath;
}

function readFileUtf8OrNull(absPath: string): string | null {
  try {
    return fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
}

function checkCompiledOutputMatchesDisk(
  rootDir: string,
  absOutPath: string,
  css: string,
  map: string | undefined,
  isInlineSourceMap: boolean = false
): string[] {
  const stale: string[] = [];
  const expected = formatExpectedCompiledCss(absOutPath, css, map, isInlineSourceMap);
  const existingCss = readFileUtf8OrNull(absOutPath);
  if (existingCss !== expected.cssText) {
    stale.push(path.relative(rootDir, absOutPath).replace(/\\/g, '/'));
  }
  if (expected.mapPath && expected.mapText !== undefined) {
    const existingMap = readFileUtf8OrNull(expected.mapPath);
    if (existingMap !== expected.mapText) {
      stale.push(path.relative(rootDir, expected.mapPath).replace(/\\/g, '/'));
    }
  }
  return stale;
}

function resolveBudgetLimits(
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

function measureCompiledBudget(
  css: string,
  limits: StarfallBudgetLimits | undefined,
  file: string
) {
  const gzipBytes = gzipSync(Buffer.from(css, 'utf8')).length;
  return analyzeCssBudget(css, { limits, gzipBytes, file });
}

function runBuildCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config, configPath } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const contrastThemesFile = getContrastThemesFilePath(config, rootDir);
  const baseCompileOpts = resolveCompileOptionsFromConfig(config, flags);
  const effectiveAttr = baseCompileOpts.attribute ?? 'data-sf';
  const configuredEntries = flags.entries.length > 0 ? flags.entries : (config.entries ?? []);

  const defaultOutRel = flags.outSpecified ? flags.out : (config.out ?? flags.out);
  const defaultTypesRel = flags.types || config.types || '';
  const resolvedOut = path.resolve(rootDir, defaultOutRel);
  const resolvedDts = defaultTypesRel ? path.resolve(rootDir, defaultTypesRel) : '';
  const watchedOutPaths = new Set<string>([
    resolvedOut,
    `${resolvedOut}.map`,
    ...(resolvedDts ? [resolvedDts] : []),
    ...configuredEntries.flatMap((e) => {
      const abs = path.resolve(rootDir, e.out);
      return [abs, `${abs}.map`, ...(e.types ? [path.resolve(rootDir, e.types)] : [])];
    }),
  ]);

  const runSingleBuild = (isRebuild: boolean = false): number => {
    const t0 = performance.now();

    if (configuredEntries.length > 0) {
      const entryReports: Array<{
        name?: string;
        out: string;
        mapOut?: string;
        staleFiles?: string[];
        budget?: ReturnType<typeof analyzeCssBudget>;
        emittedTemplates: string[];
        matchedUtilities: string[];
        diagnostics: StarfallDiagnostic[];
      }> = [];
      let allOk = true;
      let anyBudgetFailed = false;
      const allStaleFiles: string[] = [];

      for (const entry of configuredEntries) {
        const tplPaths =
          entry.templates && entry.templates.length > 0
            ? entry.templates
            : flags.templates.length > 0
              ? flags.templates
              : config.templates;
        const contentPaths =
          entry.content && entry.content.length > 0
            ? entry.content
            : flags.content.length > 0
              ? flags.content
              : config.content;

        const { source: tplSource } = loadStarfallTemplates(rootDir, tplPaths);
        const scanned = loadScannedMarkup(rootDir, contentPaths);
        const ast = parseStarfall(tplSource);
        const absEntryOut = path.resolve(rootDir, entry.out);
        const entrySourceMap = entry.sourceMap ?? baseCompileOpts.sourceMap ?? false;
        const isInlineMap = entrySourceMap === 'inline';
        const utilityLocations = entrySourceMap
          ? extractUtilityFirstLocations(
              scanned.map((m) => ({ file: m.filePath, content: m.content })),
              effectiveAttr
            )
          : undefined;
        const compiled = compileStarfallAst(ast, {
          ...baseCompileOpts,
          attribute: effectiveAttr,
          minify: entry.minify ?? baseCompileOpts.minify,
          sourceMap: entrySourceMap,
          sourceMapFile: path.basename(absEntryOut),
          sourceMapBaseDir: path.dirname(absEntryOut),
          utilityLocations,
          treeShakeTemplates:
            entry.treeShakeTemplates ?? baseCompileOpts.treeShakeTemplates ?? true,
          content: scanned.map((m) => m.content),
        });

        if (compiled.diagnostics.length > 0) allOk = false;
        const entryLimits = resolveBudgetLimits(config.budget, flags, entry.budget);
        const entryBudget = entryLimits
          ? measureCompiledBudget(compiled.css, entryLimits, entry.out)
          : undefined;
        if (entryBudget && !entryBudget.ok) {
          allOk = false;
          anyBudgetFailed = true;
        }
        if (!flags.json) {
          for (const diag of compiled.diagnostics) {
            console.warn(`[starfall] ${formatDiagnostic(diag, rootDir)}`);
          }
          if (entryBudget && !entryBudget.ok) {
            for (const v of entryBudget.violations) {
              console.error(`[starfall budget] ${entry.out}: ${v.message}`);
            }
          }
        }

        let mapOut: string | undefined;
        let staleFiles: string[] = [];
        if (flags.check) {
          staleFiles = checkCompiledOutputMatchesDisk(
            rootDir,
            absEntryOut,
            compiled.css,
            compiled.map,
            isInlineMap
          );
          if (entry.types) {
            const expectedDts = generateTypesFromAst(ast, { attribute: effectiveAttr }).dts;
            const absTypes = path.resolve(rootDir, entry.types);
            const existingDts = readFileUtf8OrNull(absTypes);
            if (existingDts !== expectedDts) {
              staleFiles.push(path.relative(rootDir, absTypes).replace(/\\/g, '/'));
            }
          }
          if (staleFiles.length > 0) {
            allOk = false;
            allStaleFiles.push(...staleFiles);
          }
        } else {
          mapOut = writeCompiledOutputWithOptionalSourceMap(
            absEntryOut,
            compiled.css,
            compiled.map,
            isInlineMap
          );
          if (entry.types) {
            writeStarfallTypesIfChanged(rootDir, entry.types, ast, effectiveAttr);
          }
        }

        entryReports.push({
          name: entry.name,
          out: entry.out,
          ...(mapOut ? { mapOut: path.relative(rootDir, mapOut).replace(/\\/g, '/') } : {}),
          ...(flags.check ? { staleFiles } : {}),
          ...(entryBudget ? { budget: entryBudget } : {}),
          emittedTemplates: compiled.emittedTemplates,
          matchedUtilities: compiled.matchedUtilities,
          diagnostics: [
            ...compiled.diagnostics.map((d) => ({
              ...d,
              file: normalizeDiagnosticFile(d.file, rootDir),
            })),
            ...(entryBudget ? entryBudget.diagnostics : []),
          ],
        });
      }

      const ms = Math.round(performance.now() - t0);
      if (flags.json && !isRebuild) {
        console.log(
          JSON.stringify(
            {
              ok: allOk,
              ...(flags.check ? { check: true, staleFiles: allStaleFiles } : {}),
              entries: entryReports,
              durationMs: ms,
            },
            null,
            2
          )
        );
        return (flags.check && allStaleFiles.length > 0) || anyBudgetFailed ? 1 : 0;
      }

      if (flags.check) {
        if (allStaleFiles.length === 0 && !anyBudgetFailed) {
          console.log(
            `Starfall build check passed: ${entryReports.length} entry artifact(s) are up to date.`
          );
          return 0;
        }
        if (allStaleFiles.length > 0) {
          console.error(
            `Starfall build check failed: stale or missing artifact(s): ${allStaleFiles.join(', ')}. Run "npx starfall build" to update.`
          );
        }
        return 1;
      }

      for (const rep of entryReports) {
        console.log(
          `${isRebuild ? '[watch] Recompiled' : 'Compiled'} ${rep.emittedTemplates.length} template(s) and ${rep.matchedUtilities.length} utility token(s) -> ${rep.out}${isRebuild ? ` (${ms}ms)` : ''}`
        );
      }
      return anyBudgetFailed ? 1 : 0;
    }

    const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
    const contentPaths = flags.content.length > 0 ? flags.content : config.content;
    const { source: templateSource } = loadStarfallTemplates(rootDir, templatePaths);
    const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
    const templateAst = parseStarfall(templateSource);
    const isInlineMap = baseCompileOpts.sourceMap === 'inline';
    const utilityLocations = baseCompileOpts.sourceMap
      ? extractUtilityFirstLocations(
          scannedMarkup.map((m) => ({ file: m.filePath, content: m.content })),
          effectiveAttr
        )
      : undefined;
    const compiled = compileStarfallAst(templateAst, {
      ...baseCompileOpts,
      attribute: effectiveAttr,
      sourceMapFile: path.basename(resolvedOut),
      sourceMapBaseDir: path.dirname(resolvedOut),
      utilityLocations,
      content: scannedMarkup.map((m) => m.content),
    });

    const singleBudgetLimits = resolveBudgetLimits(config.budget, flags);
    const singleBudget = singleBudgetLimits
      ? measureCompiledBudget(compiled.css, singleBudgetLimits, defaultOutRel)
      : undefined;

    if (!flags.json) {
      for (const diag of compiled.diagnostics) {
        console.warn(`[starfall] ${formatDiagnostic(diag, rootDir)}`);
      }
      if (singleBudget && !singleBudget.ok) {
        for (const v of singleBudget.violations) {
          console.error(`[starfall budget] ${defaultOutRel}: ${v.message}`);
        }
      }
    }

    if (flags.check) {
      const staleFiles = checkCompiledOutputMatchesDisk(
        rootDir,
        resolvedOut,
        compiled.css,
        compiled.map,
        isInlineMap
      );
      if (defaultTypesRel) {
        const expectedDts = generateTypesFromAst(templateAst, { attribute: effectiveAttr }).dts;
        const existingDts = readFileUtf8OrNull(resolvedDts);
        if (existingDts !== expectedDts) {
          staleFiles.push(path.relative(rootDir, resolvedDts).replace(/\\/g, '/'));
        }
      }
      const ms = Math.round(performance.now() - t0);
      const budgetOk = singleBudget ? singleBudget.ok : true;
      const checkOk = staleFiles.length === 0 && compiled.diagnostics.length === 0 && budgetOk;
      if (flags.json) {
        console.log(
          JSON.stringify(
            {
              ok: checkOk,
              check: true,
              out: defaultOutRel,
              staleFiles,
              ...(singleBudget ? { budget: singleBudget } : {}),
              durationMs: ms,
              diagnostics: [
                ...compiled.diagnostics.map((d) => ({
                  ...d,
                  file: normalizeDiagnosticFile(d.file, rootDir),
                })),
                ...(singleBudget ? singleBudget.diagnostics : []),
              ],
            },
            null,
            2
          )
        );
      } else if (staleFiles.length === 0 && budgetOk) {
        console.log(`Starfall build check passed: ${defaultOutRel} is up to date.`);
      } else if (staleFiles.length > 0) {
        console.error(
          `Starfall build check failed: stale or missing artifact(s): ${staleFiles.join(', ')}. Run "npx starfall build" to update.`
        );
      }
      return staleFiles.length === 0 && budgetOk ? 0 : 1;
    }

    const mapOut = writeCompiledOutputWithOptionalSourceMap(
      resolvedOut,
      compiled.css,
      compiled.map,
      isInlineMap
    );

    let typegenCount = 0;
    if (defaultTypesRel) {
      const typegen = writeStarfallTypesIfChanged(
        rootDir,
        defaultTypesRel,
        templateAst,
        effectiveAttr
      );
      if (typegen) {
        typegenCount = typegen.schema.length;
        if (!isRebuild && !flags.json) {
          console.log(
            `Generated TypeScript definitions for ${typegen.schema.length} template(s) -> ${defaultTypesRel}`
          );
        }
      }
    }

    const ms = Math.round(performance.now() - t0);
    const budgetOk = singleBudget ? singleBudget.ok : true;
    if (flags.json && !isRebuild) {
      console.log(
        JSON.stringify(
          {
            ok: compiled.diagnostics.length === 0 && budgetOk,
            out: defaultOutRel,
            ...(mapOut ? { mapOut: path.relative(rootDir, mapOut).replace(/\\/g, '/') } : {}),
            types: defaultTypesRel || undefined,
            typegenTemplates: defaultTypesRel ? typegenCount : undefined,
            ...(singleBudget ? { budget: singleBudget } : {}),
            emittedTemplates: compiled.emittedTemplates,
            matchedUtilities: compiled.matchedUtilities,
            durationMs: ms,
            diagnostics: [
              ...compiled.diagnostics.map((d) => ({
                ...d,
                file: normalizeDiagnosticFile(d.file, rootDir),
              })),
              ...(singleBudget ? singleBudget.diagnostics : []),
            ],
          },
          null,
          2
        )
      );
      return budgetOk ? 0 : 1;
    }

    if (isRebuild) {
      console.log(
        `[watch] Recompiled ${compiled.emittedTemplates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${defaultOutRel} (${ms}ms)`
      );
    } else {
      console.log(
        `Compiled ${compiled.emittedTemplates.length} template(s) and ${compiled.matchedUtilities.length} utility token(s) -> ${defaultOutRel}`
      );
    }
    return budgetOk ? 0 : 1;
  };

  const exitCode = runSingleBuild(false);
  if (flags.check || (!flags.watch && exitCode !== 0)) return exitCode;

  if (flags.watch) {
    console.log(`Watching ${rootDir} for Starfall template and markup changes...`);
    let timer: ReturnType<typeof setTimeout> | null = null;
    fs.watch(rootDir, { recursive: true }, (_event, filename) => {
      if (!filename) return;
      const absChanged = path.resolve(rootDir, filename);
      if (watchedOutPaths.has(absChanged)) return;
      const pathParts = filename.split(/[\\/]/);
      if (
        pathParts.some((seg) => IGNORED_DIRS.has(seg) || (seg.startsWith('.') && seg.length > 1))
      ) {
        return;
      }
      if (filename.endsWith('.d.ts')) return;
      const ext = path.extname(filename).toLowerCase();
      const isWatchedConfig =
        (configPath && absChanged === path.resolve(configPath)) ||
        (contrastThemesFile && absChanged === path.resolve(contrastThemesFile));
      if (!isStarfallTemplateFile(filename) && !MARKUP_EXTENSIONS.has(ext) && !isWatchedConfig) {
        return;
      }

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        try {
          runSingleBuild(true);
        } catch (err) {
          console.error('[watch]', err);
        }
      }, 60);
    });
  }

  return 0;
}

function runContrastCommand(flagArgs: string[], rootDir: string): number {
  const jsonOutput = flagArgs.includes('--json');

  if (flagArgs.includes('--theme')) {
    const flags = parseFlags(flagArgs, rootDir);
    const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
    const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
    const { source } = loadStarfallTemplates(rootDir, templatePaths);
    const includeDefaultDarkTheme = flags.includeDefaultDarkTheme ?? config.includeDefaultDarkTheme;
    const audit = auditThemeContrast(source, {
      includeDefaultDarkTheme,
      contrastThemes: resolveContrastThemes(config, rootDir),
      contrastPairs: config.contrastPairs,
    });
    if (jsonOutput) {
      console.log(JSON.stringify(audit, null, 2));
    } else {
      for (const c of audit.checks) {
        console.log(
          `[${c.mode}] ${c.pair} (${c.fg} on ${c.bg}): ${c.ratio}:1 (${c.aaNormal ? 'PASS' : 'FAIL'})${c.suggestedFg ? ` -> suggested fg: ${c.suggestedFg}` : ''}`
        );
      }
    }
    return audit.ok ? 0 : 1;
  }

  const brandIdx = flagArgs.indexOf('--brand');
  if (brandIdx !== -1) {
    const seed = flagArgs[brandIdx + 1] ?? '';
    if (!seed || !parseHexRgb(seed)) {
      console.error('Usage: starfall contrast --brand <#hex> [--json]');
      return 1;
    }
    const light = deriveAccessibleBrandTokens(
      seed,
      DEFAULT_THEME_LIGHT['color.surface-2'],
      'light',
      true
    );
    const dark = deriveAccessibleBrandTokens(
      seed,
      DEFAULT_THEME_DARK['color.surface-2'],
      'dark',
      true
    );
    if (jsonOutput) {
      console.log(JSON.stringify({ seed, light, dark }, null, 2));
    } else {
      console.log(`Brand seed: ${seed}`);
      console.log(
        `  light -> primary: ${light.primary}, brand: ${light.brand}, on-brand: ${light.onBrand}`
      );
      console.log(
        `  dark  -> primary: ${dark.primary}, brand: ${dark.brand}, on-brand: ${dark.onBrand}`
      );
    }
    return 0;
  }

  const positional = flagArgs.filter((a) => !a.startsWith('-'));
  const [fg = '', bg = ''] = positional;
  const evaluated = evaluateContrastPair(fg, bg);
  if (!evaluated) {
    console.error(
      'Usage: starfall contrast <#fgHex> <#bgHex> [--json] | --brand <#hex> [--json] | --theme [--json]'
    );
    return 1;
  }

  if (jsonOutput) {
    console.log(JSON.stringify(evaluated, null, 2));
  } else {
    console.log(
      `${evaluated.fg} on ${evaluated.bg}: ${evaluated.ratio}:1 (AA normal: ${evaluated.aaNormal ? 'PASS' : 'FAIL'}, AA large: ${evaluated.aaLarge ? 'PASS' : 'FAIL'}, AAA: ${evaluated.aaaNormal ? 'PASS' : 'FAIL'})${evaluated.suggestedFg ? ` -> suggested fg: ${evaluated.suggestedFg}` : ''}`
    );
  }
  return evaluated.aaNormal ? 0 : 1;
}

function runFormatCommand(flagArgs: string[], rootDir: string): number {
  let checkOnly = false;
  let diffOnly = false;
  let jsonOutput = false;
  let indentSize = 2;
  let lineEnding: 'lf' | 'crlf' = 'lf';
  const targets: string[] = [];

  for (let i = 0; i < flagArgs.length; i++) {
    const arg = flagArgs[i];
    if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--diff') {
      diffOnly = true;
    } else if (arg === '--write') {
      checkOnly = false;
      diffOnly = false;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--crlf') {
      lineEnding = 'crlf';
    } else if (arg === '--indent' && flagArgs[i + 1] !== undefined) {
      const parsed = Number.parseInt(flagArgs[i + 1], 10);
      if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 8) {
        indentSize = parsed;
      }
      i++;
    } else if (!arg.startsWith('-')) {
      targets.push(path.resolve(rootDir, arg));
    }
  }

  const scanTargets = targets.length > 0 ? targets : [rootDir];
  const files = collectProjectFiles(scanTargets, isStarfallTemplateFile).sort();
  const mode = diffOnly ? 'diff' : checkOnly ? 'check' : 'write';

  const fileReports: Array<{
    file: string;
    changed: boolean;
    verified: boolean;
    diff?: string;
    error?: string;
  }> = [];
  let changedCount = 0;
  let errorCount = 0;

  for (const absPath of files) {
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/') || path.basename(absPath);
    let raw: string;
    try {
      raw = fs.readFileSync(absPath, 'utf8');
    } catch (err) {
      errorCount++;
      const message = err instanceof Error ? err.message : String(err);
      fileReports.push({ file: relPath, changed: false, verified: false, error: message });
      if (!jsonOutput) {
        console.error(`[${relPath}] Could not read file: ${message}`);
      }
      continue;
    }

    try {
      const result = formatStarfall(raw, {
        indentSize,
        lineEnding,
        verifySafety: true,
      });

      if (result.changed) {
        changedCount++;
        if (diffOnly) {
          const diff = formatUnifiedDiff(relPath, raw, result.output);
          fileReports.push({ file: relPath, changed: true, verified: result.verified, diff });
          if (!jsonOutput) {
            process.stdout.write(diff);
          }
        } else if (checkOnly) {
          fileReports.push({ file: relPath, changed: true, verified: result.verified });
          if (!jsonOutput) {
            console.log(`Would format: ${relPath}`);
          }
        } else {
          fs.writeFileSync(absPath, result.output, 'utf8');
          fileReports.push({ file: relPath, changed: true, verified: result.verified });
          if (!jsonOutput) {
            console.log(`Formatted: ${relPath}`);
          }
        }
      } else {
        fileReports.push({ file: relPath, changed: false, verified: result.verified });
      }
    } catch (err) {
      errorCount++;
      const message =
        err instanceof StarfallFormatSafetyError || err instanceof Error
          ? err.message
          : String(err);
      fileReports.push({ file: relPath, changed: false, verified: false, error: message });
      if (!jsonOutput) {
        console.error(`[${relPath}] ${message}`);
      }
    }
  }

  const ok = errorCount === 0 && (mode === 'write' || changedCount === 0);

  if (jsonOutput) {
    console.log(
      JSON.stringify(
        {
          ok,
          mode,
          checked: files.length,
          changed: changedCount,
          errors: errorCount,
          files: fileReports,
        },
        null,
        2
      )
    );
  } else if (errorCount === 0) {
    if (mode === 'check') {
      if (changedCount === 0) {
        console.log(`Starfall format check passed: ${files.length} file(s) already formatted.`);
      } else {
        console.error(
          `Starfall format check failed: ${changedCount} of ${files.length} file(s) need formatting. Run "npx starfall format" to fix.`
        );
      }
    } else if (mode === 'write') {
      console.log(
        `Starfall formatted ${changedCount} of ${files.length} file(s) (AST & comments verified).`
      );
    }
  }

  if (errorCount > 0) return 2;
  if ((checkOnly || diffOnly) && changedCount > 0) return 1;
  return 0;
}

function runAuditCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths =
    flags.templates.length > 0
      ? flags.templates
      : flags.positionals.length > 0
        ? flags.positionals
        : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const anyExplicitMode =
    flags.duplicates ||
    flags.fuzzy ||
    flags.markupDuplicates ||
    flags.tokensAudit ||
    flags.zIndexAudit ||
    flags.unusedCssSelectors ||
    flags.budgetAudit;
  const runDuplicates = flags.duplicates || !anyExplicitMode;
  const runFuzzy = flags.fuzzy;
  const runMarkupDuplicates = flags.markupDuplicates;
  const runTokens = flags.tokensAudit;
  const runZIndex = flags.zIndexAudit;
  const runUnusedSelectors = flags.unusedCssSelectors;
  const runBudget = flags.budgetAudit;

  const cfgRule =
    typeof config.lint?.noDuplicates === 'object' && config.lint.noDuplicates
      ? config.lint.noDuplicates
      : {};
  const minDeclarations = Math.max(2, flags.minDeclarations ?? cfgRule.minDeclarations ?? 3);
  const allowFiles = [...(cfgRule.allowFiles ?? []), ...flags.allowFiles];
  const auditOpts = {
    minDeclarations,
    checkMacroMatches: cfgRule.checkMacroMatches !== false,
    allowFiles,
  };

  const { files: templateFiles, source: initialSource } = loadStarfallTemplates(
    rootDir,
    templatePaths
  );
  let ast = parseStarfall(initialSource);
  let fixedCount = 0;
  let fixedFiles = 0;

  // 1. Exact duplicate blocks & @macro reuse matches
  let normalizedMatches: Array<ReturnType<typeof auditStarfallDuplicates>['macroMatches'][number]> =
    [];
  let normalizedGroups: Array<
    ReturnType<typeof auditStarfallDuplicates>['duplicateBlocks'][number]
  > = [];
  const allDiagnostics: StarfallDiagnostic[] = [];

  if (runDuplicates) {
    let result = auditStarfallDuplicates(ast, auditOpts);
    if (flags.fix && result.macroMatches.length > 0) {
      const byFile = new Map<string, typeof result.macroMatches>();
      for (const m of result.macroMatches) {
        if (!m.file) continue;
        const absFile = path.resolve(rootDir, m.file);
        const list = byFile.get(absFile) ?? [];
        list.push(m);
        byFile.set(absFile, list);
      }
      for (const [absFile, matches] of byFile) {
        try {
          const orig = fs.readFileSync(absFile, 'utf8');
          const fixed = applyMacroMatchFixes(orig, matches);
          if (fixed.replacedCount > 0) {
            fs.writeFileSync(absFile, fixed.output, 'utf8');
            fixedFiles++;
            fixedCount += fixed.replacedCount;
          }
        } catch {
          // Skip unreadable file
        }
      }
      if (fixedCount > 0) {
        const reloaded = loadStarfallTemplates(rootDir, templatePaths);
        ast = parseStarfall(reloaded.source);
        result = auditStarfallDuplicates(ast, auditOpts);
      }
    }

    normalizedMatches = result.macroMatches.map((m) => ({
      ...m,
      file: normalizeDiagnosticFile(m.file, rootDir),
    }));
    normalizedGroups = result.duplicateBlocks.map((g) => ({
      declarations: g.declarations,
      occurrences: g.occurrences.map((o) => ({
        ...o,
        file: normalizeDiagnosticFile(o.file, rootDir),
      })),
    }));
    for (const d of result.diagnostics) {
      allDiagnostics.push({ ...d, file: normalizeDiagnosticFile(d.file, rootDir) });
    }
  }

  // 2. Fuzzy / subset & parameterized DRY clusters (#115.2)
  const fuzzyResult = runFuzzy
    ? auditFuzzyDuplicates(ast, { minDeclarations, allowFiles })
    : undefined;
  if (fuzzyResult) {
    for (const cl of fuzzyResult.clusters) {
      const first = cl.rules[0];
      allDiagnostics.push({
        level: 'warning',
        code: 'SF_DUPLICATE_BLOCK',
        file: normalizeDiagnosticFile(first?.file, rootDir),
        line: first?.line,
        message: `Fuzzy ${cl.kind} DRY cluster: ${cl.sharedDeclarations.length} shared declaration(s) across ${cl.rules.length} rules (~${cl.estimatedLinesSaved} lines saved).`,
      });
    }
  }

  // 3. Markup-side DRY auditing (#115.1)
  const markupDupResult = runMarkupDuplicates
    ? auditMarkupDuplicates(
        loadScannedMarkup(rootDir, contentPaths).map((m) => ({
          file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
          content: m.content,
        })),
        {
          attribute: effectiveAttr,
          minTokens: flags.minTokens,
          minOccurrences: flags.minOccurrences,
          knownTemplates: new Set(Object.keys(ast.templates)),
          extractNamePrefix: flags.extractName || undefined,
        }
      )
    : undefined;
  if (markupDupResult) {
    for (const grp of markupDupResult.groups) {
      const first = grp.occurrences[0];
      allDiagnostics.push({
        level: 'warning',
        code: 'SF_DUPLICATE_BLOCK',
        file: first?.file,
        line: first?.line,
        column: first?.column,
        message: `Repeated markup utility chain (${grp.tokens.length} tokens x ${grp.occurrences.length} occurrences). Extract to @template ${grp.suggestedTemplateName}.`,
      });
    }
  }

  // 4. Auto-tokenization reverse lookup (#115.4)
  let tokenAuditResult: ReturnType<typeof auditTokenization> | undefined;
  if (runTokens) {
    const readTemplateFiles = () =>
      templateFiles
        .map((absPath) => {
          try {
            return {
              absPath,
              file: path.relative(rootDir, absPath).replace(/\\/g, '/'),
              content: fs.readFileSync(absPath, 'utf8'),
            };
          } catch {
            return null;
          }
        })
        .filter((x): x is { absPath: string; file: string; content: string } => x !== null);

    let fileEntries = readTemplateFiles();
    tokenAuditResult = auditTokenization(ast, fileEntries, { allowFiles });

    if (flags.fix && tokenAuditResult.exactCount > 0) {
      const byFile = new Map<string, typeof tokenAuditResult.findings>();
      for (const f of tokenAuditResult.findings) {
        if (!f.exact) continue;
        const list = byFile.get(f.file) ?? [];
        list.push(f);
        byFile.set(f.file, list);
      }
      let tokenFixed = 0;
      for (const entry of fileEntries) {
        const list = byFile.get(entry.file);
        if (!list || list.length === 0) continue;
        const fixed = applyTokenizationFixes(entry.content, list);
        if (fixed.replacedCount > 0) {
          fs.writeFileSync(entry.absPath, fixed.output, 'utf8');
          fixedFiles++;
          fixedCount += fixed.replacedCount;
          tokenFixed += fixed.replacedCount;
        }
      }
      if (tokenFixed > 0) {
        fileEntries = readTemplateFiles();
        tokenAuditResult = auditTokenization(ast, fileEntries, { allowFiles });
      }
    }

    for (const f of tokenAuditResult.findings) {
      allDiagnostics.push({
        level: 'warning',
        code: 'SF_NO_RAW_COLOR',
        file: f.file,
        line: f.line,
        column: f.column,
        token: f.rawValue,
        suggestion: f.suggestedToken,
        message: `Raw ${f.category} literal "${f.rawValue}" in "${f.property}" matches ${f.exact ? 'exact' : 'nearest'} @theme token "${f.suggestedToken}".`,
      });
    }
  }

  // 5. Z-index stacking audit (#117.2)
  const zIndexResult = runZIndex ? auditZIndexStacking(ast, { allowFiles }) : undefined;
  if (zIndexResult) {
    for (const d of zIndexResult.diagnostics) {
      allDiagnostics.push({ ...d, file: normalizeDiagnosticFile(d.file, rootDir) });
    }
  }

  // 6. Unused CSS selectors audit (#125)
  let unusedSelectorsResult: StarfallDiagnostic[] | undefined;
  if (runUnusedSelectors) {
    const tplSourcesForUnused = templateFiles
      .map((absPath) => {
        try {
          return {
            file: path.relative(rootDir, absPath).replace(/\\/g, '/'),
            content: fs.readFileSync(absPath, 'utf8'),
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is { file: string; content: string } => x !== null);
    const scannedForUnused = loadScannedMarkup(rootDir, contentPaths);
    const ruleCfg =
      typeof config.lint?.unusedCssSelectors === 'object' && config.lint.unusedCssSelectors
        ? { ...config.lint.unusedCssSelectors, enabled: true }
        : true;
    unusedSelectorsResult = lintUnusedCssSelectors(
      tplSourcesForUnused,
      scannedForUnused.map((m) => m.content),
      ruleCfg,
      { safelist: [...(config.safelist ?? []), ...flags.safelist] }
    );
    for (const d of unusedSelectorsResult) {
      allDiagnostics.push(d);
    }
  }

  // 7. CSS bundle size, layer ratio & selector complexity budget audit (#130)
  let budgetResult: ReturnType<typeof analyzeCssBudget> | undefined;
  if (runBudget) {
    const compileOpts = resolveCompileOptionsFromConfig(config, flags);
    const scanned = loadScannedMarkup(rootDir, contentPaths);
    const compiledForBudget = compileStarfallAst(ast, {
      ...compileOpts,
      attribute: effectiveAttr,
      content: scanned.map((m) => m.content),
    });
    const budgetLimits = resolveBudgetLimits(config.budget, flags);
    budgetResult = measureCompiledBudget(
      compiledForBudget.css,
      budgetLimits,
      flags.outSpecified ? flags.out : (config.out ?? 'starfall.css')
    );
    for (const d of budgetResult.diagnostics) {
      allDiagnostics.push(d);
    }
  }

  const normalizedDiags = allDiagnostics.map((d) => ({
    ...d,
    file: normalizeDiagnosticFile(d.file, rootDir),
    ruleId: d.code,
    severity: d.level,
  }));

  const ok =
    normalizedMatches.length === 0 &&
    normalizedGroups.length === 0 &&
    (fuzzyResult?.clusters.length ?? 0) === 0 &&
    (markupDupResult?.groups.length ?? 0) === 0 &&
    (tokenAuditResult?.findings.length ?? 0) === 0 &&
    (zIndexResult?.rawCount ?? 0) === 0 &&
    (unusedSelectorsResult?.length ?? 0) === 0 &&
    (budgetResult?.ok ?? true);

  if (flags.sarif) {
    console.log(JSON.stringify(formatDiagnosticsAsSarif(allDiagnostics), null, 2));
    return ok ? 0 : 1;
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok,
          templateFiles: templateFiles.length,
          minDeclarations,
          fixedCount,
          fixedFiles,
          ...(runDuplicates
            ? { macroMatches: normalizedMatches, duplicateBlocks: normalizedGroups }
            : {}),
          ...(fuzzyResult ? { fuzzyClusters: fuzzyResult.clusters } : {}),
          ...(markupDupResult ? { markupDuplicates: markupDupResult.groups } : {}),
          ...(tokenAuditResult ? { tokenMatches: tokenAuditResult } : {}),
          ...(zIndexResult ? { zIndex: zIndexResult } : {}),
          ...(unusedSelectorsResult ? { unusedSelectors: unusedSelectorsResult } : {}),
          ...(budgetResult ? { budget: budgetResult } : {}),
          diagnostics: normalizedDiags,
        },
        null,
        2
      )
    );
    return ok ? 0 : 1;
  }

  if (flags.fix && fixedCount > 0) {
    console.log(`Auto-fixed ${fixedCount} audit finding(s) across ${fixedFiles} file(s).`);
  }

  if (normalizedMatches.length > 0) {
    console.log(`Macro reuse opportunities (${normalizedMatches.length}):`);
    for (const m of normalizedMatches) {
      const loc = m.file ? `${m.file}${m.line ? `:${m.line}` : ''}` : m.selector;
      console.log(
        `  [${loc}] "${m.selector}" matches @macro "${m.macroName}" (${m.matchedDeclarations.length} declarations) -> ${m.suggestion}`
      );
    }
  }

  if (normalizedGroups.length > 0) {
    console.log(
      `Duplicate declaration blocks (${normalizedGroups.length} group(s), >= ${minDeclarations} declarations):`
    );
    for (const g of normalizedGroups) {
      const locs = g.occurrences
        .map((o) =>
          o.file ? `${o.file}${o.line ? `:${o.line}` : ''} (${o.selector})` : o.selector
        )
        .join(', ');
      console.log(
        `  - ${g.declarations.length} declarations shared by ${g.occurrences.length} rules: ${locs}`
      );
    }
  }

  if (fuzzyResult && fuzzyResult.clusters.length > 0) {
    console.log(`Fuzzy DRY clusters (${fuzzyResult.clusters.length}):`);
    for (const cl of fuzzyResult.clusters) {
      console.log(
        `  - [${cl.kind}] ${cl.sharedDeclarations.length} shared decls across ${cl.rules.length} rules (~${cl.estimatedLinesSaved} lines saved): ${cl.rules.map((r) => r.selector).join(', ')}`
      );
    }
  }

  if (markupDupResult && markupDupResult.groups.length > 0) {
    console.log(`Repeated markup utility chains (${markupDupResult.groups.length}):`);
    for (const grp of markupDupResult.groups) {
      console.log(
        `  - ${grp.tokens.length} tokens x ${grp.occurrences.length} occurrences (score ${grp.score}): ${grp.tokens.join(' ')}`
      );
      console.log(`    Suggested:\n${grp.suggestedTemplateCss.replace(/^/gm, '      ')}`);
    }
  }

  if (tokenAuditResult && tokenAuditResult.findings.length > 0) {
    console.log(
      `Tokenization opportunities (${tokenAuditResult.findings.length}: ${tokenAuditResult.exactCount} exact, ${tokenAuditResult.approximateCount} approximate):`
    );
    for (const f of tokenAuditResult.findings) {
      console.log(
        `  [${f.file}:${f.line}:${f.column}] ${f.property}: ${f.rawValue} -> ${f.suggestedToken} (${f.exact ? 'exact' : `approx Δ=${f.distance}`})`
      );
    }
  }

  if (zIndexResult) {
    console.log(
      `Z-index stacking table (${zIndexResult.entries.length} rules: ${zIndexResult.tokenCount} tokenized, ${zIndexResult.rawCount} raw):`
    );
    for (const entry of zIndexResult.entries) {
      const loc = entry.file ? `${entry.file}${entry.line ? `:${entry.line}` : ''}` : '';
      console.log(
        `  z=${entry.resolvedValue ?? '?'}  ${entry.rawValue}  ${entry.selector}${loc ? ` (${loc})` : ''}${entry.usesToken ? '' : ' [RAW]'}`
      );
    }
    for (const col of zIndexResult.collisions) {
      console.warn(`  [collision] z-index ${col.zIndex}: ${col.selectors.join(', ')}`);
    }
  }

  if (unusedSelectorsResult && unusedSelectorsResult.length > 0) {
    console.log(`Unused CSS selectors (${unusedSelectorsResult.length}):`);
    for (const d of unusedSelectorsResult) {
      console.log(`  [${d.file}:${d.line}:${d.column}] ${d.token}: ${d.message}`);
    }
  }

  if (budgetResult) {
    console.log(
      `CSS bundle budget (${budgetResult.rawKb} KB raw${budgetResult.gzipKb !== undefined ? `, ${budgetResult.gzipKb} KB gzip` : ''}; ${budgetResult.ruleCount} rules, ${budgetResult.selectorCount} selectors, ${budgetResult.declarationCount} declarations):`
    );
    for (const [layer, stats] of Object.entries(budgetResult.layerBreakdown)) {
      console.log(
        `  - ${layer}: ${stats.kb} KB (${stats.pct}%, ${stats.rules} rules, ${stats.selectors} selectors)`
      );
    }
    const ls = budgetResult.layerSummary;
    console.log(
      `  Layer summary: templates+slots+variants ${ls.templateAndSlotKb} KB (${ls.templateAndSlotPct}%) vs utilities ${ls.utilityKb} KB (${ls.utilityPct}%)${ls.templateToUtilityRatio !== null ? ` [ratio ${ls.templateToUtilityRatio}:1]` : ''}`
    );
    for (const v of budgetResult.violations) {
      console.error(`  [exceeded] ${v.message}`);
    }
  }

  if (ok) {
    console.log(`Starfall audit passed across ${templateFiles.length} template file(s).`);
  }

  return ok ? 0 : 1;
}

function runFindCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const query = flags.positionals.join(' ').trim();
  if (!query) {
    console.error(
      'Usage: starfall find "<properties or utilities>" [--limit <n>] [--stdlib] [--json]'
    );
    return 1;
  }
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);
  const result = findMatchingAbstractions(ast, query, {
    limit: flags.limit,
    includeStdlib: flags.stdlib,
  });

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ...result,
          matches: result.matches.map((m) => ({
            ...m,
            file: normalizeDiagnosticFile(m.file, rootDir),
          })),
        },
        null,
        2
      )
    );
    return 0;
  }

  if (result.matches.length === 0) {
    console.log(`No matching @template, @macro, @variant, or @slot found for "${query}".`);
    return 0;
  }

  console.log(`Top ${result.matches.length} abstraction match(es) for "${query}":`);
  for (const m of result.matches) {
    const loc = m.file
      ? ` (${normalizeDiagnosticFile(m.file, rootDir)}${m.line ? `:${m.line}` : ''})`
      : '';
    console.log(
      `  [${Math.round(m.score * 100)}%] ${m.kind} "${m.name}"${loc} -> ${m.reuseSuggestion}`
    );
  }
  return 0;
}

function runRefactorCommand(flagArgs: string[], rootDir: string): number {
  const flags = parseFlags(flagArgs, rootDir);
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const [action, kindRaw, oldName, newName] = flags.positionals;
  const validKinds = new Set<StarfallRefactorKind>([
    'template',
    'variant',
    'slot',
    'macro',
    'token',
    'interface',
  ]);
  if (
    action !== 'rename' ||
    !kindRaw ||
    !validKinds.has(kindRaw as StarfallRefactorKind) ||
    !oldName ||
    !newName
  ) {
    console.error(
      'Usage: starfall refactor rename <template|variant|slot|macro|token|interface> <oldName> <newName> [--write] [--json]'
    );
    return 1;
  }

  const { files: templateAbsFiles } = loadStarfallTemplates(rootDir, templatePaths);
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);

  const templateEntries = templateAbsFiles
    .map((abs) => {
      try {
        return {
          absPath: abs,
          file: path.relative(rootDir, abs).replace(/\\/g, '/'),
          content: fs.readFileSync(abs, 'utf8'),
        };
      } catch {
        return null;
      }
    })
    .filter((x): x is { absPath: string; file: string; content: string } => x !== null);

  const markupEntries = scannedMarkup.map((m) => ({
    absPath: m.filePath,
    file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
    content: m.content,
  }));

  const absLookup = new Map<string, string>();
  for (const e of templateEntries) absLookup.set(e.file, e.absPath);
  for (const e of markupEntries) absLookup.set(e.file, e.absPath);

  const plan = planRenameSymbol({
    kind: kindRaw as StarfallRefactorKind,
    oldName,
    newName,
    templateFiles: templateEntries,
    markupFiles: markupEntries,
    attribute: effectiveAttr,
  });

  if (flags.write) {
    for (const change of plan.files) {
      const abs = absLookup.get(change.file);
      if (abs) {
        fs.writeFileSync(abs, change.after, 'utf8');
      }
    }
  }

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          dryRun: !flags.write,
          kind: plan.kind,
          oldName: plan.oldName,
          newName: plan.newName,
          totalReplacements: plan.totalReplacements,
          changedFiles: plan.changedFiles,
          files: plan.files.map((f) => ({
            file: f.file,
            replacements: f.replacements,
            diff: f.diff,
          })),
        },
        null,
        2
      )
    );
    return 0;
  }

  if (plan.totalReplacements === 0) {
    console.log(`No occurrences of ${kindRaw} "${oldName}" found.`);
    return 0;
  }

  if (flags.write) {
    console.log(
      `Renamed ${kindRaw} "${oldName}" -> "${newName}" (${plan.totalReplacements} replacement(s) across ${plan.changedFiles} file(s)).`
    );
  } else {
    for (const f of plan.files) {
      process.stdout.write(f.diff);
    }
    console.log(
      `Dry run: ${plan.totalReplacements} replacement(s) across ${plan.changedFiles} file(s). Re-run with --write to apply.`
    );
  }
  return 0;
}

function runImpactCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const symbol = flags.positionals[0] ?? '';
  if (!symbol) {
    console.error('Usage: starfall impact <symbol> [--json]');
    return 1;
  }

  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths).map((m) => ({
    file: path.relative(rootDir, m.filePath).replace(/\\/g, '/'),
    content: m.content,
  }));

  const result = analyzeSymbolImpact(ast, symbol, scannedMarkup, { attribute: effectiveAttr });
  const normalized = {
    ...result,
    definition: result.definition
      ? {
          ...result.definition,
          file: normalizeDiagnosticFile(result.definition.file, rootDir),
        }
      : undefined,
    directConsumers: result.directConsumers.map((c) => ({
      ...c,
      file: normalizeDiagnosticFile(c.file, rootDir),
    })),
  };

  if (flags.json) {
    console.log(JSON.stringify(normalized, null, 2));
    return result.found ? 0 : 1;
  }

  if (!result.found) {
    console.error(
      `Symbol "${symbol}" not found in project @templates, @interfaces, @macros, or @theme tokens.`
    );
    return 1;
  }

  const defLoc = normalized.definition?.file
    ? ` (${normalized.definition.file}${normalized.definition.line ? `:${normalized.definition.line}` : ''})`
    : '';
  console.log(`Impact graph for ${normalized.kind} "${normalized.symbol}"${defLoc}:`);
  console.log(`  Direct template consumers (${normalized.directConsumers.length}):`);
  for (const c of normalized.directConsumers) {
    const blocksNote =
      c.overriddenBlocks.length > 0 ? ` [overrides: ${c.overriddenBlocks.join(', ')}]` : '';
    console.log(`    - ${c.name} (${c.relation})${blocksNote}`);
  }
  console.log(
    `  Transitive templates (${normalized.transitiveTemplates.length}): ${normalized.transitiveTemplates.join(', ') || 'none'}`
  );
  console.log(`  Markup references (${normalized.markupReferences.length}):`);
  for (const ref of normalized.markupReferences.slice(0, 25)) {
    console.log(`    - ${ref.file}:${ref.line}:${ref.column} (${ref.matchedSymbol})`);
  }
  if (normalized.healthHints.length > 0) {
    console.log('  Health hints:');
    for (const h of normalized.healthHints) {
      console.log(`    - ${h}`);
    }
  }
  return 0;
}

function runContextCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const effectiveAttr = flags.attributeSpecified
    ? flags.attribute
    : (config.attribute ?? flags.attribute);
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const ast = parseStarfall(source);

  const fileTargets =
    flags.filesFilter.length > 0
      ? flags.filesFilter
      : flags.positionals.length > 0
        ? flags.positionals
        : [];
  const scopedFiles: Array<{ file: string; content: string }> = [];
  for (const rel of fileTargets) {
    const abs = path.resolve(rootDir, rel);
    try {
      const content = fs.readFileSync(abs, 'utf8');
      scopedFiles.push({
        file: path.relative(rootDir, abs).replace(/\\/g, '/'),
        content,
      });
    } catch {
      // Skip missing paths or directories
    }
  }

  const ctx = generateCompactAgentContext(ast, {
    attribute: effectiveAttr,
    includeStdlib: flags.stdlib,
    scopedFiles: scopedFiles.length > 0 ? scopedFiles : undefined,
    lintConfig: config.lint as Record<string, unknown> | undefined,
    rawSchemaSource: source,
  });

  if (flags.json) {
    console.log(JSON.stringify(ctx, null, 2));
  } else {
    process.stdout.write(ctx.markdown);
  }
  return 0;
}

function runVerifyCommand(flags: ParsedCliFlags): number {
  const { rootDir } = flags;
  const { config } = loadStarfallConfig(rootDir, flags.configPath || undefined);
  const compileOpts = resolveCompileOptionsFromConfig(config, flags);
  const effectiveAttr = compileOpts.attribute ?? 'data-sf';
  const templatePaths = flags.templates.length > 0 ? flags.templates : config.templates;
  const contentPaths = flags.content.length > 0 ? flags.content : config.content;

  const { source } = loadStarfallTemplates(rootDir, templatePaths);
  const scannedMarkup = loadScannedMarkup(rootDir, contentPaths);
  const ast = parseStarfall(source);
  const compiled = compileStarfallAst(ast, {
    ...compileOpts,
    attribute: effectiveAttr,
    treeShakeTemplates: false,
    content: scannedMarkup.map((m) => m.content),
  });
  const typegen = generateTypesFromAst(ast, { attribute: effectiveAttr, augmentJsx: false });
  const projectTemplates = (
    flags.stdlib ? typegen.schema : typegen.schema.filter((s) => !s.isStdlib)
  ).filter((s) => !s.abstract);

  const probe = runHeadlessVerifyProbe(compiled.css, projectTemplates, {
    themes: flags.themesFilter.length > 0 ? flags.themesFilter : undefined,
    dirs: flags.dirsFilter.length > 0 ? flags.dirsFilter : undefined,
    attribute: effectiveAttr,
    browserPath: flags.browserPath || undefined,
  });

  if (flags.json) {
    console.log(JSON.stringify(probe, null, 2));
    return probe.ok ? 0 : 1;
  }

  if (probe.skippedReason) {
    console.error(`Starfall verify skipped: ${probe.skippedReason}`);
    return 1;
  }

  for (const s of probe.scenarios) {
    console.log(
      `[${s.ok ? 'PASS' : 'FAIL'}] theme=${s.theme} dir=${s.dir} ${s.viewport.name}(${s.viewport.width}x${s.viewport.height}) overflow=${s.horizontalOverflowPx}px bg=${s.bodyBackground}${s.zeroSizeTemplates.length > 0 ? ` zeroSize=[${s.zeroSizeTemplates.join(', ')}]` : ''}${s.error ? ` error=${s.error}` : ''}`
    );
  }
  return probe.ok ? 0 : 1;
}

function runLspCommand(flagArgs: string[], rootDir: string): number {
  let targetRoot = rootDir;
  let attribute: string | undefined;
  for (let i = 0; i < flagArgs.length; i++) {
    const arg = flagArgs[i];
    if ((arg === '--root' || arg === '-r') && flagArgs[i + 1]) {
      targetRoot = path.resolve(rootDir, flagArgs[i + 1]);
      i++;
    } else if ((arg === '-a' || arg === '--attr') && flagArgs[i + 1]) {
      attribute = flagArgs[i + 1];
      i++;
    }
  }
  startStarfallLspServer(targetRoot, { attribute });
  return 0;
}

/**
 * Programmatic entry point for the `starfall` CLI (`init`, `build`, `check`, `audit`, `find`,
 * `refactor`, `impact`, `context`, `types`, `format`, `explain`, `schema`, `migrate`, `contrast`,
 * `verify`, and `lsp`), returning the process exit code (`0` on success).
 */
export function runCli(
  argv: string[] = process.argv.slice(2),
  rootDir: string = process.cwd()
): number {
  if (argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return 0;
  }

  const subcommand = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'build';
  const flagArgs = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;

  switch (subcommand) {
    case 'init':
      return runInitCommand(flagArgs, rootDir);
    case 'types':
      return runTypesCommand(flagArgs, rootDir);
    case 'format':
    case 'fmt':
      return runFormatCommand(flagArgs, rootDir);
    case 'explain':
      return runExplainCommand(flagArgs, rootDir);
    case 'schema':
      return runSchemaCommand(flagArgs, rootDir);
    case 'migrate':
      return runMigrateCommand(flagArgs, rootDir);
    case 'contrast':
      return runContrastCommand(flagArgs, rootDir);
    case 'find':
      return runFindCommand(parseFlags(flagArgs, rootDir));
    case 'refactor':
      return runRefactorCommand(flagArgs, rootDir);
    case 'impact':
      return runImpactCommand(parseFlags(flagArgs, rootDir));
    case 'context':
      return runContextCommand(parseFlags(flagArgs, rootDir));
    case 'verify':
      return runVerifyCommand(parseFlags(flagArgs, rootDir));
    case 'lsp':
      return runLspCommand(flagArgs, rootDir);
    case 'audit':
      return runAuditCommand(parseFlags(flagArgs, rootDir));
    case 'check':
      return runCheckCommand(parseFlags(flagArgs, rootDir));
    case 'build':
      return runBuildCommand(parseFlags(flagArgs, rootDir));
    default:
      console.error(
        `Unknown subcommand "${subcommand}". Expected "init", "build", "check", "audit", "find", "refactor", "impact", "context", "types", "format", "explain", "schema", "migrate", "contrast", "verify", or "lsp".`
      );
      printHelp();
      return 1;
  }
}

const invokedFile = process.argv[1] ? path.basename(process.argv[1]) : '';
if (invokedFile === 'cli.js' || invokedFile === 'cli.ts' || invokedFile === 'starfall') {
  process.exitCode = runCli();
}

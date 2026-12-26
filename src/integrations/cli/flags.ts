import { gzipSync } from 'node:zlib';
import { analyzeCssBudget, type StarfallBudgetLimits } from '../../core/budget.js';
import type { StarfallLintConfig } from '../../core/linter.js';
import type { CompileOptions } from '../../core/types.js';
import { resolveContrastThemes, type StarfallConfig, type StarfallEntryConfig } from '../config.js';

export const STARTER_TEMPLATE = `// StarfallCSS Starter (Twig-inspired declarative CSS)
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

export function printHelp(): void {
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
    contrastThemes: resolveContrastThemes(config, flags.rootDir),
    contrastPairs: config.contrastPairs,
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

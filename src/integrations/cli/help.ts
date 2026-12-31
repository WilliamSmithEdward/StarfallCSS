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

export const SYMFONY_TWIG_MACRO_TEMPLATE = `{# StarfallCSS Twig Component helpers (safe data-sf merging for Symfony UX Twig Components) #}
{# Usage: {% import '_starfall.html.twig' as sf %}                                           #}
{#   <div {{ sf.attrs(attributes, 'ui-card | pad:6', { elevated: featured }) }}>...</div>     #}
{% macro merge(attributes, base, conditionals = {}) -%}
  {%- set parts = [base] -%}
  {%- for token, enabled in conditionals -%}
    {%- if enabled -%}
      {%- set parts = parts|merge([token]) -%}
    {%- endif -%}
  {%- endfor -%}
  {%- set callerSf = attributes is defined and attributes is not null ? attributes.render('data-sf') : '' -%}
  {%- if callerSf is not empty -%}
    {%- set parts = parts|merge([callerSf]) -%}
  {%- endif -%}
  {{- parts|filter(v => v is not empty)|join(' ')|trim -}}
{%- endmacro %}

{% macro attrs(attributes, base, conditionals = {}) -%}
  {{- attributes.without('data-sf') }} data-sf="{{ _self.merge(attributes, base, conditionals) }}"
{%- endmacro %}
`;

export function printHelp(): void {
  console.log(
    [
      'StarfallCSS CLI',
      '',
      'Commands:',
      '  starfall init [file.sf.css] [--symfony|--twig] Create a starter .sf.css file (or full Symfony/Twig AssetMapper scaffold)',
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
      '  starfall verify [--themes <list>] [--contrast-themes <file>] [--dirs <list>] [--browser <path>] [--timeout <ms>] [--json] Headless browser layout/overflow probe',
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
      '      --symfony, --twig    Scaffold Symfony AssetMapper config, styles/app.sf.css, and _starfall.html.twig macros (starfall init)',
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
      '      --limit <n>          Limit reported results in `starfall find` or `starfall audit --fuzzy`',
      '      --markup-duplicates  Detect repeated multi-token data-sf chains across markup (`starfall audit`)',
      '      --tokens             Reverse-match raw colors/spacing/radii/text to @theme $tokens (`starfall audit --tokens`)',
      '      --exact-only         Fail `starfall audit --tokens` only on exact token matches (skip approximate nearest matches)',
      '      --token-categories <list> Comma-separated token audit categories: color,space,radius,text',
      '      --no-augment-helper  Omit `declare module "starfallcss/helper"` augmentation from `starfall types`',
      '      --no-augment-jsx     Omit `declare global` JSX `HTMLAttributes` augmentation from strict `.d.ts` output',
      '      --contrast-themes <path> External .json/.js/.cjs/.mjs theme palette module for `verify` or `contrast --theme`',
      '      --theme, --themes <list> Comma-separated theme names to probe in `starfall verify`',
      '      --dir, --dirs <list> Comma-separated text directions (`ltr,rtl`) to probe in `starfall verify`',
      '      --timeout <ms>       Per-scenario headless browser timeout in ms for `starfall verify` (default: 30000)',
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
      '  -v, --version            Print the installed StarfallCSS version',
      '  -h, --help               Display this help message',
    ].join('\n')
  );
}

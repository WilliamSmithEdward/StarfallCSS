# Changelog

All notable changes to StarfallCSS are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and StarfallCSS adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.9.0] - 2026-12-30

### Added
- Same-file Twig `{% set %}` variable (inline, block, and transitive) and hash lookup-map (`{ draft: 'ghost', live: 'success' }[status] ?? 'ghost'`) static resolution across token extraction, tree-shaking, `starfall check`, `starfall explain --at`, `starfall refactor rename`, and `lint.unusedCssSelectors`, including Twig 3 whitespace-control tags (`{{- ... -}}`, `{{~ ... ~}}`, `{%~ ... ~%}`).
- Twig Component merge helper support (`sf.attrs`, `sf.merge`, `sf_attrs`, `sf_merge`) across extraction, `starfall check` / `starfall check --fix`, `starfall refactor rename`, `starfall explain --at`, markup linters, and LSP, plus unquoted map key recognition for `sf(...)` and Symfony `html_classes(...)` in `lint.unusedCssSelectors`.
- `starfall init --symfony` (alias `--twig`) project scaffolding (`starfall.config.json`, `styles/app.sf.css`, and `templates/_starfall.html.twig` merge macros) and an AssetMapper preflight warning (`SF_SYMFONY_ASSETMAPPER_EXPOSED_TEMPLATE`) in `starfall check`, `starfall build`, and the LSP when `.sf.css` templates sit unexcluded inside `assets/`.
- Twig-aware `starfall migrate` (`convertTailwindMarkup` preserves `{{ ... }}` / `{% ... %}` control blocks in `class="..."`, migrates static keyed Twig/PHP `'class'` entries, and honors `config.attribute` / `--attr`), Twig-aware `starfall explain --at`, partial-token Twig interpolation warnings (`bg:{{ tone }}`, `btn-{{ size }}`) in `--warn-dynamic-sf`, static keyed Twig/PHP parity in conflict/contrast/`--markup-duplicates` checks, and LSP autocomplete/hover/go-to-definition for `data-sf-slot` / `'data-sf-slot'` attributes.

### Fixed
- Suppress false-positive token warnings from non-token Symfony/Twig helper arguments (`attributes.render('data-sf')`, `attributes.without(...)`, `|join(' ')`, `|split(',')`, `is_granted('ROLE_ADMIN')`) inside `data-sf` expressions while still scanning token-carrying filters (`|default(...)`, `|merge(...)`), and anchor LSP non-static `data-sf` diagnostic squiggles accurately to the misspelled token in Twig/PHP files.

## [1.8.6] - 2026-12-29

### Fixed
- Automatically seed concrete parent templates from scoped `safelist` patterns (`"tpl:*"`, `"tpl:variant"`, `"tpl:@slot"`, `"tpl:group:variant"`, `"prefix-*:*"`) under `treeShakeTemplates`, `treeShakeStdlib`, and `findUnusedStarfallSymbols` (`--unused-templates`), while excluding bare `"*:..."` patterns so unrelated templates stay pruned (`#171`).
- Recognize object-literal and PHP-array class properties (`className:`, `*ClassName:` such as Monaco decoration options, `*_class_name:`, `class:`, and optional `classPropertyNames` config) including multi-class strings, ternaries, and template literals in `lint.unusedCssSelectors` without matching ternary fallback branches (`#171`).

## [1.8.5] - 2026-12-28

### Added
- Native Twig hash (`attributes.defaults({ 'data-sf': '...' })`, `form_widget(..., { attr: { 'data-sf': '...' } })`), PHP FormBuilder array (`['data-sf' => '...']`, `['data-sf-slot' => '@slot']`), and JS/hyperscript keyed object support across extraction, `starfall check` / `starfall check --fix`, `starfall refactor rename`, and LSP completion/hover/go-to-definition.
- Support for Twig shorthand ternaries (`{{ cond ? 'token' }}`), matching nested quotes inside Twig/JS-template `data-sf="..."` and `class="..."` attributes, Twig `~` / PHP `.` multi-line concatenation, Stimulus `data-*-class="..."` attributes in `lint.unusedCssSelectors`, `sf.template`/`sf.slot`/`sf.set`/`sf.toggle` renames in `starfall refactor rename`, and optional CSP `nonce` on `initStarfallRuntime({ nonce })`.

### Fixed
- Ignore compiled/published framework asset directories (`public/assets/`, `public/build/`, `public/bundles/`) across project scanning, `starfall build --watch`, `starfall format`, LSP indexing, and `starfallVite` HMR (while keeping plain `public/index.html` static sites scanned), and skip unchanged writes with atomic dot-prefixed temp-file renames in `starfall build` so Symfony AssetMapper dev servers and `asset-map:compile` never see spurious mtime churn or truncated CSS.
- Scope `starfallPostcss()` `dir-dependency` watches to `config.content` (not just inline `options.scanDirs`) to prevent Webpack Encore watch loops, and invalidate `starfallVite` HMR cleanly on `.twig` / `.php` edits outside Vite's JS module graph.
- Step over Twig `{{ ... }}`, `{% ... %}`, and `{# ... #}` blocks (including `>` comparisons like `{% if count > 0 %}`) when scanning HTML tags in `lintDeadClasses`, `lintMarkupForbiddenClasses`, and `lintTemplateSlotContracts`, and mask `{# ... #}` Twig comments in `extractTokensFromContent`, `maskCommentsPreservingOffsets`, and markup linters without prose apostrophes or `//` interfering.
- Auto-dismiss open `sf.dialog()` modals and `sf.tooltip()` popups on `turbo:before-cache` so Symfony UX / Hotwire Turbo Drive never snapshots stuck overlays into its preview cache.

## [1.8.4] - 2026-12-27

### Added
- CLI `--timeout <ms>` flag and `verify` config block (`verify.timeoutMs`, `verify.browser`) in `starfall.config.json` and `starfall.config.schema.json` for `starfall verify` (`#164`).

### Fixed
- Probe native `/usr/bin/google-chrome-stable`, `/usr/bin/google-chrome`, and `/usr/bin/microsoft-edge` ahead of Snap `/usr/bin/chromium` on Linux, reuse a single temporary `--user-data-dir` profile with fast cold-start flags per `starfall verify` run, raise default timeout from `15000` ms to `30000` ms, and retry a single cold `ETIMEDOUT` once (`#164`).
- Retain static CSS class names immediately preceding (or following) template-literal `${...}` interpolations in `lint.unusedCssSelectors` unless they end (or start) with a dynamic prefix/suffix delimiter (`-` or `_`), and step over balanced `${...}` expressions inside quoted HTML `class="..."` attributes (`#164`).
- Normalize CRLF (`\r\n`) to LF (`\n`) when comparing on-disk artifacts against generated output in `starfall types --check`, `starfall build --check`, and `writeStrictStarfallTypesIfChanged` to prevent false stale errors on Windows checkouts (`#164`).
- Audit the root `config.out` master bundle alongside `config.entries` in `starfall audit --budget` when both `config.out` + `config.budget` (or `-o`) and `config.entries` are configured without duplicating entries (`#164`).

## [1.8.3] - 2026-12-27

### Added
- Dual CommonJS `"require"` export (`dist-lib/helper/cjs/sf.js` + declarations) for `starfallcss/helper` so CommonJS TypeScript projects using `"module": "Node16"` resolve `starfallcss/helper` cleanly without `TS1479`, plus ambient module declarations via `starfallcss/client` (`#161`).
- CLI `-v` / `--version` flag printing the installed package version, `--theme` / `--dir` singular flag aliases for `starfall verify`, `--limit` support on `starfall audit --fuzzy`, `augmentJsx` / `--no-augment-jsx` config and CLI parity, and unknown-flag rejection across all CLI subcommands (`#162`).
- Multi-entry support for `starfall audit --budget` (`config.entries` and `--entry`), emitting per-entry `budgetEntries` reports with `entries[].budget`, `entries[].safelist`, and `entries[].treeShakeTemplates` matching `starfall build`.
- `keywordCount` metric on `auditZIndexStacking` (`starfall audit --z-index`) and `includeTemplateDescendants` option on `lint.unusedCssSelectors` (`#161`, `#162`).

### Fixed
- Prune unused inherited `@slot` rules (and reduced-motion fallbacks), unused stdlib-inherited `@variant` rules, and parent-only `extends` selectors under `treeShakeTemplates` / `treeShakeStdlib`, while extracting `data-sf-slot` attributes and `sf.toast()` slot tokens (`#161`).
- Scan nested `& .class` and `& #id` descendant selectors inside `@template` and `@abstract template` blocks in `lint.unusedCssSelectors` (`#161`).
- Honor `var(--sf-color-focus, $color.primary)` in `ui-focus` and `sf.reset` scrollbar hover, and treat `sf.reset`-consumed tokens (`font.sans`, `color.fg`, `color.bg`, `color.border-strong`, `color.focus`) as used in `unusedTokens` (`#161`).
- Load and inject configured `contrastThemes` / `contrastThemesFile` (or `--contrast-themes`) host custom properties onto `:root` during `starfall verify` (`#161`).
- Skip dynamic JS string-concatenation fragments (single-line and Prettier-wrapped multi-line) inside `class="..."` during `lintDeadClasses` and `lintMarkupForbiddenClasses`, and scan Prettier-wrapped multi-line `.className =` assignments in `lintDeadClasses` (`#161`).
- Exclude non-numeric CSS `z-index` keywords (`auto`, `inherit`, `initial`, `unset`, `revert`) from `rawCount` in `starfall audit --z-index` so it agrees with `lint.noRawZIndex` (`#162`).
- Emit unified strict TypeScript declarations (`generateStrictStarfallTypes`, including `SfHelperRegistry` and `declare global` React/JSX/Svelte `HTMLAttributes` augmentation for the configured attribute) across `starfall build`, `starfall types`, `starfall schema --ts`, `starfallVite({ dts })`, `starfallEsbuild({ dts })`, and `starfallPostcss({ dts })` so all tools match byte-for-byte, and read package version dynamically across CLI, SARIF, and LSP (`#162`).
- Cluster only direct (unexpanded) declarations in `starfall audit --fuzzy`, expand each cluster to its full closed rule set, and prune strictly subsumed sub-clusters (`#162`).

## [1.8.2] - 2026-12-26

### Fixed
- Allow `readJsAssignmentExpr` to skip leading line breaks and comments and continue across multi-line `+`, `?`, `:`, `&&`, `||`, `??`, and `.` chains so Prettier-wrapped `.className =` and `.dataset.sf =` assignments are scanned accurately (`#159`).
- Stop `SF_FLEX_CLIP_SHRINK` (and `SF_FLEX_ZERO_BASIS_COLLAPSE`) from flagging horizontal flex-row grandchildren inside scrolling flex columns when an intermediate flex-row combinator/parent or a sibling non-shrinking flex-row wrapper owns the flex-column item role (`#159`).
- Declare `sideEffects` in `package.json` (marking all non-global modules, including `starfallcss/helper`, side-effect-free) and annotate `sf`, `sfToast`, and WeakMap initializers with `/*#__PURE__*/` so esbuild and Vite tree-shake `import { sfTemplate, sfSlot } from 'starfallcss/helper'` without pulling in motion, overlay, or color helpers (`#159`).

## [1.8.1] - 2026-12-26

Supersedes unpublished tag `v1.8.0` (blocked at the CI security gate by two CodeQL polynomial-regex findings in the slot target parser).

### Added
- Typed `starfallcss/helper` project augmentation (`SfHelperRegistry`) emitted automatically by `starfall types` (configurable via `augmentHelper` / `--no-augment-helper`), alongside runtime `sf.template`, `sf.slot`, `sfSlot`, and typed `sf.set` / `sf.state` overloads (`#150`).
- Support for `@slot` blocks nested inside `@cq(...)`, `@container`, `@md`..`@2xl`, and `@media`, emitting donut `@scope` rules into the matching cascade layer (`#144`).
- Post-emit unexpanded syntax guard (`SF_UNEXPANDED_SYNTAX`) catching leaked `$token` references or `|` pipe operators in compiled CSS declarations (`#144`).
- Inheritance and contrast diagnostics: `SF_SUBCLASS_BLOCK_SHADOW` for subclass root properties shadowed by inherited `@block` rules, `SF_DROPPED_STATE_HOOK` for `@state` overrides dropping `@motion-reduce` or parent declarations without `@parent;`, and `(via var() fallback)` annotations in `SF_TEMPLATE_CONTRAST` (`#145`).
- Generalized `@interface` `@require` constraints supporting `min-height: 0` and arbitrary `<property>: <value>` or `<property>` checks on `@slot`s and template roots (`#154`).
- `@contrast-ignore;` and `@contrast-role non-text;` directives plus `contrastIgnoreSelectors` config option across CLI, Vite, esbuild, PostCSS, and LSP to exempt non-text decorative elements from `SF_TEMPLATE_CONTRAST` (`#155`).
- Per-variant tree-shaking under `treeShakeTemplates: true` (pruning unused inherited stdlib/template `@variant`s) and a `--sf-btn-radius` custom property hook on `ui-btn` (`#146`, `#156`).
- `SF_FLEX_CLIP_SHRINK` (`requireFlexShrinkOnClippedColumnItem`) check in `lint.layoutSafety` for `overflow: hidden` children inside scrolling flex columns (`#141`).
- `--exact-only`, `--token-categories <color,space,radius,text>`, `audit.tokens` config block, `lint.noRawColors.allowFiles` integration, and category-accurate codes (`SF_NO_RAW_COLOR`, `SF_RAW_SPACE_TOKEN`, `SF_RAW_RADIUS_TOKEN`, `SF_RAW_TEXT_TOKEN`) in `starfall audit --tokens` (`#153`).

### Fixed
- Replace polynomial-backtracking regular expressions in slot target parsing, `@contains required`, and `@interface @require` parsing with linear-time scanning (`js/polynomial-redos`).
- Evaluate `$token` references and `|` pipe filters inside multi-frame `@keyframes` bodies (`#144`).
- Accumulate and deterministically merge ASTs across multi-entry `.sf.css` modules in `starfallVite({ dts })` with optional `dtsScope` filtering and `buildEnd()` emission (`#144`).
- Treat `$color.focus` (and fallback `$color.primary`) as consumed when `includeFocusReset: true` is active under `unusedTokens` in both CLI and LSP (`#140`).
- Ignore empty-string style resets (`""`, `''`, `` `` ``) by default in `lint.noInlineStyles` `mode: "static-values"` via `ignoreEmptyResets: true` (`#143`).
- Skip JS/TS ternary condition literals (left of `?`) and comparison `&&` guards during static `data-sf` scanning (`#146`).
- Normalize vendor-prefixed properties (`-webkit-backdrop-filter`, `-webkit-background-clip`, `-webkit-appearance`, `-webkit-user-select`, `-webkit-mask-image`) before unprefixed counterparts in both `starfall format` and compiled CSS (`#146`).
- Expand `@include` macros and `@use` traits when resolving enclosing `@variant` colors for nested pseudo-rule contrast auditing (`#147`).
- Track ternary/array `.className` assignments, multi-token dynamic prefixes and suffixes, and factory object-literal ID properties (`id`, `*Id`, `*_id`, `idPropertyNames`) in `lint.unusedCssSelectors` (`#148`).
- Allow balanced TypeScript generic type arguments (`<...>`) on `sf`, `sfSlot`, `sf.template`, and `sf.slot` in `warnDynamicSf` and static token extraction (`#149`).
- Scan `@macro` default parameter expressions for reachable macros in `unusedTokens` (`#151`).
- Forward `entries[].safelist` per entry and emit/`--check` top-level `config.types` in multi-entry `starfall build` (`#152`).
- Make `ui-btn` `hover`, `busy`, and `danger` styles derive cleanly from semantic bridge tokens so extending `ui-btn` passes WCAG AA across Dark+, Light+, and High Contrast themes (`#156`).

### Changed
- Upgraded all 10 showcase subsites and the main demo site to StarfallCSS 1.8 syntax (`--sf-btn-radius`, nested `@slot` inside `@cq(...)`, clean `@block motion`), removing 170+ lines of boilerplate variant overrides.
- Aligned `publish.yml`, `security.yml`, `malware-scan.yml`, `AGENTS.md`, and `SECURITY.md` with tag-triggered releases, in-pipeline tarball malware scanning, offline Sigstore provenance bundles, and attached release reports.
- Removed the redundant `#sc-dots` scrubber bar beneath the demo showcase accordion.

## [1.7.0] - 2026-12-26

### Added
- Compile-time `@interface` declarations and `implements` clauses (member, `:focus-visible`, and `min-width: 0` slot requirements) with LSP hover/definition support (`#127`).
- Compile-time `@abstract template` declarations with virtual defaults and required `@abstract` blocks, slots, variants, and states validated on concrete subclasses (`#131`).
- External contrast theme palette modules (`contrastThemesFile`, registered as a watch dependency in Vite, esbuild, PostCSS, and CLI), `@contrast-bg`, and `contrastPairs` across templates and `@layer sf.*` blocks (`#129`).
- Foreground alpha and element opacity factoring in WCAG AA contrast checks, plus the `noContainerOpacity` lint rule with `ignoreSelectors` (`#128`).
- Optional `includeFocusReset` (`--focus-reset`) in `@layer sf.reset` (`#126`).
- Extended `preferColorPipe` (aliased from `preferAlphaPipe`) for `darken()`, `lighten()`, and `mix()` `color-mix()` expressions with exact operand order preservation (`#123`).
- Optional utility-layer scanning in `preferLogicalProperties` and granular `noInlineStyles` modes (`all` / `layout` / `static`) (`#124`).
- `unusedCssSelectors` (`starfall audit --unused-selectors`) to detect dead `.class` and `#id` selectors in `@layer sf.utilities` and raw CSS (`#125`).
- Template-vs-utilities layer ratio metrics and optional `maxUtilityLayerRatio` ratchet in `starfall audit --budget` (`#130`).

### Fixed
- Allow `includeHiddenReset: true` independently when `includeReset: false` (`#121`).
- Deduplicate per-block `contrastThemes` checks, classify theme palettes by relative luminance to prevent light/dark cross-mixing, and report all failing themes without short-circuiting (`#122`).
- Verify inline `@include` source-order expansion across all rule scopes, fix diamond/repeated macro tracking in computed-style inspection and auditors, and add full `#132` regression tests (`#132`).
- Animate mobile and iOS Safari showcase accordion slide height and slot transitions cleanly without layout snaps.

### Changed
- Decomposed all 13 large `src/` monoliths into focused, acyclic submodules with zero breaking changes and zero import cycles.
- Updated Vite configs to `import.meta.dirname` to silence Vite 8 deprecation warnings.

## [1.6.0] - 2026-12-25

### Added
- Declaration-level Source Map v3 support, enhanced DRY/impact/refactor/context agent tooling, and Starfall LSP improvements (`#114`-`#118`).

## [1.5.0] - 2026-12-25

### Added
- Strict TypeScript declaration generation (`starfall types`), active DRY/cascade/layout auditors, and Starfall formatter (`starfall format`).

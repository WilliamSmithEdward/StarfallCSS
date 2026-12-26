# Changelog

All notable changes to StarfallCSS are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and StarfallCSS adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Align `publish.yml`, `security.yml`, `malware-scan.yml`, `AGENTS.md`, and `SECURITY.md` with tag-triggered releases, in-pipeline tarball malware scanning, offline Sigstore provenance bundles, and attached release reports.
- Remove the redundant `#sc-dots` scrubber bar beneath the demo showcase accordion.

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

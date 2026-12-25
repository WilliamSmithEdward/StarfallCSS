# StarfallCSS for VS Code

Lightweight VS Code extension providing first-class authoring support for `.sf.css` / `.sf` stylesheets and `data-sf="..."` attributes across HTML, TypeScript, JavaScript, JSX/TSX, Vue, Svelte, Twig, and PHP.

## Features

- **TextMate Syntax Highlighting** for `.sf.css` and `.sf` files (`@theme`, `@template`, `@macro`, `@use`, `@include`, `@block`, `@slot`, `@variant`, `@state`, `@apply`, `@for`, `@each`, `@motion-reduce`, `@rtl`, `@ltr`, `@forced-colors`, `@contrast-more`, `$tokens`, `#{...}` interpolation, and pipe filters).
- **Live Inline Diagnostics** powered by the StarfallCSS compiler and `starfall.config.json` lint rules (`starfall lsp`).
- **Context-Aware Autocomplete** for `@theme` tokens, `--sf-*` variables, `@template` / `@macro` names, `@slot` / `@variant` / `@state` names, and utilities inside both `.sf.css` and `data-sf="..."` attributes.
- **Hover Documentation** showing resolved light/dark token values, template variants/slots, and `@layer` explanations.
- **Go-to-Definition** jumping from `@use`, `@include`, `$token`, `var(--sf-*)`, and `data-sf="..."` straight to the declaring `.sf.css` location.
- **Format Document / Format on Save** wired directly to `formatStarfall` (`starfall format`) with AST and comment safety verification.

## Requirements

Install `starfallcss` in your workspace (or point `starfallcss.serverCommand` at a global `starfall` CLI executable). The extension launches `starfall lsp` over stdio with zero extra npm dependencies.

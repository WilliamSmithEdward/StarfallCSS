import type { CompileOptions } from '../types.js';

export const RESET_CSS = [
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
  '  background: color-mix(in oklab, var(--sf-color-focus, var(--sf-color-primary)) 52%, var(--sf-color-border-strong));',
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

export const HIDDEN_RESET_CSS = '[hidden] {\n  display: none !important;\n}';

export const FOCUS_RESET_CSS = [
  ':where(button, input, select, textarea, a, summary, [tabindex]):focus {',
  '  outline: none;',
  '}',
  ':where(button, input, select, textarea, a, summary, [tabindex]):focus-visible {',
  '  outline: 1px solid var(--sf-color-focus, var(--sf-color-primary));',
  '  outline-offset: -1px;',
  '}',
].join('\n');

export const SCRIPT_LINE_HEIGHT_CSS = [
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

export const INTERPOLATE_SIZE_RESET_CSS = ':root {\n  interpolate-size: allow-keywords;\n}';

export const CANONICAL_LAYER_NAMES = [
  'sf.reset',
  'sf.tokens',
  'sf.templates',
  'sf.slots',
  'sf.variants',
  'sf.utilities',
  'sf.states',
  'sf.overrides',
] as const;

export const VALID_LAYER_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_.-]*$/;

export function buildLayerOrderHeader(options: CompileOptions): string {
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

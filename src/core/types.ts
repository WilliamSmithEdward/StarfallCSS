export interface TemplateParam {
  name: string;
  defaultValue: string;
}

export type RuleStatement =
  | { kind: 'declaration'; property: string; value: string }
  | { kind: 'apply'; tokens: string[] }
  | { kind: 'include'; name: string; args: string[] }
  | { kind: 'use'; name: string; args?: string[] }
  | { kind: 'parent' }
  | {
      kind: 'for';
      variable: string;
      from: string;
      to: string;
      inclusive: boolean;
      step?: string;
      statements: RuleStatement[];
    }
  | {
      kind: 'each';
      variable: string;
      values: string[];
      statements: RuleStatement[];
    }
  | { kind: 'nested'; selector: string; statements: RuleStatement[] };

export interface BlockNode {
  name: string;
  statements: RuleStatement[];
}

export interface VariantNode {
  /** Optional group name, e.g. 'tone' in @variant tone { primary { ... } } */
  group?: string;
  /** Variant value name, e.g. 'primary' or 'lg' */
  name: string;
  statements: RuleStatement[];
  slots?: SlotNode[];
}

export interface StateNode {
  name: string;
  statements: RuleStatement[];
  slots?: SlotNode[];
}

export interface SlotNode {
  /** Semantic tag, selector, or @slotName, e.g. 'header', 'footer', 'a', 'th', 'cell' */
  target: string;
  /** True when declared as `@slot required <target> { ... }`. */
  required?: boolean;
  statements: RuleStatement[];
  blockOrder?: string[];
  blocks?: Record<string, BlockNode>;
}

export interface ContainsContract {
  /** Companion `@template` name (e.g. `'xl-panel-bar'`) or `@slot` token (e.g. `'@row'`). */
  target: string;
  kind: 'template' | 'slot';
  required?: boolean;
}

export interface TemplateNode {
  name: string;
  extends?: string;
  params: TemplateParam[];
  vars: Record<string, string>;
  uses: string[];
  /** Optional declared companion child templates or slots (`@contains xl-panel-bar, @row;`). */
  contains?: ContainsContract[];
  baseStatements: RuleStatement[];
  blockOrder: string[];
  blocks: Record<string, BlockNode>;
  variants: VariantNode[];
  /** Optional default variant names applied in `sf.templates` / `sf.slots` (overridden naturally by `sf.variants`). */
  defaults?: string[];
  states: StateNode[];
  slots: SlotNode[];
  /** True when defined by the built-in `@import "starfall:ui"` standard library. */
  isStdlib?: boolean;
}

export interface MacroNode {
  name: string;
  params: TemplateParam[];
  statements: RuleStatement[];
}

export interface KeyframeNode {
  name: string;
  body: string;
  isStdlib?: boolean;
}

export interface PropertyRuleNode {
  name: string;
  syntax?: string;
  inherits?: string;
  initialValue?: string;
  rawBody: string;
}

export interface ThemeBlock {
  mode: 'default' | 'dark' | 'light' | 'bridge' | 'all' | 'dark-inherit' | (string & {});
  tokens: Record<string, string>;
}

export type StarfallLayerTier =
  'reset' | 'tokens' | 'templates' | 'slots' | 'variants' | 'utilities' | 'states' | 'overrides';

export type StarfallDiagnosticCode =
  | 'SF_INVALID_TEMPLATE_HEADER'
  | 'SF_INVALID_MACRO_HEADER'
  | 'SF_INVALID_MACRO_ARGS'
  | 'SF_INVALID_INCLUDE'
  | 'SF_INVALID_LOOP'
  | 'SF_UNRECOGNIZED_STATEMENT'
  | 'SF_NESTED_SLOT'
  | 'SF_UNKNOWN_LAYER'
  | 'SF_CIRCULAR_INHERITANCE'
  | 'SF_CIRCULAR_MACRO'
  | 'SF_UNKNOWN_TEMPLATE'
  | 'SF_UNKNOWN_MACRO'
  | 'SF_UNKNOWN_UTILITY'
  | 'SF_UNKNOWN_TOKEN'
  | 'SF_UNKNOWN_PIPE'
  | 'SF_INVALID_PIPE_ARG'
  | 'SF_UNKNOWN_STATE'
  | 'SF_UNKNOWN_DEFAULT'
  | 'SF_ORPHAN_PARENT'
  | 'SF_SUSPICIOUS_BLOCK'
  | 'SF_SUSPICIOUS_SLOT'
  | 'SF_MISMATCHED_VARIANT'
  | 'SF_UNKNOWN_PARAM'
  | 'SF_UNKNOWN_SLOT'
  | 'SF_CONTRAST_FAILURE'
  | 'SF_VARIANT_MASKS_STATE'
  | 'SF_GRADIENT_BG_TRANSITION'
  | 'SF_TEMPLATE_CONTRAST'
  | 'SF_INHERITED_VARIANT_CLOBBER'
  | 'SF_SLOT_HTML_TAG_COLLISION'
  | 'SF_INTERACTIVE_A11Y'
  | 'SF_FORBIDDEN_VAR_PREFIX'
  | 'SF_NO_IMPORTANT'
  | 'SF_NO_RAW_COLOR'
  | 'SF_MAX_FILE_LINES'
  | 'SF_PREFER_LOGICAL_PROPERTY'
  | 'SF_FORBIDDEN_CLASS_ON_DATA_SF'
  | 'SF_DEAD_CLASS'
  | 'SF_UNKNOWN_CONTAINS'
  | 'SF_MISSING_REQUIRED_SLOT'
  | 'SF_UNSTYLED_SLOT_SIBLING'
  | 'SF_MACRO_MATCH'
  | 'SF_DUPLICATE_BLOCK'
  | 'SF_CASCADE_SHADOW'
  | 'SF_FLEX_ZERO_BASIS_COLLAPSE'
  | 'SF_FLEX_SCROLL_MIN_HEIGHT'
  | 'SF_ELLIPSIS_MIN_WIDTH'
  | 'SF_NO_RAW_Z_INDEX'
  | 'SF_DYNAMIC_SF_UNTRACKED'
  | 'SF_PREFER_ALPHA_PIPE'
  | 'SF_UNUSED_KEYFRAME'
  | 'SF_UNKNOWN_KEYFRAME'
  | 'SF_NO_INLINE_STYLE'
  | 'SF_BUDGET_EXCEEDED'
  | 'SF_UNUSED_TOKEN'
  | 'SF_UNUSED_TEMPLATE'
  | 'SF_UNUSED_MACRO';

export interface LayeredCssBlock {
  layer: StarfallLayerTier;
  statements: RuleStatement[];
}

export interface StarfallAST {
  themes: ThemeBlock[];
  macros: Record<string, MacroNode>;
  templates: Record<string, TemplateNode>;
  templateOrder: string[];
  layeredCss: LayeredCssBlock[];
  keyframes?: KeyframeNode[];
  properties?: PropertyRuleNode[];
  rawCss: string[];
  diagnostics: StarfallDiagnostic[];
}

export interface StarfallDiagnostic {
  level: 'warning' | 'error';
  code?: StarfallDiagnosticCode;
  message: string;
  token?: string;
  suggestion?: string;
  file?: string;
  line?: number;
  column?: number;
}

export type StarfallImportResolver =
  Record<string, string> | ((importPath: string) => string | null | undefined);

export interface CompileOptions {
  /** HTML attribute name to target. Defaults to 'data-sf'. */
  attribute?: string;
  /** Optional source filename for `.sf.css` diagnostics when passing a raw string. */
  file?: string;
  /** Emit @layer sf.reset baseline box-sizing rules. Defaults to true. */
  includeReset?: boolean;
  /** Emit `[hidden] { display: none !important; }` in `sf.reset` so templates setting `display: flex|grid` never override HTML `hidden`. Defaults to true. */
  includeHiddenReset?: boolean;
  /** Emit built-in multi-script `:lang(...)` line-height guards (Urdu, Devanagari, Bengali, Telugu, Arabic, Vietnamese) inside `sf.reset`. Defaults to false. */
  includeScriptLineHeight?: boolean;
  /** Emit `:root { interpolate-size: allow-keywords; }` inside `sf.reset` for pure-CSS `0 -> auto` `<details>` and height transitions. Defaults to false. */
  includeInterpolateSize?: boolean;
  /** Emit @layer sf.tokens CSS custom properties. Defaults to true. */
  includeTheme?: boolean;
  /** Emit built-in dark theme overrides under `[data-theme="dark"]` and `prefers-color-scheme: dark`. Defaults to true. Set false when bridging runtime CSS variables. */
  includeDefaultDarkTheme?: boolean;
  /** Automatically emit `@media (prefers-reduced-motion: reduce)` (`transition: none; animation: none;`) for rules declaring `transition` or `animation` without an explicit `@motion-reduce` block. Defaults to false. */
  autoMotionReduce?: boolean;
  /** Selector strategy for `@rtl` / `@ltr` modifiers: `'both'` (`:dir()` + `[dir="..."]` fallback, default), `'dir-pseudo'` (`:dir()`), or `'attr'` (`[dir="..."]`). */
  rtlSelector?: 'dir-pseudo' | 'attr' | 'both';
  /** Layer names prepended ahead of `sf.reset` in the `@layer` preamble (e.g. `['vendor', 'monaco']`). */
  prependLayers?: string[];
  /** Custom full `@layer` preamble order (any omitted canonical `sf.*` layers are appended in canonical order). */
  layers?: string[];
  /** Strip comments and redundant whitespace with deterministic cross-platform LF output. Defaults to false. */
  minify?: boolean;
  /** Generate a CSS Source Map v3 (`CompileResult.map`, or append inline data URI when `'inline'`). Defaults to false. */
  sourceMap?: boolean | 'inline';
  /** Output CSS filename recorded in the Source Map v3 `file` field (e.g. `'starfall.css'`). */
  sourceMapFile?: string;
  /** Optional base directory used to emit portable relative paths in Source Map v3 `sources`. */
  sourceMapBaseDir?: string;
  /** Embed original `.sf.css` source texts into Source Map v3 `sourcesContent`. Defaults to true when source maps are enabled. */
  sourceMapIncludeContent?: boolean;
  /** Optional map of source file paths to raw source text for `sourcesContent` embedding. */
  sourceMapSources?: Record<string, string>;
  /** Optional first-occurrence markup locations for scanned utility tokens (`token -> { file, line, column }`). */
  utilityLocations?: Record<string, { file?: string; line: number; column?: number }>;
  /** Tree-shake unreachable user templates, macros, keyframes, and `@theme` tokens when `content` or `tokens` is provided (for per-entry bundle splitting). Defaults to false. */
  treeShakeTemplates?: boolean;
  /** Explicit template/variant/utility safelist (exact names or `*` globs) pinned when tree-shaking. */
  safelist?: string[];
  /** Optional named host theme variable palettes (e.g. Dark+, Light+, High Contrast) for WCAG contrast auditing of bridged `var(--host-*)` tokens. */
  contrastThemes?: Record<string, Record<string, string>>;
  /** Emit `SF_DYNAMIC_SF_UNTRACKED` warnings when dynamic `dataset.sf` / `setAttribute("data-sf", ...)` expressions cannot be statically resolved. */
  warnDynamicSf?: boolean;
  /** Explicit tokens found in markup (e.g. ['pad:6', 'hover:lift', '@md:cols:3']). */
  tokens?: Iterable<string>;
  /** Raw markup strings (HTML, JSX, Vue, Svelte, Twig, etc.) to scan for tokens. */
  content?: string[];
  /** Tree-shake unused `@import "starfall:ui"` templates when `content` or `tokens` is provided. Defaults to true. */
  treeShakeStdlib?: boolean;
  /** Optional allowlist restricting emitted templates to only the named templates (useful for single-template inspection). */
  onlyTemplates?: string[];
  /** Optional virtual file map or resolver for `@import "./other.sf.css";` in non-Node environments. */
  imports?: StarfallImportResolver;
  /** Optional callback invoked for every compiler or parser diagnostic. */
  onDiagnostic?: (diagnostic: StarfallDiagnostic) => void;
  /** Custom theme token overrides merged over the built-in Starfall default theme. */
  themeOverrides?: {
    default?: Record<string, string>;
    dark?: Record<string, string>;
  };
}

export interface CompiledLayers {
  reset: string;
  tokens: string;
  templates: string;
  slots: string;
  variants: string;
  utilities: string;
  states: string;
  overrides: string;
}

export interface CompileResult {
  css: string;
  /** Optional Source Map v3 JSON string when `sourceMap: true`. */
  map?: string;
  layers: CompiledLayers;
  /** All template names defined in the parsed AST (in source order). */
  templates: string[];
  /** Template names actually emitted into CSS (after optional `starfall:ui` tree-shaking). */
  emittedTemplates: string[];
  matchedUtilities: string[];
  diagnostics: StarfallDiagnostic[];
}

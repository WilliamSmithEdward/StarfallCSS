export interface TemplateParam {
  name: string;
  defaultValue: string;
}

export type RuleStatement =
  | { kind: 'declaration'; property: string; value: string }
  | { kind: 'apply'; tokens: string[] }
  | { kind: 'include'; name: string; args: string[] }
  | { kind: 'parent' }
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
  statements: RuleStatement[];
  blockOrder?: string[];
  blocks?: Record<string, BlockNode>;
}

export interface TemplateNode {
  name: string;
  extends?: string;
  params: TemplateParam[];
  vars: Record<string, string>;
  uses: string[];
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

export interface ThemeBlock {
  mode: 'default' | 'dark' | 'light';
  tokens: Record<string, string>;
}

export type StarfallLayerTier =
  | 'reset'
  | 'tokens'
  | 'templates'
  | 'slots'
  | 'variants'
  | 'utilities'
  | 'states'
  | 'overrides';

export type StarfallDiagnosticCode =
  | 'SF_INVALID_TEMPLATE_HEADER'
  | 'SF_INVALID_MACRO_HEADER'
  | 'SF_INVALID_INCLUDE'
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
  | 'SF_INTERACTIVE_A11Y';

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
}

export type StarfallImportResolver =
  | Record<string, string>
  | ((importPath: string) => string | null | undefined);

export interface CompileOptions {
  /** HTML attribute name to target. Defaults to 'data-sf'. */
  attribute?: string;
  /** Optional source filename for `.sf.css` diagnostics when passing a raw string. */
  file?: string;
  /** Emit @layer sf.reset baseline box-sizing rules. Defaults to true. */
  includeReset?: boolean;
  /** Emit @layer sf.tokens CSS custom properties. Defaults to true. */
  includeTheme?: boolean;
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
  layers: CompiledLayers;
  /** All template names defined in the parsed AST (in source order). */
  templates: string[];
  /** Template names actually emitted into CSS (after optional `starfall:ui` tree-shaking). */
  emittedTemplates: string[];
  matchedUtilities: string[];
  diagnostics: StarfallDiagnostic[];
}

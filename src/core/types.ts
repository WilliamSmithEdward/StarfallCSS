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
}

export interface StateNode {
  name: string;
  statements: RuleStatement[];
}

export interface SlotNode {
  /** Semantic tag or selector, e.g. 'header', 'footer', 'a', 'th' */
  target: string;
  statements: RuleStatement[];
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
  states: StateNode[];
  slots: SlotNode[];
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

export interface StarfallAST {
  themes: ThemeBlock[];
  macros: Record<string, MacroNode>;
  templates: Record<string, TemplateNode>;
  templateOrder: string[];
  rawCss: string[];
  diagnostics: StarfallDiagnostic[];
}

export interface StarfallDiagnostic {
  level: 'warning' | 'error';
  message: string;
}

export interface CompileOptions {
  /** HTML attribute name to target. Defaults to 'data-sf'. */
  attribute?: string;
  /** Emit @layer sf.reset baseline box-sizing rules. Defaults to true. */
  includeReset?: boolean;
  /** Emit @layer sf.tokens CSS custom properties. Defaults to true. */
  includeTheme?: boolean;
  /** Explicit tokens found in markup (e.g. ['pad:6', 'hover:lift', '@md:cols:3']). */
  tokens?: Iterable<string>;
  /** Raw markup strings (HTML, JSX, Vue, Svelte, Twig, etc.) to scan for tokens. */
  content?: string[];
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
  templates: string[];
  matchedUtilities: string[];
  diagnostics: StarfallDiagnostic[];
}

import type {
  StarfallCascadeShadowRule,
  StarfallDuplicatesRule,
  StarfallLayoutSafetyRule,
} from '../auditor/records.js';
import { isEscapedAt } from '../filters.js';

export interface StarfallLintRuleToggle {
  enabled?: boolean;
  allowFiles?: string[];
}

export interface StarfallForbidVarPrefixesRule {
  prefixes: string[];
  allowFiles?: string[];
}

export interface StarfallMaxFileLinesRule {
  max: number;
  allowFiles?: string[];
}

export interface StarfallForbidClassesRule {
  classes: string[];
  allowFiles?: string[];
}

export interface StarfallNoDeadClassesRule {
  enabled?: boolean;
  /** Optional external CSS files whose defined `.class` selectors count as known (e.g. `["src/bridge.css"]`). */
  externalCss?: string[];
  /** Class name prefixes to ignore (e.g. `["codicon*", "monaco-*"]`). */
  ignorePrefixes?: string[];
  /** Exact class names or glob patterns to ignore as JS-only DOM hooks. */
  ignoreClasses?: string[];
  /** Automatically ignore classes matched by `querySelector` / `closest` / `getElementsByClassName` in project sources. Defaults to true. */
  ignoreDomQueryHooks?: boolean;
  allowFiles?: string[];
}

export interface StarfallSlotContractsRule {
  enabled?: boolean;
  /** Also warn when a sibling element inside a slotted container lacks `data-sf`. Defaults to false. */
  warnUnstyledSiblings?: boolean;
  allowFiles?: string[];
}

export interface StarfallPreferAlphaPipeRule extends StarfallLintRuleToggle {
  /** Only flag `color-mix(..., transparent)` alpha patterns and ignore `darken`/`lighten`/`mix` (`#123`). Defaults to false. */
  alphaOnly?: boolean;
}

export interface StarfallPreferLogicalRule extends StarfallLintRuleToggle {
  /** Also check `@layer sf.utilities` and raw CSS rules outside `@rtl`/`@ltr` scopes (`#124`). Defaults to false. */
  includeUtilities?: boolean;
}

export interface StarfallNoInlineStylesRule extends StarfallLintRuleToggle {
  /**
   * Inline-style enforcement mode (`#124`):
   * - `'all'` (default): strict-CSP mode flagging every inline `style=` and `.style.*` mutation.
   * - `'physical-only'`: flag physical directional inline properties (`left`, `right`, `margin-left`, `padding-right`, etc.).
   * - `'static-values'`: allow dynamic runtime geometry/custom-property assignments while flagging static literal values.
   */
  mode?: 'all' | 'physical-only' | 'static-values';
  /** CSS properties (kebab-case, camelCase, or `*` glob like `"--*"`) allowed in inline styles. */
  allowProperties?: string[];
  /** Flag physical directional properties even when `mode` is `'static-values'`. */
  forbidPhysicalProperties?: boolean;
  /** Flag hardcoded color literals (`#hex`, `rgb()`, `rgba()`, `hsl()`, `oklch()`) inside inline styles. */
  forbidStaticColors?: boolean;
  /** In `mode: 'static-values'`, treat empty-string assignments (`""`, `''`, `` `` ``) as style resets rather than static values. Defaults to true. */
  ignoreEmptyResets?: boolean;
}

export interface StarfallNoContainerOpacityRule extends StarfallLintRuleToggle {
  /** Exact rule/template/slot names or `*` glob patterns exempted from container opacity warnings (e.g. `[".overlay-*", "toast-backdrop"]`). */
  ignoreSelectors?: string[];
}

export interface StarfallUnusedCssSelectorsRule extends StarfallLintRuleToggle {
  /** Selector prefixes to ignore (e.g. `["codicon-", "hljs-"]`). */
  ignorePrefixes?: string[];
  /** Exact selectors or glob patterns to ignore (e.g. `[".is-*", "#app"]`). */
  ignoreSelectors?: string[];
  /** Ignore classes/IDs referenced by JS DOM queries (`querySelector`, `getElementById`, etc.). Defaults to true. */
  ignoreDomQueryHooks?: boolean;
  /** Additional safelist patterns (exact or `*` globs). */
  safelist?: string[];
  /** Extra object-literal property names whose string values are treated as live DOM IDs (in addition to `id`, `*Id`, and `*_id`). */
  idPropertyNames?: string[];
  /** Extra object-literal property names whose string values are treated as live CSS classes (in addition to `className`, `class`, `*ClassName`, and `*_class_name`). */
  classPropertyNames?: string[];
  /** Scan nested `& .class` / `& #id` descendant selectors inside `@template` / `@abstract template` blocks (`#161.2`). Defaults to true. */
  includeTemplateDescendants?: boolean;
}

export interface StarfallLintConfig {
  /** Disallow raw `var(--prefix-*)` custom properties outside allowlisted token files. */
  forbidVarPrefixes?: string[] | StarfallForbidVarPrefixesRule;
  /** Flag `!important` declarations and `| important` pipe filters. */
  noImportant?: boolean | StarfallLintRuleToggle;
  /** Flag hardcoded hex, `rgb()`, `rgba()`, `hsl()`, and `hsla()` colors outside `@theme` blocks and allowlisted files. */
  noRawColors?: boolean | StarfallLintRuleToggle;
  /** Optional per-file maximum line count ceiling for `.sf.css` / `.sf` modules. */
  maxFileLines?: number | StarfallMaxFileLinesRule;
  /** Flag physical directional CSS properties (`margin-left`, `padding-right`, `left`, `right`, `text-align: left/right`) inside templates (and optionally `@layer sf.utilities` / raw CSS via `includeUtilities: true`) unless inside `@rtl`/`@ltr` or allowlisted files (`#124`). */
  preferLogicalProperties?: boolean | StarfallPreferLogicalRule;
  /** Flag HTML/JSX/TSX elements carrying both `data-sf="..."` and a forbidden unlayered third-party class (e.g. `["codicon"]`). */
  forbidClassesOnDataSf?: string[] | StarfallForbidClassesRule;
  /** Flag static CSS class literals with no matching rule in compiled CSS when the element carries no `data-sf` attribute. */
  noDeadClasses?: boolean | StarfallNoDeadClassesRule;
  /** Opt-in detector for orphaned `.class` and `#id` selectors in `@layer sf.utilities` and raw CSS of `.sf.css` files (`#125`). */
  unusedCssSelectors?: boolean | StarfallUnusedCssSelectorsRule;
  /** Validate `@slot required` / `@contains required` contracts (and optionally unstyled sibling elements inside slotted containers). */
  validateSlotContracts?: boolean | StarfallSlotContractsRule;
  /** Report rules duplicating existing `@macro` bodies or sharing `>= minDeclarations` identical declarations (`#109`). */
  noDuplicates?: boolean | StarfallDuplicatesRule;
  /** Detect same-layer modifier shadowing and cross-layer `@template` state/variant overrides (`#110`). */
  cascadeShadowing?: boolean | StarfallCascadeShadowRule;
  /** Opt-in flexbox & truncation layout-safety lint pack (`noZeroBasisInAutoFlexColumn`, `requireMinHeightOnFlexScroll`, `requireMinWidthOnEllipsis`) (`#111`). */
  layoutSafety?: boolean | StarfallLayoutSafetyRule;
  /** Flag raw numeric `z-index` declarations outside `@theme` blocks, suggesting `$z.*` semantic tokens (`#117`). */
  noRawZIndex?: boolean | StarfallLintRuleToggle;
  /** Flag verbose `color-mix()` expressions and suggest Starfall color pipes (`alpha()`, `darken()`, `lighten()`, `mix()`) (`#117`, `#123`). */
  preferAlphaPipe?: boolean | StarfallPreferAlphaPipeRule;
  /** Generalized alias for `preferAlphaPipe` enforcing `alpha()`, `darken()`, `lighten()`, and `mix()` Starfall pipe syntax (`#123`). */
  preferColorPipe?: boolean | StarfallLintRuleToggle;
  /** Flag `opacity < 1` on non-disabled template/container blocks, suggesting `$color.fg | alpha(...)` instead (`#128`). */
  noContainerOpacity?: boolean | StarfallNoContainerOpacityRule;
  /** Flag inline `style="..."` HTML/JSX attributes and imperative `.style.*` mutations (supports `'all'`, `'physical-only'`, and `'static-values'` modes, `#118`, `#124`). */
  noInlineStyles?: boolean | StarfallNoInlineStylesRule;
  /** Warn when imperative `dataset.sf` / `setAttribute("data-sf", ...)` expressions cannot be statically tracked under `--tree-shake` (`#117`). */
  warnDynamicSf?: boolean | StarfallLintRuleToggle;
  /** Report unused `@theme` tokens (and allow safe `--fix` removal). */
  unusedTokens?: boolean | StarfallLintRuleToggle;
  /** Report unused `@template` definitions (accounting for `extends`, top-level `@use`, nested `@use`, and markup usage). */
  unusedTemplates?: boolean | StarfallLintRuleToggle;
  /** Report unused `@macro` definitions. */
  unusedMacros?: boolean | StarfallLintRuleToggle;
  /** Report unused custom `@keyframes` definitions (`#118`). */
  unusedKeyframes?: boolean | StarfallLintRuleToggle;
}

export function normalizePathSlashes(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Matches a relative or absolute file path against simple allowlist patterns
 * (exact basename, relative suffix, or glob with `*` / `**`). Linear-time, no backtracking regexes.
 */
export function matchesAllowFilePattern(filePath: string, patterns?: string[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  const norm = normalizePathSlashes(filePath);
  const parts = norm.split('/');
  const base = parts[parts.length - 1] ?? norm;

  for (const rawPat of patterns) {
    const pat = normalizePathSlashes(rawPat.trim());
    if (!pat) continue;
    if (norm === pat || base === pat || norm.endsWith(`/${pat}`)) {
      return true;
    }
    if (pat.includes('*')) {
      if (matchSimpleGlob(norm, pat) || (!pat.includes('/') && matchSimpleGlob(base, pat))) {
        return true;
      }
    }
  }
  return false;
}

/** Linear-time wildcard glob matcher supporting `*` (single segment) and `**` (any segments). */
export function matchSimpleGlob(text: string, pattern: string): boolean {
  const tSegs = text.split('/');
  const pSegs = pattern.split('/');

  const matchSegment = (seg: string, pat: string): boolean => {
    let si = 0;
    let pi = 0;
    let starIdx = -1;
    let matchIdx = 0;
    while (si < seg.length) {
      if (pi < pat.length && (pat[pi] === '?' || pat[pi] === seg[si])) {
        si++;
        pi++;
      } else if (pi < pat.length && pat[pi] === '*') {
        starIdx = pi;
        matchIdx = si;
        pi++;
      } else if (starIdx !== -1) {
        pi = starIdx + 1;
        matchIdx++;
        si = matchIdx;
      } else {
        return false;
      }
    }
    while (pi < pat.length && pat[pi] === '*') pi++;
    return pi === pat.length;
  };

  let ti = 0;
  let pi = 0;
  let starP = -1;
  let starT = 0;

  while (ti < tSegs.length) {
    if (pi < pSegs.length && pSegs[pi] === '**') {
      starP = pi;
      starT = ti;
      pi++;
    } else if (pi < pSegs.length && matchSegment(tSegs[ti], pSegs[pi])) {
      ti++;
      pi++;
    } else if (starP !== -1) {
      pi = starP + 1;
      starT++;
      ti = starT;
    } else {
      return false;
    }
  }
  while (pi < pSegs.length && pSegs[pi] === '**') pi++;
  return pi === pSegs.length;
}

export const LOGICAL_PROPERTY_SUGGESTIONS: Record<string, string> = {
  'margin-left': 'margin-inline-start',
  'margin-right': 'margin-inline-end',
  'padding-left': 'padding-inline-start',
  'padding-right': 'padding-inline-end',
  'border-left': 'border-inline-start',
  'border-left-width': 'border-inline-start-width',
  'border-left-style': 'border-inline-start-style',
  'border-left-color': 'border-inline-start-color',
  'border-right': 'border-inline-end',
  'border-right-width': 'border-inline-end-width',
  'border-right-style': 'border-inline-end-style',
  'border-right-color': 'border-inline-end-color',
  'border-top-left-radius': 'border-start-start-radius',
  'border-top-right-radius': 'border-start-end-radius',
  'border-bottom-left-radius': 'border-end-start-radius',
  'border-bottom-right-radius': 'border-end-end-radius',
  left: 'inset-inline-start',
  right: 'inset-inline-end',
};

export function isHexDigitChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

export function isIdentChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === '_' ||
    ch === '-'
  );
}

export interface BlockScopeFrame {
  header: string;
  isTheme: boolean;
  isInterface: boolean;
  isTemplateOrMacro: boolean;
  isDirectionalScope: boolean;
}

export function normalizeToggle(val: boolean | StarfallLintRuleToggle | undefined): {
  enabled: boolean;
  allowFiles: string[];
} {
  if (!val) return { enabled: false, allowFiles: [] };
  if (val === true) return { enabled: true, allowFiles: [] };
  return { enabled: val.enabled !== false, allowFiles: val.allowFiles ?? [] };
}

export function getLineColAtOffset(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let col = 1;
  const limit = Math.min(offset, text.length);
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      col = 1;
    } else {
      col++;
    }
  }
  return { line, column: col };
}

export function maskCommentsPreservingOffsets(norm: string): string {
  const chars = norm.split('');
  let i = 0;
  let quote: '"' | "'" | '`' | null = null;

  const blankRange = (start: number, end: number) => {
    for (let k = start; k < end && k < chars.length; k++) {
      if (chars[k] !== '\n') chars[k] = ' ';
    }
  };

  while (i < norm.length) {
    const ch = norm[i];
    const next = norm[i + 1];

    if (quote) {
      if (ch === quote && !isEscapedAt(norm, i)) quote = null;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      i++;
      continue;
    }

    if (ch === '/' && next === '*') {
      const end = norm.indexOf('*/', i + 2);
      const stop = end === -1 ? norm.length : end + 2;
      blankRange(i, stop);
      i = stop;
      continue;
    }

    if (ch === '/' && next === '/' && norm[i - 1] !== ':' && norm[i - 1] !== '(') {
      const nl = norm.indexOf('\n', i + 2);
      const stop = nl === -1 ? norm.length : nl;
      blankRange(i, stop);
      i = stop;
      continue;
    }

    if (ch === '<' && next === '!' && norm[i + 2] === '-' && norm[i + 3] === '-') {
      const end = norm.indexOf('-->', i + 4);
      const stop = end === -1 ? norm.length : end + 3;
      blankRange(i, stop);
      i = stop;
      continue;
    }

    if (ch === '{' && next === '#') {
      const end = norm.indexOf('#}', i + 2);
      const stop = end === -1 ? norm.length : end + 2;
      blankRange(i, stop);
      i = stop;
      continue;
    }

    i++;
  }

  return chars.join('');
}

export function isCssClassIdentStart(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    ch === '_' ||
    ch === '-' ||
    code >= 128
  );
}

export function extractClassesFromSelectorHeader(selector: string, out: Set<string>): void {
  let quote: '"' | "'" | null = null;
  let bracketDepth = 0;

  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(selector, i)) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[') {
      bracketDepth++;
      continue;
    }
    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      continue;
    }
    if (bracketDepth > 0) continue;

    if (ch === '.' && isCssClassIdentStart(selector[i + 1])) {
      let end = i + 1;
      let name = '';
      while (end < selector.length) {
        const c = selector[end];
        if (c === '\\' && end + 1 < selector.length) {
          name += selector[end + 1];
          end += 2;
          continue;
        }
        if (isIdentChar(c) || c.charCodeAt(0) >= 128) {
          name += c;
          end++;
        } else {
          break;
        }
      }
      if (name) out.add(name);
      i = end - 1;
    }
  }
}

/**
 * Extracts all CSS `.class` selectors defined in one or more CSS stylesheets in linear time,
 * ignoring comments, strings, `@layer` dot-names, attribute values, and numeric decimals.
 */
export function collectDefinedCssClasses(cssSources: Iterable<string>): Set<string> {
  const classes = new Set<string>();

  for (const css of cssSources) {
    let headerBuf = '';
    let quote: '"' | "'" | null = null;
    let inComment = false;
    let parenDepth = 0;
    let bracketDepth = 0;

    for (let i = 0; i < css.length; i++) {
      const ch = css[i];
      const next = css[i + 1];

      if (inComment) {
        if (ch === '*' && next === '/') {
          inComment = false;
          i++;
        }
        continue;
      }

      if (quote) {
        headerBuf += ch;
        if (ch === quote && !isEscapedAt(css, i)) quote = null;
        continue;
      }

      if (ch === '/' && next === '*') {
        inComment = true;
        i++;
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        headerBuf += ch;
        continue;
      }

      if (ch === '(') {
        parenDepth++;
        headerBuf += ch;
        continue;
      }
      if (ch === ')') {
        parenDepth = Math.max(0, parenDepth - 1);
        headerBuf += ch;
        continue;
      }
      if (ch === '[') {
        bracketDepth++;
        headerBuf += ch;
        continue;
      }
      if (ch === ']') {
        bracketDepth = Math.max(0, bracketDepth - 1);
        headerBuf += ch;
        continue;
      }

      if (parenDepth === 0 && bracketDepth === 0 && ch === '{') {
        const header = headerBuf.trim();
        if (header) {
          if (header.startsWith('@scope')) {
            extractClassesFromSelectorHeader(header.slice('@scope'.length), classes);
          } else if (!header.startsWith('@')) {
            extractClassesFromSelectorHeader(header, classes);
          }
        }
        headerBuf = '';
        continue;
      }

      if (parenDepth === 0 && bracketDepth === 0 && (ch === ';' || ch === '}')) {
        headerBuf = '';
        continue;
      }

      headerBuf += ch;
    }
  }

  return classes;
}

const DOM_SELECTOR_CALL_RE =
  /\.(?:querySelectorAll|querySelector|closest|matches)\s*\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
const DOM_CLASS_GET_RE = /\.getElementsByClassName\s*\(\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * Collects class names queried via JS DOM APIs (`querySelector`, `querySelectorAll`,
 * `closest`, `matches`, `getElementsByClassName`) so JS-only DOM hooks are not flagged as dead classes.
 */
export function collectDomQueryClasses(sources: Iterable<string>): Set<string> {
  const hooks = new Set<string>();
  for (const src of sources) {
    DOM_SELECTOR_CALL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = DOM_SELECTOR_CALL_RE.exec(src)) !== null) {
      const sel = m[1] ?? m[2] ?? m[3] ?? '';
      if (sel.includes('.')) {
        extractClassesFromSelectorHeader(sel, hooks);
      }
    }
    DOM_CLASS_GET_RE.lastIndex = 0;
    while ((m = DOM_CLASS_GET_RE.exec(src)) !== null) {
      const raw = m[1] ?? m[2] ?? '';
      for (const tok of raw.split(/\s+/)) {
        if (tok) hooks.add(tok);
      }
    }
  }
  return hooks;
}

export function toCamelDatasetKey(attribute: string): string | null {
  if (!attribute.startsWith('data-')) return null;
  const rest = attribute.slice('data-'.length);
  return rest.replace(/-([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

export function nearbyWindowSetsDataSf(
  norm: string,
  offset: number,
  varName: string,
  attribute: string
): boolean {
  const start = Math.max(0, offset - 600);
  const end = Math.min(norm.length, offset + 600);
  const slice = norm.slice(start, end);
  const datasetKey = toCamelDatasetKey(attribute);
  if (datasetKey && slice.includes(`${varName}.dataset.${datasetKey}`)) {
    return true;
  }
  if (
    slice.includes(`${varName}.setAttribute('${attribute}'`) ||
    slice.includes(`${varName}.setAttribute("${attribute}"`)
  ) {
    return true;
  }
  return false;
}

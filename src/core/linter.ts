import type {
  StarfallCascadeShadowRule,
  StarfallDuplicatesRule,
  StarfallLayoutSafetyRule,
} from './auditor.js';
import {
  expandGroupedTokens,
  extractTokensFromContent,
  tokenizeAttributeValue,
} from './extractor.js';
import { isEscapedAt } from './filters.js';
import { getAstLocation } from './parser.js';
import { suggestClosest, tokenToCssVarName } from './theme.js';
import type { TemplateSchemaEntry } from './typegen.js';
import type { RuleStatement, StarfallAST, StarfallDiagnostic } from './types.js';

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

function normalizePathSlashes(filePath: string): string {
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
function matchSimpleGlob(text: string, pattern: string): boolean {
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

const LOGICAL_PROPERTY_SUGGESTIONS: Record<string, string> = {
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

function isHexDigitChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

function isIdentChar(ch: string | undefined): boolean {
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

interface BlockScopeFrame {
  header: string;
  isTheme: boolean;
  isInterface: boolean;
  isTemplateOrMacro: boolean;
  isDirectionalScope: boolean;
}

function normalizeToggle(val: boolean | StarfallLintRuleToggle | undefined): {
  enabled: boolean;
  allowFiles: string[];
} {
  if (!val) return { enabled: false, allowFiles: [] };
  if (val === true) return { enabled: true, allowFiles: [] };
  return { enabled: val.enabled !== false, allowFiles: val.allowFiles ?? [] };
}

/**
 * Runs configured source-level lint rules (`forbidVarPrefixes`, `noImportant`, `noRawColors`,
 * `maxFileLines`, `preferLogicalProperties`) on a single `.sf.css` / `.sf` source string,
 * reporting exact 1-based `file:line:col` diagnostics.
 */
export function lintStarfallSource(
  source: string,
  file: string,
  lint: StarfallLintConfig
): StarfallDiagnostic[] {
  const diagnostics: StarfallDiagnostic[] = [];
  const normSource = source.replace(/\r\n?/g, '\n');

  // 1. maxFileLines
  if (lint.maxFileLines !== undefined) {
    const maxCfg =
      typeof lint.maxFileLines === 'number'
        ? { max: lint.maxFileLines, allowFiles: [] as string[] }
        : { max: lint.maxFileLines.max, allowFiles: lint.maxFileLines.allowFiles ?? [] };
    if (maxCfg.max > 0 && !matchesAllowFilePattern(file, maxCfg.allowFiles)) {
      const lineCount = normSource.length === 0 ? 0 : normSource.split('\n').length;
      if (lineCount > maxCfg.max) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_MAX_FILE_LINES',
          file,
          line: maxCfg.max + 1,
          column: 1,
          message: `File "${file}" has ${lineCount} lines, exceeding maxFileLines ceiling of ${maxCfg.max}.`,
        });
      }
    }
  }

  const varRule = lint.forbidVarPrefixes
    ? Array.isArray(lint.forbidVarPrefixes)
      ? { prefixes: lint.forbidVarPrefixes, allowFiles: [] as string[] }
      : {
          prefixes: lint.forbidVarPrefixes.prefixes,
          allowFiles: lint.forbidVarPrefixes.allowFiles ?? [],
        }
    : null;
  const checkVars = Boolean(
    varRule && varRule.prefixes.length > 0 && !matchesAllowFilePattern(file, varRule.allowFiles)
  );

  const importantToggle = normalizeToggle(lint.noImportant);
  const checkImportant =
    importantToggle.enabled && !matchesAllowFilePattern(file, importantToggle.allowFiles);

  const rawColorsToggle = normalizeToggle(lint.noRawColors);
  const checkRawColors =
    rawColorsToggle.enabled && !matchesAllowFilePattern(file, rawColorsToggle.allowFiles);

  const logicalToggle = normalizeToggle(lint.preferLogicalProperties);
  const logicalIncludeUtilities =
    typeof lint.preferLogicalProperties === 'object' &&
    lint.preferLogicalProperties !== null &&
    lint.preferLogicalProperties.includeUtilities === true;
  const checkLogical =
    logicalToggle.enabled && !matchesAllowFilePattern(file, logicalToggle.allowFiles);

  const zIndexToggle = normalizeToggle(lint.noRawZIndex);
  const checkRawZIndex =
    zIndexToggle.enabled && !matchesAllowFilePattern(file, zIndexToggle.allowFiles);

  const alphaPipeToggle = normalizeToggle(lint.preferAlphaPipe);
  const colorPipeToggle = normalizeToggle(lint.preferColorPipe);
  const checkAlphaPipeEnabled =
    alphaPipeToggle.enabled && !matchesAllowFilePattern(file, alphaPipeToggle.allowFiles);
  const checkColorPipeEnabled =
    colorPipeToggle.enabled && !matchesAllowFilePattern(file, colorPipeToggle.allowFiles);
  const checkColorMixPipe = checkAlphaPipeEnabled || checkColorPipeEnabled;
  const colorMixAlphaOnly =
    !checkColorPipeEnabled &&
    typeof lint.preferAlphaPipe === 'object' &&
    lint.preferAlphaPipe !== null &&
    lint.preferAlphaPipe.alphaOnly === true;

  if (
    !checkVars &&
    !checkImportant &&
    !checkRawColors &&
    !checkLogical &&
    !checkRawZIndex &&
    !checkColorMixPipe
  ) {
    return diagnostics;
  }

  // Single-pass linear-time scanner tracking comments, strings, block scopes, and exact line:col
  const scopeStack: BlockScopeFrame[] = [];
  let line = 1;
  let col = 1;
  let quote: '"' | "'" | null = null;
  let inBlockComment = false;
  let inLineComment = false;
  let curStmt = '';
  let curStmtStartLine = 1;
  let curStmtStartCol = 1;
  let curStmtStarted = false;
  let parenDepth = 0;

  const inThemeBlock = (): boolean => scopeStack.some((f) => f.isTheme);
  const inInterfaceBlock = (): boolean => scopeStack.some((f) => f.isInterface);
  const inTemplateOrMacro = (): boolean => scopeStack.some((f) => f.isTemplateOrMacro);
  const inDirectionalScope = (): boolean => scopeStack.some((f) => f.isDirectionalScope);

  const inspectStatement = (stmtText: string, stmtLine: number, stmtCol: number): void => {
    const trimmed = stmtText.trim();
    if (!trimmed) return;

    // Locate offset of trimmed start within stmtText for accurate column calculations
    const leadWs = stmtText.length - stmtText.trimStart().length;
    const baseCol = stmtCol + leadWs;

    const getOffsetPos = (offsetInTrimmed: number): { line: number; column: number } => {
      let l = stmtLine;
      let c = baseCol;
      for (let k = 0; k < offsetInTrimmed && k < trimmed.length; k++) {
        if (trimmed.charCodeAt(k) === 10) {
          l++;
          c = 1;
        } else {
          c++;
        }
      }
      return { line: l, column: c };
    };

    // Check forbidVarPrefixes
    if (checkVars && varRule) {
      let searchIdx = 0;
      while (searchIdx < trimmed.length) {
        const varIdx = trimmed.indexOf('var(', searchIdx);
        if (varIdx === -1) break;
        const innerStart = varIdx + 4;
        let k = innerStart;
        while (k < trimmed.length && /\s/.test(trimmed[k])) k++;
        for (const prefix of varRule.prefixes) {
          if (trimmed.startsWith(prefix, k)) {
            let endVar = k;
            while (endVar < trimmed.length && isIdentChar(trimmed[endVar])) endVar++;
            const varName = trimmed.slice(k, endVar);
            const pos = getOffsetPos(varIdx);
            diagnostics.push({
              level: 'warning',
              code: 'SF_FORBIDDEN_VAR_PREFIX',
              token: varName,
              file,
              line: pos.line,
              column: pos.column,
              message: `Forbidden CSS variable "${varName}" (matches disallowed prefix "${prefix}"). Bridge it through a @theme token instead.`,
            });
            break;
          }
        }
        searchIdx = innerStart;
      }
    }

    // Check noImportant (`!important` or `| important`)
    if (checkImportant) {
      const lower = trimmed.toLowerCase();
      const impIdx = lower.indexOf('!important');
      if (impIdx !== -1) {
        const pos = getOffsetPos(impIdx);
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_IMPORTANT',
          token: '!important',
          file,
          line: pos.line,
          column: pos.column,
          message:
            'Avoid "!important" declarations; use Starfall @layer cascade tiers or variants instead.',
        });
      } else {
        const pipeImpMatch = /\|\s*important\b/i.exec(trimmed);
        if (pipeImpMatch) {
          const pos = getOffsetPos(pipeImpMatch.index);
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_IMPORTANT',
            token: '| important',
            file,
            line: pos.line,
            column: pos.column,
            message:
              'Avoid "| important" pipe filters; use Starfall @layer cascade tiers or variants instead.',
          });
        }
      }
    }

    // Split declaration property : value
    const colonIdx = trimmed.indexOf(':');
    const isDirective = trimmed.startsWith('@');
    const prop = !isDirective && colonIdx > 0 ? trimmed.slice(0, colonIdx).trim() : '';
    const valuePart = !isDirective && colonIdx > 0 ? trimmed.slice(colonIdx + 1) : '';
    const valueStartOffset = !isDirective && colonIdx > 0 ? colonIdx + 1 : 0;

    // Check noRawColors (outside @theme blocks)
    if (checkRawColors && !inThemeBlock() && prop) {
      const valStr = valuePart;
      let q: '"' | "'" | null = null;
      for (let i = 0; i < valStr.length; i++) {
        const ch = valStr[i];
        if (q) {
          if (ch === q && !isEscapedAt(valStr, i)) q = null;
          continue;
        }
        if (ch === '"' || ch === "'") {
          q = ch;
          continue;
        }
        // Skip `#{...}` interpolation
        if (ch === '#' && valStr[i + 1] === '{') {
          let d = 1;
          i += 2;
          while (i < valStr.length && d > 0) {
            if (valStr[i] === '{') d++;
            else if (valStr[i] === '}') d--;
            i++;
          }
          i--;
          continue;
        }
        if (ch === '#' && (i === 0 || !isIdentChar(valStr[i - 1]))) {
          let end = i + 1;
          while (end < valStr.length && isHexDigitChar(valStr[end])) end++;
          const len = end - (i + 1);
          if ((len === 3 || len === 4 || len === 6 || len === 8) && !isIdentChar(valStr[end])) {
            const hexLit = valStr.slice(i, end);
            const pos = getOffsetPos(valueStartOffset + i);
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_RAW_COLOR',
              token: hexLit,
              file,
              line: pos.line,
              column: pos.column,
              message: `Hardcoded color "${hexLit}" outside @theme block. Reference a $color.* theme token instead.`,
            });
            i = end - 1;
            continue;
          }
        }
        if (
          (ch === 'r' || ch === 'R' || ch === 'h' || ch === 'H' || ch === 'o' || ch === 'O') &&
          (i === 0 || !isIdentChar(valStr[i - 1]))
        ) {
          const slice = valStr.slice(i, i + 6).toLowerCase();
          const fnName = slice.startsWith('rgba(')
            ? 'rgba('
            : slice.startsWith('rgb(')
              ? 'rgb('
              : slice.startsWith('hsla(')
                ? 'hsla('
                : slice.startsWith('hsl(')
                  ? 'hsl('
                  : slice.startsWith('oklch(')
                    ? 'oklch('
                    : slice.startsWith('oklab(')
                      ? 'oklab('
                      : slice.startsWith('hwb(')
                        ? 'hwb('
                        : null;
          if (fnName) {
            const closeIdx = valStr.indexOf(')', i + fnName.length);
            const colorLit = closeIdx !== -1 ? valStr.slice(i, closeIdx + 1) : fnName;
            const pos = getOffsetPos(valueStartOffset + i);
            const alphaHint =
              fnName === 'rgba(' || fnName === 'hsla('
                ? ' Reference a $color.* token with "| alpha(...)" (e.g. "$color.primary | alpha(20%)") instead.'
                : ' Reference a $color.* theme token instead.';
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_RAW_COLOR',
              token: colorLit,
              suggestion:
                fnName === 'rgba(' || fnName === 'hsla('
                  ? '$color.<token> | alpha(...)'
                  : undefined,
              file,
              line: pos.line,
              column: pos.column,
              message: `Hardcoded color "${colorLit}" outside @theme block.${alphaHint}`,
            });
            if (closeIdx !== -1) i = closeIdx;
          }
        }
      }
    }

    // Check noRawZIndex (outside @theme blocks)
    if (checkRawZIndex && !inThemeBlock() && prop && prop.toLowerCase() === 'z-index') {
      const valClean = valuePart.trim();
      if (/^-?\d+$/.test(valClean)) {
        const num = Number(valClean);
        const suggestedToken =
          num <= 0
            ? '$z.base'
            : num <= 10
              ? '$z.raised'
              : num <= 20
                ? '$z.sticky'
                : num <= 35
                  ? '$z.dropdown'
                  : num <= 45
                    ? '$z.overlay'
                    : num <= 55
                      ? '$z.modal'
                      : num <= 65
                        ? '$z.popover'
                        : num <= 75
                          ? '$z.toast'
                          : '$z.tooltip';
        const pos = getOffsetPos(
          valueStartOffset + (valuePart.length - valuePart.trimStart().length)
        );
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_RAW_Z_INDEX',
          token: `z-index: ${valClean}`,
          suggestion: suggestedToken,
          file,
          line: pos.line,
          column: pos.column,
          message: `Raw numeric "z-index: ${valClean}" outside @theme block. Use a semantic $z.* token such as "${suggestedToken}".`,
        });
      }
    }

    // Check preferAlphaPipe / preferColorPipe (`color-mix()` -> `alpha()`, `darken()`, `lighten()`, `mix()`, `#123`)
    if (checkColorMixPipe && prop && !inInterfaceBlock()) {
      const lowerVal = valuePart.toLowerCase();
      let cmIdx = lowerVal.indexOf('color-mix(');
      while (cmIdx !== -1) {
        let depth = 1;
        let k = cmIdx + 'color-mix('.length;
        while (k < valuePart.length && depth > 0) {
          if (valuePart[k] === '(') depth++;
          else if (valuePart[k] === ')') depth--;
          k++;
        }
        if (depth === 0) {
          const fullCall = valuePart.slice(cmIdx, k);
          const simplified = simplifyColorMixToPipe(fullCall, colorMixAlphaOnly);
          if (simplified) {
            const pos = getOffsetPos(valueStartOffset + cmIdx);
            const isAlpha = simplified.kind === 'alpha';
            diagnostics.push({
              level: 'warning',
              code: isAlpha ? 'SF_PREFER_ALPHA_PIPE' : 'SF_PREFER_COLOR_PIPE',
              token: fullCall,
              suggestion: simplified.expr,
              file,
              line: pos.line,
              column: pos.column,
              message: isAlpha
                ? `Simplify verbose "${fullCall}" to Starfall alpha pipe "${simplified.expr}".`
                : `Simplify verbose "${fullCall}" to Starfall ${simplified.kind}() pipe "${simplified.expr}".`,
            });
          }
          cmIdx = lowerVal.indexOf('color-mix(', k);
        } else {
          break;
        }
      }
    }

    // Check preferLogicalProperties (inside @template / @macro, and optionally @layer sf.utilities / raw CSS, outside @rtl / @ltr blocks)
    if (
      checkLogical &&
      !inThemeBlock() &&
      !inInterfaceBlock() &&
      !inDirectionalScope() &&
      (inTemplateOrMacro() || logicalIncludeUtilities)
    ) {
      if (trimmed.startsWith('@apply ')) {
        const applyBody = trimmed.slice('@apply '.length);
        const applyTokens = applyBody.split(/\s+/).filter(Boolean);
        const physicalUtilMap: Record<string, string> = {
          'pl:': 'ps:',
          'pr:': 'pe:',
          'ml:': 'ms:',
          'mr:': 'me:',
          'left:': 'start:',
          'right:': 'end:',
          'border-l': 'border-s',
          'border-r': 'border-e',
          'radius-l:': 'radius-s:',
          'radius-r:': 'radius-e:',
          'text:left': 'text:start',
          'text:right': 'text:end',
        };
        let searchFrom = '@apply '.length;
        for (const tok of applyTokens) {
          const tokIdx = trimmed.indexOf(tok, searchFrom);
          searchFrom = tokIdx >= 0 ? tokIdx + tok.length : searchFrom;
          for (const [phys, log] of Object.entries(physicalUtilMap)) {
            if (
              tok === phys ||
              (phys.endsWith(':') && tok.startsWith(phys)) ||
              (phys.startsWith('border-') && (tok === phys || tok.startsWith(`${phys}:`)))
            ) {
              const suggestion = tok.startsWith(phys) ? `${log}${tok.slice(phys.length)}` : log;
              const pos = getOffsetPos(Math.max(0, tokIdx));
              diagnostics.push({
                level: 'warning',
                code: 'SF_PREFER_LOGICAL_PROPERTY',
                token: tok,
                suggestion,
                file,
                line: pos.line,
                column: pos.column,
                message: `Prefer logical utility "${suggestion}" over physical "${tok}" inside @apply for RTL/LTR support.`,
              });
              break;
            }
          }
        }
      } else if (prop) {
        const propLower = prop.toLowerCase();
        if (Object.hasOwn(LOGICAL_PROPERTY_SUGGESTIONS, propLower)) {
          const replacement = LOGICAL_PROPERTY_SUGGESTIONS[propLower];
          const pos = getOffsetPos(0);
          diagnostics.push({
            level: 'warning',
            code: 'SF_PREFER_LOGICAL_PROPERTY',
            token: propLower,
            suggestion: replacement,
            file,
            line: pos.line,
            column: pos.column,
            message: `Prefer logical CSS property "${replacement}" over physical "${propLower}" for RTL/LTR support.`,
          });
        } else if (propLower === 'text-align' || propLower === 'float' || propLower === 'clear') {
          const alignVal = valuePart.trim().toLowerCase();
          if (alignVal === 'left' || alignVal === 'right') {
            const replacement =
              propLower === 'text-align'
                ? alignVal === 'left'
                  ? 'start'
                  : 'end'
                : alignVal === 'left'
                  ? 'inline-start'
                  : 'inline-end';
            const pos = getOffsetPos(0);
            diagnostics.push({
              level: 'warning',
              code: 'SF_PREFER_LOGICAL_PROPERTY',
              token: `${propLower}: ${alignVal}`,
              suggestion: `${propLower}: ${replacement}`,
              file,
              line: pos.line,
              column: pos.column,
              message: `Prefer logical "${propLower}: ${replacement}" over physical "${propLower}: ${alignVal}" for RTL/LTR support.`,
            });
          }
        }
      }
    }
  };

  for (let i = 0; i < normSource.length; i++) {
    const ch = normSource[i];
    const next = normSource[i + 1];

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        line++;
        col = 1;
      } else {
        col++;
      }
      continue;
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
        col += 2;
      } else if (ch === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      continue;
    }

    if (quote) {
      curStmt += ch;
      if (ch === quote && !isEscapedAt(normSource, i)) {
        quote = null;
      }
      if (ch === '\n') {
        line++;
        col = 1;
      } else {
        col++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      col += 2;
      continue;
    }

    if (ch === '/' && next === '/' && normSource[i - 1] !== ':' && normSource[i - 1] !== '(') {
      inLineComment = true;
      i++;
      col += 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      if (!curStmtStarted) {
        curStmtStarted = true;
        curStmtStartLine = line;
        curStmtStartCol = col;
      }
      quote = ch;
      curStmt += ch;
      col++;
      continue;
    }

    // Preserve `#{...}` interpolation without treating `{` / `}` as CSS block delimiters
    if (ch === '#' && next === '{') {
      if (!curStmtStarted) {
        curStmtStarted = true;
        curStmtStartLine = line;
        curStmtStartCol = col;
      }
      let d = 1;
      curStmt += '#{';
      i += 2;
      col += 2;
      while (i < normSource.length && d > 0) {
        const ic = normSource[i];
        curStmt += ic;
        if (ic === '{') d++;
        else if (ic === '}') d--;
        if (ic === '\n') {
          line++;
          col = 1;
        } else {
          col++;
        }
        i++;
      }
      i--;
      continue;
    }

    if (ch === '(' || ch === '[') {
      if (!curStmtStarted) {
        curStmtStarted = true;
        curStmtStartLine = line;
        curStmtStartCol = col;
      }
      parenDepth++;
      curStmt += ch;
      col++;
      continue;
    }

    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      curStmt += ch;
      col++;
      continue;
    }

    if (parenDepth === 0 && ch === '{') {
      const header = curStmt.trim();
      const lowerHeader = header.toLowerCase();
      scopeStack.push({
        header,
        isTheme: lowerHeader === '@theme' || lowerHeader.startsWith('@theme '),
        isInterface: lowerHeader.startsWith('@interface '),
        isTemplateOrMacro:
          lowerHeader.startsWith('@template ') ||
          lowerHeader.startsWith('@abstract template ') ||
          lowerHeader.startsWith('@blueprint ') ||
          lowerHeader.startsWith('@macro '),
        isDirectionalScope:
          lowerHeader === '@rtl' ||
          lowerHeader === '@ltr' ||
          lowerHeader.includes('[dir="rtl"]') ||
          lowerHeader.includes('[dir="ltr"]') ||
          lowerHeader.includes(':dir(rtl)') ||
          lowerHeader.includes(':dir(ltr)'),
      });
      curStmt = '';
      curStmtStarted = false;
      col++;
      continue;
    }

    if (parenDepth === 0 && ch === '}') {
      if (curStmt.trim()) {
        inspectStatement(curStmt, curStmtStartLine, curStmtStartCol);
      }
      curStmt = '';
      curStmtStarted = false;
      scopeStack.pop();
      col++;
      continue;
    }

    if (parenDepth === 0 && ch === ';') {
      inspectStatement(curStmt, curStmtStartLine, curStmtStartCol);
      curStmt = '';
      curStmtStarted = false;
      col++;
      continue;
    }

    if (!curStmtStarted && !/\s/.test(ch)) {
      curStmtStarted = true;
      curStmtStartLine = line;
      curStmtStartCol = col;
    }
    if (curStmtStarted) {
      curStmt += ch;
    }

    if (ch === '\n') {
      line++;
      col = 1;
    } else {
      col++;
    }
  }

  return diagnostics;
}

function getLineColAtOffset(text: string, offset: number): { line: number; column: number } {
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

/**
 * Scans HTML, JSX, TSX, Vue, Svelte, Twig, and PHP markup for elements carrying both
 * `data-sf="..."` (or custom `attribute`) and a forbidden unlayered third-party class
 * (such as `codicon`), emitting exact `file:line:col` diagnostics (`SF_FORBIDDEN_CLASS_ON_DATA_SF`).
 */
export function lintMarkupForbiddenClasses(
  content: string,
  file: string,
  attribute: string,
  rule: string[] | StarfallForbidClassesRule
): StarfallDiagnostic[] {
  const classes = Array.isArray(rule) ? rule : rule.classes;
  const allowFiles = Array.isArray(rule) ? [] : (rule.allowFiles ?? []);
  if (classes.length === 0 || matchesAllowFilePattern(file, allowFiles)) {
    return [];
  }

  const diagnostics: StarfallDiagnostic[] = [];
  const norm = content.replace(/\r\n?/g, '\n');
  let i = 0;

  while (i < norm.length) {
    const openIdx = norm.indexOf('<', i);
    if (openIdx === -1) break;
    const nextCh = norm[openIdx + 1];
    // Must be an element opening tag `<tagName ...>`
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }

    // Find closing `>` respecting quoted attribute values
    let j = openIdx + 2;
    let quote: '"' | "'" | null = null;
    while (j < norm.length) {
      const ch = norm[j];
      if (quote) {
        if (ch === quote && !isEscapedAt(norm, j)) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j++;
    }
    if (j >= norm.length) break;

    const tagText = norm.slice(openIdx, j + 1);
    if (
      tagText.includes(attribute) &&
      (tagText.includes('class=') || tagText.includes('className='))
    ) {
      const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hasDataSf = new RegExp(`(?:^|\\s)${escapedAttr}\\s*=`).test(tagText);
      if (hasDataSf) {
        const classRe = /(?:^|\s)(?:class|className)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let cm: RegExpExecArray | null;
        while ((cm = classRe.exec(tagText)) !== null) {
          const rawClassVal = cm[1] ?? cm[2] ?? '';
          const classTokens = rawClassVal.split(/\s+/).filter(Boolean);
          for (const forbidden of classes) {
            const matchedClass = forbidden.endsWith('*')
              ? classTokens.find((t) => t.startsWith(forbidden.slice(0, -1)))
              : classTokens.find((t) => t === forbidden);
            if (matchedClass) {
              const offset =
                openIdx + cm.index + (cm[0].startsWith(' ') || cm[0].startsWith('\n') ? 1 : 0);
              const pos = getLineColAtOffset(norm, offset);
              diagnostics.push({
                level: 'warning',
                code: 'SF_FORBIDDEN_CLASS_ON_DATA_SF',
                token: matchedClass,
                file,
                line: pos.line,
                column: pos.column,
                message: `Element combines "${attribute}" with unlayered third-party class "${matchedClass}". Wrap the third-party class on a child element (e.g. <span class="${matchedClass}">) or import its stylesheet into a lower @layer.`,
              });
            }
          }
        }
      }
    }

    i = j + 1;
  }

  // Also inspect imperative JS/TS DOM code where the same element variable sets both data-sf and a forbidden class
  const masked = maskCommentsPreservingOffsets(norm);
  const checkImperativeClassVal = (varName: string, rawVal: string, valOffset: number) => {
    if (!nearbyWindowSetsDataSf(masked, valOffset, varName, attribute)) return;
    const classTokens = rawVal.split(/\s+/).filter(Boolean);
    for (const forbidden of classes) {
      const matchedClass = forbidden.endsWith('*')
        ? classTokens.find((t) => t.startsWith(forbidden.slice(0, -1)))
        : classTokens.find((t) => t === forbidden);
      if (matchedClass) {
        const pos = getLineColAtOffset(norm, valOffset);
        diagnostics.push({
          level: 'warning',
          code: 'SF_FORBIDDEN_CLASS_ON_DATA_SF',
          token: matchedClass,
          file,
          line: pos.line,
          column: pos.column,
          message: `Element "${varName}" combines "${attribute}" with unlayered third-party class "${matchedClass}". Render <span class="${matchedClass}"> inside the "${attribute}" element instead.`,
        });
      }
    }
  };

  const impClassNameRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.className\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let im: RegExpExecArray | null;
  while ((im = impClassNameRe.exec(masked)) !== null) {
    const val = im[2] ?? im[3] ?? '';
    const qChar = im[2] !== undefined ? '"' : "'";
    checkImperativeClassVal(im[1], val, im.index + im[0].indexOf(qChar) + 1);
  }

  const impClassListRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.classList\.add\s*\(([^)\n]{1,240})\)/g;
  while ((im = impClassListRe.exec(masked)) !== null) {
    const argsStr = im[2];
    const argsStart = im.index + im[0].indexOf('(') + 1;
    const strRe = /"([^"]*)"|'([^']*)'/g;
    let sm: RegExpExecArray | null;
    while ((sm = strRe.exec(argsStr)) !== null) {
      checkImperativeClassVal(im[1], sm[1] ?? sm[2] ?? '', argsStart + sm.index + 1);
    }
  }

  return diagnostics;
}

/**
 * Replaces JS `//` comments, block comments, and HTML comments with spaces
 * while preserving exact newlines and byte offsets so `line:col` calculations stay exact.
 */
function maskCommentsPreservingOffsets(norm: string): string {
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

    i++;
  }

  return chars.join('');
}

function collectStatementRefs(
  statements: RuleStatement[],
  usedTemplates: Set<string>,
  usedMacros: Set<string>,
  usedTokens: Set<string>
): void {
  const scanExprForTokens = (expr: string) => {
    let idx = 0;
    while (idx < expr.length) {
      if (expr[idx] === '$') {
        let end = idx + 1;
        while (end < expr.length && /[a-zA-Z0-9_.-]/.test(expr[end])) end++;
        const tok = expr.slice(idx + 1, end).replace(/\.$/, '');
        if (tok) usedTokens.add(tok);
        idx = end;
        continue;
      }
      if (expr.startsWith('--sf-', idx)) {
        let end = idx + 5;
        while (end < expr.length && /[a-zA-Z0-9_-]/.test(expr[end])) end++;
        usedTokens.add(`var:${expr.slice(idx, end)}`);
        idx = end;
        continue;
      }
      idx++;
    }
  };

  for (const stmt of statements) {
    if (stmt.kind === 'declaration' || stmt.kind === 'contrast-bg') {
      scanExprForTokens(stmt.value);
    } else if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        scanExprForTokens(tok);
        const colonIdx = tok.lastIndexOf(':');
        if (colonIdx > 0) {
          const val = tok.slice(colonIdx + 1).split('/')[0];
          usedTokens.add(`color.${val}`);
          usedTokens.add(`space.${val}`);
          usedTokens.add(`radius.${val}`);
          usedTokens.add(`shadow.${val}`);
          usedTokens.add(`text.${val}`);
          usedTokens.add(`font.${val}`);
        }
      }
    } else if (stmt.kind === 'use') {
      usedTemplates.add(stmt.name);
      usedMacros.add(stmt.name);
      for (const a of stmt.args ?? []) scanExprForTokens(a);
    } else if (stmt.kind === 'include') {
      usedMacros.add(stmt.name);
      for (const a of stmt.args) scanExprForTokens(a);
    } else if (stmt.kind === 'nested' || stmt.kind === 'for' || stmt.kind === 'each') {
      collectStatementRefs(stmt.statements, usedTemplates, usedMacros, usedTokens);
    }
  }
}

export interface UnusedSymbolsReport {
  unusedTokens: Array<{ name: string; file?: string; line?: number; column?: number }>;
  unusedTemplates: Array<{ name: string; file?: string; line?: number; column?: number }>;
  unusedMacros: Array<{ name: string; file?: string; line?: number; column?: number }>;
  unusedKeyframes: Array<{ name: string; file?: string; line?: number; column?: number }>;
}

/**
 * Finds unused user-declared `@theme` tokens, `@template`s, and `@macro`s across `.sf.css`
 * files and scanned markup, properly counting `extends`, top-level `@use`, and nested `@use`
 * references as used.
 */
export function findUnusedStarfallSymbols(
  ast: StarfallAST,
  templateSources: Array<{ file: string; content: string }>,
  markupContents: string[],
  attribute: string = 'data-sf'
): UnusedSymbolsReport {
  const usedTemplates = new Set<string>();
  const usedMacros = new Set<string>();
  const usedTokens = new Set<string>();

  // 1. Markup token extraction
  for (const markup of markupContents) {
    for (const tok of extractTokensFromContent(markup, attribute)) {
      const baseName = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
      usedTemplates.add(baseName);
      if (tok.startsWith('$')) {
        const colon = tok.indexOf(':');
        if (colon > 1) usedTokens.add(tok.slice(1, colon));
      } else if (tok.includes(':')) {
        const val = tok.slice(tok.lastIndexOf(':') + 1).split('/')[0];
        usedTokens.add(`color.${val}`);
        usedTokens.add(`space.${val}`);
        usedTokens.add(`radius.${val}`);
        usedTokens.add(`shadow.${val}`);
        usedTokens.add(`text.${val}`);
        usedTokens.add(`font.${val}`);
      }
    }
    // Also detect direct CSS variable references like `var(--sf-color-accent)` in markup/TS
    let idx = 0;
    while (idx < markup.length) {
      const hit = markup.indexOf('--sf-', idx);
      if (hit === -1) break;
      let end = hit + 5;
      while (end < markup.length && /[a-zA-Z0-9_-]/.test(markup[end])) end++;
      usedTokens.add(`var:${markup.slice(hit, end)}`);
      idx = end;
    }
  }

  // 2. AST references across templates, macros, layeredCss, themes, and rawCss
  for (const tpl of Object.values(ast.templates)) {
    if (tpl.extends) usedTemplates.add(tpl.extends);
    for (const u of tpl.uses) usedTemplates.add(u);
    for (const v of Object.values(tpl.vars)) {
      collectStatementRefs(
        [{ kind: 'declaration', property: 'v', value: v }],
        usedTemplates,
        usedMacros,
        usedTokens
      );
    }
    collectStatementRefs(tpl.baseStatements, usedTemplates, usedMacros, usedTokens);
    for (const blk of Object.values(tpl.blocks)) {
      collectStatementRefs(blk.statements, usedTemplates, usedMacros, usedTokens);
    }
    for (const v of tpl.variants) {
      collectStatementRefs(v.statements, usedTemplates, usedMacros, usedTokens);
      for (const sl of v.slots ?? []) {
        collectStatementRefs(sl.statements, usedTemplates, usedMacros, usedTokens);
      }
    }
    for (const st of tpl.states) {
      collectStatementRefs(st.statements, usedTemplates, usedMacros, usedTokens);
      for (const sl of st.slots ?? []) {
        collectStatementRefs(sl.statements, usedTemplates, usedMacros, usedTokens);
      }
    }
    for (const sl of tpl.slots) {
      collectStatementRefs(sl.statements, usedTemplates, usedMacros, usedTokens);
      for (const sb of Object.values(sl.blocks ?? {})) {
        collectStatementRefs(sb.statements, usedTemplates, usedMacros, usedTokens);
      }
    }
  }

  for (const macro of Object.values(ast.macros)) {
    collectStatementRefs(macro.statements, usedTemplates, usedMacros, usedTokens);
  }

  for (const layered of ast.layeredCss) {
    collectStatementRefs(layered.statements, usedTemplates, usedMacros, usedTokens);
  }

  for (const raw of ast.rawCss) {
    collectStatementRefs(
      [{ kind: 'declaration', property: 'raw', value: raw }],
      usedTemplates,
      usedMacros,
      usedTokens
    );
  }

  for (const themeBlk of ast.themes) {
    for (const val of Object.values(themeBlk.tokens)) {
      collectStatementRefs(
        [{ kind: 'declaration', property: 'theme', value: val }],
        usedTemplates,
        usedMacros,
        usedTokens
      );
    }
  }

  // Locate exact token declaration lines in template source files
  const tokenDeclLocs = new Map<string, { file: string; line: number; column: number }>();
  for (const src of templateSources) {
    const lines = src.content.replace(/\r\n?/g, '\n').split('\n');
    let inTheme = false;
    let themeDepth = 0;
    for (let ln = 0; ln < lines.length; ln++) {
      const text = lines[ln];
      const trimmed = text.trim();
      const opensTheme = !inTheme && /^@theme\b/.test(trimmed) && trimmed.includes('{');
      if (opensTheme) {
        inTheme = true;
        themeDepth = 0;
      }
      if (inTheme) {
        const m = /\$([a-zA-Z_][a-zA-Z0-9_.-]*)\s*:/.exec(text);
        if (m && !tokenDeclLocs.has(m[1])) {
          const col = text.indexOf(`$${m[1]}`) + 1;
          tokenDeclLocs.set(m[1], { file: src.file, line: ln + 1, column: col });
        }
        for (const ch of trimmed) {
          if (ch === '{') themeDepth++;
          else if (ch === '}') themeDepth--;
        }
        if (themeDepth <= 0) {
          inTheme = false;
        }
      }
    }
  }

  const unusedTokens: UnusedSymbolsReport['unusedTokens'] = [];
  const seenDeclaredTokens = new Set<string>();
  for (const themeBlk of ast.themes) {
    for (const key of Object.keys(themeBlk.tokens)) {
      if (seenDeclaredTokens.has(key)) continue;
      seenDeclaredTokens.add(key);
      const cssVar = tokenToCssVarName(key);
      if (!usedTokens.has(key) && !usedTokens.has(`var:${cssVar}`)) {
        const loc = tokenDeclLocs.get(key);
        unusedTokens.push({ name: key, ...loc });
      }
    }
  }

  const unusedTemplates: UnusedSymbolsReport['unusedTemplates'] = [];
  for (const tplName of ast.templateOrder) {
    const tpl = ast.templates[tplName];
    if (!tpl || tpl.isStdlib) continue;
    if (!usedTemplates.has(tplName)) {
      const loc = getAstLocation(tpl);
      unusedTemplates.push({ name: tplName, file: loc?.file, line: loc?.line, column: 1 });
    }
  }

  const unusedMacros: UnusedSymbolsReport['unusedMacros'] = [];
  for (const macro of Object.values(ast.macros)) {
    if (!usedMacros.has(macro.name)) {
      const loc = getAstLocation(macro);
      unusedMacros.push({ name: macro.name, file: loc?.file, line: loc?.line, column: 1 });
    }
  }

  // Collect referenced animation / keyframe names across all template sources and AST declarations
  const usedKeyframeNames = new Set<string>();
  const scanAnimStmts = (stmts: RuleStatement[]) => {
    for (const st of stmts) {
      if (st.kind === 'declaration') {
        const p = st.property.trim().toLowerCase();
        if (p === 'animation' || p === 'animation-name') {
          for (const tok of st.value.split(/[\s,]+/)) {
            if (tok) usedKeyframeNames.add(tok.trim());
          }
        }
      } else if (st.kind === 'nested' || st.kind === 'for' || st.kind === 'each') {
        scanAnimStmts(st.statements);
      }
    }
  };
  for (const tpl of Object.values(ast.templates)) {
    scanAnimStmts(tpl.baseStatements);
    for (const b of Object.values(tpl.blocks)) scanAnimStmts(b.statements);
    for (const v of tpl.variants) scanAnimStmts(v.statements);
    for (const st of tpl.states) scanAnimStmts(st.statements);
    for (const sl of tpl.slots) scanAnimStmts(sl.statements);
  }
  for (const mac of Object.values(ast.macros)) scanAnimStmts(mac.statements);
  for (const lyr of ast.layeredCss) scanAnimStmts(lyr.statements);
  for (const raw of ast.rawCss) {
    for (const tok of raw.split(/[\s,:;{}()]+/)) {
      if (tok) usedKeyframeNames.add(tok.trim());
    }
  }

  const unusedKeyframes: UnusedSymbolsReport['unusedKeyframes'] = [];
  for (const kf of ast.keyframes ?? []) {
    if (kf.isStdlib) continue;
    if (!usedKeyframeNames.has(kf.name)) {
      const loc = getAstLocation(kf);
      unusedKeyframes.push({
        name: kf.name,
        file: loc?.file,
        line: loc?.line,
        column: loc?.column ?? 1,
      });
    }
  }

  return { unusedTokens, unusedTemplates, unusedMacros, unusedKeyframes };
}

interface SimplifiedColorPipe {
  expr: string;
  kind: 'alpha' | 'darken' | 'lighten' | 'mix';
}

function formatPipePct(num: number): string {
  const rounded = Math.round(num * 100) / 100;
  return `${rounded}%`;
}

function parsePercentToken(tok: string): number | null {
  if (!tok.endsWith('%')) return null;
  const numStr = tok.slice(0, -1);
  if (!/^\d+(?:\.\d+)?$/.test(numStr)) return null;
  const pct = Number(numStr);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return pct;
}

function parseColorMixOperand(raw: string): { color: string; pct?: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Split top-level whitespace parts (respecting parentheses like `var(--sf-color-primary)`)
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if ((ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') && depth === 0) {
      if (cur) {
        parts.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur) parts.push(cur);

  if (parts.length === 1) {
    return { color: parts[0] };
  }
  if (parts.length === 2) {
    const pctRight = parsePercentToken(parts[1]);
    if (pctRight !== null) return { color: parts[0], pct: pctRight };
    const pctLeft = parsePercentToken(parts[0]);
    if (pctLeft !== null) return { color: parts[1], pct: pctLeft };
  }
  return null;
}

function normalizeColorMixTokenRef(rawColor: string): string | null {
  if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(rawColor)) return rawColor;
  const varMatch = /^var\(\s*--sf-color-([a-zA-Z0-9_-]+)\s*\)$/.exec(rawColor);
  if (varMatch) return `$color.${varMatch[1]}`;
  return null;
}

function isBlackKeywordOrHex(raw: string): boolean {
  const lower = raw.toLowerCase();
  return lower === 'black' || lower === '#000' || lower === '#000000';
}

function isWhiteKeywordOrHex(raw: string): boolean {
  const lower = raw.toLowerCase();
  return lower === 'white' || lower === '#fff' || lower === '#ffffff';
}

function resolvePairMixWeights(p1?: number, p2?: number): { w1: number; w2: number } | null {
  if (p1 !== undefined && p2 !== undefined) {
    if (Math.abs(p1 + p2 - 100) > 0.01) return null;
    return { w1: p1, w2: p2 };
  }
  if (p1 !== undefined) return { w1: p1, w2: 100 - p1 };
  if (p2 !== undefined) return { w1: 100 - p2, w2: p2 };
  return { w1: 50, w2: 50 };
}

function simplifyColorMixToPipe(
  callText: string,
  alphaOnly: boolean = false
): SimplifiedColorPipe | null {
  const lower = callText.toLowerCase();
  if (!lower.startsWith('color-mix(') || !callText.endsWith(')')) return null;
  const inner = callText.slice('color-mix('.length, -1).trim();
  const parts: string[] = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  parts.push(cur.trim());
  if (parts.length !== 3) return null;

  const space = parts[0].toLowerCase().replace(/\s+/g, ' ');
  if (space !== 'in srgb' && space !== 'in oklab' && space !== 'in oklch') return null;

  const op1 = parseColorMixOperand(parts[1]);
  const op2 = parseColorMixOperand(parts[2]);
  if (!op1 || !op2) return null;

  const weights = resolvePairMixWeights(op1.pct, op2.pct);
  if (!weights) return null;

  const tok1 = normalizeColorMixTokenRef(op1.color);
  const tok2 = normalizeColorMixTokenRef(op2.color);

  // 1. Alpha (`transparent` paired with a Starfall color token)
  if (tok1 && op2.color.toLowerCase() === 'transparent') {
    return { expr: `${tok1} | alpha(${formatPipePct(weights.w1)})`, kind: 'alpha' };
  }
  if (tok2 && op1.color.toLowerCase() === 'transparent') {
    return { expr: `${tok2} | alpha(${formatPipePct(weights.w2)})`, kind: 'alpha' };
  }

  if (alphaOnly) return null;

  // 2. Darken (`black` / `#000` paired with a Starfall color token)
  if (tok1 && isBlackKeywordOrHex(op2.color)) {
    return { expr: `${tok1} | darken(${formatPipePct(weights.w2)})`, kind: 'darken' };
  }
  if (tok2 && isBlackKeywordOrHex(op1.color)) {
    return { expr: `${tok2} | darken(${formatPipePct(weights.w1)})`, kind: 'darken' };
  }

  // 3. Lighten (`white` / `#fff` paired with a Starfall color token)
  if (tok1 && isWhiteKeywordOrHex(op2.color)) {
    return { expr: `${tok1} | lighten(${formatPipePct(weights.w2)})`, kind: 'lighten' };
  }
  if (tok2 && isWhiteKeywordOrHex(op1.color)) {
    return { expr: `${tok2} | lighten(${formatPipePct(weights.w1)})`, kind: 'lighten' };
  }

  // 4. Mix (two Starfall color tokens)
  if (tok1 && tok2) {
    if (op1.pct !== undefined && op2.pct === undefined) {
      return { expr: `${tok2} | mix(${tok1}, ${formatPipePct(op1.pct)})`, kind: 'mix' };
    }
    return { expr: `${tok1} | mix(${tok2}, ${formatPipePct(weights.w2)})`, kind: 'mix' };
  }

  return null;
}

/**
 * Safely rewrites verbose `color-mix(in srgb|oklab|oklch, ...)` expressions into Starfall
 * color pipes (`alpha()`, `darken()`, `lighten()`, `mix()`) outside comments and strings (`#123`).
 * Automatically parenthesizes expressions inside nested function calls or compound values with trailing tokens.
 */
export function rewriteColorMixToPipe(
  source: string,
  options: { alphaOnly?: boolean } = {}
): {
  output: string;
  replacedCount: number;
} {
  const alphaOnly = options.alphaOnly === true;
  let out = '';
  let i = 0;
  let quote: '"' | "'" | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  let outerParenDepth = 0;
  let replacedCount = 0;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (quote) {
      out += ch;
      if (ch === quote && !isEscapedAt(source, i)) quote = null;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '/*';
      i += 2;
      continue;
    }
    if (ch === '/' && next === '/' && source[i - 1] !== ':' && source[i - 1] !== '(') {
      inLineComment = true;
      out += '//';
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }

    if ((ch === 'c' || ch === 'C') && source.slice(i, i + 10).toLowerCase() === 'color-mix(') {
      let depth = 1;
      let k = i + 10;
      while (k < source.length && depth > 0) {
        if (source[k] === '(') depth++;
        else if (source[k] === ')') depth--;
        k++;
      }
      if (depth === 0) {
        const callText = source.slice(i, k);
        const simplified = simplifyColorMixToPipe(callText, alphaOnly);
        if (simplified) {
          let look = k;
          while (look < source.length && (source[look] === ' ' || source[look] === '\t')) look++;
          const nextNonWs = source[look];
          const needsParens =
            outerParenDepth > 0 ||
            (nextNonWs !== undefined &&
              nextNonWs !== ';' &&
              nextNonWs !== '}' &&
              nextNonWs !== '\n' &&
              nextNonWs !== '\r');
          out += needsParens ? `(${simplified.expr})` : simplified.expr;
          replacedCount++;
          i = k;
          continue;
        }
      }
    }

    if (ch === '(') outerParenDepth++;
    else if (ch === ')') outerParenDepth = Math.max(0, outerParenDepth - 1);

    out += ch;
    i++;
  }

  return { output: replacedCount > 0 ? out : source, replacedCount };
}

/**
 * Safely rewrites verbose `color-mix(in srgb|oklab, $color.<token> <N>%, transparent)`
 * expressions into `$color.<token> | alpha(<N>%)` outside comments and strings (`#117`).
 */
export function rewriteColorMixAlphaToPipe(source: string): {
  output: string;
  replacedCount: number;
} {
  return rewriteColorMixToPipe(source, { alphaOnly: true });
}

const PHYSICAL_APPLY_UTILITY_MAP: Record<string, string> = {
  'pl:': 'ps:',
  'pr:': 'pe:',
  'ml:': 'ms:',
  'mr:': 'me:',
  'left:': 'start:',
  'right:': 'end:',
  'border-l': 'border-s',
  'border-r': 'border-e',
  'radius-l:': 'radius-s:',
  'radius-r:': 'radius-e:',
  'text:left': 'text:start',
  'text:right': 'text:end',
};

/**
 * Safely rewrites physical directional CSS properties (`margin-left`, `padding-right`,
 * `border-left`, `left`, `right`, `text-align: left|right`, and physical `@apply` utilities)
 * to CSS Logical Properties outside `@theme`, `@interface`, and `@rtl`/`@ltr` scopes (`#124`).
 */
export function rewritePhysicalToLogicalProperties(
  source: string,
  options: { includeUtilities?: boolean } = {}
): { output: string; replacedCount: number } {
  const includeUtilities = options.includeUtilities === true;
  const scopeStack: BlockScopeFrame[] = [];
  let out = '';
  let curStmt = '';
  let quote: '"' | "'" | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  let parenDepth = 0;
  let replacedCount = 0;

  const inTheme = () => scopeStack.some((f) => f.isTheme);
  const inInterface = () => scopeStack.some((f) => f.isInterface);
  const inTemplateOrMacro = () => scopeStack.some((f) => f.isTemplateOrMacro);
  const inDirectional = () => scopeStack.some((f) => f.isDirectionalScope);

  const transformStatement = (rawStmt: string): string => {
    if (inTheme() || inInterface() || inDirectional()) return rawStmt;
    if (!inTemplateOrMacro() && !includeUtilities) return rawStmt;

    const leadLen = rawStmt.length - rawStmt.trimStart().length;
    const lead = rawStmt.slice(0, leadLen);
    const trimmed = rawStmt.slice(leadLen);
    if (!trimmed) return rawStmt;

    if (trimmed.startsWith('@apply ')) {
      const rest = trimmed.slice('@apply '.length);
      let changed = false;
      const rewritten = rest.replace(/\S+/g, (tok) => {
        for (const [phys, log] of Object.entries(PHYSICAL_APPLY_UTILITY_MAP)) {
          if (
            tok === phys ||
            (phys.endsWith(':') && tok.startsWith(phys)) ||
            (phys.startsWith('border-') && (tok === phys || tok.startsWith(`${phys}:`)))
          ) {
            changed = true;
            replacedCount++;
            return tok.startsWith(phys) ? `${log}${tok.slice(phys.length)}` : log;
          }
        }
        return tok;
      });
      return changed ? `${lead}@apply ${rewritten}` : rawStmt;
    }

    if (trimmed.startsWith('@')) return rawStmt;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) return rawStmt;
    const propRaw = trimmed.slice(0, colonIdx);
    const propLower = propRaw.trim().toLowerCase();
    const afterColon = trimmed.slice(colonIdx + 1);

    if (Object.hasOwn(LOGICAL_PROPERTY_SUGGESTIONS, propLower)) {
      const logicalProp = LOGICAL_PROPERTY_SUGGESTIONS[propLower];
      const propTrail = propRaw.slice(propRaw.trimEnd().length);
      replacedCount++;
      return `${lead}${logicalProp}${propTrail}:${afterColon}`;
    }

    if (propLower === 'text-align' || propLower === 'float' || propLower === 'clear') {
      const valLeadLen = afterColon.length - afterColon.trimStart().length;
      const valTrailLen = afterColon.length - afterColon.trimEnd().length;
      const valCore = afterColon.trim();
      const valLower = valCore.toLowerCase();
      if (valLower === 'left' || valLower === 'right') {
        const logicalVal =
          propLower === 'text-align'
            ? valLower === 'left'
              ? 'start'
              : 'end'
            : valLower === 'left'
              ? 'inline-start'
              : 'inline-end';
        replacedCount++;
        const vLead = afterColon.slice(0, valLeadLen);
        const vTrail = valTrailLen > 0 ? afterColon.slice(afterColon.length - valTrailLen) : '';
        return `${lead}${propRaw}:${vLead}${logicalVal}${vTrail}`;
      }
    }

    return rawStmt;
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      curStmt += ch;
      if (ch === quote && !isEscapedAt(source, i)) quote = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      if (curStmt) {
        out += curStmt;
        curStmt = '';
      }
      inBlockComment = true;
      out += '/*';
      i++;
      continue;
    }
    if (ch === '/' && next === '/' && source[i - 1] !== ':' && source[i - 1] !== '(') {
      if (curStmt) {
        out += curStmt;
        curStmt = '';
      }
      inLineComment = true;
      out += '//';
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      curStmt += ch;
      continue;
    }
    if (ch === '#' && next === '{') {
      let d = 1;
      curStmt += '#{';
      i += 2;
      while (i < source.length && d > 0) {
        curStmt += source[i];
        if (source[i] === '{') d++;
        else if (source[i] === '}') d--;
        i++;
      }
      i--;
      continue;
    }
    if (ch === '(' || ch === '[') {
      parenDepth++;
      curStmt += ch;
      continue;
    }
    if (ch === ')' || ch === ']') {
      parenDepth = Math.max(0, parenDepth - 1);
      curStmt += ch;
      continue;
    }
    if (parenDepth === 0 && ch === '{') {
      const header = curStmt.trim();
      const lowerHeader = header.toLowerCase();
      scopeStack.push({
        header,
        isTheme: lowerHeader === '@theme' || lowerHeader.startsWith('@theme '),
        isInterface: lowerHeader.startsWith('@interface '),
        isTemplateOrMacro:
          lowerHeader.startsWith('@template ') ||
          lowerHeader.startsWith('@abstract template ') ||
          lowerHeader.startsWith('@blueprint ') ||
          lowerHeader.startsWith('@macro '),
        isDirectionalScope:
          lowerHeader === '@rtl' ||
          lowerHeader === '@ltr' ||
          lowerHeader.includes('[dir="rtl"]') ||
          lowerHeader.includes('[dir="ltr"]') ||
          lowerHeader.includes(':dir(rtl)') ||
          lowerHeader.includes(':dir(ltr)'),
      });
      out += curStmt + '{';
      curStmt = '';
      continue;
    }
    if (parenDepth === 0 && ch === '}') {
      if (curStmt) {
        out += transformStatement(curStmt);
        curStmt = '';
      }
      scopeStack.pop();
      out += '}';
      continue;
    }
    if (parenDepth === 0 && ch === ';') {
      out += transformStatement(curStmt) + ';';
      curStmt = '';
      continue;
    }
    curStmt += ch;
  }

  if (curStmt) {
    out += curStmt;
  }

  return { output: replacedCount > 0 ? out : source, replacedCount };
}

function camelToKebabCssProp(prop: string): string {
  if (prop.startsWith('--')) return prop;
  return prop
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/^ms-/, '-ms-')
    .toLowerCase();
}

function isAllowedInlineCssProp(kebabProp: string, allowProperties: readonly string[]): boolean {
  if (allowProperties.length === 0) return false;
  for (const raw of allowProperties) {
    const pat = raw.startsWith('--') ? raw : camelToKebabCssProp(raw.trim());
    if (!pat) continue;
    if (pat === kebabProp) return true;
    if (pat.includes('*') && matchSimpleGlob(kebabProp, pat)) return true;
  }
  return false;
}

function isPhysicalInlineCssProp(kebabProp: string, rawVal?: string): boolean {
  if (Object.hasOwn(LOGICAL_PROPERTY_SUGGESTIONS, kebabProp)) return true;
  if (
    (kebabProp === 'text-align' || kebabProp === 'float' || kebabProp === 'clear') &&
    rawVal !== undefined
  ) {
    const clean = rawVal
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .toLowerCase();
    return clean === 'left' || clean === 'right';
  }
  return false;
}

function containsStaticColorLiteral(rawVal: string): boolean {
  if (/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![a-zA-Z0-9_-])/.test(rawVal)) {
    return true;
  }
  return /\b(?:rgba?|hsla?|oklch|oklab|hwb)\s*\(/i.test(rawVal);
}

function isStaticJsInlineValue(rhsExpr: string): boolean {
  const t = rhsExpr.trim();
  if (!t) return false;
  if (/^-?\d+(?:\.\d+)?$/.test(t)) return true;
  if (
    t.length >= 2 &&
    ((t[0] === '"' && t[t.length - 1] === '"') || (t[0] === "'" && t[t.length - 1] === "'"))
  ) {
    return true;
  }
  if (t.length >= 2 && t[0] === '`' && t[t.length - 1] === '`' && !t.includes('${')) {
    return true;
  }
  return false;
}

function parseCssDeclarationString(rawCss: string): Array<{ prop: string; val: string }> {
  const out: Array<{ prop: string; val: string }> = [];
  for (const part of rawCss.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const prop = camelToKebabCssProp(trimmed.slice(0, colon).trim());
    const val = trimmed.slice(colon + 1).trim();
    if (prop) out.push({ prop, val });
  }
  return out;
}

function parseJsxStyleObjectEntries(innerObj: string): Array<{ prop: string; valExpr: string }> {
  const out: Array<{ prop: string; valExpr: string }> = [];
  let cur = '';
  let depth = 0;
  let q: '"' | "'" | '`' | null = null;
  const parts: string[] = [];
  for (let i = 0; i < innerObj.length; i++) {
    const ch = innerObj[i];
    if (q) {
      cur += ch;
      if (ch === q && !isEscapedAt(innerObj, i)) q = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      q = ch;
      cur += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());

  for (const part of parts) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const rawKey = part
      .slice(0, colon)
      .trim()
      .replace(/^['"]|['"]$/g, '');
    const valExpr = part.slice(colon + 1).trim();
    if (rawKey) out.push({ prop: camelToKebabCssProp(rawKey), valExpr });
  }
  return out;
}

/**
 * Inline-style lint rule (`lint.noInlineStyles`, `#118`, `#124`):
 * - `mode: 'all'` (default): strict-CSP mode flagging inline `style="..."` HTML/JSX attributes
 *   and imperative `.style.<prop> = ...` / `.setAttribute('style', ...)` mutations.
 * - `mode: 'physical-only'`: flags only physical directional inline properties (`left`, `right`,
 *   `margin-left`, `padding-right`, etc.) unless listed in `allowProperties`.
 * - `mode: 'static-values'`: allows dynamic runtime geometry/custom-property assignments while
 *   flagging static literal inline style values (and optional `forbidStaticColors` / `forbidPhysicalProperties`).
 */
export function lintNoInlineStyles(
  content: string,
  file: string,
  rule: boolean | StarfallNoInlineStylesRule
): StarfallDiagnostic[] {
  const toggle = normalizeToggle(rule);
  if (!toggle.enabled || matchesAllowFilePattern(file, toggle.allowFiles)) return [];

  const cfg: StarfallNoInlineStylesRule = typeof rule === 'object' && rule !== null ? rule : {};
  const mode = cfg.mode ?? 'all';
  const allowProperties = cfg.allowProperties ?? [];
  const forbidPhysical = cfg.forbidPhysicalProperties ?? mode === 'physical-only';
  const forbidStaticColors = cfg.forbidStaticColors ?? mode === 'static-values';

  const shouldFlagPropVal = (
    prop: string,
    valExpr: string,
    isStaticVal: boolean
  ): string | null => {
    const kebab = camelToKebabCssProp(prop);
    const allowed = isAllowedInlineCssProp(kebab, allowProperties);

    if (forbidStaticColors && containsStaticColorLiteral(valExpr)) {
      return `Inline style property "${kebab}" uses hardcoded static color "${valExpr.trim()}". Use a Starfall @theme token instead.`;
    }
    if (forbidPhysical && isPhysicalInlineCssProp(kebab, valExpr) && !allowed) {
      const suggestion = LOGICAL_PROPERTY_SUGGESTIONS[kebab];
      return suggestion
        ? `Inline style uses physical property "${kebab}". Prefer logical "${suggestion}" or a Starfall template/utility.`
        : `Inline style uses physical directional declaration "${kebab}: ${valExpr.trim()}". Prefer a CSS logical value.`;
    }
    if (mode === 'physical-only') {
      return null;
    }
    if (allowed) {
      return null;
    }
    if (mode === 'static-values') {
      if (!isStaticVal) return null;
      return `Static inline style "${kebab}: ${valExpr.trim()}" should live in a Starfall @template, @variant, or utility instead of inline style.`;
    }
    return null;
  };

  const norm = content.replace(/\r\n?/g, '\n');
  const masked = maskCommentsPreservingOffsets(norm);
  const diagnostics: StarfallDiagnostic[] = [];

  // 1. HTML / JSX inline `style="..."`, `style='...'`, or `style={{ ... }}` attributes inside opening tags
  let i = 0;
  while (i < masked.length) {
    const openIdx = masked.indexOf('<', i);
    if (openIdx === -1) break;
    const nextCh = masked[openIdx + 1];
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }
    let j = openIdx + 2;
    let q: '"' | "'" | null = null;
    let braceDepth = 0;
    while (j < masked.length) {
      const ch = masked[j];
      if (q) {
        if (ch === q && !isEscapedAt(masked, j)) q = null;
      } else if (ch === '"' || ch === "'") {
        q = ch;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (ch === '>' && braceDepth === 0) {
        break;
      }
      j++;
    }
    if (j >= masked.length) break;
    const tagText = masked.slice(openIdx, j + 1);
    const styleMatch = /(?:^|\s)style\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\{)/.exec(tagText);
    if (styleMatch) {
      const attrOffset =
        openIdx +
        styleMatch.index +
        (styleMatch[0].startsWith(' ') ||
        styleMatch[0].startsWith('\n') ||
        styleMatch[0].startsWith('\t')
          ? 1
          : 0);
      const pos = getLineColAtOffset(norm, attrOffset);
      const rawHtmlStyle = styleMatch[1] ?? styleMatch[2];

      if (
        mode === 'all' &&
        allowProperties.length === 0 &&
        !cfg.forbidPhysicalProperties &&
        !cfg.forbidStaticColors
      ) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: 'style=',
          file,
          line: pos.line,
          column: pos.column,
          message:
            'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
        });
      } else if (rawHtmlStyle !== undefined) {
        const decls = parseCssDeclarationString(rawHtmlStyle);
        if (decls.length === 0 && mode === 'all') {
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_INLINE_STYLE',
            token: 'style=',
            file,
            line: pos.line,
            column: pos.column,
            message:
              'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
          });
        } else {
          for (const d of decls) {
            const isDynamicHtml =
              d.val.includes('${') || d.val.includes('{{') || d.val.includes('<%');
            const granularReason = shouldFlagPropVal(d.prop, d.val, !isDynamicHtml);
            if (granularReason) {
              diagnostics.push({
                level: 'warning',
                code: 'SF_NO_INLINE_STYLE',
                token: `${d.prop}: ${d.val}`,
                file,
                line: pos.line,
                column: pos.column,
                message: granularReason,
              });
            } else if (mode === 'all' && !isAllowedInlineCssProp(d.prop, allowProperties)) {
              diagnostics.push({
                level: 'warning',
                code: 'SF_NO_INLINE_STYLE',
                token: `${d.prop}: ${d.val}`,
                file,
                line: pos.line,
                column: pos.column,
                message:
                  'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
              });
            }
          }
        }
      } else {
        const openObjIdx = tagText.indexOf('{{', styleMatch.index);
        let objEnd = openObjIdx + 2;
        let d = 2;
        while (objEnd < tagText.length && d > 0) {
          if (tagText[objEnd] === '{') d++;
          else if (tagText[objEnd] === '}') d--;
          objEnd++;
        }
        const innerObj = tagText.slice(openObjIdx + 2, Math.max(openObjIdx + 2, objEnd - 2));
        const entries = parseJsxStyleObjectEntries(innerObj);
        for (const entry of entries) {
          const isStaticVal = isStaticJsInlineValue(entry.valExpr);
          const granularReason = shouldFlagPropVal(entry.prop, entry.valExpr, isStaticVal);
          if (granularReason) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: `${entry.prop}: ${entry.valExpr}`,
              file,
              line: pos.line,
              column: pos.column,
              message: granularReason,
            });
          } else if (mode === 'all' && !isAllowedInlineCssProp(entry.prop, allowProperties)) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: 'style=',
              file,
              line: pos.line,
              column: pos.column,
              message:
                'Inline "style=" attribute violates strict CSP (style-src without unsafe-inline). Use Starfall data-sf states, bounded @for data-attribute scales, or @vars tokens instead.',
            });
          }
        }
      }
    }
    i = j + 1;
  }

  // 2. Imperative DOM `.style.<prop> = ...`, `.style.cssText = ...`, `.style.setProperty(...)`, `.setAttribute('style', ...)`
  const stylePropAssignRe =
    /\.style(?:\.([a-zA-Z_$][a-zA-Z0-9_$]*)|\['([^']+)'\]|\["([^"]+)"\])\s*=(?!=)([^;\n]{0,240})/g;
  let m: RegExpExecArray | null;
  while ((m = stylePropAssignRe.exec(masked)) !== null) {
    const rawProp = m[1] ?? m[2] ?? m[3] ?? '';
    const rhs = (m[4] ?? '').trim();
    const pos = getLineColAtOffset(norm, m.index);
    const tokenText = `.style.${rawProp} =`;

    if (rawProp === 'cssText') {
      const litMatch = /^['"]([^'"]*)['"]$/.exec(rhs);
      if (litMatch && (mode !== 'all' || allowProperties.length > 0)) {
        for (const d of parseCssDeclarationString(litMatch[1])) {
          const reason = shouldFlagPropVal(d.prop, d.val, true);
          if (reason) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: `${d.prop}: ${d.val}`,
              file,
              line: pos.line,
              column: pos.column,
              message: reason,
            });
          } else if (mode === 'all' && !isAllowedInlineCssProp(d.prop, allowProperties)) {
            diagnostics.push({
              level: 'warning',
              code: 'SF_NO_INLINE_STYLE',
              token: tokenText,
              file,
              line: pos.line,
              column: pos.column,
              message: `Imperative inline style mutation "${tokenText}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
            });
          }
        }
        continue;
      }
      if (mode === 'all') {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: tokenText,
          file,
          line: pos.line,
          column: pos.column,
          message: `Imperative inline style mutation "${tokenText}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
        });
      }
      continue;
    }

    const kebab = camelToKebabCssProp(rawProp);
    const isStaticVal = isStaticJsInlineValue(rhs);
    const granularReason = shouldFlagPropVal(kebab, rhs, isStaticVal);
    if (granularReason) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: tokenText,
        file,
        line: pos.line,
        column: pos.column,
        message: granularReason,
      });
    } else if (mode === 'all' && !isAllowedInlineCssProp(kebab, allowProperties)) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: tokenText,
        file,
        line: pos.line,
        column: pos.column,
        message: `Imperative inline style mutation "${tokenText}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
      });
    }
  }

  const styleSetPropRe = /\.style\.setProperty\s*\(\s*(?:['"]([^'"]+)['"]\s*,\s*([^)\n]{0,200}))?/g;
  while ((m = styleSetPropRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
    const rawProp = m[1];
    const rhs = (m[2] ?? '').trim();
    if (rawProp) {
      const kebab = camelToKebabCssProp(rawProp);
      const isStaticVal = isStaticJsInlineValue(rhs);
      const granularReason = shouldFlagPropVal(kebab, rhs, isStaticVal);
      if (granularReason) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: `.style.setProperty('${rawProp}', ...)`,
          file,
          line: pos.line,
          column: pos.column,
          message: granularReason,
        });
      } else if (mode === 'all' && !isAllowedInlineCssProp(kebab, allowProperties)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_NO_INLINE_STYLE',
          token: '.style.setProperty(',
          file,
          line: pos.line,
          column: pos.column,
          message:
            'Imperative ".style.setProperty(...)" violates strict CSP (style-src without unsafe-inline). Use static data-* attribute scales via @for or data-sf variants instead.',
        });
      }
    } else if (mode === 'all') {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: '.style.setProperty(',
        file,
        line: pos.line,
        column: pos.column,
        message:
          'Imperative ".style.setProperty(...)" violates strict CSP (style-src without unsafe-inline). Use static data-* attribute scales via @for or data-sf variants instead.',
      });
    }
  }

  const setAttrStyleRe = /\.setAttribute\s*\(\s*['"]style['"]\s*,\s*([^)\n]{0,240})/g;
  while ((m = setAttrStyleRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
    const rhs = (m[1] ?? '').trim();
    const litMatch = /^['"]([^'"]*)['"]$/.exec(rhs);
    if (litMatch && (mode !== 'all' || allowProperties.length > 0)) {
      for (const d of parseCssDeclarationString(litMatch[1])) {
        const reason = shouldFlagPropVal(d.prop, d.val, true);
        if (reason) {
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_INLINE_STYLE',
            token: `${d.prop}: ${d.val}`,
            file,
            line: pos.line,
            column: pos.column,
            message: reason,
          });
        } else if (mode === 'all' && !isAllowedInlineCssProp(d.prop, allowProperties)) {
          diagnostics.push({
            level: 'warning',
            code: 'SF_NO_INLINE_STYLE',
            token: "setAttribute('style', ...)",
            file,
            line: pos.line,
            column: pos.column,
            message:
              'Imperative setAttribute("style", ...) violates strict CSP. Use data-sf states or @for attribute scales instead.',
          });
        }
      }
      continue;
    }
    if (mode === 'all') {
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_INLINE_STYLE',
        token: "setAttribute('style', ...)",
        file,
        line: pos.line,
        column: pos.column,
        message:
          'Imperative setAttribute("style", ...) violates strict CSP. Use data-sf states or @for attribute scales instead.',
      });
    }
  }

  return diagnostics;
}

function collectMarkupClassAndIdRefs(
  markupContents: readonly string[],
  includeDomQueries: boolean
): {
  classes: Set<string>;
  ids: Set<string>;
  dynamicPrefixes: Set<string>;
} {
  const classes = new Set<string>();
  const ids = new Set<string>();
  const dynamicPrefixes = new Set<string>();

  const addClassTokens = (raw: string) => {
    for (const tok of raw.split(/\s+/)) {
      const clean = tok.trim();
      if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(clean)) classes.add(clean);
    }
  };

  const addDynamicPrefix = (raw: string) => {
    const m = /([a-zA-Z_-][a-zA-Z0-9_-]*-)$/.exec(raw.trim());
    if (m) dynamicPrefixes.add(m[1]);
  };

  for (const rawContent of markupContents) {
    const norm = rawContent.replace(/\r\n?/g, '\n');
    const masked = maskCommentsPreservingOffsets(norm);

    // HTML/JSX class="..." / className="..." / id="..."
    const htmlClassRe = /(?:^|\s)(?:class|className)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m: RegExpExecArray | null;
    while ((m = htmlClassRe.exec(masked)) !== null) {
      const val = m[1] ?? m[2] ?? '';
      if (val.includes('${') || val.includes('{{')) {
        for (const chunk of val.split(/\s+/)) {
          const dynIdx = chunk.indexOf('${');
          if (dynIdx > 0) addDynamicPrefix(chunk.slice(0, dynIdx));
          else if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(chunk)) classes.add(chunk);
        }
      } else {
        addClassTokens(val);
      }
    }

    const jsxClassExprRe = /(?:^|\s)(?:class|className)\s*=\s*\{([^{}\n]{1,300})\}/g;
    while ((m = jsxClassExprRe.exec(masked)) !== null) {
      const expr = m[1];
      const strRe = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
      let sm: RegExpExecArray | null;
      while ((sm = strRe.exec(expr)) !== null) {
        const s = sm[1] ?? sm[2] ?? sm[3] ?? '';
        if (s.includes('${')) {
          const idx = s.indexOf('${');
          addDynamicPrefix(s.slice(0, idx));
          addClassTokens(s.slice(0, idx));
        } else {
          addClassTokens(s);
        }
      }
    }

    const htmlIdRe = /(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    while ((m = htmlIdRe.exec(masked)) !== null) {
      const val = (m[1] ?? m[2] ?? '').trim();
      if (val.includes('${')) {
        addDynamicPrefix(val.slice(0, val.indexOf('${')));
      } else if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(val)) {
        ids.add(val);
      }
    }

    // Imperative className / classList / setAttribute('class'|'id') / getElementById / .id =
    const impClassNameRe = /\.className\s*=\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
    while ((m = impClassNameRe.exec(masked)) !== null) {
      const val = m[1] ?? m[2] ?? m[3] ?? '';
      if (val.includes('${')) {
        addDynamicPrefix(val.slice(0, val.indexOf('${')));
        addClassTokens(val.slice(0, val.indexOf('${')));
      } else {
        addClassTokens(val);
      }
    }

    const impClassListRe =
      /\.classList\.(?:add|remove|toggle|replace|contains)\s*\(([^)\n]{1,300})\)/g;
    while ((m = impClassListRe.exec(masked)) !== null) {
      const args = m[1];
      const strRe = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
      let sm: RegExpExecArray | null;
      while ((sm = strRe.exec(args)) !== null) {
        const s = sm[1] ?? sm[2] ?? sm[3] ?? '';
        if (s.includes('${')) {
          addDynamicPrefix(s.slice(0, s.indexOf('${')));
        } else {
          addClassTokens(s);
        }
      }
    }

    const setClassAttrRe =
      /\.setAttribute\s*\(\s*['"]class['"]\s*,\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
    while ((m = setClassAttrRe.exec(masked)) !== null) {
      const val = m[1] ?? m[2] ?? m[3] ?? '';
      if (val.includes('${')) addDynamicPrefix(val.slice(0, val.indexOf('${')));
      else addClassTokens(val);
    }

    const idAssignRe =
      /(?:\.id\s*=\s*|\.setAttribute\s*\(\s*['"]id['"]\s*,\s*|\.getElementById\s*\(\s*)(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
    while ((m = idAssignRe.exec(masked)) !== null) {
      const val = (m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (val.includes('${')) addDynamicPrefix(val.slice(0, val.indexOf('${')));
      else if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(val)) ids.add(val);
    }

    // Dynamic prefix builders like `` `badge-${kind}` `` or `'badge-' + kind`
    const dynTplRe = /`([a-zA-Z_-][a-zA-Z0-9_-]*-)\$\{/g;
    while ((m = dynTplRe.exec(masked)) !== null) {
      dynamicPrefixes.add(m[1]);
    }
    const dynConcatRe = /['"]([a-zA-Z_-][a-zA-Z0-9_-]*-)['"]\s*\+/g;
    while ((m = dynConcatRe.exec(masked)) !== null) {
      dynamicPrefixes.add(m[1]);
    }

    if (includeDomQueries) {
      const domSelRe =
        /\.(?:querySelectorAll|querySelector|closest|matches)\s*\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
      while ((m = domSelRe.exec(masked)) !== null) {
        const sel = m[1] ?? m[2] ?? m[3] ?? '';
        extractClassesFromSelectorHeader(sel, classes);
        const idSelRe = /#([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
        let im: RegExpExecArray | null;
        while ((im = idSelRe.exec(sel)) !== null) {
          ids.add(im[1]);
        }
      }
      const domClsRe = /\.getElementsByClassName\s*\(\s*(?:"([^"]*)"|'([^']*)')/g;
      while ((m = domClsRe.exec(masked)) !== null) {
        addClassTokens(m[1] ?? m[2] ?? '');
      }
    }
  }

  return { classes, ids, dynamicPrefixes };
}

function extractClassAndIdOccurrences(
  header: string
): Array<{ kind: 'class' | 'id'; name: string; token: string; offset: number }> {
  const out: Array<{ kind: 'class' | 'id'; name: string; token: string; offset: number }> = [];
  let quote: '"' | "'" | null = null;
  let bracketDepth = 0;

  for (let i = 0; i < header.length; i++) {
    const ch = header[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(header, i)) quote = null;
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

    if ((ch === '.' || ch === '#') && isCssClassIdentStart(header[i + 1])) {
      let end = i + 1;
      let name = '';
      while (end < header.length) {
        const c = header[end];
        if (c === '\\' && end + 1 < header.length) {
          name += header[end + 1];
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
      if (name) {
        out.push({
          kind: ch === '.' ? 'class' : 'id',
          name,
          token: `${ch}${name}`,
          offset: i,
        });
      }
      i = end - 1;
    }
  }
  return out;
}

/**
 * Opt-in unused CSS selector detector (`lint.unusedCssSelectors`, `#125`):
 * scans `@layer sf.utilities` and raw CSS rules inside `.sf.css` / `.sf` files for `.class` and `#id`
 * selectors not referenced anywhere in scanned `content` markup/JS/TS files, emitting
 * `SF_UNUSED_CSS_SELECTOR` diagnostics with exact `file:line:column`.
 */
export function lintUnusedCssSelectors(
  templateSources: ReadonlyArray<{ file: string; content: string }>,
  markupContents: readonly string[],
  rule: boolean | StarfallUnusedCssSelectorsRule,
  options: { safelist?: string[] } = {}
): StarfallDiagnostic[] {
  if (!rule) return [];
  const cfg: StarfallUnusedCssSelectorsRule = rule === true ? { enabled: true } : rule;
  if (cfg.enabled === false) return [];

  const ignorePrefixes = cfg.ignorePrefixes ?? [];
  const ignoreSelectors = [
    ...(cfg.ignoreSelectors ?? []),
    ...(cfg.safelist ?? []),
    ...(options.safelist ?? []),
  ];
  const includeDomQueries = cfg.ignoreDomQueryHooks !== false;

  const refs = collectMarkupClassAndIdRefs(markupContents, includeDomQueries);
  const diagnostics: StarfallDiagnostic[] = [];

  const isIgnored = (kind: 'class' | 'id', name: string, token: string): boolean => {
    for (const rawPref of ignorePrefixes) {
      const pref = rawPref.replace(/^[.#]/, '').replace(/\*$/, '');
      if (pref && name.startsWith(pref)) return true;
    }
    for (const dynPref of refs.dynamicPrefixes) {
      if (name.startsWith(dynPref)) return true;
    }
    for (const rawPat of ignoreSelectors) {
      const pat = rawPat.trim();
      if (!pat) continue;
      if (pat === token || pat === name) return true;
      if (pat.includes('*') && (matchSimpleGlob(token, pat) || matchSimpleGlob(name, pat))) {
        return true;
      }
    }
    return kind === 'class' ? refs.classes.has(name) : refs.ids.has(name);
  };

  for (const src of templateSources) {
    if (matchesAllowFilePattern(src.file, cfg.allowFiles)) continue;
    const norm = src.content.replace(/\r\n?/g, '\n');

    interface SelectorScopeFrame {
      isNonCssBlock: boolean;
      isIgnoredLayer: boolean;
    }
    const stack: SelectorScopeFrame[] = [];
    let headerBuf = '';
    let headerStartOffset = 0;
    let headerStarted = false;
    let quote: '"' | "'" | null = null;
    let inLineComment = false;
    let inBlockComment = false;
    let parenDepth = 0;
    const seenInFile = new Set<string>();

    const inNonCssBlock = () => stack.some((f) => f.isNonCssBlock || f.isIgnoredLayer);

    for (let i = 0; i < norm.length; i++) {
      const ch = norm[i];
      const next = norm[i + 1];

      if (inLineComment) {
        if (ch === '\n') inLineComment = false;
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (quote) {
        if (headerStarted) headerBuf += ch;
        if (ch === quote && !isEscapedAt(norm, i)) quote = null;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '/' && norm[i - 1] !== ':' && norm[i - 1] !== '(') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        if (!headerStarted) {
          headerStarted = true;
          headerStartOffset = i;
        }
        quote = ch;
        headerBuf += ch;
        continue;
      }
      if (ch === '(' || ch === '[') {
        if (!headerStarted) {
          headerStarted = true;
          headerStartOffset = i;
        }
        parenDepth++;
        headerBuf += ch;
        continue;
      }
      if (ch === ')' || ch === ']') {
        parenDepth = Math.max(0, parenDepth - 1);
        if (headerStarted) headerBuf += ch;
        continue;
      }
      if (parenDepth === 0 && ch === '{') {
        const trimmedHeader = headerBuf.trim();
        const lower = trimmedHeader.toLowerCase();
        const leadWs = headerBuf.length - headerBuf.trimStart().length;
        const headerActualStart = headerStartOffset + leadWs;

        const isNonCss =
          lower === '@theme' ||
          lower.startsWith('@theme ') ||
          lower.startsWith('@template ') ||
          lower.startsWith('@abstract template ') ||
          lower.startsWith('@blueprint ') ||
          lower.startsWith('@macro ') ||
          lower.startsWith('@interface ') ||
          lower.startsWith('@keyframes ') ||
          lower.startsWith('@property ');
        const isIgnoredLayer =
          lower === '@layer sf.reset' ||
          lower === '@layer sf.tokens' ||
          lower.startsWith('@raw(reset)') ||
          lower.startsWith('@raw(tokens)');

        if (
          !inNonCssBlock() &&
          !isNonCss &&
          !isIgnoredLayer &&
          trimmedHeader &&
          !trimmedHeader.startsWith('@')
        ) {
          const hits = extractClassAndIdOccurrences(trimmedHeader);
          for (const hit of hits) {
            if (isIgnored(hit.kind, hit.name, hit.token)) continue;
            const pos = getLineColAtOffset(norm, headerActualStart + hit.offset);
            const dedupeKey = `${pos.line}:${hit.token}`;
            if (seenInFile.has(dedupeKey)) continue;
            seenInFile.add(dedupeKey);
            diagnostics.push({
              level: 'warning',
              code: 'SF_UNUSED_CSS_SELECTOR',
              token: hit.token,
              file: src.file,
              line: pos.line,
              column: pos.column,
              message: `Unused CSS selector "${hit.token}" is not referenced in any scanned content files. Remove dead rules, add to safelist, or migrate to a Starfall @template.`,
            });
          }
        }

        stack.push({ isNonCssBlock: isNonCss, isIgnoredLayer });
        headerBuf = '';
        headerStarted = false;
        continue;
      }
      if (parenDepth === 0 && (ch === ';' || ch === '}')) {
        if (ch === '}') stack.pop();
        headerBuf = '';
        headerStarted = false;
        continue;
      }
      if (!headerStarted && !/\s/.test(ch)) {
        headerStarted = true;
        headerStartOffset = i;
      }
      if (headerStarted) {
        headerBuf += ch;
      }
    }
  }

  return diagnostics;
}

function parseOpacityDeclValue(raw: string): number | null {
  const t = raw.trim();
  if (/^\d+(?:\.\d+)?%$/.test(t)) {
    const n = Number(t.slice(0, -1)) / 100;
    return Number.isFinite(n) ? n : null;
  }
  if (/^(?:0?\.\d+|1(?:\.0+)?|0)$/.test(t)) {
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Opt-in container opacity lint rule (`lint.noContainerOpacity`, `#128`):
 * warns when `0 < opacity < 1` is set on a non-disabled `@template`, `@variant`, `@state`,
 * `@slot`, or `@layer sf.*` container rule, recommending `$color.fg | alpha(...)` instead
 * so child text and icons are not double-dimmed below WCAG AA contrast.
 */
export function lintContainerOpacity(
  ast: StarfallAST,
  rule: boolean | StarfallNoContainerOpacityRule
): StarfallDiagnostic[] {
  const toggle = normalizeToggle(rule);
  if (!toggle.enabled) return [];

  const ignoreSelectors =
    typeof rule === 'object' && rule !== null ? (rule.ignoreSelectors ?? []) : [];
  const matchesIgnoredSelector = (target: string): boolean => {
    if (ignoreSelectors.length === 0) return false;
    const clean = target.trim();
    for (const rawPat of ignoreSelectors) {
      const pat = rawPat.trim();
      if (!pat) continue;
      if (clean === pat || clean.includes(pat)) return true;
      if (pat.includes('*') && matchSimpleGlob(clean, pat)) return true;
    }
    return false;
  };

  const diagnostics: StarfallDiagnostic[] = [];

  const isExemptSelector = (sel: string): boolean => {
    const lower = sel.toLowerCase();
    return (
      matchesIgnoredSelector(sel) ||
      lower.includes(':disabled') ||
      lower.includes('[disabled]') ||
      lower.includes('[aria-disabled') ||
      lower.includes('::before') ||
      lower.includes('::after') ||
      lower.includes('::backdrop') ||
      lower.includes('::placeholder') ||
      lower.includes('::-webkit-scrollbar') ||
      lower.startsWith('@starting-style')
    );
  };

  const inspectStatements = (
    stmts: RuleStatement[],
    contextLabel: string,
    targetKey: string,
    fallbackLoc?: { file?: string; line?: number; column?: number }
  ) => {
    if (matchesIgnoredSelector(targetKey)) return;
    for (const stmt of stmts) {
      if (stmt.kind === 'declaration') {
        if (stmt.property.trim().toLowerCase() !== 'opacity') continue;
        const val = parseOpacityDeclValue(stmt.value);
        if (val !== null && val > 0 && val < 1) {
          const loc = getAstLocation(stmt) ?? fallbackLoc;
          if (loc?.file && matchesAllowFilePattern(loc.file, toggle.allowFiles)) continue;
          const pct = Math.round(val * 100);
          diagnostics.push({
            level: 'warning',
            code: 'SF_CONTAINER_OPACITY',
            token: `opacity: ${stmt.value.trim()}`,
            suggestion: `$color.fg | alpha(${pct}%)`,
            file: loc?.file,
            line: loc?.line,
            column: loc?.column,
            message: `${contextLabel} sets "opacity: ${stmt.value.trim()}", which dims all child text and icons and can fail WCAG AA contrast. Prefer "$color.fg | alpha(${pct}%)" or a semantic muted token instead.`,
          });
        }
      } else if (stmt.kind === 'nested') {
        if (isExemptSelector(stmt.selector)) continue;
        const nLoc = getAstLocation(stmt) ?? fallbackLoc;
        inspectStatements(
          stmt.statements,
          `${contextLabel} (${stmt.selector})`,
          stmt.selector,
          nLoc
        );
      }
    }
  };

  for (const tplName of ast.templateOrder) {
    const tpl = ast.templates[tplName];
    if (!tpl || tpl.isStdlib) continue;
    const tplLoc = getAstLocation(tpl);
    if (tplLoc?.file && matchesAllowFilePattern(tplLoc.file, toggle.allowFiles)) continue;
    if (matchesIgnoredSelector(tpl.name)) continue;

    inspectStatements(tpl.baseStatements, `Template "@template ${tpl.name}"`, tpl.name, tplLoc);
    for (const blk of Object.values(tpl.blocks)) {
      inspectStatements(
        blk.statements,
        `Block "@block ${blk.name}" on "${tpl.name}"`,
        `${tpl.name}.${blk.name}`,
        getAstLocation(blk) ?? tplLoc
      );
    }
    for (const v of tpl.variants) {
      const vLoc = getAstLocation(v) ?? tplLoc;
      inspectStatements(
        v.statements,
        `Variant "@variant ${v.name}" on "${tpl.name}"`,
        `${tpl.name} ${v.name}`,
        vLoc
      );
      for (const sl of v.slots ?? []) {
        inspectStatements(
          sl.statements,
          `Slot "@slot ${sl.target}" in "@variant ${v.name}" on "${tpl.name}"`,
          sl.target,
          getAstLocation(sl) ?? vLoc
        );
      }
    }
    for (const st of tpl.states) {
      if (st.name === 'disabled') continue;
      const stLoc = getAstLocation(st) ?? tplLoc;
      inspectStatements(
        st.statements,
        `State "@state ${st.name}" on "${tpl.name}"`,
        `${tpl.name}:${st.name}`,
        stLoc
      );
      for (const sl of st.slots ?? []) {
        inspectStatements(
          sl.statements,
          `Slot "@slot ${sl.target}" in "@state ${st.name}" on "${tpl.name}"`,
          sl.target,
          getAstLocation(sl) ?? stLoc
        );
      }
    }
    for (const sl of tpl.slots) {
      const slLoc = getAstLocation(sl) ?? tplLoc;
      inspectStatements(
        sl.statements,
        `Slot "@slot ${sl.target}" on "${tpl.name}"`,
        sl.target,
        slLoc
      );
    }
  }

  for (const layered of ast.layeredCss) {
    const lLoc = getAstLocation(layered);
    if (lLoc?.file && matchesAllowFilePattern(lLoc.file, toggle.allowFiles)) continue;
    inspectStatements(
      layered.statements,
      `@layer sf.${layered.layer}`,
      `sf.${layered.layer}`,
      lLoc
    );
  }

  return diagnostics;
}

/**
 * Safely removes declared unused `$token: ...;` lines from `@theme` blocks in a `.sf.css` file.
 * Returns the updated source and the list of removed token names.
 */
export function removeUnusedThemeTokens(
  source: string,
  unusedTokenNames: ReadonlySet<string>
): { output: string; removed: string[] } {
  if (unusedTokenNames.size === 0) return { output: source, removed: [] };
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const outLines: string[] = [];
  const removed: string[] = [];

  let inTheme = false;
  let themeDepth = 0;
  for (const lineText of lines) {
    const trimmed = lineText.trim();
    if (!inTheme && /^@theme\b/.test(trimmed) && trimmed.includes('{')) {
      inTheme = true;
      themeDepth = 0;
      for (const ch of trimmed) {
        if (ch === '{') themeDepth++;
        else if (ch === '}') themeDepth--;
      }
      if (themeDepth <= 0) inTheme = false;
      outLines.push(lineText);
      continue;
    }
    if (inTheme) {
      const m = /^\s*\$([a-zA-Z_][a-zA-Z0-9_.-]*)\s*:[^;]*;\s*(?:\/\/.*)?$/.exec(lineText);
      if (m && unusedTokenNames.has(m[1])) {
        removed.push(m[1]);
        continue;
      }
      for (const ch of trimmed) {
        if (ch === '{') themeDepth++;
        else if (ch === '}') themeDepth--;
      }
      if (themeDepth <= 0) {
        inTheme = false;
      }
    }
    outLines.push(lineText);
  }

  return {
    output: removed.length > 0 ? outLines.join(eol) : source,
    removed,
  };
}

function isCssClassIdentStart(ch: string | undefined): boolean {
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

function extractClassesFromSelectorHeader(selector: string, out: Set<string>): void {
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

function suggestStarfallReplacementForClass(
  deadClass: string,
  templates: readonly string[],
  slots: readonly string[]
): string | undefined {
  const bareSlots = slots.map((s) => s.replace(/^@/, ''));
  const directTpl = suggestClosest(deadClass, templates);
  if (directTpl) return directTpl;

  const directSlot = suggestClosest(deadClass, bareSlots);
  if (directSlot) return `@${directSlot}`;

  // Word-suffix heuristic (e.g. `bookmarks-empty` -> `xl-panel-empty` or `@empty`, `modal-input` -> `ui-input`)
  const parts = deadClass
    .toLowerCase()
    .split(/[-_]/)
    .filter((p) => p.length >= 3);
  const lastPart = parts[parts.length - 1];
  if (lastPart) {
    const exactSlotMatch = bareSlots.find((s) => s.toLowerCase() === lastPart);
    const tplSuffixMatch = templates.find(
      (t) => t.toLowerCase().endsWith(`-${lastPart}`) || t.toLowerCase() === lastPart
    );
    if (tplSuffixMatch) return tplSuffixMatch;
    if (exactSlotMatch) return `@${exactSlotMatch}`;
  }
  return undefined;
}

function toCamelDatasetKey(attribute: string): string | null {
  if (!attribute.startsWith('data-')) return null;
  const rest = attribute.slice('data-'.length);
  return rest.replace(/-([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function nearbyWindowSetsDataSf(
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

function matchesClassIgnore(
  cls: string,
  ignorePrefixes: readonly string[],
  ignoreClasses: readonly string[]
): boolean {
  for (const rawPref of ignorePrefixes) {
    const pref = rawPref.endsWith('*') ? rawPref.slice(0, -1) : rawPref;
    if (pref && cls.startsWith(pref)) return true;
  }
  for (const pat of ignoreClasses) {
    if (cls === pat || (pat.includes('*') && matchSimpleGlob(cls, pat))) {
      return true;
    }
  }
  return false;
}

/**
 * Scans HTML/TS/JS/JSX/TSX/Vue/Svelte/Twig source code for static CSS class literals
 * (`class="..."`, `className="..."`, `.className = "..."`, `.classList.add("...")`,
 * `.setAttribute("class", "...")`) on elements lacking `data-sf`, flagging classes with
 * no matching selector in compiled CSS (`SF_DEAD_CLASS`) and suggesting the closest Starfall template/slot.
 */
export function lintDeadClasses(
  content: string,
  file: string,
  attribute: string,
  definedClasses: ReadonlySet<string>,
  domQueryClasses: ReadonlySet<string>,
  candidates: { templates: readonly string[]; slots: readonly string[] },
  rule: boolean | StarfallNoDeadClassesRule
): StarfallDiagnostic[] {
  if (!rule) return [];
  const cfg: StarfallNoDeadClassesRule = rule === true ? { enabled: true } : rule;
  if (cfg.enabled === false) return [];
  if (matchesAllowFilePattern(file, cfg.allowFiles)) return [];

  const ignorePrefixes = cfg.ignorePrefixes ?? [];
  const ignoreClasses = cfg.ignoreClasses ?? [];
  const useDomHooks = cfg.ignoreDomQueryHooks !== false;

  const norm = content.replace(/\r\n?/g, '\n');
  const scanSrc = maskCommentsPreservingOffsets(norm);
  const diagnostics: StarfallDiagnostic[] = [];
  const seenKey = new Set<string>();

  const checkClassList = (rawList: string, literalOffset: number) => {
    if (!rawList || rawList.includes('{') || rawList.includes('${') || rawList.includes('<%')) {
      return;
    }
    let cursor = 0;
    while (cursor < rawList.length) {
      while (cursor < rawList.length && /\s/.test(rawList[cursor])) cursor++;
      if (cursor >= rawList.length) break;
      const tokStart = cursor;
      while (cursor < rawList.length && !/\s/.test(rawList[cursor])) cursor++;
      const cls = rawList.slice(tokStart, cursor);
      if (!/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls)) continue;
      if (definedClasses.has(cls)) continue;
      if (useDomHooks && domQueryClasses.has(cls)) continue;
      if (matchesClassIgnore(cls, ignorePrefixes, ignoreClasses)) continue;

      const pos = getLineColAtOffset(norm, literalOffset + tokStart);
      const dedupe = `${pos.line}:${pos.column}:${cls}`;
      if (seenKey.has(dedupe)) continue;
      seenKey.add(dedupe);

      const suggestion = suggestStarfallReplacementForClass(
        cls,
        candidates.templates,
        candidates.slots
      );
      diagnostics.push({
        level: 'warning',
        code: 'SF_DEAD_CLASS',
        token: cls,
        suggestion,
        file,
        line: pos.line,
        column: pos.column,
        message: `Unmatched CSS class "${cls}" has no matching rule in compiled CSS and element has no "${attribute}" attribute.${suggestion ? ` Did you mean data-sf="${suggestion}"?` : ''}`,
      });
    }
  };

  // 1. Scan HTML/JSX element opening tags carrying `class=` or `className=` without `data-sf=`
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasAttrRe = new RegExp(`(?:^|\\s)${escapedAttr}\\s*=`);
  let i = 0;
  while (i < scanSrc.length) {
    const openIdx = scanSrc.indexOf('<', i);
    if (openIdx === -1) break;
    const nextCh = scanSrc[openIdx + 1];
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }
    let j = openIdx + 2;
    let q: '"' | "'" | null = null;
    while (j < scanSrc.length) {
      const ch = scanSrc[j];
      if (q) {
        if (ch === q && !isEscapedAt(scanSrc, j)) q = null;
      } else if (ch === '"' || ch === "'") {
        q = ch;
      } else if (ch === '>') {
        break;
      }
      j++;
    }
    if (j >= scanSrc.length) break;

    const tagText = scanSrc.slice(openIdx, j + 1);
    if (
      (tagText.includes('class=') || tagText.includes('className=')) &&
      !hasAttrRe.test(tagText)
    ) {
      const attrClassRe = /(?:^|\s)(?:class|className)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let am: RegExpExecArray | null;
      while ((am = attrClassRe.exec(tagText)) !== null) {
        const val = am[1] ?? am[2] ?? '';
        const quoteChar = am[1] !== undefined ? '"' : "'";
        const valStart = openIdx + am.index + am[0].indexOf(quoteChar) + 1;
        checkClassList(val, valStart);
      }
    }
    i = j + 1;
  }

  // 2. Scan JS/TS `.className = "..."`, `.classList.add(...)`, `.classList.toggle(...)`, `.setAttribute("class", "...")`
  const classNameAssignRe =
    /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.className\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let jm: RegExpExecArray | null;
  while ((jm = classNameAssignRe.exec(scanSrc)) !== null) {
    const varName = jm[1];
    if (nearbyWindowSetsDataSf(scanSrc, jm.index, varName, attribute)) continue;
    const val = jm[2] ?? jm[3] ?? '';
    const quoteChar = jm[2] !== undefined ? '"' : "'";
    const valStart = jm.index + jm[0].indexOf(quoteChar) + 1;
    checkClassList(val, valStart);
  }

  const classListAddRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.classList\.add\s*\(([^)\n]{1,240})\)/g;
  while ((jm = classListAddRe.exec(scanSrc)) !== null) {
    const varName = jm[1];
    if (nearbyWindowSetsDataSf(scanSrc, jm.index, varName, attribute)) continue;
    const argsStr = jm[2];
    const argsStart = jm.index + jm[0].indexOf('(') + 1;
    const strLitRe = /"([^"]*)"|'([^']*)'/g;
    let sm: RegExpExecArray | null;
    while ((sm = strLitRe.exec(argsStr)) !== null) {
      const val = sm[1] ?? sm[2] ?? '';
      checkClassList(val, argsStart + sm.index + 1);
    }
  }

  const classListToggleRe =
    /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.classList\.toggle\s*\(\s*(?:"([^"]*)"|'([^']*)')/g;
  while ((jm = classListToggleRe.exec(scanSrc)) !== null) {
    const varName = jm[1];
    if (nearbyWindowSetsDataSf(scanSrc, jm.index, varName, attribute)) continue;
    const val = jm[2] ?? jm[3] ?? '';
    const quoteChar = jm[2] !== undefined ? '"' : "'";
    const valStart = jm.index + jm[0].indexOf(quoteChar) + 1;
    checkClassList(val, valStart);
  }

  const setClassAttrRe =
    /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.setAttribute\s*\(\s*['"]class['"]\s*,\s*(?:"([^"]*)"|'([^']*)')\s*\)/g;
  while ((jm = setClassAttrRe.exec(scanSrc)) !== null) {
    const varName = jm[1];
    if (nearbyWindowSetsDataSf(scanSrc, jm.index, varName, attribute)) continue;
    const val = jm[2] ?? jm[3] ?? '';
    const commaIdx = jm[0].indexOf(',');
    const quoteChar = jm[2] !== undefined ? '"' : "'";
    const valStart = jm.index + jm[0].indexOf(quoteChar, commaIdx) + 1;
    checkClassList(val, valStart);
  }

  return diagnostics;
}

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const CHECKABLE_SIBLING_TAGS = new Set([
  'div',
  'span',
  'p',
  'section',
  'article',
  'li',
  'header',
  'footer',
  'button',
  'aside',
]);

interface ParsedMarkupElement {
  tagName: string;
  offset: number;
  endOffset: number;
  dataSfTokens: string[];
  hasDataSf: boolean;
  slotAttr?: string;
  innerHasDynamicExpr: boolean;
  children: ParsedMarkupElement[];
}

function parseMarkupElementTree(norm: string, attribute: string): ParsedMarkupElement[] {
  const roots: ParsedMarkupElement[] = [];
  const stack: ParsedMarkupElement[] = [];
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attrValRe = new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const slotAttrRe = /(?:^|\s)data-sf-slot\s*=\s*(?:"([^"]*)"|'([^']*)')/;

  let i = 0;
  while (i < norm.length) {
    const openIdx = norm.indexOf('<', i);
    if (openIdx === -1) {
      const tail = norm.slice(i);
      if (stack.length > 0 && (tail.includes('{') || tail.includes('<%') || tail.includes('@if'))) {
        stack[stack.length - 1].innerHasDynamicExpr = true;
      }
      break;
    }

    if (stack.length > 0 && openIdx > i) {
      const textBetween = norm.slice(i, openIdx);
      if (textBetween.includes('{') || textBetween.includes('<%') || textBetween.includes('@if')) {
        stack[stack.length - 1].innerHasDynamicExpr = true;
      }
    }

    // Skip HTML comments (`<` + `!--`) without using a raw literal in regex
    if (norm[openIdx + 1] === '!' && norm[openIdx + 2] === '-' && norm[openIdx + 3] === '-') {
      const closeComment = norm.indexOf('-->', openIdx + 4);
      i = closeComment === -1 ? norm.length : closeComment + 3;
      continue;
    }

    // Closing tag `</tagName>`
    if (norm[openIdx + 1] === '/') {
      const closeGt = norm.indexOf('>', openIdx + 2);
      if (closeGt === -1) break;
      const closeName = norm
        .slice(openIdx + 2, closeGt)
        .trim()
        .toLowerCase();
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].tagName === closeName) {
          stack[k].endOffset = closeGt + 1;
          stack.length = k;
          break;
        }
      }
      i = closeGt + 1;
      continue;
    }

    const nextCh = norm[openIdx + 1];
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }

    // Read full opening tag respecting quotes
    let j = openIdx + 2;
    let q: '"' | "'" | null = null;
    while (j < norm.length) {
      const ch = norm[j];
      if (q) {
        if (ch === q && !isEscapedAt(norm, j)) q = null;
      } else if (ch === '"' || ch === "'") {
        q = ch;
      } else if (ch === '>') {
        break;
      }
      j++;
    }
    if (j >= norm.length) break;

    const tagText = norm.slice(openIdx, j + 1);
    const nameMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(tagText);
    if (!nameMatch) {
      i = j + 1;
      continue;
    }

    const tagName = nameMatch[1].toLowerCase();
    const selfClosing = tagText.endsWith('/>') || VOID_HTML_TAGS.has(tagName);
    const sfMatch = attrValRe.exec(tagText);
    const rawSf = sfMatch ? (sfMatch[1] ?? sfMatch[2] ?? '') : '';
    const hasDataSf =
      Boolean(sfMatch) || new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*\\{`).test(tagText);
    const dataSfTokens = rawSf
      ? tokenizeAttributeValue(rawSf).flatMap((t) => expandGroupedTokens(t))
      : [];
    const slotMatch = slotAttrRe.exec(tagText);
    const slotAttr = slotMatch ? (slotMatch[1] ?? slotMatch[2]) : undefined;

    const node: ParsedMarkupElement = {
      tagName,
      offset: openIdx,
      endOffset: j + 1,
      dataSfTokens,
      hasDataSf,
      slotAttr,
      innerHasDynamicExpr: false,
      children: [],
    };

    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      roots.push(node);
    }

    if (!selfClosing) {
      stack.push(node);
    }

    i = j + 1;
  }

  return roots;
}

/**
 * Validates `@slot required` and `@contains required` container contracts in static HTML/JSX
 * markup (and optionally flags unstyled raw sibling elements inside slotted containers),
 * reporting exact `file:line:col` diagnostics.
 */
export function lintTemplateSlotContracts(
  content: string,
  file: string,
  attribute: string,
  schema: readonly TemplateSchemaEntry[],
  rule?: boolean | StarfallSlotContractsRule
): StarfallDiagnostic[] {
  const cfg: StarfallSlotContractsRule =
    rule === undefined || rule === false
      ? { enabled: false, warnUnstyledSiblings: false }
      : rule === true
        ? { enabled: true, warnUnstyledSiblings: false }
        : { enabled: rule.enabled !== false, ...rule };

  if (matchesAllowFilePattern(file, cfg.allowFiles)) return [];

  const templateMap = new Map<string, TemplateSchemaEntry>();
  let anyRequiredContracts = false;
  for (const entry of schema) {
    templateMap.set(entry.name, entry);
    if (entry.children?.some((c) => c.required)) {
      anyRequiredContracts = true;
    }
  }

  if (!anyRequiredContracts && !cfg.enabled) {
    return [];
  }

  const norm = content.replace(/\r\n?/g, '\n');
  const roots = parseMarkupElementTree(norm, attribute);
  const diagnostics: StarfallDiagnostic[] = [];

  const hasSubtreeTarget = (
    parent: ParsedMarkupElement,
    ownerTemplate: string,
    target: string,
    kind: 'template' | 'slot'
  ): boolean => {
    const bareSlot = target.replace(/^@/, '');
    const walk = (children: ParsedMarkupElement[]): boolean => {
      for (const child of children) {
        if (kind === 'slot') {
          if (
            child.dataSfTokens.includes(`@${bareSlot}`) ||
            child.slotAttr === bareSlot ||
            child.tagName === bareSlot
          ) {
            return true;
          }
        } else {
          if (
            child.dataSfTokens.some((t) => {
              const base = t.includes('(') ? t.slice(0, t.indexOf('(')) : t;
              return base === target;
            })
          ) {
            return true;
          }
        }
        // Respect donut `@scope`: stop descending into nested instances of the same template
        const isNestedSameOwner = child.dataSfTokens.some((t) => {
          const base = t.includes('(') ? t.slice(0, t.indexOf('(')) : t;
          return base === ownerTemplate;
        });
        if (!isNestedSameOwner && walk(child.children)) {
          return true;
        }
      }
      return false;
    };
    return walk(parent.children);
  };

  const inspectNode = (el: ParsedMarkupElement) => {
    for (const tok of el.dataSfTokens) {
      const baseName = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
      const entry = templateMap.get(baseName);
      if (!entry) continue;

      const requiredChildren = (entry.children ?? []).filter((c) => c.required);
      if (requiredChildren.length > 0 && !el.innerHasDynamicExpr) {
        for (const req of requiredChildren) {
          if (!hasSubtreeTarget(el, entry.name, req.target, req.kind)) {
            const pos = getLineColAtOffset(norm, el.offset);
            diagnostics.push({
              level: 'warning',
              code: 'SF_MISSING_REQUIRED_SLOT',
              token: req.target,
              suggestion: `${attribute}="${req.target}"`,
              file,
              line: pos.line,
              column: pos.column,
              message: `Template "${entry.name}" requires child ${req.kind === 'slot' ? `slot "${req.target}"` : `template "${req.target}"`}, which is missing inside <${el.tagName}>.`,
            });
          }
        }
      }

      if (cfg.enabled && cfg.warnUnstyledSiblings && entry.slots.length > 0) {
        const declaredSlotSet = new Set(entry.slots);
        const declaredBareSlots = new Set(entry.slots.map((s) => s.replace(/^@/, '')));
        const hasSlottedDirectChild = el.children.some(
          (ch) =>
            ch.dataSfTokens.some((t) => declaredSlotSet.has(t)) ||
            Boolean(ch.slotAttr && declaredBareSlots.has(ch.slotAttr))
        );
        if (hasSlottedDirectChild) {
          for (const ch of el.children) {
            if (
              !ch.hasDataSf &&
              !ch.slotAttr &&
              CHECKABLE_SIBLING_TAGS.has(ch.tagName) &&
              !declaredBareSlots.has(ch.tagName)
            ) {
              const pos = getLineColAtOffset(norm, ch.offset);
              diagnostics.push({
                level: 'warning',
                code: 'SF_UNSTYLED_SLOT_SIBLING',
                token: `<${ch.tagName}>`,
                suggestion: `${attribute}="${entry.slots[0]}"`,
                file,
                line: pos.line,
                column: pos.column,
                message: `Raw <${ch.tagName}> sibling inside slotted template "${entry.name}" has no "${attribute}" attribute. Apply one of its declared slots (${entry.slots.join(', ')}) or a Starfall template.`,
              });
            }
          }
        }
      }
    }

    for (const child of el.children) {
      inspectNode(child);
    }
  };

  for (const root of roots) {
    inspectNode(root);
  }

  return diagnostics;
}

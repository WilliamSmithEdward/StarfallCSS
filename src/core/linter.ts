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

export interface StarfallLintConfig {
  /** Disallow raw `var(--prefix-*)` custom properties outside allowlisted token files. */
  forbidVarPrefixes?: string[] | StarfallForbidVarPrefixesRule;
  /** Flag `!important` declarations and `| important` pipe filters. */
  noImportant?: boolean | StarfallLintRuleToggle;
  /** Flag hardcoded hex, `rgb()`, `rgba()`, `hsl()`, and `hsla()` colors outside `@theme` blocks and allowlisted files. */
  noRawColors?: boolean | StarfallLintRuleToggle;
  /** Optional per-file maximum line count ceiling for `.sf.css` / `.sf` modules. */
  maxFileLines?: number | StarfallMaxFileLinesRule;
  /** Flag physical directional CSS properties (`margin-left`, `padding-right`, `left`, `right`, `text-align: left/right`) inside templates unless inside `@rtl`/`@ltr` or allowlisted files. */
  preferLogicalProperties?: boolean | StarfallLintRuleToggle;
  /** Flag HTML/JSX/TSX elements carrying both `data-sf="..."` and a forbidden unlayered third-party class (e.g. `["codicon"]`). */
  forbidClassesOnDataSf?: string[] | StarfallForbidClassesRule;
  /** Flag static CSS class literals with no matching rule in compiled CSS when the element carries no `data-sf` attribute. */
  noDeadClasses?: boolean | StarfallNoDeadClassesRule;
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
  /** Flag verbose `color-mix(in srgb|oklab, $color.<token> N%, transparent)` expressions and suggest `$color.<token> | alpha(N%)` (`#117`). */
  preferAlphaPipe?: boolean | StarfallLintRuleToggle;
  /** Flag inline `style="..."` HTML/JSX attributes and imperative `.style.*` mutations for strict-CSP compliance (`#118`). */
  noInlineStyles?: boolean | StarfallLintRuleToggle;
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
  const checkLogical =
    logicalToggle.enabled && !matchesAllowFilePattern(file, logicalToggle.allowFiles);

  const zIndexToggle = normalizeToggle(lint.noRawZIndex);
  const checkRawZIndex =
    zIndexToggle.enabled && !matchesAllowFilePattern(file, zIndexToggle.allowFiles);

  const alphaPipeToggle = normalizeToggle(lint.preferAlphaPipe);
  const checkAlphaPipe =
    alphaPipeToggle.enabled && !matchesAllowFilePattern(file, alphaPipeToggle.allowFiles);

  if (
    !checkVars &&
    !checkImportant &&
    !checkRawColors &&
    !checkLogical &&
    !checkRawZIndex &&
    !checkAlphaPipe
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

    // Check preferAlphaPipe (`color-mix(in srgb|oklab, $color.<token> <N>%, transparent)` -> `$color.<token> | alpha(<N>%)`)
    if (checkAlphaPipe && prop) {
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
          const simplified = simplifyColorMixAlphaExpr(fullCall);
          if (simplified) {
            const pos = getOffsetPos(valueStartOffset + cmIdx);
            diagnostics.push({
              level: 'warning',
              code: 'SF_PREFER_ALPHA_PIPE',
              token: fullCall,
              suggestion: simplified,
              file,
              line: pos.line,
              column: pos.column,
              message: `Simplify verbose "${fullCall}" to Starfall alpha pipe "${simplified}".`,
            });
          }
          cmIdx = lowerVal.indexOf('color-mix(', k);
        } else {
          break;
        }
      }
    }

    // Check preferLogicalProperties (inside @template / @macro, outside @rtl / @ltr blocks)
    if (checkLogical && inTemplateOrMacro() && !inDirectionalScope()) {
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
        isTemplateOrMacro:
          lowerHeader.startsWith('@template ') ||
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
    if (stmt.kind === 'declaration') {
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

function simplifyColorMixAlphaExpr(callText: string): string | null {
  const lower = callText.toLowerCase();
  if (!lower.startsWith('color-mix(') || !callText.endsWith(')')) return null;
  const inner = callText.slice('color-mix('.length, -1).trim();
  // Split top-level 3 comma-separated arguments: `<space>, <arg1>, <arg2>`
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

  const normalizeColorTokenRef = (rawColor: string): string | null => {
    if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(rawColor)) return rawColor;
    const varMatch = /^var\(\s*--sf-color-([a-zA-Z0-9_-]+)\s*\)$/.exec(rawColor);
    if (varMatch) return `$color.${varMatch[1]}`;
    return null;
  };

  const checkPair = (colorPart: string, transPart: string): string | null => {
    if (transPart.toLowerCase() !== 'transparent') return null;
    const m =
      /^(\$[a-zA-Z_][a-zA-Z0-9_.-]*|var\(\s*--sf-color-[a-zA-Z0-9_-]+\s*\))\s+(\d+(?:\.\d+)?)%$/.exec(
        colorPart
      );
    if (m) {
      const tok = normalizeColorTokenRef(m[1]);
      if (tok) return `${tok} | alpha(${m[2]}%)`;
    }
    const mRev =
      /^(\d+(?:\.\d+)?)%\s+(\$[a-zA-Z_][a-zA-Z0-9_.-]*|var\(\s*--sf-color-[a-zA-Z0-9_-]+\s*\))$/.exec(
        colorPart
      );
    if (mRev) {
      const tok = normalizeColorTokenRef(mRev[2]);
      if (tok) return `${tok} | alpha(${mRev[1]}%)`;
    }
    return null;
  };

  return checkPair(parts[1], parts[2]) ?? checkPair(parts[2], parts[1]);
}

/**
 * Safely rewrites verbose `color-mix(in srgb|oklab, $color.<token> <N>%, transparent)`
 * expressions into `$color.<token> | alpha(<N>%)` outside comments and strings (`#117`).
 */
export function rewriteColorMixAlphaToPipe(source: string): {
  output: string;
  replacedCount: number;
} {
  let out = '';
  let i = 0;
  let quote: '"' | "'" | null = null;
  let inLineComment = false;
  let inBlockComment = false;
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
        const simplified = simplifyColorMixAlphaExpr(callText);
        if (simplified) {
          out += simplified;
          replacedCount++;
          i = k;
          continue;
        }
      }
    }

    out += ch;
    i++;
  }

  return { output: replacedCount > 0 ? out : source, replacedCount };
}

/**
 * Strict-CSP lint rule (`lint.noInlineStyles`, `#118`): flags inline `style="..."` HTML/JSX
 * attributes and imperative `.style.<prop> = ...` / `.setAttribute('style', ...)` mutations
 * with exact `file:line:col` diagnostics.
 */
export function lintNoInlineStyles(
  content: string,
  file: string,
  rule: boolean | StarfallLintRuleToggle
): StarfallDiagnostic[] {
  const toggle = normalizeToggle(rule);
  if (!toggle.enabled || matchesAllowFilePattern(file, toggle.allowFiles)) return [];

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
    const styleMatch = /(?:^|\s)style\s*=\s*(?:"[^"]*"|'[^']*'|\{\{)/.exec(tagText);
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
    i = j + 1;
  }

  // 2. Imperative DOM `.style.<prop> = ...`, `.style.cssText = ...`, `.style.setProperty(...)`, `.setAttribute('style', ...)`
  const stylePropAssignRe =
    /\.style(?:\.[a-zA-Z_$][a-zA-Z0-9_$]*|\['[^']+'\]|\["[^"]+"\])\s*=(?!=)/g;
  let m: RegExpExecArray | null;
  while ((m = stylePropAssignRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
    diagnostics.push({
      level: 'warning',
      code: 'SF_NO_INLINE_STYLE',
      token: m[0].trim(),
      file,
      line: pos.line,
      column: pos.column,
      message: `Imperative inline style mutation "${m[0].trim()}" violates strict CSP. Toggle data-sf / data-* state attributes or use @for data-attribute scales instead.`,
    });
  }

  const styleSetPropRe = /\.style\.setProperty\s*\(/g;
  while ((m = styleSetPropRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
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

  const setAttrStyleRe = /\.setAttribute\s*\(\s*['"]style['"]\s*,/g;
  while ((m = setAttrStyleRe.exec(masked)) !== null) {
    const pos = getLineColAtOffset(norm, m.index);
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

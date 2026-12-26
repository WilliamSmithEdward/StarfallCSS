import { isEscapedAt } from '../filters.js';
import type { StarfallDiagnostic } from '../types.js';
import { simplifyColorMixToPipe } from './rewriters.js';
import {
  isHexDigitChar,
  isIdentChar,
  LOGICAL_PROPERTY_SUGGESTIONS,
  matchesAllowFilePattern,
  normalizeToggle,
  type BlockScopeFrame,
  type StarfallLintConfig,
} from './shared.js';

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

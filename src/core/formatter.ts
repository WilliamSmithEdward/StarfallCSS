import {
  expandCompactLines,
  extractCommentWords,
  hasUnclosedBlockComment,
  scanDelimiters,
  serializeAstForSafetyCheck,
} from './formatter/layout.js';
import {
  findTopLevelColon,
  formatBlockHeader,
  formatLineCommentText,
  formatSingleDeclaration,
  IGNORE_END_RE,
  IGNORE_NEXT_RE,
  IGNORE_START_RE,
  isDeclarationColon,
  normalizeValueText,
  splitLineComment,
} from './formatter/normalize.js';

export interface StarfallFormatOptions {
  /** Number of spaces per indentation level. Defaults to 2. */
  indentSize?: number;
  /** Output line ending style. Defaults to 'lf'. */
  lineEnding?: 'lf' | 'crlf';
  /** Maximum consecutive blank lines preserved inside blocks. Defaults to 1. */
  maxConsecutiveBlankLines?: number;
  /** Lowercase hex color literals outside strings and comments. Defaults to true. */
  lowercaseHex?: boolean;
  /** Re-parse input and output to guarantee AST and comment equivalence. Defaults to true. */
  verifySafety?: boolean;
}

export interface StarfallFormatResult {
  output: string;
  changed: boolean;
  verified: boolean;
}

export class StarfallFormatSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StarfallFormatSafetyError';
  }
}

/**
 * Formats a StarfallCSS `.sf.css` / `.sf` source file into a canonical, readable layout
 * and verifies AST and comment equivalence before returning.
 */
export function formatStarfall(
  source: string,
  options: StarfallFormatOptions = {}
): StarfallFormatResult {
  const indentSize = Math.max(1, Math.min(8, options.indentSize ?? 2));
  const lineEnding = options.lineEnding ?? 'lf';
  const maxBlank = Math.max(0, options.maxConsecutiveBlankLines ?? 1);
  const lowercaseHex = options.lowercaseHex ?? true;
  const verifySafety = options.verifySafety ?? true;
  const eol = lineEnding === 'crlf' ? '\r\n' : '\n';

  const normalizedInput = source.replace(/\r\n?/g, '\n');
  if (normalizedInput.trim().length === 0) {
    return {
      output: '',
      changed: source !== '',
      verified: true,
    };
  }

  const rawLines = expandCompactLines(normalizedInput.split('\n'));
  const formattedLines: string[] = [];

  let braceDepth = 0;
  let parenDepth = 0;
  let inContinuationDecl = false;
  let inIgnoreRegion = false;
  let ignoreNextBlockDepth: number | null = null;
  let ignoreNextPending = false;
  let inMultilineBlockComment = false;
  let prevKind: 'none' | 'blank' | 'open' | 'close' | 'import' | 'decl' | 'comment' = 'none';
  let consecutiveBlanks = 0;

  const indentStr = (level: number) => ' '.repeat(Math.max(0, level) * indentSize);

  const pushBlankIfAllowed = () => {
    if (formattedLines.length === 0) return;
    if (prevKind === 'open') return;
    if (consecutiveBlanks >= maxBlank) return;
    formattedLines.push('');
    prevKind = 'blank';
    consecutiveBlanks++;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    // Handle multi-line block comments /* ... */
    if (inMultilineBlockComment) {
      const stripped = rawLine.trimEnd();
      if (stripped.trim().startsWith('*')) {
        formattedLines.push(`${indentStr(braceDepth)} ${stripped.trim()}`);
      } else if (stripped.trim().length === 0) {
        formattedLines.push('');
      } else {
        formattedLines.push(`${indentStr(braceDepth)}${stripped.trim()}`);
      }
      if (stripped.includes('*/')) {
        inMultilineBlockComment = false;
        prevKind = 'comment';
        consecutiveBlanks = 0;
      }
      continue;
    }

    // Handle suppression regions verbatim
    if (IGNORE_START_RE.test(trimmed)) {
      inIgnoreRegion = true;
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }
    if (IGNORE_END_RE.test(trimmed)) {
      inIgnoreRegion = false;
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }
    if (inIgnoreRegion) {
      const delim = scanDelimiters(splitLineComment(rawLine).code);
      braceDepth = Math.max(0, braceDepth + delim.braceDelta);
      parenDepth = Math.max(0, parenDepth + delim.parenDelta);
      formattedLines.push(rawLine.trimEnd());
      prevKind = trimmed.length === 0 ? 'blank' : 'decl';
      consecutiveBlanks = trimmed.length === 0 ? consecutiveBlanks + 1 : 0;
      continue;
    }
    if (IGNORE_NEXT_RE.test(trimmed)) {
      ignoreNextPending = true;
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }
    if (ignoreNextPending || ignoreNextBlockDepth !== null) {
      const delim = scanDelimiters(splitLineComment(rawLine).code);
      const depthBefore = braceDepth;
      braceDepth = Math.max(0, braceDepth + delim.braceDelta);
      parenDepth = Math.max(0, parenDepth + delim.parenDelta);
      formattedLines.push(rawLine.trimEnd());
      if (ignoreNextPending && trimmed.length > 0 && !trimmed.startsWith('//')) {
        ignoreNextPending = false;
        if (delim.braceDelta > 0) {
          ignoreNextBlockDepth = depthBefore;
        }
      } else if (ignoreNextBlockDepth !== null && braceDepth <= ignoreNextBlockDepth) {
        ignoreNextBlockDepth = null;
      }
      prevKind = trimmed.length === 0 ? 'blank' : 'decl';
      consecutiveBlanks = trimmed.length === 0 ? consecutiveBlanks + 1 : 0;
      continue;
    }

    // Blank line
    if (trimmed.length === 0) {
      pushBlankIfAllowed();
      continue;
    }

    // Pure line comment
    if (trimmed.startsWith('//')) {
      // Ensure a blank line after a closing brace before a comment introducing the next block
      if (prevKind === 'close' && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      formattedLines.push(`${indentStr(braceDepth)}${formatLineCommentText(trimmed)}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }

    // Pure block comment line(s)
    if (trimmed.startsWith('/*')) {
      if (prevKind === 'close' && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      formattedLines.push(`${indentStr(braceDepth)}${trimmed}`);
      if (!trimmed.includes('*/')) {
        inMultilineBlockComment = true;
      }
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }

    const { code, comment } = splitLineComment(rawLine);
    if (hasUnclosedBlockComment(code)) {
      inMultilineBlockComment = true;
      formattedLines.push(`${indentStr(braceDepth)}${rawLine.trim()}`);
      prevKind = 'comment';
      consecutiveBlanks = 0;
      continue;
    }

    const codeTrimmed = code.trim();
    const delim = scanDelimiters(codeTrimmed);
    const formattedComment = comment ? ` ${formatLineCommentText(comment)}` : '';

    // Closing brace line
    if (delim.leadingCloseBraces > 0 && codeTrimmed === '}') {
      // Remove any trailing blank lines directly before `}`
      while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
        formattedLines.pop();
      }
      braceDepth = Math.max(0, braceDepth - 1);
      parenDepth = 0;
      inContinuationDecl = false;
      formattedLines.push(`${indentStr(braceDepth)}}${formattedComment}`);
      prevKind = 'close';
      consecutiveBlanks = 0;
      continue;
    }

    // Empty single-line block: `@template foo extends bar {}`
    if (delim.isEmptyBlockLine) {
      if ((prevKind === 'close' || prevKind === 'import') && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      const openIdx = codeTrimmed.lastIndexOf('{');
      const header = formatBlockHeader(codeTrimmed.slice(0, openIdx), lowercaseHex);
      formattedLines.push(`${indentStr(braceDepth)}${header} {}${formattedComment}`);
      prevKind = 'close';
      consecutiveBlanks = 0;
      continue;
    }

    // Opening block header: `@template card {`, `@block surface {`, `&:hover {`
    if (delim.endsWithOpenBrace && delim.braceDelta > 0) {
      if ((prevKind === 'close' || prevKind === 'import') && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      const header = formatBlockHeader(codeTrimmed.slice(0, -1), lowercaseHex);
      const lineIndent = Math.max(0, braceDepth - delim.leadingCloseBraces);
      formattedLines.push(`${indentStr(lineIndent)}${header} {${formattedComment}`);
      braceDepth = Math.max(0, braceDepth + delim.braceDelta);
      parenDepth = 0;
      inContinuationDecl = false;
      prevKind = 'open';
      consecutiveBlanks = 0;
      continue;
    }

    // Multi-line continuation inside an open declaration or parenthesized expression
    if (inContinuationDecl || parenDepth > 0) {
      const effectiveParen = Math.max(0, parenDepth - delim.leadingCloseParens);
      const extraIndent =
        inContinuationDecl && parenDepth === 0 ? 1 : effectiveParen + (inContinuationDecl ? 1 : 0);
      const formattedChunk = normalizeValueText(codeTrimmed, lowercaseHex);
      formattedLines.push(
        `${indentStr(braceDepth + extraIndent)}${formattedChunk}${formattedComment}`
      );
      parenDepth = Math.max(0, parenDepth + delim.parenDelta);
      if (codeTrimmed.endsWith(';') && parenDepth === 0) {
        inContinuationDecl = false;
      }
      prevKind = 'decl';
      consecutiveBlanks = 0;
      continue;
    }

    // Multi-line selector list continuation (e.g. `&:hover,`, `0%,`, `[data-sf~="x"] ::-webkit-scrollbar-track,`) before `{`
    if (
      codeTrimmed.endsWith(',') &&
      !codeTrimmed.startsWith('@') &&
      !isDeclarationColon(codeTrimmed, findTopLevelColon(codeTrimmed))
    ) {
      if (prevKind === 'close' && maxBlank > 0) {
        pushBlankIfAllowed();
      }
      formattedLines.push(
        `${indentStr(braceDepth)}${normalizeValueText(codeTrimmed, lowercaseHex)}${formattedComment}`
      );
      prevKind = 'decl';
      consecutiveBlanks = 0;
      continue;
    }

    // Standard declaration or directive
    const isImport = /^@import\b/.test(codeTrimmed);
    if (isImport && prevKind === 'close' && maxBlank > 0) {
      pushBlankIfAllowed();
    } else if (!isImport && prevKind === 'import' && maxBlank > 0) {
      pushBlankIfAllowed();
    } else if (!isImport && prevKind === 'close' && maxBlank > 0) {
      pushBlankIfAllowed();
    }

    const formattedDecl = formatSingleDeclaration(codeTrimmed, lowercaseHex);
    formattedLines.push(`${indentStr(braceDepth)}${formattedDecl}${formattedComment}`);

    // Detect if this declaration continues onto the next line (no trailing `;` and not a selector)
    parenDepth = Math.max(0, parenDepth + delim.parenDelta);
    if (
      !codeTrimmed.endsWith(';') &&
      (parenDepth > 0 || codeTrimmed.endsWith(':') || codeTrimmed.endsWith(','))
    ) {
      inContinuationDecl = true;
    } else if (codeTrimmed.endsWith(';') && parenDepth === 0) {
      inContinuationDecl = false;
    }

    prevKind = isImport ? 'import' : 'decl';
    consecutiveBlanks = 0;
  }

  // Trim leading/trailing blank lines
  while (formattedLines.length > 0 && formattedLines[0] === '') {
    formattedLines.shift();
  }
  while (formattedLines.length > 0 && formattedLines[formattedLines.length - 1] === '') {
    formattedLines.pop();
  }

  // Normalize vendor-prefixed properties immediately before standard counterparts (#146)
  normalizeVendorPrefixLinesInPlace(formattedLines);

  const output = formattedLines.length > 0 ? `${formattedLines.join(eol)}${eol}` : '';

  if (verifySafety) {
    const beforeComments = extractCommentWords(normalizedInput);
    const afterComments = extractCommentWords(output);
    if (
      beforeComments.length !== afterComments.length ||
      beforeComments.some((w, idx) => w !== afterComments[idx])
    ) {
      throw new StarfallFormatSafetyError(
        'Formatter safety check failed: comment text changed during formatting.'
      );
    }

    const beforeAst = serializeAstForSafetyCheck(normalizedInput, lowercaseHex);
    const afterAst = serializeAstForSafetyCheck(output, lowercaseHex);
    if (beforeAst !== afterAst) {
      throw new StarfallFormatSafetyError(
        'Formatter safety check failed: formatted output changed the Starfall AST.'
      );
    }
  }

  return {
    output,
    changed: output !== source,
    verified: verifySafety,
  };
}

const VENDOR_PREFIX_BEFORE_STD = new Map<string, string>([
  ['backdrop-filter', '-webkit-backdrop-filter'],
  ['background-clip', '-webkit-background-clip'],
  ['appearance', '-webkit-appearance'],
  ['user-select', '-webkit-user-select'],
  ['mask-image', '-webkit-mask-image'],
]);

function extractSingleLineDeclProp(line: string): { indent: number; prop: string } | null {
  const { code } = splitLineComment(line);
  const trimmed = code.trim();
  if (!trimmed || !trimmed.endsWith(';') || trimmed.startsWith('@') || trimmed.includes('{')) {
    return null;
  }
  const colonIdx = findTopLevelColon(trimmed);
  if (!isDeclarationColon(trimmed, colonIdx)) return null;
  const indent = line.length - line.trimStart().length;
  return { indent, prop: trimmed.slice(0, colonIdx).trim().toLowerCase() };
}

function normalizeVendorPrefixLinesInPlace(lines: string[]): void {
  let inIgnore = false;
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (IGNORE_START_RE.test(trimmed)) {
      inIgnore = true;
      i++;
      continue;
    }
    if (IGNORE_END_RE.test(trimmed)) {
      inIgnore = false;
      i++;
      continue;
    }
    if (IGNORE_NEXT_RE.test(trimmed)) {
      i += 2;
      continue;
    }
    if (inIgnore) {
      i++;
      continue;
    }

    const cur = extractSingleLineDeclProp(lines[i]);
    if (!cur) {
      i++;
      continue;
    }
    const prefixed = VENDOR_PREFIX_BEFORE_STD.get(cur.prop);
    if (!prefixed) {
      i++;
      continue;
    }

    // Search forward within the same block & indentation run for the vendor-prefixed twin
    let twinIdx = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const jt = lines[j].trim();
      if (!jt) continue;
      if (
        IGNORE_START_RE.test(jt) ||
        IGNORE_NEXT_RE.test(jt) ||
        jt.startsWith('//') ||
        jt.startsWith('/*')
      ) {
        break;
      }
      if (jt.includes('{') || jt.includes('}')) break;
      const cand = extractSingleLineDeclProp(lines[j]);
      if (!cand || cand.indent !== cur.indent) break;
      if (cand.prop === prefixed) {
        twinIdx = j;
        break;
      }
    }

    if (twinIdx > i) {
      const [twinLine] = lines.splice(twinIdx, 1);
      lines.splice(i, 0, twinLine);
      i += 2;
      continue;
    }
    i++;
  }
}

/**
 * Produces a concise unified diff between `before` and `after` for `--diff` output.
 */
export function formatUnifiedDiff(filePath: string, before: string, after: string): string {
  if (before === after) return '';
  const oldLines = before.replace(/\r\n?/g, '\n').split('\n');
  const newLines = after.replace(/\r\n?/g, '\n').split('\n');

  const lines: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const maxLen = Math.max(oldLines.length, newLines.length);
  let i = 0;

  while (i < maxLen) {
    if (oldLines[i] === newLines[i]) {
      i++;
      continue;
    }
    const start = Math.max(0, i - 2);
    let end = i;
    while (end < maxLen && oldLines[end] !== newLines[end]) {
      end++;
    }
    const ctxEnd = Math.min(maxLen, end + 2);
    lines.push(`@@ -${start + 1},${ctxEnd - start} +${start + 1},${ctxEnd - start} @@`);
    for (let k = start; k < ctxEnd; k++) {
      if (oldLines[k] === newLines[k]) {
        if (oldLines[k] !== undefined) lines.push(` ${oldLines[k]}`);
      } else {
        if (oldLines[k] !== undefined) lines.push(`-${oldLines[k]}`);
        if (newLines[k] !== undefined) lines.push(`+${newLines[k]}`);
      }
    }
    i = ctxEnd;
  }

  return `${lines.join('\n')}\n`;
}

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  forEachPlainAttrMatch,
  getAttrRegexBundle,
  isPrecededByCaseKeyword,
  readBalancedSlice,
  readJsAssignmentExpr,
} from '../core/extractor/js-scan.js';
import { TWIG_SF_MACRO_CALL_RE } from '../core/extractor/twig.js';

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export interface LspDiagnostic {
  range: LspRange;
  severity: 1 | 2 | 3 | 4;
  code?: string;
  source: 'starfallcss';
  message: string;
}

export interface LspCompletionItem {
  label: string;
  kind: number;
  detail?: string;
  documentation?: string;
}

export interface LspHover {
  contents: {
    kind: 'markdown';
    value: string;
  };
  range?: LspRange;
}

export interface LspTextEdit {
  range: LspRange;
  newText: string;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface JsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: unknown;
}

export const LSP_DIRECTIVES: Array<{ label: string; detail: string }> = [
  { label: '@theme', detail: 'Declare Starfall theme tokens' },
  { label: '@theme bridge', detail: 'Declare single-source runtime bridge tokens (light + dark)' },
  { label: '@theme dark', detail: 'Declare dark-mode theme token overrides' },
  { label: '@theme light', detail: 'Declare light-mode theme token overrides' },
  {
    label: '@theme density:compact',
    detail: 'Declare density-scoped token overrides ([data-density="compact"])',
  },
  { label: '@template', detail: 'Declare a reusable @template component' },
  {
    label: '@abstract template',
    detail:
      'Declare a zero-emission abstract base template with virtual defaults and @abstract hooks',
  },
  {
    label: '@abstract',
    detail:
      'Declare a pure abstract @block, @slot, @variant, or @state hook inside @abstract template',
  },
  {
    label: '@interface',
    detail: 'Declare a zero-emission compile-time @interface contract for templates',
  },
  {
    label: '@require',
    detail:
      'Declare a structural requirement inside @interface (focus-visible, <prop>: <val>, <prop>: <val> on @slot <name>)',
  },
  {
    label: '@contrast-bg',
    detail: 'Annotate an explicit surface background expression for static WCAG contrast checks',
  },
  {
    label: '@contrast-ignore',
    detail: 'Exempt a decorative non-text rule from static SF_TEMPLATE_CONTRAST auditing',
  },
  {
    label: '@contrast-role non-text',
    detail: 'Alias for @contrast-ignore marking a rule as non-text visual chrome',
  },
  { label: '@macro', detail: 'Declare a parameterized @macro mixin' },
  { label: '@use', detail: 'Compose template styles (top-level or nested)' },
  { label: '@contains', detail: 'Declare companion child templates or @slot contracts' },
  { label: '@include', detail: 'Invoke a @macro inside a style block' },
  { label: '@block', detail: 'Declare a named overridable style block' },
  { label: '@slot', detail: 'Declare a donut-scoped child @slot' },
  { label: '@variant', detail: 'Declare a template @variant modifier' },
  { label: '@state', detail: 'Declare an interactive @state block' },
  { label: '@apply', detail: 'Apply Starfall utility tokens inside a rule' },
  { label: '@parent', detail: 'Splice inherited parent block statements' },
  { label: '@default', detail: 'Apply default variant(s) in sf.templates' },
  { label: '@vars', detail: 'Declare scoped reactive CSS custom properties' },
  { label: '@for', detail: 'Compile-time bounded @for loop' },
  { label: '@each', detail: 'Compile-time bounded @each loop' },
  { label: '@motion-reduce', detail: '@media (prefers-reduced-motion: reduce)' },
  { label: '@motion-safe', detail: '@media (prefers-reduced-motion: no-preference)' },
  { label: '@rtl', detail: 'Right-to-left directional rule (:dir(rtl) / [dir="rtl"])' },
  { label: '@ltr', detail: 'Left-to-right directional rule (:dir(ltr) / [dir="ltr"])' },
  { label: '@forced-colors', detail: '@media (forced-colors: active) High Contrast rule' },
  { label: '@contrast-more', detail: '@media (prefers-contrast: more) contrast rule' },
  { label: '@dark', detail: 'Dark theme scoped nested rule' },
  { label: '@light', detail: 'Light theme scoped nested rule' },
  { label: '@cq', detail: 'First-class container query (@cq(name < 420px) / @cq(>= 640px))' },
  { label: '@container', detail: 'CSS container query block with $container.* token support' },
  { label: '@lang', detail: 'Script-aware language modifier (@lang(ur) / @lang(hi, mr, ar))' },
  { label: '@keyframes', detail: 'First-class tree-shakeable animation @keyframes block' },
  { label: '@property', detail: 'First-class typed CSS Houdini @property rule' },
  { label: '@layer', detail: 'Place raw CSS inside an explicit sf.* cascade layer' },
];

export function uriToFsPath(uri: string): string {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri);
    } catch {
      return uri.replace(/^file:\/\//, '');
    }
  }
  return uri;
}

export function fsPathToUri(filePath: string): string {
  try {
    return pathToFileURL(path.resolve(filePath)).href;
  } catch {
    return `file:///${filePath.replace(/\\/g, '/')}`;
  }
}

export function offsetToPosition(text: string, offset: number): LspPosition {
  const limit = Math.max(0, Math.min(offset, text.length));
  let line = 0;
  let character = 0;
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      character = 0;
    } else {
      character++;
    }
  }
  return { line, character };
}

export function positionToOffset(text: string, pos: LspPosition): number {
  let line = 0;
  let i = 0;
  while (i < text.length && line < pos.line) {
    if (text.charCodeAt(i) === 10) line++;
    i++;
  }
  return Math.min(text.length, i + Math.max(0, pos.character));
}

export function lineColToRange(
  text: string,
  line1: number,
  col1: number,
  tokenLen: number = 1
): LspRange {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const line0 = Math.max(0, Math.min(lines.length - 1, line1 - 1));
  const lineText = lines[line0] ?? '';
  const startChar = Math.max(0, Math.min(lineText.length, col1 - 1));
  const endChar = Math.min(lineText.length, Math.max(startChar + 1, startChar + tokenLen));
  return {
    start: { line: line0, character: startChar },
    end: { line: line0, character: endChar },
  };
}

export function extractWordAtPosition(
  text: string,
  pos: LspPosition
): { word: string; startChar: number; endChar: number; lineText: string } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const lineText = lines[pos.line] ?? '';
  const isWordChar = (ch: string | undefined): boolean =>
    Boolean(ch && /[a-zA-Z0-9_.:@$/!-]/.test(ch));

  let start = Math.max(0, Math.min(lineText.length, pos.character));
  while (start > 0 && isWordChar(lineText[start - 1])) start--;
  let end = Math.max(0, Math.min(lineText.length, pos.character));
  while (end < lineText.length && isWordChar(lineText[end])) end++;
  return {
    word: lineText.slice(start, end),
    startChar: start,
    endChar: end,
    lineText,
  };
}

export interface LspAttributeHit {
  attrValue: string;
  valueStartOffset: number;
  cursorInValue: number;
  isSlotAttr?: boolean;
}

function findQuotedLiteralAtOffset(
  text: string,
  startIdx: number,
  endIdx: number,
  offset: number,
  isSlotAttr: boolean = false
): LspAttributeHit | null {
  let i = startIdx;
  while (i < endIdx) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const q = ch;
      const litStart = i + 1;
      i++;
      while (i < endIdx) {
        if (text[i] === '\\') {
          i += 2;
          continue;
        }
        if (text[i] === q) {
          if (offset >= litStart && offset <= i) {
            return {
              attrValue: text.slice(litStart, i),
              valueStartOffset: litStart,
              cursorInValue: offset - litStart,
              ...(isSlotAttr ? { isSlotAttr: true } : {}),
            };
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    i++;
  }
  return null;
}

function findAttrTargetAtOffset(
  text: string,
  offset: number,
  attrName: string,
  isSlotAttr: boolean
): LspAttributeHit | null {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 1. Plain, Vue `:data-sf="..."`, and Twig/JS interpolated attributes (handles nested matching quotes)
  const attrOpenRe = new RegExp(`(?:^|[\\s:])${escaped}\\s*=\\s*(["'])`, 'g');
  let found: LspAttributeHit | null = null;
  forEachPlainAttrMatch(text, attrOpenRe, (rawVal, matchIdx) => {
    if (found) return;
    const eqIdx = text.indexOf('=', matchIdx);
    if (eqIdx < 0) return;
    let valStart = eqIdx + 1;
    while (valStart < text.length && /\s/.test(text[valStart])) valStart++;
    valStart++; // skip opening quote
    const valEnd = valStart + rawVal.length;
    if (offset >= valStart && offset <= valEnd) {
      found = {
        attrValue: rawVal,
        valueStartOffset: valStart,
        cursorInValue: offset - valStart,
        ...(isSlotAttr ? { isSlotAttr: true } : {}),
      };
    }
  });
  if (found) return found;

  // 2. Twig hashes, PHP FormBuilder arrays, & hyperscript objects (`'data-sf': '...'`, `'data-sf' => '...'`)
  const { keyedAttrPrefix } = getAttrRegexBundle(attrName);
  keyedAttrPrefix.lastIndex = 0;
  let km: RegExpExecArray | null;
  while ((km = keyedAttrPrefix.exec(text)) !== null) {
    if (isPrecededByCaseKeyword(text, km.index)) continue;
    const afterKey = km.index + km[0].length;
    const { endIndex } = readJsAssignmentExpr(text, afterKey);
    if (offset < afterKey || offset > endIndex) continue;
    const hit = findQuotedLiteralAtOffset(text, afterKey, endIndex, offset, isSlotAttr);
    if (hit) return hit;
  }

  return null;
}

export function findDataSfAttributeAtPosition(
  text: string,
  pos: LspPosition,
  attribute: string
): LspAttributeHit | null {
  const offset = positionToOffset(text, pos);

  const primary = findAttrTargetAtOffset(text, offset, attribute, false);
  if (primary) return primary;

  // 3. Twig `sf.attrs(...)` / `sf.merge(...)` / `sf_attrs(...)` / `sf_merge(...)` macro calls
  TWIG_SF_MACRO_CALL_RE.lastIndex = 0;
  let tm: RegExpExecArray | null;
  while ((tm = TWIG_SF_MACRO_CALL_RE.exec(text)) !== null) {
    const openParen = tm.index + tm[0].length - 1;
    const slice = readBalancedSlice(text, openParen, '(', ')');
    if (!slice || offset < openParen + 1 || offset > slice.endIndex - 1) continue;
    const hit = findQuotedLiteralAtOffset(text, openParen + 1, slice.endIndex - 1, offset, false);
    if (hit) return hit;
  }

  // 4. `data-sf-slot="..."`, `'data-sf-slot': '...'`, and `'data-sf-slot' => '...'`
  if (attribute !== 'data-sf-slot') {
    const slotHit = findAttrTargetAtOffset(text, offset, 'data-sf-slot', true);
    if (slotHit) return slotHit;
  }

  return null;
}

/** Encodes a JSON-RPC message with standard LSP `Content-Length` framing. */
export function encodeLspMessage(payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
  return Buffer.concat([header, body]);
}

/** Incremental byte-accurate LSP `Content-Length` frame parser. */
export class LspMessageParser {
  private buffer: Buffer = Buffer.alloc(0);

  public push(chunk: Buffer): JsonRpcRequest[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages: JsonRpcRequest[] = [];

    while (true) {
      const sepIdx = this.buffer.indexOf('\r\n\r\n');
      if (sepIdx === -1) break;
      const headerText = this.buffer.subarray(0, sepIdx).toString('ascii');
      const lenMatch = /Content-Length:\s*(\d+)/i.exec(headerText);
      if (!lenMatch) {
        this.buffer = this.buffer.subarray(sepIdx + 4);
        continue;
      }
      const contentLength = Number.parseInt(lenMatch[1], 10);
      const bodyStart = sepIdx + 4;
      if (this.buffer.length < bodyStart + contentLength) break;

      const jsonText = this.buffer.subarray(bodyStart, bodyStart + contentLength).toString('utf8');
      this.buffer = this.buffer.subarray(bodyStart + contentLength);
      try {
        messages.push(JSON.parse(jsonText) as JsonRpcRequest);
      } catch {
        // Ignore malformed JSON frame
      }
    }

    return messages;
  }
}

/**
 * Starts the StarfallCSS LSP server on stdio (`process.stdin` / `process.stdout`).
 */

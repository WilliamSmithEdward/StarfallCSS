import { splitTopLevel } from '../filters.js';
import {
  DIRECT_SF_RE,
  extractInterpolatedAttribute,
  findTopLevelChar,
  forEachPlainAttrMatch,
  getAttrRegexBundle,
  hasInterpolatedTemplateSyntax,
  isPrecededByCaseKeyword,
  maskTwigComments,
  parseObjectEntries,
  readBalancedSlice,
  readCallAfterOptionalGenerics,
  readJsAssignmentExpr,
  scanJsTokens,
  SF_CREATE_RE,
  SF_SLOT_RE,
} from './js-scan.js';
import { tokenizeAttributeValue } from './tokens.js';
import {
  collectTwigSetBindings,
  scanSfTwigHelperArgs,
  scanTwigExpressionTokens,
  TWIG_SF_MACRO_CALL_RE,
} from './twig.js';

export interface ExtractedCheckSpan {
  /** Attribute or space-joined token list extracted at `offset`. */
  attrValue: string;
  /** Character index in `content` where this span starts. */
  offset: number;
  /** True only for plain static `data-sf="..."` / `data-sf='...'` attributes. */
  isStaticAttribute: boolean;
  /** Lowercased HTML tag name (e.g. `'button'`, `'div'`) when extracted from an HTML element start tag. */
  hostTag?: string;
  /** Raw opening element tag head (`<tag ...>`) for optional host-attribute inspection (e.g. `role`, `tabindex`). */
  hostTagHead?: string;
}

function extractHostTagContext(
  content: string,
  attrOffset: number
): { hostTag?: string; hostTagHead?: string } {
  // Scan backward up to 600 chars to locate the opening `<tagName` for this attribute
  const scanStart = Math.max(0, attrOffset - 600);
  let openIdx = -1;
  for (let i = attrOffset; i >= scanStart; i--) {
    const ch = content[i];
    if (ch === '>') break;
    if (ch === '<') {
      openIdx = i;
      break;
    }
  }
  if (openIdx === -1) return {};
  const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)(?=[\s/>])/.exec(
    content.slice(openIdx, openIdx + 48)
  );
  if (!tagMatch) return {};
  const closeLimit = Math.min(content.length, attrOffset + 400);
  let closeIdx = content.indexOf('>', attrOffset);
  if (closeIdx === -1 || closeIdx > closeLimit) closeIdx = closeLimit;
  return {
    hostTag: tagMatch[1].toLowerCase(),
    hostTagHead: content.slice(openIdx, closeIdx + 1),
  };
}

function extractStrictVariantMapTokens(variantsBody: string, out: Set<string>): void {
  for (const { key, value } of parseObjectEntries(variantsBody)) {
    if (key === null) continue;
    if (value === 'true' && key) {
      for (const tok of tokenizeAttributeValue(key)) {
        out.add(tok);
      }
    } else if (value.startsWith('{') && value.endsWith('}')) {
      for (const sub of parseObjectEntries(value.slice(1, -1))) {
        if (sub.key !== null) {
          scanJsTokens(sub.value, out, 'strings');
        }
      }
    } else {
      scanJsTokens(value, out, 'strings');
    }
  }
}

function extractBoundAttributeExprTokens(expr: string, out: Set<string>): void {
  const trimmed = expr.trim();
  if (!trimmed) return;

  // Check if top-level expression is a function call `fn(...)` or `fn<T>(...)`
  const callHead = /^([a-zA-Z_$][a-zA-Z0-9_$.]*)(?=\s*(?:<|\())/.exec(trimmed);
  if (callHead) {
    const fnName = callHead[1];
    const callSlice = readCallAfterOptionalGenerics(trimmed, callHead[0].length);
    if (callSlice && callSlice.endIndex === trimmed.length) {
      if (
        fnName === 'sf' ||
        fnName === 'sfSlot' ||
        fnName === 'sf.template' ||
        fnName === 'sf.slot'
      ) {
        // Handled by steps 4 & 6 to avoid duplicate span work
        return;
      }
      // Custom `sf.create()` recipe invocation `recipe(variantProps, ...overrides)`:
      // skip `args[0]` (variant prop names/values) and validate `args.slice(1)` (`SfInput` overrides)!
      const args = splitTopLevel(callSlice.content, ',');
      for (let idx = 1; idx < args.length; idx++) {
        scanJsTokens(args[idx], out, 'strict-sf');
      }
      return;
    }
  }

  scanJsTokens(trimmed, out, 'strings');
}

function extractSfCreateRecipeTokens(callBody: string, out: Set<string>): void {
  const args = splitTopLevel(callBody, ',');
  if (args.length === 0) return;

  // 1st arg: base template string(s) e.g. `'ui-btn'`
  scanJsTokens(args[0], out, 'strings');

  // 2nd arg: `{ variants, defaults, compound }`
  const cfgRaw = args[1]?.trim() ?? '';
  if (!cfgRaw.startsWith('{') || !cfgRaw.endsWith('}')) return;

  for (const { key, value } of parseObjectEntries(cfgRaw.slice(1, -1))) {
    if (key === 'variants' && value.startsWith('{') && value.endsWith('}')) {
      extractStrictVariantMapTokens(value.slice(1, -1), out);
    } else if (key === 'compound' && value.startsWith('[') && value.endsWith(']')) {
      for (const ruleEntry of splitTopLevel(value.slice(1, -1), ',')) {
        const ruleTrimmed = ruleEntry.trim();
        if (!ruleTrimmed.startsWith('{') || !ruleTrimmed.endsWith('}')) continue;
        for (const prop of parseObjectEntries(ruleTrimmed.slice(1, -1))) {
          if (prop.key === 'apply') {
            scanJsTokens(prop.value, out, 'strict-sf');
          }
        }
      }
    }
  }
}

function isHtmlCommentBoundaryBefore(ch: string | undefined): boolean {
  return ch === undefined || ch === '>' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

/**
 * Masks HTML comments (`<!-- ... -->`) in strict O(n) linear time with equal-length
 * spaces (preserving newlines and character offsets) without regex backtracking.
 */
function maskHtmlComments(content: string): string {
  const openToken = '<!--';
  const closeToken = '-->';
  let cursor = content.indexOf(openToken);
  if (cursor < 0) return content;

  const parts: string[] = [];
  let emitted = 0;

  while (cursor >= 0) {
    const prev = cursor > 0 ? content[cursor - 1] : undefined;
    if (!isHtmlCommentBoundaryBefore(prev)) {
      cursor = content.indexOf(openToken, cursor + openToken.length);
      continue;
    }

    const closeIdx = content.indexOf(closeToken, cursor + openToken.length);
    if (closeIdx < 0) {
      break;
    }

    const endIdx = closeIdx + closeToken.length;
    if (cursor > emitted) {
      parts.push(content.slice(emitted, cursor));
    }
    const masked = content
      .slice(cursor, endIdx)
      .split('\n')
      .map((line) => ' '.repeat(line.length))
      .join('\n');
    parts.push(masked);
    emitted = endIdx;
    cursor = content.indexOf(openToken, emitted);
  }

  if (emitted === 0) return content;
  if (emitted < content.length) {
    parts.push(content.slice(emitted));
  }
  return parts.join('');
}

/**
 * Extracts checkable `data-sf` spans (including static attributes, interpolated HTML/Twig/Blade/Svelte
 * attributes, Twig/PHP keyed attribute maps, JSX `data-sf={...}`, Vue `:data-sf="..."`, direct `sf(...)`
 * calls, and `sf.create(...)` recipes) with character offsets for line-accurate `starfall check` diagnostics.
 */
export function extractCheckableSpans(
  content: string,
  attribute: string = 'data-sf'
): ExtractedCheckSpan[] {
  const spans: ExtractedCheckSpan[] = [];
  const {
    plainAttrOpen,
    boundAttr,
    attrBracePrefix,
    keyedAttrPrefix,
    setAttrPrefix,
    datasetAssign,
  } = getAttrRegexBundle(attribute);
  const scanContent = maskTwigComments(maskHtmlComments(content));
  const twigBindings = collectTwigSetBindings(scanContent);

  const pushDynamicSpan = (subTokens: Set<string>, offset: number): void => {
    if (subTokens.size > 0) {
      spans.push({
        attrValue: [...subTokens].join(' '),
        offset,
        isStaticAttribute: false,
      });
    }
  };

  // 1. Plain & interpolated HTML / Twig / Blade / Svelte string attributes
  forEachPlainAttrMatch(scanContent, plainAttrOpen, (raw, matchIdx) => {
    if (hasInterpolatedTemplateSyntax(raw)) {
      const subTokens = new Set<string>();
      extractInterpolatedAttribute(raw, subTokens, 'strings', (expr) =>
        scanTwigExpressionTokens(expr, subTokens, twigBindings)
      );
      pushDynamicSpan(subTokens, matchIdx);
    } else {
      const hostCtx = extractHostTagContext(scanContent, matchIdx);
      spans.push({
        attrValue: raw,
        offset: matchIdx,
        isStaticAttribute: true,
        ...hostCtx,
      });
    }
  });

  // 2. Vue / Angular bound attributes `:data-sf="..."` (extract string literals / recipe override args; `sf(...)` calls are handled in step 4)
  boundAttr.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = boundAttr.exec(scanContent)) !== null) {
    const expr = match[1] ?? match[2] ?? '';
    const subTokens = new Set<string>();
    extractBoundAttributeExprTokens(expr, subTokens);
    pushDynamicSpan(subTokens, match.index);
  }

  // 2b. Twig hashes, PHP FormBuilder arrays, & hyperscript object props (`'data-sf' => '...'`, `'data-sf': '...'`)
  keyedAttrPrefix.lastIndex = 0;
  while ((match = keyedAttrPrefix.exec(scanContent)) !== null) {
    if (isPrecededByCaseKeyword(scanContent, match.index)) continue;
    const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
    if (expr) {
      const trimmedKeyed = expr.trim();
      const kq = trimmedKeyed[0];
      const isSingleStaticString =
        trimmedKeyed.length >= 2 &&
        (kq === "'" || kq === '"') &&
        trimmedKeyed[trimmedKeyed.length - 1] === kq &&
        !trimmedKeyed.slice(1, -1).includes(kq) &&
        !trimmedKeyed.includes('{') &&
        !trimmedKeyed.includes('<%');
      if (isSingleStaticString) {
        spans.push({
          attrValue: trimmedKeyed.slice(1, -1),
          offset: match.index,
          isStaticAttribute: true,
        });
      } else {
        const subTokens = new Set<string>();
        scanTwigExpressionTokens(expr, subTokens, twigBindings);
        pushDynamicSpan(subTokens, match.index);
      }
    }
  }

  // 2c. Twig merge/attribute helper macros: `{{ sf_attrs(attributes, 'ui-card | pad:6', { elevated: on }) }}`
  TWIG_SF_MACRO_CALL_RE.lastIndex = 0;
  while ((match = TWIG_SF_MACRO_CALL_RE.exec(scanContent)) !== null) {
    const fnName = match[0].replace(/\s*\($/, '');
    const openParen = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openParen, '(', ')');
    if (slice) {
      const subTokens = new Set<string>();
      scanSfTwigHelperArgs(fnName, slice.content, subTokens, twigBindings);
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 3. JSX / Svelte curly expression attributes `data-sf={...}`
  attrBracePrefix.lastIndex = 0;
  while ((match = attrBracePrefix.exec(scanContent)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openBraceIdx, '{', '}');
    if (slice) {
      const subTokens = new Set<string>();
      extractBoundAttributeExprTokens(slice.content, subTokens);
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 4. Direct `sf(...)` / `sf.template(...)` helper calls (with optional TS generics)
  DIRECT_SF_RE.lastIndex = 0;
  while ((match = DIRECT_SF_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const slice = readCallAfterOptionalGenerics(scanContent, match.index + match[0].length);
    if (slice) {
      const subTokens = new Set<string>();
      scanJsTokens(slice.content, subTokens, 'strict-sf');
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 5. Typed `sf.create('base', { variants, compound })` recipes (excluding member calls like `obj.sf.create(...)`)
  SF_CREATE_RE.lastIndex = 0;
  while ((match = SF_CREATE_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const slice = readCallAfterOptionalGenerics(scanContent, match.index + match[0].length);
    if (slice) {
      const subTokens = new Set<string>();
      extractSfCreateRecipeTokens(slice.content, subTokens);
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 6. Typed `sfSlot('template', '@slot')` / `sfSlot<'tpl'>('@slot')` / `sf.slot(...)` calls
  SF_SLOT_RE.lastIndex = 0;
  while ((match = SF_SLOT_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const slice = readCallAfterOptionalGenerics(scanContent, match.index + match[0].length);
    if (slice) {
      const subTokens = new Set<string>();
      scanJsTokens(slice.content, subTokens, 'strings');
      pushDynamicSpan(subTokens, match.index);
    }
  }

  // 7. Imperative `el.dataset.sf = ...` assignments
  if (datasetAssign) {
    datasetAssign.lastIndex = 0;
    while ((match = datasetAssign.exec(scanContent)) !== null) {
      const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
      if (expr) {
        const subTokens = new Set<string>();
        scanJsTokens(expr, subTokens, 'strings');
        pushDynamicSpan(subTokens, match.index);
      }
    }
  }

  // 8. Imperative `el.setAttribute('data-sf', ...)` calls
  setAttrPrefix.lastIndex = 0;
  while ((match = setAttrPrefix.exec(scanContent)) !== null) {
    const openParenIdx = scanContent.indexOf('(', match.index);
    if (openParenIdx < 0) continue;
    const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
    if (!slice) continue;
    const commaIdx = findTopLevelChar(slice.content, ',');
    if (commaIdx < 0) continue;
    const subTokens = new Set<string>();
    scanJsTokens(slice.content.slice(commaIdx + 1), subTokens, 'strings');
    pushDynamicSpan(subTokens, match.index);
  }

  spans.sort((a, b) => a.offset - b.offset);
  return spans;
}

import type { StarfallDiagnostic } from './types.js';
import {
  extractFromJsExpression,
  extractInterpolatedAttribute,
  findTopLevelChar,
  forEachPlainAttrMatch,
  getAttrRegexBundle,
  hasInterpolatedTemplateSyntax,
  hasOpaqueDynamicSfExpr,
  isPrecededByCaseKeyword,
  maskTwigComments,
  readBalancedSlice,
  readCallAfterOptionalGenerics,
  readJsAssignmentExpr,
  SF_CALL_PREFIX_RE,
} from './extractor/js-scan.js';
import { extractCheckableSpans, type ExtractedCheckSpan } from './extractor/spans.js';
import {
  expandGroupedTokens,
  isGroupedModifierToken,
  tokenizeAttributeValue,
} from './extractor/tokens.js';
import {
  collectTwigSetBindings,
  scanSfTwigHelperArgs,
  scanTwigExpressionTokens,
  TWIG_SF_MACRO_CALL_RE,
} from './extractor/twig.js';

export {
  expandGroupedTokens,
  extractCheckableSpans,
  isGroupedModifierToken,
  tokenizeAttributeValue,
};
export type { ExtractedCheckSpan };

/**
 * Extracts all Starfall tokens referenced in HTML, JSX/TSX, Vue, Svelte, Astro,
 * Twig, PHP/Blade, and `sf(...)` helper invocations.
 */
export function extractTokensFromContent(
  content: string,
  attribute: string = 'data-sf'
): Set<string> {
  const tokens = new Set<string>();
  const scanContent = maskTwigComments(content);
  const twigBindings = collectTwigSetBindings(scanContent);
  const scanTwig = (expr: string, target: Set<string> = tokens) =>
    scanTwigExpressionTokens(expr, target, twigBindings);
  const {
    plainAttrOpen,
    boundAttr,
    attrBracePrefix,
    keyedAttrPrefix,
    setAttrPrefix,
    datasetAssign,
  } = getAttrRegexBundle(attribute);

  // 1a. Plain HTML / Twig / Svelte / JS-template-literal string attributes:
  //     Handles static `data-sf="btn primary"`, Twig `data-sf="btn {{ on ? "primary" : "ghost" }}"`,
  //     Twig `{% set %}` vars/maps, and interpolated JS HTML strings like `data-sf="row ${active ? 'bg:primary/18' : 'bg:transparent'}"`
  forEachPlainAttrMatch(scanContent, plainAttrOpen, (raw) => {
    if (hasInterpolatedTemplateSyntax(raw)) {
      extractInterpolatedAttribute(raw, tokens, 'loose', (expr) => scanTwig(expr, tokens));
    } else {
      for (const tok of tokenizeAttributeValue(raw)) {
        tokens.add(tok);
      }
    }
  });

  // 1b. Vue / Angular bound JS expression attributes: :data-sf="sf('grid gap:4', { active })"
  boundAttr.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = boundAttr.exec(scanContent)) !== null) {
    const expr = match[1] ?? match[2] ?? '';
    extractFromJsExpression(expr, tokens);
  }

  // 1c. Twig hashes, PHP arrays, & hyperscript object props:
  //     `attributes.defaults({ 'data-sf': 'ui-card' })`, `['data-sf' => 'ui-input | w:full']`
  keyedAttrPrefix.lastIndex = 0;
  while ((match = keyedAttrPrefix.exec(scanContent)) !== null) {
    if (isPrecededByCaseKeyword(scanContent, match.index)) continue;
    const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
    if (expr) {
      scanTwig(expr, tokens);
    }
  }

  // 1d. Twig merge/attribute helper macros: `{{ sf_attrs(attributes, 'ui-card | pad:6', { elevated: on }) }}`
  TWIG_SF_MACRO_CALL_RE.lastIndex = 0;
  while ((match = TWIG_SF_MACRO_CALL_RE.exec(scanContent)) !== null) {
    const fnName = match[0].replace(/\s*\($/, '');
    const openParen = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openParen, '(', ')');
    if (slice) {
      scanSfTwigHelperArgs(fnName, slice.content, tokens, twigBindings);
    }
  }

  // 2. JSX / Svelte balanced curly attribute expressions: data-sf={ ... }
  attrBracePrefix.lastIndex = 0;
  while ((match = attrBracePrefix.exec(scanContent)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    const slice = readBalancedSlice(scanContent, openBraceIdx, '{', '}');
    if (slice) {
      extractFromJsExpression(slice.content, tokens);
    }
  }

  // 3. Balanced `sf(...)` and `sf.template/slot/create/set/toggle/state/stagger/dialog/toast/tooltip(...)` calls (with optional TS generics)
  SF_CALL_PREFIX_RE.lastIndex = 0;
  while ((match = SF_CALL_PREFIX_RE.exec(scanContent)) !== null) {
    if (match.index > 0 && scanContent[match.index - 1] === '.') continue;
    const callHead = match[0];
    const slice = readCallAfterOptionalGenerics(scanContent, match.index + callHead.length);
    if (!slice) continue;
    if (callHead.includes('.toast')) {
      tokens.add('ui-toast-stack');
      tokens.add('ui-toast');
      tokens.add('glass');
      tokens.add('@icon');
      tokens.add('@title');
      tokens.add('@body');
      tokens.add('@action');
      tokens.add('@close');
      if (callHead.includes('.promise')) {
        tokens.add('primary');
        tokens.add('success');
        tokens.add('danger');
      }
    } else if (callHead.includes('.tooltip')) {
      tokens.add('ui-tooltip');
    }
    extractFromJsExpression(slice.content, tokens);
  }

  // 4. Vanilla DOM `.setAttribute('data-sf', ...)` calls
  setAttrPrefix.lastIndex = 0;
  while ((match = setAttrPrefix.exec(scanContent)) !== null) {
    const openParenIdx = scanContent.indexOf('(', match.index);
    if (openParenIdx >= 0) {
      const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
      if (slice) {
        const commaIdx = slice.content.indexOf(',');
        if (commaIdx >= 0) {
          extractFromJsExpression(slice.content.slice(commaIdx + 1), tokens);
        }
      }
    }
  }

  // 5. Imperative DOM `el.dataset.sf = ...` assignments (strings, conditional template literals, ternaries)
  if (datasetAssign) {
    datasetAssign.lastIndex = 0;
    while ((match = datasetAssign.exec(scanContent)) !== null) {
      const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
      if (expr) {
        extractFromJsExpression(expr, tokens);
      }
    }
  }

  // 6. Explicit `data-sf-slot="..."` attributes, Twig/PHP keyed maps, and imperative DOM slot setters (`#161.1`)
  const slotRawTokens = new Set<string>();
  const slotBundle = getAttrRegexBundle('data-sf-slot');
  forEachPlainAttrMatch(scanContent, slotBundle.plainAttrOpen, (raw) => {
    if (hasInterpolatedTemplateSyntax(raw)) {
      extractInterpolatedAttribute(raw, slotRawTokens, 'loose', (expr) =>
        scanTwig(expr, slotRawTokens)
      );
    } else {
      for (const tok of tokenizeAttributeValue(raw)) slotRawTokens.add(tok);
    }
  });
  slotBundle.boundAttr.lastIndex = 0;
  while ((match = slotBundle.boundAttr.exec(scanContent)) !== null) {
    extractFromJsExpression(match[1] ?? match[2] ?? '', slotRawTokens);
  }
  slotBundle.keyedAttrPrefix.lastIndex = 0;
  while ((match = slotBundle.keyedAttrPrefix.exec(scanContent)) !== null) {
    if (isPrecededByCaseKeyword(scanContent, match.index)) continue;
    const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
    if (expr) scanTwig(expr, slotRawTokens);
  }
  slotBundle.attrBracePrefix.lastIndex = 0;
  while ((match = slotBundle.attrBracePrefix.exec(scanContent)) !== null) {
    const slice = readBalancedSlice(scanContent, match.index + match[0].length - 1, '{', '}');
    if (slice) extractFromJsExpression(slice.content, slotRawTokens);
  }
  slotBundle.setAttrPrefix.lastIndex = 0;
  while ((match = slotBundle.setAttrPrefix.exec(scanContent)) !== null) {
    const openParenIdx = scanContent.indexOf('(', match.index);
    if (openParenIdx >= 0) {
      const slice = readBalancedSlice(scanContent, openParenIdx, '(', ')');
      if (slice) {
        const commaIdx = slice.content.indexOf(',');
        if (commaIdx >= 0) {
          extractFromJsExpression(slice.content.slice(commaIdx + 1), slotRawTokens);
        }
      }
    }
  }
  if (slotBundle.datasetAssign) {
    slotBundle.datasetAssign.lastIndex = 0;
    while ((match = slotBundle.datasetAssign.exec(scanContent)) !== null) {
      const { expr } = readJsAssignmentExpr(scanContent, match.index + match[0].length);
      if (expr) extractFromJsExpression(expr, slotRawTokens);
    }
  }
  for (const rawSlot of slotRawTokens) {
    const clean = rawSlot.trim();
    if (!clean) continue;
    tokens.add(clean.startsWith('@') ? clean : `@${clean}`);
  }

  return tokens;
}

/**
 * Scans JS/TS/markup content for imperative `el.dataset.sf = ...` or `setAttribute('data-sf', ...)`
 * assignments containing opaque runtime expressions that cannot be statically tracked under `--tree-shake`.
 */
export function extractDynamicSfWarnings(
  content: string,
  file: string,
  attribute: string = 'data-sf'
): StarfallDiagnostic[] {
  const diagnostics: StarfallDiagnostic[] = [];
  const { plainAttrOpen, setAttrPrefix, datasetAssign } = getAttrRegexBundle(attribute);
  const norm = content.replace(/\r\n?/g, '\n');
  const scanNorm = maskTwigComments(norm);

  const getLineCol = (offset: number): { line: number; column: number } => {
    let line = 1;
    let column = 1;
    for (let i = 0; i < offset && i < norm.length; i++) {
      if (norm.charCodeAt(i) === 10) {
        line++;
        column = 1;
      } else {
        column++;
      }
    }
    return { line, column };
  };

  // Detect untrackable partial-token Twig interpolations inside `data-sf="..."` (e.g. `bg:{{ tone }}`,
  // `btn-{{ size }}`, `{{ prefix }}-card`), while allowing reactive `$var:{{ val }}` / `--var:{{ val }}`
  forEachPlainAttrMatch(scanNorm, plainAttrOpen, (raw, matchIdx) => {
    if (!raw.includes('{{')) return;
    let cursor = raw.indexOf('{{');
    while (cursor >= 0) {
      const closeIdx = raw.indexOf('}}', cursor + 2);
      if (closeIdx < 0) break;

      let fragStart = cursor;
      while (fragStart > 0 && !/[\s|()"'{}]/.test(raw[fragStart - 1])) {
        fragStart--;
      }
      const prefixFrag = raw.slice(fragStart, cursor);

      let fragEnd = closeIdx + 2;
      while (fragEnd < raw.length && !/[\s|()"'{}]/.test(raw[fragEnd])) {
        fragEnd++;
      }
      const suffixFrag = raw.slice(closeIdx + 2, fragEnd);

      const isReactiveVarPrefix = prefixFrag.startsWith('$') || prefixFrag.startsWith('--');
      if (!isReactiveVarPrefix && (prefixFrag.length > 0 || suffixFrag.length > 0)) {
        const snippet = raw.slice(fragStart, fragEnd);
        const pos = getLineCol(matchIdx);
        diagnostics.push({
          level: 'warning',
          code: 'SF_DYNAMIC_SF_UNTRACKED',
          token: snippet.length > 60 ? `${snippet.slice(0, 57)}...` : snippet,
          file,
          line: pos.line,
          column: pos.column,
          message: `Dynamic "${attribute}" token fragment "${snippet}" cannot be statically resolved for tree-shaking. Use full static conditional branches (e.g. "{{ cond ? 'bg:primary' : 'bg:accent' }}"), a {% set %} lookup map, or reactive "$var:{{ val }}" custom properties.`,
        });
      }

      cursor = raw.indexOf('{{', closeIdx + 2);
    }
  });

  if (datasetAssign) {
    datasetAssign.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = datasetAssign.exec(norm)) !== null) {
      const { expr } = readJsAssignmentExpr(norm, m.index + m[0].length);
      if (expr && hasOpaqueDynamicSfExpr(expr)) {
        const pos = getLineCol(m.index);
        diagnostics.push({
          level: 'warning',
          code: 'SF_DYNAMIC_SF_UNTRACKED',
          token: expr.length > 60 ? `${expr.slice(0, 57)}...` : expr,
          file,
          line: pos.line,
          column: pos.column,
          message: `Dynamic "${attribute}" assignment "${expr.length > 60 ? `${expr.slice(0, 57)}...` : expr}" cannot be statically resolved for tree-shaking. Use static conditional branches, sf(...), or add dynamic templates/variants to "safelist" in starfall.config.json.`,
        });
      }
    }
  }

  setAttrPrefix.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = setAttrPrefix.exec(norm)) !== null) {
    const openParenIdx = norm.indexOf('(', m.index);
    if (openParenIdx < 0) continue;
    const slice = readBalancedSlice(norm, openParenIdx, '(', ')');
    if (!slice) continue;
    const commaIdx = findTopLevelChar(slice.content, ',');
    if (commaIdx < 0) continue;
    const expr = slice.content.slice(commaIdx + 1).trim();
    if (expr && hasOpaqueDynamicSfExpr(expr)) {
      const pos = getLineCol(m.index);
      diagnostics.push({
        level: 'warning',
        code: 'SF_DYNAMIC_SF_UNTRACKED',
        token: expr.length > 60 ? `${expr.slice(0, 57)}...` : expr,
        file,
        line: pos.line,
        column: pos.column,
        message: `Dynamic setAttribute("${attribute}", ...) expression "${expr.length > 60 ? `${expr.slice(0, 57)}...` : expr}" cannot be statically resolved for tree-shaking. Use static conditional branches or pin dynamic names in "safelist".`,
      });
    }
  }

  return diagnostics;
}

/**
 * Records the first-occurrence `file:line:column` location of each scanned `data-sf` token
 * across project markup files (used to map generated `sf.utilities` rules in Source Map v3).
 */
export function extractUtilityFirstLocations(
  files: ReadonlyArray<{ file: string; content: string }>,
  attribute: string = 'data-sf'
): Record<string, { file: string; line: number; column: number }> {
  const map: Record<string, { file: string; line: number; column: number }> = {};
  for (const { file, content } of files) {
    const norm = content.replace(/\r\n?/g, '\n');
    const spans = extractCheckableSpans(norm, attribute);
    let cursor = 0;
    let line = 1;
    let column = 1;
    const locate = (offset: number): { line: number; column: number } => {
      if (offset < cursor) {
        cursor = 0;
        line = 1;
        column = 1;
      }
      while (cursor < offset && cursor < norm.length) {
        if (norm.charCodeAt(cursor) === 10) {
          line++;
          column = 1;
        } else {
          column++;
        }
        cursor++;
      }
      return { line, column };
    };

    for (const span of spans) {
      const pos = locate(span.offset);
      const tokens = tokenizeAttributeValue(span.attrValue).flatMap((t) => expandGroupedTokens(t));
      for (const tok of tokens) {
        if (!Object.hasOwn(map, tok)) {
          map[tok] = { file, line: pos.line, column: pos.column };
        }
      }
    }
  }
  return map;
}

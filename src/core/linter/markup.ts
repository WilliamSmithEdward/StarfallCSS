import { expandGroupedTokens, tokenizeAttributeValue } from '../extractor.js';
import {
  findTopLevelTernary,
  readBalancedSlice,
  readJsAssignmentExpr,
} from '../extractor/js-scan.js';
import { isEscapedAt } from '../filters.js';
import { suggestClosest } from '../theme.js';
import type { TemplateSchemaEntry } from '../typegen.js';
import type { StarfallDiagnostic } from '../types.js';
import {
  getLineColAtOffset,
  maskCommentsPreservingOffsets,
  matchesAllowFilePattern,
  matchSimpleGlob,
  nearbyWindowSetsDataSf,
  type StarfallForbidClassesRule,
  type StarfallNoDeadClassesRule,
  type StarfallSlotContractsRule,
} from './shared.js';

function hasJsStringConcatenation(raw: string): boolean {
  return /'\s*\+|\+\s*'|"\s*\+|\+\s*"|`\s*\+|\+\s*`/.test(raw);
}

/**
 * Finds the closing `>` of an HTML opening tag starting from `startIdx` while stepping
 * over quoted attribute values and Twig `{{ ... }}` / `{% ... %}` / `{# ... #}` blocks
 * (so expressions like `{% if count > 0 %}` inside a tag never truncate scanning).
 */
function findHtmlTagClose(source: string, startIdx: number): number {
  let j = startIdx;
  let quote: '"' | "'" | null = null;
  while (j < source.length) {
    const ch = source[j];
    if (quote) {
      if (ch === quote && !isEscapedAt(source, j)) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{' && source[j + 1] === '{') {
      const closeIdx = source.indexOf('}}', j + 2);
      if (closeIdx >= 0) {
        j = closeIdx + 2;
        continue;
      }
    } else if (ch === '{' && source[j + 1] === '%') {
      const closeIdx = source.indexOf('%}', j + 2);
      if (closeIdx >= 0) {
        j = closeIdx + 2;
        continue;
      }
    } else if (ch === '{' && source[j + 1] === '#') {
      const closeIdx = source.indexOf('#}', j + 2);
      if (closeIdx >= 0) {
        j = closeIdx + 2;
        continue;
      }
    } else if (ch === '>') {
      return j;
    }
    j++;
  }
  return -1;
}

/**
 * Masks HTML (`<!-- ... -->`), Twig (`{# ... #}`), and JSX (`{/* ... *\/}`) comments with
 * spaces while preserving newlines and byte offsets, without letting apostrophes (`It's`)
 * or slashes (`//`) in HTML prose interfere with comment or tag scanning.
 */
function maskMarkupCommentsPreservingOffsets(norm: string): string {
  const chars = norm.split('');
  const blankRange = (start: number, end: number) => {
    for (let k = start; k < end && k < chars.length; k++) {
      if (chars[k] !== '\n') chars[k] = ' ';
    }
  };

  let i = 0;
  while (i < norm.length) {
    const ch = norm[i];
    const next = norm[i + 1];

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

    if (ch === '{' && next === '/' && norm[i + 2] === '*') {
      const end = norm.indexOf('*/', i + 3);
      if (end !== -1) {
        let closeIdx = end + 2;
        while (closeIdx < norm.length && /\s/.test(norm[closeIdx])) closeIdx++;
        if (norm[closeIdx] === '}') {
          blankRange(i, closeIdx + 1);
          i = closeIdx + 1;
          continue;
        }
      }
    }

    if (ch === '<' && next && /[a-zA-Z]/.test(next)) {
      let j = i + 2;
      let quote: '"' | "'" | null = null;
      while (j < norm.length) {
        const c = norm[j];
        if (quote) {
          if (c === quote && !isEscapedAt(norm, j)) quote = null;
        } else if (c === '"' || c === "'") {
          quote = c;
        } else if (c === '{' && norm[j + 1] === '{') {
          const closeIdx = norm.indexOf('}}', j + 2);
          if (closeIdx >= 0) {
            j = closeIdx + 2;
            continue;
          }
        } else if (c === '{' && norm[j + 1] === '%') {
          const closeIdx = norm.indexOf('%}', j + 2);
          if (closeIdx >= 0) {
            j = closeIdx + 2;
            continue;
          }
        } else if (c === '{' && norm[j + 1] === '#') {
          const closeIdx = norm.indexOf('#}', j + 2);
          const stop = closeIdx === -1 ? norm.length : closeIdx + 2;
          blankRange(j, stop);
          j = stop;
          continue;
        } else if (c === '>') {
          j++;
          break;
        }
        j++;
      }
      i = j;
      continue;
    }

    i++;
  }

  return chars.join('');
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
  const scanNorm = maskMarkupCommentsPreservingOffsets(norm);
  let i = 0;

  while (i < scanNorm.length) {
    const openIdx = scanNorm.indexOf('<', i);
    if (openIdx === -1) break;
    const nextCh = scanNorm[openIdx + 1];
    // Must be an element opening tag `<tagName ...>`
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }

    // Find closing `>` respecting quoted attribute values and Twig `{{ ... }}` / `{% ... %}` blocks
    const j = findHtmlTagClose(scanNorm, openIdx + 2);
    if (j === -1) break;

    const tagText = scanNorm.slice(openIdx, j + 1);
    if (
      (tagText.includes(attribute) ||
        tagText.includes('sf_attrs(') ||
        tagText.includes('sf.attrs(')) &&
      (tagText.includes('class=') || tagText.includes('className='))
    ) {
      const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hasDataSf =
        new RegExp(`(?:^|\\s)${escapedAttr}\\s*=`).test(tagText) ||
        new RegExp(`['"]${escapedAttr}['"]\\s*(?:=>|:)`).test(tagText) ||
        /\b(?:sf_attrs|sf\.attrs)\s*\(/.test(tagText);
      if (hasDataSf) {
        const classRe = /(?:^|\s)(?:class|className)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let cm: RegExpExecArray | null;
        while ((cm = classRe.exec(tagText)) !== null) {
          const rawClassVal = cm[1] ?? cm[2] ?? '';
          if (hasJsStringConcatenation(rawClassVal)) continue;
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
    if (
      !rawList ||
      rawList.includes('{') ||
      rawList.includes('${') ||
      rawList.includes('<%') ||
      hasJsStringConcatenation(rawList)
    ) {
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

  // 1. Scan HTML/JSX/Twig element opening tags carrying `class=` or `className=` without `data-sf=`
  const escapedAttr = attribute.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasAttrRe = new RegExp(
    `(?:(?:^|\\s)${escapedAttr}\\s*=|['"]${escapedAttr}['"]\\s*(?:=>|:)|\\b(?:sf_attrs|sf\\.attrs)\\s*\\()`
  );
  let i = 0;
  while (i < scanSrc.length) {
    const openIdx = scanSrc.indexOf('<', i);
    if (openIdx === -1) break;
    const nextCh = scanSrc[openIdx + 1];
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }
    const j = findHtmlTagClose(scanSrc, openIdx + 2);
    if (j === -1) break;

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

  // 2. Scan JS/TS `.className = ...` (single-line and Prettier-wrapped multi-line),
  // `.classList.add(...)`, `.classList.toggle(...)`, `.setAttribute("class", "...")`
  const scanStaticClassExprLiterals = (expr: string, baseOffset: number) => {
    const trimmed = expr.trim();
    if (!trimmed) return;
    const leadWs = expr.length - expr.trimStart().length;
    const ternary = findTopLevelTernary(expr);
    if (ternary) {
      scanStaticClassExprLiterals(
        expr.slice(ternary.qIdx + 1, ternary.cIdx),
        baseOffset + ternary.qIdx + 1
      );
      scanStaticClassExprLiterals(expr.slice(ternary.cIdx + 1), baseOffset + ternary.cIdx + 1);
      return;
    }
    let idx = leadWs;
    while (idx < expr.length) {
      const ch = expr[idx];
      if (ch === "'" || ch === '"') {
        const q = ch;
        const litStart = idx + 1;
        idx++;
        while (idx < expr.length) {
          if (expr[idx] === '\\') {
            idx += 2;
            continue;
          }
          if (expr[idx] === q) {
            const rawVal = expr.slice(litStart, idx);
            // Skip dynamic prefix/suffix concatenation fragments like `"badge-" + kind`
            let afterIdx = idx + 1;
            while (afterIdx < expr.length && /\s/.test(expr[afterIdx])) afterIdx++;
            const followedByPlus = expr[afterIdx] === '+';
            let beforeIdx = litStart - 2;
            while (beforeIdx >= 0 && /\s/.test(expr[beforeIdx])) beforeIdx--;
            const precededByPlus = beforeIdx >= 0 && expr[beforeIdx] === '+';
            if (
              !(followedByPlus && rawVal.endsWith('-')) &&
              !(precededByPlus && rawVal.startsWith('-'))
            ) {
              checkClassList(rawVal, baseOffset + litStart);
            }
            idx++;
            break;
          }
          idx++;
        }
        continue;
      }
      if (ch === '`') {
        idx++;
        while (idx < expr.length) {
          if (expr[idx] === '\\') {
            idx += 2;
            continue;
          }
          if (expr[idx] === '$' && expr[idx + 1] === '{') {
            const interp = readBalancedSlice(expr, idx + 1, '{', '}');
            if (interp) {
              idx = interp.endIndex;
              continue;
            }
          }
          if (expr[idx] === '`') {
            idx++;
            break;
          }
          idx++;
        }
        continue;
      }
      if (ch === '(' || ch === '[') {
        const slice = readBalancedSlice(expr, idx, ch, ch === '(' ? ')' : ']');
        if (slice) {
          scanStaticClassExprLiterals(slice.content, baseOffset + idx + 1);
          idx = slice.endIndex;
          continue;
        }
      }
      idx++;
    }
  };

  const classNameAssignRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\.className\s*\+?=(?!=)/g;
  let jm: RegExpExecArray | null;
  while ((jm = classNameAssignRe.exec(scanSrc)) !== null) {
    const varName = jm[1];
    if (nearbyWindowSetsDataSf(scanSrc, jm.index, varName, attribute)) continue;
    const rhsStart = jm.index + jm[0].length;
    const { expr } = readJsAssignmentExpr(scanSrc, rhsStart);
    if (!expr) continue;
    const exprOffset = scanSrc.indexOf(expr, rhsStart);
    if (exprOffset >= 0) {
      scanStaticClassExprLiterals(expr, exprOffset);
    }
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
  const keyedAttrRe = new RegExp(`['"]${escapedAttr}['"]\\s*(?:=>|:)\\s*(?:"([^"]*)"|'([^']*)')`);
  const slotAttrRe = /(?:^|\s)data-sf-slot\s*=\s*(?:"([^"]*)"|'([^']*)')/;

  const scanNorm = maskMarkupCommentsPreservingOffsets(norm);

  let i = 0;
  while (i < scanNorm.length) {
    const openIdx = scanNorm.indexOf('<', i);
    if (openIdx === -1) {
      const tail = scanNorm.slice(i);
      if (stack.length > 0 && (tail.includes('{') || tail.includes('<%') || tail.includes('@if'))) {
        stack[stack.length - 1].innerHasDynamicExpr = true;
      }
      break;
    }

    if (stack.length > 0 && openIdx > i) {
      const textBetween = scanNorm.slice(i, openIdx);
      if (textBetween.includes('{') || textBetween.includes('<%') || textBetween.includes('@if')) {
        stack[stack.length - 1].innerHasDynamicExpr = true;
      }
    }

    // Closing tag `</tagName>`
    if (scanNorm[openIdx + 1] === '/') {
      const closeGt = scanNorm.indexOf('>', openIdx + 2);
      if (closeGt === -1) break;
      const closeName = scanNorm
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

    const nextCh = scanNorm[openIdx + 1];
    if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
      i = openIdx + 1;
      continue;
    }

    // Read full opening tag respecting quotes and Twig `{{ ... }}` / `{% ... %}` blocks
    const j = findHtmlTagClose(scanNorm, openIdx + 2);
    if (j === -1) break;

    const tagText = scanNorm.slice(openIdx, j + 1);
    const nameMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(tagText);
    if (!nameMatch) {
      i = j + 1;
      continue;
    }

    const tagName = nameMatch[1].toLowerCase();
    const selfClosing = tagText.endsWith('/>') || VOID_HTML_TAGS.has(tagName);
    const sfMatch = attrValRe.exec(tagText) ?? keyedAttrRe.exec(tagText);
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

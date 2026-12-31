import {
  findTopLevelShorthandTernary,
  findTopLevelTernary,
  readBalancedSlice,
  readJsAssignmentExpr,
} from '../extractor/js-scan.js';
import {
  collectTwigSetBindings,
  extractTwigHtmlClasses,
  scanTwigExpressionTokens,
  stripTwigTrimMarkers,
} from '../extractor/twig.js';
import { isEscapedAt, splitTopLevel } from '../filters.js';
import { getAstLocation } from '../parser.js';
import type { RuleStatement, StarfallAST, StarfallDiagnostic } from '../types.js';
import {
  extractClassesFromSelectorHeader,
  getLineColAtOffset,
  isCssClassIdentStart,
  isIdentChar,
  maskCommentsPreservingOffsets,
  matchesAllowFilePattern,
  matchSimpleGlob,
  normalizeToggle,
  type StarfallNoContainerOpacityRule,
  type StarfallUnusedCssSelectorsRule,
} from './shared.js';

export {
  findUnusedStarfallSymbols,
  removeUnusedThemeTokens,
  type FindUnusedSymbolsOptions,
  type UnusedSymbolsReport,
} from './unused-symbols.js';

function collectMarkupClassAndIdRefs(
  markupContents: readonly string[],
  includeDomQueries: boolean,
  extraIdPropertyNames: readonly string[] = [],
  extraClassPropertyNames: readonly string[] = []
): {
  classes: Set<string>;
  ids: Set<string>;
  dynamicPrefixes: Set<string>;
  dynamicSuffixes: Set<string>;
} {
  const classes = new Set<string>();
  const ids = new Set<string>();
  const dynamicPrefixes = new Set<string>();
  const dynamicSuffixes = new Set<string>();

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

  const addDynamicSuffix = (raw: string) => {
    const m = /^(-[a-zA-Z0-9_-]+)/.exec(raw.trim());
    if (m) dynamicSuffixes.add(m[1]);
  };

  const scanTemplateLiteralBody = (tplBody: string, intoClasses: boolean) => {
    let i = 0;
    let chunk = '';
    let afterInterp = false;

    const flushChunk = (followedByInterp: boolean) => {
      if (!chunk) {
        afterInterp = false;
        return;
      }
      if (afterInterp && !/^\s/.test(chunk)) {
        const firstWs = chunk.search(/\s/);
        const headTok = firstWs >= 0 ? chunk.slice(0, firstWs) : chunk;
        if (
          headTok.length > 1 &&
          (headTok.startsWith('-') || headTok.startsWith('_')) &&
          /^[-_][a-zA-Z0-9_-]+$/.test(headTok)
        ) {
          dynamicSuffixes.add(headTok);
        }
      }
      if (followedByInterp && !/\s$/.test(chunk)) {
        let lastWs = -1;
        for (let k = chunk.length - 1; k >= 0; k--) {
          if (chunk[k] === ' ' || chunk[k] === '\t' || chunk[k] === '\n' || chunk[k] === '\r') {
            lastWs = k;
            break;
          }
        }
        const tailTok = chunk.slice(lastWs + 1);
        if (
          tailTok.length > 1 &&
          (tailTok.endsWith('-') || tailTok.endsWith('_')) &&
          /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(tailTok)
        ) {
          dynamicPrefixes.add(tailTok);
        }
      }
      if (intoClasses) {
        const tokens = chunk.split(/\s+/);
        for (let idx = 0; idx < tokens.length; idx++) {
          const tok = tokens[idx].trim();
          if (!tok) continue;
          // Skip partial dynamic suffixes (e.g. `${prefix}-inline-del`, `${prefix}_item`)
          if (idx === 0 && afterInterp && !/^\s/.test(chunk)) {
            if (tok.startsWith('-') || tok.startsWith('_')) continue;
          }
          // Skip partial dynamic prefixes ending with `-` or `_` (e.g. `member-tone-${tone}`, `icon_${kind}`),
          // while retaining complete static classes before leading-space interpolations (`shape${sel}`, `radio${on ? ' on' : ''}`, #164.2)
          if (idx === tokens.length - 1 && followedByInterp && !/\s$/.test(chunk)) {
            if (tok.endsWith('-') || tok.endsWith('_')) continue;
          }
          if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(tok)) classes.add(tok);
        }
      }
      chunk = '';
    };

    while (i < tplBody.length) {
      if (tplBody[i] === '\\') {
        chunk += tplBody[i + 1] ?? '';
        i += 2;
        continue;
      }
      if (tplBody[i] === '$' && tplBody[i + 1] === '{') {
        flushChunk(true);
        const interp = readBalancedSlice(tplBody, i + 1, '{', '}');
        if (interp) {
          if (intoClasses) scanJsClassExpr(interp.content);
          i = interp.endIndex;
          afterInterp = true;
          continue;
        }
      }
      chunk += tplBody[i];
      i++;
    }
    flushChunk(false);
  };

  const scanJsClassExpr = (rawExpr: string) => {
    const expr = rawExpr.trim();
    if (!expr) return;
    const commaParts = splitTopLevel(expr, ',');
    if (commaParts.length > 1) {
      for (const p of commaParts) scanJsClassExpr(p);
      return;
    }
    const ternary = findTopLevelTernary(expr);
    if (ternary) {
      scanJsClassExpr(expr.slice(ternary.qIdx + 1, ternary.cIdx));
      scanJsClassExpr(expr.slice(ternary.cIdx + 1));
      return;
    }
    const shortQIdx = findTopLevelShorthandTernary(expr);
    if (shortQIdx > 0) {
      scanJsClassExpr(expr.slice(shortQIdx + 1));
      return;
    }
    const htmlClassesMatch = /\bhtml_classes\s*\(/.exec(expr);
    if (htmlClassesMatch) {
      const openParen = htmlClassesMatch.index + htmlClassesMatch[0].length - 1;
      const slice = readBalancedSlice(expr, openParen, '(', ')');
      if (slice) {
        extractTwigHtmlClasses(slice.content, addClassTokens);
      }
    }
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (ch === "'" || ch === '"') {
        const q = ch;
        let buf = '';
        i++;
        while (i < expr.length) {
          if (expr[i] === '\\') {
            buf += expr[i + 1] ?? '';
            i += 2;
            continue;
          }
          if (expr[i] === q) {
            i++;
            break;
          }
          buf += expr[i];
          i++;
        }
        addClassTokens(buf);
        continue;
      }
      if (ch === '`') {
        const start = i + 1;
        i++;
        while (i < expr.length) {
          if (expr[i] === '\\') {
            i += 2;
            continue;
          }
          if (expr[i] === '$' && expr[i + 1] === '{') {
            const interp = readBalancedSlice(expr, i + 1, '{', '}');
            if (interp) {
              i = interp.endIndex;
              continue;
            }
          }
          if (expr[i] === '`') {
            scanTemplateLiteralBody(expr.slice(start, i), true);
            i++;
            break;
          }
          i++;
        }
        continue;
      }
      if (ch === '(' || ch === '[') {
        const slice = readBalancedSlice(expr, i, ch, ch === '(' ? ')' : ']');
        if (slice) {
          scanJsClassExpr(slice.content);
          i = slice.endIndex;
          continue;
        }
      }
      i++;
    }
  };

  const customIdPropSet = new Set(extraIdPropertyNames.map((p) => p.trim()).filter(Boolean));
  const isIdPropName = (propName: string): boolean => {
    if (propName === 'id' || customIdPropSet.has(propName)) return true;
    return /^[a-zA-Z_$][a-zA-Z0-9_$]*(?:Id|_id)$/.test(propName);
  };
  const customClassPropSet = new Set(extraClassPropertyNames.map((p) => p.trim()).filter(Boolean));
  const isClassPropName = (propName: string): boolean => {
    if (propName === 'className' || propName === 'class' || customClassPropSet.has(propName)) {
      return true;
    }
    return /^[a-zA-Z_$][a-zA-Z0-9_$]*(?:ClassName|_class_name)$/.test(propName);
  };

  for (const rawContent of markupContents) {
    const norm = rawContent.replace(/\r\n?/g, '\n');
    const masked = maskCommentsPreservingOffsets(norm);
    const twigBindings = collectTwigSetBindings(masked);

    // HTML/JSX/Twig class="..." / className="..." (steps across balanced `${...}`, `{{ ... }}`, and `{% ... %}`)
    const htmlClassOpenRe = /(?:^|\s)(?:class|className)\s*=\s*(["'])/g;
    let m: RegExpExecArray | null;
    while ((m = htmlClassOpenRe.exec(masked)) !== null) {
      const q = m[1];
      const start = htmlClassOpenRe.lastIndex;
      let pos = start;
      let end = -1;
      while (pos < masked.length) {
        if (masked[pos] === '\\') {
          pos += 2;
          continue;
        }
        if (masked[pos] === '$' && masked[pos + 1] === '{') {
          const interp = readBalancedSlice(masked, pos + 1, '{', '}');
          if (interp) {
            pos = interp.endIndex;
            continue;
          }
        }
        if (masked[pos] === '{' && masked[pos + 1] === '{') {
          const closeIdx = masked.indexOf('}}', pos + 2);
          if (closeIdx >= 0) {
            pos = closeIdx + 2;
            continue;
          }
        }
        if (masked[pos] === '{' && masked[pos + 1] === '%') {
          const closeIdx = masked.indexOf('%}', pos + 2);
          if (closeIdx >= 0) {
            pos = closeIdx + 2;
            continue;
          }
        }
        if (masked[pos] === q) {
          end = pos;
          break;
        }
        pos++;
      }
      if (end < 0) continue;
      htmlClassOpenRe.lastIndex = end + 1;
      const val = masked.slice(start, end);
      if (val.includes('${')) {
        scanTemplateLiteralBody(val, true);
      } else if (val.includes('{{') || val.includes('{%')) {
        // Parse Twig/Mustache `{{ expr }}` string branches and strip `{% ... %}` control tags
        let staticPart = '';
        let cursor = 0;
        while (cursor < val.length) {
          if (val[cursor] === '{' && val[cursor + 1] === '{') {
            const closeIdx = val.indexOf('}}', cursor + 2);
            if (closeIdx >= 0) {
              staticPart += ' ';
              const innerTwigExpr = stripTwigTrimMarkers(val.slice(cursor + 2, closeIdx));
              scanJsClassExpr(innerTwigExpr);
              if (twigBindings.size > 0) {
                const resolvedTwig = new Set<string>();
                scanTwigExpressionTokens(innerTwigExpr, resolvedTwig, twigBindings);
                for (const tok of resolvedTwig) addClassTokens(tok);
              }
              cursor = closeIdx + 2;
              continue;
            }
          }
          if (val[cursor] === '{' && val[cursor + 1] === '%') {
            const closeIdx = val.indexOf('%}', cursor + 2);
            if (closeIdx >= 0) {
              staticPart += ' ';
              cursor = closeIdx + 2;
              continue;
            }
          }
          staticPart += val[cursor];
          cursor++;
        }
        addClassTokens(staticPart);
      } else {
        addClassTokens(val);
      }
    }

    // Stimulus CSS class hooks (`data-<controller>-<name>-class="is-open active"`)
    const stimulusDataAttrRe = /(?:^|\s)data-([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    while ((m = stimulusDataAttrRe.exec(masked)) !== null) {
      if (m[1].endsWith('-class') && m[1].length > '-class'.length) {
        addClassTokens(m[2] ?? m[3] ?? '');
      }
    }

    const jsxClassExprRe = /(?:^|\s)(?:class|className)\s*=\s*\{/g;
    while ((m = jsxClassExprRe.exec(masked)) !== null) {
      const openBrace = m.index + m[0].length - 1;
      const slice = readBalancedSlice(masked, openBrace, '{', '}');
      if (slice) scanJsClassExpr(slice.content);
    }

    const htmlIdRe = /(?:^|\s)id\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    while ((m = htmlIdRe.exec(masked)) !== null) {
      const val = (m[1] ?? m[2] ?? '').trim();
      if (val.includes('${')) {
        addDynamicPrefix(val.slice(0, val.indexOf('${')));
        const closeBrace = val.indexOf('}', val.indexOf('${') + 2);
        if (closeBrace >= 0) addDynamicSuffix(val.slice(closeBrace + 1));
      } else if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(val)) {
        ids.add(val);
      }
    }

    // Imperative `.className = ...` / `.className += ...` (supports ternaries, array joins, and multi-token template literals, #148)
    const impClassNameRe = /\.className\s*\+?=(?!=)/g;
    while ((m = impClassNameRe.exec(masked)) !== null) {
      const { expr } = readJsAssignmentExpr(masked, m.index + m[0].length);
      if (expr) {
        scanJsClassExpr(expr);
        if (twigBindings.size > 0) {
          const resolvedTwig = new Set<string>();
          scanTwigExpressionTokens(expr, resolvedTwig, twigBindings);
          for (const tok of resolvedTwig) addClassTokens(tok);
        }
      }
    }

    const impClassListRe = /\.classList\.(?:add|remove|toggle|replace|contains)\s*\(/g;
    while ((m = impClassListRe.exec(masked)) !== null) {
      const slice = readBalancedSlice(masked, m.index + m[0].length - 1, '(', ')');
      if (slice) scanJsClassExpr(slice.content);
    }

    const setClassAttrRe = /\.setAttribute\s*\(\s*['"]class['"]\s*,/g;
    while ((m = setClassAttrRe.exec(masked)) !== null) {
      const openParen = masked.indexOf('(', m.index);
      const slice = readBalancedSlice(masked, openParen, '(', ')');
      if (slice) {
        const comma = slice.content.indexOf(',');
        if (comma >= 0) scanJsClassExpr(slice.content.slice(comma + 1));
      }
    }

    const idAssignRe =
      /(?:\.id\s*=\s*|\.setAttribute\s*\(\s*['"]id['"]\s*,\s*|\.getElementById\s*\(\s*)(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
    while ((m = idAssignRe.exec(masked)) !== null) {
      const val = (m[1] ?? m[2] ?? m[3] ?? '').trim();
      if (val.includes('${')) {
        addDynamicPrefix(val.slice(0, val.indexOf('${')));
      } else if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(val)) {
        ids.add(val);
      }
    }

    // Factory object-literal ID properties like `{ backdropId: "settings-backdrop", cardId: "settings-card" }` (#148)
    const objIdPropRe = /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:\s*(?:"([^"]*)"|'([^']*)')/g;
    while ((m = objIdPropRe.exec(masked)) !== null) {
      const propName = m[1];
      const val = (m[2] ?? m[3] ?? '').trim();
      if (isIdPropName(propName) && /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(val)) {
        ids.add(val);
      }
    }

    // Object-literal / PHP-array class properties such as Monaco decoration descriptors
    // (`{ className: "changes-line-added", inlineClassName: "...", glyphMarginClassName: "..." }`)
    // and keyed `class` properties (`{ class: "card-row" }`, `['class' => 'card-row']`) (#171)
    const objClassPropRe =
      /(?:"([a-zA-Z_$][a-zA-Z0-9_$]*)"|'([a-zA-Z_$][a-zA-Z0-9_$]*)'|\b([a-zA-Z_$][a-zA-Z0-9_$]*))\s*(?:=>|:)/g;
    while ((m = objClassPropRe.exec(masked)) !== null) {
      const propName = m[1] ?? m[2] ?? m[3] ?? '';
      if (!isClassPropName(propName)) continue;
      let prevIdx = m.index - 1;
      while (prevIdx >= 0 && /\s/.test(masked[prevIdx])) prevIdx--;
      const prevCh = prevIdx >= 0 ? masked[prevIdx] : '';
      if (prevCh !== '{' && prevCh !== ',' && prevCh !== '[') continue;
      const { expr } = readJsAssignmentExpr(masked, m.index + m[0].length);
      if (expr) {
        scanJsClassExpr(expr);
        if (twigBindings.size > 0) {
          const resolvedTwig = new Set<string>();
          scanTwigExpressionTokens(expr, resolvedTwig, twigBindings);
          for (const tok of resolvedTwig) addClassTokens(tok);
        }
      }
    }

    // Scan all template literals across the file for dynamic class prefixes & suffixes
    // (e.g. `` `codicon member-tone-${tone}` ``, `` `${prefix}-inline-del` ``) (#148)
    let ti = 0;
    while (ti < masked.length) {
      const ch = masked[ti];
      if (ch === "'" || ch === '"') {
        const q = ch;
        ti++;
        while (ti < masked.length) {
          if (masked[ti] === '\\') {
            ti += 2;
            continue;
          }
          if (masked[ti] === q) {
            ti++;
            break;
          }
          ti++;
        }
        continue;
      }
      if (ch === '`') {
        const start = ti + 1;
        ti++;
        while (ti < masked.length) {
          if (masked[ti] === '\\') {
            ti += 2;
            continue;
          }
          if (masked[ti] === '$' && masked[ti + 1] === '{') {
            const interp = readBalancedSlice(masked, ti + 1, '{', '}');
            if (interp) {
              ti = interp.endIndex;
              continue;
            }
          }
          if (masked[ti] === '`') {
            const body = masked.slice(start, ti);
            if (body.includes('${')) {
              scanTemplateLiteralBody(body, false);
            }
            ti++;
            break;
          }
          ti++;
        }
        continue;
      }
      ti++;
    }

    const dynConcatRe = /['"]([a-zA-Z_-][a-zA-Z0-9_-]*-)['"]\s*\+/g;
    while ((m = dynConcatRe.exec(masked)) !== null) {
      dynamicPrefixes.add(m[1]);
    }
    const dynSuffixConcatRe = /\+\s*['"](-[a-zA-Z0-9_-]+)['"]/g;
    while ((m = dynSuffixConcatRe.exec(masked)) !== null) {
      dynamicSuffixes.add(m[1]);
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

  return { classes, ids, dynamicPrefixes, dynamicSuffixes };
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
  const includeTemplateDescendants = cfg.includeTemplateDescendants !== false;

  const refs = collectMarkupClassAndIdRefs(
    markupContents,
    includeDomQueries,
    cfg.idPropertyNames,
    cfg.classPropertyNames
  );
  const diagnostics: StarfallDiagnostic[] = [];

  const isIgnored = (kind: 'class' | 'id', name: string, token: string): boolean => {
    for (const rawPref of ignorePrefixes) {
      const pref = rawPref.replace(/^[.#]/, '').replace(/\*$/, '');
      if (pref && name.startsWith(pref)) return true;
    }
    for (const dynPref of refs.dynamicPrefixes) {
      if (name.startsWith(dynPref) && name.length > dynPref.length) return true;
    }
    for (const dynSuf of refs.dynamicSuffixes) {
      if (name.endsWith(dynSuf) && name.length > dynSuf.length) return true;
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

        const isTemplateBlock =
          lower.startsWith('@template ') ||
          lower.startsWith('@template(') ||
          lower.startsWith('@abstract template ') ||
          lower.startsWith('@abstract template(') ||
          lower.startsWith('@blueprint ') ||
          lower.startsWith('@blueprint(');
        const isNonCss =
          lower === '@theme' ||
          lower.startsWith('@theme ') ||
          (!includeTemplateDescendants && isTemplateBlock) ||
          lower.startsWith('@macro ') ||
          lower.startsWith('@macro(') ||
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

import { isEscapedAt } from '../filters.js';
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
  type UnusedSymbolsReport,
} from './unused-symbols.js';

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

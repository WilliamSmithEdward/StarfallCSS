import { matchesTemplateSafelist, matchSafelistPattern } from '../compiler/selectors.js';
import { extractTokensFromContent } from '../extractor.js';
import { getAstLocation } from '../parser.js';
import { tokenToCssVarName } from '../theme.js';
import type { RuleStatement, StarfallAST } from '../types.js';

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

export interface FindUnusedSymbolsOptions {
  /** Treat tokens consumed by `sf.reset` (`font.sans`, `color.fg`, `color.bg`, `color.border-strong`, `color.focus` / fallback `color.primary`) as used (`#161.3`). */
  includeReset?: boolean;
  /** Treat `$color.focus` (and `$color.primary` when `$color.focus` is omitted) as consumed by `includeFocusReset`. */
  includeFocusReset?: boolean;
  /** Safelist patterns (`"tpl"`, `"tpl:*"`, `"kf-*"`) pinning dynamic templates/keyframes as used (`#171`). */
  safelist?: string[];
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
  attribute: string = 'data-sf',
  options: FindUnusedSymbolsOptions = {}
): UnusedSymbolsReport {
  const usedTemplates = new Set<string>();
  const usedMacros = new Set<string>();
  const usedTokens = new Set<string>();

  const declaresFocusColor = ast.themes.some((blk) => Object.hasOwn(blk.tokens, 'color.focus'));

  if (options.includeReset) {
    for (const resetTok of [
      'font.sans',
      'color.fg',
      'color.bg',
      'color.border-strong',
      'color.focus',
    ]) {
      usedTokens.add(resetTok);
      usedTokens.add(`var:${tokenToCssVarName(resetTok)}`);
    }
    if (!declaresFocusColor) {
      usedTokens.add('color.primary');
      usedTokens.add('var:--sf-color-primary');
    }
  }

  if (options.includeFocusReset) {
    usedTokens.add('color.focus');
    usedTokens.add('var:--sf-color-focus');
    if (!declaresFocusColor) {
      usedTokens.add('color.primary');
      usedTokens.add('var:--sf-color-primary');
    }
  }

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

  for (const kf of ast.keyframes ?? []) {
    collectStatementRefs(
      [{ kind: 'declaration', property: 'kf', value: kf.body }],
      usedTemplates,
      usedMacros,
      usedTokens
    );
  }

  // Expand transitive macro-to-macro references first so we know every reachable macro
  const macroQueue = [...usedMacros];
  const visitedUsedMacros = new Set<string>(usedMacros);
  while (macroQueue.length > 0) {
    const mName = macroQueue.shift()!;
    const mac = Object.hasOwn(ast.macros, mName) ? ast.macros[mName] : undefined;
    if (!mac) continue;
    const nestedMacros = new Set<string>();
    collectStatementRefs(mac.statements, usedTemplates, nestedMacros, usedTokens);
    for (const nm of nestedMacros) {
      usedMacros.add(nm);
      if (!visitedUsedMacros.has(nm)) {
        visitedUsedMacros.add(nm);
        macroQueue.push(nm);
      }
    }
  }

  for (const macro of Object.values(ast.macros)) {
    collectStatementRefs(macro.statements, usedTemplates, usedMacros, usedTokens);
    if (usedMacros.has(macro.name)) {
      for (const param of macro.params) {
        if (param.defaultValue) {
          collectStatementRefs(
            [{ kind: 'declaration', property: param.name, value: param.defaultValue }],
            usedTemplates,
            usedMacros,
            usedTokens
          );
        }
      }
    }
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

  const safelistPatterns = (options.safelist ?? []).map((s) => s.trim()).filter(Boolean);

  const unusedTemplates: UnusedSymbolsReport['unusedTemplates'] = [];
  for (const tplName of ast.templateOrder) {
    const tpl = ast.templates[tplName];
    if (!tpl || tpl.isStdlib) continue;
    if (
      !usedTemplates.has(tplName) &&
      !(
        safelistPatterns.length > 0 &&
        !tpl.isAbstract &&
        matchesTemplateSafelist(tplName, safelistPatterns)
      )
    ) {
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
    if (
      !usedKeyframeNames.has(kf.name) &&
      !safelistPatterns.some((pat) => matchSafelistPattern(kf.name, pat))
    ) {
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

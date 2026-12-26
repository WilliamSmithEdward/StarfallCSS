import { resolveThemePalettes } from '../compiler.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  tokenizeAttributeValue,
} from '../extractor.js';
import { getAstLocation } from '../parser.js';
import { tokenToCssVarName } from '../theme.js';
import type { RuleStatement, StarfallAST, TemplateNode } from '../types.js';
import { resolveUtilityToken } from '../utilities.js';

/* ============================================================================
 * 2. Blast-Radius & Inheritance Impact Graph (`starfall impact`, #116.2)
 * ============================================================================ */

export interface ImpactTemplateConsumer {
  name: string;
  relation:
    'extends' | 'use' | 'nested-use' | 'include' | 'token-ref' | 'implements' | 'extends-interface';
  file?: string;
  line?: number;
  overriddenBlocks: string[];
  parentSplicedBlocks: string[];
}

export interface ImpactMarkupReference {
  file: string;
  line: number;
  column: number;
  matchedSymbol: string;
  rawAttribute: string;
}

export interface StarfallImpactResult {
  found: boolean;
  symbol: string;
  kind: 'template' | 'interface' | 'macro' | 'token' | 'unknown';
  definition?: { file?: string; line?: number };
  directConsumers: ImpactTemplateConsumer[];
  transitiveTemplates: string[];
  markupReferences: ImpactMarkupReference[];
  healthHints: string[];
}

function stmtsContainCall(
  stmts: RuleStatement[],
  kind: 'use' | 'include',
  target: string
): boolean {
  for (const s of stmts) {
    if (s.kind === kind && s.name === target) return true;
    if (
      (s.kind === 'nested' || s.kind === 'for' || s.kind === 'each') &&
      stmtsContainCall(s.statements, kind, target)
    ) {
      return true;
    }
  }
  return false;
}

function stmtsContainToken(stmts: RuleStatement[], tokenKey: string, cssVar: string): boolean {
  const needle = `$${tokenKey}`;
  for (const s of stmts) {
    if (s.kind === 'declaration') {
      if (s.value.includes(needle) || s.value.includes(cssVar)) return true;
    } else if (s.kind === 'nested' || s.kind === 'for' || s.kind === 'each') {
      if (stmtsContainToken(s.statements, tokenKey, cssVar)) return true;
    }
  }
  return false;
}

function allTemplateStatements(tpl: TemplateNode): RuleStatement[] {
  const out: RuleStatement[] = [...tpl.baseStatements];
  for (const b of Object.values(tpl.blocks)) out.push(...b.statements);
  for (const v of tpl.variants) {
    out.push(...v.statements);
    for (const sl of v.slots ?? []) out.push(...sl.statements);
  }
  for (const st of tpl.states) {
    out.push(...st.statements);
    for (const sl of st.slots ?? []) out.push(...sl.statements);
  }
  for (const sl of tpl.slots) {
    out.push(...sl.statements);
    for (const sb of Object.values(sl.blocks ?? {})) out.push(...sb.statements);
  }
  return out;
}

function offsetToLineColImpact(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let column = 1;
  const lim = Math.min(offset, text.length);
  for (let i = 0; i < lim; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

/**
 * Computes the transitive blast-radius and inheritance impact graph for a `@template`,
 * `@macro`, or `$token` (`starfall impact <symbol>`, `#116.2`).
 */
export function analyzeSymbolImpact(
  ast: StarfallAST,
  rawSymbol: string,
  markupFiles: ReadonlyArray<{ file: string; content: string }>,
  options: { attribute?: string } = {}
): StarfallImpactResult {
  const attribute = options.attribute ?? 'data-sf';
  const trimmed = rawSymbol.trim();
  const cleanToken = trimmed.replace(/^\$/, '');

  const palettes = resolveThemePalettes(ast);
  const interfaces = ast.interfaces ?? {};
  const isToken =
    trimmed.startsWith('$') ||
    (!Object.hasOwn(ast.templates, trimmed) &&
      !Object.hasOwn(interfaces, trimmed) &&
      !Object.hasOwn(ast.macros, trimmed) &&
      (Object.hasOwn(palettes.light, cleanToken) || Object.hasOwn(palettes.dark, cleanToken)));
  const isTemplate = !isToken && Object.hasOwn(ast.templates, trimmed);
  const isInterface = !isToken && !isTemplate && Object.hasOwn(interfaces, trimmed);
  const isMacro = !isToken && !isTemplate && !isInterface && Object.hasOwn(ast.macros, trimmed);

  if (!isTemplate && !isInterface && !isMacro && !isToken) {
    return {
      found: false,
      symbol: trimmed,
      kind: 'unknown',
      directConsumers: [],
      transitiveTemplates: [],
      markupReferences: [],
      healthHints: [],
    };
  }

  const kind: StarfallImpactResult['kind'] = isTemplate
    ? 'template'
    : isInterface
      ? 'interface'
      : isMacro
        ? 'macro'
        : 'token';

  const directConsumers: ImpactTemplateConsumer[] = [];
  const seedTemplates = new Set<string>();
  let definition: { file?: string; line?: number } | undefined;

  if (isTemplate) {
    const defNode = ast.templates[trimmed];
    const loc = getAstLocation(defNode);
    definition = loc ? { file: loc.file, line: loc.line } : undefined;
    seedTemplates.add(trimmed);

    for (const tpl of Object.values(ast.templates)) {
      if (tpl.name === trimmed || tpl.isStdlib) continue;
      const locTpl = getAstLocation(tpl);
      const overriddenBlocks: string[] = [];
      const parentSplicedBlocks: string[] = [];
      for (const bName of tpl.blockOrder) {
        const blk = tpl.blocks[bName];
        if (!blk) continue;
        overriddenBlocks.push(bName);
        if (blk.statements.some((s) => s.kind === 'parent')) {
          parentSplicedBlocks.push(bName);
        }
      }

      if (tpl.extends === trimmed) {
        directConsumers.push({
          name: tpl.name,
          relation: 'extends',
          file: locTpl?.file,
          line: locTpl?.line,
          overriddenBlocks,
          parentSplicedBlocks,
        });
        seedTemplates.add(tpl.name);
      } else if (tpl.uses.includes(trimmed)) {
        directConsumers.push({
          name: tpl.name,
          relation: 'use',
          file: locTpl?.file,
          line: locTpl?.line,
          overriddenBlocks: [],
          parentSplicedBlocks: [],
        });
        seedTemplates.add(tpl.name);
      } else if (stmtsContainCall(allTemplateStatements(tpl), 'use', trimmed)) {
        directConsumers.push({
          name: tpl.name,
          relation: 'nested-use',
          file: locTpl?.file,
          line: locTpl?.line,
          overriddenBlocks: [],
          parentSplicedBlocks: [],
        });
        seedTemplates.add(tpl.name);
      }
    }
  } else if (isInterface) {
    const defIface = interfaces[trimmed];
    const loc = getAstLocation(defIface);
    definition = loc ? { file: loc.file, line: loc.line } : undefined;

    // Collect descendant interfaces extending `trimmed`
    const matchingIfaces = new Set<string>([trimmed]);
    let ifaceGrew = true;
    while (ifaceGrew) {
      ifaceGrew = false;
      for (const childIface of Object.values(interfaces)) {
        if (matchingIfaces.has(childIface.name)) continue;
        if ((childIface.extends ?? []).some((p) => matchingIfaces.has(p))) {
          matchingIfaces.add(childIface.name);
          ifaceGrew = true;
          const childLoc = getAstLocation(childIface);
          directConsumers.push({
            name: childIface.name,
            relation: 'extends-interface',
            file: childLoc?.file,
            line: childLoc?.line,
            overriddenBlocks: [],
            parentSplicedBlocks: [],
          });
        }
      }
    }

    for (const tpl of Object.values(ast.templates)) {
      if (tpl.isStdlib) continue;
      if ((tpl.implements ?? []).some((imp) => matchingIfaces.has(imp))) {
        const locTpl = getAstLocation(tpl);
        directConsumers.push({
          name: tpl.name,
          relation: 'implements',
          file: locTpl?.file,
          line: locTpl?.line,
          overriddenBlocks: [],
          parentSplicedBlocks: [],
        });
        seedTemplates.add(tpl.name);
      }
    }
  } else if (isMacro) {
    const defMacro = ast.macros[trimmed];
    const loc = getAstLocation(defMacro);
    definition = loc ? { file: loc.file, line: loc.line } : undefined;

    for (const tpl of Object.values(ast.templates)) {
      if (tpl.isStdlib) continue;
      const stmts = allTemplateStatements(tpl);
      if (stmtsContainCall(stmts, 'include', trimmed) || stmtsContainCall(stmts, 'use', trimmed)) {
        const locTpl = getAstLocation(tpl);
        directConsumers.push({
          name: tpl.name,
          relation: 'include',
          file: locTpl?.file,
          line: locTpl?.line,
          overriddenBlocks: [],
          parentSplicedBlocks: [],
        });
        seedTemplates.add(tpl.name);
      }
    }
  } else if (isToken) {
    const cssVar = tokenToCssVarName(cleanToken);
    for (const themeBlk of ast.themes) {
      if (Object.hasOwn(themeBlk.tokens, cleanToken)) {
        const loc = getAstLocation(themeBlk);
        definition = loc ? { file: loc.file, line: loc.line } : undefined;
        break;
      }
    }
    for (const tpl of Object.values(ast.templates)) {
      if (tpl.isStdlib) continue;
      if (stmtsContainToken(allTemplateStatements(tpl), cleanToken, cssVar)) {
        const locTpl = getAstLocation(tpl);
        directConsumers.push({
          name: tpl.name,
          relation: 'token-ref',
          file: locTpl?.file,
          line: locTpl?.line,
          overriddenBlocks: [],
          parentSplicedBlocks: [],
        });
        seedTemplates.add(tpl.name);
      }
    }
  }

  // Compute transitive closure of downstream templates (extends / @use / nested @use)
  const transitiveSet = new Set<string>(seedTemplates);
  let grew = true;
  while (grew) {
    grew = false;
    for (const tpl of Object.values(ast.templates)) {
      if (tpl.isStdlib || transitiveSet.has(tpl.name)) continue;
      const depends =
        (tpl.extends && transitiveSet.has(tpl.extends)) ||
        tpl.uses.some((u) => transitiveSet.has(u)) ||
        [...transitiveSet].some((t) => stmtsContainCall(allTemplateStatements(tpl), 'use', t));
      if (depends) {
        transitiveSet.add(tpl.name);
        grew = true;
      }
    }
  }

  const markupReferences: ImpactMarkupReference[] = [];
  const cssVarForToken = isToken ? tokenToCssVarName(cleanToken) : '';

  for (const { file, content } of markupFiles) {
    const norm = content.replace(/\r\n?/g, '\n');
    const spans = extractCheckableSpans(norm, attribute);
    for (const span of spans) {
      const tokens = tokenizeAttributeValue(span.attrValue).flatMap((t) => expandGroupedTokens(t));
      for (const tok of tokens) {
        const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
        if (transitiveSet.has(base)) {
          const pos = offsetToLineColImpact(norm, span.offset);
          markupReferences.push({
            file,
            line: pos.line,
            column: pos.column,
            matchedSymbol: base,
            rawAttribute: span.attrValue,
          });
          break;
        }
      }
    }
    if (isToken && cssVarForToken) {
      let idx = norm.indexOf(cssVarForToken);
      while (idx !== -1) {
        const pos = offsetToLineColImpact(norm, idx);
        markupReferences.push({
          file,
          line: pos.line,
          column: pos.column,
          matchedSymbol: cssVarForToken,
          rawAttribute: cssVarForToken,
        });
        idx = norm.indexOf(cssVarForToken, idx + cssVarForToken.length);
      }
    }
  }

  const healthHints: string[] = [];
  if (isTemplate && directConsumers.length === 0 && markupReferences.length === 1) {
    const onlyRef = markupReferences[0];
    const toks = tokenizeAttributeValue(onlyRef.rawAttribute).flatMap((t) =>
      expandGroupedTokens(t)
    );
    const overrideCount = toks.filter((t) => resolveUtilityToken(t) !== null).length;
    if (overrideCount >= 4) {
      healthHints.push(
        `Template "${trimmed}" has only 1 usage (${onlyRef.file}:${onlyRef.line}) with ${overrideCount} inline utility overrides. Consider consolidating overrides into the template or simplifying the abstraction.`
      );
    }
  }
  if (isTemplate && directConsumers.length === 0 && markupReferences.length === 0) {
    healthHints.push(`Template "${trimmed}" has 0 template subclasses and 0 markup references.`);
  }

  return {
    found: true,
    symbol: trimmed,
    kind,
    definition,
    directConsumers,
    transitiveTemplates: [...transitiveSet].sort((a, b) => a.localeCompare(b)),
    markupReferences,
    healthHints,
  };
}

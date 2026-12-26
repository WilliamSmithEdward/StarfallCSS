import { compileStarfallAst, resolveThemePalettes } from './compiler.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  extractTokensFromContent,
  tokenizeAttributeValue,
} from './extractor.js';
import { evaluateValueExpression, isEscapedAt } from './filters.js';
import { formatUnifiedDiff } from './formatter.js';
import { getAstLocation, parseStarfall } from './parser.js';
import { tokenToCssVarName } from './theme.js';
import { generateTypesFromAst, inspectStarfallSchema } from './typegen.js';
import type {
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallLayerTier,
  TemplateNode,
} from './types.js';
import { resolveUtilityToken } from './utilities.js';

/* ============================================================================
 * 1. Atomic Cross-File Refactoring (`starfall refactor rename`, #116.1)
 * ============================================================================ */

export type StarfallRefactorKind =
  'template' | 'variant' | 'slot' | 'macro' | 'token' | 'interface';

export interface RefactorFileChange {
  file: string;
  replacements: number;
  before: string;
  after: string;
  diff: string;
}

export interface StarfallRefactorResult {
  kind: StarfallRefactorKind;
  oldName: string;
  newName: string;
  totalReplacements: number;
  changedFiles: number;
  files: RefactorFileChange[];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceTokenInAttributeString(
  rawAttr: string,
  oldTok: string,
  newTok: string,
  kind: StarfallRefactorKind
): { updated: string; count: number } {
  let count = 0;
  let out = rawAttr;
  const escaped = escapeRegExp(oldTok);

  if (kind === 'template') {
    // Match bare token `old` or parameterized call `old(...)` on whitespace / pipe / paren boundaries
    const re = new RegExp(`(^|[\\s|(])(${escaped})(?=$|[\\s|)(])`, 'g');
    out = out.replace(re, (_, pre: string) => {
      count++;
      return `${pre}${newTok}`;
    });
  } else if (kind === 'slot') {
    const oldSlot = oldTok.startsWith('@') ? oldTok : `@${oldTok}`;
    const newSlot = newTok.startsWith('@') ? newTok : `@${newTok}`;
    const re = new RegExp(`(^|[\\s|(])(${escapeRegExp(oldSlot)})(?=$|[\\s|)])`, 'g');
    out = out.replace(re, (_, pre: string) => {
      count++;
      return `${pre}${newSlot}`;
    });
  } else if (kind === 'variant') {
    // Match bare variant `old` or scoped `group:old`
    const re = new RegExp(`(^|[\\s|(:])(${escaped})(?=$|[\\s|)])`, 'g');
    out = out.replace(re, (_, pre: string) => {
      count++;
      return `${pre}${newTok}`;
    });
  }
  return { updated: out, count };
}

function replaceWholeIdent(
  text: string,
  oldName: string,
  newName: string,
  isIdentChar: (ch: string | undefined) => boolean
): { out: string; count: number } {
  let count = 0;
  let out = '';
  let i = 0;
  while (i < text.length) {
    const hit = text.indexOf(oldName, i);
    if (hit === -1) {
      out += text.slice(i);
      break;
    }
    const prev = hit > 0 ? text[hit - 1] : undefined;
    const next = text[hit + oldName.length];
    if (!isIdentChar(prev) && !isIdentChar(next)) {
      out += text.slice(i, hit) + newName;
      count++;
      i = hit + oldName.length;
    } else {
      out += text.slice(i, hit + 1);
      i = hit + 1;
    }
  }
  return { out, count };
}

const isSfIdentChar = (ch: string | undefined): boolean => Boolean(ch && /[a-zA-Z0-9_-]/.test(ch));

function refactorTemplateFileContent(
  source: string,
  kind: StarfallRefactorKind,
  oldName: string,
  newName: string
): { output: string; count: number } {
  let count = 0;

  if (kind === 'token') {
    const cleanOld = oldName.replace(/^\$/, '');
    const cleanNew = newName.replace(/^\$/, '');
    const r1 = replaceWholeIdent(source, `$${cleanOld}`, `$${cleanNew}`, (ch) =>
      Boolean(ch && /[a-zA-Z0-9_.-]/.test(ch))
    );
    count += r1.count;
    const oldVar = tokenToCssVarName(cleanOld);
    const newVar = tokenToCssVarName(cleanNew);
    const r2 = replaceWholeIdent(r1.out, oldVar, newVar, isSfIdentChar);
    count += r2.count;
    return { output: r2.out, count };
  }

  const cleanOld = oldName.replace(/^@/, '');
  const cleanNew = newName.replace(/^@/, '');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');

  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//')) return line;

    if (kind === 'template') {
      if (
        /^@(?:template|abstract\s+template|blueprint|use|contains)\b/.test(trimmed) ||
        /\bextends\b/.test(trimmed)
      ) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, (ch) =>
          Boolean(ch && /[a-zA-Z0-9_@-]/.test(ch))
        );
        count += r.count;
        return r.out;
      }
      if (line.includes(`="${cleanOld}"`) || line.includes(`='${cleanOld}'`)) {
        let cur = line;
        for (const q of ['"', "'"]) {
          const target = `=${q}${cleanOld}${q}]`;
          const repl = `=${q}${cleanNew}${q}]`;
          if (cur.includes(target)) {
            const parts = cur.split(target);
            count += parts.length - 1;
            cur = parts.join(repl);
          }
        }
        return cur;
      }
      return line;
    }

    if (kind === 'macro') {
      if (/^@(?:macro|include|use)\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    if (kind === 'slot') {
      if (/^@slot\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      if (/^@contains\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, `@${cleanOld}`, `@${cleanNew}`, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    if (kind === 'interface') {
      if (/^@interface\b/.test(trimmed) || /\bimplements\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    if (kind === 'variant') {
      if (/^@(?:variant|default)\b/.test(trimmed)) {
        const r = replaceWholeIdent(line, cleanOld, cleanNew, isSfIdentChar);
        count += r.count;
        return r.out;
      }
      return line;
    }

    return line;
  });

  return { output: count > 0 ? updatedLines.join(eol) : source, count };
}

function refactorMarkupFileContent(
  source: string,
  kind: StarfallRefactorKind,
  oldName: string,
  newName: string,
  attribute: string
): { output: string; count: number } {
  if (kind === 'macro' || kind === 'interface') return { output: source, count: 0 };

  let count = 0;
  let out = source;

  if (kind === 'token') {
    const cleanOld = oldName.replace(/^\$/, '');
    const cleanNew = newName.replace(/^\$/, '');
    const oldVar = tokenToCssVarName(cleanOld);
    const newVar = tokenToCssVarName(cleanNew);
    const varRe = new RegExp(`${escapeRegExp(oldVar)}(?![a-zA-Z0-9_-])`, 'g');
    out = out.replace(varRe, () => {
      count++;
      return newVar;
    });
    const inlineVarRe = new RegExp(`\\$${escapeRegExp(cleanOld)}(?=:)`, 'g');
    out = out.replace(inlineVarRe, () => {
      count++;
      return `$${cleanNew}`;
    });
    return { output: out, count };
  }

  const escapedAttr = escapeRegExp(attribute);
  // 1. Static / interpolated HTML/JSX/Vue/Twig `data-sf="..."` or `data-sf='...'`
  const attrRe = new RegExp(`((?:^|\\s|:)${escapedAttr}\\s*=\\s*)(?:"([^"]*)"|'([^']*)')`, 'g');
  out = out.replace(attrRe, (full, pre: string, dq?: string, sq?: string) => {
    const q = dq !== undefined ? '"' : "'";
    const val = dq ?? sq ?? '';
    const res = replaceTokenInAttributeString(val, oldName, newName, kind);
    if (res.count === 0) return full;
    count += res.count;
    return `${pre}${q}${res.updated}${q}`;
  });

  // 2. Quoted strings inside `sf(...)`, `sfSlot(...)`, `sf.create(...)`, `.dataset.sf = ...`, `.setAttribute('data-sf', ...)`
  const dsKey = attribute.startsWith('data-')
    ? attribute.slice(5).replace(/-([a-zA-Z0-9])/g, (_, ch: string) => ch.toUpperCase())
    : null;
  const safeDsKey = dsKey && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(dsKey) ? escapeRegExp(dsKey) : null;
  const jsPatterns: RegExp[] = [
    /\b(?:sf|sfSlot|sf\.create)\s*\(([^;)\n]{1,400})\)/g,
    new RegExp(`\\.setAttribute\\s*\\(\\s*['"]${escapedAttr}['"]\\s*,([^;)\n]{1,400})\\)`, 'g'),
  ];
  if (safeDsKey) {
    jsPatterns.push(new RegExp(`(\\.dataset\\.${safeDsKey}\\s*=\\s*)([^;\\n]{1,400})`, 'g'));
  }

  for (const pat of jsPatterns) {
    out = out.replace(pat, (full) => {
      let innerChanged = false;
      const updated = full.replace(/(["'`])([^"'`]*)\1/g, (lit, q: string, body: string) => {
        const res = replaceTokenInAttributeString(body, oldName, newName, kind);
        if (res.count === 0) return lit;
        count += res.count;
        innerChanged = true;
        return `${q}${res.updated}${q}`;
      });
      return innerChanged ? updated : full;
    });
  }

  return { output: out, count };
}

/**
 * Plans an atomic cross-file symbol rename across `.sf.css` templates and scanned markup/TS/JS files
 * (`starfall refactor rename <kind> <old> <new>`, `#116.1`), returning exact per-file diffs and updated text.
 */
export function planRenameSymbol(options: {
  kind: StarfallRefactorKind;
  oldName: string;
  newName: string;
  templateFiles: ReadonlyArray<{ file: string; content: string }>;
  markupFiles: ReadonlyArray<{ file: string; content: string }>;
  attribute?: string;
}): StarfallRefactorResult {
  const attribute = options.attribute ?? 'data-sf';
  const files: RefactorFileChange[] = [];
  let totalReplacements = 0;

  for (const tf of options.templateFiles) {
    const res = refactorTemplateFileContent(
      tf.content,
      options.kind,
      options.oldName,
      options.newName
    );
    if (res.count > 0) {
      totalReplacements += res.count;
      files.push({
        file: tf.file,
        replacements: res.count,
        before: tf.content,
        after: res.output,
        diff: formatUnifiedDiff(tf.file, tf.content, res.output),
      });
    }
  }

  for (const mf of options.markupFiles) {
    const res = refactorMarkupFileContent(
      mf.content,
      options.kind,
      options.oldName,
      options.newName,
      attribute
    );
    if (res.count > 0) {
      totalReplacements += res.count;
      files.push({
        file: mf.file,
        replacements: res.count,
        before: mf.content,
        after: res.output,
        diff: formatUnifiedDiff(mf.file, mf.content, res.output),
      });
    }
  }

  return {
    kind: options.kind,
    oldName: options.oldName,
    newName: options.newName,
    totalReplacements,
    changedFiles: files.length,
    files,
  };
}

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

/* ============================================================================
 * 3. Resolved Computed-Style Inspector (`starfall explain --computed --at`, #116.3)
 * ============================================================================ */

export interface ComputedPropertyEntry {
  property: string;
  value: string;
  lightValue?: string;
  darkValue?: string;
  layer: StarfallLayerTier;
  source: string;
  overridden: Array<{ value: string; layer: StarfallLayerTier; source: string }>;
}

export interface StarfallComputedExplainResult {
  attrValue: string;
  parentTemplates: string[];
  properties: ComputedPropertyEntry[];
}

const LAYER_RANK: Record<StarfallLayerTier, number> = {
  reset: 0,
  tokens: 1,
  templates: 2,
  slots: 3,
  variants: 4,
  utilities: 5,
  states: 6,
  overrides: 7,
};

function resolveVarsInCssValue(
  cssValue: string,
  palette: Record<string, string>
): string | undefined {
  if (!cssValue.includes('var(--sf-')) return undefined;
  const varMap = new Map<string, string>();
  for (const [k, v] of Object.entries(palette)) {
    varMap.set(tokenToCssVarName(k), v);
  }
  let changed = false;
  const resolved = cssValue.replace(/var\((--sf-[a-zA-Z0-9_-]+)\)/g, (full, vName: string) => {
    const val = varMap.get(vName);
    if (val !== undefined) {
      changed = true;
      return val;
    }
    return full;
  });
  return changed ? resolved : undefined;
}

function collectFlatDeclsForComputed(
  stmts: RuleStatement[],
  ast: StarfallAST,
  out: Array<{ property: string; value: string; sourceSuffix?: string }>,
  visitedMacros: Set<string> = new Set(),
  visitedTemplates: Set<string> = new Set()
): void {
  for (const s of stmts) {
    if (s.kind === 'declaration') {
      out.push({
        property: s.property.trim().toLowerCase(),
        value: evaluateValueExpression(s.value, {}),
      });
    } else if (s.kind === 'apply') {
      for (const tok of s.tokens) {
        const u = resolveUtilityToken(tok);
        if (!u || u.pseudoSuffix || u.mediaQuery || u.containerQuery || u.themeScope) continue;
        for (const [p, v] of u.declarations) {
          out.push({ property: p.toLowerCase(), value: v, sourceSuffix: `@apply ${tok}` });
        }
      }
    } else if (s.kind === 'include') {
      if (!visitedMacros.has(s.name) && Object.hasOwn(ast.macros, s.name)) {
        visitedMacros.add(s.name);
        collectFlatDeclsForComputed(
          ast.macros[s.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates
        );
      }
    } else if (s.kind === 'use') {
      if (!visitedTemplates.has(s.name) && Object.hasOwn(ast.templates, s.name)) {
        visitedTemplates.add(s.name);
        const t = ast.templates[s.name];
        const all = [
          ...t.baseStatements,
          ...t.blockOrder.flatMap((b) => t.blocks[b]?.statements ?? []),
        ];
        collectFlatDeclsForComputed(all, ast, out, visitedMacros, visitedTemplates);
      } else if (!visitedMacros.has(s.name) && Object.hasOwn(ast.macros, s.name)) {
        visitedMacros.add(s.name);
        collectFlatDeclsForComputed(
          ast.macros[s.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates
        );
      }
    }
  }
}

function flattenSlotStmtsComputed(sl: SlotNode): RuleStatement[] {
  if (!sl.blockOrder || sl.blockOrder.length === 0 || !sl.blocks) return sl.statements;
  const out = [...sl.statements];
  for (const b of sl.blockOrder) {
    if (Object.hasOwn(sl.blocks, b)) out.push(...sl.blocks[b].statements);
  }
  return out;
}

function resolveTemplateStatementsRecursive(
  ast: StarfallAST,
  tplName: string,
  visited: Set<string> = new Set()
): {
  statements: RuleStatement[];
  defaults: string[];
  variants: TemplateNode['variants'];
  slots: SlotNode[];
} {
  if (visited.has(tplName) || !Object.hasOwn(ast.templates, tplName)) {
    return { statements: [], defaults: [], variants: [], slots: [] };
  }
  visited.add(tplName);
  const tpl = ast.templates[tplName];
  const parent = tpl.extends
    ? resolveTemplateStatementsRecursive(ast, tpl.extends, visited)
    : { statements: [], defaults: [], variants: [], slots: [] };

  const traitStmts: RuleStatement[] = [];
  for (const u of tpl.uses) {
    traitStmts.push(...resolveTemplateStatementsRecursive(ast, u, new Set(visited)).statements);
  }

  const ownBlockStmts: RuleStatement[] = [];
  for (const bName of tpl.blockOrder) {
    const blk = tpl.blocks[bName];
    if (blk) ownBlockStmts.push(...blk.statements);
  }

  return {
    statements: [...parent.statements, ...traitStmts, ...tpl.baseStatements, ...ownBlockStmts],
    defaults: [...parent.defaults, ...(tpl.defaults ?? [])],
    variants: [...parent.variants, ...tpl.variants],
    slots: [...parent.slots, ...tpl.slots],
  };
}

/**
 * Extracts the `data-sf` attribute value and enclosing ancestor template names at a specific
 * 1-based `line` in an HTML/JSX/TSX/Vue/Svelte/Twig file (`starfall explain --at file:line`, `#116.3`).
 */
export function extractElementContextAtLine(
  content: string,
  targetLine: number,
  attribute: string = 'data-sf',
  knownTemplates?: ReadonlySet<string>
): { attrValue: string; tagName?: string; parentTemplates: string[] } | null {
  const norm = content.replace(/\r\n?/g, '\n');
  const escapedAttr = escapeRegExp(attribute);
  const attrRe = new RegExp(`(?:^|\\s)${escapedAttr}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const VOID = new Set([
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
    'source',
    'track',
    'wbr',
  ]);

  const stack: Array<{ tagName: string; templates: string[] }> = [];
  let line = 1;
  let i = 0;

  while (i < norm.length) {
    const ch = norm[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch !== '<') {
      i++;
      continue;
    }
    if (norm[i + 1] === '/') {
      const closeEnd = norm.indexOf('>', i + 2);
      if (closeEnd === -1) break;
      const closeTag = norm
        .slice(i + 2, closeEnd)
        .trim()
        .toLowerCase();
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tagName === closeTag) {
          stack.splice(s);
          break;
        }
      }
      for (let k = i; k <= closeEnd; k++) if (norm[k] === '\n') line++;
      i = closeEnd + 1;
      continue;
    }
    if (!norm[i + 1] || !/[a-zA-Z]/.test(norm[i + 1])) {
      i++;
      continue;
    }

    const startLine = line;
    let j = i + 2;
    let q: '"' | "'" | null = null;
    while (j < norm.length) {
      const c = norm[j];
      if (c === '\n') line++;
      if (q) {
        if (c === q && !isEscapedAt(norm, j)) q = null;
      } else if (c === '"' || c === "'") {
        q = c;
      } else if (c === '>') {
        break;
      }
      j++;
    }
    if (j >= norm.length) break;

    const endLine = line;
    const tagText = norm.slice(i, j + 1);
    const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(tagText);
    const tagName = tagMatch ? tagMatch[1].toLowerCase() : '';
    const selfClosing = tagText.endsWith('/>') || VOID.has(tagName);
    const attrM = attrRe.exec(tagText);
    const rawSf = attrM ? (attrM[1] ?? attrM[2] ?? '') : '';
    const tokens = rawSf
      ? tokenizeAttributeValue(rawSf).flatMap((t) => expandGroupedTokens(t))
      : [];
    const elTemplates = tokens
      .map((t) => (t.includes('(') ? t.slice(0, t.indexOf('(')) : t))
      .filter((t) => !knownTemplates || knownTemplates.has(t));

    if (targetLine >= startLine && targetLine <= endLine && rawSf) {
      const parentTemplates = stack.flatMap((entry) => entry.templates);
      return {
        attrValue: rawSf,
        tagName,
        parentTemplates: [...new Set(parentTemplates)],
      };
    }

    if (!selfClosing && tagName) {
      stack.push({ tagName, templates: elTemplates });
    }
    i = j + 1;
  }

  return null;
}

/**
 * Computes the final merged CSS property table for a `data-sf` attribute across all
 * `@layer sf.*` cascade tiers (including `extends`, `@block`/`@parent`, `@use`, `@default`,
 * `@variant`, enclosing parent `@slot` rules, utilities, overrides, and resolved Light/Dark tokens)
 * (`starfall explain --computed`, `#116.3`).
 */
export function computeResolvedStyles(
  attrValue: string,
  ast: StarfallAST,
  options: {
    parentTemplates?: string[];
    tagName?: string;
    includeDefaultDarkTheme?: boolean;
  } = {}
): StarfallComputedExplainResult {
  const palettes = resolveThemePalettes(ast, {
    includeDefaultDarkTheme: options.includeDefaultDarkTheme,
  });
  const expanded = tokenizeAttributeValue(attrValue).flatMap((t) => expandGroupedTokens(t));
  const parentTemplates = options.parentTemplates ?? [];

  const candidates: Array<{
    property: string;
    value: string;
    layer: StarfallLayerTier;
    source: string;
    order: number;
  }> = [];
  let seq = 0;

  const pushDecl = (property: string, value: string, layer: StarfallLayerTier, source: string) => {
    candidates.push({ property, value, layer, source, order: seq++ });
  };

  // Collect referenced templates, slot tokens, and bare tokens
  const activeTemplates: string[] = [];
  const slotTokens = new Set<string>();
  const variantCandidates = new Set<string>();

  for (const tok of expanded) {
    const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
    if (Object.hasOwn(ast.templates, base)) {
      activeTemplates.push(base);
    } else if (tok.startsWith('@') && !tok.includes(':')) {
      slotTokens.add(tok);
      slotTokens.add(tok.slice(1));
    } else {
      variantCandidates.add(tok);
    }
  }

  // 1. sf.templates (base + extends + @use + @default)
  for (const tplName of activeTemplates) {
    const resolved = resolveTemplateStatementsRecursive(ast, tplName);
    const flatDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
    collectFlatDeclsForComputed(resolved.statements, ast, flatDecls);
    for (const d of flatDecls) {
      pushDecl(
        d.property,
        d.value,
        'templates',
        d.sourceSuffix ? `${tplName} (${d.sourceSuffix})` : `@template ${tplName}`
      );
    }
    for (const defName of resolved.defaults) {
      const defVar = resolved.variants.find(
        (v) => v.name === defName || `${v.group}:${v.name}` === defName
      );
      if (!defVar) continue;
      const vDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
      collectFlatDeclsForComputed(defVar.statements, ast, vDecls);
      for (const d of vDecls) {
        pushDecl(d.property, d.value, 'templates', `@template ${tplName} @default ${defName}`);
      }
    }
  }

  // 2. sf.slots (enclosing parent template `@slot` matching `@slotName` or `tagName`)
  for (const parentName of parentTemplates) {
    if (!Object.hasOwn(ast.templates, parentName)) continue;
    const resolvedParent = resolveTemplateStatementsRecursive(ast, parentName);
    for (const sl of resolvedParent.slots) {
      const targets = sl.target
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const matched = targets.some((t) => {
        const bare = t.replace(/^@/, '');
        return (
          slotTokens.has(t) ||
          slotTokens.has(bare) ||
          (options.tagName && bare === options.tagName.toLowerCase())
        );
      });
      if (!matched) continue;
      const slDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
      collectFlatDeclsForComputed(flattenSlotStmtsComputed(sl), ast, slDecls);
      for (const d of slDecls) {
        pushDecl(d.property, d.value, 'slots', `${parentName} > @slot ${sl.target}`);
      }
    }
  }

  // 3. sf.variants (explicit `@variant` tokens on active templates)
  for (const tplName of activeTemplates) {
    const resolved = resolveTemplateStatementsRecursive(ast, tplName);
    for (const v of resolved.variants) {
      const fullKey = v.group ? `${v.group}:${v.name}` : v.name;
      if (variantCandidates.has(v.name) || variantCandidates.has(fullKey)) {
        const vDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
        collectFlatDeclsForComputed(v.statements, ast, vDecls);
        for (const d of vDecls) {
          pushDecl(d.property, d.value, 'variants', `${tplName} @variant ${fullKey}`);
        }
      }
    }
  }

  // 4. sf.utilities / sf.states / sf.overrides
  for (const tok of expanded) {
    const util = resolveUtilityToken(tok);
    if (
      !util ||
      util.pseudoSuffix ||
      util.mediaQuery ||
      util.containerQuery ||
      util.themeScope ||
      util.dirScope
    ) {
      continue;
    }
    for (const [p, v] of util.declarations) {
      pushDecl(p.toLowerCase(), v, util.layer, tok);
    }
  }

  // Group by property and resolve winner by highest `@layer` rank, then latest order
  const byProp = new Map<string, typeof candidates>();
  for (const c of candidates) {
    const list = byProp.get(c.property) ?? [];
    list.push(c);
    byProp.set(c.property, list);
  }

  const properties: ComputedPropertyEntry[] = [];
  for (const [prop, entries] of [...byProp.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sorted = [...entries].sort(
      (a, b) => LAYER_RANK[a.layer] - LAYER_RANK[b.layer] || a.order - b.order
    );
    const winner = sorted[sorted.length - 1];
    const overridden = sorted
      .slice(0, -1)
      .map((e) => ({ value: e.value, layer: e.layer, source: e.source }));

    const lightValue = resolveVarsInCssValue(winner.value, palettes.light);
    const darkValue = resolveVarsInCssValue(winner.value, palettes.dark);

    properties.push({
      property: prop,
      value: winner.value,
      ...(lightValue !== undefined ? { lightValue } : {}),
      ...(darkValue !== undefined ? { darkValue } : {}),
      layer: winner.layer,
      source: winner.source,
      overridden,
    });
  }

  return { attrValue, parentTemplates, properties };
}

/* ============================================================================
 * 4. Token-Budgeted Agent Context Generator (`starfall context`, #116.4)
 * ============================================================================ */

export interface StarfallContextResult {
  markdown: string;
  templateCount: number;
  macroCount: number;
  tokenCount: number;
  scopedFiles: string[];
  estimatedCharsSavedVsSchema: number;
}

/**
 * Generates a compact, token-efficient Markdown/DSL summary for AI coding agents
 * (`starfall context [--files ...]`, `#116.4`) containing active lint rules, `@theme` tokens,
 * `@macro` signatures, and either project-wide or file-scoped `@template` contracts.
 */
export function generateCompactAgentContext(
  ast: StarfallAST,
  options: {
    attribute?: string;
    includeStdlib?: boolean;
    scopedFiles?: ReadonlyArray<{ file: string; content: string }>;
    lintConfig?: Record<string, unknown>;
    rawSchemaSource?: string;
  } = {}
): StarfallContextResult {
  const attribute = options.attribute ?? 'data-sf';
  const typegen = generateTypesFromAst(ast, { attribute, augmentJsx: false });
  const allEntries = options.includeStdlib
    ? typegen.schema
    : typegen.schema.filter((e) => !e.isStdlib);

  let selectedTemplates = allEntries;
  const scopedFileNames = (options.scopedFiles ?? []).map((f) => f.file);

  if (options.scopedFiles && options.scopedFiles.length > 0) {
    const usedInScope = new Set<string>();
    for (const f of options.scopedFiles) {
      for (const tok of extractTokensFromContent(f.content, attribute)) {
        const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
        usedInScope.add(base);
      }
    }
    // Expand to include parent/extends and `@contains` companion templates
    let grew = true;
    while (grew) {
      grew = false;
      for (const entry of allEntries) {
        if (!usedInScope.has(entry.name)) continue;
        if (entry.extends && !usedInScope.has(entry.extends)) {
          usedInScope.add(entry.extends);
          grew = true;
        }
        for (const ch of entry.contains ?? []) {
          const clean = ch.replace(/^@/, '');
          if (!usedInScope.has(clean)) {
            usedInScope.add(clean);
            grew = true;
          }
        }
      }
    }
    const filtered = allEntries.filter((e) => usedInScope.has(e.name));
    if (filtered.length > 0) {
      selectedTemplates = filtered;
    }
  }

  const lines: string[] = [
    `# StarfallCSS Project Context (${selectedTemplates.length} template(s), ${Object.keys(ast.macros).length} macro(s))`,
  ];
  if (scopedFileNames.length > 0) {
    lines.push(`Scope: ${scopedFileNames.join(', ')}`);
  }

  // Active lint rules
  if (options.lintConfig) {
    const activeRules = Object.entries(options.lintConfig)
      .filter(
        ([, v]) =>
          Boolean(v) && (typeof v !== 'object' || (v as { enabled?: boolean }).enabled !== false)
      )
      .map(([k]) => k);
    if (activeRules.length > 0) {
      lines.push(`\n## Active Lint Rules\n${activeRules.join(', ')}`);
    }
  }

  // Custom @theme tokens grouped by prefix
  const customTokens = new Map<string, string>();
  for (const blk of ast.themes) {
    for (const [k, v] of Object.entries(blk.tokens)) {
      if (!customTokens.has(k)) customTokens.set(k, v);
    }
  }
  if (customTokens.size > 0) {
    const byGroup = new Map<string, string[]>();
    for (const key of [...customTokens.keys()].sort((a, b) => a.localeCompare(b))) {
      const dot = key.indexOf('.');
      const grp = dot > 0 ? key.slice(0, dot) : 'misc';
      const list = byGroup.get(grp) ?? [];
      list.push(`$${key}`);
      byGroup.set(grp, list);
    }
    lines.push('\n## @theme Tokens');
    for (const [grp, toks] of byGroup) {
      lines.push(`- **${grp}:** ${toks.join(', ')}`);
    }
  }

  // Macros
  const macroList = Object.values(ast.macros).sort((a, b) => a.name.localeCompare(b.name));
  if (macroList.length > 0) {
    lines.push('\n## @macro Primitives');
    for (const m of macroList) {
      const sig = m.params
        .map((p) => (p.defaultValue ? `$${p.name}: ${p.defaultValue}` : `$${p.name}`))
        .join(', ');
      lines.push(`- \`@include ${m.name}(${sig});\``);
    }
  }

  // Interfaces
  const interfaceList = Object.values(ast.interfaces ?? {}).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  if (interfaceList.length > 0) {
    lines.push('\n## @interface Contracts');
    for (const iface of interfaceList) {
      const parts: string[] = [];
      if (iface.extends && iface.extends.length > 0) {
        parts.push(`extends ${iface.extends.join(', ')}`);
      }
      const reqSlots = iface.members
        .filter((m) => m.kind === 'slot')
        .map((m) => `${m.name.startsWith('@') ? m.name : `@${m.name}`}${m.optional ? '?' : ''}`);
      const reqVariants = iface.members.filter((m) => m.kind === 'variant').map((m) => m.name);
      const reqStates = iface.members.filter((m) => m.kind === 'state').map((m) => m.name);
      const reqBlocks = iface.members.filter((m) => m.kind === 'block').map((m) => m.name);
      if (reqSlots.length > 0) parts.push(`slots:[${reqSlots.join(',')}]`);
      if (reqVariants.length > 0) parts.push(`variants:[${reqVariants.join(',')}]`);
      if (reqStates.length > 0) parts.push(`states:[${reqStates.join(',')}]`);
      if (reqBlocks.length > 0) parts.push(`blocks:[${reqBlocks.join(',')}]`);
      lines.push(`- \`${iface.name}\`${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
  }

  // Templates (1 dense line per template)
  if (selectedTemplates.length > 0) {
    lines.push('\n## @template Catalog');
    for (const tpl of [...selectedTemplates].sort((a, b) => a.name.localeCompare(b.name))) {
      const parts: string[] = [];
      if (tpl.abstract) parts.push('abstract');
      if (tpl.extends) parts.push(`extends ${tpl.extends}`);
      if (tpl.implements && tpl.implements.length > 0) {
        parts.push(`implements ${tpl.implements.join(', ')}`);
      }
      if (tpl.variants.length > 0) parts.push(`variants:[${tpl.variants.join(',')}]`);
      if (tpl.slots.length > 0) parts.push(`slots:[${tpl.slots.join(',')}]`);
      if (tpl.requiredSlots && tpl.requiredSlots.length > 0) {
        parts.push(`req:[${tpl.requiredSlots.join(',')}]`);
      }
      if (tpl.contains && tpl.contains.length > 0) {
        parts.push(`contains:[${tpl.contains.join(',')}]`);
      }
      if (tpl.blocks.length > 0) parts.push(`blocks:[${tpl.blocks.join(',')}]`);
      lines.push(`- \`${tpl.name}\`${parts.length > 0 ? ` (${parts.join(' | ')})` : ''}`);
    }
  }

  const markdown = `${lines.join('\n')}\n`;
  let estimatedCharsSavedVsSchema = 0;
  if (options.rawSchemaSource !== undefined) {
    const rawJsonLen = JSON.stringify(
      inspectStarfallSchema(options.rawSchemaSource, { includeStdlib: options.includeStdlib }),
      null,
      2
    ).length;
    estimatedCharsSavedVsSchema = Math.max(0, rawJsonLen - markdown.length);
  }

  // Keep compiler import live for tree-shaking completeness
  void compileStarfallAst;
  void parseStarfall;

  return {
    markdown,
    templateCount: selectedTemplates.length,
    macroCount: macroList.length,
    tokenCount: customTokens.size,
    scopedFiles: scopedFileNames,
    estimatedCharsSavedVsSchema,
  };
}

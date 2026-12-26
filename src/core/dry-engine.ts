import { parseHexRgb, type SfRgbTuple } from '../helper/sf.js';
import { evaluateTokenColorExpr, resolveThemePalettes } from './compiler.js';
import { expandGroupedTokens, extractCheckableSpans, tokenizeAttributeValue } from './extractor.js';
import { isEscapedAt } from './filters.js';
import { matchesAllowFilePattern } from './linter.js';
import { getAstLocation, splitBlockItems } from './parser.js';
import type {
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  TemplateNode,
} from './types.js';
import { resolveUtilityToken } from './utilities.js';

interface DryRuleRecord {
  kind: 'template' | 'slot' | 'variant' | 'state' | 'macro' | 'nested' | 'layered' | 'raw';
  name: string;
  selector: string;
  ownerTemplate?: string;
  file?: string;
  line?: number;
  decls: Map<string, string>;
}

function normProp(p: string): string {
  return p.trim().toLowerCase();
}

function normVal(v: string): string {
  return v.trim().replace(/\s+/g, ' ').replace(/;$/, '');
}

function flattenSlotStmts(slot: SlotNode): RuleStatement[] {
  if (!slot.blockOrder || slot.blockOrder.length === 0 || !slot.blocks) return slot.statements;
  const out = [...slot.statements];
  for (const b of slot.blockOrder) {
    if (Object.hasOwn(slot.blocks, b)) out.push(...slot.blocks[b].statements);
  }
  return out;
}

function expandStmtsToDecls(
  stmts: RuleStatement[],
  ast: StarfallAST,
  out: Map<string, string>,
  visitedMacros: Set<string> = new Set(),
  visitedTemplates: Set<string> = new Set()
): void {
  for (const stmt of stmts) {
    if (stmt.kind === 'declaration') {
      out.set(normProp(stmt.property), normVal(stmt.value));
    } else if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        const util = resolveUtilityToken(tok);
        if (
          !util ||
          util.pseudoSuffix ||
          util.mediaQuery ||
          util.containerQuery ||
          util.themeScope
        ) {
          continue;
        }
        for (const [p, v] of util.declarations) {
          out.set(normProp(p), normVal(v));
        }
      }
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        expandStmtsToDecls(
          ast.macros[stmt.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates
        );
      }
    } else if (stmt.kind === 'use') {
      if (!visitedTemplates.has(stmt.name) && Object.hasOwn(ast.templates, stmt.name)) {
        visitedTemplates.add(stmt.name);
        const tpl = ast.templates[stmt.name];
        const allStmts = [
          ...tpl.baseStatements,
          ...tpl.blockOrder.flatMap((b) => tpl.blocks[b]?.statements ?? []),
        ];
        expandStmtsToDecls(allStmts, ast, out, visitedMacros, visitedTemplates);
      } else if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        expandStmtsToDecls(
          ast.macros[stmt.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates
        );
      }
    }
  }
}

function collectDryRecords(ast: StarfallAST, includeMacros: boolean = false): DryRuleRecord[] {
  const out: DryRuleRecord[] = [];

  const collectNested = (
    parentSel: string,
    stmts: RuleStatement[],
    meta: {
      kind: DryRuleRecord['kind'];
      name: string;
      ownerTemplate?: string;
      file?: string;
      line?: number;
    }
  ) => {
    const decls = new Map<string, string>();
    expandStmtsToDecls(stmts, ast, decls);
    if (decls.size > 0) {
      out.push({
        kind: meta.kind,
        name: meta.name,
        selector: parentSel,
        ownerTemplate: meta.ownerTemplate,
        file: meta.file,
        line: meta.line,
        decls,
      });
    }
    for (const s of stmts) {
      if (s.kind === 'nested') {
        const sLoc = getAstLocation(s);
        const sel = s.selector.trim();
        const combined = !parentSel
          ? sel
          : sel.startsWith('@')
            ? `${parentSel} ${sel}`
            : sel.includes('&')
              ? sel.replace(/&/g, parentSel)
              : `${parentSel} ${sel}`;
        collectNested(combined, s.statements, {
          kind: parentSel ? 'nested' : 'layered',
          name: combined,
          ownerTemplate: meta.ownerTemplate,
          file: sLoc?.file ?? meta.file,
          line: sLoc?.line ?? meta.line,
        });
      }
    }
  };

  for (const tplName of ast.templateOrder) {
    const tpl: TemplateNode | undefined = Object.hasOwn(ast.templates, tplName)
      ? ast.templates[tplName]
      : undefined;
    if (!tpl || tpl.isStdlib) continue;
    const loc = getAstLocation(tpl);
    const allBase = [
      ...tpl.baseStatements,
      ...tpl.blockOrder.flatMap((b) => tpl.blocks[b]?.statements ?? []),
    ];
    collectNested(`@template ${tpl.name}`, allBase, {
      kind: 'template',
      name: tpl.name,
      ownerTemplate: tpl.name,
      file: loc?.file,
      line: loc?.line,
    });
    for (const sl of tpl.slots) {
      const slLoc = getAstLocation(sl);
      collectNested(`@template ${tpl.name} > @slot ${sl.target}`, flattenSlotStmts(sl), {
        kind: 'slot',
        name: sl.target.startsWith('@') ? sl.target : `@${sl.target}`,
        ownerTemplate: tpl.name,
        file: slLoc?.file ?? loc?.file,
        line: slLoc?.line ?? loc?.line,
      });
    }
    for (const v of tpl.variants) {
      const vLoc = getAstLocation(v);
      const label = v.group ? `${v.group}:${v.name}` : v.name;
      collectNested(`@template ${tpl.name} @variant ${label}`, v.statements, {
        kind: 'variant',
        name: label,
        ownerTemplate: tpl.name,
        file: vLoc?.file ?? loc?.file,
        line: vLoc?.line ?? loc?.line,
      });
    }
    for (const st of tpl.states) {
      const stLoc = getAstLocation(st);
      collectNested(`@template ${tpl.name} @state ${st.name}`, st.statements, {
        kind: 'state',
        name: st.name,
        ownerTemplate: tpl.name,
        file: stLoc?.file ?? loc?.file,
        line: stLoc?.line ?? loc?.line,
      });
    }
  }

  if (includeMacros) {
    for (const macro of Object.values(ast.macros) as MacroNode[]) {
      const mLoc = getAstLocation(macro);
      const decls = new Map<string, string>();
      expandStmtsToDecls(macro.statements, ast, decls);
      if (decls.size > 0) {
        out.push({
          kind: 'macro',
          name: macro.name,
          selector: `@macro ${macro.name}`,
          file: mLoc?.file,
          line: mLoc?.line,
          decls,
        });
      }
    }
  }

  for (const layered of ast.layeredCss) {
    const lLoc = getAstLocation(layered);
    collectNested('', layered.statements, {
      kind: 'layered',
      name: `@layer sf.${layered.layer}`,
      file: lLoc?.file,
      line: lLoc?.line,
    });
  }

  return out;
}

/* ============================================================================
 * 1. Z-Index Stacking Hierarchy Auditor (#117.2)
 * ============================================================================ */

export interface ZIndexAuditEntry {
  selector: string;
  rawValue: string;
  resolvedValue: number | null;
  usesToken: boolean;
  file?: string;
  line?: number;
}

export interface ZIndexAuditResult {
  entries: ZIndexAuditEntry[];
  rawCount: number;
  tokenCount: number;
  collisions: Array<{ zIndex: number; selectors: string[] }>;
  diagnostics: StarfallDiagnostic[];
}

/**
 * Audits all `z-index` declarations across `.sf.css` modules (`starfall audit --z-index`, `#117`),
 * resolving `$z.*` tokens against `@theme`, sorting by stacking order, and flagging raw magic numbers
 * and competing rules at identical raw z-index layers.
 */
export function auditZIndexStacking(
  ast: StarfallAST,
  options: { allowFiles?: string[] } = {}
): ZIndexAuditResult {
  const palette = resolveThemePalettes(ast).light;
  const allowFiles = options.allowFiles ?? [];
  const records = collectDryRecords(ast, false).filter(
    (r) => !r.file || !matchesAllowFilePattern(r.file, allowFiles)
  );

  const entries: ZIndexAuditEntry[] = [];
  const diagnostics: StarfallDiagnostic[] = [];
  const byNumeric = new Map<number, string[]>();

  for (const rec of records) {
    const raw = rec.decls.get('z-index');
    if (raw === undefined) continue;
    const trimmed = raw.trim();
    const usesToken = trimmed.startsWith('$') || trimmed.includes('var(--sf-z-');
    let resolved: number | null = null;
    if (/^-?\d+$/.test(trimmed)) {
      resolved = Number(trimmed);
    } else if (trimmed.startsWith('$')) {
      const k = trimmed.slice(1);
      const palVal = Object.hasOwn(palette, k) ? palette[k] : undefined;
      if (palVal && /^-?\d+$/.test(palVal.trim())) resolved = Number(palVal.trim());
    } else if (trimmed.startsWith('var(--sf-z-')) {
      const m = /^var\(--sf-z-([a-zA-Z0-9_-]+)/.exec(trimmed);
      if (m) {
        const k = `z.${m[1]}`;
        const palVal = Object.hasOwn(palette, k) ? palette[k] : undefined;
        if (palVal && /^-?\d+$/.test(palVal.trim())) resolved = Number(palVal.trim());
      }
    }

    entries.push({
      selector: rec.selector,
      rawValue: trimmed,
      resolvedValue: resolved,
      usesToken,
      file: rec.file,
      line: rec.line,
    });

    if (!usesToken && resolved !== null) {
      const list = byNumeric.get(resolved) ?? [];
      list.push(rec.selector);
      byNumeric.set(resolved, list);
      diagnostics.push({
        level: 'warning',
        code: 'SF_NO_RAW_Z_INDEX',
        token: `z-index: ${trimmed}`,
        file: rec.file,
        line: rec.line,
        message: `Rule "${rec.selector}" uses raw numeric "z-index: ${trimmed}". Replace with a semantic $z.* token.`,
      });
    }
  }

  entries.sort((a, b) => {
    const av = a.resolvedValue ?? Number.MAX_SAFE_INTEGER;
    const bv = b.resolvedValue ?? Number.MAX_SAFE_INTEGER;
    return av - bv || a.selector.localeCompare(b.selector);
  });

  const collisions: Array<{ zIndex: number; selectors: string[] }> = [];
  for (const [zVal, selectors] of byNumeric) {
    if (zVal > 0 && selectors.length > 1) {
      collisions.push({ zIndex: zVal, selectors });
    }
  }
  collisions.sort((a, b) => a.zIndex - b.zIndex);

  return {
    entries,
    rawCount: entries.filter((e) => !e.usesToken).length,
    tokenCount: entries.filter((e) => e.usesToken).length,
    collisions,
    diagnostics,
  };
}

/* ============================================================================
 * 2. Markup-Side DRY Auditing (#115.1)
 * ============================================================================ */

export interface MarkupDuplicateOccurrence {
  file: string;
  line: number;
  column: number;
  rawAttribute: string;
}

export interface MarkupDuplicateGroup {
  tokens: string[];
  occurrences: MarkupDuplicateOccurrence[];
  score: number;
  suggestedTemplateName: string;
  suggestedTemplateCss: string;
}

export interface MarkupDryAuditResult {
  groups: MarkupDuplicateGroup[];
  scannedFiles: number;
}

function offsetToLineCol(text: string, offset: number): { line: number; column: number } {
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
 * Scans HTML/JSX/TSX/JS/TS/Vue/Svelte/Twig/Blade/ERB files for repeated multi-token static
 * `data-sf` utility chains (`starfall audit --markup-duplicates`, `#115`) and generates
 * ready-to-paste `@template` extraction suggestions.
 */
export function auditMarkupDuplicates(
  files: ReadonlyArray<{ file: string; content: string }>,
  options: {
    attribute?: string;
    minTokens?: number;
    minOccurrences?: number;
    knownTemplates?: ReadonlySet<string>;
    extractNamePrefix?: string;
  } = {}
): MarkupDryAuditResult {
  const attribute = options.attribute ?? 'data-sf';
  const minTokens = Math.max(2, options.minTokens ?? 4);
  const minOccurrences = Math.max(2, options.minOccurrences ?? 3);
  const knownTemplates = options.knownTemplates ?? new Set<string>();
  const prefix = options.extractNamePrefix ?? 'extracted-pattern';

  const groupMap = new Map<
    string,
    { tokens: string[]; occurrences: MarkupDuplicateOccurrence[] }
  >();

  for (const { file, content } of files) {
    const norm = content.replace(/\r\n?/g, '\n');
    const spans = extractCheckableSpans(norm, attribute);
    for (const span of spans) {
      if (!span.isStaticAttribute) continue;
      const expanded = tokenizeAttributeValue(span.attrValue).flatMap((t) =>
        expandGroupedTokens(t)
      );
      // Extract utility tokens (exclude `@slot` markers and already-applied named templates)
      const utilTokens = expanded.filter((tok) => {
        if (tok.startsWith('@') && !tok.includes(':')) return false;
        const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
        if (knownTemplates.has(base)) return false;
        return resolveUtilityToken(tok) !== null;
      });

      const uniqueSorted = [...new Set(utilTokens)].sort((a, b) => a.localeCompare(b));
      if (uniqueSorted.length < minTokens) continue;

      const sig = uniqueSorted.join(' ');
      const pos = offsetToLineCol(norm, span.offset);
      const occ: MarkupDuplicateOccurrence = {
        file,
        line: pos.line,
        column: pos.column,
        rawAttribute: span.attrValue,
      };
      const existing = groupMap.get(sig);
      if (existing) {
        existing.occurrences.push(occ);
      } else {
        groupMap.set(sig, { tokens: uniqueSorted, occurrences: [occ] });
      }
    }
  }

  const ranked = [...groupMap.values()]
    .filter((g) => g.occurrences.length >= minOccurrences)
    .sort(
      (a, b) =>
        b.occurrences.length * b.tokens.length - a.occurrences.length * a.tokens.length ||
        a.tokens.join(' ').localeCompare(b.tokens.join(' '))
    );

  const groups: MarkupDuplicateGroup[] = ranked.map((g, idx) => {
    const suggestedTemplateName = ranked.length === 1 ? prefix : `${prefix}-${idx + 1}`;
    const suggestedTemplateCss = `@template ${suggestedTemplateName} {\n  @apply ${g.tokens.join(' ')};\n}`;
    return {
      tokens: g.tokens,
      occurrences: g.occurrences,
      score: g.occurrences.length * g.tokens.length,
      suggestedTemplateName,
      suggestedTemplateCss,
    };
  });

  return { groups, scannedFiles: files.length };
}

/* ============================================================================
 * 3. Fuzzy / Subset & Parameterized DRY Clustering (#115.2)
 * ============================================================================ */

export interface FuzzyDuplicateCluster {
  kind: 'subset' | 'parameterized';
  sharedDeclarations: Array<{ property: string; value: string }>;
  varyingProperties: Array<{ property: string; values: string[] }>;
  rules: Array<{ selector: string; file?: string; line?: number }>;
  estimatedLinesSaved: number;
  suggestion: string;
}

export interface FuzzyDryAuditResult {
  clusters: FuzzyDuplicateCluster[];
}

function toSafeParamName(prop: string): string {
  return prop.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+/, '');
}

/**
 * Finds partial/subset declaration clusters (`>= minDeclarations` shared declarations even when
 * extra declarations differ) and parameterized 1-to-2-property variations (`--fuzzy`, `#115.2`),
 * generating ready-to-paste `@macro` suggestions.
 */
export function auditFuzzyDuplicates(
  ast: StarfallAST,
  options: { minDeclarations?: number; allowFiles?: string[] } = {}
): FuzzyDryAuditResult {
  const minDecls = Math.max(2, options.minDeclarations ?? 3);
  const allowFiles = options.allowFiles ?? [];
  const records = collectDryRecords(ast, false).filter(
    (r) => r.decls.size >= minDecls && (!r.file || !matchesAllowFilePattern(r.file, allowFiles))
  );

  // Pairwise clustering keyed by canonical shared declaration signature
  const subsetClusters = new Map<
    string,
    {
      shared: Array<{ property: string; value: string }>;
      records: DryRuleRecord[];
    }
  >();

  for (let i = 0; i < records.length; i++) {
    const a = records[i];
    for (let j = i + 1; j < records.length; j++) {
      const b = records[j];
      const shared: Array<{ property: string; value: string }> = [];
      for (const [p, v] of a.decls) {
        if (b.decls.get(p) === v) {
          shared.push({ property: p, value: v });
        }
      }
      if (shared.length < minDecls) continue;
      // Skip exact full matches (already reported by `auditStarfallDuplicates`)
      if (shared.length === a.decls.size && shared.length === b.decls.size) continue;

      shared.sort((x, y) => x.property.localeCompare(y.property));
      const sig = shared.map((s) => `${s.property}:${s.value}`).join(';');
      const existing = subsetClusters.get(sig);
      if (existing) {
        if (!existing.records.includes(a)) existing.records.push(a);
        if (!existing.records.includes(b)) existing.records.push(b);
      } else {
        subsetClusters.set(sig, { shared, records: [a, b] });
      }
    }
  }

  const clusters: FuzzyDuplicateCluster[] = [];
  let clusterIdx = 1;

  for (const { shared, records: groupRecs } of subsetClusters.values()) {
    const sharedPropSet = new Set(shared.map((s) => s.property));

    // Find properties present across ALL rules in the cluster with differing values (parameter candidates)
    const commonKeys = [...groupRecs[0].decls.keys()].filter(
      (k) => !sharedPropSet.has(k) && groupRecs.every((r) => r.decls.has(k))
    );
    const varyingProperties = commonKeys.map((prop) => ({
      property: prop,
      values: [...new Set(groupRecs.map((r) => r.decls.get(prop)!))],
    }));

    const isParameterized = varyingProperties.length >= 1 && varyingProperties.length <= 2;
    const macroName = `shared-pattern-${clusterIdx++}`;
    const paramSig = isParameterized
      ? `(${varyingProperties.map((vp) => `$${toSafeParamName(vp.property)}`).join(', ')})`
      : '';
    const macroLines = [
      `@macro ${macroName}${paramSig} {`,
      ...shared.map((d) => `  ${d.property}: ${d.value};`),
      ...(isParameterized
        ? varyingProperties.map((vp) => `  ${vp.property}: $${toSafeParamName(vp.property)};`)
        : []),
      '}',
    ];
    const declsPerRule = shared.length + (isParameterized ? varyingProperties.length : 0);
    const estimatedLinesSaved = Math.max(0, (groupRecs.length - 1) * declsPerRule - 2);

    clusters.push({
      kind: isParameterized ? 'parameterized' : 'subset',
      sharedDeclarations: shared,
      varyingProperties,
      rules: groupRecs.map((r) => ({ selector: r.selector, file: r.file, line: r.line })),
      estimatedLinesSaved,
      suggestion: macroLines.join('\n'),
    });
  }

  clusters.sort(
    (a, b) => b.estimatedLinesSaved - a.estimatedLinesSaved || b.rules.length - a.rules.length
  );
  return { clusters };
}

/* ============================================================================
 * 4. Reverse Abstraction Search (`starfall find`, #115.3)
 * ============================================================================ */

export interface AbstractionMatch {
  kind: 'template' | 'slot' | 'variant' | 'macro';
  name: string;
  ownerTemplate?: string;
  file?: string;
  line?: number;
  score: number;
  matchedDeclarations: Array<{ property: string; value: string }>;
  missingDeclarations: Array<{ property: string; value: string }>;
  extraDeclarations: Array<{ property: string; value: string }>;
  reuseSuggestion: string;
}

export interface StarfallFindResult {
  query: string;
  targetDeclarations: Array<{ property: string; value: string }>;
  matches: AbstractionMatch[];
}

function parseFindQueryToDecls(query: string): Map<string, string> {
  const decls = new Map<string, string>();
  const trimmed = query.trim();
  if (!trimmed) return decls;

  // First try parsing semicolon-separated CSS declarations (`display: flex; gap: 8px`)
  if (trimmed.includes(';')) {
    for (const item of splitBlockItems(trimmed)) {
      if (item.type !== 'statement') continue;
      const colon = item.header.indexOf(':');
      if (colon > 0) {
        const p = normProp(item.header.slice(0, colon));
        const v = normVal(item.header.slice(colon + 1));
        if (p && v) decls.set(p, v);
      }
    }
    if (decls.size > 0) return decls;
  }

  // Otherwise parse whitespace-separated tokens: Starfall utilities OR `prop:val` CSS pairs
  const tokens = tokenizeAttributeValue(trimmed).flatMap((t) => expandGroupedTokens(t));
  for (const tok of tokens) {
    const util = resolveUtilityToken(tok);
    if (util && util.declarations.length > 0) {
      for (const [p, v] of util.declarations) {
        decls.set(normProp(p), normVal(v));
      }
      continue;
    }
    const colon = tok.indexOf(':');
    if (colon > 0 && colon < tok.length - 1) {
      decls.set(normProp(tok.slice(0, colon)), normVal(tok.slice(colon + 1)));
    }
  }
  return decls;
}

/**
 * Reverse abstraction search (`starfall find "<props or utilities>"`, `#115.3`):
 * ranks existing `@template`, `@slot`, `@variant`, and `@macro` abstractions by declaration
 * overlap and recommends the minimal reuse path.
 */
export function findMatchingAbstractions(
  ast: StarfallAST,
  query: string,
  options: { limit?: number; includeStdlib?: boolean } = {}
): StarfallFindResult {
  const limit = Math.max(1, options.limit ?? 10);
  const target = parseFindQueryToDecls(query);
  const targetList = [...target.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([property, value]) => ({ property, value }));

  if (target.size === 0) {
    return { query, targetDeclarations: [], matches: [] };
  }

  const candidates = collectDryRecords(ast, true).filter(
    (r) => r.kind === 'template' || r.kind === 'slot' || r.kind === 'variant' || r.kind === 'macro'
  );

  // Also include stdlib templates when requested
  if (options.includeStdlib) {
    for (const tplName of ast.templateOrder) {
      const tpl = ast.templates[tplName];
      if (!tpl || !tpl.isStdlib) continue;
      const decls = new Map<string, string>();
      expandStmtsToDecls(
        [...tpl.baseStatements, ...tpl.blockOrder.flatMap((b) => tpl.blocks[b]?.statements ?? [])],
        ast,
        decls
      );
      if (decls.size > 0) {
        candidates.push({
          kind: 'template',
          name: tpl.name,
          selector: `@template ${tpl.name}`,
          ownerTemplate: tpl.name,
          decls,
        });
      }
    }
  }

  const matches: AbstractionMatch[] = [];
  for (const cand of candidates) {
    const matched: Array<{ property: string; value: string }> = [];
    const missing: Array<{ property: string; value: string }> = [];
    let propKeyOverlap = 0;

    for (const [p, v] of target) {
      const candVal = cand.decls.get(p);
      if (candVal === v) {
        matched.push({ property: p, value: v });
        propKeyOverlap += 1;
      } else if (candVal !== undefined) {
        propKeyOverlap += 0.4;
        missing.push({ property: p, value: v });
      } else {
        missing.push({ property: p, value: v });
      }
    }

    if (propKeyOverlap <= 0) continue;

    const extra: Array<{ property: string; value: string }> = [];
    for (const [p, v] of cand.decls) {
      if (!target.has(p)) extra.push({ property: p, value: v });
    }

    const unionSize = new Set([...target.keys(), ...cand.decls.keys()]).size;
    const coverage = propKeyOverlap / target.size;
    const jaccard = propKeyOverlap / Math.max(1, unionSize);
    const score = Math.round((coverage * 0.65 + jaccard * 0.35) * 1000) / 1000;

    let reuseSuggestion: string;
    if (cand.kind === 'macro') {
      reuseSuggestion =
        missing.length === 0
          ? `@include ${cand.name};`
          : `@include ${cand.name}; /* + ${missing.length} declaration(s) */`;
    } else if (cand.kind === 'template') {
      const tplNode = Object.hasOwn(ast.templates, cand.name)
        ? ast.templates[cand.name]
        : undefined;
      if (tplNode?.abstract) {
        reuseSuggestion = `@template custom-${cand.name} extends ${cand.name} { /* implement abstract hooks */ }`;
      } else if (missing.length === 0) {
        reuseSuggestion = `data-sf="${cand.name}"`;
      } else if (missing.length <= 2) {
        reuseSuggestion = `data-sf="${cand.name} | ${missing.map((m) => `[${m.property}:${m.value.replace(/\s+/g, '_')}]`).join(' ')}"`;
      } else {
        reuseSuggestion = `@template custom-${cand.name} extends ${cand.name} { /* override ${missing.length} declaration(s) */ }`;
      }
    } else if (cand.kind === 'variant') {
      reuseSuggestion = `data-sf="${cand.ownerTemplate ?? ''} ${cand.name}"`.trim();
    } else {
      reuseSuggestion = `data-sf="${cand.name}" (inside ${cand.ownerTemplate ?? 'parent'})`;
    }

    matches.push({
      kind: cand.kind as AbstractionMatch['kind'],
      name: cand.name,
      ownerTemplate: cand.ownerTemplate,
      file: cand.file,
      line: cand.line,
      score,
      matchedDeclarations: matched,
      missingDeclarations: missing,
      extraDeclarations: extra,
      reuseSuggestion,
    });
  }

  matches.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return {
    query,
    targetDeclarations: targetList,
    matches: matches.slice(0, limit),
  };
}

/* ============================================================================
 * 5. Auto-Tokenization Reverse Lookup (`starfall audit --tokens [--fix]`, #115.4)
 * ============================================================================ */

export interface TokenMatchFinding {
  category: 'color' | 'space' | 'radius' | 'text';
  file: string;
  line: number;
  column: number;
  property: string;
  rawValue: string;
  suggestedToken: string;
  exact: boolean;
  distance?: number;
}

export interface TokenAuditResult {
  findings: TokenMatchFinding[];
  exactCount: number;
  approximateCount: number;
}

function srgbChannelToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function rgbToOklab(rgb: SfRgbTuple): [number, number, number] {
  const r = srgbChannelToLinear(rgb[0]);
  const g = srgbChannelToLinear(rgb[1]);
  const b = srgbChannelToLinear(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabDistance(a: SfRgbTuple, b: SfRgbTuple): number {
  const la = rgbToOklab(a);
  const lb = rgbToOklab(b);
  const dL = la[0] - lb[0];
  const da = la[1] - lb[1];
  const db = la[2] - lb[2];
  return Math.sqrt(dL * dL + da * da + db * db);
}

function parseLengthPx(raw: string): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '0') return 0;
  const pxMatch = /^(-?\d+(?:\.\d+)?)px$/.exec(trimmed);
  if (pxMatch) return Number(pxMatch[1]);
  const remMatch = /^(-?\d+(?:\.\d+)?)rem$/.exec(trimmed);
  if (remMatch) return Math.round(Number(remMatch[1]) * 16 * 1000) / 1000;
  return null;
}

const SPACE_PROPS = new Set([
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-inline',
  'padding-inline-start',
  'padding-inline-end',
  'padding-block',
  'padding-block-start',
  'padding-block-end',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'margin-inline',
  'margin-inline-start',
  'margin-inline-end',
  'margin-block',
  'gap',
  'row-gap',
  'column-gap',
]);

const RADIUS_PROPS = new Set([
  'border-radius',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  'border-start-start-radius',
  'border-start-end-radius',
  'border-end-start-radius',
  'border-end-end-radius',
]);

/**
 * Matches raw colors (exact or perceptual OKLab distance, including alpha -> `$color.* | alpha(N%)`),
 * spacing lengths, border radii, and font sizes in `.sf.css` modules back to resolved `@theme` `$tokens`
 * (`starfall audit --tokens`, `#115.4`).
 */
export function auditTokenization(
  ast: StarfallAST,
  files: ReadonlyArray<{ file: string; content: string }>,
  options: { maxColorDelta?: number; allowFiles?: string[] } = {}
): TokenAuditResult {
  const maxColorDelta = options.maxColorDelta ?? 0.035;
  const allowFiles = options.allowFiles ?? [];
  const palette = resolveThemePalettes(ast).light;

  const colorTokens: Array<{ name: string; rgb: SfRgbTuple }> = [];
  const spaceByPx = new Map<number, string>();
  const radiusByPx = new Map<number, string>();
  const textByPx = new Map<number, string>();

  for (const [key, val] of Object.entries(palette)) {
    if (key.startsWith('color.')) {
      const rgb = parseHexRgb(val) ?? evaluateTokenColorExpr(val, palette)?.rgb ?? null;
      if (rgb) colorTokens.push({ name: `$${key}`, rgb });
    } else if (key.startsWith('space.')) {
      const px = parseLengthPx(val);
      if (px !== null && px > 0 && !spaceByPx.has(px)) spaceByPx.set(px, `$${key}`);
    } else if (key.startsWith('radius.')) {
      const px = parseLengthPx(val);
      if (px !== null && px > 0 && !radiusByPx.has(px)) radiusByPx.set(px, `$${key}`);
    } else if (key.startsWith('text.')) {
      const px = parseLengthPx(val);
      if (px !== null && px > 0 && !textByPx.has(px)) textByPx.set(px, `$${key}`);
    }
  }

  const findColorMatch = (
    rawLit: string
  ): { token: string; exact: boolean; distance: number } | null => {
    const parsed = evaluateTokenColorExpr(rawLit, palette);
    if (!parsed || parsed.alpha <= 0) return null;
    let best: { name: string; dist: number; exact: boolean } | null = null;
    for (const ct of colorTokens) {
      const exactRgb =
        ct.rgb[0] === parsed.rgb[0] && ct.rgb[1] === parsed.rgb[1] && ct.rgb[2] === parsed.rgb[2];
      const dist = exactRgb ? 0 : oklabDistance(parsed.rgb, ct.rgb);
      if (dist <= maxColorDelta && (!best || dist < best.dist)) {
        best = { name: ct.name, dist, exact: exactRgb };
      }
    }
    if (!best) return null;
    const pct = Math.round(parsed.alpha * 100);
    const token = pct < 100 ? `${best.name} | alpha(${pct}%)` : best.name;
    return { token, exact: best.exact, distance: Math.round(best.dist * 10000) / 10000 };
  };

  const findings: TokenMatchFinding[] = [];

  for (const { file, content } of files) {
    if (matchesAllowFilePattern(file, allowFiles)) continue;
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    let inTheme = false;
    let themeDepth = 0;

    for (let ln = 0; ln < lines.length; ln++) {
      const lineText = lines[ln];
      const trimmed = lineText.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*')) continue;

      if (!inTheme && /^@theme\b/.test(trimmed) && trimmed.includes('{')) {
        inTheme = true;
        themeDepth = 0;
      }
      if (inTheme) {
        for (const ch of trimmed) {
          if (ch === '{') themeDepth++;
          else if (ch === '}') themeDepth--;
        }
        if (themeDepth <= 0) inTheme = false;
        continue;
      }

      if (trimmed.startsWith('@') || trimmed.includes('{') || trimmed.includes('}')) continue;
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) continue;
      const prop = trimmed.slice(0, colonIdx).trim().toLowerCase();
      let rawValPart = trimmed.slice(colonIdx + 1);
      const commentIdx = rawValPart.indexOf('//');
      if (commentIdx >= 0 && rawValPart[commentIdx - 1] !== ':') {
        rawValPart = rawValPart.slice(0, commentIdx);
      }
      rawValPart = rawValPart.trim();
      if (rawValPart.endsWith(';')) {
        rawValPart = rawValPart.slice(0, -1).trim();
      }
      if (!rawValPart || rawValPart.includes('$') || rawValPart.includes('var(')) continue;

      // 1. Color literals (hex / rgb / rgba / hsl / hsla / oklch / oklab)
      const colorRe =
        /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|(?:rgba?|hsla?|oklch|oklab)\([^)]+\)/g;
      let cm: RegExpExecArray | null;
      while ((cm = colorRe.exec(rawValPart)) !== null) {
        const hit = findColorMatch(cm[0]);
        if (hit) {
          const col = Math.max(1, lineText.indexOf(cm[0]) + 1);
          findings.push({
            category: 'color',
            file,
            line: ln + 1,
            column: col,
            property: prop,
            rawValue: cm[0],
            suggestedToken: hit.token,
            exact: hit.exact,
            distance: hit.distance,
          });
        }
      }

      // 2. Exact spacing / radius / font-size single-length match
      const px = parseLengthPx(rawValPart);
      if (px !== null && px > 0) {
        let matchedTok: string | undefined;
        let category: 'space' | 'radius' | 'text' | null = null;
        if (SPACE_PROPS.has(prop)) {
          matchedTok = spaceByPx.get(px);
          category = 'space';
        } else if (RADIUS_PROPS.has(prop)) {
          matchedTok = radiusByPx.get(px);
          category = 'radius';
        } else if (prop === 'font-size') {
          matchedTok = textByPx.get(px);
          category = 'text';
        }
        if (matchedTok && category) {
          const col = Math.max(1, lineText.indexOf(rawValPart, lineText.indexOf(':')) + 1);
          findings.push({
            category,
            file,
            line: ln + 1,
            column: col,
            property: prop,
            rawValue: rawValPart,
            suggestedToken: matchedTok,
            exact: true,
          });
        }
      }
    }
  }

  return {
    findings,
    exactCount: findings.filter((f) => f.exact).length,
    approximateCount: findings.filter((f) => !f.exact).length,
  };
}

/**
 * Safely replaces exact raw color/space/radius/text token matches inside a `.sf.css` file
 * with their matching `@theme` `$token` references (`starfall audit --tokens --fix`, `#115.4`).
 */
export function applyTokenizationFixes(
  source: string,
  findings: readonly TokenMatchFinding[]
): { output: string; replacedCount: number } {
  const exactOnly = findings.filter((f) => f.exact && f.line > 0);
  if (exactOnly.length === 0) return { output: source, replacedCount: 0 };

  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let replacedCount = 0;

  // Apply right-to-left per line so column offsets stay exact
  const byLine = new Map<number, TokenMatchFinding[]>();
  for (const f of exactOnly) {
    const list = byLine.get(f.line) ?? [];
    list.push(f);
    byLine.set(f.line, list);
  }

  for (const [lineNum, lineFindings] of byLine) {
    const idx = lineNum - 1;
    if (idx < 0 || idx >= lines.length) continue;
    let text = lines[idx];
    const sorted = [...lineFindings].sort((a, b) => b.column - a.column);
    for (const f of sorted) {
      const start = Math.max(0, f.column - 1);
      if (text.slice(start, start + f.rawValue.length) === f.rawValue) {
        const before = text.slice(0, start);
        const after = text.slice(start + f.rawValue.length);
        // Avoid replacing inside quoted strings
        let quote: '"' | "'" | null = null;
        for (let k = 0; k < before.length; k++) {
          const ch = before[k];
          if (quote) {
            if (ch === quote && !isEscapedAt(before, k)) quote = null;
          } else if (ch === '"' || ch === "'") {
            quote = ch;
          }
        }
        if (quote) continue;
        text = `${before}${f.suggestedToken}${after}`;
        replacedCount++;
      }
    }
    lines[idx] = text;
  }

  return {
    output: replacedCount > 0 ? lines.join(eol) : source,
    replacedCount,
  };
}

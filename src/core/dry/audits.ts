import { resolveThemePalettes } from '../compiler.js';
import {
  expandGroupedTokens,
  extractCheckableSpans,
  tokenizeAttributeValue,
} from '../extractor.js';
import { matchesAllowFilePattern } from '../linter/shared.js';
import { splitBlockItems } from '../parser.js';
import type { StarfallAST, StarfallDiagnostic } from '../types.js';
import { resolveUtilityToken } from '../utilities.js';
import {
  collectDryRecords,
  expandStmtsToDecls,
  normProp,
  normVal,
  type DryRuleRecord,
} from './records.js';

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
  keywordCount: number;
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
    rawCount: entries.filter((e) => !e.usesToken && e.resolvedValue !== null).length,
    tokenCount: entries.filter((e) => e.usesToken).length,
    keywordCount: entries.filter((e) => !e.usesToken && e.resolvedValue === null).length,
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
  options: { minDeclarations?: number; allowFiles?: string[]; limit?: number } = {}
): FuzzyDryAuditResult {
  const minDecls = Math.max(2, options.minDeclarations ?? 3);
  const allowFiles = options.allowFiles ?? [];
  const records = collectDryRecords(ast, false, { expandIncludes: false }).filter(
    (r) => r.decls.size >= minDecls && (!r.file || !matchesAllowFilePattern(r.file, allowFiles))
  );

  // Pairwise clustering keyed by canonical shared declaration signature
  const subsetClusters = new Map<
    string,
    {
      shared: Array<{ property: string; value: string }>;
      sharedKeys: Set<string>;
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
      if (!subsetClusters.has(sig)) {
        subsetClusters.set(sig, {
          shared,
          sharedKeys: new Set(shared.map((s) => `${s.property}:${s.value}`)),
        });
      }
    }
  }

  interface CandidateCluster {
    shared: Array<{ property: string; value: string }>;
    sharedKeys: Set<string>;
    records: DryRuleRecord[];
    recordSet: Set<DryRuleRecord>;
    varyingProperties: Array<{ property: string; values: string[] }>;
    isParameterized: boolean;
    estimatedLinesSaved: number;
  }

  const candidates: CandidateCluster[] = [];

  for (const { shared, sharedKeys } of subsetClusters.values()) {
    // Expand to the full closed set of rules containing every shared declaration
    const groupRecs = records.filter((r) =>
      shared.every((s) => r.decls.get(s.property) === s.value)
    );
    if (groupRecs.length < 2) continue;
    // Skip clusters where every rule is an exact match of `shared` (handled by exact audit)
    if (groupRecs.every((r) => r.decls.size === shared.length)) continue;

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
    const declsPerRule = shared.length + (isParameterized ? varyingProperties.length : 0);
    const estimatedLinesSaved = Math.max(0, (groupRecs.length - 1) * declsPerRule - 2);

    candidates.push({
      shared,
      sharedKeys,
      records: groupRecs,
      recordSet: new Set(groupRecs),
      varyingProperties,
      isParameterized,
      estimatedLinesSaved,
    });
  }

  candidates.sort(
    (a, b) =>
      b.estimatedLinesSaved - a.estimatedLinesSaved ||
      b.records.length - a.records.length ||
      b.shared.length - a.shared.length
  );

  const isSubset = <T>(sub: Set<T>, sup: Set<T>): boolean => {
    if (sub.size > sup.size) return false;
    for (const item of sub) {
      if (!sup.has(item)) return false;
    }
    return true;
  };

  // Prune clusters strictly subsumed by higher-impact clusters (same/subset rules with
  // subset declarations, or subset rules adding fewer than `minDecls` extra declarations).
  const kept: CandidateCluster[] = [];
  for (const cand of candidates) {
    const subsumed = kept.some((k) => {
      if (!isSubset(cand.recordSet, k.recordSet)) return false;
      if (isSubset(cand.sharedKeys, k.sharedKeys)) return true;
      if (isSubset(k.sharedKeys, cand.sharedKeys)) {
        return cand.sharedKeys.size - k.sharedKeys.size < minDecls;
      }
      return false;
    });
    if (!subsumed) {
      kept.push(cand);
    }
  }

  const limited = options.limit !== undefined ? kept.slice(0, Math.max(1, options.limit)) : kept;

  const clusters: FuzzyDuplicateCluster[] = limited.map((entry, idx) => {
    const macroName = `shared-pattern-${idx + 1}`;
    const paramSig = entry.isParameterized
      ? `(${entry.varyingProperties.map((vp) => `$${toSafeParamName(vp.property)}`).join(', ')})`
      : '';
    const macroLines = [
      `@macro ${macroName}${paramSig} {`,
      ...entry.shared.map((d) => `  ${d.property}: ${d.value};`),
      ...(entry.isParameterized
        ? entry.varyingProperties.map((vp) => `  ${vp.property}: $${toSafeParamName(vp.property)};`)
        : []),
      '}',
    ];
    return {
      kind: entry.isParameterized ? 'parameterized' : 'subset',
      sharedDeclarations: entry.shared,
      varyingProperties: entry.varyingProperties,
      rules: entry.records.map((r) => ({ selector: r.selector, file: r.file, line: r.line })),
      estimatedLinesSaved: entry.estimatedLinesSaved,
      suggestion: macroLines.join('\n'),
    };
  });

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
      if (tplNode?.isAbstract) {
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

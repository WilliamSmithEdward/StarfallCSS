import { isEscapedAt, splitTopLevel } from './filters.js';
import { matchesAllowFilePattern } from './linter.js';
import { getAstLocation, splitBlockItems } from './parser.js';
import type {
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StarfallLayerTier,
  TemplateNode,
} from './types.js';
import { resolveUtilityToken } from './utilities.js';

export interface StarfallDuplicatesRule {
  enabled?: boolean;
  /** Minimum normalized declarations required to report a duplicate declaration block. Defaults to 3. */
  minDeclarations?: number;
  /** Detect rules whose declarations match or contain an existing `@macro` body. Defaults to true. */
  checkMacroMatches?: boolean;
  allowFiles?: string[];
}

export interface StarfallCascadeShadowRule {
  enabled?: boolean;
  /** Class suffixes treated as state/modifier selectors (defaults to standard interactive/visual modifiers). */
  modifierSuffixes?: string[];
  allowFiles?: string[];
}

export interface StarfallLayoutSafetyRule {
  enabled?: boolean;
  /** Warn when a child of an auto-height flex column (`max-height` without `height`) uses `flex: 1` / `flex-basis: 0`. Defaults to true. */
  noZeroBasisInAutoFlexColumn?: boolean;
  /** Warn when a flex-growing scroll container (`overflow-y: auto`/`overflow: auto`) omits `min-height: 0`. Defaults to true. */
  requireMinHeightOnFlexScroll?: boolean;
  /** Warn when a rule declares `text-overflow: ellipsis` without `min-width: 0` (or a truncation `@macro`). Defaults to true. */
  requireMinWidthOnEllipsis?: boolean;
  allowFiles?: string[];
}

export interface MacroMatchFinding {
  macroName: string;
  selector: string;
  file?: string;
  line?: number;
  matchedDeclarations: Array<{ property: string; value: string }>;
  exactMatch: boolean;
  suggestion: string;
}

export interface DuplicateBlockOccurrence {
  selector: string;
  file?: string;
  line?: number;
}

export interface DuplicateBlockGroup {
  declarations: Array<{ property: string; value: string }>;
  occurrences: DuplicateBlockOccurrence[];
}

export interface StarfallDryAuditResult {
  macroMatches: MacroMatchFinding[];
  duplicateBlocks: DuplicateBlockGroup[];
  diagnostics: StarfallDiagnostic[];
}

interface ExtractedRuleRecord {
  selector: string;
  layer: StarfallLayerTier | 'unlayered';
  conditionKey: string;
  file?: string;
  line?: number;
  /** Direct (non-expanded) normalized declarations in this rule block. */
  directDecls: Map<string, string>;
  /** Effective declarations including `@apply`, `@include`, and `@use` expansions. */
  effectiveDecls: Map<string, string>;
  includedMacros: Set<string>;
  usedTemplates: Set<string>;
  ownerTemplate?: string;
  ownerKind: 'template' | 'slot' | 'variant' | 'state' | 'nested' | 'layered' | 'raw';
  parentRule?: ExtractedRuleRecord;
}

function normalizeDeclProp(prop: string): string {
  return prop.trim().toLowerCase();
}

function normalizeDeclVal(val: string): string {
  return val.trim().replace(/\s+/g, ' ').replace(/;$/, '');
}

function flattenSlotStmts(slot: SlotNode): RuleStatement[] {
  if (!slot.blockOrder || slot.blockOrder.length === 0 || !slot.blocks) {
    return slot.statements;
  }
  const out: RuleStatement[] = [...slot.statements];
  for (const bName of slot.blockOrder) {
    if (Object.hasOwn(slot.blocks, bName)) {
      out.push(...slot.blocks[bName].statements);
    }
  }
  return out;
}

function expandDeclsInto(
  statements: RuleStatement[],
  ast: StarfallAST,
  directDecls: Map<string, string>,
  effectiveDecls: Map<string, string>,
  includedMacros: Set<string>,
  usedTemplates: Set<string>,
  isDirectLevel: boolean,
  visitedMacros: Set<string> = new Set(),
  visitedTemplates: Set<string> = new Set()
): void {
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      const prop = normalizeDeclProp(stmt.property);
      const val = normalizeDeclVal(stmt.value);
      if (isDirectLevel) directDecls.set(prop, val);
      effectiveDecls.set(prop, val);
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
          effectiveDecls.set(normalizeDeclProp(p), normalizeDeclVal(v));
        }
      }
    } else if (stmt.kind === 'include') {
      includedMacros.add(stmt.name);
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        expandDeclsInto(
          ast.macros[stmt.name].statements,
          ast,
          directDecls,
          effectiveDecls,
          includedMacros,
          usedTemplates,
          false,
          visitedMacros,
          visitedTemplates
        );
      }
    } else if (stmt.kind === 'use') {
      usedTemplates.add(stmt.name);
      if (!visitedTemplates.has(stmt.name) && Object.hasOwn(ast.templates, stmt.name)) {
        visitedTemplates.add(stmt.name);
        const target = ast.templates[stmt.name];
        const allStmts: RuleStatement[] = [...target.baseStatements];
        for (const bName of target.blockOrder) {
          if (Object.hasOwn(target.blocks, bName)) {
            allStmts.push(...target.blocks[bName].statements);
          }
        }
        expandDeclsInto(
          allStmts,
          ast,
          directDecls,
          effectiveDecls,
          includedMacros,
          usedTemplates,
          false,
          visitedMacros,
          visitedTemplates
        );
      } else if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        includedMacros.add(stmt.name);
        visitedMacros.add(stmt.name);
        expandDeclsInto(
          ast.macros[stmt.name].statements,
          ast,
          directDecls,
          effectiveDecls,
          includedMacros,
          usedTemplates,
          false,
          visitedMacros,
          visitedTemplates
        );
      }
    }
  }
}

function combineNestedLabel(parentSel: string, childSel: string): string {
  const cleanChild = childSel.trim();
  if (!parentSel) return cleanChild;
  if (cleanChild.includes('&')) return cleanChild.replace(/&/g, parentSel);
  return `${parentSel} ${cleanChild}`;
}

function collectRulesFromStatements(
  selector: string,
  layer: StarfallLayerTier | 'unlayered',
  conditionKey: string,
  statements: RuleStatement[],
  ast: StarfallAST,
  out: ExtractedRuleRecord[],
  meta: {
    file?: string;
    line?: number;
    ownerTemplate?: string;
    ownerKind: ExtractedRuleRecord['ownerKind'];
    parentRule?: ExtractedRuleRecord;
  }
): ExtractedRuleRecord | undefined {
  const directDecls = new Map<string, string>();
  const effectiveDecls = new Map<string, string>();
  const includedMacros = new Set<string>();
  const usedTemplates = new Set<string>();

  expandDeclsInto(
    statements,
    ast,
    directDecls,
    effectiveDecls,
    includedMacros,
    usedTemplates,
    true
  );

  let selfRecord: ExtractedRuleRecord | undefined;
  if (directDecls.size > 0 || effectiveDecls.size > 0) {
    selfRecord = {
      selector,
      layer,
      conditionKey,
      file: meta.file,
      line: meta.line,
      directDecls,
      effectiveDecls,
      includedMacros,
      usedTemplates,
      ownerTemplate: meta.ownerTemplate,
      ownerKind: meta.ownerKind,
      parentRule: meta.parentRule,
    };
    out.push(selfRecord);
  }

  for (const stmt of statements) {
    if (stmt.kind === 'nested') {
      const stmtLoc = getAstLocation(stmt);
      const rawSel = stmt.selector.trim();
      if (
        rawSel.startsWith('@media') ||
        rawSel.startsWith('@container') ||
        rawSel.startsWith('@supports') ||
        rawSel.startsWith('@starting-style') ||
        rawSel === '@rtl' ||
        rawSel === '@ltr' ||
        rawSel === '@motion-reduce' ||
        rawSel === '@motion-safe' ||
        rawSel === '@forced-colors' ||
        rawSel === '@contrast-more' ||
        rawSel === '@dark' ||
        rawSel === '@light'
      ) {
        collectRulesFromStatements(
          selector,
          layer,
          conditionKey ? `${conditionKey} & ${rawSel}` : rawSel,
          stmt.statements,
          ast,
          out,
          {
            file: stmtLoc?.file ?? meta.file,
            line: stmtLoc?.line ?? meta.line,
            ownerTemplate: meta.ownerTemplate,
            ownerKind: meta.ownerKind,
            parentRule: selfRecord ?? meta.parentRule,
          }
        );
      } else {
        const nextSel = combineNestedLabel(selector, rawSel);
        collectRulesFromStatements(nextSel, layer, conditionKey, stmt.statements, ast, out, {
          file: stmtLoc?.file ?? meta.file,
          line: stmtLoc?.line ?? meta.line,
          ownerTemplate: meta.ownerTemplate,
          ownerKind: 'nested',
          parentRule: selfRecord ?? meta.parentRule,
        });
      }
    }
  }

  return selfRecord;
}

function collectRulesFromRawCss(ast: StarfallAST, out: ExtractedRuleRecord[]): void {
  for (const chunk of ast.rawCss) {
    const trimmed = chunk.trim();
    if (
      !trimmed ||
      trimmed.startsWith('@import') ||
      trimmed.startsWith('@keyframes') ||
      trimmed.startsWith('@font-face')
    ) {
      continue;
    }
    const items = splitBlockItems(trimmed, 1);
    for (const item of items) {
      if (item.type !== 'block') continue;
      const bodyItems = splitBlockItems(item.body ?? '', item.bodyLine ?? 1);
      const directDecls = new Map<string, string>();
      const effectiveDecls = new Map<string, string>();
      for (const bi of bodyItems) {
        if (bi.type !== 'statement') continue;
        const colon = bi.header.indexOf(':');
        if (colon > 0) {
          const prop = normalizeDeclProp(bi.header.slice(0, colon));
          const val = normalizeDeclVal(bi.header.slice(colon + 1));
          directDecls.set(prop, val);
          effectiveDecls.set(prop, val);
        }
      }
      if (directDecls.size > 0) {
        out.push({
          selector: item.header.trim(),
          layer: 'unlayered',
          conditionKey: '',
          directDecls,
          effectiveDecls,
          includedMacros: new Set(),
          usedTemplates: new Set(),
          ownerKind: 'raw',
        });
      }
    }
  }
}

function collectAllRuleRecords(ast: StarfallAST): ExtractedRuleRecord[] {
  const records: ExtractedRuleRecord[] = [];

  for (const tplName of ast.templateOrder) {
    const tpl: TemplateNode | undefined = Object.hasOwn(ast.templates, tplName)
      ? ast.templates[tplName]
      : undefined;
    if (!tpl || tpl.isStdlib) continue;

    const tplLoc = getAstLocation(tpl);
    const allBaseStmts: RuleStatement[] = [...tpl.baseStatements];
    for (const bName of tpl.blockOrder) {
      if (Object.hasOwn(tpl.blocks, bName)) {
        allBaseStmts.push(...tpl.blocks[bName].statements);
      }
    }

    const baseRec = collectRulesFromStatements(
      `@template ${tpl.name}`,
      'templates',
      '',
      allBaseStmts,
      ast,
      records,
      {
        file: tplLoc?.file,
        line: tplLoc?.line,
        ownerTemplate: tpl.name,
        ownerKind: 'template',
      }
    );

    for (const sl of tpl.slots) {
      const slLoc = getAstLocation(sl);
      collectRulesFromStatements(
        `@template ${tpl.name} > @slot ${sl.target}`,
        'slots',
        '',
        flattenSlotStmts(sl),
        ast,
        records,
        {
          file: slLoc?.file ?? tplLoc?.file,
          line: slLoc?.line ?? tplLoc?.line,
          ownerTemplate: tpl.name,
          ownerKind: 'slot',
          parentRule: baseRec,
        }
      );
    }

    for (const v of tpl.variants) {
      const vLoc = getAstLocation(v);
      const label = v.group ? `${v.group}:${v.name}` : v.name;
      const vRec = collectRulesFromStatements(
        `@template ${tpl.name} @variant ${label}`,
        'variants',
        '',
        v.statements,
        ast,
        records,
        {
          file: vLoc?.file ?? tplLoc?.file,
          line: vLoc?.line ?? tplLoc?.line,
          ownerTemplate: tpl.name,
          ownerKind: 'variant',
          parentRule: baseRec,
        }
      );
      for (const sl of v.slots ?? []) {
        const slLoc = getAstLocation(sl);
        collectRulesFromStatements(
          `@template ${tpl.name} @variant ${label} > @slot ${sl.target}`,
          'variants',
          '',
          flattenSlotStmts(sl),
          ast,
          records,
          {
            file: slLoc?.file ?? vLoc?.file ?? tplLoc?.file,
            line: slLoc?.line ?? vLoc?.line ?? tplLoc?.line,
            ownerTemplate: tpl.name,
            ownerKind: 'slot',
            parentRule: vRec ?? baseRec,
          }
        );
      }
    }

    for (const st of tpl.states) {
      const stLoc = getAstLocation(st);
      const stRec = collectRulesFromStatements(
        `@template ${tpl.name} @state ${st.name}`,
        'templates',
        '',
        st.statements,
        ast,
        records,
        {
          file: stLoc?.file ?? tplLoc?.file,
          line: stLoc?.line ?? tplLoc?.line,
          ownerTemplate: tpl.name,
          ownerKind: 'state',
          parentRule: baseRec,
        }
      );
      for (const sl of st.slots ?? []) {
        const slLoc = getAstLocation(sl);
        collectRulesFromStatements(
          `@template ${tpl.name} @state ${st.name} > @slot ${sl.target}`,
          'variants',
          '',
          flattenSlotStmts(sl),
          ast,
          records,
          {
            file: slLoc?.file ?? stLoc?.file ?? tplLoc?.file,
            line: slLoc?.line ?? stLoc?.line ?? tplLoc?.line,
            ownerTemplate: tpl.name,
            ownerKind: 'slot',
            parentRule: stRec ?? baseRec,
          }
        );
      }
    }
  }

  for (const layered of ast.layeredCss) {
    const blkLoc = getAstLocation(layered);
    collectRulesFromStatements('', layered.layer, '', layered.statements, ast, records, {
      file: blkLoc?.file,
      line: blkLoc?.line,
      ownerKind: 'layered',
    });
  }

  collectRulesFromRawCss(ast, records);
  return records;
}

function extractMacroDecls(macro: MacroNode, ast: StarfallAST): Map<string, string> {
  const direct = new Map<string, string>();
  const effective = new Map<string, string>();
  expandDeclsInto(macro.statements, ast, direct, effective, new Set(), new Set(), true);
  return effective;
}

/**
 * Active DRY auditor (`#109`): detects rules whose declarations duplicate an existing
 * `@macro` body (suggesting `@include <macro>;`) and groups rules sharing `>= minDeclarations`
 * identical normalized declarations across `.sf.css` modules.
 */
export function auditStarfallDuplicates(
  ast: StarfallAST,
  options: StarfallDuplicatesRule = {}
): StarfallDryAuditResult {
  const minDeclarations = Math.max(2, options.minDeclarations ?? 3);
  const checkMacroMatches = options.checkMacroMatches !== false;
  const allowFiles = options.allowFiles ?? [];

  const allRecords = collectAllRuleRecords(ast).filter(
    (rec) => !rec.file || !matchesAllowFilePattern(rec.file, allowFiles)
  );

  const macroMatches: MacroMatchFinding[] = [];
  const diagnostics: StarfallDiagnostic[] = [];

  // 1. Macro-match detection
  if (checkMacroMatches) {
    const candidateMacros: Array<{ name: string; decls: Map<string, string> }> = [];
    for (const macro of Object.values(ast.macros)) {
      const hasRequiredParams = macro.params.some((p) => p.defaultValue === '');
      if (hasRequiredParams) continue;
      const decls = extractMacroDecls(macro, ast);
      if (decls.size >= 2) {
        candidateMacros.push({ name: macro.name, decls });
      }
    }
    // Prefer larger macros first so specific matches take priority over tiny subsets
    candidateMacros.sort((a, b) => b.decls.size - a.decls.size);

    for (const rec of allRecords) {
      if (rec.directDecls.size < 2) continue;
      for (const macro of candidateMacros) {
        if (rec.includedMacros.has(macro.name)) continue;
        let allMatched = true;
        const matchedEntries: Array<{ property: string; value: string }> = [];
        for (const [prop, val] of macro.decls) {
          if (rec.directDecls.get(prop) !== val) {
            allMatched = false;
            break;
          }
          matchedEntries.push({ property: prop, value: val });
        }
        if (allMatched) {
          const exactMatch = rec.directDecls.size === macro.decls.size;
          const suggestion = `@include ${macro.name};`;
          macroMatches.push({
            macroName: macro.name,
            selector: rec.selector,
            file: rec.file,
            line: rec.line,
            matchedDeclarations: matchedEntries,
            exactMatch,
            suggestion,
          });
          diagnostics.push({
            level: 'warning',
            code: 'SF_MACRO_MATCH',
            token: macro.name,
            suggestion,
            file: rec.file,
            line: rec.line,
            message: `Rule "${rec.selector}" duplicates all ${macro.decls.size} declarations of @macro "${macro.name}". Replace with "${suggestion}".`,
          });
          break;
        }
      }
    }
  }

  // 2. Duplicate declaration-block detection
  const groupsMap = new Map<
    string,
    {
      declarations: Array<{ property: string; value: string }>;
      occurrences: DuplicateBlockOccurrence[];
    }
  >();

  for (const rec of allRecords) {
    if (rec.directDecls.size < minDeclarations) continue;
    const sortedEntries = [...rec.directDecls.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([property, value]) => ({ property, value }));
    const signature = sortedEntries.map((e) => `${e.property}:${e.value}`).join(';');
    const existing = groupsMap.get(signature);
    const occ: DuplicateBlockOccurrence = {
      selector: rec.selector,
      file: rec.file,
      line: rec.line,
    };
    if (existing) {
      existing.occurrences.push(occ);
    } else {
      groupsMap.set(signature, { declarations: sortedEntries, occurrences: [occ] });
    }
  }

  const duplicateBlocks: DuplicateBlockGroup[] = [];
  for (const group of groupsMap.values()) {
    if (group.occurrences.length < 2) continue;
    duplicateBlocks.push(group);
    const first = group.occurrences[0];
    for (let i = 1; i < group.occurrences.length; i++) {
      const dup = group.occurrences[i];
      const firstLoc = first.file
        ? `${first.file}${first.line ? `:${first.line}` : ''}`
        : first.selector;
      diagnostics.push({
        level: 'warning',
        code: 'SF_DUPLICATE_BLOCK',
        token: dup.selector,
        file: dup.file,
        line: dup.line,
        message: `Rule "${dup.selector}" duplicates ${group.declarations.length} declarations identical to "${first.selector}" (${firstLoc}). Extract a shared @macro or @template.`,
      });
    }
  }

  return { macroMatches, duplicateBlocks, diagnostics };
}

/**
 * Safely replaces matched declaration lines inside a `.sf.css` file with `@include <macro>;`
 * for `starfall audit --duplicates --fix`.
 */
export function applyMacroMatchFixes(
  source: string,
  matches: readonly MacroMatchFinding[]
): { output: string; replacedCount: number } {
  if (matches.length === 0) return { output: source, replacedCount: 0 };
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let replacedCount = 0;

  // Apply bottom-up by line number so line offsets remain valid
  const sorted = [...matches]
    .filter((m) => m.line !== undefined && m.line > 0)
    .sort((a, b) => (b.line ?? 0) - (a.line ?? 0));

  for (const m of sorted) {
    const startIdx = (m.line ?? 1) - 1;
    if (startIdx < 0 || startIdx >= lines.length) continue;

    // Locate the rule's opening `{` and closing `}`
    let openLine = startIdx;
    while (openLine < lines.length && !lines[openLine].includes('{')) openLine++;
    if (openLine >= lines.length) continue;

    let depth = 0;
    let closeLine = openLine;
    for (let i = openLine; i < lines.length; i++) {
      for (const ch of lines[i]) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
      }
      if (depth <= 0) {
        closeLine = i;
        break;
      }
    }
    if (closeLine <= openLine) continue;

    const targetMap = new Map(m.matchedDeclarations.map((d) => [d.property, d.value]));
    const matchedLineIndices: number[] = [];
    let declIndent = '  ';

    for (let i = openLine + 1; i < closeLine; i++) {
      const lineText = lines[i];
      const trimmed = lineText.trim();
      if (!trimmed || trimmed.startsWith('//') || trimmed.includes('{') || trimmed.includes('}')) {
        continue;
      }
      const colon = trimmed.indexOf(':');
      if (colon <= 0) continue;
      const prop = normalizeDeclProp(trimmed.slice(0, colon));
      const val = normalizeDeclVal(trimmed.slice(colon + 1));
      if (targetMap.get(prop) === val) {
        if (matchedLineIndices.length === 0) {
          const lead = /^(\s*)/.exec(lineText)?.[1];
          if (lead) declIndent = lead;
        }
        matchedLineIndices.push(i);
      }
    }

    if (matchedLineIndices.length === targetMap.size) {
      const firstMatched = matchedLineIndices[0];
      const matchedSet = new Set(matchedLineIndices);
      const rebuilt: string[] = [];
      for (let i = openLine + 1; i < closeLine; i++) {
        if (i === firstMatched) {
          rebuilt.push(`${declIndent}@include ${m.macroName};`);
        } else if (!matchedSet.has(i)) {
          rebuilt.push(lines[i]);
        }
      }
      lines.splice(openLine + 1, closeLine - openLine - 1, ...rebuilt);
      replacedCount++;
    }
  }

  return {
    output: replacedCount > 0 ? lines.join(eol) : source,
    replacedCount,
  };
}

const DEFAULT_MODIFIER_SUFFIXES = [
  '-focused',
  '-active',
  '-selected',
  '-dimmed',
  '-disabled',
  '-hover',
  '-open',
  '-closed',
  '-checked',
  '-pressed',
  '-current',
  '-invalid',
  '-highlighted',
  '-expanded',
  '-collapsed',
  '-error',
  '-dragging',
];

/**
 * Computes standard CSS selector specificity `[ids, classes/attrs/pseudos, elements]` in linear time.
 */
export function computeSelectorSpecificity(selector: string): [number, number, number] {
  let ids = 0;
  let classes = 0;
  let elements = 0;
  let i = 0;
  let quote: '"' | "'" | null = null;

  while (i < selector.length) {
    const ch = selector[i];
    if (quote) {
      if (ch === quote && !isEscapedAt(selector, i)) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '[') {
      classes++;
      let depth = 1;
      i++;
      while (i < selector.length && depth > 0) {
        if (selector[i] === '[') depth++;
        else if (selector[i] === ']') depth--;
        i++;
      }
      continue;
    }
    if (ch === '#') {
      ids++;
      i++;
      while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
      continue;
    }
    if (ch === '.') {
      classes++;
      i++;
      while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
      continue;
    }
    if (ch === ':') {
      if (selector[i + 1] === ':') {
        elements++;
        i += 2;
        while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
        continue;
      }
      let j = i + 1;
      while (j < selector.length && /[a-zA-Z0-9_-]/.test(selector[j])) j++;
      const pseudoName = selector.slice(i + 1, j).toLowerCase();
      if (selector[j] === '(') {
        let depth = 1;
        let k = j + 1;
        while (k < selector.length && depth > 0) {
          if (selector[k] === '(') depth++;
          else if (selector[k] === ')') depth--;
          k++;
        }
        const inner = selector.slice(j + 1, k - 1);
        if (pseudoName === 'where') {
          // :where() has zero specificity
        } else if (pseudoName === 'is' || pseudoName === 'not' || pseudoName === 'has') {
          let best: [number, number, number] = [0, 0, 0];
          for (const branch of splitTopLevel(inner, ',')) {
            const sp = computeSelectorSpecificity(branch.trim());
            if (compareSpecificity(sp, best) > 0) best = sp;
          }
          ids += best[0];
          classes += best[1];
          elements += best[2];
        } else {
          classes++;
        }
        i = k;
        continue;
      }
      classes++;
      i = j;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      elements++;
      while (i < selector.length && /[a-zA-Z0-9_-]/.test(selector[i])) i++;
      continue;
    }
    i++;
  }

  return [ids, classes, elements];
}

function compareSpecificity(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

function extractLeadingClassAndTail(branch: string): { className: string; tail: string } | null {
  const trimmed = branch.trim();
  const m = /^\.([a-zA-Z_-][a-zA-Z0-9_-]*)([\s\S]*)$/.exec(trimmed);
  if (!m) return null;
  return { className: m[1], tail: m[2].trim() };
}

function findModifierBase(
  className: string,
  suffixes: readonly string[]
): { base: string; suffix: string; prefix: string } | null {
  for (const suffix of suffixes) {
    if (className.endsWith(suffix) && className.length > suffix.length + 1) {
      let base = className.slice(0, -suffix.length);
      while (base.endsWith('-')) {
        base = base.slice(0, -1);
      }
      if (!base) continue;
      const firstDash = base.indexOf('-');
      const prefix = firstDash > 0 ? base.slice(0, firstDash) : base;
      return { base, suffix, prefix };
    }
  }
  return null;
}

/**
 * Static cascade-order and modifier-shadowing analyzer (`#110`):
 * 1. Detects same-layer modifier rules (e.g. `.depgraph-node-focused rect` or `.depgraph-dimmed`)
 *    shadowed by later base/component rules of equal or higher specificity in the same `@layer`.
 * 2. Detects `@layer sf.utilities` rules unconditionally overriding properties declared in a
 *    `@template`'s `@state` or `@variant` block.
 */
export function lintCascadeShadowing(
  ast: StarfallAST,
  rule: boolean | StarfallCascadeShadowRule = true
): StarfallDiagnostic[] {
  if (!rule) return [];
  const cfg: StarfallCascadeShadowRule = rule === true ? { enabled: true } : rule;
  if (cfg.enabled === false) return [];

  const suffixes =
    cfg.modifierSuffixes && cfg.modifierSuffixes.length > 0
      ? cfg.modifierSuffixes
      : DEFAULT_MODIFIER_SUFFIXES;
  const allowFiles = cfg.allowFiles ?? [];

  const allRecords = collectAllRuleRecords(ast).filter(
    (rec) => !rec.file || !matchesAllowFilePattern(rec.file, allowFiles)
  );
  const diagnostics: StarfallDiagnostic[] = [];
  const dedupe = new Set<string>();

  // 1. Same-layer modifier shadowing (across layered CSS and raw rules)
  interface BranchEntry {
    rec: ExtractedRuleRecord;
    branch: string;
    specificity: [number, number, number];
    parsed: { className: string; tail: string } | null;
    modifier: { base: string; suffix: string; prefix: string } | null;
  }

  const byLayer = new Map<string, BranchEntry[]>();
  for (const rec of allRecords) {
    if (rec.ownerKind !== 'layered' && rec.ownerKind !== 'nested' && rec.ownerKind !== 'raw') {
      continue;
    }
    if (rec.selector.startsWith('@template ')) continue;
    const key = `${rec.layer}::${rec.conditionKey}`;
    const list = byLayer.get(key) ?? [];
    for (const branch of splitTopLevel(rec.selector, ',')) {
      const clean = branch.trim();
      if (!clean) continue;
      const parsed = extractLeadingClassAndTail(clean);
      const modifier = parsed ? findModifierBase(parsed.className, suffixes) : null;
      list.push({
        rec,
        branch: clean,
        specificity: computeSelectorSpecificity(clean),
        parsed,
        modifier,
      });
    }
    byLayer.set(key, list);
  }

  for (const entries of byLayer.values()) {
    for (let i = 0; i < entries.length; i++) {
      const earlier = entries[i];
      if (!earlier.parsed || !earlier.modifier) continue;

      for (let j = i + 1; j < entries.length; j++) {
        const later = entries[j];
        if (!later.parsed) continue;
        if (later.modifier) continue; // Another modifier rule is not a base override
        if (later.branch === earlier.branch) continue;
        if (compareSpecificity(later.specificity, earlier.specificity) < 0) continue;

        const sameExactBaseAndTail =
          later.parsed.className === earlier.modifier.base &&
          later.parsed.tail === earlier.parsed.tail;
        const sameFamilyModifier =
          earlier.modifier.base === earlier.modifier.prefix &&
          later.parsed.className.startsWith(`${earlier.modifier.base}-`) &&
          later.parsed.tail === earlier.parsed.tail;

        if (!sameExactBaseAndTail && !sameFamilyModifier) continue;

        const shadowedProps: string[] = [];
        for (const prop of earlier.rec.effectiveDecls.keys()) {
          if (later.rec.effectiveDecls.has(prop)) {
            shadowedProps.push(prop);
          }
        }
        if (shadowedProps.length === 0) continue;

        const key = `${earlier.branch}|${later.branch}|${shadowedProps.join(',')}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);

        const earlierLoc = earlier.rec.file
          ? `${earlier.rec.file}${earlier.rec.line ? `:${earlier.rec.line}` : ''}`
          : `line ${earlier.rec.line ?? '?'}`;
        const laterLoc = later.rec.file
          ? `${later.rec.file}${later.rec.line ? `:${later.rec.line}` : ''}`
          : `line ${later.rec.line ?? '?'}`;
        const layerLabel =
          earlier.rec.layer === 'unlayered' ? 'unlayered CSS' : `@layer sf.${earlier.rec.layer}`;

        diagnostics.push({
          level: 'warning',
          code: 'SF_CASCADE_SHADOW',
          token: earlier.branch,
          file: earlier.rec.file,
          line: earlier.rec.line,
          message: `Modifier rule "${earlier.branch}" (${earlierLoc}) is shadowed in ${layerLabel} by later rule "${later.branch}" (${laterLoc}) on ${shadowedProps.map((p) => `"${p}"`).join(', ')}. Move "${earlier.branch}" after "${later.branch}" or raise its cascade layer.`,
        });
      }
    }
  }

  // 2. Cross-block `@template` shadowing: `@layer sf.utilities` unconditionally overriding `@template` `@state` or `@variant`
  const templateStateOrVariants = allRecords.filter(
    (rec) => (rec.ownerKind === 'state' || rec.ownerKind === 'variant') && rec.ownerTemplate
  );
  const utilityLayeredRules = allRecords.filter(
    (rec) =>
      rec.layer === 'utilities' &&
      (rec.ownerKind === 'layered' || rec.ownerKind === 'nested') &&
      !rec.selector.startsWith('@template ')
  );

  for (const utilRec of utilityLayeredRules) {
    for (const branch of splitTopLevel(utilRec.selector, ',')) {
      const clean = branch.trim();
      // Match unconditional template targeting like `[data-sf~="xl-btn"]` or `[data-sf="xl-btn"]` (without trailing `:hover` / state pseudo / combinator)
      const tplAttrMatch = /^\[[a-zA-Z0-9_-]+~?=["']([a-zA-Z_][a-zA-Z0-9_-]*)["']\]$/.exec(clean);
      if (!tplAttrMatch) continue;
      const targetTpl = tplAttrMatch[1];

      for (const svRec of templateStateOrVariants) {
        if (svRec.ownerTemplate !== targetTpl) continue;
        const shadowedProps: string[] = [];
        for (const prop of svRec.effectiveDecls.keys()) {
          if (utilRec.effectiveDecls.has(prop)) {
            shadowedProps.push(prop);
          }
        }
        if (shadowedProps.length === 0) continue;

        const key = `cross|${svRec.selector}|${clean}|${shadowedProps.join(',')}`;
        if (dedupe.has(key)) continue;
        dedupe.add(key);

        const svLoc = svRec.file
          ? `${svRec.file}${svRec.line ? `:${svRec.line}` : ''}`
          : `line ${svRec.line ?? '?'}`;
        const uLoc = utilRec.file
          ? `${utilRec.file}${utilRec.line ? `:${utilRec.line}` : ''}`
          : `line ${utilRec.line ?? '?'}`;

        diagnostics.push({
          level: 'warning',
          code: 'SF_CASCADE_SHADOW',
          token: clean,
          file: utilRec.file,
          line: utilRec.line,
          message: `Unconditional rule "${clean}" in @layer sf.utilities (${uLoc}) overrides ${shadowedProps.map((p) => `"${p}"`).join(', ')} declared in "${svRec.selector}" (${svLoc}). Move overrides into @layer sf.templates or scope them to a state/variant.`,
        });
      }
    }
  }

  return diagnostics;
}

function isAutoHeightFlexColumn(decls: Map<string, string>): boolean {
  const display = (decls.get('display') ?? '').toLowerCase();
  if (display !== 'flex' && display !== 'inline-flex') return false;
  const dir = (decls.get('flex-direction') ?? '').toLowerCase();
  if (dir !== 'column' && dir !== 'column-reverse') return false;
  const maxHeight = (decls.get('max-height') ?? '').toLowerCase();
  if (!maxHeight || maxHeight === 'none') return false;
  const height = (decls.get('height') ?? '').toLowerCase();
  return !height || height === 'auto';
}

function hasZeroFlexBasisGrow(decls: Map<string, string>): boolean {
  const flexVal = (decls.get('flex') ?? '').toLowerCase().trim();
  if (flexVal) {
    const parts = flexVal.split(/\s+/);
    if (parts.length === 1 && /^\d+(?:\.\d+)?$/.test(parts[0]) && Number(parts[0]) > 0) {
      // CSS shorthand `flex: 1` expands to `flex: 1 1 0%` (zero flex-basis!)
      return true;
    }
    if (parts.length === 3) {
      const grow = Number(parts[0]);
      const basis = parts[2];
      if (grow > 0 && (basis === '0' || basis === '0px' || basis === '0%')) {
        return true;
      }
    }
  }
  const growVal = Number(decls.get('flex-grow') ?? '0');
  const basisVal = (decls.get('flex-basis') ?? '').toLowerCase().trim();
  if (growVal > 0 && (basisVal === '0' || basisVal === '0px' || basisVal === '0%')) {
    return true;
  }
  return false;
}

function hasFlexGrowPositive(decls: Map<string, string>): boolean {
  const growVal = Number(decls.get('flex-grow') ?? '0');
  if (Number.isFinite(growVal) && growVal > 0) return true;
  const flexVal = (decls.get('flex') ?? '').toLowerCase().trim();
  if (!flexVal || flexVal === 'none' || flexVal === 'initial') return false;
  if (flexVal === 'auto') return true;
  const first = flexVal.split(/\s+/)[0];
  return /^\d+(?:\.\d+)?$/.test(first) && Number(first) > 0;
}

function hasVerticalScrollOverflow(decls: Map<string, string>): boolean {
  const oy = (decls.get('overflow-y') ?? '').toLowerCase();
  if (oy === 'auto' || oy === 'scroll') return true;
  const ov = (decls.get('overflow') ?? '').toLowerCase();
  if (ov === 'auto' || ov === 'scroll') return true;
  const parts = ov.split(/\s+/);
  if (parts.length === 2 && (parts[1] === 'auto' || parts[1] === 'scroll')) return true;
  return false;
}

/**
 * Opt-in flexbox and truncation layout-safety lint pack (`#111`):
 * 1. `noZeroBasisInAutoFlexColumn`: catches `flex: 1` / `flex: 1 1 0` inside auto-height (`max-height`, no `height`) flex columns.
 * 2. `requireMinHeightOnFlexScroll`: catches flex-growing scroll containers missing `min-height: 0`.
 * 3. `requireMinWidthOnEllipsis`: catches `text-overflow: ellipsis` rules missing `min-width: 0`.
 */
export function lintLayoutSafety(
  ast: StarfallAST,
  rule: boolean | StarfallLayoutSafetyRule = true
): StarfallDiagnostic[] {
  if (!rule) return [];
  const cfg: StarfallLayoutSafetyRule = rule === true ? { enabled: true } : rule;
  if (cfg.enabled === false) return [];

  const checkZeroBasis = cfg.noZeroBasisInAutoFlexColumn !== false;
  const checkMinHeight = cfg.requireMinHeightOnFlexScroll !== false;
  const checkEllipsis = cfg.requireMinWidthOnEllipsis !== false;
  const allowFiles = cfg.allowFiles ?? [];

  const allRecords = collectAllRuleRecords(ast).filter(
    (rec) => !rec.file || !matchesAllowFilePattern(rec.file, allowFiles)
  );
  const diagnostics: StarfallDiagnostic[] = [];

  // Pre-identify truncation macros so rules invoking them aren't falsely flagged
  const truncationMacros = new Set<string>();
  for (const macro of Object.values(ast.macros)) {
    const decls = extractMacroDecls(macro, ast);
    if ((decls.get('text-overflow') ?? '').toLowerCase() === 'ellipsis') {
      truncationMacros.add(macro.name);
    }
  }

  // Pre-collect auto-height flex column containers (by template name and by leading class selector)
  const autoFlexTemplates = new Set<string>();
  const autoFlexClassPrefixes = new Set<string>();
  const templateToContains = new Map<string, Set<string>>();

  for (const tpl of Object.values(ast.templates)) {
    if (tpl.contains && tpl.contains.length > 0) {
      templateToContains.set(
        tpl.name,
        new Set(tpl.contains.filter((c) => c.kind === 'template').map((c) => c.target))
      );
    }
  }

  for (const rec of allRecords) {
    if (!isAutoHeightFlexColumn(rec.effectiveDecls)) continue;
    if (rec.ownerKind === 'template' && rec.ownerTemplate) {
      autoFlexTemplates.add(rec.ownerTemplate);
    }
    for (const branch of splitTopLevel(rec.selector, ',')) {
      const parsed = extractLeadingClassAndTail(branch.trim());
      if (parsed && !parsed.tail) {
        autoFlexClassPrefixes.add(parsed.className);
      }
    }
  }

  // Templates declared via `@contains` inside an auto-height flex column parent
  const containedByAutoFlex = new Set<string>();
  for (const autoTpl of autoFlexTemplates) {
    const children = templateToContains.get(autoTpl);
    if (children) {
      for (const ch of children) containedByAutoFlex.add(ch);
    }
  }

  for (const rec of allRecords) {
    // 1. noZeroBasisInAutoFlexColumn
    if (checkZeroBasis && hasZeroFlexBasisGrow(rec.effectiveDecls)) {
      let hasAutoFlexParent = false;
      let parentCursor = rec.parentRule;
      while (parentCursor) {
        if (isAutoHeightFlexColumn(parentCursor.effectiveDecls)) {
          hasAutoFlexParent = true;
          break;
        }
        parentCursor = parentCursor.parentRule;
      }
      if (!hasAutoFlexParent && rec.ownerTemplate && containedByAutoFlex.has(rec.ownerTemplate)) {
        hasAutoFlexParent = true;
      }
      if (!hasAutoFlexParent && autoFlexClassPrefixes.size > 0) {
        for (const branch of splitTopLevel(rec.selector, ',')) {
          const parsed = extractLeadingClassAndTail(branch.trim());
          if (!parsed) continue;
          for (const prefix of autoFlexClassPrefixes) {
            if (
              (parsed.className !== prefix &&
                (parsed.className.startsWith(`${prefix}-`) ||
                  parsed.className.startsWith(`${prefix}__`))) ||
              (parsed.className === prefix && parsed.tail.length > 0)
            ) {
              hasAutoFlexParent = true;
              break;
            }
          }
          if (hasAutoFlexParent) break;
        }
      }

      if (hasAutoFlexParent) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_FLEX_ZERO_BASIS_COLLAPSE',
          token: rec.selector,
          suggestion: 'flex: 1 1 auto; min-height: 0;',
          file: rec.file,
          line: rec.line,
          message: `Rule "${rec.selector}" uses zero flex-basis ("flex: ${rec.effectiveDecls.get('flex') ?? '1 1 0'}") inside an auto-height flex column (max-height without explicit height), which collapses height to 0px. Use "flex: 1 1 auto; min-height: 0;" instead.`,
        });
      }
    }

    // 2. requireMinHeightOnFlexScroll
    if (
      checkMinHeight &&
      hasVerticalScrollOverflow(rec.effectiveDecls) &&
      hasFlexGrowPositive(rec.effectiveDecls) &&
      !rec.effectiveDecls.has('min-height')
    ) {
      diagnostics.push({
        level: 'warning',
        code: 'SF_FLEX_SCROLL_MIN_HEIGHT',
        token: rec.selector,
        suggestion: 'min-height: 0;',
        file: rec.file,
        line: rec.line,
        message: `Flex scroll rule "${rec.selector}" sets vertical overflow scrolling with positive flex-grow without "min-height: 0", risking clipped sibling headers. Add "min-height: 0;".`,
      });
    }

    // 3. requireMinWidthOnEllipsis
    if (
      checkEllipsis &&
      (rec.directDecls.get('text-overflow') ?? '').toLowerCase() === 'ellipsis' &&
      !rec.effectiveDecls.has('min-width')
    ) {
      const includesTruncMacro = [...rec.includedMacros].some((m) => truncationMacros.has(m));
      if (!includesTruncMacro) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_ELLIPSIS_MIN_WIDTH',
          token: rec.selector,
          suggestion: 'min-width: 0;',
          file: rec.file,
          line: rec.line,
          message: `Rule "${rec.selector}" sets "text-overflow: ellipsis" without "min-width: 0", which prevents truncation inside flex/grid parents. Add "min-width: 0;".`,
        });
      }
    }
  }

  return diagnostics;
}

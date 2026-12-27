import { getAstLocation, splitBlockItems } from '../parser.js';
import type {
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StarfallLayerTier,
  TemplateNode,
} from '../types.js';
import { resolveUtilityToken } from '../utilities.js';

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
  /** Warn when a child/slot with `overflow: hidden` inside a scrolling flex-column omits `flex-shrink: 0` (or `flex: 0 0 auto`). Defaults to true. */
  requireFlexShrinkOnClippedColumnItem?: boolean;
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

export interface ExtractedRuleRecord {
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

export function normalizeDeclProp(prop: string): string {
  return prop.trim().toLowerCase();
}

export function normalizeDeclVal(val: string): string {
  return val.trim().replace(/\s+/g, ' ').replace(/;$/, '');
}

export function flattenSlotStmts(slot: SlotNode): RuleStatement[] {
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

export function expandDeclsInto(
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
        visitedMacros.delete(stmt.name);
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
        visitedTemplates.delete(stmt.name);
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
        visitedMacros.delete(stmt.name);
      }
    }
  }
}

export function combineNestedLabel(parentSel: string, childSel: string): string {
  const cleanChild = childSel.trim();
  if (!parentSel) return cleanChild;
  if (cleanChild.includes('&')) return cleanChild.replace(/&/g, parentSel);
  return `${parentSel} ${cleanChild}`;
}

export function collectRulesFromStatements(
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

export function collectRulesFromRawCss(ast: StarfallAST, out: ExtractedRuleRecord[]): void {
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

export function collectAllRuleRecords(ast: StarfallAST): ExtractedRuleRecord[] {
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

export function extractMacroDecls(macro: MacroNode, ast: StarfallAST): Map<string, string> {
  const direct = new Map<string, string>();
  const effective = new Map<string, string>();
  expandDeclsInto(macro.statements, ast, direct, effective, new Set(), new Set(), true);
  return effective;
}

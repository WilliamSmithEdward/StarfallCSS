import { getAstLocation } from '../parser.js';
import type { MacroNode, RuleStatement, SlotNode, StarfallAST, TemplateNode } from '../types.js';
import { resolveUtilityToken } from '../utilities.js';

export interface DryRuleRecord {
  kind: 'template' | 'slot' | 'variant' | 'state' | 'macro' | 'nested' | 'layered' | 'raw';
  name: string;
  selector: string;
  ownerTemplate?: string;
  file?: string;
  line?: number;
  decls: Map<string, string>;
}

export function normProp(p: string): string {
  return p.trim().toLowerCase();
}

export function normVal(v: string): string {
  return v.trim().replace(/\s+/g, ' ').replace(/;$/, '');
}

export function flattenSlotStmts(slot: SlotNode): RuleStatement[] {
  if (!slot.blockOrder || slot.blockOrder.length === 0 || !slot.blocks) return slot.statements;
  const out = [...slot.statements];
  for (const b of slot.blockOrder) {
    if (Object.hasOwn(slot.blocks, b)) out.push(...slot.blocks[b].statements);
  }
  return out;
}

export function expandStmtsToDecls(
  stmts: RuleStatement[],
  ast: StarfallAST,
  out: Map<string, string>,
  visitedMacros: Set<string> = new Set(),
  visitedTemplates: Set<string> = new Set(),
  expandIncludes: boolean = true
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
    } else if (stmt.kind === 'include' && expandIncludes) {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        expandStmtsToDecls(
          ast.macros[stmt.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates,
          expandIncludes
        );
        visitedMacros.delete(stmt.name);
      }
    } else if (stmt.kind === 'use' && expandIncludes) {
      if (!visitedTemplates.has(stmt.name) && Object.hasOwn(ast.templates, stmt.name)) {
        visitedTemplates.add(stmt.name);
        const tpl = ast.templates[stmt.name];
        const allStmts = [
          ...tpl.baseStatements,
          ...tpl.blockOrder.flatMap((b) => tpl.blocks[b]?.statements ?? []),
        ];
        expandStmtsToDecls(allStmts, ast, out, visitedMacros, visitedTemplates, expandIncludes);
        visitedTemplates.delete(stmt.name);
      } else if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        expandStmtsToDecls(
          ast.macros[stmt.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates,
          expandIncludes
        );
        visitedMacros.delete(stmt.name);
      }
    }
  }
}

export function collectDryRecords(
  ast: StarfallAST,
  includeMacros: boolean = false,
  options: { expandIncludes?: boolean } = {}
): DryRuleRecord[] {
  const expandIncludes = options.expandIncludes ?? true;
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
    expandStmtsToDecls(stmts, ast, decls, new Set(), new Set(), expandIncludes);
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
      expandStmtsToDecls(macro.statements, ast, decls, new Set(), new Set(), expandIncludes);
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

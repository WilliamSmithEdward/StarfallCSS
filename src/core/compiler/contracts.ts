import type { ParamScope } from '../filters.js';
import { getAstLocation, type AstLocation } from '../parser.js';
import { suggestClosest } from '../theme.js';
import { resolveUtilityToken } from '../utilities.js';
import type {
  AbstractMemberDecl,
  InterfaceMember,
  InterfaceRequirement,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StateNode,
  TemplateNode,
  VariantNode,
} from '../types.js';

export interface ResolvedTemplate {
  name: string;
  isAbstract?: boolean;
  implements: string[];
  blockNames: string[];
  pendingAbstractMembers: AbstractMemberDecl[];
  paramOrder: string[];
  params: ParamScope;
  vars: Record<string, string>;
  statements: RuleStatement[];
  variants: VariantNode[];
  defaults: string[];
  states: StateNode[];
  slots: SlotNode[];
}

export function flattenSlotStatements(slot: SlotNode): RuleStatement[] {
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

export function collectChainImplements(chain: TemplateNode[]): string[] {
  const seen = new Set<string>();
  for (const tpl of chain) {
    for (const iface of tpl.implements ?? []) {
      seen.add(iface);
    }
  }
  return [...seen];
}

export function slotNameMatches(slots: ReadonlyArray<SlotNode>, targetName: string): boolean {
  const clean = targetName.replace(/^@/, '');
  for (const sl of slots) {
    for (const part of sl.target.split(',')) {
      const lead = /^(@?[a-zA-Z_][a-zA-Z0-9_-]*)/.exec(part.trim())?.[1];
      if (lead && lead.replace(/^@/, '') === clean) return true;
    }
  }
  return false;
}

export function variantNameMatches(
  variants: ReadonlyArray<VariantNode>,
  targetName: string
): boolean {
  for (const v of variants) {
    if (v.name === targetName) return true;
    if (v.group && (v.group === targetName || `${v.group}:${v.name}` === targetName)) return true;
  }
  return false;
}

export function collectPendingAbstractMembers(
  chain: TemplateNode[],
  resolvedBlocks: ReadonlyMap<string, RuleStatement[]>,
  slots: ReadonlyArray<SlotNode>,
  variants: ReadonlyArray<VariantNode>,
  states: ReadonlyArray<StateNode>
): AbstractMemberDecl[] {
  const required = new Map<string, AbstractMemberDecl>();
  for (const tpl of chain) {
    for (const abs of tpl.abstractMembers ?? []) {
      required.set(`${abs.kind}:${abs.name}`, abs);
    }
  }
  const pending: AbstractMemberDecl[] = [];
  for (const abs of required.values()) {
    const fulfilled =
      (abs.kind === 'block' && resolvedBlocks.has(abs.name)) ||
      (abs.kind === 'slot' && slotNameMatches(slots, abs.name)) ||
      (abs.kind === 'variant' && variantNameMatches(variants, abs.name)) ||
      (abs.kind === 'state' && states.some((s) => s.name === abs.name));
    if (!fulfilled) {
      pending.push(abs);
    }
  }
  return pending;
}

export function resolveInterfaceContracts(
  ifaceName: string,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[],
  ownerLoc: AstLocation | undefined,
  visiting: Set<string> = new Set()
): { members: InterfaceMember[]; requirements: InterfaceRequirement[] } | null {
  const ifaces = ast.interfaces ?? {};
  const node = Object.hasOwn(ifaces, ifaceName) ? ifaces[ifaceName] : undefined;
  if (!node) {
    const hint = suggestClosest(ifaceName, ast.interfaceOrder ?? []);
    diagnostics.push({
      level: 'error',
      code: 'SF_UNKNOWN_INTERFACE',
      token: ifaceName,
      suggestion: hint ?? undefined,
      ...(ownerLoc ?? {}),
      message: `Unknown @interface "${ifaceName}".${hint ? ` Did you mean "${hint}"?` : ''}`,
    });
    return null;
  }
  if (visiting.has(ifaceName)) {
    diagnostics.push({
      level: 'error',
      code: 'SF_CIRCULAR_INTERFACE',
      token: ifaceName,
      ...(getAstLocation(node) ?? ownerLoc ?? {}),
      message: `Circular @interface extends chain detected involving "${ifaceName}".`,
    });
    return null;
  }

  visiting.add(ifaceName);
  const memberMap = new Map<string, InterfaceMember>();
  const reqs: InterfaceRequirement[] = [];
  for (const parentName of node.extends ?? []) {
    const parentResolved = resolveInterfaceContracts(
      parentName,
      ast,
      diagnostics,
      getAstLocation(node) ?? ownerLoc,
      visiting
    );
    if (parentResolved) {
      for (const m of parentResolved.members) memberMap.set(`${m.kind}:${m.name}`, m);
      reqs.push(...parentResolved.requirements);
    }
  }
  for (const m of node.members) {
    memberMap.set(`${m.kind}:${m.name}`, m);
  }
  reqs.push(...node.requirements);
  visiting.delete(ifaceName);
  return { members: [...memberMap.values()], requirements: reqs };
}

export function statementsHaveFocusVisible(
  statements: ReadonlyArray<RuleStatement>,
  ast: StarfallAST,
  visitedMacros: Set<string> = new Set()
): boolean {
  for (const stmt of statements) {
    if (stmt.kind === 'nested') {
      if (stmt.selector.includes(':focus-visible') || stmt.selector === '@state focus-visible') {
        return true;
      }
      if (statementsHaveFocusVisible(stmt.statements, ast, visitedMacros)) return true;
    } else if (stmt.kind === 'apply') {
      if (stmt.tokens.some((t) => t.includes('focus-visible:'))) return true;
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        if (statementsHaveFocusVisible(ast.macros[stmt.name].statements, ast, visitedMacros)) {
          return true;
        }
      }
    } else if (stmt.kind === 'for' || stmt.kind === 'each') {
      if (statementsHaveFocusVisible(stmt.statements, ast, visitedMacros)) return true;
    }
  }
  return false;
}

function cssPropertyValueMatches(actual: string, expected: string): boolean {
  const normActual = actual.trim().replace(/\s+/g, ' ').toLowerCase();
  const normExpected = expected.trim().replace(/\s+/g, ' ').toLowerCase();
  if (normActual === normExpected) return true;
  if (/^0(?:px|rem|em|%)?$/.test(normExpected) && /^0(?:px|rem|em|%)?$/.test(normActual)) {
    return true;
  }
  return false;
}

export function statementsHavePropertyRequirement(
  statements: ReadonlyArray<RuleStatement>,
  property: string,
  expectedValue: string | undefined,
  ast: StarfallAST,
  visitedMacros: Set<string> = new Set()
): boolean {
  const targetProp = property.trim().toLowerCase();
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      if (stmt.property.trim().toLowerCase() === targetProp) {
        if (expectedValue === undefined || cssPropertyValueMatches(stmt.value, expectedValue)) {
          return true;
        }
      }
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
          if (p.toLowerCase() === targetProp) {
            if (expectedValue === undefined || cssPropertyValueMatches(v, expectedValue)) {
              return true;
            }
          }
        }
      }
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        if (
          statementsHavePropertyRequirement(
            ast.macros[stmt.name].statements,
            targetProp,
            expectedValue,
            ast,
            visitedMacros
          )
        ) {
          return true;
        }
      }
    } else if (stmt.kind === 'for' || stmt.kind === 'each') {
      if (
        statementsHavePropertyRequirement(
          stmt.statements,
          targetProp,
          expectedValue,
          ast,
          visitedMacros
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

export function statementsHaveMinWidthZero(
  statements: ReadonlyArray<RuleStatement>,
  ast: StarfallAST,
  visitedMacros: Set<string> = new Set()
): boolean {
  if (statementsHavePropertyRequirement(statements, 'min-width', '0', ast, visitedMacros)) {
    return true;
  }
  for (const stmt of statements) {
    if (stmt.kind === 'apply' && stmt.tokens.some((t) => t === 'truncate' || t === 'min-w-0')) {
      return true;
    }
    if (
      stmt.kind === 'include' &&
      !visitedMacros.has(stmt.name) &&
      Object.hasOwn(ast.macros, stmt.name)
    ) {
      const nextVisited = new Set(visitedMacros);
      nextVisited.add(stmt.name);
      if (statementsHaveMinWidthZero(ast.macros[stmt.name].statements, ast, nextVisited)) {
        return true;
      }
    }
  }
  return false;
}

export function validateTemplateContracts(
  node: TemplateNode,
  resolved: ResolvedTemplate,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[]
): void {
  const tplLoc = getAstLocation(node);
  const blockSet = new Set(resolved.blockNames);

  // Always validate referenced `@interface` names (even on abstract templates)
  const resolvedInterfaces: Array<{
    name: string;
    members: InterfaceMember[];
    requirements: InterfaceRequirement[];
  }> = [];
  for (const ifaceName of resolved.implements) {
    const ifaceRes = resolveInterfaceContracts(ifaceName, ast, diagnostics, tplLoc);
    if (ifaceRes) {
      resolvedInterfaces.push({ name: ifaceName, ...ifaceRes });
    }
  }

  // Abstract templates may defer unfulfilled abstract members and interface requirements to concrete subclasses
  if (node.isAbstract) return;

  for (const abs of resolved.pendingAbstractMembers) {
    const prefix = abs.kind === 'slot' ? `@slot ${abs.name}` : `@${abs.kind} ${abs.name}`;
    diagnostics.push({
      level: 'error',
      code: 'SF_MISSING_ABSTRACT_MEMBER',
      token: abs.name,
      ...(tplLoc ?? {}),
      message: `Concrete template "${node.name}" must implement inherited @abstract member "${prefix}".`,
    });
  }

  for (const iface of resolvedInterfaces) {
    for (const member of iface.members) {
      if (member.optional) continue;
      const satisfied =
        (member.kind === 'block' && blockSet.has(member.name)) ||
        (member.kind === 'slot' && slotNameMatches(resolved.slots, member.name)) ||
        (member.kind === 'variant' && variantNameMatches(resolved.variants, member.name)) ||
        (member.kind === 'state' && resolved.states.some((s) => s.name === member.name));
      if (!satisfied) {
        diagnostics.push({
          level: 'error',
          code: 'SF_MISSING_INTERFACE_MEMBER',
          token: member.name,
          ...(tplLoc ?? {}),
          message: `Template "${node.name}" implements @interface "${iface.name}" but is missing required @${member.kind} "${member.name}".`,
        });
      }
    }

    for (const req of iface.requirements) {
      if (req.kind === 'focus-visible') {
        const hasFocus =
          resolved.states.some((s) => s.name === 'focus' || s.name === 'focus-visible') ||
          statementsHaveFocusVisible(resolved.statements, ast) ||
          resolved.slots.some((sl) => statementsHaveFocusVisible(flattenSlotStatements(sl), ast));
        if (!hasFocus) {
          diagnostics.push({
            level: 'error',
            code: 'SF_MISSING_INTERFACE_MEMBER',
            token: 'focus-visible',
            ...(tplLoc ?? {}),
            message: `Template "${node.name}" implements @interface "${iface.name}" which requires ":focus-visible" handling (add "@state focus", "@state focus-visible", or "&:focus-visible").`,
          });
        }
      } else if (req.kind === 'min-width-zero' && req.targetSlot) {
        const matchingSlot = resolved.slots.find((sl) => slotNameMatches([sl], req.targetSlot!));
        const hasMinW =
          matchingSlot && statementsHaveMinWidthZero(flattenSlotStatements(matchingSlot), ast);
        if (!hasMinW) {
          diagnostics.push({
            level: 'error',
            code: 'SF_MISSING_INTERFACE_MEMBER',
            token: req.targetSlot,
            ...(tplLoc ?? {}),
            message: `Template "${node.name}" implements @interface "${iface.name}" which requires "min-width: 0" on @slot "${req.targetSlot}".`,
          });
        }
      } else if (req.kind === 'property' && req.property) {
        const reqLabel = req.value !== undefined ? `${req.property}: ${req.value}` : req.property;
        if (req.targetSlot) {
          const matchingSlot = resolved.slots.find((sl) => slotNameMatches([sl], req.targetSlot!));
          const satisfied =
            matchingSlot &&
            statementsHavePropertyRequirement(
              flattenSlotStatements(matchingSlot),
              req.property,
              req.value,
              ast
            );
          if (!satisfied) {
            diagnostics.push({
              level: 'error',
              code: 'SF_MISSING_INTERFACE_MEMBER',
              token: req.targetSlot,
              ...(tplLoc ?? {}),
              message: `Template "${node.name}" implements @interface "${iface.name}" which requires "${reqLabel}" on @slot "${req.targetSlot}".`,
            });
          }
        } else {
          const satisfied = statementsHavePropertyRequirement(
            resolved.statements,
            req.property,
            req.value,
            ast
          );
          if (!satisfied) {
            diagnostics.push({
              level: 'error',
              code: 'SF_MISSING_INTERFACE_MEMBER',
              token: req.property,
              ...(tplLoc ?? {}),
              message: `Template "${node.name}" implements @interface "${iface.name}" which requires "${reqLabel}".`,
            });
          }
        }
      }
    }
  }
}

export function collectNestedUsesFromStatements(
  statements: RuleStatement[],
  ast: StarfallAST,
  outTemplates: Set<string>,
  visitedMacros: Set<string>
): void {
  for (const stmt of statements) {
    if (stmt.kind === 'use') {
      outTemplates.add(stmt.name);
    } else if (stmt.kind === 'nested' || stmt.kind === 'for' || stmt.kind === 'each') {
      collectNestedUsesFromStatements(stmt.statements, ast, outTemplates, visitedMacros);
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        collectNestedUsesFromStatements(
          ast.macros[stmt.name].statements,
          ast,
          outTemplates,
          visitedMacros
        );
      }
    }
  }
}

/**
 * Computes the transitive closure of reachable templates starting from `seedNames`
 * across `extends`, top-level `@use`, nested `@use` (inside nested rules, slots,
 * variants, states, blocks, loops, and macros).
 */
export function collectReachableTemplates(
  ast: StarfallAST,
  seedNames: Iterable<string>
): Set<string> {
  const reachable = new Set<string>();
  const queue: string[] = [];

  const enqueue = (name: string) => {
    if (!reachable.has(name) && Object.hasOwn(ast.templates, name)) {
      reachable.add(name);
      queue.push(name);
    }
  };

  for (const seed of seedNames) {
    enqueue(seed);
  }

  while (queue.length > 0) {
    const name = queue.shift()!;
    const tpl = ast.templates[name];
    if (!tpl) continue;

    if (tpl.extends) enqueue(tpl.extends);
    for (const u of tpl.uses) enqueue(u);

    const directNested = new Set<string>();
    const visitedMacros = new Set<string>();
    collectNestedUsesFromStatements(tpl.baseStatements, ast, directNested, visitedMacros);
    for (const bName of tpl.blockOrder) {
      const blk = Object.hasOwn(tpl.blocks, bName) ? tpl.blocks[bName] : undefined;
      if (blk) collectNestedUsesFromStatements(blk.statements, ast, directNested, visitedMacros);
    }
    for (const v of tpl.variants) {
      collectNestedUsesFromStatements(v.statements, ast, directNested, visitedMacros);
      for (const sl of v.slots ?? []) {
        collectNestedUsesFromStatements(
          flattenSlotStatements(sl),
          ast,
          directNested,
          visitedMacros
        );
      }
    }
    for (const st of tpl.states) {
      collectNestedUsesFromStatements(st.statements, ast, directNested, visitedMacros);
      for (const sl of st.slots ?? []) {
        collectNestedUsesFromStatements(
          flattenSlotStatements(sl),
          ast,
          directNested,
          visitedMacros
        );
      }
    }
    for (const sl of tpl.slots) {
      collectNestedUsesFromStatements(flattenSlotStatements(sl), ast, directNested, visitedMacros);
    }

    for (const dep of directNested) {
      enqueue(dep);
    }
  }

  return reachable;
}

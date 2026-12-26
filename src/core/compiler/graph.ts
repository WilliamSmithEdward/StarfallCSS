import type { ParamScope } from '../filters.js';
import { getAstLocation, type AstLocation } from '../parser.js';
import { isUnsafeKey, suggestClosest } from '../theme.js';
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
import { resolveStateSelector, STATE_PSEUDO_MAP } from '../utilities.js';
import { STANDARD_HTML_TAGS, VALID_NATIVE_PSEUDOS } from './selectors.js';

export interface ResolvedTemplate {
  name: string;
  abstract?: boolean;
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

export function spliceParentStatements(
  childStatements: RuleStatement[],
  parentStatements: RuleStatement[]
): RuleStatement[] {
  const hasParent = childStatements.some((s) => s.kind === 'parent');
  if (!hasParent) {
    return [...childStatements];
  }

  const merged: RuleStatement[] = [];
  for (const stmt of childStatements) {
    if (stmt.kind === 'parent') {
      merged.push(...parentStatements);
    } else {
      merged.push(stmt);
    }
  }
  return merged;
}

export function cloneSlotBlocks(
  order?: string[],
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  return mergeSlotBlocks(order, blocks, undefined, undefined);
}

export function mergeSlotBlocks(
  prevOrder: string[] | undefined,
  prevBlocks: Record<string, { name: string; statements: RuleStatement[] }> | undefined,
  incOrder: string[] | undefined,
  incBlocks: Record<string, { name: string; statements: RuleStatement[] }> | undefined
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  const order: string[] = [];
  const map = new Map<string, { name: string; statements: RuleStatement[] }>();

  if (prevOrder && prevBlocks) {
    for (const bName of prevOrder) {
      if (!Object.hasOwn(prevBlocks, bName)) continue;
      const blk = prevBlocks[bName];
      order.push(bName);
      map.set(bName, {
        name: blk.name,
        statements: blk.statements.filter((s) => s.kind !== 'parent'),
      });
    }
  }

  if (incOrder && incBlocks) {
    for (const bName of incOrder) {
      if (!Object.hasOwn(incBlocks, bName)) continue;
      const incBlk = incBlocks[bName];
      const prevBlk = map.get(bName);
      if (!prevBlk) {
        order.push(bName);
        map.set(bName, {
          name: bName,
          statements: incBlk.statements.filter((s) => s.kind !== 'parent'),
        });
      } else {
        map.set(bName, {
          name: bName,
          statements: spliceParentStatements(incBlk.statements, prevBlk.statements),
        });
      }
    }
  }

  return order.length > 0 ? { blockOrder: order, blocks: Object.fromEntries(map) } : {};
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

export function mergeSlotLists(existing: SlotNode[] = [], incoming: SlotNode[] = []): SlotNode[] {
  const merged = existing.map((s) => ({
    target: s.target,
    ...(s.required ? { required: true } : {}),
    statements: [...s.statements],
    ...cloneSlotBlocks(s.blockOrder, s.blocks),
  }));

  for (const sl of incoming) {
    const idx = merged.findIndex((ms) => ms.target === sl.target);
    if (idx >= 0) {
      const prev = merged[idx];
      const isRequired = Boolean(prev.required || sl.required);
      const incomingHasBlocks = Boolean(sl.blockOrder && sl.blockOrder.length > 0);
      const incomingHasParent = sl.statements.some((s) => s.kind === 'parent');

      // Surgical block-only slot override (`@slot cell { @block typography { ... } }`) preserves base slot statements & sibling blocks
      if (incomingHasBlocks && sl.statements.length === 0) {
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          statements: prev.statements,
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else if (incomingHasParent || incomingHasBlocks) {
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          statements: spliceParentStatements(sl.statements, prev.statements),
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else {
        // Full slot replacement without `@parent;` or `@block`s replaces previous slot body cleanly
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          statements: sl.statements.filter((s) => s.kind !== 'parent'),
        };
      }
    } else {
      merged.push({
        target: sl.target,
        ...(sl.required ? { required: true } : {}),
        statements: sl.statements.filter((s) => s.kind !== 'parent'),
        ...cloneSlotBlocks(sl.blockOrder, sl.blocks),
      });
    }
  }
  return merged;
}

export function validateLeafOverrides(
  node: TemplateNode,
  resolvedBlocks: ReadonlyMap<string, RuleStatement[]>,
  slots: SlotNode[],
  variants: VariantNode[],
  states: StateNode[],
  diagnostics: StarfallDiagnostic[]
): void {
  const pushOrphanParent = (
    token: string,
    locNode: object,
    fallbackNode: object,
    candidates: string[],
    buildMessage: (hint: string | null) => string
  ) => {
    const hint = candidates.length > 0 ? suggestClosest(token, candidates) : null;
    diagnostics.push({
      level: 'warning',
      code: 'SF_ORPHAN_PARENT',
      token,
      suggestion: hint ?? undefined,
      ...(getAstLocation(locNode) ?? getAstLocation(fallbackNode) ?? {}),
      message: buildMessage(hint),
    });
  };

  const checkNearMiss = (
    name: string,
    pool: string[],
    maxDist: number,
    code: 'SF_SUSPICIOUS_BLOCK' | 'SF_SUSPICIOUS_SLOT',
    locNode: object,
    fallbackNode: object,
    buildMessage: (hint: string) => string
  ) => {
    if (pool.length === 0 || name.length < 4) return;
    const hint = suggestClosest(
      name,
      pool.filter((c) => c.length >= 4),
      maxDist
    );
    if (hint) {
      diagnostics.push({
        level: 'warning',
        code,
        token: name,
        suggestion: hint,
        ...(getAstLocation(locNode) ?? getAstLocation(fallbackNode) ?? {}),
        message: buildMessage(hint),
      });
    }
  };

  const orphanBaseParent = node.baseStatements.find((s) => s.kind === 'parent');
  if (orphanBaseParent) {
    pushOrphanParent(
      '@parent',
      orphanBaseParent,
      node,
      [],
      () =>
        `"@parent;" at the root of "@template ${node.name}" has no enclosing @block, @slot, @variant, or @state.`
    );
  }

  if (!node.extends) return;

  const ancestorBlockNames = [...resolvedBlocks.keys()];
  for (const bName of node.blockOrder) {
    const blk = Object.hasOwn(node.blocks, bName) ? node.blocks[bName] : undefined;
    if (!blk || resolvedBlocks.has(bName)) continue;
    if (blk.statements.some((s) => s.kind === 'parent')) {
      pushOrphanParent(
        bName,
        blk,
        node,
        ancestorBlockNames,
        (hint) =>
          `"@parent;" in "@block ${bName}" of template "${node.name}" has no matching parent @block.${hint ? ` Did you mean "@block ${hint}"?` : ''}`
      );
    } else {
      checkNearMiss(
        bName,
        ancestorBlockNames,
        2,
        'SF_SUSPICIOUS_BLOCK',
        blk,
        node,
        (hint) =>
          `Template "${node.name}" defines new "@block ${bName}", which does not match any block on "${node.extends}". Did you mean "@block ${hint}"?`
      );
    }
  }

  const ancestorSlotTargets = slots.map((s) => s.target);
  for (const sl of node.slots) {
    const prevSlot = slots.find((s) => s.target === sl.target);
    if (!prevSlot) {
      if (sl.statements.some((s) => s.kind === 'parent')) {
        pushOrphanParent(
          sl.target,
          sl,
          node,
          ancestorSlotTargets,
          (hint) =>
            `"@parent;" in "@slot ${sl.target}" of template "${node.name}" has no matching parent @slot.${hint ? ` Did you mean "@slot ${hint}"?` : ''}`
        );
      } else if (!STANDARD_HTML_TAGS.has(sl.target)) {
        checkNearMiss(
          sl.target,
          ancestorSlotTargets,
          1,
          'SF_SUSPICIOUS_SLOT',
          sl,
          node,
          (hint) =>
            `Template "${node.name}" defines new "@slot ${sl.target}", which is 1 edit away from inherited "@slot ${hint}". Did you mean "@slot ${hint}"?`
        );
      }
      continue;
    }

    const prevSlotBlocks = prevSlot.blockOrder ?? [];
    for (const sbName of sl.blockOrder ?? []) {
      const sb = sl.blocks && Object.hasOwn(sl.blocks, sbName) ? sl.blocks[sbName] : undefined;
      if (!sb || prevSlotBlocks.includes(sbName)) continue;
      if (sb.statements.some((s) => s.kind === 'parent')) {
        pushOrphanParent(
          sbName,
          sb,
          sl,
          prevSlotBlocks,
          (hint) =>
            `"@parent;" in "@slot ${sl.target} -> @block ${sbName}" of template "${node.name}" has no matching parent slot @block.${hint ? ` Did you mean "@block ${hint}"?` : ''}`
        );
      } else {
        checkNearMiss(
          sbName,
          prevSlotBlocks,
          2,
          'SF_SUSPICIOUS_BLOCK',
          sb,
          sl,
          (hint) =>
            `"@slot ${sl.target}" in template "${node.name}" defines new "@block ${sbName}" instead of overriding inherited "@block ${hint}". Did you mean "@block ${hint}"?`
        );
      }
    }
  }

  for (const v of node.variants) {
    if (!v.statements.some((s) => s.kind === 'parent')) continue;
    const exists = variants.some((ev) => ev.name === v.name && ev.group === v.group);
    if (!exists) {
      const vLabel = v.group ? `${v.group}:${v.name}` : v.name;
      const varPool = variants.flatMap((ev) =>
        ev.group ? [ev.name, `${ev.group}:${ev.name}`] : [ev.name]
      );
      pushOrphanParent(
        vLabel,
        v,
        node,
        varPool,
        (hint) =>
          `"@parent;" in "@variant ${vLabel}" of template "${node.name}" has no matching parent @variant.${hint ? ` Did you mean "${hint}"?` : ''}`
      );
    }
  }

  for (const st of node.states) {
    if (!st.statements.some((s) => s.kind === 'parent')) continue;
    const exists = states.some((es) => es.name === st.name);
    if (!exists) {
      pushOrphanParent(
        st.name,
        st,
        node,
        states.map((es) => es.name),
        (hint) =>
          `"@parent;" in "@state ${st.name}" of template "${node.name}" has no matching parent @state.${hint ? ` Did you mean "${hint}"?` : ''}`
      );
    }
  }
}

export function findMatchingVariant(token: string, list: VariantNode[]): VariantNode | undefined {
  const colonIdx = token.indexOf(':');
  if (colonIdx > 0) {
    const g = token.slice(0, colonIdx).trim();
    const n = token.slice(colonIdx + 1).trim();
    return list.find((v) => v.group === g && v.name === n);
  }
  return list.find((v) => v.name === token);
}

export function mergeTemplateDefaults(
  existing: string[],
  incomingDefs: string[] | undefined,
  variants: VariantNode[]
): string[] {
  if (!incomingDefs || incomingDefs.length === 0) return existing;
  const incomingGrouped = new Map<string, string>();
  const incomingUngrouped: string[] = [];

  for (const d of incomingDefs) {
    const matched = findMatchingVariant(d, variants);
    if (matched?.group) {
      incomingGrouped.set(matched.group, `${matched.group}:${matched.name}`);
    } else {
      incomingUngrouped.push(d);
    }
  }

  const keptFromPrev = existing.filter((prevDef) => {
    const prevMatched = findMatchingVariant(prevDef, variants);
    if (prevMatched?.group) {
      return !incomingGrouped.has(prevMatched.group);
    }
    return incomingUngrouped.length === 0;
  });

  return [...keptFromPrev, ...incomingGrouped.values(), ...incomingUngrouped];
}

export function mergeVariantLists(target: VariantNode[], incomingVariants: VariantNode[]): void {
  for (const v of incomingVariants) {
    const existingIdx = target.findIndex((ev) => ev.name === v.name && ev.group === v.group);
    if (existingIdx >= 0) {
      const mergedSlots = mergeSlotLists(target[existingIdx].slots, v.slots);
      target[existingIdx] = {
        group: v.group,
        name: v.name,
        statements: spliceParentStatements(v.statements, target[existingIdx].statements),
        slots: mergedSlots.length > 0 ? mergedSlots : undefined,
      };
    } else {
      target.push(v);
    }
  }
}

export function mergeStateLists(target: StateNode[], incomingStates: StateNode[]): void {
  for (const st of incomingStates) {
    const existingStateIdx = target.findIndex((es) => es.name === st.name);
    if (existingStateIdx >= 0) {
      const mergedSlots = mergeSlotLists(target[existingStateIdx].slots, st.slots);
      target[existingStateIdx] = {
        name: st.name,
        statements: spliceParentStatements(st.statements, target[existingStateIdx].statements),
        slots: mergedSlots.length > 0 ? mergedSlots : undefined,
      };
    } else {
      target.push(st);
    }
  }
}

export function collectTemplateChain(
  node: TemplateNode,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[]
): TemplateNode[] {
  const chain: TemplateNode[] = [];
  let current: TemplateNode | undefined = node;
  const chainSeen = new Set<string>();

  while (current) {
    chain.unshift(current);
    chainSeen.add(current.name);
    if (current.extends) {
      if (chainSeen.has(current.extends)) {
        diagnostics.push({
          level: 'error',
          code: 'SF_CIRCULAR_INHERITANCE',
          token: current.extends,
          ...(getAstLocation(current) ?? {}),
          message: `Circular extends chain on "${current.name}" -> "${current.extends}".`,
        });
        break;
      }
      const parentNode: TemplateNode | undefined = Object.hasOwn(ast.templates, current.extends)
        ? ast.templates[current.extends]
        : undefined;
      if (!parentNode) {
        const hint = suggestClosest(current.extends, ast.templateOrder);
        diagnostics.push({
          level: 'error',
          code: 'SF_UNKNOWN_TEMPLATE',
          token: current.extends,
          suggestion: hint ?? undefined,
          ...(getAstLocation(current) ?? {}),
          message: `Template "${current.name}" extends unknown template "${current.extends}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        break;
      }
      current = parentNode;
    } else {
      current = undefined;
    }
  }
  return chain;
}

export function resolveTemplateGraph(
  name: string,
  ast: StarfallAST,
  cache: Map<string, ResolvedTemplate>,
  visiting: Set<string>,
  diagnostics: StarfallDiagnostic[]
): ResolvedTemplate | null {
  if (cache.has(name)) {
    return cache.get(name)!;
  }

  const node = Object.hasOwn(ast.templates, name) ? ast.templates[name] : undefined;
  if (!node) {
    const hint = suggestClosest(name, ast.templateOrder);
    diagnostics.push({
      level: 'error',
      code: 'SF_UNKNOWN_TEMPLATE',
      token: name,
      suggestion: hint ?? undefined,
      message: `Referenced template "${name}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
    });
    return null;
  }

  if (visiting.has(name)) {
    diagnostics.push({
      level: 'error',
      code: 'SF_CIRCULAR_INHERITANCE',
      token: name,
      ...(getAstLocation(node) ?? {}),
      message: `Circular template inheritance detected involving "${name}".`,
    });
    return null;
  }

  visiting.add(name);

  const paramOrder: string[] = [];
  const params: ParamScope = {};
  const vars: Record<string, string> = {};
  const baseStatements: RuleStatement[] = [];
  const blockOrder: string[] = [];
  const resolvedBlocks = new Map<string, RuleStatement[]>();
  const variants: VariantNode[] = [];
  let defaults: string[] = [];
  const states: StateNode[] = [];
  let slots: SlotNode[] = [];

  const chain = collectTemplateChain(node, ast, diagnostics);

  for (const chainNode of chain) {
    // Merge horizontal @use traits before the node's own blocks so the node can override them
    for (const traitName of chainNode.uses) {
      const traitResolved = resolveTemplateGraph(traitName, ast, cache, visiting, diagnostics);
      if (traitResolved) {
        for (const pName of traitResolved.paramOrder) {
          if (!paramOrder.includes(pName)) paramOrder.push(pName);
        }
        Object.assign(params, traitResolved.params);
        Object.assign(vars, traitResolved.vars);
        baseStatements.push(...traitResolved.statements);
        mergeVariantLists(variants, traitResolved.variants);
        mergeStateLists(states, traitResolved.states);
        slots = mergeSlotLists(slots, traitResolved.slots);
        defaults = mergeTemplateDefaults(defaults, traitResolved.defaults, variants);
      }
    }

    // Validate leaf override targets (orphaned @parent; and near-miss @block / @slot names) against accumulated ancestors
    if (chainNode === node && !node.isStdlib) {
      validateLeafOverrides(node, resolvedBlocks, slots, variants, states, diagnostics);
    }

    for (const p of chainNode.params) {
      if (isUnsafeKey(p.name)) continue;
      if (!paramOrder.includes(p.name)) paramOrder.push(p.name);
      if (p.defaultValue !== '') {
        params[p.name] = p.defaultValue;
      } else if (!Object.hasOwn(params, p.name)) {
        params[p.name] = '';
      }
    }

    Object.assign(vars, chainNode.vars);
    baseStatements.push(...chainNode.baseStatements);

    for (const bName of chainNode.blockOrder) {
      if (!Object.hasOwn(chainNode.blocks, bName)) continue;
      const blk = chainNode.blocks[bName];
      const existingBlock = resolvedBlocks.get(bName);
      if (!existingBlock) {
        blockOrder.push(bName);
        resolvedBlocks.set(
          bName,
          blk.statements.filter((s) => s.kind !== 'parent')
        );
      } else {
        resolvedBlocks.set(bName, spliceParentStatements(blk.statements, existingBlock));
      }
    }

    mergeVariantLists(variants, chainNode.variants);
    mergeStateLists(states, chainNode.states);
    slots = mergeSlotLists(slots, chainNode.slots);
    defaults = mergeTemplateDefaults(defaults, chainNode.defaults, variants);
  }

  if (!node.isStdlib) {
    for (const defTok of node.defaults ?? []) {
      if (!findMatchingVariant(defTok, variants)) {
        const varPool = variants.flatMap((v) =>
          v.group ? [v.name, `${v.group}:${v.name}`] : [v.name]
        );
        const hint = suggestClosest(defTok, varPool);
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_DEFAULT',
          token: defTok,
          suggestion: hint ?? undefined,
          ...(getAstLocation(node) ?? {}),
          message: `Unknown @default variant "${defTok}" on template "${name}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
    }

    for (const st of node.states) {
      if (!resolveStateSelector(st.name) && !VALID_NATIVE_PSEUDOS.has(st.name)) {
        const hint = suggestClosest(st.name, Object.keys(STATE_PSEUDO_MAP));
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_STATE',
          token: st.name,
          suggestion: hint ?? undefined,
          ...(getAstLocation(st) ?? getAstLocation(node) ?? {}),
          message: `Unknown @state "${st.name}" on template "${name}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
      }
    }

    if (node.contains && node.contains.length > 0) {
      const resolvedSlotTokens = new Set<string>();
      for (const sl of slots) {
        for (const part of sl.target.split(',')) {
          const lead = /^(@?[a-zA-Z][a-zA-Z0-9_-]*)/.exec(part.trim())?.[1];
          if (lead) {
            resolvedSlotTokens.add(lead.startsWith('@') ? lead : `@${lead}`);
          }
        }
      }
      for (const contract of node.contains) {
        if (contract.kind === 'slot') {
          if (!resolvedSlotTokens.has(contract.target)) {
            const hint = suggestClosest(contract.target, resolvedSlotTokens);
            diagnostics.push({
              level: 'warning',
              code: 'SF_UNKNOWN_CONTAINS',
              token: contract.target,
              suggestion: hint ?? undefined,
              ...(getAstLocation(node) ?? {}),
              message: `@contains slot "${contract.target}" on template "${name}" has no matching @slot declaration.${hint ? ` Did you mean "${hint}"?` : ''}`,
            });
          }
        } else if (!Object.hasOwn(ast.templates, contract.target)) {
          const hint = suggestClosest(contract.target, ast.templateOrder);
          diagnostics.push({
            level: 'warning',
            code: 'SF_UNKNOWN_CONTAINS',
            token: contract.target,
            suggestion: hint ?? undefined,
            ...(getAstLocation(node) ?? {}),
            message: `@contains template "${contract.target}" on template "${name}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
          });
        }
      }
    }
  }

  const orderedBlockStatements: RuleStatement[] = [];
  for (const bName of blockOrder) {
    orderedBlockStatements.push(...(resolvedBlocks.get(bName) ?? []));
  }

  const resolved: ResolvedTemplate = {
    name,
    ...(node.abstract ? { abstract: true } : {}),
    implements: collectChainImplements(chain),
    blockNames: [...blockOrder],
    pendingAbstractMembers: collectPendingAbstractMembers(
      chain,
      resolvedBlocks,
      slots,
      variants,
      states
    ),
    paramOrder,
    params,
    vars,
    statements: [...baseStatements, ...orderedBlockStatements],
    variants,
    defaults,
    states,
    slots,
  };

  if (!node.isStdlib) {
    validateTemplateContracts(node, resolved, ast, diagnostics);
  }

  visiting.delete(name);
  cache.set(name, resolved);
  return resolved;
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

export function statementsHaveMinWidthZero(
  statements: ReadonlyArray<RuleStatement>,
  ast: StarfallAST,
  visitedMacros: Set<string> = new Set()
): boolean {
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      if (
        stmt.property.trim().toLowerCase() === 'min-width' &&
        /^0(?:px|rem|em|%)?$/i.test(stmt.value.trim())
      ) {
        return true;
      }
    } else if (stmt.kind === 'apply') {
      if (stmt.tokens.some((t) => t === 'min-w:0' || t === 'min-w-0' || t === 'truncate')) {
        return true;
      }
    } else if (stmt.kind === 'include') {
      if (!visitedMacros.has(stmt.name) && Object.hasOwn(ast.macros, stmt.name)) {
        visitedMacros.add(stmt.name);
        if (statementsHaveMinWidthZero(ast.macros[stmt.name].statements, ast, visitedMacros)) {
          return true;
        }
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
  if (node.abstract) return;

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

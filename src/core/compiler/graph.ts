import type { ParamScope } from '../filters.js';
import { getAstLocation } from '../parser.js';
import { isUnsafeKey, suggestClosest } from '../theme.js';
import type {
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StateNode,
  TemplateNode,
  VariantNode,
} from '../types.js';
import { resolveStateSelector, resolveUtilityToken, STATE_PSEUDO_MAP } from '../utilities.js';
import {
  collectChainImplements,
  collectNestedUsesFromStatements,
  collectPendingAbstractMembers,
  collectReachableTemplates,
  flattenSlotStatements,
  resolveInterfaceContracts,
  slotNameMatches,
  statementsHaveFocusVisible,
  statementsHaveMinWidthZero,
  validateTemplateContracts,
  variantNameMatches,
  type ResolvedTemplate,
} from './contracts.js';
import { STANDARD_HTML_TAGS, VALID_NATIVE_PSEUDOS } from './selectors.js';

export {
  collectChainImplements,
  collectNestedUsesFromStatements,
  collectPendingAbstractMembers,
  collectReachableTemplates,
  flattenSlotStatements,
  resolveInterfaceContracts,
  slotNameMatches,
  statementsHaveFocusVisible,
  statementsHaveMinWidthZero,
  validateTemplateContracts,
  variantNameMatches,
};
export type { ResolvedTemplate };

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

export function mergeSlotLists(existing: SlotNode[] = [], incoming: SlotNode[] = []): SlotNode[] {
  const merged = existing.map((s) => ({
    target: s.target,
    ...(s.required ? { required: true } : {}),
    ...(s.isStdlib ? { isStdlib: true } : {}),
    statements: [...s.statements],
    ...cloneSlotBlocks(s.blockOrder, s.blocks),
  }));

  for (const sl of incoming) {
    const idx = merged.findIndex((ms) => ms.target === sl.target);
    if (idx >= 0) {
      const prev = merged[idx];
      const isRequired = Boolean(prev.required || sl.required);
      const isStdlibSlot = Boolean(prev.isStdlib && sl.isStdlib);
      const incomingHasBlocks = Boolean(sl.blockOrder && sl.blockOrder.length > 0);
      const incomingHasParent = sl.statements.some((s) => s.kind === 'parent');

      // Surgical block-only slot override (`@slot cell { @block typography { ... } }`) preserves base slot statements & sibling blocks
      if (incomingHasBlocks && sl.statements.length === 0) {
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          ...(isStdlibSlot ? { isStdlib: true } : {}),
          statements: prev.statements,
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else if (incomingHasParent || incomingHasBlocks) {
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          ...(isStdlibSlot ? { isStdlib: true } : {}),
          statements: spliceParentStatements(sl.statements, prev.statements),
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else {
        // Full slot replacement without `@parent;` or `@block`s replaces previous slot body cleanly
        merged[idx] = {
          target: sl.target,
          ...(isRequired ? { required: true } : {}),
          ...(sl.isStdlib ? { isStdlib: true } : {}),
          statements: sl.statements.filter((s) => s.kind !== 'parent'),
        };
      }
    } else {
      merged.push({
        target: sl.target,
        ...(sl.required ? { required: true } : {}),
        ...(sl.isStdlib ? { isStdlib: true } : {}),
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
  diagnostics: StarfallDiagnostic[],
  ancestorChain: ReadonlyArray<TemplateNode> = []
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

  const stateHasMotionReduce = (stmts: ReadonlyArray<RuleStatement>): boolean =>
    stmts.some((s) => s.kind === 'nested' && s.selector.includes('prefers-reduced-motion: reduce'));

  const collectTopLevelPropNames = (stmts: ReadonlyArray<RuleStatement>): Set<string> => {
    const out = new Set<string>();
    for (const s of stmts) {
      if (s.kind === 'declaration') {
        out.add(s.property.trim().toLowerCase());
      } else if (s.kind === 'apply') {
        for (const tok of s.tokens) {
          const util = resolveUtilityToken(tok);
          if (util && !util.pseudoSuffix && !util.mediaQuery && !util.themeScope) {
            for (const [p] of util.declarations) out.add(p.toLowerCase());
          }
        }
      }
    }
    return out;
  };

  for (const st of node.states) {
    const hasParent = st.statements.some((s) => s.kind === 'parent');
    const parentState = states.find((es) => es.name === st.name);
    if (hasParent) {
      if (!parentState) {
        pushOrphanParent(
          st.name,
          st,
          node,
          states.map((es) => es.name),
          (hint) =>
            `"@parent;" in "@state ${st.name}" of template "${node.name}" has no matching parent @state.${hint ? ` Did you mean "${hint}"?` : ''}`
        );
      }
      continue;
    }

    if (parentState) {
      const droppedMotionReduce =
        stateHasMotionReduce(parentState.statements) && !stateHasMotionReduce(st.statements);
      const definingAncestor = [...ancestorChain]
        .reverse()
        .find((anc) => anc.states.some((as) => as.name === st.name));
      const parentIsStdlib = Boolean(definingAncestor?.isStdlib);
      const parentProps = collectTopLevelPropNames(parentState.statements);
      const childProps = collectTopLevelPropNames(st.statements);
      const droppedProps = [...parentProps].filter((p) => !childProps.has(p));

      if (droppedMotionReduce || (!parentIsStdlib && droppedProps.length > 0)) {
        const parts: string[] = [];
        if (droppedMotionReduce) {
          parts.push('"@motion-reduce" accessibility guard');
        }
        if (droppedProps.length > 0) {
          parts.push(`parent declaration(s) (${droppedProps.join(', ')})`);
        }
        diagnostics.push({
          level: 'warning',
          code: 'SF_DROPPED_STATE_HOOK',
          token: st.name,
          suggestion: '@parent;',
          ...(getAstLocation(st) ?? getAstLocation(node) ?? {}),
          message: `Subclass "${node.name}" redeclares "@state ${st.name}" without "@parent;", dropping inherited ${parts.join(' and ')} from "${node.extends}". Add "@parent;" to preserve inherited state hooks.`,
        });
      }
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
      const isStdlibVariant = Boolean(target[existingIdx].isStdlib && v.isStdlib);
      target[existingIdx] = {
        group: v.group,
        name: v.name,
        ...(isStdlibVariant ? { isStdlib: true } : {}),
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
      validateLeafOverrides(
        node,
        resolvedBlocks,
        slots,
        variants,
        states,
        diagnostics,
        chain.slice(0, -1)
      );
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
    ...(node.isAbstract ? { isAbstract: true } : {}),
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

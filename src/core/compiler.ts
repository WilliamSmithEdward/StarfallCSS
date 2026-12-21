import {
  expandGroupedTokens,
  extractTokensFromContent,
  isGroupedModifierToken,
} from './extractor.js';
import {
  evaluateValueExpression,
  splitTopLevel,
  type ParamScope,
  type ValueDiagnostic,
} from './filters.js';
import { getAstLocation, parseStarfall, splitBlockItems } from './parser.js';
import {
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  deriveAccessibleBrandTokens,
  suggestClosest,
  tokenToCssVarName,
} from './theme.js';
import type {
  CompiledLayers,
  CompileOptions,
  CompileResult,
  MacroNode,
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  StarfallLayerTier,
  StateNode,
  TemplateNode,
  VariantNode,
} from './types.js';
import {
  KEYFRAME_DEFINITIONS,
  KNOWN_UTILITY_EXAMPLES,
  resolveStateSelector,
  resolveUtilityToken,
  STATE_PSEUDO_MAP,
  suggestUtilityFix,
} from './utilities.js';

const STANDARD_HTML_TAGS = new Set([
  'a',
  'article',
  'aside',
  'blockquote',
  'button',
  'caption',
  'code',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'img',
  'input',
  'kbd',
  'label',
  'legend',
  'li',
  'main',
  'mark',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'select',
  'small',
  'span',
  'strong',
  'summary',
  'svg',
  'table',
  'tbody',
  'td',
  'textarea',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'ul',
]);

interface ResolvedTemplate {
  name: string;
  paramOrder: string[];
  params: ParamScope;
  vars: Record<string, string>;
  statements: RuleStatement[];
  variants: VariantNode[];
  defaults: string[];
  states: StateNode[];
  slots: SlotNode[];
}

function escapeCssString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function attrTokenSelector(attribute: string, token: string): string {
  if (/\s/.test(token)) {
    return `[${attribute}*="${escapeCssString(token)}"]`;
  }
  return `[${attribute}~="${escapeCssString(token)}"]`;
}

function appendSelectorSuffix(selectorList: string, suffix: string): string {
  if (!suffix) return selectorList;
  if (!selectorList.includes(',')) return `${selectorList}${suffix}`;
  return splitTopLevel(selectorList, ',')
    .filter(Boolean)
    .map((sel) => `${sel}${suffix}`)
    .join(', ');
}

function prefixSelectorBranches(selectorList: string, prefix: string): string {
  if (!prefix) return selectorList;
  if (!selectorList.includes(',')) return `${prefix}${selectorList}`;
  return splitTopLevel(selectorList, ',')
    .filter(Boolean)
    .map((sel) => `${prefix}${sel}`)
    .join(', ');
}

const VALID_NATIVE_PSEUDOS = new Set([
  'focus-visible',
  'visited',
  'link',
  'target',
  'indeterminate',
  'read-only',
  'read-write',
  'required',
  'optional',
  'valid',
  'in-range',
  'out-of-range',
  'autofill',
  'modal',
  'fullscreen',
  'popover-open',
]);

function combineNestedSelector(baseSelector: string, nestedSelector: string): string {
  if (!baseSelector.trim()) {
    return nestedSelector.replace(/&/g, '').trim() || ':root';
  }
  const baseBranches = baseSelector.includes(',')
    ? splitTopLevel(baseSelector, ',').filter(Boolean)
    : [baseSelector];
  const nestedBranches = nestedSelector.includes(',')
    ? splitTopLevel(nestedSelector, ',').filter(Boolean)
    : [nestedSelector];

  const combined: string[] = [];
  for (const nestedPart of nestedBranches) {
    for (const basePart of baseBranches) {
      combined.push(
        nestedPart.includes('&') ? nestedPart.replace(/&/g, basePart) : `${basePart} ${nestedPart}`
      );
    }
  }
  return combined.join(', ');
}

const RESET_CSS = [
  '*, *::before, *::after {',
  '  box-sizing: border-box;',
  '}',
  'html, :host, [data-theme] {',
  '  font-family: var(--sf-font-sans);',
  '  color: var(--sf-color-fg);',
  '}',
  'html {',
  '  background-color: var(--sf-color-bg);',
  '  -webkit-text-size-adjust: 100%;',
  '}',
  'body {',
  '  margin: 0;',
  '  line-height: 1.5;',
  '}',
  'button, input, select, textarea {',
  '  font: inherit;',
  '  color: inherit;',
  '}',
  'button {',
  '  background-color: transparent;',
  '  border: 0;',
  '}',
  '::-webkit-scrollbar {',
  '  width: 9px;',
  '  height: 9px;',
  '}',
  '::-webkit-scrollbar-track {',
  '  background: transparent;',
  '}',
  '::-webkit-scrollbar-thumb {',
  '  background: color-mix(in oklab, var(--sf-color-border-strong) 84%, transparent);',
  '  border-radius: 9999px;',
  '  border: 2px solid transparent;',
  '  background-clip: content-box;',
  '}',
  '::-webkit-scrollbar-thumb:hover {',
  '  background: color-mix(in oklab, var(--sf-color-primary) 52%, var(--sf-color-border-strong));',
  '  border: 2px solid transparent;',
  '  background-clip: content-box;',
  '}',
  '::-webkit-scrollbar-corner, ::-webkit-resizer {',
  '  background: transparent;',
  '}',
  '@supports not selector(::-webkit-scrollbar) {',
  '  * {',
  '    scrollbar-width: thin;',
  '    scrollbar-color: color-mix(in oklab, var(--sf-color-border-strong) 82%, transparent) transparent;',
  '  }',
  '}',
].join('\n');

function buildResetCss(): string {
  return RESET_CSS;
}

const SURFACE_ONLY_TOKENS = new Set([
  'color.bg',
  'color.surface',
  'color.surface-2',
  'color.surface-3',
  'color.fg',
  'color.muted',
  'color.subtle',
  'color.border',
  'color.border-strong',
]);

function applyThemeTokensToPalette(
  palette: Record<string, string>,
  incoming: Record<string, string>,
  mode: 'light' | 'dark',
  isUniversalBlock: boolean
): void {
  for (const [k, v] of Object.entries(incoming)) {
    // Universal `@theme { ... }` surface colors apply to light mode without clobbering dark surfaces
    if (isUniversalBlock && mode === 'dark' && SURFACE_ONLY_TOKENS.has(k)) {
      continue;
    }
    palette[k] = v;
  }

  const seed = incoming['color.primary'] ?? incoming['color.brand'];
  if (seed) {
    const derived = deriveAccessibleBrandTokens(
      seed,
      palette['color.surface-2'] ?? palette['color.surface'],
      mode,
      isUniversalBlock || !('color.primary' in incoming)
    );
    if (!('color.primary' in incoming) || isUniversalBlock) {
      palette['color.primary'] = derived.primary;
    }
    if (!('color.brand' in incoming)) {
      palette['color.brand'] = derived.brand;
    }
    if (!('color.on-brand' in incoming)) {
      palette['color.on-brand'] = derived.onBrand;
    }
  }
}

function buildThemeTokensCss(ast: StarfallAST, options: CompileOptions): string {
  const lightTokens: Record<string, string> = { ...DEFAULT_THEME_LIGHT };
  const darkTokens: Record<string, string> = { ...DEFAULT_THEME_DARK };

  for (const block of ast.themes) {
    if (block.mode === 'dark') {
      applyThemeTokensToPalette(darkTokens, block.tokens, 'dark', false);
    } else if (block.mode === 'light') {
      applyThemeTokensToPalette(lightTokens, block.tokens, 'light', false);
    } else {
      const definesExplicitSurface = Object.keys(block.tokens).some((k) =>
        SURFACE_ONLY_TOKENS.has(k)
      );
      applyThemeTokensToPalette(lightTokens, block.tokens, 'light', !definesExplicitSurface);
      if (!definesExplicitSurface) {
        applyThemeTokensToPalette(darkTokens, block.tokens, 'dark', true);
      }
    }
  }

  if (options.themeOverrides?.default) {
    applyThemeTokensToPalette(lightTokens, options.themeOverrides.default, 'light', false);
  }
  if (options.themeOverrides?.dark) {
    applyThemeTokensToPalette(darkTokens, options.themeOverrides.dark, 'dark', false);
  }

  const formatVars = (map: Record<string, string>, indent: string): string => {
    return Object.entries(map)
      .map(([k, v]) => {
        const varName = tokenToCssVarName(k);
        const evaluated = evaluateValueExpression(v, {});
        return `${indent}${varName}: ${evaluated};`;
      })
      .join('\n');
  };

  const lightVars = formatVars(lightTokens, '  ');
  const darkVars = formatVars(darkTokens, '  ');
  const darkVarsNested = darkVars.replace(/^/gm, '  ');

  return [
    ':root, [data-theme="light"], :host([data-theme="light"]), .light {',
    '  color-scheme: light;',
    lightVars,
    '}',
    '[data-theme="dark"], :host([data-theme="dark"]), .dark {',
    '  color-scheme: dark;',
    darkVars,
    '}',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-theme="light"]):not(.light) {',
    '    color-scheme: dark;',
    darkVarsNested,
    '  }',
    '}',
  ].join('\n');
}

function spliceParentStatements(
  childStatements: RuleStatement[],
  parentStatements: RuleStatement[]
): RuleStatement[] {
  const hasParent = childStatements.some((s) => s.kind === 'parent');
  if (!hasParent) {
    return childStatements.filter((s) => s.kind !== 'parent');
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

function cloneSlotBlocks(
  order?: string[],
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  if (!order || order.length === 0 || !blocks) return {};
  const nextOrder = [...order];
  const nextBlocks: Record<string, { name: string; statements: RuleStatement[] }> = {};
  for (const bName of nextOrder) {
    const blk = blocks[bName];
    if (blk) {
      nextBlocks[bName] = {
        name: blk.name,
        statements: blk.statements.filter((s) => s.kind !== 'parent'),
      };
    }
  }
  return { blockOrder: nextOrder, blocks: nextBlocks };
}

function mergeSlotBlocks(
  prevOrder: string[] | undefined,
  prevBlocks: Record<string, { name: string; statements: RuleStatement[] }> | undefined,
  incOrder: string[] | undefined,
  incBlocks: Record<string, { name: string; statements: RuleStatement[] }> | undefined
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  const cloned = cloneSlotBlocks(prevOrder, prevBlocks);
  const order = cloned.blockOrder ? [...cloned.blockOrder] : [];
  const map = cloned.blocks ? { ...cloned.blocks } : {};

  if (incOrder && incBlocks) {
    for (const bName of incOrder) {
      const incBlk = incBlocks[bName];
      if (!incBlk) continue;
      if (!map[bName]) {
        order.push(bName);
        map[bName] = {
          name: bName,
          statements: incBlk.statements.filter((s) => s.kind !== 'parent'),
        };
      } else {
        map[bName] = {
          name: bName,
          statements: spliceParentStatements(incBlk.statements, map[bName].statements),
        };
      }
    }
  }

  return order.length > 0 ? { blockOrder: order, blocks: map } : {};
}

function flattenSlotStatements(slot: SlotNode): RuleStatement[] {
  if (!slot.blockOrder || slot.blockOrder.length === 0 || !slot.blocks) {
    return slot.statements;
  }
  const out: RuleStatement[] = [...slot.statements];
  for (const bName of slot.blockOrder) {
    const blk = slot.blocks[bName];
    if (blk) out.push(...blk.statements);
  }
  return out;
}

function mergeSlotLists(existing: SlotNode[] = [], incoming: SlotNode[] = []): SlotNode[] {
  const merged = existing.map((s) => ({
    target: s.target,
    statements: [...s.statements],
    ...cloneSlotBlocks(s.blockOrder, s.blocks),
  }));

  for (const sl of incoming) {
    const idx = merged.findIndex((ms) => ms.target === sl.target);
    if (idx >= 0) {
      const prev = merged[idx];
      const incomingHasBlocks = Boolean(sl.blockOrder && sl.blockOrder.length > 0);
      const incomingHasParent = sl.statements.some((s) => s.kind === 'parent');

      // Surgical block-only slot override (`@slot cell { @block typography { ... } }`) preserves base slot statements & sibling blocks
      if (incomingHasBlocks && sl.statements.length === 0) {
        merged[idx] = {
          target: sl.target,
          statements: prev.statements,
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else if (incomingHasParent || incomingHasBlocks) {
        merged[idx] = {
          target: sl.target,
          statements: spliceParentStatements(sl.statements, prev.statements),
          ...mergeSlotBlocks(prev.blockOrder, prev.blocks, sl.blockOrder, sl.blocks),
        };
      } else {
        // Full slot replacement without `@parent;` or `@block`s replaces previous slot body cleanly
        merged[idx] = {
          target: sl.target,
          statements: sl.statements.filter((s) => s.kind !== 'parent'),
        };
      }
    } else {
      merged.push({
        target: sl.target,
        statements: sl.statements.filter((s) => s.kind !== 'parent'),
        ...cloneSlotBlocks(sl.blockOrder, sl.blocks),
      });
    }
  }
  return merged;
}

function resolveTemplateGraph(
  name: string,
  ast: StarfallAST,
  cache: Map<string, ResolvedTemplate>,
  visiting: Set<string>,
  diagnostics: StarfallDiagnostic[]
): ResolvedTemplate | null {
  if (cache.has(name)) {
    return cache.get(name)!;
  }

  const node = ast.templates[name];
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
  const resolvedBlocks: Record<string, RuleStatement[]> = {};
  const variants: VariantNode[] = [];
  let defaults: string[] = [];
  const states: StateNode[] = [];
  const slots: SlotNode[] = [];

  const findMatchingVariant = (token: string, list: VariantNode[]): VariantNode | undefined => {
    const colonIdx = token.indexOf(':');
    if (colonIdx > 0) {
      const g = token.slice(0, colonIdx).trim();
      const n = token.slice(colonIdx + 1).trim();
      return list.find((v) => v.group === g && v.name === n);
    }
    return list.find((v) => v.name === token);
  };

  const mergeDefaults = (incomingDefs: string[] | undefined) => {
    if (!incomingDefs || incomingDefs.length === 0) return;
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

    const keptFromPrev = defaults.filter((prevDef) => {
      const prevMatched = findMatchingVariant(prevDef, variants);
      if (prevMatched?.group) {
        return !incomingGrouped.has(prevMatched.group);
      }
      return incomingUngrouped.length === 0;
    });

    defaults = [...keptFromPrev, ...incomingGrouped.values(), ...incomingUngrouped];
  };

  const mergeVariantList = (incomingVariants: VariantNode[]) => {
    for (const v of incomingVariants) {
      const existingIdx = variants.findIndex(
        (ev) => ev.name === v.name && ev.group === v.group
      );
      if (existingIdx >= 0) {
        const mergedSlots = mergeSlotLists(variants[existingIdx].slots, v.slots);
        variants[existingIdx] = {
          group: v.group,
          name: v.name,
          statements: spliceParentStatements(v.statements, variants[existingIdx].statements),
          slots: mergedSlots.length > 0 ? mergedSlots : undefined,
        };
      } else {
        variants.push(v);
      }
    }
  };

  const mergeStateList = (incomingStates: StateNode[]) => {
    for (const st of incomingStates) {
      const existingStateIdx = states.findIndex((es) => es.name === st.name);
      if (existingStateIdx >= 0) {
        const mergedSlots = mergeSlotLists(states[existingStateIdx].slots, st.slots);
        states[existingStateIdx] = {
          name: st.name,
          statements: spliceParentStatements(st.statements, states[existingStateIdx].statements),
          slots: mergedSlots.length > 0 ? mergedSlots : undefined,
        };
      } else {
        states.push(st);
      }
    }
  };

  const mergeFromNode = (sourceNode: TemplateNode) => {
    for (const p of sourceNode.params) {
      if (!paramOrder.includes(p.name)) paramOrder.push(p.name);
      if (p.defaultValue !== '') {
        params[p.name] = p.defaultValue;
      } else if (!(p.name in params)) {
        params[p.name] = '';
      }
    }

    Object.assign(vars, sourceNode.vars);

    baseStatements.push(...sourceNode.baseStatements);

    for (const bName of sourceNode.blockOrder) {
      const blk = sourceNode.blocks[bName];
      if (!blk) continue;
      if (!resolvedBlocks[bName]) {
        blockOrder.push(bName);
        resolvedBlocks[bName] = blk.statements.filter((s) => s.kind !== 'parent');
      } else {
        resolvedBlocks[bName] = spliceParentStatements(blk.statements, resolvedBlocks[bName]);
      }
    }

    mergeVariantList(sourceNode.variants);
    mergeStateList(sourceNode.states);

    const nextSlots = mergeSlotLists(slots, sourceNode.slots);
    slots.length = 0;
    slots.push(...nextSlots);
    mergeDefaults(sourceNode.defaults);
  };

  // Collect ancestor chain first (root -> ... -> parent)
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
      const parentNode: TemplateNode | undefined = ast.templates[current.extends];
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

  for (const chainNode of chain) {
    // Merge horizontal @use traits before the node's own blocks so the node can override them
    for (const traitName of chainNode.uses) {
      const traitResolved = resolveTemplateGraph(
        traitName,
        ast,
        cache,
        visiting,
        diagnostics
      );
      if (traitResolved) {
        for (const pName of traitResolved.paramOrder) {
          if (!paramOrder.includes(pName)) paramOrder.push(pName);
        }
        Object.assign(params, traitResolved.params);
        Object.assign(vars, traitResolved.vars);
        baseStatements.push(...traitResolved.statements);
        mergeVariantList(traitResolved.variants);
        mergeStateList(traitResolved.states);
        const traitSlots = mergeSlotLists(slots, traitResolved.slots);
        slots.length = 0;
        slots.push(...traitSlots);
        mergeDefaults(traitResolved.defaults);
      }
    }

    // Validate leaf override targets (orphaned @parent; and near-miss @block / @slot names) against accumulated ancestors
    if (chainNode === node && !node.isStdlib) {
      const orphanBaseParent = node.baseStatements.find((s) => s.kind === 'parent');
      if (orphanBaseParent) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_ORPHAN_PARENT',
          token: '@parent',
          ...(getAstLocation(orphanBaseParent) ?? getAstLocation(node) ?? {}),
          message: `"@parent;" at the root of "@template ${node.name}" has no enclosing @block, @slot, @variant, or @state.`,
        });
      }

      if (node.extends) {
        const ancestorBlockNames = Object.keys(resolvedBlocks);
        for (const bName of node.blockOrder) {
          const blk = node.blocks[bName];
          if (!blk || resolvedBlocks[bName]) continue;
          const hasParent = blk.statements.some((s) => s.kind === 'parent');
          if (hasParent) {
            const hint = suggestClosest(bName, ancestorBlockNames);
            diagnostics.push({
              level: 'warning',
              code: 'SF_ORPHAN_PARENT',
              token: bName,
              suggestion: hint ?? undefined,
              ...(getAstLocation(blk) ?? getAstLocation(node) ?? {}),
              message: `"@parent;" in "@block ${bName}" of template "${node.name}" has no matching parent @block.${hint ? ` Did you mean "@block ${hint}"?` : ''}`,
            });
          } else if (ancestorBlockNames.length > 0 && bName.length >= 4) {
            const hint = suggestClosest(
              bName,
              ancestorBlockNames.filter((c) => c.length >= 4),
              2
            );
            if (hint) {
              diagnostics.push({
                level: 'warning',
                code: 'SF_SUSPICIOUS_BLOCK',
                token: bName,
                suggestion: hint,
                ...(getAstLocation(blk) ?? getAstLocation(node) ?? {}),
                message: `Template "${node.name}" defines new "@block ${bName}", which does not match any block on "${node.extends}". Did you mean "@block ${hint}"?`,
              });
            }
          }
        }

        const ancestorSlotTargets = slots.map((s) => s.target);
        for (const sl of node.slots) {
          const prevSlot = slots.find((s) => s.target === sl.target);
          if (!prevSlot) {
            if (sl.statements.some((s) => s.kind === 'parent')) {
              const hint = suggestClosest(sl.target, ancestorSlotTargets);
              diagnostics.push({
                level: 'warning',
                code: 'SF_ORPHAN_PARENT',
                token: sl.target,
                suggestion: hint ?? undefined,
                ...(getAstLocation(sl) ?? getAstLocation(node) ?? {}),
                message: `"@parent;" in "@slot ${sl.target}" of template "${node.name}" has no matching parent @slot.${hint ? ` Did you mean "@slot ${hint}"?` : ''}`,
              });
            } else if (
              ancestorSlotTargets.length > 0 &&
              sl.target.length >= 4 &&
              !STANDARD_HTML_TAGS.has(sl.target)
            ) {
              const hint = suggestClosest(
                sl.target,
                ancestorSlotTargets.filter((c) => c.length >= 4),
                1
              );
              if (hint) {
                diagnostics.push({
                  level: 'warning',
                  code: 'SF_SUSPICIOUS_SLOT',
                  token: sl.target,
                  suggestion: hint,
                  ...(getAstLocation(sl) ?? getAstLocation(node) ?? {}),
                  message: `Template "${node.name}" defines new "@slot ${sl.target}", which is 1 edit away from inherited "@slot ${hint}". Did you mean "@slot ${hint}"?`,
                });
              }
            }
          } else {
            const prevSlotBlocks = prevSlot.blockOrder ?? [];
            for (const sbName of sl.blockOrder ?? []) {
              const sb = sl.blocks?.[sbName];
              if (!sb || prevSlotBlocks.includes(sbName)) continue;
              if (sb.statements.some((s) => s.kind === 'parent')) {
                const hint = suggestClosest(sbName, prevSlotBlocks);
                diagnostics.push({
                  level: 'warning',
                  code: 'SF_ORPHAN_PARENT',
                  token: sbName,
                  suggestion: hint ?? undefined,
                  ...(getAstLocation(sb) ?? getAstLocation(sl) ?? {}),
                  message: `"@parent;" in "@slot ${sl.target} -> @block ${sbName}" of template "${node.name}" has no matching parent slot @block.${hint ? ` Did you mean "@block ${hint}"?` : ''}`,
                });
              } else if (prevSlotBlocks.length > 0 && sbName.length >= 4) {
                const hint = suggestClosest(
                  sbName,
                  prevSlotBlocks.filter((c) => c.length >= 4),
                  2
                );
                if (hint) {
                  diagnostics.push({
                    level: 'warning',
                    code: 'SF_SUSPICIOUS_BLOCK',
                    token: sbName,
                    suggestion: hint,
                    ...(getAstLocation(sb) ?? getAstLocation(sl) ?? {}),
                    message: `"@slot ${sl.target}" in template "${node.name}" defines new "@block ${sbName}" instead of overriding inherited "@block ${hint}". Did you mean "@block ${hint}"?`,
                  });
                }
              }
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
            const hint = suggestClosest(vLabel, varPool);
            diagnostics.push({
              level: 'warning',
              code: 'SF_ORPHAN_PARENT',
              token: vLabel,
              suggestion: hint ?? undefined,
              ...(getAstLocation(v) ?? getAstLocation(node) ?? {}),
              message: `"@parent;" in "@variant ${vLabel}" of template "${node.name}" has no matching parent @variant.${hint ? ` Did you mean "${hint}"?` : ''}`,
            });
          }
        }

        for (const st of node.states) {
          if (!st.statements.some((s) => s.kind === 'parent')) continue;
          const exists = states.some((es) => es.name === st.name);
          if (!exists) {
            const hint = suggestClosest(
              st.name,
              states.map((es) => es.name)
            );
            diagnostics.push({
              level: 'warning',
              code: 'SF_ORPHAN_PARENT',
              token: st.name,
              suggestion: hint ?? undefined,
              ...(getAstLocation(st) ?? getAstLocation(node) ?? {}),
              message: `"@parent;" in "@state ${st.name}" of template "${node.name}" has no matching parent @state.${hint ? ` Did you mean "${hint}"?` : ''}`,
            });
          }
        }
      }
    }

    mergeFromNode(chainNode);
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
  }

  const orderedBlockStatements: RuleStatement[] = [];
  for (const bName of blockOrder) {
    orderedBlockStatements.push(...(resolvedBlocks[bName] ?? []));
  }

  const resolved: ResolvedTemplate = {
    name,
    paramOrder,
    params,
    vars,
    statements: [...baseStatements, ...orderedBlockStatements],
    variants,
    defaults,
    states,
    slots,
  };

  visiting.delete(name);
  cache.set(name, resolved);
  return resolved;
}

function bindMacroParams(
  macro: MacroNode,
  rawArgs: string[],
  callerScope: ParamScope,
  knownTokens?: ReadonlySet<string>,
  onDiag?: (msg: string, detail?: ValueDiagnostic) => void
): ParamScope {
  const boundMap = new Map<string, string>();
  for (const p of macro.params) {
    if (p.name === '__proto__' || p.name === 'constructor' || p.name === 'prototype') continue;
    boundMap.set(
      p.name,
      p.defaultValue
        ? evaluateValueExpression(p.defaultValue, callerScope, onDiag, new Set(), knownTokens)
        : ''
    );
  }

  rawArgs.forEach((rawArg, idx) => {
    const namedMatch = rawArg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_-]*)\s*(?::|=)\s*(.+)$/);
    if (namedMatch) {
      const key = namedMatch[1].replace(/^\$/, '').trim();
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
      boundMap.set(
        key,
        evaluateValueExpression(
          namedMatch[2].trim(),
          callerScope,
          onDiag,
          new Set(),
          knownTokens
        )
      );
    } else if (macro.params[idx]) {
      const paramName = macro.params[idx].name;
      if (paramName === '__proto__' || paramName === 'constructor' || paramName === 'prototype') {
        return;
      }
      boundMap.set(
        paramName,
        evaluateValueExpression(rawArg.trim(), callerScope, onDiag, new Set(), knownTokens)
      );
    }
  });

  return Object.fromEntries(boundMap);
}

function emitStatementsForSelector(
  selector: string,
  statements: RuleStatement[],
  params: ParamScope,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[],
  usedKeyframes: Set<string>,
  indent: string = '',
  initialDecls: string[] = [],
  attribute: string = 'data-sf',
  activeMacros: Set<string> = new Set(),
  knownTokens?: ReadonlySet<string>
): string[] {
  const decls: string[] = [...initialDecls];
  const subRules: string[] = [];

  for (const stmt of statements) {
    if (stmt.kind === 'parent') continue;
    const stmtLoc = getAstLocation(stmt);

    if (stmt.kind === 'declaration') {
      const evaluated = evaluateValueExpression(
        stmt.value,
        params,
        (msg, detail) =>
          diagnostics.push({
            level: 'warning',
            code: detail?.code,
            token: detail?.token,
            suggestion: detail?.suggestion,
            ...(stmtLoc ?? {}),
            message: msg,
          }),
        new Set(),
        knownTokens
      );
      decls.push(`${stmt.property}: ${evaluated};`);
      continue;
    }

    if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        if (tok === 'group' || tok === 'peer' || /^@[a-zA-Z][a-zA-Z0-9_-]*$/.test(tok)) continue;
        const util = resolveUtilityToken(tok);
        if (!util) {
          const hint = suggestUtilityFix(tok) ?? suggestClosest(tok, KNOWN_UTILITY_EXAMPLES);
          diagnostics.push({
            level: 'warning',
            code: 'SF_UNKNOWN_UTILITY',
            token: tok,
            suggestion: hint ?? undefined,
            ...(stmtLoc ?? {}),
            message: `Unknown utility token "${tok}" in @apply.${hint ? ` Did you mean "${hint}"?` : ''}`,
          });
          continue;
        }

        if (util.keyframeName) {
          usedKeyframes.add(util.keyframeName);
        }

        const effectiveSel = selector || ':root';
        if (
          !util.pseudoSuffix &&
          !util.mediaQuery &&
          !util.containerQuery &&
          !util.themeScope &&
          !util.groupState &&
          !util.peerState
        ) {
          for (const [p, v] of util.declarations) {
            // Preserve inline-flex / inline-grid when combining `@apply inline-row middle`
            if (
              p === 'display' &&
              v === 'flex' &&
              decls.some((d) => d.startsWith('display: inline-'))
            ) {
              continue;
            }
            decls.push(`${p}: ${v};`);
          }
          if (util.extraHoverDeclarations) {
            const hoverLines = util.extraHoverDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`);
            subRules.push(`${indent}${appendSelectorSuffix(effectiveSel, ':hover')} {\n${hoverLines.join('\n')}\n${indent}}`);
          }
          if (util.extraActiveDeclarations) {
            const activeLines = util.extraActiveDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`);
            subRules.push(`${indent}${appendSelectorSuffix(effectiveSel, ':active')} {\n${activeLines.join('\n')}\n${indent}}`);
          }
          if (util.extraSelectorRules) {
            for (const sub of util.extraSelectorRules) {
              const subLines = sub.declarations.map(([p, v]) => `${indent}  ${p}: ${v};`);
              subRules.push(`${indent}${appendSelectorSuffix(effectiveSel, sub.suffix)} {\n${subLines.join('\n')}\n${indent}}`);
            }
          }
        } else {
          const formatted = formatSingleResolvedUtility(attribute, effectiveSel, tok, util, indent);
          if (formatted) subRules.push(formatted);
        }
      }
      continue;
    }

    if (stmt.kind === 'include') {
      const macro = ast.macros[stmt.name];
      if (!macro) {
        const hint = suggestClosest(stmt.name, Object.keys(ast.macros));
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNKNOWN_MACRO',
          token: stmt.name,
          suggestion: hint ?? undefined,
          ...(stmtLoc ?? {}),
          message: `Included macro "${stmt.name}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
      if (activeMacros.has(stmt.name)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_CIRCULAR_MACRO',
          token: stmt.name,
          ...(stmtLoc ?? {}),
          message: `Circular @macro inclusion detected involving "${stmt.name}".`,
        });
        continue;
      }
      const macroScope = bindMacroParams(
        macro,
        stmt.args,
        params,
        knownTokens,
        (msg, detail) =>
          diagnostics.push({
            level: 'warning',
            code: detail?.code,
            token: detail?.token,
            suggestion: detail?.suggestion,
            ...(stmtLoc ?? {}),
            message: msg,
          })
      );
      const macroKnownTokens = knownTokens
        ? new Set([...knownTokens, ...Object.keys(macroScope)])
        : undefined;
      activeMacros.add(stmt.name);
      const expanded = emitStatementsForSelector(
        selector,
        macro.statements,
        macroScope,
        ast,
        diagnostics,
        usedKeyframes,
        indent,
        [],
        attribute,
        activeMacros,
        macroKnownTokens
      );
      activeMacros.delete(stmt.name);
      subRules.push(...expanded);
      continue;
    }

    if (stmt.kind === 'nested') {
      const nestedSel = stmt.selector.trim();
      if (
        nestedSel.startsWith('@media') ||
        nestedSel.startsWith('@supports') ||
        nestedSel.startsWith('@container') ||
        nestedSel.startsWith('@starting-style')
      ) {
        const inner = emitStatementsForSelector(
          selector,
          stmt.statements,
          params,
          ast,
          diagnostics,
          usedKeyframes,
          `${indent}  `,
          [],
          attribute,
          activeMacros,
          knownTokens
        );
        if (inner.length > 0) {
          subRules.push(`${indent}${nestedSel} {\n${inner.join('\n')}\n${indent}}`);
        }
      } else {
        const combinedSelector = combineNestedSelector(selector, nestedSel);
        const inner = emitStatementsForSelector(
          combinedSelector,
          stmt.statements,
          params,
          ast,
          diagnostics,
          usedKeyframes,
          indent,
          [],
          attribute,
          activeMacros,
          knownTokens
        );
        subRules.push(...inner);
      }
    }
  }

  const output: string[] = [];
  if (decls.length > 0) {
    const targetSel = selector || ':root';
    const body = decls.map((d) => `${indent}  ${d}`).join('\n');
    output.push(`${indent}${targetSel} {\n${body}\n${indent}}`);
  }
  output.push(...subRules);
  return output;
}

function expandSlotSelector(rawTarget: string, attribute: string = 'data-sf'): string {
  const parts = rawTarget
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const part of parts) {
    // Parse leading `@slotName` or `tagOrSlotName` plus any trailing pseudo/attribute/combinator suffix
    // e.g. `nav-item:hover`, `tab[aria-selected="true"]`, `tr:hover td`, `summary::-webkit-details-marker`
    const leadMatch = part.match(/^(@?[a-zA-Z][a-zA-Z0-9_-]*)([\s\S]*)$/);
    if (!leadMatch) {
      expanded.push(part);
      continue;
    }

    const [, rawName, suffix] = leadMatch;
    if (rawName.startsWith('@')) {
      const cleanName = rawName.slice(1);
      expanded.push(`${attrTokenSelector(attribute, `@${cleanName}`)}${suffix}`);
      expanded.push(`[data-sf-slot="${cleanName}"]${suffix}`);
      continue;
    }

    if (STANDARD_HTML_TAGS.has(rawName)) {
      expanded.push(`${rawName}${suffix}`);
      expanded.push(`${attrTokenSelector(attribute, `@${rawName}`)}${suffix}`);
      if (['header', 'footer', 'nav', 'main', 'aside', 'figure', 'caption'].includes(rawName)) {
        expanded.push(`[data-sf-slot="${rawName}"]${suffix}`);
      }
    } else {
      expanded.push(`${attrTokenSelector(attribute, `@${rawName}`)}${suffix}`);
      expanded.push(`[data-sf-slot="${rawName}"]${suffix}`);
    }
  }

  return expanded.join(', ');
}

function formatSingleResolvedUtility(
  attribute: string,
  baseSel: string,
  rawToken: string,
  util: ReturnType<typeof resolveUtilityToken> & object,
  outerIndent: string = ''
): string {
  const pseudoSel = util.pseudoSuffix ? appendSelectorSuffix(baseSel, util.pseudoSuffix) : baseSel;
  let fullSel =
    util.themeScope === 'dark'
      ? prefixSelectorBranches(pseudoSel, ':where([data-theme="dark"], .dark) ')
      : util.themeScope === 'light'
        ? prefixSelectorBranches(pseudoSel, ':where([data-theme="light"], .light) ')
        : pseudoSel;

  if (util.groupState) {
    fullSel = prefixSelectorBranches(fullSel, `:where([${attribute}~="group"]${util.groupState}) `);
  }
  if (util.peerState) {
    fullSel = prefixSelectorBranches(fullSel, `:where([${attribute}~="peer"]${util.peerState}) ~ `);
  }

  const wrapperQuery = util.containerQuery
    ? `@container ${util.containerQuery}`
    : util.mediaQuery
      ? `@media ${util.mediaQuery}`
      : null;

  const indent = wrapperQuery ? `${outerIndent}  ` : outerIndent;
  const blocks: string[] = [];

  if (
    rawToken === 'middle' &&
    !util.pseudoSuffix &&
    !util.groupState &&
    !util.peerState &&
    !util.themeScope
  ) {
    blocks.push(`${indent}:where(${baseSel}) {\n${indent}  display: flex;\n${indent}}`);
  }

  if (
    (util.pseudoSuffix || util.groupState || util.peerState) &&
    (rawToken.endsWith(':lift') || rawToken.endsWith(':press'))
  ) {
    blocks.push(
      `${indent}:where(${baseSel}) {\n${indent}  transition: transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out);\n${indent}}`
    );
  }

  if (util.declarations.length > 0) {
    const lines = util.declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${fullSel} {\n${lines}\n${indent}}`);
  }

  if (util.extraHoverDeclarations) {
    const lines = util.extraHoverDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${appendSelectorSuffix(fullSel, ':hover')} {\n${lines}\n${indent}}`);
  }

  if (util.extraActiveDeclarations) {
    const lines = util.extraActiveDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${appendSelectorSuffix(fullSel, ':active')} {\n${lines}\n${indent}}`);
  }

  if (util.extraSelectorRules) {
    for (const sub of util.extraSelectorRules) {
      const lines = sub.declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
      blocks.push(`${indent}${appendSelectorSuffix(fullSel, sub.suffix)} {\n${lines}\n${indent}}`);
    }
  }

  const combined = blocks.join('\n');
  return wrapperQuery ? `${outerIndent}${wrapperQuery} {\n${combined}\n${outerIndent}}` : combined;
}

type EmittedUtilityRule = {
  layer: 'utilities' | 'states' | 'overrides';
  css: string;
  keyframeName?: string;
  keyframeNames?: string[];
};

const UTILITY_RULE_CACHE = new Map<string, EmittedUtilityRule | null>();
const MAX_UTILITY_CACHE_SIZE = 2048;

function emitUtilityRuleUncached(attribute: string, rawToken: string): EmittedUtilityRule | null {
  if (rawToken === 'group' || rawToken === 'peer') return null;

  // Support grouped modifier tokens directly in HTML attributes, e.g. `hover:(lift ring:accent)` or `@md:(row between pad:8)`
  if (isGroupedModifierToken(rawToken)) {
    const subTokens = expandGroupedTokens(rawToken);
    if (subTokens.length === 0) return null;

    const baseSel = attrTokenSelector(attribute, rawToken);
    const cssChunks: string[] = [];
    const keyframes: string[] = [];
    let layerRank = 0; // 0 = utilities, 1 = states, 2 = overrides

    for (const subTok of subTokens) {
      const subUtil = resolveUtilityToken(subTok);
      if (!subUtil) continue;
      cssChunks.push(formatSingleResolvedUtility(attribute, baseSel, subTok, subUtil));
      if (subUtil.keyframeName && !keyframes.includes(subUtil.keyframeName)) {
        keyframes.push(subUtil.keyframeName);
      }
      if (subUtil.layer === 'overrides') layerRank = 2;
      else if (subUtil.layer === 'states' && layerRank < 1) layerRank = 1;
    }

    if (cssChunks.length === 0) return null;
    const layer = layerRank === 2 ? 'overrides' : layerRank === 1 ? 'states' : 'utilities';
    return {
      layer,
      css: cssChunks.join('\n'),
      keyframeName: keyframes[0],
      keyframeNames: keyframes.length > 0 ? keyframes : undefined,
    };
  }

  const util = resolveUtilityToken(rawToken);
  if (!util) return null;

  const baseSel = attrTokenSelector(attribute, rawToken);
  const css = formatSingleResolvedUtility(attribute, baseSel, rawToken, util);

  return {
    layer: util.layer,
    css,
    keyframeName: util.keyframeName,
    keyframeNames: util.keyframeName ? [util.keyframeName] : undefined,
  };
}

function emitUtilityRule(attribute: string, rawToken: string): EmittedUtilityRule | null {
  const cacheable =
    attribute === 'data-sf' && !rawToken.startsWith('$') && !rawToken.startsWith('--');
  if (cacheable && UTILITY_RULE_CACHE.has(rawToken)) {
    return UTILITY_RULE_CACHE.get(rawToken)!;
  }
  const computed = emitUtilityRuleUncached(attribute, rawToken);
  if (cacheable) {
    if (UTILITY_RULE_CACHE.size >= MAX_UTILITY_CACHE_SIZE) {
      UTILITY_RULE_CACHE.clear();
    }
    UTILITY_RULE_CACHE.set(rawToken, computed);
  }
  return computed;
}

function wrapLayer(layerName: string, content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return '';
  const indented = trimmed.replace(/^(?=.)/gm, '  ');
  return `@layer ${layerName} {\n${indented}\n}`;
}

function evaluateRawCssBody(
  body: string,
  knownTokens: ReadonlySet<string>,
  diagnostics: StarfallDiagnostic[],
  indent: string = '  '
): string {
  const items = splitBlockItems(body, 1);
  const lines: string[] = [];
  for (const item of items) {
    if (item.type === 'statement') {
      const colonIdx = item.header.indexOf(':');
      if (colonIdx > 0 && (item.header.includes('$') || item.header.includes('|'))) {
        const prop = item.header.slice(0, colonIdx).trim();
        const rawVal = item.header.slice(colonIdx + 1).trim();
        const evaluated = evaluateValueExpression(
          rawVal,
          {},
          (msg, detail) =>
            diagnostics.push({
              level: 'warning',
              code: detail?.code,
              token: detail?.token,
              suggestion: detail?.suggestion,
              message: msg,
            }),
          new Set(),
          knownTokens
        );
        lines.push(`${indent}${prop}: ${evaluated};`);
      } else {
        lines.push(`${indent}${item.header};`);
      }
    } else {
      const inner = evaluateRawCssBody(
        item.body ?? '',
        knownTokens,
        diagnostics,
        `${indent}  `
      );
      lines.push(`${indent}${item.header} {\n${inner}\n${indent}}`);
    }
  }
  return lines.join('\n');
}

function evaluateRawCssChunk(
  chunk: string,
  knownTokens: ReadonlySet<string>,
  diagnostics: StarfallDiagnostic[]
): string {
  if (!chunk.includes('$') && !chunk.includes('|')) {
    return chunk;
  }
  const top = splitBlockItems(chunk, 1);
  if (top.length !== 1 || top[0].type !== 'block') {
    return chunk;
  }
  const inner = evaluateRawCssBody(top[0].body ?? '', knownTokens, diagnostics, '  ');
  return `${top[0].header} {\n${inner}\n}`;
}

/**
 * Compiles Starfall `.sf` / `.sf.css` source code and optional markup content/tokens
 * into standard, `@layer`-structured CSS.
 */
export function compileStarfall(
  starfallSource: string | string[] = '',
  options: CompileOptions = {}
): CompileResult {
  const attribute = options.attribute ?? 'data-sf';
  const includeReset = options.includeReset ?? true;
  const includeTheme = options.includeTheme ?? true;

  const ast = parseStarfall(starfallSource, { imports: options.imports, file: options.file });
  const diagnostics: StarfallDiagnostic[] = [...ast.diagnostics];

  // Gather candidate markup tokens
  const candidateTokens = new Set<string>();
  if (options.tokens) {
    for (const tok of options.tokens) {
      if (tok && tok !== '|') candidateTokens.add(tok.trim());
    }
  }
  if (options.content) {
    for (const markup of options.content) {
      const extracted = extractTokensFromContent(markup, attribute);
      for (const tok of extracted) {
        candidateTokens.add(tok);
      }
    }
  }

  // Build baseline set of known theme tokens + inline $var tokens for `$token` typo diagnostics
  const baseKnownTokens = new Set<string>([
    ...Object.keys(DEFAULT_THEME_LIGHT),
    ...Object.keys(DEFAULT_THEME_DARK),
  ]);
  for (const themeBlk of ast.themes) {
    for (const k of Object.keys(themeBlk.tokens)) {
      baseKnownTokens.add(k);
    }
  }
  for (const k of Object.keys(options.themeOverrides?.default ?? {})) {
    baseKnownTokens.add(k);
  }
  for (const k of Object.keys(options.themeOverrides?.dark ?? {})) {
    baseKnownTokens.add(k);
  }
  for (const tok of candidateTokens) {
    if (tok.startsWith('$')) {
      const colonIdx = tok.indexOf(':');
      if (colonIdx > 1) {
        baseKnownTokens.add(tok.slice(1, colonIdx));
      }
    }
  }

  // Resolve templates, variants, states, and donut-scoped slots
  const resolvedCache = new Map<string, ResolvedTemplate>();
  const usedKeyframes = new Set<string>();
  const templateChunks: string[] = [];
  const slotChunks: string[] = [];
  const variantChunks: string[] = [];

  const emitResolvedTemplateForSelector = (
    resolved: ResolvedTemplate,
    baseSelector: string,
    paramOverrides?: ParamScope,
    varOverrides?: Record<string, string>
  ) => {
    const effectiveParams = paramOverrides
      ? { ...resolved.params, ...paramOverrides }
      : resolved.params;
    const effectiveVars = varOverrides
      ? { ...resolved.vars, ...varOverrides }
      : resolved.vars;

    const tplNode = ast.templates[resolved.name];
    const tplLoc = tplNode ? getAstLocation(tplNode) : undefined;
    const templateKnownTokens = new Set<string>([
      ...baseKnownTokens,
      ...Object.keys(effectiveVars),
      ...Object.keys(effectiveParams),
    ]);

    const varDecls = Object.entries(effectiveVars)
      .filter(([, v]) => v.trim().length > 0)
      .map(([k, v]) => {
        const cssVar = tokenToCssVarName(k);
        return `${cssVar}: ${evaluateValueExpression(
          v,
          effectiveParams,
          (msg, detail) =>
            diagnostics.push({
              level: 'warning',
              code: detail?.code,
              token: detail?.token,
              suggestion: detail?.suggestion,
              ...(tplLoc ?? {}),
              message: msg,
            }),
          new Set(),
          templateKnownTokens
        )};`;
      });

    // Splice zero-JS `@default` variant rules into sf.templates / sf.slots so explicit `@variant` tokens in sf.variants override them cleanly
    const defaultVariantNodes = resolved.defaults
      .map((defTok) => {
        const colonIdx = defTok.indexOf(':');
        if (colonIdx > 0) {
          const g = defTok.slice(0, colonIdx).trim();
          const n = defTok.slice(colonIdx + 1).trim();
          return resolved.variants.find((v) => v.group === g && v.name === n);
        }
        return resolved.variants.find((v) => v.name === defTok);
      })
      .filter((v): v is VariantNode => Boolean(v));

    const effectiveStatements =
      defaultVariantNodes.length > 0
        ? [
            ...resolved.statements,
            ...defaultVariantNodes.flatMap((v) => v.statements),
          ]
        : resolved.statements;

    let effectiveSlots = resolved.slots;
    for (const dv of defaultVariantNodes) {
      if (dv.slots && dv.slots.length > 0) {
        effectiveSlots = mergeSlotLists(effectiveSlots, dv.slots);
      }
    }

    const baseRules = emitStatementsForSelector(
      baseSelector,
      effectiveStatements,
      effectiveParams,
      ast,
      diagnostics,
      usedKeyframes,
      '',
      varDecls,
      attribute,
      new Set(),
      templateKnownTokens
    );
    templateChunks.push(...baseRules);

    const emitDonutScopedSlots = (
      scopeRootSelector: string,
      slots: SlotNode[] | undefined
    ): string | null => {
      if (!slots || slots.length === 0) return null;
      const blocks: string[] = [];
      for (const slot of slots) {
        const slotSel = expandSlotSelector(slot.target, attribute);
        blocks.push(
          ...emitStatementsForSelector(
            slotSel,
            flattenSlotStatements(slot),
            effectiveParams,
            ast,
            diagnostics,
            usedKeyframes,
            '  ',
            [],
            attribute,
            new Set(),
            templateKnownTokens
          )
        );
      }
      return blocks.length > 0
        ? `@scope (${scopeRootSelector}) to (${baseSelector}) {\n${blocks.join('\n')}\n}`
        : null;
    };

    const buildVariantAtom = (part: string, group?: string): string => {
      const colonIdx = part.indexOf(':');
      if (colonIdx > 0) {
        const g = part.slice(0, colonIdx).trim();
        const n = part.slice(colonIdx + 1).trim();
        return `:is(${attrTokenSelector(attribute, n)}, ${attrTokenSelector(attribute, `${g}:${n}`)})`;
      }
      const vShort = attrTokenSelector(attribute, part);
      return group
        ? `:is(${vShort}, ${attrTokenSelector(attribute, `${group}:${part}`)})`
        : vShort;
    };

    for (const st of resolved.states) {
      const stateSelector = `${baseSelector}${resolveStateSelector(st.name) ?? `:${st.name}`}`;
      const stRules = emitStatementsForSelector(
        stateSelector,
        st.statements,
        effectiveParams,
        ast,
        diagnostics,
        usedKeyframes,
        '',
        [],
        attribute,
        new Set(),
        templateKnownTokens
      );
      templateChunks.push(...stRules);

      const scopedStateSlots = emitDonutScopedSlots(stateSelector, st.slots);
      if (scopedStateSlots) variantChunks.push(scopedStateSlots);
    }

    const scopedBaseSlots = emitDonutScopedSlots(baseSelector, effectiveSlots);
    if (scopedBaseSlots) slotChunks.push(scopedBaseSlots);

    for (const variant of resolved.variants) {
      const variantSuffix = variant.name.includes('+')
        ? variant.name
            .split('+')
            .map((p) => buildVariantAtom(p.trim()))
            .join('')
        : buildVariantAtom(variant.name, variant.group);
      const variantSelector = `${baseSelector}${variantSuffix}`;

      const varRules = emitStatementsForSelector(
        variantSelector,
        variant.statements,
        effectiveParams,
        ast,
        diagnostics,
        usedKeyframes,
        '',
        [],
        attribute,
        new Set(),
        templateKnownTokens
      );
      variantChunks.push(...varRules);

      const scopedVariantSlots = emitDonutScopedSlots(variantSelector, variant.slots);
      if (scopedVariantSlots) variantChunks.push(scopedVariantSlots);
    }
  };

  const hasContentFilter =
    Boolean(options.content || options.tokens) && options.treeShakeStdlib !== false;

  const emittedTemplateNames: string[] = [];
  for (const tplName of ast.templateOrder) {
    const tplNode = ast.templates[tplName];
    if (hasContentFilter && tplNode?.isStdlib && !candidateTokens.has(tplName)) {
      continue;
    }

    const resolved = resolveTemplateGraph(
      tplName,
      ast,
      resolvedCache,
      new Set(),
      diagnostics
    );
    if (!resolved) continue;

    emittedTemplateNames.push(tplName);
    emitResolvedTemplateForSelector(resolved, attrTokenSelector(attribute, resolved.name));
  }

  // Resolve inline utility, state, override, and parameterized template-call tokens (e.g. `card(pad:8)`)
  const utilityChunks: string[] = [];
  const stateChunks: string[] = [];
  const overrideChunks: string[] = [];
  const matchedUtilities: string[] = [];

  for (const tok of candidateTokens) {
    // Check for inline parameterized template call: `card(8)` or `card(pad: 8, radius: 2xl)`
    const callMatch = tok.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)\(([\s\S]*)\)$/);
    if (callMatch && ast.templates[callMatch[1]]) {
      const baseTpl = resolveTemplateGraph(
        callMatch[1],
        ast,
        resolvedCache,
        new Set(),
        diagnostics
      );
      if (!baseTpl) continue;
      const rawArgs = splitTopLevel(callMatch[2], ',').filter(Boolean);
      const paramMap = new Map<string, string>();
      const varMap = new Map<string, string>();

      rawArgs.forEach((arg, idx) => {
        const trimmedArg = arg.trim();
        const kv = trimmedArg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_.-]*)[ \t]*(?::|=)[ \t]*(\S[\s\S]*)$/);
        if (kv) {
          const key = kv[1].replace(/^\$/, '').trim();
          if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
          const val = kv[2].trim();
          if (key in baseTpl.vars && !(key in baseTpl.params)) {
            varMap.set(key, val);
          } else {
            paramMap.set(key, val);
            if (key in baseTpl.vars) varMap.set(key, val);
          }
        } else if (baseTpl.paramOrder[idx]) {
          const paramKey = baseTpl.paramOrder[idx];
          if (paramKey !== '__proto__' && paramKey !== 'constructor' && paramKey !== 'prototype') {
            paramMap.set(paramKey, trimmedArg);
          }
        }
      });

      const paramOverrides: ParamScope = Object.fromEntries(paramMap);
      const varOverrides: Record<string, string> = Object.fromEntries(varMap);

      emitResolvedTemplateForSelector(
        baseTpl,
        attrTokenSelector(attribute, tok),
        paramOverrides,
        varOverrides
      );
      continue;
    }

    const emitted = emitUtilityRule(attribute, tok);
    if (!emitted) continue;
    matchedUtilities.push(tok);
    for (const kf of emitted.keyframeNames ?? (emitted.keyframeName ? [emitted.keyframeName] : [])) {
      usedKeyframes.add(kf);
    }
    if (emitted.layer === 'utilities') {
      utilityChunks.push(emitted.css);
    } else if (emitted.layer === 'states') {
      stateChunks.push(emitted.css);
    } else {
      overrideChunks.push(emitted.css);
    }
  }

  // Emit explicit layer-safe raw CSS blocks (`@layer sf.<tier> { ... }` / `@raw(<tier>) { ... }`)
  const extraLayerChunks: Record<StarfallLayerTier, string[]> = {
    reset: [],
    tokens: [],
    templates: [],
    slots: [],
    variants: [],
    utilities: [],
    states: [],
    overrides: [],
  };
  for (const layeredBlk of ast.layeredCss) {
    const emittedLayered = emitStatementsForSelector(
      '',
      layeredBlk.statements,
      {},
      ast,
      diagnostics,
      usedKeyframes,
      '',
      [],
      attribute,
      new Set(),
      baseKnownTokens
    );
    extraLayerChunks[layeredBlk.layer].push(...emittedLayered);
  }

  const keyframeChunks: string[] = [];
  for (const kf of usedKeyframes) {
    if (KEYFRAME_DEFINITIONS[kf]) {
      keyframeChunks.push(KEYFRAME_DEFINITIONS[kf]);
    }
  }

  const joinWithExtra = (base: string, extras: string[]): string =>
    [base, ...extras].filter(Boolean).join('\n\n');

  const layers: CompiledLayers = {
    reset: joinWithExtra(includeReset ? buildResetCss() : '', extraLayerChunks.reset),
    tokens: joinWithExtra(
      includeTheme ? buildThemeTokensCss(ast, options) : '',
      extraLayerChunks.tokens
    ),
    templates: joinWithExtra(templateChunks.join('\n\n'), extraLayerChunks.templates),
    slots: joinWithExtra(slotChunks.join('\n\n'), extraLayerChunks.slots),
    variants: joinWithExtra(variantChunks.join('\n\n'), extraLayerChunks.variants),
    utilities: joinWithExtra(utilityChunks.join('\n\n'), extraLayerChunks.utilities),
    states: joinWithExtra(stateChunks.join('\n\n'), extraLayerChunks.states),
    overrides: joinWithExtra(overrideChunks.join('\n\n'), extraLayerChunks.overrides),
  };

  const layerOrderHeader =
    '@layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;';

  const rawImports: string[] = [];
  const trailingRawCss: string[] = [];
  for (const chunk of ast.rawCss) {
    if (/^\s*@import\b/i.test(chunk)) {
      rawImports.push(chunk);
    } else {
      trailingRawCss.push(evaluateRawCssChunk(chunk, baseKnownTokens, diagnostics));
    }
  }

  if (options.onDiagnostic) {
    for (const d of diagnostics) {
      options.onDiagnostic(d);
    }
  }

  const sections = [
    ...rawImports,
    layerOrderHeader,
    wrapLayer('sf.reset', layers.reset),
    wrapLayer('sf.tokens', layers.tokens),
    wrapLayer('sf.templates', layers.templates),
    wrapLayer('sf.slots', layers.slots),
    wrapLayer('sf.variants', layers.variants),
    wrapLayer('sf.utilities', layers.utilities),
    wrapLayer('sf.states', layers.states),
    wrapLayer('sf.overrides', layers.overrides),
    ...keyframeChunks,
    ...trailingRawCss,
  ].filter(Boolean);

  return {
    css: sections.join('\n\n'),
    layers,
    templates: [...ast.templateOrder],
    emittedTemplates: emittedTemplateNames,
    matchedUtilities,
    diagnostics,
  };
}

export { emitUtilityRule };

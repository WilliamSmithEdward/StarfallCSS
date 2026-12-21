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
import { getAstLocation, parseStarfall, splitBlockItems, type AstLocation } from './parser.js';
import {
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
  deriveAccessibleBrandTokens,
  isUnsafeKey,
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
    const hasPrimary = Object.hasOwn(incoming, 'color.primary');
    const derived = deriveAccessibleBrandTokens(
      seed,
      palette['color.surface-2'] ?? palette['color.surface'],
      mode,
      isUniversalBlock || !hasPrimary
    );
    if (!hasPrimary || isUniversalBlock) {
      palette['color.primary'] = derived.primary;
    }
    if (!Object.hasOwn(incoming, 'color.brand')) {
      palette['color.brand'] = derived.brand;
    }
    if (!Object.hasOwn(incoming, 'color.on-brand')) {
      palette['color.on-brand'] = derived.onBrand;
    }
  }
}

export function resolveThemePalettes(
  ast: StarfallAST,
  options: Pick<CompileOptions, 'themeOverrides'> = {}
): { light: Record<string, string>; dark: Record<string, string> } {
  const light: Record<string, string> = { ...DEFAULT_THEME_LIGHT };
  const dark: Record<string, string> = { ...DEFAULT_THEME_DARK };

  for (const block of ast.themes) {
    if (block.mode === 'dark') {
      applyThemeTokensToPalette(dark, block.tokens, 'dark', false);
    } else if (block.mode === 'light') {
      applyThemeTokensToPalette(light, block.tokens, 'light', false);
    } else {
      const definesExplicitSurface = Object.keys(block.tokens).some((k) =>
        SURFACE_ONLY_TOKENS.has(k)
      );
      applyThemeTokensToPalette(light, block.tokens, 'light', !definesExplicitSurface);
      if (!definesExplicitSurface) {
        applyThemeTokensToPalette(dark, block.tokens, 'dark', true);
      }
    }
  }

  if (options.themeOverrides?.default) {
    applyThemeTokensToPalette(light, options.themeOverrides.default, 'light', false);
  }
  if (options.themeOverrides?.dark) {
    applyThemeTokensToPalette(dark, options.themeOverrides.dark, 'dark', false);
  }

  return { light, dark };
}

function buildThemeTokensCss(ast: StarfallAST, options: CompileOptions): string {
  const { light: lightTokens, dark: darkTokens } = resolveThemePalettes(ast, options);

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

function cloneSlotBlocks(
  order?: string[],
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>
): {
  blockOrder?: string[];
  blocks?: Record<string, { name: string; statements: RuleStatement[] }>;
} {
  if (!order || order.length === 0 || !blocks) return {};
  const nextOrder = [...order];
  const nextMap = new Map<string, { name: string; statements: RuleStatement[] }>();
  for (const bName of nextOrder) {
    if (!Object.hasOwn(blocks, bName)) continue;
    const blk = blocks[bName];
    nextMap.set(bName, {
      name: blk.name,
      statements: blk.statements.filter((s) => s.kind !== 'parent'),
    });
  }
  return { blockOrder: nextOrder, blocks: Object.fromEntries(nextMap) };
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

function flattenSlotStatements(slot: SlotNode): RuleStatement[] {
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

function validateLeafOverrides(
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

function findMatchingVariant(token: string, list: VariantNode[]): VariantNode | undefined {
  const colonIdx = token.indexOf(':');
  if (colonIdx > 0) {
    const g = token.slice(0, colonIdx).trim();
    const n = token.slice(colonIdx + 1).trim();
    return list.find((v) => v.group === g && v.name === n);
  }
  return list.find((v) => v.name === token);
}

function mergeTemplateDefaults(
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

function mergeVariantLists(target: VariantNode[], incomingVariants: VariantNode[]): void {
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

function mergeStateLists(target: StateNode[], incomingStates: StateNode[]): void {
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

function collectTemplateChain(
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
  }

  const orderedBlockStatements: RuleStatement[] = [];
  for (const bName of blockOrder) {
    orderedBlockStatements.push(...(resolvedBlocks.get(bName) ?? []));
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
    if (isUnsafeKey(p.name)) continue;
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
      if (isUnsafeKey(key)) return;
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
      if (isUnsafeKey(paramName)) {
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

function makeValueDiagHandler(
  diagnostics: StarfallDiagnostic[],
  loc?: AstLocation
): (msg: string, detail?: ValueDiagnostic) => void {
  return (msg, detail) => {
    diagnostics.push({
      level: 'warning',
      code: detail?.code,
      token: detail?.token,
      suggestion: detail?.suggestion,
      ...(loc ?? {}),
      message: msg,
    });
  };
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
        makeValueDiagHandler(diagnostics, stmtLoc),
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
          subRules.push(...formatExtraUtilityRules(effectiveSel, util, indent));
        } else {
          const formatted = formatSingleResolvedUtility(attribute, effectiveSel, tok, util, indent);
          if (formatted) subRules.push(formatted);
        }
      }
      continue;
    }

    if (stmt.kind === 'include') {
      const macro = Object.hasOwn(ast.macros, stmt.name) ? ast.macros[stmt.name] : undefined;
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
        makeValueDiagHandler(diagnostics, stmtLoc)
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

const SEMANTIC_SLOT_ATTR_TAGS = new Set([
  'header',
  'footer',
  'nav',
  'main',
  'aside',
  'figure',
  'caption',
]);

const PARAM_TEMPLATE_CALL_RE = /^([a-zA-Z_][a-zA-Z0-9_-]*)\(([\s\S]*)\)$/;

function parseTemplateCallOverrides(
  rawArgsStr: string,
  baseTpl: ResolvedTemplate
): { paramOverrides: Record<string, string>; varOverrides: Record<string, string> } {
  const rawArgs = splitTopLevel(rawArgsStr, ',').filter(Boolean);
  const paramMap = new Map<string, string>();
  const varMap = new Map<string, string>();

  rawArgs.forEach((arg, idx) => {
    const trimmedArg = arg.trim();
    const kv = trimmedArg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_.-]*)[ \t]*(?::|=)[ \t]*(\S[\s\S]*)$/);
    if (kv) {
      const key = kv[1].replace(/^\$/, '').trim();
      if (isUnsafeKey(key)) return;
      const val = kv[2].trim();
      const hasVar = Object.hasOwn(baseTpl.vars, key);
      if (hasVar && !Object.hasOwn(baseTpl.params, key)) {
        varMap.set(key, val);
      } else {
        paramMap.set(key, val);
        if (hasVar) varMap.set(key, val);
      }
    } else if (baseTpl.paramOrder[idx]) {
      const paramKey = baseTpl.paramOrder[idx];
      if (!isUnsafeKey(paramKey)) {
        paramMap.set(paramKey, trimmedArg);
      }
    }
  });

  return {
    paramOverrides: Object.fromEntries(paramMap),
    varOverrides: Object.fromEntries(varMap),
  };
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
      if (SEMANTIC_SLOT_ATTR_TAGS.has(rawName)) {
        expanded.push(`[data-sf-slot="${rawName}"]${suffix}`);
      }
    } else {
      expanded.push(`${attrTokenSelector(attribute, `@${rawName}`)}${suffix}`);
      expanded.push(`[data-sf-slot="${rawName}"]${suffix}`);
    }
  }

  return expanded.join(', ');
}

function formatExtraUtilityRules(
  baseSel: string,
  util: Pick<
    ReturnType<typeof resolveUtilityToken> & object,
    'extraHoverDeclarations' | 'extraActiveDeclarations' | 'extraSelectorRules'
  >,
  indent: string
): string[] {
  const blocks: string[] = [];
  const pushRule = (suffix: string, declarations: Array<[string, string]>) => {
    const lines = declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${appendSelectorSuffix(baseSel, suffix)} {\n${lines}\n${indent}}`);
  };
  if (util.extraHoverDeclarations) pushRule(':hover', util.extraHoverDeclarations);
  if (util.extraActiveDeclarations) pushRule(':active', util.extraActiveDeclarations);
  if (util.extraSelectorRules) {
    for (const sub of util.extraSelectorRules) {
      pushRule(sub.suffix, sub.declarations);
    }
  }
  return blocks;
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

  const wrappers: string[] = [];
  if (util.mediaQuery) wrappers.push(`@media ${util.mediaQuery}`);
  if (util.containerQuery) wrappers.push(`@container ${util.containerQuery}`);

  const indent = `${outerIndent}${'  '.repeat(wrappers.length)}`;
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

  blocks.push(...formatExtraUtilityRules(fullSel, util, indent));

  let combined = blocks.join('\n');
  for (let i = wrappers.length - 1; i >= 0; i--) {
    const wrapIndent = `${outerIndent}${'  '.repeat(i)}`;
    combined = `${wrapIndent}${wrappers[i]} {\n${combined}\n${wrapIndent}}`;
  }
  return combined;
}

type EmittedUtilityRule = {
  layer: 'utilities' | 'states' | 'overrides';
  css: string;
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
          makeValueDiagHandler(diagnostics),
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

function collectBaseKnownTokens(
  ast: StarfallAST,
  options: CompileOptions,
  candidateTokens: ReadonlySet<string>
): Set<string> {
  const known = new Set<string>([
    ...Object.keys(DEFAULT_THEME_LIGHT),
    ...Object.keys(DEFAULT_THEME_DARK),
  ]);
  for (const themeBlk of ast.themes) {
    for (const k of Object.keys(themeBlk.tokens)) {
      known.add(k);
    }
  }
  for (const k of Object.keys(options.themeOverrides?.default ?? {})) {
    known.add(k);
  }
  for (const k of Object.keys(options.themeOverrides?.dark ?? {})) {
    known.add(k);
  }
  for (const tok of candidateTokens) {
    if (tok.startsWith('$')) {
      const colonIdx = tok.indexOf(':');
      if (colonIdx > 1) {
        known.add(tok.slice(1, colonIdx));
      }
    }
  }
  return known;
}

interface TemplateEmissionContext {
  ast: StarfallAST;
  attribute: string;
  baseKnownTokens: ReadonlySet<string>;
  diagnostics: StarfallDiagnostic[];
  usedKeyframes: Set<string>;
  templateChunks: string[];
  slotChunks: string[];
  variantChunks: string[];
}

function emitTemplateRules(
  ctx: TemplateEmissionContext,
  resolved: ResolvedTemplate,
  baseSelector: string,
  paramOverrides?: ParamScope,
  varOverrides?: Record<string, string>
): void {
  const {
    ast,
    attribute,
    baseKnownTokens,
    diagnostics,
    usedKeyframes,
    templateChunks,
    slotChunks,
    variantChunks,
  } = ctx;

  const effectiveParams = paramOverrides
    ? { ...resolved.params, ...paramOverrides }
    : resolved.params;
  const effectiveVars = varOverrides
    ? { ...resolved.vars, ...varOverrides }
    : resolved.vars;

  const tplNode = Object.hasOwn(ast.templates, resolved.name)
    ? ast.templates[resolved.name]
    : undefined;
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
        makeValueDiagHandler(diagnostics, tplLoc),
        new Set(),
        templateKnownTokens
      )};`;
    });

  // Splice zero-JS `@default` variant rules into sf.templates / sf.slots so explicit `@variant` tokens in sf.variants override them cleanly
  const defaultVariantNodes = resolved.defaults
    .map((defTok) => findMatchingVariant(defTok, resolved.variants))
    .filter((v): v is VariantNode => Boolean(v));

  const effectiveStatements =
    defaultVariantNodes.length > 0
      ? [...resolved.statements, ...defaultVariantNodes.flatMap((v) => v.statements)]
      : resolved.statements;

  let effectiveSlots = resolved.slots;
  for (const dv of defaultVariantNodes) {
    if (dv.slots && dv.slots.length > 0) {
      effectiveSlots = mergeSlotLists(effectiveSlots, dv.slots);
    }
  }

  templateChunks.push(
    ...emitStatementsForSelector(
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
    )
  );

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
    templateChunks.push(
      ...emitStatementsForSelector(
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
      )
    );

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

    variantChunks.push(
      ...emitStatementsForSelector(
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
      )
    );

    const scopedVariantSlots = emitDonutScopedSlots(variantSelector, variant.slots);
    if (scopedVariantSlots) variantChunks.push(scopedVariantSlots);
  }
}

/**
 * Compiles a pre-parsed Starfall AST and optional markup content/tokens into `@layer`-structured CSS.
 */
export function compileStarfallAst(
  ast: StarfallAST,
  options: CompileOptions = {}
): CompileResult {
  const attribute = options.attribute ?? 'data-sf';
  const includeReset = options.includeReset ?? true;
  const includeTheme = options.includeTheme ?? true;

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

  const baseKnownTokens = collectBaseKnownTokens(ast, options, candidateTokens);

  // Resolve templates, variants, states, and donut-scoped slots
  const resolvedCache = new Map<string, ResolvedTemplate>();
  const usedKeyframes = new Set<string>();
  const templateChunks: string[] = [];
  const slotChunks: string[] = [];
  const variantChunks: string[] = [];
  const emissionCtx: TemplateEmissionContext = {
    ast,
    attribute,
    baseKnownTokens,
    diagnostics,
    usedKeyframes,
    templateChunks,
    slotChunks,
    variantChunks,
  };

  const onlyTemplateSet = options.onlyTemplates ? new Set(options.onlyTemplates) : null;
  const hasContentFilter =
    Boolean(options.content || options.tokens) && options.treeShakeStdlib !== false;

  const emittedTemplateNames: string[] = [];
  for (const tplName of ast.templateOrder) {
    if (onlyTemplateSet && !onlyTemplateSet.has(tplName)) {
      continue;
    }
    const tplNode = Object.hasOwn(ast.templates, tplName) ? ast.templates[tplName] : undefined;
    if (!onlyTemplateSet && hasContentFilter && tplNode?.isStdlib && !candidateTokens.has(tplName)) {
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
    emitTemplateRules(emissionCtx, resolved, attrTokenSelector(attribute, resolved.name));
  }

  // Resolve inline utility, state, override, and parameterized template-call tokens (e.g. `card(pad:8)`)
  const utilityChunks: string[] = [];
  const stateChunks: string[] = [];
  const overrideChunks: string[] = [];
  const matchedUtilities: string[] = [];

  for (const tok of candidateTokens) {
    // Check for inline parameterized template call: `card(8)` or `card(pad: 8, radius: 2xl)`
    const callMatch = PARAM_TEMPLATE_CALL_RE.exec(tok);
    if (callMatch && Object.hasOwn(ast.templates, callMatch[1])) {
      if (onlyTemplateSet && !onlyTemplateSet.has(callMatch[1])) {
        continue;
      }
      const baseTpl = resolveTemplateGraph(
        callMatch[1],
        ast,
        resolvedCache,
        new Set(),
        diagnostics
      );
      if (!baseTpl) continue;
      const { paramOverrides, varOverrides } = parseTemplateCallOverrides(callMatch[2], baseTpl);
      emitTemplateRules(
        emissionCtx,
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
    for (const kf of emitted.keyframeNames ?? []) {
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
    if (Object.hasOwn(KEYFRAME_DEFINITIONS, kf)) {
      keyframeChunks.push(KEYFRAME_DEFINITIONS[kf]);
    }
  }

  const joinWithExtra = (base: string, extras: string[]): string =>
    [base, ...extras].filter(Boolean).join('\n\n');

  const layers: CompiledLayers = {
    reset: joinWithExtra(includeReset ? RESET_CSS : '', extraLayerChunks.reset),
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

/**
 * Compiles Starfall `.sf` / `.sf.css` source code and optional markup content/tokens
 * into standard, `@layer`-structured CSS.
 */
export function compileStarfall(
  starfallSource: string | string[] = '',
  options: CompileOptions = {}
): CompileResult {
  const ast = parseStarfall(starfallSource, { imports: options.imports, file: options.file });
  return compileStarfallAst(ast, options);
}

export { emitUtilityRule };

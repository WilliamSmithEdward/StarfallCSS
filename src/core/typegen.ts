import {
  classifyThemePaletteMode,
  compileStarfallAst,
  evaluateTokenColorExpr,
  resolveThemePalettes,
} from './compiler.js';
import { expandGroupedTokens, tokenizeAttributeValue } from './extractor.js';
import { KNOWN_PIPE_FILTERS, splitTopLevel } from './filters.js';
import { parseStarfall } from './parser.js';
import {
  DEFAULT_BREAKPOINTS,
  isUnsafeKey,
  SEMANTIC_Z_TOKENS,
  suggestClosest,
  SYSTEM_COLOR_TOKENS,
  tokenToCssVarName,
} from './theme.js';
import { ensureWcagContrast, parseHexRgb, wcagContrastRatio } from '../helper/sf.js';
import type {
  AbstractMemberDecl,
  InterfaceNode,
  StarfallAST,
  StarfallContrastPair,
  StarfallDiagnostic,
  StarfallDiagnosticCode,
  StarfallImportResolver,
  StarfallLayerTier,
  TemplateNode,
} from './types.js';
import {
  DEFAULT_CONTAINERS,
  KNOWN_UTILITY_EXAMPLES,
  KNOWN_UTILITY_KEYS,
  resolveUtilityToken,
  STATE_PSEUDO_MAP,
  suggestUtilityFix,
} from './utilities.js';

export interface TemplateChildContract {
  target: string;
  kind: 'template' | 'slot';
  required: boolean;
  /** Companion child targets when `kind === 'template'` and the child template declares its own slots/children. */
  children?: string[];
}

export interface TemplateSchemaEntry {
  name: string;
  abstract?: boolean;
  extends?: string;
  implements?: string[];
  abstractMembers?: AbstractMemberDecl[];
  blocks: string[];
  variants: string[];
  states?: string[];
  slots: string[];
  requiredSlots?: string[];
  contains?: string[];
  children?: TemplateChildContract[];
  vars: string[];
  params: string[];
  isStdlib?: boolean;
}

export interface InterfaceSchemaEntry {
  name: string;
  extends?: string[];
  slots: string[];
  optionalSlots?: string[];
  variants: string[];
  states: string[];
  blocks: string[];
  requires?: string[];
  implementors: string[];
}

export interface StarfallProjectSchema {
  templates: TemplateSchemaEntry[];
  abstractTemplates?: string[];
  interfaces?: InterfaceSchemaEntry[];
  macros: Array<{
    name: string;
    params: Array<{ name: string; defaultValue: string }>;
  }>;
  themeTokens: {
    default: Record<string, string>;
    dark: Record<string, string>;
    light: Record<string, string>;
    bridge: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
    darkInherit?: boolean;
  };
  /** Parent -> child slot/template anatomy map for every template declaring `@contains` or `@slot` children. */
  hierarchy: Record<string, TemplateChildContract[]>;
  /** Custom `@keyframes` names declared in the project. */
  keyframes?: string[];
  /** Custom `@property` names declared in the project. */
  properties?: string[];
  /** Built-in plus custom `@theme` `$container.*` query thresholds. */
  containers?: Record<string, string>;
  layers: StarfallLayerTier[];
  modifiers: string[];
  systemColors: Record<string, string>;
}

export interface StarfallTypegenOptions {
  /** HTML attribute name to augment in JSX HTMLAttributes. Defaults to 'data-sf'. */
  attribute?: string;
  /** Emit React/JSX HTMLAttributes module augmentation. Defaults to true. */
  augmentJsx?: boolean;
  /** Optional virtual file map or resolver for `@import "./other.sf.css";`. */
  imports?: StarfallImportResolver;
}

export interface StarfallTypegenResult {
  /** Ready-to-write `.d.ts` TypeScript declaration source. */
  dts: string;
  /** Resolved per-template schema (including inherited variants, slots, blocks, and vars). */
  schema: TemplateSchemaEntry[];
  /** Flat sorted list of suggested autocomplete tokens for IDE / Playground completion. */
  completionItems: Array<{
    token: string;
    kind: 'template' | 'variant' | 'slot' | 'var' | 'utility';
    detail: string;
  }>;
}

function formatUnion(values: string[]): string {
  if (values.length === 0) return 'never';
  return values.map((v) => `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`).join(' | ');
}

function normalizeSlotToken(rawTarget: string): string[] {
  return rawTarget
    .split(',')
    .map((s) => s.trim().match(/^(@?[a-zA-Z][a-zA-Z0-9_-]*)/)?.[1] ?? '')
    .filter(Boolean)
    .map((s) => (s.startsWith('@') ? s : `@${s}`));
}

/**
 * Generates TypeScript `.d.ts` autocomplete declarations and resolved template schemas
 * from a pre-parsed `StarfallAST` (avoids reparsing when compiling and generating types together).
 */
export function generateTypesFromAst(
  ast: StarfallAST,
  options: StarfallTypegenOptions = {}
): StarfallTypegenResult {
  const attribute = options.attribute ?? 'data-sf';
  const augmentJsx = options.augmentJsx ?? true;

  const schemaMap = new Map<string, TemplateSchemaEntry>();
  const visiting = new Set<string>();

  const resolveEntry = (name: string): TemplateSchemaEntry | null => {
    if (schemaMap.has(name)) return schemaMap.get(name)!;
    const node: TemplateNode | undefined = Object.hasOwn(ast.templates, name)
      ? ast.templates[name]
      : undefined;
    if (!node || visiting.has(name)) return null;

    visiting.add(name);

    const blocks = new Set<string>();
    const variants = new Set<string>();
    const states = new Set<string>();
    const slots = new Set<string>();
    const requiredSlots = new Set<string>();
    const implementsSet = new Set<string>(node.implements ?? []);
    const containsMap = new Map<
      string,
      { target: string; kind: 'template' | 'slot'; required: boolean }
    >();
    const vars = new Set<string>();
    const params = new Set<string>();

    const mergeInherited = (parentName: string | undefined) => {
      if (!parentName) return;
      const parentEntry = resolveEntry(parentName);
      if (!parentEntry) return;
      (parentEntry.implements ?? []).forEach((iface) => implementsSet.add(iface));
      parentEntry.blocks.forEach((b) => blocks.add(b));
      parentEntry.variants.forEach((v) => variants.add(v));
      (parentEntry.states ?? []).forEach((st) => states.add(st));
      parentEntry.slots.forEach((s) => slots.add(s));
      (parentEntry.requiredSlots ?? []).forEach((rs) => requiredSlots.add(rs));
      for (const ch of parentEntry.children ?? []) {
        if (parentEntry.contains?.includes(ch.target)) {
          const prev = containsMap.get(ch.target);
          containsMap.set(ch.target, {
            target: ch.target,
            kind: ch.kind,
            required: Boolean(prev?.required || ch.required),
          });
        }
      }
      parentEntry.vars.forEach((vr) => vars.add(vr));
      parentEntry.params.forEach((p) => params.add(p));
    };

    mergeInherited(node.extends);
    for (const trait of node.uses) {
      mergeInherited(trait);
    }

    node.blockOrder.forEach((b) => blocks.add(b));
    node.params.forEach((p) => params.add(p.name));
    Object.keys(node.vars).forEach((vk) => vars.add(`$${vk}`));

    for (const contract of node.contains ?? []) {
      const prev = containsMap.get(contract.target);
      containsMap.set(contract.target, {
        target: contract.target,
        kind: contract.kind,
        required: Boolean(prev?.required || contract.required),
      });
      if (contract.kind === 'slot' && contract.required) {
        requiredSlots.add(contract.target);
      }
    }

    for (const sl of node.slots) {
      const normalizedSlots = normalizeSlotToken(sl.target);
      normalizedSlots.forEach((tok) => {
        slots.add(tok);
        if (sl.required) requiredSlots.add(tok);
      });
      const cleanTarget = sl.target.split(',')[0].trim().replace(/^@/, '');
      for (const sb of sl.blockOrder ?? []) {
        blocks.add(`@${cleanTarget}.${sb}`);
      }
    }

    for (const v of node.variants) {
      if (v.name.includes('+')) {
        variants.add(v.name);
        for (const sub of v.name
          .split('+')
          .map((s) => s.trim())
          .filter(Boolean)) {
          variants.add(sub);
          const colonIdx = sub.indexOf(':');
          if (colonIdx > 0) variants.add(sub.slice(colonIdx + 1).trim());
        }
      } else {
        variants.add(v.name);
        if (v.group) {
          variants.add(`${v.group}:${v.name}`);
        }
      }
      for (const vSlot of v.slots ?? []) {
        normalizeSlotToken(vSlot.target).forEach((tok) => slots.add(tok));
      }
    }

    for (const st of node.states) {
      states.add(st.name);
      for (const sSlot of st.slots ?? []) {
        normalizeSlotToken(sSlot.target).forEach((tok) => slots.add(tok));
      }
    }

    visiting.delete(name);

    const childrenList: TemplateChildContract[] = [];
    const seenChild = new Set<string>();
    for (const c of containsMap.values()) {
      seenChild.add(c.target);
      childrenList.push({ target: c.target, kind: c.kind, required: c.required });
    }
    for (const slTok of slots) {
      if (!seenChild.has(slTok)) {
        seenChild.add(slTok);
        childrenList.push({
          target: slTok,
          kind: 'slot',
          required: requiredSlots.has(slTok),
        });
      }
    }

    const entry: TemplateSchemaEntry = {
      name,
      ...(node.abstract ? { abstract: true } : {}),
      extends: node.extends,
      ...(implementsSet.size > 0 ? { implements: [...implementsSet] } : {}),
      ...(node.abstractMembers && node.abstractMembers.length > 0
        ? { abstractMembers: [...node.abstractMembers] }
        : {}),
      blocks: [...blocks],
      variants: [...variants],
      states: [...states],
      slots: [...slots],
      ...(requiredSlots.size > 0 ? { requiredSlots: [...requiredSlots] } : {}),
      ...(containsMap.size > 0 ? { contains: [...containsMap.keys()] } : {}),
      ...(childrenList.length > 0 ? { children: childrenList } : {}),
      vars: [...vars],
      params: [...params],
      ...(node.isStdlib ? { isStdlib: true } : {}),
    };
    schemaMap.set(name, entry);
    return entry;
  };

  for (const name of ast.templateOrder) {
    resolveEntry(name);
  }

  // Enrich companion template child contracts with one-level nested children preview
  for (const entry of schemaMap.values()) {
    if (!entry.children) continue;
    for (const child of entry.children) {
      if (child.kind === 'template') {
        const childEntry = schemaMap.get(child.target);
        if (childEntry?.children && childEntry.children.length > 0) {
          child.children = childEntry.children.map((sub) => sub.target);
        }
      }
    }
  }

  const schema = [...schemaMap.values()];
  const concreteSchema = schema.filter((s) => !s.abstract);
  const allTemplateNames = concreteSchema.map((s) => s.name);
  const allVariantCombos: string[] = [];
  const allSlots = new Set<string>();
  const allVars = new Set<string>();

  const completionItems: StarfallTypegenResult['completionItems'] = [];

  for (const entry of concreteSchema) {
    const extNote = entry.extends ? ` (extends ${entry.extends})` : '';
    completionItems.push({
      token: entry.name,
      kind: 'template',
      detail: `@template${extNote}${entry.blocks.length ? ` [${entry.blocks.join(', ')}]` : ''}`,
    });

    for (const v of entry.variants) {
      const displayVariant = v.includes('+') ? v.replace(/\+/g, ' ') : v;
      const combo = `${entry.name} ${displayVariant}`;
      allVariantCombos.push(combo);
      completionItems.push({
        token: combo,
        kind: 'variant',
        detail: v.includes('+')
          ? `Compound @variant on ${entry.name}`
          : `@variant on ${entry.name}`,
      });
    }

    for (const sl of entry.slots) {
      if (!allSlots.has(sl)) {
        allSlots.add(sl);
        completionItems.push({
          token: sl,
          kind: 'slot',
          detail: `@slot child token (scoped to ${entry.name})`,
        });
      }
    }

    for (const vr of entry.vars) {
      if (!allVars.has(vr)) {
        allVars.add(vr);
        completionItems.push({
          token: `${vr}:`,
          kind: 'var',
          detail: `Reactive @vars custom property (${entry.name})`,
        });
      }
    }
  }

  for (const util of KNOWN_UTILITY_EXAMPLES) {
    completionItems.push({
      token: util,
      kind: 'utility',
      detail: 'Built-in Starfall utility',
    });
  }

  const registryLines = schema.map((entry) => {
    return [
      `  '${entry.name}': {`,
      `    blocks: ${formatUnion(entry.blocks)};`,
      `    variants: ${formatUnion(entry.variants)};`,
      `    slots: ${formatUnion(entry.slots)};`,
      `    vars: ${formatUnion(entry.vars)};`,
      `    params: ${formatUnion(entry.params)};`,
      `  };`,
    ].join('\n');
  });

  const dtsLines: string[] = [
    '// Auto-generated by StarfallCSS Typegen. Do not edit manually.',
    '/* eslint-disable */',
    '',
    `type StarfallTemplateName = ${formatUnion(allTemplateNames)};`,
    '',
    `type StarfallVariantCombo = ${formatUnion(allVariantCombos)};`,
    '',
    `type StarfallSlotToken = ${formatUnion([...allSlots])};`,
    '',
    `type StarfallVarKey = ${formatUnion([...allVars])};`,
    '',
    `type StarfallCoreUtility = ${formatUnion(KNOWN_UTILITY_EXAMPLES)};`,
    '',
    'interface StarfallTemplateRegistry {',
    ...(registryLines.length > 0 ? registryLines : ['  [key: string]: never;']),
    '}',
    '',
    'type StarfallSuggestedToken =',
    '  | StarfallTemplateName',
    '  | StarfallVariantCombo',
    '  | StarfallSlotToken',
    '  | StarfallCoreUtility',
    '  | (string & {});',
  ];

  if (augmentJsx) {
    dtsLines.push(
      '',
      "declare module 'starfall.css' {}",
      "declare module 'virtual:starfall.css' {}",
      "declare module '*.sf.css' {}",
      "declare module '*.sf' {}",
      "declare module '*.sf.css?raw' {",
      '  const src: string;',
      '  export default src;',
      '}',
      '',
      'declare namespace React {',
      '  interface HTMLAttributes<T> {',
      `    '${attribute}'?: StarfallSuggestedToken;`,
      '  }',
      '}',
      '',
      'declare namespace JSX {',
      '  interface HTMLAttributes {',
      `    '${attribute}'?: StarfallSuggestedToken;`,
      '  }',
      '}',
      '',
      'declare namespace svelteHTML {',
      '  interface HTMLProps {',
      `    '${attribute}'?: StarfallSuggestedToken;`,
      '  }',
      '}'
    );
  }

  return {
    dts: `${dtsLines.join('\n')}\n`,
    schema,
    completionItems,
  };
}

/**
 * Inspects `.sf` / `.sf.css` source code (or array of sources) and generates both
 * structured template metadata and a `.d.ts` TypeScript autocomplete declaration file.
 */
export function generateStarfallTypes(
  starfallSource: string | string[],
  options: StarfallTypegenOptions = {}
): StarfallTypegenResult {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  return generateTypesFromAst(ast, options);
}

export interface StrictStarfallTypesOptions {
  /** Include built-in `starfall:ui` stdlib templates in generated declarations. Defaults to false. */
  includeStdlib?: boolean;
  /** Optional virtual file map or resolver for `@import "./other.sf.css";`. */
  imports?: StarfallImportResolver;
}

export interface StrictStarfallTypesResult {
  dts: string;
  templates: string[];
  abstractTemplates: string[];
  interfaces: string[];
  tokens: string[];
}

function escapeTsString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function formatSortedUnion(values: Iterable<string>): string {
  const sorted = [...new Set(values)].sort((a, b) => a.localeCompare(b));
  if (sorted.length === 0) return 'never';
  return sorted.map((v) => `'${escapeTsString(v)}'`).join(' | ');
}

function resolveInterfaceEntries(
  ast: StarfallAST,
  schema: readonly TemplateSchemaEntry[]
): InterfaceSchemaEntry[] {
  const ifaces = ast.interfaces ?? {};
  const ifaceOrder = ast.interfaceOrder ?? Object.keys(ifaces);
  if (ifaceOrder.length === 0) return [];

  const resolvedMap = new Map<string, InterfaceSchemaEntry>();
  const visiting = new Set<string>();

  const resolveIface = (name: string): InterfaceSchemaEntry | null => {
    if (resolvedMap.has(name)) return resolvedMap.get(name)!;
    const node: InterfaceNode | undefined = Object.hasOwn(ifaces, name) ? ifaces[name] : undefined;
    if (!node || visiting.has(name)) return null;
    visiting.add(name);

    const slots = new Set<string>();
    const optionalSlots = new Set<string>();
    const variants = new Set<string>();
    const states = new Set<string>();
    const blocks = new Set<string>();
    const requires = new Set<string>();

    for (const parentName of node.extends ?? []) {
      const parent = resolveIface(parentName);
      if (!parent) continue;
      parent.slots.forEach((s) => slots.add(s));
      (parent.optionalSlots ?? []).forEach((s) => optionalSlots.add(s));
      parent.variants.forEach((v) => variants.add(v));
      parent.states.forEach((s) => states.add(s));
      parent.blocks.forEach((b) => blocks.add(b));
      (parent.requires ?? []).forEach((r) => requires.add(r));
    }

    for (const m of node.members) {
      if (m.kind === 'slot') {
        const tok = m.name.startsWith('@') ? m.name : `@${m.name}`;
        slots.add(tok);
        if (m.optional) optionalSlots.add(tok);
      } else if (m.kind === 'variant') {
        variants.add(m.name);
      } else if (m.kind === 'state') {
        states.add(m.name);
      } else if (m.kind === 'block') {
        blocks.add(m.name);
      }
    }
    for (const req of node.requirements) {
      if (req.kind === 'focus-visible') requires.add('focus-visible');
      else if (req.kind === 'min-width-zero') {
        requires.add(`min-width: 0 on @slot ${req.targetSlot ?? ''}`.trim());
      }
    }

    visiting.delete(name);
    const entry: InterfaceSchemaEntry = {
      name,
      ...(node.extends && node.extends.length > 0 ? { extends: [...node.extends] } : {}),
      slots: [...slots],
      ...(optionalSlots.size > 0 ? { optionalSlots: [...optionalSlots] } : {}),
      variants: [...variants],
      states: [...states],
      blocks: [...blocks],
      ...(requires.size > 0 ? { requires: [...requires] } : {}),
      implementors: [],
    };
    resolvedMap.set(name, entry);
    return entry;
  };

  for (const name of ifaceOrder) {
    resolveIface(name);
  }

  // Collect transitive interface hierarchy so extending an interface also registers implementors on base interfaces
  const ifaceAncestors = (ifaceName: string, acc: Set<string> = new Set()): Set<string> => {
    if (acc.has(ifaceName)) return acc;
    acc.add(ifaceName);
    const node = Object.hasOwn(ifaces, ifaceName) ? ifaces[ifaceName] : undefined;
    for (const parent of node?.extends ?? []) {
      ifaceAncestors(parent, acc);
    }
    return acc;
  };

  for (const tpl of schema) {
    if (tpl.abstract) continue;
    const allImplemented = new Set<string>();
    for (const iface of tpl.implements ?? []) {
      for (const anc of ifaceAncestors(iface)) allImplemented.add(anc);
    }
    for (const iface of allImplemented) {
      const entry = resolvedMap.get(iface);
      if (entry && !entry.implementors.includes(tpl.name)) {
        entry.implementors.push(tpl.name);
      }
    }
  }

  return [...resolvedMap.values()];
}

/**
 * Generates strict, deterministic TypeScript declarations (`.d.ts`, zero `any` types)
 * for compile-time validation of `data-sf` template names, variants, slots, states, interfaces,
 * abstract base templates, and tokens.
 */
export function generateStrictStarfallTypes(
  sourceOrAst: string | string[] | StarfallAST,
  options: StrictStarfallTypesOptions = {}
): StrictStarfallTypesResult {
  const ast =
    typeof sourceOrAst === 'string' || Array.isArray(sourceOrAst)
      ? parseStarfall(sourceOrAst, { imports: options.imports })
      : sourceOrAst;
  const typegen = generateTypesFromAst(ast, { augmentJsx: false });
  const scopedSchema = options.includeStdlib
    ? typegen.schema
    : typegen.schema.filter((entry) => !entry.isStdlib);
  const entries = scopedSchema
    .filter((entry) => !entry.abstract)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const abstractEntries = scopedSchema
    .filter((entry) => entry.abstract)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));

  const templateNames = entries.map((e) => e.name);
  const abstractTemplateNames = abstractEntries.map((e) => e.name);
  const interfaceEntries = resolveInterfaceEntries(ast, scopedSchema).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const interfaceNames = interfaceEntries.map((i) => i.name);

  // Build transitive subclass map for abstract templates
  const templateByName = new Map(scopedSchema.map((e) => [e.name, e]));
  const abstractSubclasses = new Map<string, string[]>();
  for (const absEntry of abstractEntries) {
    abstractSubclasses.set(absEntry.name, []);
  }
  for (const concrete of entries) {
    let cur = concrete.extends;
    const seen = new Set<string>();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const list = abstractSubclasses.get(cur);
      if (list) list.push(concrete.name);
      cur = templateByName.get(cur)?.extends;
    }
  }

  const tokenNameSet = new Set<string>();
  for (const blk of ast.themes) {
    for (const k of Object.keys(blk.tokens)) {
      tokenNameSet.add(k);
    }
  }
  const sortedTokens = [...tokenNameSet].sort((a, b) => a.localeCompare(b));

  const variantMapLines = entries.map(
    (entry) => `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(entry.variants)};`
  );
  const slotMapLines = entries.map(
    (entry) => `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(entry.slots)};`
  );
  const stateMapLines = entries.map(
    (entry) =>
      `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(entry.states ?? [])};`
  );

  const lines: string[] = [
    '// Auto-generated by `starfall types`. Do not edit manually.',
    '/* eslint-disable */',
    '',
    `export type SfTemplateName = ${formatSortedUnion(templateNames)};`,
    '',
    'export interface SfVariantMap {',
    ...(variantMapLines.length > 0 ? variantMapLines : ['  readonly [template: string]: never;']),
    '}',
    '',
    'export type SfVariantFor<T extends SfTemplateName> = SfVariantMap[T];',
    '',
    'export interface SfSlotMap {',
    ...(slotMapLines.length > 0 ? slotMapLines : ['  readonly [template: string]: never;']),
    '}',
    '',
    'export type SfSlotFor<T extends SfTemplateName> = SfSlotMap[T];',
    '',
    'export type SfSlotName = [SfTemplateName] extends [never] ? never : SfSlotMap[SfTemplateName];',
    '',
    'export interface SfStateMap {',
    ...(stateMapLines.length > 0 ? stateMapLines : ['  readonly [template: string]: never;']),
    '}',
    '',
    'export type SfStateFor<T extends SfTemplateName> = SfStateMap[T];',
    '',
    `export type SfTokenName = ${formatSortedUnion(sortedTokens)};`,
  ];

  if (abstractTemplateNames.length > 0) {
    const subclassMapLines = abstractEntries.map(
      (entry) =>
        `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(abstractSubclasses.get(entry.name) ?? [])};`
    );
    lines.push(
      '',
      `export type SfAbstractTemplateName = ${formatSortedUnion(abstractTemplateNames)};`,
      '',
      'export interface SfSubclassMap {',
      ...subclassMapLines,
      '}',
      '',
      'export type SfSubclasses<A extends SfAbstractTemplateName> = SfSubclassMap[A];'
    );
  }

  if (interfaceNames.length > 0) {
    const implMapLines = interfaceEntries.map(
      (entry) =>
        `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(entry.implementors)};`
    );
    const ifaceSlotLines = interfaceEntries.map(
      (entry) => `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(entry.slots)};`
    );
    const ifaceStateLines = interfaceEntries.map(
      (entry) => `  readonly '${escapeTsString(entry.name)}': ${formatSortedUnion(entry.states)};`
    );
    lines.push(
      '',
      `export type SfInterfaceName = ${formatSortedUnion(interfaceNames)};`,
      '',
      'export interface SfInterfaceImplementorsMap {',
      ...implMapLines,
      '}',
      '',
      'export type SfImplements<I extends SfInterfaceName> = SfInterfaceImplementorsMap[I];',
      '',
      'export interface SfInterfaceSlotMap {',
      ...ifaceSlotLines,
      '}',
      '',
      'export type SfInterfaceSlots<I extends SfInterfaceName> = SfInterfaceSlotMap[I];',
      '',
      'export interface SfInterfaceStateMap {',
      ...ifaceStateLines,
      '}',
      '',
      'export type SfInterfaceStates<I extends SfInterfaceName> = SfInterfaceStateMap[I];'
    );
  }

  lines.push(
    '',
    '/** Strict template + optional variant string union for type-checked `el.dataset.sf` assignments. */',
    'export type SfTemplateUsage<T extends SfTemplateName = SfTemplateName> = T extends SfTemplateName',
    '  ? SfVariantFor<T> extends never',
    '    ? T',
    '    : T | `${T} ${SfVariantFor<T>}`',
    '  : never;',
    '',
    '/** Zero-overhead type-checked helper signature compiling down to a plain `data-sf` string. */',
    'export declare function sf<T extends SfTemplateName>(',
    '  template: T,',
    '  variants?: readonly SfVariantFor<T>[]',
    '): string;',
    '',
    '/** Type-checked slot helper returning a verified `@slot` token for template `T`. */',
    'export declare function sfSlot<T extends SfTemplateName>(',
    '  template: T,',
    '  slot: SfSlotFor<T>',
    '): SfSlotFor<T>;'
  );

  return {
    dts: `${lines.join('\n')}\n`,
    templates: templateNames,
    abstractTemplates: abstractTemplateNames,
    interfaces: interfaceNames,
    tokens: sortedTokens,
  };
}

const STARFALL_AT_MODIFIERS = [
  '@dark',
  '@light',
  '@motion-reduce',
  '@motion-safe',
  '@rtl',
  '@ltr',
  '@forced-colors',
  '@contrast-more',
  '@contrast-less',
  '@cq',
  '@container',
  '@lang',
  '@print',
  '@starting-style',
];

/**
 * Returns a compact, machine-readable manifest of a StarfallCSS project's templates
 * (including inherited blocks, variants, slots, vars, and params), macros, and custom `@theme` tokens.
 */
export function inspectStarfallSchema(
  starfallSource: string | string[],
  options: { imports?: StarfallImportResolver; includeStdlib?: boolean } = {}
): StarfallProjectSchema {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  const typegen = generateTypesFromAst(ast, { augmentJsx: false });

  const themeTokens: StarfallProjectSchema['themeTokens'] = {
    default: {},
    dark: {},
    light: {},
    bridge: {},
  };
  const customThemesMap = new Map<string, Record<string, string>>();
  for (const block of ast.themes) {
    if (block.mode === 'dark-inherit') {
      themeTokens.darkInherit = true;
    } else if (block.mode === 'bridge' || block.mode === 'all') {
      Object.assign(themeTokens.bridge, block.tokens);
    } else if (block.mode === 'dark') {
      Object.assign(themeTokens.dark, block.tokens);
    } else if (block.mode === 'light') {
      Object.assign(themeTokens.light, block.tokens);
    } else if (block.mode === 'default') {
      Object.assign(themeTokens.default, block.tokens);
    } else if (!isUnsafeKey(block.mode)) {
      const merged = new Map<string, string>(Object.entries(customThemesMap.get(block.mode) ?? {}));
      for (const [k, v] of Object.entries(block.tokens)) {
        if (!isUnsafeKey(k)) merged.set(k, v);
      }
      customThemesMap.set(block.mode, Object.fromEntries(merged));
    }
  }
  if (customThemesMap.size > 0) {
    themeTokens.custom = Object.fromEntries(customThemesMap);
  }

  const templates = options.includeStdlib
    ? typegen.schema
    : typegen.schema.filter((entry) => !entry.isStdlib);
  const abstractTemplates = templates.filter((t) => t.abstract).map((t) => t.name);
  const interfaces = resolveInterfaceEntries(ast, templates);

  const hierarchy: Record<string, TemplateChildContract[]> = {};
  for (const tpl of templates) {
    if (tpl.children && tpl.children.length > 0) {
      hierarchy[tpl.name] = tpl.children;
    }
  }

  const macros = Object.values(ast.macros).map((m) => ({
    name: m.name,
    params: m.params.map((p) => ({ name: p.name, defaultValue: p.defaultValue })),
  }));

  const containers: Record<string, string> = { ...DEFAULT_CONTAINERS };
  for (const block of ast.themes) {
    for (const [k, v] of Object.entries(block.tokens)) {
      if (k.startsWith('container.')) {
        containers[k.slice('container.'.length)] = v;
      }
    }
  }
  const keyframes = (ast.keyframes ?? []).filter((k) => !k.isStdlib).map((k) => k.name);
  const properties = (ast.properties ?? []).map((p) => p.name);

  return {
    templates,
    ...(abstractTemplates.length > 0 ? { abstractTemplates } : {}),
    ...(interfaces.length > 0 ? { interfaces } : {}),
    macros,
    themeTokens,
    hierarchy,
    ...(keyframes.length > 0 ? { keyframes } : {}),
    ...(properties.length > 0 ? { properties } : {}),
    containers,
    layers: [
      'reset',
      'tokens',
      'templates',
      'slots',
      'variants',
      'utilities',
      'states',
      'overrides',
    ],
    modifiers: [...STARFALL_AT_MODIFIERS],
    systemColors: { ...SYSTEM_COLOR_TOKENS },
  };
}

export interface StarfallTemplateInspection {
  found: boolean;
  name: string;
  template?: TemplateSchemaEntry;
  css?: string;
  suggestion?: string;
}

/**
 * Inspects a single `@template` by name, returning its resolved schema (inherited blocks,
 * variants, slots, vars, params) and its compiled CSS rules without emitting unrelated templates.
 */
export function inspectStarfallTemplate(
  templateName: string,
  starfallSource: string | string[],
  options: { imports?: StarfallImportResolver; attribute?: string } = {}
): StarfallTemplateInspection {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  const typegen = generateTypesFromAst(ast, {
    attribute: options.attribute,
    augmentJsx: false,
  });
  const entry = typegen.schema.find((t) => t.name === templateName);
  if (!entry) {
    const suggestion =
      suggestClosest(
        templateName,
        typegen.schema.map((t) => t.name)
      ) ?? undefined;
    return { found: false, name: templateName, suggestion };
  }

  const compiled = compileStarfallAst(ast, {
    attribute: options.attribute,
    includeReset: false,
    includeTheme: false,
    onlyTemplates: [templateName],
  });

  return {
    found: true,
    name: templateName,
    template: entry,
    css: compiled.css,
  };
}

export interface StarfallCapabilities {
  layers: StarfallLayerTier[];
  breakpoints: Record<string, string>;
  containers: Record<string, string>;
  zIndexScale: Record<string, string>;
  states: string[];
  atModifiers: string[];
  directives: string[];
  systemColors: Record<string, string>;
  pipes: string[];
  utilityKeys: string[];
  standaloneUtilities: string[];
}

/**
 * Returns the complete built-in vocabulary of the installed StarfallCSS compiler
 * (cascade layers, breakpoints, container queries, z-index scale, states, pipe filters, and utilities).
 */
export function inspectStarfallCapabilities(): StarfallCapabilities {
  return {
    layers: [
      'reset',
      'tokens',
      'templates',
      'slots',
      'variants',
      'utilities',
      'states',
      'overrides',
    ],
    breakpoints: { ...DEFAULT_BREAKPOINTS },
    containers: { ...DEFAULT_CONTAINERS },
    zIndexScale: { ...SEMANTIC_Z_TOKENS },
    states: Object.keys(STATE_PSEUDO_MAP),
    atModifiers: [...STARFALL_AT_MODIFIERS],
    directives: [
      '@theme',
      '@theme <name>',
      '@theme density:<name>',
      '@theme bridge',
      '@theme all',
      '@theme dark: inherit',
      '@template',
      '@abstract template',
      '@abstract',
      '@interface',
      '@require',
      '@contrast-bg',
      '@macro',
      '@use',
      '@contains',
      '@include',
      '@block',
      '@slot',
      '@slot required',
      '@variant',
      '@state',
      '@apply',
      '@parent',
      '@default',
      '@vars',
      '@for',
      '@each',
      '@cq',
      '@container',
      '@lang',
      '@keyframes',
      '@property',
      '@layer',
    ],
    systemColors: { ...SYSTEM_COLOR_TOKENS },
    pipes: [...KNOWN_PIPE_FILTERS],
    utilityKeys: [...KNOWN_UTILITY_KEYS],
    standaloneUtilities: KNOWN_UTILITY_EXAMPLES.filter((u) => !u.includes(':')),
  };
}

export interface StarfallContrastPairResult {
  fg: string;
  bg: string;
  ratio: number;
  aaNormal: boolean;
  aaLarge: boolean;
  aaaNormal: boolean;
  suggestedFg?: string;
}

/**
 * Evaluates WCAG 2.1 contrast ratio between two hex colors and suggests an AA-compliant
 * foreground adjustment when `aaNormal` (`>= 4.5:1`) fails.
 */
export function evaluateContrastPair(fg: string, bg: string): StarfallContrastPairResult | null {
  const fgRgb = parseHexRgb(fg);
  const bgRgb = parseHexRgb(bg);
  if (!fgRgb || !bgRgb) return null;

  const ratio = Math.round(wcagContrastRatio(fgRgb, bgRgb) * 100) / 100;
  const aaNormal = ratio >= 4.5;
  const aaLarge = ratio >= 3.0;
  const aaaNormal = ratio >= 7.0;
  const preferLighter =
    wcagContrastRatio([255, 255, 255], bgRgb) >= wcagContrastRatio([0, 0, 0], bgRgb);
  const suggestedFg = aaNormal ? undefined : ensureWcagContrast(fgRgb, bgRgb, 4.7, preferLighter);

  return { fg, bg, ratio, aaNormal, aaLarge, aaaNormal, ...(suggestedFg ? { suggestedFg } : {}) };
}

export interface StarfallThemeContrastCheck extends StarfallContrastPairResult {
  mode: string;
  pair: string;
}

export interface StarfallThemeContrastAudit {
  ok: boolean;
  checks: StarfallThemeContrastCheck[];
}

const THEME_AUDIT_PAIRS: Array<[string, string, string]> = [
  ['fg on bg', 'color.fg', 'color.bg'],
  ['fg on surface', 'color.fg', 'color.surface'],
  ['muted on surface', 'color.muted', 'color.surface'],
  ['primary on surface-2', 'color.primary', 'color.surface-2'],
  ['accent on surface-2', 'color.accent', 'color.surface-2'],
  ['on-brand on brand', 'color.on-brand', 'color.brand'],
];

function rgbTupleToHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
}

/**
 * Audits resolved Light & Dark `@theme` palettes (plus optional bridged host `contrastThemes`)
 * from a pre-parsed `StarfallAST` against WCAG 2.1 AA (`>= 4.5:1`) across core foreground/background
 * semantic pairs, resolving `var(--host-*, #fallback)`, `var(--sf-...)`, and `color-mix(...)`.
 */
export function auditThemeContrastFromAst(
  ast: StarfallAST,
  options: {
    includeDefaultDarkTheme?: boolean;
    contrastThemes?: Record<string, Record<string, string>>;
    contrastPairs?: StarfallContrastPair[];
  } = {}
): StarfallThemeContrastAudit {
  const palettes = resolveThemePalettes(ast, options);
  const checks: StarfallThemeContrastCheck[] = [];

  const compositeOver = (
    fg: [number, number, number],
    alpha: number,
    bg: [number, number, number]
  ): [number, number, number] => {
    const a = Math.max(0, Math.min(1, alpha));
    if (a >= 0.999) return fg;
    return [
      Math.round(fg[0] * a + bg[0] * (1 - a)),
      Math.round(fg[1] * a + bg[1] * (1 - a)),
      Math.round(fg[2] * a + bg[2] * (1 - a)),
    ];
  };

  const evaluatePairInPalette = (
    modeLabel: string,
    label: string,
    fgExpr: string,
    bgExpr: string,
    pal: Record<string, string>,
    hostVars?: Record<string, string>,
    minRatio: number = 4.5
  ) => {
    const direct = evaluateContrastPair(fgExpr, bgExpr);
    if (direct) {
      checks.push({
        mode: modeLabel,
        pair: label,
        ...direct,
        aaNormal: direct.ratio >= minRatio,
      });
      return;
    }
    const fgEval = evaluateTokenColorExpr(fgExpr, pal, hostVars);
    const bgEval = evaluateTokenColorExpr(bgExpr, pal, hostVars);
    if (!fgEval || !bgEval || fgEval.alpha <= 0 || bgEval.alpha <= 0) return;

    let effBg = bgEval.rgb;
    if (bgEval.alpha < 0.99) {
      const surfaceEval =
        evaluateTokenColorExpr('$color.bg', pal, hostVars) ??
        evaluateTokenColorExpr('$color.surface', pal, hostVars);
      const fallbackSurface: [number, number, number] = surfaceEval?.rgb ?? [255, 255, 255];
      effBg = compositeOver(bgEval.rgb, bgEval.alpha, fallbackSurface);
    }
    const effFg = compositeOver(fgEval.rgb, fgEval.alpha, effBg);
    const evaluated = evaluateContrastPair(rgbTupleToHex(effFg), rgbTupleToHex(effBg));
    if (evaluated) {
      checks.push({
        mode: modeLabel,
        pair: label,
        ...evaluated,
        aaNormal: evaluated.ratio >= minRatio,
      });
    }
  };

  const auditMode = (
    modeLabel: string,
    pal: Record<string, string>,
    hostVars?: Record<string, string>
  ) => {
    for (const [label, fgKey, bgKey] of THEME_AUDIT_PAIRS) {
      const fgRaw = pal[fgKey];
      const bgRaw = pal[bgKey];
      if (!fgRaw || !bgRaw) continue;
      evaluatePairInPalette(modeLabel, label, fgRaw, bgRaw, pal, hostVars, 4.5);
    }
    for (const pair of options.contrastPairs ?? []) {
      const label = pair.label ?? `${pair.fg} on ${pair.bg}`;
      evaluatePairInPalette(
        modeLabel,
        label,
        pair.fg,
        pair.bg,
        pal,
        hostVars,
        pair.threshold ?? 4.5
      );
    }
  };

  auditMode('light', palettes.light);
  auditMode('dark', palettes.dark);

  if (palettes.custom) {
    for (const [customName, customTokens] of Object.entries(palettes.custom)) {
      if (customName.startsWith('density:')) continue;
      const basePal =
        classifyThemePaletteMode(customName, palettes, customTokens) === 'dark'
          ? palettes.dark
          : palettes.light;
      auditMode(customName, { ...basePal, ...customTokens });
    }
  }

  if (options.contrastThemes) {
    for (const [themeName, hostVars] of Object.entries(options.contrastThemes)) {
      const mode = classifyThemePaletteMode(themeName, palettes, hostVars);
      auditMode(themeName, mode === 'dark' ? palettes.dark : palettes.light, hostVars);
    }
  }

  return {
    ok: checks.every((c) => c.aaNormal),
    checks,
  };
}

/**
 * Audits resolved Light & Dark `@theme` palettes (and optional host `contrastThemes` / `contrastPairs`)
 * against WCAG 2.1 AA (`>= 4.5:1`) across all core foreground/background semantic pairs.
 */
export function auditThemeContrast(
  starfallSource: string | string[] = '',
  options: {
    imports?: StarfallImportResolver;
    includeDefaultDarkTheme?: boolean;
    contrastThemes?: Record<string, Record<string, string>>;
    contrastPairs?: StarfallContrastPair[];
  } = {}
): StarfallThemeContrastAudit {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  return auditThemeContrastFromAst(ast, {
    includeDefaultDarkTheme: options.includeDefaultDarkTheme,
    contrastThemes: options.contrastThemes,
    contrastPairs: options.contrastPairs,
  });
}

/**
 * Audits inline `bg:<token> text:<token>` utility pairs within a single static `data-sf`
 * attribute against resolved Light & Dark `@theme` palettes (WCAG 2.1 AA `>= 4.5:1`).
 */
export function auditInlineAttributeContrast(
  attrValue: string,
  palettes: { light: Record<string, string>; dark: Record<string, string> },
  location?: { file?: string; line?: number; column?: number }
): StarfallDiagnostic[] {
  const expanded = tokenizeAttributeValue(attrValue).flatMap((t) => expandGroupedTokens(t));
  let bgRaw: string | undefined;
  let fgRaw: string | undefined;

  for (const tok of expanded) {
    if (
      tok.startsWith('hover:') ||
      tok.startsWith('focus:') ||
      tok.startsWith('active:') ||
      tok.startsWith('dark:') ||
      tok.startsWith('light:') ||
      tok.startsWith('@')
    ) {
      continue;
    }
    const clean = tok.startsWith('!') ? tok.slice(1) : tok;
    if (clean.startsWith('bg:')) {
      bgRaw = clean.slice(3);
    } else if (clean.startsWith('text:')) {
      fgRaw = clean.slice(5);
    }
  }

  if (!bgRaw || !fgRaw) return [];

  const parseUtilColor = (
    raw: string,
    pal: Record<string, string>
  ): { rgb: [number, number, number]; alpha: number } | null => {
    if (raw === 'transparent' || raw === 'current' || raw === 'inherit') return null;
    const slashIdx = raw.indexOf('/');
    const base = slashIdx > 0 ? raw.slice(0, slashIdx) : raw;
    const alphaStr = slashIdx > 0 ? raw.slice(slashIdx + 1) : undefined;
    const expr =
      base.startsWith('#') || base.startsWith('rgb')
        ? base
        : base === 'white' || base === 'black'
          ? base
          : `$color.${base}`;
    const fullExpr = alphaStr ? `${expr} | alpha(${alphaStr}%)` : expr;
    return evaluateTokenColorExpr(fullExpr, pal);
  };

  const diags: StarfallDiagnostic[] = [];
  for (const mode of ['light', 'dark'] as const) {
    const pal = palettes[mode];
    const fg = parseUtilColor(fgRaw, pal);
    const bg = parseUtilColor(bgRaw, pal);
    if (!fg || !bg || fg.alpha < 0.85 || bg.alpha <= 0) continue;

    let effBg = bg.rgb;
    if (bg.alpha < 0.99) {
      const surfaceRgb =
        parseHexRgb(pal['color.surface'] ?? '') ??
        (mode === 'dark' ? [13, 20, 38] : [255, 255, 255]);
      effBg = [
        Math.round(bg.rgb[0] * bg.alpha + surfaceRgb[0] * (1 - bg.alpha)),
        Math.round(bg.rgb[1] * bg.alpha + surfaceRgb[1] * (1 - bg.alpha)),
        Math.round(bg.rgb[2] * bg.alpha + surfaceRgb[2] * (1 - bg.alpha)),
      ];
    }

    const ratio = Math.round(wcagContrastRatio(fg.rgb, effBg) * 100) / 100;
    if (ratio < 4.5) {
      diags.push({
        level: 'warning',
        code: 'SF_CONTRAST_FAILURE',
        token: `bg:${bgRaw} text:${fgRaw}`,
        ...(location?.file ? { file: location.file } : {}),
        ...(location?.line !== undefined ? { line: location.line } : {}),
        ...(location?.column !== undefined ? { column: location.column } : {}),
        message: `Inline contrast failure in @theme ${mode} for "bg:${bgRaw} text:${fgRaw}" (${ratio}:1 < 4.5:1 WCAG AA). Use "bg:brand text:on-brand" for solid brand fills or pair with a contrasting text token.`,
      });
      break;
    }
  }
  return diags;
}

export interface StarfallExplainedToken {
  token: string;
  layer:
    | 'sf.templates'
    | 'sf.slots'
    | 'sf.variants'
    | 'sf.utilities'
    | 'sf.states'
    | 'sf.overrides'
    | 'marker'
    | 'unknown';
  detail: string;
  suggestion?: string;
  code?: StarfallDiagnosticCode;
}

interface TypegenLookupIndex {
  templateMap: Map<string, TemplateSchemaEntry>;
  variantOwners: Map<string, string[]>;
  slotOwners: Map<string, string[]>;
  schemaPool: string[];
  candidatePool: string[];
}

const TYPEGEN_INDEX_CACHE = new WeakMap<StarfallTypegenResult, TypegenLookupIndex>();

function getTypegenIndex(typegen: StarfallTypegenResult): TypegenLookupIndex {
  const cached = TYPEGEN_INDEX_CACHE.get(typegen);
  if (cached) return cached;

  const templateMap = new Map<string, TemplateSchemaEntry>();
  const variantOwners = new Map<string, string[]>();
  const slotOwners = new Map<string, string[]>();

  for (const entry of typegen.schema) {
    templateMap.set(entry.name, entry);
    for (const v of entry.variants) {
      const list = variantOwners.get(v) ?? [];
      list.push(entry.name);
      variantOwners.set(v, list);
    }
    for (const s of entry.slots) {
      const list = slotOwners.get(s) ?? [];
      list.push(entry.name);
      slotOwners.set(s, list);
    }
  }

  const schemaPool = [...templateMap.keys(), ...variantOwners.keys(), ...slotOwners.keys()];
  const candidatePool = [...schemaPool, ...KNOWN_UTILITY_EXAMPLES];

  const index: TypegenLookupIndex = {
    templateMap,
    variantOwners,
    slotOwners,
    schemaPool,
    candidatePool,
  };
  TYPEGEN_INDEX_CACHE.set(typegen, index);
  return index;
}

const PARAM_CALL_RE = /^([a-zA-Z_][a-zA-Z0-9_-]*)\(([\s\S]*)\)$/;

function replaceTemplateParamKey(tok: string, fromKey: string, toKey: string): string | undefined {
  const openParen = tok.indexOf('(');
  const closeParen = tok.lastIndexOf(')');
  if (openParen === -1 || closeParen <= openParen) return undefined;

  let depth = 0;
  let quote: string | null = null;
  let expectingKey = true;

  for (let i = openParen + 1; i < closeParen; i++) {
    const ch = tok[i];
    if (quote) {
      if (ch === '\\' && i + 1 < closeParen) {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      expectingKey = false;
      continue;
    }
    if (ch === '(') {
      depth++;
      expectingKey = false;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth !== 0) continue;

    if (ch === ',') {
      expectingKey = true;
      continue;
    }
    if (!expectingKey) continue;
    if (/\s/.test(ch) || ch === '$') continue;

    if (tok.startsWith(fromKey, i)) {
      const after = tok.slice(i + fromKey.length, closeParen);
      if (/^[ \t]*(?::|=)/.test(after)) {
        return `${tok.slice(0, i)}${toKey}${tok.slice(i + fromKey.length)}`;
      }
    }
    expectingKey = false;
  }

  return undefined;
}

function validateTemplateCallToken(
  tok: string,
  base: TemplateSchemaEntry,
  rawArgsStr: string
): StarfallExplainedToken {
  const validParamKeys = [...base.params, ...base.vars.map((v) => v.replace(/^\$/, ''))];
  const rawArgs = splitTopLevel(rawArgsStr, ',').filter(Boolean);

  if (validParamKeys.length > 0) {
    for (const rawArg of rawArgs) {
      const kv = rawArg
        .trim()
        .match(/^(\$?[a-zA-Z_][a-zA-Z0-9_.-]*)[ \t]*(?::|=)[ \t]*(\S[\s\S]*)$/);
      if (!kv) continue;
      const argKey = kv[1].replace(/^\$/, '').trim();
      if (!validParamKeys.includes(argKey)) {
        const hint = suggestClosest(argKey, validParamKeys) ?? undefined;
        const suggestedCall = hint ? replaceTemplateParamKey(tok, argKey, hint) : undefined;
        return {
          token: tok,
          layer: 'unknown',
          code: 'SF_UNKNOWN_PARAM',
          suggestion: suggestedCall,
          detail: `Unknown parameter "${argKey}" in "${tok}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        };
      }
    }
  }

  return {
    token: tok,
    layer: 'sf.templates',
    detail: base.extends
      ? `Parameterized @template (extends ${base.extends})`
      : 'Parameterized @template',
  };
}

function formatUtilityDetail(declarations: Array<[string, string]>): string {
  return declarations.length > 0
    ? declarations.map(([p, v]) => `${p}: ${v}`).join('; ')
    : 'Child combinator rule';
}

function explainExpandedTokens(
  tokens: string[],
  typegen: StarfallTypegenResult
): StarfallExplainedToken[] {
  if (tokens.length === 0) return [];

  const { templateMap, variantOwners, slotOwners, schemaPool, candidatePool } =
    getTypegenIndex(typegen);

  // Collect templates active on this element so variant ownership can be verified in context
  const activeTemplates: TemplateSchemaEntry[] = [];
  for (const tok of tokens) {
    if (!tok || tok === '|') continue;
    const direct = templateMap.get(tok);
    if (direct) {
      activeTemplates.push(direct);
      continue;
    }
    const callMatch = PARAM_CALL_RE.exec(tok);
    if (callMatch) {
      const base = templateMap.get(callMatch[1]);
      if (base) activeTemplates.push(base);
    }
  }

  const activeVariantSet = new Set(activeTemplates.flatMap((t) => t.variants));
  const activeVariantPool = [...activeVariantSet];

  const results: StarfallExplainedToken[] = [];

  for (const tok of tokens) {
    if (!tok || tok === '|') continue;

    if (tok === 'group' || tok === 'peer') {
      results.push({
        token: tok,
        layer: 'marker',
        detail: `Relational ${tok} state marker`,
      });
      continue;
    }

    const tpl = templateMap.get(tok);
    if (tpl) {
      if (tpl.abstract) {
        const subclasses = typegen.schema
          .filter((e) => !e.abstract && e.extends === tpl.name)
          .map((e) => e.name);
        results.push({
          token: tok,
          layer: 'unknown',
          code: 'SF_ABSTRACT_TEMPLATE_USAGE',
          suggestion: subclasses[0],
          detail:
            subclasses.length > 0
              ? `Abstract template "${tok}" cannot be used directly in data-sf. Use one of its concrete subclasses (${subclasses.join(', ')}) or extend it with a concrete @template.`
              : `Abstract template "${tok}" cannot be used directly in data-sf. Extend it with a concrete @template instead.`,
        });
        continue;
      }
      results.push({
        token: tok,
        layer: 'sf.templates',
        detail: tpl.extends ? `@template (extends ${tpl.extends})` : '@template',
      });
      continue;
    }

    const callMatch = PARAM_CALL_RE.exec(tok);
    if (callMatch && templateMap.has(callMatch[1])) {
      const targetTpl = templateMap.get(callMatch[1])!;
      if (targetTpl.abstract) {
        const subclasses = typegen.schema
          .filter((e) => !e.abstract && e.extends === targetTpl.name)
          .map((e) => e.name);
        results.push({
          token: tok,
          layer: 'unknown',
          code: 'SF_ABSTRACT_TEMPLATE_USAGE',
          suggestion: subclasses[0],
          detail: `Abstract template "${targetTpl.name}" cannot be instantiated directly in data-sf. Extend it with a concrete @template instead.`,
        });
        continue;
      }
      results.push(validateTemplateCallToken(tok, targetTpl, callMatch[2]));
      continue;
    }

    if (slotOwners.has(tok)) {
      results.push({
        token: tok,
        layer: 'sf.slots',
        detail: `Donut-scoped @slot (${slotOwners.get(tok)!.join(', ')})`,
      });
      continue;
    }

    if (variantOwners.has(tok)) {
      if (activeTemplates.length === 0 || activeVariantSet.has(tok)) {
        const owners =
          activeTemplates.length > 0
            ? activeTemplates.filter((t) => t.variants.includes(tok)).map((t) => t.name)
            : variantOwners.get(tok)!;
        results.push({
          token: tok,
          layer: 'sf.variants',
          detail: `@variant (${owners.join(', ')})`,
        });
        continue;
      }

      // If it's also a valid built-in utility (e.g. `sm` is not, `glass` is!), allow utility resolution
      const fallbackUtil = resolveUtilityToken(tok);
      if (fallbackUtil) {
        results.push({
          token: tok,
          layer: `sf.${fallbackUtil.layer}`,
          detail: formatUtilityDetail(fallbackUtil.declarations),
        });
        continue;
      }

      const activeNames = activeTemplates.map((t) => t.name).join(', ');
      const hint = suggestClosest(tok, activeVariantPool) ?? undefined;
      const availableNote =
        activeVariantPool.length > 0
          ? ` Available variants: ${activeVariantPool.join(', ')}.`
          : ` Template "${activeNames}" defines no variants.`;
      results.push({
        token: tok,
        layer: 'unknown',
        code: 'SF_MISMATCHED_VARIANT',
        suggestion: hint,
        detail: `Variant "${tok}" is not defined on "${activeNames}".${hint ? ` Did you mean "${hint}"?` : availableNote}`,
      });
      continue;
    }

    if (/^\$[a-zA-Z_][a-zA-Z0-9_.-]*:.+$/.test(tok)) {
      const colonIdx = tok.indexOf(':');
      const key = tok.slice(1, colonIdx);
      const val = tok.slice(colonIdx + 1);
      results.push({
        token: tok,
        layer: 'sf.utilities',
        detail: `${tokenToCssVarName(key)}: ${val}`,
      });
      continue;
    }

    const util = resolveUtilityToken(tok);
    if (util) {
      results.push({
        token: tok,
        layer: `sf.${util.layer}`,
        detail: formatUtilityDetail(util.declarations),
      });
      continue;
    }

    // Standard semantic HTML slot names starting with `@` (e.g. `@header`, `@summary`)
    if (/^@[a-zA-Z][a-zA-Z0-9_-]*$/.test(tok)) {
      if (typegen.schema.length === 0) {
        results.push({
          token: tok,
          layer: 'sf.slots',
          detail: 'Single-attribute @slot token',
        });
        continue;
      }
      const allSlotTokens = [...slotOwners.keys()];
      const slotHint = suggestClosest(tok, allSlotTokens) ?? undefined;
      results.push({
        token: tok,
        layer: 'unknown',
        code: 'SF_UNKNOWN_SLOT',
        suggestion: slotHint,
        detail: slotHint
          ? `Unknown slot "${tok}". Did you mean "${slotHint}"?`
          : `Unknown slot "${tok}".`,
      });
      continue;
    }

    const best =
      (tok.includes(':')
        ? (suggestUtilityFix(tok) ?? suggestClosest(tok, candidatePool))
        : ((activeVariantPool.length > 0 ? suggestClosest(tok, activeVariantPool) : null) ??
          suggestClosest(tok, schemaPool) ??
          suggestUtilityFix(tok) ??
          suggestClosest(tok, KNOWN_UTILITY_EXAMPLES))) ?? undefined;
    results.push({
      token: tok,
      layer: 'unknown',
      code: 'SF_UNKNOWN_UTILITY',
      suggestion: best,
      detail: best ? `Unknown token "${tok}". Did you mean "${best}"?` : `Unknown token "${tok}".`,
    });
  }

  return results;
}

/**
 * Inspects a `data-sf` attribute string and explains which deterministic `@layer` tier,
 * template inheritance chain, or CSS declarations each token resolves to.
 */
export function explainStarfall(
  attrValue: string,
  sourceOrTypegen: string | string[] | StarfallTypegenResult = ''
): StarfallExplainedToken[] {
  const typegen =
    typeof sourceOrTypegen === 'string' || Array.isArray(sourceOrTypegen)
      ? generateStarfallTypes(sourceOrTypegen)
      : sourceOrTypegen;

  const tokens = tokenizeAttributeValue(attrValue).flatMap(expandGroupedTokens);
  return explainExpandedTokens(tokens, typegen);
}

export interface StarfallAttributeConflict {
  /** CSS property written by multiple tokens in the same cascade scope. */
  property: string;
  /** Cascade scope key (layer + media/container/selector modifiers). */
  scope: string;
  /** Conflicting tokens in attribute order. */
  tokens: string[];
  /** Last token in attribute order (typically wins in CSS). */
  winner: string;
}

export interface StarfallAttributeAnalysis {
  ok: boolean;
  tokens: StarfallExplainedToken[];
  conflicts: StarfallAttributeConflict[];
  css: string;
  /** Auto-repaired `data-sf` attribute string when `!ok` and unambiguous fixes exist. */
  fixed?: string;
}

function findConflictsInExpandedTokens(expanded: string[]): StarfallAttributeConflict[] {
  const propOwners = new Map<
    string,
    { property: string; scope: string; entries: Array<{ token: string; secondary: boolean }> }
  >();

  for (const tok of expanded) {
    if (!tok || tok === '|') continue;
    const util = resolveUtilityToken(tok);
    if (!util || util.declarations.length === 0) continue;

    const scopeParts = [
      `sf.${util.layer}`,
      util.mediaQuery ?? '',
      util.containerQuery ?? '',
      util.themeScope ?? '',
      util.groupState ? `group-${util.groupState}` : '',
      util.peerState ? `peer-${util.peerState}` : '',
      util.pseudoSuffix ?? '',
    ].filter(Boolean);
    const scope = scopeParts.join(' | ');

    for (let declIdx = 0; declIdx < util.declarations.length; declIdx++) {
      const [prop] = util.declarations[declIdx];
      // Secondary declarations on multi-property shorthands (e.g. default `line-height` from `text:sm`)
      // may be cleanly refined by a single explicit override (`leading:relaxed`) because sf.utilities
      // deterministically emits multi-declaration shorthands before single-property refinements.
      const secondary = util.declarations.length > 1 && declIdx > 0;
      const mapKey = `${scope}::${prop}`;
      const existing = propOwners.get(mapKey);
      if (existing) {
        if (!existing.entries.some((e) => e.token === tok)) {
          existing.entries.push({ token: tok, secondary });
        }
      } else {
        propOwners.set(mapKey, {
          property: prop,
          scope,
          entries: [{ token: tok, secondary }],
        });
      }
    }
  }

  const conflicts: StarfallAttributeConflict[] = [];
  for (const entry of propOwners.values()) {
    if (entry.entries.length > 1) {
      const primaryCount = entry.entries.filter((e) => !e.secondary).length;
      const secondaryCount = entry.entries.length - primaryCount;
      // Intentional single shorthand + single explicit refinement (e.g. `text:sm leading:relaxed`)
      if (primaryCount === 1 && secondaryCount === 1) {
        continue;
      }
      const tokens = entry.entries.map((e) => e.token);
      conflicts.push({
        property: entry.property,
        scope: entry.scope,
        tokens,
        winner: tokens[tokens.length - 1],
      });
    }
  }
  return conflicts;
}

/**
 * Detects same-scope CSS property conflicts among utilities in a single `data-sf` attribute string
 * (e.g. `pad:4 pad:8` both writing `padding` in `sf.utilities`).
 */
/**
 * Detects same-scope CSS property conflicts within a single `data-sf` attribute string
 * (e.g. `pad:4 pad:8` or `hover:bg:primary hover:bg:accent`) and identifies the winning token.
 */
export function findAttributeConflicts(attrString: string): StarfallAttributeConflict[] {
  const expanded = tokenizeAttributeValue(attrString).flatMap((t) => expandGroupedTokens(t));
  return findConflictsInExpandedTokens(expanded);
}

/**
 * Performs a full explanation, same-scope CSS property conflict analysis, optional auto-fix
 * suggestion, and isolated CSS preview for a single `data-sf` attribute string.
 */
export function analyzeStarfallAttribute(
  attrString: string,
  starfallSource: string | string[] = '',
  options: { imports?: StarfallImportResolver; attribute?: string } = {}
): StarfallAttributeAnalysis {
  const ast = parseStarfall(starfallSource, { imports: options.imports });
  const typegen = generateTypesFromAst(ast, {
    attribute: options.attribute,
    augmentJsx: false,
  });
  const expanded = tokenizeAttributeValue(attrString).flatMap(expandGroupedTokens);
  const tokens = explainExpandedTokens(expanded, typegen);
  const ok = !tokens.some((t) => t.layer === 'unknown');
  const conflicts = findConflictsInExpandedTokens(expanded);

  const { templateMap } = getTypegenIndex(typegen);
  const referencedTemplates = new Set<string>();
  for (const tok of expanded) {
    if (templateMap.has(tok)) {
      referencedTemplates.add(tok);
    } else {
      const m = PARAM_CALL_RE.exec(tok);
      if (m && templateMap.has(m[1])) {
        referencedTemplates.add(m[1]);
      }
    }
  }

  const compiled = compileStarfallAst(ast, {
    attribute: options.attribute,
    includeReset: false,
    includeTheme: false,
    tokens: expanded,
    onlyTemplates: [...referencedTemplates],
  });

  let fixed: string | undefined;
  if (!ok) {
    const repaired = fixStarfallAttributeFromExplained(attrString, tokens);
    if (repaired.replacements.length > 0) {
      fixed = repaired.fixed;
    }
  }

  return { ok, tokens, conflicts, css: compiled.css, ...(fixed ? { fixed } : {}) };
}

export interface StarfallFixResult {
  /** Repaired `data-sf` attribute string (identical to input when no fixes apply). */
  fixed: string;
  /** Applied token replacements in source order. */
  replacements: Array<{ from: string; to: string }>;
  /** Remaining unknown tokens that had no unambiguous suggestion. */
  unresolved: string[];
}

function isTokenLeftBoundary(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch) || ch === '(' || ch === '|' || ch === ',';
}

function isTokenRightBoundary(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch) || ch === ')' || ch === '|' || ch === ',';
}

function replaceTokenBoundary(input: string, from: string, to: string): string | null {
  if (!from) return null;
  let idx = input.indexOf(from);
  while (idx !== -1) {
    if (
      isTokenLeftBoundary(idx > 0 ? input[idx - 1] : undefined) &&
      isTokenRightBoundary(input[idx + from.length])
    ) {
      return `${input.slice(0, idx)}${to}${input.slice(idx + from.length)}`;
    }
    idx = input.indexOf(from, idx + 1);
  }
  return null;
}

function candidateGroupedPrefixes(a: string, b: string): string[] {
  const prefixes: string[] = [];
  let acc = '';
  let restA = a;
  let restB = b;
  while (true) {
    const colonA = restA.indexOf(':');
    const colonB = restB.indexOf(':');
    if (colonA <= 0 || colonA !== colonB) break;
    const headA = restA.slice(0, colonA + 1);
    const headB = restB.slice(0, colonB + 1);
    if (headA !== headB) break;
    acc += headA;
    prefixes.push(acc);
    restA = restA.slice(colonA + 1);
    restB = restB.slice(colonB + 1);
  }
  return prefixes;
}

function candidateDifferingGroupPrefixes(
  fromToken: string,
  toToken: string
): Array<{ fromPrefix: string; toPrefix: string }> {
  const pairs: Array<{ fromPrefix: string; toPrefix: string }> = [];
  let fromRest = fromToken;
  let toRest = toToken;

  while (true) {
    let colonFrom = fromRest.indexOf(':');
    while (colonFrom > 0) {
      const suffix = fromRest.slice(colonFrom + 1);
      if (suffix.length > 0 && toRest.endsWith(`:${suffix}`)) {
        const fromPrefix = fromRest.slice(0, colonFrom + 1);
        const toPrefix = toRest.slice(0, toRest.length - suffix.length);
        if (fromPrefix !== toPrefix) {
          pairs.push({ fromPrefix, toPrefix });
        }
      }
      colonFrom = fromRest.indexOf(':', colonFrom + 1);
    }

    const headA = fromRest.indexOf(':');
    const headB = toRest.indexOf(':');
    if (headA <= 0 || headA !== headB) break;
    if (fromRest.slice(0, headA + 1) !== toRest.slice(0, headB + 1)) break;
    fromRest = fromRest.slice(headA + 1);
    toRest = toRest.slice(headB + 1);
  }

  return pairs;
}

function replaceGroupPrefix(input: string, fromPrefix: string, toPrefix: string): string | null {
  const needle = `${fromPrefix}(`;
  let idx = input.indexOf(needle);
  while (idx !== -1) {
    const prev = idx > 0 ? input[idx - 1] : undefined;
    if (isTokenLeftBoundary(prev) || prev === ':') {
      return `${input.slice(0, idx)}${toPrefix}(${input.slice(idx + needle.length)}`;
    }
    idx = input.indexOf(needle, idx + 1);
  }
  return null;
}

function fixStarfallAttributeFromExplained(
  attrValue: string,
  explained: StarfallExplainedToken[]
): StarfallFixResult {
  let fixed = attrValue;
  const replacements: Array<{ from: string; to: string }> = [];
  const unresolved: string[] = [];
  const coveredGroupPrefixes = new Set<string>();

  for (const item of explained) {
    if (item.layer !== 'unknown') continue;
    if (!item.suggestion) {
      unresolved.push(item.token);
      continue;
    }

    const directReplaced = replaceTokenBoundary(fixed, item.token, item.suggestion);
    if (directReplaced !== null) {
      fixed = directReplaced;
      replacements.push({ from: item.token, to: item.suggestion });
      continue;
    }

    // Handle typos nested inside grouped modifiers e.g. `hover:(lfit bg:primry/20)` or `@md:(hover:(lfit))`
    let matchedGrouped = false;
    for (const modPrefix of candidateGroupedPrefixes(item.token, item.suggestion)) {
      const bareFrom = item.token.slice(modPrefix.length);
      const bareTo = item.suggestion.slice(modPrefix.length);
      const groupedReplaced = replaceTokenBoundary(fixed, bareFrom, bareTo);
      if (groupedReplaced !== null) {
        fixed = groupedReplaced;
        replacements.push({ from: item.token, to: item.suggestion });
        matchedGrouped = true;
        break;
      }
    }
    if (matchedGrouped) continue;

    // Handle typos in the grouped modifier prefix itself e.g. `hver:(lift ring:accent)` or `@md:(hver:(lift))`
    const differingPrefixes = candidateDifferingGroupPrefixes(item.token, item.suggestion);
    for (const { fromPrefix, toPrefix } of differingPrefixes) {
      const prefixReplaced = replaceGroupPrefix(fixed, fromPrefix, toPrefix);
      if (prefixReplaced !== null) {
        fixed = prefixReplaced;
        replacements.push({ from: fromPrefix, to: toPrefix });
        coveredGroupPrefixes.add(`${fromPrefix}\0${toPrefix}`);
        matchedGrouped = true;
        break;
      }
    }
    if (matchedGrouped) continue;

    if (
      differingPrefixes.some(({ fromPrefix, toPrefix }) =>
        coveredGroupPrefixes.has(`${fromPrefix}\0${toPrefix}`)
      )
    ) {
      continue;
    }

    unresolved.push(item.token);
  }

  return { fixed, replacements, unresolved };
}

/**
 * Automatically repairs typo tokens inside a `data-sf` attribute string using
 * context-aware `explainStarfall` suggestions while preserving `|` dividers,
 * whitespace, and grouped modifier parentheses like `hover:(lfit padd:6)`.
 */
export function fixStarfallAttribute(
  attrValue: string,
  sourceOrTypegen: string | string[] | StarfallTypegenResult = ''
): StarfallFixResult {
  const explained = explainStarfall(attrValue, sourceOrTypegen);
  return fixStarfallAttributeFromExplained(attrValue, explained);
}

/**
 * Validates a single `data-sf` attribute string against a generated Starfall schema
 * and built-in utilities, returning Levenshtein "Did you mean?" warnings for typos.
 */
export function validateStarfallAttribute(
  attrValue: string,
  typegen: StarfallTypegenResult,
  location?: { file?: string; line?: number; column?: number }
): StarfallDiagnostic[] {
  return explainStarfall(attrValue, typegen)
    .filter((item) => item.layer === 'unknown')
    .map((item) => ({
      level: 'warning',
      code: item.code ?? 'SF_UNKNOWN_UTILITY',
      token: item.token,
      suggestion: item.suggestion,
      ...(location ?? {}),
      message: item.detail,
    }));
}

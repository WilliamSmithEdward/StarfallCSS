import { parseStarfall } from '../parser.js';
import type {
  AbstractMemberDecl,
  InterfaceNode,
  StarfallAST,
  StarfallImportResolver,
  StarfallLayerTier,
  TemplateNode,
} from '../types.js';
import { KNOWN_UTILITY_EXAMPLES } from '../utilities.js';

export interface TemplateChildContract {
  target: string;
  kind: 'template' | 'slot';
  required: boolean;
  /** Companion child targets when `kind === 'template'` and the child template declares its own slots/children. */
  children?: string[];
}

export interface TemplateSchemaEntry {
  name: string;
  isAbstract?: boolean;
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
      ...(node.isAbstract ? { isAbstract: true } : {}),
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
  const concreteSchema = schema.filter((s) => !s.isAbstract);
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
  /** Emit `declare module 'starfallcss/helper'` augmentation connecting `sf.template`, `sf.slot`, `sfSlot`, `sf.set`, and `sf.state` (`#150`). Defaults to true. */
  augmentHelper?: boolean;
  /** HTML attribute name to augment in global JSX `HTMLAttributes`. Defaults to `'data-sf'`. */
  attribute?: string;
  /** Emit `declare global` React/JSX/Svelte `HTMLAttributes` augmentation for the Starfall attribute. Defaults to true. */
  augmentJsx?: boolean;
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

export function resolveInterfaceEntries(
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
      } else if (req.kind === 'property' && req.property) {
        const propText = req.value !== undefined ? `${req.property}: ${req.value}` : req.property;
        requires.add(req.targetSlot ? `${propText} on @slot ${req.targetSlot}` : propText);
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
    if (tpl.isAbstract) continue;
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
    .filter((entry) => !entry.isAbstract)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const abstractEntries = scopedSchema
    .filter((entry) => entry.isAbstract)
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

  if (options.augmentJsx !== false) {
    const escapedAttr = escapeTsString(options.attribute ?? 'data-sf');
    lines.push(
      '',
      '/** Suggested attribute value union providing JSX autocomplete while allowing inline utilities. */',
      'export type SfSuggestedAttribute = SfTemplateUsage | SfSlotName | (string & {});',
      '',
      'declare global {',
      '  namespace React {',
      '    interface HTMLAttributes<T> {',
      `      '${escapedAttr}'?: SfSuggestedAttribute;`,
      '    }',
      '  }',
      '  namespace JSX {',
      '    interface HTMLAttributes {',
      `      '${escapedAttr}'?: SfSuggestedAttribute;`,
      '    }',
      '  }',
      '  namespace svelteHTML {',
      '    interface HTMLProps {',
      `      '${escapedAttr}'?: SfSuggestedAttribute;`,
      '    }',
      '  }',
      '}'
    );
  }

  if (options.augmentHelper !== false) {
    lines.push(
      '',
      'type _SfProjectTemplates = SfTemplateName;',
      'type _SfProjectVariants = SfVariantMap;',
      'type _SfProjectSlots = SfSlotMap;',
      'type _SfProjectStates = SfStateMap;',
      '',
      "declare module 'starfallcss/helper' {",
      '  interface SfHelperRegistry {',
      '    templates: _SfProjectTemplates;',
      '    variants: _SfProjectVariants;',
      '    slots: _SfProjectSlots;',
      '    states: _SfProjectStates;',
      '  }',
      '}'
    );
  }

  return {
    dts: `${lines.join('\n')}\n`,
    templates: templateNames,
    abstractTemplates: abstractTemplateNames,
    interfaces: interfaceNames,
    tokens: sortedTokens,
  };
}

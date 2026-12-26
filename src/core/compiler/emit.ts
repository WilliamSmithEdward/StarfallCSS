import { evaluateValueExpression, type ParamScope } from '../filters.js';
import { getAstLocation, MAX_LOOP_ITERATIONS, type AstLocation } from '../parser.js';
import { tokenToCssVarName } from '../theme.js';
import type { SlotNode, StarfallAST, StarfallDiagnostic, VariantNode } from '../types.js';
import { resolveStateSelector } from '../utilities.js';
import {
  detectGradientBackgroundTransition,
  detectInheritedVariantClobber,
  detectSlotHtmlTagCollision,
  detectVariantStateMasking,
} from './checks.js';
import { detectTemplateContrastIssues } from './contrast.js';
import {
  bindMacroParams,
  CSS_ANIMATION_KEYWORDS,
  emitStatementsForSelector,
  expandStatementsInto,
  extractAnimationNamesFromValue,
  parseTemplateCallOverrides,
  resolveContainerThemeTokens,
  type StatementEmitOptions,
} from './emit-statements.js';
import {
  findMatchingVariant,
  flattenSlotStatements,
  mergeSlotLists,
  type ResolvedTemplate,
} from './graph.js';
import {
  attrTokenSelector,
  expandSlotSelector,
  makeValueDiagHandler,
  wrapChunksInAtRule,
  type EmittedDecl,
  type EmittedRuleChunk,
} from './selectors.js';

export {
  bindMacroParams,
  CSS_ANIMATION_KEYWORDS,
  emitStatementsForSelector,
  expandStatementsInto,
  extractAnimationNamesFromValue,
  parseTemplateCallOverrides,
  resolveContainerThemeTokens,
};
export type { StatementEmitOptions };

export interface TemplateEmissionContext {
  ast: StarfallAST;
  attribute: string;
  baseKnownTokens: ReadonlySet<string>;
  palettes: {
    light: Record<string, string>;
    dark: Record<string, string>;
    custom?: Record<string, Record<string, string>>;
  };
  resolvedCache: Map<string, ResolvedTemplate>;
  autoMotionReduce: boolean;
  rtlSelector: 'dir-pseudo' | 'attr' | 'both';
  diagnostics: StarfallDiagnostic[];
  usedKeyframes: Set<string>;
  referencedAnimationNames: Map<string, AstLocation | undefined>;
  contrastThemes?: Record<string, Record<string, string>>;
  templateChunks: EmittedRuleChunk[];
  slotChunks: EmittedRuleChunk[];
  variantChunks: EmittedRuleChunk[];
}

export function emitTemplateRules(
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
    resolvedCache,
    autoMotionReduce,
    rtlSelector,
    diagnostics,
    usedKeyframes,
    templateChunks,
    slotChunks,
    variantChunks,
  } = ctx;

  const effectiveParams = paramOverrides
    ? { ...resolved.params, ...paramOverrides }
    : resolved.params;
  const effectiveVars = varOverrides ? { ...resolved.vars, ...varOverrides } : resolved.vars;

  const tplNode = Object.hasOwn(ast.templates, resolved.name)
    ? ast.templates[resolved.name]
    : undefined;
  if (tplNode && !paramOverrides && !varOverrides) {
    detectVariantStateMasking(tplNode, resolved, diagnostics);
    detectGradientBackgroundTransition(tplNode, resolved, diagnostics);
    detectInheritedVariantClobber(tplNode, resolved, diagnostics);
    detectSlotHtmlTagCollision(tplNode, diagnostics);
    detectTemplateContrastIssues(tplNode, resolved, ctx.palettes, diagnostics, ctx.contrastThemes);
  }
  const tplLoc = tplNode ? getAstLocation(tplNode) : undefined;
  const templateKnownTokens = new Set<string>([
    ...baseKnownTokens,
    ...Object.keys(effectiveVars),
    ...Object.keys(effectiveParams),
  ]);

  const makeEmitOpts = (): StatementEmitOptions => ({
    ast,
    diagnostics,
    usedKeyframes,
    referencedAnimationNames: ctx.referencedAnimationNames,
    palettes: ctx.palettes,
    resolvedCache,
    attribute,
    autoMotionReduce,
    rtlSelector,
    activeMacros: new Set(),
    activeTemplates: new Set([resolved.name]),
    inMotionReduce: false,
    loopBudget: { remaining: MAX_LOOP_ITERATIONS * 8 },
  });

  const varDecls: EmittedDecl[] = Object.entries(effectiveVars)
    .filter(([, v]) => v.trim().length > 0)
    .map(([k, v]) => {
      const cssVar = tokenToCssVarName(k);
      return {
        css: `${cssVar}: ${evaluateValueExpression(
          v,
          effectiveParams,
          makeValueDiagHandler(diagnostics, tplLoc),
          new Set(),
          templateKnownTokens
        )};`,
        loc: tplLoc,
        name: `$${k}`,
      };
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
      makeEmitOpts(),
      '',
      varDecls,
      templateKnownTokens,
      tplLoc,
      resolved.name
    )
  );

  const emitDonutScopedSlots = (
    scopeRootSelector: string,
    slots: SlotNode[] | undefined,
    ownerLoc?: AstLocation
  ): EmittedRuleChunk | null => {
    if (!slots || slots.length === 0) return null;
    const blocks: EmittedRuleChunk[] = [];
    for (const slot of slots) {
      const slotSel = expandSlotSelector(slot.target, attribute);
      const slotLoc = getAstLocation(slot) ?? ownerLoc;
      blocks.push(
        ...emitStatementsForSelector(
          slotSel,
          flattenSlotStatements(slot),
          effectiveParams,
          makeEmitOpts(),
          '  ',
          [],
          templateKnownTokens,
          slotLoc,
          `@slot ${slot.target}`
        )
      );
    }
    return blocks.length > 0
      ? wrapChunksInAtRule(
          `@scope (${scopeRootSelector}) to (${baseSelector})`,
          blocks,
          '',
          blocks[0].loc ?? ownerLoc
        )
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
    return group ? `:is(${vShort}, ${attrTokenSelector(attribute, `${group}:${part}`)})` : vShort;
  };

  for (const st of resolved.states) {
    const stateSelector = `${baseSelector}${resolveStateSelector(st.name) ?? `:${st.name}`}`;
    const stateLoc = getAstLocation(st) ?? tplLoc;
    templateChunks.push(
      ...emitStatementsForSelector(
        stateSelector,
        st.statements,
        effectiveParams,
        makeEmitOpts(),
        '',
        [],
        templateKnownTokens,
        stateLoc
      )
    );

    const scopedStateSlots = emitDonutScopedSlots(stateSelector, st.slots, stateLoc);
    if (scopedStateSlots) variantChunks.push(scopedStateSlots);
  }

  const scopedBaseSlots = emitDonutScopedSlots(baseSelector, effectiveSlots, tplLoc);
  if (scopedBaseSlots) slotChunks.push(scopedBaseSlots);

  for (const variant of resolved.variants) {
    const variantSuffix = variant.name.includes('+')
      ? variant.name
          .split('+')
          .map((p) => buildVariantAtom(p.trim()))
          .join('')
      : buildVariantAtom(variant.name, variant.group);
    const variantSelector = `${baseSelector}${variantSuffix}`;
    const varLoc = getAstLocation(variant) ?? tplLoc;

    variantChunks.push(
      ...emitStatementsForSelector(
        variantSelector,
        variant.statements,
        effectiveParams,
        makeEmitOpts(),
        '',
        [],
        templateKnownTokens,
        varLoc
      )
    );

    const scopedVariantSlots = emitDonutScopedSlots(variantSelector, variant.slots, varLoc);
    if (scopedVariantSlots) variantChunks.push(scopedVariantSlots);
  }
}

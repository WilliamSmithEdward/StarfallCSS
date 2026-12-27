import { splitTopLevel } from '../filters.js';
import { getAstLocation, type AstLocation } from '../parser.js';
import type {
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallDiagnostic,
  TemplateNode,
  VariantNode,
} from '../types.js';
import { resolveStateSelector, resolveUtilityToken } from '../utilities.js';
import { collectTemplateChain, flattenSlotStatements, type ResolvedTemplate } from './graph.js';

function collectTopLevelColorBgProps(statements: RuleStatement[]): {
  hasBg: boolean;
  hasColor: boolean;
} {
  let hasBg = false;
  let hasColor = false;
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      const prop = stmt.property.toLowerCase();
      if (prop === 'background' || prop === 'background-color') hasBg = true;
      else if (prop === 'color') hasColor = true;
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
        for (const [p] of util.declarations) {
          if (p === 'background' || p === 'background-color') hasBg = true;
          else if (p === 'color') hasColor = true;
        }
      }
    }
  }
  return { hasBg, hasColor };
}

function variantHandlesState(variant: VariantNode, stateName: string): boolean {
  const resolvedSel = resolveStateSelector(stateName);
  const needles = [
    `:${stateName}`,
    `aria-${stateName}`,
    `data-${stateName}`,
    `data-state="${stateName}"`,
  ];
  if (resolvedSel) needles.push(resolvedSel);
  for (const stmt of variant.statements) {
    if (stmt.kind === 'nested' && needles.some((needle) => stmt.selector.includes(needle))) {
      return true;
    }
  }
  return false;
}

export function detectVariantStateMasking(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib || tpl.variants.length === 0 || resolved.states.length === 0) return;

  const pairedContrastStates = resolved.states.filter((st) => {
    const props = collectTopLevelColorBgProps(st.statements);
    return props.hasBg && props.hasColor;
  });
  if (pairedContrastStates.length === 0) return;

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  for (const variant of resolved.variants) {
    if (!ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    const varProps = collectTopLevelColorBgProps(variant.statements);
    if (!varProps.hasBg && !varProps.hasColor) continue;

    for (const st of pairedContrastStates) {
      if (variantHandlesState(variant, st.name)) continue;
      const isSplit = varProps.hasBg !== varProps.hasColor;
      const overriddenProp = varProps.hasBg ? 'background' : 'color';
      const stateSelector = resolveStateSelector(st.name) ?? `:${st.name}`;
      const loc = getAstLocation(variant) ?? getAstLocation(tpl);
      diagnostics.push({
        level: 'warning',
        code: 'SF_VARIANT_MASKS_STATE',
        token: variant.name,
        ...(loc ?? {}),
        message: isSplit
          ? `Variant "@variant ${variant.name}" on "${tpl.name}" sets "${overriddenProp}" in @layer sf.variants without handling "@state ${st.name}" (emitted in @layer sf.templates), splitting its color/background contrast pair and risking unreadable text. Define "&${stateSelector} { ... }" inside "@variant ${variant.name}" or use "${st.name}:..." utilities in @layer sf.states.`
          : `Variant "@variant ${variant.name}" on "${tpl.name}" overrides background and color in @layer sf.variants without handling "@state ${st.name}" (emitted in @layer sf.templates). Define "&${stateSelector} { ... }" inside "@variant ${variant.name}" so the state remains visible.`,
      });
    }
  }
}

function isPureGradientShorthand(rawValue: string): boolean {
  const lower = rawValue.trim().toLowerCase();
  if (!lower.includes('gradient(')) return false;
  const layers = splitTopLevel(rawValue, ',');
  const lastLayer = layers[layers.length - 1]?.trim().toLowerCase() ?? '';
  return lastLayer.includes('gradient(');
}

function isSolidBgShorthand(rawValue: string): boolean {
  const lower = rawValue.trim().toLowerCase();
  if (
    !lower ||
    lower === 'none' ||
    lower === 'transparent' ||
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset'
  ) {
    return false;
  }
  return !lower.includes('gradient(') && !lower.includes('url(');
}

function inspectGradientToSolidHover(
  ownerLabel: string,
  token: string,
  baseStatements: RuleStatement[],
  stateEntries: Array<{ label: string; statements: RuleStatement[] }>,
  loc: AstLocation | undefined,
  diagnostics: StarfallDiagnostic[]
): void {
  let basePureGradient = false;
  for (const stmt of baseStatements) {
    if (stmt.kind !== 'declaration') continue;
    const prop = stmt.property.toLowerCase();
    if (prop === 'background') {
      basePureGradient = isPureGradientShorthand(stmt.value);
    } else if (prop === 'background-color') {
      const lower = stmt.value.trim().toLowerCase();
      if (lower && lower !== 'transparent' && lower !== 'initial') {
        basePureGradient = false;
      }
    }
  }
  if (!basePureGradient) return;

  for (const st of stateEntries) {
    for (const stmt of st.statements) {
      if (
        stmt.kind === 'declaration' &&
        stmt.property.toLowerCase() === 'background' &&
        isSolidBgShorthand(stmt.value)
      ) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_GRADIENT_BG_TRANSITION',
          token,
          ...(loc ?? {}),
          message: `${ownerLabel} sets a gradient via "background:" shorthand (resetting background-color to transparent), then switches to a solid "background:" value in "${st.label}". CSS drops the gradient immediately while transitioning background-color from transparent, causing a rollover flash. Use "background-color" (plus an optional translucent "background-image" sheen) in both states instead.`,
        });
        return;
      }
    }
  }
}

export function detectGradientBackgroundTransition(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib) return;
  const tplLoc = getAstLocation(tpl);

  const baseStates: Array<{ label: string; statements: RuleStatement[] }> = resolved.states.map(
    (st) => ({ label: `@state ${st.name}`, statements: st.statements })
  );
  for (const stmt of resolved.statements) {
    if (stmt.kind === 'nested' && stmt.selector.includes('&')) {
      baseStates.push({ label: stmt.selector, statements: stmt.statements });
    }
  }
  inspectGradientToSolidHover(
    `Template "${tpl.name}"`,
    tpl.name,
    resolved.statements,
    baseStates,
    tplLoc,
    diagnostics
  );

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  for (const variant of resolved.variants) {
    if (!ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    const nestedStates = variant.statements
      .filter(
        (s): s is Extract<RuleStatement, { kind: 'nested' }> =>
          s.kind === 'nested' && s.selector.includes('&')
      )
      .map((s) => ({ label: s.selector, statements: s.statements }));
    if (nestedStates.length === 0) continue;
    inspectGradientToSolidHover(
      `Variant "@variant ${variant.name}" on "${tpl.name}"`,
      variant.name,
      variant.statements,
      nestedStates,
      getAstLocation(variant) ?? tplLoc,
      diagnostics
    );
  }
}

function statementSetsBorderRadius(stmt: RuleStatement): boolean {
  if (stmt.kind === 'declaration') {
    const p = stmt.property.toLowerCase();
    return p === 'border-radius' || (p.startsWith('border-') && p.endsWith('-radius'));
  }
  if (stmt.kind === 'apply') {
    for (const tok of stmt.tokens) {
      const util = resolveUtilityToken(tok);
      if (!util) continue;
      if (util.declarations.some(([p]) => p === 'border-radius')) return true;
    }
  }
  return false;
}

export function detectInheritedVariantClobber(
  tpl: TemplateNode,
  resolved: ResolvedTemplate,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib || !tpl.extends) return;

  const ownBlocksSetRadius =
    tpl.baseStatements.some(statementSetsBorderRadius) ||
    tpl.blockOrder.some((b) => tpl.blocks[b]?.statements.some(statementSetsBorderRadius));
  if (!ownBlocksSetRadius) return;

  const ownVariantKeys = new Set(tpl.variants.map((v) => `${v.group ?? ''}::${v.name}`));
  const clobbering: string[] = [];
  let radiusHookVar: string | null = null;
  for (const variant of resolved.variants) {
    if (ownVariantKeys.has(`${variant.group ?? ''}::${variant.name}`)) continue;
    if (variant.name === 'icon') continue;
    if (variant.statements.some(statementSetsBorderRadius)) {
      clobbering.push(variant.name);
      if (!radiusHookVar) {
        for (const stmt of variant.statements) {
          if (stmt.kind === 'declaration' && stmt.property.toLowerCase() === 'border-radius') {
            const varMatch = /var\(\s*(--sf-[a-zA-Z0-9_-]+)/.exec(stmt.value);
            if (varMatch) radiusHookVar = varMatch[1];
          }
        }
      }
    }
  }

  if (clobbering.length > 0) {
    const hookHint = radiusHookVar
      ? ` Set "${radiusHookVar}: ...;" in "@block layout" (or "@vars") to customize every size variant at once, or override`
      : ' Override';
    diagnostics.push({
      level: 'warning',
      code: 'SF_INHERITED_VARIANT_CLOBBER',
      token: tpl.name,
      ...(getAstLocation(tpl) ?? {}),
      message: `Template "${tpl.name}" customizes "border-radius" in @layer sf.templates, but inherited parent variant(s) (${clobbering.join(', ')}) from "${tpl.extends}" override "border-radius" in higher-priority @layer sf.variants.${hookHint} those variants with "@parent; border-radius: ...;" to preserve your radius.`,
    });
  }
}

function collectDirectPropertySet(
  statements: ReadonlyArray<RuleStatement>
): Map<string, AstLocation | undefined> {
  const props = new Map<string, AstLocation | undefined>();
  for (const stmt of statements) {
    if (stmt.kind === 'declaration') {
      props.set(stmt.property.trim().toLowerCase(), getAstLocation(stmt));
    } else if (stmt.kind === 'apply') {
      const loc = getAstLocation(stmt);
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
        for (const [p] of util.declarations) {
          props.set(p.toLowerCase(), loc);
        }
      }
    }
  }
  return props;
}

function blockPropShadowsBaseProp(blockProp: string, baseProp: string): boolean {
  if (blockProp === baseProp) return true;
  if (blockProp === 'background' && baseProp.startsWith('background-')) return true;
  if (blockProp === 'border' && baseProp.startsWith('border-')) return true;
  if (
    blockProp === 'border-radius' &&
    baseProp.startsWith('border-') &&
    baseProp.endsWith('-radius')
  ) {
    return true;
  }
  if (blockProp === 'padding' && baseProp.startsWith('padding-')) return true;
  if (blockProp === 'margin' && baseProp.startsWith('margin-')) return true;
  if (
    blockProp === 'inset' &&
    (baseProp === 'top' || baseProp === 'right' || baseProp === 'bottom' || baseProp === 'left')
  ) {
    return true;
  }
  if (blockProp === 'overflow' && (baseProp === 'overflow-x' || baseProp === 'overflow-y')) {
    return true;
  }
  if (blockProp === 'gap' && (baseProp === 'row-gap' || baseProp === 'column-gap')) {
    return true;
  }
  return false;
}

export function detectSubclassBlockShadowing(
  tpl: TemplateNode,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib || !tpl.extends || tpl.baseStatements.length === 0) return;

  const baseProps = collectDirectPropertySet(tpl.baseStatements);
  if (baseProps.size === 0) return;

  const chain = collectTemplateChain(tpl, ast, []);
  const ancestors = chain.slice(0, -1);
  if (ancestors.length === 0) return;

  const inheritedBlocks = new Map<string, Set<string>>();
  for (const anc of ancestors) {
    for (const bName of anc.blockOrder) {
      const blk = Object.hasOwn(anc.blocks, bName) ? anc.blocks[bName] : undefined;
      if (!blk) continue;
      const props = collectDirectPropertySet(blk.statements);
      if (!inheritedBlocks.has(bName)) {
        inheritedBlocks.set(bName, new Set(props.keys()));
      } else {
        const hasParent = blk.statements.some((s) => s.kind === 'parent');
        const nextSet = hasParent ? new Set(inheritedBlocks.get(bName)) : new Set<string>();
        for (const p of props.keys()) nextSet.add(p);
        inheritedBlocks.set(bName, nextSet);
      }
    }
  }

  const reported = new Set<string>();
  const tplLoc = getAstLocation(tpl);
  for (const [baseProp, baseLoc] of baseProps) {
    for (const [bName, blkProps] of inheritedBlocks) {
      // If the child explicitly overrides this block without @parent and doesn't emit the conflicting prop, skip
      const childOverride = Object.hasOwn(tpl.blocks, bName) ? tpl.blocks[bName] : undefined;
      let effectiveBlkProps = blkProps;
      if (childOverride) {
        const childProps = collectDirectPropertySet(childOverride.statements);
        const childHasParent = childOverride.statements.some((s) => s.kind === 'parent');
        effectiveBlkProps = childHasParent
          ? new Set([...blkProps, ...childProps.keys()])
          : new Set(childProps.keys());
      }

      for (const blkProp of effectiveBlkProps) {
        if (blockPropShadowsBaseProp(blkProp, baseProp)) {
          const key = `${baseProp}::${bName}`;
          if (reported.has(key)) continue;
          reported.add(key);
          diagnostics.push({
            level: 'warning',
            code: 'SF_SUBCLASS_BLOCK_SHADOW',
            token: baseProp,
            suggestion: `@block ${bName}`,
            ...(baseLoc ?? tplLoc ?? {}),
            message: `Root property "${baseProp}" on subclass "${tpl.name}" is emitted before inherited "@block ${bName}" from "${tpl.extends}" (which declares "${blkProp}") and will be shadowed. Move "${baseProp}" inside "@block ${bName} { @parent; ... }" instead.`,
          });
          break;
        }
      }
    }
  }
}

const FORM_COLLISION_SLOT_TAGS = new Set([
  'label',
  'button',
  'input',
  'select',
  'textarea',
  'form',
]);

const BOX_SLOT_PROPS = new Set([
  'background',
  'background-color',
  'background-image',
  'border',
  'border-radius',
  'width',
  'height',
  'position',
  'padding',
  'box-shadow',
]);

function slotHasBoxOrSurfaceStyling(slot: SlotNode): boolean {
  for (const stmt of flattenSlotStatements(slot)) {
    if (stmt.kind === 'declaration' && BOX_SLOT_PROPS.has(stmt.property.toLowerCase())) {
      return true;
    }
    if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        const util = resolveUtilityToken(tok);
        if (!util) continue;
        if (util.declarations.some(([p]) => BOX_SLOT_PROPS.has(p))) return true;
      }
    }
  }
  return false;
}

export function detectSlotHtmlTagCollision(
  tpl: TemplateNode,
  diagnostics: StarfallDiagnostic[]
): void {
  if (tpl.isStdlib || tpl.slots.length === 0) return;
  const tplLoc = getAstLocation(tpl);
  for (const slot of tpl.slots) {
    for (const part of slot.target.split(',')) {
      const trimmed = part.trim();
      const lead = /^(@?[a-zA-Z][a-zA-Z0-9_-]*)/.exec(trimmed);
      if (!lead) continue;
      const rawName = lead[1];
      if (rawName.startsWith('@')) continue;
      if (FORM_COLLISION_SLOT_TAGS.has(rawName) && slotHasBoxOrSurfaceStyling(slot)) {
        diagnostics.push({
          level: 'warning',
          code: 'SF_SLOT_HTML_TAG_COLLISION',
          token: rawName,
          suggestion: `@${rawName}`,
          ...(getAstLocation(slot) ?? tplLoc ?? {}),
          message: `Slot "@slot ${rawName}" on "${tpl.name}" matches bare HTML <${rawName}> elements as well as data-sf="@${rawName}", risking unintended styling on native <${rawName}> controls. Prefix with "@" ("@slot @${rawName}") or use a specific slot name.`,
        });
      }
    }
  }
}

import { expandGroupedTokens, tokenizeAttributeValue } from '../extractor.js';
import { splitTopLevel } from '../filters.js';
import { DEFAULT_BREAKPOINTS, isUnsafeKey } from '../theme.js';
import type {
  BlockNode,
  RuleStatement,
  SlotNode,
  StarfallDiagnostic,
  StarfallLayerTier,
} from '../types.js';
import { DEFAULT_CONTAINERS } from '../utilities.js';
import {
  extractDirectiveArg,
  locFromCtx,
  MAX_LOOP_ITERATIONS,
  setAstLocation,
  splitBlockItems,
  STARFALL_LAYER_MAP,
  type AstLocation,
  type ParseSourceContext,
  type SegmentItem,
} from './scanner.js';

export function parseLayeredCssDirective(
  header: string
): { isRawDirective: boolean; rawTier: string; tier?: StarfallLayerTier } | null {
  if (header === '@raw') {
    return { isRawDirective: true, rawTier: 'utilities', tier: 'utilities' };
  }
  if (header.startsWith('@raw(')) {
    if (header.endsWith(')')) {
      const rawTier = header.slice('@raw('.length, -1).trim() || 'utilities';
      return { isRawDirective: true, rawTier, tier: STARFALL_LAYER_MAP.get(rawTier) };
    }
    return { isRawDirective: true, rawTier: header.slice('@raw'.length).trim() };
  }
  const rawArg = extractDirectiveArg(header, '@raw');
  if (rawArg !== null) {
    return { isRawDirective: true, rawTier: rawArg, tier: STARFALL_LAYER_MAP.get(rawArg) };
  }
  const layerArg = extractDirectiveArg(header, '@layer');
  if (layerArg !== null) {
    return { isRawDirective: false, rawTier: layerArg, tier: STARFALL_LAYER_MAP.get(layerArg) };
  }
  return null;
}

export function normalizeContainerQueryCondition(rawCond: string): string {
  const trimmed = rawCond.trim();
  const inner =
    trimmed.startsWith('(') && trimmed.endsWith(')') ? trimmed.slice(1, -1).trim() : trimmed;
  const cmpMatch = /^(<=|>=|<|>)\s*(\S.*)$/.exec(inner);
  if (cmpMatch) {
    return `(width ${cmpMatch[1]} ${cmpMatch[2].trim()})`;
  }
  if (Object.hasOwn(DEFAULT_CONTAINERS, inner)) {
    return `(min-width: ${DEFAULT_CONTAINERS[inner]})`;
  }
  if (Object.hasOwn(DEFAULT_CONTAINERS, `cq-${inner}`)) {
    return `(min-width: ${DEFAULT_CONTAINERS[`cq-${inner}`]})`;
  }
  return trimmed.startsWith('(') ? trimmed : `(${trimmed})`;
}

export function expandBlockNestedHeader(header: string): string {
  // Unified `@sm { ... }`, `@md { ... }`, `@lg { ... }`, and `@media md { ... }`
  const directBpMatch = header.match(/^@(?:media\s+)?([a-zA-Z0-9]+)$/);
  if (directBpMatch && Object.hasOwn(DEFAULT_BREAKPOINTS, directBpMatch[1])) {
    return `@media (min-width: ${DEFAULT_BREAKPOINTS[directBpMatch[1]]})`;
  }
  // Unified `@cq-md { ... }`, `@container md { ... }`, and `@container cq-md { ... }`
  const cqMatch =
    header.match(/^@(?:container\s+)?(cq-[a-zA-Z0-9_-]+)$/) ??
    header.match(/^@container\s+([a-zA-Z0-9_-]+)$/);
  if (cqMatch) {
    const key = cqMatch[1].startsWith('cq-') ? cqMatch[1] : `cq-${cqMatch[1]}`;
    if (Object.hasOwn(DEFAULT_CONTAINERS, key)) {
      return `@container (min-width: ${DEFAULT_CONTAINERS[key]})`;
    }
  }
  // Named / comparison container queries (#117 & #118):
  // `@cq(sidebar < 420px)`, `@cq sidebar (< 420px)`, `@cq (< 420px)`, `@cq sidebar sm`, `@container sidebar (< 420px)`
  const cqCallMatch = /^@cq\(([^)]+)\)$/.exec(header);
  if (cqCallMatch) {
    const inside = cqCallMatch[1].trim();
    const namedCmp = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+(<=|>=|<|>)\s+(\S.*)$/.exec(inside);
    if (namedCmp) {
      return `@container ${namedCmp[1]} (width ${namedCmp[2]} ${namedCmp[3].trim()})`;
    }
    const namedThreshold = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+([a-zA-Z0-9_$.-]+)$/.exec(inside);
    if (namedThreshold) {
      const cond = normalizeContainerQueryCondition(namedThreshold[2]);
      return `@container ${namedThreshold[1]} ${cond}`;
    }
    return `@container ${normalizeContainerQueryCondition(inside)}`;
  }
  const cqSpaceMatch = /^@(?:cq|container)\s+(\S[\s\S]*)$/.exec(header);
  if (cqSpaceMatch) {
    const rest = cqSpaceMatch[1].trim();
    const namedParen = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+(\([\s\S]+\))$/.exec(rest);
    if (namedParen) {
      return `@container ${namedParen[1]} ${normalizeContainerQueryCondition(namedParen[2])}`;
    }
    const anonParen = /^(\([\s\S]+\))$/.exec(rest);
    if (anonParen) {
      return `@container ${normalizeContainerQueryCondition(anonParen[1])}`;
    }
    const namedSize = /^([a-zA-Z_][a-zA-Z0-9_-]*)\s+([a-zA-Z0-9_$.-]+)$/.exec(rest);
    if (namedSize) {
      const cond = normalizeContainerQueryCondition(namedSize[2]);
      return `@container ${namedSize[1]} ${cond}`;
    }
  }
  // Script-aware `@lang(ur)` or `@lang(hi, mr, bn, te, ar, arz)` (#118)
  const langMatch = /^@lang\(([^)]+)\)$/.exec(header);
  if (langMatch) {
    const langs = langMatch[1]
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
    if (langs.length === 1) {
      return `&:lang(${langs[0]})`;
    }
    if (langs.length > 1) {
      return `&:where(${langs.map((l) => `:lang(${l})`).join(', ')})`;
    }
  }
  // Support shorthand `@dark { ... }` and `@light { ... }` inside templates
  if (header === '@dark') {
    return ':where([data-theme="dark"], :host([data-theme="dark"]), .dark) &';
  }
  if (header === '@light') {
    return ':where([data-theme="light"], :host([data-theme="light"]), .light) &';
  }
  if (header === '@starting' || header === '@starting-style') {
    return '@starting-style';
  }
  if (header === '@print') {
    return '@media print';
  }
  if (header === '@motion-safe') {
    return '@media (prefers-reduced-motion: no-preference)';
  }
  if (header === '@motion-reduce') {
    return '@media (prefers-reduced-motion: reduce)';
  }
  if (header === '@forced-colors') {
    return '@media (forced-colors: active)';
  }
  if (header === '@contrast-more') {
    return '@media (prefers-contrast: more)';
  }
  if (header === '@contrast-less') {
    return '@media (prefers-contrast: less)';
  }
  if (header === '@rtl' || header === '@ltr') {
    return header;
  }
  return header;
}

/**
 * Computes and validates static iteration bounds for a `@for` loop.
 * Returns the sequence of integer values on success, or an error message if bounds are invalid or exceed `MAX_LOOP_ITERATIONS`.
 */
export function evaluateForLoopBounds(
  fromRaw: string,
  toRaw: string,
  inclusive: boolean,
  stepRaw: string | undefined
): { values: number[] } | { error: string } {
  const fromVal = Number(fromRaw.trim());
  const toVal = Number(toRaw.trim());
  const stepVal = stepRaw !== undefined && stepRaw.trim() !== '' ? Number(stepRaw.trim()) : 1;

  if (!Number.isInteger(fromVal) || !Number.isInteger(toVal) || !Number.isInteger(stepVal)) {
    return {
      error: `Invalid @for bounds ("${fromRaw}" to "${toRaw}"${stepRaw ? ` step "${stepRaw}"` : ''}): start, end, and step must be integers.`,
    };
  }
  if (stepVal === 0) {
    return { error: 'Invalid @for step: step must be non-zero.' };
  }
  if (stepVal > 0 && fromVal > toVal) {
    return {
      error: `Invalid @for range: start (${fromVal}) exceeds end (${toVal}) with positive step ${stepVal}.`,
    };
  }
  if (stepVal < 0 && fromVal < toVal) {
    return {
      error: `Invalid @for range: start (${fromVal}) is less than end (${toVal}) with negative step ${stepVal}.`,
    };
  }

  const distance = Math.abs(toVal - fromVal);
  const absStep = Math.abs(stepVal);
  let count: number;
  if (inclusive) {
    count = Math.floor(distance / absStep) + 1;
  } else {
    count = distance === 0 ? 0 : Math.ceil(distance / absStep);
  }

  if (count > MAX_LOOP_ITERATIONS) {
    return {
      error: `@for loop exceeds the maximum static bound of ${MAX_LOOP_ITERATIONS} iterations (requested ${count}).`,
    };
  }

  const values: number[] = [];
  if (stepVal > 0) {
    for (let cur = fromVal; inclusive ? cur <= toVal : cur < toVal; cur += stepVal) {
      values.push(cur);
    }
  } else {
    for (let cur = fromVal; inclusive ? cur >= toVal : cur > toVal; cur += stepVal) {
      values.push(cur);
    }
  }
  return { values };
}

const FOR_FROM_RE =
  /^\$([a-zA-Z_][a-zA-Z0-9_-]*)\s+from\s+(\S+)\s+(to|through|until)\s+(\S+)(?:\s+step\s+(\S+))?$/;
const FOR_RANGE_RE = /^\$([a-zA-Z_][a-zA-Z0-9_-]*)\s+in\s+([^\s.]+)\.\.(\S+)(?:\s+step\s+(\S+))?$/;
const EACH_IN_RE = /^\$([a-zA-Z_][a-zA-Z0-9_-]*)\s+in\s+(\S[\s\S]*)$/;

export function parseNestedBlockStatement(
  item: SegmentItem,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext
): RuleStatement | null {
  const loc = locFromCtx(ctx, item.line, item.column);
  const bodyStart = item.bodyLine ?? item.line;
  const bodyCol = item.bodyColumn ?? 1;

  const forArg = extractDirectiveArg(item.header, '@for');
  if (forArg !== null) {
    const fromMatch = FOR_FROM_RE.exec(forArg);
    const rangeMatch = fromMatch ? null : FOR_RANGE_RE.exec(forArg);
    if (!fromMatch && !rangeMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `Malformed @for header "${item.header}". Expected "@for $i from 0 to 8 { ... }" or "@for $i in 0..8 { ... }".`,
      });
      return null;
    }

    const variable = (fromMatch ? fromMatch[1] : rangeMatch![1]).trim();
    if (isUnsafeKey(variable)) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: variable,
        ...loc,
        message: `Invalid @for variable name "$${variable}".`,
      });
      return null;
    }

    const from = (fromMatch ? fromMatch[2] : rangeMatch![2]).trim();
    const inclusive = fromMatch ? fromMatch[3] !== 'until' : true;
    const to = (fromMatch ? fromMatch[4] : rangeMatch![3]).trim();
    const step = (fromMatch ? fromMatch[5] : rangeMatch![4])?.trim();

    // Validate literal numeric bounds immediately at parse time
    if (!from.includes('$') && !to.includes('$') && !(step && step.includes('$'))) {
      const checked = evaluateForLoopBounds(from, to, inclusive, step);
      if ('error' in checked) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_LOOP',
          token: item.header,
          ...loc,
          message: checked.error,
        });
      }
    }

    return setAstLocation<RuleStatement>(
      {
        kind: 'for',
        variable,
        from,
        to,
        inclusive,
        ...(step ? { step } : {}),
        statements: parseRuleStatements(item.body ?? '', diagnostics, ctx, bodyStart),
      },
      loc
    );
  }

  const eachArg = extractDirectiveArg(item.header, '@each');
  if (eachArg !== null) {
    const eachMatch = EACH_IN_RE.exec(eachArg);
    if (!eachMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `Malformed @each header "${item.header}". Expected "@each $item in a, b, c { ... }".`,
      });
      return null;
    }

    const variable = eachMatch[1].trim();
    if (isUnsafeKey(variable)) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: variable,
        ...loc,
        message: `Invalid @each variable name "$${variable}".`,
      });
      return null;
    }

    const rawList = eachMatch[2].trim();
    const values = (
      rawList.includes(',') ? splitTopLevel(rawList, ',') : splitTopLevel(rawList, ' ')
    )
      .map((v) => v.trim())
      .filter(Boolean);

    if (values.length === 0) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `@each loop "${item.header}" has an empty value list.`,
      });
      return null;
    }

    if (values.length > MAX_LOOP_ITERATIONS) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_LOOP',
        token: item.header,
        ...loc,
        message: `@each loop exceeds the maximum static bound of ${MAX_LOOP_ITERATIONS} items (got ${values.length}).`,
      });
    }

    return setAstLocation<RuleStatement>(
      {
        kind: 'each',
        variable,
        values,
        statements: parseRuleStatements(item.body ?? '', diagnostics, ctx, bodyStart),
      },
      loc
    );
  }

  return setAstLocation<RuleStatement>(
    {
      kind: 'nested',
      selector: expandBlockNestedHeader(item.header),
      statements: parseRuleStatements(item.body ?? '', diagnostics, ctx, bodyStart, bodyCol),
    },
    loc
  );
}

export function parseUseTargets(
  useArg: string,
  loc: AstLocation,
  diagnostics: StarfallDiagnostic[]
): Array<Extract<RuleStatement, { kind: 'use' }>> {
  const entries = splitTopLevel(useArg, ',').filter(Boolean);
  const out: Array<Extract<RuleStatement, { kind: 'use' }>> = [];

  for (const entry of entries) {
    const trimmed = entry.trim();
    const parenIdx = trimmed.indexOf('(');
    if (parenIdx === -1) {
      out.push(setAstLocation({ kind: 'use', name: trimmed }, loc));
    } else if (trimmed.endsWith(')')) {
      const name = trimmed.slice(0, parenIdx).trim();
      const argsStr = trimmed.slice(parenIdx + 1, -1).trim();
      const args = argsStr ? splitTopLevel(argsStr, ',') : [];
      out.push(setAstLocation({ kind: 'use', name, args }, loc));
    } else {
      diagnostics.push({
        level: 'warning',
        code: 'SF_INVALID_INCLUDE',
        token: `@use ${trimmed}`,
        ...loc,
        message: `Malformed @use directive: "@use ${trimmed}"`,
      });
    }
  }
  return out;
}

export function parseRuleStatementItems(
  item: SegmentItem,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext
): RuleStatement[] {
  if (item.type === 'block') {
    const nested = parseNestedBlockStatement(item, diagnostics, ctx);
    return nested ? [nested] : [];
  }

  const loc = locFromCtx(ctx, item.line, item.column);
  const text = item.header;
  if (text === '@parent') {
    return [setAstLocation<RuleStatement>({ kind: 'parent' }, loc)];
  }

  const contrastBgArg = extractDirectiveArg(text, '@contrast-bg');
  if (contrastBgArg !== null && contrastBgArg.trim()) {
    return [
      setAstLocation<RuleStatement>({ kind: 'contrast-bg', value: contrastBgArg.trim() }, loc),
    ];
  }

  if (text === '@contrast-ignore') {
    return [setAstLocation<RuleStatement>({ kind: 'contrast-ignore' }, loc)];
  }
  const contrastRoleArg = extractDirectiveArg(text, '@contrast-role');
  if (contrastRoleArg !== null && /^non-text$/i.test(contrastRoleArg.trim())) {
    return [setAstLocation<RuleStatement>({ kind: 'contrast-ignore' }, loc)];
  }

  const applyArg = extractDirectiveArg(text, '@apply');
  if (applyArg !== null) {
    const rawTokens = tokenizeAttributeValue(applyArg).flatMap(expandGroupedTokens);
    return [setAstLocation<RuleStatement>({ kind: 'apply', tokens: rawTokens }, loc)];
  }

  const useArg = extractDirectiveArg(text, '@use');
  if (useArg !== null) {
    return parseUseTargets(useArg, loc, diagnostics);
  }

  const includeArg = extractDirectiveArg(text, '@include');
  if (includeArg !== null) {
    const rest = includeArg;
    const parenIdx = rest.indexOf('(');
    if (parenIdx === -1) {
      return [setAstLocation<RuleStatement>({ kind: 'include', name: rest, args: [] }, loc)];
    }
    if (rest.endsWith(')')) {
      const name = rest.slice(0, parenIdx).trim();
      const argsStr = rest.slice(parenIdx + 1, -1).trim();
      const args = argsStr ? splitTopLevel(argsStr, ',') : [];
      return [setAstLocation<RuleStatement>({ kind: 'include', name, args }, loc)];
    }
    diagnostics.push({
      level: 'warning',
      code: 'SF_INVALID_INCLUDE',
      token: text,
      ...loc,
      message: `Malformed @include directive: "${text}"`,
    });
    return [];
  }

  // Standard CSS declaration: `property: value`
  const colonIdx = text.indexOf(':');
  if (colonIdx > 0) {
    const prop = text.slice(0, colonIdx).trim();
    const val = text.slice(colonIdx + 1).trim();
    return [
      setAstLocation<RuleStatement>({ kind: 'declaration', property: prop, value: val }, loc),
    ];
  }

  diagnostics.push({
    level: 'warning',
    code: 'SF_UNRECOGNIZED_STATEMENT',
    token: text,
    ...loc,
    message: `Unrecognized statement in style block: "${text}"`,
  });
  return [];
}

export function parseSlotTargetAndRequired(rawTarget: string): {
  target: string;
  required: boolean;
} {
  const trimmed = rawTarget.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('required') && trimmed.length > 8 && trimmed[8].trim() === '') {
    const rest = trimmed.slice(8).trim();
    if (rest.length > 0) {
      return { target: rest, required: true };
    }
  }
  if (
    lower.endsWith('required') &&
    trimmed.length > 8 &&
    trimmed[trimmed.length - 9].trim() === ''
  ) {
    const rest = trimmed.slice(0, -8).trim();
    if (rest.length > 0) {
      return { target: rest, required: true };
    }
  }
  return { target: trimmed, required: false };
}

export function parseSlotBody(
  rawTarget: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1
): SlotNode {
  const { target, required } = parseSlotTargetAndRequired(rawTarget);
  const items = splitBlockItems(body, startLine);
  const statements: RuleStatement[] = [];
  const blockOrder: string[] = [];
  const blocksMap = new Map<string, BlockNode>();

  for (const item of items) {
    if (item.type === 'block') {
      const nestedSlotArg =
        item.header === '@slot' ? '' : extractDirectiveArg(item.header, '@slot');
      if (nestedSlotArg !== null) {
        const nestedTarget = parseSlotTargetAndRequired(nestedSlotArg).target || 'child';
        const loc = locFromCtx(ctx, item.line);
        diagnostics.push({
          level: 'error',
          code: 'SF_NESTED_SLOT',
          token: nestedTarget,
          suggestion: `@slot ${nestedTarget}`,
          ...loc,
          message: `Nested "@slot ${nestedTarget}" inside "@slot ${target}" is not supported. Declare "@slot ${nestedTarget}" as a sibling inside the parent @template instead.`,
        });
        continue;
      }
      const blockName = extractDirectiveArg(item.header, '@block');
      if (blockName !== null) {
        if (isUnsafeKey(blockName)) {
          continue;
        }
        if (!blocksMap.has(blockName)) {
          blockOrder.push(blockName);
        }
        const blkNode: BlockNode = {
          name: blockName,
          statements: parseRuleStatements(
            item.body ?? '',
            diagnostics,
            ctx,
            item.bodyLine ?? item.line
          ),
        };
        setAstLocation(blkNode, locFromCtx(ctx, item.line));
        blocksMap.set(blockName, blkNode);
        continue;
      }
    }
    statements.push(...parseRuleStatementItems(item, diagnostics, ctx));
  }

  return setAstLocation(
    {
      target,
      ...(required ? { required: true } : {}),
      statements,
      blockOrder: blockOrder.length > 0 ? blockOrder : undefined,
      blocks: blockOrder.length > 0 ? Object.fromEntries(blocksMap) : undefined,
    },
    locFromCtx(ctx, startLine)
  );
}

export function parseStatementsAndSlots(
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1
): { statements: RuleStatement[]; slots: SlotNode[] } {
  const items = splitBlockItems(body, startLine);
  const statements: RuleStatement[] = [];
  const slots: SlotNode[] = [];

  for (const item of items) {
    const slotTarget = item.type === 'block' ? extractDirectiveArg(item.header, '@slot') : null;
    if (slotTarget !== null) {
      slots.push(
        parseSlotBody(slotTarget, item.body ?? '', diagnostics, ctx, item.bodyLine ?? item.line)
      );
    } else {
      statements.push(...parseRuleStatementItems(item, diagnostics, ctx));
    }
  }

  return { statements, slots };
}

export function parseRuleStatements(
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  startLine: number = 1,
  startCol: number = 1
): RuleStatement[] {
  const items = splitBlockItems(body, startLine, startCol);
  const statements: RuleStatement[] = [];

  for (const item of items) {
    statements.push(...parseRuleStatementItems(item, diagnostics, ctx));
  }

  return statements;
}

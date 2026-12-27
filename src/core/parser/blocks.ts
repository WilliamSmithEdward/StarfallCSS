import { isUnsafeKey } from '../theme.js';
import type {
  AbstractMemberDecl,
  BlockNode,
  ContainsContract,
  InterfaceMember,
  InterfaceNode,
  InterfaceRequirement,
  MacroNode,
  PropertyRuleNode,
  StarfallDiagnostic,
  StateNode,
  TemplateNode,
  TemplateParam,
  ThemeBlock,
  VariantNode,
} from '../types.js';
import {
  extractDirectiveArg,
  getThemeTokenLocations,
  locFromCtx,
  parseParamList,
  setAstLocation,
  splitBlockItems,
  splitNameAndBalancedParams,
  THEME_TOKEN_LOCATIONS,
  type AstLocation,
  type ParseSourceContext,
  type SegmentItem,
} from './scanner.js';
import {
  parseNestedBlockStatement,
  parseRuleStatementItems,
  parseRuleStatements,
  parseSlotBody,
  parseStatementsAndSlots,
  parseUseTargets,
} from './statements.js';

export function parseThemeBlock(
  header: string,
  body: string,
  ctx: ParseSourceContext = { lineDelta: 0 },
  bodyStartLine: number = 1,
  bodyStartCol: number = 1
): ThemeBlock {
  const rest = header.slice('@theme'.length).trim().toLowerCase();
  const mode: ThemeBlock['mode'] =
    rest === '' || rest === 'default'
      ? 'default'
      : rest === 'dark'
        ? 'dark'
        : rest === 'light'
          ? 'light'
          : rest === 'bridge'
            ? 'bridge'
            : rest === 'all'
              ? 'all'
              : /^[a-z][a-z0-9_:-]*$/.test(rest) && !isUnsafeKey(rest)
                ? rest
                : 'default';

  const tokensMap = new Map<string, string>();
  const tokenLocsMap = new Map<string, AstLocation>();
  const items = splitBlockItems(body, bodyStartLine, bodyStartCol);

  for (const item of items) {
    if (item.type === 'statement') {
      const colonIdx = item.header.indexOf(':');
      if (colonIdx > 0) {
        const key = item.header.slice(0, colonIdx).trim().replace(/^\$/, '');
        if (isUnsafeKey(key)) {
          continue;
        }
        const val = item.header.slice(colonIdx + 1).trim();
        tokensMap.set(key, val);
        tokenLocsMap.set(key, locFromCtx(ctx, item.line, item.column));
      }
    } else if (item.type === 'block') {
      // Allow nested groups in @theme e.g. `color { primary: #6366f1; }`
      const prefix = item.header.replace(/^\$/, '').trim();
      const nested = parseThemeBlock(
        '@theme',
        item.body ?? '',
        ctx,
        item.bodyLine ?? item.line,
        item.bodyColumn ?? 1
      );
      const nestedLocs = getThemeTokenLocations(nested);
      for (const [k, v] of Object.entries(nested.tokens)) {
        const fullKey = `${prefix}.${k}`;
        if (!isUnsafeKey(fullKey)) {
          tokensMap.set(fullKey, v);
          if (Object.hasOwn(nestedLocs, k)) tokenLocsMap.set(fullKey, nestedLocs[k]);
        }
      }
    }
  }

  const block: ThemeBlock = { mode, tokens: Object.fromEntries(tokensMap) };
  THEME_TOKEN_LOCATIONS.set(block, Object.fromEntries(tokenLocsMap));
  return block;
}

export function parseTemplateHeader(
  header: string,
  diagnostics: StarfallDiagnostic[],
  loc?: AstLocation
): {
  name: string;
  isAbstract: boolean;
  params: TemplateParam[];
  extendsName?: string;
  extraTraits: string[];
  implementsList: string[];
} | null {
  // Formats supported:
  // @template card
  // @abstract template base-pane implements xl-panel-surface
  // @template abstract base-pane
  // @template card(pad: 6, tint: $color.primary | alpha(25%))
  // @template glass-card extends card implements xl-resizable, xl-scrollable-list
  // @template glass-btn extends ui-btn, pressable
  let isAbstract = false;
  let rest = header.trim();
  if (/^@abstract\s+(?:template|blueprint)\s+/.test(rest)) {
    isAbstract = true;
    rest = rest.replace(/^@abstract\s+(?:template|blueprint)\s+/, '').trim();
  } else if (/^@(?:template|blueprint)\s+abstract\s+/.test(rest)) {
    isAbstract = true;
    rest = rest.replace(/^@(?:template|blueprint)\s+abstract\s+/, '').trim();
  } else {
    rest = rest.replace(/^@(?:template|blueprint)\s+/, '').trim();
  }

  const parsed = splitNameAndBalancedParams(rest);
  if (!parsed) {
    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_TEMPLATE_HEADER',
      token: header,
      ...(loc ?? {}),
      message: `Invalid @template header: "${header}"`,
    });
    return null;
  }

  let parentsRaw = '';
  let implementsRaw = '';
  if (parsed.remainder) {
    const rem = parsed.remainder.trim();
    const implMatch = /\bimplements\s+/.exec(rem);
    const extMatch = /\bextends\s+/.exec(rem);

    if (!extMatch && !implMatch) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_TEMPLATE_HEADER',
        token: header,
        ...(loc ?? {}),
        message: `Invalid @template header: "${header}"`,
      });
      return null;
    }

    if (extMatch && implMatch) {
      if (extMatch.index < implMatch.index) {
        if (extMatch.index !== 0) {
          diagnostics.push({
            level: 'error',
            code: 'SF_INVALID_TEMPLATE_HEADER',
            token: header,
            ...(loc ?? {}),
            message: `Invalid @template header: "${header}"`,
          });
          return null;
        }
        parentsRaw = rem.slice(extMatch.index + extMatch[0].length, implMatch.index).trim();
        implementsRaw = rem.slice(implMatch.index + implMatch[0].length).trim();
      } else {
        if (implMatch.index !== 0) {
          diagnostics.push({
            level: 'error',
            code: 'SF_INVALID_TEMPLATE_HEADER',
            token: header,
            ...(loc ?? {}),
            message: `Invalid @template header: "${header}"`,
          });
          return null;
        }
        implementsRaw = rem.slice(implMatch.index + implMatch[0].length, extMatch.index).trim();
        parentsRaw = rem.slice(extMatch.index + extMatch[0].length).trim();
      }
    } else if (extMatch) {
      if (extMatch.index !== 0) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_TEMPLATE_HEADER',
          token: header,
          ...(loc ?? {}),
          message: `Invalid @template header: "${header}"`,
        });
        return null;
      }
      parentsRaw = rem.slice(extMatch[0].length).trim();
    } else if (implMatch) {
      if (implMatch.index !== 0) {
        diagnostics.push({
          level: 'error',
          code: 'SF_INVALID_TEMPLATE_HEADER',
          token: header,
          ...(loc ?? {}),
          message: `Invalid @template header: "${header}"`,
        });
        return null;
      }
      implementsRaw = rem.slice(implMatch[0].length).trim();
    }

    const validListRe = /^[a-zA-Z0-9_,\s-]+$/;
    if (
      (parentsRaw && !validListRe.test(parentsRaw)) ||
      (implementsRaw && !validListRe.test(implementsRaw)) ||
      (extMatch && !parentsRaw) ||
      (implMatch && !implementsRaw)
    ) {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_TEMPLATE_HEADER',
        token: header,
        ...(loc ?? {}),
        message: `Invalid @template header: "${header}"`,
      });
      return null;
    }
  }

  const parents = parentsRaw
    ? parentsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const implementsList = implementsRaw
    ? implementsRaw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => Boolean(s) && !isUnsafeKey(s))
    : [];

  return {
    name: parsed.name,
    isAbstract,
    params: parseParamList(parsed.rawParams),
    extendsName: parents[0],
    extraTraits: parents.slice(1),
    implementsList,
  };
}

function splitTrailingOnSlot(text: string): { head: string; targetSlot: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  let end = trimmed.length;
  let i = end;
  while (i > 0 && trimmed[i - 1].trim() !== '') i--;
  const slotTok = trimmed.slice(i, end);
  if (!/^@?[a-zA-Z_][a-zA-Z0-9_-]*$/.test(slotTok)) return null;

  end = i;
  while (end > 0 && trimmed[end - 1].trim() === '') end--;
  if (end === i || end === 0) return null;

  i = end;
  while (i > 0 && trimmed[i - 1].trim() !== '') i--;
  let prevTok = trimmed.slice(i, end).toLowerCase();
  if (prevTok === '@slot') {
    end = i;
    while (end > 0 && trimmed[end - 1].trim() === '') end--;
    if (end === i || end === 0) return null;
    i = end;
    while (i > 0 && trimmed[i - 1].trim() !== '') i--;
    prevTok = trimmed.slice(i, end).toLowerCase();
  }
  if (prevTok !== 'on' || i === 0) return null;

  const head = trimmed.slice(0, i).trim();
  if (!head) return null;
  return { head, targetSlot: slotTok.replace(/^@/, '') };
}

export function parseInterfaceNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  headerLine: number = 1,
  bodyLine: number = 1
): InterfaceNode | null {
  const ifaceLoc = locFromCtx(ctx, headerLine);
  const rest = extractDirectiveArg(header, '@interface')?.trim() ?? '';
  const nameMatch = /^([a-zA-Z_][a-zA-Z0-9_-]*)(?:\s+extends\s+([a-zA-Z0-9_,\s-]+))?$/.exec(rest);
  if (!nameMatch) {
    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_INTERFACE_BODY',
      token: header,
      ...ifaceLoc,
      message: `Invalid @interface header: "${header}". Expected "@interface <name> [extends <parent>, ...]".`,
    });
    return null;
  }

  const name = nameMatch[1];
  if (isUnsafeKey(name)) return null;
  const extendsList = nameMatch[2]
    ? nameMatch[2]
        .split(',')
        .map((s) => s.trim())
        .filter((s) => Boolean(s) && !isUnsafeKey(s))
    : [];

  const members: InterfaceMember[] = [];
  const requirements: InterfaceRequirement[] = [];
  const items = splitBlockItems(body, bodyLine);

  for (const item of items) {
    const itemLoc = locFromCtx(ctx, item.line, item.column);
    if (item.type === 'block') {
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_INTERFACE_BODY',
        token: item.header,
        ...itemLoc,
        message: `@interface "${name}" cannot contain concrete CSS blocks ("${item.header} { ... }"). Declare contract members with ";" instead.`,
      });
      continue;
    }

    const stmtText = item.header.trim();
    const memberMatch = /^@(slot|variant|state|block)\s+(@?[a-zA-Z_][a-zA-Z0-9_:-]*?)(\?)?$/.exec(
      stmtText
    );
    if (memberMatch) {
      const kind = memberMatch[1] as InterfaceMember['kind'];
      const rawName = memberMatch[2];
      const cleanName = kind === 'slot' ? rawName.replace(/^@/, '') : rawName;
      const optional = Boolean(memberMatch[3]);
      if (!isUnsafeKey(cleanName)) {
        members.push(
          setAstLocation(
            { kind, name: cleanName, ...(optional ? { optional: true } : {}) },
            itemLoc
          )
        );
      }
      continue;
    }

    const reqArg = extractDirectiveArg(stmtText, '@require');
    if (reqArg !== null) {
      const trimmedReq = reqArg.trim();
      if (/^:?\s*focus-visible$/i.test(trimmedReq)) {
        requirements.push(setAstLocation({ kind: 'focus-visible' }, itemLoc));
        continue;
      }
      const colonIdx = trimmedReq.indexOf(':');
      if (colonIdx > 0 && !trimmedReq.includes(';')) {
        const propName = trimmedReq.slice(0, colonIdx).trim();
        const rhs = trimmedReq.slice(colonIdx + 1).trim();
        if (/^[a-zA-Z-][a-zA-Z0-9-]*$/.test(propName) && rhs.length > 0) {
          const normalizedProp = propName.toLowerCase();
          const onSlot = splitTrailingOnSlot(rhs);
          if (onSlot) {
            if (normalizedProp === 'min-width' && onSlot.head === '0') {
              requirements.push(
                setAstLocation({ kind: 'min-width-zero', targetSlot: onSlot.targetSlot }, itemLoc)
              );
            } else {
              requirements.push(
                setAstLocation(
                  {
                    kind: 'property',
                    property: normalizedProp,
                    value: onSlot.head,
                    targetSlot: onSlot.targetSlot,
                  },
                  itemLoc
                )
              );
            }
            continue;
          }
          requirements.push(
            setAstLocation({ kind: 'property', property: normalizedProp, value: rhs }, itemLoc)
          );
          continue;
        }
      }
      const propOnlyOnSlot = splitTrailingOnSlot(trimmedReq);
      if (propOnlyOnSlot && /^[a-zA-Z-][a-zA-Z0-9-]*$/.test(propOnlyOnSlot.head)) {
        requirements.push(
          setAstLocation(
            {
              kind: 'property',
              property: propOnlyOnSlot.head.toLowerCase(),
              targetSlot: propOnlyOnSlot.targetSlot,
            },
            itemLoc
          )
        );
        continue;
      }
      diagnostics.push({
        level: 'error',
        code: 'SF_INVALID_INTERFACE_BODY',
        token: stmtText,
        ...itemLoc,
        message: `Unrecognized @require constraint "${stmtText}" in @interface "${name}". Expected "@require focus-visible;", "@require <property>: <value>;", "@require <property>: <value> on @slot <name>;", or "@require <property> on @slot <name>;".`,
      });
      continue;
    }

    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_INTERFACE_BODY',
      token: stmtText,
      ...itemLoc,
      message: `@interface "${name}" cannot declare CSS properties or unknown statements ("${stmtText}"). Use @slot, @variant, @state, @block, or @require.`,
    });
  }

  return setAstLocation<InterfaceNode>(
    {
      name,
      ...(extendsList.length > 0 ? { extends: extendsList } : {}),
      members,
      requirements,
    },
    ifaceLoc
  );
}

function isGroupedVariantBody(items: SegmentItem[]): boolean {
  if (items.length === 0) return false;
  return items.every(
    (item) =>
      item.type === 'block' &&
      !item.header.startsWith('&') &&
      !item.header.startsWith('@') &&
      /^[a-zA-Z0-9_-]+$/.test(item.header)
  );
}

export function parseTemplateVarsBlock(
  blkBody: string,
  innerStart: number,
  varsMap: Map<string, string>
): void {
  const varItems = splitBlockItems(blkBody, innerStart);
  for (const vItem of varItems) {
    if (vItem.type !== 'statement') continue;
    const colonIdx = vItem.header.indexOf(':');
    if (colonIdx > 0) {
      const varKey = vItem.header.slice(0, colonIdx).trim().replace(/^\$/, '');
      if (isUnsafeKey(varKey)) continue;
      varsMap.set(varKey, vItem.header.slice(colonIdx + 1).trim());
    } else {
      // Support bare reactive variable declarations like `@vars { $mx; $my; }`
      const bareKey = vItem.header.trim().replace(/^\$/, '');
      if (/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(bareKey) && !isUnsafeKey(bareKey)) {
        varsMap.set(bareKey, '');
      }
    }
  }
}

export function parseTemplateVariantBlock(
  rawVar: string,
  blkBody: string,
  innerStart: number,
  itemLoc: AstLocation,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext
): VariantNode[] {
  const out: VariantNode[] = [];
  const subItems = splitBlockItems(blkBody, innerStart);

  if (!rawVar.includes(':') && isGroupedVariantBody(subItems)) {
    for (const sub of subItems) {
      const parsedSub = parseStatementsAndSlots(
        sub.body ?? '',
        diagnostics,
        ctx,
        sub.bodyLine ?? sub.line
      );
      out.push(
        setAstLocation(
          {
            group: rawVar,
            name: sub.header.trim(),
            statements: parsedSub.statements,
            slots: parsedSub.slots.length > 0 ? parsedSub.slots : undefined,
          },
          locFromCtx(ctx, sub.line)
        )
      );
    }
    return out;
  }

  const parsedVar = parseStatementsAndSlots(blkBody, diagnostics, ctx, innerStart);
  const slots = parsedVar.slots.length > 0 ? parsedVar.slots : undefined;
  const variantTargets = rawVar
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const vTarget of variantTargets) {
    if (vTarget.includes('+')) {
      const parts = vTarget
        .split('+')
        .map((p) => p.trim())
        .filter(Boolean);
      out.push(
        setAstLocation({ name: parts.join('+'), statements: parsedVar.statements, slots }, itemLoc)
      );
      continue;
    }
    const colonIdx = vTarget.indexOf(':');
    if (colonIdx > 0) {
      out.push(
        setAstLocation(
          {
            group: vTarget.slice(0, colonIdx).trim(),
            name: vTarget.slice(colonIdx + 1).trim(),
            statements: parsedVar.statements,
            slots,
          },
          itemLoc
        )
      );
    } else {
      out.push(setAstLocation({ name: vTarget, statements: parsedVar.statements, slots }, itemLoc));
    }
  }
  return out;
}

export function parseTemplateNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  headerLine: number = 1,
  bodyLine: number = 1
): TemplateNode | null {
  const tplLoc = locFromCtx(ctx, headerLine);
  const parsedHeader = parseTemplateHeader(header, diagnostics, tplLoc);
  if (!parsedHeader) return null;

  const varsMap = new Map<string, string>();
  const blocksMap = new Map<string, BlockNode>();

  const node: TemplateNode = setAstLocation(
    {
      name: parsedHeader.name,
      extends: parsedHeader.extendsName,
      ...(parsedHeader.isAbstract ? { isAbstract: true } : {}),
      ...(parsedHeader.implementsList.length > 0
        ? { implements: parsedHeader.implementsList }
        : {}),
      params: parsedHeader.params,
      vars: {},
      uses: [...parsedHeader.extraTraits],
      baseStatements: [],
      blockOrder: [],
      blocks: {},
      variants: [],
      states: [],
      slots: [],
    },
    tplLoc
  );

  const items = splitBlockItems(body, bodyLine);

  for (const item of items) {
    const itemLoc = locFromCtx(ctx, item.line);
    const innerStart = item.bodyLine ?? item.line;
    if (item.type === 'statement') {
      // Pure abstract member declaration: `@abstract @block surface;` / `@abstract @slot body;` / `@block abstract surface;`
      const absMatch =
        /^@abstract\s+@?(block|slot|variant|state)\s+(@?[a-zA-Z_][a-zA-Z0-9_:-]*)$/.exec(
          item.header.trim()
        ) ??
        /^@(block|slot|variant|state)\s+abstract\s+(@?[a-zA-Z_][a-zA-Z0-9_:-]*)$/.exec(
          item.header.trim()
        );
      if (absMatch) {
        const kind = absMatch[1] as AbstractMemberDecl['kind'];
        const cleanName = kind === 'slot' ? absMatch[2].replace(/^@/, '') : absMatch[2];
        if (!node.isAbstract) {
          diagnostics.push({
            level: 'error',
            code: 'SF_ABSTRACT_IN_CONCRETE_TEMPLATE',
            token: item.header.trim(),
            ...itemLoc,
            message: `Abstract member "${item.header.trim()}" is only valid inside an @abstract template (declare "@abstract template ${node.name}" or provide a concrete block).`,
          });
        } else if (!isUnsafeKey(cleanName)) {
          const decl = setAstLocation<AbstractMemberDecl>({ kind, name: cleanName }, itemLoc);
          node.abstractMembers = [...(node.abstractMembers ?? []), decl];
        }
        continue;
      }

      const useArg = extractDirectiveArg(item.header, '@use');
      if (useArg !== null) {
        if (useArg.includes('(')) {
          node.baseStatements.push(...parseUseTargets(useArg, itemLoc, diagnostics));
        } else {
          const names = useArg
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          node.uses.push(...names);
        }
        continue;
      }

      const containsArg = extractDirectiveArg(item.header, '@contains');
      if (containsArg !== null) {
        const trimmedContains = containsArg.trim();
        const hasGroupRequired =
          trimmedContains.toLowerCase().startsWith('required') &&
          trimmedContains.length > 8 &&
          trimmedContains[8].trim() === '' &&
          trimmedContains.slice(8).trim().length > 0;
        const groupRequired = hasGroupRequired;
        const listStr = hasGroupRequired ? trimmedContains.slice(8).trim() : containsArg;
        const parsedContracts: ContainsContract[] = [];
        for (const rawEntry of listStr.split(',')) {
          let clean = rawEntry.trim();
          if (!clean) continue;
          let itemRequired = groupRequired;
          const itemReq = /^required\s+(\S+)$/i.exec(clean);
          if (itemReq) {
            itemRequired = true;
            clean = itemReq[1];
          }
          if (!/^@?[a-zA-Z_][a-zA-Z0-9_-]*$/.test(clean) || isUnsafeKey(clean)) continue;
          const kind: ContainsContract['kind'] = clean.startsWith('@') ? 'slot' : 'template';
          parsedContracts.push({
            target: clean,
            kind,
            ...(itemRequired ? { required: true } : {}),
          });
        }
        if (parsedContracts.length > 0) {
          node.contains = [...(node.contains ?? []), ...parsedContracts];
        }
        continue;
      }

      const defaultArg =
        extractDirectiveArg(item.header, '@default') ??
        extractDirectiveArg(item.header, '@defaults');
      if (defaultArg !== null) {
        const rawDefs = defaultArg
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        node.defaults = [...(node.defaults ?? []), ...rawDefs];
        continue;
      }

      node.baseStatements.push(...parseRuleStatementItems(item, diagnostics, ctx));
      continue;
    }

    const blkHeader = item.header;
    const blkBody = item.body ?? '';

    if (blkHeader === '@vars' || extractDirectiveArg(blkHeader, '@vars') !== null) {
      parseTemplateVarsBlock(blkBody, innerStart, varsMap);
      continue;
    }

    const blockName = extractDirectiveArg(blkHeader, '@block');
    if (blockName !== null) {
      if (isUnsafeKey(blockName)) {
        continue;
      }
      if (!blocksMap.has(blockName)) {
        node.blockOrder.push(blockName);
      }
      blocksMap.set(
        blockName,
        setAstLocation(
          {
            name: blockName,
            statements: parseRuleStatements(blkBody, diagnostics, ctx, innerStart),
          },
          itemLoc
        )
      );
      continue;
    }

    const rawVar = extractDirectiveArg(blkHeader, '@variant');
    if (rawVar !== null) {
      node.variants.push(
        ...parseTemplateVariantBlock(rawVar, blkBody, innerStart, itemLoc, diagnostics, ctx)
      );
      continue;
    }

    const rawStateArg = extractDirectiveArg(blkHeader, '@state');
    if (rawStateArg !== null) {
      const rawStates = rawStateArg
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedSt = parseStatementsAndSlots(blkBody, diagnostics, ctx, innerStart);
      for (const st of rawStates) {
        const sNode: StateNode = setAstLocation(
          {
            name: st,
            statements: parsedSt.statements,
            slots: parsedSt.slots.length > 0 ? parsedSt.slots : undefined,
          },
          itemLoc
        );
        node.states.push(sNode);
      }
      continue;
    }

    const slotTarget = extractDirectiveArg(blkHeader, '@slot');
    if (slotTarget !== null) {
      node.slots.push(parseSlotBody(slotTarget, blkBody, diagnostics, ctx, innerStart));
      continue;
    }

    // Standard nested selector, @for/@each, @media, @container, @rtl/@ltr, @forced-colors/@contrast-more, or @dark/@light inside template root
    const nestedStmt = parseNestedBlockStatement(item, diagnostics, ctx);
    if (nestedStmt) node.baseStatements.push(nestedStmt);
  }

  node.vars = Object.fromEntries(varsMap);
  node.blocks = Object.fromEntries(blocksMap);
  return node;
}

export function parseMacroNode(
  header: string,
  body: string,
  diagnostics: StarfallDiagnostic[],
  ctx: ParseSourceContext = { lineDelta: 0 },
  headerLine: number = 1,
  bodyLine: number = 1
): MacroNode | null {
  const loc = locFromCtx(ctx, headerLine);
  const rest = extractDirectiveArg(header, '@macro') ?? '';
  const parsed = splitNameAndBalancedParams(rest);
  if (!parsed || parsed.remainder.length > 0) {
    diagnostics.push({
      level: 'error',
      code: 'SF_INVALID_MACRO_HEADER',
      token: header,
      ...loc,
      message: `Invalid @macro header: "${header}"`,
    });
    return null;
  }

  return setAstLocation(
    {
      name: parsed.name,
      params: parseParamList(parsed.rawParams),
      statements: parseRuleStatements(body, diagnostics, ctx, bodyLine),
    },
    loc
  );
}

export function parsePropertyRuleNode(
  header: string,
  body: string,
  loc: AstLocation
): PropertyRuleNode | null {
  const propName = extractDirectiveArg(header, '@property')?.trim();
  if (!propName || !propName.startsWith('--')) return null;
  const items = splitBlockItems(body);
  let syntax: string | undefined;
  let inherits: string | undefined;
  let initialValue: string | undefined;
  for (const it of items) {
    if (it.type !== 'statement') continue;
    const colon = it.header.indexOf(':');
    if (colon <= 0) continue;
    const k = it.header.slice(0, colon).trim().toLowerCase();
    const v = it.header.slice(colon + 1).trim();
    if (k === 'syntax') syntax = v;
    else if (k === 'inherits') inherits = v;
    else if (k === 'initial-value') initialValue = v;
  }
  return setAstLocation<PropertyRuleNode>(
    {
      name: propName,
      ...(syntax !== undefined ? { syntax } : {}),
      ...(inherits !== undefined ? { inherits } : {}),
      ...(initialValue !== undefined ? { initialValue } : {}),
      rawBody: body.trim(),
    },
    loc
  );
}

/**
 * Parses a `.sf` or `.sf.css` Starfall stylesheet (or array of stylesheets) into a structured AST.
 */

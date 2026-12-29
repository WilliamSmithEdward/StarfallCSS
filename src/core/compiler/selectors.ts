import { expandGroupedTokens, isGroupedModifierToken } from '../extractor.js';
import { evaluateValueExpression, splitTopLevel, type ValueDiagnostic } from '../filters.js';
import { minifyCss } from '../minify.js';
import { splitBlockItems, type AstLocation } from '../parser.js';
import type { RuleStatement, StarfallDiagnostic } from '../types.js';
import { resolveUtilityToken } from '../utilities.js';

export function makeValueDiagHandler(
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

export const STANDARD_HTML_TAGS = new Set([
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

export function escapeCssString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function attrTokenSelector(attribute: string, token: string): string {
  if (/\s/.test(token)) {
    return `[${attribute}*="${escapeCssString(token)}"]`;
  }
  return `[${attribute}~="${escapeCssString(token)}"]`;
}

export function appendSelectorSuffix(selectorList: string, suffix: string): string {
  if (!suffix) return selectorList;
  if (!selectorList.includes(',')) return `${selectorList}${suffix}`;
  return splitTopLevel(selectorList, ',')
    .filter(Boolean)
    .map((sel) => `${sel}${suffix}`)
    .join(', ');
}

export function prefixSelectorBranches(selectorList: string, prefix: string): string {
  if (!prefix) return selectorList;
  if (!selectorList.includes(',')) return `${prefix}${selectorList}`;
  return splitTopLevel(selectorList, ',')
    .filter(Boolean)
    .map((sel) => `${prefix}${sel}`)
    .join(', ');
}

export const VALID_NATIVE_PSEUDOS = new Set([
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

export function combineNestedSelector(baseSelector: string, nestedSelector: string): string {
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

export function applyDirScopeSelector(
  selector: string,
  dir: 'rtl' | 'ltr',
  mode: 'dir-pseudo' | 'attr' | 'both' = 'both'
): string {
  if (mode === 'dir-pseudo') {
    return appendSelectorSuffix(selector, `:dir(${dir})`);
  }
  if (mode === 'attr') {
    return combineNestedSelector(selector, `[dir="${dir}"] &, &[dir="${dir}"]`);
  }
  return combineNestedSelector(selector, `&:dir(${dir}), [dir="${dir}"] &`);
}

export interface EmittedDecl {
  css: string;
  loc?: AstLocation;
  name?: string;
}

export interface EmittedCssSegment {
  text: string;
  minText?: string;
  loc?: AstLocation;
  name?: string;
  boundary?: boolean;
}

export interface EmittedRuleChunk {
  css: string;
  loc?: AstLocation;
  name?: string;
  segments?: EmittedCssSegment[];
}

export function hasMotionDeclaration(decls: ReadonlyArray<string | EmittedDecl>): boolean {
  for (const raw of decls) {
    const decl = typeof raw === 'string' ? raw : raw.css;
    const colonIdx = decl.indexOf(':');
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl
      .slice(colonIdx + 1)
      .replace(/;$/, '')
      .trim()
      .toLowerCase();
    if (
      (prop === 'transition' ||
        prop.startsWith('transition-') ||
        prop === 'animation' ||
        prop.startsWith('animation-')) &&
      val !== 'none' &&
      val !== '0s' &&
      val !== '0ms'
    ) {
      return true;
    }
  }
  return false;
}

export function statementsHaveExplicitMotionReduce(statements: RuleStatement[]): boolean {
  return statements.some(
    (stmt) => stmt.kind === 'nested' && stmt.selector.includes('prefers-reduced-motion: reduce')
  );
}

const VENDOR_PREFIX_BEFORE_STANDARD = new Map<string, string>([
  ['backdrop-filter', '-webkit-backdrop-filter'],
  ['background-clip', '-webkit-background-clip'],
  ['appearance', '-webkit-appearance'],
  ['user-select', '-webkit-user-select'],
  ['mask-image', '-webkit-mask-image'],
]);

function declPropName(decl: EmittedDecl): string {
  const colonIdx = decl.css.indexOf(':');
  return colonIdx > 0 ? decl.css.slice(0, colonIdx).trim().toLowerCase() : '';
}

/**
 * Ensures vendor-prefixed properties (e.g. `-webkit-backdrop-filter`, `-webkit-background-clip`)
 * appear immediately before their standard unprefixed counterparts so bundlers like LightningCSS
 * preserve the standard property.
 */
export function normalizeVendorPrefixedDeclOrder(decls: EmittedDecl[]): EmittedDecl[] {
  if (decls.length < 2) return decls;
  const out = [...decls];
  let changed = true;
  let guard = 0;
  while (changed && guard < out.length * 2) {
    changed = false;
    guard++;
    for (let i = 0; i < out.length; i++) {
      const prop = declPropName(out[i]);
      const prefixed = VENDOR_PREFIX_BEFORE_STANDARD.get(prop);
      if (!prefixed) continue;
      // Look ahead for the vendor-prefixed twin appearing after the standard property
      const twinIdx = out.findIndex((d, idx) => idx > i && declPropName(d) === prefixed);
      if (twinIdx > i) {
        const [twin] = out.splice(twinIdx, 1);
        out.splice(i, 0, twin);
        changed = true;
        break;
      }
    }
  }
  return out;
}

export function buildRuleChunkFromDecls(
  selector: string,
  decls: EmittedDecl[],
  indent: string,
  ownerLoc?: AstLocation,
  ownerName?: string
): EmittedRuleChunk {
  const orderedDecls = normalizeVendorPrefixedDeclOrder(decls);
  const body = orderedDecls.map((d) => `${indent}  ${d.css}`).join('\n');
  const css = `${indent}${selector} {\n${body}\n${indent}}`;
  const minSel = minifyCss(selector);
  const segments: EmittedCssSegment[] = [
    {
      text: `${indent}${selector} {\n`,
      minText: `${minSel}{`,
      loc: ownerLoc,
      name: ownerName,
    },
  ];
  orderedDecls.forEach((d, idx) => {
    const minDecl = minifyCss(d.css);
    const trimmedMin =
      idx === orderedDecls.length - 1 && minDecl.endsWith(';') ? minDecl.slice(0, -1) : minDecl;
    segments.push({
      text: `${indent}  ${d.css}\n`,
      minText: trimmedMin,
      loc: d.loc ?? ownerLoc,
      name: d.name,
    });
  });
  segments.push({
    text: `${indent}}`,
    minText: '}',
    boundary: true,
  });
  return { css, loc: ownerLoc, name: ownerName, segments };
}

export function wrapChunksInAtRule(
  atHeader: string,
  inner: EmittedRuleChunk[],
  indent: string,
  loc?: AstLocation
): EmittedRuleChunk {
  const css = `${indent}${atHeader} {\n${inner.map((c) => c.css).join('\n')}\n${indent}}`;
  const segments: EmittedCssSegment[] = [
    {
      text: `${indent}${atHeader} {\n`,
      minText: `${minifyCss(atHeader)}{`,
      loc,
    },
  ];
  inner.forEach((chunk, idx) => {
    if (idx > 0) {
      segments.push({ text: '\n', minText: '', boundary: true });
    }
    if (chunk.segments && chunk.segments.length > 0) {
      segments.push(...chunk.segments);
    } else {
      segments.push({
        text: chunk.css,
        minText: minifyCss(chunk.css),
        loc: chunk.loc ?? loc,
        name: chunk.name,
      });
    }
  });
  segments.push({
    text: `\n${indent}}`,
    minText: '}',
    boundary: true,
  });
  return { css, loc, segments };
}

export const SEMANTIC_SLOT_ATTR_TAGS = new Set([
  'header',
  'footer',
  'nav',
  'main',
  'aside',
  'figure',
  'caption',
]);

export const PARAM_TEMPLATE_CALL_RE = /^([a-zA-Z_][a-zA-Z0-9_-]*)\(([\s\S]*)\)$/;

export function filterReachableSlotTarget(
  rawTarget: string,
  usedSlotTokens: ReadonlySet<string>,
  ownerTemplate: string,
  isSafelisted?: (name: string) => boolean
): string | null {
  const parts = rawTarget
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const kept: string[] = [];
  for (const part of parts) {
    const leadMatch = /^(@?[a-zA-Z][a-zA-Z0-9_-]*)/.exec(part);
    if (!leadMatch) {
      kept.push(part);
      continue;
    }
    const rawName = leadMatch[1];
    if (!rawName.startsWith('@') && STANDARD_HTML_TAGS.has(rawName)) {
      kept.push(part);
      continue;
    }
    const cleanName = rawName.startsWith('@') ? rawName.slice(1) : rawName;
    const atName = `@${cleanName}`;
    if (
      usedSlotTokens.has(atName) ||
      Boolean(isSafelisted?.(atName)) ||
      Boolean(isSafelisted?.(cleanName)) ||
      Boolean(isSafelisted?.(`${ownerTemplate}:${atName}`)) ||
      Boolean(isSafelisted?.(`${ownerTemplate}:${cleanName}`))
    ) {
      kept.push(part);
    }
  }
  return kept.length > 0 ? kept.join(', ') : null;
}

export function expandSlotSelector(rawTarget: string, attribute: string = 'data-sf'): string {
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

export function formatExtraUtilityRules(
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

export function formatSingleResolvedUtility(
  attribute: string,
  baseSel: string,
  rawToken: string,
  util: ReturnType<typeof resolveUtilityToken> & object,
  outerIndent: string = '',
  rtlSelector: 'dir-pseudo' | 'attr' | 'both' = 'both',
  autoMotionReduce: boolean = false
): string {
  const pseudoSel = util.pseudoSuffix ? appendSelectorSuffix(baseSel, util.pseudoSuffix) : baseSel;
  let fullSel =
    util.themeScope === 'dark'
      ? prefixSelectorBranches(pseudoSel, ':where([data-theme="dark"], .dark) ')
      : util.themeScope === 'light'
        ? prefixSelectorBranches(pseudoSel, ':where([data-theme="light"], .light) ')
        : pseudoSel;

  if (util.dirScope) {
    fullSel = applyDirScopeSelector(fullSel, util.dirScope, rtlSelector);
  }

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
    !util.themeScope &&
    !util.dirScope
  ) {
    blocks.push(`${indent}:where(${baseSel}) {\n${indent}  display: flex;\n${indent}}`);
  }

  const isHoverMotion =
    (util.pseudoSuffix || util.groupState || util.peerState) &&
    (rawToken.endsWith(':lift') || rawToken.endsWith(':press'));

  if (isHoverMotion) {
    blocks.push(
      `${indent}:where(${baseSel}) {\n${indent}  transition: transform 180ms var(--sf-ease-out), box-shadow 180ms var(--sf-ease-out);\n${indent}}`
    );
  }

  if (util.declarations.length > 0) {
    const lines = util.declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${fullSel} {\n${lines}\n${indent}}`);
  }

  blocks.push(...formatExtraUtilityRules(fullSel, util, indent));

  const declStrings = util.declarations.map(([p, v]) => `${p}: ${v};`);
  const alreadyMotionReduce = Boolean(util.mediaQuery?.includes('prefers-reduced-motion: reduce'));
  if (
    autoMotionReduce &&
    !alreadyMotionReduce &&
    (isHoverMotion || hasMotionDeclaration(declStrings))
  ) {
    const motionTarget = isHoverMotion ? baseSel : fullSel;
    blocks.push(
      [
        `${indent}@media (prefers-reduced-motion: reduce) {`,
        `${indent}  ${motionTarget} {`,
        `${indent}    transition: none;`,
        `${indent}    animation: none;`,
        `${indent}  }`,
        `${indent}}`,
      ].join('\n')
    );
  }

  let combined = blocks.join('\n');
  for (let i = wrappers.length - 1; i >= 0; i--) {
    const wrapIndent = `${outerIndent}${'  '.repeat(i)}`;
    combined = `${wrapIndent}${wrappers[i]} {\n${combined}\n${wrapIndent}}`;
  }
  return combined;
}

export const UTILITY_SHORTHAND_PROPS = new Set([
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'padding',
  'margin',
  'inset',
  'overflow',
  'gap',
  'background',
  'outline',
]);

export type EmittedUtilityRule = {
  layer: 'utilities' | 'states' | 'overrides';
  css: string;
  cascadeOrder: number;
  keyframeNames?: string[];
};

export function computeUtilityCascadeOrder(
  util: NonNullable<ReturnType<typeof resolveUtilityToken>>
): number {
  const scopedOffset =
    util.mediaQuery || util.containerQuery || util.themeScope || util.dirScope ? 3 : 0;
  if (util.declarations.length > 1) return scopedOffset;
  if (util.declarations.length === 1 && UTILITY_SHORTHAND_PROPS.has(util.declarations[0][0])) {
    return scopedOffset + 1;
  }
  return scopedOffset + 2;
}

const UTILITY_RULE_CACHE = new Map<string, EmittedUtilityRule | null>();
const MAX_UTILITY_CACHE_SIZE = 2048;

function emitUtilityRuleUncached(
  attribute: string,
  rawToken: string,
  rtlSelector: 'dir-pseudo' | 'attr' | 'both' = 'both',
  autoMotionReduce: boolean = false
): EmittedUtilityRule | null {
  if (rawToken === 'group' || rawToken === 'peer') return null;

  // Support grouped modifier tokens directly in HTML attributes, e.g. `hover:(lift ring:accent)` or `@md:(row between pad:8)`
  if (isGroupedModifierToken(rawToken)) {
    const subTokens = expandGroupedTokens(rawToken);
    if (subTokens.length === 0) return null;

    const baseSel = attrTokenSelector(attribute, rawToken);
    const cssChunks: string[] = [];
    const keyframes: string[] = [];
    let layerRank = 0; // 0 = utilities, 1 = states, 2 = overrides
    let cascadeOrder = 2;

    for (const subTok of subTokens) {
      const subUtil = resolveUtilityToken(subTok);
      if (!subUtil) continue;
      cssChunks.push(
        formatSingleResolvedUtility(
          attribute,
          baseSel,
          subTok,
          subUtil,
          '',
          rtlSelector,
          autoMotionReduce
        )
      );
      if (subUtil.keyframeName && !keyframes.includes(subUtil.keyframeName)) {
        keyframes.push(subUtil.keyframeName);
      }
      if (subUtil.layer === 'overrides') layerRank = 2;
      else if (subUtil.layer === 'states' && layerRank < 1) layerRank = 1;
      const subOrder = computeUtilityCascadeOrder(subUtil);
      if (subOrder > cascadeOrder) cascadeOrder = subOrder;
    }

    if (cssChunks.length === 0) return null;
    const layer = layerRank === 2 ? 'overrides' : layerRank === 1 ? 'states' : 'utilities';
    return {
      layer,
      css: cssChunks.join('\n'),
      cascadeOrder,
      keyframeNames: keyframes.length > 0 ? keyframes : undefined,
    };
  }

  const util = resolveUtilityToken(rawToken);
  if (!util) return null;

  const baseSel = attrTokenSelector(attribute, rawToken);
  const css = formatSingleResolvedUtility(
    attribute,
    baseSel,
    rawToken,
    util,
    '',
    rtlSelector,
    autoMotionReduce
  );

  return {
    layer: util.layer,
    css,
    cascadeOrder: computeUtilityCascadeOrder(util),
    keyframeNames: util.keyframeName ? [util.keyframeName] : undefined,
  };
}

export function emitUtilityRule(
  attribute: string,
  rawToken: string,
  rtlSelector: 'dir-pseudo' | 'attr' | 'both' = 'both',
  autoMotionReduce: boolean = false
): EmittedUtilityRule | null {
  const cacheable =
    attribute === 'data-sf' &&
    rtlSelector === 'both' &&
    !autoMotionReduce &&
    !rawToken.startsWith('$') &&
    !rawToken.startsWith('--');
  if (cacheable && UTILITY_RULE_CACHE.has(rawToken)) {
    return UTILITY_RULE_CACHE.get(rawToken)!;
  }
  const computed = emitUtilityRuleUncached(attribute, rawToken, rtlSelector, autoMotionReduce);
  if (cacheable) {
    if (UTILITY_RULE_CACHE.size >= MAX_UTILITY_CACHE_SIZE) {
      UTILITY_RULE_CACHE.clear();
    }
    UTILITY_RULE_CACHE.set(rawToken, computed);
  }
  return computed;
}

export function evaluateRawCssBody(
  body: string,
  knownTokens: ReadonlySet<string>,
  diagnostics: StarfallDiagnostic[],
  indent: string = '  ',
  loc?: AstLocation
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
          makeValueDiagHandler(diagnostics, loc),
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
        `${indent}  `,
        loc
      );
      lines.push(`${indent}${item.header} {\n${inner}\n${indent}}`);
    }
  }
  return lines.join('\n');
}

export function evaluateRawCssChunk(
  chunk: string,
  knownTokens: ReadonlySet<string>,
  diagnostics: StarfallDiagnostic[],
  loc?: AstLocation
): string {
  if (!chunk.includes('$') && !chunk.includes('|')) {
    return chunk;
  }
  const top = splitBlockItems(chunk, 1);
  if (top.length === 0) {
    return chunk;
  }
  if (top.length === 1 && top[0].type === 'block') {
    const inner = evaluateRawCssBody(top[0].body ?? '', knownTokens, diagnostics, '  ', loc);
    return `${top[0].header} {\n${inner}\n}`;
  }
  return evaluateRawCssBody(chunk, knownTokens, diagnostics, '', loc);
}

function stripQuotedAndUrls(value: string): string {
  let out = '';
  let i = 0;
  while (i < value.length) {
    const ch = value[i];
    if (ch === '"' || ch === "'") {
      const q = ch;
      i++;
      while (i < value.length) {
        if (value[i] === '\\') {
          i += 2;
          continue;
        }
        if (value[i] === q) {
          i++;
          break;
        }
        i++;
      }
      out += ' ';
      continue;
    }
    if (
      (ch === 'u' || ch === 'U') &&
      value.slice(i, i + 4).toLowerCase() === 'url(' &&
      (i === 0 || !/[a-zA-Z0-9_-]/.test(value[i - 1]))
    ) {
      let depth = 1;
      i += 4;
      while (i < value.length && depth > 0) {
        const uc = value[i];
        if (uc === '"' || uc === "'") {
          const q = uc;
          i++;
          while (i < value.length) {
            if (value[i] === '\\') {
              i += 2;
              continue;
            }
            if (value[i] === q) {
              i++;
              break;
            }
            i++;
          }
          continue;
        }
        if (uc === '(') depth++;
        else if (uc === ')') depth--;
        i++;
      }
      out += ' ';
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const UNEXPANDED_TOKEN_RE = /(?:^|[\s(,/:+-])\$([a-zA-Z_][a-zA-Z0-9_.-]*)/;
const UNEXPANDED_PIPE_RE = /\s\|\s([a-zA-Z_][a-zA-Z0-9_-]*)\s*(?:\(|$)/;

/**
 * Post-emit sanity guard that inspects compiled CSS declaration values (excluding selectors,
 * comments, strings, and `url(...)`) for leaked Starfall `$token` or `|` pipe syntax.
 */
export function detectUnexpandedSyntaxInCss(
  css: string,
  diagnostics: StarfallDiagnostic[],
  defaultFile?: string
): void {
  if (!css.includes('$') && !css.includes('|')) return;

  const reported = new Set<string>();
  let i = 0;
  let braceDepth = 0;
  let stmtBuf = '';

  const inspectStatement = (rawStmt: string) => {
    const trimmed = rawStmt.trim();
    if (!trimmed || trimmed.startsWith('@')) return;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) return;
    const prop = trimmed.slice(0, colonIdx).trim();
    // Skip anything that looks like a selector pseudo-class rather than a CSS property
    if (!/^(?:--)?[a-zA-Z-][a-zA-Z0-9_-]*$/.test(prop)) return;
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!val || (!val.includes('$') && !val.includes('|'))) return;

    const cleanVal = stripQuotedAndUrls(val);
    const tokMatch = UNEXPANDED_TOKEN_RE.exec(cleanVal);
    if (tokMatch) {
      const token = `$${tokMatch[1]}`;
      const key = `tok:${prop}:${token}`;
      if (!reported.has(key)) {
        reported.add(key);
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNEXPANDED_SYNTAX',
          token,
          ...(defaultFile ? { file: defaultFile } : {}),
          message: `Unexpanded Starfall token "${token}" leaked into compiled CSS declaration "${prop}: ${val}".`,
        });
      }
      return;
    }
    const pipeMatch = UNEXPANDED_PIPE_RE.exec(cleanVal);
    if (pipeMatch) {
      const pipe = `| ${pipeMatch[1]}`;
      const key = `pipe:${prop}:${pipe}`;
      if (!reported.has(key)) {
        reported.add(key);
        diagnostics.push({
          level: 'warning',
          code: 'SF_UNEXPANDED_SYNTAX',
          token: pipe,
          ...(defaultFile ? { file: defaultFile } : {}),
          message: `Unexpanded Starfall pipe expression "${pipe}" leaked into compiled CSS declaration "${prop}: ${val}".`,
        });
      }
    }
  };

  while (i < css.length) {
    const ch = css[i];
    const next = css[i + 1];
    if (ch === '/' && next === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      stmtBuf += ch;
      i++;
      while (i < css.length) {
        const sc = css[i];
        stmtBuf += sc;
        if (sc === '\\' && i + 1 < css.length) {
          stmtBuf += css[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (sc === q) break;
      }
      continue;
    }
    if (ch === '{') {
      // Everything before `{` was a selector or at-rule header, not a declaration
      stmtBuf = '';
      braceDepth++;
      i++;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) inspectStatement(stmtBuf);
      stmtBuf = '';
      braceDepth = Math.max(0, braceDepth - 1);
      i++;
      continue;
    }
    if (ch === ';') {
      if (braceDepth > 0) inspectStatement(stmtBuf);
      stmtBuf = '';
      i++;
      continue;
    }
    stmtBuf += ch;
    i++;
  }
}

export function advanceGenPos(text: string, state: { line: number; col: number }): void {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      state.line++;
      state.col = 0;
    } else {
      state.col++;
    }
  }
}

export function matchSafelistPattern(name: string, pattern: string): boolean {
  if (pattern === name) return true;
  if (!pattern.includes('*')) return false;
  let ni = 0;
  let pi = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (ni < name.length) {
    if (pi < pattern.length && (pattern[pi] === '?' || pattern[pi] === name[ni])) {
      ni++;
      pi++;
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starIdx = pi;
      matchIdx = ni;
      pi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx++;
      ni = matchIdx;
    } else {
      return false;
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi++;
  return pi === pattern.length;
}

/**
 * Matches a concrete template name against `safelist` patterns, automatically seeding
 * the base template when a scoped variant/slot pattern like `"xl-badge:*"`,
 * `"xl-badge:error"`, `"xl-badge:@icon"`, or `"xl-*:*"` targets it (`#171`).
 * Bare `"*:..."` utility/modifier patterns are excluded so they never un-treeshake all templates.
 */
export function matchesTemplateSafelist(tplName: string, patterns: readonly string[]): boolean {
  for (const pat of patterns) {
    if (matchSafelistPattern(tplName, pat)) return true;
    const colonIdx = pat.indexOf(':');
    if (colonIdx <= 0) continue;
    const tplPat = pat.slice(0, colonIdx);
    if (tplPat === '*') continue;
    if (matchSafelistPattern(tplName, tplPat)) return true;
  }
  return false;
}

/**
 * Compiles a pre-parsed Starfall AST and optional markup content/tokens into `@layer`-structured CSS.
 */

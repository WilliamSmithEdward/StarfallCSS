import { compileStarfallAst } from '../compiler.js';
import { expandGroupedTokens, tokenizeAttributeValue } from '../extractor.js';
import { splitTopLevel } from '../filters.js';
import { parseStarfall } from '../parser.js';
import { suggestClosest, tokenToCssVarName } from '../theme.js';
import type {
  StarfallDiagnostic,
  StarfallDiagnosticCode,
  StarfallImportResolver,
} from '../types.js';
import { KNOWN_UTILITY_EXAMPLES, resolveUtilityToken, suggestUtilityFix } from '../utilities.js';
import {
  generateStarfallTypes,
  generateTypesFromAst,
  type StarfallTypegenResult,
  type TemplateSchemaEntry,
} from './dts.js';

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
      if (tpl.isAbstract) {
        const subclasses = typegen.schema
          .filter((e) => !e.isAbstract && e.extends === tpl.name)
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
      if (targetTpl.isAbstract) {
        const subclasses = typegen.schema
          .filter((e) => !e.isAbstract && e.extends === targetTpl.name)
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

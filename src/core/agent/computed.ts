import { resolveThemePalettes } from '../compiler.js';
import { expandGroupedTokens, tokenizeAttributeValue } from '../extractor.js';
import {
  extractInterpolatedAttribute,
  forEachPlainAttrMatch,
  readBalancedSlice,
} from '../extractor/js-scan.js';
import {
  collectTwigSetBindings,
  scanSfTwigHelperArgs,
  scanTwigExpressionTokens,
  TWIG_SF_MACRO_CALL_RE,
} from '../extractor/twig.js';
import { evaluateValueExpression, isEscapedAt } from '../filters.js';
import { tokenToCssVarName } from '../theme.js';
import type {
  RuleStatement,
  SlotNode,
  StarfallAST,
  StarfallLayerTier,
  TemplateNode,
} from '../types.js';
import { resolveUtilityToken } from '../utilities.js';
import { escapeRegExp } from './refactor.js';

/* ============================================================================
 * 3. Resolved Computed-Style Inspector (`starfall explain --computed --at`, #116.3)
 * ============================================================================ */

export interface ComputedPropertyEntry {
  property: string;
  value: string;
  lightValue?: string;
  darkValue?: string;
  layer: StarfallLayerTier;
  source: string;
  overridden: Array<{ value: string; layer: StarfallLayerTier; source: string }>;
}

export interface StarfallComputedExplainResult {
  attrValue: string;
  parentTemplates: string[];
  properties: ComputedPropertyEntry[];
}

const LAYER_RANK: Record<StarfallLayerTier, number> = {
  reset: 0,
  tokens: 1,
  templates: 2,
  slots: 3,
  variants: 4,
  utilities: 5,
  states: 6,
  overrides: 7,
};

function resolveVarsInCssValue(
  cssValue: string,
  palette: Record<string, string>
): string | undefined {
  if (!cssValue.includes('var(--sf-')) return undefined;
  const varMap = new Map<string, string>();
  for (const [k, v] of Object.entries(palette)) {
    varMap.set(tokenToCssVarName(k), v);
  }
  let changed = false;
  const resolved = cssValue.replace(/var\((--sf-[a-zA-Z0-9_-]+)\)/g, (full, vName: string) => {
    const val = varMap.get(vName);
    if (val !== undefined) {
      changed = true;
      return val;
    }
    return full;
  });
  return changed ? resolved : undefined;
}

function collectFlatDeclsForComputed(
  stmts: RuleStatement[],
  ast: StarfallAST,
  out: Array<{ property: string; value: string; sourceSuffix?: string }>,
  visitedMacros: Set<string> = new Set(),
  visitedTemplates: Set<string> = new Set()
): void {
  for (const s of stmts) {
    if (s.kind === 'declaration') {
      out.push({
        property: s.property.trim().toLowerCase(),
        value: evaluateValueExpression(s.value, {}),
      });
    } else if (s.kind === 'apply') {
      for (const tok of s.tokens) {
        const u = resolveUtilityToken(tok);
        if (!u || u.pseudoSuffix || u.mediaQuery || u.containerQuery || u.themeScope) continue;
        for (const [p, v] of u.declarations) {
          out.push({ property: p.toLowerCase(), value: v, sourceSuffix: `@apply ${tok}` });
        }
      }
    } else if (s.kind === 'include') {
      if (!visitedMacros.has(s.name) && Object.hasOwn(ast.macros, s.name)) {
        visitedMacros.add(s.name);
        collectFlatDeclsForComputed(
          ast.macros[s.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates
        );
        visitedMacros.delete(s.name);
      }
    } else if (s.kind === 'use') {
      if (!visitedTemplates.has(s.name) && Object.hasOwn(ast.templates, s.name)) {
        visitedTemplates.add(s.name);
        const t = ast.templates[s.name];
        const all = [
          ...t.baseStatements,
          ...t.blockOrder.flatMap((b) => t.blocks[b]?.statements ?? []),
        ];
        collectFlatDeclsForComputed(all, ast, out, visitedMacros, visitedTemplates);
        visitedTemplates.delete(s.name);
      } else if (!visitedMacros.has(s.name) && Object.hasOwn(ast.macros, s.name)) {
        visitedMacros.add(s.name);
        collectFlatDeclsForComputed(
          ast.macros[s.name].statements,
          ast,
          out,
          visitedMacros,
          visitedTemplates
        );
        visitedMacros.delete(s.name);
      }
    }
  }
}

function flattenSlotStmtsComputed(sl: SlotNode): RuleStatement[] {
  if (!sl.blockOrder || sl.blockOrder.length === 0 || !sl.blocks) return sl.statements;
  const out = [...sl.statements];
  for (const b of sl.blockOrder) {
    if (Object.hasOwn(sl.blocks, b)) out.push(...sl.blocks[b].statements);
  }
  return out;
}

function resolveTemplateStatementsRecursive(
  ast: StarfallAST,
  tplName: string,
  visited: Set<string> = new Set()
): {
  statements: RuleStatement[];
  defaults: string[];
  variants: TemplateNode['variants'];
  slots: SlotNode[];
} {
  if (visited.has(tplName) || !Object.hasOwn(ast.templates, tplName)) {
    return { statements: [], defaults: [], variants: [], slots: [] };
  }
  visited.add(tplName);
  const tpl = ast.templates[tplName];
  const parent = tpl.extends
    ? resolveTemplateStatementsRecursive(ast, tpl.extends, visited)
    : { statements: [], defaults: [], variants: [], slots: [] };

  const traitStmts: RuleStatement[] = [];
  for (const u of tpl.uses) {
    traitStmts.push(...resolveTemplateStatementsRecursive(ast, u, new Set(visited)).statements);
  }

  const ownBlockStmts: RuleStatement[] = [];
  for (const bName of tpl.blockOrder) {
    const blk = tpl.blocks[bName];
    if (blk) ownBlockStmts.push(...blk.statements);
  }

  return {
    statements: [...parent.statements, ...traitStmts, ...tpl.baseStatements, ...ownBlockStmts],
    defaults: [...parent.defaults, ...(tpl.defaults ?? [])],
    variants: [...parent.variants, ...tpl.variants],
    slots: [...parent.slots, ...tpl.slots],
  };
}

/**
 * Extracts the `data-sf` attribute value and enclosing ancestor template names at a specific
 * 1-based `line` in an HTML/JSX/TSX/Vue/Svelte/Twig file (`starfall explain --at file:line`, `#116.3`).
 */
export function extractElementContextAtLine(
  content: string,
  targetLine: number,
  attribute: string = 'data-sf',
  knownTemplates?: ReadonlySet<string>
): { attrValue: string; tagName?: string; parentTemplates: string[] } | null {
  const norm = content.replace(/\r\n?/g, '\n');
  const twigBindings = collectTwigSetBindings(norm);
  const escapedAttr = escapeRegExp(attribute);
  const attrOpenRe = new RegExp(`(?:^|[\\s:])${escapedAttr}\\s*=\\s*(["'])`, 'g');
  const keyedAttrRe = new RegExp(`['"]${escapedAttr}['"]\\s*(?:=>|:)\\s*(?:"([^"]*)"|'([^']*)')`);
  const VOID = new Set([
    'area',
    'base',
    'br',
    'col',
    'embed',
    'hr',
    'img',
    'input',
    'link',
    'meta',
    'source',
    'track',
    'wbr',
  ]);

  const stack: Array<{ tagName: string; templates: string[] }> = [];
  let line = 1;
  let i = 0;

  while (i < norm.length) {
    const ch = norm[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    // Skip Twig `{# ... #}` comments while keeping line count exact
    if (ch === '{' && norm[i + 1] === '#') {
      const closeIdx = norm.indexOf('#}', i + 2);
      const stop = closeIdx === -1 ? norm.length : closeIdx + 2;
      for (let k = i; k < stop; k++) if (norm[k] === '\n') line++;
      i = stop;
      continue;
    }
    if (ch !== '<') {
      i++;
      continue;
    }
    // Skip HTML `<!-- ... -->` comments while keeping line count exact
    if (norm[i + 1] === '!' && norm[i + 2] === '-' && norm[i + 3] === '-') {
      const closeIdx = norm.indexOf('-->', i + 4);
      const stop = closeIdx === -1 ? norm.length : closeIdx + 3;
      for (let k = i; k < stop; k++) if (norm[k] === '\n') line++;
      i = stop;
      continue;
    }
    if (norm[i + 1] === '/') {
      const closeEnd = norm.indexOf('>', i + 2);
      if (closeEnd === -1) break;
      const closeTag = norm
        .slice(i + 2, closeEnd)
        .trim()
        .toLowerCase();
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tagName === closeTag) {
          stack.splice(s);
          break;
        }
      }
      for (let k = i; k <= closeEnd; k++) if (norm[k] === '\n') line++;
      i = closeEnd + 1;
      continue;
    }
    if (!norm[i + 1] || !/[a-zA-Z]/.test(norm[i + 1])) {
      i++;
      continue;
    }

    const startLine = line;
    let j = i + 2;
    let q: '"' | "'" | null = null;
    while (j < norm.length) {
      const c = norm[j];
      if (q) {
        if (c === '\n') line++;
        if (c === q && !isEscapedAt(norm, j)) q = null;
      } else if (c === '"' || c === "'") {
        q = c;
      } else if (c === '{' && (norm[j + 1] === '{' || norm[j + 1] === '%' || norm[j + 1] === '#')) {
        const closeTok = norm[j + 1] === '{' ? '}}' : norm[j + 1] === '%' ? '%}' : '#}';
        const closeIdx = norm.indexOf(closeTok, j + 2);
        if (closeIdx >= 0) {
          for (let k = j; k < closeIdx + 2; k++) if (norm[k] === '\n') line++;
          j = closeIdx + 2;
          continue;
        }
      } else if (c === '>') {
        break;
      } else if (c === '\n') {
        line++;
      }
      j++;
    }
    if (j >= norm.length) break;

    const endLine = line;
    const tagText = norm.slice(i, j + 1);
    const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)/.exec(tagText);
    const tagName = tagMatch ? tagMatch[1].toLowerCase() : '';
    const selfClosing = tagText.endsWith('/>') || VOID.has(tagName);

    let rawSf = '';
    forEachPlainAttrMatch(tagText, attrOpenRe, (val) => {
      if (!rawSf) rawSf = val;
    });
    if (!rawSf) {
      const km = keyedAttrRe.exec(tagText);
      if (km) rawSf = km[1] ?? km[2] ?? '';
    }
    if (!rawSf) {
      TWIG_SF_MACRO_CALL_RE.lastIndex = 0;
      const tm = TWIG_SF_MACRO_CALL_RE.exec(tagText);
      if (tm) {
        const fnName = tm[0].replace(/\s*\($/, '');
        const slice = readBalancedSlice(tagText, tm.index + tm[0].length - 1, '(', ')');
        if (slice) {
          const macroTokens = new Set<string>();
          scanSfTwigHelperArgs(fnName, slice.content, macroTokens, twigBindings);
          rawSf = [...macroTokens].join(' ');
        }
      }
    }
    if (rawSf && (rawSf.includes('{{') || rawSf.includes('{%'))) {
      const resolved = new Set<string>();
      extractInterpolatedAttribute(rawSf, resolved, 'strings', (expr) =>
        scanTwigExpressionTokens(expr, resolved, twigBindings)
      );
      if (resolved.size > 0) {
        rawSf = [...resolved].join(' ');
      }
    }
    const tokens = rawSf
      ? tokenizeAttributeValue(rawSf).flatMap((t) => expandGroupedTokens(t))
      : [];
    const elTemplates = tokens
      .map((t) => (t.includes('(') ? t.slice(0, t.indexOf('(')) : t))
      .filter((t) => !knownTemplates || knownTemplates.has(t));

    if (targetLine >= startLine && targetLine <= endLine && rawSf) {
      const parentTemplates = stack.flatMap((entry) => entry.templates);
      return {
        attrValue: rawSf,
        tagName,
        parentTemplates: [...new Set(parentTemplates)],
      };
    }

    if (!selfClosing && tagName) {
      stack.push({ tagName, templates: elTemplates });
    }
    i = j + 1;
  }

  return null;
}

/**
 * Computes the final merged CSS property table for a `data-sf` attribute across all
 * `@layer sf.*` cascade tiers (including `extends`, `@block`/`@parent`, `@use`, `@default`,
 * `@variant`, enclosing parent `@slot` rules, utilities, overrides, and resolved Light/Dark tokens)
 * (`starfall explain --computed`, `#116.3`).
 */
export function computeResolvedStyles(
  attrValue: string,
  ast: StarfallAST,
  options: {
    parentTemplates?: string[];
    tagName?: string;
    includeDefaultDarkTheme?: boolean;
  } = {}
): StarfallComputedExplainResult {
  const palettes = resolveThemePalettes(ast, {
    includeDefaultDarkTheme: options.includeDefaultDarkTheme,
  });
  const expanded = tokenizeAttributeValue(attrValue).flatMap((t) => expandGroupedTokens(t));
  const parentTemplates = options.parentTemplates ?? [];

  const candidates: Array<{
    property: string;
    value: string;
    layer: StarfallLayerTier;
    source: string;
    order: number;
  }> = [];
  let seq = 0;

  const pushDecl = (property: string, value: string, layer: StarfallLayerTier, source: string) => {
    candidates.push({ property, value, layer, source, order: seq++ });
  };

  // Collect referenced templates, slot tokens, and bare tokens
  const activeTemplates: string[] = [];
  const slotTokens = new Set<string>();
  const variantCandidates = new Set<string>();

  for (const tok of expanded) {
    const base = tok.includes('(') ? tok.slice(0, tok.indexOf('(')) : tok;
    if (Object.hasOwn(ast.templates, base)) {
      activeTemplates.push(base);
    } else if (tok.startsWith('@') && !tok.includes(':')) {
      slotTokens.add(tok);
      slotTokens.add(tok.slice(1));
    } else {
      variantCandidates.add(tok);
    }
  }

  // 1. sf.templates (base + extends + @use + @default)
  for (const tplName of activeTemplates) {
    const resolved = resolveTemplateStatementsRecursive(ast, tplName);
    const flatDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
    collectFlatDeclsForComputed(resolved.statements, ast, flatDecls);
    for (const d of flatDecls) {
      pushDecl(
        d.property,
        d.value,
        'templates',
        d.sourceSuffix ? `${tplName} (${d.sourceSuffix})` : `@template ${tplName}`
      );
    }
    for (const defName of resolved.defaults) {
      const defVar = resolved.variants.find(
        (v) => v.name === defName || `${v.group}:${v.name}` === defName
      );
      if (!defVar) continue;
      const vDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
      collectFlatDeclsForComputed(defVar.statements, ast, vDecls);
      for (const d of vDecls) {
        pushDecl(d.property, d.value, 'templates', `@template ${tplName} @default ${defName}`);
      }
    }
  }

  // 2. sf.slots (enclosing parent template `@slot` matching `@slotName` or `tagName`)
  for (const parentName of parentTemplates) {
    if (!Object.hasOwn(ast.templates, parentName)) continue;
    const resolvedParent = resolveTemplateStatementsRecursive(ast, parentName);
    for (const sl of resolvedParent.slots) {
      const targets = sl.target
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const matched = targets.some((t) => {
        const bare = t.replace(/^@/, '');
        return (
          slotTokens.has(t) ||
          slotTokens.has(bare) ||
          (options.tagName && bare === options.tagName.toLowerCase())
        );
      });
      if (!matched) continue;
      const slDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
      collectFlatDeclsForComputed(flattenSlotStmtsComputed(sl), ast, slDecls);
      for (const d of slDecls) {
        pushDecl(d.property, d.value, 'slots', `${parentName} > @slot ${sl.target}`);
      }
    }
  }

  // 3. sf.variants (explicit `@variant` tokens on active templates)
  for (const tplName of activeTemplates) {
    const resolved = resolveTemplateStatementsRecursive(ast, tplName);
    for (const v of resolved.variants) {
      const fullKey = v.group ? `${v.group}:${v.name}` : v.name;
      if (variantCandidates.has(v.name) || variantCandidates.has(fullKey)) {
        const vDecls: Array<{ property: string; value: string; sourceSuffix?: string }> = [];
        collectFlatDeclsForComputed(v.statements, ast, vDecls);
        for (const d of vDecls) {
          pushDecl(d.property, d.value, 'variants', `${tplName} @variant ${fullKey}`);
        }
      }
    }
  }

  // 4. sf.utilities / sf.states / sf.overrides
  for (const tok of expanded) {
    const util = resolveUtilityToken(tok);
    if (
      !util ||
      util.pseudoSuffix ||
      util.mediaQuery ||
      util.containerQuery ||
      util.themeScope ||
      util.dirScope
    ) {
      continue;
    }
    for (const [p, v] of util.declarations) {
      pushDecl(p.toLowerCase(), v, util.layer, tok);
    }
  }

  // Group by property and resolve winner by highest `@layer` rank, then latest order
  const byProp = new Map<string, typeof candidates>();
  for (const c of candidates) {
    const list = byProp.get(c.property) ?? [];
    list.push(c);
    byProp.set(c.property, list);
  }

  const properties: ComputedPropertyEntry[] = [];
  for (const [prop, entries] of [...byProp.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sorted = [...entries].sort(
      (a, b) => LAYER_RANK[a.layer] - LAYER_RANK[b.layer] || a.order - b.order
    );
    const winner = sorted[sorted.length - 1];
    const overridden = sorted
      .slice(0, -1)
      .map((e) => ({ value: e.value, layer: e.layer, source: e.source }));

    const lightValue = resolveVarsInCssValue(winner.value, palettes.light);
    const darkValue = resolveVarsInCssValue(winner.value, palettes.dark);

    properties.push({
      property: prop,
      value: winner.value,
      ...(lightValue !== undefined ? { lightValue } : {}),
      ...(darkValue !== undefined ? { darkValue } : {}),
      layer: winner.layer,
      source: winner.source,
      overridden,
    });
  }

  return { attrValue, parentTemplates, properties };
}

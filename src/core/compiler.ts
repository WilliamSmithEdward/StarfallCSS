import { extractTokensFromContent } from './extractor.js';
import { evaluateValueExpression, splitTopLevel, type ParamScope } from './filters.js';
import { parseStarfall } from './parser.js';
import {
  DEFAULT_THEME_DARK,
  DEFAULT_THEME_LIGHT,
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
  StateNode,
  TemplateNode,
  VariantNode,
} from './types.js';
import {
  KEYFRAME_DEFINITIONS,
  KNOWN_UTILITY_EXAMPLES,
  resolveUtilityToken,
} from './utilities.js';

const STATE_SELECTOR_MAP: Record<string, string> = {
  hover: '&:hover',
  focus: '&:focus-visible',
  'focus-within': '&:focus-within',
  active: '&:active',
  disabled: '&:is(:disabled, [aria-disabled="true"], [data-disabled])',
  busy: '&[aria-busy="true"]',
  selected: '&:is([aria-selected="true"], [data-selected="true"], [data-state="active"])',
  open: '&:is([open], [aria-expanded="true"], [data-state="open"], [data-open="true"])',
  closed: '&:is([aria-expanded="false"], [data-state="closed"])',
  checked: '&:is(:checked, [aria-checked="true"], [data-state="checked"])',
  current: '&:is([aria-current="page"], [aria-current="true"], [data-active="true"])',
  invalid: '&:is(:invalid, [aria-invalid="true"], [data-invalid])',
};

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
  states: StateNode[];
  slots: SlotNode[];
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function suggestClosest(target: string, candidates: Iterable<string>, maxDist = 3): string | null {
  let best: string | null = null;
  let bestDist = maxDist + 1;
  for (const cand of candidates) {
    // Compare prefix key if target uses key:val
    const targetBase = target.includes(':') ? `${target.split(':')[0]}:` : target;
    const candBase = cand.includes(':') ? `${cand.split(':')[0]}:` : cand;
    const d = Math.min(levenshtein(target, cand), levenshtein(targetBase, candBase));
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return bestDist <= maxDist ? best : null;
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

function buildResetCss(): string {
  return [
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
    '  width: 8px;',
    '  height: 8px;',
    '}',
    '::-webkit-scrollbar-track {',
    '  background: transparent;',
    '}',
    '::-webkit-scrollbar-thumb {',
    '  background: color-mix(in oklab, var(--sf-color-border-strong) 82%, transparent);',
    '  border-radius: 9999px;',
    '}',
    '::-webkit-scrollbar-thumb:hover {',
    '  background: color-mix(in oklab, var(--sf-color-primary) 50%, var(--sf-color-border-strong));',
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
}

function buildThemeTokensCss(ast: StarfallAST, options: CompileOptions): string {
  const lightTokens: Record<string, string> = { ...DEFAULT_THEME_LIGHT };
  const darkTokens: Record<string, string> = { ...DEFAULT_THEME_DARK };

  for (const block of ast.themes) {
    if (block.mode === 'dark') {
      Object.assign(darkTokens, block.tokens);
    } else {
      Object.assign(lightTokens, block.tokens);
    }
  }

  if (options.themeOverrides?.default) {
    Object.assign(lightTokens, options.themeOverrides.default);
  }
  if (options.themeOverrides?.dark) {
    Object.assign(darkTokens, options.themeOverrides.dark);
  }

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
  const darkVarsNested = formatVars(darkTokens, '    ');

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
    return childStatements.filter((s) => s.kind !== 'parent');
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

  const node = ast.templates[name];
  if (!node) {
    diagnostics.push({
      level: 'error',
      message: `Referenced template "${name}" is not defined.`,
    });
    return null;
  }

  if (visiting.has(name)) {
    diagnostics.push({
      level: 'error',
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
  const resolvedBlocks: Record<string, RuleStatement[]> = {};
  const variants: VariantNode[] = [];
  const states: StateNode[] = [];
  const slots: SlotNode[] = [];

  const mergeFromNode = (sourceNode: TemplateNode) => {
    for (const p of sourceNode.params) {
      if (!paramOrder.includes(p.name)) paramOrder.push(p.name);
      if (p.defaultValue !== '') {
        params[p.name] = p.defaultValue;
      } else if (!(p.name in params)) {
        params[p.name] = '';
      }
    }

    Object.assign(vars, sourceNode.vars);

    baseStatements.push(...sourceNode.baseStatements);

    for (const bName of sourceNode.blockOrder) {
      const blk = sourceNode.blocks[bName];
      if (!blk) continue;
      if (!resolvedBlocks[bName]) {
        blockOrder.push(bName);
        resolvedBlocks[bName] = blk.statements.filter((s) => s.kind !== 'parent');
      } else {
        resolvedBlocks[bName] = spliceParentStatements(blk.statements, resolvedBlocks[bName]);
      }
    }

    for (const v of sourceNode.variants) {
      const existingIdx = variants.findIndex(
        (ev) => ev.name === v.name && ev.group === v.group
      );
      if (existingIdx >= 0) {
        variants[existingIdx] = {
          group: v.group,
          name: v.name,
          statements: spliceParentStatements(v.statements, variants[existingIdx].statements),
        };
      } else {
        variants.push(v);
      }
    }

    states.push(...sourceNode.states);

    for (const sl of sourceNode.slots) {
      const existingSlotIdx = slots.findIndex((es) => es.target === sl.target);
      if (existingSlotIdx >= 0) {
        slots[existingSlotIdx] = {
          target: sl.target,
          statements: spliceParentStatements(sl.statements, slots[existingSlotIdx].statements),
        };
      } else {
        slots.push(sl);
      }
    }
  };

  // Collect ancestor chain first (root -> ... -> parent)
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
          message: `Circular extends chain on "${current.name}" -> "${current.extends}".`,
        });
        break;
      }
      const parentNode: TemplateNode | undefined = ast.templates[current.extends];
      if (!parentNode) {
        const hint = suggestClosest(current.extends, ast.templateOrder);
        diagnostics.push({
          level: 'error',
          message: `Template "${current.name}" extends unknown template "${current.extends}".${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        break;
      }
      current = parentNode;
    } else {
      current = undefined;
    }
  }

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
        variants.push(...traitResolved.variants);
        states.push(...traitResolved.states);
        slots.push(...traitResolved.slots);
      }
    }
    mergeFromNode(chainNode);
  }

  const orderedBlockStatements: RuleStatement[] = [];
  for (const bName of blockOrder) {
    orderedBlockStatements.push(...(resolvedBlocks[bName] ?? []));
  }

  const resolved: ResolvedTemplate = {
    name,
    paramOrder,
    params,
    vars,
    statements: [...baseStatements, ...orderedBlockStatements],
    variants,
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
  callerScope: ParamScope
): ParamScope {
  const bound: ParamScope = {};
  for (const p of macro.params) {
    bound[p.name] = p.defaultValue ? evaluateValueExpression(p.defaultValue, callerScope) : '';
  }

  rawArgs.forEach((rawArg, idx) => {
    const namedMatch = rawArg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_-]*)\s*(?::|=)\s*(.+)$/);
    if (namedMatch) {
      const key = namedMatch[1].replace(/^\$/, '').trim();
      bound[key] = evaluateValueExpression(namedMatch[2].trim(), callerScope);
    } else if (macro.params[idx]) {
      bound[macro.params[idx].name] = evaluateValueExpression(rawArg.trim(), callerScope);
    }
  });

  return bound;
}

function emitStatementsForSelector(
  selector: string,
  statements: RuleStatement[],
  params: ParamScope,
  ast: StarfallAST,
  diagnostics: StarfallDiagnostic[],
  usedKeyframes: Set<string>,
  indent: string = '',
  initialDecls: string[] = []
): string[] {
  const decls: string[] = [...initialDecls];
  const subRules: string[] = [];

  for (const stmt of statements) {
    if (stmt.kind === 'parent') continue;

    if (stmt.kind === 'declaration') {
      const evaluated = evaluateValueExpression(stmt.value, params);
      decls.push(`${stmt.property}: ${evaluated};`);
      continue;
    }

    if (stmt.kind === 'apply') {
      for (const tok of stmt.tokens) {
        if (tok === 'group') continue;
        const util = resolveUtilityToken(tok);
        if (!util) {
          const hint = suggestClosest(tok, KNOWN_UTILITY_EXAMPLES);
          diagnostics.push({
            level: 'warning',
            message: `Unknown utility token "${tok}" in @apply.${hint ? ` Did you mean "${hint}"?` : ''}`,
          });
          continue;
        }

        if (util.keyframeName) {
          usedKeyframes.add(util.keyframeName);
        }

        if (
          !util.pseudoSuffix &&
          !util.mediaQuery &&
          !util.containerQuery &&
          !util.themeScope &&
          !util.groupHover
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
          if (util.extraHoverDeclarations) {
            const hoverLines = util.extraHoverDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`);
            subRules.push(`${indent}${selector}:hover {\n${hoverLines.join('\n')}\n${indent}}`);
          }
          if (util.extraActiveDeclarations) {
            const activeLines = util.extraActiveDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`);
            subRules.push(`${indent}${selector}:active {\n${activeLines.join('\n')}\n${indent}}`);
          }
        } else {
          const targetSel = util.pseudoSuffix ? `${selector}${util.pseudoSuffix}` : selector;
          let scopedSel =
            util.themeScope === 'dark'
              ? `:where([data-theme="dark"], .dark) ${targetSel}`
              : util.themeScope === 'light'
                ? `:where([data-theme="light"], .light) ${targetSel}`
                : targetSel;
          if (util.groupHover) {
            scopedSel = `:where([data-sf~="group"]:hover) ${scopedSel}`;
          }
          const wrapperQuery = util.containerQuery
            ? `@container ${util.containerQuery}`
            : util.mediaQuery
              ? `@media ${util.mediaQuery}`
              : null;
          const innerIndent = wrapperQuery ? `${indent}  ` : indent;
          const dLines = util.declarations.map(([p, v]) => `${innerIndent}  ${p}: ${v};`);
          const ruleBlock = `${innerIndent}${scopedSel} {\n${dLines.join('\n')}\n${innerIndent}}`;
          if (wrapperQuery) {
            subRules.push(`${indent}${wrapperQuery} {\n${ruleBlock}\n${indent}}`);
          } else {
            subRules.push(ruleBlock);
          }
        }
      }
      continue;
    }

    if (stmt.kind === 'include') {
      const macro = ast.macros[stmt.name];
      if (!macro) {
        const hint = suggestClosest(stmt.name, Object.keys(ast.macros));
        diagnostics.push({
          level: 'warning',
          message: `Included macro "${stmt.name}" is not defined.${hint ? ` Did you mean "${hint}"?` : ''}`,
        });
        continue;
      }
      const macroScope = bindMacroParams(macro, stmt.args, params);
      const expanded = emitStatementsForSelector(
        selector,
        macro.statements,
        macroScope,
        ast,
        diagnostics,
        usedKeyframes,
        indent
      );
      subRules.push(...expanded);
      continue;
    }

    if (stmt.kind === 'nested') {
      const nestedSel = stmt.selector.trim();
      if (
        nestedSel.startsWith('@media') ||
        nestedSel.startsWith('@supports') ||
        nestedSel.startsWith('@container')
      ) {
        const inner = emitStatementsForSelector(
          selector,
          stmt.statements,
          params,
          ast,
          diagnostics,
          usedKeyframes,
          `${indent}  `
        );
        if (inner.length > 0) {
          subRules.push(`${indent}${nestedSel} {\n${inner.join('\n')}\n${indent}}`);
        }
      } else {
        const combinedSelector = nestedSel.includes('&')
          ? nestedSel
              .split(',')
              .map((part) => part.trim().replace(/&/g, selector))
              .join(', ')
          : `${selector} ${nestedSel}`;
        const inner = emitStatementsForSelector(
          combinedSelector,
          stmt.statements,
          params,
          ast,
          diagnostics,
          usedKeyframes,
          indent
        );
        subRules.push(...inner);
      }
    }
  }

  const output: string[] = [];
  if (decls.length > 0) {
    const body = decls.map((d) => `${indent}  ${d}`).join('\n');
    output.push(`${indent}${selector} {\n${body}\n${indent}}`);
  }
  output.push(...subRules);
  return output;
}

function expandSlotSelector(rawTarget: string): string {
  const parts = rawTarget
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const part of parts) {
    if (/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(part)) {
      if (STANDARD_HTML_TAGS.has(part)) {
        expanded.push(part);
        // Also allow explicit data-sf-slot="header" on a non-semantic div
        if (['header', 'footer', 'nav', 'main', 'aside', 'figure', 'caption'].includes(part)) {
          expanded.push(`[data-sf-slot="${part}"]`);
        }
      } else {
        expanded.push(`[data-sf-slot="${part}"]`);
      }
    } else {
      expanded.push(part);
    }
  }

  return expanded.join(', ');
}

function emitUtilityRule(attribute: string, rawToken: string): {
  layer: 'utilities' | 'states' | 'overrides';
  css: string;
  keyframeName?: string;
} | null {
  if (rawToken === 'group') return null;
  const util = resolveUtilityToken(rawToken);
  if (!util) return null;

  const baseSel = attrTokenSelector(attribute, rawToken);
  const pseudoSel = util.pseudoSuffix ? `${baseSel}${util.pseudoSuffix}` : baseSel;
  let fullSel =
    util.themeScope === 'dark'
      ? `:where([data-theme="dark"], .dark) ${pseudoSel}`
      : util.themeScope === 'light'
        ? `:where([data-theme="light"], .light) ${pseudoSel}`
        : pseudoSel;

  if (util.groupHover) {
    fullSel = `:where([${attribute}~="group"]:hover) ${fullSel}`;
  }

  const wrapperQuery = util.containerQuery
    ? `@container ${util.containerQuery}`
    : util.mediaQuery
      ? `@media ${util.mediaQuery}`
      : null;

  const indent = wrapperQuery ? '  ' : '';
  const blocks: string[] = [];

  // Special zero-specificity display fallback for standalone `middle` so `inline-row middle` or `grid middle` never lose their display mode
  if (
    rawToken === 'middle' &&
    !util.pseudoSuffix &&
    !util.groupHover &&
    !util.themeScope
  ) {
    blocks.push(`${indent}:where(${baseSel}) {\n${indent}  display: flex;\n${indent}}`);
  }

  if (util.declarations.length > 0) {
    const lines = util.declarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${fullSel} {\n${lines}\n${indent}}`);
  }

  if (util.extraHoverDeclarations) {
    const lines = util.extraHoverDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${fullSel}:hover {\n${lines}\n${indent}}`);
  }

  if (util.extraActiveDeclarations) {
    const lines = util.extraActiveDeclarations.map(([p, v]) => `${indent}  ${p}: ${v};`).join('\n');
    blocks.push(`${indent}${fullSel}:active {\n${lines}\n${indent}}`);
  }

  const combined = blocks.join('\n');
  const css = wrapperQuery ? `${wrapperQuery} {\n${combined}\n}` : combined;

  return { layer: util.layer, css, keyframeName: util.keyframeName };
}

function wrapLayer(layerName: string, content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return '';
  const indented = trimmed
    .split('\n')
    .map((line) => (line.length > 0 ? `  ${line}` : ''))
    .join('\n');
  return `@layer ${layerName} {\n${indented}\n}`;
}

/**
 * Compiles Starfall `.sf` / `.sf.css` source code and optional markup content/tokens
 * into standard, `@layer`-structured CSS.
 */
export function compileStarfall(
  starfallSource: string = '',
  options: CompileOptions = {}
): CompileResult {
  const attribute = options.attribute ?? 'data-sf';
  const includeReset = options.includeReset ?? true;
  const includeTheme = options.includeTheme ?? true;

  const ast = parseStarfall(starfallSource);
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

  // Resolve templates, variants, states, and donut-scoped slots
  const resolvedCache = new Map<string, ResolvedTemplate>();
  const usedKeyframes = new Set<string>();
  const templateChunks: string[] = [];
  const slotChunks: string[] = [];
  const variantChunks: string[] = [];

  const emitResolvedTemplateForSelector = (
    resolved: ResolvedTemplate,
    baseSelector: string,
    paramOverrides?: ParamScope,
    varOverrides?: Record<string, string>
  ) => {
    const effectiveParams = paramOverrides
      ? { ...resolved.params, ...paramOverrides }
      : resolved.params;
    const effectiveVars = varOverrides
      ? { ...resolved.vars, ...varOverrides }
      : resolved.vars;

    const varDecls = Object.entries(effectiveVars).map(([k, v]) => {
      const cssVar = tokenToCssVarName(k);
      return `${cssVar}: ${evaluateValueExpression(v, effectiveParams)};`;
    });

    const baseRules = emitStatementsForSelector(
      baseSelector,
      resolved.statements,
      effectiveParams,
      ast,
      diagnostics,
      usedKeyframes,
      '',
      varDecls
    );
    templateChunks.push(...baseRules);

    for (const st of resolved.states) {
      const mapped = STATE_SELECTOR_MAP[st.name] ?? `&:${st.name}`;
      const stateSelector = mapped.replace(/&/g, baseSelector);
      const stRules = emitStatementsForSelector(
        stateSelector,
        st.statements,
        effectiveParams,
        ast,
        diagnostics,
        usedKeyframes
      );
      templateChunks.push(...stRules);
    }

    if (resolved.slots.length > 0) {
      const innerSlotBlocks: string[] = [];
      for (const slot of resolved.slots) {
        const slotSel = expandSlotSelector(slot.target);
        const slotRules = emitStatementsForSelector(
          slotSel,
          slot.statements,
          effectiveParams,
          ast,
          diagnostics,
          usedKeyframes,
          '  '
        );
        innerSlotBlocks.push(...slotRules);
      }
      if (innerSlotBlocks.length > 0) {
        slotChunks.push(
          `@scope (${baseSelector}) to (${baseSelector}) {\n${innerSlotBlocks.join('\n')}\n}`
        );
      }
    }

    for (const variant of resolved.variants) {
      const vShort = attrTokenSelector(attribute, variant.name);
      const variantSelector = variant.group
        ? `${baseSelector}:is(${vShort}, ${attrTokenSelector(attribute, `${variant.group}:${variant.name}`)})`
        : `${baseSelector}${vShort}`;

      const varRules = emitStatementsForSelector(
        variantSelector,
        variant.statements,
        effectiveParams,
        ast,
        diagnostics,
        usedKeyframes
      );
      variantChunks.push(...varRules);
    }
  };

  for (const tplName of ast.templateOrder) {
    const resolved = resolveTemplateGraph(
      tplName,
      ast,
      resolvedCache,
      new Set(),
      diagnostics
    );
    if (!resolved) continue;
    emitResolvedTemplateForSelector(resolved, attrTokenSelector(attribute, resolved.name));
  }

  // Resolve inline utility, state, override, and parameterized template-call tokens (e.g. `card(pad:8)`)
  const utilityChunks: string[] = [];
  const stateChunks: string[] = [];
  const overrideChunks: string[] = [];
  const matchedUtilities: string[] = [];

  for (const tok of candidateTokens) {
    // Check for inline parameterized template call: `card(8)` or `card(pad: 8, radius: 2xl)`
    const callMatch = tok.match(/^([a-zA-Z_][a-zA-Z0-9_-]*)\(([\s\S]*)\)$/);
    if (callMatch && resolvedCache.has(callMatch[1])) {
      const baseTpl = resolvedCache.get(callMatch[1])!;
      const rawArgs = splitTopLevel(callMatch[2], ',').filter(Boolean);
      const paramOverrides: ParamScope = {};
      const varOverrides: Record<string, string> = {};

      rawArgs.forEach((arg, idx) => {
        const kv = arg.match(/^(\$?[a-zA-Z_][a-zA-Z0-9_.-]*)\s*(?::|=)\s*(.+)$/);
        if (kv) {
          const key = kv[1].replace(/^\$/, '').trim();
          const val = kv[2].trim();
          if (key in baseTpl.vars && !(key in baseTpl.params)) {
            varOverrides[key] = val;
          } else {
            paramOverrides[key] = val;
            if (key in baseTpl.vars) varOverrides[key] = val;
          }
        } else if (baseTpl.paramOrder[idx]) {
          paramOverrides[baseTpl.paramOrder[idx]] = arg.trim();
        }
      });

      emitResolvedTemplateForSelector(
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
    if (emitted.keyframeName) {
      usedKeyframes.add(emitted.keyframeName);
    }
    if (emitted.layer === 'utilities') {
      utilityChunks.push(emitted.css);
    } else if (emitted.layer === 'states') {
      stateChunks.push(emitted.css);
    } else {
      overrideChunks.push(emitted.css);
    }
  }

  const keyframeChunks: string[] = [];
  for (const kf of usedKeyframes) {
    if (KEYFRAME_DEFINITIONS[kf]) {
      keyframeChunks.push(KEYFRAME_DEFINITIONS[kf]);
    }
  }

  const layers: CompiledLayers = {
    reset: includeReset ? buildResetCss() : '',
    tokens: includeTheme ? buildThemeTokensCss(ast, options) : '',
    templates: templateChunks.join('\n\n'),
    slots: slotChunks.join('\n\n'),
    variants: variantChunks.join('\n\n'),
    utilities: utilityChunks.join('\n\n'),
    states: stateChunks.join('\n\n'),
    overrides: overrideChunks.join('\n\n'),
  };

  const layerOrderHeader =
    '@layer sf.reset, sf.tokens, sf.templates, sf.slots, sf.variants, sf.utilities, sf.states, sf.overrides;';

  const sections = [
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
    ...ast.rawCss,
  ].filter(Boolean);

  return {
    css: sections.join('\n\n'),
    layers,
    templates: [...ast.templateOrder],
    matchedUtilities,
    diagnostics,
  };
}

export { emitUtilityRule };

import { extractTokensFromContent } from './extractor.js';
import { evaluateValueExpression, type ParamScope } from './filters.js';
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
import { resolveUtilityToken } from './utilities.js';

const STATE_SELECTOR_MAP: Record<string, string> = {
  hover: '&:hover',
  focus: '&:focus-visible',
  'focus-within': '&:focus-within',
  active: '&:active',
  disabled: '&:is(:disabled, [aria-disabled="true"])',
  busy: '&[aria-busy="true"]',
  selected: '&:is([aria-selected="true"], [data-selected="true"])',
  open: '&:is([open], [aria-expanded="true"])',
  invalid: '&:is(:invalid, [aria-invalid="true"])',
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
  params: ParamScope;
  statements: RuleStatement[];
  variants: VariantNode[];
  states: StateNode[];
  slots: SlotNode[];
}

function escapeCssString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function attrTokenSelector(attribute: string, token: string): string {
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
    'html, :host {',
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
    ':root, :host, [data-theme="light"], :host([data-theme="light"]), .light {',
    lightVars,
    '}',
    '[data-theme="dark"], :host([data-theme="dark"]), .dark {',
    darkVars,
    '}',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-theme="light"]):not(.light) {',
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

  const params: ParamScope = {};
  const baseStatements: RuleStatement[] = [];
  const blockOrder: string[] = [];
  const resolvedBlocks: Record<string, RuleStatement[]> = {};
  const variants: VariantNode[] = [];
  const states: StateNode[] = [];
  const slots: SlotNode[] = [];

  const mergeFromNode = (sourceNode: TemplateNode) => {
    for (const p of sourceNode.params) {
      if (p.defaultValue !== '') {
        params[p.name] = p.defaultValue;
      } else if (!(p.name in params)) {
        params[p.name] = '';
      }
    }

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
        diagnostics.push({
          level: 'error',
          message: `Template "${current.name}" extends unknown template "${current.extends}".`,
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
        Object.assign(params, traitResolved.params);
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
    params,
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
  indent: string = ''
): string[] {
  const decls: string[] = [];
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
        const util = resolveUtilityToken(tok);
        if (!util) {
          diagnostics.push({
            level: 'warning',
            message: `Unknown utility token "${tok}" in @apply.`,
          });
          continue;
        }

        if (!util.pseudoSuffix && !util.mediaQuery && !util.themeScope) {
          for (const [p, v] of util.declarations) {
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
          const scopedSel =
            util.themeScope === 'dark'
              ? `:where([data-theme="dark"], .dark) ${targetSel}`
              : util.themeScope === 'light'
                ? `:where([data-theme="light"], .light) ${targetSel}`
                : targetSel;
          const innerIndent = util.mediaQuery ? `${indent}  ` : indent;
          const dLines = util.declarations.map(([p, v]) => `${innerIndent}  ${p}: ${v};`);
          const ruleBlock = `${innerIndent}${scopedSel} {\n${dLines.join('\n')}\n${innerIndent}}`;
          if (util.mediaQuery) {
            subRules.push(`${indent}@media ${util.mediaQuery} {\n${ruleBlock}\n${indent}}`);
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
        diagnostics.push({
          level: 'warning',
          message: `Included macro "${stmt.name}" is not defined.`,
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
} | null {
  const util = resolveUtilityToken(rawToken);
  if (!util) return null;

  const baseSel = attrTokenSelector(attribute, rawToken);
  const pseudoSel = util.pseudoSuffix ? `${baseSel}${util.pseudoSuffix}` : baseSel;
  const fullSel =
    util.themeScope === 'dark'
      ? `:where([data-theme="dark"], .dark) ${pseudoSel}`
      : util.themeScope === 'light'
        ? `:where([data-theme="light"], .light) ${pseudoSel}`
        : pseudoSel;

  const indent = util.mediaQuery ? '  ' : '';
  const blocks: string[] = [];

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
  const css = util.mediaQuery ? `@media ${util.mediaQuery} {\n${combined}\n}` : combined;

  return { layer: util.layer, css };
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
  const templateChunks: string[] = [];
  const slotChunks: string[] = [];
  const variantChunks: string[] = [];

  for (const tplName of ast.templateOrder) {
    const resolved = resolveTemplateGraph(
      tplName,
      ast,
      resolvedCache,
      new Set(),
      diagnostics
    );
    if (!resolved) continue;

    const baseSelector = attrTokenSelector(attribute, resolved.name);

    // Base + blocks
    const baseRules = emitStatementsForSelector(
      baseSelector,
      resolved.statements,
      resolved.params,
      ast,
      diagnostics
    );
    templateChunks.push(...baseRules);

    // @state blocks on the template
    for (const st of resolved.states) {
      const mapped = STATE_SELECTOR_MAP[st.name] ?? `&:${st.name}`;
      const stateSelector = mapped.replace(/&/g, baseSelector);
      const stRules = emitStatementsForSelector(
        stateSelector,
        st.statements,
        resolved.params,
        ast,
        diagnostics
      );
      templateChunks.push(...stRules);
    }

    // Donut-scoped @slot blocks (`@scope ([data-sf~="card"]) to ([data-sf~="card"])`)
    if (resolved.slots.length > 0) {
      const innerSlotBlocks: string[] = [];
      for (const slot of resolved.slots) {
        const slotSel = expandSlotSelector(slot.target);
        const slotRules = emitStatementsForSelector(
          slotSel,
          slot.statements,
          resolved.params,
          ast,
          diagnostics,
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

    // @variant blocks (support both `btn primary` and `btn tone:primary`)
    for (const variant of resolved.variants) {
      const vShort = attrTokenSelector(attribute, variant.name);
      const variantSelector = variant.group
        ? `${baseSelector}:is(${vShort}, ${attrTokenSelector(attribute, `${variant.group}:${variant.name}`)})`
        : `${baseSelector}${vShort}`;

      const varRules = emitStatementsForSelector(
        variantSelector,
        variant.statements,
        resolved.params,
        ast,
        diagnostics
      );
      variantChunks.push(...varRules);
    }
  }

  // Resolve inline utility, state, and override tokens
  const utilityChunks: string[] = [];
  const stateChunks: string[] = [];
  const overrideChunks: string[] = [];
  const matchedUtilities: string[] = [];

  for (const tok of candidateTokens) {
    const emitted = emitUtilityRule(attribute, tok);
    if (!emitted) continue;
    matchedUtilities.push(tok);
    if (emitted.layer === 'utilities') {
      utilityChunks.push(emitted.css);
    } else if (emitted.layer === 'states') {
      stateChunks.push(emitted.css);
    } else {
      overrideChunks.push(emitted.css);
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
